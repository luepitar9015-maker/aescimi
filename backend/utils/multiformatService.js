const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { PDFDocument } = require('pdf-lib');
const sharp = require('sharp');
const xlsx = require('xlsx');
const mammoth = require('mammoth');
const JSZip = require('jszip');
const { simpleParser } = require('mailparser');
const MsgReaderModule = require('@kenjiuno/msgreader');
const mime = require('mime-types');

const MsgReader = MsgReaderModule?.default || MsgReaderModule;

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB

const BLOCKED_EXTENSIONS = new Set([
    '.exe', '.bat', '.cmd', '.com', '.scr', '.msi', '.ps1', '.vbs',
    '.js', '.mjs', '.cjs', '.php', '.sh', '.dll', '.jar', '.reg',
    '.hta', '.pif', '.cpl', '.wsf', '.apk'
]);

const EXT_GROUPS = {
    pdf: new Set(['.pdf']),
    image: new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff']),
    word: new Set(['.docx', '.doc', '.odt', '.rtf']),
    excel: new Set(['.xlsx', '.xls', '.xlsm', '.xlsb', '.ods', '.csv', '.tsv']),
    ppt: new Set(['.pptx', '.ppt', '.odp']),
    email: new Set(['.eml', '.msg']),
    text: new Set(['.txt', '.xml', '.json', '.html', '.htm', '.md', '.log', '.yaml', '.yml', '.ini']),
    archive: new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz']),
    video: new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv']),
    audio: new Set(['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'])
};

const CUSTOM_MIME_MAP = {
    '.msg': 'application/vnd.ms-outlook',
    '.eml': 'message/rfc822',
    '.rar': 'application/vnd.rar',
    '.7z': 'application/x-7z-compressed',
    '.xlsm': 'application/vnd.ms-excel.sheet.macroEnabled.12',
    '.xlsb': 'application/vnd.ms-excel.sheet.binary.macroEnabled.12',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

function getExt(filename = '') {
    const ext = path.extname(String(filename || '')).toLowerCase().trim();
    return ext || '';
}

function isExtensionBlocked(filename = '') {
    const ext = getExt(filename);
    return BLOCKED_EXTENSIONS.has(ext);
}

function assertSafeExtension(filename = '') {
    const ext = getExt(filename);
    if (!ext) {
        throw new Error(`El archivo "${filename}" no tiene extensión identificable.`);
    }
    if (BLOCKED_EXTENSIONS.has(ext)) {
        throw new Error(`Por seguridad, el formato ejecutable "${ext}" no está permitido.`);
    }
    return ext;
}

function classifyExt(filenameOrExt = '') {
    const s = String(filenameOrExt || '').toLowerCase().trim();
    const ext = s.startsWith('.') && !s.slice(1).includes('.') ? s : getExt(s);
    for (const [group, set] of Object.entries(EXT_GROUPS)) {
        if (set.has(ext)) return group;
    }
    return 'other';
}

function canConvertToPdf(filenameOrExt = '') {
    const kind = classifyExt(filenameOrExt);
    return ['pdf', 'image', 'word', 'excel', 'ppt', 'email', 'text'].includes(kind);
}

function getMimeTypeForFilename(filename = '') {
    const ext = getExt(filename);
    if (CUSTOM_MIME_MAP[ext]) return CUSTOM_MIME_MAP[ext];
    return mime.lookup(ext) || 'application/octet-stream';
}

function stripKnownExtension(rawName = '') {
    const str = String(rawName || '').trim();
    if (!str) return '';
    return str.replace(/\.[a-zA-Z0-9]{1,8}$/, '').trim() || str;
}

function escapeHtml(str = '') {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function decodeXmlEntities(str = '') {
    return String(str || '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractReadableTextFromBinaryDocOrRtf(buf, ext) {
    if (ext === '.rtf') {
        const raw = buf.toString('latin1');
        const cleaned = raw
            .replace(/\\par[d]?/g, '\n')
            .replace(/\\line/g, '\n')
            .replace(/\\tab/g, '\t')
            .replace(/\\'([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
            .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)[\s\S]*?\}/g, '')
            .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
            .replace(/[{}]/g, '')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
        return cleaned;
    }
    // Legacy binary .doc / .ppt best-effort readable chunks (UTF-16LE + Latin1 runs)
    const chunks = [];
    const latin = buf.toString('latin1').match(/[\x20-\x7E\xC0-\xFF\r\n\t]{12,}/g) || [];
    for (const c of latin) {
        const t = c.trim();
        if (t && !/^(Root Entry|WordDocument|Microsoft|Normal\.dotm|SummaryInformation|_PID_)/i.test(t)) {
            chunks.push(t);
        }
    }
    return chunks.slice(0, 600).join('\n');
}

async function parseOdtHtml(buf) {
    const zip = await JSZip.loadAsync(buf);
    const contentFile = zip.file('content.xml');
    if (!contentFile) return '<p>Documento ODT sin contenido legible.</p>';
    const xml = await contentFile.async('string');
    const paras = [];
    const re = /<text:(?:h|p)[^>]*>([\s\S]*?)<\/text:(?:h|p)>/g;
    let m;
    while ((m = re.exec(xml)) !== null) {
        const txt = decodeXmlEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        if (txt) paras.push(`<p>${escapeHtml(txt)}</p>`);
    }
    return paras.join('\n') || '<p>(Documento vacío)</p>';
}

async function parsePptxSlides(buf) {
    const zip = await JSZip.loadAsync(buf);
    const slideFiles = Object.keys(zip.files)
        .filter(k => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
        .sort((a, b) => {
            const na = parseInt((a.match(/slide(\d+)\.xml/i) || [])[1] || '0', 10);
            const nb = parseInt((b.match(/slide(\d+)\.xml/i) || [])[1] || '0', 10);
            return na - nb;
        });

    const slides = [];
    for (let i = 0; i < slideFiles.length; i++) {
        const sPath = slideFiles[i];
        const xml = await zip.file(sPath).async('string');

        // Extract paragraphs (<a:p> ... <a:t>...</a:t> ... </a:p>)
        const paragraphs = [];
        const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
        let pm;
        while ((pm = pRegex.exec(xml)) !== null) {
            const inner = pm[1];
            const tMatches = [];
            const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
            let tm;
            while ((tm = tRegex.exec(inner)) !== null) {
                tMatches.push(decodeXmlEntities(tm[1]));
            }
            const joined = tMatches.join('').replace(/\s+/g, ' ').trim();
            if (joined) paragraphs.push(joined);
        }

        // Extract up to 4 embedded images referenced by slideN.xml.rels
        const images = [];
        const slideBase = path.basename(sPath);
        const relPath = `ppt/slides/_rels/${slideBase}.rels`;
        if (zip.file(relPath)) {
            try {
                const relXml = await zip.file(relPath).async('string');
                const relRegex = /Target="([^"]+)"/g;
                let rm;
                while ((rm = relRegex.exec(relXml)) !== null && images.length < 4) {
                    const target = rm[1];
                    if (!/\.(png|jpe?g|gif|webp)$/i.test(target)) continue;
                    const resolvedMedia = path.posix.normalize(path.posix.join('ppt/slides', target));
                    const mediaEntry = zip.file(resolvedMedia);
                    if (mediaEntry) {
                        const imgBuf = await mediaEntry.async('nodebuffer');
                        if (imgBuf.length <= 2.5 * 1024 * 1024) {
                            const mType = getMimeTypeForFilename(resolvedMedia);
                            images.push(`data:${mType};base64,${imgBuf.toString('base64')}`);
                        }
                    }
                }
            } catch (_) {}
        }

        slides.push({
            number: i + 1,
            title: paragraphs[0] || `Diapositiva ${i + 1}`,
            bullets: paragraphs.slice(1),
            images
        });
    }
    return slides;
}

async function buildRichPreview(filePath, originalName = '') {
    const effectiveName = originalName || path.basename(filePath);
    const ext = getExt(effectiveName) || getExt(filePath);
    const kind = classifyExt(ext);
    const stat = fs.statSync(filePath);

    if (kind === 'excel') {
        const wb = xlsx.readFile(filePath, { cellDates: true });
        const sheets = wb.SheetNames.map((sheetName) => {
            const ws = wb.Sheets[sheetName];
            const aoa = xlsx.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }) || [];
            const nonEmpty = aoa.filter(row => Array.isArray(row) && row.some(cell => String(cell ?? '').trim() !== ''));
            const maxCols = Math.min(
                45,
                nonEmpty.reduce((m, r) => Math.max(m, Array.isArray(r) ? r.length : 0), 0)
            );
            const slicedRows = nonEmpty.slice(0, 500).map(r => {
                const arr = [];
                for (let c = 0; c < maxCols; c++) {
                    arr.push(r[c] !== undefined && r[c] !== null ? String(r[c]) : '');
                }
                return arr;
            });
            return {
                name: sheetName,
                totalRows: nonEmpty.length,
                totalCols: maxCols,
                truncatedRows: nonEmpty.length > 500,
                rows: slicedRows
            };
        });
        return {
            kind: 'spreadsheet',
            fileName: effectiveName,
            ext,
            fileSize: stat.size,
            totalSheets: sheets.length,
            sheets
        };
    }

    if (kind === 'word') {
        let html = '';
        if (ext === '.docx') {
            const result = await mammoth.convertToHtml({ path: filePath });
            html = result.value || '<p>(Documento Word sin texto visible)</p>';
        } else if (ext === '.odt') {
            const buf = await fs.promises.readFile(filePath);
            html = await parseOdtHtml(buf);
        } else {
            const buf = await fs.promises.readFile(filePath);
            const txt = extractReadableTextFromBinaryDocOrRtf(buf, ext);
            html = txt
                ? txt.split(/\r?\n/).filter(Boolean).map(p => `<p>${escapeHtml(p)}</p>`).join('\n')
                : '<p>Vista previa textual limitada para formato clásico (.doc). Use el botón Descargar para abrirlo en Microsoft Word.</p>';
        }
        return {
            kind: 'html_doc',
            fileName: effectiveName,
            ext,
            fileSize: stat.size,
            html
        };
    }

    if (kind === 'ppt') {
        const buf = await fs.promises.readFile(filePath);
        let slides = [];
        if (ext === '.pptx') {
            slides = await parsePptxSlides(buf);
        } else {
            const txt = extractReadableTextFromBinaryDocOrRtf(buf, ext);
            const lines = txt.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
            for (let i = 0; i < lines.length; i += 8) {
                const chunk = lines.slice(i, i + 8);
                slides.push({
                    number: slides.length + 1,
                    title: chunk[0] || `Diapositiva ${slides.length + 1}`,
                    bullets: chunk.slice(1),
                    images: []
                });
            }
        }
        return {
            kind: 'slides',
            fileName: effectiveName,
            ext,
            fileSize: stat.size,
            slideCount: slides.length,
            slides
        };
    }

    if (kind === 'email') {
        const buf = await fs.promises.readFile(filePath);
        if (ext === '.eml') {
            const parsed = await simpleParser(buf);
            return {
                kind: 'email',
                fileName: effectiveName,
                ext,
                fileSize: stat.size,
                from: parsed.from?.text || '',
                to: parsed.to?.text || '',
                cc: parsed.cc?.text || '',
                subject: parsed.subject || '(Sin asunto)',
                date: parsed.date ? parsed.date.toISOString() : '',
                htmlBody: parsed.html ? String(parsed.html) : '',
                textBody: parsed.text || '',
                attachments: (parsed.attachments || []).map(a => ({
                    filename: a.filename || 'adjunto',
                    size: a.size || 0,
                    contentType: a.contentType || ''
                }))
            };
        } else {
            const reader = new MsgReader(buf);
            const info = reader.getFileData() || {};
            const recipients = Array.isArray(info.recipients)
                ? info.recipients.map(r => r.email ? `${r.name || ''} <${r.email}>`.trim() : (r.name || '')).filter(Boolean).join(', ')
                : '';
            return {
                kind: 'email',
                fileName: effectiveName,
                ext,
                fileSize: stat.size,
                from: info.senderEmail ? `${info.senderName || ''} <${info.senderEmail}>`.trim() : (info.senderName || ''),
                to: recipients,
                cc: '',
                subject: info.subject || '(Sin asunto)',
                date: info.messageDeliveryTime || info.clientSubmitTime || '',
                htmlBody: '',
                textBody: info.body || '',
                attachments: (info.attachments || []).map(a => ({
                    filename: a.fileName || a.name || 'adjunto',
                    size: a.contentLength || 0
                }))
            };
        }
    }

    if (kind === 'archive') {
        const entries = [];
        let totalFiles = 0;
        let totalUncompressed = 0;
        if (ext === '.zip') {
            const buf = await fs.promises.readFile(filePath);
            const zip = await JSZip.loadAsync(buf);
            for (const [entryName, zObj] of Object.entries(zip.files)) {
                if (zObj.dir) continue;
                totalFiles++;
                const sz = zObj._data && typeof zObj._data.uncompressedSize === 'number' ? zObj._data.uncompressedSize : 0;
                totalUncompressed += sz;
                if (entries.length < 300) {
                    entries.push({
                        name: entryName,
                        size: sz,
                        date: zObj.date ? zObj.date.toISOString().slice(0, 16).replace('T', ' ') : ''
                    });
                }
            }
        } else if (ext === '.tar' || ext === '.gz' || ext === '.tgz') {
            try {
                const out = execFileSync('tar', ['-tvf', filePath], { encoding: 'utf8', timeout: 8000, maxBuffer: 4 * 1024 * 1024 });
                const lines = out.split(/\r?\n/).filter(Boolean);
                totalFiles = lines.length;
                for (const ln of lines.slice(0, 300)) {
                    entries.push({ name: ln, size: 0, date: '' });
                }
            } catch (_) {}
        }
        return {
            kind: 'archive',
            fileName: effectiveName,
            ext,
            fileSize: stat.size,
            totalFiles,
            totalUncompressed,
            entries
        };
    }

    if (kind === 'text') {
        const fd = fs.openSync(filePath, 'r');
        const cap = Math.min(stat.size, 400 * 1024);
        const buf = Buffer.alloc(cap);
        fs.readSync(fd, buf, 0, cap, 0);
        fs.closeSync(fd);
        let content = buf.toString('utf8');
        if (ext === '.json') {
            try { content = JSON.stringify(JSON.parse(content), null, 2); } catch (_) {}
        }
        return {
            kind: 'text',
            fileName: effectiveName,
            ext,
            fileSize: stat.size,
            truncated: stat.size > cap,
            content
        };
    }

    if (kind === 'video' || kind === 'audio') {
        return {
            kind,
            fileName: effectiveName,
            ext,
            fileSize: stat.size,
            mimeType: getMimeTypeForFilename(effectiveName)
        };
    }

    return {
        kind: 'other',
        fileName: effectiveName,
        ext,
        fileSize: stat.size,
        mimeType: getMimeTypeForFilename(effectiveName)
    };
}

async function renderHtmlToPdfBuffer(htmlContent, { landscape = false } = {}) {
    const puppeteer = require('puppeteer');
    const browser = await puppeteer.launch({
        headless: 'new',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
    });
    try {
        const page = await browser.newPage();
        await page.setContent(htmlContent, { waitUntil: 'load', timeout: 25000 });
        const pdfBytes = await page.pdf({
            format: 'Letter',
            landscape,
            printBackground: true,
            margin: { top: '14mm', right: '14mm', bottom: '14mm', left: '14mm' }
        });
        return Buffer.from(pdfBytes);
    } finally {
        await browser.close().catch(() => {});
    }
}

async function convertImageToPdfBuffer(filePath, ext) {
    const pdfDoc = await PDFDocument.create();
    if (ext === '.tif' || ext === '.tiff') {
        const metadata = await sharp(filePath, { limitInputPixels: false }).metadata();
        const pages = metadata.pages || 1;
        for (let i = 0; i < pages; i++) {
            const pageBuffer = await sharp(filePath, { page: i, limitInputPixels: false })
                .flatten({ background: '#ffffff' })
                .rotate()
                .jpeg({ quality: 90 })
                .toBuffer();
            const image = await pdfDoc.embedJpg(pageBuffer);
            const pdfPage = pdfDoc.addPage([image.width, image.height]);
            pdfPage.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
        }
    } else {
        const normalizedJpg = await sharp(filePath, { limitInputPixels: false })
            .flatten({ background: '#ffffff' })
            .rotate()
            .jpeg({ quality: 92 })
            .toBuffer();
        const image = await pdfDoc.embedJpg(normalizedJpg);
        const page = pdfDoc.addPage([image.width, image.height]);
        page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    }
    const saved = await pdfDoc.save();
    return { buffer: Buffer.from(saved), pageCount: pdfDoc.getPageCount() };
}

async function convertFileToPdfBuffer(filePath, originalName = '') {
    const effectiveName = originalName || path.basename(filePath);
    const ext = getExt(effectiveName) || getExt(filePath);
    const kind = classifyExt(ext);

    if (kind === 'pdf') {
        const raw = await fs.promises.readFile(filePath);
        const pdfDoc = await PDFDocument.load(raw, { ignoreEncryption: true });
        const saved = await pdfDoc.save();
        return { buffer: Buffer.from(saved), pageCount: pdfDoc.getPageCount() };
    }

    if (kind === 'image') {
        return convertImageToPdfBuffer(filePath, ext);
    }

    // Try LibreOffice headless first if installed on host
    try {
        const sofficeBin = execFileSync('sh', ['-c', 'command -v soffice || command -v libreoffice'], { encoding: 'utf8' }).trim();
        if (sofficeBin && ['word', 'excel', 'ppt'].includes(kind)) {
            const tmpOutDir = fs.mkdtempSync(path.join('/tmp', 'lo_pdf_'));
            try {
                execFileSync(sofficeBin, ['--headless', '--convert-to', 'pdf', '--outdir', tmpOutDir, filePath], { timeout: 45000 });
                const generated = fs.readdirSync(tmpOutDir).find(f => f.toLowerCase().endsWith('.pdf'));
                if (generated) {
                    const pdfBuf = fs.readFileSync(path.join(tmpOutDir, generated));
                    const doc = await PDFDocument.load(pdfBuf, { ignoreEncryption: true });
                    return { buffer: pdfBuf, pageCount: doc.getPageCount() };
                }
            } finally {
                fs.rmSync(tmpOutDir, { recursive: true, force: true });
            }
        }
    } catch (_) {}

    const preview = await buildRichPreview(filePath, effectiveName);
    let bodyHtml = '';
    let landscape = false;

    if (preview.kind === 'html_doc') {
        bodyHtml = `<div class="doc-wrap">${preview.html}</div>`;
    } else if (preview.kind === 'spreadsheet') {
        landscape = true;
        bodyHtml = preview.sheets.map(sh => {
            const rowsHtml = sh.rows.map((r, rIdx) => {
                const tag = rIdx === 0 ? 'th' : 'td';
                return `<tr>${r.map(c => `<${tag}>${escapeHtml(c)}</${tag}>`).join('')}</tr>`;
            }).join('');
            return `<section class="sheet-sec"><h2>📗 Hoja: ${escapeHtml(sh.name)} (${sh.totalRows} filas)</h2><table>${rowsHtml}</table></section>`;
        }).join('<div style="page-break-after: always;"></div>');
    } else if (preview.kind === 'slides') {
        landscape = true;
        bodyHtml = preview.slides.map(sl => `
            <section class="slide-page">
                <div class="slide-num">Diapositiva ${sl.number} de ${preview.slideCount}</div>
                <h1>${escapeHtml(sl.title)}</h1>
                <ul>${sl.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
                ${sl.images.length ? `<div class="slide-imgs">${sl.images.map(src => `<img src="${src}" />`).join('')}</div>` : ''}
            </section>
        `).join('');
    } else if (preview.kind === 'email') {
        bodyHtml = `
            <div class="mail-hdr">
                <h2>${escapeHtml(preview.subject)}</h2>
                <p><strong>De:</strong> ${escapeHtml(preview.from)}</p>
                <p><strong>Para:</strong> ${escapeHtml(preview.to)}</p>
                ${preview.cc ? `<p><strong>CC:</strong> ${escapeHtml(preview.cc)}</p>` : ''}
                ${preview.date ? `<p><strong>Fecha:</strong> ${escapeHtml(preview.date)}</p>` : ''}
            </div>
            <div class="doc-wrap">${preview.htmlBody || `<pre>${escapeHtml(preview.textBody)}</pre>`}</div>
        `;
    } else if (preview.kind === 'text') {
        bodyHtml = `<pre>${escapeHtml(preview.content)}</pre>`;
    } else {
        throw new Error(`El formato "${ext}" debe guardarse en su formato nativo original (no admite conversión directa a PDF).`);
    }

    const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #1e293b; line-height: 1.45; margin: 0; }
        h1, h2, h3 { color: #00324D; margin-top: 0.6em; margin-bottom: 0.4em; }
        table { border-collapse: collapse; width: 100%; font-size: 8.5pt; margin-bottom: 12px; }
        th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; word-break: break-word; }
        th { background: #f1f5f9; font-weight: bold; }
        img { max-width: 100%; height: auto; }
        pre { white-space: pre-wrap; word-wrap: break-word; font-size: 9.5pt; background: #f8fafc; padding: 10px; border: 1px solid #e2e8f0; }
        .slide-page { border: 2px solid #00324D; border-radius: 10px; padding: 24px; min-height: 155mm; box-sizing: border-box; page-break-after: always; }
        .slide-num { font-size: 9pt; color: #64748b; font-weight: bold; margin-bottom: 8px; }
        .slide-imgs { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 14px; }
        .slide-imgs img { max-height: 95mm; border-radius: 6px; }
        .mail-hdr { background: #f8fafc; border: 1px solid #cbd5e1; padding: 12px; border-radius: 8px; margin-bottom: 14px; font-size: 10pt; }
        .mail-hdr p { margin: 3px 0; }
    </style></head><body>${bodyHtml}</body></html>`;

    const pdfBuf = await renderHtmlToPdfBuffer(fullHtml, { landscape });
    const loaded = await PDFDocument.load(pdfBuf, { ignoreEncryption: true });
    return { buffer: pdfBuf, pageCount: loaded.getPageCount() };
}

async function countNativeUnits(filePath, originalName = '') {
    const ext = getExt(originalName) || getExt(filePath);
    const kind = classifyExt(ext);
    try {
        if (kind === 'pdf') {
            const buf = await fs.promises.readFile(filePath);
            const m = buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g);
            if (m && m.length > 0) return m.length;
            const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
            return Math.max(1, doc.getPageCount());
        }
        if (kind === 'excel') {
            const wb = xlsx.readFile(filePath, { bookSheets: true });
            return Math.max(1, (wb.SheetNames || []).length);
        }
        if (kind === 'ppt' && ext === '.pptx') {
            const buf = await fs.promises.readFile(filePath);
            const zip = await JSZip.loadAsync(buf);
            const slides = Object.keys(zip.files).filter(k => /^ppt\/slides\/slide\d+\.xml$/i.test(k));
            return Math.max(1, slides.length);
        }
    } catch (_) {}
    return 1;
}

module.exports = {
    MAX_UPLOAD_BYTES,
    BLOCKED_EXTENSIONS,
    getExt,
    isExtensionBlocked,
    assertSafeExtension,
    classifyExt,
    canConvertToPdf,
    getMimeTypeForFilename,
    stripKnownExtension,
    buildRichPreview,
    convertFileToPdfBuffer,
    countNativeUnits
};
