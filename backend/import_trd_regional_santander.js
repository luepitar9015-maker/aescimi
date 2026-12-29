/**
 * Importa las TRD de la Regional Santander (código regional 68) a partir de los
 * JSON generados desde los PDF oficiales (carpeta data/trd_regional_santander).
 *
 * En los PDF el código de la regional aparece como "00" (p.ej. 00.1010); aquí se
 * reemplaza por 68, siguiendo la misma convención de códigos que ya usa el sistema:
 *   Serie:    68.<dep>-<serie>            ej. 68.1010-22
 *   Subserie: 68.<dep>-<serie>.<subserie> ej. 68.1010-22.01
 *
 * Es idempotente: crea dependencias, series, subseries y tipologías solo si no existen.
 * Uso:  node import_trd_regional_santander.js            (aplica cambios)
 *       node import_trd_regional_santander.js --dry-run  (solo muestra el resumen)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('./database');

const DRY = process.argv.includes('--dry-run');
const DATA_DIR = path.join(__dirname, 'data', 'trd_regional_santander');
const IS_REMOTE = !['localhost', '127.0.0.1'].includes((process.env.DB_HOST || 'localhost').toLowerCase());
const STORAGE_PATH = IS_REMOTE ? '' : (process.env.LOCAL_STORAGE_PATH || '');
const REGIONAL_CODE = '68';
const REGIONAL_NAME = 'REGIONAL SANTANDER';
const CENTER_CODE = '1010';
const CENTER_NAME = 'DIRECCION REGIONAL SANTANDER';

// Dependencias (según encabezados de cada PDF: sección / subsección)
const DEPENDENCIES = [
    // Va primero para que quede con id=9 (ver ensureDependency)
    { file: '00.1080 Grupo de Promoción Relaciones.json', section_code: '1010', section_name: 'DESPACHO DIRECCION REGIONAL', subsection_code: '1080', subsection_name: 'GRUPO DE PROMOCION Y RELACIONES CORPORATIVAS' },
    { file: '00.1010_REGIONAL_DIRECCION REGIONAL.json', section_code: '1010', section_name: 'DESPACHO DIRECCION REGIONAL', subsection_code: '', subsection_name: '' },
    { file: '00.1020_Grupo Regional de Gestión del Talento Humano.json', section_code: '1010', section_name: 'DESPACHO DIRECCION REGIONAL', subsection_code: '1020', subsection_name: 'GRUPO REGIONAL DE GESTION DEL TALENTO HUMANO' },
    { file: '00.1023_Servicio Medico Asitencial.json', section_code: '1020', section_name: 'GRUPO REGIONAL DE GESTION DEL TALENTO HUMANO', subsection_code: '1023', subsection_name: 'SERVICIO MEDICO ASISTENCIAL' },
    { file: '00.1040_Grupo de Apoyo Administrativo.json', section_code: '1010', section_name: 'DESPACHO DIRECCION REGIONAL', subsection_code: '1040', subsection_name: 'GRUPO DE APOYO ADMINISTRATIVO MIXTO' },
    { file: '00.1050_Agencia Pública de Empleo Regional.json', section_code: '1010', section_name: 'DESPACHO DIRECCION REGIONAL', subsection_code: '1050', subsection_name: 'OFICINA REGIONAL DE LA AGENCIA PUBLICA DE EMPLEO' },
    { file: '00.1060_Grupo de Formación Integral.json', section_code: '1010', section_name: 'DESPACHO DIRECCION REGIONAL', subsection_code: '1060', subsection_name: 'GRUPO DE FORMACION PROFESIONAL INTEGRAL, EMPLEO Y SISTEMA NACIONAL DE FORMACION PARA EL TRABAJO' },
];

const HIER_SUB = JSON.stringify([
    { id: '1', type: 'dep_conc', label: 'Código Dependencia (Concatenada)' },
    { id: '2', type: 'sub_conc', label: 'Código Subserie (Concatenada)' },
    { id: '3', type: 'meta_1', label: 'Valor 1' },
]);
const HIER_SER = JSON.stringify([
    { id: '1', type: 'dep_conc', label: 'Código Dependencia (Concatenada)' },
    { id: '2', type: 'ser_conc', label: 'Código Serie (Concatenada)' },
    { id: '3', type: 'meta_1', label: 'Valor 1' },
]);

const clean = (s) => String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/^\s*[•·]\s*/, '')
    .replace(/^Proceso Administrativo (de Compensacion|Sancionatorio)\s+/i, '')
    .replace(/\s+/g, ' ').trim().toUpperCase();

const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));
const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => e ? rej(e) : res(r)));
const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this.lastID); }));

const stats = { deps: 0, series: 0, subseries: 0, typologies: 0, skipped: 0 };

async function ensureDependency(d) {
    const row = await get(
        `SELECT id FROM organization_structure WHERE regional_code = ? AND center_code = ? AND section_code = ? AND COALESCE(subsection_code,'') = ?`,
        [REGIONAL_CODE, CENTER_CODE, d.section_code, d.subsection_code]);
    if (row) return row.id;
    // El sistema (ADES / bots AES) asume que la dependencia id=9 es Relaciones Corporativas (681040 / 68.1080).
    if (d.subsection_code === '1080') {
        const rel = await get(`SELECT id FROM organization_structure WHERE section_code = '681040' OR center_code = '681040'
                               OR (id = 9 AND (UPPER(COALESCE(section_name,'')) LIKE '%RELACIONES%' OR UPPER(COALESCE(subsection_name,'')) LIKE '%RELACIONES%'))
                               ORDER BY id LIMIT 1`);
        if (rel) return rel.id;
        const nine = await get(`SELECT id FROM organization_structure WHERE id = 9`);
        if (!nine) {
            stats.deps++;
            if (DRY) return -1;
            await run(`INSERT INTO organization_structure (id, entity_name, regional_code, regional_name, center_code, center_name, section_code, section_name, subsection_code, subsection_name, storage_path)
                       VALUES (9,?,?,?,?,?,?,?,?,?,?)`,
                ['SENA', REGIONAL_CODE, REGIONAL_NAME, CENTER_CODE, CENTER_NAME, d.section_code, d.section_name, d.subsection_code, d.subsection_name, STORAGE_PATH]);
            await get(`SELECT setval(pg_get_serial_sequence('organization_structure','id'), GREATEST((SELECT MAX(id) FROM organization_structure), 9))`);
            return 9;
        }
    }
    stats.deps++;
    if (DRY) return -1;
    return run(`INSERT INTO organization_structure (entity_name, regional_code, regional_name, center_code, center_name, section_code, section_name, subsection_code, subsection_name, storage_path)
                VALUES (?,?,?,?,?,?,?,?,?,?)`,
        ['SENA', REGIONAL_CODE, REGIONAL_NAME, CENTER_CODE, CENTER_NAME, d.section_code, d.section_name, d.subsection_code, d.subsection_name, STORAGE_PATH]);
}

async function ensureSeries(depId, code, name, simple, rawCode) {
    let row = depId > 0 ? await get(`SELECT id FROM trd_series WHERE series_code = ? AND dependency_id = ?`, [code, depId]) : null;
    if (!row && depId > 0 && rawCode) {
        row = await get(`SELECT id FROM trd_series WHERE dependency_id = ? AND series_code LIKE ?`, [depId, `%-${rawCode}`]);
    }
    if (row) return row.id;
    stats.series++;
    if (DRY) return -1;
    return run(`INSERT INTO trd_series (dependency_id, series_code, series_name, folder_hierarchy) VALUES (?,?,?,?)`,
        [depId, code, name, simple ? HIER_SER : null]);
}

async function ensureSubseries(serId, code, name) {
    const row = serId > 0 ? await get(`SELECT id FROM trd_subseries WHERE subseries_code = ? AND series_id = ?`, [code, serId]) : null;
    if (row) return row.id;
    stats.subseries++;
    if (DRY) return -1;
    return run(`INSERT INTO trd_subseries (series_id, subseries_code, subseries_name, folder_hierarchy) VALUES (?,?,?,?)`,
        [serId, code, name, HIER_SUB]);
}

async function ensureTypology(serId, subId, name) {
    if (!name) return;
    const col = subId ? 'subseries_id' : 'series_id';
    const pid = subId || serId;
    if (pid > 0) {
        const rows = await all(`SELECT typology_name FROM trd_typologies WHERE ${col} = ?`, [pid]);
        if (rows.some((r) => clean(r.typology_name) === name)) { stats.skipped++; return; }
    }
    stats.typologies++;
    if (DRY) return;
    await run(`INSERT INTO trd_typologies (series_id, subseries_id, typology_name) VALUES (?,?,?)`,
        [subId ? null : serId, subId || null, name]);
}

(async () => {
    try {
        for (const d of DEPENDENCIES) {
            const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, d.file), 'utf8'));
            const depId = await ensureDependency(d);
            const depCode = d.subsection_code || d.section_code;
            const prefix = `${REGIONAL_CODE}.${depCode}-`;
            for (const s of data.series) {
                const simple = s.subseries.length === 0;
                const serId = await ensureSeries(depId, `${prefix}${s.code}`, clean(s.name), simple, s.code);
                for (const t of new Set(s.typologies.map(clean))) await ensureTypology(serId, null, t);
                for (const sub of s.subseries) {
                    const subId = await ensureSubseries(serId, `${prefix}${sub.code}`, clean(sub.name));
                    for (const t of new Set(sub.typologies.map(clean))) await ensureTypology(serId, subId, t);
                }
            }
            console.log(`✔ ${REGIONAL_CODE}.${depCode} ${d.subsection_name || d.section_name} (id=${depId}) - ${data.series.length} series`);
        }
        console.log(`${DRY ? '[DRY-RUN] ' : ''}Nuevos -> dependencias: ${stats.deps}, series: ${stats.series}, subseries: ${stats.subseries}, tipologías: ${stats.typologies} (ya existentes omitidas: ${stats.skipped})`);
        if (!DRY) {
            const { pool } = require('./database_pg');
            const { ensureRegionalMetadataSchema } = require('./utils/regionalMetadataSchema');
            const metaStats = await ensureRegionalMetadataSchema(pool, { force: true });
            console.log('✔ Esquema de metadatos Regional Santander sincronizado:', metaStats);
        }
    } catch (e) {
        console.error('ERROR:', e);
        process.exitCode = 1;
    }
    process.exit();
})();
