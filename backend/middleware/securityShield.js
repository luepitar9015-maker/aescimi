'use strict';

const { normalizeClientIp, isIpWhitelisted, getTrustedIpWhitelist } = require('../utils/securityConfig');
const { decryptSecret } = require('../utils/cryptoVault');

let boundPool = null;
const blockedIpCache = new Map(); // ip -> { id, reason, severity, expiresAtMs, blockedBy }
let lastBlockedSyncMs = 0;
const BLOCKED_SYNC_TTL_MS = 15 * 1000;

// Puntuación de amenaza temporal por IP (ventana 15 min)
const threatScoreMap = new Map(); // ip -> { score, firstTs, lastTs, reasons: [] }
const THREAT_WINDOW_MS = 15 * 60 * 1000;
const AUTO_BAN_THRESHOLD = 10;

// Lockout anti-fuerza bruta por (ip|cuenta)
const loginFailMap = new Map(); // key -> { count, firstTs, lockedUntilMs, ip, account, lastTs }
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;

// Cooldown alertas SMTP críticas (15 min)
let lastCriticalAlertMs = 0;
const ALERT_COOLDOWN_MS = 15 * 60 * 1000;

// Firmas WAF compiladas
const PATH_PROBE_PATTERNS = [
    /(?:^|\/)\.(?:env|git|hg|svn|aws|htaccess|htpasswd|ssh|ds_store)(?:\/|$|\?)/i,
    /\/(?:wp-admin|wp-login\.php|wp-content|xmlrpc\.php|phpmyadmin|pma|adminer|boaform|cgi-bin|eval-stdin\.php)(?:\/|$|\?)/i,
    /^\/(?:server-status|actuator)(?:\/|$|\?)/i,
    /(?:\.\.\/|\.\.\\|%2e%2e%2f|%2e%2e%5c|%252e%252e)/i,
    /\/etc\/(?:passwd|shadow|hosts)/i,
    /\/proc\/self\//i,
];

const SQLI_PATTERNS = [
    /\bunion\s+(?:all\s+)?select\b/i,
    /(?:'|"|\b)(?:or|and)\s+1\s*=\s*1\b/i,
    /\bpg_sleep\s*\(/i,
    /\bwaitfor\s+delay\b/i,
    /\bbenchmark\s*\(/i,
    /\binformation_schema\.(?:tables|columns)\b/i,
    /;\s*(?:drop|truncate|alter)\s+table\b/i,
    /\bload_file\s*\(/i,
    /\binto\s+outfile\b/i,
];

const XSS_PATTERNS = [
    /<\s*script\b[^>]*>/i,
    /\bjavascript\s*:/i,
    /\bon(?:error|load|mouseover|focus|click)\s*=\s*["']?\s*(?:alert|confirm|prompt|eval|fetch|window\.location)/i,
    /<\s*iframe\b[^>]*src\s*=\s*["']?javascript:/i,
];

const SCANNER_UA_RE = /\b(sqlmap|nikto|nmap|masscan|zgrab|gobuster|dirbuster|wfuzz|nuclei|acunetix|nessus|openvas|hydra|medusa|arachni)\b/i;

function bindSecurityPool(pool) {
    boundPool = pool;
}

async function ensureSecuritySchema(pool) {
    if (pool) boundPool = pool;
    const p = boundPool;
    if (!p) return;

    await p.query(`
        CREATE TABLE IF NOT EXISTS security_events (
            id SERIAL PRIMARY KEY,
            event_type TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'MEDIUM',
            ip_address TEXT,
            user_id INTEGER,
            user_name TEXT,
            method TEXT,
            path TEXT,
            user_agent TEXT,
            payload_snippet TEXT,
            action_taken TEXT DEFAULT 'logged',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await p.query('CREATE INDEX IF NOT EXISTS idx_sec_events_created_at ON security_events (created_at DESC)').catch(() => {});
    await p.query('CREATE INDEX IF NOT EXISTS idx_sec_events_ip ON security_events (ip_address)').catch(() => {});

    await p.query(`
        CREATE TABLE IF NOT EXISTS security_blocked_ips (
            id SERIAL PRIMARY KEY,
            ip_address TEXT UNIQUE NOT NULL,
            reason TEXT NOT NULL,
            severity TEXT DEFAULT 'HIGH',
            strikes INTEGER DEFAULT 1,
            blocked_by TEXT DEFAULT 'AUTO_WAF',
            blocked_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            expires_at TIMESTAMPTZ,
            active BOOLEAN DEFAULT TRUE
        )
    `);

    await p.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 1').catch(() => {});
    await refreshBlockedIpCache(true);
}

async function refreshBlockedIpCache(force = false) {
    if (!boundPool) return;
    const now = Date.now();
    if (!force && (now - lastBlockedSyncMs) < BLOCKED_SYNC_TTL_MS) return;
    lastBlockedSyncMs = now;
    try {
        const res = await boundPool.query(`
            SELECT id, ip_address, reason, severity, blocked_by, expires_at, strikes
            FROM security_blocked_ips
            WHERE active = TRUE
              AND (expires_at IS NULL OR expires_at > NOW())
        `);
        blockedIpCache.clear();
        for (const r of (res.rows || [])) {
            blockedIpCache.set(normalizeClientIp(r.ip_address), {
                id: r.id,
                reason: r.reason,
                severity: r.severity,
                blockedBy: r.blocked_by,
                strikes: r.strikes,
                expiresAtMs: r.expires_at ? new Date(r.expires_at).getTime() : null,
            });
        }
    } catch (_) {}
}

function invalidateBlockedIpCache() {
    lastBlockedSyncMs = 0;
}

async function maybeSendCriticalEmailAlert(event) {
    if (!boundPool || event.severity !== 'CRITICAL') return;
    const now = Date.now();
    if ((now - lastCriticalAlertMs) < ALERT_COOLDOWN_MS) return;
    lastCriticalAlertMs = now;

    try {
        let nodemailer;
        try { nodemailer = require('nodemailer'); } catch (_) { return; }
        const cfgRes = await boundPool.query(`
            SELECT key, value FROM system_settings
            WHERE key IN ('smtp_host','smtp_port','smtp_user','smtp_pass','aes_confirmation_email','security_alert_email')
        `);
        const cfg = {};
        for (const r of (cfgRes.rows || [])) cfg[r.key] = r.value;
        const to = cfg.security_alert_email || cfg.aes_confirmation_email;
        const host = cfg.smtp_host || process.env.SMTP_HOST;
        const port = Number(cfg.smtp_port || process.env.SMTP_PORT || 587);
        const user = cfg.smtp_user || process.env.SMTP_USER;
        const pass = decryptSecret(cfg.smtp_pass || process.env.SMTP_PASS || '');
        if (!to || !host || !user || !pass) return;

        const transporter = nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: { user, pass },
            connectionTimeout: 8000,
        });
        await transporter.sendMail({
            from: user,
            to,
            subject: `[ALERTA CRÍTICA SEGURIDAD] ${event.event_type} - IP ${event.ip_address}`,
            text: [
                'El sistema de seguridad del Automatizador SENA detectó un evento crítico:',
                `Tipo: ${event.event_type}`,
                `Severidad: ${event.severity}`,
                `IP origen: ${event.ip_address}`,
                `Ruta: ${event.method || ''} ${event.path || ''}`,
                `Acción tomada: ${event.action_taken}`,
                `Detalle: ${event.payload_snippet || ''}`,
                `Fecha: ${new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' })}`,
            ].join('\n'),
        });
    } catch (_) {}
}

function recordSecurityEvent(evt = {}) {
    const clean = {
        event_type: String(evt.event_type || 'SECURITY_EVENT').slice(0, 80),
        severity: String(evt.severity || 'MEDIUM').toUpperCase().slice(0, 16),
        ip_address: normalizeClientIp(evt.ip_address),
        user_id: evt.user_id ? Number(evt.user_id) : null,
        user_name: evt.user_name ? String(evt.user_name).slice(0, 120) : null,
        method: evt.method ? String(evt.method).slice(0, 12) : null,
        path: evt.path ? String(evt.path).slice(0, 260) : null,
        user_agent: evt.user_agent ? String(evt.user_agent).slice(0, 260) : null,
        payload_snippet: evt.payload_snippet ? String(evt.payload_snippet).slice(0, 320) : null,
        action_taken: String(evt.action_taken || 'logged').slice(0, 80),
    };

    if (boundPool) {
        boundPool.query(
            `INSERT INTO security_events (
                event_type, severity, ip_address, user_id, user_name,
                method, path, user_agent, payload_snippet, action_taken
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
                clean.event_type, clean.severity, clean.ip_address, clean.user_id, clean.user_name,
                clean.method, clean.path, clean.user_agent, clean.payload_snippet, clean.action_taken,
            ]
        ).catch(() => {});
    }

    if (clean.severity === 'CRITICAL') {
        maybeSendCriticalEmailAlert(clean).catch(() => {});
    }
    return clean;
}

async function blockIpAddress(ipRaw, reason, { severity = 'HIGH', durationMinutes = 30, blockedBy = 'AUTO_WAF' } = {}) {
    const ip = normalizeClientIp(ipRaw);
    if (!ip || ip === 'unknown') return null;

    const expiresAt = durationMinutes && durationMinutes > 0
        ? new Date(Date.now() + durationMinutes * 60 * 1000)
        : null;

    if (boundPool) {
        const r = await boundPool.query(
            `INSERT INTO security_blocked_ips (ip_address, reason, severity, strikes, blocked_by, blocked_at, expires_at, active)
             VALUES ($1,$2,$3,1,$4,CURRENT_TIMESTAMP,$5,TRUE)
             ON CONFLICT (ip_address) DO UPDATE SET
                reason = EXCLUDED.reason,
                severity = EXCLUDED.severity,
                strikes = security_blocked_ips.strikes + 1,
                blocked_by = EXCLUDED.blocked_by,
                blocked_at = CURRENT_TIMESTAMP,
                expires_at = CASE
                    WHEN security_blocked_ips.strikes >= 2 AND EXCLUDED.blocked_by = 'AUTO_WAF'
                        THEN CURRENT_TIMESTAMP + INTERVAL '24 hours'
                    ELSE EXCLUDED.expires_at
                END,
                active = TRUE
             RETURNING *`,
            [ip, String(reason).slice(0, 300), severity, blockedBy, expiresAt]
        );
        const row = r.rows[0];
        blockedIpCache.set(ip, {
            id: row.id,
            reason: row.reason,
            severity: row.severity,
            blockedBy: row.blocked_by,
            strikes: row.strikes,
            expiresAtMs: row.expires_at ? new Date(row.expires_at).getTime() : null,
        });
        return row;
    }

    blockedIpCache.set(ip, {
        id: null,
        reason,
        severity,
        blockedBy,
        strikes: 1,
        expiresAtMs: expiresAt ? expiresAt.getTime() : null,
    });
    return { ip_address: ip, reason, severity, blocked_by: blockedBy, expires_at: expiresAt };
}

async function addThreatScoreAndMaybeBan(ip, points, reason, req, eventType, severity, snippet) {
    const normIp = normalizeClientIp(ip);
    const whitelisted = isIpWhitelisted(normIp);

    if (whitelisted) {
        recordSecurityEvent({
            event_type: eventType,
            severity,
            ip_address: normIp,
            user_id: req?.user?.id || null,
            user_name: req?.user?.name || null,
            method: req?.method,
            path: req?.originalUrl || req?.path,
            user_agent: req?.headers?.['user-agent'],
            payload_snippet: snippet,
            action_taken: 'blocked_request_whitelisted_ip',
        });
        return { banned: false, whitelisted: true };
    }

    const now = Date.now();
    let entry = threatScoreMap.get(normIp);
    if (!entry || (now - entry.firstTs) > THREAT_WINDOW_MS) {
        entry = { score: 0, firstTs: now, lastTs: now, reasons: [] };
    }
    entry.score += points;
    entry.lastTs = now;
    if (entry.reasons.length < 5) entry.reasons.push(reason);
    threatScoreMap.set(normIp, entry);
    if (threatScoreMap.size > 5000) threatScoreMap.clear();

    let banned = false;
    if (entry.score >= AUTO_BAN_THRESHOLD) {
        banned = true;
        await blockIpAddress(normIp, `Auto-ban WAF (score ${entry.score}): ${entry.reasons.join('; ')}`, {
            severity: severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
            durationMinutes: 30,
            blockedBy: 'AUTO_WAF',
        }).catch(() => {});
        threatScoreMap.delete(normIp);
    }

    recordSecurityEvent({
        event_type: eventType,
        severity: banned ? 'CRITICAL' : severity,
        ip_address: normIp,
        user_id: req?.user?.id || null,
        user_name: req?.user?.name || null,
        method: req?.method,
        path: req?.originalUrl || req?.path,
        user_agent: req?.headers?.['user-agent'],
        payload_snippet: snippet,
        action_taken: banned ? 'blocked_and_auto_banned_ip' : 'blocked_request',
    });

    return { banned, whitelisted: false };
}

function collectInspectableStrings(obj, out = [], depth = 0) {
    if (depth > 3 || out.length >= 40 || obj === null || obj === undefined) return out;
    if (typeof obj === 'string') {
        if (obj.length > 0 && obj.length <= 2000) out.push(obj);
        return out;
    }
    if (Array.isArray(obj)) {
        for (const item of obj.slice(0, 20)) collectInspectableStrings(item, out, depth + 1);
        return out;
    }
    if (typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj).slice(0, 30)) {
            if (/password|token|base64|content|html|template|image|frame|file/i.test(k)) continue;
            if (typeof v === 'string') out.push(v);
            else if (typeof v === 'object') collectInspectableStrings(v, out, depth + 1);
        }
    }
    return out;
}

function inspectRequestForAttack(req) {
    const rawUrl = String(req.originalUrl || req.url || '');
    let decodedUrl = rawUrl;
    try { decodedUrl = decodeURIComponent(rawUrl); } catch (_) {}
    const ua = String(req.headers?.['user-agent'] || '');

    // 1. Escáneres maliciosos por User-Agent
    if (SCANNER_UA_RE.test(ua)) {
        return {
            eventType: 'WAF_SCANNER_BOT',
            severity: 'CRITICAL',
            points: 10,
            reason: `Escáner detectado (${ua.slice(0, 40)})`,
            snippet: ua.slice(0, 180),
        };
    }

    // 2. Path probing / Path traversal
    for (const rx of PATH_PROBE_PATTERNS) {
        if (rx.test(rawUrl) || rx.test(decodedUrl)) {
            return {
                eventType: 'WAF_PATH_PROBE',
                severity: 'HIGH',
                points: 10,
                reason: `Intento de ruta prohibida / traversal`,
                snippet: decodedUrl.slice(0, 180),
            };
        }
    }

    // 3. SQLi & XSS en query params y URL
    const valuesToScan = [decodedUrl];
    if (req.query && typeof req.query === 'object') {
        collectInspectableStrings(req.query, valuesToScan);
    }
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
        const pathLower = String(req.path || '').toLowerCase();
        // Omitir inspección de body en endpoints de plantillas/automatización/documentos que legítimamente llevan texto libre
        const skipBody = pathLower.startsWith('/api/generate-letters')
            || pathLower.startsWith('/api/ai/')
            || pathLower.startsWith('/api/automation/')
            || pathLower.startsWith('/api/sharepoint-')
            || pathLower.startsWith('/api/deserciones/');
        if (!skipBody) {
            collectInspectableStrings(req.body, valuesToScan);
        }
    }

    for (const str of valuesToScan) {
        for (const rx of SQLI_PATTERNS) {
            if (rx.test(str)) {
                return {
                    eventType: 'WAF_SQLI_ATTEMPT',
                    severity: 'CRITICAL',
                    points: 10,
                    reason: 'Firma SQL Injection detectada',
                    snippet: str.slice(0, 180),
                };
            }
        }
        for (const rx of XSS_PATTERNS) {
            if (rx.test(str)) {
                return {
                    eventType: 'WAF_XSS_ATTEMPT',
                    severity: 'HIGH',
                    points: 5,
                    reason: 'Firma XSS detectada',
                    snippet: str.slice(0, 180),
                };
            }
        }
    }

    return null;
}

function securityHeadersMiddleware(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-XSS-Protection', '0');

    const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
    if (isHttps) {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' ws: wss:; frame-src 'self' blob: data:; object-src 'self' blob:; frame-ancestors 'self'"
    );
    next();
}

function buildCorsOptions() {
    const extraOrigins = String(process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    const frontendUrl = process.env.FRONTEND_URL ? String(process.env.FRONTEND_URL).trim() : null;
    if (frontendUrl && !extraOrigins.includes(frontendUrl)) extraOrigins.push(frontendUrl);

    const trustedPatterns = [
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
        /^https?:\/\/10\.\d+\.\d+\.\d+(:\d+)?$/i,
        /^https?:\/\/192\.168\.\d+\.\d+(:\d+)?$/i,
        /^https?:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+(:\d+)?$/i,
        /^https:\/\/([a-z0-9-]+\.)*sena\.edu\.co(:\d+)?$/i,
    ];

    return {
        credentials: true,
        origin(origin, callback) {
            if (!origin) return callback(null, true); // same-origin / server-to-server
            if (extraOrigins.includes(origin)) return callback(null, true);
            if (trustedPatterns.some((rx) => rx.test(origin))) return callback(null, true);
            recordSecurityEvent({
                event_type: 'CORS_BLOCKED',
                severity: 'LOW',
                ip_address: 'origin',
                payload_snippet: `Origin rechazado: ${origin}`,
                action_taken: 'cors_rejected',
            });
            return callback(new Error('Origen no autorizado por política CORS.'));
        },
    };
}

async function wafAndIpBlockMiddleware(req, res, next) {
    const ip = normalizeClientIp(req.ip || req.socket?.remoteAddress);
    await refreshBlockedIpCache(false);

    // 1. Verificar bloqueo de IP persistente (respetando whitelist)
    if (!isIpWhitelisted(ip)) {
        const blocked = blockedIpCache.get(ip);
        if (blocked) {
            if (blocked.expiresAtMs && Date.now() > blocked.expiresAtMs) {
                blockedIpCache.delete(ip);
            } else {
                return res.status(403).json({
                    error: 'Acceso bloqueado temporalmente por el sistema de seguridad.',
                });
            }
        }
    }

    // 2. Omitir inspección de activos estáticos normales de Vite
    const reqPath = String(req.path || '');
    if (/\.(?:js|mjs|css|png|jpg|jpeg|gif|svg|ico|woff2?|ttf|map)$/i.test(reqPath) && !reqPath.includes('..')) {
        return next();
    }

    // 3. Inspección WAF
    const hit = inspectRequestForAttack(req);
    if (hit) {
        await addThreatScoreAndMaybeBan(ip, hit.points, hit.reason, req, hit.eventType, hit.severity, hit.snippet);
        return res.status(403).json({
            error: 'Solicitud bloqueada por el escudo de seguridad (WAF).',
        });
    }

    next();
}

// ============================================================================
// ANTI-FUERZA BRUTA DE LOGIN (bloqueo progresivo por IP + cuenta)
// ============================================================================
function getLockKey(ip, account) {
    return `${normalizeClientIp(ip)}|${String(account || '').trim().toLowerCase()}`;
}

function checkLoginLockout(ip, account) {
    const key = getLockKey(ip, account);
    const entry = loginFailMap.get(key);
    if (!entry) return { locked: false, minutesRemaining: 0 };
    const now = Date.now();
    if (entry.lockedUntilMs && entry.lockedUntilMs > now) {
        return {
            locked: true,
            minutesRemaining: Math.max(1, Math.ceil((entry.lockedUntilMs - now) / 60000)),
            count: entry.count,
        };
    }
    if ((now - entry.firstTs) > LOGIN_FAIL_WINDOW_MS && (!entry.lockedUntilMs || entry.lockedUntilMs <= now)) {
        loginFailMap.delete(key);
    }
    return { locked: false, minutesRemaining: 0 };
}

function recordLoginFailure(ip, account, req) {
    const normIp = normalizeClientIp(ip);
    const normAcc = String(account || '').trim().toLowerCase();
    const key = getLockKey(normIp, normAcc);
    const now = Date.now();
    let entry = loginFailMap.get(key);
    if (!entry || ((now - entry.firstTs) > LOGIN_FAIL_WINDOW_MS && (!entry.lockedUntilMs || entry.lockedUntilMs <= now))) {
        entry = { count: 0, firstTs: now, lockedUntilMs: null, ip: normIp, account: normAcc, lastTs: now };
    }
    entry.count += 1;
    entry.lastTs = now;

    let lockedMinutes = 0;
    let severity = 'MEDIUM';
    if (entry.count >= 10) {
        lockedMinutes = 60;
        entry.lockedUntilMs = now + 60 * 60 * 1000;
        severity = 'CRITICAL';
    } else if (entry.count >= 5) {
        lockedMinutes = 15;
        entry.lockedUntilMs = now + 15 * 60 * 1000;
        severity = 'HIGH';
    }
    loginFailMap.set(key, entry);
    if (loginFailMap.size > 5000) loginFailMap.clear();

    recordSecurityEvent({
        event_type: lockedMinutes > 0 ? 'LOGIN_LOCKOUT_ACTIVADO' : 'LOGIN_FALLIDO',
        severity,
        ip_address: normIp,
        method: req?.method || 'POST',
        path: req?.originalUrl || '/api/auth/login',
        user_agent: req?.headers?.['user-agent'],
        payload_snippet: `Cuenta: ${normAcc || '(vacío)'} | Intento #${entry.count}${lockedMinutes ? ` | Bloqueado ${lockedMinutes} min` : ''}`,
        action_taken: lockedMinutes > 0 ? `account_locked_${lockedMinutes}m` : 'failed_attempt_logged',
    });

    return { count: entry.count, lockedMinutes };
}

function clearLoginFailures(ip, account) {
    loginFailMap.delete(getLockKey(ip, account));
}

function listActiveLoginLockouts() {
    const now = Date.now();
    const out = [];
    for (const [key, entry] of loginFailMap.entries()) {
        if (entry.lockedUntilMs && entry.lockedUntilMs > now) {
            out.push({
                key,
                ip_address: entry.ip,
                account: entry.account,
                attempts: entry.count,
                locked_until: new Date(entry.lockedUntilMs).toISOString(),
                minutes_remaining: Math.max(1, Math.ceil((entry.lockedUntilMs - now) / 60000)),
            });
        }
    }
    return out;
}

function unlockAccount(account, ip = null) {
    const normAcc = String(account || '').trim().toLowerCase();
    const normIp = ip ? normalizeClientIp(ip) : null;
    let removed = 0;
    for (const [key, entry] of loginFailMap.entries()) {
        const matchAcc = !normAcc || entry.account === normAcc;
        const matchIp = !normIp || entry.ip === normIp;
        if (matchAcc && matchIp) {
            loginFailMap.delete(key);
            removed++;
        }
    }
    return removed;
}

module.exports = {
    bindSecurityPool,
    ensureSecuritySchema,
    refreshBlockedIpCache,
    invalidateBlockedIpCache,
    recordSecurityEvent,
    blockIpAddress,
    securityHeadersMiddleware,
    buildCorsOptions,
    wafAndIpBlockMiddleware,
    inspectRequestForAttack,
    checkLoginLockout,
    recordLoginFailure,
    clearLoginFailures,
    listActiveLoginLockouts,
    unlockAccount,
    getTrustedIpWhitelist,
};
