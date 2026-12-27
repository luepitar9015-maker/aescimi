'use strict';

const express = require('express');
const router = express.Router();
const { pool } = require('../database_pg');
const {
    requireAuth,
    requireAdmin,
    requireSuperAdmin,
    bumpUserTokenVersion,
    setGlobalSessionMinIat,
} = require('../middleware/authMiddleware');
const {
    ensureSecuritySchema,
    invalidateBlockedIpCache,
    recordSecurityEvent,
    blockIpAddress,
    listActiveLoginLockouts,
    unlockAccount,
} = require('../middleware/securityShield');
const {
    getSecurityKeyStatus,
    normalizeClientIp,
    isIpWhitelisted,
} = require('../utils/securityConfig');
const {
    isEncrypted,
    isSensitiveSettingKey,
    migratePlaintextSecretsToVault,
} = require('../utils/cryptoVault');

// Todas las rutas del Centro de Seguridad requieren autenticación y rol admin/superadmin
router.use(requireAuth, requireAdmin);

// GET /api/security/overview
router.get('/overview', async (req, res) => {
    try {
        await ensureSecuritySchema(pool);
        const [evStats, blockedStats, vaultRes, orgPassRes, serPassRes] = await Promise.all([
            pool.query(`
                SELECT
                    COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS events_24h,
                    COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS events_7d,
                    COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours' AND event_type LIKE 'WAF_%')::int AS waf_blocked_24h,
                    COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours' AND event_type LIKE 'LOGIN_%')::int AS login_alerts_24h,
                    COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours' AND severity = 'CRITICAL')::int AS critical_24h
                FROM security_events
            `),
            pool.query(`
                SELECT COUNT(*)::int AS active_blocked_ips
                FROM security_blocked_ips
                WHERE active = TRUE AND (expires_at IS NULL OR expires_at > NOW())
            `),
            pool.query('SELECT key, value FROM system_settings'),
            pool.query(`SELECT onbase_pass FROM organization_structure WHERE onbase_pass IS NOT NULL AND TRIM(onbase_pass) <> ''`).catch(() => ({ rows: [] })),
            pool.query(`SELECT onbase_pass FROM trd_series WHERE onbase_pass IS NOT NULL AND TRIM(onbase_pass) <> ''`).catch(() => ({ rows: [] })),
        ]);

        let encryptedCount = 0;
        let plaintextCount = 0;
        for (const r of (vaultRes.rows || [])) {
            if (!isSensitiveSettingKey(r.key) || !r.value || !String(r.value).trim()) continue;
            if (isEncrypted(String(r.value))) encryptedCount++;
            else plaintextCount++;
        }
        for (const r of (orgPassRes.rows || [])) {
            if (isEncrypted(String(r.onbase_pass))) encryptedCount++;
            else plaintextCount++;
        }
        for (const r of (serPassRes.rows || [])) {
            if (isEncrypted(String(r.onbase_pass))) encryptedCount++;
            else plaintextCount++;
        }

        const keyStatus = getSecurityKeyStatus();
        const lockouts = listActiveLoginLockouts();
        const isHttps = Boolean(req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https');

        res.json({
            kpis: {
                ...(evStats.rows[0] || {}),
                active_blocked_ips: blockedStats.rows[0]?.active_blocked_ips || 0,
                active_login_lockouts: lockouts.length,
                vault_encrypted_count: encryptedCount,
                vault_plaintext_count: plaintextCount,
            },
            health: {
                waf_active: true,
                headers_hardened: true,
                cors_strict: true,
                sql_injection_guard: true,
                ssrf_puppeteer_guard: true,
                global_auth_enforced: true,
                uploads_protected: true,
                https_detected: isHttps,
                ...keyStatus,
            },
        });
    } catch (err) {
        console.error('[SECURITY] overview error:', err.message);
        res.status(500).json({ error: 'Error al consultar resumen de seguridad.' });
    }
});

// GET /api/security/events
router.get('/events', async (req, res) => {
    try {
        await ensureSecuritySchema(pool);
        const limit = Math.min(300, Math.max(10, Number(req.query.limit || 100)));
        const severity = String(req.query.severity || '').trim().toUpperCase();
        const type = String(req.query.type || '').trim();
        const ip = String(req.query.ip || '').trim();

        const conds = [];
        const params = [];
        if (severity && severity !== 'ALL') {
            params.push(severity);
            conds.push(`severity = $${params.length}`);
        }
        if (type && type !== 'ALL') {
            params.push(type);
            conds.push(`event_type = $${params.length}`);
        }
        if (ip) {
            params.push(`%${ip}%`);
            conds.push(`ip_address ILIKE $${params.length}`);
        }
        const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(limit);

        const r = await pool.query(
            `SELECT id, event_type, severity, ip_address, user_id, user_name, method, path, user_agent, payload_snippet, action_taken, created_at
             FROM security_events
             ${whereSql}
             ORDER BY created_at DESC
             LIMIT $${params.length}`,
            params
        );
        res.json({ data: r.rows || [] });
    } catch (err) {
        res.status(500).json({ error: 'Error al consultar eventos de seguridad.' });
    }
});

// GET /api/security/blocked-ips
router.get('/blocked-ips', async (_req, res) => {
    try {
        await ensureSecuritySchema(pool);
        const r = await pool.query(`
            SELECT id, ip_address, reason, severity, strikes, blocked_by, blocked_at, expires_at, active
            FROM security_blocked_ips
            WHERE active = TRUE
            ORDER BY blocked_at DESC
            LIMIT 200
        `);
        res.json({
            data: r.rows || [],
            lockouts: listActiveLoginLockouts(),
        });
    } catch (err) {
        res.status(500).json({ error: 'Error al consultar IPs bloqueadas.' });
    }
});

// POST /api/security/block-ip
router.post('/block-ip', async (req, res) => {
    const rawIp = req.body?.ip_address;
    const ip = normalizeClientIp(rawIp);
    const reason = String(req.body?.reason || 'Bloqueo manual por administrador').trim();
    const durationMinutes = Number(req.body?.duration_minutes ?? 60);
    const callerIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);

    if (!ip || ip === 'unknown' || ip.length > 64) {
        return res.status(400).json({ error: 'Dirección IP inválida.' });
    }
    if (ip === callerIp) {
        return res.status(400).json({ error: 'No puede bloquear su propia dirección IP actual.' });
    }
    if (isIpWhitelisted(ip)) {
        return res.status(400).json({ error: `La IP ${ip} pertenece a la lista blanca institucional y no puede bloquearse automáticamente.` });
    }

    try {
        const row = await blockIpAddress(ip, reason, {
            severity: 'HIGH',
            durationMinutes: durationMinutes >= 0 ? durationMinutes : 60,
            blockedBy: req.user?.name || `admin_${req.user?.id}`,
        });
        recordSecurityEvent({
            event_type: 'IP_BLOQUEADA_MANUAL',
            severity: 'HIGH',
            ip_address: ip,
            user_id: req.user?.id,
            user_name: req.user?.name,
            method: 'POST',
            path: '/api/security/block-ip',
            payload_snippet: `Motivo: ${reason} | Duración: ${durationMinutes === 0 ? 'Permanente' : `${durationMinutes} min`}`,
            action_taken: 'manual_ip_ban',
        });
        res.json({ success: true, data: row, message: `IP ${ip} bloqueada correctamente.` });
    } catch (err) {
        res.status(500).json({ error: 'Error bloqueando la IP: ' + err.message });
    }
});

// DELETE /api/security/blocked-ips/:id
router.delete('/blocked-ips/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'ID inválido.' });
    try {
        const r = await pool.query(
            `UPDATE security_blocked_ips SET active = FALSE WHERE id = $1 RETURNING ip_address`,
            [id]
        );
        invalidateBlockedIpCache();
        if (r.rows[0]) {
            recordSecurityEvent({
                event_type: 'IP_DESBLOQUEADA_MANUAL',
                severity: 'LOW',
                ip_address: r.rows[0].ip_address,
                user_id: req.user?.id,
                user_name: req.user?.name,
                method: 'DELETE',
                path: `/api/security/blocked-ips/${id}`,
                payload_snippet: `IP desbloqueada por ${req.user?.name}`,
                action_taken: 'manual_ip_unban',
            });
        }
        res.json({ success: true, message: 'IP desbloqueada correctamente.' });
    } catch (err) {
        res.status(500).json({ error: 'Error desbloqueando la IP.' });
    }
});

// POST /api/security/unlock-account
router.post('/unlock-account', (req, res) => {
    const { account, ip } = req.body || {};
    if (!account && !ip) {
        return res.status(400).json({ error: 'Debe indicar la cuenta o la IP a desbloquear.' });
    }
    const removed = unlockAccount(account, ip);
    recordSecurityEvent({
        event_type: 'CUENTA_DESBLOQUEADA_MANUAL',
        severity: 'LOW',
        ip_address: ip || req.ip,
        user_id: req.user?.id,
        user_name: req.user?.name,
        method: 'POST',
        path: '/api/security/unlock-account',
        payload_snippet: `Cuenta: ${account || '*'} | Bloqueos removidos: ${removed}`,
        action_taken: 'manual_unlock',
    });
    res.json({ success: true, removed, message: `Se liberaron ${removed} bloqueo(s) temporal(es).` });
});

// POST /api/security/revoke-user-sessions/:userId
router.post('/revoke-user-sessions/:userId', async (req, res) => {
    const uid = parseInt(req.params.userId, 10);
    if (Number.isNaN(uid)) return res.status(400).json({ error: 'ID de usuario inválido.' });
    try {
        const tv = await bumpUserTokenVersion(uid);
        recordSecurityEvent({
            event_type: 'SESIONES_USUARIO_REVOCADAS',
            severity: 'MEDIUM',
            ip_address: req.ip,
            user_id: req.user?.id,
            user_name: req.user?.name,
            method: 'POST',
            path: `/api/security/revoke-user-sessions/${uid}`,
            payload_snippet: `token_version incrementado a ${tv} para user #${uid}`,
            action_taken: 'user_sessions_revoked',
        });
        res.json({ success: true, token_version: tv, message: 'Sesiones activas del usuario revocadas inmediatamente.' });
    } catch (err) {
        res.status(500).json({ error: 'Error revocando sesiones.' });
    }
});

// POST /api/security/revoke-all-sessions (solo superadmin)
router.post('/revoke-all-sessions', requireSuperAdmin, async (req, res) => {
    try {
        const minIat = await setGlobalSessionMinIat(Math.floor(Date.now() / 1000) + 1);
        recordSecurityEvent({
            event_type: 'CIERRE_GLOBAL_SESIONES_EMERGENCIA',
            severity: 'CRITICAL',
            ip_address: req.ip,
            user_id: req.user?.id,
            user_name: req.user?.name,
            method: 'POST',
            path: '/api/security/revoke-all-sessions',
            payload_snippet: `security_min_iat actualizado a ${minIat} por ${req.user?.name}`,
            action_taken: 'global_sessions_revoked',
        });
        res.json({ success: true, min_iat: minIat, message: 'Todas las sesiones activas fueron cerradas. Todos los usuarios deberán volver a iniciar sesión.' });
    } catch (err) {
        res.status(500).json({ error: 'Error ejecutando cierre global de sesiones.' });
    }
});

// POST /api/security/migrate-secrets (solo superadmin)
router.post('/migrate-secrets', requireSuperAdmin, async (req, res) => {
    try {
        const summary = await migratePlaintextSecretsToVault(pool);
        recordSecurityEvent({
            event_type: 'BOVEDA_CIFRADO_EJECUTADA',
            severity: 'LOW',
            ip_address: req.ip,
            user_id: req.user?.id,
            user_name: req.user?.name,
            method: 'POST',
            path: '/api/security/migrate-secrets',
            payload_snippet: JSON.stringify(summary),
            action_taken: 'vault_migration_completed',
        });
        res.json({ success: true, summary, message: 'Bóveda criptográfica AES-256-GCM verificada y aplicada.' });
    } catch (err) {
        res.status(500).json({ error: 'Error cifrando secretos en BD: ' + err.message });
    }
});

module.exports = router;
