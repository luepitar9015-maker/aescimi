/**
 * Controlador Multi-SharePoint de Custodia y Copia de Seguridad.
 * - Soporta tanto URLs directas de bibliotecas/carpetas SharePoint como enlaces compartidos (/:f:/t/..., /:f:/s/..., /:f:/p/...).
 * - Resuelve automáticamente los enlaces compartidos a (site_url, library_server_rel) tras autenticar Microsoft 365.
 * - Aísla estrictamente los archivos por (regional_code, center_code).
 *   Ej.: 68/9224 (CIMI) copia todas las carpetas del CIMI (incluidos registros heredados con org_id huérfano bajo /9224/ o /689224/)
 *        + respaldo comprimido opcional de BD PostgreSQL.
 * - Motor de copia masiva optimizado (concurrencia controlada, reintentos con Retry-After ante HTTP 429/503,
 *   renovación atómica de FormDigestValue y salto rápido de archivos ya copiados).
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
const { encryptSecret, decryptSecret } = require('../utils/cryptoVault');

const OLD_CIMI_URLS = [
    'https://sena4.sharepoint.com/teams/CENTROINDUSTRIALDEMATENIMIENTOINTEGRAL/Gestin%20Documental/Forms/AllItems.aspx',
    'https://sena4.sharepoint.com/:f:/t/CENTROINDUSTRIALDEMATENIMIENTOINTEGRAL/IgBpYiHLyLfHSqt7hbNZ4mUwASoOcD462jo9TCYFx5fFpNY?e=WMZd8T',
];
const CIMI_DEFAULT_URL = 'https://sena4.sharepoint.com/:f:/t/CENTROINDUSTRIALDEMATENIMIENTOINTEGRAL/IgBpYiHLyLfHSqt7hbNZ4mUwASoOcD462jo9TCYFx5fFpNY?e=9b2sep';

const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB chunks para archivos > 15 MB
const SIMPLE_UPLOAD_LIMIT = 15 * 1024 * 1024; // 15 MB
const UPLOAD_CONCURRENCY = 3; // Workers paralelos suaves con CPU/RAM/PostgreSQL
const MAX_HTTP_RETRIES = 4;
const MAX_CONSECUTIVE_AUTH_ERRORS = 6;
const MAX_CONSECUTIVE_ERRORS = 25;
const TARGET_STATS_CACHE_TTL_MS = 30 * 1000;

const sessionsByTarget = new Map(); // targetId -> session object
const jobsByTarget = new Map(); // targetId -> job object
const targetStatsCache = new Map(); // targetId -> { ts, total_docs, synced_docs, error_logs }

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

function isSharePointSharingLink(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        return /^\/:[a-z]:\/[a-z]\//i.test(u.pathname);
    } catch (_) {
        return false;
    }
}

function parseSharePointLibraryUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return { site_url: '', library_server_rel: '', is_sharing_link: false };
    if (!isAllowedSharePointUrl(trimmed)) {
        throw new Error('La URL debe ser HTTPS y pertenecer a un dominio *.sharepoint.com o *.sharepoint.us');
    }
    const u = new URL(trimmed);
    const decodedPath = safeDecode(u.pathname).replace(/\/+$/, '');

    // Enlace compartido tipo /:f:/t/CENTROINDUSTRIAL.../token?e=...
    const sharingMatch = decodedPath.match(/^\/:[a-z]:\/([tspg])\/([^/]+)/i);
    if (sharingMatch) {
        const kind = sharingMatch[1].toLowerCase();
        const seg = sharingMatch[2];
        let siteUrl = u.origin;
        if (kind === 't') siteUrl = `${u.origin}/teams/${seg}`;
        else if (kind === 's') siteUrl = `${u.origin}/sites/${seg}`;
        else if (kind === 'p') siteUrl = `${u.origin}/personal/${seg}`;
        // library_server_rel se resolverá automáticamente tras iniciar sesión en M365
        return { site_url: siteUrl, library_server_rel: '', is_sharing_link: true };
    }

    // URL directa con ?id= o ?RootFolder= (ej. AllItems.aspx?id=%2Fteams%2F...%2FGESTION%20DOCUMENTAL%20CIMI%202026)
    const idParam = u.searchParams.get('id') || u.searchParams.get('RootFolder') || '';
    const siteMatch = decodedPath.match(/^(\/(?:teams|sites|personal)\/[^/]+)(?:\/(.*))?$/i);
    if (siteMatch) {
        const sitePath = siteMatch[1];
        const siteUrl = `${u.origin}${sitePath}`;
        if (idParam && idParam.startsWith('/')) {
            return { site_url: siteUrl, library_server_rel: idParam.replace(/\/+$/, ''), is_sharing_link: false };
        }
        const rest = String(siteMatch[2] || '').replace(/\/Forms\/.*$/i, '').replace(/\/+$/, '');
        const libraryServerRel = rest ? `${sitePath}/${rest}` : `${sitePath}/Documentos compartidos`;
        return { site_url: siteUrl, library_server_rel: libraryServerRel, is_sharing_link: false };
    }

    const cleaned = idParam && idParam.startsWith('/')
        ? idParam.replace(/\/+$/, '')
        : decodedPath.replace(/\/Forms\/.*$/i, '').replace(/\/+$/, '');
    return { site_url: u.origin, library_server_rel: cleaned, is_sharing_link: false };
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
            needsOtp: false,
            canResendMfa: false,
            authStateType: 'idle',
            authPrompt: null,
            currentUrl: '',
            userEmail: '',
            userPassword: '',
            hasSavedPassword: false,
            resolvedFolder: '',
            lastFrame: null,
            lastFrameAt: 0,
            logs: [],
            frameTimer: null,
            _capturing: false,
            _triedAutoEmail: false,
            _triedAutoPass: false,
            _clickedAuthPushCount: 0,
            _clickedUsePassCount: 0,
            _clickedVerifyCount: 0,
            _autoResendCount: 0,
            _loopBusy: false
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

async function loadSavedTargetCreds(targetId) {
    const id = Number(targetId);
    const emailKey = `sp_custody_email_${id}`;
    const passKey = `sp_custody_pass_${id}`;
    try {
        const res = await pool.query(
            `SELECT key, value FROM system_settings WHERE key = ANY($1::text[])`,
            [[emailKey, passKey]]
        );
        const map = {};
        for (const r of (res.rows || [])) map[r.key] = String(r.value || '').trim();
        return {
            email: map[emailKey] || '',
            password: decryptSecret(map[passKey] || '')
        };
    } catch (_) {
        return { email: '', password: '' };
    }
}

async function saveTargetCreds(targetId, email, password) {
    const id = Number(targetId);
    const emailKey = `sp_custody_email_${id}`;
    const passKey = `sp_custody_pass_${id}`;
    try {
        if (email && String(email).trim()) {
            await pool.query(
                `INSERT INTO system_settings (key, value) VALUES ($1, $2)
                 ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
                [emailKey, String(email).trim()]
            );
        }
        if (password && String(password).trim()) {
            await pool.query(
                `INSERT INTO system_settings (key, value) VALUES ($1, $2)
                 ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
                [passKey, encryptSecret(String(password))]
            );
        }
    } catch (_) {}
}

function getPublicSession(targetId) {
    const s = getSession(targetId);
    return {
        status: s.status,
        mfaNumber: s.mfaNumber,
        needsOtp: Boolean(s.needsOtp),
        canResendMfa: Boolean(s.canResendMfa),
        authStateType: s.authStateType || s.status,
        authPrompt: s.authPrompt,
        currentUrl: s.currentUrl,
        userEmail: s.userEmail,
        hasSavedPassword: Boolean(s.hasSavedPassword || s.userPassword),
        resolvedFolder: s.resolvedFolder,
        hasFrame: Boolean(s.lastFrame),
        logs: s.logs.slice(-30)
    };
}

function getPublicJob(targetId) {
    const j = jobsByTarget.get(Number(targetId));
    if (!j) return null;
    const elapsedSec = Math.max(1, (Date.now() - new Date(j.startedAt).getTime()) / 1000);
    const completedNow = j.transferred + j.errors;
    const filesPerSec = completedNow > 0 ? Number((completedNow / elapsedSec).toFixed(2)) : 0;
    const bytesPerSec = j.bytesTransferred > 0 ? Math.round(j.bytesTransferred / elapsedSec) : 0;
    const remaining = Math.max(0, j.total - j.processed);
    const etaSeconds = (j.status === 'running' && filesPerSec > 0 && remaining > 0)
        ? Math.round(remaining / filesPerSec)
        : 0;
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
        bytesTransferred: j.bytesTransferred,
        filesPerSec,
        bytesPerSec,
        etaSeconds,
        currentItem: j.currentItem,
        error: j.error,
        startedAt: j.startedAt,
        finishedAt: j.finishedAt,
        logs: j.logs.slice(-60)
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
            'SharePoint CIMI · GESTION DOCUMENTAL CIMI 2026',
            CIMI_DEFAULT_URL,
            cimiParsed.site_url,
            cimiParsed.library_server_rel,
            '',
            'copy',
            1,
            1,
            'configurado',
            'Enlace compartido GESTION DOCUMENTAL CIMI 2026 listo. Conecte Microsoft 365 para resolver la carpeta e iniciar la copia masiva.'
        ]
    );

    // Migración idempotente: si el target 68/9224 tiene URL antigua o se resolvió erróneamente al OneDrive personal (/personal/...), restaurar al enlace de equipo
    await targetPool.query(
        `UPDATE sharepoint_targets
         SET name = 'SharePoint CIMI · GESTION DOCUMENTAL CIMI 2026',
             library_url = $1,
             site_url = $2,
             library_server_rel = '',
             base_folder = '',
             enabled = 1,
             include_db_backup = 1,
             last_status = 'configurado',
             last_message = 'Enlace compartido GESTION DOCUMENTAL CIMI 2026 listo. Conecte Microsoft 365 para resolver la carpeta del equipo (no OneDrive personal).',
             updated_at = CURRENT_TIMESTAMP
         WHERE regional_code = '68' AND center_code = '9224'
           AND (
                library_url = ANY($3::text[])
             OR library_url = ''
             OR library_url IS NULL
             OR LOWER(COALESCE(site_url, '')) LIKE '%-my.sharepoint.%'
             OR LOWER(COALESCE(library_server_rel, '')) LIKE '/personal/%'
           )`,
        [CIMI_DEFAULT_URL, cimiParsed.site_url, OLD_CIMI_URLS]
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

/**
 * Extrae el prefijo esperado de sitio SharePoint desde target.library_url
 * (ej. /teams/CENTROINDUSTRIALDEMATENIMIENTOINTEGRAL) para impedir que un enlace
 * de equipo/sitio resuelva accidentalmente al OneDrive personal (/personal/...).
 */
function getExpectedSitePathFromUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        const decoded = safeDecode(u.pathname);
        const mShare = decoded.match(/^\/:[a-z]:\/([tspg])\/([^/]+)/i);
        if (mShare) {
            const k = mShare[1].toLowerCase();
            if (k === 't') return { host: u.hostname.toLowerCase(), sitePath: `/teams/${mShare[2]}`, isTeamOrSite: true };
            if (k === 's') return { host: u.hostname.toLowerCase(), sitePath: `/sites/${mShare[2]}`, isTeamOrSite: true };
            if (k === 'p') return { host: u.hostname.toLowerCase(), sitePath: `/personal/${mShare[2]}`, isTeamOrSite: false };
        }
        const mSite = decoded.match(/^(\/(?:teams|sites|personal)\/[^/]+)/i);
        if (mSite) {
            const isPersonal = /^\/personal\//i.test(mSite[1]);
            return { host: u.hostname.toLowerCase(), sitePath: mSite[1], isTeamOrSite: !isPersonal };
        }
    } catch (_) {}
    return null;
}

function isResolvedTargetMatchingExpected(targetUrl, resolvedSiteUrl, resolvedServerRel) {
    const expected = getExpectedSitePathFromUrl(targetUrl);
    if (!expected) return true;
    const siteLower = String(resolvedSiteUrl || '').toLowerCase();
    const relLower = String(resolvedServerRel || '').toLowerCase();
    if (expected.isTeamOrSite) {
        if (siteLower.includes('-my.sharepoint.') || relLower.startsWith('/personal/')) {
            return false;
        }
        const expLower = expected.sitePath.toLowerCase();
        return siteLower.includes(expLower) && relLower.startsWith(expLower);
    }
    return true;
}

/**
 * Resuelve automáticamente la carpeta real (site_url + library_server_rel) desde la página
 * abierta en Puppeteer después de iniciar sesión en SharePoint (incluye enlaces /:f:/t/...).
 * Valida estrictamente que la ruta resuelta pertenezca al sitio/equipo del enlace original
 * y NUNCA acepte por error el OneDrive personal (/personal/...).
 */
async function resolveSharingLinkViaPage(targetId) {
    const id = Number(targetId);
    const sess = getSession(id);
    if (!sess.page || sess.page.isClosed()) return null;

    const tRes = await pool.query('SELECT * FROM sharepoint_targets WHERE id = $1 LIMIT 1', [id]);
    const target = tRes.rows[0];
    if (!target) return null;

    const readCurrentPageInfo = async () => {
        return sess.page.evaluate(() => {
            const href = window.location.href;
            const u = new URL(href);
            const ctx = window._spPageContextInfo || {};
            let webUrl = ctx.webAbsoluteUrl || '';
            if (!webUrl) {
                const m = href.match(/^(https:\/\/[^/]+\/(?:teams|sites|personal)\/[^/?#]+)/i);
                webUrl = m ? m[1] : u.origin;
            }
            const idParam = u.searchParams.get('id') || u.searchParams.get('RootFolder') || '';
            let rootFolder = idParam;
            if (!rootFolder && ctx.listUrl) rootFolder = ctx.listUrl;
            if (!rootFolder) {
                const decodedPath = decodeURIComponent(u.pathname).replace(/\/Forms\/.*$/i, '').replace(/\/+$/, '');
                if (!/^\/:[a-z]:\//i.test(decodedPath)) {
                    rootFolder = decodedPath;
                }
            }
            return {
                href,
                webUrl: webUrl.replace(/\/+$/, ''),
                rootFolder: String(rootFolder || '').replace(/\/+$/, ''),
                title: document.title || ''
            };
        }).catch(() => null);
    };

    const waitForResolved = async (maxLoops = 10) => {
        for (let i = 0; i < maxLoops; i++) {
            const cur = sess.page.url() || '';
            if (isMicrosoftLoginUrl(cur)) return null;
            const info = await readCurrentPageInfo();
            if (info && info.rootFolder && !/^\/:[a-z]:\//i.test(info.rootFolder)) {
                if (isResolvedTargetMatchingExpected(target.library_url, info.webUrl, info.rootFolder)) {
                    return info;
                }
            }
            await sleep(1200);
        }
        return null;
    };

    let urlInfo = await waitForResolved(6);

    // Si tras iniciar sesión la página cayó en OneDrive personal o en otro sitio, re-navegar al enlace original
    if (!urlInfo && target.library_url && !isMicrosoftLoginUrl(sess.page.url() || '')) {
        addSessionLog(sess, `Reabriendo enlace original para resolver la carpeta exacta del equipo (evitando OneDrive personal)...`);
        await sess.page.goto(target.library_url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await sleep(3000);
        urlInfo = await waitForResolved(12);
    }

    if (!urlInfo || !urlInfo.webUrl || !urlInfo.rootFolder || /^\/:[a-z]:\//i.test(urlInfo.rootFolder)) {
        const curInfo = await readCurrentPageInfo();
        if (curInfo && !isResolvedTargetMatchingExpected(target.library_url, curInfo.webUrl, curInfo.rootFolder)) {
            addSessionLog(sess, `⛔ BLOQUEADO: la página actual (${curInfo.webUrl}${curInfo.rootFolder}) no coincide con el sitio del enlace (${target.library_url}). No se usará OneDrive personal.`);
        }
        return null;
    }

    // Guardar carpeta real resuelta en PostgreSQL si es enlace compartido o aún estaba vacía / apuntaba a sitio incorrecto
    const curIsWrong = target.site_url && target.library_server_rel && !isResolvedTargetMatchingExpected(target.library_url, target.site_url, target.library_server_rel);
    const shouldUpdate = isSharePointSharingLink(target.library_url) || !target.library_server_rel || curIsWrong;
    if (shouldUpdate && (target.site_url !== urlInfo.webUrl || target.library_server_rel !== urlInfo.rootFolder)) {
        await pool.query(
            `UPDATE sharepoint_targets
             SET site_url = $1,
                 library_server_rel = $2,
                 last_status = CASE WHEN last_status = 'pendiente_enlace' THEN 'configurado' ELSE last_status END,
                 last_message = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $4`,
            [urlInfo.webUrl, urlInfo.rootFolder, `Carpeta SharePoint verificada: ${urlInfo.rootFolder}`, id]
        );
        targetStatsCache.delete(id);
        addSessionLog(sess, `✅ Carpeta SharePoint de equipo verificada y guardada: ${urlInfo.webUrl} → ${urlInfo.rootFolder}`);
    }
    sess.resolvedFolder = urlInfo.rootFolder;
    return urlInfo;
}

async function detectAuthState(sess) {
    const page = sess.page;
    if (!page || page.isClosed()) return { needsAuth: false, type: 'CLOSED' };
    const url = page.url() || '';
    sess.currentUrl = url;
    if (!isMicrosoftLoginUrl(url)) {
        sess.mfaNumber = null;
        sess.needsOtp = false;
        sess.canResendMfa = false;
        sess.authStateType = 'READY';
        sess.authPrompt = null;
        sess._clickedAuthPushCount = 0;
        sess._clickedUsePassCount = 0;
        sess._clickedVerifyCount = 0;
        sess._autoResendCount = 0;
        if (sess.status === 'waiting_auth') sess.status = 'ready';
        return { needsAuth: false, type: 'READY', url };
    }
    await flushMicrosoftLoginAnimations(page);
    const info = await page.evaluate((knownEmail) => {
        const lowerEmail = String(knownEmail || '').toLowerCase().trim();
        const bodyTxt = (document.body?.innerText || '').trim();
        const href = window.location.href || '';
        const clickables = Array.from(document.querySelectorAll('div[role="button"], button, a, div.table, [role="listitem"]'));

        if (/having trouble verifying your account|problemas para verificar su cuenta|try signing in again/i.test(bodyTxt)) {
            return { type: 'MFA_TROUBLE_ERROR' };
        }

        const resendLink = document.querySelector('#idA_SAOTCAS_Resend');
        if (resendLink && resendLink.offsetParent !== null) {
            return { type: 'MFA_RESEND' };
        }

        const mfaEl = document.querySelector('#idRichContext_DisplaySign, #displaySign, .displaySign, [data-bind*="displaySign"]');
        if (mfaEl && mfaEl.offsetParent !== null && (mfaEl.innerText || '').trim()) {
            return { type: 'MFA_NUMBER', mfaNumber: mfaEl.innerText.trim() };
        }

        const otpInput = document.querySelector('input[name="otc"], #idTxtBx_SAOTCC_OTC, input[type="tel"]');
        if (otpInput && otpInput.offsetParent !== null) {
            const errEl = document.querySelector('#idSpan_SAOTCC_Error_OTC, #error, .error');
            return { type: 'MFA_OTP', error: errEl?.innerText?.trim() || '' };
        }

        const primaryBtn = document.querySelector('#idSIButton9');
        const headingEl = document.querySelector('#landingTitle, #loginHeader, #heading, [role="heading"]');
        const heading = (headingEl?.innerText || '').trim();
        if (
            primaryBtn && primaryBtn.offsetParent !== null &&
            (/suspicious activity|actividad sospechosa|unusual about this sign-in|before you can continue, we need to verify/i.test(bodyTxt) ||
             /suspicious activity|actividad sospechosa/i.test(heading) ||
             /^verify$|^verificar$/i.test((primaryBtn.value || primaryBtn.innerText || '').trim()))
        ) {
            return { type: 'SUSPICIOUS_ACTIVITY_VERIFY', heading };
        }

        const usePwdOption = clickables.find(el =>
            el.offsetParent !== null &&
            /use my password|usar mi contrase|usar contrase|iniciar sesi[oó]n con contrase/i.test(el.innerText || '')
        );
        if (usePwdOption) {
            return { type: 'CHOOSE_USE_PASSWORD', heading };
        }

        const passInput = Array.from(document.querySelectorAll('input[type="password"][name="passwd"], input#i0118, input[type="password"]')).find(el => {
            if (el.offsetParent === null || el.getAttribute('aria-hidden') === 'true' || el.disabled || el.readOnly) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        });
        if (passInput) {
            const errEl = document.querySelector('#passwordError, .error');
            return { type: 'NEED_PASSWORD', hasPassInput: true, error: errEl?.innerText?.trim() || '', heading };
        }

        const authPushOption = clickables.find(el =>
            el.offsetParent !== null &&
            /approve a request on my microsoft authenticator|aprobar una solicitud en mi aplicaci[oó]n microsoft authenticator/i.test(el.innerText || '')
        );
        if (authPushOption && /verify your identity|verificar su identidad|comprobar su identidad|elegir un m[eé]todo/i.test(bodyTxt)) {
            return { type: 'CHOOSE_MFA_METHOD', heading };
        }

        const emailInput = Array.from(document.querySelectorAll('input[type="email"][name="loginfmt"], input#i0116, input[type="email"]')).find(el => {
            if (el.offsetParent === null || el.getAttribute('aria-hidden') === 'true' || el.disabled || el.readOnly) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        });
        if (emailInput) {
            const errEl = document.querySelector('#usernameError, .error');
            return { type: 'NEED_EMAIL', hasEmailInput: true, error: errEl?.innerText?.trim() || '', heading };
        }

        const kmsiBtn = document.querySelector('#idSIButton9, button[type="submit"]');
        if (kmsiBtn && kmsiBtn.offsetParent !== null && /mantener la sesi[oó]n|stay signed in/i.test(bodyTxt)) {
            return { type: 'KMSI_PROMPT', hasStayBtn: true, heading };
        }

        const otherTile = document.querySelector('#otherTile');
        const accountTile =
            (lowerEmail ? document.querySelector(`[data-test-id="${lowerEmail}"]`) : null) ||
            document.querySelector('#tilesHolder [data-test-id*="sena.edu.co"]') ||
            Array.from(document.querySelectorAll('#tilesHolder .table, #tilesHolder [role="listitem"], #tilesHolder [role="button"]')).find(
                el => el.offsetParent !== null && el.id !== 'otherTile' && (el.innerText || '').toLowerCase().includes('sena.edu.co')
            );
        if ((accountTile && accountTile.offsetParent !== null) || (otherTile && otherTile.offsetParent !== null)) {
            return {
                type: 'PICK_ACCOUNT',
                hasAccountTile: Boolean(accountTile && accountTile.offsetParent !== null),
                hasOtherTile: Boolean(otherTile && otherTile.offsetParent !== null),
                heading
            };
        }

        if (href.includes('/bridge/fido') || /face, fingerprint, pin or security key|rostro, huella digital, pin/i.test(bodyTxt)) {
            return { type: 'FIDO_BRIDGE', heading };
        }

        return { type: 'LOADING', heading, snippet: bodyTxt.slice(0, 140).replace(/\s+/g, ' ') };
    }, sess.userEmail).catch(() => ({ type: 'LOADING' }));

    sess.status = 'waiting_auth';
    sess.authStateType = info.type || 'LOADING';
    sess.mfaNumber = info.mfaNumber || null;
    sess.needsOtp = info.type === 'MFA_OTP';
    sess.canResendMfa = info.type === 'MFA_RESEND' || info.type === 'MFA_NUMBER';

    if (info.type === 'MFA_NUMBER' && info.mfaNumber) {
        sess.authPrompt = `Apruebe el número ${info.mfaNumber} en su app Microsoft Authenticator del celular.`;
    } else if (info.type === 'MFA_OTP') {
        sess.authPrompt = info.error
            ? `Código incorrecto: ${info.error}. Ingrese el código de 6 dígitos de Microsoft Authenticator.`
            : 'Ingrese el código de 6 dígitos que muestra su app Microsoft Authenticator.';
    } else if (info.type === 'MFA_RESEND') {
        sess.authPrompt = 'La solicitud expiró en el celular. Presione "Reenviar número al celular".';
    } else if (info.type === 'NEED_PASSWORD') {
        sess.authPrompt = info.error
            ? `Microsoft reportó: "${info.error}". Verifique su contraseña @sena.edu.co.`
            : 'Ingrese su contraseña de Microsoft 365 SENA.';
    } else if (info.type === 'NEED_EMAIL') {
        sess.authPrompt = info.error
            ? `Microsoft reportó: "${info.error}".`
            : 'Ingrese su correo institucional @sena.edu.co.';
    } else if (info.type === 'CHOOSE_MFA_METHOD') {
        sess.authPrompt = 'Activando "Aprobar solicitud en Microsoft Authenticator" para enviar el número al celular...';
    } else if (info.type === 'CHOOSE_USE_PASSWORD' || info.type === 'FIDO_BRIDGE') {
        sess.authPrompt = 'Omitiendo PIN / Passkey para usar contraseña y Microsoft Authenticator...';
    } else if (info.type === 'SUSPICIOUS_ACTIVITY_VERIFY') {
        sess.authPrompt = 'Confirmando pantalla de seguridad de Microsoft ("Verify") para pasar al Authenticator...';
    } else if (info.type === 'MFA_TROUBLE_ERROR') {
        sess.authPrompt = 'Microsoft reportó un problema verificando la sesión. Presione "Reiniciar sesión M365".';
    } else if (info.heading) {
        sess.authPrompt = info.heading;
    } else {
        sess.authPrompt = 'Procesando inicio de sesión de Microsoft 365...';
    }
    return { needsAuth: true, url, ...info };
}

async function fillVisibleInputAndSubmit(page, selectorList, textValue) {
    if (!page || page.isClosed() || !textValue) return false;
    await flushMicrosoftLoginAnimations(page);
    const focused = await page.evaluate((sels) => {
        for (const sel of sels) {
            const candidates = Array.from(document.querySelectorAll(sel));
            const el = candidates.find(c => {
                if (c.offsetParent === null || c.getAttribute('aria-hidden') === 'true' || c.disabled || c.readOnly) return false;
                const r = c.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
            });
            if (el) {
                el.focus();
                el.value = '';
                el.dispatchEvent(new Event('input', { bubbles: true }));
                return true;
            }
        }
        return false;
    }, selectorList).catch(() => false);

    if (!focused) return false;
    await sleep(100);
    await page.keyboard.down('Control').catch(() => {});
    await page.keyboard.press('KeyA').catch(() => {});
    await page.keyboard.up('Control').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await page.keyboard.type(String(textValue), { delay: 25 });
    await sleep(250);

    const clicked = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('#idSIButton9, button[type="submit"], input[type="submit"]'));
        const btn = btns.find(b => {
            if (b.offsetParent === null || b.disabled) return false;
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        });
        if (btn) {
            btn.click();
            return true;
        }
        return false;
    }).catch(() => false);

    if (!clicked) {
        await page.keyboard.press('Enter').catch(() => {});
    }
    return true;
}

async function advanceMicrosoftAuthSteps(sess, auth) {
    const page = sess.page;
    if (!page || page.isClosed() || !auth?.needsAuth) return false;

    if (auth.type === 'KMSI_PROMPT' || auth.hasStayBtn) {
        addSessionLog(sess, 'Aceptando "¿Mantener la sesión iniciada?"...');
        await page.click('#idSIButton9, input[type="submit"], button[type="submit"]').catch(() => {});
        await sleep(1800);
        await flushMicrosoftLoginAnimations(page);
        return true;
    }

    if (auth.type === 'PICK_ACCOUNT') {
        if (auth.hasAccountTile && (!sess.userEmail || auth.hasAccountTile)) {
            addSessionLog(sess, `Seleccionando cuenta institucional ${sess.userEmail || '@sena.edu.co'}...`);
            await page.evaluate((targetEmail) => {
                const lowerEmail = String(targetEmail || '').toLowerCase().trim();
                const tile =
                    (lowerEmail ? (document.querySelector(`[data-test-id="${lowerEmail}"] .table`) || document.querySelector(`[data-test-id="${lowerEmail}"]`)) : null) ||
                    document.querySelector('#tilesHolder [data-test-id*="sena.edu.co"] .table') ||
                    document.querySelector('#tilesHolder [data-test-id*="sena.edu.co"]') ||
                    Array.from(document.querySelectorAll('#tilesHolder .table, #tilesHolder [role="listitem"], #tilesHolder [role="button"]')).find(
                        el => el.offsetParent !== null && el.id !== 'otherTile' && (el.innerText || '').toLowerCase().includes('sena.edu.co')
                    );
                if (tile) tile.click();
            }, sess.userEmail).catch(() => {});
            await sleep(2000);
            await flushMicrosoftLoginAnimations(page);
            return true;
        } else if (auth.hasOtherTile) {
            addSessionLog(sess, 'Seleccionando "Usar otra cuenta"...');
            await page.click('#otherTile').catch(() => {});
            await sleep(1800);
            await flushMicrosoftLoginAnimations(page);
            return true;
        }
    }

    if (auth.type === 'NEED_EMAIL' && sess.userEmail && !sess._triedAutoEmail && !auth.error) {
        sess._triedAutoEmail = true;
        addSessionLog(sess, `Ingresando correo institucional: ${sess.userEmail}...`);
        const ok = await fillVisibleInputAndSubmit(page, ['input[type="email"][name="loginfmt"]', 'input#i0116', 'input[type="email"]'], sess.userEmail);
        if (ok) {
            await sleep(2500);
            await flushMicrosoftLoginAnimations(page);
            return true;
        }
        sess._triedAutoEmail = false;
    }

    if (auth.type === 'NEED_PASSWORD') {
        if (auth.error) {
            addSessionLog(sess, `⚠️ Microsoft reportó error en contraseña: ${auth.error}`);
            return false;
        }
        if (sess.userPassword && !sess._triedAutoPass) {
            sess._triedAutoPass = true;
            addSessionLog(sess, `Enviando contraseña guardada para ${sess.userEmail || 'cuenta M365'}...`);
            const ok = await fillVisibleInputAndSubmit(page, ['input[type="password"][name="passwd"]', 'input#i0118', 'input[type="password"]'], sess.userPassword);
            if (ok) {
                await sleep(2800);
                await flushMicrosoftLoginAnimations(page);
                return true;
            }
            sess._triedAutoPass = false;
        }
    }

    if (auth.type === 'FIDO_BRIDGE') {
        addSessionLog(sess, 'Omitiendo solicitud de PIN / Windows Hello...');
        await sleep(1200);
        await flushMicrosoftLoginAnimations(page);
        return true;
    }

    if (auth.type === 'SUSPICIOUS_ACTIVITY_VERIFY' && (sess._clickedVerifyCount || 0) < 3) {
        sess._clickedVerifyCount = (sess._clickedVerifyCount || 0) + 1;
        addSessionLog(sess, 'Confirmando verificación de seguridad de Microsoft ("Verify")...');
        await page.evaluate(() => {
            const btn = document.querySelector('#idSIButton9, input[type="submit"], button[type="submit"]');
            if (btn) btn.click();
        }).catch(() => {});
        await sleep(1800);
        await flushMicrosoftLoginAnimations(page);
        return true;
    }

    if (auth.type === 'CHOOSE_USE_PASSWORD' && (sess._clickedUsePassCount || 0) < 3) {
        sess._clickedUsePassCount = (sess._clickedUsePassCount || 0) + 1;
        addSessionLog(sess, 'Seleccionando "Usar mi contraseña" (omitiendo PIN/Passkey)...');
        await page.evaluate(() => {
            const clickables = Array.from(document.querySelectorAll('div[role="button"], button, a, div.table'));
            const usePwd = clickables.find(el =>
                el.offsetParent !== null &&
                /use my password|usar mi contrase|usar contrase|iniciar sesi[oó]n con contrase/i.test(el.innerText || '')
            );
            if (usePwd) usePwd.click();
        }).catch(() => {});
        await sleep(1800);
        await flushMicrosoftLoginAnimations(page);
        return true;
    }

    if (auth.type === 'CHOOSE_MFA_METHOD' && (sess._clickedAuthPushCount || 0) < 3) {
        sess._clickedAuthPushCount = (sess._clickedAuthPushCount || 0) + 1;
        addSessionLog(sess, 'Activando notificación push en Microsoft Authenticator para enviar el número al celular...');
        await page.evaluate(() => {
            const clickables = Array.from(document.querySelectorAll('div[role="button"], button, a, div.table'));
            const authPush = clickables.find(el =>
                el.offsetParent !== null &&
                /approve a request on my microsoft authenticator|aprobar una solicitud en mi aplicaci[oó]n microsoft authenticator/i.test(el.innerText || '')
            );
            if (authPush) authPush.click();
        }).catch(() => {});
        await sleep(2200);
        await flushMicrosoftLoginAnimations(page);
        return true;
    }

    if (auth.type === 'MFA_RESEND' && (sess._autoResendCount || 0) < 1) {
        sess._autoResendCount = (sess._autoResendCount || 0) + 1;
        addSessionLog(sess, 'Solicitud anterior expiró; reenviando número a Microsoft Authenticator...');
        await page.click('#idA_SAOTCAS_Resend').catch(() => {});
        await sleep(2200);
        await flushMicrosoftLoginAnimations(page);
        return true;
    }

    return false;
}

function ensureFrameCaptureLoop(sess) {
    if (sess.frameTimer) clearInterval(sess.frameTimer);
    sess.frameTimer = setInterval(async () => {
        if (!sess.page || sess.page.isClosed()) {
            clearInterval(sess.frameTimer);
            sess.frameTimer = null;
            return;
        }
        if (sess.status !== 'waiting_auth' || sess._loopBusy) return;
        sess._loopBusy = true;
        try {
            const auth = await detectAuthState(sess);
            if (auth.needsAuth) {
                const acted = await advanceMicrosoftAuthSteps(sess, auth);
                if (acted) await detectAuthState(sess);
                await captureFrame(sess, acted);
            } else {
                sess.status = 'ready';
                sess.mfaNumber = null;
                sess.needsOtp = false;
                sess.canResendMfa = false;
                sess.authPrompt = null;
                addSessionLog(sess, 'Sesión Microsoft 365 / SharePoint autenticada correctamente.');
                await resolveSharingLinkViaPage(sess.targetId).catch((e) => {
                    addSessionLog(sess, `Aviso resolviendo carpeta compartida: ${e.message}`);
                });
                await captureFrame(sess, true);
            }
        } catch (_) {
        } finally {
            sess._loopBusy = false;
        }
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
        // Desbloquear automáticamente las animaciones KnockoutJS de login.microsoftonline.com en Chrome headless Linux
        setInterval(() => {
            try {
                if (!/login\.microsoftonline\.com|login\.live\.com/i.test(window.location.href)) return;
                const animating = document.querySelector('.pagination-view.animate, .slide-in-next, .slide-in-prev, .slide-in-back');
                if (!animating) return;
                if (window.ko && typeof window.ko.contextFor === 'function') {
                    const lb = document.querySelector('#lightbox') || animating;
                    const ctx = window.ko.contextFor(lb);
                    if (ctx?.$page?.paginationControlHelper?.animationEnd) {
                        ctx.$page.paginationControlHelper.animationEnd();
                    }
                }
            } catch (_) {}
        }, 450);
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
// MOTOR DE SUBIDA SHAREPOINT REST API (CON RETRY 429/503 Y REFRESH ATÓMICO)
// ============================================================================
function escOdata(str) {
    return encodeURIComponent(String(str || '').replace(/'/g, "''"));
}

function escOdataParam(str) {
    return encodeURIComponent(`'${String(str || '').replace(/'/g, "''")}'`);
}

function clampSharePointFileName(folderServerRel, safeFileName) {
    const clean = String(safeFileName || 'archivo').trim() || 'archivo';
    const maxTotalLen = 380;
    const maxNameLen = 120;
    const allowedByPath = Math.max(24, maxTotalLen - String(folderServerRel || '').length - 1);
    const maxLen = Math.min(maxNameLen, allowedByPath);
    if (clean.length <= maxLen) return clean;

    const ext = path.extname(clean).slice(0, 16);
    const base = ext ? clean.slice(0, -ext.length) : clean;
    const hash6 = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 6).toUpperCase();
    const keepBase = Math.max(8, maxLen - ext.length - hash6.length - 1);
    const trimmedBase = base.slice(0, keepBase).replace(/[.\s]+$/, '');
    return `${trimmedBase}_${hash6}${ext}`;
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

function createContextManager(targetId, initialSiteUrl) {
    let currentCtx = null;
    let refreshPromise = null;
    return {
        async get(force = false) {
            if (!force && currentCtx && Date.now() - currentCtx.fetchedAt < 12 * 60 * 1000) {
                return currentCtx;
            }
            if (!refreshPromise) {
                refreshPromise = getSharePointContext(targetId, initialSiteUrl)
                    .then((ctx) => {
                        currentCtx = ctx;
                        return ctx;
                    })
                    .finally(() => {
                        refreshPromise = null;
                    });
            }
            return refreshPromise;
        }
    };
}

function isRetryableNetworkError(err) {
    const code = String(err?.code || '').toUpperCase();
    return ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', 'ECONNABORTED', 'ENETUNREACH'].includes(code)
        || /socket hang up|timeout/i.test(String(err?.message || ''));
}

async function withSpRetry(ctxMgr, fn) {
    let lastErr = null;
    for (let attempt = 1; attempt <= MAX_HTTP_RETRIES; attempt++) {
        const ctx = await ctxMgr.get(false);
        try {
            return await fn(ctx);
        } catch (err) {
            lastErr = err;
            const status = err.response?.status;
            const msg = String(err.response?.data?.error?.message?.value || err.message || '');

            // Si expiró el FormDigestValue (403 security validation), renovar una vez y reintentar
            if (status === 403 && /security validation|digest|validación de seguridad/i.test(msg) && attempt < MAX_HTTP_RETRIES) {
                await ctxMgr.get(true);
                continue;
            }

            // Throttling SharePoint Online (429 / 503), conflictos temporales o errores transitorios de almacenamiento
            const isTransientSpErr = status === 409 || status === 423 || status === 500
                || /save conflict|conflicto al guardar|sharepoint storage|almacenamiento de sharepoint|no se puede abrir el archivo/i.test(msg);
            if ((status === 429 || status === 503 || status === 502 || status === 504 || isTransientSpErr || isRetryableNetworkError(err)) && attempt < MAX_HTTP_RETRIES) {
                const retryAfterHdr = Number(err.response?.headers?.['retry-after'] || 0);
                const waitMs = retryAfterHdr > 0
                    ? Math.min(retryAfterHdr * 1000, 60000)
                    : Math.min(1500 * Math.pow(2, attempt - 1), 30000);
                await sleep(waitMs);
                continue;
            }

            throw err;
        }
    }
    throw lastErr;
}

async function ensureSharePointFolder(ctxMgr, serverRelFolder, baseLibraryServerRel, folderCache, folderPromises) {
    const normalized = '/' + String(serverRelFolder || '')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)
        .join('/');
    if (folderCache.has(normalized)) return normalized;

    const baseSegCount = String(baseLibraryServerRel || '')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)
        .length;
    const minExistingSegments = Math.max(3, baseSegCount);

    const parts = normalized.split('/').filter(Boolean);
    let current = '';
    for (let i = 0; i < parts.length; i++) {
        current += '/' + parts[i];
        if (i < minExistingSegments || folderCache.has(current)) {
            folderCache.add(current);
            continue;
        }
        const folderPath = current;
        if (!folderPromises.has(folderPath)) {
            const p = (async () => {
                try {
                    await withSpRetry(ctxMgr, async (ctx) => {
                        await axios.post(
                            `${ctx.cleanSiteUrl}/_api/web/folders`,
                            {
                                __metadata: { type: 'SP.Folder' },
                                ServerRelativeUrl: folderPath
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
                    });
                } catch (err) {
                    const code = err.response?.status;
                    const msg = String(err.response?.data?.error?.message?.value || err.message || '');
                    if (code !== 409 && !/already exists|ya existe/i.test(msg)) {
                        throw new Error(`Error creando carpeta "${folderPath}" en SharePoint: ${msg || code}`);
                    }
                }
                folderCache.add(folderPath);
            })().finally(() => {
                folderPromises.delete(folderPath);
            });
            folderPromises.set(folderPath, p);
        }
        await folderPromises.get(folderPath);
    }
    return normalized;
}

async function uploadFileToSharePoint(ctxMgr, folderServerRel, fileName, localFilePath) {
    const safeFileName = clampSharePointFileName(folderServerRel, sanitizeSharePointSegment(fileName));
    const stat = fs.statSync(localFilePath);
    const encFolderParam = escOdataParam(folderServerRel);
    const encFileParam = escOdataParam(safeFileName);

    if (stat.size <= SIMPLE_UPLOAD_LIMIT) {
        const buf = fs.readFileSync(localFilePath);
        await withSpRetry(ctxMgr, async (ctx) => {
            await axios.post(
                `${ctx.cleanSiteUrl}/_api/web/GetFolderByServerRelativePath(decodedurl=@f)/Files/add(url=@n,overwrite=true)?@f=${encFolderParam}&@n=${encFileParam}`,
                buf,
                {
                    headers: {
                        Accept: 'application/json;odata=verbose',
                        'X-RequestDigest': ctx.digest,
                        Cookie: ctx.cookieHeader,
                        'Content-Type': 'application/octet-stream'
                    },
                    maxBodyLength: Infinity,
                    maxContentLength: Infinity,
                    timeout: 180000
                }
            );
        });
    } else {
        await withSpRetry(ctxMgr, async (ctx) => {
            await axios.post(
                `${ctx.cleanSiteUrl}/_api/web/GetFolderByServerRelativePath(decodedurl=@f)/Files/add(url=@n,overwrite=true)?@f=${encFolderParam}&@n=${encFileParam}`,
                Buffer.alloc(0),
                {
                    headers: {
                        Accept: 'application/json;odata=verbose',
                        'X-RequestDigest': ctx.digest,
                        Cookie: ctx.cookieHeader,
                        'Content-Type': 'application/octet-stream'
                    },
                    timeout: 60000
                }
            );
        });
        const fileRelUrl = `${folderServerRel}/${safeFileName}`;
        const encFileRelParam = escOdataParam(fileRelUrl);
        const uploadId = crypto.randomUUID();
        const fd = fs.openSync(localFilePath, 'r');
        try {
            let offset = 0;
            const buffer = Buffer.allocUnsafe(CHUNK_SIZE);
            while (offset < stat.size) {
                const bytesRead = fs.readSync(fd, buffer, 0, Math.min(CHUNK_SIZE, stat.size - offset), offset);
                const chunk = Buffer.from(buffer.subarray(0, bytesRead));
                const isFirst = offset === 0;
                const isLast = offset + bytesRead >= stat.size;
                const endpoint = isFirst
                    ? `StartUpload(uploadId=guid'${uploadId}')`
                    : (isLast
                        ? `FinishUpload(uploadId=guid'${uploadId}',fileOffset=${offset})`
                        : `ContinueUpload(uploadId=guid'${uploadId}',fileOffset=${offset})`);
                await withSpRetry(ctxMgr, async (ctx) => {
                    await axios.post(
                        `${ctx.cleanSiteUrl}/_api/web/GetFileByServerRelativePath(decodedurl=@p)/${endpoint}?@p=${encFileRelParam}`,
                        chunk,
                        {
                            headers: {
                                Accept: 'application/json;odata=verbose',
                                'X-RequestDigest': ctx.digest,
                                Cookie: ctx.cookieHeader,
                                'Content-Type': 'application/octet-stream'
                            },
                            maxBodyLength: Infinity,
                            maxContentLength: Infinity,
                            timeout: 180000
                        }
                    );
                });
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

async function runPool(items, concurrency, worker) {
    let idx = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (true) {
            const cur = idx++;
            if (cur >= items.length) break;
            await worker(items[cur], cur);
        }
    });
    await Promise.all(runners);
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
    let target = tRes.rows[0];
    if (!target) throw new Error('Destino SharePoint no encontrado.');
    if (!target.library_url && !target.site_url) {
        throw new Error('Este destino aún no tiene un enlace de SharePoint configurado.');
    }
    if (!Number(target.enabled)) {
        throw new Error('Este destino SharePoint está deshabilitado. Actívelo y guarde la configuración antes de copiar.');
    }

    const sess = getSession(id);
    if (sess.status !== 'ready') {
        throw new Error('Primero conecte e inicie sesión en Microsoft 365 para este SharePoint.');
    }

    // Si es enlace compartido, aún no tiene ruta real, o apuntaba a un sitio incorrecto (ej. OneDrive personal), resolver ahora
    if (!target.library_server_rel || !isResolvedTargetMatchingExpected(target.library_url, target.site_url, target.library_server_rel)) {
        await resolveSharingLinkViaPage(id);
        const refreshed = await pool.query('SELECT * FROM sharepoint_targets WHERE id = $1 LIMIT 1', [id]);
        target = refreshed.rows[0];
    }
    if (!target.site_url || !target.library_server_rel) {
        throw new Error('No se pudo determinar la ruta real de la carpeta de equipo en SharePoint. Abra "Revisar sesión M365" o pegue el enlace directo de la barra del navegador de GESTION DOCUMENTAL CIMI 2026.');
    }
    if (!isResolvedTargetMatchingExpected(target.library_url, target.site_url, target.library_server_rel)) {
        throw new Error(`Protección de destino activa: la ruta resuelta (${target.site_url}${target.library_server_rel}) NO pertenece al equipo del enlace (${target.library_url}). No se copió ningún archivo.`);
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
        bytesTransferred: 0,
        currentItem: 'Preparando conexión con SharePoint...',
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        logs: []
    };
    jobsByTarget.set(id, job);

    (async () => {
        const folderCache = new Set();
        const folderPromises = new Map();
        try {
            const ctxMgr = createContextManager(id, target.site_url);
            await ctxMgr.get(true);

            const hasBaseFolder = Boolean(String(target.base_folder || '').trim());
            const rootBase = [target.library_server_rel, target.base_folder]
                .map((p) => String(p || '').replace(/^\/+|\/+$/g, ''))
                .filter(Boolean)
                .join('/');
            const rootFolder = '/' + rootBase;
            const docsRootFolder = hasBaseFolder ? `${rootFolder}/Archivos_TRD` : rootFolder;
            addJobLog(job, `Conectado a ${target.site_url} → Destino verificado: ${docsRootFolder} (${UPLOAD_CONCURRENCY} hilos paralelos)`);

            // Verificar que la carpeta destino exista realmente y sea accesible antes de recorrer 71k+ archivos
            await withSpRetry(ctxMgr, async (ctx) => {
                const escRoot = escOdata(target.library_server_rel);
                const chk = await axios.get(
                    `${ctx.cleanSiteUrl}/_api/web/GetFolderByServerRelativePath(decodedurl='${escRoot}')?$select=ServerRelativeUrl,Name`,
                    {
                        headers: {
                            Accept: 'application/json;odata=verbose',
                            Cookie: ctx.cookieHeader
                        },
                        timeout: 30000
                    }
                );
                const realName = chk.data?.d?.Name || target.library_server_rel;
                addJobLog(job, `✅ Carpeta SharePoint confirmada en servidor: "${realName}" (${target.library_server_rel})`);
            });

            const storageRes = await pool.query(`SELECT value FROM system_settings WHERE key = 'storage_path' LIMIT 1`).catch(() => ({ rows: [] }));
            const storageSetting = storageRes.rows?.[0]?.value || '';

            let consecutiveAuthErrors = 0;
            let consecutiveErrors = 0;
            let triedEmergencyRefresh = false;

            const isAuthErr = (httpStatus, msg) => (
                httpStatus === 401 || httpStatus === 403 ||
                /unauthorized|access is denied|e_accessdenied|0x80070005|security validation|forbidden|no autorizado/i.test(String(msg || ''))
            );

            // 1. Copia de archivos estrictamente filtrados por regional_code + center_code
            //    (para CIMI 68/9224 incluye también los 702 registros con org_id huérfano bajo /9224/ o /689224/)
            if (kind === 'files' || kind === 'all') {
                const docsRes = await pool.query(
                    `SELECT d.id, d.expediente_id, d.filename,
                            COALESCE(d.path, d.storage_path) AS local_path,
                            d.file_size, d.file_sha256, d.sharepoint_target_id, d.sharepoint_path,
                            o.regional_code, o.center_code, o.section_code, o.subsection_code,
                            e.expediente_code
                     FROM documents d
                     LEFT JOIN organization_structure o ON o.id = d.organization_id
                     LEFT JOIN expedientes e ON e.id = d.expediente_id
                     WHERE (o.regional_code = $1 AND o.center_code = $2)
                        OR (o.id IS NULL AND $2 = '9224' AND (
                               COALESCE(d.path, d.storage_path) LIKE '%/9224/%'
                            OR COALESCE(d.path, d.storage_path) LIKE '%/689224/%'
                        ))
                     ORDER BY d.id ASC`,
                    [target.regional_code, target.center_code]
                );
                const docs = docsRes.rows || [];
                job.total += docs.length;
                addJobLog(job, `Documentos encontrados para ${target.regional_code}/${target.center_code}: ${docs.length}`);

                const expectedPrefixLower = docsRootFolder.replace(/\/+$/, '').toLowerCase() + '/';
                const remoteFileLocks = new Map();
                const withRemoteFileLock = async (lockKey, fn) => {
                    const prev = remoteFileLocks.get(lockKey) || Promise.resolve();
                    let release;
                    const cur = new Promise((r) => { release = r; });
                    const chained = prev.then(() => cur);
                    remoteFileLocks.set(lockKey, chained);
                    await prev;
                    try {
                        return await fn();
                    } finally {
                        release();
                        if (remoteFileLocks.get(lockKey) === chained) {
                            remoteFileLocks.delete(lockKey);
                        }
                    }
                };

                await runPool(docs, UPLOAD_CONCURRENCY, async (doc) => {
                    if (job.cancelled) return;
                    try {
                        const physicalPath = resolveLocalFile(doc.local_path, storageSetting);
                        if (!physicalPath) {
                            throw new Error(`Archivo local no encontrado en disco: ${doc.local_path || '(vacío)'}`);
                        }
                        const stat = fs.statSync(physicalPath);

                        // Salto rápido solo si YA fue copiado a ESTA MISMA carpeta destino (evita falsos positivos de OneDrive personal)
                        const alreadyInExactTarget = Number(doc.sharepoint_target_id) === id
                            && String(doc.sharepoint_path || '').toLowerCase().startsWith(expectedPrefixLower);

                        if (!force && alreadyInExactTarget && doc.file_sha256
                            && (!doc.file_size || Number(doc.file_size) === stat.size)) {
                            job.skipped++;
                            job.processed++;
                            if (job.processed % 500 === 0) await new Promise((r) => setImmediate(r));
                            return;
                        }

                        const sha256 = await computeFileSha256(physicalPath);
                        if (!force && alreadyInExactTarget && doc.file_sha256 === sha256) {
                            job.skipped++;
                            job.processed++;
                            return;
                        }

                        job.currentItem = `Copiando (${job.processed + 1}/${job.total}): ${doc.filename || 'archivo'}`;
                        const relSegments = buildRelativeTrdPath(doc, storageSetting);
                        const remoteFolder = await ensureSharePointFolder(
                            ctxMgr,
                            `${docsRootFolder}/${relSegments.join('/')}`,
                            target.library_server_rel,
                            folderCache,
                            folderPromises
                        );
                        const fileName = doc.filename || path.basename(physicalPath);
                        const lockKey = `${remoteFolder}/${clampSharePointFileName(remoteFolder, sanitizeSharePointSegment(fileName))}`.toLowerCase();
                        const remotePath = await withRemoteFileLock(lockKey, () => uploadFileToSharePoint(ctxMgr, remoteFolder, fileName, physicalPath));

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
                        job.bytesTransferred += stat.size;
                        consecutiveAuthErrors = 0;
                        consecutiveErrors = 0;
                        triedEmergencyRefresh = false;
                    } catch (err) {
                        job.errors++;
                        consecutiveErrors++;
                        const httpStatus = err.response?.status;
                        const msg = String(err.response?.data?.error?.message?.value || err.message || err);

                        if (isAuthErr(httpStatus, msg)) {
                            consecutiveAuthErrors++;
                            if (!triedEmergencyRefresh && consecutiveAuthErrors === 2) {
                                triedEmergencyRefresh = true;
                                addJobLog(job, '🔄 Renovando token/cookies de SharePoint por aviso de autorización...');
                                await ctxMgr.get(true).catch(() => {});
                            }
                            if (consecutiveAuthErrors >= MAX_CONSECUTIVE_AUTH_ERRORS) {
                                job.cancelled = true;
                                job.error = `Copia detenida automáticamente para proteger el servidor: sesión Microsoft 365 expirada o sin permisos en ${target.library_server_rel} (${msg}).`;
                                addJobLog(job, `🛑 CIRCUIT BREAKER: ${job.error}`);
                                job.processed++;
                                return;
                            }
                        } else if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
                            job.cancelled = true;
                            job.error = `Copia detenida automáticamente tras ${consecutiveErrors} errores consecutivos (${msg}).`;
                            addJobLog(job, `🛑 CIRCUIT BREAKER: ${job.error}`);
                            job.processed++;
                            return;
                        }

                        if (job.errors <= 50 || job.errors % 25 === 0) {
                            addJobLog(job, `ERROR doc #${doc.id} (${doc.filename}): ${msg}`);
                        }
                        await pool.query(
                            `INSERT INTO sharepoint_transfer_logs (
                                target_id, transfer_kind, document_id, expediente_id,
                                local_path, status, error_message, transferred_by
                            ) VALUES ($1,'document',$2,$3,$4,'error',$5,$6)`,
                            [id, doc.id, doc.expediente_id || null, doc.local_path || '', msg.slice(0, 500), userId]
                        ).catch(() => {});
                    }
                    job.processed++;
                    if (job.processed % 250 === 0) {
                        targetStatsCache.delete(id);
                        const mb = (job.bytesTransferred / (1024 * 1024)).toFixed(1);
                        addJobLog(job, `Progreso: ${job.processed}/${job.total} · Copiados: ${job.transferred} (${mb} MB) · Omitidos: ${job.skipped} · Errores: ${job.errors}`);
                    }
                });

                await pool.query(
                    `UPDATE sharepoint_targets
                     SET last_sync_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                     WHERE id = $1`,
                    [id]
                );
            }

            // 2. Respaldo comprimido de Base de Datos PostgreSQL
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

                    const backupFolder = await ensureSharePointFolder(
                        ctxMgr,
                        `${rootFolder}/Respaldos_BD`,
                        target.library_server_rel,
                        folderCache,
                        folderPromises
                    );
                    const remotePath = await uploadFileToSharePoint(ctxMgr, backupFolder, backupName, tmpGz);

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
                    job.bytesTransferred += stat.size;
                    addJobLog(job, `✅ Respaldo BD copiado en SharePoint: ${remotePath}`);
                } catch (err) {
                    job.errors++;
                    const msg = String(err.response?.data?.error?.message?.value || err.message || err);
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

            job.status = job.error ? 'error' : (job.cancelled ? 'cancelled' : (job.errors > 0 && job.transferred === 0 ? 'error' : 'completed'));
            job.finishedAt = new Date().toISOString();
            job.currentItem = job.error
                ? job.error
                : (job.cancelled
                    ? 'Copia cancelada por el usuario (puede reanudar cuando desee).'
                    : `Finalizado: ${job.transferred} copiado(s), ${job.skipped} sin cambios, ${job.errors} error(es).`);
            addJobLog(job, job.currentItem);
            targetStatsCache.delete(id);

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
            SELECT t.*
            FROM sharepoint_targets t
            ORDER BY t.regional_code, t.center_code DESC
        `);

        const now = Date.now();
        const data = [];
        for (const t of rowsRes.rows) {
            let stats = targetStatsCache.get(t.id);
            if (!stats || (now - stats.ts) > TARGET_STATS_CACHE_TTL_MS) {
                const sRes = await pool.query(
                    `SELECT
                        COUNT(*)::int AS total_docs,
                        COUNT(*) FILTER (WHERE d.sharepoint_target_id = $1 AND ($4 = '' OR LOWER(COALESCE(d.sharepoint_path, '')) LIKE LOWER($4) || '/%'))::int AS synced_docs
                     FROM documents d
                     LEFT JOIN organization_structure o ON o.id = d.organization_id
                     WHERE (o.regional_code = $2 AND o.center_code = $3)
                        OR (o.id IS NULL AND $3 = '9224' AND (
                               COALESCE(d.path, d.storage_path) LIKE '%/9224/%'
                            OR COALESCE(d.path, d.storage_path) LIKE '%/689224/%'
                        ))`,
                    [t.id, t.regional_code, t.center_code, String(t.library_server_rel || '').replace(/\/+$/, '')]
                );
                const eRes = await pool.query(
                    `SELECT COUNT(*)::int AS error_logs FROM sharepoint_transfer_logs WHERE target_id = $1 AND status = 'error'`,
                    [t.id]
                );
                stats = {
                    ts: now,
                    total_docs: sRes.rows[0]?.total_docs || 0,
                    synced_docs: sRes.rows[0]?.synced_docs || 0,
                    error_logs: eRes.rows[0]?.error_logs || 0
                };
                targetStatsCache.set(t.id, stats);
            }

            data.push({
                ...t,
                total_docs: stats.total_docs,
                synced_docs: stats.synced_docs,
                error_logs: stats.error_logs,
                is_sharing_link: isSharePointSharingLink(t.library_url),
                pending_docs: Math.max(0, Number(stats.total_docs) - Number(stats.synced_docs)),
                session: getPublicSession(t.id),
                job: getPublicJob(t.id)
            });
        }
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
        const hasUrl = Boolean(String(library_url || '').trim());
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
                base_folder ? sanitizeSharePointSegment(base_folder) : '',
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
        const urlChanged = nextUrl !== String(cur.library_url || '').trim();
        const parsed = parseSharePointLibraryUrl(nextUrl);
        const hasUrl = Boolean(nextUrl);
        const nextSiteUrl = urlChanged ? parsed.site_url : (cur.site_url || parsed.site_url);
        const nextServerRel = urlChanged ? parsed.library_server_rel : (cur.library_server_rel || parsed.library_server_rel);
        const nextEnabled = enabled !== undefined ? (hasUrl && (enabled === 1 || enabled === true || enabled === '1') ? 1 : 0) : cur.enabled;
        const nextBaseFolder = base_folder !== undefined
            ? (String(base_folder || '').trim() ? sanitizeSharePointSegment(base_folder) : '')
            : cur.base_folder;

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
                nextSiteUrl,
                nextServerRel,
                nextBaseFolder,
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
            return res.status(400).json({ error: 'Configure primero el enlace de SharePoint.' });
        }

        const { sess, page } = await ensureBrowserPage(id);
        const saved = await loadSavedTargetCreds(id);
        if (saved.email) sess.userEmail = saved.email;
        if (saved.password) {
            sess.userPassword = saved.password;
            sess.hasSavedPassword = true;
        }
        sess._triedAutoEmail = false;
        sess._triedAutoPass = false;
        sess._clickedAuthPushCount = 0;
        sess._clickedUsePassCount = 0;
        sess._clickedVerifyCount = 0;
        sess._autoResendCount = 0;

        addSessionLog(sess, `Abriendo SharePoint: ${target.library_url || target.site_url}${saved.password ? ' (credenciales guardadas cargadas)' : ''}`);
        await page.goto(target.library_url || target.site_url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await sleep(2800);

        let auth = await detectAuthState(sess);
        // Si ya existen credenciales guardadas, avanzar automáticamente hasta MFA o SharePoint (máx. 3 pasos)
        if (auth.needsAuth && (sess.userEmail || sess.userPassword)) {
            sess._loopBusy = true;
            try {
                for (let step = 0; step < 3; step++) {
                    if (!auth.needsAuth || auth.type === 'MFA_NUMBER' || auth.type === 'MFA_OTP' || ((auth.type === 'NEED_PASSWORD' || auth.type === 'NEED_EMAIL') && auth.error)) break;
                    const acted = await advanceMicrosoftAuthSteps(sess, auth);
                    if (!acted) break;
                    auth = await detectAuthState(sess);
                }
            } finally {
                sess._loopBusy = false;
            }
        }

        await captureFrame(sess, true);
        if (auth.needsAuth) {
            ensureFrameCaptureLoop(sess);
        } else {
            sess.status = 'ready';
            addSessionLog(sess, 'Sesión activa y lista para copiar archivos.');
            await resolveSharingLinkViaPage(id).catch(() => {});
            await captureFrame(sess, true);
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
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '');

    try {
        const { sess } = await ensureBrowserPage(id);
        const saved = await loadSavedTargetCreds(id);
        const effectiveEmail = cleanEmail || sess.userEmail || saved.email || '';
        const effectivePass = cleanPass || sess.userPassword || saved.password || '';

        if (!effectiveEmail && !effectivePass) {
            return res.status(400).json({ error: 'Ingrese correo o contraseña.' });
        }

        sess.userEmail = effectiveEmail;
        sess.userPassword = effectivePass;
        sess.hasSavedPassword = Boolean(effectivePass);
        await saveTargetCreds(id, cleanEmail || undefined, cleanPass || undefined);

        // Reiniciar banderas de intento para que aplique de inmediato las credenciales enviadas
        sess._triedAutoEmail = false;
        sess._triedAutoPass = false;
        sess._clickedAuthPushCount = 0;
        sess._clickedUsePassCount = 0;
        sess._clickedVerifyCount = 0;
        sess._autoResendCount = 0;

        addSessionLog(sess, `Credenciales ${cleanPass ? 'guardadas y ' : ''}aplicadas para ${effectiveEmail || 'M365'}. Avanzando login...`);

        let postAuth = { needsAuth: true, type: 'LOADING' };
        sess._loopBusy = true;
        try {
            let waitedOnce = false;
            for (let step = 0; step < 6; step++) {
                postAuth = await detectAuthState(sess);
                if (!postAuth.needsAuth) break;
                if (
                    postAuth.type === 'MFA_NUMBER' ||
                    postAuth.type === 'MFA_OTP' ||
                    (postAuth.type === 'NEED_PASSWORD' && postAuth.error) ||
                    (postAuth.type === 'NEED_EMAIL' && postAuth.error)
                ) {
                    break;
                }
                const acted = await advanceMicrosoftAuthSteps(sess, postAuth);
                if (acted) {
                    waitedOnce = false;
                    continue;
                }
                if (!waitedOnce) {
                    waitedOnce = true;
                    await sleep(1000);
                    continue;
                }
                break;
            }
        } finally {
            sess._loopBusy = false;
        }

        if (!postAuth.needsAuth) {
            sess.status = 'ready';
            await resolveSharingLinkViaPage(id).catch(() => {});
        } else {
            ensureFrameCaptureLoop(sess);
        }
        await captureFrame(sess, true);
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
        if (!auth.needsAuth) {
            sess.status = 'ready';
            await resolveSharingLinkViaPage(id).catch(() => {});
        }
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
        const auth = await detectAuthState(sess);
        if (!auth.needsAuth) {
            sess.status = 'ready';
            await resolveSharingLinkViaPage(id).catch(() => {});
        }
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
        const auth = await detectAuthState(sess);
        if (!auth.needsAuth) {
            sess.status = 'ready';
            await resolveSharingLinkViaPage(id).catch(() => {});
        }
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
        sess.needsOtp = false;
        sess.canResendMfa = false;
        sess.authPrompt = null;
        sess.lastFrame = null;
        sess._clickedAuthPushCount = 0;
        sess._clickedUsePassCount = 0;
        sess._clickedVerifyCount = 0;
        sess._autoResendCount = 0;
        res.json({ success: true, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.authResendMfa = async (req, res) => {
    const id = Number(req.params.id);
    const sess = getSession(id);
    if (!sess.page || sess.page.isClosed()) {
        return res.status(400).json({ error: 'No hay ventana de autenticación abierta.' });
    }
    try {
        addSessionLog(sess, 'Solicitando reenvío de notificación / número a Microsoft Authenticator...');
        const clicked = await sess.page.evaluate(() => {
            const resend = document.querySelector('#idA_SAOTCAS_Resend');
            if (resend && resend.offsetParent !== null) { resend.click(); return 'resend_btn'; }
            const clickables = Array.from(document.querySelectorAll('div[role="button"], button, a, div.table'));
            const pushOpt = clickables.find(el =>
                el.offsetParent !== null &&
                /approve a request on my microsoft authenticator|aprobar una solicitud en mi aplicaci[oó]n microsoft authenticator/i.test(el.innerText || '')
            );
            if (pushOpt) { pushOpt.click(); return 'push_option'; }
            const another = document.querySelector('#signInAnotherWay, a[id*="AnotherWay"]');
            if (another && another.offsetParent !== null) { another.click(); return 'another_way'; }
            return null;
        }).catch(() => null);
        addSessionLog(sess, clicked ? `Acción MFA ejecutada: ${clicked}` : 'No se encontró botón de reenvío en la pantalla actual.');
        await sleep(2200);
        await detectAuthState(sess);
        await captureFrame(sess, true);
        res.json({ success: true, action: clicked, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.authSubmitOtp = async (req, res) => {
    const id = Number(req.params.id);
    const code = String(req.body?.code || '').replace(/\D+/g, '').trim();
    const sess = getSession(id);
    if (!sess.page || sess.page.isClosed()) {
        return res.status(400).json({ error: 'No hay ventana de autenticación abierta.' });
    }
    if (!code) return res.status(400).json({ error: 'Ingrese el código numérico de 6 dígitos.' });
    try {
        const otpSel = 'input[name="otc"], #idTxtBx_SAOTCC_OTC, input[type="tel"]';
        await sess.page.waitForSelector(otpSel, { timeout: 5000 });
        await sess.page.click(otpSel, { clickCount: 3 });
        await sess.page.keyboard.press('Backspace');
        await sess.page.type(otpSel, code, { delay: 30 });
        await sleep(300);
        await sess.page.click('#idSubmit_SAOTCC_Continue, #idSIButton9, input[type="submit"], button[type="submit"]').catch(() => {
            return sess.page.keyboard.press('Enter');
        });
        addSessionLog(sess, 'Código OTP enviado a Microsoft 365...');
        await sleep(3000);
        const auth = await detectAuthState(sess);
        if (!auth.needsAuth) {
            sess.status = 'ready';
            await resolveSharingLinkViaPage(id).catch(() => {});
        } else {
            ensureFrameCaptureLoop(sess);
        }
        await captureFrame(sess, true);
        res.json({ success: true, needsAuth: auth.needsAuth, session: getPublicSession(id) });
    } catch (err) {
        res.status(500).json({ error: 'No se encontró el campo de código OTP: ' + err.message });
    }
};

exports.authReset = async (req, res) => {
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
        const profileDir = getProfileDir(id);
        if (fs.existsSync(profileDir)) {
            fs.rmSync(profileDir, { recursive: true, force: true });
        }
        sess.status = 'idle';
        sess.mfaNumber = null;
        sess.needsOtp = false;
        sess.canResendMfa = false;
        sess.authPrompt = 'Sesión reiniciada desde cero. Reabriendo Microsoft 365...';
        sess.lastFrame = null;
        sess._clickedAuthPushCount = 0;
        sess._clickedUsePassCount = 0;
        sess._clickedVerifyCount = 0;
        sess._autoResendCount = 0;
        sess.logs = [];
        addSessionLog(sess, 'Perfil anterior eliminado. Reabriendo SharePoint limpio...');

        const tRes = await pool.query('SELECT * FROM sharepoint_targets WHERE id = $1 LIMIT 1', [id]);
        const target = tRes.rows[0];
        if (!target || (!target.library_url && !target.site_url)) {
            return res.json({ success: true, session: getPublicSession(id) });
        }
        const { page } = await ensureBrowserPage(id);
        await page.goto(target.library_url || target.site_url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await sleep(3000);
        const auth = await detectAuthState(sess);
        await captureFrame(sess, true);
        if (auth.needsAuth) ensureFrameCaptureLoop(sess);
        res.json({ success: true, needsAuth: auth.needsAuth, session: getPublicSession(id) });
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
exports.isSharePointSharingLink = isSharePointSharingLink;
exports.isResolvedTargetMatchingExpected = isResolvedTargetMatchingExpected;
