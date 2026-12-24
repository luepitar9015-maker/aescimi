const jwt = require('jsonwebtoken');
const { pool } = require('../database_pg');
const { isContractExpired, formatYmd } = require('../utils/userLifecycle');
const { logActivity } = require('./auditMiddleware');

const JWT_SECRET = process.env.JWT_SECRET || 'Aut0m4t1z4d0r2026%*SecretKeySuperSeguraSena2026!#';

// Caché ligera (TTL 5s) para revocación inmediata de sesiones suspendidas sin saturar PostgreSQL
const USER_ACTIVE_TTL_MS = 5000;
const userActiveCache = new Map(); // userId -> { active: boolean, ts: number }

const invalidateUserActiveCache = (userIds = []) => {
    for (const id of userIds) {
        userActiveCache.delete(Number(id));
    }
};

/**
 * requireAuth - Verifica que la petición tenga un JWT válido y que la cuenta siga activa.
 * Retorna 401 si no hay token, es inválido/expirado o la cuenta fue suspendida.
 */
const requireAuth = async (req, res, next) => {
    const authHeader = req.headers['authorization'];
    let token = authHeader && authHeader.split(' ')[1];
    if (!token && req.query.token) {
        token = req.query.token;
    }
    console.log(`[AUTH MIDDLEWARE] Path: ${req.path}, Method: ${req.method}, Token: ${token ? 'PRESENT' : 'MISSING'}`);

    if (!token) {
        console.log('[AUTH MIDDLEWARE] REJECTED - Missing token');
        return res.status(401).json({ error: 'Acceso no autorizado. Se requiere autenticación.' });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;

        // Validar en vivo que las cuentas no-superadmin no hayan sido suspendidas ni tengan contrato vencido
        if (decoded && decoded.id && decoded.role !== 'superadmin') {
            const uid = Number(decoded.id);
            const now = Date.now();
            const cached = userActiveCache.get(uid);
            let isActive = true;
            let rejectMsg = 'Su cuenta ha sido suspendida. Contacte al administrador.';

            if (cached && (now - cached.ts) < USER_ACTIVE_TTL_MS) {
                isActive = cached.active;
                if (cached.reason) rejectMsg = cached.reason;
            } else {
                const dbRes = await pool.query(
                    'SELECT is_active, user_type, contract_end_date, full_name, role, suspended_reason FROM users WHERE id = $1 LIMIT 1',
                    [uid]
                );
                if (!dbRes.rows.length) {
                    isActive = false;
                } else {
                    const row = dbRes.rows[0];
                    const val = row.is_active;
                    const activeFlag = !(val === 0 || val === false || val === '0');
                    const endYmd = formatYmd(row.contract_end_date);

                    if (activeFlag && isContractExpired(row)) {
                        isActive = false;
                        rejectMsg = `Su contrato finalizó el ${endYmd} y su cuenta fue suspendida automáticamente. Contacte al administrador.`;
                        await pool.query(
                            `UPDATE users
                             SET is_active = 0,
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
                userActiveCache.set(uid, { active: isActive, reason: rejectMsg, ts: now });
                if (userActiveCache.size > 1000) userActiveCache.clear();
            }

            if (!isActive) {
                console.log(`[AUTH MIDDLEWARE] REJECTED - Suspended/Expired user #${uid}`);
                return res.status(401).json({ error: rejectMsg });
            }
        }

        next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Sesión expirada. Por favor, inicie sesión nuevamente.' });
        }
        return res.status(401).json({ error: 'Token inválido.' });
    }
};

/**
 * requireAdmin - Verifica que el usuario autenticado sea admin o superadmin.
 * Debe usarse DESPUÉS de requireAuth.
 */
const requireAdmin = (req, res, next) => {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'superadmin')) {
        return res.status(403).json({ error: 'Acceso denegado. Se requiere rol de administrador.' });
    }
    next();
};

/**
 * requireSuperAdmin - Verifica que el usuario sea superadmin.
 * Debe usarse DESPUÉS de requireAuth.
 */
const requireSuperAdmin = (req, res, next) => {
    if (!req.user || req.user.role !== 'superadmin') {
        return res.status(403).json({ error: 'Acceso denegado. Se requiere rol de superadministrador.' });
    }
    next();
};

/**
 * resolveOrgDepKey - Mapea una fila de organization_structure a su botKey oficial.
 */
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

/**
 * requireAesAccess - Permite acceso a Cargue AES a administradores o usuarios
 * con permiso explícito 'cargue-aes' en user_module_permissions, aislando su alcance.
 */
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

module.exports = { requireAuth, requireAdmin, requireSuperAdmin, requireAesAccess, resolveOrgDepKey, invalidateUserActiveCache };
