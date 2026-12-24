'use strict';

/**
 * Sincroniza trd_typologies.onbase_name en PostgreSQL para todas las subseries de
 * Contratos de Bienes y Servicios (22.01–22.09 y 22.11–22.13, excluyendo 22.10 Servicios Personales)
 * usando el catálogo exacto AES/OnBase de:
 *   Tipos_Documentales_AES_Contratos_de_Obra_68.9224-22.11.xlsx
 *
 * Idempotente. No modifica backend/.env.
 */

require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const { Pool } = require('pg');
const {
    EXACT_AES_TYPOLOGIES_LIST,
    isBienesYServiciosContractContext,
    lookupBienesYServiciosAesTypology,
} = require('./data/aes_bienes_servicios_map');

const EXACT_AES_SET = new Set(EXACT_AES_TYPOLOGIES_LIST);

const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'sena_db',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'admin123',
});

(async () => {
    const targetHost = process.env.DB_HOST || 'localhost';
    console.log(`[SYNC-AES-BYS] Conectando a ${targetHost}:${process.env.DB_PORT || 5432}/${process.env.DB_NAME || 'sena_db'}...`);

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // 1. Obtener todas las tipologías de subseries 22.* (filtramos en JS excluyendo 22.10)
        const rowsRes = await client.query(`
            SELECT t.id, t.subseries_id, ss.subseries_code, ss.subseries_name,
                   t.typology_name, t.onbase_name
            FROM trd_typologies t
            JOIN trd_subseries ss ON ss.id = t.subseries_id
            WHERE ss.subseries_code ~ '(^|[-.])22\\.[0-9]{2}([^0-9]|$)'
            ORDER BY ss.subseries_code, t.id
        `);

        const bysRows = rowsRes.rows.filter((r) => isBienesYServiciosContractContext(r));
        console.log(`[SYNC-AES-BYS] Tipologías en subseries Bienes y Servicios encontradas: ${bysRows.length}`);

        let clearedResolucion = 0;
        let updated = 0;
        let unchangedExact = 0;
        let unmatchedCatalog = 0;

        for (const r of bysRows) {
            const currentOnbase = r.onbase_name === null || r.onbase_name === undefined ? null : String(r.onbase_name);
            const targetAes = lookupBienesYServiciosAesTypology(r.typology_name);

            if (targetAes) {
                if (currentOnbase === targetAes) {
                    unchangedExact++;
                    continue;
                }
                if (currentOnbase && currentOnbase.trim().toUpperCase() === 'RESOLUCION') {
                    clearedResolucion++;
                }
                await client.query(
                    `UPDATE trd_typologies SET onbase_name = $1 WHERE id = $2`,
                    [targetAes, r.id]
                );
                updated++;
            } else {
                // Limpiar alias genérico erróneo 'RESOLUCION' aunque la tipología no esté en las 81 del Excel
                if (currentOnbase && currentOnbase.trim().toUpperCase() === 'RESOLUCION') {
                    await client.query(
                        `UPDATE trd_typologies SET onbase_name = NULL WHERE id = $1`,
                        [r.id]
                    );
                    clearedResolucion++;
                }
                unmatchedCatalog++;
            }
        }

        // 2. Verificar que en las tipologías con documentos pendientes en Bienes y Servicios
        //    todas queden con onbase_name perteneciente exactamente a las 81 tipologías del Excel.
        const pendingRes = await client.query(`
            SELECT DISTINCT
                   COALESCE(ss.subseries_code, e.subserie) AS subseries_code,
                   ss.subseries_name,
                   d.typology_name,
                   t.onbase_name
            FROM documents d
            JOIN expedientes e ON e.id = d.expediente_id
            LEFT JOIN trd_series s ON s.id = d.trd_series_id
            LEFT JOIN trd_subseries ss ON ss.id = d.trd_subseries_id
            LEFT JOIN trd_typologies t
                   ON t.subseries_id = d.trd_subseries_id
                  AND LOWER(TRIM(t.typology_name)) = LOWER(TRIM(d.typology_name))
            WHERE (s.series_code LIKE '%-22%' OR ss.subseries_code LIKE '%-22.%' OR e.subserie LIKE '%-22.%')
              AND COALESCE(d.status, 'Pendiente') != 'Cargado'
            ORDER BY 1, 3
        `);

        const pendingBys = pendingRes.rows.filter((r) => isBienesYServiciosContractContext(r));
        const pendingMissingInExcel = [];
        for (const p of pendingBys) {
            const resolved = lookupBienesYServiciosAesTypology(p.typology_name) || p.onbase_name;
            if (!resolved || !EXACT_AES_SET.has(resolved)) {
                pendingMissingInExcel.push({
                    subseries_code: p.subseries_code,
                    typology_name: p.typology_name,
                    db_onbase_name: p.onbase_name,
                    resolved,
                });
            }
        }

        // 3. Contar si queda algún 'RESOLUCION' residual en serie 22.*
        const badResCount = await client.query(`
            SELECT COUNT(*)::int AS cnt
            FROM trd_typologies t
            JOIN trd_subseries ss ON ss.id = t.subseries_id
            WHERE ss.subseries_code ~ '(^|[-.])22\\.[0-9]{2}([^0-9]|$)'
              AND UPPER(TRIM(COALESCE(t.onbase_name, ''))) = 'RESOLUCION'
        `);

        await client.query('COMMIT');

        console.log(`[SYNC-AES-BYS] Alias "RESOLUCION" corregidos/limpiados: ${clearedResolucion}`);
        console.log(`[SYNC-AES-BYS] Tipologías actualizadas en trd_typologies: ${updated}`);
        console.log(`[SYNC-AES-BYS] Tipologías ya exactas sin cambios: ${unchangedExact}`);
        console.log(`[SYNC-AES-BYS] Tipologías del catálogo general fuera del mapa (sin pendientes): ${unmatchedCatalog}`);
        console.log(`[SYNC-AES-BYS] Filas residuales con onbase_name='RESOLUCION' en 22.*: ${badResCount.rows[0].cnt}`);
        console.log(`[SYNC-AES-BYS] Combinaciones (subserie, tipología) con docs pendientes evaluadas: ${pendingBys.length}`);
        console.log(`[SYNC-AES-BYS] Pendientes NO cubiertas en las 81 exactas del Excel: ${pendingMissingInExcel.length}`);
        if (pendingMissingInExcel.length > 0) {
            console.log(JSON.stringify(pendingMissingInExcel, null, 2));
            process.exitCode = 2;
        }
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('[SYNC-AES-BYS][ERROR]', err);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
})();
