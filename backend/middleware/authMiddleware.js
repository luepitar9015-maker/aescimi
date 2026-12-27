const jwt = require('jsonwebtoken');
const { pool } = require('../database_pg');
const { isContractExpired, formatYmd } = require('../utils/userLifecycle');
const { getJwtSecret, getLegacyJwtSecrets } = require('../utils/securityConfig');
const { logActivity } = require('./auditMiddleware');

const SESSION_COOKIE_NAME = 'sena_session';
const USER_ACTIVE_TTL_MS = 30000;
const userActiveCache = new Map(); // userId -> { active: boolean, tokenVersion: number, reason: string, ts: number }

let globalMinIatCache = { value: 0, ts: 0 };
const GLOBAL_MIN_IAT_TTL_MS = 30000;

const parseCookies = (cookieHeader) => {
    const out = {};
    const raw = String(cookieHeader || '');
    if (!raw) return out;
    raw.split(';').forEach((part) => {
        const idx = part.indexOf('=');
        if (idx === -1) return;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) {
            try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
        }
    });
    return out;
};

const extractTokenFromRequest = (req) => {
    const authHeader = req.headers?.['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const t = authHeader.slice(7).trim();
        if (t) return { token: t, source: 'header' };
    }
    const cookies = parseCookies(req.headers?.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
        return { token: cookies[SESSION_COOKIE_NAME], source: 'cookie' };
    }
    if (req.query?.token) {
        return { token: String(req.query.token), source: 'query' };
    }
    return { token: null, source: null };
};

const isSecureRequest = (req) => {
    return Boolean(req?.secure || String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase() === 'https');
};

const appendSetCookie = (res, cookieStr) => {
    const existing = res.getHeader('Set-Cookie');
    if (!existing) {
        res.setHeader('Set-Cookie', [cookieStr]);
    } else if (Array.isArray(existing)) {
        res.setHeader('Set-Cookie', [...existing, cookieStr]);
    } else {
        res.setHeader('Set-Cookie', [String(existing), cookieStr]);
    }
};

const setSessionCookie = (req, res, token, maxAgeSeconds = 28800) => {
    const secFlag = isSecureRequest(req) ? '; Secure' : '';
    appendSetCookie(
        res,
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secFlag}`
    );
};

const clearSessionCookie = (req, res) => {
    const secFlag = isSecureRequest(req) ? '; Secure' : '';
    appendSetCookie(res, `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secFlag}`);
    appendSetCookie(res, `sena_fuid_only=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secFlag}`);
};

const verifyJwtToken = (token) => {
    try {
        return jwt.verify(token, getJwtSecret());
    } catch (primaryErr) {
        if (primaryErr.name === 'TokenExpiredError') throw primaryErr;
        const legacyList = getLegacyJwtSecrets();
        for (const leg of legacyList) {
            try {
                return jwt.verify(token, leg);
            } catch (_) {}
        }
        throw primaryErr;
    }
};

const invalidateUserActiveCache = (userIds = []) => {
    for (const id of userIds) {
        userActiveCache.delete(Number(id));
    }
};

const invalidateGlobalMinIatCache = () => {
    globalMinIatCache = { value: 0, ts: 0 };
};

const getGlobalSessionMinIat = async () => {
    const now = Date.now();
    if ((now - globalMinIatCache.ts) < GLOBAL_MIN_IAT_TTL_MS) {
        return globalMinIatCache.value;
    }
    try {
        const res = await pool.query(`SELECT value FROM system_settings WHERE key = 'security_min_iat' LIMIT 1`);
        const val = Number(res.rows?.[0]?.value || 0) || 0;
        globalMinIatCache = { value: val, ts: now };
        return val;
    } catch (_) {
        globalMinIatCache = { value: 0, ts: now };
        return 0;
    }
};

const setGlobalSessionMinIat = async (epochSeconds) => {
    const val = String(Math.floor(Number(epochSeconds || Date.now() / 1000)));
    await pool.query(
        `INSERT INTO system_settings (key, value) VALUES ('security_min_iat', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
        [val]
    );
    globalMinIatCache = { value: Number(val), ts: Date.now() };
    userActiveCache.clear();
    return Number(val);
};

const bumpUserTokenVersion = async (userId) => {
    const uid = Number(userId);
    if (!uid) return 1;
    const r = await pool.query(
        `UPDATE users SET token_version = COALESCE(token_version, 1) + 1 WHERE id = $1 RETURNING token_version`,
        [uid]
    );
    invalidateUserActiveCache([uid]);
    return Number(r.rows?.[0]?.token_version || 1);
};

/**
 * requireAuth - Verifica que la petición tenga un JWT válido, no revocado, y que la cuenta siga activa.
 */
const requireAuth = async (req, res, next) => {
    if (req._authVerified && req.user) return next();

    const { token, source } = extractTokenFromRequest(req);
    if (!token) {
        return res.status(401).json({ error: 'Acceso no autorizado. Se requiere autenticación.' });
    }

    try {
        const decoded = verifyJwtToken(token);
        req.user = decoded;

        // Validar revocación global de emergencia
        const minIat = await getGlobalSessionMinIat();
        if (minIat > 0 && Number(decoded.iat || 0) < minIat) {
            return res.status(401).json({ error: 'Su sesión fue cerrada por seguridad. Inicie sesión nuevamente.' });
        }

        // Validar en vivo estado activo, vencimiento de contrato y token_version
        if (decoded && decoded.id) {
            const uid = Number(decoded.id);
            const now = Date.now();
            const cached = userActiveCache.get(uid);
            let isActive = true;
            let tokenVersion = 1;
            let rejectMsg = 'Su cuenta ha sido suspendida. Contacte al administrador.';

            if (cached && (now - cached.ts) < USER_ACTIVE_TTL_MS) {
                isActive = cached.active;
                tokenVersion = cached.tokenVersion || 1;
                if (cached.reason) rejectMsg = cached.reason;
            } else {
                let dbRes;
                try {
                    dbRes = await pool.query(
                        'SELECT is_active, COALESCE(token_version, 1) AS token_version, user_type, contract_end_date, full_name, role, suspended_reason FROM users WHERE id = $1 LIMIT 1',
                        [uid]
                    );
                } catch (colErr) {
                    // Fallback si token_version aún no fue migrada
                    dbRes = await pool.query(
                        'SELECT is_active, 1 AS token_version, user_type, contract_end_date, full_name, role, suspended_reason FROM users WHERE id = $1 LIMIT 1',
                        [uid]
                    );
                }

                if (!dbRes.rows.length) {
                    isActive = false;
                } else {
                    const row = dbRes.rows[0];
                    tokenVersion = Number(row.token_version || 1);
                    if (decoded.role !== 'superadmin') {
                        const val = row.is_active;
                        const activeFlag = !(val === 0 || val === false || val === '0');
                        const endYmd = formatYmd(row.contract_end_date);

                        if (activeFlag && isContractExpired(row)) {
                            isActive = false;
                            rejectMsg = `Su contrato finalizó el ${endYmd} y su cuenta fue suspendida automáticamente. Contacte al administrador.`;
                            await pool.query(
                                `UPDATE users
                                 SET is_active = 0,
                                     token_version = COALESCE(token_version, 1) + 1,
                                     suspended_at = COALESCE(suspended_at, CURRENT_TIMESTAMP),
                                     suspended_reason = 'TERMINACION_CONTRATO',
                                     suspended_by = NULL
                                 WHERE id = $1`,
                                [uid]
                            ).catch(() => {});
                            try {
                                logActivity(uid, row.full_name, row.role || 'user', 'SUSPENSION_AUTOMATICA_CONTRATO', `Sesión revocada automáticamente por terminación de contrato (${endYmd})`, req.ip);
                            } catch (_) {}
                        } else if (!activeFlag) {
                            isActive = false;
                            if (row.suspended_reason === 'TERMINACION_CONTRATO' && endYmd) {
                                rejectMsg = `Su contrato finalizó el ${endYmd} y su cuenta fue suspendida automáticamente. Contacte al administrador.`;
                            }
                        }
                    }
                }
                userActiveCache.set(uid, { active: isActive, tokenVersion, reason: rejectMsg, ts: now });
                if (userActiveCache.size > 1000) userActiveCache.clear();
            }

            if (decoded.tv !== undefined && Number(decoded.tv) !== Number(tokenVersion)) {
                return res.status(401).json({ error: 'Su sesión fue cerrada por seguridad (cambio de contraseña o revocación). Inicie sesión nuevamente.' });
            }

            if (!isActive) {
                return res.status(401).json({ error: rejectMsg });
            }
        }

        // Si el cliente entró con Bearer pero aún no tiene cookie HttpOnly sena_session, emitirla
        // para permitir enlaces directos autenticados a /api/documents/file/:id, /api/ades/view/:id y /uploads/...
        if (source === 'header') {
            const cookies = parseCookies(req.headers?.cookie);
            if (!cookies[SESSION_COOKIE_NAME] && !res.headersSent) {
                setSessionCookie(req, res, token);
            }
        }

        req._authVerified = true;
        next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Sesión expirada. Por favor, inicie sesión nuevamente.' });
        }
        return res.status(401).json({ error: 'Token inválido.' });
    }
};

const requireAdmin = (req, res, next) => {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'superadmin')) {
        return res.status(403).json({ error: 'Acceso denegado. Se requiere rol de administrador.' });
    }
    next();
};

const requireSuperAdmin = (req, res, next) => {
    if (!req.user || req.user.role !== 'superadmin') {
        return res.status(403).json({ error: 'Acceso denegado. Se requiere rol de superadministrador.' });
    }
    next();
};

const resolveOrgDepKey = (orgRow) => {
    if (!orgRow) return null;
    const subCode = String(orgRow.subsection_code || '').trim();
    const secCode = String(orgRow.section_code || '').trim();
    const ctrCode = String(orgRow.center_code || '').trim();
    if (subCode === '9224.4') return '9224.4';
    if (subCode === '9224.2') return '9224.2';
    if (secCode === '681040' || ctrCode === '681040' || Number(orgRow.id) === 9) return '681040';
    if (secCode === '9224') return '9224';
    return secCode || subCode || null;
};

const requireAesAccess = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: 'Acceso no autorizado.' });
        }
        if (req.user.role === 'admin' || req.user.role === 'superadmin') {
            req.aesScope = {
                isAdmin: true,
                orgId: null,
                depKey: null,
                allowedBotKeys: ['9224', '9224.4', '9224.2', '681040', 'VERIFICADOR']
            };
            return next();
        }

        const permRes = await pool.query(
            `SELECT can_view FROM user_module_permissions WHERE user_id = $1 AND module_id = 'cargue-aes' LIMIT 1`,
            [req.user.id]
        );
        if (!permRes.rows?.length || Number(permRes.rows[0].can_view) !== 1) {
            return res.status(403).json({ error: 'Acceso denegado al módulo Cargue AES.' });
        }

        const userRes = await pool.query(
            `SELECT organization_id FROM users WHERE id = $1 LIMIT 1`,
            [req.user.id]
        );
        const orgId = Number(userRes.rows?.[0]?.organization_id || req.user.organization_id || 0);
        if (!orgId) {
            return res.status(403).json({ error: 'Usuario sin dependencia asignada para Cargue AES.' });
        }

        const orgRes = await pool.query(
            `SELECT id, section_code, subsection_code, center_code, section_name, subsection_name
             FROM organization_structure WHERE id = $1 LIMIT 1`,
            [orgId]
        );
        const depKey = resolveOrgDepKey(orgRes.rows?.[0]);
        if (!depKey) {
            return res.status(403).json({ error: 'La dependencia del usuario no tiene robot AES configurado.' });
        }

        req.user.organization_id = orgId;
        req.aesScope = {
            isAdmin: false,
            orgId,
            depKey,
            depName: orgRes.rows[0].subsection_name || orgRes.rows[0].section_name || depKey,
            allowedBotKeys: [depKey, 'VERIFICADOR']
        };
        return next();
    } catch (err) {
        console.error('[REQUIRE-AES-ACCESS] Error:', err.message);
        return res.status(500).json({ error: 'Error verificando permisos de Cargue AES.' });
    }
};

module.exports = {
    SESSION_COOKIE_NAME,
    extractTokenFromRequest,
    verifyJwtToken,
    setSessionCookie,
    clearSessionCookie,
    bumpUserTokenVersion,
    setGlobalSessionMinIat,
    invalidateGlobalMinIatCache,
    requireAuth,
    requireAdmin,
    requireSuperAdmin,
    requireAesAccess,
    resolveOrgDepKey,
    invalidateUserActiveCache,
};
