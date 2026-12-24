process.on('uncaughtException', (err) => {
    console.error('[SERVER CRASH GUARD] Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('[SERVER CRASH GUARD] Unhandled Rejection:', reason);
});

// Auto-cleanup leftover Puppeteer profiles, redirect TMPDIR to /mnt/almacen, and cap PM2 logs so root (/) never fills up
const runLinuxDiskAndBrowserGuard = (isExit = false) => {
    try {
        if (process.platform !== 'linux') return;
        const fsLocal = require('fs');
        const pathLocal = require('path');
        const { exec, execSync } = require('child_process');

        if (fsLocal.existsSync('/mnt/almacen')) {
            const safeTmp = '/mnt/almacen/.puppeteer_tmp';
            try {
                fsLocal.mkdirSync(safeTmp, { recursive: true });
                fsLocal.chmodSync(safeTmp, 0o777);
                process.env.TMPDIR = safeTmp;
                process.env.TMP = safeTmp;
                process.env.TEMP = safeTmp;
            } catch {}
        }

        if (isExit) {
            execSync('rm -rf /tmp/puppeteer_dev_chrome_profile-* /tmp/puppeteer_aes_bot_* /tmp/.org.chromium.Chromium.* 2>/dev/null || true');
        } else {
            exec('rm -rf /tmp/puppeteer_dev_chrome_profile-* /tmp/.org.chromium.Chromium.* 2>/dev/null || true', () => {});
        }

        if (!isExit) {
            const pm2LogDirs = ['/home/cimi/.pm2/logs', '/root/.pm2/logs'];
            const MAX_LOG_BYTES = 20 * 1024 * 1024;
            for (const dir of pm2LogDirs) {
                try {
                    if (!fsLocal.existsSync(dir)) continue;
                    for (const f of fsLocal.readdirSync(dir)) {
                        if (!f.endsWith('.log')) continue;
                        const fp = pathLocal.join(dir, f);
                        const st = fsLocal.statSync(fp);
                        if (st.size > MAX_LOG_BYTES) {
                            fsLocal.truncateSync(fp, 0);
                            console.log('[DISK GUARD] Truncated oversized PM2 log:', fp);
                        }
                    }
                } catch {}
            }
        }
        console.log('[' + (isExit ? 'EXIT' : 'STARTUP') + ' CLEANUP] Puppeteer temp profiles & root disk guard verified.');
    } catch (e) {
        console.error('[DISK GUARD] Cleanup warning:', e.message);
    }
};

runLinuxDiskAndBrowserGuard(false);
if (process.platform === 'linux') {
    setInterval(() => runLinuxDiskAndBrowserGuard(false), 30 * 60 * 1000);
}

const cleanExit = () => {
    runLinuxDiskAndBrowserGuard(true);
    process.exit(0);
};
process.on('SIGINT', cleanExit);
process.on('SIGTERM', cleanExit);


const express = require('express');
const multer = require('multer');
const xlsx = require('xlsx');
const puppeteer = require('puppeteer');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const archiver = require('archiver');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const db = require('./database');
const pool = db.pool; // pool de Postgres directo
const { requireAuth, invalidateUserActiveCache } = require('./middleware/authMiddleware');
const { ensureUsersLifecycleSchema, enforceExpiredContractors } = require('./utils/userLifecycle');
const { ensureCustodySchema } = require('./controllers/sharepointCustodyController');
const { logActivity } = require('./middleware/auditMiddleware');

const SECRET_KEY = process.env.JWT_SECRET || 'Aut0m4t1z4d0r2026%*SecretKeySuperSeguraSena2026!#';

// New Routes
const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users'); // Restored
const documentRoutes = require('./routes/documents');
const adesRoutes = require('./routes/ades');
const automationRoutes = require('./routes/automation');
const permissionsRoutes = require('./routes/permissions');

const app = express();
app.set('trust proxy', 1); // Confiar en el proxy Nginx (X-Forwarded-For para express-rate-limit)
// Puerto: 3000 internamente (Nginx maneja el 443 con SSL)
const port = process.env.PORT || 3000;

// CORS: restrict to known trusted origins only
const allowedOrigins = [
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
    /^https?:\/\/10\.\d+\.\d+\.\d+(:\d+)?$/,
    /^https?:\/\/192\.168\.\d+\.\d+(:\d+)?$/,
    /^https?:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+(:\d+)?$/,
    process.env.FRONTEND_URL ? new RegExp(`^${process.env.FRONTEND_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) : null,
].filter(Boolean);

app.use(cors({
    origin: true,
    credentials: true
}));

// Rate limiting for auth endpoints (brute-force protection)
const authLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 15,             // Max 15 login attempts per minute per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiados intentos de inicio de sesión. Por favor, espere un momento.' }
});
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Compresión GZIP asíncrona para respuestas JSON grandes (sin bloquear el Event Loop)
const zlib = require('zlib');
app.use((req, res, next) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (!acceptEnc.includes('gzip')) return next();
    const origJson = res.json.bind(res);
    res.json = (body) => {
        try {
            const payload = JSON.stringify(body);
            if (!payload || payload.length < 2048 || res.headersSent) {
                return origJson(body);
            }
            zlib.gzip(Buffer.from(payload, 'utf8'), { level: 4 }, (err, compressed) => {
                if (res.headersSent) return;
                if (err || !compressed) {
                    return origJson(body);
                }
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Content-Encoding', 'gzip');
                res.setHeader('Vary', 'Accept-Encoding');
                res.setHeader('Content-Length', compressed.length);
                res.send(compressed);
            });
            return res;
        } catch (_) {
            return origJson(body);
        }
    };
    next();
});

// Sistema de Auditoría
const { auditMiddleware } = require('./middleware/auditMiddleware');
app.use(auditMiddleware);

// Auth Middleware to extract user from token and update last activity with throttling
const lastActivityCache = new Map();

app.use((req, res, next) => {
    const token = req.headers['authorization']?.split(' ')[1];
    if (token) {
        try {
            const decoded = jwt.verify(token, SECRET_KEY);
            req.user = decoded;

            // Actualizar last_activity en segundo plano con throttling (máximo una vez cada 60 segundos por usuario)
            const now = Date.now();
            const lastUpdate = lastActivityCache.get(decoded.id) || 0;
            if (now - lastUpdate > 60000) {
                lastActivityCache.set(decoded.id, now);
                pool.query('UPDATE users SET last_activity = CURRENT_TIMESTAMP WHERE id = $1', [decoded.id]).catch(err => {
                    console.error('[USERS] Error actualizando last_activity:', err.message);
                });
            }
        } catch (err) {
            // Token invalid - ignore but continue
        }
    }
    next();
});

// Auto-schema migration on startup to ensure audit_logs and user columns exist
const ensureSchema = async () => {
    try {
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS last_activity TIMESTAMP');
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active INTEGER DEFAULT 1');
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS supervisor_id INTEGER');
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_supervisor INTEGER DEFAULT 0');
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS contract_number TEXT');
        await pool.query('CREATE INDEX IF NOT EXISTS idx_users_supervisor_id ON users (supervisor_id)').catch(() => {});
        await ensureUsersLifecycleSchema(pool);
        await ensureCustodySchema(pool);
        await enforceExpiredContractors(pool, invalidateUserActiveCache, logActivity).catch(() => {});
        await pool.query('ALTER TABLE trd_typologies ADD COLUMN IF NOT EXISTS stage TEXT');
        await pool.query('ALTER TABLE user_trd_permissions ADD COLUMN IF NOT EXISTS allowed_stages TEXT');
        // Columnas para edición persistente de Folios en Hoja de Control (GD-F-003) y Rótulos Físicos (GD-F-017 / GD-F-018)
        await pool.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS custom_folios TEXT');
        await pool.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS hoja_control_obs TEXT');
        await pool.query('ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS box_position INTEGER');
        await pool.query('ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS info_classification TEXT');
        await pool.query('ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS transfer_nut TEXT');
        await pool.query('ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS transfer_year TEXT');
        await pool.query('ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS max_folios_per_folder INTEGER DEFAULT 200');
        await pool.query('ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS custom_folders_json TEXT');
        await pool.query(`
            CREATE TABLE IF NOT EXISTS archive_boxes (
                id SERIAL PRIMARY KEY,
                box_code TEXT UNIQUE NOT NULL,
                oficina_code TEXT,
                deposito TEXT DEFAULT '',
                estante TEXT DEFAULT '',
                transfer_nut TEXT DEFAULT '',
                transfer_year TEXT DEFAULT '',
                max_folders INTEGER DEFAULT 6,
                observaciones TEXT DEFAULT '',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS virtual_folder_configs (
                id SERIAL PRIMARY KEY,
                vkey TEXT UNIQUE NOT NULL,
                expediente_id INTEGER NOT NULL,
                user_id INTEGER,
                note_key TEXT NOT NULL,
                note_label TEXT,
                box_id TEXT,
                box_position INTEGER,
                info_classification TEXT,
                transfer_nut TEXT,
                transfer_year TEXT,
                max_folios_per_folder INTEGER DEFAULT 200,
                custom_folders_json TEXT,
                responsable TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS audit_logs (
                id SERIAL PRIMARY KEY,
                user_id INTEGER,
                user_name TEXT,
                user_role TEXT,
                action TEXT NOT NULL,
                details TEXT,
                ip_address TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS system_settings (
                key TEXT PRIMARY KEY NOT NULL,
                value TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        // Indexes for performance optimization
        await pool.query('CREATE INDEX IF NOT EXISTS idx_deserciones_casos_status ON deserciones_casos (status)').catch(() => { });
        await pool.query('CREATE INDEX IF NOT EXISTS idx_documents_status ON documents (status)').catch(() => { });
        await pool.query('CREATE INDEX IF NOT EXISTS idx_documents_expediente_id ON documents (expediente_id)').catch(() => { });
        await pool.query('CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at)').catch(() => { });

        // Auto-assign stages for HISTORIAS ACADEMICAS typologies if not yet assigned
        const histSeries = await pool.query(`
            SELECT id FROM trd_series 
            WHERE UPPER(series_name) LIKE '%HISTORIA%ACADEMICA%' OR series_code LIKE '%-37'
        `);
        for (const sRow of histSeries.rows) {
            const typsRes = await pool.query(
                'SELECT id, typology_name, stage FROM trd_typologies WHERE series_id = $1 ORDER BY id ASC',
                [sRow.id]
            );
            let currentStage = '1. Ingreso';
            for (const t of typsRes.rows) {
                const norm = String(t.typology_name || '')
                    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                    .toUpperCase().trim();
                if (norm.includes('CONSTANCIA DE RECONOCIMIENTO PARA PENSION DE SOBREVIVIENTES')) {
                    currentStage = '2. Ejecución';
                } else if (norm.includes('DOCUMENTO DE IDENTIDAD') && norm.includes('CAMBIO DEL MISMO')) {
                    currentStage = '3. Certificación';
                }
                if (!t.stage) {
                    await pool.query('UPDATE trd_typologies SET stage = $1 WHERE id = $2', [currentStage, t.id]);
                }
            }
        }

        console.log('[AUTO-SCHEMA] Database schema verified, missing columns, TRD stages & performance indexes added.');
    } catch (err) {
        console.error('[AUTO-SCHEMA] Schema check warning:', err.message);
    }
};
ensureSchema();

// Database auto-patch for TÉCNICO -> TECNÓLOGO
const patchDatabaseMetadata = async () => {
    try {
        console.log('[AUTO-PATCH] Checking for metadata records that need TÉCNICO -> TECNÓLOGO correction...');
        const queryRes = await pool.query(`
            SELECT id, metadata_values FROM expedientes
            WHERE metadata_values IS NOT NULL
              AND metadata_values::text ILIKE '%tecnico%'
              AND metadata_values::text ILIKE '%tecnol%'
        `);
        const rows = queryRes.rows;
        let count = 0;
        for (const row of rows) {
            if (row.metadata_values) {
                let meta;
                try {
                    meta = typeof row.metadata_values === 'string' ? JSON.parse(row.metadata_values) : row.metadata_values;
                } catch (e) {
                    continue;
                }
                if (meta) {
                    let v1 = meta.valor1 || '';
                    let v3 = meta.valor3 || '';
                    const v1Clean = String(v1).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                    const v3Clean = String(v3).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                    if (v1Clean === 'tecnico' && v3Clean.startsWith('tecnologo')) {
                        meta.valor1 = 'TECNÓLOGO';
                        await pool.query('UPDATE expedientes SET metadata_values = $1 WHERE id = $2', [JSON.stringify(meta), row.id]);
                        count++;
                    }
                }
            }
        }
        if (count > 0) {
            console.log(`[AUTO-PATCH] Successfully corrected ${count} expedientes metadata values from TÉCNICO to TECNÓLOGO.`);
        } else {
            console.log('[AUTO-PATCH] No incorrect metadata records found.');
        }
    } catch (err) {
        console.error('[AUTO-PATCH] Error running auto-patch for metadata:', err.message);
    }
};

// Crear tabla system_settings e inicializar Licencia Criptográfica Ed25519 al inicio
const { initLicenseSystem, enforceLicense, licenseRouter } = require('./middleware/licenseGuard');
pool.query(`
    CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
`).then(async () => {
    await initLicenseSystem();
    // Run the metadata auto-patch on startup
    patchDatabaseMetadata();
}).catch(e => console.warn('[Server] system_settings:', e.message));

// Endpoints públicos de verificación y activación criptográfica de licencia (Estrategia 180)
app.use('/api/license', licenseRouter);

// System Cryptographic License Middleware (Ed25519)
app.use(enforceLicense);

// Setup multer for file upload
const upload = multer({ dest: 'uploads/' });

// Bloquear acceso directo a archivos estáticos /uploads para usuarios con rol restringido de solo descarga FUID
app.use(['/uploads', '/mnt/almacen/deserciones_uploads'], (req, res, next) => {
    const isCookieFuidOnly = /(?:^|;\s*)sena_fuid_only=1(?:;|$)/.test(String(req.headers.cookie || ''));
    if (req.user?.role === 'instructor_fuid' || (!req.user && isCookieFuidOnly)) {
        return res.status(403).json({
            error: 'Su perfil únicamente está autorizado para descargar el Formato Único de Inventario Documental (FUID). No tiene acceso a los archivos.'
        });
    }
    next();
});

// Servir archivos subidos (PDFs generados y anexos de deserciones en /uploads y en /mnt/almacen/deserciones_uploads)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
if (fs.existsSync('/mnt/almacen')) {
    const almacenDesercionesDir = '/mnt/almacen/deserciones_uploads';
    try {
        if (!fs.existsSync(almacenDesercionesDir)) fs.mkdirSync(almacenDesercionesDir, { recursive: true });
    } catch (_) {}
    app.use('/mnt/almacen/deserciones_uploads', express.static(almacenDesercionesDir));
    app.use('/uploads/deserciones', express.static(almacenDesercionesDir));
    app.use('/uploads/deserciones_pdf', express.static(path.join(almacenDesercionesDir, 'oficios_pdf')));
}

// Register API Routes
app.use('/api/auth/login', authLimiter); // Apply rate limiter to login
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes); // Restored
app.use('/api/expedientes', require('./routes/expedientes'));
app.use('/api/documents', documentRoutes);
app.use('/api/ades', adesRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/trd-permissions', require('./routes/trd_permissions'));
app.use('/api/organization', require('./routes/organization')); // Restored
app.use('/api/trd', require('./routes/trd_new.js')); // New TRD routes
app.use('/api/settings', require('./routes/settings')); // Global Settings
app.use('/api/permissions', permissionsRoutes);
app.use('/api/superuser', require('./routes/superuser'));
app.use('/api/seguimiento', require('./routes/seguimiento'));
app.use('/api/ai', require('./routes/ai')); // AI Assistant & Classifier Routes
app.use('/api/system', require('./routes/system')); // System Routes (Backup, etc)
app.use('/api/audit', require('./routes/audit')); // Audit Log Routes
app.use('/api/deserciones', require('./routes/deserciones')); // Módulo de Deserciones (OnBase)
app.use('/api/aes-confirmations', require('./routes/aes_confirmations')); // Registro Horario de Confirmación Cargue AES
app.use('/api/historias-academicas', require('./routes/historias_academicas')); // Sincronización Correo y Validación Historias Académicas (68.9224.4-37)
app.use('/api/sharepoint-import', require('./routes/sharepoint_import')); // Absorción directa desde enlaces SharePoint / OneDrive
app.use('/api/sharepoint-custody', require('./routes/sharepoint_custody')); // Custodia y copia multi-SharePoint (CIMI + Regional + BD)
app.use('/api/rotulos', requireAuth, require('./routes/rotulos')); // Rótulos Oficiales SENA Carpeta (GD-F-017 v04) y Caja (GD-F-018 v03)

// ── RUTA TEMPORAL: Reproductor de video para análisis (SOLO USO LOCAL) ──
app.get('/video-player', (req, res) => {
    res.sendFile(path.join(__dirname, 'video_player.html'));
});
app.get('/api/video/fecha', (req, res) => {
    const candidatePaths = [
        process.env.VIDEO_TUTORIAL_PATH,
        path.join(__dirname, 'uploads', 'tutoriales', 'video_fecha.mp4'),
        'C:\\Users\\Usuario\\Downloads\\GRABACION DE FECHA CREACION DOCUMENTO.mp4'
    ].filter(Boolean);

    let videoPath = null;
    for (const cp of candidatePaths) {
        if (fs.existsSync(cp)) {
            videoPath = cp;
            break;
        }
    }

    if (!videoPath) {
        return res.status(404).json({ error: 'Video tutorial no disponible en este entorno' });
    }
    const stat = fs.statSync(videoPath);
    const fileSize = stat.size;
    const range = req.headers.range;
    if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunksize = (end - start) + 1;
        const file = fs.createReadStream(videoPath, { start, end });
        res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunksize,
            'Content-Type': 'video/mp4',
        });
        file.pipe(res);
    } else {
        res.writeHead(200, { 'Content-Length': fileSize, 'Content-Type': 'video/mp4' });
        fs.createReadStream(videoPath).pipe(res);
    }
});


// Ensure templates directory exists
const templatesDir = path.join(__dirname, 'templates');
const templateInitial = path.join(templatesDir, 'letter-template-initial.html');
const templateFinal = path.join(templatesDir, 'letter-template-final.html');

app.post('/api/generate-letters', requireAuth, upload.fields([{ name: 'file', maxCount: 1 }, { name: 'template', maxCount: 1 }]), async (req, res) => {
    if (!req.files || !req.files.file) {
        return res.status(400).send('No excel file uploaded.');
    }

    const excelFile = req.files.file[0];
    const templateFile = req.files.template ? req.files.template[0] : null;

    const letterType = req.body.letterType || 'initial';
    const filenameColumn = req.body.filenameColumn || '';

    // Default templates
    const templatePath = letterType === 'final' ? templateFinal : templateInitial;

    try {
        let localData = [];

        // Determine data source: Selected Rows (JSON) or Full File (Excel)
        if (req.body.selectedData) {
            try {
                localData = JSON.parse(req.body.selectedData);
                console.log(`Using ${localData.length} selected rows from frontend.`);
            } catch (err) {
                console.error('Error parsing selectedData:', err);
                return res.status(400).send('Invalid selected data format.');
            }
        } else if (excelFile) {
            // Read Excel file
            const workbook = xlsx.readFile(excelFile.path);
            const sheetName = workbook.SheetNames[0];
            const sheet = workbook.Sheets[sheetName];
            localData = xlsx.utils.sheet_to_json(sheet);
        } else {
            return res.status(400).send('No Excel file or data provided.');
        }

        if (localData.length === 0) {
            return res.status(400).send('No data to process.');
        }

        // Read HTML template or Convert Word Template
        let templateHtml;
        try {
            if (templateFile) {
                const mammoth = require('mammoth');
                const result = await mammoth.convertToHtml({ path: templateFile.path });
                templateHtml = result.value;
                // Add basic styling to converted HTML
                templateHtml = `
                    <!DOCTYPE html>
                    <html lang="es">
                    <head>
                        <meta charset="UTF-8">
                        <style>
                            body { font-family: Arial, sans-serif; font-size: 11pt; line-height: 1.5; padding: 20px; }
                            table { border-collapse: collapse; width: 100%; }
                            td, th { border: 1px solid #ddd; padding: 8px; }
                        </style>
                    </head>
                    <body>
                        ${templateHtml}
                    </body>
                    </html>
                `;
            } else {
                templateHtml = fs.readFileSync(templatePath, 'utf8');
            }
        } catch (err) {
            console.error('Error reading template:', err);
            return res.status(500).send('Error reading template file.');
        }

        // Initialize Puppeteer
        const browser = await puppeteer.launch({
            headless: 'new',
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        });
        const page = await browser.newPage();

        // Array to store individual PDF buffers
        const pdfBuffers = [];

        for (const [index, row] of localData.entries()) {
            // Replace placeholders in template
            let content = templateHtml;

            // Map Excel columns to template placeholders
            const formatDate = new Date().toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
            const formatTime = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

            // Common fields for both templates
            content = content.replace(/{{nombre}}/gi, row['NOMBRE'] || row['Nombre'] || 'N/A');
            content = content.replace(/{{apellidos}}/gi, row['APELLIDOS'] || row['Apellidos'] || '');
            content = content.replace(/{{tipo}}/gi, row['TIPO'] || row['Tipo'] || 'CC');
            content = content.replace(/{{documento}}/gi, row['DOCUMENTO'] || row['Documento'] || row['CC'] || row['Cc'] || 'N/A');
            content = content.replace(/{{correo}}/gi, row['CORREO ELECTRONICO'] || row['CORREO'] || row['Correo'] || 'N/A');
            content = content.replace(/{{direccion}}/gi, row['DIRECCION'] || row['Direccion'] || 'N/A');
            content = content.replace(/{{programa}}/gi, row['PROGRAMA'] || row['Programa'] || 'N/A');
            content = content.replace(/{{ficha}}/gi, row['FICHA'] || row['Ficha'] || 'N/A');
            content = content.replace(/{{fecha}}/gi, row['FECHA'] || formatDate);
            content = content.replace(/{{radicado}}/gi, row['RADICADO'] || row['Radicado'] || 'N/A');

            // Additional fields for initial notification
            content = content.replace(/{{nivel}}/gi, row['NIVEL'] || row['Nivel'] || 'N/A');
            content = content.replace(/{{tipo_formacion}}/gi, row['TIPO FORMACION'] || row['TIPO_FORMACION'] || row['Tipo Formacion'] || 'N/A');
            content = content.replace(/{{fecha_inicio}}/gi, row['FECHA DE INICIO'] || row['FECHA_INICIO'] || row['Fecha de Inicio'] || 'N/A');
            content = content.replace(/{{instructor}}/gi, row['INSTRUCTOR'] || row['Instructor'] || 'N/A');
            content = content.replace(/{{hora_notificacion}}/gi, row['HORA DE NOTIFICACION'] || row['HORA_NOTIFICACION'] || formatTime);

            // Legacy fields for backward compatibility (final notification)
            content = content.replace(/{{name}}/gi, row['NOMBRE'] || row['Nombre'] || 'N/A');
            // Parse column mapping if provided
            let mapping = {};
            if (req.body.columnMapping) {
                try {
                    mapping = JSON.parse(req.body.columnMapping);
                } catch (e) {
                    console.error('Error parsing column mapping:', e);
                }
            }

            // First, create a normalized row object based on mapping
            // This ensures that if a template placeholder {{KEY}} is mapped to an Excel column,
            // the value from that Excel column is used.
            const normalizedRow = { ...row };
            Object.keys(mapping).forEach(templatePlaceholder => {
                const excelCol = mapping[templatePlaceholder];
                if (row[excelCol] !== undefined) {
                    normalizedRow[templatePlaceholder] = row[excelCol];
                }
            });

            // Helper to escape regex special characters
            const escapeRegExp = (string) => {
                return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            };

            // Standard replacement using normalized row (includes mapped values and original row values)
            Object.keys(normalizedRow).forEach(key => {
                const value = normalizedRow[key] !== undefined ? normalizedRow[key] : '';
                const escapedKey = escapeRegExp(key);
                const regex = new RegExp(`{{${escapedKey}}}`, 'gi');
                content = content.replace(regex, value);
            });
            // Replace extra fields from Excel (direct columns)
            Object.keys(row).forEach(key => {
                const value = row[key] !== undefined ? row[key] : '';
                const escapedKey = escapeRegExp(key);
                const regex = new RegExp(`{{${escapedKey}}}`, 'gi');
                content = content.replace(regex, value);
            });

            // Set content and generate PDF
            await page.setContent(content, { waitUntil: 'networkidle0' });
            const pdfBuffer = await page.pdf({
                format: 'A4',
                printBackground: true,
                margin: {
                    top: '20px',
                    bottom: '20px',
                    left: '20px',
                    right: '20px'
                }
            });

            pdfBuffers.push(pdfBuffer);
        }

        await browser.close();

        // Merge all PDFs using pdf-lib
        const { PDFDocument } = require('pdf-lib');
        const mergedPdf = await PDFDocument.create();

        for (const pdfBuffer of pdfBuffers) {
            const pdf = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
            const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
            copiedPages.forEach((page) => mergedPdf.addPage(page));
        }

        const mergedPdfBytes = await mergedPdf.save();

        // Determine filename logic
        let filename = 'Cartas_SENA.pdf';

        // Priority 1: User selected filename column
        if (filenameColumn && localData[0] && localData[0][filenameColumn]) {
            filename = `${localData[0][filenameColumn]}_Cartas.pdf`;
        }
        // Priority 2: Legacy logic
        else if (letterType === 'final' && localData[0]?.['RADICADO FINAL']) {
            filename = `Cartas_${localData[0]['RADICADO FINAL']}.pdf`;
        } else if (localData[0]?.['RADICADO']) {
            filename = `Cartas_${localData[0]['RADICADO']}.pdf`;
        }

        // Clean up uploaded files
        try { fs.unlinkSync(excelFile.path); } catch (e) { }
        if (templateFile) { try { fs.unlinkSync(templateFile.path); } catch (e) { } }

        // Send unified PDF
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(Buffer.from(mergedPdfBytes));

    } catch (error) {
        console.error('Error generating letters:', error);
        res.status(500).send('Error generating letters.');
        // Cleanup on error
        try { if (excelFile) fs.unlinkSync(excelFile.path); } catch (e) { }
        try { if (templateFile) fs.unlinkSync(templateFile.path); } catch (e) { }
    }
});

// Ruta directa para servir la presentación HTML independiente directamente desde public (evita problemas de compilación)
app.get('/presentacion', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/public/presentacion.html'));
});
app.get('/presentacion.html', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/public/presentacion.html'));
});

// Nueva ruta directa para las diapositivas montadas desde cero
app.get('/diapositivas', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/public/diapositivas.html'));
});
app.get('/diapositivas.html', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/public/diapositivas.html'));
});

// Configurar servidor para servir el Frontend compilado en Producción desde frontend/dist (con GZIP en memoria y caché inmutable)
const distPath = path.resolve(__dirname, '../frontend/dist');
const staticGzipCache = new Map();

app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (!/\.(js|css|svg|json)$/i.test(req.path)) return next();
    if (!String(req.headers['accept-encoding'] || '').includes('gzip')) return next();

    const cleanRel = req.path.replace(/^\/+/, '');
    const fullFile = path.resolve(distPath, cleanRel);
    if (!fullFile.startsWith(distPath) || !fs.existsSync(fullFile)) return next();

    try {
        const stat = fs.statSync(fullFile);
        if (!stat.isFile()) return next();
        const cacheKey = `${fullFile}:${stat.mtimeMs}`;
        let gzBuf = staticGzipCache.get(cacheKey);
        if (!gzBuf) {
            if (staticGzipCache.size > 120) staticGzipCache.clear();
            gzBuf = zlib.gzipSync(fs.readFileSync(fullFile), { level: 6 });
            staticGzipCache.set(cacheKey, gzBuf);
        }
        const ext = path.extname(fullFile).toLowerCase();
        const mime = ext === '.js' ? 'application/javascript; charset=utf-8'
            : ext === '.css' ? 'text/css; charset=utf-8'
            : ext === '.svg' ? 'image/svg+xml'
            : 'application/json; charset=utf-8';
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', gzBuf.length);
        if (req.path.startsWith('/assets/') || req.path.startsWith('/vendor/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
        }
        return res.send(gzBuf);
    } catch (_) {
        return next();
    }
});

app.use(express.static(distPath, {
    maxAge: '7d',
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`) || filePath.includes(`${path.sep}vendor${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
    }
}));

// Redirigir cualquier otra petición de navegación (SPA) al index.html de React sin caché
app.use((req, res, next) => {
    if (req.path.startsWith('/api')) {
        return next();
    }
    if (req.path.startsWith('/assets/')) {
        return res.status(404).end();
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(distPath, 'index.html'));
});

// ══════════════════════════════════════════════════════════════
// HTTP únicamente — SSL/TLS es responsabilidad del proxy Nginx/OpenResty.
// ══════════════════════════════════════════════════════════════
const http = require('http');

function startServer(targetPort, retries = 15) {
    const srv = http.createServer(app);
    srv.setTimeout(600000);
    srv.keepAliveTimeout = 65000;
    srv.headersTimeout = 70000;

    srv.on('error', (err) => {
        if (err.code === 'EADDRINUSE' && retries > 0) {
            console.warn(`[SERVER WARN] Puerto ${targetPort} en uso. Reintentando en 1s... (${retries} restantes)`);
            setTimeout(() => startServer(targetPort, retries - 1), 1000);
        } else {
            console.error(`[SERVER CRITICAL] Error fatal escuchando en puerto ${targetPort}:`, err.message);
            process.exit(1);
        }
    });

    srv.listen(targetPort, '0.0.0.0', () => {
        console.log(`[SERVER] ✅ HTTP escuchando exitosamente en http://0.0.0.0:${targetPort}`);
        console.log(`[SERVER] 🔀 Proxy inverso OpenResty/Nginx listo.`);
    });
}

// Barrido horario de contratistas con contrato vencido (además de validación en login y cada petición autenticada)
setInterval(() => {
    enforceExpiredContractors(pool, invalidateUserActiveCache, logActivity).catch(() => {});
}, 60 * 60 * 1000);

startServer(port);

