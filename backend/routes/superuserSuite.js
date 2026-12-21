const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn, execSync } = require('child_process');
const multer = require('multer');
const xlsx = require('xlsx');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { pool } = require('../database_pg');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 35 * 1024 * 1024, files: 15 }
});

// Directorio de backups persistente
const BACKUP_DIR = fs.existsSync('/mnt/almacen')
    ? '/mnt/almacen/backups_pg'
    : path.join(__dirname, '..', 'backups_pg');

const ensureBackupDir = () => {
    try {
        if (!fs.existsSync(BACKUP_DIR)) {
            fs.mkdirSync(BACKUP_DIR, { recursive: true });
        }
    } catch (e) {
        console.warn('[SUITE] No se pudo crear BACKUP_DIR:', e.message);
    }
};

// ── Auto-inicialización idempotente de tablas Suite Superadmin ───────────────
let suiteTablesReady = false;
async function ensureSuiteTables() {
    if (suiteTablesReady) return;
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS superadmin_physical_archive (
                id SERIAL PRIMARY KEY,
                zona_estante VARCHAR(120) NOT NULL DEFAULT 'Fondo Acumulado',
                fondo_serie VARCHAR(180) NOT NULL DEFAULT 'Archivo de Gestión por Organizar',
                metros_lineales NUMERIC(10,2) NOT NULL DEFAULT 0,
                cajas INT NOT NULL DEFAULT 0,
                estado VARCHAR(60) NOT NULL DEFAULT 'Por organizar',
                observaciones TEXT DEFAULT '',
                updated_at TIMESTAMP DEFAULT NOW()
            );
        `);

        const cntPhys = await pool.query('SELECT COUNT(*)::int AS c FROM superadmin_physical_archive');
        if ((cntPhys.rows[0]?.c || 0) === 0) {
            await pool.query(`
                INSERT INTO superadmin_physical_archive (zona_estante, fondo_serie, metros_lineales, cajas, estado, observaciones)
                VALUES ('Depósito Archivo Gestión', 'Fondo Acumulado por Organizar y Transferencia al Archivo Central', 217, 0, 'Por organizar', 'Registro base institucional de Subcomité.')
            `);
        }

        await pool.query(`
            CREATE TABLE IF NOT EXISTS superadmin_schedules (
                id SERIAL PRIMARY KEY,
                task_type VARCHAR(60) NOT NULL,
                name VARCHAR(160) NOT NULL,
                hour INT NOT NULL DEFAULT 22,
                minute INT NOT NULL DEFAULT 0,
                enabled BOOLEAN NOT NULL DEFAULT TRUE,
                last_run_at TIMESTAMP,
                last_status TEXT DEFAULT '',
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS superadmin_backups_log (
                id SERIAL PRIMARY KEY,
                filename VARCHAR(255) NOT NULL,
                size_bytes BIGINT NOT NULL DEFAULT 0,
                status VARCHAR(40) NOT NULL DEFAULT 'OK',
                notes TEXT DEFAULT '',
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);

        suiteTablesReady = true;
    } catch (err) {
        console.error('[SUITE] Error inicializando tablas:', err.message);
    }
}

// Garantizar tablas en cada petición si aún no se han creado
router.use(async (req, res, next) => {
    await ensureSuiteTables();
    next();
});

// ── Utilidad: Limpiar texto para PDF StandardFonts (WinAnsi) ─────────────────
function pdfSafe(txt) {
    return String(txt ?? '')
        .normalize('NFC')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
        .trim();
}

// ── Utilidad: Normalizar texto para detección de duplicados (Romano I..XX ↔ Arábigo 1..20) ──
const SUITE_ROMAN_MAP = {
    I: '1', II: '2', III: '3', IV: '4', V: '5',
    VI: '6', VII: '7', VIII: '8', IX: '9', X: '10',
    XI: '11', XII: '12', XIII: '13', XIV: '14', XV: '15',
    XVI: '16', XVII: '17', XVIII: '18', XIX: '19', XX: '20'
};

function normalizeDupKey(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\bGRUPO\s+(XX|XIX|XVIII|XVII|XVI|XV|XIV|XIII|XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)\b/g, (_, rom) => {
            const n = SUITE_ROMAN_MAP[rom];
            return n ? `GRUPO ${n}` : _;
        })
        .replace(/[^A-Z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function invalidateSeguimientoCacheFromSuite() {
    try {
        const seg = require('./seguimiento');
        if (seg && typeof seg.invalidateEstadisticasCache === 'function') {
            seg.invalidateEstadisticasCache();
        }
    } catch (_) {}
}

// ── Utilidad: Uso de disco /mnt/almacen ──────────────────────────────────────
function getDiskUsage(targetPath = '/mnt/almacen') {
    try {
        if (process.platform === 'win32') {
            return { path: targetPath, total_gb: 0, used_gb: 0, avail_gb: 0, used_pct: 0, note: 'Entorno Windows local' };
        }
        const p = fs.existsSync(targetPath) ? targetPath : '/';
        const out = execSync(`df -k "${p}"`).toString().trim().split('\n');
        if (out.length < 2) return null;
        const parts = out[1].trim().split(/\s+/);
        const totalKb = Number(parts[1]) || 0;
        const usedKb = Number(parts[2]) || 0;
        const availKb = Number(parts[3]) || 0;
        const pct = parseInt(String(parts[4] || '0').replace('%', ''), 10) || 0;
        return {
            path: p,
            total_gb: Number((totalKb / 1048576).toFixed(2)),
            used_gb: Number((usedKb / 1048576).toFixed(2)),
            avail_gb: Number((availKb / 1048576).toFixed(2)),
            used_pct: pct
        };
    } catch (e) {
        return { path: targetPath, error: e.message, used_pct: 0 };
    }
}

// ── Utilidad: Ejecutar backup PostgreSQL comprimido (.sql.gz) ────────────────
function findPgDumpBinary() {
    if (process.platform === 'win32') {
        const candidates = [
            'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe',
            'C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe',
            'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe',
            'C:\\Program Files\\PostgreSQL\\15\\bin\\pg_dump.exe',
        ];
        for (const c of candidates) {
            if (fs.existsSync(c)) return c;
        }
    }
    return 'pg_dump';
}

let backupRunning = false;
async function runPostgresBackup(triggerNote = 'Manual Superadmin') {
    if (backupRunning) {
        return { ok: false, error: 'Ya hay un respaldo en ejecución en este momento.' };
    }
    ensureBackupDir();
    backupRunning = true;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `sena_pg_${stamp}.sql.gz`;
    const fullPath = path.join(BACKUP_DIR, filename);

    const dbUser = process.env.DB_USER || 'postgres';
    const dbHost = process.env.DB_HOST || '127.0.0.1';
    const dbPort = process.env.DB_PORT || '5432';
    const dbName = process.env.DB_NAME || 'sena_db';
    const dbPass = process.env.DB_PASSWORD || 'root';
    const bin = findPgDumpBinary();

    return new Promise((resolve) => {
        try {
            const outStream = fs.createWriteStream(fullPath);
            const gzip = zlib.createGzip({ level: 6 });
            const child = spawn(bin, ['-U', dbUser, '-h', dbHost, '-p', String(dbPort), '-d', dbName, '--no-owner'], {
                env: { ...process.env, PGPASSWORD: dbPass }
            });

            let stderrBuf = '';
            child.stderr.on('data', d => { stderrBuf += d.toString(); });
            child.stdout.pipe(gzip).pipe(outStream);

            let finished = false;
            const finalize = async (ok, errorMsg = '') => {
                if (finished) return;
                finished = true;
                backupRunning = false;
                try {
                    if (ok && fs.existsSync(fullPath)) {
                        const stat = fs.statSync(fullPath);
                        if (stat.size < 100) {
                            fs.unlinkSync(fullPath);
                            await pool.query(
                                `INSERT INTO superadmin_backups_log (filename, size_bytes, status, notes) VALUES ($1, 0, 'ERROR', $2)`,
                                [filename, `Archivo vacío. ${stderrBuf.slice(0, 220)}`]
                            );
                            return resolve({ ok: false, error: 'Respaldo vacío: ' + stderrBuf.slice(0, 200) });
                        }
                        await pool.query(
                            `INSERT INTO superadmin_backups_log (filename, size_bytes, status, notes) VALUES ($1, $2, 'OK', $3)`,
                            [filename, stat.size, triggerNote]
                        );
                        // Rotación: conservar últimos 14 respaldos
                        try {
                            const files = fs.readdirSync(BACKUP_DIR)
                                .filter(f => f.startsWith('sena_pg_') && f.endsWith('.sql.gz'))
                                .map(f => ({ f, t: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
                                .sort((a, b) => b.t - a.t);
                            for (const old of files.slice(14)) {
                                fs.unlinkSync(path.join(BACKUP_DIR, old.f));
                            }
                        } catch (_) {}
                        return resolve({ ok: true, filename, size_bytes: stat.size });
                    } else {
                        if (fs.existsSync(fullPath)) {
                            try { fs.unlinkSync(fullPath); } catch (_) {}
                        }
                        await pool.query(
                            `INSERT INTO superadmin_backups_log (filename, size_bytes, status, notes) VALUES ($1, 0, 'ERROR', $2)`,
                            [filename, (errorMsg || stderrBuf).slice(0, 300)]
                        );
                        return resolve({ ok: false, error: errorMsg || stderrBuf || 'Error en pg_dump' });
                    }
                } catch (dbErr) {
                    return resolve({ ok: ok, filename, warning: dbErr.message });
                }
            };

            child.on('error', (err) => finalize(false, err.message));
            outStream.on('close', () => finalize(child.exitCode === 0, child.exitCode !== 0 ? stderrBuf : ''));
            child.on('close', (code) => {
                if (code !== 0) {
                    try { outStream.end(); } catch (_) {}
                    finalize(false, stderrBuf || `pg_dump exited with code ${code}`);
                }
            });
        } catch (e) {
            backupRunning = false;
            resolve({ ok: false, error: e.message });
        }
    });
}

// ── Programador nocturno ligero en memoria (no bloquea Event Loop) ───────────
const lastExecutedKey = new Set();
setInterval(async () => {
    try {
        await ensureSuiteTables();
        const now = new Date();
        const h = now.getHours();
        const m = now.getMinutes();
        const dayKey = now.toISOString().slice(0, 10);

        const res = await pool.query(
            `SELECT * FROM superadmin_schedules WHERE enabled = TRUE AND hour = $1 AND minute = $2`,
            [h, m]
        );
        for (const sch of res.rows) {
            const runKey = `${sch.id}_${dayKey}_${h}_${m}`;
            if (lastExecutedKey.has(runKey)) continue;
            lastExecutedKey.add(runKey);
            if (lastExecutedKey.size > 200) lastExecutedKey.clear();

            if (sch.task_type === 'BACKUP_DB') {
                const result = await runPostgresBackup(`Programado: ${sch.name}`);
                await pool.query(
                    `UPDATE superadmin_schedules SET last_run_at = NOW(), last_status = $1 WHERE id = $2`,
                    [result.ok ? `OK (${(result.size_bytes / 1048576).toFixed(2)} MB)` : `ERROR: ${result.error}`, sch.id]
                );
            } else {
                await pool.query(
                    `UPDATE superadmin_schedules SET last_run_at = NOW(), last_status = $1 WHERE id = $2`,
                    [`Registrado para ejecución (${sch.task_type})`, sch.id]
                );
            }
        }
    } catch (_) {}
}, 60 * 1000);

// ============================================================================
// PILAR 1 · RENDIMIENTO, ÍNDICES SQL Y SALUD DEL DISCO
// ============================================================================
router.get('/performance/status', async (req, res) => {
    try {
        const [idxRes, sizesRes, hitRes, cntRes] = await Promise.all([
            pool.query(`
                SELECT tablename, indexname, indexdef
                FROM pg_indexes
                WHERE schemaname = 'public'
                  AND tablename IN ('expedientes', 'documents', 'expediente_assignments')
                ORDER BY tablename, indexname
            `),
            pool.query(`
                SELECT
                    relname AS table_name,
                    pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
                    pg_total_relation_size(relid)::bigint AS size_bytes
                FROM pg_catalog.pg_statio_user_tables
                WHERE relname IN ('expedientes', 'documents', 'expediente_assignments', 'users', 'audit_logs')
                ORDER BY pg_total_relation_size(relid) DESC
            `),
            pool.query(`
                SELECT
                    COALESCE(ROUND(100.0 * sum(blks_hit) / NULLIF(sum(blks_hit) + sum(blks_read), 0), 2), 100) AS cache_hit_ratio
                FROM pg_stat_database
                WHERE datname = current_database()
            `),
            pool.query(`
                SELECT
                    (SELECT COUNT(*)::int FROM expedientes) AS total_expedientes,
                    (SELECT COUNT(*)::int FROM documents) AS total_documentos,
                    (SELECT COUNT(*)::int FROM users) AS total_usuarios,
                    (SELECT COUNT(*)::int FROM audit_logs) AS total_audit_logs
            `).catch(() => ({ rows: [{ total_expedientes: 0, total_documentos: 0, total_usuarios: 0, total_audit_logs: 0 }] }))
        ]);

        res.json({
            success: true,
            indexes: idxRes.rows,
            table_sizes: sizesRes.rows,
            cache_hit_ratio: Number(hitRes.rows[0]?.cache_hit_ratio || 100),
            counts: cntRes.rows[0],
            disk: getDiskUsage('/mnt/almacen')
        });
    } catch (err) {
        console.error('[SUITE] performance/status:', err);
        res.status(500).json({ error: err.message });
    }
});

router.post('/performance/optimize-db', async (req, res) => {
    const statements = [
        `CREATE INDEX IF NOT EXISTS idx_suite_exp_code ON expedientes (expediente_code)`,
        `CREATE INDEX IF NOT EXISTS idx_suite_exp_subserie ON expedientes (subserie)`,
        `CREATE INDEX IF NOT EXISTS idx_suite_docs_exp_status ON documents (expediente_id, status)`,
        `CREATE INDEX IF NOT EXISTS idx_suite_docs_verified ON documents (onbase_verified)`,
        `CREATE INDEX IF NOT EXISTS idx_suite_docs_doc_date ON documents (document_date)`,
        `CREATE INDEX IF NOT EXISTS idx_suite_ea_user_exp ON expediente_assignments (user_id, expediente_id)`,
    ];
    const applied = [];
    const errors = [];
    for (const sql of statements) {
        try {
            await pool.query(sql);
            applied.push(sql);
        } catch (e) {
            errors.push({ sql, error: e.message });
        }
    }
    try {
        await pool.query(`ANALYZE expedientes, documents, expediente_assignments`);
    } catch (e) {
        errors.push({ sql: 'ANALYZE', error: e.message });
    }
    res.json({
        success: true,
        message: `Optimización completada: ${applied.length} índice(s) verificados/creados y estadísticas ANALYZE actualizadas.`,
        applied_count: applied.length,
        errors
    });
});

// ============================================================================
// PILAR 2 · DETECTOR ANTI-DUPLICADOS Y PROGRAMADOR NOCTURNO
// ============================================================================
router.get('/duplicates/scan', async (req, res) => {
    try {
        const rs = await pool.query(`
            SELECT
                e.id,
                COALESCE(TRIM(e.expediente_code), '') AS expediente_code,
                COALESCE(e.subserie, '') AS subserie,
                COALESCE(e.title, '') AS title,
                e.metadata_values,
                e.opening_date,
                COUNT(d.id)::int AS doc_count
            FROM expedientes e
            LEFT JOIN documents d ON d.expediente_id = e.id
            GROUP BY e.id, e.expediente_code, e.subserie, e.title, e.metadata_values, e.opening_date
            ORDER BY e.subserie, e.id
        `);

        const byTitleMap = new Map();
        const byCodeMap = new Map();
        const byMetaMap = new Map();

        for (const r of rs.rows) {
            const subKey = r.subserie.trim().toUpperCase();
            const itemClean = {
                id: r.id,
                expediente_code: r.expediente_code,
                subserie: r.subserie,
                title: r.title,
                opening_date: r.opening_date,
                doc_count: r.doc_count,
                safe_delete: r.doc_count === 0
            };

            const normTitle = normalizeDupKey(r.title);
            if (normTitle.length >= 6) {
                const k = `${subKey}||${normTitle}`;
                if (!byTitleMap.has(k)) byTitleMap.set(k, []);
                byTitleMap.get(k).push(itemClean);
            }

            const code = r.expediente_code.toUpperCase();
            if (code && code.includes('EX-')) {
                if (!byCodeMap.has(code)) byCodeMap.set(code, []);
                byCodeMap.get(code).push(itemClean);
            }

            let meta = {};
            try { meta = typeof r.metadata_values === 'string' ? JSON.parse(r.metadata_values) : (r.metadata_values || {}); } catch (_) {}
            const mv1 = normalizeDupKey(meta.valor1 || meta.proyecto || '');
            const mv2 = normalizeDupKey(meta.valor2 || meta.grupo || '');
            const mv3 = normalizeDupKey(meta.valor3 || meta.norma || '');
            if (subKey && mv1 && (mv2 || mv3 || mv1.length >= 6)) {
                const mk = `${subKey}||${mv1} · ${mv2 || '-'} · ${mv3 || '-'}`;
                if (!byMetaMap.has(mk)) byMetaMap.set(mk, []);
                byMetaMap.get(mk).push(itemClean);
            }
        }

        const groups = [];
        const seenIdSignature = new Set();
        const sigOf = (items) => items.map(i => i.id).sort((a, b) => a - b).join(',');

        for (const [code, items] of byCodeMap.entries()) {
            if (items.length > 1) {
                seenIdSignature.add(sigOf(items));
                groups.push({ type: 'CODIGO_DUPLICADO', subserie: items[0].subserie, label: code, items });
            }
        }
        for (const [key, items] of byTitleMap.entries()) {
            if (items.length > 1) {
                const sig = sigOf(items);
                if (!seenIdSignature.has(sig)) {
                    seenIdSignature.add(sig);
                    const [subserie, normTitle] = key.split('||');
                    groups.push({ type: 'TITULO_SIMILAR', subserie, label: normTitle, items });
                }
            }
        }
        for (const [key, items] of byMetaMap.entries()) {
            if (items.length > 1) {
                const sig = sigOf(items);
                if (!seenIdSignature.has(sig)) {
                    seenIdSignature.add(sig);
                    const [subserie, metaLabel] = key.split('||');
                    groups.push({ type: 'METADATOS_EQUIVALENTES', subserie, label: metaLabel, items });
                }
            }
        }

        res.json({
            success: true,
            total_groups: groups.length,
            total_safe_delete: groups.reduce((acc, g) => acc + g.items.filter(i => i.safe_delete).length, 0),
            groups: groups.slice(0, 150)
        });
    } catch (err) {
        console.error('[SUITE] duplicates/scan:', err);
        res.status(500).json({ error: err.message });
    }
});

router.delete('/duplicates/:id', async (req, res) => {
    const expId = parseInt(req.params.id, 10);
    if (!Number.isFinite(expId)) return res.status(400).json({ error: 'ID inválido.' });
    try {
        const cnt = await pool.query('SELECT COUNT(*)::int AS c FROM documents WHERE expediente_id = $1', [expId]);
        if ((cnt.rows[0]?.c || 0) > 0) {
            return res.status(400).json({ error: 'Protegido: el expediente contiene documentos y no puede eliminarse.' });
        }
        await pool.query('DELETE FROM expediente_assignments WHERE expediente_id = $1', [expId]);
        await pool.query('DELETE FROM paquete_items WHERE expediente_id = $1', [expId]);
        await pool.query(`
            UPDATE expediente_ready_notifications
            SET expediente_ids = array_remove(expediente_ids, $1),
                total_expedientes = GREATEST(0, cardinality(array_remove(expediente_ids, $1)))
            WHERE $1 = ANY(expediente_ids)
        `, [expId]).catch(() => {});
        const del = await pool.query('DELETE FROM expedientes WHERE id = $1 RETURNING id, expediente_code, title', [expId]);
        if (del.rows.length === 0) return res.status(404).json({ error: 'Expediente no encontrado.' });
        invalidateSeguimientoCacheFromSuite();
        res.json({ success: true, deleted: del.rows[0], message: `Expediente vacío #${expId} eliminado y contadores actualizados.` });
    } catch (err) {
        console.error('[SUITE] duplicates delete:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/schedules', async (req, res) => {
    try {
        const r = await pool.query('SELECT * FROM superadmin_schedules ORDER BY enabled DESC, hour, minute, id');
        res.json({ success: true, schedules: r.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/schedules', async (req, res) => {
    const { task_type, name, hour, minute } = req.body || {};
    if (!task_type || !name) return res.status(400).json({ error: 'Tipo y nombre requeridos.' });
    const h = Math.min(23, Math.max(0, parseInt(hour, 10) || 22));
    const m = Math.min(59, Math.max(0, parseInt(minute, 10) || 0));
    try {
        const r = await pool.query(
            `INSERT INTO superadmin_schedules (task_type, name, hour, minute, enabled) VALUES ($1, $2, $3, $4, TRUE) RETURNING *`,
            [String(task_type), String(name).slice(0, 150), h, m]
        );
        res.json({ success: true, schedule: r.rows[0] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/schedules/:id/toggle', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
        const r = await pool.query(
            `UPDATE superadmin_schedules SET enabled = NOT enabled WHERE id = $1 RETURNING *`,
            [id]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Tarea no encontrada.' });
        res.json({ success: true, schedule: r.rows[0] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/schedules/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
        await pool.query('DELETE FROM superadmin_schedules WHERE id = $1', [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// PILAR 3 · CRUCE EXCEL ONBASE + CLASIFICADOR OCR / IA
// ============================================================================
router.post('/onbase-cross/analyze', upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Adjunte un archivo Excel (.xlsx o .xls).' });
    try {
        const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
        const sheetName = wb.SheetNames[0];
        const rows = xlsx.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
        if (!rows.length) return res.status(400).json({ error: 'La hoja Excel no tiene filas de datos.' });

        const cols = Object.keys(rows[0]);
        const findCol = (regex) => cols.find(c => regex.test(c)) || null;
        const codeCol = findCol(/c[oó]digo|expediente|aes|20\d{2}ex/i) || cols[0];
        const titleCol = findCol(/nombre|t[ií]tulo|asunto|descripci|aprendiz|contratista/i);
        const subCol = findCol(/subserie|serie|trd/i);

        const dbExps = await pool.query(`
            SELECT id, COALESCE(TRIM(expediente_code), '') AS expediente_code,
                   COALESCE(title, '') AS title, COALESCE(subserie, '') AS subserie,
                   metadata_values,
                   (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = expedientes.id) AS doc_count
            FROM expedientes
        `);
        const dbByCode = new Map();
        const dbWithoutCode = [];
        for (const e of dbExps.rows) {
            const c = e.expediente_code.toUpperCase();
            if (c) dbByCode.set(c, e);
            else {
                let m = {};
                try { m = typeof e.metadata_values === 'string' ? JSON.parse(e.metadata_values) : (e.metadata_values || {}); } catch (_) {}
                dbWithoutCode.push({
                    ...e,
                    normTitle: normalizeDupKey(e.title),
                    v1: normalizeDupKey(m.valor1 || m.proyecto || ''),
                    v2: normalizeDupKey(m.valor2 || m.grupo || ''),
                    v3: normalizeDupKey(m.valor3 || m.norma || ''),
                    v4: normalizeDupKey(m.valor4 || '')
                });
            }
        }

        const seenOnbaseCodes = new Set();
        const coinciden = [];
        const soloEnOnbase = [];

        for (const row of rows) {
            const rawCode = String(row[codeCol] || '').trim().toUpperCase();
            if (!rawCode) continue;
            seenOnbaseCodes.add(rawCode);
            const title = titleCol ? String(row[titleCol] || '').trim() : '';
            const subserie = subCol ? String(row[subCol] || '').trim() : '';
            const fullRowNorm = normalizeDupKey(Object.values(row).join(' '));
            if (dbByCode.has(rawCode)) {
                const match = dbByCode.get(rawCode);
                coinciden.push({
                    expediente_code: rawCode,
                    onbase_title: title,
                    bd_id: match.id,
                    bd_title: match.title,
                    subserie: match.subserie || subserie,
                    doc_count: match.doc_count
                });
            } else {
                soloEnOnbase.push({ expediente_code: rawCode, onbase_title: title, subserie, _normRow: fullRowNorm, _normTitle: normalizeDupKey(title) });
            }
        }

        // Conciliador inteligente: emparejar códigos OnBase sin vínculo con expedientes en BD sin código AES
        const sugerenciasVinculacion = [];
        const usedBdIds = new Set();
        const containsToken = (haystack, token) => {
            if (!token || token.length < 2) return false;
            return (` ${haystack} `).includes(` ${token} `);
        };

        for (const ob of soloEnOnbase) {
            if (!/20\d{2}EX-\d+/i.test(ob.expediente_code)) continue;
            const scored = [];
            for (const cand of dbWithoutCode) {
                if (usedBdIds.has(cand.id)) continue;
                let score = 0;
                const reasons = [];

                if (ob.subserie && cand.subserie && cand.subserie.toUpperCase().includes(ob.subserie.toUpperCase())) {
                    score += 15;
                }
                if (ob._normTitle && cand.normTitle && ob._normTitle.length >= 8 && ob._normTitle === cand.normTitle) {
                    score += 90;
                    reasons.push('Título exacto');
                }
                if (cand.v1 && containsToken(ob._normRow, cand.v1)) {
                    score += cand.v1.length >= 5 ? 50 : 35;
                    reasons.push(`Valor1 (${cand.v1})`);
                }
                if (cand.v2 && containsToken(ob._normRow, cand.v2)) {
                    score += 30;
                    reasons.push(`Valor2 (${cand.v2})`);
                }
                if (cand.v3 && containsToken(ob._normRow, cand.v3)) {
                    score += 30;
                    reasons.push(`Valor3 (${cand.v3})`);
                }
                if (cand.v4 && cand.v4.length >= 4 && containsToken(ob._normRow, cand.v4)) {
                    score += 20;
                    reasons.push(`Valor4 (${cand.v4})`);
                }
                if (cand.doc_count > 0) score += 5;

                if (score >= 70) {
                    scored.push({ cand, score, reason: reasons.join(' + ') || 'Coincidencia de metadatos' });
                }
            }

            scored.sort((a, b) => b.score - a.score);
            // Solo sugerir si el mejor candidato supera claramente al segundo (evita ambigüedad)
            if (scored.length === 1 || (scored.length > 1 && scored[0].score >= scored[1].score + 15)) {
                const best = scored[0];
                usedBdIds.add(best.cand.id);
                sugerenciasVinculacion.push({
                    bd_id: best.cand.id,
                    bd_title: best.cand.title,
                    subserie: best.cand.subserie,
                    doc_count: best.cand.doc_count,
                    suggested_code: ob.expediente_code,
                    onbase_title: ob.onbase_title,
                    match_reason: best.reason,
                    confidence: Math.min(99, best.score)
                });
            }
        }

        const cleanSoloEnOnbase = soloEnOnbase.map(({ _normRow, _normTitle, ...rest }) => rest);

        const soloEnBdConCodigo = [];
        for (const [c, e] of dbByCode.entries()) {
            if (!seenOnbaseCodes.has(c)) {
                soloEnBdConCodigo.push({
                    bd_id: e.id,
                    expediente_code: c,
                    bd_title: e.title,
                    subserie: e.subserie,
                    doc_count: e.doc_count
                });
            }
        }

        res.json({
            success: true,
            detected_columns: { sheetName, codeCol, titleCol, subCol, total_rows: rows.length },
            summary: {
                total_excel_codes: seenOnbaseCodes.size,
                coinciden: coinciden.length,
                solo_en_onbase: cleanSoloEnOnbase.length,
                solo_en_bd_con_codigo: soloEnBdConCodigo.length,
                bd_sin_codigo: dbWithoutCode.length,
                sugerencias_auto: sugerenciasVinculacion.length
            },
            sugerencias_vinculacion: sugerenciasVinculacion.slice(0, 500),
            coinciden: coinciden.slice(0, 300),
            solo_en_onbase: cleanSoloEnOnbase.slice(0, 500),
            solo_en_bd_con_codigo: soloEnBdConCodigo.slice(0, 500),
            bd_sin_codigo: dbWithoutCode.slice(0, 500).map(({ normTitle, v1, v2, v3, v4, metadata_values, ...rest }) => rest)
        });
    } catch (err) {
        console.error('[SUITE] onbase-cross/analyze:', err);
        res.status(500).json({ error: err.message });
    }
});

router.post('/onbase-cross/export-excel', (req, res) => {
    try {
        const { summary = {}, solo_en_onbase = [], solo_en_bd_con_codigo = [], bd_sin_codigo = [] } = req.body || {};
        const wb = xlsx.utils.book_new();
        const wsSum = xlsx.utils.json_to_sheet([
            { Indicador: 'Total códigos en Excel OnBase', Cantidad: summary.total_excel_codes || 0 },
            { Indicador: 'Coinciden exacto (OnBase ↔ BD)', Cantidad: summary.coinciden || 0 },
            { Indicador: 'Solo en OnBase (no están en BD)', Cantidad: summary.solo_en_onbase || 0 },
            { Indicador: 'Con código en BD pero no en corte OnBase', Cantidad: summary.solo_en_bd_con_codigo || 0 },
            { Indicador: 'En BD sin código AES', Cantidad: summary.bd_sin_codigo || 0 },
        ]);
        wsSum['!cols'] = [{ wch: 44 }, { wch: 16 }];
        xlsx.utils.book_append_sheet(wb, wsSum, 'Resumen_Cruce');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(solo_en_onbase.length ? solo_en_onbase : [{ Info: 'Sin registros' }]), 'Solo_En_OnBase');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(solo_en_bd_con_codigo.length ? solo_en_bd_con_codigo : [{ Info: 'Sin registros' }]), 'Solo_En_BD_Con_Codigo');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(bd_sin_codigo.length ? bd_sin_codigo : [{ Info: 'Sin registros' }]), 'BD_Sin_Codigo_AES');

        const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const today = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Cruce_OnBase_BD_${today}.xlsx"`);
        res.send(buf);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Auto-recuperar códigos 2026EX desde bitácoras de bots (aes_load_confirmations / onbase_verification_logs)
router.get('/onbase-cross/auto-recover-from-logs', async (req, res) => {
    try {
        const [fromLogs, statsMissing] = await Promise.all([
            pool.query(`
                WITH log_codes AS (
                    SELECT expediente_id, UPPER(TRIM(expediente_code)) AS code, 'Confirmación Bot AES' AS source
                    FROM aes_load_confirmations
                    WHERE expediente_id IS NOT NULL AND expediente_code ~* '20[0-9]{2}EX-[0-9]+'
                    UNION
                    SELECT expediente_id, UPPER(TRIM(expediente_code)) AS code, 'Verificación OnBase' AS source
                    FROM onbase_verification_logs
                    WHERE expediente_id IS NOT NULL AND expediente_code ~* '20[0-9]{2}EX-[0-9]+'
                )
                SELECT DISTINCT ON (e.id)
                    e.id AS bd_id,
                    e.title AS bd_title,
                    COALESCE(e.subserie, '') AS subserie,
                    lc.code AS suggested_code,
                    lc.source AS match_reason,
                    (SELECT COUNT(*)::int FROM documents d WHERE d.expediente_id = e.id) AS doc_count
                FROM expedientes e
                JOIN log_codes lc ON lc.expediente_id = e.id
                WHERE COALESCE(TRIM(e.expediente_code), '') = ''
                  AND NOT EXISTS (
                      SELECT 1 FROM expedientes e2
                      WHERE UPPER(TRIM(e2.expediente_code)) = lc.code AND e2.id <> e.id
                  )
                ORDER BY e.id ASC
            `).catch(() => ({ rows: [] })),
            pool.query(`
                SELECT
                    COUNT(*)::int AS total_sin_codigo,
                    COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id))::int AS con_docs_sin_codigo
                FROM expedientes e
                WHERE COALESCE(TRIM(e.expediente_code), '') = ''
            `)
        ]);

        const suggestions = (fromLogs.rows || []).map(r => ({
            ...r,
            onbase_title: r.bd_title,
            confidence: 99
        }));

        res.json({
            success: true,
            total_sin_codigo: statsMissing.rows[0]?.total_sin_codigo || 0,
            con_docs_sin_codigo: statsMissing.rows[0]?.con_docs_sin_codigo || 0,
            sugerencias_vinculacion: suggestions
        });
    } catch (err) {
        console.error('[SUITE] auto-recover-from-logs:', err);
        res.status(500).json({ error: err.message });
    }
});

// Aplicar lote de códigos 2026EX conciliados en 1 clic
router.post('/onbase-cross/apply-codes', async (req, res) => {
    const mappings = Array.isArray(req.body?.mappings) ? req.body.mappings : [];
    if (mappings.length === 0) {
        return res.status(400).json({ error: 'No se recibieron códigos para vincular.' });
    }

    const client = await pool.connect();
    let updatedCount = 0;
    const skipped = [];
    try {
        await client.query('BEGIN');
        for (const item of mappings) {
            const bdId = parseInt(item.bd_id, 10);
            const code = String(item.expediente_code || '').trim().toUpperCase();
            if (!Number.isFinite(bdId) || !code) continue;

            const clash = await client.query(
                `SELECT id FROM expedientes WHERE UPPER(TRIM(expediente_code)) = $1 AND id <> $2 LIMIT 1`,
                [code, bdId]
            );
            if (clash.rowCount > 0) {
                skipped.push({ bd_id: bdId, code, reason: `Ya asignado a ID-${clash.rows[0].id}` });
                continue;
            }

            const upd = await client.query(
                `UPDATE expedientes SET expediente_code = $1 WHERE id = $2 RETURNING id`,
                [code, bdId]
            );
            if (upd.rowCount > 0) updatedCount++;
        }
        await client.query('COMMIT');
        invalidateSeguimientoCacheFromSuite();
        res.json({
            success: true,
            updated_count: updatedCount,
            skipped,
            message: `${updatedCount} código(s) oficial(es) de OnBase vinculado(s) correctamente.`
        });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('[SUITE] apply-codes:', err);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

async function extractPdfTextSafe(buffer) {
    try {
        const mod = require('pdf-parse');
        if (mod && typeof mod.PDFParse === 'function') {
            const parser = new mod.PDFParse({ data: buffer });
            const out = await parser.getText();
            try { await parser.destroy?.(); } catch (_) {}
            return String(out?.text || '');
        }
        if (typeof mod === 'function') {
            const out = await mod(buffer);
            return String(out?.text || '');
        }
    } catch (_) {}
    return '';
}

const MONTHS_ES = {
    enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06',
    julio: '07', agosto: '08', septiembre: '09', setiembre: '09', octubre: '10', noviembre: '11', diciembre: '12'
};

function detectDateFromText(text) {
    const t = String(text || '');
    const mIso = t.match(/\b(20[12]\d)[-/.](0[1-9]|1[0-2])[-/.](0[1-9]|[12]\d|3[01])\b/);
    if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
    const mDmy = t.match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20[12]\d)\b/);
    if (mDmy) return `${mDmy[3]}-${String(mDmy[2]).padStart(2, '0')}-${String(mDmy[1]).padStart(2, '0')}`;
    const mEs = t.match(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(?:de|del)\s+(20[12]\d)\b/i);
    if (mEs) return `${mEs[3]}-${MONTHS_ES[mEs[2].toLowerCase()]}-${String(mEs[1]).padStart(2, '0')}`;
    return '';
}

router.post('/ai-classify/analyze', upload.array('files', 15), async (req, res) => {
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: 'Adjunte uno o más archivos PDF.' });
    try {
        const typsRes = await pool.query('SELECT DISTINCT name FROM trd_typologies WHERE name IS NOT NULL LIMIT 400');
        const typologies = typsRes.rows.map(r => String(r.name).trim()).filter(Boolean);

        const results = [];
        for (const f of files) {
            const text = await extractPdfTextSafe(f.buffer);
            const haystack = `${f.originalname} ${text.slice(0, 3500)}`;
            const fecha = detectDateFromText(haystack);
            const ccMatch = haystack.match(/(?:CC|C\.C\.|C[eé]dula|TI|DOC\.?)[:\s#]*(\d{6,11})/i) || f.originalname.match(/\b(\d{7,11})\b/);
            const cc = ccMatch ? ccMatch[1] : '';

            // Matching léxico ponderado contra tipologías TRD reales
            const tokens = new Set(
                normalizeDupKey(haystack)
                    .split(' ')
                    .filter(w => w.length >= 4 && !['PARA', 'DEL', 'CON', 'POR', 'SENA', 'CIMI', 'DOCUMENTO', 'COPIA', 'CERTIFICADO'].includes(w))
            );
            let bestTyp = '';
            let bestScore = 0;
            for (const typ of typologies) {
                const tWords = normalizeDupKey(typ).split(' ').filter(w => w.length >= 4);
                if (!tWords.length) continue;
                let hits = 0;
                for (const w of tWords) {
                    if (tokens.has(w)) hits++;
                }
                const score = hits / tWords.length;
                if (hits > 0 && score > bestScore) {
                    bestScore = score;
                    bestTyp = typ;
                }
            }

            const baseClean = path.basename(f.originalname, path.extname(f.originalname)).replace(/\s+/g, ' ').trim();
            const suggestedName = bestTyp
                ? `${bestTyp}${cc ? ` - ${cc}` : ''}.pdf`
                : `${baseClean}.pdf`;

            results.push({
                filename: f.originalname,
                size_kb: Number((f.size / 1024).toFixed(1)),
                text_extracted: text.trim().length > 25,
                fecha_detectada: fecha || 'No detectada',
                documento_id: cc || '—',
                tipologia_sugerida: bestTyp || 'Sin coincidencia exacta (revisar)',
                confianza: bestScore > 0 ? Math.min(98, Math.round(bestScore * 100)) : 0,
                nombre_sugerido_aes: suggestedName
            });
        }

        res.json({ success: true, total: results.length, results });
    } catch (err) {
        console.error('[SUITE] ai-classify/analyze:', err);
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// PILAR 4 · ARCHIVO FÍSICO (217 m) + INFORME EJECUTIVO SUBCOMITÉ (PDF)
// ============================================================================
router.get('/physical-archive', async (req, res) => {
    try {
        const r = await pool.query('SELECT * FROM superadmin_physical_archive ORDER BY id ASC');
        const totalMetros = r.rows.reduce((acc, row) => acc + (Number(row.metros_lineales) || 0), 0);
        const totalCajas = r.rows.reduce((acc, row) => acc + (Number(row.cajas) || 0), 0);
        const organizados = r.rows
            .filter(row => /organizad|transferid|listo/i.test(String(row.estado || '')))
            .reduce((acc, row) => acc + (Number(row.metros_lineales) || 0), 0);
        res.json({
            success: true,
            summary: {
                total_metros: Number(totalMetros.toFixed(2)),
                metros_organizados: Number(organizados.toFixed(2)),
                total_cajas: totalCajas,
                pct_avance: totalMetros > 0 ? Number(((organizados / totalMetros) * 100).toFixed(1)) : 0
            },
            items: r.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/physical-archive', async (req, res) => {
    const { zona_estante, fondo_serie, metros_lineales, cajas, estado, observaciones } = req.body || {};
    try {
        const r = await pool.query(
            `INSERT INTO superadmin_physical_archive (zona_estante, fondo_serie, metros_lineales, cajas, estado, observaciones)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [
                String(zona_estante || 'Sin zona').slice(0, 120),
                String(fondo_serie || 'Fondo Acumulado').slice(0, 180),
                Number(metros_lineales) || 0,
                parseInt(cajas, 10) || 0,
                String(estado || 'Por organizar').slice(0, 60),
                String(observaciones || '')
            ]
        );
        res.json({ success: true, item: r.rows[0] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/physical-archive/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { zona_estante, fondo_serie, metros_lineales, cajas, estado, observaciones } = req.body || {};
    try {
        const r = await pool.query(
            `UPDATE superadmin_physical_archive
             SET zona_estante = COALESCE($1, zona_estante),
                 fondo_serie = COALESCE($2, fondo_serie),
                 metros_lineales = COALESCE($3, metros_lineales),
                 cajas = COALESCE($4, cajas),
                 estado = COALESCE($5, estado),
                 observaciones = COALESCE($6, observaciones),
                 updated_at = NOW()
             WHERE id = $7 RETURNING *`,
            [zona_estante, fondo_serie, metros_lineales !== undefined ? Number(metros_lineales) : null, cajas !== undefined ? parseInt(cajas, 10) : null, estado, observaciones, id]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Registro no encontrado.' });
        res.json({ success: true, item: r.rows[0] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/physical-archive/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
        await pool.query('DELETE FROM superadmin_physical_archive WHERE id = $1', [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

async function getExecutiveSummaryData() {
    const [expRes, docRes, physRes] = await Promise.all([
        pool.query(`
            SELECT
                COUNT(*)::int AS total_expedientes,
                COUNT(*) FILTER (WHERE NULLIF(TRIM(expediente_code), '') IS NOT NULL)::int AS con_codigo,
                COUNT(*) FILTER (WHERE NULLIF(TRIM(expediente_code), '') IS NULL)::int AS sin_codigo,
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = expedientes.id))::int AS con_docs,
                COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = expedientes.id))::int AS sin_docs,
                COUNT(*) FILTER (WHERE NULLIF(TRIM(expediente_code), '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = expedientes.id))::int AS con_codigo_vacios,
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM expediente_assignments ea WHERE ea.expediente_id = expedientes.id) AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = expedientes.id))::int AS asignados_vacios
            FROM expedientes
        `),
        pool.query(`
            SELECT
                COUNT(*)::int AS total_pdfs,
                COUNT(*) FILTER (WHERE status = 'Cargado')::int AS cargados_aes,
                COUNT(*) FILTER (WHERE status <> 'Cargado' OR status IS NULL)::int AS pendientes_aes,
                COUNT(*) FILTER (WHERE COALESCE(onbase_verified, 0) > 0)::int AS verificados_ok
            FROM documents
        `),
        pool.query(`SELECT COALESCE(SUM(metros_lineales), 0)::float AS metros_total, COALESCE(SUM(cajas), 0)::int AS cajas_total FROM superadmin_physical_archive`)
    ]);
    return {
        expedientes: expRes.rows[0],
        documentos: docRes.rows[0],
        fisico: physRes.rows[0],
        fecha_corte: new Date().toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' })
    };
}

router.get('/executive-report/summary', async (req, res) => {
    try {
        const data = await getExecutiveSummaryData();
        res.json({ success: true, ...data });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/executive-report/download-pdf', async (req, res) => {
    try {
        const data = await getExecutiveSummaryData();
        const pdfDoc = await PDFDocument.create();
        const page = pdfDoc.addPage([960, 540]); // 16:9 Diapositiva Ejecutiva
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        const navy = rgb(12/255, 33/255, 70/255);
        const blue = rgb(0/255, 56/255, 147/255);
        const lightBlue = rgb(239/255, 246/255, 255/255);
        const yellow = rgb(1, 205/255, 0);
        const red = rgb(206/255, 17/255, 38/255);
        const slate = rgb(71/255, 85/255, 105/255);
        const border = rgb(226/255, 232/255, 240/255);
        const canvas = rgb(244/255, 246/255, 250/255);

        page.drawRectangle({ x: 0, y: 0, width: 960, height: 540, color: canvas });
        // Header banner
        page.drawRectangle({ x: 0, y: 448, width: 960, height: 92, color: navy });
        page.drawRectangle({ x: 0, y: 444, width: 480, height: 4, color: yellow });
        page.drawRectangle({ x: 480, y: 444, width: 240, height: 4, color: blue });
        page.drawRectangle({ x: 720, y: 444, width: 240, height: 4, color: red });

        page.drawText(pdfSafe('INFORME EJECUTIVO DE GESTION DOCUMENTAL'), { x: 42, y: 498, size: 22, font: fontBold, color: rgb(1, 1, 1) });
        page.drawText(pdfSafe(`Subcomite de Gestion Documental · Automatizador & AES (OnBase) · Corte: ${data.fecha_corte}`), { x: 42, y: 472, size: 11.5, font, color: rgb(203/255, 213/255, 225/255) });

        const drawCard = (x, y, w, h, title, bigVal, sub, accent) => {
            page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1), borderColor: border, borderWidth: 1 });
            page.drawRectangle({ x, y: y + h - 4, width: w, height: 4, color: accent });
            page.drawText(pdfSafe(title), { x: x + 16, y: y + h - 26, size: 10.5, font: fontBold, color: slate });
            page.drawText(pdfSafe(bigVal), { x: x + 16, y: y + h - 62, size: 26, font: fontBold, color: navy });
            page.drawText(pdfSafe(sub), { x: x + 16, y: y + 14, size: 9.5, font, color: slate });
        };

        const e = data.expedientes;
        const d = data.documentos;
        const f = data.fisico;
        const pctCob = e.total_expedientes > 0 ? ((e.con_docs / e.total_expedientes) * 100).toFixed(1) : '0.0';
        const pctAes = d.total_pdfs > 0 ? ((d.cargados_aes / d.total_pdfs) * 100).toFixed(1) : '0.0';

        // Row 1: 4 KPIs
        drawCard(42, 312, 206, 108, 'TOTAL EXPEDIENTES', Number(e.total_expedientes).toLocaleString('es-CO'), `${Number(e.con_docs).toLocaleString('es-CO')} con docs (${pctCob}%)`, navy);
        drawCard(264, 312, 206, 108, 'CON CODIGO AES', Number(e.con_codigo).toLocaleString('es-CO'), `${Number(e.sin_codigo).toLocaleString('es-CO')} sin codigo AES`, blue);
        drawCard(486, 312, 206, 108, 'EXPEDIENTES VACIOS', Number(e.sin_docs).toLocaleString('es-CO'), `${Number(e.con_codigo_vacios).toLocaleString('es-CO')} con cod. · ${Number(e.asignados_vacios).toLocaleString('es-CO')} asig.`, red);
        drawCard(708, 312, 210, 108, 'ARCHIVO FISICO (FONDO)', `${Number(f.metros_total).toLocaleString('es-CO')} m`, `${Number(f.cajas_total).toLocaleString('es-CO')} cajas registradas`, rgb(217/255, 119/255, 6/255));

        // Row 2: Documentos & AES
        page.drawRectangle({ x: 42, y: 120, width: 576, height: 168, color: rgb(1, 1, 1), borderColor: border, borderWidth: 1 });
        page.drawText(pdfSafe('AVANCE DE DIGITALIZACION Y CARGUE AES (ONBASE)'), { x: 60, y: 258, size: 12, font: fontBold, color: navy });
        page.drawText(pdfSafe(`${pctAes}%`), { x: 540, y: 256, size: 18, font: fontBold, color: blue });

        const barW = 540;
        page.drawRectangle({ x: 60, y: 224, width: barW, height: 18, color: border });
        page.drawRectangle({ x: 60, y: 224, width: Math.max(4, barW * (Number(pctAes) / 100)), height: 18, color: blue });

        const docMetrics = [
            ['Total PDFs en Sistema', Number(d.total_pdfs).toLocaleString('es-CO')],
            ['Cargados en AES (OnBase)', Number(d.cargados_aes).toLocaleString('es-CO')],
            ['Pendientes por Subir a AES', Number(d.pendientes_aes).toLocaleString('es-CO')],
            ['Verificados OK (SGDEA MD5)', Number(d.verificados_ok).toLocaleString('es-CO')],
        ];
        docMetrics.forEach(([lbl, val], idx) => {
            const yy = 192 - idx * 20;
            page.drawText(pdfSafe(lbl), { x: 60, y: yy, size: 10.5, font, color: slate });
            page.drawText(pdfSafe(val), { x: 510, y: yy, size: 11, font: fontBold, color: navy });
        });

        // Side card: Resumen Físico
        page.drawRectangle({ x: 636, y: 120, width: 282, height: 168, color: lightBlue, borderColor: rgb(147/255, 197/255, 253/255), borderWidth: 1 });
        page.drawText(pdfSafe('TRAMITE DE ARCHIVO FISICO'), { x: 656, y: 258, size: 12, font: fontBold, color: navy });
        page.drawText(pdfSafe(`${Number(f.metros_total).toLocaleString('es-CO')} metros lineales`), { x: 656, y: 224, size: 20, font: fontBold, color: blue });
        page.drawText(pdfSafe('Fondo acumulado en organizacion y'), { x: 656, y: 194, size: 10.5, font, color: slate });
        page.drawText(pdfSafe('revision para tramite de transferencia'), { x: 656, y: 178, size: 10.5, font, color: slate });
        page.drawText(pdfSafe('documental al Archivo Central.'), { x: 656, y: 162, size: 10.5, font, color: slate });

        page.drawText(pdfSafe('Automatizador de Gestion Documental · Elaborado por Estrategia 180 - Luis Parada'), { x: 42, y: 40, size: 9.5, font, color: slate });

        const bytes = await pdfDoc.save();
        const today = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Diapositiva_Subcomite_GD_${today}.pdf"`);
        res.send(Buffer.from(bytes));
    } catch (err) {
        console.error('[SUITE] executive-report/download-pdf:', err);
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// PILAR 5 · PAZ Y SALVO DOCUMENTAL PDF + RESUMEN A SUPERVISORES
// ============================================================================
async function queryPazYSalvoCandidates() {
    const r = await pool.query(`
        SELECT
            u.id AS user_id,
            u.full_name,
            COALESCE(u.document_no, '') AS document_no,
            COALESCE(u.email, '') AS email,
            COALESCE(u.position, '') AS position,
            COALESCE(u.contract_number, '') AS contract_number,
            u.supervisor_id,
            COALESCE(sup.full_name, 'Sin supervisor asignado') AS supervisor_nombre,
            COALESCE(sup.email, '') AS supervisor_email,
            COUNT(DISTINCT ea.expediente_id)::int AS expedientes_asignados,
            COUNT(DISTINCT ea.expediente_id) FILTER (
                WHERE EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = ea.expediente_id)
            )::int AS con_docs,
            COUNT(DISTINCT ea.expediente_id) FILTER (
                WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = ea.expediente_id)
            )::int AS sin_docs,
            COALESCE(SUM(dc.cnt), 0)::int AS total_docs,
            COALESCE(SUM(dc.aes), 0)::int AS docs_aes
        FROM users u
        LEFT JOIN users sup ON sup.id = u.supervisor_id
        LEFT JOIN expediente_assignments ea ON ea.user_id = u.id
        LEFT JOIN (
            SELECT expediente_id, COUNT(*)::int AS cnt, COUNT(*) FILTER (WHERE status = 'Cargado')::int AS aes
            FROM documents GROUP BY expediente_id
        ) dc ON dc.expediente_id = ea.expediente_id
        WHERE u.role NOT IN ('superadmin')
        GROUP BY u.id, u.full_name, u.document_no, u.email, u.position, u.contract_number, u.supervisor_id, sup.full_name, sup.email
        ORDER BY u.full_name ASC
    `);
    return r.rows.map(row => ({
        ...row,
        porcentaje_cumplimiento: row.expedientes_asignados > 0
            ? Number(((row.con_docs / row.expedientes_asignados) * 100).toFixed(1))
            : 0,
        elegible: row.expedientes_asignados > 0 && row.sin_docs === 0
    }));
}

router.get('/paz-y-salvo/candidates', async (req, res) => {
    try {
        const list = await queryPazYSalvoCandidates();
        res.json({
            success: true,
            total: list.length,
            elegibles: list.filter(x => x.elegible).length,
            candidates: list
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/paz-y-salvo/:userId/pdf', async (req, res) => {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isFinite(userId)) return res.status(400).json({ error: 'ID inválido.' });
    try {
        const list = await queryPazYSalvoCandidates();
        const u = list.find(x => Number(x.user_id) === userId);
        if (!u) return res.status(404).json({ error: 'Funcionario no encontrado.' });

        const pdfDoc = await PDFDocument.create();
        const page = pdfDoc.addPage([612, 792]);
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        const navy = rgb(12/255, 33/255, 70/255);
        const blue = rgb(0/255, 56/255, 147/255);
        const yellow = rgb(1, 205/255, 0);
        const red = rgb(206/255, 17/255, 38/255);
        const slate = rgb(71/255, 85/255, 105/255);
        const border = rgb(203/255, 213/255, 225/255);

        page.drawRectangle({ x: 0, y: 702, width: 612, height: 90, color: navy });
        page.drawRectangle({ x: 0, y: 698, width: 306, height: 4, color: yellow });
        page.drawRectangle({ x: 306, y: 698, width: 153, height: 4, color: blue });
        page.drawRectangle({ x: 459, y: 698, width: 153, height: 4, color: red });

        page.drawText(pdfSafe('CERTIFICADO DE PAZ Y SALVO DOCUMENTAL'), { x: 48, y: 748, size: 17, font: fontBold, color: rgb(1, 1, 1) });
        page.drawText(pdfSafe('Automatizador de Gestion Documental · Verificacion de Expedientes y FUID'), { x: 48, y: 724, size: 10.5, font, color: rgb(203/255, 213/255, 225/255) });

        const verifCode = crypto.createHash('sha256').update(`${u.user_id}_${u.expedientes_asignados}_${u.total_docs}_${new Date().toISOString().slice(0, 10)}`).digest('hex').slice(0, 12).toUpperCase();
        const fechaHoy = new Date().toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' });

        page.drawText(pdfSafe(`Fecha de expedicion: ${fechaHoy}`), { x: 48, y: 660, size: 10.5, font, color: slate });
        page.drawText(pdfSafe(`Codigo verificacion: ${verifCode}`), { x: 380, y: 660, size: 10, font: fontBold, color: blue });

        const statusLabel = u.elegible ? 'ESTADO: PAZ Y SALVO APROBADO (100%)' : 'ESTADO: BORRADOR CON PENDIENTES';
        page.drawRectangle({ x: 48, y: 616, width: 516, height: 30, color: u.elegible ? rgb(239/255, 246/255, 255/255) : rgb(254/255, 243/255, 199/255), borderColor: u.elegible ? blue : rgb(217/255, 119/255, 6/255), borderWidth: 1 });
        page.drawText(pdfSafe(statusLabel), { x: 64, y: 626, size: 11, font: fontBold, color: u.elegible ? blue : rgb(146/255, 64/255, 14/255) });

        const info = [
            ['Nombre completo', u.full_name],
            ['Documento de identidad', u.document_no || '—'],
            ['Cargo / Rol', u.position || 'Contratista'],
            ['Numero de contrato', u.contract_number || '—'],
            ['Correo electronico', u.email || '—'],
            ['Supervisor responsable', u.supervisor_nombre],
        ];
        let y = 582;
        for (const [k, v] of info) {
            page.drawText(pdfSafe(k + ':'), { x: 48, y, size: 10.5, font: fontBold, color: navy });
            page.drawText(pdfSafe(v), { x: 205, y, size: 10.5, font, color: slate });
            page.drawLine({ start: { x: 48, y: y - 7 }, end: { x: 564, y: y - 7 }, thickness: 0.5, color: border });
            y -= 26;
        }

        page.drawText(pdfSafe('RESUMEN DE ENTREGA DOCUMENTAL'), { x: 48, y: 400, size: 11.5, font: fontBold, color: navy });
        const summaryBoxes = [
            ['EXPEDIENTES ASIGNADOS', String(u.expedientes_asignados)],
            ['CON DOCUMENTOS', String(u.con_docs)],
            ['VACIOS PENDIENTES', String(u.sin_docs)],
            ['TOTAL PDFs / EN AES', `${u.total_docs} / ${u.docs_aes}`]
        ];
        summaryBoxes.forEach(([lbl, val], idx) => {
            const bx = 48 + idx * 131;
            page.drawRectangle({ x: bx, y: 332, width: 123, height: 54, color: rgb(248/255, 250/255, 252/255), borderColor: border, borderWidth: 1 });
            page.drawText(pdfSafe(lbl), { x: bx + 8, y: 370, size: 7.2, font: fontBold, color: slate });
            page.drawText(pdfSafe(val), { x: bx + 8, y: 346, size: 15, font: fontBold, color: idx === 2 && u.sin_docs > 0 ? red : navy });
        });

        page.drawText(pdfSafe('Se deja constancia del estado de cargue documental registrado en el Automatizador de Gestion'), { x: 48, y: 288, size: 10, font, color: slate });
        page.drawText(pdfSafe('Documental, soporte para la revision y firma del supervisor de contrato y el area de Gestion Documental.'), { x: 48, y: 272, size: 10, font, color: slate });

        // Firmas
        page.drawLine({ start: { x: 48, y: 150 }, end: { x: 268, y: 150 }, thickness: 1, color: navy });
        page.drawText(pdfSafe('Firma Supervisor de Contrato'), { x: 48, y: 134, size: 9.5, font: fontBold, color: navy });
        page.drawText(pdfSafe(u.supervisor_nombre), { x: 48, y: 120, size: 9, font, color: slate });

        page.drawLine({ start: { x: 344, y: 150 }, end: { x: 564, y: 150 }, thickness: 1, color: navy });
        page.drawText(pdfSafe('Visto Bueno Gestion Documental'), { x: 344, y: 134, size: 9.5, font: fontBold, color: navy });
        page.drawText(pdfSafe('Automatizador · Estrategia 180'), { x: 344, y: 120, size: 9, font, color: slate });

        page.drawText(pdfSafe('Documento generado automaticamente por el Automatizador de Gestion Documental.'), { x: 48, y: 42, size: 8.5, font, color: slate });

        const bytes = await pdfDoc.save();
        const safeName = String(u.full_name || 'funcionario').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Paz_y_Salvo_${safeName}.pdf"`);
        res.send(Buffer.from(bytes));
    } catch (err) {
        console.error('[SUITE] paz-y-salvo pdf:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/supervisor-digest/preview', async (req, res) => {
    try {
        const list = await queryPazYSalvoCandidates();
        const withPending = list.filter(x => x.sin_docs > 0);
        const bySup = new Map();
        for (const c of withPending) {
            const key = c.supervisor_nombre || 'Sin supervisor asignado';
            if (!bySup.has(key)) {
                bySup.set(key, {
                    supervisor_nombre: key,
                    supervisor_email: c.supervisor_email || '',
                    contractors: []
                });
            }
            bySup.get(key).contractors.push(c);
        }

        const digests = Array.from(bySup.values()).map(g => {
            const totalVacios = g.contractors.reduce((a, c) => a + c.sin_docs, 0);
            const lines = g.contractors.map(c => `- ${c.full_name} (CC ${c.document_no || '—'}): ${c.sin_docs} exp. vacío(s) de ${c.expedientes_asignados} (${c.porcentaje_cumplimiento}% cumplimiento)`);
            const body = [
                `Estimado(a) ${g.supervisor_nombre},`,
                '',
                `Compartimos el resumen semanal de seguimiento documental para los contratistas bajo su supervisión que presentan expedientes pendientes de cargue (${totalVacios} expediente(s) vacío(s)):`,
                '',
                ...lines,
                '',
                'Agradecemos apoyar la carga de soportes en el Automatizador de Gestión Documental.',
                '',
                'Cordial saludo,',
                'Gestión Documental'
            ].join('\n');
            return { ...g, total_vacios: totalVacios, email_subject: `Seguimiento Documental Semanal — ${totalVacios} expediente(s) sin documentos`, email_body: body };
        }).sort((a, b) => b.total_vacios - a.total_vacios);

        res.json({ success: true, total_supervisors: digests.length, digests });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/supervisor-digest/excel', async (req, res) => {
    try {
        const list = (await queryPazYSalvoCandidates()).filter(x => x.sin_docs > 0);
        const rows = list.map((c, idx) => ({
            '#': idx + 1,
            Supervisor: c.supervisor_nombre,
            Contratista: c.full_name,
            Cedula: c.document_no,
            Contrato: c.contract_number,
            'Exp. Asignados': c.expedientes_asignados,
            'Con Docs': c.con_docs,
            'Vacíos Pendientes': c.sin_docs,
            '% Cumplimiento': `${c.porcentaje_cumplimiento}%`
        }));
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(rows.length ? rows : [{ Info: 'Todos al día (0 pendientes)' }]);
        xlsx.utils.book_append_sheet(wb, ws, 'Pendientes_Supervisores');
        const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const today = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Resumen_Supervisores_Pendientes_${today}.xlsx"`);
        res.send(buf);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// PILAR 6 · BACKUPS AUTOMÁTICOS POSTGRESQL
// ============================================================================
router.get('/backups/status', async (req, res) => {
    ensureBackupDir();
    try {
        let diskFiles = [];
        if (fs.existsSync(BACKUP_DIR)) {
            diskFiles = fs.readdirSync(BACKUP_DIR)
                .filter(f => /\.(sql\.gz|sql|zip)$/i.test(f))
                .map(f => {
                    const st = fs.statSync(path.join(BACKUP_DIR, f));
                    return { filename: f, size_bytes: st.size, created_at: st.mtime.toISOString() };
                })
                .sort((a, b) => b.created_at.localeCompare(a.created_at));
        }
        const logs = await pool.query('SELECT * FROM superadmin_backups_log ORDER BY created_at DESC LIMIT 20');
        res.json({
            success: true,
            backup_dir: BACKUP_DIR,
            running: backupRunning,
            disk: getDiskUsage('/mnt/almacen'),
            files: diskFiles,
            logs: logs.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/backups/run-now', async (req, res) => {
    const result = await runPostgresBackup(`Manual por ${req.user?.name || req.user?.username || 'Superadmin'}`);
    if (!result.ok) return res.status(500).json({ error: result.error });
    res.json({ success: true, ...result, message: `Respaldo generado: ${result.filename}` });
});

router.get('/backups/download/:filename', (req, res) => {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!/^sena_pg_[a-zA-Z0-9._-]+\.(sql\.gz|sql)$/.test(safeName)) {
        return res.status(400).json({ error: 'Nombre de archivo inválido.' });
    }
    const fullPath = path.join(BACKUP_DIR, safeName);
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'Archivo de respaldo no encontrado.' });
    res.download(fullPath, safeName);
});

module.exports = router;
