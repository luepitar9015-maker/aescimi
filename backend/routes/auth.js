const express = require('express');
const router = express.Router();
const db = require('../database');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
    requireAuth,
    requireAdmin,
    invalidateUserActiveCache,
    setSessionCookie,
    clearSessionCookie,
} = require('../middleware/authMiddleware');
const { getCurrentLicenseStatus } = require('../middleware/licenseGuard');
const { isContractExpired, formatYmd } = require('../utils/userLifecycle');
const { getJwtSecret, normalizeClientIp } = require('../utils/securityConfig');
const {
    checkLoginLockout,
    recordLoginFailure,
    clearLoginFailures,
    recordSecurityEvent,
} = require('../middleware/securityShield');
const { logActivity } = require('../middleware/auditMiddleware');

const GENERIC_AUTH_ERROR = 'Credenciales inválidas. Verifique su documento/correo y contraseña.';

// Login con anti-enumeración y bloqueo progresivo por IP + cuenta
router.post('/login', (req, res) => {
    const { document_no, password } = req.body || {};
    const cleanDoc = String(document_no || '').trim();
    const rawPass = String(password || '');
    const clientIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);

    if (!cleanDoc || !rawPass) {
        return res.status(400).json({ error: 'Ingrese su documento/correo y contraseña.' });
    }

    const lock = checkLoginLockout(clientIp, cleanDoc);
    if (lock.locked) {
        recordSecurityEvent({
            event_type: 'LOGIN_BLOQUEADO_FUERZA_BRUTA',
            severity: 'HIGH',
            ip_address: clientIp,
            method: req.method,
            path: req.originalUrl,
            user_agent: req.headers['user-agent'],
            payload_snippet: `Cuenta bloqueada temporalmente: ${cleanDoc} (${lock.minutesRemaining} min restantes)`,
            action_taken: 'rejected_429_lockout',
        });
        return res.status(429).json({
            error: `Demasiados intentos fallidos. Intente nuevamente en ${lock.minutesRemaining} minuto(s) o contacte al administrador.`,
        });
    }

    db.get(
        `SELECT * FROM users
         WHERE TRIM(document_no::text) = ?
            OR (email IS NOT NULL AND TRIM(email) <> '' AND LOWER(TRIM(email)) = LOWER(?))
         ORDER BY CASE WHEN TRIM(document_no::text) = ? THEN 0 ELSE 1 END, id ASC
         LIMIT 1`,
        [cleanDoc, cleanDoc, cleanDoc],
        async (err, user) => {
            if (err) {
                console.error('[AUTH] DB Error:', err);
                return res.status(500).json({ error: 'Error interno al verificar credenciales.' });
            }

            // Verificar contraseña siempre que exista el usuario; responder mensaje genérico si no existe o no coincide
            if (!user) {
                const fail = recordLoginFailure(clientIp, cleanDoc, req);
                try { logActivity(null, 'Invitado', 'anonimo', 'LOGIN_FALLIDO_USUARIO_INEXISTENTE', `Intento fallido #${fail.count} con: ${cleanDoc}`, clientIp); } catch (_) {}
                return res.status(fail.lockedMinutes ? 429 : 401).json({
                    error: fail.lockedMinutes
                        ? `Demasiados intentos fallidos. Acceso bloqueado temporalmente por ${fail.lockedMinutes} minutos.`
                        : GENERIC_AUTH_ERROR,
                });
            }

            const validPassword = bcrypt.compareSync(rawPass, user.password_hash)
                || (rawPass.includes('@') && bcrypt.compareSync(rawPass.trim().toLowerCase(), user.password_hash));

            if (!validPassword) {
                const fail = recordLoginFailure(clientIp, cleanDoc, req);
                try { logActivity(user.id, user.full_name, user.role, 'LOGIN_FALLIDO_CONTRASENA_INCORRECTA', `Intento fallido #${fail.count} para: ${user.full_name}`, clientIp); } catch (_) {}
                return res.status(fail.lockedMinutes ? 429 : 401).json({
                    error: fail.lockedMinutes
                        ? `Demasiados intentos fallidos. Acceso bloqueado temporalmente por ${fail.lockedMinutes} minutos.`
                        : GENERIC_AUTH_ERROR,
                });
            }

            const endYmd = formatYmd(user.contract_end_date);
            if (isContractExpired(user)) {
                db.run(
                    `UPDATE users
                     SET is_active = 0,
                         token_version = COALESCE(token_version, 1) + 1,
                         suspended_at = COALESCE(suspended_at, CURRENT_TIMESTAMP),
                         suspended_reason = 'TERMINACION_CONTRATO',
                         suspended_by = NULL
                     WHERE id = ?`,
                    [user.id],
                    () => {}
                );
                invalidateUserActiveCache([user.id]);
                try { logActivity(user.id, user.full_name, user.role, 'LOGIN_FALLIDO_CONTRATO_TERMINADO', `Intento de ingreso con contrato finalizado el ${endYmd}`, clientIp); } catch (_) {}
                return res.status(401).json({ error: `Su contrato finalizó el ${endYmd} y su cuenta fue suspendida automáticamente. Contacte al administrador.` });
            }

            if (user.is_active === 0 || user.is_active === false || user.is_active === '0') {
                if (user.suspended_reason === 'TERMINACION_CONTRATO' && endYmd) {
                    try { logActivity(user.id, user.full_name, user.role, 'LOGIN_FALLIDO_CONTRATO_TERMINADO', `Cuenta suspendida por terminación de contrato (${endYmd}) intentó ingresar`, clientIp); } catch (_) {}
                    return res.status(401).json({ error: `Su contrato finalizó el ${endYmd} y su cuenta fue suspendida automáticamente. Contacte al administrador.` });
                }
                try { logActivity(user.id, user.full_name, user.role, 'LOGIN_FALLIDO_CUENTA_SUSPENDIDA', `Cuenta suspendida intentó ingresar: ${user.full_name}`, clientIp); } catch (_) {}
                return res.status(401).json({ error: 'Su cuenta ha sido suspendida. Contacte al administrador.' });
            }

            // Verificar licencia criptográfica
            try {
                const licStatus = await getCurrentLicenseStatus();
                if (!licStatus.valid && user.role !== 'superadmin') {
                    return res.status(403).json({
                        error: 'Licencia del sistema vencida. Debe ingresar con el Superusuario para activarlo.',
                        licenseExpired: true,
                    });
                }
            } catch (licErr) {
                console.error('[AUTH] Error checking license on login:', licErr.message);
            }

            clearLoginFailures(clientIp, cleanDoc);
            const tokenVersion = Number(user.token_version || 1);
            const token = jwt.sign(
                {
                    id: user.id,
                    role: user.role,
                    user_type: user.user_type || null,
                    name: user.full_name,
                    organization_id: user.organization_id || null,
                    is_supervisor: Number(user.is_supervisor) === 1 ? 1 : 0,
                    supervisor_id: user.supervisor_id || null,
                    tv: tokenVersion,
                },
                getJwtSecret(),
                { expiresIn: '8h' }
            );

            try { logActivity(user.id, user.full_name, user.role, 'LOGIN_EXITOSO', 'Inicio de sesión exitoso', clientIp); } catch (_) {}

            setSessionCookie(req, res, token, 28800);
            const isHttps = Boolean(req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https');
            const secFlag = isHttps ? '; Secure' : '';
            const existingCookies = res.getHeader('Set-Cookie');
            const fuidCookie = user.role === 'instructor_fuid'
                ? `sena_fuid_only=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800${secFlag}`
                : `sena_fuid_only=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secFlag}`;
            res.setHeader('Set-Cookie', Array.isArray(existingCookies) ? [...existingCookies, fuidCookie] : [String(existingCookies || ''), fuidCookie].filter(Boolean));

            res.json({
                token,
                user: {
                    id: user.id,
                    name: user.full_name,
                    role: user.role,
                    user_type: user.user_type || null,
                    organization_id: user.organization_id || null,
                    is_supervisor: Number(user.is_supervisor) === 1 ? 1 : 0,
                    supervisor_id: user.supervisor_id || null,
                    contract_number: user.contract_number || null,
                    contract_start_date: formatYmd(user.contract_start_date),
                    contract_end_date: endYmd,
                    mustChangePassword: user.role === 'instructor_fuid'
                        ? false
                        : (user.must_change_password === 1 || user.must_change_password === true),
                },
            });
        }
    );
});

// Logout: limpia cookies HttpOnly y audita cierre
router.post('/logout', (req, res) => {
    clearSessionCookie(req, res);
    if (req.user) {
        try {
            logActivity(req.user.id, req.user.name, req.user.role, 'LOGOUT', 'Cierre de sesión', normalizeClientIp(req.ip));
        } catch (_) {}
    }
    res.json({ success: true, message: 'Sesión cerrada correctamente.' });
});

// Register (Admin only)
router.post('/register', requireAuth, requireAdmin, (req, res) => {
    const { full_name, area, position, document_no, password, email } = req.body || {};
    if (!password || String(password).length < 8) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
    }

    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(String(password), salt);

    const stmt = db.prepare('INSERT INTO users (full_name, area, position, document_no, password_hash, email) VALUES (?, ?, ?, ?, ?, ?)');
    stmt.run(full_name, area, position, document_no, hash, email, function (err) {
        if (err) {
            return res.status(400).json({ error: 'Error registrando usuario (posible duplicado)' });
        }
        res.json({ message: 'Usuario registrado exitosamente', id: this.lastID });
    });
    stmt.finalize();
});

module.exports = router;
