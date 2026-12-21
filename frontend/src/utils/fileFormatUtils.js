export const MAX_UPLOAD_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

export const UNIVERSAL_FILE_ACCEPT = [
    '.pdf',
    '.doc', '.docx', '.odt', '.rtf',
    '.xls', '.xlsx', '.xlsm', '.xlsb', '.ods', '.csv', '.tsv',
    '.ppt', '.pptx', '.odp',
    '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff',
    '.eml', '.msg',
    '.txt', '.xml', '.json', '.html', '.htm', '.md', '.log',
    '.zip', '.rar', '.7z', '.tar', '.gz',
    '.mp4', '.webm', '.mov', '.mp3', '.wav', '.m4a', '.ogg'
].join(',');

export const BLOCKED_UPLOAD_EXTENSIONS = new Set([
    'exe', 'bat', 'cmd', 'com', 'scr', 'msi', 'ps1', 'vbs',
    'js', 'mjs', 'cjs', 'php', 'sh', 'dll', 'jar', 'reg', 'hta', 'pif', 'cpl', 'apk'
]);

export function getFileExt(name = '') {
    const str = String(name || '').trim();
    const idx = str.lastIndexOf('.');
    if (idx === -1 || idx === str.length - 1) return '';
    return str.slice(idx).toLowerCase();
}

export function stripAnyExtension(name = '') {
    const str = String(name || '').trim();
    if (!str) return '';
    return str.replace(/\.[a-zA-Z0-9]{1,8}$/, '').trim() || str;
}

export function validateUploadFile(file) {
    if (!file) return { ok: false, reason: 'Archivo vacío' };
    const extNoDot = getFileExt(file.name).replace(/^\./, '');
    if (!extNoDot) {
        return { ok: false, reason: `El archivo "${file.name}" no tiene extensión.` };
    }
    if (BLOCKED_UPLOAD_EXTENSIONS.has(extNoDot)) {
        return { ok: false, reason: `Formato ejecutable bloqueado por seguridad (.${extNoDot}).` };
    }
    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
        return { ok: false, reason: `"${file.name}" supera el límite de 200 MB.` };
    }
    return { ok: true };
}

export function getFormatMeta(filenameOrExt = '') {
    const raw = String(filenameOrExt || '').toLowerCase().trim();
    const ext = raw.startsWith('.') && !raw.slice(1).includes('.') ? raw : getFileExt(raw);

    if (ext === '.pdf') {
        return {
            kind: 'pdf',
            ext: '.pdf',
            label: 'PDF',
            emoji: '📕',
            badgeClass: 'bg-red-100 text-red-800 border-red-200',
            canConvertToPdf: true,
            autoPdf: true
        };
    }
    if (['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff'].includes(ext)) {
        return {
            kind: 'image',
            ext: ext || '.jpg',
            label: 'IMG → PDF',
            emoji: '🖼️',
            badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
            canConvertToPdf: true,
            autoPdf: true
        };
    }
    if (['.doc', '.docx', '.odt', '.rtf'].includes(ext)) {
        return {
            kind: 'word',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '📘',
            badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
            canConvertToPdf: true,
            autoPdf: false
        };
    }
    if (['.xls', '.xlsx', '.xlsm', '.xlsb', '.ods', '.csv', '.tsv'].includes(ext)) {
        return {
            kind: 'excel',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '📗',
            badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
            canConvertToPdf: true,
            autoPdf: false
        };
    }
    if (['.ppt', '.pptx', '.odp'].includes(ext)) {
        return {
            kind: 'ppt',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '📙',
            badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
            canConvertToPdf: true,
            autoPdf: false
        };
    }
    if (['.eml', '.msg'].includes(ext)) {
        return {
            kind: 'email',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '📧',
            badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
            canConvertToPdf: true,
            autoPdf: false
        };
    }
    if (['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz'].includes(ext)) {
        return {
            kind: 'archive',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '🗜️',
            badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
            canConvertToPdf: false,
            autoPdf: false
        };
    }
    if (['.mp4', '.webm', '.mov', '.m4v', '.ogv'].includes(ext)) {
        return {
            kind: 'video',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '🎬',
            badgeClass: 'bg-pink-100 text-pink-800 border-pink-200',
            canConvertToPdf: false,
            autoPdf: false
        };
    }
    if (['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'].includes(ext)) {
        return {
            kind: 'audio',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '🎵',
            badgeClass: 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200',
            canConvertToPdf: false,
            autoPdf: false
        };
    }
    if (['.txt', '.xml', '.json', '.html', '.htm', '.md', '.log', '.yaml', '.yml'].includes(ext)) {
        return {
            kind: 'text',
            ext,
            label: ext.replace('.', '').toUpperCase(),
            emoji: '📄',
            badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
            canConvertToPdf: true,
            autoPdf: false
        };
    }
    return {
        kind: 'other',
        ext: ext || '.bin',
        label: (ext ? ext.replace('.', '') : 'ARCHIVO').toUpperCase(),
        emoji: '📎',
        badgeClass: 'bg-gray-100 text-gray-800 border-gray-300',
        canConvertToPdf: false,
        autoPdf: false
    };
}

export function formatFileSize(bytes = 0) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
