'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEYS_FILE_PATH = path.join(__dirname, '..', '.security_keys.json');
const DEFAULT_WHITELIST = ['127.0.0.1', '::1', '192.168.8.0/24', '10.2.0.0/24', '10.89.0.0/24'];

let cachedKeys = null;

function normalizeClientIp(rawIp) {
    let ip = String(rawIp || '').trim();
    if (!ip) return 'unknown';
    if (ip.includes(',')) ip = ip.split(',')[0].trim();
    if (ip.startsWith('::ffff:')) ip = ip.slice(7);
    if (ip === '::1') return '::1';
    return ip;
}

function ipv4ToInt(ip) {
    const parts = String(ip).split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function ipMatchesRule(ip, rule) {
    const normIp = normalizeClientIp(ip);
    const normRule = String(rule || '').trim();
    if (!normRule) return false;
    if (normIp === normRule) return true;
    if (normRule === '::1' && (normIp === '127.0.0.1' || normIp === '::1')) return true;
    if (normRule.includes('/')) {
        const [base, bitsStr] = normRule.split('/');
        const bits = Number(bitsStr);
        const ipInt = ipv4ToInt(normIp);
        const baseInt = ipv4ToInt(base);
        if (ipInt !== null && baseInt !== null && Number.isInteger(bits) && bits >= 0 && bits <= 32) {
            const mask = bits === 0 ? 0 : ((0xFFFFFFFF << (32 - bits)) >>> 0);
            return ((ipInt & mask) >>> 0) === ((baseInt & mask) >>> 0);
        }
    }
    return false;
}

function loadOrCreateLocalKeys() {
    if (cachedKeys) return cachedKeys;

    let fileKeys = {};
    try {
        if (fs.existsSync(KEYS_FILE_PATH)) {
            fileKeys = JSON.parse(fs.readFileSync(KEYS_FILE_PATH, 'utf8')) || {};
        }
    } catch (_) {
        fileKeys = {};
    }

    let dirty = false;
    if (!process.env.JWT_SECRET && (!fileKeys.jwtSecret || String(fileKeys.jwtSecret).length < 48)) {
        fileKeys.jwtSecret = crypto.randomBytes(48).toString('hex');
        dirty = true;
    }
    if (!process.env.SECRETS_ENCRYPTION_KEY && (!fileKeys.encryptionKeyHex || String(fileKeys.encryptionKeyHex).length < 64)) {
        fileKeys.encryptionKeyHex = crypto.randomBytes(32).toString('hex');
        dirty = true;
    }

    if (dirty) {
        try {
            fs.writeFileSync(KEYS_FILE_PATH, JSON.stringify({
                ...fileKeys,
                createdAt: fileKeys.createdAt || new Date().toISOString(),
            }, null, 2), { mode: 0o600 });
            try { fs.chmodSync(KEYS_FILE_PATH, 0o600); } catch (_) {}
        } catch (err) {
            console.error('[SECURITY-CONFIG] No se pudo persistir .security_keys.json:', err.message);
        }
    }

    cachedKeys = {
        jwtSecret: process.env.JWT_SECRET || fileKeys.jwtSecret,
        encryptionKeyHex: process.env.SECRETS_ENCRYPTION_KEY || fileKeys.encryptionKeyHex,
        sourceJwt: process.env.JWT_SECRET ? 'env' : 'local_keystore',
        sourceVault: process.env.SECRETS_ENCRYPTION_KEY ? 'env' : 'local_keystore',
    };
    return cachedKeys;
}

function getJwtSecret() {
    return loadOrCreateLocalKeys().jwtSecret;
}

function getLegacyJwtSecrets() {
    if (process.env.ALLOW_LEGACY_JWT !== '1') return [];
    const raw = String(process.env.LEGACY_JWT_SECRETS || '').trim();
    if (!raw) return [];
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

function getEncryptionKeyBuffer() {
    const raw = loadOrCreateLocalKeys().encryptionKeyHex;
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        return Buffer.from(raw, 'hex');
    }
    return crypto.createHash('sha256').update(String(raw)).digest();
}

function getTrustedIpWhitelist() {
    const extra = String(process.env.SECURITY_IP_WHITELIST || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    return Array.from(new Set([...DEFAULT_WHITELIST, ...extra]));
}

function isIpWhitelisted(rawIp) {
    const norm = normalizeClientIp(rawIp);
    const list = getTrustedIpWhitelist();
    return list.some((rule) => ipMatchesRule(norm, rule));
}

function getSecurityKeyStatus() {
    const info = loadOrCreateLocalKeys();
    return {
        jwt_source: info.sourceJwt,
        jwt_hardened: Boolean(info.jwtSecret && String(info.jwtSecret).length >= 48),
        vault_source: info.sourceVault,
        vault_ready: Boolean(info.encryptionKeyHex),
        whitelist_ranges: getTrustedIpWhitelist(),
    };
}

module.exports = {
    normalizeClientIp,
    ipMatchesRule,
    getJwtSecret,
    getLegacyJwtSecrets,
    getEncryptionKeyBuffer,
    getTrustedIpWhitelist,
    isIpWhitelisted,
    getSecurityKeyStatus,
};
