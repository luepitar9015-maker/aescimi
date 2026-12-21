const express = require('express');
const router = express.Router();
const db = require('../database');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const { getCurrentLicenseStatus } = require('../middleware/licenseGuard');

const SECRET_KEY = process.env.JWT_SECRET || 'Aut0m4t1z4d0r2026%*SecretKeySuperSeguraSena2026!#';

const { logActivity } = require('../middleware/auditMiddleware');

// Login
router.post('/login', (req, res) => {
    const { document_no, password } = req.body;
    console.log(`[AUTH] Login attempt for doc: ${document_no}`);

    const cleanDoc = String(document_no || '').trim();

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
            return res.status(500).json({ error: `Error de base de datos: ${err.message}` });
        }
        if (!user) {
            console.warn('[AUTH] User not found');
            try { logActivity(null, 'Invitado', 'anonimo', 'LOGIN_FALLIDO_USUARIO_INEXISTENTE', `Intento de login con documento/correo: ${document_no}`, req.ip); } catch (e) {}
            return res.status(401).json({ error: 'Usuario no encontrado' });
        }

        if (user.is_active === 0 || user.is_active === false || user.is_active === '0') {
            console.warn('[AUTH] User suspended');
            try { logActivity(user.id, user.full_name, user.role, 'LOGIN_FALLIDO_CUENTA_SUSPENDIDA', `Cuenta suspendida intentó ingresar: ${user.full_name}`, req.ip); } catch (e) {}
            return res.status(401).json({ error: 'Su cuenta ha sido suspendida. Contacte al administrador.' });
        }

        console.log(`[AUTH] User found: ${user.full_name}, checking password...`);
        const rawPass = String(password || '');
        const validPassword = bcrypt.compareSync(rawPass, user.password_hash)
            || (rawPass.includes('@') && bcrypt.compareSync(rawPass.trim().toLowerCase(), user.password_hash));
        if (!validPassword) {
            console.warn('[AUTH] Invalid password');
            try { logActivity(user.id, user.full_name, user.role, 'LOGIN_FALLIDO_CONTRASENA_INCORRECTA', `Contraseña incorrecta para: ${user.full_name}`, req.ip); } catch (e) {}
            return res.status(401).json({ error: 'Contraseña incorrecta' });
        }

        // Verificar licencia criptográfica: si está vencida, solo puede ingresar el Superusuario para activarla
        try {
            const licStatus = await getCurrentLicenseStatus();
            if (!licStatus.valid && user.role !== 'superadmin') {
                return res.status(403).json({
                    error: 'Licencia del sistema vencida. Debe ingresar con el Superusuario para activarlo.',
                    licenseExpired: true
                });
            }
        } catch (licErr) {
            console.error('[AUTH] Error checking license on login:', licErr.message);
        }

        console.log('[AUTH] Login successful');
        const token = jwt.sign(
            {
                id: user.id,
                role: user.role,
                name: user.full_name,
                organization_id: user.organization_id || null,
                is_supervisor: Number(user.is_supervisor) === 1 ? 1 : 0,
                supervisor_id: user.supervisor_id || null
            },
            SECRET_KEY,
            { expiresIn: '8h' }
        );

        try { logActivity(user.id, user.full_name, user.role, 'LOGIN_EXITOSO', `Inicio de sesión exitoso`, req.ip); } catch (e) {}

        // Cookie HttpOnly de seguridad para bloquear acceso directo a /api/documents/file/:id o /uploads en perfiles de solo descarga FUID
        if (user.role === 'instructor_fuid') {
            res.setHeader('Set-Cookie', 'sena_fuid_only=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800');
        } else {
            res.setHeader('Set-Cookie', 'sena_fuid_only=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
        }

        res.json({
            token,
            user: {
                id: user.id,
                name: user.full_name,
                role: user.role,
                organization_id: user.organization_id || null,
                is_supervisor: Number(user.is_supervisor) === 1 ? 1 : 0,
                supervisor_id: user.supervisor_id || null,
                contract_number: user.contract_number || null,
                mustChangePassword: user.role === 'instructor_fuid'
                    ? false
                    : (user.must_change_password === 1 || user.must_change_password === true)
            }
        });
    });
});

// Register (Admin only)
router.post('/register', requireAuth, requireAdmin, (req, res) => {
    const { full_name, area, position, document_no, password, email } = req.body;

    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(password, salt);

    const stmt = db.prepare("INSERT INTO users (full_name, area, position, document_no, password_hash, email) VALUES (?, ?, ?, ?, ?, ?)");

    stmt.run(full_name, area, position, document_no, hash, email, function (err) {
        if (err) {
            return res.status(400).json({ error: 'Error registrando usuario (posible duplicado)' });
        }
        res.json({ message: 'Usuario registrado exitosamente', id: this.lastID });
    });
    stmt.finalize();
});

module.exports = router;
