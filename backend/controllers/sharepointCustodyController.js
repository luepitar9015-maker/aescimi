/**
 * Controlador Multi-SharePoint de Custodia y Copia de Seguridad.
 * - Aísla estrictamente los archivos por (regional_code, center_code).
 *   Ej.: 68/9224 (CIMI) solo copia documentos de dependencias del CIMI + respaldo opcional de BD PostgreSQL.
 *        68/1010 (Regional Santander) queda preparado para su propio SharePoint independiente.
 * - Usa modo 'copy' (copia de custodia): nunca borra los archivos locales del servidor.
 */

const puppeteer = require('puppeteer');
const axios = require('axios');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { pool } = require('../database_pg');

const CIMI_DEFAULT_URL = 'https://sena4.sharepoint.com/teams/CENTROINDUSTRIALDEMATENIMIENTOINTEGRAL/Gestin%20Documental/Forms/AllItems.aspx';
const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB chunks para archivos > 15 MB
const SIMPLE_UPLOAD_LIMIT = 15 * 1024 * 1024; // 15 MB

const sessionsByTarget = new Map(); // targetId -> session object
const jobsByTarget = new Map(); // targetId -> job object

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const safeDecode = (s) => {
    try { return decodeURIComponent(s); } catch (_) { return s; }
};

function sanitizeSharePointSegment(name) {
    return String(name || '')
        .replace(/[~"#%&*:<>?/\\{|}]/g, '_')
        .replace(/\s+/g, ' ')
        .replace(/^[.\s]+|[.\s]+$/g, '')
        .trim() || 'sin_nombre';
}

function isAllowedSharePointUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        if (u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        return h.endsWith('.sharepoint.com') || h.endsWith('.sharepoint.us');
    } catch (_) {
        return false;
    }
}

function parseSharePointLibraryUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return { site_url: '', library_server_rel: '' };
    if (!isAllowedSharePointUrl(trimmed)) {
        throw new Error('La URL debe ser HTTPS y pertenecer a un dominio *.sharepoint.com o *.sharepoint.us');
    }
    const u = new URL(trimmed);
    const decodedPath = safeDecode(u.pathname).replace(/\/+$/, '');
    const siteMatch = decodedPath.match(/^(\/(?:teams|sites)\/[^/]+)(?:\/(.*))?$/i);
    if (!siteMatch) {
        const siteUrl = `${u.origin}`;
        const cleaned = decodedPath.replace(/\/Forms\/.*$/i, '').replace(/\/+$/, '');
        return { site_url: siteUrl, library_server_rel: cleaned };
    }
    const sitePath = siteMatch[1];
    let rest = String(siteMatch[2] || '').replace(/\/Forms\/.*$/i, '').replace(/\/+$/, '');
    const siteUrl = `${u.origin}${sitePath}`;
    const libraryServerRel = rest ? `${sitePath}/${rest}` : `${sitePath}/Documentos compartidos`;
    return { site_url: siteUrl, library_server_rel: libraryServerRel };
}

function isMicrosoftLoginUrl(url = '') {
    return /login\.microsoftonline\.com|login\.live\.com|aadcdn\.msauth/i.test(String(url || ''));
}

function getProfileDir(targetId) {
    if (process.platform === 'linux' && fs.existsSync('/mnt/almacen')) {
        return `/mnt/almacen/.puppeteer_tmp/sharepoint_custody_target_${targetId}`;
    }
    return path.join(os.tmpdir(), `sharepoint_custody_target_${targetId}`);
}

function getTempRoot() {
    const root = (process.platform === 'linux' && fs.existsSync('/mnt/almacen'))
        ? '/mnt/almacen/.tmp_sharepoint_custody'
        : path.join(os.tmpdir(), 'tmp_sharepoint_custody');
    fs.mkdirSync(root, { recursive: true });
    return root;
}

function getSession(targetId) {
    const id = Number(targetId);
    if (!sessionsByTarget.has(id)) {
        sessionsByTarget.set(id, {
            targetId: id,
            browser: null,
            page: null,
            status: 'idle', // 'idle' | 'ready' | 'waiting_auth' | 'error'
            mfaNumber: null,
            authPrompt: null,
            currentUrl: '',
            userEmail: '',
            lastFrame: null,
            lastFrameAt: 0,
            logs: [],
            frameTimer: null,
            _capturing: false
        });
    }
    return sessionsByTarget.get(id);
}

function addSessionLog(sess, msg) {
    const line = `[${new Date().toLocaleTimeString('es-CO')}] ${msg}`;
    console.log(`[SP-CUSTODY #${sess.targetId}] ${line}`);
    sess.logs.push(line);
    if (sess.logs.length > 200) sess.logs.shift();
}

function addJobLog(job, msg) {
    const line = `[${new Date().toLocaleTimeString('es-CO')}] ${msg}`;
    console.log(`[SP-CUSTODY-JOB #${job.targetId}] ${line}`);
    job.logs.push(line);
    if (job.logs.length > 400) job.logs.shift();
}

function getPublicSession(targetId) {
    const s = getSession(targetId);
    return {
        status: s.status,
        mfaNumber: s.mfaNumber,
        authPrompt: s.authPrompt,
        currentUrl: s.currentUrl,
        userEmail: s.userEmail,
        hasFrame: Boolean(s.lastFrame),
        logs: s.logs.slice(-30)
    };
}

function getPublicJob(targetId) {
    const j = jobsByTarget.get(Number(targetId));
    if (!j) return null;
    return {
        id: j.id,
        targetId: j.targetId,
        kind: j.kind,
        status: j.status,
        cancelled: j.cancelled,
        total: j.total,
        processed: j.processed,
        transferred: j.transferred,
        skipped: j.skipped,
        errors: j.errors,
        currentItem: j.currentItem,
        error: j.error,
        startedAt: j.startedAt,
        finishedAt: j.finishedAt,
        logs: j.logs.slice(-50)
    };
}

// ============================================================================
// ESQUEMA Y SEED IDEMPOTENTE
// ============================================================================
async function ensureCustodySchema(targetPool = pool) {
    await targetPool.query(`
        CREATE TABLE IF NOT EXISTS sharepoint_targets (
            id SERIAL PRIMARY KEY,
            regional_code TEXT NOT NULL DEFAULT '68',
            center_code TEXT NOT NULL,
            name TEXT NOT NULL,
            library_url TEXT DEFAULT '',
            site_url TEXT DEFAULT '',
            library_server_rel TEXT DEFAULT '',
            base_folder TEXT DEFAULT '',
            transfer_mode TEXT DEFAULT 'copy',
            include_db_backup INTEGER DEFAULT 0,
            enabled INTEGER DEFAULT 0,
            last_sync_at TIMESTAMPTZ,
            last_db_backup_at TIMESTAMPTZ,
            last_status TEXT DEFAULT 'pendiente',
            last_message TEXT DEFAULT '',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (regional_code, center_code)
        )
    `);

    await targetPool.query(`
        CREATE TABLE IF NOT EXISTS sharepoint_transfer_logs (
            id SERIAL PRIMARY KEY,
            target_id INTEGER NOT NULL REFERENCES sharepoint_targets(id) ON DELETE CASCADE,
            transfer_kind TEXT NOT NULL DEFAULT 'document',
            document_id INTEGER,
            expediente_id INTEGER,
            local_path TEXT,
            remote_path TEXT,
            sha256 TEXT,
            file_size BIGINT DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'transferred',
            error_message TEXT,
            transferred_by INTEGER,
            transferred_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await targetPool.query('CREATE INDEX IF NOT EXISTS idx_sp_logs_target ON sharepoint_transfer_logs (target_id, transferred_at DESC)').catch(() => {});

    await targetPool.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS sharepoint_target_id INTEGER');
    await targetPool.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS sharepoint_path TEXT');
    await targetPool.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS sharepoint_synced_at TIMESTAMPTZ');
    await targetPool.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_sha256 TEXT');

    const cimiParsed = parseSharePointLibraryUrl(CIMI_DEFAULT_URL);
    await targetPool.query(
        `INSERT INTO sharepoint_targets (
            regional_code, center_code, name, library_url, site_url, library_server_rel,
            base_folder, transfer_mode, include_db_backup, enabled, last_status, last_message
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (regional_code, center_code) DO NOTHING`,
        [
            '68',
            '9224',
            'SharePoint CIMI · Centro Industrial de Mantenimiento Integral',
            CIMI_DEFAULT_URL,
            cimiParsed.site_url,
            cimiParsed.library_server_rel,
            'Custodia_CIMI',
            'copy',
            1,
            1,
            'configurado',
            'Listo para conectar Microsoft 365 e iniciar copias de custodia y respaldos BD.'
        ]
    );

    await targetPool.query(
        `INSERT INTO sharepoint_targets (
            regional_code, center_code, name, library_url, site_url, library_server_rel,
            base_folder, transfer_mode, include_db_backup, enabled, last_status, last_message
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (regional_code, center_code) DO NOTHING`,
        [
            '68',
            '1010',
            'SharePoint Dirección Regional Santander',
            '',
            '',
            '',
            'Custodia_Regional_Santander',
            'copy',
            0,
            0,
            'pendiente_enlace',
            'Pendiente de recibir el enlace de SharePoint de la Regional Santander.'
        ]
    );
}

// ============================================================================
// PUPPETEER / AUTENTICACIÓN MICROSOFT 365 AISLADA POR TARGET
// ============================================================================
async function flushMicrosoftLoginAnimations(page) {
    if (!page || page.isClosed()) return;
    try {
        await page.evaluate(() => {
            const lb = document.querySelector('#lightbox');
            const pv = document.querySelector('.pagination-view');
            if (window.ko && lb) {
                try {
                    const ctx = window.ko.contextFor(lb);
                    if (ctx?.$page?.paginationControlHelper?.animationEnd) {
                        ctx.$page.paginationControlHelper.animationEnd();
                    }
                } catch (_) {}
            }
            [lb, pv, ...(document.querySelectorAll('.animate, .slide-in-next, .slide-in-back, .pagination-view > div'))]
                .filter(Boolean)
                .forEach((el) => {
                    try {
                        el.dispatchEvent(new AnimationEvent('animationend', { bubbles: true }));
                        el.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }));
                    } catch (_) {}
                });
        });
    } catch (_) {}
}

async function captureFrame(sess, force = false) {
    if (!sess.page || sess.page.isClosed() || sess._capturing) return;
    if (!force && Date.now() - sess.lastFrameAt < 900) return;
    sess._capturing = true;
    try {
        sess.currentUrl = sess.page.url();
        if (isMicrosoftLoginUrl(sess.currentUrl)) {
            await flushMicrosoftLoginAnimations(sess.page);
        }
        const b64 = await Promise.race([
            sess.page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 68 }),
            new Promise((_, rej) => setTimeout(() => rej(new Error('screenshot_timeout')), 2500))
        ]);
        if (b64) {
            sess.lastFrame = `data:image/jpeg;base64,${b64}`;
            sess.lastFrameAt = Date.now();
        }
    } catch (_) {
    } finally {
        sess._capturing = false;
    }
}

async function detectAuthState(sess) {
    const page = sess.page;
    if (!page || page.isClosed()) return { needsAuth: false };
    const url = page.url() || '';
    sess.currentUrl = url;
    if (!isMicrosoftLoginUrl(url)) {
        sess.mfaNumber = null;
        sess.authPrompt = null;
        if (sess.status === 'waiting_auth') sess.status = 'ready';
        return { needsAuth: false, url };
    }
    await flushMicrosoftLoginAnimations(page);
    const info = await page.evaluate(() => {
        const mfaEl = document.querySelector('#idRichContext_DisplaySign, #displaySign, .displaySign, [data-bind*="displaySign"]');
        const mfaNumber = (mfaEl && mfaEl.offsetParent !== null) ? mfaEl.innerText.trim() : null;
        const hasEmailInput = Boolean(document.querySelector('input[type="email"][name="loginfmt"], input#i0116'));
        const hasPassInput = Boolean(document.querySelector('input[type="password"][name="passwd"], input#i0118'));
        const hasStayBtn = Boolean(document.querySelector('#KmsiCheckboxField, #idBtn_Back, [data-report-event*="Kmsi"]'));
        const heading = document.querySelector('#loginHeader, [role="heading"]')?.innerText?.trim() || '';
        return { mfaNumber, hasEmailInput, hasPassInput, hasStayBtn, heading };
    }).catch(() => ({}));

    sess.status = 'waiting_auth';
    sess.mfaNumber = info.mfaNumber || null;
    if (info.mfaNumber) {
        sess.authPrompt = `Apruebe el número ${info.mfaNumber} en su app Microsoft Authenticator.`;
    } else if (info.hasPassInput) {
        sess.authPrompt = 'Ingrese su contraseña de Microsoft 365 SENA.';
    } else if (info.hasEmailInput) {
        sess.authPrompt = 'Ingrese su correo institucional @sena.edu.co.';
    } else if (info.heading) {
        sess.authPrompt = info.heading;
    } else {
        sess.authPrompt = 'Complete el inicio de sesión de Microsoft 365 en el visor.';
    }
    return { needsAuth: true, url, ...info };
}

function ensureFrameCaptureLoop(sess) {
    if (sess.frameTimer) clearInterval(sess.frameTimer);
    sess.frameTimer = setInterval(async () => {
        if (!sess.page || sess.page.isClosed()) {
            clearInterval(sess.frameTimer);
            sess.frameTimer = null;
            return;
        }
        if (sess.status !== 'waiting_auth') return;
        try {
            const auth = await detectAuthState(sess);
            if (auth.needsAuth) {
                if (auth.hasStayBtn) {
                    await sess.page.click('#idSIButton9').catch(() => {});
                }
                await captureFrame(sess, false);
            } else {
                sess.status = 'ready';
                sess.mfaNumber = null;
                sess.authPrompt = null;
                addSessionLog(sess, 'Sesión Microsoft 365 / SharePoint autenticada correctamente.');
            }
        } catch (_) {}
    }, 1500);
}

async function ensureBrowserPage(targetId) {
    const sess = getSession(targetId);
    if (sess.browser && sess.browser.isConnected()) {
        try {
            if (sess.page && !sess.page.isClosed()) return { sess, page: sess.page, reused: true };
            const pages = await sess.browser.pages();
            if (pages.length > 0 && !pages[0].isClosed()) {
                sess.page = pages[0];
                return { sess, page: sess.page, reused: true };
            }
        } catch (_) {}
    }

    const profileDir = getProfileDir(targetId);
    fs.mkdirSync(profileDir, { recursive: true });
    ['SingletonLock', 'SingletonCookie', 'SingletonSocket'].forEach((f) => {
        try {
            const p = path.join(profileDir, f);
            if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch (_) {}
    });

    const browser = await puppeteer.launch({
        headless: 'new',
        userDataDir: profileDir,
        protocolTimeout: 25000,
        defaultViewport: { width: 1366, height: 860 },
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--window-size=1366,860'
        ]
    });

    const oldPages = await browser.pages();
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 860 });
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');

    await page.evaluateOnNewDocument(() => {
        if (navigator.credentials && navigator.credentials.get) {
            navigator.credentials.get = () => new Promise((_, reject) => {
                setTimeout(() => reject(new DOMException('Passkey bypassed.', 'NotAllowedError')), 250);
            });
        }
    });

    for (const op of oldPages) {
        if (op !== page) {
            try { await op.close(); } catch (_) {}
        }
    }

    sess.browser = browser;
    sess.page = page;
    addSessionLog(sess, 'Navegador de custodia SharePoint inicializado.');
    return { sess, page, reused: false };
}

// ============================================================================
// MOTOR DE SUBIDA SHAREPOINT REST API
// ============================================================================
function escOdata(str) {
    return encodeURIComponent(String(str || '').replace(/'/g, "''"));
}

async function getSharePointContext(targetId, siteUrl) {
    const sess = getSession(targetId);
    if (!sess.page || sess.page.isClosed()) {
        throw new Error('No hay sesión activa de Microsoft 365 para este SharePoint. Haga clic en "Conectar Microsoft 365".');
    }
    const cleanSiteUrl = String(siteUrl || '').replace(/\/+$/, '');
    const cookies = await sess.page.cookies(cleanSiteUrl);
    if (!cookies || cookies.length === 0) {
        throw new Error('La sesión de SharePoint no contiene cookies válidas. Vuelva a iniciar sesión.');
    }
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const resp = await axios.post(
        `${cleanSiteUrl}/_api/contextinfo`,
        {},
        {
            headers: {
                Accept: 'application/json;odata=verbose',
                'Content-Type': 'application/json;odata=verbose',
                Cookie: cookieHeader
            },
            timeout: 30000
        }
    );
    const digest = resp.data?.d?.GetContextWebInformation?.FormDigestValue;
    if (!digest) {
        throw new Error('No se pudo obtener FormDigestValue desde SharePoint REST API.');
    }
    return { cookieHeader, digest, fetchedAt: Date.now(), cleanSiteUrl };
}

async function refreshContextIfNeeded(targetId, ctx) {
    if (!ctx || Date.now() - ctx.fetchedAt > 15 * 60 * 1000) {
        return getSharePointContext(targetId, ctx.cleanSiteUrl);
    }
    return ctx;
}

async function ensureSharePointFolder(ctx, serverRelFolder, folderCache) {
    const normalized = '/' + String(serverRelFolder || '')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)
        .join('/');
    if (folderCache.has(normalized)) return normalized;

    const parts = normalized.split('/').filter(Boolean);
    // Los primeros segmentos (/teams/<sitio>/<biblioteca> o /sites/<sitio>/<biblioteca>) ya existen
    let current = '';
    for (let i = 0; i < parts.length; i++) {
        current += '/' + parts[i];
        if (i < 3 || folderCache.has(current)) {
            folderCache.add(current);
            continue;
        }
        try {
            await axios.post(
                `${ctx.cleanSiteUrl}/_api/web/folders`,
                {
                    __metadata: { type: 'SP.Folder' },
                    ServerRelativeUrl: current
                },
                {
                    headers: {
                        Accept: 'application/json;odata=verbose',
                        'Content-Type': 'application/json;odata=verbose',
                        'X-RequestDigest': ctx.digest,
                        Cookie: ctx.cookieHeader
                    },
                    timeout: 30000
                }
            );
        } catch (err) {
            const code = err.response?.status;
            const msg = String(err.response?.data?.error?.message?.value || err.message || '');
            // Ignorar si ya existe
            if (code !== 409 && !/already exists|ya existe/i.test(msg)) {
                throw new Error(`Error creando carpeta "${current}" en SharePoint: ${msg || code}`);
            }
        }
        folderCache.add(current);
    }
    return normalized;
}

async function uploadFileToSharePoint(ctx, folderServerRel, fileName, localFilePath) {
    const safeFileName = sanitizeSharePointSegment(fileName);
    const stat = fs.statSync(localFilePath);
    const escFolder = escOdata(folderServerRel);
    const escFile = escOdata(safeFileName);
    const commonHeaders = {
        Accept: 'application/json;odata=verbose',
        'X-RequestDigest': ctx.digest,
        Cookie: ctx.cookieHeader
    };

    if (stat.size <= SIMPLE_UPLOAD_LIMIT) {
        const buf = fs.readFileSync(localFilePath);
        await axios.post(
            `${ctx.cleanSiteUrl}/_api/web/GetFolderByServerRelativePath(decodedurl='${escFolder}')/Files/add(url='${escFile}',overwrite=true)`,
            buf,
            {
                headers: {
                    ...commonHeaders,
                    'Content-Type': 'application/octet-stream'
                },
                maxBodyLength: Infinity,
                maxContentLength: Infinity,
                timeout: 180000
            }
        );
    } else {
        // Subida por bloques (StartUpload / ContinueUpload / FinishUpload) para archivos grandes
        await axios.post(
            `${ctx.cleanSiteUrl}/_api/web/GetFolderByServerRelativePath(decodedurl='${escFolder}')/Files/add(url='${escFile}',overwrite=true)`,
            Buffer.alloc(0),
            {
                headers: { ...commonHeaders, 'Content-Type': 'application/octet-stream' },
                timeout: 60000
            }
        );
        const fileRelUrl = `${folderServerRel}/${safeFileName}`;
        const escFileRel = escOdata(fileRelUrl);
        const uploadId = crypto.randomUUID();
        const fd = fs.openSync(localFilePath, 'r');
        try {
            let offset = 0;
            const buffer = Buffer.allocUnsafe(CHUNK_SIZE);
            while (offset < stat.size) {
                const bytesRead = fs.readSync(fd, buffer, 0, Math.min(CHUNK_SIZE, stat.size - offset), offset);
                const chunk = buffer.subarray(0, bytesRead);
                const isFirst = offset === 0;
                const isLast = offset + bytesRead >= stat.size;
                let endpoint;
                if (isFirst && isLast) {
                    endpoint = `StartUpload(uploadId=guid'${uploadId}')`;
                } else if (isFirst) {
                    endpoint = `StartUpload(uploadId=guid'${uploadId}')`;
                } else if (isLast) {
                    endpoint = `FinishUpload(uploadId=guid'${uploadId}',fileOffset=${offset})`;
                } else {
                    endpoint = `ContinueUpload(uploadId=guid'${uploadId}',fileOffset=${offset})`;
                }
                await axios.post(
                    `${ctx.cleanSiteUrl}/_api/web/GetFileByServerRelativePath(decodedurl='${escFileRel}')/${endpoint}`,
                    chunk,
                    {
                        headers: { ...commonHeaders, 'Content-Type': 'application/octet-stream' },
                        maxBodyLength: Infinity,
                        maxContentLength: Infinity,
                        timeout: 180000
                    }
                );
                offset += bytesRead;
                if (isFirst && isLast) break;
            }
        } finally {
            fs.closeSync(fd);
        }
    }

    return `${folderServerRel}/${safeFileName}`;
}

async function computeFileSha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (d) => hash.update(d));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', reject);
    });
}

function resolveLocalFile(localPath, storageSetting) {
    if (localPath && fs.existsSync(localPath)) return localPath;
    if (localPath) {
        const bases = [process.env.LOCAL_STORAGE_PATH, storageSetting, '/mnt/almacen'].filter(Boolean);
        for (const base of bases) {
            const m = String(localPath).match(/(?:CIMI|almacen|Gestion_Documental)[\\/](.+)$/i);
            if (m) {
                const candidate = path.join(base, m[1].replace(/[\\/]+/g, path.sep));
                if (fs.existsSync(candidate)) return candidate;
            }
        }
    }
    return null;
}

function buildRelativeTrdPath(docRow, storageSetting) {
    const depCode = sanitizeSharePointSegment(docRow.subsection_code || docRow.section_code || 'DEP');
    const localNorm = String(docRow.local_path || '').replace(/\\/g, '/');
    const bases = [storageSetting, process.env.LOCAL_STORAGE_PATH, '/mnt/almacen']
        .filter(Boolean)
        .map((b) => String(b).replace(/\\/g, '/').replace(/\/+$/, ''));

    for (const base of bases) {
        if (localNorm.toLowerCase().startsWith(base.toLowerCase() + '/')) {
            const relDir = path.posix.dirname(localNorm.slice(base.length + 1));
            if (relDir && relDir !== '.') {
                return relDir.split('/').filter(Boolean).map(sanitizeSharePointSegment);
            }
        }
    }
    const exp = sanitizeSharePointSegment(docRow.expediente_code || (docRow.expediente_id ? `EXP_${docRow.expediente_id}` : 'GENERAL'));
    return [depCode, exp];
}

function findPgDumpBinary() {
    const candidates = [
        'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe',
        'C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe',
        'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe',
        'C:\\Program Files\\PostgreSQL\\15\\bin\\pg_dump.exe',
        'C:\\Program Files\\PostgreSQL\\14\\bin\\pg_dump.exe',
        '/usr/bin/pg_dump',
        '/usr/local/bin/pg_dump'
    ];
    for (const p of candidates) {
        if (fs.existsSync(p)) return p;
    }
    return 'pg_dump';
}

async function generateCompressedDbBackup(outGzPath) {
    const pgDumpBin = findPgDumpBinary();
    const dbHost = process.env.DB_HOST || 'localhost';
    const dbPort = String(process.env.DB_PORT || '5432');
    const dbUser = process.env.DB_USER || 'postgres';
    const dbName = process.env.DB_NAME || 'sena_db';
    const dbPass = process.env.DB_PASSWORD || '';

    const args = ['-h', dbHost, '-p', dbPort, '-U', dbUser, '-d', dbName, '--no-owner', '--no-privileges'];
    const proc = spawn(pgDumpBin, args, {
        env: { ...process.env, PGPASSWORD: dbPass },
        stdio: ['ignore', 'pipe', 'pipe']
    });

    let stderrText = '';
    proc.stderr.on('data', (chunk) => { stderrText += chunk.toString(); });

    const gzip = zlib.createGzip({ level: 6 });
    const outStream = fs.createWriteStream(outGzPath);

    await Promise.all([
        pipeline(proc.stdout, gzip, outStream),
        new Promise((resolve, reject) => {
            proc.on('error', (err) => reject(new Error(`No se pudo ejecutar pg_dump (${pgDumpBin}): ${err.message}`)));
            proc.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`pg_dump terminó con código ${code}: ${stderrText.slice(0, 300)}`));
            });
        })
    ]);
    return outGzPath;
}

// ============================================================================
// EJECUCIÓN DE JOBS (ARCHIVOS AISLADOS POR CENTRO + RESPALDO BD)
// ============================================================================
async function executeCustodyJob({ targetId, kind, force = false, userId = null }) {
    const id = Number(targetId);
    const existing = jobsByTarget.get(id);
    if (existing && existing.status === 'running') {
        throw new Error('Ya hay un proceso de copia ejecutándose para este SharePoint.');
    }

    const tRes = await pool.query('SELECT * FROM sharepoint_targets WHERE id = $1 LIMIT 1', [id]);
    const target = tRes.rows[0];
    if (!target) throw new Error('Destino SharePoint no encontrado.');
    if (!target.site_url || !target.library_server_rel) {
        throw new Error('Este destino aún no tiene un enlace de SharePoint configurado.');
    }
    if (!Number(target.enabled)) {
        throw new Error('Este destino SharePoint está deshabilitado. Actívelo y guarde la configuración antes de copiar.');
    }

    const sess = getSession(id);
    if (sess.status !== 'ready') {
        throw new Error('Primero conecte e inicie sesión en Microsoft 365 para este SharePoint.');
    }

    const job = {
        id: `sp_${id}_${Date.now()}`,
        targetId: id,
        kind, // 'files' | 'db' | 'all'
        status: 'running',
        cancelled: false,
        total: 0,
        processed: 0,
        transferred: 0,
        skipped: 0,
        errors: 0,
        currentItem: 'Preparando conexión con SharePoint...',
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        logs: []
    };
    jobsByTarget.set(id, job);

    (async () => {
        const folderCache = new Set();
        try {
            let ctx = await getSharePointContext(id, target.site_url);
            const rootBase = [target.library_server_rel, target.base_folder]
                .map((p) => String(p || '').replace(/^\/+|\/+$/g, ''))
                .filter(Boolean)
                .join('/');
            const rootFolder = '/' + rootBase;
            addJobLog(job, `Conectado a ${target.site_url} → Carpeta custodia: ${rootFolder}`);

            const storageRes = await pool.query(`SELECT value FROM system_settings WHERE key = 'storage_path' LIMIT 1`).catch(() => ({ rows: [] }));
            const storageSetting = storageRes.rows?.[0]?.value || '';

            // 1. Copia de archivos estrictamente filtrados por regional_code + center_code
            if (kind === 'files' || kind === 'all') {
                const docsRes = await pool.query(
                    `SELECT d.id, d.expediente_id, d.filename,
                            COALESCE(d.path, d.storage_path) AS local_path,
                            d.file_sha256, d.sharepoint_target_id,
                            o.regional_code, o.center_code, o.section_code, o.subsection_code,
                            e.expediente_code
                     FROM documents d
                     JOIN organization_structure o ON o.id = d.organization_id
                     LEFT JOIN expedientes e ON e.id = d.expediente_id
                     WHERE o.regional_code = $1 AND o.center_code = $2
                     ORDER BY d.id ASC`,
                    [target.regional_code, target.center_code]
                );
                const docs = docsRes.rows || [];
                job.total += docs.length;
                addJobLog(job, `Documentos encontrados SOLO para ${target.regional_code}/${target.center_code}: ${docs.length}`);

                for (const doc of docs) {
                    if (job.cancelled) break;
                    job.currentItem = `Copiando doc #${doc.id}: ${doc.filename || 'archivo'}`;
                    try {
                        const physicalPath = resolveLocalFile(doc.local_path, storageSetting);
                        if (!physicalPath) {
                            throw new Error(`Archivo local no encontrado en disco: ${doc.local_path || '(vacío)'}`);
                        }
                        const stat = fs.statSync(physicalPath);
                        const sha256 = await computeFileSha256(physicalPath);

                        if (!force && Number(doc.sharepoint_target_id) === id && doc.file_sha256 === sha256) {
                            job.skipped++;
                            job.processed++;
                            continue;
                        }

                        ctx = await refreshContextIfNeeded(id, ctx);
                        const relSegments = buildRelativeTrdPath(doc, storageSetting);
                        const remoteFolder = await ensureSharePointFolder(
                            ctx,
                            `${rootFolder}/Archivos_TRD/${relSegments.join('/')}`,
                            folderCache
                        );
                        const fileName = doc.filename || path.basename(physicalPath);
                        const remotePath = await uploadFileToSharePoint(ctx, remoteFolder, fileName, physicalPath);

                        await pool.query(
                            `UPDATE documents
                             SET sharepoint_target_id = $1,
                                 sharepoint_path = $2,
                                 sharepoint_synced_at = CURRENT_TIMESTAMP,
                                 file_sha256 = $3
                             WHERE id = $4`,
                            [id, remotePath, sha256, doc.id]
                        );
                        await pool.query(
                            `INSERT INTO sharepoint_transfer_logs (
                                target_id, transfer_kind, document_id, expediente_id,
                                local_path, remote_path, sha256, file_size, status, transferred_by
                            ) VALUES ($1,'document',$2,$3,$4,$5,$6,$7,'transferred',$8)`,
                            [id, doc.id, doc.expediente_id || null, physicalPath, remotePath, sha256, stat.size, userId]
                        );
                        job.transferred++;
                    } catch (err) {
                        job.errors++;
                        const msg = String(err.message || err);
                        addJobLog(job, `ERROR doc #${doc.id} (${doc.filename}): ${msg}`);
                        await pool.query(
                            `INSERT INTO sharepoint_transfer_logs (
                                target_id, transfer_kind, document_id, expediente_id,
                                local_path, status, error_message, transferred_by
                            ) VALUES ($1,'document',$2,$3,$4,'error',$5,$6)`,
                            [id, doc.id, doc.expediente_id || null, doc.local_path || '', msg.slice(0, 500), userId]
                        ).catch(() => {});
                    }
                    job.processed++;
                }

                await pool.query(
                    `UPDATE sharepoint_targets
                     SET last_sync_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                     WHERE id = $1`,
                    [id]
                );
            }

            // 2. Respaldo comprimido de Base de Datos PostgreSQL (si se solicitó o en 'all' con include_db_backup=1)
            const shouldBackupDb = !job.cancelled && (kind === 'db' || (kind === 'all' && Number(target.include_db_backup) === 1));
            if (shouldBackupDb) {
                job.total += 1;
                const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
                const backupName = `sena_db_${stamp}.sql.gz`;
                const tmpGz = path.join(getTempRoot(), backupName);
                job.currentItem = `Generando respaldo comprimido de BD (${backupName})...`;
                addJobLog(job, job.currentItem);
                try {
                    await generateCompressedDbBackup(tmpGz);
                    const stat = fs.statSync(tmpGz);
                    const sha256 = await computeFileSha256(tmpGz);
                    job.currentItem = `Subiendo respaldo de BD (${(stat.size / (1024 * 1024)).toFixed(2)} MB)...`;
                    addJobLog(job, job.currentItem);

                    ctx = await refreshContextIfNeeded(id, ctx);
                    const backupFolder = await ensureSharePointFolder(ctx, `${rootFolder}/Respaldos_BD`, folderCache);
                    const remotePath = await uploadFileToSharePoint(ctx, backupFolder, backupName, tmpGz);

                    await pool.query(
                        `INSERT INTO sharepoint_transfer_logs (
                            target_id, transfer_kind, local_path, remote_path, sha256, file_size, status, transferred_by
                        ) VALUES ($1,'db_backup',$2,$3,$4,$5,'transferred',$6)`,
                        [id, backupName, remotePath, sha256, stat.size, userId]
                    );
                    await pool.query(
                        `UPDATE sharepoint_targets
                         SET last_db_backup_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                         WHERE id = $1`,
                        [id]
                    );
                    job.transferred++;
                    addJobLog(job, `✅ Respaldo BD copiado en SharePoint: ${remotePath}`);
                } catch (err) {
                    job.errors++;
                    const msg = String(err.message || err);
                    addJobLog(job, `ERROR respaldo BD: ${msg}`);
                    await pool.query(
                        `INSERT INTO sharepoint_transfer_logs (
                            target_id, transfer_kind, local_path, status, error_message, transferred_by
                        ) VALUES ($1,'db_backup',$2,'error',$3,$4)`,
                        [id, backupName, msg.slice(0, 500), userId]
                    ).catch(() => {});
                } finally {
                    try { if (fs.existsSync(tmpGz)) fs.unlinkSync(tmpGz); } catch (_) {}
                }
                job.processed++;
            }

            job.status = job.cancelled ? 'cancelled' : (job.errors > 0 && job.transferred === 0 ? 'error' : 'completed');
            job.finishedAt = new Date().toISOString();
            job.currentItem = job.cancelled
                ? 'Copia cancelada por el usuario.'
                : `Finalizado: ${job.transferred} copiado(s), ${job.skipped} sin cambios, ${job.errors} error(es).`;
            addJobLog(job, job.currentItem);

            await pool.query(
                `UPDATE sharepoint_targets
                 SET last_status = $1, last_message = $2, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $3`,
                [job.status, job.currentItem, id]
            );
        } catch (err) {
            job.status = 'error';
            job.error = err.message;
            job.finishedAt = new Date().toISOString();
            job.currentItem = `Error: ${err.message}`;
            addJobLog(job, `ERROR CRÍTICO: ${err.message}`);
            await pool.query(
                `UPDATE sharepoint_targets SET last_status = 'error', last_message = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
                [String(err.message).slice(0, 400), id]
            ).catch(() => {});
        }
    })();

    return job;
}

// ============================================================================
// ENDPOINTS HTTP
// ============================================================================
exports.listTargets = async (_req, res) => {
    try {
        await ensureCustodySchema(pool);
        const rowsRes = await pool.query(`
            SELECT t.*,
                COALESCE((
                    SELECT COUNT(*)::int FROM documents d
                    JOIN organization_structure o ON o.id = d.organization_id
                    WHERE o.regional_code = t.regional_code AND o.center_code = t.center_code
                ), 0) AS total_docs,
                COALESCE((
                    SELECT COUNT(*)::int FROM documents d
                    JOIN organization_structure o ON o.id = d.organization_id
                    WHERE o.regional_code = t.regional_code AND o.center_code = t.center_code
                      AND d.sharepoint_target_id = t.id
                ), 0) AS synced_docs,
                COALESCE((
                    SELECT COUNT(*)::int FROM sharepoint_transfer_logs l
                    WHERE l.target_id = t.id AND l.status = 'error'
                ), 0) AS error_logs
            FROM sharepoint_targets t
            ORDER BY t.regional_code, t.center_code DESC
        `);

        const data = rowsRes.rows.map((t) => ({
            ...t,
            pending_docs: Math.max(0, Number(t.total_docs) - Number(t.synced_docs)),
            session: getPublicSession(t.id),
            job: getPublicJob(t.id)
        }));
        res.json({ data });
    } catch (err) {
        console.error('[SP-CUSTODY] listTargets error:', err);
        res.status(500).json({ error: 'Error al consultar destinos SharePoint: ' + err.message });
    }
};

exports.createTarget = async (req, res) => {
    const {
        regional_code = '68',
        center_code,
        name,
        library_url = '',
        base_folder = '',
        transfer_mode = 'copy',
        include_db_backup = 0,
        enabled = 0
    } = req.body || {};

    if (!String(center_code || '').trim() || !String(name || '').trim()) {
        return res.status(400).json({ error: 'Código de centro y nombre son obligatorios.' });
    }
    try {
        await ensureCustodySchema(pool);
        const parsed = parseSharePointLibraryUrl(library_url);
        const hasUrl = Boolean(parsed.site_url);
        const r = await pool.query(
            `INSERT INTO sharepoint_targets (
                regional_code, center_code, name, library_url, site_url, library_server_rel,
                base_folder, transfer_mode, include_db_backup, enabled, last_status, last_message
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
            [
                String(regional_code).trim(),
                String(center_code).trim(),
                String(name).trim(),
                String(library_url).trim(),
                parsed.site_url,
                parsed.library_server_rel,
                sanitizeSharePointSegment(base_folder || `Custodia_${center_code}`),
                transfer_mode === 'move' ? 'move' : 'copy',
                Number(include_db_backup) === 1 ? 1 : 0,
                hasUrl && Number(enabled) === 1 ? 1 : 0,
                hasUrl ? 'configurado' : 'pendiente_enlace',
                hasUrl ? 'Destino SharePoint configurado.' : 'Pendiente de recibir enlace SharePoint.'
            ]
        );
        res.json({ message: 'Destino SharePoint creado.', data: r.rows[0] });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
};

exports.updateTarget = async (req, res) => {
    const id = Number(req.params.id);
    const { name, library_url, base_folder, transfer_mode, include_db_backup, enabled } = req.body || {};
    try {
        await ensureCustodySchema(pool);
        const curRes = await pool.query('SELECT * FROM sharepoint_targets WHERE id = $1 LIMIT 1', [id]);
        if (!curRes.rows.length) return res.status(404).json({ error: 'Destino no encontrado.' });
        const cur = curRes.rows[0];

        const nextUrl = library_url !== undefined ? String(library_url || '').trim() : cur.library_url;
        const parsed = parseSharePointLibraryUrl(nextUrl);
        const hasUrl = Boolean(parsed.site_url);
        const nextEnabled = enabled !== undefined ? (hasUrl && (enabled === 1 || enabled === true || enabled === '1') ? 1 : 0) : cur.enabled;

        const upd = await pool.query(
            `UPDATE sharepoint_targets
             SET name = $1,
                 library_url = $2,
                 site_url = $3,
                 library_server_rel = $4,
                 base_folder = $5,
                 transfer_mode = $6,
                 include_db_backup = $7,
                 enabled = $8,
                 last_status = CASE WHEN $9::boolean AND last_status = 'pendiente_enlace' THEN 'configurado' WHEN NOT $9::boolean THEN 'pendiente_enlace' ELSE last_status END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $10
             RETURNING *`,
            [
                name !== undefined ? String(name).trim() : cur.name,
                nextUrl,
                parsed.site_url,
                parsed.library_server_rel,
                base_folder !== undefined ? sanitizeSharePointSegment(base_folder) : cur.base_folder,
                transfer_mode === 'move' ? 'move' : 'copy',
                include_db_backup !== undefined ? (Number(include_db_backup) === 1 || include_db_backup === true ? 1 : 0) : cur.include_db_backup,
                nextEnabled,
                hasUrl,
                id
            ]
        );
        res.json({ message: 'Configuración SharePoint guardada.', data: upd.rows[0] });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
};

exports.authStart = async (req, res) => {
    const id = Number(req.params.id);
    try {
        const tRes = await pool.query('SELECT * FROM sharepoint_targets WHERE id = $1 LIMIT 1', [id]);
        const target = tRes.rows[0];
        if (!target) return res.status(404).json({ error: 'Destino no encontrado.' });
        if (!target.library_url && !target.site_url) {
            return res.status(400).json({ error: 'Configure primero la URL de la biblioteca SharePoint.' });
        }

        const { sess, page } = await ensureBrowserPage(id);
        addSessionLog(sess, `Abriendo SharePoint: ${target.library_url || target.site_url}`);
        await page.goto(target.library_url || target.site_url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await sleep(2500);
        const auth = await detectAuthState(sess);
        await captureFrame(sess, true);
        if (auth.needsAuth) {
            ensureFrameCaptureLoop(sess);
        } else {
            sess.status = 'ready';
            addSessionLog(sess, 'Sesión activa y lista para copiar archivos.');
        }
        res.json({ success: true, needsAuth: auth.needsAuth, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.authStatus = (req, res) => {
    res.json({ session: getPublicSession(Number(req.params.id)) });
};

exports.authFrame = (req, res) => {
    const s = getSession(Number(req.params.id));
    res.json({ frame: s.lastFrame, session: getPublicSession(Number(req.params.id)) });
};

exports.authCredentials = async (req, res) => {
    const id = Number(req.params.id);
    const { email, password } = req.body || {};
    if (!email && !password) return res.status(400).json({ error: 'Ingrese correo o contraseña.' });
    try {
        const { sess, page } = await ensureBrowserPage(id);
        if (email) {
            sess.userEmail = String(email).trim();
            const emailInput = await page.$('input[type="email"][name="loginfmt"], input#i0116');
            if (emailInput) {
                await emailInput.click({ clickCount: 3 });
                await emailInput.type(String(email).trim(), { delay: 30 });
                await Promise.all([page.click('#idSIButton9').catch(() => {}), sleep(2200)]);
            }
        }
        if (password) {
            await page.waitForSelector('input[type="password"][name="passwd"], input#i0118', { timeout: 8000 }).catch(() => {});
            const passInput = await page.$('input[type="password"][name="passwd"], input#i0118');
            if (passInput) {
                await passInput.click({ clickCount: 3 });
                await passInput.type(String(password), { delay: 25 });
                await Promise.all([page.click('#idSIButton9').catch(() => {}), sleep(3200)]);
            }
        }
        const auth = await detectAuthState(sess);
        if (auth.hasStayBtn) {
            await page.click('#idSIButton9').catch(() => {});
            await sleep(2000);
        }
        const postAuth = await detectAuthState(sess);
        await captureFrame(sess, true);
        if (postAuth.needsAuth) ensureFrameCaptureLoop(sess);
        res.json({ success: true, needsAuth: postAuth.needsAuth, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.authClick = async (req, res) => {
    const id = Number(req.params.id);
    const { x, y } = req.body || {};
    const sess = getSession(id);
    if (!sess.page || sess.page.isClosed()) return res.status(400).json({ error: 'No hay ventana abierta.' });
    try {
        await sess.page.mouse.click(Number(x), Number(y));
        await sleep(1200);
        const auth = await detectAuthState(sess);
        await captureFrame(sess, true);
        res.json({ success: true, needsAuth: auth.needsAuth, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.authType = async (req, res) => {
    const id = Number(req.params.id);
    const { text, pressEnter } = req.body || {};
    const sess = getSession(id);
    if (!sess.page || sess.page.isClosed()) return res.status(400).json({ error: 'No hay ventana abierta.' });
    try {
        if (text) await sess.page.keyboard.type(String(text), { delay: 25 });
        if (pressEnter) await sess.page.keyboard.press('Enter');
        await sleep(1200);
        await detectAuthState(sess);
        await captureFrame(sess, true);
        res.json({ success: true, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.authPressKey = async (req, res) => {
    const id = Number(req.params.id);
    const { key } = req.body || {};
    const sess = getSession(id);
    if (!sess.page || sess.page.isClosed()) return res.status(400).json({ error: 'No hay ventana abierta.' });
    try {
        await sess.page.keyboard.press(String(key || 'Enter'));
        await sleep(1000);
        await detectAuthState(sess);
        await captureFrame(sess, true);
        res.json({ success: true, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.authClose = async (req, res) => {
    const id = Number(req.params.id);
    const sess = getSession(id);
    try {
        if (sess.frameTimer) {
            clearInterval(sess.frameTimer);
            sess.frameTimer = null;
        }
        if (sess.browser) {
            await sess.browser.close().catch(() => {});
            sess.browser = null;
            sess.page = null;
        }
        sess.status = 'idle';
        sess.mfaNumber = null;
        sess.authPrompt = null;
        sess.lastFrame = null;
        res.json({ success: true, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.startSyncFiles = async (req, res) => {
    try {
        const job = await executeCustodyJob({
            targetId: req.params.id,
            kind: 'files',
            force: Boolean(req.body?.force),
            userId: req.user?.id || null
        });
        res.json({ success: true, job: getPublicJob(job.targetId) });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
};

exports.startBackupDb = async (req, res) => {
    try {
        const job = await executeCustodyJob({
            targetId: req.params.id,
            kind: 'db',
            force: true,
            userId: req.user?.id || null
        });
        res.json({ success: true, job: getPublicJob(job.targetId) });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
};

exports.startSyncAll = async (req, res) => {
    try {
        const job = await executeCustodyJob({
            targetId: req.params.id,
            kind: 'all',
            force: Boolean(req.body?.force),
            userId: req.user?.id || null
        });
        res.json({ success: true, job: getPublicJob(job.targetId) });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
};

exports.getJobStatus = (req, res) => {
    res.json({ job: getPublicJob(Number(req.params.id)) });
};

exports.cancelJob = (req, res) => {
    const j = jobsByTarget.get(Number(req.params.id));
    if (j && j.status === 'running') {
        j.cancelled = true;
        addJobLog(j, 'Solicitud de cancelación recibida.');
    }
    res.json({ success: true, job: getPublicJob(Number(req.params.id)) });
};

exports.getLogs = async (req, res) => {
    const id = Number(req.params.id);
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 50)));
    try {
        const r = await pool.query(
            `SELECT l.*, d.filename
             FROM sharepoint_transfer_logs l
             LEFT JOIN documents d ON d.id = l.document_id
             WHERE l.target_id = $1
             ORDER BY l.transferred_at DESC
             LIMIT $2`,
            [id, limit]
        );
        res.json({ data: r.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.ensureCustodySchema = ensureCustodySchema;
exports.parseSharePointLibraryUrl = parseSharePointLibraryUrl;
