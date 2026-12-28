import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import {
    Upload, Search, FileText, Save, Eye, X, Check, Folder,
    Share2, Plus, Sparkles, Layers, Trash2, CheckCircle2, AlertCircle, FileDown,
    Scissors, Merge, ArrowLeft, ArrowUp, ArrowDown, Calendar, GripVertical, RefreshCw
} from 'lucide-react';
import InventoryPdfModal from '../components/InventoryPdfModal';
import UniversalDocumentViewer from '../components/UniversalDocumentViewer';
import SharePointImporter from '../components/SharePointImporter';
import { UNIVERSAL_FILE_ACCEPT, validateUploadFile, getFormatMeta } from '../utils/fileFormatUtils';

function BatchDocumentViewer({ fileObj, fileUrl, onSearchExpedienteText, onAppendDescriptionText, showSearchAction = true }) {
    const [pdf, setPdf] = useState(null);
    const [pageNumber, setPageNumber] = useState(1);
    const [numPages, setNumPages] = useState(1);
    const [scale, setScale] = useState(1.15);
    const [isOcrLoading, setIsOcrLoading] = useState(false);
    const [selection, setSelection] = useState(null);

    const canvasRef = useRef(null);
    const containerRef = useRef(null);
    const renderTaskRef = useRef(null);
    const isSelectingRef = useRef(false);
    const startCoordsRef = useRef({ x: 0, y: 0 });

    const isImage = Boolean(fileObj && fileObj.type && fileObj.type.startsWith('image/'));

    useEffect(() => {
        const handleGlobalMouseUp = () => {
            if (isSelectingRef.current) {
                isSelectingRef.current = false;
                setSelection(prev => (prev && (prev.width < 10 || prev.height < 10)) ? null : prev);
            }
        };
        window.addEventListener('mouseup', handleGlobalMouseUp);
        return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
    }, []);

    useEffect(() => {
        if (!fileUrl) return;
        setPageNumber(1);
        setSelection(null);

        if (isImage) {
            setPdf(null);
            setNumPages(1);
            const img = new Image();
            img.onload = () => {
                const canvas = canvasRef.current;
                if (!canvas) return;
                const w = Math.round(img.width * scale * 0.65);
                const h = Math.round(img.height * scale * 0.65);
                canvas.width = Math.max(200, w);
                canvas.height = Math.max(200, h);
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            };
            img.src = fileUrl;
            return;
        }

        let cancelled = false;
        const loadPdf = () => {
            if (cancelled) return;
            if (!window.pdfjsLib) {
                setTimeout(loadPdf, 120);
                return;
            }
            const task = window.pdfjsLib.getDocument(fileUrl);
            task.promise.then(
                (loaded) => {
                    if (cancelled) return;
                    setPdf(loaded);
                    setNumPages(loaded.numPages || 1);
                },
                (err) => console.error('Error cargando PDF en visor masivo:', err)
            );
        };
        loadPdf();
        return () => { cancelled = true; };
    }, [fileUrl, isImage]);

    useEffect(() => {
        if (isImage && fileUrl) {
            const img = new Image();
            img.onload = () => {
                const canvas = canvasRef.current;
                if (!canvas) return;
                canvas.width = Math.max(200, Math.round(img.width * scale * 0.65));
                canvas.height = Math.max(200, Math.round(img.height * scale * 0.65));
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            };
            img.src = fileUrl;
            return;
        }
        if (!pdf) return;
        pdf.getPage(pageNumber).then((page) => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const viewport = page.getViewport({ scale });
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            if (renderTaskRef.current) {
                renderTaskRef.current.cancel();
            }
            const rt = page.render({ canvasContext: ctx, viewport });
            renderTaskRef.current = rt;
            rt.promise.then(
                () => { renderTaskRef.current = null; },
                (err) => {
                    if (err?.name !== 'RenderingCancelledException') console.error(err);
                }
            );
        });
    }, [pdf, pageNumber, scale, isImage, fileUrl]);

    const handleMouseDown = (e) => {
        if (isOcrLoading || !containerRef.current) return;
        e.preventDefault();
        const rect = containerRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        isSelectingRef.current = true;
        startCoordsRef.current = { x, y };
        setSelection({ x, y, width: 0, height: 0 });
    };

    const handleMouseMove = (e) => {
        if (!isSelectingRef.current || !containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        const currentX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const currentY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        const startX = startCoordsRef.current.x;
        const startY = startCoordsRef.current.y;
        setSelection({
            x: Math.min(startX, currentX),
            y: Math.min(startY, currentY),
            width: Math.abs(startX - currentX),
            height: Math.abs(startY - currentY)
        });
    };

    const runCropOcr = async (mode) => {
        if (!selection || !canvasRef.current) return;
        setIsOcrLoading(true);
        try {
            const canvas = canvasRef.current;
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / rect.width;
            const scaleY = canvas.height / rect.height;

            const cropCanvas = document.createElement('canvas');
            cropCanvas.width = Math.max(1, selection.width * scaleX);
            cropCanvas.height = Math.max(1, selection.height * scaleY);
            const cropCtx = cropCanvas.getContext('2d');
            cropCtx.fillStyle = '#FFFFFF';
            cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
            cropCtx.drawImage(
                canvas,
                selection.x * scaleX,
                selection.y * scaleY,
                selection.width * scaleX,
                selection.height * scaleY,
                0,
                0,
                cropCanvas.width,
                cropCanvas.height
            );

            const base64Image = cropCanvas.toDataURL('image/jpeg', 0.95);
            const res = await axios.post('/api/ai/ocr-image', { image: base64Image });
            const extracted = (res.data?.text || '').trim();
            if (!extracted) {
                alert('No se detectó texto claro en el recorte seleccionado.');
                return;
            }
            if (mode === 'search' && onSearchExpedienteText) {
                onSearchExpedienteText(extracted.replace(/\s+/g, ' ').trim());
            } else if (onAppendDescriptionText) {
                onAppendDescriptionText(extracted);
            }
            setSelection(null);
        } catch (err) {
            alert('Error extrayendo texto con OCR: ' + (err.response?.data?.error || err.message));
        } finally {
            setIsOcrLoading(false);
        }
    };

    return (
        <div className="flex flex-col bg-gray-100 rounded-xl overflow-hidden border border-gray-200 h-[680px]">
            <div className="bg-gray-800 text-white px-3 py-2 flex items-center justify-between text-xs select-none">
                <div className="flex items-center gap-1.5">
                    {!isImage && (
                        <>
                            <button
                                type="button"
                                disabled={pageNumber <= 1}
                                onClick={() => { setPageNumber(p => p - 1); setSelection(null); }}
                                className="bg-gray-700 hover:bg-gray-600 disabled:opacity-40 px-2.5 py-1 rounded font-bold"
                            >
                                ◀
                            </button>
                            <span className="font-bold px-1">Pág {pageNumber} de {numPages}</span>
                            <button
                                type="button"
                                disabled={pageNumber >= numPages}
                                onClick={() => { setPageNumber(p => p + 1); setSelection(null); }}
                                className="bg-gray-700 hover:bg-gray-600 disabled:opacity-40 px-2.5 py-1 rounded font-bold"
                            >
                                ▶
                            </button>
                        </>
                    )}
                    {isImage && <span className="font-semibold text-blue-300">🖼️ Vista Imagen (se convertirá a PDF)</span>}
                </div>
                <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setScale(s => Math.max(0.5, s - 0.15))} className="bg-gray-700 px-2 py-0.5 rounded font-bold">-</button>
                    <span>{Math.round(scale * 100)}%</span>
                    <button type="button" onClick={() => setScale(s => Math.min(3.0, s + 0.15))} className="bg-gray-700 px-2 py-0.5 rounded font-bold">+</button>
                </div>
            </div>

            <div className="bg-blue-50 border-b border-blue-200 px-3 py-1.5 text-[11px] text-blue-900 flex items-center justify-between gap-2">
                <span>💡 Navegue las páginas arriba para verificar fechas o rangos de división. También puede arrastrar un recuadro para extraer texto OCR.</span>
                {selection && (
                    <button type="button" onClick={() => setSelection(null)} className="text-red-600 font-bold underline shrink-0">
                        Limpiar
                    </button>
                )}
            </div>

            <div className="flex-1 overflow-auto p-3 flex justify-center relative bg-gray-600">
                <div
                    ref={containerRef}
                    className="relative shadow-xl select-none h-fit w-fit cursor-crosshair"
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                >
                    <canvas ref={canvasRef} className="block select-none pointer-events-none bg-white" />
                    {selection && (
                        <>
                            <div
                                style={{
                                    position: 'absolute',
                                    left: `${selection.x}px`,
                                    top: `${selection.y}px`,
                                    width: `${selection.width}px`,
                                    height: `${selection.height}px`,
                                    border: '2px dashed #2563EB',
                                    backgroundColor: 'rgba(37, 99, 235, 0.18)',
                                    pointerEvents: 'none'
                                }}
                            />
                            <div
                                style={{
                                    position: 'absolute',
                                    left: `${Math.max(0, selection.x)}px`,
                                    top: `${selection.y + selection.height + 6}px`,
                                    zIndex: 50
                                }}
                                className="flex items-center gap-1.5 bg-gray-900/95 p-1.5 rounded-lg shadow-xl"
                            >
                                {showSearchAction && onSearchExpedienteText && (
                                    <button
                                        type="button"
                                        disabled={isOcrLoading}
                                        onClick={() => runCropOcr('search')}
                                        className="px-2.5 py-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 rounded flex items-center gap-1 whitespace-nowrap"
                                    >
                                        {isOcrLoading ? 'Leyendo...' : '🔍 Buscar Expediente'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={isOcrLoading}
                                    onClick={() => runCropOcr('desc')}
                                    className="px-2.5 py-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 rounded flex items-center gap-1 whitespace-nowrap"
                                >
                                    📝 Copiar a Descripción
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

const normalizeStr = (s) =>
    String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

const normTypKey = (s) =>
    normalizeStr(s)
        .replace(/^\d+[\s._-]*/, '')
        .replace(/[^a-z0-9]/g, '');

const extractCandidateTokensFromFilename = (rawName) => {
    const base = String(rawName || '').replace(/\.[^.]+$/, '');
    const tokens = new Set();

    const expCodes = base.match(/20\d{2}EX[A-Z0-9_-]+/gi) || [];
    expCodes.forEach(c => tokens.add(c.trim()));

    const numMatches = base.match(/\d{6,12}/g) || [];
    numMatches.forEach(n => tokens.add(n.trim()));

    const cleanedWords = base
        .replace(/[_-]+/g, ' ')
        .replace(/\b(pdf|scan|doc|documento|cedula|ti|cc|acta|certificado|diploma|ficha|aprendiz|copia)\b/gi, ' ')
        .replace(/\d+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (cleanedWords.length >= 6 && cleanedWords.split(' ').length >= 2) {
        tokens.add(cleanedWords);
    }

    return Array.from(tokens);
};

const guessTypologyFromFilename = (rawName, typologyList) => {
    if (!Array.isArray(typologyList) || typologyList.length === 0) return null;
    const normFile = normalizeStr(String(rawName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    if (!normFile || normFile.length < 3) return null;

    let bestMatch = null;
    let bestScore = 0;

    for (const t of typologyList) {
        const normT = normalizeStr(t.name);
        if (!normT) continue;
        if (normFile.includes(normT)) {
            return t;
        }
        const words = normT.split(/\s+/).filter(w => w.length >= 4 && !['documento', 'formato', 'soporte', 'para', 'aprendiz'].includes(w));
        if (words.length === 0) continue;
        let hits = 0;
        for (const w of words) {
            if (normFile.includes(w)) hits++;
        }
        const score = hits / words.length;
        if (hits >= 1 && score > bestScore && score >= 0.5) {
            bestScore = score;
            bestMatch = t;
        }
    }
    return bestMatch;
};

const buildPreviewFilename = (typObj, typologyName, offset = 0) => {
    const nameToUse = typObj?.name || typologyName || '';
    if (!nameToUse) return '';
    const safeName = nameToUse.replace(/[^a-zA-Z0-9\s-_]/g, '').trim();
    const orderNum = typObj?.trd_order || 99;
    const base = `${String(orderNum).padStart(2, '0')}_${safeName}`;
    return offset > 0 ? `${base}_${offset + 1}` : base;
};

const extractExpedienteMetaSummary = (exp) => {
    let mv = {};
    try {
        mv = typeof exp.metadata_values === 'string'
            ? JSON.parse(exp.metadata_values || '{}')
            : (exp.metadata_values || {});
    } catch (_) { mv = {}; }
    const ficha = mv.valor1 || mv.ficha || mv['Número de Ficha'] || '';
    const docNum = mv.valor4 || mv.valor5 || mv.documento || '';
    const nombre = mv.valor2 || mv.valor3 || '';
    return { ficha, docNum, nombre, raw: mv };
};

function BatchClassification() {
    // ═══════════════════════════════════════════════════════════════════════════
    // WORKFLOW MODE: 'rapido_2_pasos' (Nuevo flujo solicitado por el Director)
    //             vs 'lote_multi' (Relacionar 1 documento a múltiples expedientes)
    // ═══════════════════════════════════════════════════════════════════════════
    const [workflowMode, setWorkflowMode] = useState('rapido_2_pasos');

    // ─── SHARED TRAY & CATALOGS ──────────────────────────────────────────────
    const [items, setItems] = useState([]);
    const [activeId, setActiveId] = useState(null);
    const [activeSubFileIdx, setActiveSubFileIdx] = useState(0);
    const [trayFilter, setTrayFilter] = useState('todos');
    const [isDragging, setIsDragging] = useState(false);

    const typologiesCacheRef = useRef({});
    const [allFallbackTypologies, setAllFallbackTypologies] = useState([]);
    const [activeTypologies, setActiveTypologies] = useState([]);
    const [allowedStages, setAllowedStages] = useState(null);
    const [stageFilter, setStageFilter] = useState('ALL');
    const [typologyFilterText, setTypologyFilterText] = useState('');

    const [savingBatch, setSavingBatch] = useState(false);
    const [saveProgress, setSaveProgress] = useState({ current: 0, total: 0 });
    const [aiBatchRunning, setAiBatchRunning] = useState(false);
    const [showInventoryPdfModal, setShowInventoryPdfModal] = useState(false);

    const expDocsCacheRef = useRef({});
    const [activeExpDocs, setActiveExpDocs] = useState([]);
    const [loadingExpDocs, setLoadingExpDocs] = useState(false);

    const fileInputRef = useRef(null);
    const step2AddFilesInputRef = useRef(null);
    const cardPickInputRef = useRef(null);
    const cardPickExpRef = useRef(null);

    // ─── PASO 1 (EXPEDIENTES HABILITADOS + DRAG & DROP) STATE ───────────────
    const [step1Search, setStep1Search] = useState('');
    const [step1DocFilter, setStep1DocFilter] = useState('all'); // all | without_docs | with_docs
    const [step1SubserieFilter, setStep1SubserieFilter] = useState('ALL');
    const [step1Expedientes, setStep1Expedientes] = useState([]);
    const [loadingStep1Exp, setLoadingStep1Exp] = useState(false);
    const [dragOverExpId, setDragOverExpId] = useState(null);
    const step1DebounceRef = useRef(null);
    const [toastBanner, setToastBanner] = useState(null);

    // ─── PASO 2 (CONFIGURACIÓN FECHA + TIPOLOGÍA + DIVIDIR / UNIR) STATE ────
    const [step2Expediente, setStep2Expediente] = useState(null);
    const [step2Operation, setStep2Operation] = useState('individual'); // individual | split | merge
    const [step2Files, setStep2Files] = useState([]); // [{ id, file, url, sourceTrayId, creationDate, typologyId, typologyName, assignedName, origen, convertToPdf, description, aiStatus, aiReason }]
    const [step2PreviewIdx, setStep2PreviewIdx] = useState(0);
    const [step2Typologies, setStep2Typologies] = useState([]);
    const [step2AllowedStages, setStep2AllowedStages] = useState(null);
    const [step2StageFilter, setStep2StageFilter] = useState('ALL');
    const [step2TypSearch, setStep2TypSearch] = useState('');
    const [step2ExistingDocs, setStep2ExistingDocs] = useState([]);
    const [loadingStep2Docs, setLoadingStep2Docs] = useState(false);
    const [step2Saving, setStep2Saving] = useState(false);

    // Split state (when step2Operation === 'split', splits step2Files[0])
    const [splitRanges, setSplitRanges] = useState([]);
    const [step2PdfPageCount, setStep2PdfPageCount] = useState(null);

    // Merge state (when step2Operation === 'merge', merges step2Files in order)
    const [mergedDate, setMergedDate] = useState(() => new Date().toISOString().slice(0, 16));
    const [mergedTypologyName, setMergedTypologyName] = useState('');
    const [mergedAssignedName, setMergedAssignedName] = useState('');
    const [mergedOrigen, setMergedOrigen] = useState('ELECTRONICO');
    const [mergedDescription, setMergedDescription] = useState('');

    // ─── LOTE MULTI-EXPEDIENTE SEARCH STATE ──────────────────────────────────
    const [expSearchTerm, setExpSearchTerm] = useState('');
    const [expResults, setExpResults] = useState([]);
    const [searchingExp, setSearchingExp] = useState(false);
    const expDebounceRef = useRef(null);

    // Preload fallback typologies & initial enabled expedientes for Step 1
    useEffect(() => {
        axios.get('/api/trd/all-typologies')
            .then(res => {
                const list = (res.data?.data || []).map((t, idx) => ({ ...t, trd_order: t.trd_order || idx + 1 }));
                setAllFallbackTypologies(list);
                setActiveTypologies(list);
            })
            .catch(() => {});

        fetchStep1Expedientes('', 'all');
    }, []);

    const fetchStep1Expedientes = async (termVal = step1Search, docFilterVal = step1DocFilter) => {
        setLoadingStep1Exp(true);
        try {
            const params = new URLSearchParams();
            params.set('term', (termVal || '').trim());
            if (docFilterVal && docFilterVal !== 'all') {
                params.set('doc_filter', docFilterVal);
            }
            const res = await axios.get(`/api/expedientes/search?${params.toString()}`);
            setStep1Expedientes(res.data?.data || []);
        } catch (err) {
            console.error('Error cargando expedientes habilitados:', err);
        } finally {
            setLoadingStep1Exp(false);
        }
    };

    const handleStep1SearchChange = (val) => {
        setStep1Search(val);
        if (step1DebounceRef.current) clearTimeout(step1DebounceRef.current);
        step1DebounceRef.current = setTimeout(() => {
            fetchStep1Expedientes(val, step1DocFilter);
        }, 260);
    };

    const handleStep1DocFilterChange = (newFilter) => {
        setStep1DocFilter(newFilter);
        fetchStep1Expedientes(step1Search, newFilter);
    };

    const loadTypologiesForSubserie = async (subserieCode, updateMultiState = true) => {
        const key = String(subserieCode || '__ALL__').trim() || '__ALL__';
        if (typologiesCacheRef.current[key]) {
            const cached = typologiesCacheRef.current[key];
            if (updateMultiState) {
                setActiveTypologies(cached.list);
                setAllowedStages(cached.allowedStages);
            }
            return cached;
        }
        try {
            if (key !== '__ALL__') {
                const res = await axios.get(`/api/trd/typologies-for-expediente?subserie=${encodeURIComponent(key)}`);
                const rawList = res.data?.data || [];
                if (rawList.length > 0) {
                    const formatted = rawList.map((t, idx) => ({ ...t, trd_order: t.trd_order || idx + 1 }));
                    const allowed = res.data?.allowed_stages || null;
                    const bundle = { list: formatted, allowedStages: allowed };
                    typologiesCacheRef.current[key] = bundle;
                    if (updateMultiState) {
                        setActiveTypologies(formatted);
                        setAllowedStages(allowed);
                    }
                    return bundle;
                }
            }
        } catch (_) {}

        const fallbackBundle = { list: allFallbackTypologies, allowedStages: null };
        if (updateMultiState) {
            setActiveTypologies(allFallbackTypologies);
            setAllowedStages(null);
        }
        return fallbackBundle;
    };

    // ═══════════════════════════════════════════════════════════════════════════
    // PASO 1 → PASO 2: ABRIR EXPEDIENTE CON ARCHIVOS SOLTADOS O SELECCIONADOS
    // ═══════════════════════════════════════════════════════════════════════════
    const getDefaultDateForExpediente = (exp) => {
        if (exp?.opening_date) {
            const cleanDay = String(exp.opening_date).split('T')[0].split(' ')[0];
            if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDay)) {
                return `${cleanDay}T12:00`;
            }
        }
        return new Date().toISOString().slice(0, 16);
    };

    const openStep2WithFiles = async (exp, rawFilesArray, sourceTrayIds = []) => {
        if (!exp) return;

        const rejected = [];
        const validFiles = [];
        const validTrayIds = [];

        rawFilesArray.forEach((f, idx) => {
            const v = validateUploadFile(f);
            if (!v.ok) {
                rejected.push(v.reason);
            } else {
                validFiles.push(f);
                validTrayIds.push(sourceTrayIds[idx] || null);
            }
        });

        if (rejected.length > 0) {
            alert('Archivos omitidos:\n• ' + rejected.join('\n• '));
        }
        if (validFiles.length === 0) return;

        const bundle = await loadTypologiesForSubserie(exp.subserie || '', false);
        const typList = bundle.list || [];
        setStep2Typologies(typList);
        setStep2AllowedStages(bundle.allowedStages || null);
        setStep2StageFilter('ALL');
        setStep2TypSearch('');

        const defaultDate = getDefaultDateForExpediente(exp);

        const prepared = validFiles.map((file, idx) => {
            const guessed = guessTypologyFromFilename(file.name, typList);
            return {
                id: `s2_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                file,
                url: URL.createObjectURL(file),
                sourceTrayId: validTrayIds[idx] || null,
                creationDate: defaultDate,
                typologyName: guessed ? guessed.name : '',
                assignedName: guessed ? buildPreviewFilename(guessed, guessed.name) : '',
                assignedNameEdited: false,
                origen: 'ELECTRONICO',
                convertToPdf: false,
                description: '',
                aiStatus: 'idle',
                aiReason: ''
            };
        });

        setStep2Expediente(exp);
        setStep2Files(prepared);
        setStep2PreviewIdx(0);

        // Initialize Split Ranges for file #1
        const firstEntry = prepared[0];
        setStep2PdfPageCount(null);
        if (firstEntry?.file && window.pdfjsLib && String(firstEntry.file.name || '').toLowerCase().endsWith('.pdf')) {
            (async () => {
                let task = null;
                let doc = null;
                try {
                    const buf = await firstEntry.file.arrayBuffer();
                    task = window.pdfjsLib.getDocument({ data: new Uint8Array(buf) });
                    doc = await task.promise;
                    if (doc.numPages > 0) setStep2PdfPageCount(doc.numPages);
                } catch (_) {
                } finally {
                    try { if (doc) await doc.destroy(); } catch (_) {}
                    try { if (task) task.destroy(); } catch (_) {}
                }
            })();
        }
        setSplitRanges([
            {
                id: `rng_${Date.now()}_1`,
                start: 1,
                end: 1,
                creationDate: defaultDate,
                typologyName: firstEntry?.typologyName || '',
                assignedName: firstEntry?.assignedName || '',
                origen: 'ELECTRONICO',
                description: ''
            }
        ]);

        // Initialize Merge defaults
        setMergedDate(defaultDate);
        setMergedTypologyName(firstEntry?.typologyName || '');
        setMergedAssignedName(firstEntry?.assignedName || '');
        setMergedOrigen('ELECTRONICO');
        setMergedDescription('');

        // Default operation: 'individual' (user can switch to 'split' or 'merge' in 1 click)
        setStep2Operation('individual');

        // Load existing documents of this expediente
        setLoadingStep2Docs(true);
        axios.get(`/api/documents/expediente/${exp.id}`)
            .then(r => {
                const docs = r.data?.data || [];
                expDocsCacheRef.current[exp.id] = docs;
                setStep2ExistingDocs(docs);
            })
            .catch(() => setStep2ExistingDocs([]))
            .finally(() => setLoadingStep2Docs(false));
    };

    const appendMoreFilesToStep2 = (fileList) => {
        if (!step2Expediente || !fileList?.length) return;
        const defaultDate = getDefaultDateForExpediente(step2Expediente);
        const additions = [];
        Array.from(fileList).forEach((file, idx) => {
            const v = validateUploadFile(file);
            if (!v.ok) return;
            const guessed = guessTypologyFromFilename(file.name, step2Typologies);
            additions.push({
                id: `s2_add_${Date.now()}_${idx}`,
                file,
                url: URL.createObjectURL(file),
                sourceTrayId: null,
                creationDate: defaultDate,
                typologyName: guessed ? guessed.name : '',
                assignedName: guessed ? buildPreviewFilename(guessed, guessed.name) : '',
                assignedNameEdited: false,
                origen: 'ELECTRONICO',
                convertToPdf: false,
                description: '',
                aiStatus: 'idle',
                aiReason: ''
            });
        });
        if (additions.length > 0) {
            setStep2Files(prev => {
                const next = [...prev, ...additions];
                if (next.length >= 2 && step2Operation === 'split') {
                    setStep2Operation('merge');
                }
                return next;
            });
        }
    };

    const handleDropOnExpedienteCard = (e, exp) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOverExpId(null);

        // Case A: Dragged from Left Tray (custom MIME data)
        const trayJson = e.dataTransfer?.getData('application/x-sena-tray-ids');
        if (trayJson) {
            try {
                const trayIds = JSON.parse(trayJson);
                if (Array.isArray(trayIds) && trayIds.length > 0) {
                    const matchedTrayItems = items.filter(it => trayIds.includes(it.id) && it.saveState !== 'saved');
                    const extractedFiles = [];
                    const extractedIds = [];
                    matchedTrayItems.forEach(it => {
                        it.files.forEach(f => {
                            extractedFiles.push(f);
                            extractedIds.push(it.id);
                        });
                    });
                    if (extractedFiles.length > 0) {
                        openStep2WithFiles(exp, extractedFiles, extractedIds);
                        return;
                    }
                }
            } catch (_) {}
        }

        // Case B: Dragged directly from Windows File Explorer / Desktop
        if (e.dataTransfer?.files?.length > 0) {
            openStep2WithFiles(exp, Array.from(e.dataTransfer.files), []);
        }
    };

    const handleTrayDragStart = (e, item) => {
        // If dragged item is checked, drag ALL checked pending items together; otherwise drag just this item
        const checkedPending = items.filter(it => it.checked && it.saveState !== 'saved');
        const idsToDrag = (item.checked && checkedPending.length > 1)
            ? checkedPending.map(x => x.id)
            : [item.id];
        e.dataTransfer.setData('application/x-sena-tray-ids', JSON.stringify(idsToDrag));
        e.dataTransfer.effectAllowed = 'copyMove';
    };

    const classifyStep2EntryWithAI = async (idx) => {
        const entry = step2Files[idx];
        if (!entry) return;
        const fmt = getFormatMeta(entry.file.name);
        if (!['pdf', 'word', 'excel', 'ppt', 'email', 'text', 'image'].includes(fmt.kind)) return;

        setStep2Files(prev => prev.map((x, i) => i === idx ? { ...x, aiStatus: 'loading' } : x));
        try {
            const fd = new FormData();
            fd.append('file', entry.file);
            const sub = step2Expediente?.subserie || '';
            const qs = sub ? `?subserie=${encodeURIComponent(sub)}` : '';
            const res = await axios.post(`/api/ai/classify-document${qs}`, fd, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            const sug = res.data?.tipologia_sugerida;
            const razon = res.data?.razon || '';
            if (sug && sug !== 'Desconocida') {
                const cleanSug = normTypKey(sug);
                const matched = step2Typologies.find(t => {
                    const ct = normTypKey(t.name);
                    return ct === cleanSug || cleanSug.includes(ct) || ct.includes(cleanSug);
                });
                const chosenName = matched ? matched.name : sug;
                const autoName = buildPreviewFilename(matched, chosenName);

                setStep2Files(prev => prev.map((x, i) => i === idx ? {
                    ...x,
                    aiStatus: 'done',
                    aiReason: razon,
                    typologyName: chosenName,
                    assignedName: x.assignedNameEdited ? x.assignedName : autoName
                } : x));

                if (step2Operation === 'merge' && idx === 0 && !mergedTypologyName) {
                    setMergedTypologyName(chosenName);
                    setMergedAssignedName(autoName);
                }
            } else {
                setStep2Files(prev => prev.map((x, i) => i === idx ? { ...x, aiStatus: 'done', aiReason: razon || 'Sin coincidencia automática.' } : x));
            }
        } catch (err) {
            setStep2Files(prev => prev.map((x, i) => i === idx ? { ...x, aiStatus: 'error', aiReason: err.message } : x));
        }
    };

    const assignChecklistTypologyInStep2 = (typ) => {
        if (!typ) return;
        const autoName = buildPreviewFilename(typ, typ.name);

        if (step2Operation === 'merge') {
            setMergedTypologyName(typ.name);
            setMergedAssignedName(autoName);
            return;
        }

        if (step2Operation === 'split') {
            setSplitRanges(prev => {
                const emptyIdx = prev.findIndex(r => !r.typologyName);
                const targetIdx = emptyIdx !== -1 ? emptyIdx : prev.length - 1;
                return prev.map((r, i) => i === targetIdx ? { ...r, typologyName: typ.name, assignedName: autoName } : r);
            });
            return;
        }

        // Individual mode: apply to active previewed file, then advance to next unclassified file
        const targetIdx = step2Files[step2PreviewIdx] ? step2PreviewIdx : 0;
        setStep2Files(prev => prev.map((f, i) => i === targetIdx ? {
            ...f,
            typologyName: typ.name,
            assignedName: f.assignedNameEdited ? f.assignedName : autoName
        } : f));
        const nextUnclassified = step2Files.findIndex((f, i) => i !== targetIdx && !f.typologyName);
        if (nextUnclassified !== -1) setStep2PreviewIdx(nextUnclassified);
    };

    const moveStep2File = (idx, dir) => {
        const target = idx + dir;
        if (target < 0 || target >= step2Files.length) return;
        setStep2Files(prev => {
            const copy = [...prev];
            const tmp = copy[idx];
            copy[idx] = copy[target];
            copy[target] = tmp;
            return copy;
        });
        setStep2PreviewIdx(target);
    };

    const removeStep2File = (idx) => {
        if (step2Files.length <= 1) {
            setStep2Expediente(null);
            setStep2Files([]);
            return;
        }
        setStep2Files(prev => prev.filter((_, i) => i !== idx));
        setStep2PreviewIdx(p => Math.max(0, Math.min(p, step2Files.length - 2)));
    };

    const saveStep2ToExpediente = async (returnToStep1 = true) => {
        if (!step2Expediente || step2Files.length === 0) return;

        // Validate according to selected operation
        if (step2Operation === 'merge') {
            if (step2Files.length < 2) {
                alert('Para unir en 1 solo PDF debe tener al menos 2 archivos cargados. Use "+ Agregar otro archivo" o elija "Guardar Individual".');
                return;
            }
            if (!mergedTypologyName) {
                alert('Seleccione la Tipología Documental TRD para el PDF unido.');
                return;
            }
            if (!mergedDate) {
                alert('Indique la Fecha del Documento.');
                return;
            }
        } else if (step2Operation === 'split') {
            if (splitRanges.length === 0) {
                alert('Agregue al menos un rango de páginas para dividir el documento.');
                return;
            }
            for (let i = 0; i < splitRanges.length; i++) {
                const r = splitRanges[i];
                if (!r.typologyName) {
                    alert(`Seleccione la Tipología TRD para el Rango #${i + 1} (págs. ${r.start}-${r.end}).`);
                    return;
                }
                if (Number(r.start) < 1 || Number(r.end) < Number(r.start)) {
                    alert(`El Rango #${i + 1} tiene páginas inválidas (${r.start} a ${r.end}).`);
                    return;
                }
                if (step2PdfPageCount && (Number(r.start) > step2PdfPageCount || Number(r.end) > step2PdfPageCount)) {
                    alert(`El Rango #${i + 1} (págs. ${r.start}-${r.end}) excede el total de páginas del PDF (${step2PdfPageCount} página${step2PdfPageCount === 1 ? '' : 's'}). Use números entre 1 y ${step2PdfPageCount}.`);
                    return;
                }
            }
        } else {
            for (const f of step2Files) {
                if (!f.typologyName) {
                    alert(`Seleccione la Tipología Documental TRD para "${f.file.name}".`);
                    return;
                }
                if (!f.creationDate) {
                    alert(`Indique la Fecha del Documento para "${f.file.name}".`);
                    return;
                }
            }
        }

        setStep2Saving(true);
        try {
            let savedDocsCount = 0;

            if (step2Operation === 'merge') {
                const fd = new FormData();
                step2Files.forEach(f => fd.append('files', f.file));
                fd.append('expediente', JSON.stringify(step2Expediente));
                fd.append('typology_name', mergedTypologyName);
                fd.append('custom_filename', mergedAssignedName || '');
                fd.append('document_date', mergedDate);
                fd.append('origen', mergedOrigen || 'ELECTRONICO');
                fd.append('description', mergedDescription || '');

                await axios.post('/api/documents/merge-upload', fd, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
                savedDocsCount = 1;
            } else if (step2Operation === 'split') {
                const entry = step2Files[0];
                const fd = new FormData();
                fd.append('file', entry.file);
                fd.append('expediente', JSON.stringify(step2Expediente));
                fd.append('document_date', splitRanges[0]?.creationDate || entry.creationDate);
                fd.append('origen', splitRanges[0]?.origen || 'ELECTRONICO');
                fd.append('convert_to_pdf', 'true');
                fd.append('split', 'true');
                const typsPayload = splitRanges.map(r => ({
                    name: r.typologyName,
                    custom_filename: r.assignedName || '',
                    range: `${r.start}-${r.end}`,
                    description: r.description || '',
                    document_date: r.creationDate || entry.creationDate,
                    origen: r.origen || 'ELECTRONICO'
                }));
                fd.append('typology', JSON.stringify(typsPayload));

                await axios.post('/api/documents/upload', fd, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
                savedDocsCount = splitRanges.length;
            } else {
                let cursor = 0;
                const workerCount = Math.min(3, Math.max(1, step2Files.length));
                await Promise.all(
                    Array.from({ length: workerCount }, async () => {
                        while (cursor < step2Files.length) {
                            const entry = step2Files[cursor++];
                            const fd = new FormData();
                            fd.append('file', entry.file);
                            fd.append('expediente', JSON.stringify(step2Expediente));
                            fd.append('document_date', entry.creationDate);
                            fd.append('origen', entry.origen || 'ELECTRONICO');
                            fd.append('convert_to_pdf', entry.convertToPdf ? 'true' : 'false');
                            fd.append('split', 'false');
                            fd.append('typology', JSON.stringify([{
                                name: entry.typologyName,
                                custom_filename: entry.assignedName || '',
                                range: '1',
                                description: entry.description || ''
                            }]));

                            await axios.post('/api/documents/upload', fd, {
                                headers: { 'Content-Type': 'multipart/form-data' }
                            });
                            savedDocsCount++;
                        }
                    })
                );
            }

            // Mark or remove used Left Tray items
            const usedTrayIds = new Set(step2Files.map(x => x.sourceTrayId).filter(Boolean));
            if (usedTrayIds.size > 0) {
                setItems(prev => prev.filter(it => !usedTrayIds.has(it.id)));
            }

            // Update Step 1 expediente doc_count optimistically & invalidate cache
            delete expDocsCacheRef.current[step2Expediente.id];
            setStep1Expedientes(prev => prev.map(e =>
                Number(e.id) === Number(step2Expediente.id)
                    ? { ...e, doc_count: Number(e.doc_count || 0) + savedDocsCount }
                    : e
            ));

            setToastBanner({
                expId: step2Expediente.id,
                expCode: step2Expediente.expediente_code || `#${step2Expediente.id}`,
                expTitle: step2Expediente.title || '',
                count: savedDocsCount
            });

            if (returnToStep1) {
                setStep2Expediente(null);
                setStep2Files([]);
            } else {
                // Refresh existing docs inside Step 2 and clear queue for next drop
                setStep2Files([]);
                const r = await axios.get(`/api/documents/expediente/${step2Expediente.id}`);
                setStep2ExistingDocs(r.data?.data || []);
            }
        } catch (err) {
            alert('Error al guardar en el expediente: ' + (err.response?.data?.error || err.message));
        } finally {
            setStep2Saving(false);
        }
    };

    // ═══════════════════════════════════════════════════════════════════════════
    // MODO LOTE MULTI-EXPEDIENTE (FUNCIONES EXISTENTES PRESERVADAS AL 100%)
    // ═══════════════════════════════════════════════════════════════════════════
    const activeItem = items.find(x => x.id === activeId) || null;

    useEffect(() => {
        setActiveSubFileIdx(0);
        const primarySubserie = activeItem?.targetExpedientes?.[0]?.subserie || '';
        loadTypologiesForSubserie(primarySubserie, true);
    }, [activeId, activeItem?.targetExpedientes?.[0]?.subserie, allFallbackTypologies.length]);

    const singleTargetExpId = activeItem?.targetExpedientes?.length === 1 ? activeItem.targetExpedientes[0].id : null;
    useEffect(() => {
        if (!singleTargetExpId) {
            setActiveExpDocs([]);
            setLoadingExpDocs(false);
            return;
        }
        if (expDocsCacheRef.current[singleTargetExpId]) {
            setActiveExpDocs(expDocsCacheRef.current[singleTargetExpId]);
            return;
        }
        let cancelled = false;
        setLoadingExpDocs(true);
        axios.get(`/api/documents/expediente/${singleTargetExpId}`)
            .then(res => {
                const list = res.data?.data || [];
                expDocsCacheRef.current[singleTargetExpId] = list;
                if (!cancelled) setActiveExpDocs(list);
            })
            .catch(() => {
                if (!cancelled) setActiveExpDocs([]);
            })
            .finally(() => {
                if (!cancelled) setLoadingExpDocs(false);
            });
        return () => { cancelled = true; };
    }, [singleTargetExpId]);

    const runExpedienteSearch = async (termVal) => {
        setSearchingExp(true);
        try {
            const res = await axios.get(`/api/expedientes/search?term=${encodeURIComponent((termVal || '').trim())}`);
            setExpResults((res.data?.data || []).slice(0, 80));
        } catch (err) {
            console.error('Error buscando expedientes:', err);
        } finally {
            setSearchingExp(false);
        }
    };

    const handleExpSearchInput = (val) => {
        setExpSearchTerm(val);
        if (expDebounceRef.current) clearTimeout(expDebounceRef.current);
        if (!val || val.trim().length < 2) {
            if (!val) setExpResults([]);
            return;
        }
        expDebounceRef.current = setTimeout(() => {
            runExpedienteSearch(val);
        }, 300);
    };

    const addFilesToTray = async (fileList) => {
        const rejected = [];
        const validFiles = Array.from(fileList || []).filter(f => {
            const v = validateUploadFile(f);
            if (!v.ok) {
                rejected.push(v.reason);
                return false;
            }
            return true;
        });

        if (rejected.length > 0) {
            alert('Archivos omitidos:\n• ' + rejected.join('\n• '));
        }
        if (validFiles.length === 0) return;

        const nowIso = new Date().toISOString().slice(0, 16);
        const newEntries = validFiles.map(f => {
            const guessedTyp = guessTypologyFromFilename(f.name, allFallbackTypologies);
            return {
                id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                files: [f],
                urls: [URL.createObjectURL(f)],
                displayName: f.name,
                checked: false,
                targetExpedientes: [],
                autoMatched: false,
                typologyName: guessedTyp ? guessedTyp.name : '',
                customFilename: guessedTyp ? buildPreviewFilename(guessedTyp, guessedTyp.name) : '',
                customFilenameEdited: false,
                documentDate: nowIso,
                origen: 'ELECTRONICO',
                convertToPdf: false,
                description: '',
                aiStatus: 'idle',
                aiReason: '',
                saveState: 'pending',
                saveError: '',
                savedDocs: []
            };
        });

        setItems(prev => {
            const merged = [...prev, ...newEntries];
            if (!activeId && newEntries.length > 0) {
                setActiveId(newEntries[0].id);
            }
            return merged;
        });

        const tokenToEntryIds = {};
        const allTokens = [];
        for (const entry of newEntries) {
            const toks = extractCandidateTokensFromFilename(entry.displayName);
            for (const tk of toks) {
                if (!tokenToEntryIds[tk]) {
                    tokenToEntryIds[tk] = [];
                    allTokens.push(tk);
                }
                tokenToEntryIds[tk].push(entry.id);
            }
        }

        if (allTokens.length > 0) {
            try {
                const matchRes = await axios.post('/api/expedientes/batch-match', { tokens: allTokens });
                const matches = matchRes.data?.matches || {};
                if (Object.keys(matches).length > 0) {
                    setItems(prev => prev.map(item => {
                        if (item.targetExpedientes.length > 0) return item;
                        const toks = extractCandidateTokensFromFilename(item.displayName);
                        for (const tk of toks) {
                            const candidates = matches[tk];
                            if (Array.isArray(candidates) && candidates.length === 1) {
                                const matchedExp = candidates[0];
                                const defaultDate = getDefaultDateForExpediente(matchedExp);
                                return {
                                    ...item,
                                    targetExpedientes: [matchedExp],
                                    autoMatched: true,
                                    documentDate: defaultDate
                                };
                            }
                        }
                        return item;
                    }));
                }
            } catch (err) {
                console.warn('Pre-match automático omitido:', err.message);
            }
        }
    };

    const updateActiveItem = (patch) => {
        if (!activeId) return;
        setItems(prev => prev.map(it => (it.id === activeId ? { ...it, ...patch } : it)));
    };

    const assignSingleExpedienteToActive = (exp) => {
        if (!activeItem || !exp) return;
        updateActiveItem({
            targetExpedientes: [exp],
            documentDate: getDefaultDateForExpediente(exp),
            saveState: activeItem.saveState === 'saved' ? 'saved' : 'pending'
        });
    };

    const addRelatedExpedienteToActive = (exp) => {
        if (!activeItem || !exp) return;
        const exists = activeItem.targetExpedientes.some(e => Number(e.id) === Number(exp.id));
        if (exists) return;
        updateActiveItem({
            targetExpedientes: [...activeItem.targetExpedientes, exp]
        });
    };

    const addAllResultsToActive = () => {
        if (!activeItem || expResults.length === 0) return;
        const existingIds = new Set(activeItem.targetExpedientes.map(e => Number(e.id)));
        const additions = expResults.filter(e => !existingIds.has(Number(e.id)));
        updateActiveItem({
            targetExpedientes: [...activeItem.targetExpedientes, ...additions]
        });
    };

    const applyExpedientesToChecked = () => {
        if (!activeItem || activeItem.targetExpedientes.length === 0) return;
        const targetCopy = [...activeItem.targetExpedientes];
        setItems(prev => prev.map(it => {
            if (!it.checked || it.saveState === 'saved') return it;
            return { ...it, targetExpedientes: targetCopy };
        }));
    };

    const applyTypologyToChecked = () => {
        if (!activeItem || !activeItem.typologyName) return;
        const matchedTyp = activeTypologies.find(t => t.name === activeItem.typologyName);
        setItems(prev => prev.map(it => {
            if (!it.checked || it.saveState === 'saved') return it;
            return {
                ...it,
                typologyName: activeItem.typologyName,
                customFilename: it.customFilenameEdited ? it.customFilename : buildPreviewFilename(matchedTyp, activeItem.typologyName)
            };
        }));
    };

    const mergeCheckedItemsIntoOne = () => {
        const checkedItems = items.filter(it => it.checked && it.saveState !== 'saved');
        if (checkedItems.length < 2) {
            alert('Marque al menos 2 archivos pendientes en la bandeja izquierda para unirlos en un solo PDF.');
            return;
        }
        const first = checkedItems[0];
        const combinedFiles = checkedItems.flatMap(it => it.files);
        const combinedUrls = checkedItems.flatMap(it => it.urls);
        const mergedEntry = {
            ...first,
            id: `merged_${Date.now()}`,
            files: combinedFiles,
            urls: combinedUrls,
            displayName: `Unido (${combinedFiles.length} archivos): ${first.files[0]?.name || 'Documento.pdf'}`,
            checked: false
        };
        const checkedIds = new Set(checkedItems.map(it => it.id));
        setItems(prev => {
            const remaining = prev.filter(it => !checkedIds.has(it.id));
            return [mergedEntry, ...remaining];
        });
        setActiveId(mergedEntry.id);
    };

    const classifySingleItemWithAI = async (item) => {
        const firstReadable = item.files.find(f => ['pdf', 'word', 'excel', 'ppt', 'email', 'text', 'image'].includes(getFormatMeta(f.name).kind));
        if (!firstReadable) return;

        setItems(prev => prev.map(x => x.id === item.id ? { ...x, aiStatus: 'loading' } : x));
        try {
            const subCode = item.targetExpedientes?.[0]?.subserie || '';
            const bundle = await loadTypologiesForSubserie(subCode, true);
            const typList = bundle.list || [];
            const fd = new FormData();
            fd.append('file', firstReadable);
            const qs = subCode ? `?subserie=${encodeURIComponent(subCode)}` : '';
            const res = await axios.post(`/api/ai/classify-document${qs}`, fd, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            const sug = res.data?.tipologia_sugerida;
            const razon = res.data?.razon || '';
            if (sug && sug !== 'Desconocida') {
                const cleanSug = normTypKey(sug);
                const matched = typList.find(t => {
                    const cleanT = normTypKey(t.name);
                    return cleanT === cleanSug || cleanSug.includes(cleanT) || cleanT.includes(cleanSug);
                });
                const chosenName = matched ? matched.name : sug;
                setItems(prev => prev.map(x => x.id === item.id ? {
                    ...x,
                    aiStatus: 'done',
                    aiReason: razon,
                    typologyName: chosenName,
                    customFilename: x.customFilenameEdited ? x.customFilename : buildPreviewFilename(matched, chosenName)
                } : x));
            } else {
                setItems(prev => prev.map(x => x.id === item.id ? { ...x, aiStatus: 'done', aiReason: razon || 'Sin coincidencia exacta.' } : x));
            }
        } catch (err) {
            setItems(prev => prev.map(x => x.id === item.id ? { ...x, aiStatus: 'error', aiReason: err.message } : x));
        }
    };

    const runBatchAIClassification = async () => {
        const targets = items.filter(it => it.saveState !== 'saved' && !it.typologyName);
        if (targets.length === 0) {
            alert('Todos los archivos pendientes ya tienen una tipología asignada.');
            return;
        }
        setAiBatchRunning(true);
        for (const it of targets) {
            await classifySingleItemWithAI(it);
        }
        setAiBatchRunning(false);
    };

    const saveSingleItem = async (item) => {
        if (!item || item.targetExpedientes.length === 0 || !item.typologyName) return false;
        setItems(prev => prev.map(x => x.id === item.id ? { ...x, saveState: 'saving', saveError: '' } : x));
        try {
            const fd = new FormData();
            item.files.forEach(f => fd.append('files', f));
            fd.append('expediente_ids', JSON.stringify(item.targetExpedientes.map(e => e.id)));
            fd.append('typology_name', item.typologyName);
            fd.append('document_date', item.documentDate || new Date().toISOString());
            fd.append('origen', item.origen || 'ELECTRONICO');
            fd.append('convert_to_pdf', item.convertToPdf ? 'true' : 'false');
            fd.append('description', item.description || '');
            if (item.targetExpedientes.length === 1 && item.customFilenameEdited && item.customFilename) {
                fd.append('custom_filename', item.customFilename);
            }

            const res = await axios.post('/api/documents/classify-multi-expediente', fd, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            item.targetExpedientes.forEach(e => {
                delete expDocsCacheRef.current[e.id];
            });
            if (item.targetExpedientes.length === 1 && Number(item.targetExpedientes[0].id) === Number(singleTargetExpId)) {
                axios.get(`/api/documents/expediente/${singleTargetExpId}`)
                    .then(r => {
                        const rows = r.data?.data || [];
                        expDocsCacheRef.current[singleTargetExpId] = rows;
                        setActiveExpDocs(rows);
                    })
                    .catch(() => {});
            }
            setItems(prev => prev.map(x => x.id === item.id ? {
                ...x,
                saveState: 'saved',
                saveError: '',
                checked: false,
                savedDocs: res.data?.documents || []
            } : x));
            return true;
        } catch (err) {
            const msg = err.response?.data?.error || err.message || 'Error al guardar';
            setItems(prev => prev.map(x => x.id === item.id ? { ...x, saveState: 'error', saveError: msg } : x));
            return false;
        }
    };

    const isItemReady = (it) => it.saveState !== 'saved' && it.targetExpedientes.length > 0 && Boolean(it.typologyName);

    const saveAllReadyItems = async () => {
        const readyList = items.filter(isItemReady);
        if (readyList.length === 0) {
            alert('No hay documentos listos. Asigne al menos un expediente y una tipología TRD.');
            return;
        }
        setSavingBatch(true);
        setSaveProgress({ current: 0, total: readyList.length });
        let okCount = 0;
        for (let i = 0; i < readyList.length; i++) {
            setSaveProgress({ current: i + 1, total: readyList.length });
            const ok = await saveSingleItem(readyList[i]);
            if (ok) okCount++;
        }
        setSavingBatch(false);
        const nextPending = items.find(it => it.saveState !== 'saved' && !readyList.some(r => r.id === it.id));
        if (nextPending) setActiveId(nextPending.id);
        alert(`✅ Proceso completado: ${okCount} de ${readyList.length} documento(s) guardados y organizados en sus expedientes.`);
    };

    const removeItem = (id) => {
        setItems(prev => {
            const next = prev.filter(x => x.id !== id);
            if (activeId === id) {
                setActiveId(next[0]?.id || null);
            }
            return next;
        });
    };

    // Derived values
    const totalCount = items.length;
    const readyCount = items.filter(isItemReady).length;
    const savedCount = items.filter(it => it.saveState === 'saved').length;
    const unassignedCount = items.filter(it => it.saveState !== 'saved' && (!it.typologyName || it.targetExpedientes.length === 0)).length;
    const checkedCount = items.filter(it => it.checked && it.saveState !== 'saved').length;

    const visibleTrayItems = items.filter(it => {
        if (trayFilter === 'pendientes') return it.saveState !== 'saved' && !isItemReady(it);
        if (trayFilter === 'listos') return isItemReady(it);
        if (trayFilter === 'guardados') return it.saveState === 'saved';
        return true;
    });

    const uniqueStep1Subseries = Array.from(new Set(step1Expedientes.map(e => e.subserie).filter(Boolean))).sort();
    const visibleStep1Expedientes = step1Expedientes.filter(e =>
        step1SubserieFilter === 'ALL' ? true : e.subserie === step1SubserieFilter
    );

    // Step 2 filtered typologies & stages
    const step2Stages = (() => {
        const st = [];
        step2Typologies.forEach(t => {
            if (t.stage && !st.includes(t.stage)) {
                if (!step2AllowedStages || step2AllowedStages.length === 0 || step2AllowedStages.includes(t.stage)) {
                    st.push(t.stage);
                }
            }
        });
        return st;
    })();

    const filteredStep2Typologies = step2Typologies.filter(t => {
        if (step2AllowedStages && step2AllowedStages.length > 0 && t.stage && !step2AllowedStages.includes(t.stage)) return false;
        if (step2StageFilter !== 'ALL' && t.stage && t.stage !== step2StageFilter) return false;
        if (step2TypSearch.trim()) {
            return normalizeStr(t.name).includes(normalizeStr(step2TypSearch));
        }
        return true;
    });

    const savedStep2TypKeys = new Set((step2ExistingDocs || []).map(d => normTypKey(d.typology_name)));
    const missingStep2Typologies = filteredStep2Typologies.filter(t => !savedStep2TypKeys.has(normTypKey(t.name)));

    // Multi-expediente dropdown typologies
    const stagesInDropdown = (() => {
        const st = [];
        activeTypologies.forEach(t => {
            if (t.stage && !st.includes(t.stage)) {
                if (!allowedStages || allowedStages.length === 0 || allowedStages.includes(t.stage)) {
                    st.push(t.stage);
                }
            }
        });
        return st;
    })();

    const filteredDropdownTypologies = activeTypologies.filter(t => {
        if (allowedStages && allowedStages.length > 0 && t.stage && !allowedStages.includes(t.stage)) return false;
        if (stageFilter !== 'ALL' && t.stage && t.stage !== stageFilter) return false;
        if (typologyFilterText.trim()) {
            return normalizeStr(t.name).includes(normalizeStr(typologyFilterText));
        }
        return true;
    });

    const activeStep2Entry = step2Files[step2PreviewIdx] || step2Files[0] || null;

    return (
        <div className="w-full min-w-0 space-y-4">
            {/* Hidden file inputs */}
            <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={UNIVERSAL_FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                    addFilesToTray(e.target.files);
                    e.target.value = null;
                }}
            />
            <input
                ref={step2AddFilesInputRef}
                type="file"
                multiple
                accept={UNIVERSAL_FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                    appendMoreFilesToStep2(e.target.files);
                    e.target.value = null;
                }}
            />
            <input
                ref={cardPickInputRef}
                type="file"
                multiple
                accept={UNIVERSAL_FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                    if (cardPickExpRef.current && e.target.files?.length) {
                        openStep2WithFiles(cardPickExpRef.current, Array.from(e.target.files), []);
                    }
                    e.target.value = null;
                }}
            />

            {/* TOP HEADER + MODE TABS */}
            <div className="module-hero">
                <div className="module-hero-inner">
                    <div className="min-w-0">
                        <h1 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2.5 m-0">
                            <Layers size={22} className="text-[#93C5FD] flex-shrink-0" />
                            <span>Clasificación Masiva de Documentos</span>
                        </h1>
                        <p className="text-xs text-slate-200 mt-1 mb-0">
                            <strong>Paso 1:</strong> Arrastre el documento sobre el expediente destino · <strong>Paso 2:</strong> Asigne Fecha, Tipología TRD y elija <strong>Dividir</strong> o <strong>Unir PDF</strong>.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex rounded-xl bg-white/10 p-1 border border-white/20">
                            <button
                                type="button"
                                onClick={() => setWorkflowMode('rapido_2_pasos')}
                                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                    workflowMode === 'rapido_2_pasos'
                                        ? 'bg-white text-[#0C2146] shadow-sm'
                                        : 'text-slate-100 hover:bg-white/15'
                                }`}
                            >
                                Flujo Ágil (2 Pasos)
                            </button>
                            <button
                                type="button"
                                onClick={() => setWorkflowMode('lote_multi')}
                                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                    workflowMode === 'lote_multi'
                                        ? 'bg-white text-[#0C2146] shadow-sm'
                                    : 'text-slate-700 hover:bg-white'
                            }`}
                        >
                            <Share2 size={13} /> Lote Multi-Expediente (1 doc → varios)
                        </button>
                        <button
                            type="button"
                            onClick={() => setWorkflowMode('sharepoint_import')}
                            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all flex items-center gap-1.5 ${
                                workflowMode === 'sharepoint_import'
                                    ? 'bg-sky-600 text-white shadow-sm'
                                    : 'text-slate-700 hover:bg-white'
                            }`}
                        >
                            🔗 Importar SharePoint
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setShowInventoryPdfModal(true)}
                        className="bg-white text-[#0C2146] hover:bg-[#EFF6FF] px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                    >
                        <FileDown size={15} className="text-[#003893]" /> Inventario PDF
                    </button>
                </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            {/* SUCCESS TOAST BANNER */}
            {toastBanner && (
                <div className="bg-blue-50 border-2 border-blue-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                    <div className="flex items-center gap-2 text-xs text-blue-950 font-semibold">
                        <CheckCircle2 size={18} className="text-blue-600 shrink-0" />
                        <span>
                            ¡Se guardaron <strong>{toastBanner.count} documento(s)</strong> exitosamente en el expediente <strong>{toastBanner.expCode}</strong> ({toastBanner.expTitle})!
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setToastBanner(null)}
                        className="text-xs font-bold text-blue-800 hover:text-blue-950 underline"
                    >
                        Cerrar aviso
                    </button>
                </div>
            )}

            {/* ═════════════════════════════════════════════════════════════════════════
                MODO 1: FLUJO ÁGIL EN 2 PASOS (ARRASTRAR AL EXPEDIENTE → FECHA/TIPOLOGÍA/DIVIDIR/UNIR)
               ═════════════════════════════════════════════════════════════════════════ */}
            {workflowMode === 'rapido_2_pasos' && (
                <>
                    {/* STEPPER BAR */}
                    <div className="bg-white border border-gray-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                            <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-extrabold ${
                                !step2Expediente
                                    ? 'bg-[#003893] text-white shadow-sm'
                                    : 'bg-blue-50 text-blue-800 border border-blue-200 cursor-pointer'
                            }`}
                            onClick={() => step2Expediente && setStep2Expediente(null)}
                            >
                                <span className="w-5 h-5 rounded-full bg-white/25 flex items-center justify-center text-[11px] font-black">1</span>
                                Paso 1: Expedientes Habilitados (Arrastre aquí el documento)
                            </div>

                            <span className="text-gray-400 font-bold">➔</span>

                            <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-extrabold ${
                                step2Expediente
                                    ? 'bg-[#0C2146] text-white shadow-sm'
                                    : 'bg-gray-100 text-gray-400'
                            }`}>
                                <span className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-[11px] font-black">2</span>
                                Paso 2: Fecha, Tipología TRD y Dividir / Unir PDF
                            </div>
                        </div>

                        {!step2Expediente && (
                            <div className="text-[11px] text-gray-500 font-medium">
                                💡 Puede arrastrar archivos <strong>directo desde su PC</strong> sobre la tarjeta del expediente o usar la bandeja izquierda.
                            </div>
                        )}
                    </div>

                    {/* ── VISTA PASO 1: BANDEJA DE ARCHIVOS + TARJETAS DE EXPEDIENTES HABILITADOS ── */}
                    {!step2Expediente ? (
                        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                            {/* COLUMNA IZQUIERDA (4/12): BANDEJA OPCIONAL DE DOCUMENTOS PARA ARRASTRAR */}
                            <div className="xl:col-span-4 bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden flex flex-col xl:sticky xl:top-4">
                                <div className="bg-gradient-to-r from-[#0C2146] to-[#0b4a6f] text-white px-4 py-3 flex items-center justify-between">
                                    <div>
                                        <h2 className="text-sm font-extrabold flex items-center gap-1.5">
                                            📥 Bandeja de Archivos ({items.filter(x => x.saveState !== 'saved').length})
                                        </h2>
                                        <p className="text-[11px] text-blue-200 mt-0.5">
                                            Cargue varios documentos aquí y arrástrelos hacia el expediente derecho
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        className="bg-[#003893] hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1 shadow-sm"
                                    >
                                        <Plus size={13} /> Subir
                                    </button>
                                </div>

                                <div
                                    onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                                    onDragLeave={() => setIsDragging(false)}
                                    onDrop={(e) => {
                                        e.preventDefault();
                                        setIsDragging(false);
                                        if (e.dataTransfer?.files?.length) {
                                            addFilesToTray(e.dataTransfer.files);
                                        }
                                    }}
                                    onClick={() => fileInputRef.current?.click()}
                                    className={`m-3 p-3.5 border-2 border-dashed rounded-xl text-center cursor-pointer transition-all ${
                                        isDragging ? 'border-blue-500 bg-blue-50' : 'border-gray-300 bg-gray-50 hover:bg-gray-100'
                                    }`}
                                >
                                    <Upload size={20} className="mx-auto text-blue-600 mb-1" />
                                    <p className="text-xs font-bold text-gray-700">Suelte sus archivos aquí (PDF, Word, Excel, PPT, Imagen, ZIP)</p>
                                    <p className="text-[11px] text-gray-500">Luego arrastre cada archivo a su expediente a la derecha 👉</p>
                                </div>

                                {items.filter(x => x.saveState !== 'saved').length > 0 && (
                                    <div className="px-3 pb-2 flex items-center justify-between text-[11px] border-b border-gray-100">
                                        <label className="flex items-center gap-1.5 font-bold text-gray-600 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={checkedCount > 0 && checkedCount === items.filter(x => x.saveState !== 'saved').length}
                                                onChange={(e) => {
                                                    const chk = e.target.checked;
                                                    setItems(prev => prev.map(it => it.saveState === 'saved' ? it : { ...it, checked: chk }));
                                                }}
                                                className="rounded text-blue-600"
                                            />
                                            Marcar varios ({checkedCount}) para arrastrar juntos
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => setItems([])}
                                            className="text-red-500 hover:text-red-700 font-bold"
                                        >
                                            Vaciar
                                        </button>
                                    </div>
                                )}

                                <div className="flex-1 overflow-y-auto max-h-[540px] divide-y divide-gray-100">
                                    {items.filter(x => x.saveState !== 'saved').length === 0 ? (
                                        <div className="p-8 text-center text-gray-400 text-xs space-y-1">
                                            <FileText size={28} className="mx-auto opacity-30" />
                                            <p className="font-semibold text-gray-500">Bandeja vacía</p>
                                            <p>Suba archivos aquí o arrástrelos directamente desde su carpeta de Windows sobre cualquier expediente de la derecha.</p>
                                        </div>
                                    ) : (
                                        items.filter(x => x.saveState !== 'saved').map(it => {
                                            const fmt = getFormatMeta(it.files[0]?.name || '');
                                            return (
                                                <div
                                                    key={it.id}
                                                    draggable
                                                    onDragStart={(e) => handleTrayDragStart(e, it)}
                                                    className={`p-3 flex items-center gap-2.5 cursor-grab active:cursor-grabbing hover:bg-blue-50/60 transition-colors ${
                                                        it.checked ? 'bg-blue-50/80' : ''
                                                    }`}
                                                    title="Arrastre este documento sobre la tarjeta del expediente a la derecha"
                                                >
                                                    <GripVertical size={15} className="text-gray-400 shrink-0" />
                                                    <input
                                                        type="checkbox"
                                                        checked={it.checked}
                                                        onClick={(e) => e.stopPropagation()}
                                                        onChange={(e) => setItems(prev => prev.map(x => x.id === it.id ? { ...x, checked: e.target.checked } : x))}
                                                        className="rounded text-blue-600 shrink-0"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-xs font-bold text-gray-800 truncate">
                                                                {fmt.emoji} {it.displayName}
                                                            </span>
                                                            <span className={`text-[9px] px-1.5 py-0.5 rounded border font-extrabold uppercase shrink-0 ${fmt.badgeClass}`}>
                                                                {fmt.label}
                                                            </span>
                                                        </div>
                                                        {it.targetExpedientes.length === 1 && (
                                                            <button
                                                                type="button"
                                                                onClick={() => openStep2WithFiles(it.targetExpedientes[0], it.files, [it.id])}
                                                                className="mt-1 text-[10px] font-extrabold text-blue-700 bg-blue-100 hover:bg-blue-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1"
                                                            >
                                                                ⚡ Coincidencia detectada: {it.targetExpedientes[0].title || it.targetExpedientes[0].expediente_code} (Abrir Paso 2 ➔)
                                                            </button>
                                                        )}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => removeItem(it.id)}
                                                        className="text-gray-300 hover:text-red-500 p-1 shrink-0"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>

                            {/* COLUMNA DERECHA (8/12): TARJETAS DE EXPEDIENTES HABILITADOS (DROP TARGETS) */}
                            <div className="xl:col-span-8 space-y-3">
                                {/* Barra de Búsqueda Instantánea y Filtros de Expedientes */}
                                <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h2 className="text-sm font-extrabold text-gray-900 flex items-center gap-2">
                                            <Folder size={18} className="text-[#003893]" />
                                            Expedientes Habilitados ({visibleStep1Expedientes.length})
                                        </h2>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {[
                                                { id: 'all', label: '📋 Todos' },
                                                { id: 'without_docs', label: '⚠️ Sin documentos' },
                                                { id: 'with_docs', label: '✅ Con documentos' }
                                            ].map(f => (
                                                <button
                                                    key={f.id}
                                                    type="button"
                                                    onClick={() => handleStep1DocFilterChange(f.id)}
                                                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                                        step1DocFilter === f.id
                                                            ? 'bg-[#0C2146] text-white shadow-sm'
                                                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                                    }`}
                                                >
                                                    {f.label}
                                                </button>
                                            ))}
                                            <button
                                                type="button"
                                                onClick={() => fetchStep1Expedientes(step1Search, step1DocFilter)}
                                                className="p-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600"
                                                title="Refrescar expedientes"
                                            >
                                                <RefreshCw size={14} />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                                        <div className="md:col-span-8 relative">
                                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                            <input
                                                type="text"
                                                value={step1Search}
                                                onChange={(e) => handleStep1SearchChange(e.target.value)}
                                                placeholder="Buscar expediente por Cédula, Nombre Aprendiz/Contratista, Ficha, Código 2026EX... o Subserie..."
                                                className="w-full border border-gray-300 rounded-xl pl-9 pr-8 py-2 text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                                            />
                                            {step1Search && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleStep1SearchChange('')}
                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500"
                                                >
                                                    <X size={14} />
                                                </button>
                                            )}
                                        </div>
                                        <div className="md:col-span-4">
                                            <select
                                                value={step1SubserieFilter}
                                                onChange={(e) => setStep1SubserieFilter(e.target.value)}
                                                className="w-full border border-gray-300 rounded-xl px-3 py-2 text-xs font-semibold bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                            >
                                                <option value="ALL">Todas las Series / Subseries ({uniqueStep1Subseries.length})</option>
                                                {uniqueStep1Subseries.map(sub => (
                                                    <option key={sub} value={sub}>{sub}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                </div>

                                {/* Cuadrícula de Expedientes donde se arrastra el documento */}
                                {loadingStep1Exp ? (
                                    <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-sm text-gray-500 font-semibold">
                                        Cargando sus expedientes habilitados...
                                    </div>
                                ) : visibleStep1Expedientes.length === 0 ? (
                                    <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center space-y-2">
                                        <Folder size={36} className="mx-auto text-gray-300" />
                                        <p className="text-sm font-bold text-gray-700">No se encontraron expedientes con ese criterio</p>
                                        <p className="text-xs text-gray-500">Pruebe buscando por número de documento, ficha o limpie el filtro.</p>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[700px] overflow-y-auto pr-1">
                                        {visibleStep1Expedientes.map(exp => {
                                            const isHovered = dragOverExpId === exp.id;
                                            const docCount = Number(exp.doc_count || 0);
                                            const metaInfo = extractExpedienteMetaSummary(exp);
                                            const checkedTrayItems = items.filter(x => x.checked && x.saveState !== 'saved');

                                            return (
                                                <div
                                                    key={exp.id}
                                                    onDragOver={(e) => {
                                                        e.preventDefault();
                                                        if (dragOverExpId !== exp.id) setDragOverExpId(exp.id);
                                                    }}
                                                    onDragLeave={() => setDragOverExpId(null)}
                                                    onDrop={(e) => handleDropOnExpedienteCard(e, exp)}
                                                    className={`rounded-2xl border-2 p-3.5 transition-all flex flex-col justify-between gap-2.5 ${
                                                        isHovered
                                                            ? 'border-dashed border-[#003893] bg-blue-50 ring-4 ring-blue-200 scale-[1.01]'
                                                            : 'border-gray-200 bg-white hover:border-blue-400 hover:shadow-md'
                                                    }`}
                                                >
                                                    <div>
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="text-[11px] font-black bg-[#0C2146] text-white px-2 py-0.5 rounded-md">
                                                                    {exp.expediente_code || `#${exp.id}`}
                                                                </span>
                                                                {exp.subserie && (
                                                                    <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                                                                        {exp.subserie}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                                                                docCount > 0
                                                                    ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                                                    : 'bg-amber-100 text-amber-800 border border-amber-200'
                                                            }`}>
                                                                {docCount > 0 ? `✅ ${docCount} doc(s)` : '⚠️ Sin docs'}
                                                            </span>
                                                        </div>

                                                        <h3 className="text-sm font-extrabold text-gray-900 mt-2 leading-snug line-clamp-2">
                                                            {exp.title || 'Expediente Sin Título'}
                                                        </h3>

                                                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-gray-600">
                                                            {metaInfo.ficha && (
                                                                <span className="bg-blue-50 text-blue-800 border border-blue-100 px-2 py-0.5 rounded font-semibold">
                                                                    Ficha/Contrato: {metaInfo.ficha}
                                                                </span>
                                                            )}
                                                            {metaInfo.docNum && (
                                                                <span className="bg-gray-100 text-gray-700 px-2 py-0.5 rounded font-semibold">
                                                                    ID: {metaInfo.docNum}
                                                                </span>
                                                            )}
                                                            {exp.opening_date && (
                                                                <span className="text-gray-400">
                                                                    Apertura: {String(exp.opening_date).split('T')[0]}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Drop Zone Footer + Quick Action Buttons */}
                                                    <div className={`rounded-xl border border-dashed px-3 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                                                        isHovered ? 'border-blue-600 bg-blue-100/70' : 'border-blue-300 bg-blue-50/50'
                                                    }`}>
                                                        <span className="text-[11px] font-bold text-blue-900">
                                                            {isHovered
                                                                ? '📥 ¡Suelte ahora para ir al Paso 2!'
                                                                : '📥 Arrastre y suelte el documento aquí'}
                                                        </span>

                                                        <div className="flex items-center gap-1.5">
                                                            {checkedTrayItems.length > 0 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const fList = [];
                                                                        const idList = [];
                                                                        checkedTrayItems.forEach(it => {
                                                                            it.files.forEach(f => {
                                                                                fList.push(f);
                                                                                idList.push(it.id);
                                                                            });
                                                                        });
                                                                        openStep2WithFiles(exp, fList, idList);
                                                                    }}
                                                                    className="bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-lg shadow-sm"
                                                                >
                                                                    Pasar marcados ({checkedTrayItems.length})
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    cardPickExpRef.current = exp;
                                                                    cardPickInputRef.current?.click();
                                                                }}
                                                                className="bg-[#003893] hover:bg-blue-700 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-lg flex items-center gap-1 shadow-sm"
                                                            >
                                                                <Upload size={12} /> Elegir archivo
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : (
                        /* ── VISTA PASO 2: FECHA, TIPOLOGÍA TRD Y DIVIDIR / UNIR PDF + VISOR GRANDE ── */
                        <div className="space-y-4">
                            {/* Cabecera del Expediente Seleccionado */}
                            <div className="bg-gradient-to-r from-[#0C2146] to-[#0b4a6f] text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-md">
                                <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="bg-[#003893] text-white text-xs font-black px-2.5 py-0.5 rounded-lg">
                                            PASO 2 · CONFIGURACIÓN DEL DOCUMENTO
                                        </span>
                                        <span className="bg-white/15 px-2.5 py-0.5 rounded-lg text-xs font-bold">
                                            {step2Expediente.expediente_code || `#${step2Expediente.id}`}
                                        </span>
                                        {step2Expediente.subserie && (
                                            <span className="bg-white/10 px-2.5 py-0.5 rounded-lg text-xs">
                                                Subserie: {step2Expediente.subserie}
                                            </span>
                                        )}
                                    </div>
                                    <h2 className="text-lg font-extrabold">{step2Expediente.title}</h2>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => step2AddFilesInputRef.current?.click()}
                                        className="bg-blue-500 hover:bg-blue-600 text-white px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
                                    >
                                        <Plus size={15} /> Agregar otro archivo (ej. para Unir)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setStep2Expediente(null);
                                            setStep2Files([]);
                                        }}
                                        className="bg-white/15 hover:bg-white/25 text-white px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5"
                                    >
                                        <ArrowLeft size={15} /> Volver a Expedientes (Paso 1)
                                    </button>
                                </div>
                            </div>

                            {/* Dos Columnas Amplias: 5/12 Controles (Modo, Fecha, Tipología, Dividir/Unir) | 7/12 Visor Grande */}
                            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                                {/* IZQUIERDA (5/12): OPERACIÓN + FECHA + TIPOLOGÍA */}
                                <div className="xl:col-span-5 bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-4">
                                    {/* 1. Selector de Operación: Individual vs Dividir PDF vs Unir PDF */}
                                    <div>
                                        <label className="block text-[11px] font-extrabold text-gray-600 uppercase mb-2">
                                            1. ¿Qué desea hacer con el documento?
                                        </label>
                                        <div className="grid grid-cols-3 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setStep2Operation('individual')}
                                                className={`p-2.5 rounded-xl border-2 text-xs font-extrabold flex flex-col items-center gap-1 transition-all ${
                                                    step2Operation === 'individual'
                                                        ? 'border-[#003893] bg-blue-50 text-blue-900 shadow-sm'
                                                        : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                                                }`}
                                            >
                                                <FileText size={17} />
                                                <span>Guardar Individual ({step2Files.length})</span>
                                            </button>

                                            <button
                                                type="button"
                                                disabled={step2Files.length !== 1}
                                                onClick={() => setStep2Operation('split')}
                                                title={step2Files.length !== 1 ? 'Disponible cuando hay 1 solo archivo en cola' : 'Dividir un PDF en varios documentos por rangos de páginas'}
                                                className={`p-2.5 rounded-xl border-2 text-xs font-extrabold flex flex-col items-center gap-1 transition-all disabled:opacity-40 ${
                                                    step2Operation === 'split'
                                                        ? 'border-amber-500 bg-amber-50 text-amber-950 shadow-sm'
                                                        : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                                                }`}
                                            >
                                                <Scissors size={17} />
                                                <span>✂️ Dividir PDF</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setStep2Operation('merge')}
                                                className={`p-2.5 rounded-xl border-2 text-xs font-extrabold flex flex-col items-center gap-1 transition-all ${
                                                    step2Operation === 'merge'
                                                        ? 'border-blue-600 bg-blue-50 text-blue-950 shadow-sm'
                                                        : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                                                }`}
                                            >
                                                <Merge size={17} />
                                                <span>🔗 Unir en 1 PDF</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Guía rápida de Tipologías Faltantes del Expediente (Asignación en 1 clic) */}
                                    <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2">
                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <span className="font-extrabold text-amber-950">
                                                📋 Tipologías Pendientes del Expediente ({missingStep2Typologies.length} faltantes)
                                            </span>
                                            <span className="font-bold text-blue-800 bg-blue-100 px-2 py-0.5 rounded-full text-[10px]">
                                                ✅ {step2ExistingDocs.length} doc(s) ya en expediente
                                            </span>
                                        </div>

                                        {step2Stages.length > 0 && (
                                            <div className="flex flex-wrap gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => setStep2StageFilter('ALL')}
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${step2StageFilter === 'ALL' ? 'bg-indigo-600 text-white' : 'bg-white border text-gray-600'}`}
                                                >
                                                    Todas
                                                </button>
                                                {step2Stages.map(st => (
                                                    <button
                                                        key={st}
                                                        type="button"
                                                        onClick={() => setStep2StageFilter(st)}
                                                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${step2StageFilter === st ? 'bg-indigo-600 text-white' : 'bg-white border text-gray-600'}`}
                                                    >
                                                        {st}
                                                    </button>
                                                ))}
                                            </div>
                                        )}

                                        <input
                                            type="text"
                                            value={step2TypSearch}
                                            onChange={(e) => setStep2TypSearch(e.target.value)}
                                            placeholder="🔎 Filtrar tipología rápido (ej. identidad, acta, solicitud, certificado)..."
                                            className="w-full border border-amber-300 bg-white rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500"
                                        />

                                        {loadingStep2Docs ? (
                                            <p className="text-[11px] text-gray-400">Verificando documentos actuales del expediente...</p>
                                        ) : missingStep2Typologies.length > 0 ? (
                                            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                                                {missingStep2Typologies.map((t, idx) => (
                                                    <button
                                                        key={t.id || idx}
                                                        type="button"
                                                        onClick={() => assignChecklistTypologyInStep2(t)}
                                                        className="text-left text-[11px] font-bold px-2.5 py-1 rounded-lg border bg-white hover:bg-blue-600 hover:text-white hover:border-blue-700 text-gray-800 border-amber-300 transition-colors"
                                                        title="Clic para asignar esta tipología"
                                                    >
                                                        #{String(t.trd_order || idx + 1).padStart(2, '0')} {t.name}
                                                    </button>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="text-[11px] font-bold text-blue-700">
                                                🎉 Todas las tipologías de este filtro ya tienen soporte cargado (aún puede elegir cualquiera en la lista inferior).
                                            </p>
                                        )}
                                    </div>

                                    {/* ── FORMULARIO MODO INDIVIDUAL ── */}
                                    {step2Operation === 'individual' && (
                                        <div className="space-y-3 max-h-[430px] overflow-y-auto pr-1">
                                            {step2Files.map((entry, idx) => {
                                                const fmt = getFormatMeta(entry.file.name);
                                                return (
                                                    <div
                                                        key={entry.id}
                                                        onClick={() => setStep2PreviewIdx(idx)}
                                                        className={`rounded-xl border-2 p-3 space-y-2.5 transition-all cursor-pointer ${
                                                            step2PreviewIdx === idx
                                                                ? 'border-blue-500 bg-blue-50/40 shadow-sm'
                                                                : 'border-gray-200 bg-white'
                                                        }`}
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <div className="min-w-0 flex-1 flex items-center gap-1.5">
                                                                <span className="text-xs font-extrabold text-gray-900 truncate">
                                                                    {fmt.emoji} {entry.file.name}
                                                                </span>
                                                                <span className={`text-[9px] px-1.5 py-0.5 rounded border font-extrabold uppercase shrink-0 ${fmt.badgeClass}`}>
                                                                    {entry.convertToPdf ? `${fmt.label} → PDF` : fmt.label}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => { e.stopPropagation(); classifyStep2EntryWithAI(idx); }}
                                                                    disabled={entry.aiStatus === 'loading'}
                                                                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1"
                                                                >
                                                                    <Sparkles size={11} /> {entry.aiStatus === 'loading' ? 'IA...' : 'Sugerir IA'}
                                                                </button>
                                                                {step2Files.length > 1 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => { e.stopPropagation(); removeStep2File(idx); }}
                                                                        className="text-gray-400 hover:text-red-500"
                                                                    >
                                                                        <Trash2 size={14} />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {fmt.canConvertToPdf && !fmt.autoPdf && (
                                                            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 cursor-pointer" onClick={(e) => e.stopPropagation()}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(entry.convertToPdf)}
                                                                    onChange={(e) => {
                                                                        const chk = e.target.checked;
                                                                        setStep2Files(prev => prev.map((x, i) => i === idx ? { ...x, convertToPdf: chk } : x));
                                                                    }}
                                                                    className="rounded text-blue-600"
                                                                />
                                                                Convertir {fmt.label} a PDF automáticamente al guardar
                                                            </label>
                                                        )}

                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" onClick={(e) => e.stopPropagation()}>
                                                            <div>
                                                                <label className="block text-[10px] font-extrabold text-gray-500 uppercase mb-1">
                                                                    📅 Fecha del Documento *
                                                                </label>
                                                                <input
                                                                    type="datetime-local"
                                                                    value={entry.creationDate}
                                                                    onChange={(e) => {
                                                                        const v = e.target.value;
                                                                        setStep2Files(prev => prev.map((x, i) => i === idx ? { ...x, creationDate: v } : x));
                                                                    }}
                                                                    className="w-full border border-gray-300 rounded-lg p-2 text-xs bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-[10px] font-extrabold text-gray-500 uppercase mb-1">
                                                                    Soporte / Origen
                                                                </label>
                                                                <select
                                                                    value={entry.origen}
                                                                    onChange={(e) => {
                                                                        const v = e.target.value;
                                                                        setStep2Files(prev => prev.map((x, i) => i === idx ? { ...x, origen: v } : x));
                                                                    }}
                                                                    className="w-full border border-gray-300 rounded-lg p-2 text-xs font-bold bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                                                >
                                                                    <option value="ELECTRONICO">ELECTRÓNICO</option>
                                                                    <option value="FISICO">FÍSICO / DIGITALIZADO</option>
                                                                </select>
                                                            </div>
                                                        </div>

                                                        <div onClick={(e) => e.stopPropagation()}>
                                                            <label className="block text-[10px] font-extrabold text-gray-500 uppercase mb-1">
                                                                🏷️ Tipología Documental TRD *
                                                            </label>
                                                            <select
                                                                value={entry.typologyName}
                                                                onChange={(e) => {
                                                                    const val = e.target.value;
                                                                    const matched = step2Typologies.find(t => t.name === val);
                                                                    const autoName = buildPreviewFilename(matched, val);
                                                                    setStep2Files(prev => prev.map((x, i) => i === idx ? {
                                                                        ...x,
                                                                        typologyName: val,
                                                                        assignedName: x.assignedNameEdited ? x.assignedName : autoName
                                                                    } : x));
                                                                }}
                                                                className={`w-full border rounded-lg p-2 text-xs font-semibold bg-white focus:ring-2 focus:ring-blue-500 outline-none ${
                                                                    !entry.typologyName ? 'border-amber-400 bg-amber-50/40' : 'border-gray-300'
                                                                }`}
                                                            >
                                                                <option value="">-- Seleccione Tipología Oficial TRD ({filteredStep2Typologies.length}) --</option>
                                                                {entry.typologyName && !filteredStep2Typologies.some(t => t.name === entry.typologyName) && (
                                                                    <option value={entry.typologyName}>{entry.typologyName}</option>
                                                                )}
                                                                {filteredStep2Typologies.map((t, tIdx) => {
                                                                    const loaded = savedStep2TypKeys.has(normTypKey(t.name));
                                                                    return (
                                                                        <option key={t.id || tIdx} value={t.name}>
                                                                            {String(t.trd_order || tIdx + 1).padStart(2, '0')} - {t.name}{t.stage ? ` [${t.stage}]` : ''}{loaded ? ' ✅ [Ya cargado]' : ''}
                                                                        </option>
                                                                    );
                                                                })}
                                                            </select>
                                                        </div>

                                                        {entry.typologyName && (
                                                            <div onClick={(e) => e.stopPropagation()}>
                                                                <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                                                                    Nombre TRD Asignado
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    value={entry.assignedName}
                                                                    onChange={(e) => {
                                                                        const v = e.target.value;
                                                                        setStep2Files(prev => prev.map((x, i) => i === idx ? { ...x, assignedName: v, assignedNameEdited: true } : x));
                                                                    }}
                                                                    className="w-full border border-blue-300 rounded-lg p-1.5 text-xs font-semibold bg-white"
                                                                />
                                                            </div>
                                                        )}

                                                        {entry.aiReason && (
                                                            <p className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-100 rounded-lg p-2">
                                                                ✨ <strong>IA:</strong> {entry.aiReason}
                                                            </p>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* ── FORMULARIO MODO DIVIDIR PDF POR RANGOS ── */}
                                    {step2Operation === 'split' && (
                                        <div className="space-y-3 bg-amber-50/40 border border-amber-200 rounded-xl p-3">
                                            <div className="flex items-center justify-between">
                                                <div className="flex flex-col">
                                                    <span className="text-xs font-extrabold text-amber-950">
                                                        ✂️ Rangos de Páginas ({splitRanges.length} documento{splitRanges.length !== 1 ? 's' : ''} resultante{splitRanges.length !== 1 ? 's' : ''})
                                                    </span>
                                                    {step2PdfPageCount ? (
                                                        <span className="text-[10px] font-bold text-blue-800">
                                                            📄 Este PDF tiene {step2PdfPageCount} página{step2PdfPageCount === 1 ? '' : 's'} (use rangos de 1 a {step2PdfPageCount})
                                                        </span>
                                                    ) : null}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const lastEnd = Number(splitRanges[splitRanges.length - 1]?.end || 1);
                                                        const nextStart = step2PdfPageCount ? Math.min(lastEnd + 1, step2PdfPageCount) : lastEnd + 1;
                                                        const defaultDate = splitRanges[0]?.creationDate || getDefaultDateForExpediente(step2Expediente);
                                                        setSplitRanges(prev => [
                                                            ...prev,
                                                            {
                                                                id: `rng_${Date.now()}_${prev.length + 1}`,
                                                                start: nextStart,
                                                                end: nextStart,
                                                                creationDate: defaultDate,
                                                                typologyName: '',
                                                                assignedName: '',
                                                                origen: 'ELECTRONICO',
                                                                description: ''
                                                            }
                                                        ]);
                                                    }}
                                                    className="bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-lg flex items-center gap-1"
                                                >
                                                    <Plus size={12} /> Agregar Rango
                                                </button>
                                            </div>

                                            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                                                {splitRanges.map((rng, rIdx) => {
                                                    const outOfBounds = step2PdfPageCount && (Number(rng.start) > step2PdfPageCount || Number(rng.end) > step2PdfPageCount);
                                                    return (
                                                    <div key={rng.id} className={`bg-white border rounded-xl p-3 space-y-2 shadow-sm ${outOfBounds ? 'border-red-400 bg-red-50/40' : 'border-amber-300'}`}>
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-xs font-black text-amber-900">Rango #{rIdx + 1}</span>
                                                            <div className="flex items-center gap-1.5 text-xs">
                                                                <span className="text-[11px] font-bold text-gray-600">De pág:</span>
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    max={step2PdfPageCount || undefined}
                                                                    value={rng.start}
                                                                    onChange={(e) => {
                                                                        const v = Math.max(1, Number(e.target.value || 1));
                                                                        setSplitRanges(prev => prev.map((x, i) => i === rIdx ? { ...x, start: v, end: Math.max(v, Number(x.end || v)) } : x));
                                                                    }}
                                                                    className={`w-16 border rounded p-1 text-center font-extrabold ${outOfBounds ? 'border-red-500 text-red-700' : 'border-gray-300'}`}
                                                                />
                                                                <span className="text-[11px] font-bold text-gray-600">a pág:</span>
                                                                <input
                                                                    type="number"
                                                                    min={rng.start}
                                                                    max={step2PdfPageCount || undefined}
                                                                    value={rng.end}
                                                                    onChange={(e) => {
                                                                        const v = Math.max(Number(rng.start || 1), Number(e.target.value || 1));
                                                                        setSplitRanges(prev => prev.map((x, i) => i === rIdx ? { ...x, end: v } : x));
                                                                    }}
                                                                    className={`w-16 border rounded p-1 text-center font-extrabold ${outOfBounds ? 'border-red-500 text-red-700' : 'border-gray-300'}`}
                                                                />
                                                                {splitRanges.length > 1 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setSplitRanges(prev => prev.filter((_, i) => i !== rIdx))}
                                                                        className="text-gray-400 hover:text-red-500 ml-1"
                                                                    >
                                                                        <Trash2 size={14} />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                        {outOfBounds && (
                                                            <div className="text-[10px] font-bold text-red-700 bg-red-100 border border-red-300 rounded px-2 py-1">
                                                                ⚠️ Este rango excede el total de páginas del PDF ({step2PdfPageCount} página{step2PdfPageCount === 1 ? '' : 's'}).
                                                            </div>
                                                        )}

                                                        <div>
                                                            <label className="block text-[10px] font-extrabold text-gray-500 uppercase mb-1">📅 Fecha del Documento *</label>
                                                            <input
                                                                type="datetime-local"
                                                                value={rng.creationDate}
                                                                onChange={(e) => {
                                                                    const v = e.target.value;
                                                                    setSplitRanges(prev => prev.map((x, i) => i === rIdx ? { ...x, creationDate: v } : x));
                                                                }}
                                                                className="w-full border border-gray-300 rounded-lg p-1.5 text-xs"
                                                            />
                                                        </div>

                                                        <div>
                                                            <label className="block text-[10px] font-extrabold text-gray-500 uppercase mb-1">🏷️ Tipología TRD del Rango *</label>
                                                            <select
                                                                value={rng.typologyName}
                                                                onChange={(e) => {
                                                                    const val = e.target.value;
                                                                    const matched = step2Typologies.find(t => t.name === val);
                                                                    const autoName = buildPreviewFilename(matched, val);
                                                                    setSplitRanges(prev => prev.map((x, i) => i === rIdx ? { ...x, typologyName: val, assignedName: autoName } : x));
                                                                }}
                                                                className="w-full border border-gray-300 rounded-lg p-1.5 text-xs font-semibold bg-white"
                                                            >
                                                                <option value="">-- Seleccione Tipología TRD --</option>
                                                                {filteredStep2Typologies.map((t, tIdx) => (
                                                                    <option key={t.id || tIdx} value={t.name}>
                                                                        {String(t.trd_order || tIdx + 1).padStart(2, '0')} - {t.name}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {/* ── FORMULARIO MODO UNIR EN 1 SOLO PDF ── */}
                                    {step2Operation === 'merge' && (
                                        <div className="space-y-3 bg-blue-50/50 border border-blue-200 rounded-xl p-3.5">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-extrabold text-blue-950">
                                                    🔗 Archivos a Unir en Orden ({step2Files.length})
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => step2AddFilesInputRef.current?.click()}
                                                    className="bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-lg flex items-center gap-1"
                                                >
                                                    <Plus size={12} /> Agregar archivo
                                                </button>
                                            </div>

                                            {step2Files.length < 2 && (
                                                <p className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 rounded-lg p-2">
                                                    ⚠️ Actualmente hay 1 archivo. Haga clic en <strong>"+ Agregar archivo"</strong> para sumar el segundo PDF/Word/Imagen y unirlos en un único PDF.
                                                </p>
                                            )}

                                            <div className="space-y-1.5 max-h-36 overflow-y-auto">
                                                {step2Files.map((f, idx) => (
                                                    <div
                                                        key={f.id}
                                                        onClick={() => setStep2PreviewIdx(idx)}
                                                        className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-xs cursor-pointer ${
                                                            step2PreviewIdx === idx ? 'bg-white border-blue-500 font-bold' : 'bg-white/70 border-gray-200'
                                                        }`}
                                                    >
                                                        <span className="truncate flex-1">#{idx + 1} · {f.file.name}</span>
                                                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                            <button type="button" disabled={idx === 0} onClick={() => moveStep2File(idx, -1)} className="p-1 bg-gray-100 rounded disabled:opacity-30"><ArrowUp size={12} /></button>
                                                            <button type="button" disabled={idx === step2Files.length - 1} onClick={() => moveStep2File(idx, 1)} className="p-1 bg-gray-100 rounded disabled:opacity-30"><ArrowDown size={12} /></button>
                                                            <button type="button" onClick={() => removeStep2File(idx)} className="p-1 text-red-500"><Trash2 size={13} /></button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                <div>
                                                    <label className="block text-[10px] font-extrabold text-gray-600 uppercase mb-1">📅 Fecha del Documento Unido *</label>
                                                    <input
                                                        type="datetime-local"
                                                        value={mergedDate}
                                                        onChange={(e) => setMergedDate(e.target.value)}
                                                        className="w-full border border-gray-300 rounded-lg p-2 text-xs bg-white"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-extrabold text-gray-600 uppercase mb-1">Soporte / Origen</label>
                                                    <select
                                                        value={mergedOrigen}
                                                        onChange={(e) => setMergedOrigen(e.target.value)}
                                                        className="w-full border border-gray-300 rounded-lg p-2 text-xs font-bold bg-white"
                                                    >
                                                        <option value="ELECTRONICO">ELECTRÓNICO</option>
                                                        <option value="FISICO">FÍSICO / DIGITALIZADO</option>
                                                    </select>
                                                </div>
                                            </div>

                                            <div>
                                                <label className="block text-[10px] font-extrabold text-gray-600 uppercase mb-1">🏷️ Tipología TRD del Documento Unido *</label>
                                                <select
                                                    value={mergedTypologyName}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        const matched = step2Typologies.find(t => t.name === val);
                                                        setMergedTypologyName(val);
                                                        setMergedAssignedName(buildPreviewFilename(matched, val));
                                                    }}
                                                    className="w-full border border-gray-300 rounded-lg p-2 text-xs font-semibold bg-white"
                                                >
                                                    <option value="">-- Seleccione Tipología Oficial TRD --</option>
                                                    {filteredStep2Typologies.map((t, tIdx) => (
                                                        <option key={t.id || tIdx} value={t.name}>
                                                            {String(t.trd_order || tIdx + 1).padStart(2, '0')} - {t.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>

                                            {mergedTypologyName && (
                                                <div>
                                                    <label className="block text-[10px] font-extrabold text-gray-600 uppercase mb-1">Nombre TRD del PDF Unido</label>
                                                    <input
                                                        type="text"
                                                        value={mergedAssignedName}
                                                        onChange={(e) => setMergedAssignedName(e.target.value)}
                                                        className="w-full border border-blue-300 rounded-lg p-1.5 text-xs font-semibold bg-white"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* BOTONES DE GUARDADO EN EL EXPEDIENTE */}
                                    <div className="pt-2 border-t border-gray-200 flex flex-col sm:flex-row gap-2">
                                        <button
                                            type="button"
                                            disabled={step2Saving}
                                            onClick={() => saveStep2ToExpediente(true)}
                                            className="flex-1 bg-[#003893] hover:bg-blue-700 disabled:opacity-50 text-white py-3 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 shadow-md transition-all"
                                        >
                                            <Save size={16} />
                                            {step2Saving ? 'Guardando en Expediente...' : '💾 Guardar en Expediente y Volver al Paso 1'}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={step2Saving}
                                            onClick={() => {
                                                cardPickExpRef.current = step2Expediente;
                                                saveStep2ToExpediente(false).then(() => {
                                                    cardPickInputRef.current?.click();
                                                });
                                            }}
                                            className="bg-[#0C2146] hover:bg-[#0b4a6f] disabled:opacity-50 text-white py-3 px-3.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all"
                                            title="Guarda este documento y abre el selector para cargar otro soporte en este mismo expediente"
                                        >
                                            <Plus size={14} /> Guardar y Cargar Otro Aquí
                                        </button>
                                    </div>
                                </div>

                                {/* DERECHA (7/12): GRAN VISOR DE DOCUMENTO EN VIVO */}
                                <div className="xl:col-span-7 xl:sticky xl:top-4">
                                    {activeStep2Entry ? (
                                        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
                                            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-xs font-extrabold text-gray-800 truncate flex items-center gap-1.5">
                                                    <Eye size={15} className="text-blue-600 shrink-0" />
                                                    Vista Previa: {activeStep2Entry.file.name}
                                                </span>
                                                {step2Files.length > 1 && (
                                                    <div className="flex items-center gap-1">
                                                        {step2Files.map((f, i) => (
                                                            <button
                                                                key={f.id}
                                                                type="button"
                                                                onClick={() => setStep2PreviewIdx(i)}
                                                                className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold ${
                                                                    step2PreviewIdx === i
                                                                        ? 'bg-blue-600 text-white'
                                                                        : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                                                                }`}
                                                            >
                                                                Archivo #{i + 1}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {['pdf', 'image'].includes(getFormatMeta(activeStep2Entry.file.name).kind) ? (
                                                <BatchDocumentViewer
                                                    fileObj={activeStep2Entry.file}
                                                    fileUrl={activeStep2Entry.url}
                                                    showSearchAction={false}
                                                    onAppendDescriptionText={(txt) => {
                                                        if (step2Operation === 'merge') {
                                                            setMergedDescription(prev => prev ? `${prev}\n${txt}` : txt);
                                                        } else {
                                                            setStep2Files(prev => prev.map((x, i) => i === step2PreviewIdx ? {
                                                                ...x,
                                                                description: x.description ? `${x.description}\n${txt}` : txt
                                                            } : x));
                                                        }
                                                    }}
                                                />
                                            ) : (
                                                <UniversalDocumentViewer
                                                    rawFile={activeStep2Entry.file}
                                                    fileUrl={activeStep2Entry.url}
                                                    fileName={activeStep2Entry.file.name}
                                                    height={680}
                                                    showOcrTools={false}
                                                />
                                            )}
                                        </div>
                                    ) : (
                                        <div className="bg-white rounded-2xl border-2 border-dashed border-gray-200 h-[480px] flex flex-col items-center justify-center text-gray-400 p-6 text-center">
                                            <Upload size={36} className="mb-2 text-blue-500" />
                                            <p className="text-sm font-bold text-gray-700">Expediente listo para otro documento</p>
                                            <button
                                                type="button"
                                                onClick={() => step2AddFilesInputRef.current?.click()}
                                                className="mt-3 bg-[#003893] text-white px-4 py-2 rounded-xl text-xs font-extrabold"
                                            >
                                                Seleccionar Archivo
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* ═════════════════════════════════════════════════════════════════════════
                MODO 2: LOTE MULTI-EXPEDIENTE (RELACIONAR 1 ARCHIVO A MÚLTIPLES EXPEDIENTES)
               ═════════════════════════════════════════════════════════════════════════ */}
            {workflowMode === 'lote_multi' && (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-gray-200 rounded-xl p-3">
                        <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                            <span className="text-gray-700">En Bandeja: <strong>{totalCount}</strong></span>
                            <span className="text-amber-700">Por Clasificar: <strong>{unassignedCount}</strong></span>
                            <span className="text-blue-700">Listos: <strong>{readyCount}</strong></span>
                            <span className="text-blue-700">Guardados: <strong>{savedCount}</strong></span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5"
                            >
                                <Upload size={14} /> Agregar Archivos al Lote
                            </button>
                            <button
                                type="button"
                                disabled={aiBatchRunning || items.length === 0}
                                onClick={runBatchAIClassification}
                                className="bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                            >
                                <Sparkles size={14} /> {aiBatchRunning ? 'Analizando con IA...' : 'Sugerir Tipologías (IA)'}
                            </button>
                            <button
                                type="button"
                                disabled={savingBatch || readyCount === 0}
                                onClick={saveAllReadyItems}
                                className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow"
                            >
                                <Save size={15} />
                                {savingBatch ? `Guardando (${saveProgress.current}/${saveProgress.total})...` : `Guardar Listos (${readyCount})`}
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                        {/* LEFT COLUMN */}
                        <div className="lg:col-span-4 bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden flex flex-col">
                            <div
                                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                                onDragLeave={() => setIsDragging(false)}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setIsDragging(false);
                                    if (e.dataTransfer?.files?.length) addFilesToTray(e.dataTransfer.files);
                                }}
                                onClick={() => fileInputRef.current?.click()}
                                className={`m-3 p-4 border-2 border-dashed rounded-xl text-center cursor-pointer transition-all ${
                                    isDragging ? 'border-blue-500 bg-blue-50' : 'border-gray-300 bg-gray-50 hover:bg-gray-100'
                                }`}
                            >
                                <Upload size={22} className="mx-auto text-blue-600 mb-1" />
                                <p className="text-xs font-bold text-gray-700">Arrastre sus archivos aquí o haga clic</p>
                            </div>

                            <div className="px-3 pb-2 flex items-center justify-between gap-1 border-b border-gray-100">
                                <div className="flex items-center gap-1 text-[11px] font-bold">
                                    {[
                                        { id: 'todos', label: `Todos (${totalCount})` },
                                        { id: 'pendientes', label: `Pend. (${unassignedCount})` },
                                        { id: 'listos', label: `Listos (${readyCount})` },
                                        { id: 'guardados', label: `OK (${savedCount})` }
                                    ].map(t => (
                                        <button
                                            key={t.id}
                                            type="button"
                                            onClick={() => setTrayFilter(t.id)}
                                            className={`px-2 py-1 rounded-lg transition-colors ${
                                                trayFilter === t.id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
                                            }`}
                                        >
                                            {t.label}
                                        </button>
                                    ))}
                                </div>
                                {checkedCount >= 2 && (
                                    <button
                                        type="button"
                                        onClick={mergeCheckedItemsIntoOne}
                                        className="text-[11px] font-bold bg-purple-100 text-purple-800 hover:bg-purple-200 px-2 py-1 rounded-lg"
                                    >
                                        🔗 Unir ({checkedCount})
                                    </button>
                                )}
                            </div>

                            <div className="divide-y divide-gray-100 max-h-[620px] overflow-y-auto">
                                {visibleTrayItems.map((it) => {
                                    const selected = it.id === activeId;
                                    const ready = isItemReady(it);
                                    const firstFmt = getFormatMeta(it.files[0]?.name || '');
                                    return (
                                        <div
                                            key={it.id}
                                            onClick={() => setActiveId(it.id)}
                                            className={`p-3 cursor-pointer transition-all flex items-start gap-2.5 ${
                                                selected ? 'bg-blue-50/80 border-l-4 border-blue-600' : 'hover:bg-gray-50'
                                            }`}
                                        >
                                            {it.saveState !== 'saved' && (
                                                <input
                                                    type="checkbox"
                                                    checked={it.checked}
                                                    onClick={(e) => e.stopPropagation()}
                                                    onChange={(e) => {
                                                        const chk = e.target.checked;
                                                        setItems(prev => prev.map(x => x.id === it.id ? { ...x, checked: chk } : x));
                                                    }}
                                                    className="mt-1 rounded text-blue-600"
                                                />
                                            )}
                                            <div className="min-w-0 flex-1">
                                                <span className="text-xs font-bold text-gray-800 truncate block">
                                                    {firstFmt.emoji} {it.displayName}
                                                </span>
                                                <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
                                                    {it.saveState === 'saved' ? (
                                                        <span className="bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">Guardado</span>
                                                    ) : ready ? (
                                                        <span className="bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">Listo</span>
                                                    ) : (
                                                        <span className="bg-amber-100 text-amber-800 font-semibold px-2 py-0.5 rounded-full">Falta clasificar</span>
                                                    )}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); removeItem(it.id); }}
                                                className="text-gray-300 hover:text-red-500 p-1"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* CENTER COLUMN */}
                        <div className="lg:col-span-4 space-y-4">
                            {!activeItem ? (
                                <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-gray-400">
                                    <Folder size={36} className="mx-auto mb-2 opacity-40" />
                                    <p className="text-sm font-semibold">Seleccione un documento de la bandeja</p>
                                </div>
                            ) : (
                                <>
                                    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h2 className="text-sm font-extrabold text-gray-800 flex items-center gap-2">
                                                <Share2 size={16} className="text-blue-600" />
                                                1. Expediente(s) Destino ({activeItem.targetExpedientes.length})
                                            </h2>
                                            {checkedCount > 0 && activeItem.targetExpedientes.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={applyExpedientesToChecked}
                                                    className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg"
                                                >
                                                    Aplicar a marcados ({checkedCount})
                                                </button>
                                            )}
                                        </div>

                                        {activeItem.targetExpedientes.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 bg-blue-50/60 border border-blue-200 rounded-xl">
                                                {activeItem.targetExpedientes.map(exp => (
                                                    <span key={exp.id} className="inline-flex items-center gap-1.5 bg-white border border-blue-300 text-gray-800 text-[11px] font-semibold px-2.5 py-1 rounded-lg">
                                                        <span className="truncate max-w-[200px]">{exp.title || exp.expediente_code}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => updateActiveItem({ targetExpedientes: activeItem.targetExpedientes.filter(e => Number(e.id) !== Number(exp.id)) })}
                                                            className="text-gray-400 hover:text-red-500"
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    </span>
                                                ))}
                                            </div>
                                        )}

                                        <div className="relative">
                                            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                            <input
                                                type="text"
                                                value={expSearchTerm}
                                                onChange={(e) => handleExpSearchInput(e.target.value)}
                                                placeholder="Buscar expediente por Cédula, Aprendiz, Ficha (ej: 2977751)..."
                                                className="w-full border border-gray-300 rounded-xl pl-9 pr-8 py-2 text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                                            />
                                        </div>

                                        {expResults.length > 0 && (
                                            <div className="border border-gray-200 rounded-xl overflow-hidden">
                                                <div className="bg-gray-50 px-3 py-1.5 border-b flex items-center justify-between text-[11px]">
                                                    <span className="font-bold text-gray-600">{expResults.length} resultado(s)</span>
                                                    <button type="button" onClick={addAllResultsToActive} className="font-bold text-indigo-700 hover:underline">
                                                        + Relacionar todos ({expResults.length})
                                                    </button>
                                                </div>
                                                <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                                                    {expResults.map(exp => (
                                                        <div key={exp.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-gray-50">
                                                            <div className="min-w-0 flex-1">
                                                                <div className="font-bold text-gray-800 truncate">{exp.title || exp.expediente_code}</div>
                                                                <div className="text-[10px] text-gray-500">{exp.expediente_code} · {exp.subserie}</div>
                                                            </div>
                                                            <div className="flex items-center gap-1">
                                                                <button type="button" onClick={() => assignSingleExpedienteToActive(exp)} className="px-2 py-1 rounded bg-blue-600 text-white text-[10px] font-bold">Único</button>
                                                                <button type="button" onClick={() => addRelatedExpedienteToActive(exp)} className="px-2 py-1 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">+ Sumar</button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h2 className="text-sm font-extrabold text-gray-800">2. Tipología TRD y Fecha</h2>
                                            {checkedCount > 0 && activeItem.typologyName && (
                                                <button type="button" onClick={applyTypologyToChecked} className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-1 rounded-lg">
                                                    Aplicar a marcados ({checkedCount})
                                                </button>
                                            )}
                                        </div>

                                        <select
                                            value={activeItem.typologyName || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                const matched = activeTypologies.find(t => t.name === val);
                                                updateActiveItem({
                                                    typologyName: val,
                                                    customFilename: activeItem.customFilenameEdited ? activeItem.customFilename : buildPreviewFilename(matched, val)
                                                });
                                            }}
                                            className="w-full border border-gray-300 rounded-xl p-2.5 text-xs font-semibold bg-white"
                                        >
                                            <option value="">-- Seleccione Tipología Oficial TRD ({filteredDropdownTypologies.length}) --</option>
                                            {filteredDropdownTypologies.map((t, idx) => (
                                                <option key={t.id || idx} value={t.name}>
                                                    {String(t.trd_order || idx + 1).padStart(2, '0')} - {t.name}
                                                </option>
                                            ))}
                                        </select>

                                        <input
                                            type="datetime-local"
                                            value={activeItem.documentDate}
                                            onChange={(e) => updateActiveItem({ documentDate: e.target.value })}
                                            className="w-full border border-gray-300 rounded-lg p-2 text-xs"
                                        />

                                        <button
                                            type="button"
                                            disabled={!isItemReady(activeItem) || activeItem.saveState === 'saving'}
                                            onClick={() => saveSingleItem(activeItem)}
                                            className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 shadow"
                                        >
                                            <Save size={16} />
                                            {activeItem.saveState === 'saving'
                                                ? 'Guardando...'
                                                : `Guardar en ${activeItem.targetExpedientes.length} Expediente(s)`}
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* RIGHT COLUMN */}
                        <div className="lg:col-span-4 sticky top-4">
                            {activeItem ? (
                                <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
                                    {['pdf', 'image'].includes(getFormatMeta(activeItem.files[activeSubFileIdx]?.name || '').kind) ? (
                                        <BatchDocumentViewer
                                            fileObj={activeItem.files[activeSubFileIdx]}
                                            fileUrl={activeItem.urls[activeSubFileIdx]}
                                            onSearchExpedienteText={(txt) => {
                                                setExpSearchTerm(txt);
                                                runExpedienteSearch(txt);
                                            }}
                                            onAppendDescriptionText={(txt) => {
                                                const cur = activeItem.description || '';
                                                updateActiveItem({ description: cur ? `${cur}\n${txt}` : txt });
                                            }}
                                        />
                                    ) : (
                                        <UniversalDocumentViewer
                                            rawFile={activeItem.files[activeSubFileIdx]}
                                            fileUrl={activeItem.urls[activeSubFileIdx]}
                                            fileName={activeItem.files[activeSubFileIdx]?.name || activeItem.displayName}
                                            height={660}
                                            showOcrTools={false}
                                        />
                                    )}
                                </div>
                            ) : (
                                <div className="bg-white rounded-2xl border-2 border-dashed border-gray-200 h-[420px] flex flex-col items-center justify-center text-gray-400 p-6 text-center">
                                    <Eye size={40} className="mb-2 opacity-30" />
                                    <p className="text-sm font-semibold">Visor de Documentos</p>
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}

            {workflowMode === 'sharepoint_import' && (
                <SharePointImporter
                    allExpedientes={step1Expedientes}
                    allTypologies={allFallbackTypologies}
                    onImportCompleted={() => fetchStep1Expedientes(step1Search, step1DocFilter)}
                />
            )}

            <InventoryPdfModal
                isOpen={showInventoryPdfModal}
                onClose={() => setShowInventoryPdfModal(false)}
            />
        </div>
    );
}

export default BatchClassification;
