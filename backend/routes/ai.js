const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const router = express.Router();
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { PDFParse } = require('pdf-parse');
const multer = require('multer');
const { requireAuth } = require('../middleware/authMiddleware');
const db = require('../database');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 35 * 1024 * 1024 } });

// ── Cascada inteligente de modelos Gemini (evita bloqueos de 12h por 429/503) ──
const GEMINI_MODEL_CASCADE = ['gemini-2.5-flash', 'gemini-2.0-flash-lite', 'gemini-flash-latest'];
const modelCooldownUntil = new Map(); // modelName -> timestamp ms
let lastGeminiKeyHash = '';

const typologyCache = new Map();
const TYPOLOGY_CACHE_TTL_MS = 60 * 1000;

const classifyMd5Cache = new Map(); // `${md5}_${subserie}` -> { ts, payload }
const CLASSIFY_MD5_CACHE_MAX = 2000;
const CLASSIFY_MD5_TTL_MS = 6 * 60 * 60 * 1000;

const getPgPool = () => db.pool || require('../database_pg').pool;

const LOCAL_CLASSIFY_STOPWORDS = new Set([
    'DEL', 'LOS', 'LAS', 'POR', 'PARA', 'CON', 'SIN', 'UNA', 'UNO', 'QUE', 'PDF', 'DOC', 'DOCX',
    'XLS', 'XLSX', 'PNG', 'JPG', 'DOCUMENTO', 'ARCHIVO', 'COPIA', 'FORMATO', 'GENERAL', 'SENA', 'CIMI'
]);

const MONTHS_ES = {
    enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06',
    julio: '07', agosto: '08', septiembre: '09', setiembre: '09', octubre: '10', noviembre: '11', diciembre: '12'
};

const normalizeText = (text) => String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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

function detectDocumentId(filename, text) {
    const hay = `${filename || ''} ${String(text || '').slice(0, 3000)}`;
    const m = hay.match(/(?:CC|C\.C\.|TI|T\.I\.|PPT|CE|C[eé]dula|Identificaci[oó]n)[:\s#.-]*(\d{6,11})/i)
        || String(filename || '').match(/\b(\d{7,11})\b/);
    return m ? m[1] : '';
}

function buildSuggestedAesName(typology, docId, originalFilename) {
    if (typology && typology !== 'Desconocida') {
        if (docId) return `${typology} - ${docId}`;
        return typology;
    }
    return path.basename(String(originalFilename || 'documento'), path.extname(String(originalFilename || ''))).trim();
}

function isQuotaOrBusyError(err) {
    const msg = String(err?.message || '');
    return err?.status === 429 || err?.status === 503 || /429|503|Quota exceeded|Too Many Requests|Service Unavailable|high demand/i.test(msg);
}

function parseModelCooldownMs(err) {
    const status = err?.status;
    if (status === 503 || /503|high demand|Service Unavailable/i.test(String(err?.message || ''))) {
        return 3 * 60 * 1000; // 3 min si es saturación temporal
    }
    return 15 * 60 * 1000; // 15 min por modelo (no 12h globales)
}

async function getGenAIInstance() {
    let apiKey = process.env.GEMINI_API_KEY || null;
    try {
        const pgPool = getPgPool();
        const result = await pgPool.query("SELECT value FROM system_settings WHERE key = 'gemini_api_key'");
        const dbKey = result.rows[0]?.value;
        if (dbKey && dbKey.trim().length > 0) apiKey = dbKey.trim();
    } catch (_) {}

    if (apiKey && apiKey.trim().length > 0) {
        const cleanKey = apiKey.trim();
        const keyHash = crypto.createHash('sha256').update(cleanKey).digest('hex');
        if (keyHash !== lastGeminiKeyHash) {
            lastGeminiKeyHash = keyHash;
            modelCooldownUntil.clear();
        }
        return new GoogleGenerativeAI(cleanKey);
    }
    return null;
}

async function generateWithCascade(activeGenAI, contents, options = {}) {
    if (!activeGenAI) return { ok: false, reason: 'NO_API_KEY' };
    const now = Date.now();
    let lastErr = null;
    for (const modelName of GEMINI_MODEL_CASCADE) {
        const blockedUntil = modelCooldownUntil.get(modelName) || 0;
        if (now < blockedUntil) continue;
        try {
            const cfg = { model: modelName };
            if (options.json) cfg.generationConfig = { responseMimeType: 'application/json' };
            const model = activeGenAI.getGenerativeModel(cfg);
            const result = await model.generateContent(contents);
            const text = result.response.text().trim();
            return { ok: true, text, model: modelName };
        } catch (err) {
            lastErr = err;
            if (isQuotaOrBusyError(err)) {
                modelCooldownUntil.set(modelName, Date.now() + parseModelCooldownMs(err));
                console.warn(`[AI CASCADE] ${modelName} en enfriamiento temporal (${err.status || 'busy'}). Probando siguiente modelo...`);
                continue;
            }
            console.warn(`[AI CASCADE] ${modelName} error:`, err.message);
        }
    }
    return { ok: false, reason: lastErr ? lastErr.message : 'ALL_MODELS_COOLDOWN' };
}

function classifyDocumentLocally(filename, extractedText, tipologiasList) {
    const fecha_detectada = detectDateFromText(`${filename} ${extractedText}`);
    const documento_id = detectDocumentId(filename, extractedText);

    if (!Array.isArray(tipologiasList) || tipologiasList.length === 0) {
        return {
            tipologia_sugerida: 'Desconocida',
            confianza: 0,
            razon: 'Sin catálogo TRD cargado para esta subserie.',
            source: 'local_hybrid',
            fecha_detectada,
            documento_id,
            nombre_sugerido_aes: buildSuggestedAesName('Desconocida', documento_id, filename)
        };
    }

    const normFile = normalizeText(filename);
    const normText = normalizeText(String(extractedText || '').substring(0, 4500));

    // Reglas rápidas de alta precisión para patrones SENA frecuentes
    const quickRules = [
        { re: /\bCOPIA\s*(DE\s*)?(CC|CEDULA|TI|DOCUMENTO\s*DE\s*IDENTIDAD)\b|\bCEDULA\s*DE\s*CIUDADANIA\b/, kw: ['IDENTIDAD', 'CEDULA', 'DOCUMENTO'] },
        { re: /\bRUT\b|REGISTRO\s*UNICO\s*TRIBUTARIO/, kw: ['RUT', 'TRIBUTARIO'] },
        { re: /\bCERTIFICACI[OÓ]N\s*LABORAL|\bCONSTANCIA\s*LABORAL|\bEXPERIENCIA\s*LABORAL|\bCL\./, kw: ['LABORAL', 'EXPERIENCIA'] },
        { re: /\bACTA\s*DE\s*APERTURA/, kw: ['APERTURA'] },
        { re: /\bACTA\s*DE\s*CIERRE/, kw: ['CIERRE'] },
        { re: /\bINFORME\s*DE\s*VERIFICACI[OÓ]N/, kw: ['VERIFICACION', 'FINAL'] },
        { re: /\bACEPTACI[OÓ]N\s*TYC|\bTERMINOS\s*Y\s*CONDICIONES/, kw: ['TERMINOS', 'CONDICIONES', 'ACEPTACION'] },
        { re: /\bREPORTE\s*DE\s*INSCRITOS/, kw: ['INSCRITOS'] },
        { re: /\bVALORACIONES\s*CANDIDATO/, kw: ['VALORACIONES'] },
        { re: /\bCOMUNICACI[OÓ]N\s*RV|NOVEDADES\s*DEL\s*CANDIDATO/, kw: ['NOVEDADES', 'COMUNICACION'] },
        { re: /\bSELECCI[OÓ]N\s*DE\s*ETAPA\s*PRODUCTIVA/, kw: ['ETAPA', 'PRODUCTIVA'] },
        { re: /\bSEGURIDAD\s*SOCIAL|\bPLANILLA\s*(PILA|EPS|ARL)/, kw: ['SEGURIDAD', 'SOCIAL', 'PLANILLA'] },
        { re: /\bINFORME\s*DE\s*(GESTION|ACTIVIDADES|SUPERVISION)/, kw: ['INFORME', 'ACTIVIDADES', 'GESTION'] },
    ];

    let bestTyp = null;
    let bestScore = 0;

    for (const typ of tipologiasList) {
        const normTyp = normalizeText(typ);
        if (!normTyp) continue;
        let score = 0;

        if (normFile.includes(normTyp)) score += 12;
        if (normText && normText.includes(normTyp)) score += 6;

        const tokens = normTyp.split(' ').filter(tok => tok.length >= 3 && !LOCAL_CLASSIFY_STOPWORDS.has(tok));
        let tokenHits = 0;
        for (const tok of tokens) {
            const re = new RegExp(`\\b${tok}\\b`);
            if (re.test(normFile)) { score += 4; tokenHits++; }
            else if (normFile.includes(tok)) { score += 2; tokenHits++; }
            if (normText && re.test(normText)) { score += 2; tokenHits++; }
        }
        if (tokens.length > 0 && tokenHits / tokens.length >= 0.7) score += 5;

        for (const rule of quickRules) {
            if (rule.re.test(normFile) || rule.re.test(normText)) {
                const matchCount = rule.kw.filter(k => normTyp.includes(k)).length;
                if (matchCount >= Math.min(2, rule.kw.length)) score += 8;
                else if (matchCount >= 1) score += 3;
            }
        }

        if (score > bestScore) {
            bestScore = score;
            bestTyp = typ;
        }
    }

    if (bestTyp && bestScore > 0) {
        const conf = Math.min(94, Math.max(52, 48 + bestScore * 4));
        return {
            tipologia_sugerida: bestTyp,
            confianza: conf,
            razon: conf >= 82
                ? 'Clasificación instantánea por patrón TRD oficial y texto documental.'
                : 'Clasificación rápida local por coincidencia léxica en nombre/texto.',
            source: 'local_hybrid',
            fecha_detectada,
            documento_id,
            nombre_sugerido_aes: buildSuggestedAesName(bestTyp, documento_id, filename)
        };
    }

    return {
        tipologia_sugerida: 'Desconocida',
        confianza: 0,
        razon: 'Sin coincidencia automática local.',
        source: 'local_hybrid',
        fecha_detectada,
        documento_id,
        nombre_sugerido_aes: buildSuggestedAesName('Desconocida', documento_id, filename)
    };
}

// ── Aprendizaje ligero desde documentos ya clasificados en PostgreSQL ────────
async function lookupHistoricalTypology(filename, subserie) {
    try {
        const pgPool = getPgPool();
        const baseClean = normalizeText(path.basename(String(filename || ''), path.extname(String(filename || ''))))
            .replace(/\b\d+\b/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        const firstTokens = baseClean.split(' ').filter(t => t.length >= 4 && !LOCAL_CLASSIFY_STOPWORDS.has(t)).slice(0, 2);
        if (firstTokens.length === 0) return null;

        const likePattern = `%${firstTokens.join('%')}%`;
        const params = [likePattern];
        let subSql = '';
        if (subserie && subserie.trim()) {
            params.push(`%${subserie.trim()}%`);
            subSql = `AND e.subserie ILIKE $2`;
        }
        const rs = await pgPool.query(
            `SELECT d.typology_name, COUNT(*)::int AS freq
             FROM documents d
             JOIN expedientes e ON e.id = d.expediente_id
             WHERE d.typology_name IS NOT NULL AND d.typology_name <> ''
               AND UPPER(d.filename) LIKE $1
               ${subSql}
             GROUP BY d.typology_name
             ORDER BY freq DESC
             LIMIT 1`,
            params
        );
        if (rs.rows.length > 0 && rs.rows[0].freq >= 2) {
            return { typology: rs.rows[0].typology_name, freq: rs.rows[0].freq };
        }
    } catch (_) {}
    return null;
}

// ── Contexto en vivo de PostgreSQL respetando estrictamente el rol ───────────
async function buildLiveDbContext(user, message) {
    const pgPool = getPgPool();
    const role = user?.role || 'user';
    const uid = Number(user?.id) || 0;
    const isAdmin = role === 'admin' || role === 'superadmin';
    const isSupervisor = Number(user?.is_supervisor) === 1;

    const actions = [];
    const lines = [];

    // Construir filtro SQL según alcance del usuario
    let expWhere = '1=1';
    const expParams = [];
    let scopeLabel = 'Global del Sistema';

    if (!isAdmin) {
        if (isSupervisor) {
            expParams.push(uid);
            expWhere = `EXISTS (
                SELECT 1 FROM expediente_assignments ea
                LEFT JOIN users u ON u.id = ea.user_id
                WHERE ea.expediente_id = e.id AND (ea.user_id = $1 OR u.supervisor_id = $1)
            )`;
            scopeLabel = 'Tu Equipo Supervisado + Propios';
        } else {
            expParams.push(uid);
            expWhere = `EXISTS (SELECT 1 FROM expediente_assignments ea WHERE ea.expediente_id = e.id AND ea.user_id = $1)`;
            scopeLabel = 'Solo Expedientes Asignados a Ti';
        }
    }

    try {
        const kpiRes = await pgPool.query(`
            SELECT
                COUNT(*)::int AS total_exp,
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id))::int AS con_docs,
                COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = e.id))::int AS sin_docs,
                COUNT(*) FILTER (WHERE NULLIF(TRIM(e.expediente_code), '') IS NULL)::int AS sin_codigo
            FROM expedientes e
            WHERE ${expWhere}
        `, expParams);

        const docRes = await pgPool.query(`
            SELECT
                COUNT(d.id)::int AS total_pdfs,
                COUNT(d.id) FILTER (WHERE d.status = 'Cargado')::int AS en_aes,
                COUNT(d.id) FILTER (WHERE d.status <> 'Cargado' OR d.status IS NULL)::int AS pendientes_aes,
                COUNT(d.id) FILTER (WHERE COALESCE(d.onbase_verified, 0) > 0)::int AS verificados_ok,
                COUNT(d.id) FILTER (WHERE d.status = 'Cargado' AND d.load_date::date = CURRENT_DATE)::int AS cargados_hoy
            FROM documents d
            JOIN expedientes e ON e.id = d.expediente_id
            WHERE ${expWhere}
        `, expParams);

        const k = kpiRes.rows[0] || {};
        const d = docRes.rows[0] || {};
        const pctCob = k.total_exp > 0 ? ((k.con_docs / k.total_exp) * 100).toFixed(1) : '0.0';
        const pctAes = d.total_pdfs > 0 ? ((d.en_aes / d.total_pdfs) * 100).toFixed(1) : '0.0';

        lines.push(`**Alcance:** ${scopeLabel}`);
        lines.push(`- **Expedientes:** ${(k.total_exp || 0).toLocaleString('es-CO')} totales (**${(k.con_docs || 0).toLocaleString('es-CO')}** con docs · **${(k.sin_docs || 0).toLocaleString('es-CO')}** vacíos · ${pctCob}% cobertura · ${(k.sin_codigo || 0).toLocaleString('es-CO')} sin código AES)`);
        lines.push(`- **Documentos PDF:** ${(d.total_pdfs || 0).toLocaleString('es-CO')} totales (**${(d.en_aes || 0).toLocaleString('es-CO')}** en AES · **${(d.pendientes_aes || 0).toLocaleString('es-CO')}** pendientes · **${(d.verificados_ok || 0).toLocaleString('es-CO')}** verificados OK · **+${(d.cargados_hoy || 0).toLocaleString('es-CO')}** cargados hoy · ${pctAes}% avance AES)`);

        // Detectar consulta específica de expediente (2026EX-...), cédula o ficha
        const codeMatch = String(message || '').match(/\b(20\d{2}EX-\d{3,8})\b/i);
        const numMatch = !codeMatch ? String(message || '').match(/\b(\d{6,11})\b/) : null;

        if (codeMatch || numMatch) {
            const term = codeMatch ? codeMatch[1].toUpperCase() : numMatch[1];
            const searchParams = [...expParams, `%${term}%`];
            const pIdx = searchParams.length;
            const found = await pgPool.query(`
                SELECT e.id, e.expediente_code, e.title, e.subserie,
                       COUNT(d.id)::int AS total_docs,
                       COUNT(d.id) FILTER (WHERE d.status = 'Cargado')::int AS docs_aes,
                       COUNT(d.id) FILTER (WHERE COALESCE(d.onbase_verified, 0) > 0)::int AS docs_verif
                FROM expedientes e
                LEFT JOIN documents d ON d.expediente_id = e.id
                WHERE (${expWhere})
                  AND (UPPER(COALESCE(e.expediente_code,'')) LIKE $${pIdx}
                       OR UPPER(COALESCE(e.title,'')) LIKE $${pIdx}
                       OR COALESCE(e.metadata_values::text,'') LIKE $${pIdx})
                GROUP BY e.id, e.expediente_code, e.title, e.subserie
                ORDER BY e.id DESC
                LIMIT 5
            `, searchParams);

            if (found.rows.length > 0) {
                lines.push(`\n**Expedientes encontrados para \`${term}\`:**`);
                for (const row of found.rows) {
                    const st = row.total_docs === 0 ? 'Vacío (0 PDFs)' : (row.docs_aes >= row.total_docs ? '100% en AES' : `${row.docs_aes}/${row.total_docs} en AES`);
                    lines.push(`- \`${row.expediente_code || `ID #${row.id}`}\` — ${row.title} (${row.subserie || 'Sin TRD'}) · **${st}** · Verificados: ${row.docs_verif}`);
                }
                actions.push({ label: `Abrir "${term}" en Gestión Documental`, path: `/documents?search=${encodeURIComponent(term)}` });
            } else {
                lines.push(`\nNo se encontraron expedientes dentro de tu alcance para \`${term}\`.`);
            }
        }

        // Top vacíos o atrasados si pregunta por pendientes/vacíos/equipo/paz y salvo
        if (/vac[ií]o|pendient|falta|atrasad|equipo|contratista|paz y salvo/i.test(String(message || ''))) {
            if (isAdmin || isSupervisor) {
                const topParams = isAdmin ? [] : [uid];
                const topWhere = isAdmin ? `u.role != 'superadmin'` : `u.supervisor_id = $1`;
                const topRes = await pgPool.query(`
                    SELECT u.full_name,
                           COUNT(DISTINCT ea.expediente_id) FILTER (
                             WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = ea.expediente_id)
                           )::int AS vacios
                    FROM users u
                    JOIN expediente_assignments ea ON ea.user_id = u.id
                    WHERE ${topWhere}
                    GROUP BY u.id, u.full_name
                    HAVING COUNT(DISTINCT ea.expediente_id) FILTER (
                        WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.expediente_id = ea.expediente_id)
                    ) > 0
                    ORDER BY vacios DESC
                    LIMIT 5
                `, topParams);
                if (topRes.rows.length > 0) {
                    lines.push(`\n**Top responsables con expedientes vacíos:**`);
                    topRes.rows.forEach(r => lines.push(`- **${r.full_name}**: ${r.vacios} vacío(s)`));
                }
            }
        }

        // Acciones sugeridas contextuales
        if (/estad[ií]st|avance|reporte|excel/i.test(String(message || ''))) {
            actions.push({ label: 'Ir a Estadísticas y Control', path: '/seguimiento' });
        }
        if (/verific|audit|md5|aes|bot|cargu/i.test(String(message || '')) && (isAdmin || role === 'user')) {
            actions.push({ label: 'Ir a Cargue AES / Verificador', path: '/cargue-aes' });
        }
        if (/vac[ií]o|sin doc|subir|cargar/i.test(String(message || ''))) {
            actions.push({ label: 'Ver expedientes vacíos', path: '/documents?filter=sin_documentos' });
        }
        if (role === 'superadmin' && /backup|respaldo|paz y salvo|duplicad|subcomit/i.test(String(message || ''))) {
            actions.push({ label: 'Abrir Suite Superadmin', path: '/superuser' });
        }
    } catch (e) {
        console.warn('[AI LIVE CONTEXT] Error:', e.message);
    }

    return { text: lines.join('\n'), actions: actions.slice(0, 3) };
}

// ──────────────────────────────────────────────────────────────
// 1. COPILOTO IA CONECTADO EN VIVO A POSTGRESQL (POST /api/ai/chat)
// ──────────────────────────────────────────────────────────────
router.post('/chat', requireAuth, async (req, res) => {
    try {
        const { message, history, currentRoute } = req.body || {};
        if (!message || !String(message).trim()) {
            return res.status(400).json({ error: 'El mensaje es requerido.' });
        }

        const live = await buildLiveDbContext(req.user, message);
        const activeGenAI = await getGenAIInstance();

        const systemInstruction = `Eres el "Asistente Documental IA" del Automatizador de Gestión Documental (en línea con la base de datos real en PostgreSQL).
Usuario actual: ${req.user?.name || 'Usuario'} (rol: ${req.user?.role || 'user'}). Módulo abierto: ${currentRoute || '/dashboard'}.
Reglas:
1. Usa SIEMPRE los datos reales de abajo cuando respondas sobre cifras, expedientes, avances o pendientes. Nunca inventes números ni códigos.
2. Sé conciso, claro, ejecutivo y usa Markdown limpio (negrillas y viñetas cortas).
3. Si te preguntan cómo usar el sistema (Cargue AES, Verificador MD5, Clasificación Masiva, FUID, Deserciones, Paz y Salvo), da pasos breves y directos.

DATOS EN VIVO DE LA BASE DE DATOS:
${live.text || 'Sin datos disponibles en este momento.'}`;

        const historyText = Array.isArray(history)
            ? history.slice(-6).filter(m => m && m.content && !String(m.content).includes('¡Hola! Soy tu asistente')).map(m => `${m.role === 'user' ? 'Usuario' : 'Asistente'}: ${m.content}`).join('\n')
            : '';

        const prompt = `${systemInstruction}\n\n${historyText ? `HISTORIAL RECIENTE:\n${historyText}\n\n` : ''}PREGUNTA ACTUAL DEL USUARIO:\n${message}`;

        const aiRes = await generateWithCascade(activeGenAI, prompt);
        if (aiRes.ok) {
            return res.json({
                reply: aiRes.text,
                actions: live.actions,
                source: aiRes.model
            });
        }

        // Respaldo inteligente en vivo desde PostgreSQL (CERO mensajes de error ❌)
        const fallbackReply = live.text
            ? `Aquí tienes el estado en tiempo real desde la base de datos:\n\n${live.text}\n\n*Modo consulta directa activo (el motor de IA generativa está temporalmente ocupado).*`
            : 'El servicio de IA generativa está temporalmente ocupado. Puedes consultar expedientes en **Gestión Documental** o usar **`Ctrl + K`** para navegar rápido.';

        return res.json({
            reply: fallbackReply,
            actions: live.actions,
            source: 'live_db_fallback'
        });
    } catch (error) {
        console.error('[AI CHAT ERROR]', error);
        return res.json({
            reply: 'No pude consultar el asistente en este instante. Intenta nuevamente en unos segundos o usa **`Ctrl + K`** para buscar expedientes directamente.',
            actions: [{ label: 'Ir a Estadísticas', path: '/seguimiento' }],
            source: 'safe_fallback'
        });
    }
});

// ──────────────────────────────────────────────────────────────
// 2. CLASIFICADOR HÍBRIDO 4-EN-1 (POST /api/ai/classify-document)
//    Devuelve: tipología TRD + fecha + cédula + nombre sugerido AES
// ──────────────────────────────────────────────────────────────
router.post('/classify-document', requireAuth, upload.single('file'), async (req, res) => {
    let tipologiasList = [];
    let extractedText = '';
    const filename = req.file?.originalname || '';
    const subserie = req.query.subserie || req.body?.subserie || '';

    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No se subió ningún archivo.' });
        }

        // Caché por huella MD5 (evita reclasificar el mismo PDF 2 veces)
        const md5 = crypto.createHash('md5').update(req.file.buffer).digest('hex').toUpperCase();
        const md5Key = `${md5}_${String(subserie).trim()}`;
        const md5Hit = classifyMd5Cache.get(md5Key);
        if (md5Hit && (Date.now() - md5Hit.ts) < CLASSIFY_MD5_TTL_MS) {
            return res.json({ ...md5Hit.payload, from_cache: true });
        }

        const pgPool = getPgPool();
        const cacheKey = subserie && subserie.trim().length > 0 ? subserie.trim() : '__ALL__';
        const cachedTyp = typologyCache.get(cacheKey);

        if (cachedTyp && (Date.now() - cachedTyp.ts) < TYPOLOGY_CACHE_TTL_MS) {
            tipologiasList = cachedTyp.list;
        } else {
            if (subserie && subserie.trim().length > 0) {
                let decodedSub = subserie;
                try { decodedSub = decodeURIComponent(subserie); } catch (_) {}
                const like = `%${decodedSub}%`;
                const endsWith = `%-${decodedSub}`;
                const endsWithDot = `%.${decodedSub}`;
                try {
                    const result = await pgPool.query(`
                        SELECT DISTINCT t.typology_name
                        FROM trd_typologies t
                        LEFT JOIN trd_subseries sub ON t.subseries_id = sub.id
                        LEFT JOIN trd_series sr ON (sub.series_id = sr.id OR t.series_id = sr.id)
                        WHERE (sub.subseries_code = $1 OR sub.subseries_code ILIKE $2 OR sub.subseries_code ILIKE $3 OR sub.subseries_name ILIKE $4
                           OR sr.series_code = $5 OR sr.series_code ILIKE $6 OR sr.series_code ILIKE $7 OR sr.series_name ILIKE $8)
                           AND t.typology_name IS NOT NULL
                    `, [decodedSub, endsWith, endsWithDot, like, decodedSub, endsWith, endsWithDot, like]);
                    tipologiasList = result.rows.map(r => r.typology_name);
                } catch (_) {}
            }
            if (tipologiasList.length === 0) {
                try {
                    const tipologiasResult = await pgPool.query('SELECT DISTINCT typology_name FROM trd_typologies WHERE typology_name IS NOT NULL');
                    tipologiasList = tipologiasResult.rows.map(r => r.typology_name);
                } catch (_) {}
            }
            typologyCache.set(cacheKey, { ts: Date.now(), list: tipologiasList });
        }

        // Extraer texto del documento
        const { classifyExt, buildRichPreview } = require('../utils/multiformatService');
        const fileKind = classifyExt(filename);

        if (req.file.mimetype === 'application/pdf' || fileKind === 'pdf') {
            try {
                const parser = new PDFParse({ data: req.file.buffer });
                const pdfData = await parser.getText({ first: 1, last: 3 });
                extractedText = (pdfData.text || '').substring(0, 12000);
            } catch (_) {}
        } else if (['word', 'excel', 'ppt', 'email', 'text'].includes(fileKind)) {
            const tmpPath = path.join('/tmp', `ai_cls_${Date.now()}_${path.basename(filename || 'doc')}`);
            try {
                fs.writeFileSync(tmpPath, req.file.buffer);
                const prev = await buildRichPreview(tmpPath, filename);
                if (prev.kind === 'html_doc') extractedText = String(prev.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                else if (prev.kind === 'spreadsheet') extractedText = (prev.sheets || []).map(s => `Hoja ${s.name}: ` + (s.rows || []).slice(0, 20).map(r => r.join(' | ')).join('\n')).join('\n');
                else if (prev.kind === 'text') extractedText = prev.content || '';
                extractedText = extractedText.substring(0, 12000);
            } catch (_) {}
            finally { if (fs.existsSync(tmpPath)) { try { fs.unlinkSync(tmpPath); } catch (_) {} } }
        }

        // Nivel 1: Motor híbrido local (instantáneo y gratis) + aprendizaje histórico BD
        const localResult = classifyDocumentLocally(filename, extractedText, tipologiasList);
        if (localResult.confianza < 82) {
            const hist = await lookupHistoricalTypology(filename, subserie);
            if (hist && hist.typology) {
                localResult.tipologia_sugerida = hist.typology;
                localResult.confianza = Math.max(localResult.confianza, Math.min(90, 72 + hist.freq * 2));
                localResult.razon = `Aprendido de ${hist.freq} documento(s) similares ya clasificados en el sistema.`;
                localResult.source = 'db_history_match';
                localResult.nombre_sugerido_aes = buildSuggestedAesName(hist.typology, localResult.documento_id, filename);
            }
        }

        const isScannedOrImage = (!extractedText || extractedText.trim().length < 20) && (fileKind === 'pdf' || fileKind === 'image');
        let finalPayload = localResult;

        // Si el motor híbrido ya tiene alta confianza y NO es escaneado, ahorramos cuota Gemini
        if (localResult.confianza < 82 || isScannedOrImage) {
            const activeGenAI = await getGenAIInstance();
            if (activeGenAI) {
                const tipologias = tipologiasList.slice(0, 120).join(', ');
                const prompt = `Eres un experto archivista. Analiza este documento y responde ÚNICAMENTE un JSON válido con estos 5 campos:
{"tipologia_sugerida":"...","confianza":92,"razon":"Breve justificación en 1 línea","fecha_detectada":"YYYY-MM-DD o vacío","documento_id":"número cédula/TI o vacío"}
Tipologías permitidas: [${tipologias || 'Acta, Resolución, Contrato, Cédula, RUT, Informe, Comunicación Oficial'}]
Nombre de archivo: ${filename}
${isScannedOrImage ? '' : `Texto extraído:\n${extractedText.substring(0, 4500)}`}`;

                const contents = isScannedOrImage
                    ? [{ inlineData: { data: req.file.buffer.toString('base64'), mimeType: req.file.mimetype?.startsWith('image/') ? req.file.mimetype : 'application/pdf' } }, prompt]
                    : prompt;

                const aiRes = await generateWithCascade(activeGenAI, contents, { json: true });
                if (aiRes.ok) {
                    try {
                        let clean = aiRes.text;
                        const m = clean.match(/\{[\s\S]*\}/);
                        if (m) clean = m[0];
                        const parsed = JSON.parse(clean);
                        const typ = parsed.tipologia_sugerida || localResult.tipologia_sugerida;
                        const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.fecha_detectada || '')) ? parsed.fecha_detectada : localResult.fecha_detectada;
                        const docId = String(parsed.documento_id || '').replace(/\D/g, '') || localResult.documento_id;
                        finalPayload = {
                            tipologia_sugerida: typ,
                            confianza: Number(parsed.confianza) || localResult.confianza,
                            razon: parsed.razon || localResult.razon,
                            fecha_detectada: fecha,
                            documento_id: docId,
                            nombre_sugerido_aes: buildSuggestedAesName(typ, docId, filename),
                            source: aiRes.model
                        };
                    } catch (_) {}
                }
            }
        }

        if (classifyMd5Cache.size >= CLASSIFY_MD5_CACHE_MAX) classifyMd5Cache.clear();
        classifyMd5Cache.set(md5Key, { ts: Date.now(), payload: finalPayload });
        return res.json(finalPayload);
    } catch (error) {
        console.error('[AI CLASSIFY ERROR]', error);
        return res.json(classifyDocumentLocally(filename, extractedText, tipologiasList));
    }
});

// ──────────────────────────────────────────────────────────────
// 3. PRE-AUDITORÍA PREVENTIVA ANTES DE AES (GET /api/ai/pre-audit/:expedienteId)
// ──────────────────────────────────────────────────────────────
router.get('/pre-audit/:expedienteId', requireAuth, async (req, res) => {
    const expId = parseInt(req.params.expedienteId, 10);
    if (!Number.isFinite(expId)) return res.status(400).json({ error: 'ID de expediente inválido.' });

    try {
        const pgPool = getPgPool();
        const expRes = await pgPool.query(
            'SELECT id, expediente_code, title, subserie, opening_date FROM expedientes WHERE id = $1 LIMIT 1',
            [expId]
        );
        if (!expRes.rows.length) return res.status(404).json({ error: 'Expediente no encontrado.' });
        const exp = expRes.rows[0];

        const docsRes = await pgPool.query(
            `SELECT id, filename, path, storage_path, typology_name, document_date, file_md5, status, onbase_verified
             FROM documents WHERE expediente_id = $1 ORDER BY id ASC`,
            [expId]
        );
        const docs = docsRes.rows;

        const issues = [];
        let penalties = 0;

        if (!exp.expediente_code || !String(exp.expediente_code).trim()) {
            issues.push({ severity: 'high', title: 'Sin código de expediente AES', detail: 'Debe asignarse el código (ej. 2026EX-...) antes de subir a OnBase.' });
            penalties += 25;
        }
        if (docs.length === 0) {
            issues.push({ severity: 'high', title: 'Expediente vacío (0 PDFs)', detail: 'Aún no tiene documentos cargados en el sistema.' });
            penalties += 50;
        }

        const todayStr = new Date().toISOString().slice(0, 10);
        const md5Seen = new Map();
        const sinFecha = [];
        const fechaRara = [];
        const sinTipologia = [];
        const archivoFaltante = [];

        for (const d of docs) {
            if (!d.document_date) sinFecha.push(d.filename);
            else {
                const ds = new Date(d.document_date).toISOString().slice(0, 10);
                if (ds < '2010-01-01' || ds > todayStr) fechaRara.push(`${d.filename} (${ds})`);
            }
            if (!d.typology_name || !String(d.typology_name).trim()) sinTipologia.push(d.filename);

            if (d.file_md5) {
                const h = String(d.file_md5).toUpperCase();
                if (md5Seen.has(h)) {
                    issues.push({ severity: 'medium', title: 'Archivo duplicado (mismo MD5)', detail: `"${d.filename}" es idéntico a "${md5Seen.get(h)}".` });
                    penalties += 8;
                } else {
                    md5Seen.set(h, d.filename);
                }
            }

            const p = d.storage_path || d.path;
            if (p && process.platform !== 'win32') {
                if (!fs.existsSync(p)) archivoFaltante.push(d.filename);
                else {
                    try {
                        if (fs.statSync(p).size === 0) archivoFaltante.push(`${d.filename} (0 bytes)`);
                    } catch (_) {}
                }
            }
        }

        if (sinFecha.length > 0) {
            issues.push({ severity: 'high', title: `${sinFecha.length} documento(s) sin fecha`, detail: sinFecha.slice(0, 3).join(', ') + (sinFecha.length > 3 ? '...' : '') });
            penalties += Math.min(25, sinFecha.length * 5);
        }
        if (fechaRara.length > 0) {
            issues.push({ severity: 'medium', title: `${fechaRara.length} fecha(s) atípica(s) o futura(s)`, detail: fechaRara.slice(0, 3).join(', ') });
            penalties += Math.min(15, fechaRara.length * 5);
        }
        if (sinTipologia.length > 0) {
            issues.push({ severity: 'high', title: `${sinTipologia.length} documento(s) sin tipología TRD`, detail: sinTipologia.slice(0, 3).join(', ') });
            penalties += Math.min(25, sinTipologia.length * 6);
        }
        if (archivoFaltante.length > 0) {
            issues.push({ severity: 'high', title: `${archivoFaltante.length} archivo(s) no localizado(s) o en 0 bytes`, detail: archivoFaltante.slice(0, 3).join(', ') });
            penalties += 30;
        }

        // Comparar tipologías faltantes de la subserie
        let missingTypologies = [];
        if (exp.subserie) {
            try {
                const reqTyps = await pgPool.query(`
                    SELECT DISTINCT t.typology_name
                    FROM trd_typologies t
                    LEFT JOIN trd_subseries sub ON t.subseries_id = sub.id
                    WHERE (sub.subseries_code = $1 OR sub.subseries_code ILIKE $2)
                      AND t.typology_name IS NOT NULL
                `, [exp.subserie, `%${exp.subserie}%`]);
                const presentSet = new Set(docs.map(d => normalizeText(d.typology_name)));
                missingTypologies = reqTyps.rows
                    .map(r => r.typology_name)
                    .filter(name => !presentSet.has(normalizeText(name)));
            } catch (_) {}
        }

        const score = Math.max(0, Math.min(100, 100 - penalties));
        const hasHigh = issues.some(i => i.severity === 'high');
        const ready_for_aes = !hasHigh && score >= 85;

        res.json({
            success: true,
            expediente_id: exp.id,
            expediente_code: exp.expediente_code || '',
            score,
            ready_for_aes,
            total_docs: docs.length,
            docs_en_aes: docs.filter(d => d.status === 'Cargado').length,
            docs_verificados: docs.filter(d => Number(d.onbase_verified) > 0).length,
            issues,
            missing_typologies: missingTypologies.slice(0, 20),
            summary: ready_for_aes
                ? `Listo para cargue en AES (${score}/100): sin hallazgos críticos en ${docs.length} PDF(s).`
                : `Requiere revisión (${score}/100): se detectaron ${issues.length} observación(es) antes de subir a AES.`
        });
    } catch (err) {
        console.error('[AI PRE-AUDIT ERROR]', err);
        res.status(500).json({ error: 'Error ejecutando pre-auditoría: ' + err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// 4. RESUMEN AUTOMÁTICO DE EXPEDIENTES (GET /api/ai/summarize-expediente/:id)
// ──────────────────────────────────────────────────────────────
router.get('/summarize-expediente/:id', requireAuth, async (req, res) => {
    try {
        const expedienteId = req.params.id;
        if (!expedienteId) return res.status(400).json({ error: 'Falta el ID del expediente.' });

        const pgPool = getPgPool();
        const expResult = await pgPool.query('SELECT title, subserie, expediente_code, created_at FROM expedientes WHERE id = $1', [expedienteId]);
        if (expResult.rows.length === 0) return res.status(404).json({ error: 'Expediente no encontrado.' });
        const expediente = expResult.rows[0];

        const filesResult = await pgPool.query(
            `SELECT filename, typology_name, status FROM documents WHERE expediente_id = $1`,
            [expedienteId]
        );
        const files = filesResult.rows;
        if (files.length === 0) {
            return res.json({ summary: 'Este expediente se encuentra vacío. No contiene ningún documento para analizar.' });
        }

        const activeGenAI = await getGenAIInstance();
        if (activeGenAI) {
            const prompt = `Redacta en UN SOLO PÁRRAFO breve y profesional el resumen del expediente electrónico "${expediente.title}" (${files.length} documentos):
${files.slice(0, 40).map((f, i) => `${i + 1}. ${f.filename} (${f.typology_name || 'Sin tipología'})`).join('\n')}`;
            const aiRes = await generateWithCascade(activeGenAI, prompt);
            if (aiRes.ok) return res.json({ summary: aiRes.text, source: aiRes.model });
        }

        // Respaldo automático local sin error
        const loaded = files.filter(f => f.status === 'Cargado').length;
        const typs = [...new Set(files.map(f => f.typology_name).filter(Boolean))];
        const summary = `El expediente "${expediente.title}"${expediente.expediente_code ? ` (${expediente.expediente_code})` : ''} contiene ${files.length} documento(s), de los cuales ${loaded} ya se encuentran cargados en AES (${files.length - loaded} pendiente(s)). Incluye ${typs.length} tipología(s) documental(es)${typs.length ? `: ${typs.slice(0, 4).join(', ')}${typs.length > 4 ? '...' : ''}` : ''}.`;
        return res.json({ summary, source: 'local_summary' });
    } catch (error) {
        console.error('[AI SUMMARIZE ERROR]', error);
        res.status(500).json({ error: 'Error al generar el resumen del expediente: ' + error.message });
    }
});

// ──────────────────────────────────────────────────────────────
// 5. OCR DE IMAGEN / RECORTE (POST /api/ai/ocr-image)
// ──────────────────────────────────────────────────────────────
router.post('/ocr-image', requireAuth, async (req, res) => {
    try {
        const activeGenAI = await getGenAIInstance();
        if (!activeGenAI) {
            return res.status(503).json({ error: 'La API Key de Gemini no está configurada.' });
        }
        const { image } = req.body;
        if (!image) return res.status(400).json({ error: 'No se recibió ninguna imagen.' });

        const base64Data = image.includes(',') ? image.split(',')[1] : image;
        const mimeType = image.includes(',') ? image.split(',')[0].split(':')[1].split(';')[0] : 'image/jpeg';
        const prompt = 'Extrae y transcribe exactamente todo el texto visible en esta imagen. Devuelve ÚNICAMENTE la transcripción sin comentarios adicionales.';

        const aiRes = await generateWithCascade(activeGenAI, [{ inlineData: { data: base64Data, mimeType } }, prompt]);
        if (!aiRes.ok) {
            return res.status(503).json({ error: 'El motor OCR está temporalmente saturado. Intente de nuevo en un minuto.' });
        }
        res.json({ text: aiRes.text, source: aiRes.model });
    } catch (error) {
        console.error('[AI OCR ERROR]', error);
        res.status(500).json({ error: 'Error al procesar el OCR de la imagen: ' + error.message });
    }
});

module.exports = router;
