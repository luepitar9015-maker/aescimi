// ============================================================================
// Motor Oficial SENA de Rótulos Archivísticos:
// - GD-F-017 Versión 04 (Rótulo de Carpeta)
// - GD-F-018 Versión 03 (Rótulo de Caja de Archivo)
// Soporta exportación en PDF vectorial (1, 2 o 4 por hoja Carta con guías de corte)
// y Excel (.xlsx) clonando directamente las plantillas oficiales de CompromISO SENA.
// ============================================================================
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const TEMPLATE_017 = path.join(__dirname, '..', 'templates', 'GD-F-017-V04.xlsx');
const TEMPLATE_018 = path.join(__dirname, '..', 'templates', 'GD-F-018-V03.xlsx');

let cachedLogoBytes = null;
async function getSenaLogoPngBytes() {
    if (cachedLogoBytes) return cachedLogoBytes;
    const buf = fs.readFileSync(TEMPLATE_017);
    const zip = await JSZip.loadAsync(buf);
    const imgFile = zip.file('xl/media/image1.png');
    if (imgFile) {
        cachedLogoBytes = await imgFile.async('nodebuffer');
        return cachedLogoBytes;
    }
    return null;
}

function xmlEscape(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function pdfSafeText(txt) {
    return String(txt ?? '')
        .normalize('NFC')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function formatSpacedDate(isoStr) {
    if (!isoStr) return '';
    const m = String(isoStr).trim().match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
    if (m) return `${m[1]}    ${m[2]}    ${m[3]}`;
    return String(isoStr).trim();
}

/**
 * Inyecta valores inlineStr en celdas específicas de una hoja XML de Excel
 * conservando intacto el atributo de estilo original `s="..."` (bordes, fuentes, alineación).
 */
function injectCellsIntoSheetXml(sheetXml, cellMap) {
    let out = sheetXml;
    for (const [cellRef, rawVal] of Object.entries(cellMap)) {
        const val = String(rawVal ?? '');
        const re = new RegExp(`<c\\s+r="${cellRef}"([^>]*)(?:/>|>[\\s\\S]*?</c>)`);
        out = out.replace(re, (fullMatch, attrs) => {
            const styleMatch = attrs.match(/\bs="(\d+)"/);
            const sAttr = styleMatch ? ` s="${styleMatch[1]}"` : '';
            if (val === '') {
                return `<c r="${cellRef}"${sAttr}/>`;
            }
            return `<c r="${cellRef}"${sAttr} t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`;
        });
    }
    return out;
}

function sanitizeSheetTabName(raw, fallbackIdx) {
    let clean = String(raw || `Rotulo_${fallbackIdx}`)
        .replace(/[\\/?*[\]:]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!clean) clean = `Rotulo_${fallbackIdx}`;
    return clean.slice(0, 28);
}

/**
 * Genera un libro Excel (.xlsx) oficial SENA clonando la hoja de formato oficial
 * para cada rótulo (conservando hoja Instrucciones, logo verde SENA, estilos y bordes).
 */
async function renderRotulosXlsx(format, items = []) {
    const is017 = format === 'gdf017';
    const tplPath = is017 ? TEMPLATE_017 : TEMPLATE_018;
    const tplBuf = fs.readFileSync(tplPath);
    const zip = await JSZip.loadAsync(tplBuf);

    // En GD-F-017: sheet1 = Instrucciones, sheet2 = "Formato GD-F-017 " (drawing2.xml)
    // En GD-F-018: sheet1 = "Rótulo inicial" (drawing1.xml), sheet2 = Instrucciones
    const baseSheetPath = is017 ? 'xl/worksheets/sheet2.xml' : 'xl/worksheets/sheet1.xml';
    const instrSheetPath = is017 ? 'xl/worksheets/sheet1.xml' : 'xl/worksheets/sheet2.xml';
    const baseDrawingPath = is017 ? 'xl/drawings/drawing2.xml' : 'xl/drawings/drawing1.xml';
    const baseDrawingRelsPath = is017 ? 'xl/drawings/_rels/drawing2.xml.rels' : 'xl/drawings/_rels/drawing1.xml.rels';
    const instrDrawingPath = is017 ? 'xl/drawings/drawing1.xml' : 'xl/drawings/drawing2.xml';
    const instrDrawingRelsPath = is017 ? 'xl/drawings/_rels/drawing1.xml.rels' : 'xl/drawings/_rels/drawing2.xml.rels';

    const baseSheetXmlOrig = await zip.file(baseSheetPath).async('string');
    const instrSheetXml = await zip.file(instrSheetPath).async('string');
    const baseDrawingXml = await zip.file(baseDrawingPath).async('string');
    const baseDrawingRelsXml = await zip.file(baseDrawingRelsPath).async('string');
    const instrDrawingXml = await zip.file(instrDrawingPath).async('string');
    const instrDrawingRelsXml = await zip.file(instrDrawingRelsPath).async('string');

    // Quitar atributo r:id="rId1" de <pageSetup .../> para evitar colisiones de printerSettings al clonar pestañas
    const stripPrinterSetupId = (xml) => xml.replace(/(<pageSetup\b[^>]*?)\s+r:id="rId\d+"([^>]*>)/g, '$1$2');
    const cleanBaseSheet = stripPrinterSetupId(baseSheetXmlOrig);
    const cleanInstrSheet = stripPrinterSetupId(instrSheetXml);

    // Limpiar hojas, drawings y printerSettings previos del zip para reconstruirlos limpios y ordenados
    for (const k of Object.keys(zip.files)) {
        if (
            k.startsWith('xl/worksheets/') ||
            k.startsWith('xl/drawings/') ||
            k.startsWith('xl/printerSettings/') ||
            k === 'docProps/app.xml'
        ) {
            zip.remove(k);
        }
    }

    const effectiveItems = (items && items.length > 0 ? items : [{}]).slice(0, 150);
    const usedNames = new Set(['INSTRUCCIONES']);
    const sheetEntries = [];

    // Hoja 1..K: Rótulos diligenciados
    effectiveItems.forEach((it, idx) => {
        const sNum = idx + 1;
        let cellMap;
        let rawTab;
        if (is017) {
            const cls = String(it.info_classification || '').toUpperCase();
            cellMap = {
                C6: it.sede || '',
                G6: it.cod_sede || '',
                C7: it.unidad_administrativa || '',
                G7: it.cod_unidad || '',
                C8: it.oficina_productora || '',
                G8: it.cod_oficina || '',
                C9: it.series_name || '',
                G9: it.series_code || '',
                C10: it.subseries_name || '',
                G10: it.subseries_code || '',
                C11: it.identificacion_expediente || '',
                C13: formatSpacedDate(it.fecha_inicial) || 'AAAA   MM   DD',
                F13: formatSpacedDate(it.fecha_final) || 'AAAA   MM   DD',
                D14: it.folio_del !== undefined && it.folio_del !== '' ? String(it.folio_del) : '',
                G14: it.folio_al !== undefined && it.folio_al !== '' ? String(it.folio_al) : '',
                D15: it.carpeta_no !== undefined && it.carpeta_no !== '' ? String(it.carpeta_no) : '',
                G15: it.carpeta_total !== undefined && it.carpeta_total !== '' ? String(it.carpeta_total) : '',
                D16: it.transfer_nut || '',
                G16: it.transfer_year || '',
                C17: it.box_id || '',
                H17: it.box_position !== undefined && it.box_position !== null && it.box_position !== '' ? String(it.box_position) : '',
                D18: cls === 'PUBLICA' ? 'X' : '',
                F18: cls === 'CLASIFICADA' ? 'X' : '',
                H18: cls === 'RESERVADA' ? 'X' : ''
            };
            rawTab = `C${it.carpeta_no || 1}_${it.expediente_code || ('ID' + (it.expediente_id || sNum))}`;
        } else {
            const cDe = it.carpetas_de !== undefined && it.carpetas_de !== '' ? String(it.carpetas_de) : '1';
            const cA = it.carpetas_a !== undefined && it.carpetas_a !== '' ? String(it.carpetas_a) : '';
            cellMap = {
                C6: it.sede || '',
                H6: it.cod_sede || '',
                C8: it.unidad_administrativa || '',
                H8: it.cod_unidad || '',
                C9: it.oficina_productora || '',
                H9: it.cod_oficina || '',
                C10: it.series_name || '',
                H10: it.series_code || '',
                C11: it.subseries_name || '',
                H11: it.subseries_code || '',
                C13: it.fecha_inicial || '',
                F13: it.fecha_final || '',
                C15: cA ? `DE:  ${cDe}` : 'DE:',
                F15: cA ? `A:  ${cA}` : 'A:',
                C16: it.transfer_nut ? `NÚMERO:  ${it.transfer_nut}` : 'NÚMERO',
                F16: it.transfer_year ? `AÑO:  ${it.transfer_year}` : 'AÑO',
                B18: it.box_id || '',
                E18: it.deposito || '',
                H18: it.estante || ''
            };
            rawTab = `Caja_${it.box_id || sNum}`;
        }

        let tabName = sanitizeSheetTabName(rawTab, sNum);
        if (usedNames.has(tabName.toUpperCase())) {
            tabName = `${tabName.slice(0, 23)}_${sNum}`;
        }
        usedNames.add(tabName.toUpperCase());

        let filledXml = injectCellsIntoSheetXml(cleanBaseSheet, cellMap);
        // Asegurar que <drawing r:id="..."/> apunte siempre a rId1 en nuestra hoja clonada
        filledXml = filledXml.replace(/<drawing\s+r:id="rId\d+"\/>/g, '<drawing r:id="rId1"/>');

        zip.file(`xl/worksheets/sheet${sNum}.xml`, filledXml);
        zip.file(
            `xl/worksheets/_rels/sheet${sNum}.xml.rels`,
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${sNum}.xml"/></Relationships>`
        );
        zip.file(`xl/drawings/drawing${sNum}.xml`, baseDrawingXml);
        zip.file(`xl/drawings/_rels/drawing${sNum}.xml.rels`, baseDrawingRelsXml);

        sheetEntries.push({ sNum, tabName });
    });

    // Última hoja: Instrucciones oficiales (NO IMPRIMIR)
    const instrNum = sheetEntries.length + 1;
    const fixedInstrXml = cleanInstrSheet.replace(/<drawing\s+r:id="rId\d+"\/>/g, '<drawing r:id="rId1"/>');
    zip.file(`xl/worksheets/sheet${instrNum}.xml`, fixedInstrXml);
    zip.file(
        `xl/worksheets/_rels/sheet${instrNum}.xml.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${instrNum}.xml"/></Relationships>`
    );
    zip.file(`xl/drawings/drawing${instrNum}.xml`, instrDrawingXml);
    zip.file(`xl/drawings/_rels/drawing${instrNum}.xml.rels`, instrDrawingRelsXml);
    sheetEntries.push({ sNum: instrNum, tabName: 'Instrucciones' });

    // Reconstruir xl/workbook.xml, xl/_rels/workbook.xml.rels y [Content_Types].xml
    const sheetsXmlTag = sheetEntries
        .map((s) => `<sheet name="${xmlEscape(s.tabName)}" sheetId="${s.sNum}" r:id="rIdSheet${s.sNum}"/>`)
        .join('');

    const wbXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<workbookPr defaultThemeVersion="124226"/>` +
        `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="22000" windowHeight="11500"/></bookViews>` +
        `<sheets>${sheetsXmlTag}</sheets>` +
        `<calcPr calcId="181029"/>` +
        `</workbook>`;
    zip.file('xl/workbook.xml', wbXml);

    const relsItems = [
        `<Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`,
        `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
        `<Relationship Id="rIdStrings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
        ...sheetEntries.map((s) => `<Relationship Id="rIdSheet${s.sNum}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.sNum}.xml"/>`)
    ].join('');
    zip.file(
        'xl/_rels/workbook.xml.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsItems}</Relationships>`
    );

    // Actualizar _rels/.rels quitando docProps/app.xml para evitar desajuste de conteo de hojas
    const rootRelsPath = '_rels/.rels';
    if (zip.file(rootRelsPath)) {
        const rootRels = await zip.file(rootRelsPath).async('string');
        zip.file(rootRelsPath, rootRels.replace(/<Relationship\b[^>]*Target="docProps\/app\.xml"[^>]*\/>/g, ''));
    }

    const ctOverrides = [
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,
        `<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>`,
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`,
        `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>`,
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`,
        ...sheetEntries.map((s) => `<Override PartName="/xl/worksheets/sheet${s.sNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`),
        ...sheetEntries.map((s) => `<Override PartName="/xl/drawings/drawing${s.sNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`)
    ].join('');
    zip.file(
        '[Content_Types].xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ctOverrides}</Types>`
    );

    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ── Utilidades de dibujo vectorial PDF (pdf-lib) ─────────────────────────────
function wrapTextPdf(text, font, fontSize, maxW, maxLines = 3) {
    const clean = pdfSafeText(text);
    if (!clean) return [];
    const words = clean.split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
        const test = cur ? `${cur} ${w}` : w;
        if (font.widthOfTextAtSize(test, fontSize) <= maxW) {
            cur = test;
        } else {
            if (cur) lines.push(cur);
            cur = w;
            if (lines.length >= maxLines - 1) break;
        }
    }
    if (cur && lines.length < maxLines) {
        while (cur.length > 3 && font.widthOfTextAtSize(cur, fontSize) > maxW) {
            cur = cur.slice(0, -2) + '.';
        }
        lines.push(cur);
    }
    return lines;
}

function drawCell(page, x, topY, w, h, opts = {}) {
    const {
        text = '',
        lines = null,
        font,
        fontSize = 7,
        align = 'left',
        fill = rgb(1, 1, 1),
        textColor = rgb(0, 0, 0),
        borderColor = rgb(0, 0, 0),
        borderWidth = 0.65,
        padX = 3
    } = opts;

    const bottomY = topY - h;
    page.drawRectangle({ x, y: bottomY, width: w, height: h, color: fill, borderColor, borderWidth });

    if (!font) return;
    const arr = Array.isArray(lines) ? lines.map(pdfSafeText).filter(Boolean) : wrapTextPdf(text, font, fontSize, Math.max(8, w - padX * 2), opts.maxLines || 2);
    if (!arr.length) return;

    const lh = fontSize * 1.16;
    const totalH = arr.length * lh;
    const startY = bottomY + (h + totalH) / 2 - fontSize * 0.85;

    arr.forEach((ln, idx) => {
        const tw = font.widthOfTextAtSize(ln, fontSize);
        let tx = x + padX;
        if (align === 'center') tx = x + Math.max(1.5, (w - tw) / 2);
        else if (align === 'right') tx = x + Math.max(1.5, w - padX - tw);
        page.drawText(ln, { x: tx, y: startY - idx * lh, size: fontSize, font, color: textColor });
    });
}

function drawSingleGdF017Box(page, boxX, boxTopY, boxW, boxH, item, fonts, senaImg, scale = 1) {
    const { fontReg, fontBold } = fonts;
    const fs = (pt) => pt * scale;
    const BLACK = rgb(0, 0, 0);
    const WHITE = rgb(1, 1, 1);
    const DARK_BAR = rgb(0.34, 0.34, 0.34); // #575757 exacto de la plantilla GD-F-017 v04

    // Distribución vertical proporcional exacta (16 bloques sumando boxH)
    const unit = boxH / 100;
    const hLogo = unit * 13.5;
    const hBar1 = unit * 5.2;
    const hBar2 = unit * 5.2;
    const hRow  = unit * 6.0; // 5 filas TRD = 30%
    const hIden = unit * 8.5;
    const hFec1 = unit * 4.2;
    const hFec2 = unit * 5.4;
    const hFol  = unit * 5.5;
    const hCarp = unit * 5.5;
    const hTran = unit * 5.5;
    const hCaja = unit * 5.5;
    const hClas = boxH - (hLogo + hBar1 + hBar2 + hRow * 5 + hIden + hFec1 + hFec2 + hFol + hCarp + hTran + hCaja);

    let y = boxTopY;

    // 1. Encabezado Logo + Versión 04 / Código GD-F-017
    const wLogoLeft = boxW * 0.85;
    const wLogoRight = boxW - wLogoLeft;
    drawCell(page, boxX, y, wLogoLeft, hLogo, { font: fontReg });
    if (senaImg) {
        const imgH = hLogo * 0.78;
        const imgW = imgH * (senaImg.width / senaImg.height);
        page.drawImage(senaImg, {
            x: boxX + (wLogoLeft - imgW) / 2,
            y: y - hLogo + (hLogo - imgH) / 2,
            width: imgW,
            height: imgH
        });
    }
    drawCell(page, boxX + wLogoLeft, y, wLogoRight, hLogo * 0.44, { text: 'Versión: 04', font: fontReg, fontSize: fs(6.5), align: 'center' });
    drawCell(page, boxX + wLogoLeft, y - hLogo * 0.44, wLogoRight, hLogo * 0.56, { lines: ['Código:', 'GD-F-017'], font: fontReg, fontSize: fs(6.3), align: 'center' });
    y -= hLogo;

    // 2. Barras grises #575757 oficiales
    drawCell(page, boxX, y, boxW, hBar1, { text: 'Proceso Gestión Documental', font: fontBold, fontSize: fs(7.5), align: 'center', fill: DARK_BAR, textColor: WHITE });
    y -= hBar1;
    drawCell(page, boxX, y, boxW, hBar2, { text: 'Formato Rótulo de Identificación de la Unidad Documental (Carpeta)', font: fontBold, fontSize: fs(7.1), align: 'center', fill: DARK_BAR, textColor: WHITE });
    y -= hBar2;

    // 3. 5 filas TRD (25% etiqueta | 43% valor | 11% CÓDIGO | 21% código valor)
    const wLbl = boxW * 0.25;
    const wVal = boxW * 0.43;
    const wCodL = boxW * 0.11;
    const wCodV = boxW - (wLbl + wVal + wCodL);

    const trdRows = [
        ['SEDE', item.sede || '', item.cod_sede || ''],
        ['UNIDAD ADMINISTRATIVA', item.unidad_administrativa || '', item.cod_unidad || ''],
        ['OFICINA PRODUCTORA', item.oficina_productora || '', item.cod_oficina || ''],
        ['SERIE DOCUMENTAL', item.series_name || '', item.series_code || ''],
        ['SUBSERIE DOCUMENTAL', item.subseries_name || '', item.subseries_code || ''],
    ];

    for (const [lbl, val, cod] of trdRows) {
        drawCell(page, boxX, y, wLbl, hRow, { text: lbl, font: fontBold, fontSize: fs(6.1), maxLines: 2 });
        drawCell(page, boxX + wLbl, y, wVal, hRow, { text: val, font: fontReg, fontSize: fs(6.1), maxLines: 2 });
        drawCell(page, boxX + wLbl + wVal, y, wCodL, hRow, { text: 'CÓDIGO', font: fontBold, fontSize: fs(6.0), align: 'center' });
        drawCell(page, boxX + wLbl + wVal + wCodL, y, wCodV, hRow, { text: cod, font: fontReg, fontSize: fs(6.3), align: 'center' });
        y -= hRow;
    }

    // 4. IDENTIFICACIÓN DEL EXPEDIENTE
    const idenStr = String(item.identificacion_expediente || '');
    const idenFs = idenStr.length > 90 ? fs(5.5) : fs(6.3);
    const idenMaxLines = idenStr.length > 90 ? 4 : 3;
    drawCell(page, boxX, y, wLbl, hIden, { text: 'IDENTIFICACIÓN DEL EXPEDIENTE', font: fontBold, fontSize: fs(6.0), maxLines: 2 });
    drawCell(page, boxX + wLbl, y, boxW - wLbl, hIden, { text: idenStr, font: fontBold, fontSize: idenFs, maxLines: idenMaxLines });
    y -= hIden;

    // 5. FECHAS EXTREMAS
    const wHalfRight = (boxW - wLbl) / 2;
    drawCell(page, boxX, y, wLbl, hFec1 + hFec2, { text: 'FECHAS EXTREMAS', font: fontBold, fontSize: fs(6.2) });
    drawCell(page, boxX + wLbl, y, wHalfRight, hFec1, { text: 'INICIAL', font: fontBold, fontSize: fs(6.1), align: 'center' });
    drawCell(page, boxX + wLbl + wHalfRight, y, wHalfRight, hFec1, { text: 'FINAL', font: fontBold, fontSize: fs(6.1), align: 'center' });
    y -= hFec1;
    drawCell(page, boxX + wLbl, y, wHalfRight, hFec2, { text: formatSpacedDate(item.fecha_inicial) || 'AAAA    MM    DD', font: fontReg, fontSize: fs(6.4), align: 'center' });
    drawCell(page, boxX + wLbl + wHalfRight, y, wHalfRight, hFec2, { text: formatSpacedDate(item.fecha_final) || 'AAAA    MM    DD', font: fontReg, fontSize: fs(6.4), align: 'center' });
    y -= hFec2;

    // 6. FOLIOS / CARPETA / TRANSFERENCIA (wLbl | 11% sublbl1 | 32% val1 | 9% sublbl2 | 23% val2)
    const wSub1 = boxW * 0.11;
    const wSubV1 = wVal - wSub1;
    const wSub2 = wCodL;
    const wSubV2 = wCodV;

    const quadRows = [
        ['FOLIOS', 'DEL', item.folio_del ?? '', 'AL', item.folio_al ?? '', hFol],
        ['CARPETA', 'No.', item.carpeta_no ?? '', 'DE', item.carpeta_total ?? '', hCarp],
        ['TRANSFERENCIA', 'NÚMERO', item.transfer_nut || '', 'AÑO', item.transfer_year || '', hTran],
    ];
    for (const [mainL, l1, v1, l2, v2, rh] of quadRows) {
        drawCell(page, boxX, y, wLbl, rh, { text: mainL, font: fontBold, fontSize: fs(6.2) });
        drawCell(page, boxX + wLbl, y, wSub1, rh, { text: l1, font: fontBold, fontSize: fs(5.9), align: 'center' });
        drawCell(page, boxX + wLbl + wSub1, y, wSubV1, rh, { text: String(v1), font: fontBold, fontSize: fs(6.6), align: 'center' });
        drawCell(page, boxX + wLbl + wVal, y, wSub2, rh, { text: l2, font: fontBold, fontSize: fs(5.9), align: 'center' });
        drawCell(page, boxX + wLbl + wVal + wSub2, y, wSubV2, rh, { text: String(v2), font: fontBold, fontSize: fs(6.6), align: 'center' });
        y -= rh;
    }

    // 7. CAJA No + No. POSICIÓN
    const wCajaVal = wVal + wCodL;
    const wPosLbl = wCodV * 0.62;
    const wPosVal = wCodV - wPosLbl;
    drawCell(page, boxX, y, wLbl, hCaja, { text: 'CAJA No', font: fontBold, fontSize: fs(6.2) });
    drawCell(page, boxX + wLbl, y, wCajaVal, hCaja, { text: String(item.box_id || ''), font: fontBold, fontSize: fs(6.8), align: 'center' });
    drawCell(page, boxX + wLbl + wCajaVal, y, wPosLbl, hCaja, { text: 'No. POSICIÓN', font: fontBold, fontSize: fs(5.7), align: 'center' });
    drawCell(page, boxX + wLbl + wCajaVal + wPosLbl, y, wPosVal, hCaja, { text: item.box_position ? String(item.box_position) : '', font: fontBold, fontSize: fs(6.8), align: 'center' });
    y -= hCaja;

    // 8. NIVEL DE CLASIFICACIÓN DE INFORMACIÓN (sin pre-marcar a menos que el usuario la elija)
    const cls = String(item.info_classification || '').toUpperCase();
    const remW = boxW - wLbl;
    const segW = remW / 3;
    const lblPart = segW * 0.68;
    const chkPart = segW - lblPart;

    drawCell(page, boxX, y, wLbl, hClas, { lines: ['NIVEL DE CLASIFICACIÓN DE', 'INFORMACION'], font: fontBold, fontSize: fs(5.4) });
    const clsOpts = [
        ['PÚBLICA', cls === 'PUBLICA' ? 'X' : ''],
        ['CLASIFICADA', cls === 'CLASIFICADA' ? 'X' : ''],
        ['RESERVADA', cls === 'RESERVADA' ? 'X' : ''],
    ];
    clsOpts.forEach(([clLbl, mark], i) => {
        const sx = boxX + wLbl + i * segW;
        drawCell(page, sx, y, lblPart, hClas, { text: clLbl, font: fontReg, fontSize: fs(5.7), align: 'center' });
        drawCell(page, sx + lblPart, y, chkPart, hClas, { text: mark, font: fontBold, fontSize: fs(7.4), align: 'center' });
    });

    // Marco exterior firme
    page.drawRectangle({ x: boxX, y: boxTopY - boxH, width: boxW, height: boxH, borderColor: BLACK, borderWidth: 1.1 });
}

function drawSingleGdF018Box(page, boxX, boxTopY, boxW, boxH, item, fonts, senaImg, scale = 1) {
    const { fontReg, fontBold } = fonts;
    const fs = (pt) => pt * scale;
    const BLACK = rgb(0, 0, 0);

    const respText = String(item.responsables || '').trim();
    const hasResponsables = Boolean(respText);
    const isLongResp = respText.length > 65;
    const unit = boxH / 100;
    const hLogo = unit * (isLongResp ? 13.5 : (hasResponsables ? 14.5 : 17));
    const hTit1 = unit * 5.5;
    const hTit2 = unit * 5.5;
    const hGap  = unit * (isLongResp ? 1.45 : (hasResponsables ? 1.6 : 2.4));
    const hSede = unit * 6.2;
    const hUnid = unit * 9.0;
    const hRow  = unit * 6.0; // Oficina, Serie, Subserie (18%)
    const hFec1 = unit * 4.8;
    const hFec2 = unit * 5.8;
    const hCarp = unit * 5.6;
    const hTran = unit * 5.6;
    const hResp = isLongResp ? unit * 7.2 : (hasResponsables ? unit * 5.7 : 0);
    const hBot  = boxH - (hLogo + hTit1 + hTit2 + hGap * 4 + hSede + hUnid + hRow * 3 + hFec1 + hFec2 + hCarp + hTran + hResp);

    let y = boxTopY;

    // 1. Logo + Versión 03 / Código GD-F-018
    const wLeft = boxW * 0.86;
    const wRight = boxW - wLeft;
    drawCell(page, boxX, y, wLeft, hLogo, { font: fontReg });
    if (senaImg) {
        const imgH = hLogo * 0.78;
        const imgW = imgH * (senaImg.width / senaImg.height);
        page.drawImage(senaImg, {
            x: boxX + (wLeft - imgW) / 2,
            y: y - hLogo + (hLogo - imgH) / 2,
            width: imgW,
            height: imgH
        });
    }
    drawCell(page, boxX + wLeft, y, wRight, hLogo * 0.34, { text: 'Versión: 03', font: fontReg, fontSize: fs(6.5), align: 'center' });
    drawCell(page, boxX + wLeft, y - hLogo * 0.34, wRight, hLogo * 0.66, { lines: ['Código:', 'GD-F-018'], font: fontReg, fontSize: fs(6.4), align: 'center' });
    y -= hLogo;

    // 2. Títulos centrados
    drawCell(page, boxX, y, boxW, hTit1, { text: 'PROCESO GESTIÓN DOCUMENTAL', font: fontBold, fontSize: fs(8.0), align: 'center' });
    y -= hTit1;
    drawCell(page, boxX, y, boxW, hTit2, { text: 'RÓTULO CAJA DE ARCHIVO', font: fontBold, fontSize: fs(8.0), align: 'center' });
    y -= hTit2;

    drawCell(page, boxX, y, boxW, hGap, { font: fontReg });
    y -= hGap;

    const wLbl = boxW * 0.23;
    const wVal = boxW * 0.44;
    const wCodL = boxW * 0.12;
    const wCodV = boxW - (wLbl + wVal + wCodL);

    // SEDE + separador
    drawCell(page, boxX, y, wLbl, hSede, { text: 'SEDE', font: fontBold, fontSize: fs(6.5) });
    drawCell(page, boxX + wLbl, y, wVal, hSede, { text: item.sede || '', font: fontReg, fontSize: fs(6.4) });
    drawCell(page, boxX + wLbl + wVal, y, wCodL, hSede, { text: 'CÓDIGO', font: fontBold, fontSize: fs(6.3), align: 'center' });
    drawCell(page, boxX + wLbl + wVal + wCodL, y, wCodV, hSede, { text: item.cod_sede || '', font: fontReg, fontSize: fs(6.5), align: 'center' });
    y -= hSede;

    drawCell(page, boxX, y, boxW, hGap, { font: fontReg });
    y -= hGap;

    // UNIDAD ADMINISTRATIVA, OFICINA, SERIE, SUBSERIE
    const midRows = [
        ['UNIDAD ADMINISTRATIVA', item.unidad_administrativa || '', item.cod_unidad || '', hUnid],
        ['OFICINA PRODUCTORA', item.oficina_productora || '', item.cod_oficina || '', hRow],
        ['SERIE DOCUMENTAL', item.series_name || '', item.series_code || '', hRow],
        ['SUBSERIE', item.subseries_name || '', item.subseries_code || '', hRow],
    ];
    for (const [lbl, val, cod, rh] of midRows) {
        drawCell(page, boxX, y, wLbl, rh, { text: lbl, font: fontBold, fontSize: fs(6.3), maxLines: 2 });
        drawCell(page, boxX + wLbl, y, wVal, rh, { text: val, font: fontReg, fontSize: fs(6.2), maxLines: 2 });
        drawCell(page, boxX + wLbl + wVal, y, wCodL, rh, { text: 'CÓDIGO', font: fontBold, fontSize: fs(6.3), align: 'center' });
        drawCell(page, boxX + wLbl + wVal + wCodL, y, wCodV, rh, { text: cod, font: fontReg, fontSize: fs(6.5), align: 'center' });
        y -= rh;
    }

    // FECHAS EXTREMAS
    const wHalf = (boxW - wLbl) / 2;
    drawCell(page, boxX, y, wLbl, hFec1 + hFec2, { text: 'FECHAS EXTREMAS', font: fontBold, fontSize: fs(6.5), align: 'center' });
    drawCell(page, boxX + wLbl, y, wHalf, hFec1, { text: 'FECHA INICIAL:', font: fontReg, fontSize: fs(6.3), align: 'center' });
    drawCell(page, boxX + wLbl + wHalf, y, wHalf, hFec1, { text: 'FECHA FINAL', font: fontReg, fontSize: fs(6.3), align: 'center' });
    y -= hFec1;
    drawCell(page, boxX + wLbl, y, wHalf, hFec2, { text: item.fecha_inicial || '', font: fontBold, fontSize: fs(6.8), align: 'center' });
    drawCell(page, boxX + wLbl + wHalf, y, wHalf, hFec2, { text: item.fecha_final || '', font: fontBold, fontSize: fs(6.8), align: 'center' });
    y -= hFec2;

    drawCell(page, boxX, y, boxW, hGap, { font: fontReg });
    y -= hGap;

    // Carpetas DE: / A: y transferencia NÚMERO / AÑO
    const cDe = item.carpetas_de !== undefined && item.carpetas_de !== '' ? String(item.carpetas_de) : '1';
    const cA  = item.carpetas_a !== undefined && item.carpetas_a !== '' ? String(item.carpetas_a) : '';
    drawCell(page, boxX, y, wLbl, hCarp, { text: 'Carpetas', font: fontBold, fontSize: fs(6.6), align: 'center' });
    drawCell(page, boxX + wLbl, y, wHalf, hCarp, { text: cA ? `DE:   ${cDe}` : 'DE:', font: fontBold, fontSize: fs(6.6) });
    drawCell(page, boxX + wLbl + wHalf, y, wHalf, hCarp, { text: cA ? `A:   ${cA}` : 'A:', font: fontBold, fontSize: fs(6.6) });
    y -= hCarp;

    drawCell(page, boxX, y, wLbl, hTran, { text: 'transferencia', font: fontBold, fontSize: fs(6.6), align: 'center' });
    drawCell(page, boxX + wLbl, y, wHalf, hTran, { text: item.transfer_nut ? `NÚMERO:  ${item.transfer_nut}` : 'NÚMERO', font: fontBold, fontSize: fs(6.4) });
    drawCell(page, boxX + wLbl + wHalf, y, wHalf, hTran, { text: item.transfer_year ? `AÑO:  ${item.transfer_year}` : 'AÑO', font: fontBold, fontSize: fs(6.4) });
    y -= hTran;

    drawCell(page, boxX, y, boxW, hGap, { font: fontReg });
    y -= hGap;

    if (hasResponsables) {
        drawCell(page, boxX, y, wLbl, hResp, { text: 'RESPONSABLES', font: fontBold, fontSize: fs(5.7), align: 'center' });
        drawCell(page, boxX + wLbl, y, boxW - wLbl, hResp, {
            text: respText,
            font: fontBold,
            fontSize: isLongResp ? fs(5.0) : fs(5.8),
            maxLines: isLongResp ? 3 : 2
        });
        y -= hResp;
    }

    // Fila inferior: CAJA | val | DEPOSITO | val | ESTANTE | val
    const thirdW = boxW / 3;
    const tLblW = thirdW * 0.36;
    const tValW = thirdW - tLblW;
    const botTriples = [
        ['CAJA', String(item.box_id || '')],
        ['DEPOSITO', String(item.deposito || '')],
        ['ESTANTE', String(item.estante || '')]
    ];
    botTriples.forEach(([bl, bv], i) => {
        const bx = boxX + i * thirdW;
        drawCell(page, bx, y, tLblW, hBot, { text: bl, font: fontBold, fontSize: fs(6.4), align: 'center' });
        drawCell(page, bx + tLblW, y, tValW, hBot, { text: bv, font: fontBold, fontSize: fs(8.2), align: 'center' });
    });

    page.drawRectangle({ x: boxX, y: boxTopY - boxH, width: boxW, height: boxH, borderColor: BLACK, borderWidth: 1.1 });
}

function drawDashedCutLine(page, x1, y1, x2, y2) {
    const gray = rgb(0.62, 0.66, 0.72);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const step = 8;
    const dash = 4.5;
    const steps = Math.floor(dist / step);
    for (let i = 0; i < steps; i++) {
        const t0 = (i * step) / dist;
        const t1 = Math.min(1, (i * step + dash) / dist);
        page.drawLine({
            start: { x: x1 + dx * t0, y: y1 + dy * t0 },
            end: { x: x1 + dx * t1, y: y1 + dy * t1 },
            thickness: 0.6,
            color: gray
        });
    }
}

/**
 * Renderiza PDF oficial de Rótulos GD-F-017 o GD-F-018 con soporte de:
 * - perPage = 4 (cuadrícula 2×2 en hoja Carta con guías punteadas de recorte — predeterminado)
 * - perPage = 2 (2 rótulos por hoja Carta con guía central de recorte)
 * - perPage = 1 (1 rótulo grande centrado en hoja Carta)
 */
async function renderRotulosPdf(format, items = [], perPage = 4) {
    const is017 = format === 'gdf017';
    const pdfDoc = await PDFDocument.create();
    const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fonts = { fontReg, fontBold };

    let senaImg = null;
    try {
        const logoBytes = await getSenaLogoPngBytes();
        if (logoBytes) senaImg = await pdfDoc.embedPng(logoBytes);
    } catch (_) {}

    const effective = items && items.length > 0 ? items : [{}];
    const drawFn = is017 ? drawSingleGdF017Box : drawSingleGdF018Box;

    // Tamaño Carta Vertical (612 × 792 pt) para 1, 2 o 4 rótulos perfectamente proporcionados para recortar
    const PAGE_W = 612;
    const PAGE_H = 792;
    const mode = [1, 2, 4].includes(Number(perPage)) ? Number(perPage) : 4;

    for (let i = 0; i < effective.length; i += mode) {
        const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        const chunk = effective.slice(i, i + mode);

        if (mode === 1) {
            const bw = 510;
            const bh = 540;
            const bx = (PAGE_W - bw) / 2;
            const topY = PAGE_H - (PAGE_H - bh) / 2;
            drawFn(page, bx, topY, bw, bh, chunk[0], fonts, senaImg, 1.25);
        } else if (mode === 2) {
            const bw = 480;
            const bh = 342;
            const bx = (PAGE_W - bw) / 2;
            drawDashedCutLine(page, 18, PAGE_H / 2, PAGE_W - 18, PAGE_H / 2);
            drawFn(page, bx, PAGE_H - 26, bw, bh, chunk[0], fonts, senaImg, 1.04);
            if (chunk[1]) {
                drawFn(page, bx, PAGE_H / 2 - 24, bw, bh, chunk[1], fonts, senaImg, 1.04);
            }
        } else {
            // 4 por hoja Carta (cuadrícula 2 × 2 lista para guillotina / tijera)
            const marginX = 20;
            const marginY = 22;
            const gapX = 20;
            const gapY = 24;
            const bw = (PAGE_W - marginX * 2 - gapX) / 2; // 276 pt (~9.74 cm)
            const bh = (PAGE_H - marginY * 2 - gapY) / 2; // 362 pt (~12.77 cm)

            // Guías punteadas de recorte en cruz
            drawDashedCutLine(page, PAGE_W / 2, 12, PAGE_W / 2, PAGE_H - 12);
            drawDashedCutLine(page, 12, PAGE_H / 2, PAGE_W - 12, PAGE_H / 2);

            const slots = [
                [marginX, PAGE_H - marginY],
                [marginX + bw + gapX, PAGE_H - marginY],
                [marginX, PAGE_H - marginY - bh - gapY],
                [marginX + bw + gapX, PAGE_H - marginY - bh - gapY],
            ];
            chunk.forEach((it, sIdx) => {
                const [sx, sy] = slots[sIdx];
                drawFn(page, sx, sy, bw, bh, it, fonts, senaImg, 0.78);
            });
        }
    }

    return pdfDoc.save();
}

module.exports = {
    renderRotulosPdf,
    renderRotulosXlsx
};
