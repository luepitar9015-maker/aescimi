const express = require('express');
const router = express.Router();
const db = require('../database');
const xlsx = require('xlsx');
const { requireAuth } = require('../middleware/authMiddleware');

// Exigir autenticación en todo el módulo de expedientes
router.use(requireAuth);

// Bloquear acceso al módulo de expedientes para perfiles exclusivos de descarga FUID
router.use((req, res, next) => {
    if (req.user?.role === 'instructor_fuid') {
        return res.status(403).json({
            error: 'Su perfil únicamente está autorizado para consultar y descargar el Formato Único de Inventario Documental (FUID).'
        });
    }
    next();
});

const ROMAN_GROUP_MAP = {
    I: '1', II: '2', III: '3', IV: '4', V: '5',
    VI: '6', VII: '7', VIII: '8', IX: '9', X: '10',
    XI: '11', XII: '12', XIII: '13', XIV: '14', XV: '15',
    XVI: '16', XVII: '17', XVIII: '18', XIX: '19', XX: '20'
};

const normalizeRomanGroups = (val) => {
    if (typeof val !== 'string') return val;
    return val.replace(/\bGRUPO\s+(XX|XIX|XVIII|XVII|XVI|XV|XIV|XIII|XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)\b/gi, (_, rom) => {
        const num = ROMAN_GROUP_MAP[String(rom).toUpperCase()];
        return num ? `GRUPO ${num}` : _;
    });
};

const normalizeEquivToken = (val) => {
    if (val === undefined || val === null) return '';
    return normalizeRomanGroups(String(val))
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
};

const invalidateSeguimientoCacheSafe = () => {
    try {
        const seg = require('./seguimiento');
        if (seg && typeof seg.invalidateEstadisticasCache === 'function') {
            seg.invalidateEstadisticasCache();
        }
    } catch (_) {}
};

const correctMetadata = (metadata) => {
    if (!metadata) return {};
    let meta = { ...metadata };
    for (const k of Object.keys(meta)) {
        if (typeof meta[k] === 'string') {
            meta[k] = normalizeRomanGroups(meta[k].trim());
        }
    }
    let v1 = meta.valor1 || '';
    let v3 = meta.valor3 || '';

    const v1Clean = String(v1).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const v3Clean = String(v3).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

    if (v1Clean === 'tecnico' && v3Clean.startsWith('tecnologo')) {
        meta.valor1 = 'TECNÓLOGO';
    }
    return meta;
};

// GET Template for Mass Upload Expedientes
router.get('/template', (req, res) => {
    const wb = xlsx.utils.book_new();

    // Sheet 1: Plantilla_Expedientes
    const headers = [
        'Codigo Expediente', 
        'Id Caja', 
        'Fecha Apertura', 
        'Subserie', 
        'Tipo Almacenamiento', 
        'Titulo',
        'Responsable',
        'Valor 1', 'Valor 2', 'Valor 3', 'Valor 4',
        'Valor 5', 'Valor 6', 'Valor 7', 'Valor 8'
    ];
    
    // Example data
    const examples = [
        ['EXP-2026-001', 'CAJA-01', '2026-01-15', '200.1.01', 'Fisico', 'Expediente de Prueba 1', 'Luis Ernesto Parada Moreno', 'Meta 1', 'Meta 2', '', '', '', '', '', ''],
    ];

    const ws = xlsx.utils.aoa_to_sheet([headers, ...examples]);
    
    // Set column widths
    ws['!cols'] = [
        { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 30 }, { wch: 25 },
        { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }
    ];

    xlsx.utils.book_append_sheet(wb, ws, 'Plantilla_Expedientes');

    // Sheet 2: Instrucciones
    const instrucciones = [
        ['INSTRUCCIONES PARA DILIGENCIAR LA PLANTILLA DE EXPEDIENTES'],
        [''],
        ['COLUMNA', 'DESCRIPCION', 'OBLIGATORIO', 'EJEMPLO'],
        ['Codigo Expediente', 'Código de identificación del expediente', 'NO', 'EXP-2026-001'],
        ['Id Caja', 'Identificador de la caja física', 'NO', 'CAJA-01'],
        ['Fecha Apertura', 'Fecha en formato YYYY-MM-DD', 'SI', '2026-01-15'],
        ['Subserie', 'Código de la Subserie o Serie según la TRD', 'SI', '200.1.01'],
        ['Tipo Almacenamiento', 'Fisico o Digital', 'SI', 'Fisico'],
        ['Titulo', 'Nombre descriptivo del expediente', 'SI', 'Expediente de Personal - Juan Perez'],
        ['Responsable', 'Nombre, documento o correo del responsable asignado', 'NO', 'Luis Ernesto Parada Moreno'],
        ['Valor 1 - 8', 'Metadatos adicionales según la configuración de la Subserie', 'NO', 'Valor'],
        [''],
        ['REGLAS DE CREACIÓN MASIVA:'],
        ['1. No modifique los nombres de las cabeceras en la hoja Plantilla_Expedientes.'],
        ['2. La columna Subserie es crítica para que el sistema asocie los metadatos correctamente.'],
        ['3. Si carga metadatos personalizados, asegúrese de que la Subserie seleccionada los use.'],
        [''],
        ['REGLAS DE ACTUALIZACIÓN MASIVA DE CÓDIGOS (NUEVO PENDIENTE):'],
        ['1. Use esta misma plantilla llenando ÚNICAMENTE el "Titulo" o "Valor 1" (para buscar) y el "Codigo Expediente" (el nuevo código).'],
        ['2. Importe el archivo desde expedientes usando el botón "Actualizar Códigos".'],
    ];
    const wsInstr = xlsx.utils.aoa_to_sheet(instrucciones);
    wsInstr['!cols'] = [{ wch: 20 }, { wch: 80 }, { wch: 14 }, { wch: 32 }];
    xlsx.utils.book_append_sheet(wb, wsInstr, 'Instrucciones');

    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename="Plantilla_Creacion_Expedientes.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
});

// Helper: garantiza permisos TRD (can_view=1, can_upload=1) sobre la subserie/serie de los expedientes asignados
async function ensureAssignedTrdPermissions(client, userIds, expedienteIds) {
    const cleanUsers = [...new Set((userIds || []).map(Number).filter(Boolean))];
    const cleanExps = [...new Set((expedienteIds || []).map(Number).filter(Boolean))];
    if (cleanUsers.length === 0 || cleanExps.length === 0) return;

    const uRes = await client.query(
        `SELECT id FROM users WHERE id = ANY($1::int[]) AND role NOT IN ('admin', 'superadmin')`,
        [cleanUsers]
    );
    const nonAdminIds = uRes.rows.map(r => r.id);
    if (nonAdminIds.length === 0) return;

    const trdRes = await client.query(`
        SELECT DISTINCT
            sub.id AS subseries_id,
            CASE WHEN sub.id IS NULL THEN ser.id ELSE NULL END AS series_id
        FROM expedientes e
        LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
        LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code OR e.subserie LIKE '%-' || ser.series_code)
        WHERE e.id = ANY($1::int[])
          AND (sub.id IS NOT NULL OR ser.id IS NOT NULL)
    `, [cleanExps]);

    for (const uId of nonAdminIds) {
        for (const row of trdRes.rows) {
            const existing = await client.query(
                `SELECT id FROM user_trd_permissions
                 WHERE user_id = $1
                   AND series_id IS NOT DISTINCT FROM $2
                   AND subseries_id IS NOT DISTINCT FROM $3
                 LIMIT 1`,
                [uId, row.series_id, row.subseries_id]
            );
            if (existing.rowCount > 0) {
                await client.query(
                    `UPDATE user_trd_permissions SET can_view = 1, can_upload = 1 WHERE id = $1`,
                    [existing.rows[0].id]
                );
            } else {
                await client.query(
                    `INSERT INTO user_trd_permissions (user_id, series_id, subseries_id, can_view, can_upload)
                     VALUES ($1, $2, $3, 1, 1)`,
                    [uId, row.series_id, row.subseries_id]
                );
            }
        }
    }
}

// GET expedientes for FUID document inventory
const inventarioFuidCache = new Map();
const INVENTARIO_FUID_CACHE_TTL_MS = 20000;

function invalidateInventarioFuidCache() {
    inventarioFuidCache.clear();
}

// GET /inventario-fuid - List expedientes that have documents (optimizado sin joins TRD innecesarios + caché 20s)
router.get('/inventario-fuid', (req, res) => {
    const isAdmin = !req.user || req.user.role === 'admin' || req.user.role === 'superadmin';
    const cacheKey = isAdmin ? 'admin' : `user:${req.user.id}`;
    if (req.query.refresh !== '1') {
        const hit = inventarioFuidCache.get(cacheKey);
        if (hit && (Date.now() - hit.ts) < INVENTARIO_FUID_CACHE_TTL_MS) {
            return res.json(hit.payload);
        }
    }

    const baseQuery = isAdmin
        ? `
            SELECT
                e.id,
                e.expediente_code,
                e.title,
                e.box_id,
                e.storage_type,
                e.subserie,
                TO_CHAR(MIN(COALESCE(d.document_date, d.created_at)), 'YYYY-MM-DD') as fecha_inicio,
                TO_CHAR(MAX(COALESCE(d.document_date, d.created_at)), 'YYYY-MM-DD') as fecha_fin,
                COUNT(d.id)::int as doc_count
            FROM expedientes e
            INNER JOIN documents d ON d.expediente_id = e.id
            GROUP BY e.id
            ORDER BY e.created_at DESC
        `
        : `
            SELECT
                e.id,
                e.expediente_code,
                e.title,
                e.box_id,
                e.storage_type,
                e.subserie,
                TO_CHAR(MIN(COALESCE(d.document_date, d.created_at)), 'YYYY-MM-DD') as fecha_inicio,
                TO_CHAR(MAX(COALESCE(d.document_date, d.created_at)), 'YYYY-MM-DD') as fecha_fin,
                COUNT(d.id)::int as doc_count
            FROM expedientes e
            INNER JOIN documents d ON d.expediente_id = e.id AND d.user_id = $1
            GROUP BY e.id
            ORDER BY e.created_at DESC
        `;

    const params = isAdmin ? [] : [req.user.id];
    db.all(baseQuery, params, (err, rows) => {
        if (err) {
            console.error("FUID query error:", err);
            return res.status(500).json({ error: 'Error al obtener inventario.' });
        }
        const payload = { data: rows || [] };
        if (inventarioFuidCache.size > 100) inventarioFuidCache.clear();
        inventarioFuidCache.set(cacheKey, { payload, ts: Date.now() });
        res.json(payload);
    });
});

// GET search expedientes (CTE matched_exps para aplicar LIMIT antes de contar documentos)
router.get('/search', (req, res) => {
    const term = (req.query.term || '').trim();
    const docFilter = (req.query.doc_filter || 'todos').trim();
    const assignedOnly = req.query.assigned_only === '1' || req.query.assigned_only === 'true';
    const targetUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : null;

    let docFilterClause = '';
    if (docFilter === 'sin_documentos') {
        docFilterClause = 'AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id)';
    } else if (docFilter === 'con_documentos') {
        docFilterClause = 'AND EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id)';
    }

    let assignFilterClause = '';
    if (targetUserId && !isNaN(targetUserId)) {
        assignFilterClause = `AND e.id IN (SELECT expediente_id FROM expediente_assignments WHERE user_id = ${targetUserId})`;
    } else if (assignedOnly && req.user && req.user.id) {
        assignFilterClause = `AND e.id IN (SELECT expediente_id FROM expediente_assignments WHERE user_id = ${Number(req.user.id)})`;
    }

    const adminLimitVal = (term === '' && docFilter === 'todos' && !assignFilterClause) ? 500 : 1000;
    const searchPattern = `%${term}%`;

    const query = `
        WITH matched_exps AS (
            SELECT e.*
            FROM expedientes e
            LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
            LEFT JOIN trd_series s ON (e.subserie = s.series_code OR e.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
            WHERE ($1 = '%%'
               OR COALESCE(e.expediente_code, '') ILIKE $1
               OR COALESCE(e.title, '') ILIKE $1
               OR COALESCE(e.subserie, '') ILIKE $1
               OR COALESCE(e.box_id, '') ILIKE $1
               OR COALESCE(e.metadata_values, '') ILIKE $1
               OR COALESCE(sub.subseries_name, '') ILIKE $1
               OR COALESCE(s.series_name, '') ILIKE $1)
            ${docFilterClause}
            ${assignFilterClause}
            GROUP BY e.id
            ORDER BY e.created_at DESC
            LIMIT ${adminLimitVal}
        )
        SELECT me.*,
               (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = me.id) as doc_count,
               MAX(sub.metadata_labels) as sub_labels,
               MAX(s.metadata_labels) as series_labels,
               MAX(sub.subseries_name) as subseries_name,
               MAX(s.series_name) as series_name
        FROM matched_exps me
        LEFT JOIN trd_subseries sub ON (me.subserie = sub.subseries_code OR me.subserie LIKE '%-' || sub.subseries_code)
        LEFT JOIN trd_series s ON (me.subserie = s.series_code OR me.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
        GROUP BY me.id, me.expediente_code, me.box_id, me.opening_date, me.subserie, me.regional, me.centro,
                 me.dependencia, me.storage_type, me.title, me.metadata_values, me.created_at, me.box_position,
                 me.info_classification, me.transfer_nut, me.transfer_year, me.max_folios_per_folder, me.custom_folders_json
        ORDER BY me.created_at DESC
    `;

    const finalParams = [searchPattern];

    if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
        const allowedQ = `
            SELECT series_id, subseries_id FROM user_trd_permissions
            WHERE user_id = $1 AND can_view = 1
        `;
        db.all(allowedQ, [req.user.id], (err, perms) => {
            if (err) return res.status(500).json({ error: 'Error verificando permisos.' });

            const seriesIds = (perms || []).map(p => p.series_id).filter(Boolean);
            const subseriesIds = (perms || []).map(p => p.subseries_id).filter(Boolean);

            const paramSeriesIds = seriesIds.length > 0 ? seriesIds : [-1];
            const paramSubseriesIds = subseriesIds.length > 0 ? subseriesIds : [-1];
            const userLimitClause = (term === '' && docFilter === 'todos' && !assignedOnly) ? 'LIMIT 500' : 'LIMIT 1000';

            const filteredQuery = `
                WITH matched_exps AS (
                    SELECT e.*,
                           CASE WHEN EXISTS (
                               SELECT 1 FROM expediente_assignments ea_ord
                               WHERE ea_ord.expediente_id = e.id AND ea_ord.user_id = $4
                           ) THEN 1 ELSE 0 END as is_assigned
                    FROM expedientes e
                    LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                    LEFT JOIN trd_series s ON (e.subserie = s.series_code OR e.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
                    WHERE ($3 = '%%'
                       OR COALESCE(e.expediente_code, '') ILIKE $3
                       OR COALESCE(e.title, '') ILIKE $3
                       OR COALESCE(e.subserie, '') ILIKE $3
                       OR COALESCE(e.box_id, '') ILIKE $3
                       OR COALESCE(e.metadata_values, '') ILIKE $3
                       OR COALESCE(sub.subseries_name, '') ILIKE $3
                       OR COALESCE(s.series_name, '') ILIKE $3)
                    ${docFilterClause}
                    ${assignFilterClause}
                    AND (
                        e.id IN (SELECT expediente_id FROM expediente_assignments WHERE user_id = $4)
                        OR s.id = ANY($1::int[])
                        OR sub.id = ANY($2::int[])
                        OR (s.series_name IS NOT NULL AND s.series_name IN (
                            SELECT ps.series_name FROM trd_series ps WHERE ps.id = ANY($1::int[]) AND ps.series_name IS NOT NULL
                        ))
                        OR (sub.subseries_name IS NOT NULL AND sub.subseries_name IN (
                            SELECT pss.subseries_name FROM trd_subseries pss WHERE pss.id = ANY($2::int[]) AND pss.subseries_name IS NOT NULL
                        ))
                    )
                    GROUP BY e.id
                    ORDER BY is_assigned DESC, e.created_at DESC
                    ${userLimitClause}
                )
                SELECT me.*,
                       (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = me.id) as doc_count,
                       MAX(sub.metadata_labels) as sub_labels,
                       MAX(s.metadata_labels) as series_labels,
                       MAX(sub.subseries_name) as subseries_name,
                       MAX(s.series_name) as series_name
                FROM matched_exps me
                LEFT JOIN trd_subseries sub ON (me.subserie = sub.subseries_code OR me.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series s ON (me.subserie = s.series_code OR me.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
                GROUP BY me.id, me.expediente_code, me.box_id, me.opening_date, me.subserie, me.regional, me.centro,
                         me.dependencia, me.storage_type, me.title, me.metadata_values, me.created_at, me.box_position,
                         me.info_classification, me.transfer_nut, me.transfer_year, me.max_folios_per_folder, me.custom_folders_json, me.is_assigned
                ORDER BY me.is_assigned DESC, me.created_at DESC
            `;
            db.all(filteredQuery, [paramSeriesIds, paramSubseriesIds, searchPattern, req.user.id], (err, rows) => {
                if (err) return res.status(500).json({ error: 'Error al buscar expedientes.' });
                const processed = rows.map(row => ({
                    ...row,
                    metadata_values: row.metadata_values ? correctMetadata(JSON.parse(row.metadata_values)) : {},
                    metadata_labels: row.sub_labels ? JSON.parse(row.sub_labels) : (row.series_labels ? JSON.parse(row.series_labels) : null)
                }));
                res.json({ data: processed });
            });
        });
        return;
    }

    db.all(query, finalParams, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        const processed = rows.map(row => ({
            ...row,
            metadata_values: row.metadata_values ? correctMetadata(JSON.parse(row.metadata_values)) : {},
            metadata_labels: row.sub_labels ? JSON.parse(row.sub_labels) : (row.series_labels ? JSON.parse(row.series_labels) : null)
        }));
        res.json({ data: processed });
    });
});

// GET /mis-expedientes-hoja-control - Bandeja automática de expedientes donde el usuario cargó documentos en sus Series/Subseries asignadas
router.get('/mis-expedientes-hoja-control', async (req, res) => {
    try {
        if (!req.user || !req.user.id) {
            return res.status(401).json({ error: 'No autenticado.' });
        }
        const { pool } = require('../database_pg');
        const callerId = Number(req.user.id);
        const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';

        // Verificar si es supervisor de otros usuarios
        let supervisedUsers = [];
        if (!isAdmin) {
            const supRes = await pool.query(
                `SELECT id, full_name, document_no, position FROM users WHERE supervisor_id = $1 OR id = $1 ORDER BY (id = $1) DESC, full_name ASC`,
                [callerId]
            );
            if (supRes.rows.length > 1) supervisedUsers = supRes.rows;
        } else {
            const allUsersRes = await pool.query(`
                SELECT u.id, u.full_name, u.document_no, u.position,
                       COUNT(d.id)::int AS docs_count
                FROM users u
                LEFT JOIN documents d ON d.user_id = u.id AND d.expediente_id IS NOT NULL
                WHERE COALESCE(u.is_active, 1) = 1
                GROUP BY u.id
                HAVING COUNT(d.id) > 0 OR u.id = $1
                ORDER BY COUNT(d.id) DESC, u.full_name ASC
            `, [callerId]);
            supervisedUsers = allUsersRes.rows;
        }

        const canPickUser = isAdmin || supervisedUsers.length > 1;
        let targetUserId = callerId;
        const reqUid = String(req.query.user_id || '').trim();
        if (canPickUser && reqUid) {
            if (isAdmin && reqUid === 'all') {
                targetUserId = 'all';
            } else {
                const parsedUid = parseInt(reqUid, 10);
                if (Number.isFinite(parsedUid) && (isAdmin || supervisedUsers.some(u => Number(u.id) === parsedUid))) {
                    targetUserId = parsedUid;
                }
            }
        }

        const {
            isBienestarNoteSubserie,
            groupDocumentsByUserAndNote,
            buildVirtualNoteIdentification,
            getSharedTeamForUser,
            getEffectiveUserIds
        } = require('../utils/bienestarNoteGrouping');

        let targetUserObj = { id: callerId, full_name: req.user.full_name || 'Mi Usuario', position: '' };
        let effectiveUserIds = [];
        let sharedTeam = null;
        if (targetUserId !== 'all') {
            sharedTeam = getSharedTeamForUser(targetUserId);
            effectiveUserIds = getEffectiveUserIds(targetUserId);
            const uInfo = await pool.query('SELECT id, full_name, document_no, position FROM users WHERE id = $1 LIMIT 1', [targetUserId]);
            if (uInfo.rows[0]) targetUserObj = uInfo.rows[0];
            if (sharedTeam) {
                targetUserObj = { ...targetUserObj, full_name: sharedTeam.displayName, position: sharedTeam.position };
            }
        } else {
            targetUserObj = { id: 'all', full_name: 'Todos los Usuarios (Consolidado)', position: '' };
        }

        // Series / Subseries asignadas explícitamente al usuario (o equipo co-autor)
        let assignedTrdPerms = [];
        if (targetUserId !== 'all' && effectiveUserIds.length > 0) {
            const trdP = await pool.query(`
                SELECT DISTINCT
                    COALESCE(sub.subseries_code, ser.series_code) AS trd_code,
                    COALESCE(sub.subseries_name, ser.series_name) AS trd_name,
                    CASE WHEN sub.id IS NOT NULL THEN 'SUBSERIE' ELSE 'SERIE' END AS trd_type
                FROM user_trd_permissions p
                LEFT JOIN trd_subseries sub ON sub.id = p.subseries_id
                LEFT JOIN trd_series ser ON ser.id = p.series_id OR ser.id = sub.series_id
                WHERE p.user_id = ANY($1::int[]) AND p.can_view = 1
                  AND COALESCE(sub.subseries_code, ser.series_code) IS NOT NULL
                ORDER BY 1 ASC
            `, [effectiveUserIds]);
            assignedTrdPerms = trdP.rows;
        }

        const subFilter = String(req.query.subserie || '').trim();
        const term = String(req.query.term || '').trim();
        const noteSplitReq = String(req.query.note_split || 'auto').trim().toLowerCase(); // 'auto' | 'programa' | 'exacta' | 'none'
        const includeAuthorLabel = req.query.include_author_label !== '0';
        const params = [];
        const conds = ['d.expediente_id IS NOT NULL'];

        if (targetUserId !== 'all' && effectiveUserIds.length > 0) {
            params.push(effectiveUserIds);
            const uIdx = params.length;
            // Lo cargado por el usuario (o cualquiera de los miembros de su equipo co-autor)
            conds.push(`d.user_id = ANY($${uIdx}::int[])`);
        }
        if (subFilter && subFilter !== 'all') {
            params.push(`%${subFilter}%`);
            conds.push(`(COALESCE(e.subserie, '') ILIKE $${params.length})`);
        }
        if (term) {
            params.push(`%${term}%`);
            const tIdx = params.length;
            conds.push(`(
                COALESCE(e.expediente_code, '') ILIKE $${tIdx}
                OR COALESCE(e.title, '') ILIKE $${tIdx}
                OR COALESCE(e.metadata_values::text, '') ILIKE $${tIdx}
                OR COALESCE(e.subserie, '') ILIKE $${tIdx}
                OR COALESCE(d.metadata_values::text, '') ILIKE $${tIdx}
            )`);
        }

        const expsRes = await pool.query(`
            SELECT
                e.id,
                e.expediente_code,
                e.title,
                e.subserie,
                e.box_id,
                e.box_position,
                e.info_classification,
                e.metadata_values,
                COALESCE(sub.subseries_code, '') AS subseries_code,
                COALESCE(sub.subseries_name, '') AS subseries_name,
                COALESCE(ser.series_code, '') AS series_code,
                COALESCE(ser.series_name, '') AS series_name,
                COUNT(d.id)::int AS user_doc_count,
                COALESCE(SUM(GREATEST(COALESCE(d.page_count, 1), 1)), 0)::int AS user_folios_count,
                TO_CHAR(MIN(COALESCE(d.document_date, d.created_at)), 'YYYY-MM-DD') AS fecha_inicial,
                TO_CHAR(MAX(COALESCE(d.document_date, d.created_at)), 'YYYY-MM-DD') AS fecha_final
            FROM documents d
            JOIN expedientes e ON e.id = d.expediente_id
            LEFT JOIN LATERAL (
                SELECT ts.id, ts.series_id, ts.subseries_code, ts.subseries_name
                FROM trd_subseries ts
                WHERE e.subserie = ts.subseries_code OR e.subserie ILIKE '%-' || ts.subseries_code
                ORDER BY ts.id ASC LIMIT 1
            ) sub ON true
            LEFT JOIN LATERAL (
                SELECT sr.id, sr.series_code, sr.series_name
                FROM trd_series sr
                WHERE sr.id = sub.series_id OR e.subserie = sr.series_code OR e.subserie ILIKE '%-' || sr.series_code
                ORDER BY (sr.id = sub.series_id) DESC, sr.id ASC LIMIT 1
            ) ser ON true
            WHERE ${conds.join(' AND ')}
            GROUP BY e.id, sub.subseries_code, sub.subseries_name, ser.series_code, ser.series_name
            ORDER BY COALESCE(e.subserie, '') ASC, e.created_at DESC NULLS LAST, e.id DESC
            LIMIT 1000
        `, params);

        // Expandir expedientes compartidos con Nota Adicional (ej. Bienestar al Aprendiz 68.9224.4-53.07)
        // en Hojas de Control separadas por Usuaria + Nota Adicional
        const splitExpIds = [];
        for (const row of expsRes.rows) {
            const shouldSplit = noteSplitReq !== 'none' && (
                noteSplitReq === 'programa' ||
                noteSplitReq === 'exacta' ||
                isBienestarNoteSubserie(row.subserie || row.subseries_name, row.series_name)
            );
            if (shouldSplit) splitExpIds.push(row.id);
        }

        let finalExpedientes = [];
        if (splitExpIds.length === 0) {
            finalExpedientes = expsRes.rows;
        } else {
            const splitSet = new Set(splitExpIds);
            const docQueryParams = [splitExpIds];
            let userDocSql = '';
            if (targetUserId !== 'all' && effectiveUserIds.length > 0) {
                docQueryParams.push(effectiveUserIds);
                userDocSql = `AND d.user_id = ANY($2::int[])`;
            }
            const splitDocsRes = await pool.query(`
                SELECT d.id, d.expediente_id, d.user_id, u.full_name AS author_name,
                       d.page_count, d.document_date, d.created_at, d.metadata_values
                FROM documents d
                LEFT JOIN users u ON u.id = d.user_id
                WHERE d.expediente_id = ANY($1::int[])
                ${userDocSql}
                ORDER BY COALESCE(d.document_date, d.created_at) ASC, d.id ASC
            `, docQueryParams);

            const docsByExpId = new Map();
            for (const sd of splitDocsRes.rows) {
                if (!docsByExpId.has(sd.expediente_id)) docsByExpId.set(sd.expediente_id, []);
                docsByExpId.get(sd.expediente_id).push(sd);
            }

            const vcfgRes = await pool.query(
                `SELECT * FROM virtual_folder_configs WHERE expediente_id = ANY($1::int[])`,
                [splitExpIds]
            ).catch(() => ({ rows: [] }));
            const vcfgMap = new Map((vcfgRes.rows || []).map(r => [String(r.vkey), r]));

            const activeSplitMode = noteSplitReq === 'exacta' ? 'exacta' : 'programa';
            const termLower = term.toLowerCase();

            for (const row of expsRes.rows) {
                if (!splitSet.has(row.id)) {
                    finalExpedientes.push(row);
                    continue;
                }
                const expDocs = docsByExpId.get(row.id) || [];
                const vGroups = groupDocumentsByUserAndNote(expDocs, row.id, activeSplitMode);
                for (const vg of vGroups) {
                    const vTitle = buildVirtualNoteIdentification(row.title, vg.noteLabel, vg.authorName, includeAuthorLabel);
                    if (termLower) {
                        const hay = `${vTitle} ${row.expediente_code || ''} ${row.subserie || ''} ${vg.authorName || ''}`.toLowerCase();
                        if (!hay.includes(termLower)) continue;
                    }
                    const dates = vg.docs
                        .map(x => {
                            const raw = x.document_date || x.created_at;
                            if (!raw) return '';
                            const dObj = new Date(raw);
                            return isNaN(dObj.getTime()) ? '' : dObj.toISOString().slice(0, 10);
                        })
                        .filter(Boolean)
                        .sort();
                    const folSum = vg.docs.reduce((acc, x) => acc + Math.max(1, Number(x.page_count) || 1), 0);
                    const vcfg = vcfgMap.get(vg.virtualKey) || null;

                    finalExpedientes.push({
                        ...row,
                        virtual_key: vg.virtualKey,
                        is_virtual_note: true,
                        note_key: vg.noteKey,
                        note_label: vg.noteLabel,
                        note_split_mode: activeSplitMode,
                        author_user_id: vg.userId,
                        author_name: vg.authorName,
                        responsable_saved: vcfg?.responsable || '',
                        box_id: vcfg?.box_id ?? row.box_id,
                        box_position: vcfg?.box_position ?? row.box_position,
                        info_classification: vcfg?.info_classification ?? row.info_classification,
                        base_title: row.title,
                        title: vTitle,
                        metadata_values: {}, // Evita duplicar valor1 ("2026") dos veces en el formateador visual
                        doc_ids: vg.docs.map(x => x.id),
                        user_doc_count: vg.docs.length,
                        user_folios_count: folSum,
                        fecha_inicial: dates[0] || row.fecha_inicial || '',
                        fecha_final: dates[dates.length - 1] || row.fecha_final || ''
                    });
                }
            }
        }

        // Construir resumen de Series/Subseries (uniendo permisos TRD asignados + series con documentos cargados por el usuario)
        const seriesMap = new Map();
        for (const p of assignedTrdPerms) {
            seriesMap.set(p.trd_code, {
                code: p.trd_code,
                name: p.trd_name || p.trd_code,
                type: p.trd_type,
                assigned: true,
                exp_count: 0,
                doc_count: 0,
                folios_count: 0
            });
        }
        for (const row of finalExpedientes) {
            const code = row.subserie || row.subseries_code || row.series_code || 'SIN_TRD';
            const name = row.subseries_name || row.series_name || code;
            if (!seriesMap.has(code)) {
                seriesMap.set(code, {
                    code,
                    name,
                    type: row.subseries_code ? 'SUBSERIE' : 'SERIE',
                    assigned: true,
                    exp_count: 0,
                    doc_count: 0,
                    folios_count: 0
                });
            }
            const entry = seriesMap.get(code);
            entry.exp_count += 1;
            entry.doc_count += Number(row.user_doc_count || 0);
            entry.folios_count += Number(row.user_folios_count || 0);
        }

        res.json({
            can_pick_user: canPickUser,
            is_admin: isAdmin,
            target_user: targetUserObj,
            users_list: supervisedUsers,
            series_asignadas: Array.from(seriesMap.values()),
            expedientes: finalExpedientes
        });
    } catch (err) {
        console.error('[HOJA CONTROL BANDEJA] Error:', err);
        res.status(500).json({ error: err.message });
    }
});

// POST /hoja-control/:id - Actualizar metadatos, folios editables y documentos de la Hoja de Control de un expediente
router.post('/hoja-control/:id', async (req, res) => {
    const { id } = req.params;
    const {
        regional_name,
        regional_code,
        center_name,
        center_code,
        section_name,
        section_code,
        responsable,
        documentos,
        virtual_key,
        note_key,
        note_label,
        author_user_id
    } = req.body;

    try {
        if (!req.user || !req.user.id) {
            return res.status(401).json({ error: 'Sesión requerida para guardar la Hoja de Control.' });
        }
        const expId = parseInt(id, 10);
        if (!Number.isInteger(expId) || expId <= 0) {
            return res.status(400).json({ error: 'Identificador de expediente inválido.' });
        }
        const { pool } = require('../database_pg');
        const { getEffectiveUserIds } = require('../utils/bienestarNoteGrouping');
        const callerId = Number(req.user.id);
        const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
        const parsedAuthorId = parseInt(author_user_id, 10);
        const resolvedAuthorId = (Number.isInteger(parsedAuthorId) && parsedAuthorId > 0) ? parsedAuthorId : callerId;

        // 1. Obtener expediente actual
        const currentRes = await pool.query('SELECT * FROM expedientes WHERE id = $1', [expId]);
        if (currentRes.rows.length === 0) {
            return res.status(404).json({ error: 'Expediente no encontrado.' });
        }

        // Verificar que el usuario tenga documentos cargados en el expediente, asignación directa o sea supervisor/admin
        if (!isAdmin) {
            const effectiveIds = getEffectiveUserIds(callerId);
            const authCheck = await pool.query(`
                SELECT 1
                WHERE EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = $1 AND d.user_id = ANY($2::int[]))
                   OR EXISTS (SELECT 1 FROM expediente_assignments ea WHERE ea.expediente_id = $1 AND ea.user_id = ANY($2::int[]))
                   OR EXISTS (
                       SELECT 1 FROM documents d
                       JOIN users u ON u.id = d.user_id
                       WHERE d.expediente_id = $1 AND u.supervisor_id = $3
                   )
            `, [expId, effectiveIds, callerId]);
            if (authCheck.rowCount === 0) {
                return res.status(403).json({ error: 'Solo puede editar la Hoja de Control de expedientes asignados o con documentos cargados por usted.' });
            }
        }

        const currentExp = currentRes.rows[0];
        let metaObj = {};
        if (currentExp.metadata_values) {
            try {
                metaObj = typeof currentExp.metadata_values === 'string' ? JSON.parse(currentExp.metadata_values) : currentExp.metadata_values;
            } catch (e) {}
        }

        // Fusionar hoja_control_documentos por ID para no sobrescribir documentos de otros usuarios en expedientes compartidos
        const prevSaved = Array.isArray(metaObj.hoja_control_documentos) ? metaObj.hoja_control_documentos : [];
        const mergedMap = new Map();
        for (const p of prevSaved) {
            if (p && p.id) mergedMap.set(String(p.id), p);
        }
        if (Array.isArray(documentos)) {
            for (const d of documentos) {
                if (d && d.id) mergedMap.set(String(d.id), d);
            }
        }

        if (!virtual_key) {
            metaObj.responsable_hoja_control = responsable || metaObj.responsable_hoja_control || '';
        } else {
            await pool.query(`
                INSERT INTO virtual_folder_configs (vkey, expediente_id, user_id, note_key, note_label, responsable, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
                ON CONFLICT (vkey) DO UPDATE SET
                    responsable = EXCLUDED.responsable,
                    note_label = COALESCE(NULLIF(EXCLUDED.note_label, ''), virtual_folder_configs.note_label),
                    updated_at = CURRENT_TIMESTAMP
            `, [
                String(virtual_key),
                expId,
                resolvedAuthorId,
                String(note_key || 'GENERAL'),
                String(note_label || ''),
                String(responsable || '')
            ]).catch(e => console.warn('[HOJA CONTROL VIRTUAL] Warn:', e.message));
        }
        metaObj.regional_code = regional_code || metaObj.regional_code || '';
        metaObj.center_code = center_code || metaObj.center_code || '';
        metaObj.section_code = section_code || metaObj.section_code || '';
        metaObj.hoja_control_documentos = Array.from(mergedMap.values());

        // 2. Actualizar expedientes
        await pool.query(
            `UPDATE expedientes SET 
                regional = COALESCE($1, regional),
                centro = COALESCE($2, centro),
                dependencia = COALESCE($3, dependencia),
                metadata_values = $4
             WHERE id = $5`,
            [
                regional_name || null,
                center_name || null,
                section_name || null,
                JSON.stringify(metaObj),
                expId
            ]
        );

        // Helper para extraer cantidad de páginas a partir del texto de folios ("1 - 5" -> 5, "6 - 10" -> 5, "3" -> 1 o numPages explícito)
        const derivePageCount = (foliosStr, explicitPages) => {
            const expNum = parseInt(explicitPages, 10);
            if (Number.isFinite(expNum) && expNum > 0) return expNum;
            const raw = String(foliosStr || '').trim();
            const mRange = raw.match(/^(\d+)\s*(?:[-–—]|al?|hasta)\s*(\d+)$/i);
            if (mRange) {
                const s = parseInt(mRange[1], 10);
                const e = parseInt(mRange[2], 10);
                if (e >= s && s >= 1) return (e - s + 1);
            }
            return null;
        };

        // 3. Procesar / actualizar los tipos documentales y sincronizar custom_folios + page_count
        if (documentos && Array.isArray(documentos)) {
            for (const doc of documentos) {
                const cleanFolios = String(doc.folios || '').trim();
                const cleanObs = String(doc.obs || '').trim();
                const newPages = derivePageCount(cleanFolios, doc.num_folios);

                const docIdInt = Number(doc.id);
                if (!doc.isManuallyAdded && Number.isInteger(docIdInt) && docIdInt > 0 && docIdInt <= 2147483647) {
                    const hasNotaEdit = doc.nota_adicional !== undefined;
                    const cleanNota = hasNotaEdit ? String(doc.nota_adicional || '').trim() : null;
                    await pool.query(
                        `UPDATE documents SET 
                            document_date = CASE WHEN $1 <> '' THEN $1::timestamp ELSE document_date END,
                            typology_name = COALESCE(NULLIF($2, ''), typology_name),
                            origen = COALESCE($3, origen),
                            custom_folios = $4,
                            hoja_control_obs = $5,
                            page_count = COALESCE($6, page_count),
                            metadata_values = CASE
                                WHEN $9::boolean THEN jsonb_set(
                                    CASE WHEN metadata_values IS NOT NULL AND metadata_values::text LIKE '{%' THEN metadata_values::jsonb ELSE '{}'::jsonb END,
                                    '{description}',
                                    to_jsonb($10::text),
                                    true
                                )::text
                                ELSE metadata_values
                            END
                         WHERE id = $7 AND expediente_id = $8`,
                        [doc.fecha || '', doc.tipo || '', doc.soporte || 'ELECTRONICO', cleanFolios || null, cleanObs || null, newPages, docIdInt, expId, hasNotaEdit, cleanNota || '']
                    ).catch(e => console.warn('[HOJA CONTROL] Warn actualizando documento:', e.message));
                } else if (doc.isManuallyAdded && doc.tipo) {
                    const manualMeta = doc.nota_adicional ? JSON.stringify({ description: String(doc.nota_adicional).trim() }) : null;
                    await pool.query(
                        `INSERT INTO documents (expediente_id, user_id, filename, typology_name, document_date, origen, status, custom_folios, hoja_control_obs, page_count, metadata_values)
                         VALUES ($1, $2, $3, $4, CASE WHEN $5 <> '' THEN $5::timestamp ELSE CURRENT_TIMESTAMP END, $6, 'Pendiente', $7, $8, COALESCE($9, 1), $10)`,
                        [expId, resolvedAuthorId, doc.tipo, doc.tipo, doc.fecha || '', doc.soporte || 'ELECTRONICO', cleanFolios || null, cleanObs || null, newPages, manualMeta]
                    ).catch(e => console.warn('[HOJA CONTROL] Warn insertando documento manual:', e.message));
                }
            }
        }

        invalidateSeguimientoCacheSafe();
        res.json({
            success: true,
            message: 'Folios y Hoja de Control guardados y sincronizados con FUID y Rótulos exitosamente.'
        });

    } catch (err) {
        console.error('[HOJA CONTROL] Error guardando Hoja de Control:', err);
        res.status(500).json({ error: `Error al guardar la Hoja de Control: ${err.message}` });
    }
});

// GET all expedientes
router.get('/', (req, res) => {
    const query = "SELECT * FROM expedientes ORDER BY created_at DESC";
    
    if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
        const allowedQ = `
            SELECT series_id, subseries_id FROM user_trd_permissions 
            WHERE user_id = $1 AND can_view = 1
        `;
        db.all(allowedQ, [req.user.id], (err, perms) => {
            if (err) return res.status(500).json({ error: 'Error verificando permisos.' });

            const seriesIds = (perms || []).map(p => p.series_id).filter(Boolean);
            const subseriesIds = (perms || []).map(p => p.subseries_id).filter(Boolean);

            const paramSeriesIds = seriesIds.length > 0 ? seriesIds : [-1];
            const paramSubseriesIds = subseriesIds.length > 0 ? subseriesIds : [-1];

            const filteredQuery = `
                SELECT * FROM expedientes
                WHERE id IN (
                    SELECT e2.id FROM expedientes e2
                    LEFT JOIN trd_subseries sub ON (e2.subserie = sub.subseries_code OR e2.subserie LIKE '%-' || sub.subseries_code)
                    LEFT JOIN trd_series s ON (e2.subserie = s.series_code OR e2.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
                    WHERE (
                        e2.id IN (SELECT expediente_id FROM expediente_assignments WHERE user_id = $3)
                        OR s.id = ANY($1::int[])
                        OR sub.id = ANY($2::int[])
                        OR (s.series_name IS NOT NULL AND s.series_name IN (
                            SELECT ps.series_name FROM trd_series ps WHERE ps.id = ANY($1::int[]) AND ps.series_name IS NOT NULL
                        ))
                        OR (sub.subseries_name IS NOT NULL AND sub.subseries_name IN (
                            SELECT pss.subseries_name FROM trd_subseries pss WHERE pss.id = ANY($2::int[]) AND pss.subseries_name IS NOT NULL
                        ))
                    )
                    GROUP BY e2.id
                )
                ORDER BY created_at DESC
            `;

            db.all(filteredQuery, [paramSeriesIds, paramSubseriesIds, req.user.id], (err, rows) => {
                if (err) return res.status(500).json({ error: 'Error al obtener expedientes.' });
                const expedientes = rows.map(row => ({
                    ...row,
                    metadata_values: row.metadata_values ? correctMetadata(JSON.parse(row.metadata_values)) : {}
                }));
                res.json({ data: expedientes });
            });
        });
        return;
    }

    db.all(query, [], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: 'Error al obtener expedientes.' });
        }
        const expedientes = rows.map(row => ({
            ...row,
            metadata_values: row.metadata_values ? correctMetadata(JSON.parse(row.metadata_values)) : {}
        }));
        res.json({ data: expedientes });
    });
});

// GET custom detailed expediente for Hoja Control
router.get('/detail/:id', (req, res) => {
    const expId = parseInt(req.params.id, 10);
    if (!Number.isInteger(expId) || expId <= 0) {
        return res.status(400).json({ error: 'Identificador de expediente inválido.' });
    }
    const query = `
        SELECT 
            e.id as id, e.id as expediente_id, e.regional, e.centro, e.dependencia, e.subserie,
            e.title, e.expediente_code, e.metadata_values, e.storage_type,
            sub.subseries_name, sub.subseries_code,
            s.series_name, s.series_code,
            o.regional_name, o.regional_code,
            o.center_name, o.center_code,
            o.section_name, o.section_code
        FROM expedientes e
        LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
        LEFT JOIN trd_series s ON (sub.series_id = s.id OR e.subserie = s.series_code OR e.subserie LIKE '%-' || s.series_code)
        LEFT JOIN organization_structure o ON s.dependency_id = o.id
        WHERE e.id = ?
        LIMIT 1
    `;
    db.get(query, [expId], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: 'Expediente no encontrado' });
        
        row.metadata_values = row.metadata_values ? correctMetadata(JSON.parse(row.metadata_values)) : {};
        res.json({ data: row });
    });
});

// POST create single expediente (con validación anti-duplicados por código y metadatos equivalentes)
router.post('/', async (req, res) => {
    const { 
        expediente_code, 
        box_id, 
        opening_date, 
        subserie, 
        regional,
        centro,
        dependencia,
        storage_type, 
        title, 
        metadata_values,
        force_create
    } = req.body || {};

    const cleanMeta = correctMetadata(metadata_values || {});
    const cleanCode = expediente_code ? String(expediente_code).trim() : null;
    const cleanTitle = normalizeRomanGroups(String(title || '').trim());

    try {
        const { pool } = require('../database_pg');
        if (cleanCode) {
            const dupCode = await pool.query(
                `SELECT id, title, expediente_code FROM expedientes WHERE UPPER(TRIM(expediente_code)) = UPPER($1) LIMIT 1`,
                [cleanCode]
            );
            if (dupCode.rowCount > 0) {
                const ex = dupCode.rows[0];
                return res.status(409).json({
                    error: `Ya existe un expediente con el código ${ex.expediente_code} (ID-${ex.id}: ${ex.title}).`,
                    duplicate_id: ex.id
                });
            }
        }

        if (!force_create && subserie) {
            const nv1 = normalizeEquivToken(cleanMeta.valor1);
            const nv2 = normalizeEquivToken(cleanMeta.valor2);
            const nv3 = normalizeEquivToken(cleanMeta.valor3);
            if (nv1 && (nv2 || nv3 || nv1.length >= 5)) {
                const candidates = await pool.query(
                    `SELECT id, expediente_code, title, metadata_values FROM expedientes WHERE subserie = $1`,
                    [subserie]
                );
                for (const c of candidates.rows) {
                    let cm = {};
                    try { cm = typeof c.metadata_values === 'string' ? JSON.parse(c.metadata_values) : (c.metadata_values || {}); } catch (_) {}
                    if (
                        normalizeEquivToken(cm.valor1) === nv1 &&
                        normalizeEquivToken(cm.valor2) === nv2 &&
                        normalizeEquivToken(cm.valor3) === nv3
                    ) {
                        return res.status(409).json({
                            error: `Posible duplicado detectado en la misma subserie: ya existe ID-${c.id} (${c.expediente_code || 'Sin código AES'} · "${c.title}") con los mismos metadatos clave.`,
                            duplicate_id: c.id
                        });
                    }
                }
            }
        }
    } catch (chkErr) {
        console.warn('[EXPEDIENTES POST] Aviso verificando duplicados previos:', chkErr.message);
    }

    const query = `INSERT INTO expedientes (expediente_code, box_id, opening_date, subserie, regional, centro, dependencia, storage_type, title, metadata_values) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    const params = [
        cleanCode, 
        box_id, 
        opening_date, 
        subserie, 
        regional,
        centro,
        dependencia,
        storage_type, 
        cleanTitle, 
        JSON.stringify(cleanMeta)
    ];

    db.run(query, params, function(err) {
        if (err) {
            return res.status(400).json({ error: err.message });
        }
        invalidateSeguimientoCacheSafe();
        res.json({ 
            message: 'Expediente creado exitosamente', 
            id: this.lastID,
            expediente: { id: this.lastID, ...req.body, title: cleanTitle, metadata_values: cleanMeta }
        });
    });
});

// POST mass create expedientes
router.post('/mass', async (req, res) => {
    let expedientes = [];
    let assignedUserIds = [];

    if (Array.isArray(req.body)) {
        expedientes = req.body;
    } else {
        expedientes = req.body.expedientes || [];
        assignedUserIds = req.body.assigned_user_ids || [];
    }

    if (expedientes.length === 0) {
        return res.status(400).json({ error: 'No data provided' });
    }

    console.log(`[EXPEDIENTES] Recibida solicitud masiva con ${expedientes.length} registros. Asignaciones globales: ${assignedUserIds.length}`);

    const { pool } = require('../database_pg');
    const client = await pool.connect();
    const errors = [];
    const created_ids = [];
    let created = 0;
    let updatedCount = 0;

    try {
        await client.query('BEGIN');

        // Helper: normaliza cualquier formato de fecha a ISO o null
        const normalizeDate = (val) => {
            if (!val || val === '') return null;
            // Si es número (Excel serial)
            if (typeof val === 'number') {
                const d = new Date(Math.round((val - 25569) * 86400 * 1000));
                return isNaN(d.getTime()) ? null : d.toISOString().split('T')[0];
            }
            const str = String(val).trim();
            // Formato DD/MM/YYYY (colombiano)
            const colMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
            if (colMatch) return `${colMatch[3]}-${colMatch[2].padStart(2,'0')}-${colMatch[1].padStart(2,'0')}`;
            // Formato DD-MM-YYYY
            const dashMatch = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
            if (dashMatch) return `${dashMatch[3]}-${dashMatch[2].padStart(2,'0')}-${dashMatch[1].padStart(2,'0')}`;
            // Cualquier otro formato — dejar que JS lo intente
            const d = new Date(str);
            return isNaN(d.getTime()) ? null : str; // Si es válido, pasar tal cual (ISO)
        };

        for (let i = 0; i < expedientes.length; i++) {
            const exp = expedientes[i];
            
            const tituloLimpio = (exp.title || '').trim();

            const params = [
                exp.expediente_code || null,
                exp.box_id || null,
                normalizeDate(exp.opening_date),
                exp.subserie || null,
                exp.regional || null,
                exp.centro || null,
                exp.dependencia || null,
                exp.storage_type || null,
                tituloLimpio,
                JSON.stringify(correctMetadata(exp.metadata_values || {}))
            ];

            const savepointName = `sp_exp_${i}`;
            try {
                await client.query(`SAVEPOINT ${savepointName}`);
                
                let newId = null;
                let isUpdate = false;
                
                // Verificar si ya existe por expediente_code
                if (exp.expediente_code) {
                    const checkRes = await client.query(
                        `SELECT id FROM expedientes WHERE expediente_code = $1 LIMIT 1`,
                        [exp.expediente_code]
                    );
                    if (checkRes.rowCount > 0) {
                        newId = checkRes.rows[0].id;
                        isUpdate = true;
                    }
                }
                
                if (isUpdate) {
                    await client.query(
                        `UPDATE expedientes SET 
                            box_id = $1, 
                            opening_date = $2, 
                            subserie = $3, 
                            regional = $4, 
                            centro = $5, 
                            dependencia = $6, 
                            storage_type = $7, 
                            title = $8, 
                            metadata_values = $9 
                         WHERE id = $10`,
                        [
                            exp.box_id || null,
                            normalizeDate(exp.opening_date),
                            exp.subserie || null,
                            exp.regional || null,
                            exp.centro || null,
                            exp.dependencia || null,
                            exp.storage_type || null,
                            tituloLimpio,
                            JSON.stringify(correctMetadata(exp.metadata_values || {})),
                            newId
                        ]
                    );
                    updatedCount++;
                } else {
                    const result = await client.query(
                        `INSERT INTO expedientes 
                         (expediente_code, box_id, opening_date, subserie, regional, centro, dependencia, storage_type, title, metadata_values) 
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
                        params
                    );
                    newId = result.rows[0].id;
                    created++;
                }
                
                await client.query(`RELEASE SAVEPOINT ${savepointName}`);
                
                if (newId) {
                    created_ids.push(newId);
                    
                    // Asignación individual (Opción B: Excel)
                    if (exp.assigned_user_id) {
                        await client.query(`
                            INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, observaciones)
                            VALUES ($1, $2, $3, $4)
                            ON CONFLICT (expediente_id, user_id) DO UPDATE
                                SET assigned_by = EXCLUDED.assigned_by,
                                    observaciones = EXCLUDED.observaciones,
                                    assigned_at = CURRENT_TIMESTAMP
                        `, [newId, exp.assigned_user_id, req.user?.id || null, 'Asignado/Actualizado en creación masiva (Excel)']);
                        await ensureAssignedTrdPermissions(client, [exp.assigned_user_id], [newId]);
                    }
                }
            } catch (err) {
                await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
                const errMsg = err.detail || err.message;
                console.error(`[EXPEDIENTES] Error insertando/actualizando "${exp.expediente_code || exp.title}": ${errMsg}`);
                errors.push({ expediente: exp.expediente_code || exp.title || `Fila ${i + 1}`, error: errMsg });
            }
        }

        // Asignación global (Opción A: Interfaz)
        if (assignedUserIds.length > 0 && created_ids.length > 0) {
            console.log(`[EXPEDIENTES] Insertando ${created_ids.length * assignedUserIds.length} asignaciones globales.`);
            for (const userId of assignedUserIds) {
                for (const expId of created_ids) {
                    await client.query(`
                        INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, observaciones)
                        VALUES ($1, $2, $3, $4)
                        ON CONFLICT (expediente_id, user_id) DO UPDATE
                            SET assigned_by = EXCLUDED.assigned_by,
                                observaciones = EXCLUDED.observaciones,
                                assigned_at = CURRENT_TIMESTAMP
                    `, [expId, userId, req.user?.id || null, 'Asignado en creación masiva (Global)']);
                }
            }
            await ensureAssignedTrdPermissions(client, assignedUserIds, created_ids);
        }

        await client.query('COMMIT');
        console.log(`[EXPEDIENTES] Completado. ${created} creados, ${updatedCount} actualizados, ${errors.length} fallidos.`);
        res.json({
            message: `Procesado. ${created} creados, ${updatedCount} actualizados, ${errors.length} fallidos.`,
            errors,
            created_ids
        });

    } catch (fatalErr) {
        await client.query('ROLLBACK');
        console.error('[EXPEDIENTES] Error fatal en inserción masiva:', fatalErr);
        res.status(500).json({ error: 'Fallo crítico al guardar en base de datos: ' + fatalErr.message });
    } finally {
        client.release();
    }
});

// POST mass update expedientes (By Title/Metadata - Legacy support)
router.post('/mass-update', (req, res) => {
    const data = req.body; // Array of objects from Excel
    
    if (!Array.isArray(data) || data.length === 0) {
        return res.status(400).json({ error: 'No data provided' });
    }

    const errors = [];
    const updated = [];
    let pending = data.length;

    console.log(`[EXPEDIENTES] Recibida solicitud de actualización masiva con ${data.length} registros.`);

    // Helper to finish
    const finish = () => {
        if (pending > 0) return;
        console.log(`[EXPEDIENTES] Actualización completada. ${updated.length} actualizados, ${errors.length} fallidos.`);
        res.json({ 
            message: `Procesado. ${updated.length} actualizados, ${errors.length} fallidos.`,
            updated: updated.length,
            errors: errors 
        });
    };

    data.forEach(item => {
        // Validar que venga el Código que queremos inyectar
        const newCode = item['Codigo Expediente'];
        const titleQuery = item['Titulo'] || '';
        const val1Query = item['Valor 1'] || '';
        const val2Query = item['Valor 2'] || '';

        if (!newCode || (!titleQuery && !val1Query)) {
            errors.push({ 
                item: titleQuery || val1Query || 'Desconocido', 
                error: 'Falta Código de Expediente o campos de búsqueda (Titulo/Valor 1)' 
            });
            pending--;
            finish();
            return;
        }

        let q = `SELECT id, expediente_code FROM expedientes WHERE title = $1`;
        let p = [titleQuery];

        if (!titleQuery && val1Query) {
            q = `SELECT id, expediente_code FROM expedientes WHERE (metadata_values::jsonb)->>'valor1' = $1 OR (metadata_values::jsonb)->>'Metadato 1' = $2`;
            p = [val1Query, val1Query];
        }

        db.all(q, p, (err, rows) => {
            if (err) {
                errors.push({ item: titleQuery || val1Query, error: 'Error consultando BD: ' + err.message });
                pending--;
                finish();
                return;
            }

            if (rows.length === 0) {
                errors.push({ item: titleQuery || val1Query, error: 'No se encontró ningún expediente coincidente' });
                pending--;
                finish();
                return;
            }

            if (rows.length > 1) {
                errors.push({ item: titleQuery || val1Query, error: 'Se encontraron múltiples expedientes con ese nombre/valor' });
                pending--;
                finish();
                return;
            }

            const expId = rows[0].id;
            
            db.run(`UPDATE expedientes SET expediente_code = $1 WHERE id = $2`, [newCode, expId], function(updateErr) {
                if (updateErr) {
                    errors.push({ item: titleQuery || val1Query, error: 'Error actualizando: ' + updateErr.message });
                } else {
                    updated.push({ id: expId, old: rows[0].expediente_code, new: newCode });
                }
                pending--;
                finish();
            });
        });
    });
});

// Helper de normalización para mapeo inteligente de columnas
const normField = (str) => {
    if (!str) return '';
    return str.toString()
        .toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[\s\-_]/g, '')
        .trim();
};

const normalizeDateVal = (val) => {
    if (!val || val === '') return null;
    if (typeof val === 'number') {
        const d = new Date(Math.round((val - 25569) * 86400 * 1000));
        return isNaN(d.getTime()) ? null : d.toISOString().split('T')[0];
    }
    const str = String(val).trim();
    const colMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (colMatch) return `${colMatch[3]}-${colMatch[2].padStart(2,'0')}-${colMatch[1].padStart(2,'0')}`;
    const dashMatch = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (dashMatch) return `${dashMatch[3]}-${dashMatch[2].padStart(2,'0')}-${dashMatch[1].padStart(2,'0')}`;
    const d = new Date(str);
    return isNaN(d.getTime()) ? str : d.toISOString().split('T')[0];
};

// GET export editable template with existing expedientes data
router.get('/export-editable', async (req, res) => {
    try {
        const client = await (db.pool || db).connect();
        let expedientes = [];
        try {
            const expRes = await client.query(`
                SELECT id, expediente_code, box_id, opening_date, subserie, storage_type, title, metadata_values 
                FROM expedientes 
                ORDER BY id ASC
            `);
            expedientes = expRes.rows || [];
        } finally {
            client.release();
        }

        const wb = xlsx.utils.book_new();

        const rows = expedientes.map(exp => {
            let meta = {};
            try {
                meta = typeof exp.metadata_values === 'string' ? JSON.parse(exp.metadata_values || '{}') : (exp.metadata_values || {});
            } catch(e) {}

            const dateStr = exp.opening_date ? new Date(exp.opening_date).toISOString().split('T')[0] : '';

            return {
                "ID": exp.id,
                "Codigo Expediente": exp.expediente_code || '',
                "Id Caja": exp.box_id || '',
                "Fecha Apertura": dateStr,
                "Subserie TRD": exp.subserie || '',
                "Tipo Soporte": exp.storage_type || 'Fisico',
                "Titulo": exp.title || '',
                "Valor 1": meta.valor1 || '',
                "Valor 2": meta.valor2 || '',
                "Valor 3": meta.valor3 || '',
                "Valor 4": meta.valor4 || '',
                "Valor 5": meta.valor5 || '',
                "Valor 6": meta.valor6 || '',
                "Valor 7": meta.valor7 || '',
                "Valor 8": meta.valor8 || ''
            };
        });

        const ws = xlsx.utils.json_to_sheet(rows);
        ws['!cols'] = [
            { wch: 8 },  // ID
            { wch: 22 }, // Codigo Expediente
            { wch: 14 }, // Id Caja
            { wch: 15 }, // Fecha Apertura
            { wch: 16 }, // Subserie TRD
            { wch: 15 }, // Tipo Soporte
            { wch: 35 }, // Titulo
            { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
            { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }
        ];

        xlsx.utils.book_append_sheet(wb, ws, 'Expedientes_Para_Actualizar');

        const instr = [
            ['GUIA DE ACTUALIZACION MASIVA DE METADATOS Y EXPEDIENTES'],
            [''],
            ['1. NO MODIFIQUE LA COLUMNA "ID": El sistema usa este número para identificar exactamente el expediente.'],
            ['2. Modifique las columnas que necesite corregir (Código, Caja, Fecha, Título, o Metadatos Valor 1 a 8).'],
            ['3. Si deja una celda vacía, el sistema conservará el dato que ya tenía registrado (no lo borrará).'],
            ['4. Guarde el archivo y cárguelo en el sistema mediante el botón "Actualizar Metadatos (Excel)".'],
            ['5. El sistema le mostrará una pantalla de Vista Previa con el resumen exacto de los cambios antes de aplicarlos.']
        ];
        const wsInstr = xlsx.utils.aoa_to_sheet(instr);
        xlsx.utils.book_append_sheet(wb, wsInstr, 'Instrucciones');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Expedientes_Para_Actualizacion_Masiva.xlsx"');
        res.send(buffer);

    } catch (err) {
        console.error('[EXPEDIENTES] Error en export-editable:', err);
        res.status(500).json({ error: 'Error al generar plantilla de actualización: ' + err.message });
    }
});

// POST mass update preview (Analyzes Excel data against DB and returns exact diff)
router.post('/mass-update-preview', async (req, res) => {
    const rawRows = req.body;
    if (!Array.isArray(rawRows) || rawRows.length === 0) {
        return res.status(400).json({ error: 'No se enviaron datos para analizar.' });
    }

    const client = await (db.pool || db).connect();
    try {
        // Fetch all subseries labels for friendly metadata naming safely
        const trdLabelsMap = {};
        try {
            const subRes = await client.query('SELECT subseries_code, metadata_labels FROM trd_subseries');
            (subRes.rows || []).forEach(r => {
                let meta = null;
                try {
                    meta = typeof r.metadata_labels === 'string' ? JSON.parse(r.metadata_labels) : r.metadata_labels;
                } catch (e) {}
                if (meta && r.subseries_code) trdLabelsMap[r.subseries_code] = meta;
            });
            const serRes = await client.query('SELECT series_code, metadata_labels FROM trd_series');
            (serRes.rows || []).forEach(r => {
                let meta = null;
                try {
                    meta = typeof r.metadata_labels === 'string' ? JSON.parse(r.metadata_labels) : r.metadata_labels;
                } catch (e) {}
                if (meta && r.series_code) trdLabelsMap[r.series_code] = meta;
            });
        } catch (trdErr) {
            console.warn('[EXPEDIENTES] Advertencia obteniendo etiquetas TRD:', trdErr.message);
        }

        const previewRows = [];
        let matchedCount = 0;
        let withChangesCount = 0;
        let unchangedCount = 0;
        let notFoundCount = 0;
        let ambiguousCount = 0;

        for (let idx = 0; idx < rawRows.length; idx++) {
            const item = rawRows[idx];
            const keys = Object.keys(item);

            const findKey = (synonyms) => {
                const normSyns = synonyms.map(normField);
                const foundKey = keys.find(k => normSyns.includes(normField(k)));
                return foundKey ? item[foundKey] : undefined;
            };

            const rowId = findKey(['id', 'idexpediente', 'identificador']);
            const rowCode = findKey(['codigoexpediente', 'codexp', 'nroexpediente', 'expediente', 'codigo']);
            const rowTitle = findKey(['titulo', 'nombreexpediente', 'asunto', 'descripcion', 'nombre', 'nombrecompleto']);
            const rowBox = findKey(['idcaja', 'caja', 'cajano', 'nocaja', 'boxid']);
            const rowDate = findKey(['fechaapertura', 'fechainicio', 'apertura', 'fecha']);
            const rowSubserie = findKey(['subserie', 'codsubserie', 'codigosubserie', 'trd', 'codtrd']);
            const rowStorage = findKey(['tipoalmacenamiento', 'tiposoporte', 'soporte']);

            const rowMeta = {};
            for (let m = 1; m <= 8; m++) {
                const mVal = findKey([`valor${m}`, `valor ${m}`, `metadato${m}`, `metadato ${m}`, `meta${m}`]);
                if (mVal !== undefined) {
                    rowMeta[`valor${m}`] = String(mVal).trim();
                }
            }

            // Find record in DB
            let query = '';
            let params = [];
            let matchType = '';

            const numId = parseInt(rowId, 10);
            if (!isNaN(numId) && numId > 0) {
                query = 'SELECT * FROM expedientes WHERE id = $1';
                params = [numId];
                matchType = `ID: ${numId}`;
            } else if (rowCode && String(rowCode).trim() !== '') {
                query = 'SELECT * FROM expedientes WHERE LOWER(TRIM(expediente_code)) = LOWER(TRIM($1))';
                params = [String(rowCode).trim()];
                matchType = `Código: ${rowCode}`;
            } else if (rowTitle && String(rowTitle).trim() !== '') {
                query = 'SELECT * FROM expedientes WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))';
                params = [String(rowTitle).trim()];
                matchType = `Título: ${rowTitle}`;
            } else if (rowMeta.valor1 && String(rowMeta.valor1).trim() !== '') {
                query = `SELECT * FROM expedientes WHERE metadata_values ILIKE $1`;
                params = [`%${String(rowMeta.valor1).trim()}%`];
                matchType = `Valor 1: ${rowMeta.valor1}`;
            }

            if (!query) {
                notFoundCount++;
                previewRows.push({
                    rowIndex: idx + 1,
                    status: 'not_found',
                    statusText: 'Sin datos clave para identificar el expediente (se requiere ID, Código o Título)',
                    matchType: 'N/A',
                    title: rowTitle || 'Sin Título',
                    expediente_code: rowCode || '',
                    changes: [],
                    original: null,
                    proposed: item
                });
                continue;
            }

            const dbRes = await client.query(query, params);
            if (dbRes.rowCount === 0) {
                notFoundCount++;
                previewRows.push({
                    rowIndex: idx + 1,
                    status: 'not_found',
                    statusText: `No encontrado en la base de datos (${matchType})`,
                    matchType,
                    title: rowTitle || 'Sin Título',
                    expediente_code: rowCode || '',
                    changes: [],
                    original: null,
                    proposed: item
                });
            } else if (dbRes.rowCount > 1) {
                ambiguousCount++;
                previewRows.push({
                    rowIndex: idx + 1,
                    status: 'ambiguous',
                    statusText: `Coincide con ${dbRes.rowCount} expedientes. Especifique el ID para desambiguar.`,
                    matchType,
                    title: rowTitle || dbRes.rows[0].title,
                    expediente_code: rowCode || dbRes.rows[0].expediente_code,
                    changes: [],
                    original: dbRes.rows[0],
                    proposed: item
                });
            } else {
                matchedCount++;
                const existing = dbRes.rows[0];
                let existingMeta = {};
                try {
                    existingMeta = typeof existing.metadata_values === 'string' 
                        ? JSON.parse(existing.metadata_values || '{}') 
                        : (existing.metadata_values || {});
                } catch (e) {
                    existingMeta = {};
                }

                const subLabels = trdLabelsMap[existing.subserie] || {};
                const getMetaLabel = (mKey) => {
                    const idxStr = mKey.replace('valor', '');
                    const custom = subLabels[`meta_${idxStr}`] || subLabels[mKey];
                    return custom ? `${custom} (Valor ${idxStr})` : `Metadato ${idxStr}`;
                };

                const changes = [];

                const checkDiff = (field, label, oldV, newV, isDate = false) => {
                    if (newV === undefined || newV === null) return;
                    const cleanNew = String(newV).trim();
                    if (cleanNew === '') return;

                    let oldStr = oldV !== undefined && oldV !== null ? String(oldV).trim() : '';
                    let newStr = cleanNew;

                    if (isDate) {
                        const parsedOld = normalizeDateVal(oldStr);
                        const parsedNew = normalizeDateVal(newStr);
                        if (parsedOld && parsedNew) {
                            if (parsedOld !== parsedNew) {
                                changes.push({ field, label, oldVal: parsedOld, newVal: parsedNew });
                            }
                            return;
                        }
                    }

                    if (oldStr !== newStr) {
                        changes.push({ field, label, oldVal: oldStr || '(Vacío)', newVal: newStr });
                    }
                };

                if (rowCode !== undefined) checkDiff('expediente_code', 'Código Expediente', existing.expediente_code, rowCode);
                if (rowTitle !== undefined) checkDiff('title', 'Título', existing.title, rowTitle);
                if (rowBox !== undefined) checkDiff('box_id', 'Caja', existing.box_id, rowBox);
                if (rowDate !== undefined) checkDiff('opening_date', 'Fecha Apertura', existing.opening_date, rowDate, true);
                if (rowSubserie !== undefined) checkDiff('subserie', 'Subserie TRD', existing.subserie, rowSubserie);
                if (rowStorage !== undefined) checkDiff('storage_type', 'Tipo Soporte', existing.storage_type, rowStorage);

                for (let m = 1; m <= 8; m++) {
                    const mKey = `valor${m}`;
                    if (rowMeta[mKey] !== undefined) {
                        checkDiff(mKey, getMetaLabel(mKey), existingMeta[mKey], rowMeta[mKey]);
                    }
                }

                if (changes.length > 0) {
                    withChangesCount++;
                    previewRows.push({
                        rowIndex: idx + 1,
                        id: existing.id,
                        status: 'changed',
                        statusText: `${changes.length} campo(s) a actualizar`,
                        matchType,
                        title: existing.title || rowTitle,
                        expediente_code: existing.expediente_code || rowCode,
                        changes,
                        original: existing,
                        proposed: item
                    });
                } else {
                    unchangedCount++;
                    previewRows.push({
                        rowIndex: idx + 1,
                        id: existing.id,
                        status: 'unchanged',
                        statusText: 'Sin cambios (datos idénticos)',
                        matchType,
                        title: existing.title,
                        expediente_code: existing.expediente_code,
                        changes: [],
                        original: existing,
                        proposed: item
                    });
                }
            }
        }

        res.json({
            summary: {
                total: rawRows.length,
                matched: matchedCount,
                withChanges: withChangesCount,
                unchanged: unchangedCount,
                notFound: notFoundCount,
                ambiguous: ambiguousCount
            },
            previewRows
        });

    } catch (err) {
        console.error('[EXPEDIENTES] Error en mass-update-preview:', err);
        res.status(500).json({ error: 'Error analizando datos en el servidor: ' + err.message });
    } finally {
        client.release();
    }
});

// POST mass update apply (Executes verified changes)
router.post('/mass-update-apply', async (req, res) => {
    const { updates, ignoreEmpty = true } = req.body;
    if (!Array.isArray(updates) || updates.length === 0) {
        return res.status(400).json({ error: 'No se enviaron registros para actualizar.' });
    }

    const client = await (db.pool || db).connect();
    try {
        await client.query('BEGIN');
        let updatedCount = 0;
        const errors = [];

        for (let i = 0; i < updates.length; i++) {
            const upd = updates[i];
            const { id, changes } = upd;

            if (!id || !changes || !Array.isArray(changes) || changes.length === 0) {
                continue;
            }

            try {
                const curRes = await client.query('SELECT * FROM expedientes WHERE id = $1', [id]);
                if (curRes.rowCount === 0) {
                    errors.push({ id, error: 'Expediente no encontrado en la base de datos' });
                    continue;
                }

                const current = curRes.rows[0];
                let currentMeta = {};
                try {
                    currentMeta = typeof current.metadata_values === 'string'
                        ? JSON.parse(current.metadata_values || '{}')
                        : (current.metadata_values || {});
                } catch (e) {
                    currentMeta = {};
                }

                let newCode = current.expediente_code;
                let newTitle = current.title;
                let newBox = current.box_id;
                let newDate = current.opening_date;
                let newSubserie = current.subserie;
                let newStorage = current.storage_type;

                changes.forEach(ch => {
                    const { field, newVal } = ch;
                    if (newVal === undefined || newVal === null) return;
                    if (ignoreEmpty && String(newVal).trim() === '') return;

                    if (field === 'expediente_code') newCode = String(newVal).trim();
                    else if (field === 'title') newTitle = String(newVal).trim();
                    else if (field === 'box_id') newBox = String(newVal).trim();
                    else if (field === 'opening_date') newDate = normalizeDateVal(newVal);
                    else if (field === 'subserie') newSubserie = String(newVal).trim();
                    else if (field === 'storage_type') newStorage = String(newVal).trim();
                    else if (field.startsWith('valor')) {
                        currentMeta[field] = String(newVal).trim();
                    }
                });

                const cleanedMeta = correctMetadata(currentMeta);

                await client.query(`
                    UPDATE expedientes SET
                        expediente_code = $1,
                        title = $2,
                        box_id = $3,
                        opening_date = $4,
                        subserie = $5,
                        storage_type = $6,
                        metadata_values = $7
                    WHERE id = $8
                `, [newCode, newTitle, newBox, newDate, newSubserie, newStorage, JSON.stringify(cleanedMeta), id]);

                updatedCount++;
            } catch (itemErr) {
                console.error(`[EXPEDIENTES] Error actualizando expediente ID ${id}:`, itemErr);
                errors.push({ id, error: itemErr.message });
            }
        }

        await client.query('COMMIT');
        console.log(`[EXPEDIENTES] Actualización masiva completada: ${updatedCount} actualizados, ${errors.length} errores.`);
        res.json({
            success: true,
            message: `Actualización masiva completada con éxito. ${updatedCount} expedientes actualizados.`,
            updatedCount,
            errors
        });

    } catch (fatalErr) {
        await client.query('ROLLBACK');
        console.error('[EXPEDIENTES] Error fatal en mass-update-apply:', fatalErr);
        res.status(500).json({ error: 'Fallo crítico al actualizar en base de datos: ' + fatalErr.message });
    } finally {
        client.release();
    }
});

// PUT update expediente
router.put('/:id', (req, res) => {
    const { id } = req.params;
    const { 
        expediente_code, box_id, opening_date, subserie, 
        regional, centro, dependencia,
        storage_type, title, metadata_values 
    } = req.body;
    
    // Get current record to merge if partial update
    db.get("SELECT * FROM expedientes WHERE id = ?", [id], (err, row) => {
        if (err || !row) return res.status(404).json({ error: 'Expediente no encontrado' });

        const query = `
            UPDATE expedientes 
            SET expediente_code = ?, box_id = ?, opening_date = ?, subserie = ?, 
                regional = ?, centro = ?, dependencia = ?,
                storage_type = ?, title = ?, metadata_values = ?
            WHERE id = ?
        `;
        const params = [
            expediente_code !== undefined ? expediente_code : row.expediente_code,
            box_id !== undefined ? box_id : row.box_id,
            opening_date !== undefined ? opening_date : row.opening_date,
            subserie !== undefined ? subserie : row.subserie,
            regional !== undefined ? regional : row.regional,
            centro !== undefined ? centro : row.centro,
            dependencia !== undefined ? dependencia : row.dependencia,
            storage_type !== undefined ? storage_type : row.storage_type,
            title !== undefined ? title : row.title,
            metadata_values !== undefined ? JSON.stringify(correctMetadata(metadata_values)) : row.metadata_values,
            id
        ];

        db.run(query, params, function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true, message: 'Expediente actualizado correctamente' });
        });
    });
});

// DELETE expediente (con protección de documentos y limpieza en cascada de asignaciones, paquetes y caché)
router.delete('/:id', async (req, res) => {
    const expId = parseInt(req.params.id, 10);
    if (!Number.isFinite(expId)) {
        return res.status(400).json({ error: 'ID de expediente inválido' });
    }

    const { pool } = require('../database_pg');
    try {
        if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
            const permRes = await pool.query(`
                SELECT 1 FROM expedientes e
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series s ON (e.subserie = s.series_code OR e.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
                JOIN user_trd_permissions p ON p.user_id = $1 AND p.can_edit = 1 AND (p.series_id = s.id OR p.subseries_id = sub.id)
                WHERE e.id = $2
                LIMIT 1
            `, [req.user.id, expId]);
            if (permRes.rowCount === 0) {
                return res.status(403).json({ error: 'No tiene permisos para eliminar este expediente' });
            }
        }

        const docCnt = await pool.query('SELECT COUNT(*)::int AS c FROM documents WHERE expediente_id = $1', [expId]);
        if ((docCnt.rows[0]?.c || 0) > 0) {
            return res.status(400).json({
                error: `Protegido: el expediente contiene ${docCnt.rows[0].c} documento(s) cargado(s) y no puede eliminarse sin reasignarlos o borrarlos antes.`
            });
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query('DELETE FROM expediente_assignments WHERE expediente_id = $1', [expId]);
            await client.query('DELETE FROM paquete_items WHERE expediente_id = $1', [expId]);
            await client.query(`
                UPDATE expediente_ready_notifications
                SET expediente_ids = array_remove(expediente_ids, $1),
                    total_expedientes = GREATEST(0, cardinality(array_remove(expediente_ids, $1)))
                WHERE $1 = ANY(expediente_ids)
            `, [expId]).catch(() => {});
            const delRes = await client.query('DELETE FROM expedientes WHERE id = $1 RETURNING id', [expId]);
            if (delRes.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ error: 'Expediente no encontrado' });
            }
            await client.query('COMMIT');
        } catch (txErr) {
            await client.query('ROLLBACK').catch(() => {});
            throw txErr;
        } finally {
            client.release();
        }

        invalidateSeguimientoCacheSafe();
        return res.json({ success: true, message: 'Expediente eliminado correctamente y contadores actualizados' });
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// GET run-deduplicate manually
router.get('/run-deduplicate', async (req, res) => {
    // Only allow admin or superadmin
    if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
        return res.status(403).json({ error: 'No autorizado' });
    }

    const { pool } = require('../database_pg');
    try {
        console.log('[MANUAL MIGRATION] Running deduplicate...');
        const queryRes = await pool.query('SELECT id, expediente_code, title, subserie, box_id, metadata_values FROM expedientes');
        const list = queryRes.rows;
        
        const groups = {};
        for (const row of list) {
            let key = '';
            if (row.expediente_code && row.expediente_code.trim() !== '') {
                key = `code:${row.expediente_code.trim()}`;
            } else {
                let metaStr = '';
                if (row.metadata_values) {
                    try {
                        const mObj = typeof row.metadata_values === 'string' ? JSON.parse(row.metadata_values) : row.metadata_values;
                        metaStr = Object.keys(mObj).sort().map(k => `${k}:${mObj[k]}`).join('|');
                    } catch (e) {
                        metaStr = String(row.metadata_values);
                    }
                }
                key = `meta:${(row.title || '').trim().toLowerCase()}|${(row.subserie || '').trim()}|${(row.box_id || '').trim()}|${metaStr}`;
            }
            
            if (!groups[key]) {
                groups[key] = [];
            }
            groups[key].push(row);
        }
        
        let totalDeduplicated = 0;
        const log = [];
        
        for (const key of Object.keys(groups)) {
            const group = groups[key];
            if (group.length > 1) {
                group.sort((a, b) => a.id - b.id);
                const primaryId = group[0].id;
                const duplicateIds = group.slice(1).map(r => r.id);
                
                log.push(`Grupo duplicado. Primario: ${primaryId}. Duplicados: ${duplicateIds.join(', ')}`);
                
                // 1. Move documents
                const docRes = await pool.query(
                    'UPDATE documents SET expediente_id = $1 WHERE expediente_id = ANY($2::int[])',
                    [primaryId, duplicateIds]
                );
                log.push(`  Movidos ${docRes.rowCount} documentos al primario ${primaryId}`);
                
                // 2. Move assignments (delete duplicates, update others)
                const delAssignDup = await pool.query(`
                    DELETE FROM expediente_assignments
                    WHERE expediente_id = ANY($1::int[])
                      AND user_id IN (
                          SELECT user_id FROM expediente_assignments WHERE expediente_id = $2
                      )
                `, [duplicateIds, primaryId]);
                log.push(`  Eliminadas ${delAssignDup.rowCount} asignaciones que causarían conflicto`);

                const updAssign = await pool.query(
                    'UPDATE expediente_assignments SET expediente_id = $1 WHERE expediente_id = ANY($2::int[])',
                    [primaryId, duplicateIds]
                );
                log.push(`  Movidas ${updAssign.rowCount} asignaciones al primario ${primaryId}`);

                // 3. Move package items (delete duplicates, update others)
                const delPkgDup = await pool.query(`
                    DELETE FROM paquete_items 
                    WHERE expediente_id = ANY($1::int[])
                      AND paquete_id IN (
                          SELECT paquete_id FROM paquete_items WHERE expediente_id = $2
                      )
                `, [duplicateIds, primaryId]);
                log.push(`  Eliminados ${delPkgDup.rowCount} items de paquetes que causarían conflicto`);

                const updPkg = await pool.query(
                    'UPDATE paquete_items SET expediente_id = $1 WHERE expediente_id = ANY($2::int[])',
                    [primaryId, duplicateIds]
                );
                log.push(`  Movidos ${updPkg.rowCount} items de paquetes al primario ${primaryId}`);
                
                // 4. Delete duplicate expedientes
                const delRes = await pool.query(
                    'DELETE FROM expedientes WHERE id = ANY($1::int[])',
                    [duplicateIds]
                );
                log.push(`  Eliminados ${delRes.rowCount} expedientes duplicados de la tabla expedientes`);
                
                totalDeduplicated += delRes.rowCount;
            }
        }
        
        res.json({
            success: true,
            totalDeduplicated,
            log
        });
    } catch (err) {
        console.error('[MANUAL MIGRATION] Error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// Automatic Migration: Deduplicate expedientes table on startup
// ──────────────────────────────────────────────────────────────
(async () => {
    // Wait slightly for database pool initialization
    await new Promise(r => setTimeout(r, 2000));
    const { pool } = require('../database_pg');
    
    try {
        console.log('[MIGRATION] Checking for duplicate records in expedientes...');
        
        // Find duplicate groups of expedientes
        const res = await pool.query('SELECT id, expediente_code, title, subserie, box_id, metadata_values FROM expedientes');
        const list = res.rows;
        
        const groups = {};
        for (const row of list) {
            let key = '';
            if (row.expediente_code && row.expediente_code.trim() !== '') {
                key = `code:${row.expediente_code.trim()}`;
            } else {
                // Include custom metadata values to distinguish different individuals
                let metaStr = '';
                if (row.metadata_values) {
                    try {
                        const mObj = typeof row.metadata_values === 'string' ? JSON.parse(row.metadata_values) : row.metadata_values;
                        metaStr = Object.keys(mObj).sort().map(k => `${k}:${mObj[k]}`).join('|');
                    } catch (e) {
                        metaStr = String(row.metadata_values);
                    }
                }
                key = `meta:${(row.title || '').trim().toLowerCase()}|${(row.subserie || '').trim()}|${(row.box_id || '').trim()}|${metaStr}`;
            }
            
            if (!groups[key]) {
                groups[key] = [];
            }
            groups[key].push(row);
        }
        
        let totalDeduplicated = 0;
        
        for (const key of Object.keys(groups)) {
            const group = groups[key];
            if (group.length > 1) {
                // Sort by ID to ensure we keep the oldest one (smallest ID)
                group.sort((a, b) => a.id - b.id);
                
                const primaryId = group[0].id;
                const duplicateIds = group.slice(1).map(r => r.id);
                
                console.log(`[MIGRATION] Duplicate group found. Primary ID: ${primaryId}. Duplicate IDs: ${duplicateIds.join(', ')}`);
                
                // 1. Move documents from duplicate expedientes to the primary one
                await pool.query(
                    'UPDATE documents SET expediente_id = $1 WHERE expediente_id = ANY($2::int[])',
                    [primaryId, duplicateIds]
                );
                
                // 2. Move assignments from duplicate expedientes to the primary one
                await pool.query(`
                    DELETE FROM expediente_assignments
                    WHERE expediente_id = ANY($1::int[])
                      AND user_id IN (
                          SELECT user_id FROM expediente_assignments WHERE expediente_id = $2
                      )
                `, [duplicateIds, primaryId]);
                await pool.query(
                    'UPDATE expediente_assignments SET expediente_id = $1 WHERE expediente_id = ANY($2::int[])',
                    [primaryId, duplicateIds]
                );

                // 3. Move items in packages (paquete_items)
                await pool.query(`
                    DELETE FROM paquete_items 
                    WHERE expediente_id = ANY($1::int[])
                      AND paquete_id IN (
                          SELECT paquete_id FROM paquete_items WHERE expediente_id = $2
                      )
                `, [duplicateIds, primaryId]);
                await pool.query(
                    'UPDATE paquete_items SET expediente_id = $1 WHERE expediente_id = ANY($2::int[])',
                    [primaryId, duplicateIds]
                );
                
                // 4. Finally delete the duplicate expedientes themselves
                const delRes = await pool.query(
                    'DELETE FROM expedientes WHERE id = ANY($1::int[])',
                    [duplicateIds]
                );
                
                totalDeduplicated += delRes.rowCount;
            }
        }
        
        if (totalDeduplicated > 0) {
            console.log(`[MIGRATION] Deduplication completed. Cleaned up ${totalDeduplicated} duplicate expedientes.`);
        } else {
            console.log('[MIGRATION] No duplicate expedientes found.');
        }
    } catch (err) {
        console.error('[MIGRATION] Error during duplicate expedientes cleanup:', err.message);
    }
})();

// POST /batch-match - Fast bulk matching of extracted tokens (Cédula, TI, Código 2026EX, Ficha) to accessible expedientes
router.post('/batch-match', async (req, res) => {
    try {
        const rawTokens = Array.isArray(req.body?.tokens) ? req.body.tokens : [];
        const cleanTokens = [...new Set(
            rawTokens
                .map(t => String(t || '').trim())
                .filter(t => t.length >= 5 && t.length <= 80)
        )].slice(0, 120);

        if (cleanTokens.length === 0) {
            return res.json({ matches: {} });
        }

        const { pool } = require('../database_pg');
        const patterns = cleanTokens.map(t => `%${t}%`);
        const isAdmin = req.user && (req.user.role === 'admin' || req.user.role === 'superadmin');

        let rows = [];
        if (isAdmin) {
            const q = `
                SELECT e.id, e.expediente_code, e.title, e.subserie, e.box_id, e.opening_date, e.metadata_values,
                       MAX(sub.subseries_name) as subseries_name, MAX(s.series_name) as series_name
                FROM expedientes e
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series s ON (e.subserie = s.series_code OR e.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
                WHERE COALESCE(e.expediente_code, '') ILIKE ANY($1::text[])
                   OR COALESCE(e.title, '') ILIKE ANY($1::text[])
                   OR COALESCE(e.metadata_values, '') ILIKE ANY($1::text[])
                GROUP BY e.id
                LIMIT 400
            `;
            const r = await pool.query(q, [patterns]);
            rows = r.rows || [];
        } else if (req.user && req.user.id) {
            const permRes = await pool.query(
                `SELECT series_id, subseries_id FROM user_trd_permissions WHERE user_id = $1 AND can_view = 1`,
                [req.user.id]
            );
            const seriesIds = permRes.rows.map(p => p.series_id).filter(Boolean);
            const subseriesIds = permRes.rows.map(p => p.subseries_id).filter(Boolean);
            const paramSeriesIds = seriesIds.length > 0 ? seriesIds : [-1];
            const paramSubseriesIds = subseriesIds.length > 0 ? subseriesIds : [-1];

            const q = `
                SELECT e.id, e.expediente_code, e.title, e.subserie, e.box_id, e.opening_date, e.metadata_values,
                       MAX(sub.subseries_name) as subseries_name, MAX(s.series_name) as series_name
                FROM expedientes e
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series s ON (e.subserie = s.series_code OR e.subserie LIKE '%-' || s.series_code OR sub.series_id = s.id)
                WHERE (
                    COALESCE(e.expediente_code, '') ILIKE ANY($1::text[])
                    OR COALESCE(e.title, '') ILIKE ANY($1::text[])
                    OR COALESCE(e.metadata_values, '') ILIKE ANY($1::text[])
                )
                AND (
                    e.id IN (SELECT expediente_id FROM expediente_assignments WHERE user_id = $4)
                    OR s.id = ANY($2::int[])
                    OR sub.id = ANY($3::int[])
                )
                GROUP BY e.id
                LIMIT 400
            `;
            const r = await pool.query(q, [patterns, paramSeriesIds, paramSubseriesIds, req.user.id]);
            rows = r.rows || [];
        }

        const parsedRows = rows.map(row => {
            let mv = {};
            try { mv = row.metadata_values ? correctMetadata(JSON.parse(row.metadata_values)) : {}; } catch (_) {}
            return { ...row, metadata_values: mv, _raw_haystack: `${row.expediente_code || ''} ${row.title || ''} ${row.metadata_values || ''}`.toLowerCase() };
        });

        const matches = {};
        for (const tok of cleanTokens) {
            const low = tok.toLowerCase();
            const hits = parsedRows
                .filter(r => r._raw_haystack.includes(low))
                .slice(0, 5)
                .map(({ _raw_haystack, ...clean }) => clean);
            if (hits.length > 0) matches[tok] = hits;
        }

        res.json({ matches });
    } catch (err) {
        console.error('[batch-match] Error:', err);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
