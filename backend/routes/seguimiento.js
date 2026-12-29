const express = require('express');
const router = express.Router();
const xlsx = require('xlsx');
const { pool } = require('../database_pg');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');

// Habilitar extensión unaccent si no existe
pool.query('CREATE EXTENSION IF NOT EXISTS unaccent').catch(e => console.warn('[SEGUIMIENTO] unaccent extension patch error:', e.message));

// ──────────────────────────────────────────────────────────────
// Ensure the expediente_assignments table exists
// ──────────────────────────────────────────────────────────────
pool.query(`
    CREATE TABLE IF NOT EXISTS expediente_assignments (
        id SERIAL PRIMARY KEY,
        expediente_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        assigned_by INTEGER,
        assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        estado TEXT DEFAULT 'Pendiente',
        observaciones TEXT,
        paquete_id INTEGER,
        UNIQUE(expediente_id, user_id)
    )
`).catch(e => console.warn('[SEGUIMIENTO] Table init error:', e.message));

// Ensure paquete_id column exists if table was created previously without it
pool.query(`
    ALTER TABLE expediente_assignments ADD COLUMN IF NOT EXISTS paquete_id INTEGER;
`).catch(e => console.warn('[SEGUIMIENTO] Column paquete_id patch error:', e.message));

// Deduplicate and apply UNIQUE constraint to expediente_assignments table
pool.query(`
    DELETE FROM expediente_assignments a
    USING expediente_assignments b
    WHERE a.id < b.id 
      AND a.expediente_id = b.expediente_id 
      AND a.user_id = b.user_id;
`).then(() => {
    console.log('[MIGRATION] Duplicates removed from expediente_assignments.');
    return pool.query(`
        ALTER TABLE expediente_assignments ADD CONSTRAINT expediente_assignments_unique_exp_user UNIQUE (expediente_id, user_id);
    `);
}).then(() => {
    console.log('[MIGRATION] UNIQUE constraint added to expediente_assignments.');
}).catch(e => {
    console.warn('[MIGRATION] Constraint/Deduplication check info:', e.message);
});

pool.query(`
    CREATE TABLE IF NOT EXISTS expediente_paquetes (
        id SERIAL PRIMARY KEY,
        nombre TEXT NOT NULL,
        descripcion TEXT,
        user_id INTEGER NOT NULL,
        created_by INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        estado TEXT DEFAULT 'Activo'
    )
`).catch(e => console.warn('[SEGUIMIENTO] paquetes table error:', e.message));

pool.query(`
    CREATE TABLE IF NOT EXISTS paquete_items (
        id SERIAL PRIMARY KEY,
        paquete_id INTEGER NOT NULL,
        expediente_id INTEGER NOT NULL,
        UNIQUE(paquete_id, expediente_id)
    )
`).catch(e => console.warn('[SEGUIMIENTO] paquete_items table error:', e.message));

pool.query(`
    CREATE TABLE IF NOT EXISTS expediente_ready_notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        supervisor_id INTEGER,
        codigo_trd TEXT,
        nombre_trd TEXT,
        vigencia TEXT,
        expediente_ids INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
        total_expedientes INTEGER NOT NULL DEFAULT 0,
        total_documentos INTEGER NOT NULL DEFAULT 0,
        observaciones TEXT,
        estado TEXT NOT NULL DEFAULT 'PENDIENTE_REVISION',
        reviewed_by INTEGER,
        reviewed_at TIMESTAMP,
        respuesta_revision TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
`).catch(e => console.warn('[SEGUIMIENTO] expediente_ready_notifications table error:', e.message));

// Helper: extrae los campos oficiales definidos en Esquema de Metadatos (Hoja CENTROS DE FORMACION)
function extractOfficialMetadataFields(rawLabels) {
    if (!rawLabels) return [];
    let obj = rawLabels;
    if (typeof rawLabels === 'string') {
        try { obj = JSON.parse(rawLabels); } catch (_) { return []; }
    }
    if (!obj || typeof obj !== 'object') return [];
    const fields = [];
    for (let i = 1; i <= 8; i++) {
        const lbl = String(obj[`meta_${i}`] || '').trim();
        if (lbl && !/^valor\s*\d+$/i.test(lbl)) {
            fields.push({ idx: i, key: `valor${i}`, metaKey: `meta_${i}`, label: lbl });
        }
    }
    return fields;
}

function parseMetaValuesObj(rawValues) {
    const clean = { valor1: '', valor2: '', valor3: '', valor4: '', valor5: '', valor6: '', valor7: '', valor8: '' };
    if (!rawValues) return clean;
    let obj = rawValues;
    if (typeof rawValues === 'string') {
        try { obj = JSON.parse(rawValues); } catch (_) { return clean; }
    }
    if (!obj || typeof obj !== 'object') return clean;
    for (let i = 1; i <= 8; i++) {
        const v = obj[`valor${i}`];
        clean[`valor${i}`] = v !== undefined && v !== null ? String(v).trim() : '';
    }
    return clean;
}

// ────────────────�// ──────────────────────────────────────────────────────────────
// Helper: garantiza permisos TRD (can_view=1, can_upload=1) cuando se asignan expedientes o paquetes
async function ensureUserTrdPermsOnAssign(client, userId, expedienteIds) {
    const uId = Number(userId);
    const cleanExps = [...new Set((expedienteIds || []).map(Number).filter(Boolean))];
    if (!uId || cleanExps.length === 0) return;

    const uRes = await client.query(
        `SELECT id FROM users WHERE id = $1 AND role NOT IN ('admin', 'superadmin')`,
        [uId]
    );
    if (uRes.rowCount === 0) return;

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

const zlib = require('zlib');
const { promisify } = require('util');
const gzipAsync = promisify(zlib.gzip);

const estadisticasCache = new Map();
const estadisticasInFlight = new Map();
const ESTADISTICAS_CACHE_TTL_MS = 5 * 60 * 1000;   // 5 min fresco
const ESTADISTICAS_STALE_TTL_MS = 30 * 60 * 1000;  // 30 min stale-while-revalidate
function invalidateEstadisticasCache() {
    estadisticasCache.clear();
}
router.invalidateEstadisticasCache = invalidateEstadisticasCache;

function sendCachedEstadisticas(req, res, entry) {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (entry.gzipBuf && acceptEnc.includes('gzip')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', entry.gzipBuf.length);
        return res.end(entry.gzipBuf);
    }
    if (entry.jsonBuf) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', entry.jsonBuf.length);
        return res.end(entry.jsonBuf);
    }
    return res.json(entry.payload);
}

router.get('/estadisticas', requireAuth, async (req, res) => {
    const isAdminRole = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    const cacheKey = isAdminRole ? 'admin' : `user:${req.user?.id}`;
    const forceRefresh = req.query?.refresh === '1';
    const cached = !forceRefresh ? estadisticasCache.get(cacheKey) : null;

    const runCompute = () => {
        if (estadisticasInFlight.has(cacheKey)) {
            return estadisticasInFlight.get(cacheKey);
        }
        const promise = (async () => {
        // 1. Avance individual por expediente (optimizado con Hash Joins directos sin explosión cartesiana expedientes × tipologías)
        const expAvance = await pool.query(`
            WITH doc_typs AS (
                SELECT expediente_id, UPPER(UNACCENT(typology_name)) AS norm_typ
                FROM documents
                WHERE expediente_id IS NOT NULL AND typology_name IS NOT NULL
                GROUP BY expediente_id, UPPER(UNACCENT(typology_name))
            ),
            doc_counts AS (
                SELECT
                    expediente_id,
                    COUNT(*)::int AS total_docs,
                    COUNT(*) FILTER (WHERE status = 'Cargado')::int AS docs_cargados_aes,
                    COUNT(*) FILTER (WHERE status = 'Pendiente' OR status IS NULL)::int AS docs_pendientes_aes,
                    COUNT(*) FILTER (WHERE COALESCE(onbase_verified, 0) > 0)::int AS docs_verificados_aes
                FROM documents
                WHERE expediente_id IS NOT NULL
                GROUP BY expediente_id
            ),
            user_exp_links AS (
                SELECT expediente_id, user_id FROM expediente_assignments
                UNION
                SELECT DISTINCT d.expediente_id, d.user_id
                FROM documents d
                JOIN users u ON u.id = d.user_id
                WHERE d.expediente_id IS NOT NULL
                  AND d.user_id IS NOT NULL
                  AND u.role NOT IN ('admin', 'superadmin')
            ),
            exp_users AS (
                SELECT
                    uel.expediente_id,
                    ARRAY_AGG(DISTINCT uel.user_id) AS assigned_user_ids,
                    ARRAY_AGG(DISTINCT u.supervisor_id) FILTER (WHERE u.supervisor_id IS NOT NULL) AS assigned_supervisor_ids,
                    STRING_AGG(DISTINCT u.full_name, ', ') AS responsables_nombres
                FROM user_exp_links uel
                LEFT JOIN users u ON u.id = uel.user_id
                GROUP BY uel.expediente_id
            ),
            sub_lookup AS (
                SELECT DISTINCT ON (UPPER(TRIM(subseries_code)))
                    id, series_id, subseries_code, subseries_name, metadata_labels,
                    UPPER(TRIM(subseries_code)) AS clean_code
                FROM trd_subseries
                WHERE subseries_code IS NOT NULL
                ORDER BY UPPER(TRIM(subseries_code)), id ASC
            ),
            ser_lookup AS (
                SELECT DISTINCT ON (UPPER(TRIM(series_code)))
                    id, dependency_id, series_code, series_name, metadata_labels,
                    UPPER(TRIM(series_code)) AS clean_code
                FROM trd_series
                WHERE series_code IS NOT NULL
                ORDER BY UPPER(TRIM(series_code)), id ASC
            ),
            exp_trd AS (
                SELECT
                    e.id AS exp_id,
                    COALESCE(sub_exact.id, sub_tail.id) AS sub_id,
                    COALESCE(sub_exact.subseries_name, sub_tail.subseries_name) AS subseries_name,
                    COALESCE(sub_exact.metadata_labels, sub_tail.metadata_labels) AS sub_meta_labels,
                    COALESCE(ser_via_sub.id, ser_exact.id, ser_tail.id) AS ser_id,
                    COALESCE(ser_via_sub.dependency_id, ser_exact.dependency_id, ser_tail.dependency_id) AS dep_id,
                    COALESCE(ser_via_sub.series_name, ser_exact.series_name, ser_tail.series_name) AS series_name,
                    COALESCE(ser_via_sub.metadata_labels, ser_exact.metadata_labels, ser_tail.metadata_labels) AS ser_meta_labels
                FROM expedientes e
                LEFT JOIN sub_lookup sub_exact ON sub_exact.clean_code = UPPER(TRIM(e.subserie))
                LEFT JOIN sub_lookup sub_tail  ON sub_exact.id IS NULL AND POSITION('-' IN e.subserie) > 0
                    AND sub_tail.clean_code = UPPER(TRIM(REGEXP_REPLACE(e.subserie, '^.*-', '')))
                LEFT JOIN trd_series ser_via_sub ON ser_via_sub.id = COALESCE(sub_exact.series_id, sub_tail.series_id)
                LEFT JOIN ser_lookup ser_exact ON ser_via_sub.id IS NULL AND ser_exact.clean_code = UPPER(TRIM(e.subserie))
                LEFT JOIN ser_lookup ser_tail  ON ser_via_sub.id IS NULL AND ser_exact.id IS NULL AND POSITION('-' IN e.subserie) > 0
                    AND ser_tail.clean_code = UPPER(TRIM(REGEXP_REPLACE(e.subserie, '^.*-', '')))
            ),
            tt_sub_unique AS (
                SELECT subseries_id, UPPER(UNACCENT(typology_name)) AS norm_typ, COUNT(*)::int AS typ_ids_cnt
                FROM trd_typologies
                WHERE subseries_id IS NOT NULL AND typology_name IS NOT NULL
                GROUP BY subseries_id, UPPER(UNACCENT(typology_name))
            ),
            tt_ser_unique AS (
                SELECT series_id, UPPER(UNACCENT(typology_name)) AS norm_typ, COUNT(*)::int AS typ_ids_cnt
                FROM trd_typologies
                WHERE subseries_id IS NULL AND series_id IS NOT NULL AND typology_name IS NOT NULL
                GROUP BY series_id, UPPER(UNACCENT(typology_name))
            ),
            tt_sub_req AS (
                SELECT subseries_id, SUM(typ_ids_cnt)::int AS req_cnt FROM tt_sub_unique GROUP BY subseries_id
            ),
            tt_ser_req AS (
                SELECT series_id, SUM(typ_ids_cnt)::int AS req_cnt FROM tt_ser_unique GROUP BY series_id
            ),
            exp_cargados_agg AS (
                SELECT
                    dt.expediente_id,
                    SUM(COALESCE(tsu.typ_ids_cnt, tseru.typ_ids_cnt, 0))::int AS cargados
                FROM doc_typs dt
                JOIN exp_trd et ON et.exp_id = dt.expediente_id
                LEFT JOIN tt_sub_unique tsu ON et.sub_id IS NOT NULL AND tsu.subseries_id = et.sub_id AND tsu.norm_typ = dt.norm_typ
                LEFT JOIN tt_ser_unique tseru ON et.sub_id IS NULL AND et.ser_id IS NOT NULL AND tseru.series_id = et.ser_id AND tseru.norm_typ = dt.norm_typ
                WHERE tsu.norm_typ IS NOT NULL OR tseru.norm_typ IS NOT NULL
                GROUP BY dt.expediente_id
            ),
            ready_exps AS (
                SELECT DISTINCT UNNEST(expediente_ids) AS exp_id
                FROM expediente_ready_notifications
                WHERE estado != 'DEVUELTO_AJUSTES'
            )
            SELECT 
                e.id, 
                e.expediente_code, 
                e.title, 
                COALESCE(
                    NULLIF(TRIM(org.subsection_name), ''),
                    NULLIF(TRIM(org.section_name), ''),
                    NULLIF(TRIM(e.dependencia), ''),
                    'Sin dependencia'
                ) as dependencia, 
                e.subserie,
                COALESCE(NULLIF(TRIM(e.subserie), ''), 'SIN_TRD') as codigo_trd,
                COALESCE(
                    NULLIF(TRIM(et.subseries_name), ''),
                    NULLIF(TRIM(et.series_name), ''),
                    NULLIF(TRIM(e.subserie), ''),
                    'Sin Clasificar TRD'
                ) as nombre_trd,
                CASE
                    WHEN et.sub_id IS NOT NULL THEN 'SUBSERIE'
                    WHEN et.ser_id IS NOT NULL THEN 'SERIE'
                    ELSE 'TRD'
                END as tipo_trd,
                COALESCE(
                    EXTRACT(YEAR FROM e.opening_date)::int::text,
                    SUBSTRING(e.expediente_code FROM '^(20[0-9]{2})'),
                    EXTRACT(YEAR FROM e.created_at)::int::text,
                    '2026'
                ) as vigencia,
                TO_CHAR(e.opening_date, 'YYYY-MM-DD') as fecha_apertura,
                COALESCE(
                    NULLIF(TRIM((e.metadata_values::jsonb)->>'valor4'), ''),
                    NULLIF(TRIM(e.subserie), ''),
                    '—'
                ) as ficha_grupo,
                COALESCE(
                    NULLIF(TRIM((e.metadata_values::jsonb)->>'valor6'), ''),
                    NULLIF(TRIM((e.metadata_values::jsonb)->>'valor1'), ''),
                    NULLIF(TRIM(e.title), ''),
                    'Sin Título'
                ) as titular_o_asunto,
                COALESCE(eu.assigned_user_ids, ARRAY[]::int[]) as assigned_user_ids,
                COALESCE(eu.assigned_supervisor_ids, ARRAY[]::int[]) as assigned_supervisor_ids,
                COALESCE(eu.responsables_nombres, 'Sin Asignar') as responsables_nombres,
                COALESCE(tsr.req_cnt, tserr.req_cnt, 0)::int as total_requeridos,
                COALESCE(eca.cargados, 0)::int as cargados,
                COALESCE(dc.docs_cargados_aes, 0)::int as docs_cargados_aes,
                COALESCE(dc.docs_pendientes_aes, 0)::int as docs_pendientes_aes,
                COALESCE(dc.docs_verificados_aes, 0)::int as docs_verificados_aes,
                COALESCE(dc.total_docs, 0)::int as total_docs,
                ROUND(
                    CASE WHEN COALESCE(tsr.req_cnt, tserr.req_cnt, 0) > 0
                         THEN COALESCE(eca.cargados, 0)::NUMERIC / COALESCE(tsr.req_cnt, tserr.req_cnt) * 100
                         ELSE 0
                    END, 1
                ) as avance,
                ROUND(
                    CASE WHEN COALESCE(dc.total_docs, 0) > 0
                         THEN COALESCE(dc.docs_cargados_aes, 0)::NUMERIC / dc.total_docs * 100
                         ELSE 0
                    END, 1
                ) as porcentaje_aes,
                CASE
                    WHEN COALESCE(dc.total_docs, 0) = 0 THEN 'SIN_DOCS'
                    WHEN COALESCE(dc.docs_cargados_aes, 0) >= COALESCE(dc.total_docs, 0) THEN 'CARGADO_AES'
                    WHEN COALESCE(dc.docs_cargados_aes, 0) > 0 THEN 'PARCIAL_AES'
                    ELSE 'PENDIENTE_AES'
                END as estado_aes,
                COALESCE(NULLIF(TRIM(e.storage_type), ''), 'ELECTRÓNICO') as storage_type,
                e.metadata_values,
                COALESCE(et.sub_meta_labels, et.ser_meta_labels) as raw_metadata_labels,
                (re.exp_id IS NOT NULL) as notificado_listo_aes
            FROM expedientes e
            JOIN exp_trd et ON et.exp_id = e.id
            LEFT JOIN organization_structure org ON org.id = et.dep_id
            LEFT JOIN tt_sub_req tsr ON et.sub_id IS NOT NULL AND tsr.subseries_id = et.sub_id
            LEFT JOIN tt_ser_req tserr ON et.sub_id IS NULL AND et.ser_id IS NOT NULL AND tserr.series_id = et.ser_id
            LEFT JOIN exp_cargados_agg eca ON eca.expediente_id = e.id
            LEFT JOIN doc_counts dc ON dc.expediente_id = e.id
            LEFT JOIN exp_users eu ON eu.expediente_id = e.id
            LEFT JOIN ready_exps re ON re.exp_id = e.id
            ORDER BY e.created_at DESC
        `);

        // Derivar avance por dependencia, por Serie/Subserie TRD + Vigencia, completitud de metadatos y suma global
        const depMap = new Map();
        const seriesVigenciaMap = new Map();
        const vigenciasSet = new Set();
        let sumTotalReqGlobal = 0;
        let sumCargadosGlobal = 0;
        let globalMetaCompletos = 0;
        let globalMetaIncompletos = 0;
        let globalNotificadosListos = 0;
        const expCargadosMap = new Map();

        for (const row of expAvance.rows) {
            const schemaFields = extractOfficialMetadataFields(row.raw_metadata_labels);
            const metaVals = parseMetaValuesObj(row.metadata_values);
            const missingLabels = [];
            let filledCount = 0;
            for (const f of schemaFields) {
                if (metaVals[f.key] && metaVals[f.key].length > 0) {
                    filledCount += 1;
                } else {
                    missingLabels.push(f.label);
                }
            }
            const metaCompletos = schemaFields.length === 0 || filledCount >= schemaFields.length;
            row.metadatos_valores = metaVals;
            row.metadatos_requeridos = schemaFields.length;
            row.metadatos_diligenciados = filledCount;
            row.metadatos_faltantes = missingLabels;
            row.metadatos_completos = metaCompletos;
            delete row.raw_metadata_labels;
            delete row.metadata_values;

            if (metaCompletos) globalMetaCompletos += 1;
            else globalMetaIncompletos += 1;
            if (row.notificado_listo_aes) globalNotificadosListos += 1;
            const dep = row.dependencia || 'Sin dependencia';
            const codTrd = row.codigo_trd || row.subserie || 'SIN_TRD';
            const nomTrd = row.nombre_trd || codTrd;
            const tipoTrd = row.tipo_trd || 'TRD';
            const vig = String(row.vigencia || '2026');
            vigenciasSet.add(vig);

            const reqCount = Number(row.total_requeridos) || 0;
            const cargCount = Number(row.cargados) || 0;
            const totDocs = Number(row.total_docs) || 0;
            const aesDocs = Number(row.docs_cargados_aes) || 0;
            const pendAesDocs = Number(row.docs_pendientes_aes) || 0;
            const verifAesDocs = Number(row.docs_verificados_aes) || 0;

            sumTotalReqGlobal += reqCount;
            sumCargadosGlobal += cargCount;
            expCargadosMap.set(row.id, cargCount);

            if (!depMap.has(dep)) {
                depMap.set(dep, {
                    dependencia: dep,
                    total_expedientes: 0,
                    expedientes_con_docs: 0,
                    expedientes_sin_docs: 0,
                    sum_req: 0,
                    sum_carg: 0,
                    total_documentos: 0,
                    expedientes_cargados_aes: 0,
                    expedientes_completos_aes: 0,
                    expedientes_pendientes_aes: 0,
                    documentos_cargados_aes: 0,
                    documentos_pendientes_aes: 0,
                    documentos_verificados_aes: 0
                });
            }
            const d = depMap.get(dep);
            d.total_expedientes += 1;
            if (totDocs > 0) {
                d.expedientes_con_docs += 1;
                if (aesDocs >= totDocs) d.expedientes_completos_aes += 1;
                if (aesDocs > 0) d.expedientes_cargados_aes += 1;
                if (pendAesDocs > 0) d.expedientes_pendientes_aes += 1;
            } else {
                d.expedientes_sin_docs += 1;
            }
            d.sum_req += reqCount;
            d.sum_carg += cargCount;
            d.total_documentos += totDocs;
            d.documentos_cargados_aes += aesDocs;
            d.documentos_pendientes_aes += pendAesDocs;
            d.documentos_verificados_aes += verifAesDocs;

            const svKey = `${codTrd}||${vig}`;
            if (!seriesVigenciaMap.has(svKey)) {
                seriesVigenciaMap.set(svKey, {
                    codigo_trd: codTrd,
                    nombre_trd: nomTrd,
                    tipo_trd: tipoTrd,
                    dependencia: dep,
                    vigencia: vig,
                    total_expedientes: 0,
                    expedientes_con_docs: 0,
                    expedientes_sin_docs: 0,
                    sum_req: 0,
                    sum_carg: 0,
                    total_documentos: 0,
                    expedientes_cargados_aes: 0,
                    expedientes_completos_aes: 0,
                    expedientes_pendientes_aes: 0,
                    documentos_cargados_aes: 0,
                    documentos_pendientes_aes: 0,
                    documentos_verificados_aes: 0
                });
            }
            const sv = seriesVigenciaMap.get(svKey);
            sv.total_expedientes += 1;
            if (totDocs > 0) {
                sv.expedientes_con_docs += 1;
                if (aesDocs >= totDocs) sv.expedientes_completos_aes += 1;
                if (aesDocs > 0) sv.expedientes_cargados_aes += 1;
                if (pendAesDocs > 0) sv.expedientes_pendientes_aes += 1;
            } else {
                sv.expedientes_sin_docs += 1;
            }
            sv.sum_req += reqCount;
            sv.sum_carg += cargCount;
            sv.total_documentos += totDocs;
            sv.documentos_cargados_aes += aesDocs;
            sv.documentos_pendientes_aes += pendAesDocs;
            sv.documentos_verificados_aes += verifAesDocs;
        }

        const depStatsRows = Array.from(depMap.values())
            .sort((a, b) => b.total_expedientes - a.total_expedientes)
            .map(d => ({
                dependencia: d.dependencia,
                total_expedientes: d.total_expedientes,
                expedientes_con_docs: d.expedientes_con_docs,
                expedientes_sin_docs: d.expedientes_sin_docs,
                porcentaje_cargue: d.total_expedientes > 0 ? Number(((d.expedientes_con_docs / d.total_expedientes) * 100).toFixed(1)) : 0,
                porcentaje_tipologias: d.sum_req > 0 ? Number(((d.sum_carg / d.sum_req) * 100).toFixed(1)) : 0,
                total_documentos: d.total_documentos,
                expedientes_cargados_aes: d.expedientes_cargados_aes,
                expedientes_completos_aes: d.expedientes_completos_aes,
                expedientes_pendientes_aes: d.expedientes_pendientes_aes,
                documentos_cargados_aes: d.documentos_cargados_aes,
                documentos_pendientes_aes: d.documentos_pendientes_aes,
                documentos_verificados_aes: d.documentos_verificados_aes,
                porcentaje_aes: d.total_documentos > 0 ? Number(((d.documentos_cargados_aes / d.total_documentos) * 100).toFixed(1)) : 0
            }));

        const seriesSubseriesVigenciaRows = Array.from(seriesVigenciaMap.values())
            .sort((a, b) => b.vigencia.localeCompare(a.vigencia) || b.total_expedientes - a.total_expedientes || a.codigo_trd.localeCompare(b.codigo_trd))
            .map(sv => ({
                codigo_trd: sv.codigo_trd,
                nombre_trd: sv.nombre_trd,
                tipo_trd: sv.tipo_trd,
                dependencia: sv.dependencia,
                vigencia: sv.vigencia,
                total_expedientes: sv.total_expedientes,
                expedientes_con_docs: sv.expedientes_con_docs,
                expedientes_sin_docs: sv.expedientes_sin_docs,
                porcentaje_cargue: sv.total_expedientes > 0 ? Number(((sv.expedientes_con_docs / sv.total_expedientes) * 100).toFixed(1)) : 0,
                porcentaje_tipologias: sv.sum_req > 0 ? Number(((sv.sum_carg / sv.sum_req) * 100).toFixed(1)) : 0,
                total_documentos: sv.total_documentos,
                expedientes_cargados_aes: sv.expedientes_cargados_aes,
                expedientes_completos_aes: sv.expedientes_completos_aes,
                expedientes_pendientes_aes: sv.expedientes_pendientes_aes,
                documentos_cargados_aes: sv.documentos_cargados_aes,
                documentos_pendientes_aes: sv.documentos_pendientes_aes,
                documentos_verificados_aes: sv.documentos_verificados_aes,
                porcentaje_aes: sv.total_documentos > 0 ? Number(((sv.documentos_cargados_aes / sv.total_documentos) * 100).toFixed(1)) : 0
            }));

        // 2. Avance real por usuario (con Supervisor), desglose por Ficha/Serie TRD, resumen global y tendencia en paralelo
        const [userStats, fichasPorUsuarioRes, viewerRes, globalCounts, tendencia] = await Promise.all([
            pool.query(`
                WITH exp_doc_agg AS (
                    SELECT
                        expediente_id,
                        COUNT(*)::int AS total_docs,
                        COUNT(*) FILTER (WHERE status = 'Cargado')::int AS docs_aes,
                        COUNT(*) FILTER (WHERE status = 'Pendiente' OR status IS NULL)::int AS docs_pend_aes,
                        COUNT(*) FILTER (WHERE COALESCE(onbase_verified, 0) > 0)::int AS docs_verif_aes,
                        COUNT(*) FILTER (WHERE DATE(created_at) = CURRENT_DATE OR DATE(load_date) = CURRENT_DATE)::int AS docs_hoy
                    FROM documents
                    WHERE expediente_id IS NOT NULL
                    GROUP BY expediente_id
                ),
                user_exp_links AS (
                    SELECT expediente_id, user_id FROM expediente_assignments
                    UNION
                    SELECT DISTINCT d.expediente_id, d.user_id
                    FROM documents d
                    JOIN users u2 ON u2.id = d.user_id
                    WHERE d.expediente_id IS NOT NULL
                      AND d.user_id IS NOT NULL
                      AND u2.role NOT IN ('admin', 'superadmin')
                ),
                ea_agg AS (
                    SELECT
                        ea.user_id,
                        COUNT(DISTINCT ea.expediente_id)::int AS expedientes_asignados,
                        COUNT(DISTINCT CASE WHEN COALESCE(eda.total_docs, 0) > 0 THEN ea.expediente_id END)::int AS expedientes_con_docs,
                        COUNT(DISTINCT CASE WHEN COALESCE(eda.total_docs, 0) = 0 THEN ea.expediente_id END)::int AS expedientes_sin_docs,
                        COUNT(DISTINCT CASE WHEN COALESCE(eda.docs_aes, 0) > 0 THEN ea.expediente_id END)::int AS expedientes_cargados_aes,
                        COUNT(DISTINCT CASE WHEN COALESCE(eda.total_docs, 0) > 0 AND COALESCE(eda.docs_aes, 0) >= COALESCE(eda.total_docs, 0) THEN ea.expediente_id END)::int AS expedientes_completos_aes,
                        COUNT(DISTINCT CASE WHEN COALESCE(eda.docs_pend_aes, 0) > 0 THEN ea.expediente_id END)::int AS expedientes_pendientes_aes,
                        COALESCE(SUM(COALESCE(eda.total_docs, 0)), 0)::int AS total_documentos,
                        COALESCE(SUM(COALESCE(eda.docs_aes, 0)), 0)::int AS documentos_cargados_aes,
                        COALESCE(SUM(COALESCE(eda.docs_pend_aes, 0)), 0)::int AS documentos_pendientes_aes,
                        COALESCE(SUM(COALESCE(eda.docs_verif_aes, 0)), 0)::int AS documentos_verificados_aes,
                        COALESCE(SUM(COALESCE(eda.docs_hoy, 0)), 0)::int AS docs_hoy
                    FROM user_exp_links ea
                    JOIN expedientes e_valid ON e_valid.id = ea.expediente_id
                    LEFT JOIN exp_doc_agg eda ON eda.expediente_id = ea.expediente_id
                    GROUP BY ea.user_id
                )
                SELECT
                    u.id AS user_id,
                    u.full_name AS usuario,
                    u.document_no,
                    u.area,
                    u.position,
                    u.contract_number,
                    u.supervisor_id,
                    COALESCE(u.is_supervisor, 0) AS is_supervisor,
                    sup.full_name AS supervisor_nombre,
                    sup.document_no AS supervisor_documento,
                    sup.position AS supervisor_cargo,
                    COALESCE(ea_agg.expedientes_asignados, 0) AS expedientes_asignados,
                    COALESCE(ea_agg.expedientes_con_docs, 0) AS expedientes_con_docs,
                    COALESCE(ea_agg.expedientes_sin_docs, 0) AS expedientes_sin_docs,
                    ROUND(
                        CASE WHEN COALESCE(ea_agg.expedientes_asignados, 0) > 0
                             THEN COALESCE(ea_agg.expedientes_con_docs, 0)::NUMERIC / ea_agg.expedientes_asignados * 100
                             ELSE 0
                        END, 1
                    ) AS porcentaje_cargue,
                    COALESCE(ea_agg.total_documentos, 0) AS total_documentos,
                    COALESCE(ea_agg.expedientes_cargados_aes, 0) AS expedientes_cargados_aes,
                    COALESCE(ea_agg.expedientes_completos_aes, 0) AS expedientes_completos_aes,
                    COALESCE(ea_agg.expedientes_pendientes_aes, 0) AS expedientes_pendientes_aes,
                    COALESCE(ea_agg.documentos_cargados_aes, 0) AS documentos_cargados_aes,
                    COALESCE(ea_agg.documentos_pendientes_aes, 0) AS documentos_pendientes_aes,
                    COALESCE(ea_agg.documentos_verificados_aes, 0) AS documentos_verificados_aes,
                    ROUND(
                        CASE WHEN COALESCE(ea_agg.total_documentos, 0) > 0
                             THEN COALESCE(ea_agg.documentos_cargados_aes, 0)::NUMERIC / ea_agg.total_documentos * 100
                             ELSE 0
                        END, 1
                    ) AS porcentaje_aes,
                    COALESCE(ea_agg.docs_hoy, 0) AS docs_hoy
                FROM users u
                LEFT JOIN users sup ON sup.id = u.supervisor_id
                LEFT JOIN ea_agg ON ea_agg.user_id = u.id
                WHERE u.is_active = 1
                ORDER BY COALESCE(ea_agg.expedientes_asignados, 0) DESC, u.full_name ASC
            `),
            pool.query(`
                WITH exp_docs AS (
                    SELECT
                        expediente_id,
                        COUNT(*)::int AS total_docs,
                        COUNT(*) FILTER (WHERE status = 'Cargado')::int AS docs_aes,
                        COUNT(*) FILTER (WHERE status = 'Pendiente' OR status IS NULL)::int AS docs_pend_aes,
                        COUNT(*) FILTER (WHERE COALESCE(onbase_verified, 0) > 0)::int AS docs_verif_aes
                    FROM documents
                    WHERE expediente_id IS NOT NULL
                    GROUP BY expediente_id
                ),
                user_exp_links AS (
                    SELECT expediente_id, user_id FROM expediente_assignments
                    UNION
                    SELECT DISTINCT d.expediente_id, d.user_id
                    FROM documents d
                    JOIN users u2 ON u2.id = d.user_id
                    WHERE d.expediente_id IS NOT NULL
                      AND d.user_id IS NOT NULL
                      AND u2.role NOT IN ('admin', 'superadmin')
                )
                SELECT
                    ea.user_id,
                    COALESCE(
                        NULLIF(TRIM((e.metadata_values::jsonb)->>'valor4'), ''),
                        NULLIF(TRIM(e.subserie), ''),
                        'SIN CLASIFICAR'
                    ) AS grupo_codigo,
                    COALESCE(
                        NULLIF(TRIM((e.metadata_values::jsonb)->>'valor3'), ''),
                        NULLIF(TRIM(sub.subseries_name), ''),
                        NULLIF(TRIM(ser.series_name), ''),
                        e.subserie
                    ) AS grupo_nombre,
                    e.subserie,
                    COUNT(DISTINCT e.id)::int AS expedientes_asignados,
                    COUNT(DISTINCT CASE WHEN COALESCE(ed.total_docs, 0) > 0 THEN e.id END)::int AS expedientes_con_docs,
                    COUNT(DISTINCT CASE WHEN COALESCE(ed.total_docs, 0) = 0 THEN e.id END)::int AS expedientes_sin_docs,
                    COUNT(DISTINCT CASE WHEN COALESCE(ed.docs_aes, 0) > 0 THEN e.id END)::int AS expedientes_cargados_aes,
                    COUNT(DISTINCT CASE WHEN COALESCE(ed.total_docs, 0) > 0 AND COALESCE(ed.docs_aes, 0) >= COALESCE(ed.total_docs, 0) THEN e.id END)::int AS expedientes_completos_aes,
                    COUNT(DISTINCT CASE WHEN COALESCE(ed.docs_pend_aes, 0) > 0 THEN e.id END)::int AS expedientes_pendientes_aes,
                    COALESCE(SUM(COALESCE(ed.total_docs, 0)), 0)::int AS total_documentos,
                    COALESCE(SUM(COALESCE(ed.docs_aes, 0)), 0)::int AS documentos_cargados_aes,
                    COALESCE(SUM(COALESCE(ed.docs_pend_aes, 0)), 0)::int AS documentos_pendientes_aes,
                    COALESCE(SUM(COALESCE(ed.docs_verif_aes, 0)), 0)::int AS documentos_verificados_aes,
                    ROUND(
                        CASE WHEN COUNT(DISTINCT e.id) > 0
                             THEN COUNT(DISTINCT CASE WHEN COALESCE(ed.total_docs, 0) > 0 THEN e.id END)::NUMERIC / COUNT(DISTINCT e.id) * 100
                             ELSE 0
                        END, 1
                    ) AS porcentaje_cargue,
                    ROUND(
                        CASE WHEN COALESCE(SUM(COALESCE(ed.total_docs, 0)), 0) > 0
                             THEN COALESCE(SUM(COALESCE(ed.docs_aes, 0)), 0)::NUMERIC / SUM(COALESCE(ed.total_docs, 0)) * 100
                             ELSE 0
                        END, 1
                    ) AS porcentaje_aes
                FROM user_exp_links ea
                JOIN expedientes e ON e.id = ea.expediente_id
                LEFT JOIN exp_docs ed ON ed.expediente_id = e.id
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
                GROUP BY ea.user_id, 2, 3, e.subserie
                ORDER BY ea.user_id ASC, expedientes_asignados DESC, grupo_codigo ASC
            `),
            pool.query(`
                SELECT u.id, u.full_name, u.document_no, u.role, u.position, u.contract_number,
                       u.supervisor_id, COALESCE(u.is_supervisor, 0) AS is_supervisor,
                       sup.full_name AS supervisor_nombre, sup.position AS supervisor_cargo
                FROM users u
                LEFT JOIN users sup ON sup.id = u.supervisor_id
                WHERE u.id = $1 LIMIT 1
            `, [req.user.id]),
            pool.query(`
                WITH exp_agg AS (
                    SELECT
                        e.id,
                        COUNT(d.id)::int AS tot,
                        COUNT(d.id) FILTER (WHERE d.status = 'Cargado')::int AS aes,
                        COUNT(d.id) FILTER (WHERE d.status = 'Pendiente' OR d.status IS NULL)::int AS pend
                    FROM expedientes e
                    LEFT JOIN documents d ON d.expediente_id = e.id
                    GROUP BY e.id
                )
                SELECT
                    COUNT(*)::int AS total_expedientes,
                    COUNT(*) FILTER (WHERE tot > 0)::int AS expedientes_con_docs,
                    COUNT(*) FILTER (WHERE tot = 0)::int AS expedientes_sin_docs,
                    COUNT(*) FILTER (WHERE aes > 0)::int AS expedientes_cargados_aes,
                    COUNT(*) FILTER (WHERE tot > 0 AND aes >= tot)::int AS expedientes_completos_aes,
                    COUNT(*) FILTER (WHERE pend > 0)::int AS expedientes_pendientes_aes,
                    (SELECT COUNT(*)::int FROM documents) AS total_documentos,
                    (SELECT COUNT(*)::int FROM documents WHERE status = 'Cargado') AS documentos_cargados_aes,
                    (SELECT COUNT(*)::int FROM documents WHERE status = 'Pendiente' OR status IS NULL) AS documentos_pendientes_aes,
                    (SELECT COUNT(*)::int FROM documents WHERE COALESCE(onbase_verified, 0) > 0) AS documentos_verificados_aes,
                    (SELECT COUNT(*)::int FROM documents WHERE DATE(load_date) = CURRENT_DATE OR (status = 'Cargado' AND DATE(created_at) = CURRENT_DATE)) AS documentos_cargados_hoy_aes,
                    (SELECT COUNT(*)::int FROM expediente_assignments ea JOIN expedientes e2 ON e2.id = ea.expediente_id) AS total_asignaciones,
                    (SELECT COUNT(DISTINCT ea.user_id)::int FROM expediente_assignments ea JOIN expedientes e2 ON e2.id = ea.expediente_id) AS usuarios_con_asignacion
                FROM exp_agg
            `),
            pool.query(`
                SELECT
                    TO_CHAR(DATE_TRUNC('month', created_at), 'YYYY-MM') AS mes,
                    COUNT(*)::int AS documentos_cargados,
                    COUNT(*) FILTER (WHERE status = 'Cargado')::int AS documentos_aes
                FROM documents
                WHERE created_at >= NOW() - INTERVAL '6 months'
                GROUP BY DATE_TRUNC('month', created_at)
                ORDER BY mes ASC
            `)
        ]);

        // Construir consolidado en tiempo real por cada Supervisor de Contrato
        const supMap = new Map();
        for (const u of userStats.rows) {
            if (Number(u.is_supervisor) === 1 && !supMap.has(Number(u.user_id))) {
                supMap.set(Number(u.user_id), {
                    supervisor_id: Number(u.user_id),
                    supervisor_nombre: u.usuario,
                    supervisor_documento: u.document_no || '',
                    supervisor_cargo: u.position || 'SUPERVISOR DE CONTRATO',
                    total_contratistas: 0,
                    contratistas_con_asignacion: 0,
                    expedientes_asignados: 0,
                    expedientes_con_docs: 0,
                    expedientes_sin_docs: 0,
                    total_documentos: 0,
                    expedientes_cargados_aes: 0,
                    expedientes_completos_aes: 0,
                    expedientes_pendientes_aes: 0,
                    documentos_cargados_aes: 0,
                    documentos_pendientes_aes: 0,
                    documentos_verificados_aes: 0,
                    docs_hoy: 0
                });
            }
        }
        for (const u of userStats.rows) {
            if (!u.supervisor_id) continue;
            const sid = Number(u.supervisor_id);
            if (!supMap.has(sid)) {
                supMap.set(sid, {
                    supervisor_id: sid,
                    supervisor_nombre: u.supervisor_nombre || `Supervisor ID ${sid}`,
                    supervisor_documento: u.supervisor_documento || '',
                    supervisor_cargo: u.supervisor_cargo || 'SUPERVISOR DE CONTRATO',
                    total_contratistas: 0,
                    contratistas_con_asignacion: 0,
                    expedientes_asignados: 0,
                    expedientes_con_docs: 0,
                    expedientes_sin_docs: 0,
                    total_documentos: 0,
                    expedientes_cargados_aes: 0,
                    expedientes_completos_aes: 0,
                    expedientes_pendientes_aes: 0,
                    documentos_cargados_aes: 0,
                    documentos_pendientes_aes: 0,
                    documentos_verificados_aes: 0,
                    docs_hoy: 0
                });
            }
            const s = supMap.get(sid);
            s.total_contratistas += 1;
            const asig = Number(u.expedientes_asignados) || 0;
            const conDocs = Number(u.expedientes_con_docs) || 0;
            const sinDocs = Number(u.expedientes_sin_docs) || 0;
            if (asig > 0) s.contratistas_con_asignacion += 1;
            s.expedientes_asignados += asig;
            s.expedientes_con_docs += conDocs;
            s.expedientes_sin_docs += sinDocs;
            s.total_documentos += Number(u.total_documentos) || 0;
            s.expedientes_cargados_aes += Number(u.expedientes_cargados_aes) || 0;
            s.expedientes_completos_aes += Number(u.expedientes_completos_aes) || 0;
            s.expedientes_pendientes_aes += Number(u.expedientes_pendientes_aes) || 0;
            s.documentos_cargados_aes += Number(u.documentos_cargados_aes) || 0;
            s.documentos_pendientes_aes += Number(u.documentos_pendientes_aes) || 0;
            s.documentos_verificados_aes += Number(u.documentos_verificados_aes) || 0;
            s.docs_hoy += Number(u.docs_hoy) || 0;
        }

        const supervisoresRows = Array.from(supMap.values())
            .map(s => ({
                ...s,
                porcentaje_cargue: s.expedientes_asignados > 0
                    ? Number(((s.expedientes_con_docs / s.expedientes_asignados) * 100).toFixed(1))
                    : 0,
                porcentaje_aes: s.total_documentos > 0
                    ? Number(((s.documentos_cargados_aes / s.total_documentos) * 100).toFixed(1))
                    : 0
            }))
            .sort((a, b) => b.expedientes_asignados - a.expedientes_asignados || b.total_contratistas - a.total_contratistas);

        const vRow = viewerRes.rows[0] || { id: req.user.id, role: req.user.role };
        const isViewerAdmin = vRow.role === 'admin' || vRow.role === 'superadmin';
        const isViewerSupervisor = !isViewerAdmin && (
            Number(vRow.is_supervisor) === 1 ||
            userStats.rows.some(u => Number(u.supervisor_id) === Number(vRow.id))
        );

        let allowedTrdCodes = [];
        let seriesWideTrdCodes = [];
        if (!isViewerAdmin && req.user?.id) {
            const trdPermViewerRes = await pool.query(`
                SELECT
                    COALESCE(sub.subseries_code, ser.series_code) AS trd_code,
                    (
                        SELECT COUNT(*)::int
                        FROM expediente_assignments ea
                        JOIN expedientes e2 ON e2.id = ea.expediente_id
                        LEFT JOIN trd_subseries sub2 ON (e2.subserie = sub2.subseries_code OR e2.subserie LIKE '%-' || sub2.subseries_code)
                        LEFT JOIN trd_series ser2 ON (e2.subserie = ser2.series_code OR e2.subserie LIKE '%-' || ser2.series_code OR sub2.series_id = ser2.id)
                        WHERE ea.user_id = $1
                          AND ((p.subseries_id IS NOT NULL AND sub2.id = p.subseries_id)
                            OR (p.series_id IS NOT NULL AND ser2.id = p.series_id))
                    ) AS ea_in_trd
                FROM user_trd_permissions p
                LEFT JOIN trd_subseries sub ON sub.id = p.subseries_id
                LEFT JOIN trd_series ser ON ser.id = p.series_id
                WHERE p.user_id = $1 AND p.can_view = 1
            `, [req.user.id]);
            allowedTrdCodes = [...new Set((trdPermViewerRes.rows || []).map(r => r.trd_code).filter(Boolean))];
            seriesWideTrdCodes = [...new Set((trdPermViewerRes.rows || []).filter(r => Number(r.ea_in_trd || 0) < 5).map(r => r.trd_code).filter(Boolean))];
        }

        const viewer = {
            id: Number(vRow.id),
            full_name: vRow.full_name || '',
            document_no: vRow.document_no || '',
            role: vRow.role || 'user',
            position: vRow.position || '',
            contract_number: vRow.contract_number || '',
            is_supervisor: isViewerSupervisor ? 1 : Number(vRow.is_supervisor || 0),
            supervisor_id: vRow.supervisor_id ? Number(vRow.supervisor_id) : null,
            supervisor_nombre: vRow.supervisor_nombre || '',
            supervisor_cargo: vRow.supervisor_cargo || '',
            allowed_trd_codes: allowedTrdCodes,
            series_wide_trd_codes: seriesWideTrdCodes,
            mode: isViewerAdmin ? 'admin' : (isViewerSupervisor ? 'supervisor' : 'contratista')
        };

        const gBase = globalCounts.rows[0] || {};
        const totExpG = Number(gBase.total_expedientes) || 0;
        const conDocsG = Number(gBase.expedientes_con_docs) || 0;
        const totDocsG = Number(gBase.total_documentos) || 0;
        const aesDocsG = Number(gBase.documentos_cargados_aes) || 0;

        const [catalogoTrdRes, unidadesOficialesTrdRes, notificacionesRes] = await Promise.all([
            pool.query(`
                SELECT
                    s.series_code AS codigo_trd,
                    s.series_name AS nombre_trd,
                    'SERIE' AS tipo_trd,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), '') AS dependencia,
                    s.metadata_labels
                FROM trd_series s
                LEFT JOIN organization_structure org ON org.id = s.dependency_id
                WHERE NOT EXISTS (SELECT 1 FROM trd_subseries sub WHERE sub.series_id = s.id)
                   OR s.metadata_labels IS NOT NULL
                UNION ALL
                SELECT
                    sub.subseries_code AS codigo_trd,
                    sub.subseries_name AS nombre_trd,
                    'SUBSERIE' AS tipo_trd,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), '') AS dependencia,
                    COALESCE(sub.metadata_labels, s.metadata_labels) AS metadata_labels
                FROM trd_subseries sub
                JOIN trd_series s ON s.id = sub.series_id
                LEFT JOIN organization_structure org ON org.id = s.dependency_id
                ORDER BY codigo_trd ASC
            `),
            pool.query(`
                SELECT
                    s.id AS series_id,
                    NULL::int AS subseries_id,
                    s.series_code AS codigo_trd,
                    s.series_name AS nombre_serie,
                    NULL::text AS nombre_subserie,
                    s.series_name AS nombre_trd,
                    'SERIE' AS tipo_trd,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), 'Sin dependencia') AS dependencia,
                    (SELECT COUNT(*)::int FROM trd_typologies tt WHERE tt.series_id = s.id AND tt.subseries_id IS NULL) AS total_tipologias
                FROM trd_series s
                LEFT JOIN organization_structure org ON org.id = s.dependency_id
                WHERE NOT EXISTS (SELECT 1 FROM trd_subseries sub WHERE sub.series_id = s.id)
                UNION ALL
                SELECT
                    s.id AS series_id,
                    sub.id AS subseries_id,
                    sub.subseries_code AS codigo_trd,
                    s.series_name AS nombre_serie,
                    sub.subseries_name AS nombre_subserie,
                    sub.subseries_name AS nombre_trd,
                    'SUBSERIE' AS tipo_trd,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), 'Sin dependencia') AS dependencia,
                    (SELECT COUNT(*)::int FROM trd_typologies tt WHERE tt.subseries_id = sub.id) AS total_tipologias
                FROM trd_subseries sub
                JOIN trd_series s ON s.id = sub.series_id
                LEFT JOIN organization_structure org ON org.id = s.dependency_id
                ORDER BY codigo_trd ASC
            `),
            pool.query(`
                SELECT
                    ern.*,
                    u.full_name AS usuario_nombre,
                    u.document_no AS usuario_documento,
                    u.contract_number AS usuario_contrato,
                    sup.full_name AS supervisor_nombre,
                    rev.full_name AS revisor_nombre
                FROM expediente_ready_notifications ern
                LEFT JOIN users u ON u.id = ern.user_id
                LEFT JOIN users sup ON sup.id = COALESCE(ern.supervisor_id, u.supervisor_id)
                LEFT JOIN users rev ON rev.id = ern.reviewed_by
                ORDER BY
                    CASE WHEN ern.estado = 'PENDIENTE_REVISION' THEN 0 ELSE 1 END ASC,
                    ern.created_at DESC
                LIMIT 200
            `)
        ]);

        const catalogoMetadatosTrd = {};
        for (const row of catalogoTrdRes.rows) {
            const campos = extractOfficialMetadataFields(row.metadata_labels);
            catalogoMetadatosTrd[row.codigo_trd] = {
                codigo_trd: row.codigo_trd,
                nombre_trd: row.nombre_trd,
                tipo_trd: row.tipo_trd,
                dependencia: row.dependencia,
                campos
            };
        }

        // Construir Cobertura Completa del Catálogo TRD (Cargadas en Automatizador vs Pendientes para Trámite)
        const trdCoverageMap = new Map();
        for (const u of (unidadesOficialesTrdRes.rows || [])) {
            const cod = String(u.codigo_trd || '').trim();
            if (!cod) continue;
            trdCoverageMap.set(cod, {
                codigo_trd: cod,
                nombre_serie: String(u.nombre_serie || '').replace(/\s+/g, ' ').trim(),
                nombre_subserie: u.nombre_subserie ? String(u.nombre_subserie).replace(/\s+/g, ' ').trim() : null,
                nombre_trd: String(u.nombre_trd || cod).replace(/\s+/g, ' ').trim(),
                tipo_trd: u.tipo_trd || 'TRD',
                dependencia: u.dependencia || 'Sin dependencia',
                total_tipologias_trd: Number(u.total_tipologias) || 0,
                total_expedientes: 0,
                expedientes_con_docs: 0,
                expedientes_sin_docs: 0,
                total_documentos: 0,
                expedientes_cargados_aes: 0,
                expedientes_completos_aes: 0,
                expedientes_pendientes_aes: 0,
                documentos_cargados_aes: 0,
                documentos_pendientes_aes: 0,
                documentos_verificados_aes: 0,
                vigencias_set: new Set()
            });
        }

        for (const row of expAvance.rows) {
            const rawCod = String(row.codigo_trd || row.subserie || 'SIN_TRD').trim();
            let entry = trdCoverageMap.get(rawCod);
            if (!entry) {
                for (const [k, v] of trdCoverageMap.entries()) {
                    if (rawCod.toUpperCase().endsWith('-' + k.toUpperCase())) {
                        entry = v;
                        break;
                    }
                }
            }
            if (!entry) {
                entry = {
                    codigo_trd: rawCod,
                    nombre_serie: row.nombre_trd || rawCod,
                    nombre_subserie: row.tipo_trd === 'SUBSERIE' ? (row.nombre_trd || rawCod) : null,
                    nombre_trd: row.nombre_trd || rawCod,
                    tipo_trd: row.tipo_trd || 'TRD',
                    dependencia: row.dependencia || 'Sin dependencia',
                    total_tipologias_trd: Number(row.total_requeridos) || 0,
                    total_expedientes: 0,
                    expedientes_con_docs: 0,
                    expedientes_sin_docs: 0,
                    total_documentos: 0,
                    expedientes_cargados_aes: 0,
                    expedientes_completos_aes: 0,
                    expedientes_pendientes_aes: 0,
                    documentos_cargados_aes: 0,
                    documentos_pendientes_aes: 0,
                    documentos_verificados_aes: 0,
                    vigencias_set: new Set()
                };
                trdCoverageMap.set(rawCod, entry);
            }
            const td = Number(row.total_docs) || 0;
            const da = Number(row.docs_cargados_aes) || 0;
            const dp = Number(row.docs_pendientes_aes) || 0;
            const dv = Number(row.docs_verificados_aes) || 0;
            entry.total_expedientes += 1;
            if (td > 0) {
                entry.expedientes_con_docs += 1;
                if (da > 0) entry.expedientes_cargados_aes += 1;
                if (da >= td) entry.expedientes_completos_aes += 1;
                if (dp > 0) entry.expedientes_pendientes_aes += 1;
            } else {
                entry.expedientes_sin_docs += 1;
            }
            entry.total_documentos += td;
            entry.documentos_cargados_aes += da;
            entry.documentos_pendientes_aes += dp;
            entry.documentos_verificados_aes += dv;
            if (row.vigencia) entry.vigencias_set.add(String(row.vigencia));
        }

        const coberturaCatalogoTrdRows = Array.from(trdCoverageMap.values())
            .map(c => {
                const vigencias = Array.from(c.vigencias_set).sort().reverse();
                let estado_automatizador = 'PENDIENTE_TRAMITE';
                if (c.total_documentos > 0) {
                    estado_automatizador = 'CARGADA_AUTOMATIZADOR';
                } else if (c.total_expedientes > 0) {
                    estado_automatizador = 'EN_APERTURA_SIN_PDFS';
                }
                return {
                    codigo_trd: c.codigo_trd,
                    nombre_serie: c.nombre_serie,
                    nombre_subserie: c.nombre_subserie,
                    nombre_trd: c.nombre_trd,
                    tipo_trd: c.tipo_trd,
                    dependencia: c.dependencia,
                    total_tipologias_trd: c.total_tipologias_trd,
                    vigencias,
                    vigencias_label: vigencias.length > 0 ? vigencias.join(', ') : 'Sin iniciar',
                    estado_automatizador,
                    cargada_en_automatizador: c.total_documentos > 0,
                    pendiente_para_tramite: c.total_documentos === 0,
                    total_expedientes: c.total_expedientes,
                    expedientes_con_docs: c.expedientes_con_docs,
                    expedientes_sin_docs: c.expedientes_sin_docs,
                    porcentaje_cargue: c.total_expedientes > 0 ? Number(((c.expedientes_con_docs / c.total_expedientes) * 100).toFixed(1)) : 0,
                    total_documentos: c.total_documentos,
                    expedientes_cargados_aes: c.expedientes_cargados_aes,
                    expedientes_completos_aes: c.expedientes_completos_aes,
                    expedientes_pendientes_aes: c.expedientes_pendientes_aes,
                    porcentaje_exp_aes: c.total_expedientes > 0 ? Number(((c.expedientes_cargados_aes / c.total_expedientes) * 100).toFixed(1)) : 0,
                    documentos_cargados_aes: c.documentos_cargados_aes,
                    documentos_pendientes_aes: c.documentos_pendientes_aes,
                    documentos_verificados_aes: c.documentos_verificados_aes,
                    porcentaje_aes: c.total_documentos > 0 ? Number(((c.documentos_cargados_aes / c.total_documentos) * 100).toFixed(1)) : 0
                };
            })
            .sort((a, b) => {
                const rank = (s) => s === 'CARGADA_AUTOMATIZADOR' ? 0 : (s === 'EN_APERTURA_SIN_PDFS' ? 1 : 2);
                if (rank(a.estado_automatizador) !== rank(b.estado_automatizador)) {
                    return rank(a.estado_automatizador) - rank(b.estado_automatizador);
                }
                return b.total_expedientes - a.total_expedientes || a.codigo_trd.localeCompare(b.codigo_trd);
            });

        const notificacionesFiltradas = (notificacionesRes.rows || []).filter(n => {
            if (isViewerAdmin) return true;
            if (isViewerSupervisor) {
                return Number(n.supervisor_id) === Number(vRow.id) || Number(n.user_id) === Number(vRow.id);
            }
            return Number(n.user_id) === Number(vRow.id);
        });

        const globalRow = {
            ...gBase,
            total_catalogo_trd: coberturaCatalogoTrdRows.length,
            trd_cargadas_automatizador: coberturaCatalogoTrdRows.filter(r => r.estado_automatizador === 'CARGADA_AUTOMATIZADOR').length,
            trd_en_apertura_sin_pdfs: coberturaCatalogoTrdRows.filter(r => r.estado_automatizador === 'EN_APERTURA_SIN_PDFS').length,
            trd_pendientes_tramite: coberturaCatalogoTrdRows.filter(r => r.estado_automatizador !== 'CARGADA_AUTOMATIZADOR').length,
            trd_cargadas_aes: coberturaCatalogoTrdRows.filter(r => r.expedientes_cargados_aes > 0).length,
            expedientes_metadatos_completos: globalMetaCompletos,
            expedientes_metadatos_incompletos: globalMetaIncompletos,
            expedientes_notificados_listos: globalNotificadosListos,
            notificaciones_pendientes: notificacionesFiltradas.filter(n => n.estado === 'PENDIENTE_REVISION').length,
            porcentaje_global: totExpG > 0 ? Number(((conDocsG / totExpG) * 100).toFixed(1)) : 0,
            porcentaje_tipologias: sumTotalReqGlobal > 0 ? Number(((sumCargadosGlobal / sumTotalReqGlobal) * 100).toFixed(1)) : 0,
            porcentaje_aes: totDocsG > 0 ? Number(((aesDocsG / totDocsG) * 100).toFixed(1)) : 0
        };

        // Incluir alias compatibles en fichas_por_usuario para que tanto los nombres nuevos como anteriores funcionen
        const fichasMapped = (fichasPorUsuarioRes.rows || []).map(f => ({
            ...f,
            ficha_grupo: f.grupo_codigo,
            programa_o_serie: f.grupo_nombre,
            total_expedientes: f.expedientes_asignados,
            con_documentos: f.expedientes_con_docs,
            sin_documentos: f.expedientes_sin_docs
        }));

        let trdNoAplica = [];
        try {
            const naRes = await pool.query("SELECT value FROM system_settings WHERE key = 'trd_series_no_aplica' LIMIT 1");
            trdNoAplica = JSON.parse(naRes.rows?.[0]?.value || '[]');
            if (!Array.isArray(trdNoAplica)) trdNoAplica = [];
        } catch (_) { trdNoAplica = []; }

            const statsPayload = {
                viewer,
                supervisores: supervisoresRows,
                fichas_por_usuario: fichasMapped,
                dependencias: depStatsRows,
                series_subseries_vigencia: seriesSubseriesVigenciaRows,
                cobertura_catalogo_trd: coberturaCatalogoTrdRows,
                trd_no_aplica: trdNoAplica,
                vigencias: Array.from(vigenciasSet).sort().reverse(),
                catalogo_metadatos_trd: catalogoMetadatosTrd,
                notificaciones_cargue: notificacionesFiltradas,
                usuarios: userStats.rows,
                expedientes: expAvance.rows,
                global: globalRow,
                tendencia: tendencia.rows
            };
            if (estadisticasCache.size > 20) estadisticasCache.clear();
            const jsonBuf = Buffer.from(JSON.stringify(statsPayload), 'utf8');
            let gzipBuf = null;
            try { gzipBuf = await gzipAsync(jsonBuf, { level: 4 }); } catch (_) {}
            const entry = { ts: Date.now(), payload: statsPayload, jsonBuf, gzipBuf };
            estadisticasCache.set(cacheKey, entry);
            return entry;
        })().finally(() => {
            if (estadisticasInFlight.get(cacheKey) === promise) {
                estadisticasInFlight.delete(cacheKey);
            }
        });
        estadisticasInFlight.set(cacheKey, promise);
        return promise;
    };

    try {
        if (cached) {
            const age = Date.now() - cached.ts;
            if (age < ESTADISTICAS_CACHE_TTL_MS) {
                return sendCachedEstadisticas(req, res, cached);
            }
            if (age < ESTADISTICAS_STALE_TTL_MS) {
                runCompute().catch((bgErr) => {
                    console.warn('[SEGUIMIENTO] Background refresh estadisticas error:', bgErr.message);
                });
                return sendCachedEstadisticas(req, res, cached);
            }
        }
        const entry = await runCompute();
        return sendCachedEstadisticas(req, res, entry);
    } catch (err) {
        console.error('[SEGUIMIENTO] estadisticas error:', err);
        res.status(500).json({ error: 'Error al obtener estadísticas: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET/POST /api/seguimiento/no-aplica
// Series/Subseries TRD marcadas como "No Aplica": cuentan como cumplidas en el % de cumplimiento del catálogo TRD
// ──────────────────────────────────────────────────────────────
router.get('/no-aplica', requireAuth, async (_req, res) => {
    try {
        const r = await pool.query("SELECT value FROM system_settings WHERE key = 'trd_series_no_aplica' LIMIT 1");
        let list = [];
        try { list = JSON.parse(r.rows?.[0]?.value || '[]'); } catch (_) { list = []; }
        res.json({ data: Array.isArray(list) ? list : [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/no-aplica', requireAuth, requireAdmin, async (req, res) => {
    try {
        const codes = (Array.isArray(req.body?.codigos_trd) ? req.body.codigos_trd : [req.body?.codigo_trd])
            .map(c => String(c || '').trim())
            .filter(Boolean);
        const noAplica = req.body?.no_aplica !== false;
        const motivo = String(req.body?.motivo || '').trim().slice(0, 300);
        if (codes.length === 0) {
            return res.status(400).json({ error: 'Debe indicar al menos un código TRD.' });
        }

        const r = await pool.query("SELECT value FROM system_settings WHERE key = 'trd_series_no_aplica' LIMIT 1");
        let list = [];
        try { list = JSON.parse(r.rows?.[0]?.value || '[]'); } catch (_) { list = []; }
        if (!Array.isArray(list)) list = [];

        const userName = req.user?.full_name || req.user?.email || `Usuario #${req.user?.id}`;
        for (const code of codes) {
            list = list.filter(it => String(it.codigo_trd) !== code);
            if (noAplica) {
                list.push({ codigo_trd: code, motivo, marcado_por: userName, user_id: req.user?.id || null, fecha: new Date().toISOString() });
            }
        }

        await pool.query(
            `INSERT INTO system_settings (key, value) VALUES ('trd_series_no_aplica', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [JSON.stringify(list)]
        );
        invalidateEstadisticasCache();
        res.json({ success: true, data: list, message: noAplica
            ? `${codes.length} serie(s)/subserie(s) marcada(s) como No Aplica.`
            : `${codes.length} serie(s)/subserie(s) vuelven a contar como requeridas.` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// PUT /api/seguimiento/expediente/:id/metadatos
// Permite diligenciar o corregir los metadatos oficiales (Esquema CENTROS DE FORMACIÓN) de un expediente
// ──────────────────────────────────────────────────────────────
router.put('/expediente/:id/metadatos', requireAuth, async (req, res) => {
    const expId = Number(req.params.id);
    if (!expId) return res.status(400).json({ error: 'ID de expediente inválido.' });

    const { title, opening_date, storage_type, metadata_values, notificar_cargue, observaciones } = req.body || {};

    try {
        const expCheck = await pool.query(`
            SELECT e.id, e.title, e.subserie, e.opening_date, e.storage_type, e.metadata_values,
                   COALESCE(sub.subseries_name, ser.series_name, e.subserie) AS nombre_trd,
                   COALESCE(sub.metadata_labels, ser.metadata_labels) AS raw_labels,
                   (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS total_docs
            FROM expedientes e
            LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
            LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
            WHERE e.id = $1
            LIMIT 1
        `, [expId]);

        if (expCheck.rowCount === 0) {
            return res.status(404).json({ error: 'Expediente no encontrado.' });
        }

        const exp = expCheck.rows[0];
        const currentMeta = parseMetaValuesObj(exp.metadata_values);
        const incomingMeta = parseMetaValuesObj(metadata_values || {});
        const mergedMeta = { ...currentMeta };
        for (let i = 1; i <= 8; i++) {
            const k = `valor${i}`;
            if (metadata_values && Object.prototype.hasOwnProperty.call(metadata_values, k)) {
                mergedMeta[k] = incomingMeta[k];
            }
        }

        // Si el título está vacío, autogenerarlo inteligentemente desde valor1 / valor7 / valor4
        const finalTitle = (title !== undefined && String(title).trim() !== '')
            ? String(title).trim()
            : (String(exp.title || '').trim() || mergedMeta.valor7 || mergedMeta.valor1 || exp.nombre_trd || '');

        const finalOpeningDate = (opening_date && String(opening_date).trim() !== '')
            ? String(opening_date).trim()
            : exp.opening_date;

        const finalStorage = (storage_type && String(storage_type).trim() !== '')
            ? String(storage_type).trim()
            : (exp.storage_type || 'ELECTRÓNICO');

        await pool.query(`
            UPDATE expedientes
            SET title = $1,
                opening_date = $2,
                storage_type = $3,
                metadata_values = $4
            WHERE id = $5
        `, [finalTitle, finalOpeningDate, finalStorage, JSON.stringify(mergedMeta), expId]);
        invalidateEstadisticasCache();

        // Asegurar asignación al usuario si es contratista
        if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
            await pool.query(`
                INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, estado, observaciones)
                VALUES ($1, $2, $2, 'En Proceso', 'Metadatos diligenciados por el usuario')
                ON CONFLICT (expediente_id, user_id) DO NOTHING
            `, [expId, req.user.id]);
        }

        const schemaFields = extractOfficialMetadataFields(exp.raw_labels);
        const faltantes = schemaFields.filter(f => !mergedMeta[f.key]).map(f => f.label);

        let notified = false;
        if (notificar_cargue) {
            if (faltantes.length > 0) {
                return res.status(400).json({
                    error: `Se guardaron los avances, pero aún faltan metadatos obligatorios de la serie (${faltantes.join(', ')}) antes de notificar.`,
                    saved: true,
                    faltantes
                });
            }
            if (Number(exp.total_docs) === 0) {
                return res.status(400).json({
                    error: 'Los metadatos quedaron completos y guardados, pero el expediente aún tiene 0 documentos PDF cargados. Suba los PDFs para poder notificar.',
                    saved: true
                });
            }

            const uRes = await pool.query('SELECT supervisor_id FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
            const supId = uRes.rows[0]?.supervisor_id || null;
            const vig = finalOpeningDate ? String(new Date(finalOpeningDate).getFullYear()) : '2026';

            await pool.query(`
                UPDATE expediente_assignments
                SET estado = 'Listo para AES',
                    observaciones = COALESCE($1, observaciones)
                WHERE expediente_id = $2 AND user_id = $3
            `, [observaciones || 'Metadatos y documentos listos para cargue AES', expId, req.user.id]);

            await pool.query(`
                INSERT INTO expediente_ready_notifications
                    (user_id, supervisor_id, codigo_trd, nombre_trd, vigencia, expediente_ids, total_expedientes, total_documentos, observaciones)
                VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
            `, [
                req.user.id,
                supId,
                exp.subserie || 'SIN_TRD',
                exp.nombre_trd || exp.subserie,
                vig,
                [expId],
                Number(exp.total_docs) || 0,
                observaciones || `Expediente #${expId} (${finalTitle}) con metadatos completos y ${exp.total_docs} PDF(s) cargados.`
            ]);
            notified = true;
        }

        res.json({
            success: true,
            notified,
            faltantes,
            message: notified
                ? '✅ Metadatos guardados y notificación enviada a Supervisión y Dirección para cargue en AES.'
                : '✅ Metadatos oficiales guardados exitosamente.'
        });
    } catch (err) {
        console.error('[SEGUIMIENTO] update metadatos error:', err);
        res.status(500).json({ error: 'Error al guardar metadatos: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/plantilla-metadatos-excel
// Genera la plantilla Excel oficial con los encabezados exactos de la hoja CENTROS DE FORMACIÓN
// ──────────────────────────────────────────────────────────────
router.get('/plantilla-metadatos-excel', requireAuth, async (req, res) => {
    try {
        const { codigo_trd, user_id, vigencia, solo_incompletos } = req.query;
        const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
        const effectiveUserId = !isAdmin
            ? Number(req.user.id)
            : (user_id && user_id !== 'todos' ? Number(user_id) : null);

        // Obtener esquema de la Serie/Subserie solicitada (si se indicó una específica)
        let targetTrdInfo = null;
        if (codigo_trd && codigo_trd !== 'todas') {
            const trdQ = await pool.query(`
                SELECT
                    COALESCE(sub.subseries_code, ser.series_code) AS codigo_trd,
                    COALESCE(sub.subseries_name, ser.series_name) AS nombre_trd,
                    COALESCE(sub.metadata_labels, ser.metadata_labels) AS raw_labels
                FROM trd_series ser
                LEFT JOIN trd_subseries sub ON sub.series_id = ser.id AND sub.subseries_code = $1
                WHERE sub.subseries_code = $1 OR ser.series_code = $1
                ORDER BY sub.id NULLS LAST
                LIMIT 1
            `, [codigo_trd]);
            if (trdQ.rowCount > 0) {
                targetTrdInfo = {
                    codigo_trd: trdQ.rows[0].codigo_trd,
                    nombre_trd: trdQ.rows[0].nombre_trd,
                    campos: extractOfficialMetadataFields(trdQ.rows[0].raw_labels)
                };
            }
        }

        // Consultar expedientes del contexto actual para prellenar el Excel
        const conds = [];
        const params = [];
        let pIdx = 1;

        if (effectiveUserId) {
            conds.push(`(
                EXISTS (SELECT 1 FROM expediente_assignments ea WHERE ea.expediente_id = e.id AND ea.user_id = $${pIdx})
                OR EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id AND d.user_id = $${pIdx})
            )`);
            params.push(effectiveUserId);
            pIdx++;
        }
        if (codigo_trd && codigo_trd !== 'todas') {
            conds.push(`e.subserie = $${pIdx++}`);
            params.push(codigo_trd);
        }
        if (vigencia && vigencia !== 'todas') {
            conds.push(`COALESCE(EXTRACT(YEAR FROM e.opening_date)::int::text, SUBSTRING(e.expediente_code FROM '^(20[0-9]{2})'), EXTRACT(YEAR FROM e.created_at)::int::text, '2026') = $${pIdx++}`);
            params.push(String(vigencia));
        }

        const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
        const expsRes = await pool.query(`
            SELECT
                e.id,
                e.expediente_code,
                TO_CHAR(e.opening_date, 'YYYY-MM-DD') AS fecha_apertura,
                e.subserie,
                COALESCE(e.storage_type, 'ELECTRÓNICO') AS storage_type,
                e.title,
                e.metadata_values,
                COALESCE(sub.subseries_name, ser.series_name, e.subserie) AS nombre_trd,
                COALESCE(sub.metadata_labels, ser.metadata_labels) AS raw_labels,
                (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS total_docs
            FROM expedientes e
            LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
            LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
            ${whereClause}
            ORDER BY e.subserie ASC, e.id ASC
            LIMIT 3000
        `, params);

        const colHeaders = [
            'ID Expediente',
            'Codigo Expediente AES',
            'Fecha Apertura (YYYY-MM-DD)',
            'Codigo Serie/Subserie TRD',
            'Nombre Serie/Subserie',
            'Tipo Soporte',
            'Titulo del Expediente',
            'PDFs Cargados'
        ];

        for (let i = 1; i <= 8; i++) {
            const specificField = targetTrdInfo?.campos?.find(c => c.idx === i);
            if (targetTrdInfo) {
                colHeaders.push(specificField ? `Valor ${i} (${specificField.label}) *OBLIGATORIO*` : `Valor ${i} (No aplica en esta serie)`);
            } else {
                colHeaders.push(`Valor ${i}`);
            }
        }

        const dataRows = [];
        for (const r of expsRes.rows) {
            const schemaFields = extractOfficialMetadataFields(r.raw_labels);
            const mv = parseMetaValuesObj(r.metadata_values);
            const isComplete = schemaFields.length === 0 || schemaFields.every(f => mv[f.key] && mv[f.key].length > 0);
            if (solo_incompletos === 'true' && isComplete) continue;

            dataRows.push([
                r.id,
                r.expediente_code || '',
                r.fecha_apertura || '2026-01-15',
                r.subserie || (targetTrdInfo?.codigo_trd || ''),
                r.nombre_trd || (targetTrdInfo?.nombre_trd || ''),
                r.storage_type || 'ELECTRÓNICO',
                r.title || '',
                r.total_docs || 0,
                mv.valor1, mv.valor2, mv.valor3, mv.valor4,
                mv.valor5, mv.valor6, mv.valor7, mv.valor8
            ]);
        }

        // Si no había expedientes creados aún para esa serie, agregar 5 filas guía listas para diligenciar y crear nuevos expedientes
        if (dataRows.length === 0) {
            dataRows.push([
                '', '', new Date().toISOString().split('T')[0],
                targetTrdInfo?.codigo_trd || '68.9224.4-85.05',
                targetTrdInfo?.nombre_trd || 'ESCRIBA O VERIFIQUE EL CÓDIGO TRD',
                'ELECTRÓNICO',
                '',
                0,
                '', '', '', '', '', '', '', ''
            ]);
        }

        const wb = xlsx.utils.book_new();
        const ws1 = xlsx.utils.aoa_to_sheet([colHeaders, ...dataRows]);
        ws1['!cols'] = [
            { wch: 15 }, { wch: 22 }, { wch: 24 }, { wch: 24 }, { wch: 42 }, { wch: 16 }, { wch: 42 }, { wch: 14 },
            { wch: 34 }, { wch: 34 }, { wch: 34 }, { wch: 34 }, { wch: 34 }, { wch: 28 }, { wch: 28 }, { wch: 24 }
        ];
        xlsx.utils.book_append_sheet(wb, ws1, 'Formato_Metadatos_TRD');

        // Hoja 2: Guía completa del Esquema Oficial CENTROS DE FORMACIÓN
        const allSchemasRes = await pool.query(`
            SELECT
                s.series_code AS codigo_trd,
                s.series_name AS nombre_trd,
                'SERIE' AS nivel,
                s.metadata_labels
            FROM trd_series s
            WHERE s.metadata_labels IS NOT NULL
            UNION ALL
            SELECT
                sub.subseries_code AS codigo_trd,
                sub.subseries_name AS nombre_trd,
                'SUBSERIE' AS nivel,
                sub.metadata_labels
            FROM trd_subseries sub
            WHERE sub.metadata_labels IS NOT NULL
            ORDER BY codigo_trd ASC
        `);

        const guiaHeaders = ['Código TRD', 'Nivel', 'Serie / Subserie Documental (Centros de Formación)', 'Valor 1', 'Valor 2', 'Valor 3', 'Valor 4', 'Valor 5', 'Valor 6', 'Valor 7', 'Valor 8'];
        const guiaRows = allSchemasRes.rows.map(g => {
            let lbls = {};
            try { lbls = typeof g.metadata_labels === 'string' ? JSON.parse(g.metadata_labels) : (g.metadata_labels || {}); } catch (_) {}
            return [
                g.codigo_trd,
                g.nivel,
                g.nombre_trd,
                lbls.meta_1 || '—', lbls.meta_2 || '—', lbls.meta_3 || '—', lbls.meta_4 || '—',
                lbls.meta_5 || '—', lbls.meta_6 || '—', lbls.meta_7 || '—', lbls.meta_8 || '—'
            ];
        });
        const ws2 = xlsx.utils.aoa_to_sheet([guiaHeaders, ...guiaRows]);
        ws2['!cols'] = [
            { wch: 20 }, { wch: 12 }, { wch: 52 },
            { wch: 30 }, { wch: 30 }, { wch: 30 }, { wch: 30 }, { wch: 30 }, { wch: 26 }, { wch: 26 }, { wch: 22 }
        ];
        xlsx.utils.book_append_sheet(wb, ws2, 'Esquema_Centros_Formacion');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const safeCode = targetTrdInfo?.codigo_trd ? targetTrdInfo.codigo_trd.replace(/[^a-zA-Z0-9._-]/g, '_') : 'Consolidado';
        res.setHeader('Content-Disposition', `attachment; filename="Formato_Metadatos_${safeCode}.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (err) {
        console.error('[SEGUIMIENTO] plantilla-metadatos-excel error:', err);
        res.status(500).json({ error: 'Error generando formato de metadatos: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// POST /api/seguimiento/importar-metadatos-excel
// Recibe las filas diligenciadas del Formato de Metadatos Excel, actualiza o crea expedientes y opcionalmente notifica
// ──────────────────────────────────────────────────────────────
router.post('/importar-metadatos-excel', requireAuth, async (req, res) => {
    const { rows, notificar_cargue, observaciones } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(400).json({ error: 'No se recibieron filas válidas del archivo Excel.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        let updatedCount = 0;
        let createdCount = 0;
        const processedIds = [];

        const getColVal = (rowObj, prefixes) => {
            for (const key of Object.keys(rowObj)) {
                const nk = key.trim().toLowerCase();
                for (const p of prefixes) {
                    if (nk === p || nk.startsWith(p + ' ') || nk.startsWith(p + '(')) {
                        const v = rowObj[key];
                        return v !== undefined && v !== null ? String(v).trim() : '';
                    }
                }
            }
            return '';
        };

        for (const r of rows) {
            const rawId = getColVal(r, ['id expediente', 'id']);
            const expCode = getColVal(r, ['codigo expediente aes', 'codigo expediente', 'código expediente']);
            const fechaAp = getColVal(r, ['fecha apertura']);
            const subserie = getColVal(r, ['codigo serie/subserie trd', 'subserie', 'código serie/subserie']);
            const storageType = getColVal(r, ['tipo soporte', 'tipo almacenamiento']) || 'ELECTRÓNICO';
            const titulo = getColVal(r, ['titulo del expediente', 'titulo', 'título']);

            const metaObj = {};
            let anyMeta = false;
            for (let i = 1; i <= 8; i++) {
                const val = getColVal(r, [`valor ${i}`, `valor${i}`]);
                metaObj[`valor${i}`] = val;
                if (val) anyMeta = true;
            }

            if (!rawId && !expCode && !subserie && !anyMeta) continue;

            let targetId = rawId && !isNaN(Number(rawId)) ? Number(rawId) : null;
            if (!targetId && expCode) {
                const byCode = await client.query('SELECT id FROM expedientes WHERE expediente_code = $1 LIMIT 1', [expCode]);
                if (byCode.rowCount > 0) targetId = byCode.rows[0].id;
            }

            if (targetId) {
                const existingRes = await client.query('SELECT id, title, opening_date, subserie, metadata_values FROM expedientes WHERE id = $1 LIMIT 1', [targetId]);
                if (existingRes.rowCount > 0) {
                    const ex = existingRes.rows[0];
                    const merged = parseMetaValuesObj(ex.metadata_values);
                    for (let i = 1; i <= 8; i++) {
                        const k = `valor${i}`;
                        if (metaObj[k] !== '') merged[k] = metaObj[k];
                    }
                    const newTitle = titulo || ex.title || merged.valor7 || merged.valor1 || '';
                    const newDate = fechaAp || ex.opening_date;
                    const newSub = subserie || ex.subserie;

                    await client.query(`
                        UPDATE expedientes
                        SET title = $1,
                            opening_date = $2,
                            subserie = $3,
                            storage_type = $4,
                            metadata_values = $5
                        WHERE id = $6
                    `, [newTitle, newDate, newSub, storageType, JSON.stringify(merged), targetId]);

                    if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
                        await client.query(`
                            INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, estado, observaciones)
                            VALUES ($1, $2, $2, 'En Proceso', 'Actualizado desde Formato Excel de Metadatos')
                            ON CONFLICT (expediente_id, user_id) DO NOTHING
                        `, [targetId, req.user.id]);
                    }
                    updatedCount++;
                    processedIds.push(targetId);
                }
            } else if (subserie) {
                const autoTitle = titulo || metaObj.valor7 || metaObj.valor1 || subserie;
                const openDate = fechaAp || new Date().toISOString().split('T')[0];
                const insRes = await client.query(`
                    INSERT INTO expedientes (expediente_code, opening_date, subserie, regional, centro, storage_type, title, metadata_values)
                    VALUES ($1, $2, $3, '68', '9224', $4, $5, $6)
                    RETURNING id
                `, [expCode || null, openDate, subserie, storageType, autoTitle, JSON.stringify(metaObj)]);
                const newExpId = insRes.rows[0].id;

                await client.query(`
                    INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, estado, observaciones)
                    VALUES ($1, $2, $2, 'En Proceso', 'Creado desde Formato Excel de Metadatos')
                    ON CONFLICT (expediente_id, user_id) DO NOTHING
                `, [newExpId, req.user.id]);
                await ensureUserTrdPermsOnAssign(client, req.user.id, [newExpId]);
                createdCount++;
                processedIds.push(newExpId);
            }
        }

        let notifiedCount = 0;
        if (notificar_cargue && processedIds.length > 0) {
            const readyCheck = await client.query(`
                SELECT e.id, e.subserie,
                       COALESCE(sub.subseries_name, ser.series_name, e.subserie) AS nombre_trd,
                       COALESCE(EXTRACT(YEAR FROM e.opening_date)::int::text, '2026') AS vigencia,
                       (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS total_docs
                FROM expedientes e
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
                WHERE e.id = ANY($1::int[])
            `, [processedIds]);

            const withDocs = readyCheck.rows.filter(x => Number(x.total_docs) > 0);
            if (withDocs.length > 0) {
                const idsReady = withDocs.map(x => x.id);
                const totDocsReady = withDocs.reduce((acc, x) => acc + Number(x.total_docs || 0), 0);
                const uRes = await client.query('SELECT supervisor_id FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
                const supId = uRes.rows[0]?.supervisor_id || null;

                await client.query(`
                    UPDATE expediente_assignments
                    SET estado = 'Listo para AES'
                    WHERE expediente_id = ANY($1::int[]) AND user_id = $2
                `, [idsReady, req.user.id]);

                await client.query(`
                    INSERT INTO expediente_ready_notifications
                        (user_id, supervisor_id, codigo_trd, nombre_trd, vigencia, expediente_ids, total_expedientes, total_documentos, observaciones)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                `, [
                    req.user.id,
                    supId,
                    withDocs[0].subserie || 'VARIAS',
                    withDocs[0].nombre_trd || 'Lote Excel Metadatos',
                    withDocs[0].vigencia || '2026',
                    idsReady,
                    idsReady.length,
                    totDocsReady,
                    observaciones || `Cargue masivo de formato de metadatos (${idsReady.length} expediente(s), ${totDocsReady} PDF(s) listos).`
                ]);
                notifiedCount = idsReady.length;
            }
        }

        await client.query('COMMIT');
        res.json({
            success: true,
            updatedCount,
            createdCount,
            notifiedCount,
            message: `✅ Formato procesado: ${updatedCount} expediente(s) actualizados, ${createdCount} creados${notifiedCount > 0 ? ` y ${notifiedCount} notificados como listos para AES` : ''}.`
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('[SEGUIMIENTO] importar-metadatos-excel error:', err);
        res.status(500).json({ error: 'Error al importar formato de metadatos: ' + err.message });
    } finally {
        client.release();
    }
});

// ──────────────────────────────────────────────────────────────
// POST /api/seguimiento/notificar-cargue
// El usuario notifica que uno o varios expedientes ya tienen Metadatos completos y Documentos PDF cargados
// ──────────────────────────────────────────────────────────────
router.post('/notificar-cargue', requireAuth, async (req, res) => {
    const { expediente_ids, observaciones } = req.body || {};
    const ids = [...new Set((Array.isArray(expediente_ids) ? expediente_ids : [expediente_ids]).map(Number).filter(Boolean))];
    if (ids.length === 0) {
        return res.status(400).json({ error: 'Seleccione al menos un expediente para notificar.' });
    }

    try {
        const checkRes = await pool.query(`
            SELECT
                e.id,
                e.expediente_code,
                e.title,
                e.subserie,
                e.metadata_values,
                COALESCE(EXTRACT(YEAR FROM e.opening_date)::int::text, '2026') AS vigencia,
                COALESCE(sub.subseries_name, ser.series_name, e.subserie) AS nombre_trd,
                COALESCE(sub.metadata_labels, ser.metadata_labels) AS raw_labels,
                (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS total_docs
            FROM expedientes e
            LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
            LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
            WHERE e.id = ANY($1::int[])
        `, [ids]);

        const invalidExps = [];
        const validExps = [];

        for (const r of checkRes.rows) {
            const schemaFields = extractOfficialMetadataFields(r.raw_labels);
            const mv = parseMetaValuesObj(r.metadata_values);
            const missing = schemaFields.filter(f => !mv[f.key]).map(f => f.label);
            const docs = Number(r.total_docs) || 0;

            if (missing.length > 0 || docs === 0) {
                invalidExps.push({
                    id: r.id,
                    title: r.title || `ID #${r.id}`,
                    subserie: r.subserie,
                    missing_metadata: missing,
                    total_docs: docs
                });
            } else {
                validExps.push(r);
            }
        }

        if (validExps.length === 0) {
            const firstErr = invalidExps[0];
            const detail = firstErr
                ? `Ej. Expediente "${firstErr.title}": ${firstErr.missing_metadata.length > 0 ? 'Faltan metadatos (' + firstErr.missing_metadata.join(', ') + ')' : ''} ${firstErr.total_docs === 0 ? 'Sin archivos PDF cargados' : ''}`
                : '';
            return res.status(400).json({
                error: `Ninguno de los expedientes seleccionados cumple aún con Metadatos 100% + Documentos PDF cargados. ${detail}`,
                invalidExps
            });
        }

        const validIds = validExps.map(x => x.id);
        const totDocs = validExps.reduce((acc, x) => acc + Number(x.total_docs || 0), 0);
        const uRes = await pool.query('SELECT supervisor_id FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
        const supId = uRes.rows[0]?.supervisor_id || null;

        const uniqueSubseries = [...new Set(validExps.map(x => x.subserie).filter(Boolean))];
        const codTrd = uniqueSubseries.length === 1 ? uniqueSubseries[0] : `${uniqueSubseries.length} Series TRD`;
        const nomTrd = uniqueSubseries.length === 1 ? validExps[0].nombre_trd : uniqueSubseries.join(', ');
        const vig = validExps[0].vigencia || '2026';

        await pool.query(`
            UPDATE expediente_assignments
            SET estado = 'Listo para AES',
                observaciones = COALESCE($1, observaciones)
            WHERE expediente_id = ANY($2::int[]) AND user_id = $3
        `, [observaciones || 'Notificado listo con metadatos y PDFs completos', validIds, req.user.id]);

        const insNotif = await pool.query(`
            INSERT INTO expediente_ready_notifications
                (user_id, supervisor_id, codigo_trd, nombre_trd, vigencia, expediente_ids, total_expedientes, total_documentos, observaciones)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING id
        `, [
            req.user.id,
            supId,
            codTrd,
            nomTrd,
            vig,
            validIds,
            validIds.length,
            totDocs,
            observaciones || `Usuario notificó ${validIds.length} expediente(s) con formato de metadatos diligenciado y ${totDocs} documento(s) PDF listos para cargue en AES.`
        ]);

        res.json({
            success: true,
            notification_id: insNotif.rows[0].id,
            notified_count: validIds.length,
            skipped_invalid_count: invalidExps.length,
            invalidExps,
            message: invalidExps.length > 0
                ? `✅ Se notificaron ${validIds.length} expediente(s) listos para AES (${invalidExps.length} omitidos por metadatos o PDFs faltantes).`
                : `✅ ¡Notificación enviada! ${validIds.length} expediente(s) (${totDocs} PDFs) reportados como listos con metadatos completos para cargue en AES.`
        });
    } catch (err) {
        console.error('[SEGUIMIENTO] notificar-cargue error:', err);
        res.status(500).json({ error: 'Error al registrar notificación: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// PUT /api/seguimiento/notificaciones-cargue/:id/estado
// Permite al Director / Administrador o Supervisor marcar una notificación como Revisada / En Cola AES / Devuelta
// ──────────────────────────────────────────────────────────────
router.put('/notificaciones-cargue/:id/estado', requireAuth, async (req, res) => {
    const notifId = Number(req.params.id);
    const { estado, respuesta_revision } = req.body || {};
    if (!notifId || !estado) return res.status(400).json({ error: 'Datos incompletos.' });

    try {
        await pool.query(`
            UPDATE expediente_ready_notifications
            SET estado = $1,
                respuesta_revision = $2,
                reviewed_by = $3,
                reviewed_at = CURRENT_TIMESTAMP
            WHERE id = $4
        `, [estado, respuesta_revision || null, req.user.id, notifId]);

        res.json({ success: true, message: 'Estado de notificación actualizado.' });
    } catch (err) {
        console.error('[SEGUIMIENTO] update estado notificacion error:', err);
        res.status(500).json({ error: 'Error al actualizar notificación: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/exportar-series-vigencia-excel
// Exporta estadística oficial por Series y Subseries Documentales TRD y Vigencia (Local vs. Cargado en AES)
// ──────────────────────────────────────────────────────────────
router.get('/exportar-series-vigencia-excel', requireAuth, async (req, res) => {
    try {
        const { vigencia, dependencia, codigo_trd } = req.query;
        const rowsRes = await pool.query(`
            WITH exp_docs AS (
                SELECT
                    expediente_id,
                    COUNT(*)::int AS total_docs,
                    COUNT(*) FILTER (WHERE status = 'Cargado')::int AS docs_aes,
                    COUNT(*) FILTER (WHERE status = 'Pendiente' OR status IS NULL)::int AS docs_pend_aes,
                    COUNT(*) FILTER (WHERE COALESCE(onbase_verified, 0) > 0)::int AS docs_verif_aes
                FROM documents
                WHERE expediente_id IS NOT NULL
                GROUP BY expediente_id
            ),
            exp_base AS (
                SELECT
                    e.id,
                    COALESCE(NULLIF(TRIM(e.subserie), ''), 'SIN_TRD') AS codigo_trd,
                    COALESCE(
                        NULLIF(TRIM(sub.subseries_name), ''),
                        NULLIF(TRIM(ser.series_name), ''),
                        NULLIF(TRIM(e.subserie), ''),
                        'Sin Clasificar TRD'
                    ) AS nombre_trd,
                    CASE
                        WHEN sub.id IS NOT NULL THEN 'SUBSERIE'
                        WHEN ser.id IS NOT NULL THEN 'SERIE'
                        ELSE 'TRD'
                    END AS tipo_trd,
                    COALESCE(
                        NULLIF(TRIM(org.subsection_name), ''),
                        NULLIF(TRIM(org.section_name), ''),
                        NULLIF(TRIM(e.dependencia), ''),
                        'Sin dependencia'
                    ) AS dependencia,
                    COALESCE(
                        EXTRACT(YEAR FROM e.opening_date)::int::text,
                        SUBSTRING(e.expediente_code FROM '^(20[0-9]{2})'),
                        EXTRACT(YEAR FROM e.created_at)::int::text,
                        '2026'
                    ) AS vigencia,
                    COALESCE(ed.total_docs, 0) AS total_docs,
                    COALESCE(ed.docs_aes, 0) AS docs_aes,
                    COALESCE(ed.docs_pend_aes, 0) AS docs_pend_aes,
                    COALESCE(ed.docs_verif_aes, 0) AS docs_verif_aes
                FROM expedientes e
                LEFT JOIN exp_docs ed ON ed.expediente_id = e.id
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
                LEFT JOIN organization_structure org ON ser.dependency_id = org.id
            )
            SELECT
                vigencia,
                dependencia,
                tipo_trd,
                codigo_trd,
                nombre_trd,
                COUNT(*)::int AS total_expedientes,
                COUNT(*) FILTER (WHERE total_docs > 0)::int AS expedientes_con_docs,
                COUNT(*) FILTER (WHERE total_docs = 0)::int AS expedientes_sin_docs,
                COUNT(*) FILTER (WHERE docs_aes > 0)::int AS expedientes_cargados_aes,
                COUNT(*) FILTER (WHERE total_docs > 0 AND docs_aes >= total_docs)::int AS expedientes_completos_aes,
                COUNT(*) FILTER (WHERE docs_pend_aes > 0)::int AS expedientes_pendientes_aes,
                COALESCE(SUM(total_docs), 0)::int AS total_documentos,
                COALESCE(SUM(docs_aes), 0)::int AS documentos_cargados_aes,
                COALESCE(SUM(docs_pend_aes), 0)::int AS documentos_pendientes_aes,
                COALESCE(SUM(docs_verif_aes), 0)::int AS documentos_verificados_aes
            FROM exp_base
            GROUP BY vigencia, dependencia, tipo_trd, codigo_trd, nombre_trd
            ORDER BY vigencia DESC, total_expedientes DESC, codigo_trd ASC
        `);

        let filtered = rowsRes.rows;
        if (vigencia && vigencia !== 'todas') {
            filtered = filtered.filter(r => String(r.vigencia) === String(vigencia));
        }
        if (dependencia && dependencia !== 'todas') {
            filtered = filtered.filter(r => r.dependencia === dependencia);
        }
        if (codigo_trd && codigo_trd !== 'todas') {
            filtered = filtered.filter(r => r.codigo_trd === codigo_trd);
        }

        const sheetSeries = filtered.map((r, i) => {
            const pctLocal = r.total_expedientes > 0 ? ((r.expedientes_con_docs / r.total_expedientes) * 100).toFixed(1) : '0.0';
            const pctExpAes = r.total_expedientes > 0 ? ((r.expedientes_cargados_aes / r.total_expedientes) * 100).toFixed(1) : '0.0';
            const pctPdfAes = r.total_documentos > 0 ? ((r.documentos_cargados_aes / r.total_documentos) * 100).toFixed(1) : '0.0';
            return {
                'N°': i + 1,
                'Vigencia': r.vigencia,
                'Dependencia Productora': r.dependencia,
                'Nivel TRD': r.tipo_trd,
                'Código Serie / Subserie TRD': r.codigo_trd,
                'Nombre Serie / Subserie Documental': r.nombre_trd,
                'Total Expedientes': r.total_expedientes,
                'Exp. Con Documentos (Local)': r.expedientes_con_docs,
                'Exp. Sin Documentos': r.expedientes_sin_docs,
                '% Cargue Local': `${pctLocal}%`,
                'Expedientes Cargados en AES (OnBase)': r.expedientes_cargados_aes,
                'Expedientes 100% Completos en AES': r.expedientes_completos_aes,
                'Expedientes Pendientes por Cargar a AES': r.expedientes_pendientes_aes,
                '% Expedientes en AES': `${pctExpAes}%`,
                'Total PDFs en Sistema': r.total_documentos,
                'PDFs Ya Cargados en AES': r.documentos_cargados_aes,
                'PDFs Pendientes por Subir a AES': r.documentos_pendientes_aes,
                'PDFs Verificados en OnBase': r.documentos_verificados_aes,
                '% Avance PDFs en AES': `${pctPdfAes}%`
            };
        });

        const vigMap = new Map();
        for (const r of filtered) {
            if (!vigMap.has(r.vigencia)) {
                vigMap.set(r.vigencia, {
                    vigencia: r.vigencia,
                    series_count: 0,
                    total_expedientes: 0,
                    expedientes_con_docs: 0,
                    expedientes_sin_docs: 0,
                    expedientes_cargados_aes: 0,
                    expedientes_completos_aes: 0,
                    expedientes_pendientes_aes: 0,
                    total_documentos: 0,
                    documentos_cargados_aes: 0,
                    documentos_pendientes_aes: 0,
                    documentos_verificados_aes: 0
                });
            }
            const v = vigMap.get(r.vigencia);
            v.series_count += 1;
            v.total_expedientes += Number(r.total_expedientes) || 0;
            v.expedientes_con_docs += Number(r.expedientes_con_docs) || 0;
            v.expedientes_sin_docs += Number(r.expedientes_sin_docs) || 0;
            v.expedientes_cargados_aes += Number(r.expedientes_cargados_aes) || 0;
            v.expedientes_completos_aes += Number(r.expedientes_completos_aes) || 0;
            v.expedientes_pendientes_aes += Number(r.expedientes_pendientes_aes) || 0;
            v.total_documentos += Number(r.total_documentos) || 0;
            v.documentos_cargados_aes += Number(r.documentos_cargados_aes) || 0;
            v.documentos_pendientes_aes += Number(r.documentos_pendientes_aes) || 0;
            v.documentos_verificados_aes += Number(r.documentos_verificados_aes) || 0;
        }

        const sheetVigencias = Array.from(vigMap.values()).map(v => ({
            'Vigencia': v.vigencia,
            'Cant. Series / Subseries Activas': v.series_count,
            'Total Expedientes': v.total_expedientes,
            'Exp. Con Documentos (Local)': v.expedientes_con_docs,
            'Exp. Sin Documentos': v.expedientes_sin_docs,
            '% Cargue Local': v.total_expedientes > 0 ? `${((v.expedientes_con_docs / v.total_expedientes) * 100).toFixed(1)}%` : '0.0%',
            'Expedientes Cargados en AES (OnBase)': v.expedientes_cargados_aes,
            'Expedientes 100% Completos en AES': v.expedientes_completos_aes,
            'Expedientes Pendientes por Cargar a AES': v.expedientes_pendientes_aes,
            'Total PDFs en Sistema': v.total_documentos,
            'PDFs Ya Cargados en AES': v.documentos_cargados_aes,
            'PDFs Pendientes por Subir a AES': v.documentos_pendientes_aes,
            'PDFs Verificados en OnBase': v.documentos_verificados_aes,
            '% Avance PDFs en AES': v.total_documentos > 0 ? `${((v.documentos_cargados_aes / v.total_documentos) * 100).toFixed(1)}%` : '0.0%'
        }));

        // Consultar también el catálogo oficial completo de Series y Subseries TRD para incluir las pendientes de trámite
        const catRes = await pool.query(`
            SELECT
                s.series_code AS codigo_trd,
                s.series_name AS nombre_serie,
                NULL::text AS nombre_subserie,
                s.series_name AS nombre_trd,
                'SERIE' AS tipo_trd,
                COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), 'Sin dependencia') AS dependencia,
                (SELECT COUNT(*)::int FROM trd_typologies tt WHERE tt.series_id = s.id AND tt.subseries_id IS NULL) AS total_tipologias
            FROM trd_series s
            LEFT JOIN organization_structure org ON org.id = s.dependency_id
            WHERE NOT EXISTS (SELECT 1 FROM trd_subseries sub WHERE sub.series_id = s.id)
            UNION ALL
            SELECT
                sub.subseries_code AS codigo_trd,
                s.series_name AS nombre_serie,
                sub.subseries_name AS nombre_subserie,
                sub.subseries_name AS nombre_trd,
                'SUBSERIE' AS tipo_trd,
                COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), 'Sin dependencia') AS dependencia,
                (SELECT COUNT(*)::int FROM trd_typologies tt WHERE tt.subseries_id = sub.id) AS total_tipologias
            FROM trd_subseries sub
            JOIN trd_series s ON s.id = sub.series_id
            LEFT JOIN organization_structure org ON org.id = s.dependency_id
            ORDER BY codigo_trd ASC
        `);

        const catMap = new Map();
        for (const u of catRes.rows) {
            const cod = String(u.codigo_trd || '').trim();
            if (!cod) continue;
            catMap.set(cod, {
                codigo_trd: cod,
                nombre_serie: String(u.nombre_serie || '').replace(/\s+/g, ' ').trim(),
                nombre_subserie: u.nombre_subserie ? String(u.nombre_subserie).replace(/\s+/g, ' ').trim() : '',
                nombre_trd: String(u.nombre_trd || cod).replace(/\s+/g, ' ').trim(),
                tipo_trd: u.tipo_trd,
                dependencia: u.dependencia,
                total_tipologias: Number(u.total_tipologias) || 0,
                vigencias: new Set(),
                total_expedientes: 0,
                expedientes_con_docs: 0,
                expedientes_sin_docs: 0,
                expedientes_cargados_aes: 0,
                expedientes_completos_aes: 0,
                expedientes_pendientes_aes: 0,
                total_documentos: 0,
                documentos_cargados_aes: 0,
                documentos_pendientes_aes: 0,
                documentos_verificados_aes: 0
            });
        }
        for (const r of rowsRes.rows) {
            if (vigencia && vigencia !== 'todas' && String(r.vigencia) !== String(vigencia)) continue;
            const rawCod = String(r.codigo_trd || '').trim();
            let entry = catMap.get(rawCod);
            if (!entry) {
                for (const [k, v] of catMap.entries()) {
                    if (rawCod.toUpperCase().endsWith('-' + k.toUpperCase())) { entry = v; break; }
                }
            }
            if (!entry) continue;
            entry.vigencias.add(String(r.vigencia));
            entry.total_expedientes += Number(r.total_expedientes) || 0;
            entry.expedientes_con_docs += Number(r.expedientes_con_docs) || 0;
            entry.expedientes_sin_docs += Number(r.expedientes_sin_docs) || 0;
            entry.expedientes_cargados_aes += Number(r.expedientes_cargados_aes) || 0;
            entry.expedientes_completos_aes += Number(r.expedientes_completos_aes) || 0;
            entry.expedientes_pendientes_aes += Number(r.expedientes_pendientes_aes) || 0;
            entry.total_documentos += Number(r.total_documentos) || 0;
            entry.documentos_cargados_aes += Number(r.documentos_cargados_aes) || 0;
            entry.documentos_pendientes_aes += Number(r.documentos_pendientes_aes) || 0;
            entry.documentos_verificados_aes += Number(r.documentos_verificados_aes) || 0;
        }

        let catList = Array.from(catMap.values());
        if (dependencia && dependencia !== 'todas') {
            catList = catList.filter(c => c.dependencia === dependencia);
        }
        if (codigo_trd && codigo_trd !== 'todas') {
            catList = catList.filter(c => c.codigo_trd === codigo_trd);
        }
        catList.sort((a, b) => {
            const rk = x => x.total_documentos > 0 ? 0 : (x.total_expedientes > 0 ? 1 : 2);
            return rk(a) - rk(b) || b.total_expedientes - a.total_expedientes || a.codigo_trd.localeCompare(b.codigo_trd);
        });

        const sheetCatalogo = catList.map((c, idx) => ({
            'N°': idx + 1,
            'Estado en el Automatizador': c.total_documentos > 0
                ? 'CARGADA EN AUTOMATIZADOR'
                : (c.total_expedientes > 0 ? 'EN APERTURA (PENDIENTE SOPORTES PDF)' : 'PENDIENTE PARA TRAMITE'),
            'Estado en AES (OnBase)': c.expedientes_cargados_aes > 0
                ? (c.documentos_pendientes_aes === 0 ? '100% CARGADA EN AES' : 'CON CARGUE PARCIAL EN AES')
                : (c.total_documentos > 0 ? 'LISTA / PENDIENTE SUBIR A AES' : 'SIN DOCUMENTOS AUN'),
            'Dependencia Productora': c.dependencia,
            'Nivel TRD': c.tipo_trd,
            'Código TRD': c.codigo_trd,
            'Serie Documental': c.nombre_serie,
            'Subserie Documental': c.nombre_subserie || '— (Serie Directa)',
            'Tipologías Oficiales TRD': c.total_tipologias,
            'Vigencias Activas': c.vigencias.size > 0 ? Array.from(c.vigencias).sort().reverse().join(', ') : 'Sin iniciar',
            'Total Expedientes': c.total_expedientes,
            'Exp. Con Documentos': c.expedientes_con_docs,
            'Exp. Sin Documentos': c.expedientes_sin_docs,
            'Total PDFs en Automatizador': c.total_documentos,
            'Expedientes Cargados en AES': c.expedientes_cargados_aes,
            'PDFs Cargados en AES': c.documentos_cargados_aes,
            'PDFs Pendientes AES': c.documentos_pendientes_aes,
            '% Avance AES': c.total_documentos > 0 ? `${((c.documentos_cargados_aes / c.total_documentos) * 100).toFixed(1)}%` : '0.0%'
        }));

        const wb = xlsx.utils.book_new();
        const wsCat = xlsx.utils.json_to_sheet(sheetCatalogo);
        wsCat['!cols'] = [
            { wch: 6 }, { wch: 34 }, { wch: 28 }, { wch: 44 }, { wch: 12 }, { wch: 18 },
            { wch: 42 }, { wch: 44 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 18 },
            { wch: 18 }, { wch: 22 }, { wch: 24 }, { wch: 20 }, { wch: 18 }, { wch: 15 }
        ];
        xlsx.utils.book_append_sheet(wb, wsCat, 'Catalogo_TRD_Automatizador');

        const ws1 = xlsx.utils.json_to_sheet(sheetSeries);
        ws1['!cols'] = [
            { wch: 6 }, { wch: 10 }, { wch: 45 }, { wch: 12 }, { wch: 20 }, { wch: 52 },
            { wch: 18 }, { wch: 24 }, { wch: 18 }, { wch: 15 }, { wch: 28 }, { wch: 28 },
            { wch: 28 }, { wch: 20 }, { wch: 20 }, { wch: 24 }, { wch: 26 }, { wch: 24 }, { wch: 20 }
        ];
        xlsx.utils.book_append_sheet(wb, ws1, 'Series_Subseries_Vigencia');

        const ws2 = xlsx.utils.json_to_sheet(sheetVigencias);
        ws2['!cols'] = [
            { wch: 12 }, { wch: 28 }, { wch: 18 }, { wch: 24 }, { wch: 18 }, { wch: 15 },
            { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 20 }, { wch: 24 }, { wch: 26 }, { wch: 24 }, { wch: 20 }
        ];
        xlsx.utils.book_append_sheet(wb, ws2, 'Consolidado_Por_Vigencia');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const fechaStr = new Date().toISOString().split('T')[0];
        res.setHeader('Content-Disposition', `attachment; filename="Estadistica_Series_Subseries_Vigencia_AES_${fechaStr}.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (err) {
        console.error('[SEGUIMIENTO] Error exportando series vigencia excel:', err);
        res.status(500).json({ error: 'Error al exportar estadística por series y vigencia: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/expediente/:id/documentos
// Devuelve los documentos PDF de un expediente con su estado exacto en AES (OnBase)
// ──────────────────────────────────────────────────────────────
router.get('/expediente/:id/documentos', requireAuth, async (req, res) => {
    try {
        const expId = Number(req.params.id);
        if (!expId) return res.status(400).json({ error: 'ID de expediente inválido' });

        const docsRes = await pool.query(`
            SELECT
                d.id,
                d.expediente_id,
                d.filename,
                d.typology_name,
                d.document_date,
                COALESCE(d.status, 'Pendiente') AS status,
                d.load_date,
                COALESCE(d.onbase_verified, 0) AS onbase_verified,
                d.onbase_verify_stage,
                d.onbase_verified_at,
                d.page_count
            FROM documents d
            WHERE d.expediente_id = $1
            ORDER BY d.filename ASC, d.id ASC
        `, [expId]);

        res.json({ data: docsRes.rows || [] });
    } catch (err) {
        console.error('[SEGUIMIENTO] expediente documentos error:', err);
        res.status(500).json({ error: 'Error al obtener documentos del expediente: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/exportar-pendientes-excel
// Exporta reporte de expedientes pendientes por cargar por responsable (para Dirección)
// ──────────────────────────────────────────────────────────────
router.get('/exportar-pendientes-excel', requireAuth, async (req, res) => {
    try {
        let { user_id, supervisor_id, solo_pendientes } = req.query;
        const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';

        // Verificar si el usuario actual es Supervisor de Contrato
        let isSupervisorUser = false;
        if (!isAdmin) {
            const supChk = await pool.query(
                'SELECT COALESCE(is_supervisor, 0) AS is_sup, (SELECT COUNT(*)::int FROM users c WHERE c.supervisor_id = $1) AS team_cnt FROM users WHERE id = $1 LIMIT 1',
                [req.user.id]
            );
            isSupervisorUser = Number(supChk.rows[0]?.is_sup) === 1 || Number(supChk.rows[0]?.team_cnt) > 0;
        }

        if (!isAdmin) {
            if (isSupervisorUser) {
                if (user_id && user_id !== 'todos') {
                    // Verificar que el contratista pertenezca a este supervisor o sea él mismo
                    const okChild = await pool.query(
                        'SELECT id FROM users WHERE id = $1 AND (supervisor_id = $2 OR id = $2) LIMIT 1',
                        [Number(user_id), Number(req.user.id)]
                    );
                    if (okChild.rowCount === 0) {
                        user_id = 'todos';
                        supervisor_id = String(req.user.id);
                    }
                } else {
                    user_id = 'todos';
                    supervisor_id = String(req.user.id);
                }
            } else {
                user_id = String(req.user.id);
                supervisor_id = null;
            }
        }

        const filtrarSoloPendientes = solo_pendientes !== 'false';

        let whereClauses = [];
        let params = [];
        let pIdx = 1;

        let filteredUserName = '';

        if (user_id && user_id !== 'todos') {
            whereClauses.push(`ea.user_id = $${pIdx++}`);
            params.push(Number(user_id));

            const uRes = await pool.query('SELECT full_name FROM users WHERE id = $1', [Number(user_id)]);
            if (uRes.rowCount > 0) {
                filteredUserName = uRes.rows[0].full_name;
            }
        } else if (supervisor_id && supervisor_id !== 'todos') {
            whereClauses.push(`u.supervisor_id = $${pIdx++}`);
            params.push(Number(supervisor_id));

            const sRes = await pool.query('SELECT full_name FROM users WHERE id = $1', [Number(supervisor_id)]);
            if (sRes.rowCount > 0) {
                filteredUserName = `Supervisor_${sRes.rows[0].full_name}`;
            }
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const query = `
            WITH exp_detalle AS (
                SELECT 
                    e.id AS expediente_id,
                    COALESCE(NULLIF(e.expediente_code, ''), 'EXP-' || e.id) AS expediente_code,
                    COALESCE(NULLIF(e.title, ''), 'Sin Título') AS expediente_titulo,
                    COALESCE(e.dependencia, 'Sin Dependencia') AS dependencia,
                    COALESCE(e.subserie, 'Sin Subserie') AS subserie,
                    COALESCE((e.metadata_values::jsonb)->>'valor4', '—') AS ficha_o_radicado,
                    e.opening_date,
                    u.id AS user_id,
                    COALESCE(u.full_name, 'Sin Asignar') AS responsable,
                    COALESCE(u.document_no, '—') AS responsable_doc,
                    COALESCE(u.contract_number, '—') AS numero_contrato,
                    COALESCE(u.area, '—') AS responsable_area,
                    COALESCE(sup.full_name, 'Sin Supervisor Asignado') AS supervisor_nombre,
                    COALESCE(sup.document_no, '—') AS supervisor_doc,
                    COALESCE(ea.estado, 'Pendiente') AS estado_asignacion,
                    COALESCE(ea.observaciones, '—') AS observaciones,
                    COUNT(DISTINCT tt.id) AS total_requeridos,
                    COUNT(DISTINCT CASE WHEN d.id IS NOT NULL THEN tt.id END) AS cargados,
                    (COUNT(DISTINCT tt.id) - COUNT(DISTINCT CASE WHEN d.id IS NOT NULL THEN tt.id END)) AS faltantes,
                    ROUND(
                        CASE WHEN COUNT(DISTINCT tt.id) > 0
                             THEN (COUNT(DISTINCT CASE WHEN d.id IS NOT NULL THEN tt.id END)::NUMERIC / COUNT(DISTINCT tt.id) * 100)
                             ELSE 0
                        END, 1
                    ) AS avance_porcentaje,
                    STRING_AGG(DISTINCT CASE WHEN d.id IS NULL THEN tt.typology_name END, ' | ') AS tipologias_faltantes_nombres,
                    (SELECT COUNT(*) FROM documents doc WHERE doc.expediente_id = e.id) AS total_docs_cargados,
                    (SELECT COUNT(*) FROM documents doc WHERE doc.expediente_id = e.id AND doc.status = 'Cargado') AS docs_cargados_aes,
                    (SELECT COUNT(*) FROM documents doc WHERE doc.expediente_id = e.id AND (doc.status = 'Pendiente' OR doc.status IS NULL)) AS docs_pendientes_aes
                FROM expedientes e
                LEFT JOIN expediente_assignments ea ON e.id = ea.expediente_id
                LEFT JOIN users u ON ea.user_id = u.id
                LEFT JOIN users sup ON sup.id = u.supervisor_id
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
                LEFT JOIN trd_typologies tt ON (tt.subseries_id = sub.id OR (tt.subseries_id IS NULL AND tt.series_id = ser.id))
                LEFT JOIN documents d ON d.expediente_id = e.id AND UPPER(UNACCENT(d.typology_name)) = UPPER(UNACCENT(tt.typology_name))
                ${whereSql}
                GROUP BY e.id, e.expediente_code, e.title, e.dependencia, e.subserie, e.metadata_values, e.opening_date,
                         u.id, u.full_name, u.document_no, u.contract_number, u.area, sup.full_name, sup.document_no, ea.estado, ea.observaciones
            )
            SELECT * FROM exp_detalle
            ${filtrarSoloPendientes ? 'WHERE (cargados < total_requeridos OR total_docs_cargados = 0 OR avance_porcentaje < 100)' : ''}
            ORDER BY supervisor_nombre ASC, responsable ASC, avance_porcentaje ASC, expediente_code ASC
        `;

        const dbRes = await pool.query(query, params);

        // Armar resumen ejecutivo por responsable
        const resumenMap = new Map();
        for (const row of dbRes.rows) {
            const resp = row.responsable;
            if (!resumenMap.has(resp)) {
                resumenMap.set(resp, {
                    supervisor: row.supervisor_nombre || 'Sin Supervisor Asignado',
                    supervisor_doc: row.supervisor_doc || '—',
                    responsable: resp,
                    documento: row.responsable_doc,
                    contrato: row.numero_contrato || '—',
                    area: row.responsable_area,
                    total_expedientes: 0,
                    exp_pendientes: 0,
                    exp_completados: 0,
                    docs_faltantes: 0,
                    sum_avance: 0
                });
            }
            const r = resumenMap.get(resp);
            r.total_expedientes++;
            const pct = Number(row.avance_porcentaje) || 0;
            r.sum_avance += pct;
            if (pct >= 100) {
                r.exp_completados++;
            } else {
                r.exp_pendientes++;
                r.docs_faltantes += Math.max(0, Number(row.faltantes) || 0);
            }
        }

        const resumenRows = Array.from(resumenMap.values()).map(r => {
            const avgAvance = (r.sum_avance / (r.total_expedientes || 1));
            return {
                'Supervisor de Contrato': r.supervisor,
                'Doc. Supervisor': r.supervisor_doc,
                'Responsable (Contratista)': r.responsable,
                'No. Documento': r.documento,
                'No. Contrato': r.contrato,
                'Área / Coordinación': r.area,
                'Total Exp. Asignados': r.total_expedientes,
                'Exp. Pendientes por Cargar': r.exp_pendientes,
                'Exp. 100% Completados': r.exp_completados,
                'Total Tipologías Faltantes': r.docs_faltantes,
                '% Avance Promedio': `${avgAvance.toFixed(1)}%`,
                'Estado de Cumplimiento': avgAvance >= 80 ? 'Al Día (80-100%)' : avgAvance >= 40 ? 'En Proceso (40-79%)' : 'Pendiente Crítico (<40%)'
            };
        });

        // Armar filas de detalle de cada expediente
        const detalleRows = dbRes.rows.map((row, idx) => {
            const pct = Number(row.avance_porcentaje) || 0;
            const estadoCargue = pct >= 100 
                ? 'Completado (100%)' 
                : pct === 0 && Number(row.total_docs_cargados) === 0 
                    ? 'Sin Iniciar (0% Docs)' 
                    : `Incompleto (${pct}%)`;

            const fechaApertura = row.opening_date 
                ? new Date(row.opening_date).toISOString().split('T')[0] 
                : '—';

            const totDocs = Number(row.total_docs_cargados) || 0;
            const aesDocs = Number(row.docs_cargados_aes) || 0;
            const pendAesDocs = Number(row.docs_pendientes_aes) || 0;
            const estadoAes = totDocs === 0
                ? 'Sin PDFs en Sistema'
                : aesDocs >= totDocs
                    ? `Ya Cargado en AES (${aesDocs}/${totDocs})`
                    : aesDocs > 0
                        ? `Parcial en AES (${aesDocs}/${totDocs})`
                        : `Pendiente Subir a AES (0/${totDocs})`;

            return {
                'N°': idx + 1,
                'Supervisor de Contrato': row.supervisor_nombre || 'Sin Supervisor Asignado',
                'Responsable (Contratista)': row.responsable,
                'Cédula / No. Documento': row.responsable_doc,
                'No. Contrato': row.numero_contrato || '—',
                'Área / Coordinación': row.responsable_area,
                'Ficha / Radicado': row.ficha_o_radicado || '—',
                'Código Expediente': row.expediente_code,
                'Título del Expediente': row.expediente_titulo,
                'Dependencia': row.dependencia,
                'Serie / Subserie TRD': row.subserie,
                'Fecha Apertura': fechaApertura,
                'Estado Asignación': row.estado_asignacion,
                'Total PDFs en Sistema': totDocs,
                'PDFs Ya Cargados en AES (OnBase)': aesDocs,
                'PDFs Pendientes por Subir a AES': pendAesDocs,
                'Estado Cargue AES (OnBase)': estadoAes,
                'Tipologías Requeridas': Number(row.total_requeridos) || 0,
                'Tipologías Cargadas': Number(row.cargados) || 0,
                'Tipologías Faltantes (Cant.)': Math.max(0, Number(row.faltantes) || 0),
                '% Avance': `${pct}%`,
                'Estado de Cargue': estadoCargue,
                'Documentos Pendientes por Cargar': row.tipologias_faltantes_nombres || 'Ninguno (Al Día)',
                'Observaciones / Detalle': row.observaciones
            };
        });

        const wb = xlsx.utils.book_new();

        // 1. Hoja Resumen Dirección
        const wsResumen = xlsx.utils.json_to_sheet(resumenRows);
        wsResumen['!cols'] = [
            { wch: 35 }, // Responsable
            { wch: 18 }, // Doc
            { wch: 42 }, // Área
            { wch: 22 }, // Total Exp
            { wch: 26 }, // Exp Pendientes
            { wch: 22 }, // Exp Completados
            { wch: 26 }, // Tipologías Faltantes
            { wch: 20 }, // % Avance Promedio
            { wch: 26 }  // Estado de Cumplimiento
        ];
        xlsx.utils.book_append_sheet(wb, wsResumen, 'Resumen_Dirección');

        // 2. Hoja Detalle Expedientes Pendientes
        const wsDetalle = xlsx.utils.json_to_sheet(detalleRows);
        wsDetalle['!cols'] = [
            { wch: 6 },  // N°
            { wch: 32 }, // Responsable
            { wch: 20 }, // Cédula
            { wch: 36 }, // Área
            { wch: 22 }, // Código
            { wch: 45 }, // Título
            { wch: 35 }, // Dependencia
            { wch: 24 }, // Subserie
            { wch: 16 }, // Fecha
            { wch: 18 }, // Estado Asig
            { wch: 20 }, // Req
            { wch: 18 }, // Cargadas
            { wch: 24 }, // Faltantes
            { wch: 14 }, // % Avance
            { wch: 24 }, // Estado Cargue
            { wch: 75 }, // Tipologías Faltantes Detalladas
            { wch: 35 }  // Observaciones
        ];
        xlsx.utils.book_append_sheet(wb, wsDetalle, 'Detalle_Pendientes');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

        const fechaStr = new Date().toISOString().split('T')[0];
        const sanitizedUserName = filteredUserName 
            ? filteredUserName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 30) 
            : null;

        const filename = sanitizedUserName
            ? `Expedientes_Pendientes_${sanitizedUserName}_${fechaStr}.xlsx`
            : `Informe_Direccion_Expedientes_Pendientes_${fechaStr}.xlsx`;

        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (err) {
        console.error('[SEGUIMIENTO] Error exportando expedientes pendientes a Excel:', err);
        res.status(500).json({ error: 'Error al exportar expedientes pendientes a Excel: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/asignaciones
// Lista todas las asignaciones con info de expediente y usuario
// ──────────────────────────────────────────────────────────────
router.get('/asignaciones', requireAuth, async (req, res) => {
    try {
        const { user_id, estado, search } = req.query;
        let conditions = [];
        let params = [];
        let pIdx = 1;

        if (user_id) { conditions.push(`ea.user_id = $${pIdx++}`); params.push(user_id); }
        if (estado)  { conditions.push(`ea.estado = $${pIdx++}`); params.push(estado); }
        if (search)  {
            conditions.push(`(e.title ILIKE $${pIdx} OR e.expediente_code ILIKE $${pIdx} OR u.full_name ILIKE $${pIdx})`);
            params.push(`%${search}%`); pIdx++;
        }

        const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

        const result = await pool.query(`
            SELECT
                ea.id,
                ea.expediente_id,
                ea.user_id,
                ea.assigned_at,
                ea.estado,
                ea.observaciones,
                COALESCE(NULLIF(TRIM(e.title), ''), trd_meta.trd_name, e.subserie) AS expediente_titulo,
                e.expediente_code,
                COALESCE(NULLIF(TRIM(e.dependencia), ''), trd_meta.dep_name) AS dependencia,
                e.subserie,
                e.opening_date,
                u.full_name          AS usuario_nombre,
                u.area               AS usuario_area,
                ab.full_name         AS asignado_por,
                (SELECT COUNT(*) FROM documents d WHERE d.expediente_id = ea.expediente_id) AS doc_count
            FROM expediente_assignments ea
            JOIN expedientes e ON e.id = ea.expediente_id
            JOIN users u ON u.id = ea.user_id
            LEFT JOIN users ab ON ab.id = ea.assigned_by
            LEFT JOIN LATERAL (
                SELECT
                    COALESCE(sub.subseries_name, ser.series_name) AS trd_name,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), '')) AS dep_name
                FROM trd_series ser
                LEFT JOIN trd_subseries sub ON sub.series_id = ser.id AND (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN organization_structure org ON ser.dependency_id = org.id
                WHERE sub.id IS NOT NULL OR e.subserie = ser.series_code OR e.subserie LIKE '%-' || ser.series_code
                ORDER BY sub.id NULLS LAST
                LIMIT 1
            ) trd_meta ON TRUE
            ${where}
            ORDER BY ea.assigned_at DESC
        `, params);

        res.json({ data: result.rows });
    } catch (err) {
        console.error('[SEGUIMIENTO] asignaciones error:', err);
        res.status(500).json({ error: 'Error al obtener asignaciones: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/mis-asignaciones
// Las asignaciones del usuario autenticado
// ──────────────────────────────────────────────────────────────
router.get('/mis-asignaciones', requireAuth, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                ea.id,
                ea.expediente_id,
                ea.assigned_at,
                ea.estado,
                ea.observaciones,
                COALESCE(NULLIF(TRIM(e.title), ''), trd_min.trd_name, e.subserie) AS expediente_titulo,
                e.expediente_code,
                COALESCE(NULLIF(TRIM(e.dependencia), ''), trd_min.dep_name) AS dependencia,
                e.subserie,
                e.opening_date,
                ab.full_name         AS asignado_por,
                (SELECT COUNT(*) FROM documents d WHERE d.expediente_id = ea.expediente_id) AS doc_count
            FROM expediente_assignments ea
            JOIN expedientes e ON e.id = ea.expediente_id
            LEFT JOIN users ab ON ab.id = ea.assigned_by
            LEFT JOIN LATERAL (
                SELECT
                    COALESCE(sub.subseries_name, ser.series_name) AS trd_name,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), '')) AS dep_name
                FROM trd_series ser
                LEFT JOIN trd_subseries sub ON sub.series_id = ser.id AND (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN organization_structure org ON ser.dependency_id = org.id
                WHERE sub.id IS NOT NULL OR e.subserie = ser.series_code OR e.subserie LIKE '%-' || ser.series_code
                ORDER BY sub.id NULLS LAST
                LIMIT 1
            ) trd_min ON TRUE
            WHERE ea.user_id = $1
            ORDER BY ea.assigned_at DESC
        `, [req.user.id]);

        res.json({ data: result.rows });
    } catch (err) {
        console.error('[SEGUIMIENTO] mis-asignaciones error:', err);
        res.status(500).json({ error: 'Error al obtener asignaciones: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// POST /api/seguimiento/asignar
// Asigna uno o varios expedientes a un usuario
// Body: { expediente_ids: [1,2,3], user_id: 5, observaciones: '' }
// ──────────────────────────────────────────────────────────────
router.post('/asignar', requireAuth, requireAdmin, async (req, res) => {
    const { expediente_ids, user_id, observaciones } = req.body;

    if (!expediente_ids || !user_id) {
        return res.status(400).json({ error: 'Se requieren expediente_ids y user_id.' });
    }

    const ids = Array.isArray(expediente_ids) ? expediente_ids : [expediente_ids];
    if (ids.length === 0) return res.status(400).json({ error: 'Sin expedientes.' });

    const client = await pool.connect();
    let assigned = 0;
    let skipped = 0;
    const errors = [];

    try {
        await client.query('BEGIN');
        for (const expId of ids) {
            try {
                await client.query(`
                    INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, observaciones)
                    VALUES ($1, $2, $3, $4)
                    ON CONFLICT (expediente_id, user_id) DO UPDATE
                        SET observaciones = EXCLUDED.observaciones,
                            assigned_by = EXCLUDED.assigned_by,
                            assigned_at = CURRENT_TIMESTAMP
                `, [expId, user_id, req.user.id, observaciones || null]);
                assigned++;
            } catch (e) {
                errors.push({ expediente_id: expId, error: e.message });
                skipped++;
            }
        }
        await ensureUserTrdPermsOnAssign(client, user_id, ids);
        await client.query('COMMIT');
        res.json({ message: `${assigned} asignado(s), ${skipped} omitido(s).`, assigned, skipped, errors });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: 'Error al asignar expedientes: ' + err.message });
    } finally {
        client.release();
    }
});

// ──────────────────────────────────────────────────────────────
// PUT /api/seguimiento/asignaciones/:id
// Actualiza estado u observaciones de una asignación
// ──────────────────────────────────────────────────────────────
router.put('/asignaciones/:id', requireAuth, async (req, res) => {
    const { estado, observaciones } = req.body;
    const { id } = req.params;

    try {
        // Sólo admin o el propio usuario puede actualizar
        const check = await pool.query('SELECT user_id FROM expediente_assignments WHERE id = $1', [id]);
        if (check.rowCount === 0) return res.status(404).json({ error: 'Asignación no encontrada.' });

        const owner = check.rows[0].user_id;
        if (req.user.role !== 'admin' && req.user.role !== 'superadmin' && req.user.id !== owner) {
            return res.status(403).json({ error: 'Sin permiso para modificar esta asignación.' });
        }

        await pool.query(`
            UPDATE expediente_assignments SET estado = $1, observaciones = $2 WHERE id = $3
        `, [estado, observaciones, id]);
        res.json({ success: true, message: 'Asignación actualizada.' });
    } catch (err) {
        res.status(500).json({ error: 'Error al actualizar: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// DELETE /api/seguimiento/asignaciones/:id
// Elimina una asignación (sólo admin)
// ──────────────────────────────────────────────────────────────
router.delete('/asignaciones/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const result = await pool.query('DELETE FROM expediente_assignments WHERE id = $1', [req.params.id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'No encontrada.' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Error al eliminar: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/expedientes-sin-asignar
// Lista expedientes que NO tienen ninguna asignación
// ──────────────────────────────────────────────────────────────
router.get('/expedientes-sin-asignar', requireAuth, requireAdmin, async (req, res) => {
    try {
        const { search } = req.query;
        const param = search ? [`%${search}%`] : ['%%'];
        const result = await pool.query(`
            SELECT e.id, e.expediente_code, e.title, e.dependencia, e.subserie, e.opening_date,
                   (SELECT COUNT(*) FROM documents d WHERE d.expediente_id = e.id) AS doc_count
            FROM expedientes e
            WHERE e.id NOT IN (SELECT DISTINCT expediente_id FROM expediente_assignments)
              AND (e.title ILIKE $1 OR e.expediente_code ILIKE $1 OR e.dependencia ILIKE $1)
            ORDER BY e.created_at DESC
            LIMIT 200
        `, param);
        res.json({ data: result.rows });
    } catch (err) {
        res.status(500).json({ error: 'Error: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// GET /api/seguimiento/paquetes
// ──────────────────────────────────────────────────────────────
router.get('/paquetes', requireAuth, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
        const result = await pool.query(
            `SELECT p.id, p.nombre, p.descripcion, p.estado, p.created_at, p.user_id,
                    u.full_name AS usuario_nombre,
                    cb.full_name AS creado_por,
                    COUNT(DISTINCT pi.expediente_id) AS total_expedientes,
                    (SELECT COUNT(*) FROM documents d JOIN paquete_items pi2 ON d.expediente_id = pi2.expediente_id WHERE pi2.paquete_id = p.id) AS total_docs,
                    (SELECT COUNT(*) FROM documents d JOIN paquete_items pi2 ON d.expediente_id = pi2.expediente_id WHERE pi2.paquete_id = p.id AND d.status = 'Cargado') AS docs_cargados
             FROM expediente_paquetes p
             JOIN users u ON u.id = p.user_id
             LEFT JOIN users cb ON cb.id = p.created_by
             LEFT JOIN paquete_items pi ON pi.paquete_id = p.id
             ${isAdmin ? '' : 'WHERE p.user_id = $1'}
             GROUP BY p.id, u.full_name, cb.full_name, p.user_id
             ORDER BY p.created_at DESC`,
            isAdmin ? [] : [req.user.id]
        );
        res.json({ data: result.rows });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/seguimiento/paquetes/:id/expedientes
router.get('/paquetes/:id/expedientes', requireAuth, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT e.id, e.expediente_code,
                   COALESCE(NULLIF(TRIM(e.title), ''), trd_paq.trd_name, e.subserie) AS title,
                   COALESCE(NULLIF(TRIM(e.dependencia), ''), trd_paq.dep_name) AS dependencia,
                   e.subserie,
                   ea.estado AS estado_asignacion,
                   (SELECT COUNT(*) FROM documents d WHERE d.expediente_id = e.id) AS doc_count,
                   (SELECT COUNT(*) FROM documents d WHERE d.expediente_id = e.id AND d.status = 'Cargado') AS docs_cargados
            FROM paquete_items pi
            JOIN expedientes e ON e.id = pi.expediente_id
            LEFT JOIN expediente_assignments ea ON ea.expediente_id = e.id AND ea.paquete_id = $1
            LEFT JOIN LATERAL (
                SELECT
                    COALESCE(sub.subseries_name, ser.series_name) AS trd_name,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), '')) AS dep_name
                FROM trd_series ser
                LEFT JOIN trd_subseries sub ON sub.series_id = ser.id AND (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN organization_structure org ON ser.dependency_id = org.id
                WHERE sub.id IS NOT NULL OR e.subserie = ser.series_code OR e.subserie LIKE '%-' || ser.series_code
                ORDER BY sub.id NULLS LAST
                LIMIT 1
            ) trd_paq ON TRUE
            WHERE pi.paquete_id = $1
            ORDER BY e.expediente_code
        `, [req.params.id]);
        res.json({ data: result.rows });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/seguimiento/paquetes — Crear paquete y asignar al usuario
router.post('/paquetes', requireAuth, requireAdmin, async (req, res) => {
    const { nombre, descripcion, user_id, expediente_ids } = req.body;
    if (!nombre || !user_id || !Array.isArray(expediente_ids) || expediente_ids.length === 0)
        return res.status(400).json({ error: 'Se requiere nombre, user_id y expediente_ids.' });

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const pRes = await client.query(
            `INSERT INTO expediente_paquetes (nombre, descripcion, user_id, created_by) VALUES ($1,$2,$3,$4) RETURNING id`,
            [nombre, descripcion || null, user_id, req.user.id]
        );
        const paqueteId = pRes.rows[0].id;
        for (const expId of expediente_ids) {
            await client.query(
                `INSERT INTO paquete_items (paquete_id, expediente_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
                [paqueteId, expId]
            );
            await client.query(`
                INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, paquete_id, observaciones)
                VALUES ($1,$2,$3,$4,$5)
                ON CONFLICT (expediente_id, user_id) DO UPDATE
                    SET paquete_id = EXCLUDED.paquete_id, assigned_by = EXCLUDED.assigned_by, assigned_at = CURRENT_TIMESTAMP
            `, [expId, user_id, req.user.id, paqueteId, `Paquete: ${nombre}`]);
        }
        await ensureUserTrdPermsOnAssign(client, user_id, expediente_ids);
        await client.query('COMMIT');
        res.json({ message: `Paquete "${nombre}" creado con ${expediente_ids.length} expedientes.`, paquete_id: paqueteId });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// DELETE /api/seguimiento/paquetes/:id
router.delete('/paquetes/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM paquete_items WHERE paquete_id = $1', [req.params.id]);
        await pool.query('DELETE FROM expediente_paquetes WHERE id = $1', [req.params.id]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/seguimiento/auto-asignar — Llamado al subir un documento
router.post('/auto-asignar', requireAuth, async (req, res) => {
    const { expediente_id, user_id } = req.body;
    if (!expediente_id || !user_id) return res.json({ skipped: true });
    try {
        const pkg = await pool.query(`
            SELECT p.id, p.nombre FROM paquete_items pi
            JOIN expediente_paquetes p ON p.id = pi.paquete_id
            WHERE pi.expediente_id = $1 AND p.user_id = $2 LIMIT 1
        `, [expediente_id, user_id]);
        if (pkg.rowCount === 0) return res.json({ skipped: true });
        const paq = pkg.rows[0];
        await pool.query(`
            INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, paquete_id, estado, observaciones)
            VALUES ($1,$2,$2,$3,'En Proceso','Auto-asignado al cargar documento')
            ON CONFLICT (expediente_id, user_id) DO UPDATE SET estado = 'En Proceso', assigned_at = CURRENT_TIMESTAMP
        `, [expediente_id, user_id, paq.id]);
        res.json({ assigned: true, paquete: paq.nombre });
    } catch (err) {
        res.json({ skipped: true, error: err.message });
    }
});

// GET /api/seguimiento/validar-primer-doc/:expediente_id
// Valida si el primer documento de la serie/subserie ya fue cargado
router.get('/validar-primer-doc/:expediente_id', requireAuth, async (req, res) => {
    try {
        const { pool: pg } = require('../database_pg');
        // Obtener la primera tipología de la serie/subserie del expediente
        const result = await pg.query(`
            SELECT tt.typology_name,
                   (SELECT COUNT(*) FROM documents d
                    WHERE d.expediente_id = $1
                      AND UPPER(UNACCENT(d.typology_name)) = UPPER(UNACCENT(tt.typology_name))
                   ) AS ya_cargado
            FROM expedientes e
            LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie ILIKE '%-' || sub.subseries_code)
            LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
            LEFT JOIN trd_typologies tt ON (tt.subseries_id = sub.id OR (tt.subseries_id IS NULL AND tt.series_id = ser.id))
            WHERE e.id = $1
            ORDER BY tt.id ASC
            LIMIT 1
        `, [req.params.expediente_id]);

        if (result.rowCount === 0) return res.json({ valid: true, message: 'Sin tipologías configuradas.' });
        const row = result.rows[0];
        res.json({
            valid: Number(row.ya_cargado) > 0,
            primer_documento: row.typology_name,
            ya_cargado: Number(row.ya_cargado) > 0
        });
    } catch (err) {
        res.json({ valid: true, error: err.message }); // No bloquear si falla la validación
    }
});

// POST /api/seguimiento/validar-primer-doc-lote
// Validación masiva instantánea (<15ms) en 1 sola consulta para cientos o miles de expedientes (4000+)
router.post('/validar-primer-doc-lote', requireAuth, async (req, res) => {
    try {
        const rawIds = Array.isArray(req.body?.expedienteIds) ? req.body.expedienteIds : [];
        const expIds = [...new Set(rawIds.map(x => parseInt(x, 10)).filter(x => Number.isInteger(x) && x > 0))];
        if (expIds.length === 0) {
            return res.json({ success: true, missingByExpId: {} });
        }

        const [serRes, subRes, typRes, expRes, docsRes] = await Promise.all([
            pool.query('SELECT id, series_code FROM trd_series'),
            pool.query('SELECT id, series_id, subseries_code FROM trd_subseries'),
            pool.query('SELECT id, series_id, subseries_id, typology_name FROM trd_typologies ORDER BY id ASC'),
            pool.query('SELECT id, subserie FROM expedientes WHERE id = ANY($1::int[])', [expIds]),
            pool.query('SELECT expediente_id, typology_name FROM documents WHERE expediente_id = ANY($1::int[]) AND typology_name IS NOT NULL', [expIds])
        ]);

        const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
        const subRows = subRes.rows || [];
        const serRows = serRes.rows || [];
        const typRows = typRes.rows || [];

        const firstTypBySubId = new Map();
        const firstTypBySerId = new Map();
        for (const t of typRows) {
            if (!t.typology_name) continue;
            if (t.subseries_id && !firstTypBySubId.has(t.subseries_id)) {
                firstTypBySubId.set(t.subseries_id, t.typology_name);
            } else if (!t.subseries_id && t.series_id && !firstTypBySerId.has(t.series_id)) {
                firstTypBySerId.set(t.series_id, t.typology_name);
            }
        }

        const uploadedByExp = new Map();
        for (const d of (docsRes.rows || [])) {
            if (!uploadedByExp.has(d.expediente_id)) uploadedByExp.set(d.expediente_id, new Set());
            uploadedByExp.get(d.expediente_id).add(norm(d.typology_name));
        }

        const missingByExpId = {};
        for (const e of (expRes.rows || [])) {
            const eSub = String(e.subserie || '').trim();
            if (!eSub) continue;
            const sb = subRows.find(x => x.subseries_code === eSub || eSub.toUpperCase().endsWith('-' + String(x.subseries_code || '').toUpperCase()));
            const sr = sb ? serRows.find(s => s.id === sb.series_id) : serRows.find(s => s.series_code === eSub);
            const firstTyp = (sb && firstTypBySubId.get(sb.id)) || (sr && firstTypBySerId.get(sr.id)) || null;
            if (!firstTyp) continue;
            const haveSet = uploadedByExp.get(e.id);
            if (!haveSet || !haveSet.has(norm(firstTyp))) {
                missingByExpId[e.id] = firstTyp;
            }
        }

        return res.json({ success: true, missingByExpId });
    } catch (err) {
        return res.json({ success: true, missingByExpId: {}, warning: err.message });
    }
});

// ══════════════════════════════════════════════════════════════════════════════
// CENTRO ÁGIL DE PERMISOS Y ASIGNACIÓN RÁPIDA DE EXPEDIENTES CREADOS
// ══════════════════════════════════════════════════════════════════════════════

// 1. Catálogo consolidado (Usuarios + Series/Subseries TRD con conteo + Fichas/Grupos)
router.get('/permisos-agiles/catalogo', requireAuth, requireAdmin, async (_req, res) => {
    try {
        const [usersRes, trdRes, fichasRes] = await Promise.all([
            pool.query(`
                SELECT
                    u.id,
                    u.full_name,
                    u.document_no,
                    u.email,
                    u.area,
                    u.position,
                    u.contract_number,
                    u.role,
                    u.supervisor_id,
                    sup.full_name AS supervisor_name,
                    (SELECT COUNT(DISTINCT ea.expediente_id)::int FROM expediente_assignments ea WHERE ea.user_id = u.id) AS assigned_count,
                    (SELECT COUNT(*)::int FROM user_trd_permissions p WHERE p.user_id = u.id AND p.can_view = 1) AS trd_perms_count
                FROM users u
                LEFT JOIN users sup ON sup.id = u.supervisor_id
                WHERE u.is_active = 1 AND u.role != 'superadmin'
                ORDER BY u.full_name ASC
            `),
            pool.query(`
                WITH exp_by_sub AS (
                    SELECT
                        TRIM(e.subserie) AS sub_key,
                        COUNT(*)::int AS total_exps,
                        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id))::int AS exps_con_docs
                    FROM expedientes e
                    WHERE e.subserie IS NOT NULL AND TRIM(e.subserie) <> ''
                    GROUP BY TRIM(e.subserie)
                )
                SELECT
                    'series' AS type,
                    s.id,
                    s.series_code AS code,
                    s.series_name AS name,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), 'General') AS dependencia,
                    COALESCE(ebs.total_exps, 0)::int AS total_expedientes,
                    COALESCE(ebs.exps_con_docs, 0)::int AS expedientes_con_docs
                FROM trd_series s
                LEFT JOIN organization_structure org ON org.id = s.dependency_id
                LEFT JOIN exp_by_sub ebs ON ebs.sub_key = s.series_code
                WHERE NOT EXISTS (SELECT 1 FROM trd_subseries sub WHERE sub.series_id = s.id)
                UNION ALL
                SELECT
                    'subseries' AS type,
                    sub.id,
                    sub.subseries_code AS code,
                    sub.subseries_name AS name,
                    COALESCE(NULLIF(TRIM(org.subsection_name), ''), NULLIF(TRIM(org.section_name), ''), 'General') AS dependencia,
                    COALESCE(ebs.total_exps, 0)::int AS total_expedientes,
                    COALESCE(ebs.exps_con_docs, 0)::int AS expedientes_con_docs
                FROM trd_subseries sub
                JOIN trd_series s ON s.id = sub.series_id
                LEFT JOIN organization_structure org ON org.id = s.dependency_id
                LEFT JOIN exp_by_sub ebs ON ebs.sub_key = sub.subseries_code
                ORDER BY total_expedientes DESC, code ASC
            `),
            pool.query(`
                SELECT
                    COALESCE(NULLIF(TRIM((e.metadata_values::jsonb)->>'valor4'), ''), '') AS ficha_codigo,
                    MAX(COALESCE(NULLIF(TRIM((e.metadata_values::jsonb)->>'valor3'), ''), '')) AS programa,
                    MAX(COALESCE(NULLIF(TRIM((e.metadata_values::jsonb)->>'valor1'), ''), '')) AS nivel,
                    e.subserie,
                    COUNT(*)::int AS total_expedientes,
                    COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id))::int AS expedientes_con_docs,
                    COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM expediente_assignments ea WHERE ea.expediente_id = e.id))::int AS expedientes_asignados
                FROM expedientes e
                WHERE (e.subserie = '68.9224.4-37' OR e.subserie LIKE '%9224.4-37%')
                  AND COALESCE(NULLIF(TRIM((e.metadata_values::jsonb)->>'valor4'), ''), '') <> ''
                GROUP BY 1, e.subserie
                ORDER BY total_expedientes DESC, ficha_codigo ASC
            `)
        ]);

        res.json({
            success: true,
            users: usersRes.rows || [],
            trd_catalog: trdRes.rows || [],
            fichas: fichasRes.rows || []
        });
    } catch (err) {
        console.error('[PERMISOS-AGILES] catalogo error:', err);
        res.status(500).json({ error: err.message });
    }
});

// 2. Buscador rápido de expedientes creados (incluye tanto sin asignar como ya asignados)
router.get('/permisos-agiles/buscar-expedientes', requireAuth, requireAdmin, async (req, res) => {
    try {
        const q = String(req.query.q || '').trim();
        const subserie = String(req.query.subserie || '').trim();
        const docFilter = String(req.query.doc_filter || 'todos').trim();
        const assignFilter = String(req.query.assign_filter || 'todos').trim();
        const limit = Math.min(300, Math.max(20, parseInt(req.query.limit || '120', 10) || 120));

        const conds = [];
        const params = [];

        if (q) {
            params.push(`%${q}%`);
            const p = `$${params.length}`;
            conds.push(`(
                COALESCE(e.expediente_code, '') ILIKE ${p}
                OR COALESCE(e.title, '') ILIKE ${p}
                OR COALESCE(e.subserie, '') ILIKE ${p}
                OR COALESCE(e.metadata_values::text, '') ILIKE ${p}
            )`);
        }
        if (subserie && subserie !== 'todas') {
            params.push(subserie);
            conds.push(`e.subserie = $${params.length}`);
        }
        if (docFilter === 'con_docs') {
            conds.push(`EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id)`);
        } else if (docFilter === 'sin_docs') {
            conds.push(`NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id)`);
        }
        if (assignFilter === 'sin_asignar') {
            conds.push(`NOT EXISTS (SELECT 1 FROM expediente_assignments ea WHERE ea.expediente_id = e.id)`);
        } else if (assignFilter === 'asignados') {
            conds.push(`EXISTS (SELECT 1 FROM expediente_assignments ea WHERE ea.expediente_id = e.id)`);
        }

        const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(limit);

        const rowsRes = await pool.query(`
            SELECT
                e.id,
                e.expediente_code,
                e.subserie,
                e.title,
                e.opening_date,
                e.metadata_values,
                COALESCE(sub.subseries_name, ser.series_name, e.subserie) AS trd_name,
                (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS doc_count,
                (SELECT COALESCE(string_agg(u.full_name, ', ' ORDER BY u.full_name), '')
                 FROM expediente_assignments ea
                 JOIN users u ON u.id = ea.user_id
                 WHERE ea.expediente_id = e.id) AS responsables
            FROM expedientes e
            LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
            LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
            ${whereSql}
            ORDER BY e.id DESC
            LIMIT $${params.length}
        `, params);

        res.json({ success: true, data: rowsRes.rows || [] });
    } catch (err) {
        console.error('[PERMISOS-AGILES] buscar-expedientes error:', err);
        res.status(500).json({ error: err.message });
    }
});

// 3. Cruce masivo al pegar columna desde Excel / listado (Cédulas, Fichas, Códigos 2026EX... o IDs)
router.post('/permisos-agiles/cruzar-lista', requireAuth, requireAdmin, async (req, res) => {
    try {
        const rawText = String(req.body?.raw_text || '');
        const tokens = [...new Set(
            rawText
                .split(/[\r\n,;\t|]+/)
                .map(t => t.trim())
                .filter(t => t.length >= 3)
        )].slice(0, 1500);

        if (tokens.length === 0) {
            return res.json({ success: true, matched: [], unmatched: [] });
        }

        const expRes = await pool.query(`
            SELECT
                e.id,
                e.expediente_code,
                e.subserie,
                e.title,
                e.metadata_values,
                (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS doc_count,
                (SELECT COALESCE(string_agg(u.full_name, ', '), '')
                 FROM expediente_assignments ea JOIN users u ON u.id = ea.user_id
                 WHERE ea.expediente_id = e.id) AS responsables
            FROM expedientes e
        `);

        const byCode = new Map();
        const byDoc = new Map();
        const byFicha = new Map();
        const byId = new Map();

        for (const r of expRes.rows) {
            byId.set(String(r.id), r);
            if (r.expediente_code) {
                byCode.set(String(r.expediente_code).trim().toUpperCase(), r);
            }
            let mv = {};
            try { mv = typeof r.metadata_values === 'string' ? JSON.parse(r.metadata_values) : (r.metadata_values || {}); } catch (_) {}
            const docCandidates = [mv.valor6, mv.valor5, mv.documento, mv.numero_documento].map(v => String(v || '').trim()).filter(Boolean);
            for (const dc of docCandidates) {
                if (!byDoc.has(dc)) byDoc.set(dc, []);
                byDoc.get(dc).push(r);
            }
            const fichaVal = String(mv.valor4 || '').trim();
            if (fichaVal) {
                if (!byFicha.has(fichaVal)) byFicha.set(fichaVal, []);
                byFicha.get(fichaVal).push(r);
            }
        }

        const matchedMap = new Map();
        const unmatched = [];

        for (const tok of tokens) {
            const up = tok.toUpperCase();
            const cleanDigits = tok.replace(/^(CC|TI|CE|PPT|PEP)\s*/i, '').replace(/\./g, '').trim();
            let hit = false;

            if (byCode.has(up)) {
                const e = byCode.get(up);
                matchedMap.set(e.id, e);
                hit = true;
            }
            if (!hit && byDoc.has(cleanDigits)) {
                byDoc.get(cleanDigits).forEach(e => matchedMap.set(e.id, e));
                hit = true;
            }
            if (!hit && byFicha.has(cleanDigits)) {
                byFicha.get(cleanDigits).forEach(e => matchedMap.set(e.id, e));
                hit = true;
            }
            if (!hit && /^\d+$/.test(tok) && byId.has(tok)) {
                const e = byId.get(tok);
                matchedMap.set(e.id, e);
                hit = true;
            }
            if (!hit) {
                unmatched.push(tok);
            }
        }

        res.json({
            success: true,
            total_tokens: tokens.length,
            matched_count: matchedMap.size,
            matched: Array.from(matchedMap.values()),
            unmatched
        });
    } catch (err) {
        console.error('[PERMISOS-AGILES] cruzar-lista error:', err);
        res.status(500).json({ error: err.message });
    }
});

// 4. Resumen en vivo de permisos TRD y expedientes asignados a un usuario
router.get('/permisos-agiles/usuario/:userId', requireAuth, requireAdmin, async (req, res) => {
    try {
        const uid = Number(req.params.userId);
        if (!uid) return res.status(400).json({ error: 'ID de usuario inválido.' });

        const [trdPermsRes, groupsRes, sampleExpsRes, fuidSummaryRes] = await Promise.all([
            pool.query(`
                SELECT
                    p.id,
                    p.series_id,
                    p.subseries_id,
                    p.can_view,
                    p.can_upload,
                    COALESCE(sub.subseries_code, ser.series_code) AS code,
                    COALESCE(sub.subseries_name, ser.series_name) AS name,
                    CASE WHEN p.subseries_id IS NOT NULL THEN 'subseries' ELSE 'series' END AS type
                FROM user_trd_permissions p
                LEFT JOIN trd_subseries sub ON sub.id = p.subseries_id
                LEFT JOIN trd_series ser ON ser.id = p.series_id
                WHERE p.user_id = $1
                ORDER BY code ASC
            `, [uid]),
            pool.query(`
                SELECT
                    e.subserie,
                    COALESCE(NULLIF(TRIM((e.metadata_values::jsonb)->>'valor4'), ''), '') AS ficha_codigo,
                    MAX(COALESCE(NULLIF(TRIM((e.metadata_values::jsonb)->>'valor3'), ''), sub.subseries_name, ser.series_name, e.subserie)) AS label,
                    COUNT(DISTINCT e.id)::int AS count_expedientes
                FROM expediente_assignments ea
                JOIN expedientes e ON e.id = ea.expediente_id
                LEFT JOIN trd_subseries sub ON (e.subserie = sub.subseries_code OR e.subserie LIKE '%-' || sub.subseries_code)
                LEFT JOIN trd_series ser ON (sub.series_id = ser.id OR e.subserie = ser.series_code OR REPLACE(e.subserie, '68.681040-', '68.681080-') = ser.series_code)
                WHERE ea.user_id = $1
                GROUP BY e.subserie, 2
                ORDER BY count_expedientes DESC, e.subserie ASC
            `, [uid]),
            pool.query(`
                SELECT
                    ea.id AS assignment_id,
                    e.id AS expediente_id,
                    e.expediente_code,
                    e.subserie,
                    COALESCE(NULLIF(TRIM(e.title), ''), (e.metadata_values::jsonb)->>'valor7', (e.metadata_values::jsonb)->>'valor1', e.subserie) AS title,
                    (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id AND d.user_id = $1) AS own_docs,
                    (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS total_docs
                FROM expediente_assignments ea
                JOIN expedientes e ON e.id = ea.expediente_id
                WHERE ea.user_id = $1
                ORDER BY ea.assigned_at DESC, e.id DESC
                LIMIT 150
            `, [uid]),
            pool.query(`
                SELECT
                    COUNT(DISTINCT ea.expediente_id)::int AS total_expedientes,
                    COALESCE(SUM(ds.doc_cnt), 0)::int AS total_docs,
                    COALESCE(SUM(ds.folio_cnt), 0)::int AS total_folios
                FROM expediente_assignments ea
                LEFT JOIN (
                    SELECT expediente_id, COUNT(*)::int AS doc_cnt, COALESCE(SUM(COALESCE(page_count, 1)), 0)::int AS folio_cnt
                    FROM documents
                    GROUP BY expediente_id
                ) ds ON ds.expediente_id = ea.expediente_id
                WHERE ea.user_id = $1
            `, [uid])
        ]);

        const fuidRow = fuidSummaryRes.rows?.[0] || { total_expedientes: 0, total_docs: 0, total_folios: 0 };

        res.json({
            success: true,
            trd_permissions: trdPermsRes.rows || [],
            grouped_assignments: groupsRes.rows || [],
            recent_assignments: sampleExpsRes.rows || [],
            fuid_summary: {
                total_expedientes: Number(fuidRow.total_expedientes || 0),
                total_docs: Number(fuidRow.total_docs || 0),
                total_folios: Number(fuidRow.total_folios || 0),
                ready_for_fuid: Number(fuidRow.total_docs || 0) > 0
            }
        });
    } catch (err) {
        console.error('[PERMISOS-AGILES] usuario error:', err);
        res.status(500).json({ error: err.message });
    }
});

// 5. Aplicar permisos y asignaciones en 1 clic a 1 o múltiples usuarios
router.post('/permisos-agiles/aplicar', requireAuth, requireAdmin, async (req, res) => {
    const {
        user_ids = [],
        trd_items = [],
        ficha_codes = [],
        expediente_ids = [],
        assign_open_for_subseries = true,
        replace_previous_assignees = false,
        observaciones = ''
    } = req.body || {};

    const cleanUsers = [...new Set((Array.isArray(user_ids) ? user_ids : [user_ids]).map(Number).filter(Boolean))];
    if (cleanUsers.length === 0) {
        return res.status(400).json({ error: 'Seleccione al menos un usuario.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        let trdGrantedCount = 0;
        const targetExpIdsSet = new Set(
            (Array.isArray(expediente_ids) ? expediente_ids : []).map(Number).filter(Boolean)
        );

        // Verificar cuáles usuarios son de rol restringido 'instructor_fuid' (no pueden tener can_upload = 1)
        const roleCheckRes = await client.query(
            'SELECT id, role FROM users WHERE id = ANY($1::int[])',
            [cleanUsers]
        );
        const fuidOnlyUserIds = new Set(
            (roleCheckRes.rows || []).filter(r => r.role === 'instructor_fuid').map(r => Number(r.id))
        );

        // A. Procesar Series / Subseries TRD seleccionadas
        for (const item of (Array.isArray(trd_items) ? trd_items : [])) {
            const isSub = item.type === 'subseries';
            const seriesId = isSub ? null : Number(item.id);
            const subseriesId = isSub ? Number(item.id) : null;
            if (!seriesId && !subseriesId) continue;

            for (const uid of cleanUsers) {
                const canUploadVal = fuidOnlyUserIds.has(uid) ? 0 : 1;
                const exPerm = await client.query(
                    `SELECT id FROM user_trd_permissions
                     WHERE user_id = $1
                       AND series_id IS NOT DISTINCT FROM $2
                       AND subseries_id IS NOT DISTINCT FROM $3
                     LIMIT 1`,
                    [uid, seriesId, subseriesId]
                );
                if (exPerm.rowCount > 0) {
                    await client.query(
                        `UPDATE user_trd_permissions SET can_view = 1, can_upload = $2 WHERE id = $1`,
                        [exPerm.rows[0].id, canUploadVal]
                    );
                } else {
                    await client.query(
                        `INSERT INTO user_trd_permissions (user_id, series_id, subseries_id, can_view, can_upload)
                         VALUES ($1, $2, $3, 1, $4)`,
                        [uid, seriesId, subseriesId, canUploadVal]
                    );
                }
                trdGrantedCount++;
            }

            // Si es una subserie/serie con pocos expedientes maestros (ej. Planes de Acción 53.07 -> id 566, <= 50 expedientes), asignarlos automáticamente si se solicitó
            if (assign_open_for_subseries && item.code) {
                const subExps = await client.query(
                    `SELECT id FROM expedientes WHERE subserie = $1 LIMIT 51`,
                    [String(item.code).trim()]
                );
                if (subExps.rowCount > 0 && subExps.rowCount <= 50) {
                    subExps.rows.forEach(r => targetExpIdsSet.add(Number(r.id)));
                }
            }
        }

        // B. Resolver Fichas completas seleccionadas
        const cleanFichas = [...new Set((Array.isArray(ficha_codes) ? ficha_codes : []).map(f => String(f || '').trim()).filter(Boolean))];
        if (cleanFichas.length > 0) {
            const fichaExps = await client.query(`
                SELECT id
                FROM expedientes
                WHERE COALESCE(NULLIF(TRIM((metadata_values::jsonb)->>'valor4'), ''), '') = ANY($1::text[])
            `, [cleanFichas]);
            fichaExps.rows.forEach(r => targetExpIdsSet.add(Number(r.id)));
        }

        const finalExpIds = Array.from(targetExpIdsSet);
        let assignmentsApplied = 0;

        // C. Reemplazar asignatarios anteriores si el administrador eligió "Reasignar exclusivamente"
        if (replace_previous_assignees && finalExpIds.length > 0) {
            await client.query(
                `DELETE FROM expediente_assignments
                 WHERE expediente_id = ANY($1::int[])
                   AND NOT (user_id = ANY($2::int[]))`,
                [finalExpIds, cleanUsers]
            );
        }

        // D. Insertar asignaciones de expedientes y permisos TRD asociados
        if (finalExpIds.length > 0) {
            for (const uid of cleanUsers) {
                const insRes = await client.query(`
                    INSERT INTO expediente_assignments (expediente_id, user_id, assigned_by, estado, observaciones)
                    SELECT unnest($1::int[]), $2, $3, 'En Proceso', $4
                    ON CONFLICT (expediente_id, user_id) DO UPDATE
                        SET assigned_by = EXCLUDED.assigned_by,
                            observaciones = COALESCE(NULLIF(EXCLUDED.observaciones, ''), expediente_assignments.observaciones),
                            assigned_at = CURRENT_TIMESTAMP
                `, [finalExpIds, uid, req.user.id, observaciones || 'Asignación ágil de expedientes']);
                assignmentsApplied += insRes.rowCount || finalExpIds.length;
                await ensureUserTrdPermsOnAssign(client, uid, finalExpIds);
            }
        }

        // E. Garantizar módulos operativos habilitados para todos los usuarios seleccionados
        const baseModulesToEnable = [
            'dashboard', 'expedientes', 'documents', 'clasificacion-masiva',
            'query', 'historias-academicas', 'trd_query', 'formatos', 'seguimiento'
        ];
        for (const uid of cleanUsers) {
            if (fuidOnlyUserIds.has(uid)) continue;
            for (const modId of baseModulesToEnable) {
                await client.query(`
                    INSERT INTO user_module_permissions (user_id, module_id, can_view, assigned_by, updated_at)
                    VALUES ($1, $2, 1, $3, CURRENT_TIMESTAMP)
                    ON CONFLICT (user_id, module_id)
                    DO UPDATE SET can_view = 1, updated_at = CURRENT_TIMESTAMP
                `, [uid, modId, req.user.id]);
            }
        }

        await client.query('COMMIT');
        res.json({
            success: true,
            users_count: cleanUsers.length,
            trd_granted: trdGrantedCount,
            expedientes_assigned_per_user: finalExpIds.length,
            total_assignments_applied: assignmentsApplied,
            message: `✅ Permisos aplicados exitosamente a ${cleanUsers.length} usuario(s): ${trd_items.length} serie(s)/subserie(s) TRD y ${finalExpIds.length} expediente(s) habilitados.`
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('[PERMISOS-AGILES] aplicar error:', err);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// 6. Revocar en 1 clic: permiso TRD, expediente individual, ficha completa o subserie completa de un usuario
router.post('/permisos-agiles/revocar', requireAuth, requireAdmin, async (req, res) => {
    const { user_id, trd_permission_id, expediente_id, ficha_codigo, subserie } = req.body || {};
    const uid = Number(user_id);
    if (!uid) return res.status(400).json({ error: 'user_id requerido.' });

    try {
        let removed = 0;
        if (trd_permission_id) {
            const r = await pool.query(`DELETE FROM user_trd_permissions WHERE id = $1 AND user_id = $2`, [Number(trd_permission_id), uid]);
            removed += r.rowCount || 0;
        }
        if (expediente_id) {
            const r = await pool.query(`DELETE FROM expediente_assignments WHERE user_id = $1 AND expediente_id = $2`, [uid, Number(expediente_id)]);
            removed += r.rowCount || 0;
        }
        if (ficha_codigo) {
            const r = await pool.query(`
                DELETE FROM expediente_assignments ea
                USING expedientes e
                WHERE ea.expediente_id = e.id
                  AND ea.user_id = $1
                  AND COALESCE(NULLIF(TRIM((e.metadata_values::jsonb)->>'valor4'), ''), '') = $2
            `, [uid, String(ficha_codigo).trim()]);
            removed += r.rowCount || 0;
        } else if (subserie) {
            const r = await pool.query(`
                DELETE FROM expediente_assignments ea
                USING expedientes e
                WHERE ea.expediente_id = e.id
                  AND ea.user_id = $1
                  AND e.subserie = $2
            `, [uid, String(subserie).trim()]);
            removed += r.rowCount || 0;
        }

        res.json({ success: true, removed, message: `Se retiraron ${removed} registro(s) de acceso.` });
    } catch (err) {
        console.error('[PERMISOS-AGILES] revocar error:', err);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;


