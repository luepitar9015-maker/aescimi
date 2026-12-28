'use strict';

/**
 * Constructor de Release Protegida ("SENA Vault Runtime")
 *
 * Se ejecuta ÚNICAMENTE en el equipo del autor (f:\SENA V2\INSTALADOR_SENA).
 * Empaqueta todo el runtime del backend (sin código fuente legible en el servidor):
 *   - backend/dist_vault/app.sena (payload comprimido gzip + cifrado AES-256-GCM)
 *   - backend/dist_vault/vault.manifest.json
 *   - backend/dist_vault/runtime_boot.js (temporal, compilado a .jsc y borrado en el servidor)
 *   - backend/dist_vault/presentacion_boot.js (temporal, compilado a .jsc y borrado en el servidor)
 *   - backend/dist_vault/seal_on_server.js (sella la bóveda a /etc/sena-vault.key + hardware del servidor y se autodestruye)
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_ROOT = path.join(REPO_ROOT, 'backend');
const DIST_VAULT_DIR = path.join(BACKEND_ROOT, 'dist_vault');
const FRONTEND_INDEX_HTML = path.join(REPO_ROOT, 'frontend', 'dist', 'index.html');
const ECOSYSTEM_FILE = path.join(REPO_ROOT, 'ecosystem.config.js');
const MAGIC = Buffer.from('SNV1', 'ascii');

function sha256File(filePath) {
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function scanRuntimeModules(entryFiles) {
    const visited = new Set();
    const missing = [];

    function scan(absPath) {
        const norm = path.resolve(absPath);
        if (visited.has(norm)) return;
        if (!fs.existsSync(norm) || !fs.statSync(norm).isFile()) {
            missing.push(path.relative(BACKEND_ROOT, norm));
            return;
        }
        visited.add(norm);
        if (!norm.endsWith('.js')) return;

        const src = fs.readFileSync(norm, 'utf8');
        const re = /require\s*\(\s*['"`](\.[^'"`]+)['"`]\s*\)/g;
        let m;
        while ((m = re.exec(src)) !== null) {
            const req = m[1];
            const base = path.resolve(path.dirname(norm), req);
            const candidates = [base, `${base}.js`, `${base}.json`, path.join(base, 'index.js')];
            const found = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
            if (!found) {
                missing.push(`${path.relative(BACKEND_ROOT, norm)} -> ${req}`);
            } else {
                scan(found);
            }
        }
    }

    for (const entry of entryFiles) {
        scan(path.resolve(BACKEND_ROOT, entry));
    }

    return { files: Array.from(visited).sort(), missing };
}

function encryptContainer(payloadBuf, keyMaterial) {
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(keyMaterial, salt, 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(payloadBuf), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([MAGIC, salt, iv, tag, encrypted]);
}

function buildBootSource(cfg) {
    const isMain = cfg.entryKey === 'entry_main';
    return `'use strict';
const crypto = require('crypto');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const SEALED_MODE = ${JSON.stringify(cfg.sealedMode)};
const RELEASE_ID = ${JSON.stringify(cfg.releaseId)};
const ENTRY_KEY = ${JSON.stringify(cfg.entryKey)};
const EXPECTED_APP_SHA256 = ${JSON.stringify(cfg.appSha256)};
const EXPECTED_INDEX_SHA256 = ${JSON.stringify(cfg.indexHtmlSha256)};
const EXPECTED_ECOSYSTEM_SHA256 = ${JSON.stringify(cfg.ecosystemSha256)};
const EXPECTED_HW_ID = ${JSON.stringify(cfg.expectedHwId || '')};
const TRANSPORT_KEY = ${JSON.stringify(cfg.transportKey || '')};
const MAGIC_STR = 'SNV1';
const CHECK_INTEGRITY_FILES = ${isMain ? 'true' : 'false'};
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
        const parts = nodeOpts.split(/\\s+/);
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
                            \`INSERT INTO security_events (event_type, severity, ip_address, method, path, payload_snippet, action_taken)
                             VALUES ('RUNTIME_TAMPER_DETECTED', 'CRITICAL', 'localhost', 'SYSTEM', 'watchdog', $1, 'system_locked_423')\`,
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
`;
}

function buildSealOnServerSource(releaseId, transportKey) {
    return `'use strict';
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const VAULT_DIR = __dirname;
const BACKEND_ROOT = path.resolve(VAULT_DIR, '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
const RELEASE_ID = ${JSON.stringify(releaseId)};
const TRANSPORT_KEY = ${JSON.stringify(transportKey)};
const MAGIC = Buffer.from('SNV1', 'ascii');
const KEY_FILE = process.env.SENA_VAULT_KEY_FILE || (process.platform === 'linux' ? '/etc/sena-vault.key' : path.join(BACKEND_ROOT, '.vault_local.key'));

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

function getOrCreateHostKey() {
    if (fs.existsSync(KEY_FILE)) {
        const existing = fs.readFileSync(KEY_FILE, 'utf8').trim();
        if (existing.length >= 64) return existing;
    }
    const created = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
    fs.writeFileSync(KEY_FILE, created + '\\n', { mode: 0o600 });
    try { fs.chmodSync(KEY_FILE, 0o600); } catch (_) {}
    return created;
}

const buildBootSourceFn = ${buildBootSource.toString()};

async function main() {
    const appPath = path.join(VAULT_DIR, 'app.sena');
    const raw = fs.readFileSync(appPath);
    if (raw.length < 48 || raw.slice(0, 4).toString('ascii') !== 'SNV1') {
        throw new Error('app.sena inválido antes de sellar.');
    }
    const salt = raw.slice(4, 20);
    const iv = raw.slice(20, 32);
    const tag = raw.slice(32, 48);
    const ct = raw.slice(48);

    const tKey = crypto.scryptSync(TRANSPORT_KEY, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', tKey, iv);
    decipher.setAuthTag(tag);
    const gzipped = Buffer.concat([decipher.update(ct), decipher.final()]);

    // Re-cifrar en modo servidor (llave fuera del proyecto + huella física del host)
    const hwInfo = getHwInfo();
    const hostKey = getOrCreateHostKey();
    const newSalt = crypto.randomBytes(16);
    const newIv = crypto.randomBytes(12);
    const sKey = crypto.scryptSync(hostKey + '|' + hwInfo.raw_hash + '|' + RELEASE_ID, newSalt, 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', sKey, newIv);
    const newCt = Buffer.concat([cipher.update(gzipped), cipher.final()]);
    const newTag = cipher.getAuthTag();
    fs.writeFileSync(appPath, Buffer.concat([MAGIC, newSalt, newIv, newTag, newCt]));

    const appSha256 = sha256File(appPath);
    const indexPath = path.join(REPO_ROOT, 'frontend', 'dist', 'index.html');
    const ecoPath = path.join(REPO_ROOT, 'ecosystem.config.js');
    const indexHtmlSha256 = fs.existsSync(indexPath) ? sha256File(indexPath) : '';
    const ecosystemSha256 = fs.existsSync(ecoPath) ? sha256File(ecoPath) : '';

    const runtimeJsPath = path.join(VAULT_DIR, 'runtime_boot.js');
    const presJsPath = path.join(VAULT_DIR, 'presentacion_boot.js');

    fs.writeFileSync(runtimeJsPath, buildBootSourceFn({
        sealedMode: 'server',
        releaseId: RELEASE_ID,
        entryKey: 'entry_main',
        appSha256,
        indexHtmlSha256,
        ecosystemSha256,
        expectedHwId: hwInfo.hw_id,
        transportKey: '',
    }), 'utf8');

    fs.writeFileSync(presJsPath, buildBootSourceFn({
        sealedMode: 'server',
        releaseId: RELEASE_ID,
        entryKey: 'entry_pres',
        appSha256,
        indexHtmlSha256: '',
        ecosystemSha256: '',
        expectedHwId: hwInfo.hw_id,
        transportKey: '',
    }), 'utf8');

    const bytenode = require(path.join(BACKEND_ROOT, 'node_modules', 'bytenode'));
    await bytenode.compileFile({ filename: runtimeJsPath, output: path.join(VAULT_DIR, 'runtime_boot.jsc'), compileAsModule: true });
    await bytenode.compileFile({ filename: presJsPath, output: path.join(VAULT_DIR, 'presentacion_boot.jsc'), compileAsModule: true });

    fs.writeFileSync(path.join(VAULT_DIR, 'start.js'), "'use strict';\\nrequire('bytenode');\\nrequire('./runtime_boot.jsc');\\n", 'utf8');
    fs.writeFileSync(path.join(VAULT_DIR, 'start_presentacion.js'), "'use strict';\\nrequire('bytenode');\\nrequire('./presentacion_boot.jsc');\\n", 'utf8');

    const manifestPath = path.join(VAULT_DIR, 'vault.manifest.json');
    const oldManifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
    fs.writeFileSync(manifestPath, JSON.stringify({
        ...oldManifest,
        release_id: RELEASE_ID,
        sealed_mode: 'server',
        sealed_at: new Date().toISOString(),
        hw_id: hwInfo.hw_id,
        app_sha256: appSha256,
        index_html_sha256: indexHtmlSha256,
        ecosystem_sha256: ecosystemSha256,
    }, null, 2) + '\\n', 'utf8');

    // Eliminar cargadores fuente y este script de sellado
    for (const fp of [runtimeJsPath, presJsPath, path.join(VAULT_DIR, 'seal_on_server.js')]) {
        try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (_) {}
    }

    console.log('[SENA-VAULT] Sellado completado en modo servidor. HW_ID:', hwInfo.hw_id, '| KEY_FILE:', KEY_FILE);
}

main().catch((err) => {
    console.error('[SENA-VAULT] ERROR sellando bóveda:', err);
    process.exit(1);
});
`;
}

function main() {
    console.log('[BUILD-VAULT] Escaneando árbol de dependencias runtime del backend...');
    const { files, missing } = scanRuntimeModules([
        'server.js',
        'presentacion-server.js',
        'utils/hardwareFingerprint.js',
    ]);

    if (missing.length > 0) {
        console.error('[BUILD-VAULT] ERROR: Faltan módulos referenciados:', missing);
        process.exit(1);
    }

    const modules = {};
    for (const absPath of files) {
        const rel = path.relative(BACKEND_ROOT, absPath).replace(/\\/g, '/');
        modules[rel] = fs.readFileSync(absPath, 'utf8');
    }

    const releaseId = `REL-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const transportKey = crypto.randomBytes(32).toString('hex');
    const builtAt = new Date().toISOString();

    const bundleObj = {
        release_id: releaseId,
        built_at: builtAt,
        entry_main: 'server.js',
        entry_pres: 'presentacion-server.js',
        modules,
    };

    const gzipped = zlib.gzipSync(Buffer.from(JSON.stringify(bundleObj), 'utf8'), { level: 9 });
    const encrypted = encryptContainer(gzipped, transportKey);

    fs.rmSync(DIST_VAULT_DIR, { recursive: true, force: true });
    fs.mkdirSync(DIST_VAULT_DIR, { recursive: true });

    const appPath = path.join(DIST_VAULT_DIR, 'app.sena');
    fs.writeFileSync(appPath, encrypted);

    const appSha256 = sha256File(appPath);
    const indexHtmlSha256 = fs.existsSync(FRONTEND_INDEX_HTML) ? sha256File(FRONTEND_INDEX_HTML) : '';
    const ecosystemSha256 = fs.existsSync(ECOSYSTEM_FILE) ? sha256File(ECOSYSTEM_FILE) : '';

    fs.writeFileSync(path.join(DIST_VAULT_DIR, 'runtime_boot.js'), buildBootSource({
        sealedMode: 'transport',
        releaseId,
        entryKey: 'entry_main',
        appSha256,
        indexHtmlSha256,
        ecosystemSha256,
        expectedHwId: '',
        transportKey,
    }), 'utf8');

    fs.writeFileSync(path.join(DIST_VAULT_DIR, 'presentacion_boot.js'), buildBootSource({
        sealedMode: 'transport',
        releaseId,
        entryKey: 'entry_pres',
        appSha256,
        indexHtmlSha256: '',
        ecosystemSha256: '',
        expectedHwId: '',
        transportKey,
    }), 'utf8');

    fs.writeFileSync(path.join(DIST_VAULT_DIR, 'seal_on_server.js'), buildSealOnServerSource(releaseId, transportKey), 'utf8');

    fs.writeFileSync(path.join(DIST_VAULT_DIR, 'vault.manifest.json'), JSON.stringify({
        release_id: releaseId,
        built_at: builtAt,
        module_count: Object.keys(modules).length,
        app_bytes: encrypted.length,
        app_sha256: appSha256,
        index_html_sha256: indexHtmlSha256,
        ecosystem_sha256: ecosystemSha256,
        sealed_mode: 'transport',
    }, null, 2) + '\n', 'utf8');

    console.log(`[BUILD-VAULT] ✅ Release ${releaseId} construida con ${Object.keys(modules).length} módulos.`);
    console.log(`[BUILD-VAULT]    app.sena: ${(encrypted.length / 1024).toFixed(1)} KB | SHA-256: ${appSha256.slice(0, 16)}...`);
}

main();
