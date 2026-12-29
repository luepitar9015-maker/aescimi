const express = require('express');
const router = express.Router();
const db = require('../database');
const multer = require('multer');
const xlsx = require('xlsx');
const fs = require('fs');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const { encryptSecret } = require('../utils/cryptoVault');

const upload = multer({ dest: 'uploads/temp/' });

// Todas las rutas TRD requieren autenticación
router.use(requireAuth);

// Solo administradores pueden modificar estructura/TRD
const ADMIN_WRITE_PATHS = [
    '/upload', '/update-upload', '/series', '/subseries', '/typology',
    '/hierarchy', '/metadata-labels',
];

const trdResponseCache = new Map();
const TRD_CACHE_TTL_MS = 120000; // 2 min

function getTrdCache(key) {
    const hit = trdResponseCache.get(key);
    if (hit && (Date.now() - hit.ts) < TRD_CACHE_TTL_MS) return hit.payload;
    return null;
}

function setTrdCache(key, payload) {
    if (trdResponseCache.size > 200) trdResponseCache.clear();
    trdResponseCache.set(key, { payload, ts: Date.now() });
}

function invalidateTrdCache() {
    trdResponseCache.clear();
}

router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
            invalidateTrdCache();
        }
    });
    return requireAdmin(req, res, next);
});

// GET Template for Mass Upload
router.get('/template', (req, res) => {
    const wb = xlsx.utils.book_new();

    // Sheet 1: TRD_Datos
    const headers = ['Codigo_Serie', 'Nombre_Serie', 'Codigo_Subserie', 'Nombre_Subserie', 'Nombre_Tipologia', 'Etapa'];
    const examples = [
        ['100', 'ADMINISTRACION Y PLANEACION', '', '', 'Acta de Comité', ''],
        ['100', 'ADMINISTRACION Y PLANEACION', '', '', 'Informe de Gestión', ''],
        ['37', 'HISTORIAS ACADEMICAS', '', '', 'DOCUMENTO DE IDENTIDAD VIGENTE', '1. Ingreso'],
        ['37', 'HISTORIAS ACADEMICAS', '', '', 'CONSTANCIA DE RECONOCIMIENTO PARA PENSION DE SOBREVIVIENTES', '2. Ejecución'],
        ['37', 'HISTORIAS ACADEMICAS', '', '', 'DOCUMENTO DE IDENTIDAD EN CASO DE CAMBIO DEL MISMO', '3. Certificación'],
        ['200', 'GESTION DOCUMENTAL', '200.1', 'ARCHIVO DE GESTION', 'Expediente de Personal', ''],
        ['200', 'GESTION DOCUMENTAL', '200.2', 'CORRESPONDENCIA', 'Memorando', ''],
        ['300', 'TALENTO HUMANO', '', '', 'Hoja de Vida', ''],
    ];
    const ws = xlsx.utils.aoa_to_sheet([headers, ...examples]);
    ws['!cols'] = [{ wch: 18 }, { wch: 42 }, { wch: 18 }, { wch: 42 }, { wch: 45 }, { wch: 22 }];
    xlsx.utils.book_append_sheet(wb, ws, 'TRD_Datos');

    // Sheet 2: Instrucciones
    const instrucciones = [
        ['INSTRUCCIONES PARA DILIGENCIAR LA PLANTILLA TRD'],
        [''],
        ['COLUMNA', 'DESCRIPCION', 'OBLIGATORIO', 'EJEMPLO'],
        ['Codigo_Serie', 'Código único de la Serie documental', 'SI', '100'],
        ['Nombre_Serie', 'Nombre completo de la Serie', 'SI', 'ADMINISTRACION Y PLANEACION'],
        ['Codigo_Subserie', 'Código de Subserie. DEJAR EN BLANCO si la Serie es Simple', 'NO', '200.1'],
        ['Nombre_Subserie', 'Nombre de Subserie. DEJAR EN BLANCO si la Serie es Simple', 'NO', 'ARCHIVO DE GESTION'],
        ['Nombre_Tipologia', 'Nombre de la Tipología Documental', 'SI', 'Acta de Reunión'],
        ['Etapa', 'Etapa documental a la que pertenece la tipología (ej. 1. Ingreso, 2. Ejecución, 3. Certificación)', 'NO', '1. Ingreso'],
        [''],
        ['REGLAS:'],
        ['1. Cada fila = una Tipología Documental.'],
        ['2. Serie Simple (sin Subseries): deje Codigo_Subserie y Nombre_Subserie en BLANCO.'],
        ['3. Serie Compleja (con Subseries): repita el Codigo_Serie/Nombre_Serie para cada fila.'],
        ['4. No modifique los nombres de columnas en la hoja TRD_Datos.'],
        ['5. Diligenciar en la hoja TRD_Datos, no aquí.'],
    ];
    const wsInstr = xlsx.utils.aoa_to_sheet(instrucciones);
    wsInstr['!cols'] = [{ wch: 20 }, { wch: 60 }, { wch: 14 }, { wch: 32 }];
    xlsx.utils.book_append_sheet(wb, wsInstr, 'Instrucciones');

    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename="Plantilla_Carga_TRD.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
});


// POST Mass Upload TRD
router.post('/upload', upload.single('file'), (req, res) => {
    const { dependency_id } = req.body;
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (!dependency_id) return res.status(400).json({ error: 'Dependency ID required' });

    try {
        const workbook = xlsx.readFile(req.file.path);
        const sheetName = workbook.SheetNames[0];
        const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

        // Get dependency codes once
        db.get("SELECT regional_code, section_code, subsection_code FROM organization_structure WHERE id = ?", [dependency_id], async (err, org) => {
            if (err || !org) {
                fs.unlinkSync(req.file.path);
                return res.status(500).json({ error: "Dependency not found" });
            }

            const regCode = org.regional_code || "68";
            const depCode = org.subsection_code || org.section_code || "DEP";

            const processRow = async (row) => {
                const rawSeriesCode = row['Codigo_Serie'];
                const seriesName = row['Nombre_Serie'];
                const rawSubseriesCode = row['Codigo_Subserie'];
                const subseriesName = row['Nombre_Subserie'];
                const typologyName = row['Nombre_Tipologia'];
                const stageName = row['Etapa'] || row['stage'] || null;

                if (!rawSeriesCode || !seriesName) return;

                // Format codes: REGIONAL.DEP-CODE
                const depPrefix = `${regCode}.${depCode}-`;
                const seriesCode = `${depPrefix}${rawSeriesCode}`;
                const subseriesCode = rawSubseriesCode ? (rawSubseriesCode.includes('-') ? rawSubseriesCode : `${depPrefix}${rawSubseriesCode}`) : null;

                return new Promise((resolve, reject) => {
                    // 1. Find or Create Series
                    db.get("SELECT id FROM trd_series WHERE series_code = ? AND dependency_id = ?", [seriesCode, dependency_id], (err, row) => {
                        if (err) return reject(err);

                        let seriesId;
                        const nextStep = (sId) => {
                            seriesId = sId;

                            // 2. Handle Subseries
                            if (subseriesCode && subseriesName) {
                                db.get("SELECT id FROM trd_subseries WHERE subseries_code = ? AND series_id = ?", [subseriesCode, seriesId], (err, row) => {
                                    if (err) return reject(err);

                                    const handleTypology = (subId) => {
                                        if (typologyName) {
                                            db.run("INSERT INTO trd_typologies (series_id, subseries_id, typology_name, stage) VALUES (?, ?, ?, ?)",
                                                [null, subId, typologyName, stageName], (err) => {
                                                    if (err) console.error("Error inserting typology:", err);
                                                    resolve();
                                                });
                                        } else {
                                            resolve();
                                        }
                                    };

                                    if (row) {
                                        handleTypology(row.id);
                                    } else {
                                        db.run("INSERT INTO trd_subseries (series_id, subseries_code, subseries_name) VALUES (?, ?, ?)",
                                            [seriesId, subseriesCode, subseriesName], function (err) {
                                                if (err) return reject(err);
                                                handleTypology(this.lastID);
                                            });
                                    }
                                });
                            } else {
                                // 3. Handle Simple Series Typology
                                if (typologyName) {
                                    db.run("INSERT INTO trd_typologies (series_id, subseries_id, typology_name, stage) VALUES (?, ?, ?, ?)",
                                        [seriesId, null, typologyName, stageName], (err) => {
                                            if (err) console.error("Error inserting typology:", err);
                                            resolve();
                                        });
                                } else {
                                    resolve();
                                }
                            }
                        };

                        if (row) {
                            nextStep(row.id);
                        } else {
                            db.run("INSERT INTO trd_series (dependency_id, series_code, series_name) VALUES (?, ?, ?)",
                                [dependency_id, seriesCode, seriesName], function (err) {
                                    if (err) return reject(err);
                                    nextStep(this.lastID);
                                });
                        }
                    });
                });
            };

            for (const row of data) {
                await processRow(row);
            }
            fs.unlinkSync(req.file.path);
            res.json({ message: 'Carga masiva completada exitosamente' });
        });

    } catch (err) {
        console.error("Error processing Excel:", err);
        return res.status(500).json({ error: 'Failed to process file' });
    }
});

// POST Update TRD (REPLACE ALL - deletes existing then re-imports from Excel)
router.post('/update-upload', upload.single('file'), (req, res) => {
    const { dependency_id } = req.body;
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (!dependency_id) return res.status(400).json({ error: 'Dependency ID required' });

    try {
        const workbook = xlsx.readFile(req.file.path);
        const sheetName = workbook.SheetNames[0];
        const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

        // Step 1: Delete all existing TRD for this dependency (cascade)
        db.serialize(() => {
            db.run(`DELETE FROM trd_typologies WHERE series_id IN (SELECT id FROM trd_series WHERE dependency_id = ?)
                    OR subseries_id IN (SELECT id FROM trd_subseries WHERE series_id IN (SELECT id FROM trd_series WHERE dependency_id = ?))`,
                [dependency_id, dependency_id]);
            db.run("DELETE FROM trd_subseries WHERE series_id IN (SELECT id FROM trd_series WHERE dependency_id = ?)", [dependency_id]);
            db.run("DELETE FROM trd_series WHERE dependency_id = ?", [dependency_id], async (err) => {
                if (err) {
                    fs.unlinkSync(req.file.path);
                    return res.status(500).json({ error: 'Error limpiando TRD anterior: ' + err.message });
                }

                // Get dependency codes
                db.get("SELECT regional_code, section_code, subsection_code FROM organization_structure WHERE id = ?", [dependency_id], async (err, org) => {
                    if (err || !org) {
                        fs.unlinkSync(req.file.path);
                        return res.status(500).json({ error: "Dependency not found" });
                    }
                    const regCode = org.regional_code || "68";
                    const depCode = org.subsection_code || org.section_code || "DEP";

                    // Step 2: Re-import from Excel (same logic as /upload)
                    const processRow = async (row) => {
                        const rawSeriesCode = row['Codigo_Serie'];
                        const seriesName = row['Nombre_Serie'];
                        const rawSubseriesCode = row['Codigo_Subserie'];
                        const subseriesName = row['Nombre_Subserie'];
                        const typologyName = row['Nombre_Tipologia'];
                        const stageName = row['Etapa'] || row['stage'] || null;
                        if (!rawSeriesCode || !seriesName) return;

                        const depPrefix = `${regCode}.${depCode}-`;
                        const seriesCode = `${depPrefix}${rawSeriesCode}`;
                        const subseriesCode = rawSubseriesCode ? (rawSubseriesCode.includes('-') ? rawSubseriesCode : `${depPrefix}${rawSubseriesCode}`) : null;

                        return new Promise((resolve, reject) => {
                            db.get("SELECT id FROM trd_series WHERE series_code = ? AND dependency_id = ?", [seriesCode, dependency_id], (err, row) => {
                                if (err) return reject(err);
                                const nextStep = (sId) => {
                                    if (subseriesCode && subseriesName) {
                                        db.get("SELECT id FROM trd_subseries WHERE subseries_code = ? AND series_id = ?", [subseriesCode, sId], (err, sRow) => {
                                            if (err) return reject(err);
                                            const handleTypology = (subId) => {
                                                if (typologyName) {
                                                    db.run("INSERT INTO trd_typologies (series_id, subseries_id, typology_name, stage) VALUES (?, ?, ?, ?)",
                                                        [null, subId, typologyName, stageName], () => resolve());
                                                } else { resolve(); }
                                            };
                                            if (sRow) { handleTypology(sRow.id); }
                                            else {
                                                db.run("INSERT INTO trd_subseries (series_id, subseries_code, subseries_name) VALUES (?, ?, ?)",
                                                    [sId, subseriesCode, subseriesName], function (err) {
                                                        if (err) return reject(err);
                                                        handleTypology(this.lastID);
                                                    });
                                            }
                                        });
                                    } else {
                                        if (typologyName) {
                                            db.run("INSERT INTO trd_typologies (series_id, subseries_id, typology_name, stage) VALUES (?, ?, ?, ?)",
                                                [sId, null, typologyName, stageName], () => resolve());
                                        } else { resolve(); }
                                    }
                                };
                                if (row) { nextStep(row.id); }
                                else {
                                    db.run("INSERT INTO trd_series (dependency_id, series_code, series_name) VALUES (?, ?, ?)",
                                        [dependency_id, seriesCode, seriesName], function (err) {
                                            if (err) return reject(err);
                                            nextStep(this.lastID);
                                        });
                                }
                            });
                        });
                    };

                    for (const row of data) { await processRow(row); }
                    fs.unlinkSync(req.file.path);
                    res.json({ message: `TRD actualizada exitosamente. ${data.length} filas procesadas.` });
                });
            });
        });
    } catch (err) {
        console.error("Error processing Excel:", err);
        return res.status(500).json({ error: 'Failed to process file' });
    }
});

// Get typologies by subseries OR series name (smart search)
router.get('/by-subseries', (req, res) => {
    const { subserie } = req.query;
    if (!subserie) return res.status(400).json({ error: 'Subserie required' });
    const like = `%${subserie}%`;

    // Search typologies attached to matching SUBSERIES
    const q1 = `
        SELECT t.id, t.typology_name as name, t.stage, t.series_id, t.subseries_id,
               s.subseries_name as subseries_name, sr.series_name as series_name
        FROM trd_typologies t
        LEFT JOIN trd_subseries s ON t.subseries_id = s.id
        LEFT JOIN trd_series sr ON (t.series_id = sr.id OR s.series_id = sr.id)
        WHERE s.subseries_name ILIKE ? OR s.subseries_code ILIKE ?
        ORDER BY t.id ASC
    `;
    // Search typologies attached DIRECTLY to series (simple series, no subserie)
    const q2 = `
        SELECT t.id, t.typology_name as name, t.stage, t.series_id, t.subseries_id,
               NULL as subseries_name, sr.series_name as series_name
        FROM trd_typologies t
        JOIN trd_series sr ON t.series_id = sr.id
        WHERE t.subseries_id IS NULL
          AND (sr.series_name ILIKE ? OR sr.series_code ILIKE ?)
        ORDER BY t.id ASC
    `;

    db.all(q1, [like, like], (err, rows1) => {
        if (err) return res.status(500).json({ error: err.message });
        db.all(q2, [like, like], (err, rows2) => {
            if (err) return res.status(500).json({ error: err.message });
            const combined = [...rows1, ...rows2];
            res.json({ data: combined });
        });
    });
});

// GET all subseries (flat list) for selectors - now including Simple Series (series without subseries)
router.get('/subseries/all', (req, res) => {
    const isAdmin = !req.user || req.user.role === 'admin' || req.user.role === 'superadmin';
    const subCacheKey = isAdmin ? 'subseries:all:admin' : `subseries:all:user:${req.user.id}`;
    if (req.query.refresh !== '1') {
        const cached = getTrdCache(subCacheKey);
        if (cached) return res.json(cached);
    }
    const query = `
        SELECT 
            'subseries' as type,
            sub.id, 
            sub.series_id as parent_series_id,
            sub.subseries_code, 
            sub.subseries_name, 
            sub.metadata_labels, 
            s.series_code, 
            s.series_name, 
            s.metadata_labels as series_labels, 
            d.section_name, 
            d.subsection_name,
            d.regional_code,
            d.center_code,
            d.section_code,
            d.subsection_code
        FROM trd_subseries sub
        JOIN trd_series s ON sub.series_id = s.id
        LEFT JOIN organization_structure d ON s.dependency_id = d.id
        
        UNION ALL
        
        SELECT 
            'series' as type,
            s.id, 
            s.id as parent_series_id,
            s.series_code as subseries_code, 
            s.series_name as subseries_name, 
            s.metadata_labels, 
            s.series_code, 
            s.series_name, 
            s.metadata_labels as series_labels, 
            d.section_name, 
            d.subsection_name,
            d.regional_code,
            d.center_code,
            d.section_code,
            d.subsection_code
        FROM trd_series s
        LEFT JOIN organization_structure d ON s.dependency_id = d.id
        
        ORDER BY subseries_code ASC
    `;

    if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
        const allowedQ = `
            SELECT series_id, subseries_id FROM user_trd_permissions 
            WHERE user_id = $1 AND can_view = 1
        `;
        db.all(allowedQ, [req.user.id], (err, perms) => {
            if (err) return res.status(500).json({ error: err.message });
            if (!perms || perms.length === 0) return res.json({ data: [] });

            const seriesIds = perms.map(p => Number(p.series_id)).filter(Boolean);
            const subseriesIds = perms.map(p => Number(p.subseries_id)).filter(Boolean);
            const paramSeriesIds = seriesIds.length > 0 ? seriesIds : [-1];
            const paramSubseriesIds = subseriesIds.length > 0 ? subseriesIds : [-1];

            const finalWrapped = `
                SELECT * FROM (${query}) AS all_trd
                WHERE (parent_series_id = ANY($1::int[]))
                   OR (type = 'subseries' AND id = ANY($2::int[]))
                ORDER BY subseries_code ASC
            `;

            db.all(finalWrapped, [paramSeriesIds, paramSubseriesIds], (err, rows) => {
                if (err) return res.status(500).json({ error: err.message });
                handleRows(rows);
            });
        });
        return;
    }

    function handleRows(rows) {
        db.all("SELECT series_id, subseries_id, stage FROM trd_typologies WHERE stage IS NOT NULL AND TRIM(stage) != '' ORDER BY id ASC", [], (stageErr, stageRows) => {
            const stagesBySer = {};
            const stagesBySub = {};
            if (!stageErr && stageRows) {
                stageRows.forEach(sr => {
                    if (sr.subseries_id) {
                        if (!stagesBySub[sr.subseries_id]) stagesBySub[sr.subseries_id] = [];
                        if (!stagesBySub[sr.subseries_id].includes(sr.stage)) stagesBySub[sr.subseries_id].push(sr.stage);
                    } else if (sr.series_id) {
                        if (!stagesBySer[sr.series_id]) stagesBySer[sr.series_id] = [];
                        if (!stagesBySer[sr.series_id].includes(sr.stage)) stagesBySer[sr.series_id].push(sr.stage);
                    }
                });
            }

            const processed = rows.map(r => {
                let meta = null;
                try {
                    meta = r.metadata_labels ? JSON.parse(r.metadata_labels) : (r.series_labels ? JSON.parse(r.series_labels) : null);
                } catch (e) {
                    console.error("Error parsing metadata_labels:", e, r.id);
                }

                const trd_code = r.type === 'subseries' ? (r.subseries_code || '') : (r.series_code || '');

                let concat = '';
                if (trd_code.includes('.')) {
                    concat = trd_code;
                } else {
                    const reg = r.regional_code || '';
                    const ctr = r.center_code || '';
                    const sec = r.section_code || '';
                    const sub = r.subsection_code ? `.${r.subsection_code}` : '';
                    const prefixParts = [reg, ctr, sec].filter(Boolean);
                    const prefix = prefixParts.join('.');
                    if (prefix) concat = `${prefix}${sub}-${trd_code}`;
                    else concat = trd_code;
                }

                let bare = trd_code;
                if (bare.indexOf('-') !== -1) {
                    const parts = bare.split('-');
                    bare = parts[parts.length - 1];
                }
                if (bare.indexOf('.') !== -1) {
                    const parts = bare.split('.');
                    bare = parts[parts.length - 1];
                }

                const available_stages = r.type === 'subseries'
                    ? (stagesBySub[r.id] || [])
                    : (stagesBySer[r.id] || []);

                return {
                    ...r,
                    metadata_labels: meta,
                    concatenated_code: concat,
                    bare_code: bare,
                    available_stages
                };
            });
            const payload = { data: processed };
            setTrdCache(subCacheKey, payload);
            res.json(payload);
        });
    };

    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        handleRows(rows);
    });
});

// GET all typologies for an expediente (searches BOTH subseries AND series name/code)
router.get('/typologies-for-expediente', (req, res) => {
    const { subserie, series } = req.query;
    const results = [];

    const sendResult = () => {
        // Attach 1-based consecutive TRD order within each series/subseries
        const groupCounters = {};
        results.forEach(item => {
            const key = item.subseries_id ? `sub_${item.subseries_id}` : `ser_${item.series_id}`;
            groupCounters[key] = (groupCounters[key] || 0) + 1;
            item.trd_order = groupCounters[key];
        });

        // If non-admin user, check user_trd_permissions for allowed_stages
        if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin' && results.length > 0) {
            const seriesIds = [...new Set(results.map(r => r.series_id).filter(Boolean))];
            const subseriesIds = [...new Set(results.map(r => r.subseries_id).filter(Boolean))];
            db.all(
                `SELECT series_id, subseries_id, allowed_stages 
                 FROM user_trd_permissions 
                 WHERE user_id = ? AND can_view = 1`,
                [req.user.id],
                (permErr, permRows) => {
                    let userAllowedStages = null;
                    if (!permErr && permRows && permRows.length > 0) {
                        const matchingPerms = permRows.filter(p =>
                            (p.series_id && seriesIds.includes(p.series_id)) ||
                            (p.subseries_id && subseriesIds.includes(p.subseries_id))
                        );
                        if (matchingPerms.length > 0) {
                            const stagesSet = new Set();
                            let hasUnrestricted = false;
                            matchingPerms.forEach(p => {
                                if (!p.allowed_stages) {
                                    hasUnrestricted = true;
                                } else {
                                    try {
                                        const parsed = JSON.parse(p.allowed_stages);
                                        if (Array.isArray(parsed) && parsed.length > 0) {
                                            parsed.forEach(st => stagesSet.add(st));
                                        } else {
                                            hasUnrestricted = true;
                                        }
                                    } catch {
                                        stagesSet.add(p.allowed_stages);
                                    }
                                }
                            });
                            if (!hasUnrestricted && stagesSet.size > 0) {
                                userAllowedStages = Array.from(stagesSet);
                            }
                        }
                    }
                    res.json({ data: results, allowed_stages: userAllowedStages });
                }
            );
            return;
        }

        res.json({ data: results, allowed_stages: null });
    };

    // Query 1: match by subserie code or name (including Regional Rel. Corporativas alias 68.681040-* <-> 68.681080-*)
    if (subserie) {
        const exact = subserie;
        const aliasExact = String(subserie).replace(/^68\.(?:681040|1080)-/i, '68.681080-');
        const like = `%${subserie}%`;
        const endsWith = `%-${subserie}`;
        const endsWithDot = `%.${subserie}`;

        db.all(`
            SELECT t.id, t.typology_name as name, t.stage, t.onbase_name, t.series_id, t.subseries_id
            FROM trd_typologies t
            LEFT JOIN trd_subseries sub ON t.subseries_id = sub.id
            LEFT JOIN trd_series sr ON (sub.series_id = sr.id OR t.series_id = sr.id)
            WHERE sub.subseries_code = ? OR sub.subseries_code ILIKE ? OR sub.subseries_code ILIKE ? OR sub.subseries_name ILIKE ?
               OR sr.series_code = ? OR sr.series_code = ? OR sr.series_code ILIKE ? OR sr.series_code ILIKE ? OR sr.series_name ILIKE ?
            ORDER BY t.id ASC
        `, [exact, endsWith, endsWithDot, like, exact, aliasExact, endsWith, endsWithDot, like], (err, rows) => {
            if (!err && rows) rows.forEach(r => { if (!results.find(x => x.id === r.id)) results.push(r); });
            sendResult();
        });
    } else if (series) {
        const exact = series;
        const like = `%${series}%`;
        db.all(`
            SELECT t.id, t.typology_name as name, t.stage, t.onbase_name, t.series_id, t.subseries_id
            FROM trd_typologies t
            LEFT JOIN trd_series sr ON t.series_id = sr.id
            WHERE sr.series_code = ? OR sr.series_name ILIKE ?
            ORDER BY t.id ASC
        `, [exact, like], (err, rows) => {
            if (!err && rows) rows.forEach(r => results.push(r));
            sendResult();
        });
    } else {
        sendResult();
    }
});


// GET all typologies (fallback for unmatched expedientes)
router.get('/all-typologies', (req, res) => {
    const cacheKey = 'all-typologies';
    if (req.query.refresh !== '1') {
        const cached = getTrdCache(cacheKey);
        if (cached) return res.json(cached);
    }
    db.all(`
        SELECT t.id, t.typology_name as name, t.stage, t.onbase_name, t.series_id, t.subseries_id,
               sr.series_code, sr.series_name, sub.subseries_code, sub.subseries_name
        FROM trd_typologies t
        LEFT JOIN trd_series sr ON (t.series_id = sr.id)
        LEFT JOIN trd_subseries sub ON (t.subseries_id = sub.id)
        ORDER BY sr.series_code, sub.subseries_code, t.id ASC
    `, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        const groupCounters = {};
        (rows || []).forEach(item => {
            const key = item.subseries_id ? `sub_${item.subseries_id}` : `ser_${item.series_id}`;
            groupCounters[key] = (groupCounters[key] || 0) + 1;
            item.trd_order = groupCounters[key];
        });
        const payload = { data: rows };
        setTrdCache(cacheKey, payload);
        res.json(payload);
    });
});

// GET TRD tree for a specific dependency

router.get('/:dependencyId', (req, res) => {
    const { dependencyId } = req.params;
    const treeCacheKey = `tree:${dependencyId}`;
    if (req.query.refresh !== '1') {
        const cached = getTrdCache(treeCacheKey);
        if (cached) return res.json(cached);
    }

    // Complex query to fetch Series -> Subseries -> Typologies
    // This is a simplified fetch; in production/complex apps, separate queries or a good JOIN is needed.
    // For SQLite, we'll fetch series first, then attach subseries/typologies.

    const query = `
        SELECT 
            s.id as series_id, s.series_code, s.series_name, s.folder_hierarchy as series_hierarchy, s.metadata_labels as series_labels,
            sub.id as subseries_id, sub.subseries_code, sub.subseries_name, sub.folder_hierarchy as subseries_hierarchy, sub.metadata_labels as subseries_labels,
            t.id as typology_id, t.typology_name, t.stage as typology_stage, t.subseries_id as typ_sub_id, t.series_id as typ_ser_id
        FROM trd_series s
        LEFT JOIN trd_subseries sub ON s.id = sub.series_id
        LEFT JOIN trd_typologies t ON (t.series_id = s.id OR t.subseries_id = sub.id)
        WHERE s.dependency_id = ?
        ORDER BY s.series_code, sub.subseries_code, t.id ASC
    `;

    db.all(query, [dependencyId], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });

        // Transform flat JOIN data into Tree
        const trdTree = {};

        rows.forEach(row => {
            // Series Level
            if (!trdTree[row.series_id]) {
                trdTree[row.series_id] = {
                    id: row.series_id,
                    code: row.series_code,
                    name: row.series_name,
                    folder_hierarchy: row.series_hierarchy,
                    metadata_labels: row.series_labels,
                    subseries: {}, // Map for subseries
                    typologies: [] // Direct typologies (Simple Series)
                };
            }

            // Subseries Level
            if (row.subseries_id) {
                if (!trdTree[row.series_id].subseries[row.subseries_id]) {
                    trdTree[row.series_id].subseries[row.subseries_id] = {
                        id: row.subseries_id,
                        code: row.subseries_code,
                        name: row.subseries_name,
                        folder_hierarchy: row.subseries_hierarchy,
                        metadata_labels: row.subseries_labels,
                        typologies: []
                    };
                }

                // Typology attached to Subseries
                if (row.typology_id && row.typ_sub_id === row.subseries_id) {
                    trdTree[row.series_id].subseries[row.subseries_id].typologies.push({
                        id: row.typology_id,
                        name: row.typology_name,
                        stage: row.typology_stage || null
                    });
                }
            } else {
                // Typology attached directly to Series (Simple)
                if (row.typology_id && row.typ_ser_id === row.series_id) {
                    trdTree[row.series_id].typologies.push({
                        id: row.typology_id,
                        name: row.typology_name,
                        stage: row.typology_stage || null
                    });
                }
            }
        });

        // Convert Maps to Arrays for frontend
        const result = Object.values(trdTree).map(series => ({
            ...series,
            folder_hierarchy: series.folder_hierarchy ? JSON.parse(series.folder_hierarchy) : null,
            metadata_labels: series.metadata_labels ? JSON.parse(series.metadata_labels) : null,
            subseries: Object.values(series.subseries).map(sub => ({
                ...sub,
                folder_hierarchy: sub.folder_hierarchy ? JSON.parse(sub.folder_hierarchy) : null,
                metadata_labels: sub.metadata_labels ? JSON.parse(sub.metadata_labels) : null
            }))
        }));

        setTrdCache(treeCacheKey, result);
        res.json(result);
    });
});

// POST Create Series
router.post('/series', (req, res) => {
    const { dependency_id, code, name } = req.body;

    // Get dependency code to prefix
    db.get("SELECT regional_code, section_code, subsection_code FROM organization_structure WHERE id = ?", [dependency_id], (err, org) => {
        if (err || !org) return res.status(500).json({ error: "Dependency not found" });

        const regCode = org.regional_code || "68";
        const depCode = org.subsection_code || org.section_code || "DEP";
        const formattedCode = `${regCode}.${depCode}-${code}`;

        db.run(
            "INSERT INTO trd_series (dependency_id, series_code, series_name) VALUES (?, ?, ?)",
            [dependency_id, formattedCode, name],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ id: this.lastID, message: "Series Created", code: formattedCode });
            }
        );
    });
});

// POST Create Subseries
router.post('/subseries', (req, res) => {
    const { series_id, code, name } = req.body;

    // Get parent series code
    db.get("SELECT series_code FROM trd_series WHERE id = ?", [series_id], (err, series) => {
        if (err || !series) return res.status(500).json({ error: "Parent series not found" });

        const depPrefix = series.series_code.split('-')[0] + '-';
        const formattedCode = code.includes('-') ? code : `${depPrefix}${code}`;

        db.run(
            "INSERT INTO trd_subseries (series_id, subseries_code, subseries_name) VALUES (?, ?, ?)",
            [series_id, formattedCode, name],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ id: this.lastID, message: "Subseries Created", code: formattedCode });
            }
        );
    });
});

// POST Create Typology
router.post('/typology', (req, res) => {
    const { series_id, subseries_id, name, stage } = req.body;

    db.run(
        "INSERT INTO trd_typologies (series_id, subseries_id, typology_name, stage) VALUES (?, ?, ?, ?)",
        [series_id || null, subseries_id || null, name, stage || null],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ id: this.lastID, message: "Typology Created" });
        }
    );
});

// PUT Edit Series
router.put('/series/:id', (req, res) => {
    const { code, name } = req.body;
    db.run("UPDATE trd_series SET series_code = ?, series_name = ? WHERE id = ?",
        [code, name, req.params.id],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Serie actualizada' });
        });
});

// DELETE Series (cascade: subseries + typologies)
router.delete('/series/:id', (req, res) => {
    const id = req.params.id;
    db.serialize(() => {
        db.run("DELETE FROM trd_typologies WHERE series_id = ? OR subseries_id IN (SELECT id FROM trd_subseries WHERE series_id = ?)", [id, id]);
        db.run("DELETE FROM trd_subseries WHERE series_id = ?", [id]);
        db.run("DELETE FROM trd_series WHERE id = ?", [id], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Serie eliminada' });
        });
    });
});

// PUT Edit Subseries
router.put('/subseries/:id', (req, res) => {
    const { code, name } = req.body;
    db.run("UPDATE trd_subseries SET subseries_code = ?, subseries_name = ? WHERE id = ?",
        [code, name, req.params.id],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Subserie actualizada' });
        });
});

// DELETE Subseries (cascade: typologies)
router.delete('/subseries/:id', (req, res) => {
    const id = req.params.id;
    db.serialize(() => {
        db.run("DELETE FROM trd_typologies WHERE subseries_id = ?", [id]);
        db.run("DELETE FROM trd_subseries WHERE id = ?", [id], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Subserie eliminada' });
        });
    });
});

// PUT Edit Typology
router.put('/typology/:id', (req, res) => {
    const { name, onbase_name, stage } = req.body;
    db.run(
        "UPDATE trd_typologies SET typology_name = COALESCE(?, typology_name), onbase_name = COALESCE(?, onbase_name), stage = CASE WHEN ?::boolean THEN ? ELSE stage END WHERE id = ?",
        [
            name !== undefined ? name : null,
            onbase_name !== undefined ? onbase_name : null,
            stage !== undefined,
            stage || null,
            req.params.id
        ],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Tipología actualizada' });
        }
    );
});

// DELETE Typology (supports both singular and plural)
router.delete('/typology/:id', (req, res) => {
    const id = req.params.id;
    db.run("DELETE FROM trd_typologies WHERE id = ?", [id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Tipología eliminada' });
    });
});

router.delete('/typologies/:id', (req, res) => {
    const id = req.params.id;
    db.run("DELETE FROM trd_typologies WHERE id = ?", [id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Tipología eliminada' });
    });
});

// POST Update Hierarchy for Series or Subseries
router.post('/hierarchy', (req, res) => {
    const { type, id, hierarchy } = req.body; // type: 'series' | 'subseries'
    console.log('[TRD] POST /hierarchy - type:', type, 'id:', id, 'hierarchy:', JSON.stringify(hierarchy));
    if (!type || !id) return res.status(400).json({ error: 'Type and ID required' });

    const table = type === 'series' ? 'trd_series' : 'trd_subseries';
    const query = `UPDATE ${table} SET folder_hierarchy = ? WHERE id = ?`;

    db.run(query, [JSON.stringify(hierarchy), id], function (err) {
        if (err) {
            console.error('[TRD] Error updating hierarchy:', err);
            return res.status(500).json({ error: err.message });
        }
        console.log('[TRD] Hierarchy updated. Changes:', this.changes);
        res.json({ message: 'Jerarquía actualizada', changes: this.changes });
    });
});


// POST Update Metadata Labels for Series or Subseries
router.post('/metadata-labels', (req, res) => {
    const { type, id, labels } = req.body; // type: 'series' | 'subseries'
    if (!type || !id) return res.status(400).json({ error: 'Type and ID required' });

    const table = type === 'series' ? 'trd_series' : 'trd_subseries';
    const query = `UPDATE ${table} SET metadata_labels = ? WHERE id = ?`;

    db.run(query, [JSON.stringify(labels), id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Etiquetas de metadatos actualizadas' });
    });
});

// GET all series (flat list of series with dependency info — sin exponer onbase_pass)
router.get('/series/all', (req, res) => {
    const cacheKey = 'series:all';
    if (req.query.refresh !== '1') {
        const cached = getTrdCache(cacheKey);
        if (cached) return res.json(cached);
    }
    const query = `
        SELECT s.id, s.series_code, s.series_name, s.onbase_user, s.onbase_pass,
               d.section_name, d.subsection_name, d.section_code, d.subsection_code
        FROM trd_series s
        LEFT JOIN organization_structure d ON s.dependency_id = d.id
        ORDER BY s.series_code ASC
    `;
    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        const safe = (rows || []).map(({ onbase_pass, ...rest }) => ({
            ...rest,
            has_onbase_pass: Boolean(onbase_pass && String(onbase_pass).trim()),
        }));
        const payload = { data: safe };
        setTrdCache(cacheKey, payload);
        res.json(payload);
    });
});

// PUT update OnBase credentials for a series (solo admin, cifrado AES-256-GCM)
router.put('/series/:id/onbase', requireAdmin, (req, res) => {
    const { onbase_user, onbase_pass } = req.body || {};
    const rawPass = onbase_pass !== undefined ? String(onbase_pass || '').trim() : '';
    const encPass = rawPass && rawPass !== '********' ? encryptSecret(rawPass) : null;
    db.run(
        "UPDATE trd_series SET onbase_user = ?, onbase_pass = COALESCE(?, onbase_pass) WHERE id = ?",
        [onbase_user || null, encPass, req.params.id],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Credenciales OnBase de la serie actualizadas con éxito' });
        }
    );
});

module.exports = router;

