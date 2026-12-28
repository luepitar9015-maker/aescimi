const express = require('express');
const router = express.Router();
const { pool } = require('../database_pg');
const documentRoutes = require('./documents');
const { renderRotulosPdf, renderRotulosXlsx } = require('../utils/rotulosService');
const {
    isBienestarNoteSubserie,
    groupDocumentsByUserAndNote,
    buildVirtualNoteIdentification,
    getEffectiveUserIds
} = require('../utils/bienestarNoteGrouping');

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
 * Divide los documentos de un expediente o sub-carpeta virtual en carpetas según el tope de folios (default 200),
 * respetando tanto los folios editados por el usuario en Hoja de Control (custom_folios)
 * como las carpetas manuales (custom_folders_json) cuando haya unos folios de más en una carpeta.
 */
function computeExpedienteFolders(exp, docs, defaultMaxFolios = 200) {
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
        const noteSplitReq = String(req.query.note_split || 'auto').trim().toLowerCase(); // 'auto' | 'programa' | 'exacta' | 'none'
        const includeAuthorLabel = req.query.include_author_label !== '0';
        const virtualKeyFilter = String(req.query.virtual_key || '').trim();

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

        const params = [];
        const conds = [];
        const expIdFilter = parseInt(req.query.expediente_id || '', 10);
        const subFilter = String(req.query.subserie || '').trim();
        const boxFilter = String(req.query.box_id || '').trim();
        const term = String(req.query.term || '').trim();

        const effectiveUserIds = targetUserId !== 'all' ? getEffectiveUserIds(targetUserId) : [];

        if (Number.isFinite(expIdFilter)) {
            params.push(expIdFilter);
            conds.push(`e.id = $${params.length}`);
        } else if (targetUserId !== 'all' && effectiveUserIds.length > 0) {
            params.push(effectiveUserIds);
            const uIdx = params.length;
            // En Bienestar (53.07) o expedientes compartidos multi-usuario, exigir documentos cargados por esa usuaria (o su equipo co-autor)
            conds.push(`(
                EXISTS (SELECT 1 FROM documents du WHERE du.expediente_id = e.id AND du.user_id = ANY($${uIdx}::int[]))
                OR (
                    COALESCE(e.subserie, '') NOT ILIKE '%53.07%'
                    AND EXISTS (
                        SELECT 1 FROM expediente_assignments ea
                        WHERE ea.expediente_id = e.id AND ea.user_id = ANY($${uIdx}::int[])
                          AND EXISTS (SELECT 1 FROM documents dany WHERE dany.expediente_id = e.id)
                          AND NOT EXISTS (
                              SELECT 1 FROM documents dother
                              WHERE dother.expediente_id = e.id
                                AND dother.user_id IS NOT NULL
                                AND dother.user_id <> ALL($${uIdx}::int[])
                          )
                    )
                )
            )`);
        } else {
            conds.push(`EXISTS (SELECT 1 FROM documents dany WHERE dany.expediente_id = e.id)`);
        }

        if (subFilter && subFilter !== 'all') {
            params.push(`%${subFilter}%`);
            conds.push(`COALESCE(e.subserie, '') ILIKE $${params.length}`);
        }
        if (term) {
            params.push(`%${term}%`);
            const tIdx = params.length;
            conds.push(`(
                COALESCE(e.expediente_code, '') ILIKE $${tIdx}
                OR COALESCE(e.title, '') ILIKE $${tIdx}
                OR COALESCE(e.metadata_values::text, '') ILIKE $${tIdx}
                OR COALESCE(e.box_id, '') ILIKE $${tIdx}
                OR EXISTS (
                    SELECT 1 FROM documents dt
                    WHERE dt.expediente_id = e.id
                      AND COALESCE(dt.metadata_values::text, '') ILIKE $${tIdx}
                )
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
            if (targetUserId !== 'all' && effectiveUserIds.length > 0) {
                docParams.push(effectiveUserIds);
                userDocClause = `AND (
                    d.user_id = ANY($2::int[])
                    OR (
                        NOT EXISTS (SELECT 1 FROM documents d2 WHERE d2.expediente_id = d.expediente_id AND d2.user_id = ANY($2::int[]))
                        AND NOT EXISTS (SELECT 1 FROM expedientes exb WHERE exb.id = d.expediente_id AND COALESCE(exb.subserie, '') ILIKE '%53.07%')
                    )
                )`;
            }
            const dRes = await pool.query(`
                SELECT d.id, d.expediente_id, d.user_id, u.full_name AS author_name,
                       d.filename, d.path, d.typology_name,
                       d.document_date, d.created_at, d.page_count, d.custom_folios, d.metadata_values
                FROM documents d
                LEFT JOIN users u ON u.id = d.user_id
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

        const boxMetaRes = await pool.query('SELECT * FROM archive_boxes').catch(() => ({ rows: [] }));
        const boxMetaMap = new Map((boxMetaRes.rows || []).map(b => [String(b.box_code).trim(), b]));

        const vcfgRes = expIds.length > 0
            ? await pool.query('SELECT * FROM virtual_folder_configs WHERE expediente_id = ANY($1::int[])', [expIds]).catch(() => ({ rows: [] }))
            : { rows: [] };
        const vcfgMap = new Map((vcfgRes.rows || []).map(r => [String(r.vkey), r]));

        const folderLabels = [];
        const seriesSet = new Map();
        const boxesAgg = new Map();
        const activeSplitMode = noteSplitReq === 'exacta' ? 'exacta' : 'programa';

        const registerFolderLabels = (unitCfg, unitDocs, orgCtx, trdCtx, identStr) => {
            const cleanBox = String(unitCfg.box_id || '').trim();
            if (boxFilter && boxFilter !== 'all') {
                if (boxFilter === '__SIN_CAJA__' && cleanBox !== '') return;
                if (boxFilter !== '__SIN_CAJA__' && cleanBox !== boxFilter) return;
            }

            const folders = computeExpedienteFolders(unitCfg, unitDocs, defaultMaxFolios);
            folders.forEach((fld, fIdx) => {
                const posVal = unitCfg.box_position ? (Number(unitCfg.box_position) + fIdx) : '';
                const keyPrefix = unitCfg.virtual_key || `EXP_${unitCfg.id}`;
                const labelObj = {
                    key: `${keyPrefix}_C_${fld.carpeta_no}`,
                    virtual_key: unitCfg.virtual_key || null,
                    is_virtual_note: Boolean(unitCfg.virtual_key),
                    note_key: unitCfg.note_key || null,
                    note_label: unitCfg.note_label || null,
                    author_user_id: unitCfg.author_user_id || null,
                    author_name: unitCfg.author_name || '',
                    expediente_id: unitCfg.id,
                    expediente_code: unitCfg.expediente_code || '',
                    sede: orgCtx.sede,
                    cod_sede: orgCtx.regCode,
                    unidad_administrativa: orgCtx.unidad,
                    cod_unidad: orgCtx.codUnidad,
                    oficina_productora: orgCtx.ofiName,
                    cod_oficina: orgCtx.codOficina,
                    series_name: trdCtx.series_name,
                    series_code: trdCtx.series_code,
                    subseries_name: trdCtx.subseries_name,
                    subseries_code: trdCtx.subseries_code,
                    identificacion_expediente: identStr,
                    fecha_inicial: fld.fecha_inicial || '',
                    fecha_final: fld.fecha_final || '',
                    folio_del: fld.folio_del,
                    folio_al: fld.folio_al,
                    carpeta_no: fld.carpeta_no,
                    carpeta_total: fld.carpeta_total,
                    transfer_nut: unitCfg.transfer_nut || '',
                    transfer_year: unitCfg.transfer_year || '',
                    box_id: cleanBox,
                    box_position: posVal,
                    info_classification: unitCfg.info_classification || '',
                    max_folios_per_folder: unitCfg.max_folios_per_folder || defaultMaxFolios,
                    doc_count: unitDocs.length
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
                            expedientes_count: new Set(),
                            responsables_set: new Set()
                        });
                    }
                    const b = boxesAgg.get(cleanBox);
                    b.total_folders += 1;
                    b.expedientes_count.add(keyPrefix);
                    if (labelObj.author_name && String(labelObj.author_name).includes('/')) {
                        b.responsables_set.add(String(labelObj.author_name).trim());
                    }
                    if (labelObj.series_name) b.series_set.add(labelObj.series_name);
                    if (labelObj.series_code) b.series_codes.add(labelObj.series_code);
                    if (labelObj.subseries_name) b.subseries_set.add(labelObj.subseries_name);
                    if (labelObj.subseries_code) b.subseries_codes.add(labelObj.subseries_code);
                    if (labelObj.fecha_inicial) b.dates.push(labelObj.fecha_inicial);
                    if (labelObj.fecha_final) b.dates.push(labelObj.fecha_final);
                }
            });
        };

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

            const orgCtx = {
                sede: org.regional_name || 'REGIONAL SANTANDER',
                regCode,
                unidad: org.center_name || 'CENTRO INDUSTRIAL DE MANTENIMIENTO INTEGRAL',
                codUnidad,
                ofiName,
                codOficina
            };

            const rawTrd = String(exp.subserie || '').trim();
            const derivedSeriesCode = exp.series_code || (rawTrd.includes('.') && rawTrd.includes('-') ? rawTrd.replace(/\.\d+$/, '') : rawTrd);
            const hasSub = Boolean(exp.subseries_name || (exp.subseries_code && exp.subseries_code !== derivedSeriesCode));
            const cleanSubCode = hasSub ? (exp.subseries_code || rawTrd) : '';
            const cleanSubName = hasSub ? (exp.subseries_name || cleanSubCode) : '';

            const trdCtx = {
                series_name: exp.series_name || derivedSeriesCode,
                series_code: derivedSeriesCode,
                subseries_name: cleanSubName,
                subseries_code: cleanSubCode
            };

            if (rawTrd && !seriesSet.has(rawTrd)) {
                seriesSet.set(rawTrd, { code: rawTrd, name: cleanSubName || exp.series_name || rawTrd });
            }

            const docs = docsByExp.get(exp.id) || [];
            const shouldSplit = docs.length > 0 && noteSplitReq !== 'none' && (
                noteSplitReq === 'programa' ||
                noteSplitReq === 'exacta' ||
                isBienestarNoteSubserie(rawTrd || cleanSubName, exp.series_name)
            );

            if (shouldSplit) {
                const vGroups = groupDocumentsByUserAndNote(docs, exp.id, activeSplitMode);
                for (const vg of vGroups) {
                    if (virtualKeyFilter && vg.virtualKey !== virtualKeyFilter) continue;
                    const vcfg = vcfgMap.get(vg.virtualKey) || null;
                    const vIdent = buildVirtualNoteIdentification(exp.title, vg.noteLabel, vg.authorName, includeAuthorLabel);
                    const identWithCode = [vIdent, exp.expediente_code].filter(Boolean).join(' · ');

                    registerFolderLabels({
                        ...exp,
                        virtual_key: vg.virtualKey,
                        note_key: vg.noteKey,
                        note_label: vg.noteLabel,
                        author_user_id: vg.userId,
                        author_name: vg.authorName,
                        box_id: vcfg?.box_id ?? '',
                        box_position: vcfg?.box_position ?? null,
                        info_classification: vcfg?.info_classification ?? '',
                        transfer_nut: vcfg?.transfer_nut ?? exp.transfer_nut ?? '',
                        transfer_year: vcfg?.transfer_year ?? exp.transfer_year ?? '',
                        max_folios_per_folder: vcfg?.max_folios_per_folder || exp.max_folios_per_folder || defaultMaxFolios,
                        custom_folders_json: vcfg?.custom_folders_json || null
                    }, vg.docs, orgCtx, trdCtx, identWithCode);
                }
            } else {
                if (virtualKeyFilter) continue;
                const ident = buildExpedienteIdentificacion(exp.title, exp.metadata_values, exp.expediente_code);
                registerFolderLabels(exp, docs, orgCtx, trdCtx, ident);
            }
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
                expedientes_en_caja: b.expedientes_count.size,
                responsables: Array.from(b.responsables_set).join(' / ')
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

// PUT /api/rotulos/expediente/:id — Guardar ajustes de Caja, Posición, Clasificación, Tope o Carpetas manuales (expediente real o sub-carpeta virtual por Nota Adicional)
router.put('/expediente/:id', async (req, res) => {
    try {
        const expId = parseInt(req.params.id, 10);
        if (!Number.isFinite(expId)) return res.status(400).json({ error: 'ID inválido' });
        const {
            virtual_key,
            note_key,
            note_label,
            author_user_id,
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
        const customJson = Array.isArray(custom_folders) ? JSON.stringify(custom_folders) : null;

        if (virtual_key) {
            await pool.query(`
                INSERT INTO virtual_folder_configs (
                    vkey, expediente_id, user_id, note_key, note_label,
                    box_id, box_position, info_classification, transfer_nut, transfer_year,
                    max_folios_per_folder, custom_folders_json, updated_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11, 200), $12, CURRENT_TIMESTAMP)
                ON CONFLICT (vkey) DO UPDATE SET
                    box_id = COALESCE($6, virtual_folder_configs.box_id),
                    box_position = $7,
                    info_classification = $8,
                    transfer_nut = COALESCE($9, virtual_folder_configs.transfer_nut),
                    transfer_year = COALESCE($10, virtual_folder_configs.transfer_year),
                    max_folios_per_folder = COALESCE($11, virtual_folder_configs.max_folios_per_folder),
                    custom_folders_json = $12,
                    updated_at = CURRENT_TIMESTAMP
            `, [
                String(virtual_key),
                expId,
                Number(author_user_id) || Number(req.user?.id) || null,
                String(note_key || 'GENERAL'),
                String(note_label || ''),
                box_id !== undefined ? String(box_id).trim() : null,
                Number.isFinite(posInt) ? posInt : null,
                info_classification !== undefined ? String(info_classification).trim().toUpperCase() : null,
                transfer_nut !== undefined ? String(transfer_nut).trim() : null,
                transfer_year !== undefined ? String(transfer_year).trim() : null,
                maxFolInt,
                customJson
            ]);
        } else {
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
                customJson,
                expId
            ]);
        }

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

// POST /api/rotulos/batch-update — Aplicar Clasificación / NUT / Auto-Empaque en Cajas (soporta expedientes reales y sub-carpetas virtuales por Nota Adicional)
router.post('/batch-update', async (req, res) => {
    const {
        expediente_ids = [],
        virtual_items = [],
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
    const cleanVirtuals = [];
    const seenV = new Set();
    for (const vi of (Array.isArray(virtual_items) ? virtual_items : [])) {
        if (vi && vi.virtual_key && !seenV.has(vi.virtual_key)) {
            seenV.add(vi.virtual_key);
            cleanVirtuals.push(vi);
        }
    }

    if (cleanIds.length === 0 && cleanVirtuals.length === 0) {
        return res.status(400).json({ error: 'Seleccione al menos una carpeta o expediente.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        if (cleanIds.length > 0) {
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
        }

        for (const vi of cleanVirtuals) {
            await client.query(`
                INSERT INTO virtual_folder_configs (
                    vkey, expediente_id, user_id, note_key, note_label,
                    info_classification, transfer_nut, transfer_year, max_folios_per_folder, updated_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, 200), CURRENT_TIMESTAMP)
                ON CONFLICT (vkey) DO UPDATE SET
                    info_classification = CASE WHEN $10::boolean THEN $6 ELSE virtual_folder_configs.info_classification END,
                    transfer_nut = CASE WHEN $11::boolean THEN $7 ELSE virtual_folder_configs.transfer_nut END,
                    transfer_year = CASE WHEN $12::boolean THEN $8 ELSE virtual_folder_configs.transfer_year END,
                    max_folios_per_folder = COALESCE($9, virtual_folder_configs.max_folios_per_folder),
                    updated_at = CURRENT_TIMESTAMP
            `, [
                String(vi.virtual_key),
                Number(vi.expediente_id),
                Number(vi.author_user_id) || null,
                String(vi.note_key || 'GENERAL'),
                String(vi.note_label || ''),
                info_classification !== undefined ? String(info_classification).toUpperCase() : '',
                transfer_nut !== undefined ? String(transfer_nut).trim() : '',
                transfer_year !== undefined ? String(transfer_year).trim() : '',
                (max_folios_per_folder !== undefined && Number(max_folios_per_folder) >= 10) ? parseInt(max_folios_per_folder, 10) : null,
                info_classification !== undefined,
                transfer_nut !== undefined,
                transfer_year !== undefined
            ]);
        }

        let boxesCreated = 0;
        const totalUnits = cleanIds.length + cleanVirtuals.length;

        if (auto_box) {
            const perBox = Math.max(1, parseInt(folders_per_box, 10) || 6);
            let curBoxNum = Math.max(1, parseInt(start_box, 10) || 1);
            let curPos = 1;
            const prefix = String(box_prefix || '').trim();
            const seenBoxes = new Set();

            const packItems = [];
            if (cleanIds.length > 0) {
                const folRes = await client.query(`
                    SELECT e.id, COALESCE(e.max_folios_per_folder, 200) AS max_f,
                           COALESCE(SUM(GREATEST(COALESCE(d.page_count, 1), 1)), 1)::int AS total_folios
                    FROM expedientes e
                    LEFT JOIN documents d ON d.expediente_id = e.id
                    WHERE e.id = ANY($1::int[])
                    GROUP BY e.id
                    ORDER BY COALESCE(e.subserie, '') ASC, e.id ASC
                `, [cleanIds]);
                for (const row of folRes.rows) {
                    packItems.push({
                        isVirtual: false,
                        id: row.id,
                        foldersNeeded: Math.max(1, Math.ceil(row.total_folios / Math.max(10, row.max_f)))
                    });
                }
            }
            for (const vi of cleanVirtuals) {
                packItems.push({
                    isVirtual: true,
                    virtual_key: vi.virtual_key,
                    expediente_id: Number(vi.expediente_id),
                    user_id: Number(vi.author_user_id) || null,
                    note_key: String(vi.note_key || 'GENERAL'),
                    note_label: String(vi.note_label || ''),
                    foldersNeeded: Math.max(1, Number(vi.folders_count) || 1)
                });
            }

            for (const item of packItems) {
                if (curPos > 1 && (curPos + item.foldersNeeded - 1 > perBox)) {
                    curBoxNum += 1;
                    curPos = 1;
                }
                const boxCode = prefix ? `${prefix}${curBoxNum}` : String(curBoxNum);
                if (item.isVirtual) {
                    await client.query(`
                        INSERT INTO virtual_folder_configs (vkey, expediente_id, user_id, note_key, note_label, box_id, box_position, updated_at)
                        VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
                        ON CONFLICT (vkey) DO UPDATE SET
                            box_id = EXCLUDED.box_id,
                            box_position = EXCLUDED.box_position,
                            updated_at = CURRENT_TIMESTAMP
                    `, [item.virtual_key, item.expediente_id, item.user_id, item.note_key, item.note_label, boxCode, curPos]);
                } else {
                    await client.query('UPDATE expedientes SET box_id = $1, box_position = $2 WHERE id = $3', [boxCode, curPos, item.id]);
                }

                if (!seenBoxes.has(boxCode)) {
                    seenBoxes.add(boxCode);
                    boxesCreated += 1;
                    await client.query(`
                        INSERT INTO archive_boxes (box_code, max_folders)
                        VALUES ($1, $2)
                        ON CONFLICT (box_code) DO UPDATE SET max_folders = EXCLUDED.max_folders
                    `, [boxCode, perBox]);
                }
                curPos += item.foldersNeeded;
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
                ? `Empaque completado: ${totalUnits} carpeta(s)/expediente(s) organizados en ${boxesCreated} caja(s).`
                : `${totalUnits} carpeta(s)/expediente(s) actualizados correctamente.`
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
