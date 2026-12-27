const express = require('express');
const router = express.Router();
const db = require('../database');
const pool = db.pool;
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const { isSensitiveSettingKey, encryptSecret } = require('../utils/cryptoVault');

const BLOCKED_READ_KEYS = new Set(['system_license_token']);
const isSecurityInternalKey = (key) => String(key || '').startsWith('security_');

// Crear tabla al arrancar si no existe
(async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS system_settings (
                key   TEXT PRIMARY KEY NOT NULL,
                value TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
    } catch (e) {
        console.warn('[Settings] Tabla system_settings:', e.message);
    }
})();

// GET /api/settings/all — solo administradores, enmascarando secretos en reposo
router.get('/all', requireAuth, requireAdmin, async (req, res) => {
    try {
        const result = await pool.query('SELECT key, value FROM system_settings');
        const settings = {};
        result.rows.forEach((row) => {
            if (BLOCKED_READ_KEYS.has(row.key) || isSecurityInternalKey(row.key)) return;
            if (isSensitiveSettingKey(row.key)) {
                settings[row.key] = '';
                settings[`__has_${row.key}`] = Boolean(row.value && String(row.value).trim());
            } else {
                settings[row.key] = row.value;
            }
        });
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: 'Error al obtener configuraciones.' });
    }
});

// GET /api/settings/:key
router.get('/:key', requireAuth, async (req, res) => {
    const key = String(req.params.key || '').trim();
    if (BLOCKED_READ_KEYS.has(key) || isSecurityInternalKey(key)) {
        return res.status(403).json({ error: 'Acceso denegado a esta clave interna.' });
    }

    const isAdmin = req.user && (req.user.role === 'admin' || req.user.role === 'superadmin');
    const isAllowedNonAdminKey = ['storage_path', 'ades_url'].includes(key);
    if (!isAdmin && !isAllowedNonAdminKey && !isSensitiveSettingKey(key)) {
        return res.status(403).json({ error: 'Acceso denegado. Se requiere rol de administrador.' });
    }
    if (isSensitiveSettingKey(key) && !isAdmin) {
        return res.status(403).json({ error: 'Acceso denegado a secretos del sistema.' });
    }

    try {
        const result = await pool.query('SELECT value FROM system_settings WHERE key = $1', [key]);
        const rawVal = result.rows[0] ? result.rows[0].value : null;
        if (isSensitiveSettingKey(key)) {
            return res.json({ value: '', hasValue: Boolean(rawVal && String(rawVal).trim()) });
        }
        res.json({ value: rawVal });
    } catch (err) {
        res.status(500).json({ error: 'Error al obtener configuración.' });
    }
});

// POST /api/settings — guardar setting (secretos cifrados AES-256-GCM)
router.post('/', requireAuth, async (req, res) => {
    const { key, value } = req.body || {};
    if (!key) return res.status(400).json({ error: 'Key is required' });
    const cleanKey = String(key).trim();

    if (cleanKey === 'system_expiration_date' || cleanKey === 'system_license_token' || isSecurityInternalKey(cleanKey)) {
        return res.status(403).json({ error: 'Acceso denegado. Esta clave está protegida por el sistema de seguridad.' });
    }

    const isAesKey = ['ades_url', 'ades_username', 'ades_password'].includes(cleanKey);
    const isAdmin = req.user && (req.user.role === 'admin' || req.user.role === 'superadmin');

    if (!isAesKey && !isAdmin) {
        return res.status(403).json({ error: 'Acceso denegado. Se requiere rol de administrador.' });
    }

    try {
        const isSensitive = isSensitiveSettingKey(cleanKey);
        if (isSensitive && (!value || String(value).trim() === '' || String(value).trim() === '********')) {
            return res.json({ message: 'Secreto conservado sin cambios', key: cleanKey, unchanged: true });
        }
        const storedValue = isSensitive ? encryptSecret(String(value)) : value;

        await pool.query(
            `INSERT INTO system_settings (key, value)
             VALUES ($1, $2)
             ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
            [cleanKey, storedValue]
        );
        res.json({
            message: 'Setting updated successfully',
            key: cleanKey,
            value: isSensitive ? '' : value,
            encrypted: isSensitive,
        });
    } catch (err) {
        res.status(500).json({ error: 'Error al guardar configuración.' });
    }
});

module.exports = router;
