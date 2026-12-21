// Generador QR ISO/IEC 18004 en SVG puro para vistas previas FUID / Hoja de Control (cero dependencias)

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

const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

function rsEncode(data, ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const root = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], root);
        }
        poly = next;
    }
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
        const factor = data[i] ^ rem[0];
        for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1];
        rem[ecLen - 1] = 0;
        if (factor !== 0) {
            for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(poly[j + 1], factor);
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

export function computeIntegrityCode(input) {
    // FNV-1a dual 64-bit deterministic hex code for instant synchronous UI rendering
    const str = String(input || 'SENA-SGD');
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        h1 ^= c; h1 = Math.imul(h1, 0x01000193);
        h2 ^= (c + i); h2 = Math.imul(h2, 0x85ebca6b);
    }
    const hex = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).toUpperCase();
    return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

export function buildQrSvgDataUri(text, darkColor = '#0C2146') {
    const rawBytes = new TextEncoder().encode(String(text || 'SENA-SGD').slice(0, 104));
    let spec = VERSION_SPECS_L[5];
    for (let v = 1; v <= 5; v++) {
        if (rawBytes.length + 2 <= VERSION_SPECS_L[v].dataBytes) {
            spec = VERSION_SPECS_L[v];
            break;
        }
    }

    const bits = [];
    const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    pushBits(0b0100, 4);
    pushBits(rawBytes.length, 8);
    for (let i = 0; i < rawBytes.length; i++) pushBits(rawBytes[i], 8);
    const maxDataBits = spec.dataBytes * 8;
    pushBits(0, Math.min(4, maxDataBits - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCw = new Uint8Array(spec.dataBytes);
    for (let i = 0; i < bits.length / 8; i++) {
        let b = 0;
        for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
        dataCw[i] = b;
    }
    let p = 0;
    for (let i = bits.length / 8; i < spec.dataBytes; i++) dataCw[i] = (p++ % 2 === 0) ? 0xEC : 0x11;

    const ecCw = rsEncode(dataCw, spec.ecBytes);
    const allBits = [];
    for (const cw of dataCw) for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
    for (const cw of ecCw) for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);

    const N = spec.size;
    const mod = Array.from({ length: N }, () => new Uint8Array(N));
    const fn = Array.from({ length: N }, () => new Uint8Array(N));
    const setF = (r, c, v) => { if (r >= 0 && r < N && c >= 0 && c < N) { mod[r][c] = v ? 1 : 0; fn[r][c] = 1; } };

    const finder = (tr, lc) => {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const io = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const ob = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                const ic = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                setF(tr + dr, lc + dc, io && (ob || ic));
            }
        }
    };
    finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
    for (let i = 8; i < N - 8; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
    for (const ar of spec.align) {
        for (const ac of spec.align) {
            if ((ar === 6 && ac === 6) || (ar === 6 && ac === N - 7) || (ar === N - 7 && ac === 6)) continue;
            for (let dr = -2; dr <= 2; dr++)
                for (let dc = -2; dc <= 2; dc++)
                    setF(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
    }
    for (let i = 0; i < 9; i++) if (i !== 6) { if (!fn[8][i]) setF(8, i, 0); if (!fn[i][8]) setF(i, 8, 0); }
    for (let i = 0; i < 8; i++) { if (!fn[8][N - 1 - i]) setF(8, N - 1 - i, 0); if (!fn[N - 1 - i][8]) setF(N - 1 - i, 8, 0); }
    setF(N - 8, 8, 1);

    let bi = 0, up = true;
    for (let right = N - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let vert = 0; vert < N; vert++) {
            const r = up ? (N - 1 - vert) : vert;
            for (let j = 0; j < 2; j++) {
                const c = right - j;
                if (!fn[r][c]) {
                    const bit = bi < allBits.length ? allBits[bi++] : 0;
                    mod[r][c] = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
                }
            }
        }
        up = !up;
    }

    const fmt = getFormatBits(0b01, 0);
    const fb = (i) => (fmt >> i) & 1;
    const tlC = [0, 1, 2, 3, 4, 5, 7, 8];
    for (let i = 0; i < 8; i++) mod[8][tlC[i]] = fb(14 - i);
    const tlR = [7, 5, 4, 3, 2, 1, 0];
    for (let i = 0; i < 7; i++) mod[tlR[i]][8] = fb(6 - i);
    for (let i = 0; i < 7; i++) mod[N - 1 - i][8] = fb(14 - i);
    for (let i = 0; i < 8; i++) mod[8][N - 8 + i] = fb(7 - i);

    let paths = '';
    for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
            if (mod[r][c]) paths += `M${c + 1},${r + 1}h1v1h-1z`;
        }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N + 2} ${N + 2}" shape-rendering="crispEdges"><rect width="${N + 2}" height="${N + 2}" fill="#FFFFFF"/><path d="${paths}" fill="${darkColor}"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
