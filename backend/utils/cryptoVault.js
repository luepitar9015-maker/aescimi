'use strict';

const crypto = require('crypto');
const { getEncryptionKeyBuffer } = require('./securityConfig');

const ENC_PREFIX = 'enc:v1:';
const SENSITIVE_KEY_RE = /(password|pass|secret|token|api[_-]?key|private[_-]?key|jwt)/i;
const EXCLUDED_SETTING_KEYS = new Set(['system_license_token']);

function isEncrypted(val) {
    return typeof val === 'string' && val.startsWith(ENC_PREFIX);
}

function isSensitiveSettingKey(key) {
    const k = String(key || '').trim();
    if (!k) return false;
    if (EXCLUDED_SETTING_KEYS.has(k)) return false;
    return SENSITIVE_KEY_RE.test(k);
}

function encryptSecret(plaintext) {
    if (plaintext === null || plaintext === undefined) return plaintext;
    const str = String(plaintext);
    if (!str.trim()) return str;
    if (isEncrypted(str)) return str;

    const key = getEncryptionKeyBuffer();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${ENC_PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptSecret(stored) {
    if (stored === null || stored === undefined) return '';
    const str = String(stored);
    if (!str) return '';
    if (!isEncrypted(str)) return str; // Compatibilidad transparente con valores legados

    const rest = str.slice(ENC_PREFIX.length);
    const parts = rest.split(':');
    if (parts.length !== 3) return '';
    try {
        const key = getEncryptionKeyBuffer();
        const iv = Buffer.from(parts[0], 'base64');
        const authTag = Buffer.from(parts[1], 'base64');
        const data = Buffer.from(parts[2], 'base64');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(authTag);
        return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch (err) {
        console.error('[CRYPTO-VAULT] Error descifrando secreto (verifique SECRETS_ENCRYPTION_KEY):', err.message);
        return '';
    }
}

async function migratePlaintextSecretsToVault(pool) {
    const summary = {
        system_settings_encrypted: 0,
        organization_encrypted: 0,
        trd_series_encrypted: 0,
        already_encrypted: 0,
    };

    // 1. system_settings
    try {
        const sRes = await pool.query('SELECT key, value FROM system_settings');
        for (const row of (sRes.rows || [])) {
            if (!isSensitiveSettingKey(row.key)) continue;
            const val = row.value === null || row.value === undefined ? '' : String(row.value);
            if (!val.trim()) continue;
            if (isEncrypted(val)) {
                summary.already_encrypted++;
                continue;
            }
            const enc = encryptSecret(val);
            await pool.query(
                'UPDATE system_settings SET value = $1, updated_at = CURRENT_TIMESTAMP WHERE key = $2',
                [enc, row.key]
            );
            summary.system_settings_encrypted++;
        }
    } catch (err) {
        console.warn('[CRYPTO-VAULT] Aviso migrando system_settings:', err.message);
    }

    // 2. organization_structure (onbase_pass y onbase_password si existen)
    try {
        const colsRes = await pool.query(
            `SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'organization_structure'
               AND column_name IN ('onbase_pass', 'onbase_password')`
        );
        const passCols = (colsRes.rows || []).map((r) => r.column_name);
        if (passCols.length > 0) {
            const orgRes = await pool.query(`SELECT id, ${passCols.join(', ')} FROM organization_structure`);
            for (const row of (orgRes.rows || [])) {
                for (const col of passCols) {
                    const val = row[col] === null || row[col] === undefined ? '' : String(row[col]);
                    if (!val.trim()) continue;
                    if (isEncrypted(val)) {
                        summary.already_encrypted++;
                        continue;
                    }
                    const enc = encryptSecret(val);
                    await pool.query(`UPDATE organization_structure SET ${col} = $1 WHERE id = $2`, [enc, row.id]);
                    summary.organization_encrypted++;
                }
            }
        }
    } catch (err) {
        console.warn('[CRYPTO-VAULT] Aviso migrando organization_structure:', err.message);
    }

    // 3. trd_series (onbase_pass)
    try {
        const serRes = await pool.query(
            `SELECT id, onbase_pass FROM trd_series WHERE onbase_pass IS NOT NULL AND TRIM(onbase_pass) <> ''`
        );
        for (const row of (serRes.rows || [])) {
            const val = String(row.onbase_pass || '');
            if (isEncrypted(val)) {
                summary.already_encrypted++;
                continue;
            }
            const enc = encryptSecret(val);
            await pool.query('UPDATE trd_series SET onbase_pass = $1 WHERE id = $2', [enc, row.id]);
            summary.trd_series_encrypted++;
        }
    } catch (err) {
        console.warn('[CRYPTO-VAULT] Aviso migrando trd_series:', err.message);
    }

    return summary;
}

module.exports = {
    ENC_PREFIX,
    isEncrypted,
    isSensitiveSettingKey,
    encryptSecret,
    decryptSecret,
    migratePlaintextSecretsToVault,
};
