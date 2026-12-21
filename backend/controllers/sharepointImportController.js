const puppeteer = require('puppeteer');
const axios = require('axios');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const { PDFDocument } = require('pdf-lib');
const xlsx = require('xlsx');
const mammoth = require('mammoth');
const JSZip = require('jszip');
const { GoogleGenerativeAI } = require('@google/generative-ai');

let PDFParse = null;
try {
    ({ PDFParse } = require('pdf-parse'));
} catch (_) {}

const { pool } = require('../database_pg');
const documentsRouter = require('../routes/documents');
const {
    assertSafeExtension,
    classifyExt,
    getExt,
    getMimeTypeForFilename,
    countNativeUnits
} = require('../utils/multiformatService');

const MAX_SCAN_DEPTH = 7;
const MAX_SCAN_FILES = 5000;
const SCAN_TTL_MS = 2 * 60 * 60 * 1000;
const DOWNLOAD_CONCURRENCY = 3;

const scanStore = new Map();
const importJobs = new Map();
let activeJobId = null;

const spSession = {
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
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const addSessionLog = (msg) => {
    const line = `[${new Date().toLocaleTimeString('es-CO')}] ${msg}`;
    console.log(`[SHAREPOINT-SESSION] ${line}`);
    spSession.logs.push(line);
    if (spSession.logs.length > 250) spSession.logs.shift();
};

const addJobLog = (job, msg) => {
    const line = `[${new Date().toLocaleTimeString('es-CO')}] ${msg}`;
    console.log(`[SHAREPOINT-JOB ${job.id}] ${line}`);
    job.logs.push(line);
    if (job.logs.length > 400) job.logs.shift();
};

function getProfileDir() {
    if (process.platform === 'linux' && fs.existsSync('/mnt/almacen')) {
        return '/mnt/almacen/.puppeteer_tmp/sharepoint_import_profile';
    }
    return path.join(os.tmpdir(), 'sharepoint_import_profile');
}

function getJobTempDir(jobId) {
    const root = (process.platform === 'linux' && fs.existsSync('/mnt/almacen'))
        ? '/mnt/almacen/.tmp_sharepoint_import'
        : path.join(os.tmpdir(), 'tmp_sharepoint_import');
    return path.join(root, jobId);
}

function normalizeText(s) {
    return String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function isAllowedSharePointUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        if (u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        return (
            h.endsWith('.sharepoint.com') ||
            h.endsWith('.sharepoint.us') ||
            h === '1drv.ms' ||
            h === 'onedrive.live.com'
        );
    } catch (_) {
        return false;
    }
}

function isMicrosoftLoginUrl(url = '') {
    return /login\.microsoftonline\.com|login\.live\.com|aadcdn\.msauth/i.test(String(url || ''));
}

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
                .forEach(el => {
                    try {
                        el.dispatchEvent(new AnimationEvent('animationend', { bubbles: true }));
                        el.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }));
                    } catch (_) {}
                });
        });
    } catch (_) {}
}

async function captureFrame(force = false) {
    if (!spSession.page || spSession.page.isClosed() || spSession._capturing) return;
    if (!force && Date.now() - spSession.lastFrameAt < 900) return;
    spSession._capturing = true;
    try {
        spSession.currentUrl = spSession.page.url();
        if (isMicrosoftLoginUrl(spSession.currentUrl)) {
            await flushMicrosoftLoginAnimations(spSession.page);
        }
        const b64 = await Promise.race([
            spSession.page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 68 }),
            new Promise((_, rej) => setTimeout(() => rej(new Error('screenshot_timeout')), 2500))
        ]);
        if (b64) {
            spSession.lastFrame = `data:image/jpeg;base64,${b64}`;
            spSession.lastFrameAt = Date.now();
        }
    } catch (_) {
    } finally {
        spSession._capturing = false;
    }
}

async function detectAuthState(page) {
    if (!page || page.isClosed()) return { needsAuth: false };
    const url = page.url() || '';
    spSession.currentUrl = url;
    if (!isMicrosoftLoginUrl(url)) {
        spSession.mfaNumber = null;
        spSession.authPrompt = null;
        if (spSession.status === 'waiting_auth') spSession.status = 'ready';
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

    spSession.status = 'waiting_auth';
    spSession.mfaNumber = info.mfaNumber || null;
    if (info.mfaNumber) {
        spSession.authPrompt = `Apruebe el número ${info.mfaNumber} en su app Microsoft Authenticator.`;
    } else if (info.hasPassInput) {
        spSession.authPrompt = 'Ingrese su contraseña de Microsoft 365 SENA.';
    } else if (info.hasEmailInput) {
        spSession.authPrompt = 'Ingrese su correo institucional @sena.edu.co.';
    } else if (info.heading) {
        spSession.authPrompt = info.heading;
    } else {
        spSession.authPrompt = 'Complete el inicio de sesión de Microsoft 365 en el visor.';
    }
    return { needsAuth: true, url, ...info };
}

function ensureFrameCaptureLoop() {
    if (spSession.frameTimer) clearInterval(spSession.frameTimer);
    spSession.frameTimer = setInterval(async () => {
        if (!spSession.page || spSession.page.isClosed()) {
            clearInterval(spSession.frameTimer);
            spSession.frameTimer = null;
            return;
        }
        if (spSession.status !== 'waiting_auth') return;
        try {
            const auth = await detectAuthState(spSession.page);
            if (auth.needsAuth) {
                // Auto-accept KMSI ("¿Mantener la sesión iniciada?")
                if (auth.hasStayBtn) {
                    await spSession.page.click('#idSIButton9').catch(() => {});
                }
                await captureFrame(false);
            } else {
                spSession.status = 'ready';
                spSession.mfaNumber = null;
                spSession.authPrompt = null;
                addSessionLog('Sesión Microsoft 365 / SharePoint autenticada correctamente.');
            }
        } catch (_) {}
    }, 1500);
}

async function ensureBrowserPage() {
    if (spSession.browser && spSession.browser.isConnected()) {
        try {
            if (spSession.page && !spSession.page.isClosed()) {
                return { browser: spSession.browser, page: spSession.page, reused: true };
            }
            const pages = await spSession.browser.pages();
            if (pages.length > 0 && !pages[0].isClosed()) {
                spSession.page = pages[0];
                return { browser: spSession.browser, page: spSession.page, reused: true };
            }
        } catch (_) {}
    }

    const profileDir = getProfileDir();
    fs.mkdirSync(profileDir, { recursive: true });
    ['SingletonLock', 'SingletonCookie', 'SingletonSocket'].forEach(f => {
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
                setTimeout(() => reject(new DOMException('Passkey bypassed for headless auth.', 'NotAllowedError')), 250);
            });
        }
        setInterval(() => {
            try {
                if (!/login\.microsoftonline\.com|login\.live\.com/i.test(window.location.href)) return;
                const animating = document.querySelector('.pagination-view.animate, .slide-in-next, .slide-in-prev');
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

    spSession.browser = browser;
    spSession.page = page;
    addSessionLog('Navegador de sesión SharePoint inicializado.');
    return { browser, page, reused: false };
}

function getPublicSessionState() {
    return {
        status: spSession.status,
        mfaNumber: spSession.mfaNumber,
        authPrompt: spSession.authPrompt,
        currentUrl: spSession.currentUrl,
        userEmail: spSession.userEmail,
        hasFrame: Boolean(spSession.lastFrame),
        logs: spSession.logs.slice(-30)
    };
}

function cleanupExpiredScans() {
    const now = Date.now();
    for (const [id, entry] of scanStore.entries()) {
        if (now - entry.createdAt > SCAN_TTL_MS) scanStore.delete(id);
    }
    if (scanStore.size > 20) {
        const oldest = Array.from(scanStore.entries()).sort((a, b) => a[1].createdAt - b[1].createdAt)[0];
        if (oldest) scanStore.delete(oldest[0]);
    }
}

async function enumerateSharePointFolder(page, urlInfo) {
    return page.evaluate(async ({ webUrl, startFolder, maxDepth, maxFiles }) => {
        const cleanWebUrl = String(webUrl || '').replace(/\/+$/, '');
        const files = [];
        const skippedDirs = [];
        let truncated = false;

        async function apiJson(apiUrl) {
            const resp = await fetch(apiUrl, {
                method: 'GET',
                credentials: 'include',
                headers: {
                    Accept: 'application/json;odata=nometadata',
                    'X-Requested-With': 'XMLHttpRequest'
                }
            });
            if (!resp.ok) {
                const err = new Error(`HTTP ${resp.status}`);
                err.status = resp.status;
                throw err;
            }
            return resp.json();
        }

        function escOdata(str) {
            return encodeURIComponent(String(str || '').replace(/'/g, "''"));
        }

        async function fetchChildren(serverRelPath, kind) {
            const safe = escOdata(serverRelPath);
            const select = kind === 'Folders'
                ? 'Name,ServerRelativeUrl,ItemCount,TimeLastModified'
                : 'Name,ServerRelativeUrl,Length,TimeLastModified,UniqueId';
            const u1 = `${cleanWebUrl}/_api/web/GetFolderByServerRelativePath(decodedurl='${safe}')/${kind}?$top=5000&$select=${select}`;
            try {
                const data = await apiJson(u1);
                return data?.value || data?.d?.results || [];
            } catch (err) {
                const u2 = `${cleanWebUrl}/_api/web/GetFolderByServerRelativeUrl('${safe}')/${kind}?$top=5000&$select=${select}`;
                const data2 = await apiJson(u2);
                return data2?.value || data2?.d?.results || [];
            }
        }

        async function walk(serverRelPath, relSegments, depth) {
            if (files.length >= maxFiles) {
                truncated = true;
                return;
            }
            if (depth > maxDepth) {
                skippedDirs.push(serverRelPath);
                return;
            }

            const [subFolders, folderFiles] = await Promise.all([
                fetchChildren(serverRelPath, 'Folders').catch(() => []),
                fetchChildren(serverRelPath, 'Files').catch(() => [])
            ]);

            for (const f of folderFiles) {
                if (files.length >= maxFiles) {
                    truncated = true;
                    break;
                }
                const fName = String(f.Name || '');
                const srvUrl = String(f.ServerRelativeUrl || '');
                if (!fName || !srvUrl) continue;
                files.push({
                    name: fName,
                    serverRelativeUrl: srvUrl,
                    size: Number(f.Length || 0),
                    lastModified: f.TimeLastModified || null,
                    relSegments: [...relSegments, fName],
                    relPath: [...relSegments, fName].join('/')
                });
            }

            for (const sf of subFolders) {
                const dName = String(sf.Name || '');
                const dSrv = String(sf.ServerRelativeUrl || '');
                if (!dName || !dSrv) continue;
                if (dName === 'Forms' || dName.startsWith('_vti_')) continue;
                await walk(dSrv, [...relSegments, dName], depth + 1);
            }
        }

        await walk(startFolder, [], 0);
        return { files, truncated, skippedDirs };
    }, {
        webUrl: urlInfo.webUrl,
        startFolder: urlInfo.rootFolder,
        maxDepth: MAX_SCAN_DEPTH,
        maxFiles: MAX_SCAN_FILES
    });
}

function inferGroupKeyForFile(relSegments = []) {
    // 1. Si cualquier carpeta en la ruta contiene un código CO1.PCCNTR.<num>, agrupar por ese contrato
    for (let i = 0; i < relSegments.length - 1; i++) {
        const m = String(relSegments[i] || '').match(/CO1\.PCCNTR\.\d+/i);
        if (m) {
            return {
                groupKey: m[0].toUpperCase(),
                displayLabel: relSegments[i]
            };
        }
    }
    // 2. Si hay subcarpetas de agrupación (saltando carpetas de modalidad genéricas)
    const MODALITY_DIRS = new Set(['CONTRATACION DIRECTA', 'MINIMA CUANTIA', 'SELECCION ABREVIADA', 'LICITACION PUBLICA', 'CONCURSO DE MERITOS', '22 CONTRATOS']);
    const folderParts = relSegments.slice(0, -1);
    for (let i = 0; i < folderParts.length; i++) {
        const seg = folderParts[i];
        const norm = normalizeText(seg);
        if (i === 0 && (/^22\.\d{2}\b/.test(seg) || MODALITY_DIRS.has(norm))) continue;
        if (i === 1 && MODALITY_DIRS.has(norm)) continue;
        return { groupKey: seg, displayLabel: seg };
    }
    if (folderParts.length > 0) {
        return { groupKey: folderParts[0], displayLabel: folderParts[0] };
    }
    return { groupKey: '__ROOT__', displayLabel: 'Carpeta Raíz' };
}

function buildExpedienteMatcher(expedientes = []) {
    const byContract = new Map();
    const byCode = new Map();
    const byNormTitle = new Map();
    const byNumToken = new Map();

    for (const exp of expedientes) {
        const titleStr = String(exp.title || '');
        const metaStr = typeof exp.metadata_values === 'string'
            ? exp.metadata_values
            : JSON.stringify(exp.metadata_values || {});
        const fullTxt = `${titleStr} ${metaStr}`;

        const contracts = fullTxt.match(/CO1\.PCCNTR\.\d+/gi) || [];
        for (const c of contracts) byContract.set(c.toUpperCase(), exp);

        if (exp.expediente_code) {
            byCode.set(String(exp.expediente_code).trim().toUpperCase(), exp);
        }
        if (titleStr.trim()) {
            byNormTitle.set(normalizeText(titleStr), exp);
        }
        try {
            const mv = typeof exp.metadata_values === 'string' ? JSON.parse(exp.metadata_values) : (exp.metadata_values || {});
            for (const val of [mv.valor1, mv.valor4, mv.valor6]) {
                const tok = String(val || '').replace(/[^\d]/g, '');
                if (tok.length >= 6 && !byNumToken.has(tok)) {
                    byNumToken.set(tok, exp);
                }
            }
        } catch (_) {}
    }

    return (groupKey, displayLabel) => {
        const probe = `${groupKey} ${displayLabel}`;
        const mC = probe.match(/CO1\.PCCNTR\.\d+/i);
        if (mC && byContract.has(mC[0].toUpperCase())) {
            return { expediente: byContract.get(mC[0].toUpperCase()), matchReason: 'Contrato SECOP' };
        }
        const mEx = probe.match(/\b20\d{2}EX-\d+\b/i);
        if (mEx && byCode.has(mEx[0].toUpperCase())) {
            return { expediente: byCode.get(mEx[0].toUpperCase()), matchReason: 'Código Expediente AES' };
        }
        const nKey = normalizeText(groupKey);
        if (nKey && nKey !== '__ROOT__' && byNormTitle.has(nKey)) {
            return { expediente: byNormTitle.get(nKey), matchReason: 'Título exacto' };
        }
        const nums = probe.match(/\d{6,12}/g) || [];
        for (const num of nums) {
            if (byNumToken.has(num)) {
                return { expediente: byNumToken.get(num), matchReason: `Identificador ${num}` };
            }
        }
        if (nKey && nKey !== '__ROOT__' && nKey.length >= 6) {
            for (const exp of expedientes) {
                const nt = normalizeText(exp.title);
                if (nt && (nt.includes(nKey) || nKey.includes(nt))) {
                    return { expediente: exp, matchReason: 'Coincidencia parcial de título' };
                }
            }
        }
        return { expediente: null, matchReason: null };
    };
}

// ============================================================================
// EXTRAER FECHA REAL DEL DOCUMENTO & CLASIFICAR TIPOLOGÍA TRD
// ============================================================================
const MONTHS_ES = {
    enero: 1, ene: 1, febrero: 2, feb: 2, marzo: 3, mar: 3, abril: 4, abr: 4,
    mayo: 5, may: 5, junio: 6, jun: 6, julio: 7, jul: 7, agosto: 8, ago: 8,
    septiembre: 9, setiembre: 9, sep: 9, sept: 9, octubre: 10, oct: 10,
    noviembre: 11, nov: 11, diciembre: 12, dic: 12
};

function validYmd(y, m, d) {
    const yy = Number(y);
    const mm = Number(m);
    const dd = Number(d);
    const maxYear = new Date().getFullYear();
    if (!Number.isFinite(yy) || yy < 2020 || yy > maxYear || mm < 1 || mm > 12 || dd < 1 || dd > 31) {
        return null;
    }
    const maxD = new Date(yy, mm, 0).getDate();
    const clampedD = Math.min(dd, maxD);
    return `${String(yy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(clampedD).padStart(2, '0')}`;
}

function extractDateFromTextSnippet(text = '') {
    const t = String(text || '').replace(/\s+/g, ' ');
    if (!t) return null;
    const currentYear = new Date().getFullYear();
    const recent = [];
    const older = [];
    const pushDate = (ymd) => {
        if (!ymd) return;
        const yr = Number(ymd.slice(0, 4));
        if (yr === currentYear) recent.push(ymd);
        else older.push(ymd);
    };

    let m;
    const reLongEs = /\b(\d{1,2})\s*(?:dias?\s+del\s+mes\s+de|de)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ]+)\s+(?:de|del)\s+(202\d)\b/gi;
    while ((m = reLongEs.exec(t)) !== null) {
        const mon = MONTHS_ES[normalizeText(m[2]).toLowerCase()];
        if (mon) pushDate(validYmd(m[3], mon, m[1]));
    }
    const reIso = /\b(202\d)[-/](\d{1,2})[-/](\d{1,2})\b/g;
    while ((m = reIso.exec(t)) !== null) {
        pushDate(validYmd(m[1], m[2], m[3]));
    }
    const reLatam = /\b(\d{1,2})[-/](\d{1,2})[-/](202\d)\b/g;
    while ((m = reLatam.exec(t)) !== null) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        const y = Number(m[3]);
        pushDate(a > 12 ? validYmd(y, b, a) : (b > 12 ? validYmd(y, a, b) : validYmd(y, b, a)));
    }
    const reMes = /\b([a-zA-Z]+)\s+(\d{1,2})[, ]+\s*(202\d)\b/g;
    while ((m = reMes.exec(t)) !== null) {
        const mon = MONTHS_ES[normalizeText(m[1]).toLowerCase()];
        if (mon) pushDate(validYmd(m[3], mon, m[2]));
    }
    return recent[0] || older[0] || null;
}

async function extractDocumentTextAndDate(localPath, ext, relPath, spLastModified, fallbackDate) {
    const baseName = path.basename(relPath || localPath);
    const fnMatch = baseName.match(/(?:^|[^0-9])(\d{2})[-_:](\d{2})[-_:](202\d)(?:[^0-9]|$)/);
    let fnDate = fnMatch ? validYmd(fnMatch[3], fnMatch[2], fnMatch[1]) : null;
    let text = '';

    try {
        if (ext === '.pdf' && PDFParse) {
            const buf = fs.readFileSync(localPath);
            const parser = new PDFParse({ data: buf });
            const pdfData = await parser.getText({ first: 1, last: 3 }).catch(() => null);
            text = String(pdfData?.text || '').slice(0, 8000);
        } else if (ext === '.docx') {
            const res = await mammoth.extractRawText({ path: localPath }).catch(() => null);
            text = String(res?.value || '').slice(0, 8000);
        } else if (ext === '.xlsx' || ext === '.xls') {
            const wb = xlsx.readFile(localPath, { sheetRows: 30 });
            const chunks = [];
            for (const sName of (wb.SheetNames || []).slice(0, 2)) {
                const rows = xlsx.utils.sheet_to_json(wb.Sheets[sName], { header: 1 });
                for (const r of rows) {
                    if (Array.isArray(r)) chunks.push(r.filter(Boolean).join(' '));
                }
            }
            text = chunks.join('\n').slice(0, 8000);
        }
    } catch (_) {}

    const textDate = extractDateFromTextSnippet(text);
    let chosenDate = fnDate || textDate;

    if (!chosenDate) {
        const fnUpper = normalizeText(baseName);
        const yr = new Date().getFullYear();
        for (const [mName, mNum] of Object.entries(MONTHS_ES)) {
            if (mName.length >= 4 && new RegExp(`\\b${mName.toUpperCase()}\\b`).test(fnUpper)) {
                chosenDate = validYmd(yr, mNum, 15);
                break;
            }
        }
    }
    if (!chosenDate && spLastModified) {
        const lm = String(spLastModified).slice(0, 10);
        if (/^202\d-\d{2}-\d{2}$/.test(lm)) chosenDate = lm;
    }
    if (!chosenDate) {
        chosenDate = fallbackDate || new Date().toISOString().slice(0, 10);
    }
    return { text, documentDate: `${chosenDate}T00:00:00.000Z` };
}

function classifyByDeterministicRules(typologiesList = [], relPath = '') {
    if (!typologiesList || typologiesList.length === 0) return { typology: null, confident: false };

    const ordered = [];
    const seen = new Set();
    for (const raw of typologiesList) {
        const n = normalizeText(raw);
        if (!n || seen.has(n)) continue;
        seen.add(n);
        ordered.push(raw);
    }
    const normMap = new Map(ordered.map(name => [normalizeText(name), name]));

    const findMatch = (candidates) => {
        for (const c of candidates) {
            const nc = normalizeText(c);
            if (normMap.has(nc)) return normMap.get(nc);
        }
        for (const c of candidates) {
            const nc = normalizeText(c);
            const hit = ordered.find(nm => normalizeText(nm).includes(nc));
            if (hit) return hit;
        }
        return null;
    };

    const fn = normalizeText(path.basename(relPath));
    const full = normalizeText(relPath);

    // 1. Contratos / Bienes y Servicios / Prestación de servicios
    const rules = [
        [['OTROSI', 'OTRO SI', 'ADICION Y PRORROGA', 'PRORROGA', 'MINUTA DE MODIFICACION'],
            ['MINUTA DE MODIFICACION', 'MINUTA ELECTRONICA DE MODIFICACION', 'SOLICITUD DE MODIFICACION CON SUS SOPORTES']],
        [['CLAUSULADO', 'GCCON-F-021', 'ANEXO AL CONTRATO'],
            ['ANEXO AL CONTRATO', 'DOCUMENTO ANEXO ACEPTACION DE OFERTA', 'ANEXOS CONTRATO DE LICENCIAMIENTO', 'MINUTA ELECTRONICA DEL CONTRATO']],
        [['PROPUESTA ECONOMICA', 'OFERTA ECONOMICA'],
            ['PROPUESTA Y DOCUMENTOS PROVEEDOR SELECCIONADO', 'DOCUMENTOS DEL PROVEEDOR SELECCIONADO']],
        [['CDP', 'DISPONIBILIDAD PRESUPUESTAL'],
            ['CERTIFICADO DE DISPONIBILIDAD PRESUPUESTAL - CDP', 'CERTIFICADO DE DISPONIBILIDAD PRESUPUESTAL']],
        [['RP', 'REGISTRO PRESUPUESTAL'],
            ['CERTIFICADO DE REGISTRO PRESUPUESTAL - RP', 'SOLICITUD DE REGISTRO PRESUPUESTAL']],
        [['BLACKBOX', 'BB-'],
            ['CERTIFICADO DE REGISTRO EN LA PLATAFORMA BLACKBOX', 'CERTIFICADO DE REGISTRO EN BLACKBOX']],
        [['ESTUDIO PREVIO', 'ESTUDIOS PREVIOS'],
            ['ESTUDIOS PREVIOS DEFINITIVOS', 'ESTUDIOS PREVIOS']],
        [['ANALISIS SECTOR', 'ESTUDIO DE MERCADO', 'ESTUDIO DEL SECTOR'],
            ['ANALISIS SECTOR (INCLUIDO ESTUDIO DEL MERCADO)', 'ANALISIS SECTOR']],
        [['MATRIZ DE RIESGO', 'MATRIZ DEL RIESGO'], ['MATRIZ DE RIESGOS']],
        [['PAA', 'PLAN DE ADQUISICION'], ['EVIDENCIA DE INCLUSION EN EL PLAN DE ADQUISICIONES']],
        [['INEXISTENCIA', 'KARDEX', 'GIL-F-073'], ['CERTIFICADO DE INEXISTENCIA DE BIENES EXPEDIDO POR EL ALMACEN']],
        [['NECESIDAD', 'SOLICITUD INICIO'], ['SOLICITUD INICIO DE TRAMITE DE PROCESO CONTRACTUAL']],
        [['CONCEPTO TECNICO', 'AVAL', 'GTI-F-045', 'GTI-F-019'], ['AUTORIZACION O CONCEPTO TECNICO']],
        [['ADENDA'], ['ADENDAS']],
        [['ACTA DE INICIO', 'ACTADEINICIO', 'GCCON-F-018'], ['ACTA DE INICIO']],
        [['APROBACION DE GARANTIA', 'APROBACION POLIZA'],
            ['APROBACION DE LA GARANTIAS', 'APROBACION DE LAS GARANTIAS', 'ACTA DE APROBACION DE LA GARANTIAS', 'APROBACION DE LA GARANTIA DEL PROVEEDOR']],
        [['POLIZA', 'GARANTIA'], ['GARANTIAS', 'GARANTIA DEL PROVEEDOR']],
        [['CARTA DE ACEPTACION', 'ACEPTACION DE LA OFERTA', 'GCCON-F-083'],
            ['ACEPTACION DE OFERTA', 'CARTA DE ACEPTACION DE OFERTA', 'RESOLUCION DE ADJUDICACION / DECLARATORIA DESIERTA']],
        [['DESIGNACION', 'GCCON-F-032'],
            ['DOCUMENTOS DE DESIGNACION DE SUPERVISOR', 'DESIGNACION DE SUPERVISOR']],
        [['EVALUACION', 'SUBSANACION'],
            ['INFORME DE EVALUACION PRELIMINAR', 'INFORME DE EVALUACION FINAL REQUISITOS HABILITANTES', 'INFORME DE EVALUACION DEFINITIVO']],
        [['CONSTANCIA DE CIERRE', 'CIERRE'], ['CONSTANCIA DE CIERRE', 'ACTA DE CIERRE']],
        [['PLIEGO', 'INVITACION', 'GCCON-F-023'],
            ['INVITACION PUBLICA', 'INVITACION', 'PLIEGO DE CONDICIONES DEFINITIVO', 'PLIEGO']],
        [['FV_', 'FACTURA'], ['FACTURA DEL CONTRATISTA']],
        [['LIQUIDACION'], ['ACTA DE LIQUIDACION O TERMINACION ANTICIPADA']],
        [['SATISFACCION'], ['ACTA DE RECIBO A SATISFACCION POR PARTE DE LA SUPERVISION', 'ACTA DE RECIBO A SATISFACCION']],
        [['INFORME FINAL'], ['INFORME FINAL DE SUPERVISION']],
        [['INFORME', 'INTERVENTORIA', 'SUPERVISION', 'PLANILLA', 'SEGURIDAD SOCIAL'],
            ['INFORMES DE EJECUCION CON SUS SOPORTES', 'INFORMES Y/O CERTIFICACIONES DE PAGO DE SUPERVISION']],
        // 2. Plan de Bienestar / Actas / Informes / PQRS / Competencias / Historias
        [['PLAN DE ACCION', 'BIENESTAR'], ['PLAN DE ACCION DE BIENESTAR DEL APRENDIZ']],
        [['DERECHO DE PETICION', 'PQR', 'SOLICITUD'], ['DERECHO DE PETICION', 'RESPUESTA DERECHO PETICION']],
        [['RESPUESTA'], ['RESPUESTA DERECHO PETICION', 'RESPUESTA']],
        [['DOCUMENTO DE IDENTIDAD', 'COPIA CC', 'CEDULA'], ['COPIA DE DOCUMENTO DE IDENTIDAD DEL CANDIDATO', 'DOCUMENTO DE IDENTIDAD VIGENTE']],
        [['REGISTRO DE CALIFICACIONES', 'JUICIOS EVALUATIVOS', 'CERTIFICADO'], ['REGISTRO DE CALIFICACIONES']]
    ];

    for (const [keywords, typCandidates] of rules) {
        if (keywords.some(kw => fn.includes(kw))) {
            const matched = findMatch(typCandidates);
            if (matched) return { typology: matched, confident: true };
        }
    }

    if (/CO1[_.]PCCNTR[_.]\d+/.test(fn)) {
        const m = findMatch(['MINUTA ELECTRONICA DEL CONTRATO', 'MINUTA ELECTRONICA DE CONTRATO', 'CONTRATO PRESTACION DE SERVICIOS', 'CONTRATO DE COMPRAVENTA']);
        if (m) return { typology: m, confident: true };
    }

    if (['PROPUESTA', 'OFERTA', 'CO1_RANL_', 'CO1_MSG_', 'CO1_REQ_', 'RUT', 'RIT', 'CAMARA', 'CERTIF_EXIST', 'RNMC', 'ANTECEDENTES'].some(k => full.includes(k))) {
        const m = findMatch(['PROPUESTA Y DOCUMENTOS PROVEEDOR SELECCIONADO', 'DOCUMENTOS DEL PROVEEDOR SELECCIONADO', 'DOCUMENTOS DE EJECUCION']);
        if (m) return { typology: m, confident: true };
    }

    // Fallback por subserie de 1 sola tipología
    if (ordered.length === 1) {
        return { typology: ordered[0], confident: true };
    }

    const fallback = findMatch(['DOCUMENTOS DE EJECUCION', 'OTROS DOCUMENTOS DE EJECUCION', 'DOCUMENTO ANEXO A LA INVITACION']) || ordered[0];
    return { typology: fallback, confident: false };
}

async function classifyWithGemini(typologiesList, filename, textSnippet) {
    try {
        const resKey = await pool.query("SELECT value FROM system_settings WHERE key = 'gemini_api_key' LIMIT 1").catch(() => ({ rows: [] }));
        const apiKey = resKey.rows?.[0]?.value || process.env.GEMINI_API_KEY;
        if (!apiKey || !typologiesList.length) return null;

        const genAI = new GoogleGenerativeAI(apiKey.trim());
        const model = genAI.getGenerativeModel({
            model: 'gemini-flash-latest',
            generationConfig: { responseMimeType: 'application/json' }
        });
        const uniqueList = Array.from(new Set(typologiesList)).slice(0, 80);
        const prompt = `Clasifica este documento del SENA exactamente en UNA de las tipologías TRD permitidas.
Tipologías permitidas: ${uniqueList.join(' | ')}
Archivo: ${filename}
Texto: ${String(textSnippet || '').slice(0, 2500)}
Responde JSON estricto: {"tipologia":"<exacta de la lista>"}`;
        const resp = await model.generateContent(prompt);
        const parsed = JSON.parse(resp.response.text());
        const sug = normalizeText(parsed?.tipologia);
        const hit = uniqueList.find(t => normalizeText(t) === sug) || uniqueList.find(t => normalizeText(t).includes(sug));
        return hit || null;
    } catch (_) {
        return null;
    }
}

async function unpackZipRecursively(zipPath, outDir, depth = 0) {
    if (depth > 3) return;
    fs.mkdirSync(outDir, { recursive: true });
    let usedPython = false;

    if (process.platform === 'linux') {
        try {
            const pyCode = `
import os, re, zipfile, shutil, sys
zp, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zp, 'r') as zf:
    for info in zf.infolist():
        if info.is_dir(): continue
        rel = info.filename.replace('\\\\', '/').lstrip('/')
        if '__MACOSX' in rel or rel.endswith('.DS_Store') or rel.endswith('Thumbs.db'): continue
        parts = []
        for seg in rel.split('/'):
            if not seg or seg in ('.', '..'): continue
            s = re.sub(r'[:*?"<>|]', '-', seg).strip().rstrip('.')
            parts.append(s or 'item')
        if not parts: continue
        target = os.path.join(dst, *parts)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with zf.open(info, 'r') as src, open(target, 'wb') as out:
            shutil.copyfileobj(src, out)
`;
            await execFileAsync('python3', ['-c', pyCode, zipPath, outDir], { timeout: 120000 });
            usedPython = true;
        } catch (_) {}
    }

    if (!usedPython) {
        const buf = fs.readFileSync(zipPath);
        const zip = await JSZip.loadAsync(buf);
        for (const [relName, entry] of Object.entries(zip.files)) {
            if (entry.dir) continue;
            if (relName.includes('__MACOSX') || relName.endsWith('.DS_Store') || relName.endsWith('Thumbs.db')) continue;
            const parts = relName.replace(/\\/g, '/').split('/').filter(s => s && s !== '.' && s !== '..')
                .map(s => s.replace(/[:*?"<>|]/g, '-').trim());
            if (!parts.length) continue;
            const target = path.join(outDir, ...parts);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            const content = await entry.async('nodebuffer');
            fs.writeFileSync(target, content);
        }
    }

    // Buscar ZIPs anidados dentro de outDir
    const nested = [];
    const scanDir = (d) => {
        for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
            const fp = path.join(d, ent.name);
            if (ent.isDirectory()) scanDir(fp);
            else if (ent.name.toLowerCase().endsWith('.zip')) nested.push(fp);
        }
    };
    scanDir(outDir);
    for (const nz of nested) {
        const subOut = path.join(path.dirname(nz), `${path.basename(nz, '.zip')}_UNZIPPED`);
        await unpackZipRecursively(nz, subOut, depth + 1);
        try { fs.unlinkSync(nz); } catch (_) {}
    }
}

function collectFilesFromDir(rootDir) {
    const out = [];
    const walk = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const fp = path.join(dir, ent.name);
            if (ent.isDirectory()) walk(fp);
            else out.push({ path: fp, relPath: path.relative(rootDir, fp), name: ent.name });
        }
    };
    walk(rootDir);
    return out;
}

function isJunkOrPlaceholder(relPath, fileName, skipSecopJunk) {
    const nl = String(fileName || '').toLowerCase();
    const rl = String(relPath || '').toLowerCase().replace(/\\/g, '/');
    const ext = getExt(nl);
    if (!nl || nl.startsWith('~$') || nl === '.ds_store' || nl === 'thumbs.db' || nl === 'desktop.ini') return true;
    if (ext === '.zip' || ext === '.ini' || ext === '.html' || ext === '.htm' || !ext) return true;
    if (rl.includes('__macosx') || rl.includes('proceso_files/')) return true;
    if (skipSecopJunk) {
        if (nl.includes('no aplica') || nl.includes('no_aplica') || nl.startsWith('pendiente') || nl.includes('lista de chequeo')) {
            return true;
        }
        if (rl.includes('formatos proveedor')) return true;
    }
    return false;
}

async function verifyPhysicalIntegrity(localPath, ext) {
    const stat = fs.statSync(localPath);
    if (stat.size <= 0) return { ok: false, reason: 'Archivo vacío (0 bytes)' };
    const fd = fs.openSync(localPath, 'r');
    const hdr = Buffer.alloc(16);
    fs.readSync(fd, hdr, 0, 16, 0);
    fs.closeSync(fd);

    if (ext === '.pdf') {
        if (!hdr.slice(0, 5).equals(Buffer.from('%PDF-'))) {
            return { ok: false, reason: 'Encabezado PDF inválido o respuesta HTML de autenticación' };
        }
        try {
            const bytes = fs.readFileSync(localPath);
            const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
            return { ok: true, pageCount: Math.max(1, pdf.getPageCount()), fileSize: stat.size };
        } catch (e) {
            return { ok: false, reason: `PDF dañado (${e.message})` };
        }
    }
    if (ext === '.docx' || ext === '.xlsx' || ext === '.pptx') {
        if (hdr[0] !== 0x50 || hdr[1] !== 0x4b) {
            return { ok: false, reason: `Archivo ${ext} corrupto (firma OOXML inválida)` };
        }
    }
    const units = await countNativeUnits(localPath, path.basename(localPath)).catch(() => 1);
    return { ok: true, pageCount: Math.max(1, units || 1), fileSize: stat.size };
}

async function downloadSharePointFile({ webUrl, origin, serverRelativeUrl, destPath, cookieHeader }) {
    const encodedPath = encodeURIComponent(String(serverRelativeUrl || '').replace(/'/g, "''"));
    const urlsToTry = [
        `${webUrl}/_api/web/GetFileByServerRelativePath(decodedurl='${encodedPath}')/$value`,
        `${webUrl}/_api/web/GetFileByServerRelativeUrl('${encodedPath}')/$value`,
        `${origin}/_layouts/15/download.aspx?SourceUrl=${encodeURIComponent(serverRelativeUrl)}`
    ];

    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        for (const dlUrl of urlsToTry) {
            try {
                const resp = await axios({
                    method: 'get',
                    url: dlUrl,
                    responseType: 'stream',
                    timeout: 120000,
                    maxRedirects: 5,
                    headers: {
                        Cookie: cookieHeader,
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                        Accept: '*/*'
                    }
                });
                const ct = String(resp.headers['content-type'] || '').toLowerCase();
                if (ct.includes('text/html') && !String(serverRelativeUrl).toLowerCase().endsWith('.html')) {
                    throw new Error('SharePoint devolvió HTML en lugar del archivo (posible sesión expirada)');
                }
                fs.mkdirSync(path.dirname(destPath), { recursive: true });
                await new Promise((resolve, reject) => {
                    const ws = fs.createWriteStream(destPath);
                    resp.data.pipe(ws);
                    ws.on('finish', resolve);
                    ws.on('error', reject);
                    resp.data.on('error', reject);
                });
                return;
            } catch (err) {
                lastErr = err;
            }
        }
        await sleep(1500 * (attempt + 1));
    }
    throw lastErr || new Error('No se pudo descargar el archivo desde SharePoint.');
}

async function runPool(items, limit, worker) {
    let idx = 0;
    const workers = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
        while (idx < items.length) {
            const current = items[idx++];
            await worker(current);
        }
    });
    await Promise.all(workers);
}

// ============================================================================
// HTTP HANDLERS
// ============================================================================

exports.getOptions = async (req, res) => {
    try {
        const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
        const { rows: subseriesRows } = await pool.query(`
            SELECT sub.id AS subseries_id, sub.subseries_code, sub.subseries_name,
                   ser.id AS series_id, ser.series_code, ser.series_name
            FROM trd_subseries sub
            JOIN trd_series ser ON ser.id = sub.series_id
            ORDER BY sub.subseries_code ASC
        `);

        let usersRows = [];
        if (isAdmin) {
            const uRes = await pool.query(`
                SELECT id, full_name, email, role
                FROM users
                WHERE COALESCE(is_active, 1) = 1 AND COALESCE(role, 'user') != 'instructor_fuid'
                ORDER BY full_name ASC
            `);
            usersRows = uRes.rows;
        } else if (req.user?.id) {
            const uRes = await pool.query(`SELECT id, full_name, email, role FROM users WHERE id = $1`, [req.user.id]);
            usersRows = uRes.rows;
        }

        res.json({
            success: true,
            subseries: subseriesRows,
            users: usersRows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.getStatus = (req, res) => {
    const reqJobId = req.query?.jobId || activeJobId;
    const job = reqJobId ? importJobs.get(reqJobId) : null;
    res.json({
        success: true,
        session: getPublicSessionState(),
        job: job ? {
            id: job.id,
            status: job.status,
            totalFiles: job.totalFiles,
            downloadedFiles: job.downloadedFiles,
            processedDocs: job.processedDocs,
            uploadedCount: job.uploadedCount,
            duplicateCount: job.duplicateCount,
            junkCount: job.junkCount,
            errorCount: job.errorCount,
            currentItem: job.currentItem,
            error: job.error,
            startedAt: job.startedAt,
            finishedAt: job.finishedAt,
            logs: job.logs.slice(-60)
        } : null
    });
};

exports.getFrame = async (_req, res) => {
    try {
        if (spSession.page && !spSession.page.isClosed()) {
            await detectAuthState(spSession.page);
            await captureFrame(true);
        }
        res.json({
            success: true,
            frame: spSession.lastFrame,
            session: getPublicSessionState()
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.submitCredentials = async (req, res) => {
    const { email, password } = req.body || {};
    if (!email && !password) {
        return res.status(400).json({ error: 'Ingrese correo o contraseña.' });
    }
    try {
        const { page } = await ensureBrowserPage();
        if (email) {
            spSession.userEmail = String(email).trim();
            const emailInput = await page.$('input[type="email"][name="loginfmt"], input#i0116');
            if (emailInput) {
                await emailInput.click({ clickCount: 3 });
                await emailInput.type(String(email).trim(), { delay: 30 });
                await Promise.all([
                    page.click('#idSIButton9').catch(() => {}),
                    sleep(2200)
                ]);
            }
        }
        if (password) {
            await page.waitForSelector('input[type="password"][name="passwd"], input#i0118', { timeout: 8000 }).catch(() => {});
            const passInput = await page.$('input[type="password"][name="passwd"], input#i0118');
            if (passInput) {
                await passInput.click({ clickCount: 3 });
                await passInput.type(String(password), { delay: 25 });
                await Promise.all([
                    page.click('#idSIButton9').catch(() => {}),
                    sleep(3200)
                ]);
            }
        }
        const auth = await detectAuthState(page);
        if (auth.hasStayBtn) {
            await page.click('#idSIButton9').catch(() => {});
            await sleep(2000);
        }
        const postAuth = await detectAuthState(page);
        await captureFrame(true);
        res.json({ success: true, needsAuth: postAuth.needsAuth, session: getPublicSessionState() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.remoteClick = async (req, res) => {
    const { x, y } = req.body || {};
    if (!spSession.page || spSession.page.isClosed()) {
        return res.status(400).json({ error: 'No hay ventana de autenticación abierta.' });
    }
    try {
        await spSession.page.mouse.click(Number(x), Number(y));
        await sleep(1200);
        const auth = await detectAuthState(spSession.page);
        await captureFrame(true);
        res.json({ success: true, needsAuth: auth.needsAuth, session: getPublicSessionState() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.remoteType = async (req, res) => {
    const { text, pressEnter } = req.body || {};
    if (!spSession.page || spSession.page.isClosed()) {
        return res.status(400).json({ error: 'No hay ventana de autenticación abierta.' });
    }
    try {
        if (text) await spSession.page.keyboard.type(String(text), { delay: 25 });
        if (pressEnter) await spSession.page.keyboard.press('Enter');
        await sleep(1200);
        await detectAuthState(spSession.page);
        await captureFrame(true);
        res.json({ success: true, session: getPublicSessionState() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.remotePressKey = async (req, res) => {
    const { key } = req.body || {};
    if (!spSession.page || spSession.page.isClosed()) {
        return res.status(400).json({ error: 'No hay ventana abierta.' });
    }
    try {
        await spSession.page.keyboard.press(String(key || 'Enter'));
        await sleep(1000);
        await detectAuthState(spSession.page);
        await captureFrame(true);
        res.json({ success: true, session: getPublicSessionState() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.closeSession = async (_req, res) => {
    try {
        if (spSession.frameTimer) {
            clearInterval(spSession.frameTimer);
            spSession.frameTimer = null;
        }
        if (spSession.browser) {
            await spSession.browser.close().catch(() => {});
        }
        spSession.browser = null;
        spSession.page = null;
        spSession.status = 'idle';
        spSession.mfaNumber = null;
        spSession.authPrompt = null;
        spSession.lastFrame = null;
        addSessionLog('Sesión SharePoint cerrada manualmente.');
        res.json({ success: true, session: getPublicSessionState() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.scanLink = async (req, res) => {
    const { url, mode = 'auto_match', subserieCode = '', singleExpedienteId = null } = req.body || {};
    if (!url || !isAllowedSharePointUrl(url)) {
        return res.status(400).json({ error: 'URL inválida. Ingrese un enlace HTTPS válido de SharePoint o OneDrive (*.sharepoint.com / 1drv.ms).' });
    }

    try {
        cleanupExpiredScans();
        const { page } = await ensureBrowserPage();
        addSessionLog(`Navegando al enlace SharePoint...`);

        await page.goto(String(url).trim(), { waitUntil: 'domcontentloaded', timeout: 45000 });
        await sleep(3000);

        for (let i = 0; i < 6; i++) {
            const cur = page.url() || '';
            if (isMicrosoftLoginUrl(cur)) break;
            const hasSp = await page.evaluate(() => Boolean(window._spPageContextInfo || document.querySelector('[data-automationid="FieldRenderer-name"], .od-TopBar'))).catch(() => false);
            if (hasSp) break;
            await sleep(1200);
        }

        const auth = await detectAuthState(page);
        if (auth.needsAuth) {
            ensureFrameCaptureLoop();
            await captureFrame(true);
            return res.json({
                success: true,
                needsAuth: true,
                session: getPublicSessionState()
            });
        }

        spSession.status = 'ready';
        const urlInfo = await page.evaluate(() => {
            const href = window.location.href;
            const u = new URL(href);
            const ctx = window._spPageContextInfo || {};
            let webUrl = ctx.webAbsoluteUrl || '';
            if (!webUrl) {
                const m = href.match(/^(https:\/\/[^/]+\/(?:personal|sites)\/[^/?#]+)/i);
                webUrl = m ? m[1] : u.origin;
            }
            const idParam = u.searchParams.get('id') || u.searchParams.get('RootFolder') || '';
            let rootFolder = idParam;
            if (!rootFolder && ctx.listUrl) rootFolder = ctx.listUrl;
            if (!rootFolder) {
                const mDoc = u.pathname.match(/^(\/(?:personal|sites)\/[^/]+\/Documents(?:\/.*)?)$/i);
                rootFolder = mDoc ? decodeURIComponent(mDoc[1]) : decodeURIComponent(u.pathname);
            }
            return {
                href,
                origin: u.origin,
                webUrl,
                rootFolder,
                title: document.title || ''
            };
        });

        addSessionLog(`Carpeta SharePoint detectada: ${urlInfo.rootFolder}. Enumerando archivos...`);
        const enumResult = await enumerateSharePointFolder(page, urlInfo);
        const discoveredFiles = enumResult.files || [];

        // Consultar expedientes disponibles en BD
        const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
        const expParams = [];
        const expConds = [];
        if (subserieCode && subserieCode !== 'ALL') {
            expParams.push(String(subserieCode).trim());
            expConds.push(`e.subserie = $${expParams.length}`);
        }
        if (!isAdmin && req.user?.id) {
            expParams.push(Number(req.user.id));
            const uIdx = `$${expParams.length}`;
            expConds.push(`(
                e.id IN (SELECT expediente_id FROM expediente_assignments WHERE user_id = ${uIdx})
                OR EXISTS (
                    SELECT 1 FROM user_trd_permissions p
                    LEFT JOIN trd_subseries sub ON sub.id = p.subseries_id
                    LEFT JOIN trd_series ser ON ser.id = p.series_id
                    WHERE p.user_id = ${uIdx} AND p.can_upload = 1
                      AND (e.subserie = sub.subseries_code OR e.subserie = ser.series_code OR e.subserie LIKE '%-' || sub.subseries_code)
                )
            )`);
        }

        const whereSql = expConds.length ? `WHERE ${expConds.join(' AND ')}` : '';
        const { rows: expedientes } = await pool.query(`
            SELECT e.id, e.subserie, e.title, e.expediente_code, e.opening_date, e.metadata_values,
                   (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS doc_count
            FROM expedientes e
            ${whereSql}
            ORDER BY e.id DESC
            LIMIT 2500
        `, expParams);

        const matchExp = buildExpedienteMatcher(expedientes);
        const groupsMap = new Map();

        for (const f of discoveredFiles) {
            const { groupKey, displayLabel } = mode === 'single'
                ? { groupKey: '__SINGLE__', displayLabel: 'Todos los archivos del enlace' }
                : inferGroupKeyForFile(f.relSegments);

            if (!groupsMap.has(groupKey)) {
                let matched = { expediente: null, matchReason: null };
                if (mode === 'single' && singleExpedienteId) {
                    const hit = expedientes.find(e => Number(e.id) === Number(singleExpedienteId));
                    if (hit) matched = { expediente: hit, matchReason: 'Seleccionado manualmente' };
                } else if (mode !== 'single') {
                    matched = matchExp(groupKey, displayLabel);
                }
                groupsMap.set(groupKey, {
                    groupKey,
                    displayLabel,
                    fileCount: 0,
                    zipCount: 0,
                    totalBytes: 0,
                    matchedExpedienteId: matched.expediente ? matched.expediente.id : null,
                    matchedExpedienteTitle: matched.expediente ? matched.expediente.title : null,
                    matchedExpedienteCode: matched.expediente ? matched.expediente.expediente_code : null,
                    matchedSubserie: matched.expediente ? matched.expediente.subserie : null,
                    matchedCurrentDocs: matched.expediente ? matched.expediente.doc_count : 0,
                    matchReason: matched.matchReason,
                    sampleFiles: [],
                    files: []
                });
            }
            const g = groupsMap.get(groupKey);
            g.fileCount++;
            if (String(f.name || '').toLowerCase().endsWith('.zip')) g.zipCount++;
            g.totalBytes += Number(f.size || 0);
            if (g.sampleFiles.length < 5) g.sampleFiles.push(f.name);
            g.files.push(f);
        }

        const groups = Array.from(groupsMap.values()).sort((a, b) => a.displayLabel.localeCompare(b.displayLabel));
        const scanId = crypto.randomUUID();
        scanStore.set(scanId, {
            createdAt: Date.now(),
            url: String(url).trim(),
            urlInfo,
            groups,
            subserieCode
        });

        res.json({
            success: true,
            needsAuth: false,
            scanId,
            urlInfo,
            totalFiles: discoveredFiles.length,
            totalBytes: discoveredFiles.reduce((s, f) => s + Number(f.size || 0), 0),
            zipCount: discoveredFiles.filter(f => f.name.toLowerCase().endsWith('.zip')).length,
            truncated: enumResult.truncated,
            groups: groups.map(({ files, ...meta }) => meta),
            availableExpedientes: expedientes.slice(0, 600).map(e => ({
                id: e.id,
                title: e.title,
                expediente_code: e.expediente_code,
                subserie: e.subserie,
                doc_count: e.doc_count
            })),
            session: getPublicSessionState()
        });
    } catch (err) {
        console.error('[SHAREPOINT SCAN ERROR]', err);
        addSessionLog(`Error escaneando SharePoint: ${err.message}`);
        res.status(500).json({ error: err.message || 'Error escaneando el enlace de SharePoint.' });
    }
};

exports.executeImport = async (req, res) => {
    const {
        scanId,
        mode = 'auto_match',
        singleExpedienteId = null,
        selectedGroupKeys = null,
        folderOverrides = {},
        forcedTypology = '',
        useAiForUnknown = false,
        skipSecopJunk = true,
        responsibleUserId = null
    } = req.body || {};

    const scan = scanStore.get(scanId);
    if (!scan) {
        return res.status(404).json({ error: 'El escaneo expiró o no existe. Escanee el enlace nuevamente.' });
    }
    if (!spSession.page || spSession.page.isClosed()) {
        return res.status(400).json({ error: 'La sesión de SharePoint se cerró. Escanee nuevamente el enlace.' });
    }
    if (activeJobId && importJobs.get(activeJobId)?.status === 'running') {
        return res.status(409).json({ error: 'Ya hay una importación de SharePoint en ejecución. Espere a que termine o cancélela.' });
    }

    const selectedSet = Array.isArray(selectedGroupKeys) ? new Set(selectedGroupKeys) : null;
    const planTasks = [];
    for (const g of scan.groups) {
        if (selectedSet && !selectedSet.has(g.groupKey)) continue;
        const targetExpId = mode === 'single'
            ? Number(singleExpedienteId || g.matchedExpedienteId || 0)
            : Number(folderOverrides?.[g.groupKey] || g.matchedExpedienteId || 0);
        if (!targetExpId) continue;
        planTasks.push({ group: g, expedienteId: targetExpId });
    }

    if (planTasks.length === 0) {
        return res.status(400).json({ error: 'No hay carpetas/grupos con expediente destino asignado para importar.' });
    }

    // Verificar permisos por cada expediente destino
    for (const pt of planTasks) {
        const ok = await documentsRouter.helpers.userCanManageDocOrExp(req.user, null, pt.expedienteId);
        if (!ok) {
            return res.status(403).json({ error: `No tiene permisos para cargar documentos en el expediente ID ${pt.expedienteId}.` });
        }
    }

    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    const effectiveUserId = (isAdmin && responsibleUserId) ? Number(responsibleUserId) : Number(req.user?.id || responsibleUserId || 0) || null;

    const jobId = `sp_${Date.now()}`;
    const totalFiles = planTasks.reduce((s, pt) => s + pt.group.files.length, 0);
    const job = {
        id: jobId,
        status: 'running',
        cancelled: false,
        totalFiles,
        downloadedFiles: 0,
        processedDocs: 0,
        uploadedCount: 0,
        duplicateCount: 0,
        junkCount: 0,
        errorCount: 0,
        currentItem: 'Preparando descargas desde SharePoint...',
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        logs: [],
        reportRows: []
    };

    importJobs.set(jobId, job);
    activeJobId = jobId;
    res.status(202).json({ success: true, jobId, totalFiles });

    // Ejecutar importación en segundo plano
    (async () => {
        const tmpRoot = getJobTempDir(jobId);
        fs.mkdirSync(tmpRoot, { recursive: true });
        try {
            const cookies = await spSession.page.cookies();
            const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join('; ');
            const { webUrl, origin } = scan.urlInfo;

            const typologyCache = new Map();
            const getExpContext = async (expId) => {
                if (typologyCache.has(expId)) return typologyCache.get(expId);
                const dirs = await documentsRouter.helpers.resolveTargetDirsForExpediente(expId, '');
                const orderMap = await documentsRouter.helpers.getTypologyOrderMapForIds(dirs.trdInfo?.series_id, dirs.trdInfo?.id);

                let typList = [];
                if (dirs.trdInfo?.id) {
                    const { rows } = await pool.query('SELECT typology_name FROM trd_typologies WHERE subseries_id = $1 ORDER BY id ASC', [dirs.trdInfo.id]);
                    typList = rows.map(r => r.typology_name);
                } else if (dirs.trdInfo?.series_id) {
                    const { rows } = await pool.query('SELECT typology_name FROM trd_typologies WHERE series_id = $1 ORDER BY id ASC', [dirs.trdInfo.series_id]);
                    typList = rows.map(r => r.typology_name);
                }

                const { rows: md5Rows } = await pool.query(
                    'SELECT UPPER(file_md5) AS md5 FROM documents WHERE expediente_id = $1 AND file_md5 IS NOT NULL',
                    [expId]
                );
                const existingMd5s = new Set(md5Rows.map(r => r.md5));
                const bundle = { dirs, orderMap, typList, existingMd5s };
                typologyCache.set(expId, bundle);
                return bundle;
            };

            addJobLog(job, `Iniciando absorción de ${totalFiles} elemento(s) en ${planTasks.length} expediente(s)...`);

            for (const task of planTasks) {
                if (job.cancelled) break;
                const { group, expedienteId } = task;
                const expCtx = await getExpContext(expedienteId);
                const groupTmpDir = path.join(tmpRoot, `exp_${expedienteId}_${crypto.randomBytes(3).toString('hex')}`);
                fs.mkdirSync(groupTmpDir, { recursive: true });

                const extractedDir = path.join(groupTmpDir, '_extracted');
                fs.mkdirSync(extractedDir, { recursive: true });

                // Descargar archivos del grupo con concurrencia controlada
                const downloadedItems = [];
                await runPool(group.files, DOWNLOAD_CONCURRENCY, async (spFile) => {
                    if (job.cancelled) return;
                    const safeRelParts = spFile.relSegments
                        .map(s => String(s).replace(/[:*?"<>|]/g, '-').trim())
                        .filter(Boolean);
                    const localTarget = path.join(groupTmpDir, 'raw', ...safeRelParts);
                    job.currentItem = `Descargando: ${spFile.name}`;
                    try {
                        await downloadSharePointFile({
                            webUrl,
                            origin,
                            serverRelativeUrl: spFile.serverRelativeUrl,
                            destPath: localTarget,
                            cookieHeader
                        });
                        job.downloadedFiles++;
                        downloadedItems.push({ localPath: localTarget, spFile });
                    } catch (dlErr) {
                        job.errorCount++;
                        job.reportRows.push({
                            estado: 'ERROR_DESCARGA',
                            expediente_id: expedienteId,
                            origen_sharepoint: spFile.relPath,
                            archivo_guardado: '',
                            tipologia: '',
                            fecha_documento: '',
                            detalle: dlErr.message
                        });
                        addJobLog(job, `Error descargando ${spFile.name}: ${dlErr.message}`);
                    }
                });

                if (job.cancelled) break;

                // Descomprimir ZIPs y recolectar archivos procesables
                const readyFiles = [];
                for (const item of downloadedItems) {
                    if (job.cancelled) break;
                    const ext = getExt(item.spFile.name);
                    if (ext === '.zip') {
                        const zipOut = path.join(extractedDir, path.basename(item.spFile.name, '.zip'));
                        job.currentItem = `Descomprimiendo ZIP: ${item.spFile.name}`;
                        try {
                            await unpackZipRecursively(item.localPath, zipOut);
                            const unpacked = collectFilesFromDir(zipOut);
                            for (const u of unpacked) {
                                readyFiles.push({
                                    localPath: u.path,
                                    relPath: `${item.spFile.relPath}/${u.relPath}`,
                                    name: u.name,
                                    lastModified: item.spFile.lastModified
                                });
                            }
                        } catch (zErr) {
                            job.errorCount++;
                            job.reportRows.push({
                                estado: 'ERROR_ZIP',
                                expediente_id: expedienteId,
                                origen_sharepoint: item.spFile.relPath,
                                archivo_guardado: '',
                                tipologia: '',
                                fecha_documento: '',
                                detalle: `No se pudo descomprimir ZIP: ${zErr.message}`
                            });
                        }
                    } else {
                        readyFiles.push({
                            localPath: item.localPath,
                            relPath: item.spFile.relPath,
                            name: item.spFile.name,
                            lastModified: item.spFile.lastModified
                        });
                    }
                }

                // Procesar, clasificar y guardar en PostgreSQL + almacenamiento
                const fallbackDate = expCtx.dirs.expRow?.opening_date
                    ? new Date(expCtx.dirs.expRow.opening_date).toISOString().slice(0, 10)
                    : new Date().toISOString().slice(0, 10);

                for (const rf of readyFiles) {
                    if (job.cancelled) break;
                    job.processedDocs++;
                    job.currentItem = `Procesando (${expedienteId}): ${rf.name}`;

                    if (isJunkOrPlaceholder(rf.relPath, rf.name, skipSecopJunk)) {
                        job.junkCount++;
                        job.reportRows.push({
                            estado: 'OMITIDO_BASURA',
                            expediente_id: expedienteId,
                            origen_sharepoint: rf.relPath,
                            archivo_guardado: '',
                            tipologia: '',
                            fecha_documento: '',
                            detalle: 'Archivo temporal, HTML o plantilla omitida'
                        });
                        continue;
                    }

                    let ext;
                    try {
                        ext = assertSafeExtension(rf.name);
                    } catch (extErr) {
                        job.errorCount++;
                        job.reportRows.push({
                            estado: 'EXTENSION_BLOQUEADA',
                            expediente_id: expedienteId,
                            origen_sharepoint: rf.relPath,
                            archivo_guardado: '',
                            tipologia: '',
                            fecha_documento: '',
                            detalle: extErr.message
                        });
                        continue;
                    }

                    const integrity = await verifyPhysicalIntegrity(rf.localPath, ext);
                    if (!integrity.ok) {
                        job.errorCount++;
                        job.reportRows.push({
                            estado: 'CORRUPTO',
                            expediente_id: expedienteId,
                            origen_sharepoint: rf.relPath,
                            archivo_guardado: '',
                            tipologia: '',
                            fecha_documento: '',
                            detalle: integrity.reason
                        });
                        continue;
                    }

                    const md5Hex = documentsRouter.helpers.computeFileMd5Hex(rf.localPath);
                    if (md5Hex && expCtx.existingMd5s.has(md5Hex)) {
                        job.duplicateCount++;
                        job.reportRows.push({
                            estado: 'DUPLICADO_MD5',
                            expediente_id: expedienteId,
                            origen_sharepoint: rf.relPath,
                            archivo_guardado: '',
                            tipologia: '',
                            fecha_documento: '',
                            detalle: `MD5 ${md5Hex.slice(0, 10)} ya existe en expediente ${expedienteId}`
                        });
                        continue;
                    }

                    const { text: snippet, documentDate } = await extractDocumentTextAndDate(
                        rf.localPath, ext, rf.relPath, rf.lastModified, fallbackDate
                    );

                    let chosenTypology = forcedTypology && String(forcedTypology).trim() ? String(forcedTypology).trim() : null;
                    if (!chosenTypology) {
                        const det = classifyByDeterministicRules(expCtx.typList, rf.relPath);
                        chosenTypology = det.typology;
                        if (!det.confident && useAiForUnknown && expCtx.typList.length > 1) {
                            const aiTyp = await classifyWithGemini(expCtx.typList, rf.name, snippet);
                            if (aiTyp) chosenTypology = aiTyp;
                        }
                    }
                    if (!chosenTypology) chosenTypology = 'Documento_General';

                    await documentsRouter.helpers.withExpedienteLock(expedienteId, async () => {
                        const targetDirs = await documentsRouter.helpers.resolveTargetDirsForExpediente(expedienteId, chosenTypology);
                        const plannedName = await documentsRouter.helpers.allocateUniqueFilename({
                            expedienteId,
                            expDir: targetDirs.expDir,
                            typName: chosenTypology,
                            customName: null,
                            ext,
                            typologyOrderMap: expCtx.orderMap
                        });
                        const copied = documentsRouter.helpers.copyExclusiveFile(targetDirs.expDir, plannedName, rf.localPath);

                        if (targetDirs.backupExpDir) {
                            try { fs.copyFileSync(copied.outputPath, path.join(targetDirs.backupExpDir, copied.filename)); } catch (_) {}
                        }

                        await pool.query(
                            `INSERT INTO documents (
                                organization_id, trd_series_id, trd_subseries_id, expediente_id,
                                filename, path, storage_path, typology_name, document_date, origen,
                                user_id, status, page_count, file_ext, mime_type, file_size, file_md5, onbase_verified
                            ) VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,'ELECTRONICO',$9,'Pendiente',$10,$11,$12,$13,$14,0)`,
                            [
                                targetDirs.trdInfo?.dependency_id || null,
                                targetDirs.trdInfo?.series_id || null,
                                targetDirs.trdInfo?.id || null,
                                expedienteId,
                                copied.filename,
                                copied.outputPath,
                                chosenTypology,
                                documentDate,
                                effectiveUserId,
                                integrity.pageCount,
                                ext,
                                getMimeTypeForFilename(copied.filename),
                                integrity.fileSize,
                                md5Hex
                            ]
                        );
                        if (md5Hex) expCtx.existingMd5s.add(md5Hex);

                        job.uploadedCount++;
                        job.reportRows.push({
                            estado: 'CARGADO',
                            expediente_id: expedienteId,
                            origen_sharepoint: rf.relPath,
                            archivo_guardado: copied.filename,
                            tipologia: chosenTypology,
                            fecha_documento: documentDate.slice(0, 10),
                            detalle: `${integrity.pageCount} folios · ${Math.round(integrity.fileSize / 1024)} KB`
                        });
                    });
                }

                try { fs.rmSync(groupTmpDir, { recursive: true, force: true }); } catch (_) {}
                addJobLog(job, `Expediente #${expedienteId} procesado. Acumulado cargados: ${job.uploadedCount}, duplicados: ${job.duplicateCount}`);
            }

            job.status = job.cancelled ? 'cancelled' : 'completed';
            job.currentItem = job.cancelled ? 'Importación cancelada por el usuario.' : 'Importación completada exitosamente.';
            job.finishedAt = new Date().toISOString();
            addJobLog(job, `Finalizado (${job.status}): ${job.uploadedCount} cargados, ${job.duplicateCount} duplicados, ${job.junkCount} basura, ${job.errorCount} errores.`);
        } catch (jobErr) {
            job.status = 'error';
            job.error = jobErr.message;
            job.finishedAt = new Date().toISOString();
            addJobLog(job, `ERROR CRÍTICO: ${jobErr.message}`);
        } finally {
            try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (_) {}
        }
    })();
};

exports.cancelJob = (req, res) => {
    const { jobId } = req.params;
    const job = importJobs.get(jobId);
    if (!job) return res.status(404).json({ error: 'Trabajo no encontrado.' });
    job.cancelled = true;
    addJobLog(job, 'Cancelación solicitada por el usuario.');
    res.json({ success: true, message: 'Cancelando importación...' });
};

exports.downloadReport = (req, res) => {
    const { jobId } = req.params;
    const job = importJobs.get(jobId);
    if (!job) return res.status(404).json({ error: 'Trabajo no encontrado.' });

    const wb = xlsx.utils.book_new();
    const resumen = [
        ['REPORTE DE ABSORCIÓN DESDE SHAREPOINT — SENA'],
        ['Job ID', job.id],
        ['Estado', job.status],
        ['Inicio', job.startedAt],
        ['Fin', job.finishedAt || 'En curso'],
        ['Total Cargados', job.uploadedCount],
        ['Duplicados MD5 Omitidos', job.duplicateCount],
        ['Basura / Plantillas Omitidas', job.junkCount],
        ['Errores / Corruptos', job.errorCount]
    ];
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(resumen), 'Resumen');

    const cargados = job.reportRows.filter(r => r.estado === 'CARGADO');
    const omitidos = job.reportRows.filter(r => r.estado === 'DUPLICADO_MD5' || r.estado === 'OMITIDO_BASURA');
    const errores = job.reportRows.filter(r => !['CARGADO', 'DUPLICADO_MD5', 'OMITIDO_BASURA'].includes(r.estado));

    xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(cargados.length ? cargados : [{ info: 'Sin registros' }]), 'Cargados');
    xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(omitidos.length ? omitidos : [{ info: 'Sin registros' }]), 'Omitidos');
    xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(errores.length ? errores : [{ info: 'Sin registros' }]), 'Errores');

    const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Reporte_SharePoint_${jobId}.xlsx"`);
    res.send(buf);
};
