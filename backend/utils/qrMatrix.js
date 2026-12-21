// ============================================================================
// Generador QR ISO/IEC 18004 (Byte Mode, ECC Level L, Versiones 1 a 5)
// Cero dependencias externas — 100% compatible con pdf-lib e intranet offline
// ============================================================================
const crypto = require('crypto');

const VERSION_SPECS_L = [
    null,
    { version: 1, size: 21, dataBytes: 19,  ecBytes: 7,  align: [] },
    { version: 2, size: 25, dataBytes: 34,  ecBytes: 10, align: [6, 18] },
    { version: 3, size: 29, dataBytes: 55,  ecBytes: 15, align: [6, 22] },
    { version: 4, size: 33, dataBytes: 80,  ecBytes: 20, align: [6, 26] },
    { version: 5, size: 37, dataBytes: 108, ecBytes: 26, align: [6, 30] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const root = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], root);
        }
        poly = next;
    }
    return poly;
}

function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
        const factor = data[i] ^ rem[0];
        for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1];
        rem[ecLen - 1] = 0;
        if (factor !== 0) {
            for (let j = 0; j < ecLen; j++) {
                rem[j] ^= gfMul(gen[j + 1], factor);
            }
        }
    }
    return rem;
}

function getFormatBits(eccBits, mask) {
    const data = (eccBits << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
        if ((rem >> i) & 1) rem ^= (0x537 << (i - 10));
    }
    return ((data << 10) | rem) ^ 0x5412;
}

function generateQrMatrix(text) {
    const rawBytes = Buffer.from(String(text || 'SENA-SGD').slice(0, 104), 'utf8');
    let spec = VERSION_SPECS_L[5];
    for (let v = 1; v <= 5; v++) {
        if (rawBytes.length + 2 <= VERSION_SPECS_L[v].dataBytes) {
            spec = VERSION_SPECS_L[v];
            break;
        }
    }

    const bits = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(rawBytes.length, 8);
    for (let i = 0; i < rawBytes.length; i++) pushBits(rawBytes[i], 8);

    const maxDataBits = spec.dataBytes * 8;
    const term = Math.min(4, maxDataBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCodewords = new Uint8Array(spec.dataBytes);
    for (let i = 0; i < bits.length / 8; i++) {
        let b = 0;
        for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
        dataCodewords[i] = b;
    }
    let padIdx = 0;
    for (let i = bits.length / 8; i < spec.dataBytes; i++) {
        dataCodewords[i] = (padIdx++ % 2 === 0) ? 0xEC : 0x11;
    }

    const ecCodewords = rsEncode(dataCodewords, spec.ecBytes);
    const allBits = [];
    for (const cw of dataCodewords) for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
    for (const cw of ecCodewords) for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);

    const N = spec.size;
    const modules = Array.from({ length: N }, () => new Uint8Array(N));
    const isFunc = Array.from({ length: N }, () => new Uint8Array(N));

    const setFunc = (r, c, val) => {
        if (r < 0 || r >= N || c < 0 || c >= N) return;
        modules[r][c] = val ? 1 : 0;
        isFunc[r][c] = 1;
    };

    const drawFinder = (topR, leftC) => {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = topR + dr, c = leftC + dc;
                if (r < 0 || r >= N || c < 0 || c >= N) continue;
                const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                setFunc(r, c, inOuter && (onBorder || inCore));
            }
        }
    };

    drawFinder(0, 0);
    drawFinder(0, N - 7);
    drawFinder(N - 7, 0);

    // Timing patterns
    for (let i = 8; i < N - 8; i++) {
        setFunc(6, i, i % 2 === 0);
        setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    if (spec.align.length > 0) {
        for (const ar of spec.align) {
            for (const ac of spec.align) {
                if ((ar === 6 && ac === 6) || (ar === 6 && ac === N - 7) || (ar === N - 7 && ac === 6)) continue;
                for (let dr = -2; dr <= 2; dr++) {
                    for (let dc = -2; dc <= 2; dc++) {
                        const dist = Math.max(Math.abs(dr), Math.abs(dc));
                        setFunc(ar + dr, ac + dc, dist !== 1);
                    }
                }
            }
        }
    }

    // Reserve format areas + dark module
    for (let i = 0; i < 9; i++) {
        if (i !== 6) {
            if (!isFunc[8][i]) setFunc(8, i, 0);
            if (!isFunc[i][8]) setFunc(i, 8, 0);
        }
    }
    for (let i = 0; i < 8; i++) {
        if (!isFunc[8][N - 1 - i]) setFunc(8, N - 1 - i, 0);
        if (!isFunc[N - 1 - i][8]) setFunc(N - 1 - i, 8, 0);
    }
    setFunc(N - 8, 8, 1); // Dark module

    // Place data bits in zig-zag
    let bitIdx = 0;
    let upward = true;
    for (let right = N - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let vert = 0; vert < N; vert++) {
            const r = upward ? (N - 1 - vert) : vert;
            for (let j = 0; j < 2; j++) {
                const c = right - j;
                if (!isFunc[r][c]) {
                    const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
                    // Mask 0: (r + c) % 2 === 0
                    modules[r][c] = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
                }
            }
        }
        upward = !upward;
    }

    // Write format info for ECC Level L (0b01), Mask 0
    const fmt = getFormatBits(0b01, 0);
    const fmtBit = (i) => (fmt >> i) & 1;

    const tlCols = [0, 1, 2, 3, 4, 5, 7, 8];
    for (let i = 0; i < 8; i++) modules[8][tlCols[i]] = fmtBit(14 - i);
    const tlRows = [7, 5, 4, 3, 2, 1, 0];
    for (let i = 0; i < 7; i++) modules[tlRows[i]][8] = fmtBit(6 - i);

    for (let i = 0; i < 7; i++) modules[N - 1 - i][8] = fmtBit(14 - i);
    for (let i = 0; i < 8; i++) modules[8][N - 8 + i] = fmtBit(7 - i);

    return modules;
}

function buildIntegritySeal({ formatCode, responsable, supervisor, totalRecords, dateStr }) {
    const cleanDate = dateStr || new Date().toISOString().slice(0, 10);
    const cleanResp = String(responsable || 'CONSOLIDADO').trim().toUpperCase().slice(0, 26);
    const rawDigestInput = `${formatCode}|${cleanResp}|${supervisor || ''}|${totalRecords}|${cleanDate}|SENA-CIMI-SGD`;
    const hex = crypto.createHash('sha256').update(rawDigestInput).digest('hex').toUpperCase();
    const shortHash = `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
    const qrPayload = `SENA-CIMI|${formatCode}|REG:${totalRecords}|${cleanDate}|SHA256:${shortHash}|${cleanResp}`;
    return {
        shortHash,
        qrPayload,
        matrix: generateQrMatrix(qrPayload),
        cleanDate,
        cleanResp
    };
}

function drawPdfVerificationFooter(page, { BX, BW, bottomY, fontReg, fontBold, rgb, seal, formatLabel, totalLabel }) {
    // Draw compact verification bar just below the outer black table frame
    const qrSize = 22;
    const stripTop = bottomY - 3;
    if (stripTop - qrSize < 3) return; // safety guard if page has tight bottom

    const matrix = seal.matrix;
    const N = matrix.length;
    const cell = qrSize / N;
    const qrX = BX;
    const qrBottom = stripTop - qrSize;

    const navy = rgb(0.047, 0.129, 0.275);
    const slate = rgb(0.28, 0.33, 0.41);

    for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
            if (matrix[r][c]) {
                page.drawRectangle({
                    x: qrX + c * cell,
                    y: qrBottom + (N - 1 - r) * cell,
                    width: cell + 0.06,
                    height: cell + 0.06,
                    color: navy
                });
            }
        }
    }

    const tx = qrX + qrSize + 6;
    page.drawText(`SELLO DIGITAL DE INTEGRIDAD ARCHIVISTICA SENA-SGD  |  ${formatLabel}  |  CODIGO SHA-256: ${seal.shortHash}`, {
        x: tx,
        y: stripTop - 8.5,
        size: 6.2,
        font: fontBold,
        color: navy
    });
    page.drawText(`Emitido: ${seal.cleanDate}  ·  Responsable: ${seal.cleanResp}  ·  ${totalLabel}  ·  Verificable escaneando el codigo QR`, {
        x: tx,
        y: stripTop - 17.5,
        size: 5.8,
        font: fontReg,
        color: slate
    });
}

module.exports = {
    generateQrMatrix,
    buildIntegritySeal,
    drawPdfVerificationFooter
};
