const express = require('express');
const router = express.Router();
const { pool } = require('../database_pg');
const documentRoutes = require('./documents');
const { renderRotulosPdf, renderRotulosXlsx } = require('../utils/rotulosService');

const INTERNAL_META_KEYS = new Set([
    'hoja_control_documentos', 'responsable_hoja_control',
    'regional_code', 'center_code', 'section_code', 'subsection_code',
    'regional_name', 'center_name', 'section_name', 'subsection_name'
]);

function buildExpedienteIdentificacion(title, rawMeta, code) {
    const cleanTitle = String(title || '').trim();
    let metaObj = {};
    if (rawMeta) {
        try { metaObj = typeof rawMeta === 'string' ? JSON.parse(rawMeta) : rawMeta; } catch (_) {}
    }
    const orderedKeys = [
        'valor1', 'valor2', 'valor3', 'valor4', 'valor5', 'valor6', 'valor7', 'valor8',
        ...Object.keys(metaObj).filter(k => !/^valor[1-8]$/.test(k))
    ];
    const seen = new Set();
    const vals = [];
    for (const k of orderedKeys) {
        if (seen.has(k) || INTERNAL_META_KEYS.has(k)) continue;
        seen.add(k);
        const v = metaObj[k];
        if ((typeof v === 'string' || typeof v === 'number') && String(v).trim() !== '') {
            const sv = String(v).trim();
            if (!cleanTitle.toUpperCase().includes(sv.toUpperCase())) {
                vals.push(sv);
            }
        }
    }
    const parts = [cleanTitle, vals.join(' - '), code ? String(code).trim() : ''].filter(Boolean);
    return parts.join(' · ');
}

function toIsoDate(val) {
    if (!val) return '';
    const s = String(val).trim();
    const m1 = s.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
    if (m1) return `${m1[1]}-${m1[2]}-${m1[3]}`;
    const d = new Date(s);
    return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/**
 * Divide los documentos de un expediente en carpetas según el tope de folios (default 200),
 * respetando tanto los folios editados por el usuario en Hoja de Control (custom_folios)
 * como las carpetas manuales (custom_folders_json) cuando haya unos folios de más en una carpeta.
 */
function computeExpedienteFolders(exp, docs, defaultMaxFolios = 200) {
    // 1. Si el usuario guardó partición manual de carpetas (ej. 1 carpeta con 210 folios), respetarla
    if (exp.custom_folders_json) {
        try {
            const customArr = typeof exp.custom_folders_json === 'string'
                ? JSON.parse(exp.custom_folders_json)
                : exp.custom_folders_json;
            if (Array.isArray(customArr) && customArr.length > 0) {
                const tot = customArr.length;
                return customArr.map((cf, i) => ({
                    carpeta_no: Number(cf.carpeta_no) || (i + 1),
                    carpeta_total: Number(cf.carpeta_total) || tot,
                    folio_del: cf.folio_del ?? 1,
                    folio_al: cf.folio_al ?? '',
                    fecha_inicial: cf.fecha_inicial || toIsoDate(exp.opening_date),
                    fecha_final: cf.fecha_final || toIsoDate(exp.opening_date),
                    is_custom: true
                }));
            }
        } catch (_) {}
    }

    const maxF = Math.max(10, Number(exp.max_folios_per_folder) || Number(defaultMaxFolios) || 200);
    if (!docs || docs.length === 0) {
        const opDate = toIsoDate(exp.opening_date);
        return [{
            carpeta_no: 1,
            carpeta_total: 1,
            folio_del: '',
            folio_al: '',
            fecha_inicial: opDate,
            fecha_final: opDate,
            is_custom: false
        }];
    }

    // 2. Calcular rango exacto Del-Al de cada documento respetando custom_folios de Hoja de Control
    let curFolio = 1;
    const enrichedDocs = docs.map((d) => {
        const rawCustom = String(d.custom_folios || '').trim();
        const mRange = rawCustom.match(/^(\d+)\s*(?:[-–—]|al?|hasta)\s*(\d+)$/i);
        const mSingle = !mRange ? rawCustom.match(/^(\d+)$/) : null;
        let sF, eF;
        if (mRange) {
            sF = parseInt(mRange[1], 10);
            eF = Math.max(sF, parseInt(mRange[2], 10));
            curFolio = Math.max(curFolio, eF + 1);
        } else if (mSingle) {
            sF = parseInt(mSingle[1], 10);
            eF = sF;
            curFolio = Math.max(curFolio, sF + 1);
        } else {
            const pCnt = Math.max(1, Number(d.page_count) || 1);
            sF = curFolio;
            eF = curFolio + pCnt - 1;
            curFolio = eF + 1;
        }
        return {
            ...d,
            startFolio: sF,
            endFolio: eF,
            pages: eF - sF + 1,
            isoDate: toIsoDate(d.document_date || d.created_at || exp.opening_date)
        };
    });

    // 3. Agrupar documentos en carpetas sin partir un documento a la mitad (salvo doc único > maxF)
    const folders = [];
    let curBucket = [];
    let bucketFolios = 0;

    for (const doc of enrichedDocs) {
        if (curBucket.length > 0 && (bucketFolios + doc.pages > maxF)) {
            folders.push(curBucket);
            curBucket = [doc];
            bucketFolios = doc.pages;
        } else {
            curBucket.push(doc);
            bucketFolios += doc.pages;
        }
    }
    if (curBucket.length > 0) folders.push(curBucket);

    const totalCarp = folders.length;
    return folders.map((bucket, idx) => {
        const dates = bucket.map(b => b.isoDate).filter(Boolean).sort();
        return {
            carpeta_no: idx + 1,
            carpeta_total: totalCarp,
            folio_del: bucket[0].startFolio,
            folio_al: bucket[bucket.length - 1].endFolio,
            fecha_inicial: dates[0] || toIsoDate(exp.opening_date),
            fecha_final: dates[dates.length - 1] || toIsoDate(exp.opening_date),
            is_custom: false
        };
    });
}

// GET /api/rotulos/dataset — Construye en vivo los Rótulos de Carpeta (GD-F-017 v04) y Caja (GD-F-018 v03)
router.get('/dataset', async (req, res) => {
    try {
        const callerId = Number(req.user.id);
        const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
        const defaultMaxFolios = Math.max(10, parseInt(req.query.max_folios || '200', 10) || 200);

        // Permisos de selección de usuario
        let usersList = [];
        if (isAdmin) {
            const uRes = await pool.query(`
                SELECT u.id, u.full_name, u.document_no, u.position, COUNT(d.id)::int AS docs_count
                FROM users u
                LEFT JOIN documents d ON d.user_id = u.id AND d.expediente_id IS NOT NULL
                WHERE COALESCE(u.is_active, 1) = 1
                GROUP BY u.id
                HAVING COUNT(d.id) > 0 OR u.id = $1
                ORDER BY COUNT(d.id) DESC, u.full_name ASC
            `, [callerId]);
            usersList = uRes.rows;
        } else {
            const sRes = await pool.query(
                `SELECT id, full_name, document_no, position FROM users WHERE supervisor_id = $1 OR id = $1 ORDER BY (id = $1) DESC, full_name ASC`,
                [callerId]
            );
            if (sRes.rows.length > 1) usersList = sRes.rows;
        }

        const canPickUser = isAdmin || usersList.length > 1;
        let targetUserId = callerId;
        const reqUid = String(req.query.user_id || '').trim();
        if (canPickUser && reqUid) {
            if (isAdmin && reqUid === 'all') targetUserId = 'all';
            else {
                const p = parseInt(reqUid, 10);
                if (Number.isFinite(p) && (isAdmin || usersList.some(u => Number(u.id) === p))) targetUserId = p;
            }
        }

        const orgRes = await pool.query('SELECT * FROM organization_structure ORDER BY id ASC');
        const orgRows = orgRes.rows || [];
        const firstOrg = orgRows[0] || {
            regional_name: 'REGIONAL SANTANDER',
            regional_code: '68',
            center_name: 'CENTRO INDUSTRIAL DE MANTENIMIENTO INTEGRAL',
            center_code: '9224',
            section_name: 'SUBDIRECCION DE CENTROS DE FORMACION PROFESIONAL',
            subsection_name: '',
            subsection_code: ''
        };
        const orgById = new Map(orgRows.map(o => [Number(o.id), o]));

        const resolveOrg = (subTxt, depId) => {
            const txt = String(subTxt || '').trim();
            if (txt.includes('9224.4')) return orgRows.find(o => o.subsection_code === '9224.4') || firstOrg;
            if (txt.includes('9224.2')) return orgRows.find(o => o.subsection_code === '9224.2') || firstOrg;
            if (depId && orgById.has(Number(depId))) return orgById.get(Number(depId));
            return firstOrg;
        };

        // Filtros
        const params = [];
        const conds = [];
        const expIdFilter = parseInt(req.query.expediente_id || '', 10);
        const subFilter = String(req.query.subserie || '').trim();
        const boxFilter = String(req.query.box_id || '').trim();
        const term = String(req.query.term || '').trim();

        if (Number.isFinite(expIdFilter)) {
            params.push(expIdFilter);
            conds.push(`e.id = $${params.length}`);
        } else if (targetUserId !== 'all') {
            params.push(targetUserId);
            const uIdx = params.length;
            conds.push(`(
                EXISTS (SELECT 1 FROM documents du WHERE du.expediente_id = e.id AND du.user_id = $${uIdx})
                OR EXISTS (
                    SELECT 1 FROM expediente_assignments ea
                    WHERE ea.expediente_id = e.id AND ea.user_id = $${uIdx}
                      AND EXISTS (SELECT 1 FROM documents dany WHERE dany.expediente_id = e.id)
                )
            )`);
        } else {
            conds.push(`EXISTS (SELECT 1 FROM documents dany WHERE dany.expediente_id = e.id)`);
        }

        if (subFilter && subFilter !== 'all') {
            params.push(`%${subFilter}%`);
            conds.push(`COALESCE(e.subserie, '') ILIKE $${params.length}`);
        }
        if (boxFilter && boxFilter !== 'all') {
            if (boxFilter === '__SIN_CAJA__') {
                conds.push(`COALESCE(TRIM(e.box_id), '') = ''`);
            } else {
                params.push(boxFilter);
                conds.push(`TRIM(COALESCE(e.box_id, '')) = $${params.length}`);
            }
        }
        if (term) {
            params.push(`%${term}%`);
            const tIdx = params.length;
            conds.push(`(
                COALESCE(e.expediente_code, '') ILIKE $${tIdx}
                OR COALESCE(e.title, '') ILIKE $${tIdx}
                OR COALESCE(e.metadata_values::text, '') ILIKE $${tIdx}
                OR COALESCE(e.box_id, '') ILIKE $${tIdx}
            )`);
        }

        const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const expsRes = await pool.query(`
            SELECT
                e.id, e.expediente_code, e.title, e.subserie, e.opening_date,
                e.box_id, e.box_position, e.info_classification,
                e.transfer_nut, e.transfer_year, e.max_folios_per_folder, e.custom_folders_json,
                e.metadata_values,
                COALESCE(sub.subseries_code, '') AS subseries_code,
                COALESCE(sub.subseries_name, '') AS subseries_name,
                COALESCE(ser.series_code, '') AS series_code,
                COALESCE(ser.series_name, '') AS series_name,
                ser.dependency_id AS ser_dependency_id
            FROM expedientes e
            LEFT JOIN LATERAL (
                SELECT ts.id, ts.series_id, ts.subseries_code, ts.subseries_name
                FROM trd_subseries ts
                WHERE e.subserie = ts.subseries_code OR e.subserie ILIKE '%-' || ts.subseries_code
                ORDER BY ts.id ASC LIMIT 1
            ) sub ON true
            LEFT JOIN LATERAL (
                SELECT sr.id, sr.series_code, sr.series_name, sr.dependency_id
                FROM trd_series sr
                WHERE sr.id = sub.series_id OR e.subserie = sr.series_code OR e.subserie ILIKE '%-' || sr.series_code
                ORDER BY (sr.id = sub.series_id) DESC, sr.id ASC LIMIT 1
            ) ser ON true
            ${whereSql}
            ORDER BY COALESCE(NULLIF(TRIM(e.box_id), ''), 'ZZZZ') ASC,
                     COALESCE(e.box_position, 9999) ASC,
                     COALESCE(e.subserie, '') ASC,
                     e.id ASC
            LIMIT 600
        `, params);

        const exps = expsRes.rows || [];
        const expIds = exps.map(e => e.id);

        let docsByExp = new Map();
        if (expIds.length > 0) {
            const docParams = [expIds];
            let userDocClause = '';
            if (targetUserId !== 'all' && !Number.isFinite(expIdFilter)) {
                docParams.push(targetUserId);
                userDocClause = `AND (d.user_id = $2 OR NOT EXISTS (SELECT 1 FROM documents d2 WHERE d2.expediente_id = d.expediente_id AND d2.user_id = $2))`;
            }
            const dRes = await pool.query(`
                SELECT d.id, d.expediente_id, d.filename, d.path, d.typology_name,
                       d.document_date, d.created_at, d.page_count, d.custom_folios
                FROM documents d
                WHERE d.expediente_id = ANY($1::int[])
                ${userDocClause}
                ORDER BY COALESCE(d.document_date, d.created_at) ASC, d.filename ASC, d.id ASC
            `, docParams);

            const allDocs = dRes.rows || [];
            if (documentRoutes.helpers?.ensurePageCountsForDocs && allDocs.length > 0) {
                await documentRoutes.helpers.ensurePageCountsForDocs(allDocs, pool, 40);
            }
            for (const d of allDocs) {
                if (!docsByExp.has(d.expediente_id)) docsByExp.set(d.expediente_id, []);
                docsByExp.get(d.expediente_id).push(d);
            }
        }

        // Metadatos adicionales de cajas registradas en archive_boxes
        const boxMetaRes = await pool.query('SELECT * FROM archive_boxes').catch(() => ({ rows: [] }));
        const boxMetaMap = new Map((boxMetaRes.rows || []).map(b => [String(b.box_code).trim(), b]));

        const folderLabels = [];
        const seriesSet = new Map();
        const boxesAgg = new Map();

        for (const exp of exps) {
            const org = resolveOrg(exp.subserie || exp.subseries_code || exp.series_code, exp.ser_dependency_id);
            const regCode = org.regional_code || '68';
            const cenCode = org.center_code || '9224';
            const codUnidad = `${regCode}.${cenCode}`;
            const ofiName = (org.subsection_name && String(org.subsection_name).trim())
                ? String(org.subsection_name).trim()
                : String(org.section_name || 'SUBDIRECCION DE CENTROS DE FORMACION PROFESIONAL').trim();
            const codOficina = org.subsection_code
                ? (String(org.subsection_code).startsWith(regCode) ? org.subsection_code : `${regCode}.${org.subsection_code}`)
                : codUnidad;

            const rawTrd = String(exp.subserie || '').trim();
            const derivedSeriesCode = exp.series_code || (rawTrd.includes('.') && rawTrd.includes('-') ? rawTrd.replace(/\.\d+$/, '') : rawTrd);
            const hasSub = Boolean(exp.subseries_name || (exp.subseries_code && exp.subseries_code !== derivedSeriesCode));
            const cleanSubCode = hasSub ? (exp.subseries_code || rawTrd) : '';
            const cleanSubName = hasSub ? (exp.subseries_name || cleanSubCode) : '';

            if (rawTrd && !seriesSet.has(rawTrd)) {
                seriesSet.set(rawTrd, { code: rawTrd, name: cleanSubName || exp.series_name || rawTrd });
            }

            const docs = docsByExp.get(exp.id) || [];
            const folders = computeExpedienteFolders(exp, docs, defaultMaxFolios);
            const ident = buildExpedienteIdentificacion(exp.title, exp.metadata_values, exp.expediente_code);
            const cleanBox = String(exp.box_id || '').trim();

            folders.forEach((fld, fIdx) => {
                const posVal = exp.box_position ? (Number(exp.box_position) + fIdx) : '';
                const labelObj = {
                    key: `EXP_${exp.id}_C_${fld.carpeta_no}`,
                    expediente_id: exp.id,
                    expediente_code: exp.expediente_code || '',
                    sede: org.regional_name || 'REGIONAL SANTANDER',
                    cod_sede: regCode,
                    unidad_administrativa: org.center_name || 'CENTRO INDUSTRIAL DE MANTENIMIENTO INTEGRAL',
                    cod_unidad: codUnidad,
                    oficina_productora: ofiName,
                    cod_oficina: codOficina,
                    series_name: exp.series_name || derivedSeriesCode,
                    series_code: derivedSeriesCode,
                    subseries_name: cleanSubName,
                    subseries_code: cleanSubCode,
                    identificacion_expediente: ident,
                    fecha_inicial: fld.fecha_inicial || '',
                    fecha_final: fld.fecha_final || '',
                    folio_del: fld.folio_del,
                    folio_al: fld.folio_al,
                    carpeta_no: fld.carpeta_no,
                    carpeta_total: fld.carpeta_total,
                    transfer_nut: exp.transfer_nut || '',
                    transfer_year: exp.transfer_year || '',
                    box_id: cleanBox,
                    box_position: posVal,
                    info_classification: exp.info_classification || '', // Seleccionada por el usuario (sin pre-marcar)
                    max_folios_per_folder: exp.max_folios_per_folder || defaultMaxFolios,
                    doc_count: docs.length
                };
                folderLabels.push(labelObj);

                if (cleanBox) {
                    if (!boxesAgg.has(cleanBox)) {
                        const bm = boxMetaMap.get(cleanBox) || {};
                        boxesAgg.set(cleanBox, {
                            box_id: cleanBox,
                            sede: labelObj.sede,
                            cod_sede: labelObj.cod_sede,
                            unidad_administrativa: labelObj.unidad_administrativa,
                            cod_unidad: labelObj.cod_unidad,
                            oficina_productora: labelObj.oficina_productora,
                            cod_oficina: labelObj.cod_oficina,
                            series_set: new Set(),
                            series_codes: new Set(),
                            subseries_set: new Set(),
                            subseries_codes: new Set(),
                            dates: [],
                            total_folders: 0,
                            transfer_nut: bm.transfer_nut || labelObj.transfer_nut || '',
                            transfer_year: bm.transfer_year || labelObj.transfer_year || '',
                            deposito: bm.deposito || '',
                            estante: bm.estante || '',
                            expedientes_count: new Set()
                        });
                    }
                    const b = boxesAgg.get(cleanBox);
                    b.total_folders += 1;
                    b.expedientes_count.add(exp.id);
                    if (labelObj.series_name) b.series_set.add(labelObj.series_name);
                    if (labelObj.series_code) b.series_codes.add(labelObj.series_code);
                    if (labelObj.subseries_name) b.subseries_set.add(labelObj.subseries_name);
                    if (labelObj.subseries_code) b.subseries_codes.add(labelObj.subseries_code);
                    if (labelObj.fecha_inicial) b.dates.push(labelObj.fecha_inicial);
                    if (labelObj.fecha_final) b.dates.push(labelObj.fecha_final);
                }
            });
        }

        const boxLabels = Array.from(boxesAgg.values()).map((b) => {
            const sortedDates = b.dates.filter(Boolean).sort();
            return {
                key: `BOX_${b.box_id}`,
                box_id: b.box_id,
                sede: b.sede,
                cod_sede: b.cod_sede,
                unidad_administrativa: b.unidad_administrativa,
                cod_unidad: b.cod_unidad,
                oficina_productora: b.oficina_productora,
                cod_oficina: b.cod_oficina,
                series_name: Array.from(b.series_set).join(' / '),
                series_code: Array.from(b.series_codes).join(' / '),
                subseries_name: Array.from(b.subseries_set).join(' / '),
                subseries_code: Array.from(b.subseries_codes).join(' / '),
                fecha_inicial: sortedDates[0] || '',
                fecha_final: sortedDates[sortedDates.length - 1] || '',
                carpetas_de: 1,
                carpetas_a: b.total_folders,
                transfer_nut: b.transfer_nut,
                transfer_year: b.transfer_year,
                deposito: b.deposito,
                estante: b.estante,
                expedientes_en_caja: b.expedientes_count.size
            };
        });

        res.json({
            can_pick_user: canPickUser,
            users_list: usersList,
            series_list: Array.from(seriesSet.values()),
            boxes_list: boxLabels.map(b => b.box_id),
            folder_labels: folderLabels,
            box_labels: boxLabels
        });
    } catch (err) {
        console.error('[ROTULOS DATASET] Error:', err);
        res.status(500).json({ error: err.message });
    }
});

// PUT /api/rotulos/expediente/:id — Guardar ajustes de Caja, Posición, Clasificación, Tope o Carpetas manuales
router.put('/expediente/:id', async (req, res) => {
    try {
        const expId = parseInt(req.params.id, 10);
        if (!Number.isFinite(expId)) return res.status(400).json({ error: 'ID inválido' });
        const {
            box_id,
            box_position,
            info_classification,
            transfer_nut,
            transfer_year,
            max_folios_per_folder,
            custom_folders
        } = req.body || {};

        const posInt = (box_position !== undefined && box_position !== '' && box_position !== null)
            ? parseInt(box_position, 10)
            : null;
        const maxFolInt = (max_folios_per_folder !== undefined && max_folios_per_folder !== '')
            ? Math.max(10, parseInt(max_folios_per_folder, 10) || 200)
            : null;

        await pool.query(`
            UPDATE expedientes SET
                box_id = COALESCE($1, box_id),
                box_position = $2,
                info_classification = $3,
                transfer_nut = COALESCE($4, transfer_nut),
                transfer_year = COALESCE($5, transfer_year),
                max_folios_per_folder = COALESCE($6, max_folios_per_folder),
                custom_folders_json = $7
            WHERE id = $8
        `, [
            box_id !== undefined ? String(box_id).trim() : null,
            Number.isFinite(posInt) ? posInt : null,
            info_classification !== undefined ? String(info_classification).trim().toUpperCase() : null,
            transfer_nut !== undefined ? String(transfer_nut).trim() : null,
            transfer_year !== undefined ? String(transfer_year).trim() : null,
            maxFolInt,
            Array.isArray(custom_folders) ? JSON.stringify(custom_folders) : null,
            expId
        ]);

        if (box_id && String(box_id).trim()) {
            await pool.query(`
                INSERT INTO archive_boxes (box_code, transfer_nut, transfer_year)
                VALUES ($1, $2, $3)
                ON CONFLICT (box_code) DO NOTHING
            `, [String(box_id).trim(), String(transfer_nut || ''), String(transfer_year || '')]).catch(() => {});
        }

        res.json({ success: true, message: 'Datos de rótulo actualizados.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST /api/rotulos/batch-update — Aplicar Clasificación / NUT / Auto-Empaque en Cajas (ej. 6 carpetas por caja)
router.post('/batch-update', async (req, res) => {
    const {
        expediente_ids = [],
        info_classification,
        transfer_nut,
        transfer_year,
        max_folios_per_folder,
        auto_box = false,
        start_box = 1,
        folders_per_box = 6,
        box_prefix = ''
    } = req.body || {};

    const cleanIds = [...new Set((expediente_ids || []).map(Number).filter(Boolean))];
    if (cleanIds.length === 0) return res.status(400).json({ error: 'Seleccione al menos un expediente.' });

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        if (info_classification !== undefined) {
            await client.query('UPDATE expedientes SET info_classification = $1 WHERE id = ANY($2::int[])', [String(info_classification).toUpperCase(), cleanIds]);
        }
        if (transfer_nut !== undefined) {
            await client.query('UPDATE expedientes SET transfer_nut = $1 WHERE id = ANY($2::int[])', [String(transfer_nut).trim(), cleanIds]);
        }
        if (transfer_year !== undefined) {
            await client.query('UPDATE expedientes SET transfer_year = $1 WHERE id = ANY($2::int[])', [String(transfer_year).trim(), cleanIds]);
        }
        if (max_folios_per_folder !== undefined && Number(max_folios_per_folder) >= 10) {
            await client.query('UPDATE expedientes SET max_folios_per_folder = $1 WHERE id = ANY($2::int[])', [parseInt(max_folios_per_folder, 10), cleanIds]);
        }

        let boxesCreated = 0;
        if (auto_box) {
            const perBox = Math.max(1, parseInt(folders_per_box, 10) || 6);
            let curBoxNum = Math.max(1, parseInt(start_box, 10) || 1);
            let curPos = 1;
            const prefix = String(box_prefix || '').trim();

            // Calcular cuántas carpetas ocupa cada expediente seleccionado
            const folRes = await client.query(`
                SELECT e.id, COALESCE(e.max_folios_per_folder, 200) AS max_f,
                       COALESCE(SUM(GREATEST(COALESCE(d.page_count, 1), 1)), 1)::int AS total_folios
                FROM expedientes e
                LEFT JOIN documents d ON d.expediente_id = e.id
                WHERE e.id = ANY($1::int[])
                GROUP BY e.id
                ORDER BY COALESCE(e.subserie, '') ASC, e.id ASC
            `, [cleanIds]);

            const seenBoxes = new Set();
            for (const row of folRes.rows) {
                const foldersNeeded = Math.max(1, Math.ceil(row.total_folios / Math.max(10, row.max_f)));
                if (curPos > 1 && (curPos + foldersNeeded - 1 > perBox)) {
                    curBoxNum += 1;
                    curPos = 1;
                }
                const boxCode = prefix ? `${prefix}${curBoxNum}` : String(curBoxNum);
                await client.query('UPDATE expedientes SET box_id = $1, box_position = $2 WHERE id = $3', [boxCode, curPos, row.id]);
                if (!seenBoxes.has(boxCode)) {
                    seenBoxes.add(boxCode);
                    boxesCreated += 1;
                    await client.query(`
                        INSERT INTO archive_boxes (box_code, max_folders)
                        VALUES ($1, $2)
                        ON CONFLICT (box_code) DO UPDATE SET max_folders = EXCLUDED.max_folders
                    `, [boxCode, perBox]);
                }
                curPos += foldersNeeded;
                if (curPos > perBox) {
                    curBoxNum += 1;
                    curPos = 1;
                }
            }
        }

        await client.query('COMMIT');
        res.json({
            success: true,
            message: auto_box
                ? `Empaque completado: ${cleanIds.length} expediente(s) organizados en ${boxesCreated} caja(s).`
                : `${cleanIds.length} expediente(s) actualizados correctamente.`
        });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// PUT /api/rotulos/box/:boxCode — Actualizar Depósito, Estante y Transferencia de una Caja (GD-F-018)
router.put('/box/:boxCode', async (req, res) => {
    try {
        const boxCode = String(req.params.boxCode || '').trim();
        if (!boxCode) return res.status(400).json({ error: 'Código de caja requerido.' });
        const { deposito = '', estante = '', transfer_nut = '', transfer_year = '' } = req.body || {};

        await pool.query(`
            INSERT INTO archive_boxes (box_code, deposito, estante, transfer_nut, transfer_year, updated_at)
            VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
            ON CONFLICT (box_code) DO UPDATE SET
                deposito = EXCLUDED.deposito,
                estante = EXCLUDED.estante,
                transfer_nut = EXCLUDED.transfer_nut,
                transfer_year = EXCLUDED.transfer_year,
                updated_at = CURRENT_TIMESTAMP
        `, [boxCode, String(deposito).trim(), String(estante).trim(), String(transfer_nut).trim(), String(transfer_year).trim()]);

        res.json({ success: true, message: `Caja ${boxCode} actualizada.` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST /api/rotulos/export — Exportar lote o rótulo individual en PDF (4, 2 o 1 por hoja) o Excel Oficial (.xlsx)
router.post('/export', async (req, res) => {
    try {
        const { format = 'gdf017', output = 'pdf', per_page = 4, items = [] } = req.body || {};
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'No hay rótulos seleccionados para exportar.' });
        }

        const is017 = format !== 'gdf018';
        const fmtKey = is017 ? 'gdf017' : 'gdf018';
        const dateSlug = new Date().toISOString().slice(0, 10);

        if (output === 'xlsx') {
            const xlsxBuf = await renderRotulosXlsx(fmtKey, items);
            const fn = is017
                ? `GD_F_017_V04_Rotulos_Carpeta_${dateSlug}.xlsx`
                : `GD_F_018_V03_Rotulos_Caja_${dateSlug}.xlsx`;
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${fn}"`);
            res.setHeader('Content-Length', xlsxBuf.length);
            return res.send(xlsxBuf);
        }

        const pdfBytes = await renderRotulosPdf(fmtKey, items, Number(per_page) || 4);
        const fn = is017
            ? `GD_F_017_V04_Rotulos_Carpeta_${per_page}xHoja_${dateSlug}.pdf`
            : `GD_F_018_V03_Rotulos_Caja_${per_page}xHoja_${dateSlug}.pdf`;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${fn}"`);
        res.setHeader('Content-Length', pdfBytes.length);
        return res.send(Buffer.from(pdfBytes));
    } catch (err) {
        console.error('[ROTULOS EXPORT] Error:', err);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
