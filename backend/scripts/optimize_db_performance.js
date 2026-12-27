'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { Pool } = require('pg');

const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'admin123',
    database: process.env.DB_NAME || 'sena_db',
});

const INDEX_STATEMENTS = [
    // documents
    `CREATE INDEX IF NOT EXISTS idx_documents_exp_status ON documents (expediente_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_status_created ON documents (status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_exp_orden ON documents (expediente_id, onbase_orden, id)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_trd_subseries ON documents (trd_subseries_id)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_trd_series ON documents (trd_series_id)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_org_id ON documents (organization_id)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_sp_target_synced ON documents (sharepoint_target_id, sharepoint_synced_at)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_filename_trgm ON documents USING gin (filename gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS idx_documents_typology_trgm ON documents USING gin (typology_name gin_trgm_ops)`,

    // trd_typologies
    `CREATE INDEX IF NOT EXISTS idx_trd_typ_subseries ON trd_typologies (subseries_id)`,
    `CREATE INDEX IF NOT EXISTS idx_trd_typ_series ON trd_typologies (series_id)`,
    `CREATE INDEX IF NOT EXISTS idx_trd_typ_name_lower ON trd_typologies (LOWER(TRIM(typology_name)))`,

    // trd_subseries
    `CREATE INDEX IF NOT EXISTS idx_trd_sub_series_id ON trd_subseries (series_id)`,
    `CREATE INDEX IF NOT EXISTS idx_trd_sub_code ON trd_subseries (subseries_code)`,

    // trd_series
    `CREATE INDEX IF NOT EXISTS idx_trd_ser_dep_id ON trd_series (dependency_id)`,
    `CREATE INDEX IF NOT EXISTS idx_trd_ser_code ON trd_series (series_code)`,

    // expedientes
    `CREATE INDEX IF NOT EXISTS idx_exp_box_id ON expedientes (box_id)`,
    `CREATE INDEX IF NOT EXISTS idx_exp_reg_cen_dep ON expedientes (regional, centro, dependencia)`,
    `CREATE INDEX IF NOT EXISTS idx_exp_title_trgm ON expedientes USING gin (title gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS idx_exp_code_trgm ON expedientes USING gin (expediente_code gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS idx_exp_meta_trgm ON expedientes USING gin (metadata_values gin_trgm_ops)`,

    // sharepoint_transfer_logs
    `CREATE INDEX IF NOT EXISTS idx_sp_logs_doc_id ON sharepoint_transfer_logs (document_id)`,
    `CREATE INDEX IF NOT EXISTS idx_sp_logs_status_date ON sharepoint_transfer_logs (status, transferred_at DESC)`,

    // deserciones_casos
    `CREATE INDEX IF NOT EXISTS idx_deserciones_ficha ON deserciones_casos (ficha)`,
    `CREATE INDEX IF NOT EXISTS idx_deserciones_lote ON deserciones_casos (lote_id)`,
    `CREATE INDEX IF NOT EXISTS idx_deserciones_doc_num ON deserciones_casos (aprendiz_doc_numero)`,
    `CREATE INDEX IF NOT EXISTS idx_deserciones_created ON deserciones_casos (created_at DESC)`,

    // expediente_assignments
    `CREATE INDEX IF NOT EXISTS idx_exp_assign_paquete ON expediente_assignments (paquete_id)`,
    `CREATE INDEX IF NOT EXISTS idx_exp_assign_estado ON expediente_assignments (estado)`,
];

const VACUUM_TABLES = [
    'documents',
    'expedientes',
    'trd_typologies',
    'trd_subseries',
    'trd_series',
    'expediente_assignments',
    'sharepoint_transfer_logs',
    'deserciones_casos',
    'audit_logs',
    'users',
    'user_trd_permissions',
];

async function tableExists(client, tableName) {
    const r = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
        [tableName]
    );
    return r.rowCount > 0;
}

async function main() {
    const client = await pool.connect();
    try {
        console.log(`[OPT-DB] Conectado a ${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || '5432'}/${process.env.DB_NAME || 'sena_db'}`);

        // 1. pg_trgm
        await client.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
        console.log('[OPT-DB] Extensión pg_trgm verificada/habilitada.');

        // 2. Índices faltantes
        let createdCount = 0;
        for (const sql of INDEX_STATEMENTS) {
            const match = sql.match(/ON\s+([a-z_]+)\s/i);
            const tbl = match ? match[1] : null;
            if (tbl && !(await tableExists(client, tbl))) {
                console.log(`[OPT-DB] SKIP (tabla no existe): ${tbl}`);
                continue;
            }
            const t0 = Date.now();
            await client.query(sql);
            createdCount++;
            const nameMatch = sql.match(/EXISTS\s+([a-z0-9_]+)/i);
            console.log(`[OPT-DB] IDX OK (${Date.now() - t0} ms): ${nameMatch ? nameMatch[1] : sql.slice(0, 50)}`);
        }

        if (await tableExists(client, 'user_trd_permissions')) {
            const t0 = Date.now();
            await client.query(`CREATE INDEX IF NOT EXISTS idx_utp_user_view ON user_trd_permissions (user_id, can_view)`);
            createdCount++;
            console.log(`[OPT-DB] IDX OK (${Date.now() - t0} ms): idx_utp_user_view`);
        }

        // 3. Eliminar índices duplicados redundantes
        await client.query(`DROP INDEX IF EXISTS idx_exp_assign_exp_user`);
        await client.query(`DROP INDEX IF EXISTS idx_audit_logs_created_at`);
        console.log('[OPT-DB] Índices duplicados eliminados (idx_exp_assign_exp_user, idx_audit_logs_created_at).');

        // 4. Tuning de memoria en vivo
        await client.query(`ALTER SYSTEM SET work_mem = '32MB'`);
        await client.query(`ALTER SYSTEM SET maintenance_work_mem = '256MB'`);
        await client.query(`ALTER SYSTEM SET effective_cache_size = '4GB'`);
        await client.query(`ALTER SYSTEM SET random_page_cost = '1.1'`);
        await client.query(`ALTER SYSTEM SET shared_buffers = '1536MB'`);
        await client.query(`SELECT pg_reload_conf()`);
        console.log('[OPT-DB] ALTER SYSTEM aplicado y pg_reload_conf() ejecutado.');

        const settings = await client.query(`
            SELECT name, setting, unit, pending_restart
            FROM pg_settings
            WHERE name IN ('work_mem', 'maintenance_work_mem', 'effective_cache_size', 'random_page_cost', 'shared_buffers')
            ORDER BY name
        `);
        console.log('[OPT-DB] Configuración actual:', JSON.stringify(settings.rows, null, 2));

        // 5. VACUUM ANALYZE
        for (const tbl of VACUUM_TABLES) {
            if (!(await tableExists(client, tbl))) continue;
            const t0 = Date.now();
            await client.query(`VACUUM ANALYZE ${tbl}`);
            console.log(`[OPT-DB] VACUUM ANALYZE ${tbl} OK (${Date.now() - t0} ms)`);
        }

        console.log(`[OPT-DB] COMPLETADO. Índices procesados: ${createdCount}`);
    } finally {
        client.release();
        await pool.end();
    }
}

main().catch((err) => {
    console.error('[OPT-DB] ERROR:', err);
    process.exit(1);
});
