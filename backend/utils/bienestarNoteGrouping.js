/**
 * Motor compartido de agrupación y separación documental por Usuaria + Nota Adicional
 * Especialmente diseñado para series/subseries anuales compartidas como:
 *   68.9224.4-53.07 — PLANES DE ACCION DE BIENESTAR AL APRENDIZ
 * donde múltiples contratistas/usuarias cargan en un mismo expediente anual (ej. "2026")
 * e identifican cada carpeta/programa mediante la "Nota Adicional" (documents.metadata_values.description).
 */

const SHARED_BIENESTAR_TEAMS = [
    {
        teamKey: 'TEAM_75_79',
        primaryUserId: 75,
        memberIds: [75, 79],
        displayName: 'ERLINDA PICON VALENCIA / STELLA DEL PILAR CASTELLANOS PUENTES',
        position: 'CONTRATISTAS - BIENESTAR',
    },
    {
        teamKey: 'TEAM_35_97',
        primaryUserId: 35,
        memberIds: [35, 97],
        displayName: 'ANGIE VANESSA REY BARVA / ANDREA FORERO URIBE',
        position: 'CONTRATISTAS - BIENESTAR',
    },
    {
        teamKey: 'TEAM_38_76_100',
        primaryUserId: 76,
        memberIds: [38, 76, 100],
        displayName: 'LAURA MARITZA ABAUNZA DURAN / ERIKA YOLIMA CHAPARRO ROJAS / KAREN DAYANNA TAMARA GUTIERREZ',
        position: 'CONTRATISTAS - BIENESTAR',
    },
];

function getSharedTeamForUser(userId) {
    const uid = Number(userId);
    if (!Number.isFinite(uid) || uid <= 0) return null;
    return SHARED_BIENESTAR_TEAMS.find((t) => t.memberIds.includes(uid)) || null;
}

function getEffectiveUserIds(userId) {
    const uid = Number(userId);
    if (!Number.isFinite(uid) || uid <= 0) return [];
    const team = getSharedTeamForUser(uid);
    return team ? [...team.memberIds] : [uid];
}

function extractDocNotaAdicional(rawMeta) {
    if (!rawMeta) return '';
    let obj = rawMeta;
    if (typeof rawMeta === 'string') {
        const trimmed = rawMeta.trim();
        if (!trimmed) return '';
        if (trimmed.startsWith('{')) {
            try { obj = JSON.parse(trimmed); } catch (_) { return ''; }
        } else {
            return trimmed.replace(/\s+/g, ' ');
        }
    }
    if (obj && typeof obj === 'object') {
        const val = obj.description ?? obj.nota_adicional ?? obj.nota ?? obj.notes ?? obj.observaciones ?? '';
        return String(val || '').replace(/\s+/g, ' ').trim();
    }
    return '';
}

function stripAccentsUpper(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/PARTCIPACION/g, 'PARTICIPACION') // corrección de typo frecuente en BD
        .trim();
}

function cleanDisplayLabel(str) {
    return String(str || '')
        .replace(/\s+/g, ' ')
        .replace(/\.+$/, '')
        .replace(/\s*-\s*/g, ' - ')
        .trim();
}

function makeSlugKey(str) {
    const base = stripAccentsUpper(str)
        .replace(/\.+$/, '')
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    return base || 'SIN_NOTA';
}

/**
 * Determina si una serie/subserie debe separarse por Usuaria + Nota Adicional por defecto.
 * Por defecto aplica a Bienestar al Aprendiz (53.07 / BIENESTAR AL APRENDIZ).
 */
function isBienestarNoteSubserie(subserieCodeOrName = '', seriesName = '') {
    const s = `${subserieCodeOrName} ${seriesName}`.toUpperCase();
    return s.includes('53.07') || s.includes('BIENESTAR AL APRENDIZ') || s.includes('BIENESTAR DEL APRENDIZ');
}

/**
 * Normaliza prefijos de líneas de Bienestar para unificar variantes menores de escritura
 * (ej. "Talleres habilidades" vs "Talleres de habilidades" vs "Talleres de habilidades blandas").
 */
function canonicalizePrefixCandidate(rawPrefix) {
    const clean = cleanDisplayLabel(rawPrefix);
    const norm = stripAccentsUpper(clean);
    if (/^TALLERES?\s+(DE\s+)?HABILIDADES(\s+BLANDAS)?$/.test(norm)) {
        return { key: 'TALLERES_DE_HABILIDADES', label: 'TALLERES DE HABILIDADES' };
    }
    if (/^ESPACIOS?\s+DE\s+PARTICIPACION$/.test(norm)) {
        return { key: 'ESPACIOS_DE_PARTICIPACION', label: 'ESPACIOS DE PARTICIPACIÓN' };
    }
    if (/^ENFOQUES?\s+DIFERENCIALES?$/.test(norm)) {
        return { key: 'ENFOQUES_DIFERENCIALES', label: 'ENFOQUES DIFERENCIALES' };
    }
    if (/^CARACTERIZACION$/.test(norm)) {
        return { key: 'CARACTERIZACION', label: 'CARACTERIZACIÓN' };
    }
    if (/^CULTURA\s+INSTITUCIONAL$/.test(norm)) {
        return { key: 'CULTURA_INSTITUCIONAL', label: 'CULTURA INSTITUCIONAL' };
    }
    return { key: makeSlugKey(clean), label: clean.toUpperCase() };
}

/**
 * Quita fechas sueltas al final de una actividad repetitiva
 * Ej: "Clases de música 01-09-2026" -> "Clases de música"
 *     "Clases 20 al 25 de abril" -> "Clases de música" (si el usuario tiene Clases de música) o "Clases"
 */
function stripTrailingActivityDate(noteStr) {
    let s = cleanDisplayLabel(noteStr);
    // Quitar fechas DD-MM-YYYY o DD/MM/YYYY o YYYY-MM-DD al final
    s = s.replace(/\s+\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/i, '').trim();
    // Quitar rangos tipo "20 al 25 de abril" al final
    s = s.replace(/\s+\d{1,2}\s+al\s+\d{1,2}\s+de\s+[a-záéíóúñ]+(\s+de\s+\d{4})?$/i, '').trim();
    return s || cleanDisplayLabel(noteStr);
}

/**
 * Clasifica una lista de documentos (de un expediente) en grupos separados por:
 *   (user_id, noteGroupKey)
 *
 * @param {Array} docs Lista de documentos (cada uno con user_id, author_name, metadata_values, etc.)
 * @param {string} splitMode 'programa' (default inteligente) | 'exacta' (cada texto distinto de nota)
 * @returns {Array} Grupos ordenados [{ virtualKey, userId, authorName, noteKey, noteLabel, docs }]
 */
function groupDocumentsByUserAndNote(docs = [], expedienteId = 0, splitMode = 'programa') {
    const mode = splitMode === 'exacta' ? 'exacta' : 'programa';
    const modeCode = mode === 'exacta' ? 'EXA' : 'PRO';

    // Paso 1: Agrupar primero por usuario (o equipo co-autor compartido) que cargó el documento
    const byUser = new Map();
    for (const d of docs) {
        const uid = Number(d.user_id) || 0;
        const team = getSharedTeamForUser(uid);
        const bucketKey = team ? team.teamKey : `U_${uid}`;
        if (!byUser.has(bucketKey)) {
            byUser.set(bucketKey, {
                userId: team ? team.primaryUserId : uid,
                authorName: team
                    ? team.displayName
                    : String(d.author_name || d.full_name || (uid ? `USUARIO ${uid}` : 'SIN USUARIO')).trim(),
                docs: []
            });
        }
        byUser.get(bucketKey).docs.push(d);
    }

    const resultGroups = [];

    for (const [, uBucket] of byUser.entries()) {
        // Analizar prefijos con guion de este usuario (para detectar cuándo usó "Línea - Acta X")
        const prefixSuffixes = new Map(); // prefixKey -> { label, suffixes: Set }
        let hasClasesMusica = false;

        if (mode === 'programa') {
            for (const d of uBucket.docs) {
                const rawNote = extractDocNotaAdicional(d.metadata_values);
                if (!rawNote) continue;
                if (stripAccentsUpper(rawNote).startsWith('CLASES DE MUSICA')) {
                    hasClasesMusica = true;
                }
                const dashIdx = rawNote.indexOf('-');
                if (dashIdx > 2 && dashIdx < rawNote.length - 2) {
                    const left = rawNote.slice(0, dashIdx).trim();
                    const right = rawNote.slice(dashIdx + 1).trim();
                    // Solo considerar prefijo de línea si el lado izquierdo es corto/categórico (<= 40 chars)
                    if (left.length >= 4 && left.length <= 40 && right.length >= 2) {
                        const canon = canonicalizePrefixCandidate(left);
                        if (!prefixSuffixes.has(canon.key)) {
                            prefixSuffixes.set(canon.key, { label: canon.label, suffixes: new Set() });
                        }
                        prefixSuffixes.get(canon.key).suffixes.add(makeSlugKey(right));
                    }
                }
            }
        }

        const noteBuckets = new Map();

        for (const d of uBucket.docs) {
            const rawNote = extractDocNotaAdicional(d.metadata_values);
            let noteKey = 'SIN_NOTA_ADICIONAL';
            let noteLabel = 'SIN NOTA ADICIONAL (GENERAL)';

            if (rawNote) {
                if (mode === 'exacta') {
                    const cleaned = cleanDisplayLabel(rawNote);
                    noteKey = makeSlugKey(cleaned);
                    noteLabel = cleaned.toUpperCase();
                } else {
                    // Modo 'programa' (Inteligente)
                    let matchedLine = null;
                    const dashIdx = rawNote.indexOf('-');
                    if (dashIdx > 2 && dashIdx < rawNote.length - 2) {
                        const left = rawNote.slice(0, dashIdx).trim();
                        if (left.length >= 4 && left.length <= 40) {
                            const canon = canonicalizePrefixCandidate(left);
                            const pInfo = prefixSuffixes.get(canon.key);
                            // Si esa línea tiene 2 o más actas/detalles distintos, agrupar bajo la Línea
                            if (pInfo && pInfo.suffixes.size >= 2) {
                                matchedLine = canon;
                            }
                        }
                    }

                    if (matchedLine) {
                        noteKey = matchedLine.key;
                        noteLabel = matchedLine.label;
                    } else {
                        let stripped = stripTrailingActivityDate(rawNote);
                        if (hasClasesMusica && stripAccentsUpper(stripped) === 'CLASES') {
                            stripped = 'CLASES DE MÚSICA';
                        }
                        if (/^TALLERES?\s+DERECHOS\s+SEXUALES\s+Y\s+REPRODUCTIVOS$/.test(stripAccentsUpper(stripped))) {
                            stripped = 'TALLER DERECHOS SEXUALES Y REPRODUCTIVOS';
                        }
                        noteKey = makeSlugKey(stripped);
                        noteLabel = stripped.toUpperCase();
                    }
                }
            }

            if (!noteBuckets.has(noteKey)) {
                noteBuckets.set(noteKey, {
                    noteKey,
                    noteLabel,
                    docs: []
                });
            }
            noteBuckets.get(noteKey).docs.push({
                ...d,
                _nota_adicional: rawNote
            });
        }

        // Ordenar carpetas del usuario por cantidad de documentos descendente o alfabéticamente
        const sortedNotes = Array.from(noteBuckets.values()).sort((a, b) => {
            if (a.noteKey === 'SIN_NOTA_ADICIONAL') return 1;
            if (b.noteKey === 'SIN_NOTA_ADICIONAL') return -1;
            return a.noteLabel.localeCompare(b.noteLabel, 'es', { numeric: true });
        });

        for (const nb of sortedNotes) {
            const vkey = `EXP${expedienteId}__U${uBucket.userId}__${modeCode}__${nb.noteKey}`;
            resultGroups.push({
                virtualKey: vkey,
                expedienteId: Number(expedienteId),
                userId: uBucket.userId,
                authorName: uBucket.authorName,
                noteKey: nb.noteKey,
                noteLabel: nb.noteLabel,
                splitMode: mode,
                docs: nb.docs
            });
        }
    }

    return resultGroups;
}

/**
 * Construye el texto de IDENTIFICACIÓN DEL EXPEDIENTE para un sub-expediente por Nota Adicional.
 * Ej: "2026 - SOCIALIZACIÓN PÓLIZA ESTUDIANTIL - ERLINDA PICON VALENCIA"
 */
function buildVirtualNoteIdentification(baseExpTitle, noteLabel, authorName, includeAuthor = true) {
    const parts = [];
    const cleanBase = String(baseExpTitle || '').trim();
    if (cleanBase && cleanBase.toLowerCase() !== 'sin titulo') parts.push(cleanBase);
    if (noteLabel) parts.push(String(noteLabel).trim());
    if (includeAuthor && authorName) parts.push(String(authorName).trim().toUpperCase());
    return parts.join(' - ');
}

module.exports = {
    SHARED_BIENESTAR_TEAMS,
    getSharedTeamForUser,
    getEffectiveUserIds,
    extractDocNotaAdicional,
    isBienestarNoteSubserie,
    groupDocumentsByUserAndNote,
    buildVirtualNoteIdentification,
    cleanDisplayLabel,
    makeSlugKey
};
