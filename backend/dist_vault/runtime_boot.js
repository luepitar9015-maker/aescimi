'use strict';
const crypto = require('crypto');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const SEALED_MODE = "transport";
const RELEASE_ID = "REL-20261228180628-65508A";
const ENTRY_KEY = "entry_main";
const EXPECTED_APP_SHA256 = "f3fbb430d759beb57a2a418692a7cf84ca06f17cff093600b23539a00d02001e";
const EXPECTED_INDEX_SHA256 = "07335353a13b12ff5a25750a83b5c3415dd7c72ac9882b6302e3e03f17f8ec11";
const EXPECTED_ECOSYSTEM_SHA256 = "d27d573c7fa0fd49b3b563aa66c55349f131398240a409ce0e5ae405cc2393f0";
const EXPECTED_HW_ID = "";
const TRANSPORT_KEY = "f8aa14b3188c004fe1b2e00f5655aa6eac3ae16c53b49cbd4565e39f53f53838";
const MAGIC_STR = 'SNV1';
const CHECK_INTEGRITY_FILES = true;
const DEFAULT_KEY_FILE = process.platform === 'linux' ? '/etc/sena-vault.key' : path.join(__dirname, '..', '.vault_local.key');

function sha256File(fp) {
    return crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
}

function readTrimmed(fp) {
    try {
        if (fs.existsSync(fp)) {
            const v = fs.readFileSync(fp, 'utf8').trim();
            if (v && v.toLowerCase() !== 'none' && v.toLowerCase() !== 'default string') return v;
        }
    } catch (_) {}
    return '';
}

function getHwInfo() {
    if (process.env.SENA_TEST_FAKE_HW === '1') {
        const rawHash = crypto.createHash('sha256').update('FAKE_CLONED_HARDWARE').digest('hex');
        return { hw_id: 'HW-' + rawHash.slice(0, 16).toUpperCase().match(/.{1,4}/g).join('-'), raw_hash: rawHash };
    }
    const parts = [os.platform(), os.arch()];
    if (os.platform() === 'linux') {
        const mid = readTrimmed('/etc/machine-id') || readTrimmed('/var/lib/dbus/machine-id');
        const uuid = readTrimmed('/sys/class/dmi/id/product_uuid');
        const board = readTrimmed('/sys/class/dmi/id/board_serial');
        if (mid) parts.push('mid:' + mid);
        if (uuid) parts.push('uuid:' + uuid);
        if (board) parts.push('board:' + board);
        if (!mid && !uuid && !board) parts.push('host:' + os.hostname());
    } else {
        const cpu = (os.cpus() && os.cpus()[0] && os.cpus()[0].model) ? os.cpus()[0].model.trim() : '';
        parts.push('host:' + os.hostname());
        if (cpu) parts.push('cpu:' + cpu);
    }
    const rawHash = crypto.createHash('sha256').update(parts.join('|')).digest('hex');
    return { hw_id: 'HW-' + rawHash.slice(0, 16).toUpperCase().match(/.{1,4}/g).join('-'), raw_hash: rawHash };
}

function checkAntiDebug() {
    const forbiddenRe = /^(?:--inspect(?:-brk|-port)?(?:=.*)?|--debug(?:-brk|-port)?(?:=.*)?|--require(?:=.*)?|-r|--import(?:=.*)?|--eval(?:=.*)?|-e)$/;
    const args = Array.isArray(process.execArgv) ? process.execArgv : [];
    for (const a of args) {
        if (forbiddenRe.test(String(a).trim())) {
            console.error('[SENA-VAULT] BLOQUEADO: Depuración o inyección no autorizada.');
            process.exit(88);
        }
    }
    const nodeOpts = String(process.env.NODE_OPTIONS || '').trim();
    if (nodeOpts) {
        const parts = nodeOpts.split(/\s+/);
        for (const p of parts) {
            if (forbiddenRe.test(p)) {
                console.error('[SENA-VAULT] BLOQUEADO: NODE_OPTIONS no autorizado.');
                process.exit(88);
            }
        }
    }
}

function verifyBootIntegrity(vaultDir) {
    const appFile = path.join(vaultDir, 'app.sena');
    if (!fs.existsSync(appFile) || sha256File(appFile) !== EXPECTED_APP_SHA256) {
        console.error('[SENA-VAULT] ALTERACIÓN DETECTADA en app.sena. Arranque abortado.');
        process.exit(89);
    }
    if (CHECK_INTEGRITY_FILES) {
        const idxFile = path.resolve(vaultDir, '..', '..', 'frontend', 'dist', 'index.html');
        if (EXPECTED_INDEX_SHA256 && (!fs.existsSync(idxFile) || sha256File(idxFile) !== EXPECTED_INDEX_SHA256)) {
            console.error('[SENA-VAULT] ALTERACIÓN DETECTADA en frontend/dist/index.html. Arranque abortado.');
            process.exit(89);
        }
        const ecoFile = path.resolve(vaultDir, '..', '..', 'ecosystem.config.js');
        if (EXPECTED_ECOSYSTEM_SHA256 && (!fs.existsSync(ecoFile) || sha256File(ecoFile) !== EXPECTED_ECOSYSTEM_SHA256)) {
            console.error('[SENA-VAULT] ALTERACIÓN DETECTADA en ecosystem.config.js. Arranque abortado.');
            process.exit(89);
        }
    }
}

function decryptVault(vaultDir, hwInfo) {
    const raw = fs.readFileSync(path.join(vaultDir, 'app.sena'));
    if (raw.length < 48 || raw.slice(0, 4).toString('ascii') !== MAGIC_STR) {
        console.error('[SENA-VAULT] Contenedor app.sena inválido o corrupto.');
        process.exit(89);
    }
    const salt = raw.slice(4, 20);
    const iv = raw.slice(20, 32);
    const tag = raw.slice(32, 48);
    const ct = raw.slice(48);

    let keyMaterial = '';
    if (SEALED_MODE === 'server') {
        if (!EXPECTED_HW_ID || hwInfo.hw_id !== EXPECTED_HW_ID) {
            console.error('[SENA-VAULT] COPIA NO AUTORIZADA: Huella de hardware distinta (' + hwInfo.hw_id + ').');
            process.exit(90);
        }
        const keyFile = process.env.SENA_VAULT_KEY_FILE || DEFAULT_KEY_FILE;
        if (!fs.existsSync(keyFile)) {
            console.error('[SENA-VAULT] COPIA NO AUTORIZADA: Llave maestra del servidor ausente.');
            process.exit(90);
        }
        const hostKey = fs.readFileSync(keyFile, 'utf8').trim();
        keyMaterial = hostKey + '|' + hwInfo.raw_hash + '|' + RELEASE_ID;
    } else {
        keyMaterial = TRANSPORT_KEY;
    }

    const key = crypto.scryptSync(keyMaterial, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const gzipped = Buffer.concat([decipher.update(ct), decipher.final()]);
    const jsonBuf = zlib.gunzipSync(gzipped);
    return JSON.parse(jsonBuf.toString('utf8'));
}

function boot() {
    checkAntiDebug();
    const vaultDir = __dirname;
    const backendRoot = path.resolve(vaultDir, '..');
    const hwInfo = getHwInfo();

    verifyBootIntegrity(vaultDir);

    let bundle;
    try {
        bundle = decryptVault(vaultDir, hwInfo);
    } catch (err) {
        console.error('[SENA-VAULT] COPIA NO AUTORIZADA o llave inválida:', err.message);
        process.exit(90);
    }

    const virtualJs = new Map();
    const virtualJson = new Map();
    for (const [relPath, content] of Object.entries(bundle.modules || {})) {
        const absPath = path.resolve(backendRoot, relPath);
        if (absPath.endsWith('.json')) virtualJson.set(absPath, content);
        else virtualJs.set(absPath, content);
    }

    const origResolveFilename = Module._resolveFilename;
    Module._resolveFilename = function (request, parent, isMain, options) {
        const reqStr = String(request || '');
        const shouldCheckVirtual = reqStr.startsWith('.') || (path.isAbsolute(reqStr) && path.resolve(reqStr).startsWith(backendRoot));
        if (shouldCheckVirtual) {
            const base = reqStr.startsWith('.') && parent && parent.filename
                ? path.resolve(path.dirname(parent.filename), reqStr)
                : path.resolve(reqStr);
            const candidates = [base, base + '.js', base + '.json', path.join(base, 'index.js')];
            for (const c of candidates) {
                if (virtualJs.has(c) || virtualJson.has(c)) return c;
            }
        }
        return origResolveFilename.call(this, request, parent, isMain, options);
    };

    const origJsExt = Module._extensions['.js'];
    Module._extensions['.js'] = function (mod, filename) {
        if (virtualJs.has(filename)) {
            return mod._compile(virtualJs.get(filename), filename);
        }
        return origJsExt.call(this, mod, filename);
    };

    const origJsonExt = Module._extensions['.json'];
    Module._extensions['.json'] = function (mod, filename) {
        if (virtualJson.has(filename)) {
            mod.exports = JSON.parse(virtualJson.get(filename));
            return;
        }
        return origJsonExt.call(this, mod, filename);
    };

    global.__SENA_VAULT_ACTIVE__ = true;
    global.__SENA_VAULT_SEALED__ = (SEALED_MODE === 'server');
    global.__SENA_RELEASE_ID__ = RELEASE_ID;
    global.__SENA_TAMPER_LOCKED__ = false;
    global.__SENA_TAMPER_REASON__ = null;

    if (CHECK_INTEGRITY_FILES && process.env.SENA_SMOKE_TEST !== '1') {
        const appFile = path.join(vaultDir, 'app.sena');
        const idxFile = path.resolve(vaultDir, '..', '..', 'frontend', 'dist', 'index.html');
        const timer = setInterval(() => {
            try {
                let reason = '';
                if (!fs.existsSync(appFile) || sha256File(appFile) !== EXPECTED_APP_SHA256) {
                    reason = 'app.sena modified at runtime';
                } else if (EXPECTED_INDEX_SHA256 && (!fs.existsSync(idxFile) || sha256File(idxFile) !== EXPECTED_INDEX_SHA256)) {
                    reason = 'frontend/dist/index.html modified at runtime';
                }
                if (reason && !global.__SENA_TAMPER_LOCKED__) {
                    global.__SENA_TAMPER_LOCKED__ = true;
                    global.__SENA_TAMPER_REASON__ = reason;
                    console.error('[SENA-VAULT] ALTERACIÓN EN CALIENTE DETECTADA:', reason);
                    try {
                        const db = require(path.join(backendRoot, 'database_pg'));
                        db.pool.query(
                            `INSERT INTO security_events (event_type, severity, ip_address, method, path, payload_snippet, action_taken)
                             VALUES ('RUNTIME_TAMPER_DETECTED', 'CRITICAL', 'localhost', 'SYSTEM', 'watchdog', $1, 'system_locked_423')`,
                            [reason]
                        ).catch(() => {});
                    } catch (_) {}
                }
            } catch (_) {}
        }, 60 * 1000);
        if (typeof timer.unref === 'function') timer.unref();
    }

    const entryRel = bundle[ENTRY_KEY];
    const entryAbs = path.resolve(backendRoot, entryRel);
    require(entryAbs);
}

boot();
