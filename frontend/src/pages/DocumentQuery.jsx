import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import {
    Search,
    Eye,
    EyeOff,
    FileText,
    ChevronRight,
    Folder,
    FileSpreadsheet,
    Pencil,
    Upload,
    Save,
    X,
    Share2,
    Plus,
    Check,
    Download,
    ExternalLink,
    LayoutList,
    FolderTree,
    Clock,
    Link2,
    RefreshCw,
    UserCheck,
    Info
} from 'lucide-react';
import UniversalDocumentViewer from '../components/UniversalDocumentViewer';
import { UNIVERSAL_FILE_ACCEPT, getFormatMeta, stripAnyExtension } from '../utils/fileFormatUtils';
import './DocumentQuery.css';

const RECENT_KEY = 'dq_recent_searches';

const notify = (msg, type) => {
    if (typeof window.showToast === 'function') {
        window.showToast(msg, type);
    } else if (typeof window.__nativeAlert === 'function') {
        window.__nativeAlert(msg);
    } else {
        console.log(`[${type || 'info'}] ${msg}`);
    }
};

function readRecentSearches() {
    try {
        const raw = localStorage.getItem(RECENT_KEY);
        const parsed = JSON.parse(raw || '[]');
        return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
    } catch {
        return [];
    }
}

function saveRecentSearch(term) {
    const clean = String(term || '').trim();
    if (clean.length < 2) return readRecentSearches();
    const prev = readRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase());
    const next = [clean, ...prev].slice(0, 5);
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
        /* ignore quota errors */
    }
    return next;
}

function DocumentQuery() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const initialTerm = searchParams.get('q') || searchParams.get('term') || '';
    const [searchTerm, setSearchTerm] = useState(initialTerm);
    const [docFilter, setDocFilter] = useState('todos'); // 'todos' | 'con_documentos' | 'sin_documentos'
    const [assignedOnly, setAssignedOnly] = useState(false);
    const [subserieFilter, setSubserieFilter] = useState('all');
    const [recentSearches, setRecentSearches] = useState(() => readRecentSearches());

    const [searchResults, setSearchResults] = useState([]);
    const [loading, setLoading] = useState(false);

    const [selectedExpediente, setSelectedExpediente] = useState(null);
    const [expedienteDocs, setExpedienteDocs] = useState([]);
    const [loadingDocs, setLoadingDocs] = useState(false);
    const [docSearch, setDocSearch] = useState('');
    const [docViewMode, setDocViewMode] = useState('typology'); // 'typology' | 'compact'

    // Vista previa INLINE justo debajo del documento clicado
    const [inlinePreviewDocId, setInlinePreviewDocId] = useState(null);

    // Modales institucionales (Editar / Compartir / Expedientes Relacionados)
    const [editingDoc, setEditingDoc] = useState(null);
    const [editTypologies, setEditTypologies] = useState([]);
    const [savingEdit, setSavingEdit] = useState(false);

    const [sharingDoc, setSharingDoc] = useState(null);
    const [shareSearchTerm, setShareSearchTerm] = useState('');
    const [shareSearchResults, setShareSearchResults] = useState([]);
    const [searchingShareExp, setSearchingShareExp] = useState(false);
    const [shareSelectedExps, setShareSelectedExps] = useState([]);
    const [shareLoading, setShareLoading] = useState(false);

    const [sharedInfoDoc, setSharedInfoDoc] = useState(null);
    const [sharedInfoList, setSharedInfoList] = useState([]);
    const [loadingSharedInfo, setLoadingSharedInfo] = useState(false);

    const debounceRef = useRef(null);
    const shareDebounceRef = useRef(null);

    const runSearch = useCallback(async ({ termVal, filterVal, assignedVal, recordRecent = false } = {}) => {
        const finalTerm = termVal !== undefined ? termVal : searchTerm;
        const finalFilter = filterVal !== undefined ? filterVal : docFilter;
        const finalAssigned = assignedVal !== undefined ? assignedVal : assignedOnly;

        setLoading(true);
        try {
            const params = new URLSearchParams();
            params.set('term', finalTerm || '');
            if (finalFilter && finalFilter !== 'todos') {
                params.set('doc_filter', finalFilter);
            }
            if (finalAssigned) {
                params.set('assigned_only', '1');
            }
            const res = await axios.get(`/api/expedientes/search?${params.toString()}`);
            const list = res.data?.data || [];
            setSearchResults(list);
            setSubserieFilter('all');
            if (recordRecent && String(finalTerm || '').trim().length >= 2) {
                setRecentSearches(saveRecentSearch(finalTerm));
            }
        } catch (err) {
            console.error('Error searching expedientes:', err);
            notify('No se pudo realizar la consulta de expedientes.', 'error');
        } finally {
            setLoading(false);
        }
    }, [searchTerm, docFilter, assignedOnly]);

    // Precargar expedientes recientes al entrar (nunca inicia vacía)
    useEffect(() => {
        runSearch({
            termVal: initialTerm,
            filterVal: 'todos',
            assignedVal: false,
            recordRecent: Boolean(initialTerm)
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSearchSubmit = async (e) => {
        if (e) e.preventDefault();
        if (debounceRef.current) clearTimeout(debounceRef.current);
        setSelectedExpediente(null);
        setExpedienteDocs([]);
        setInlinePreviewDocId(null);
        await runSearch({ termVal: searchTerm, recordRecent: true });
    };

    const handleInputChange = (val) => {
        setSearchTerm(val);
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => {
            if (val.trim() === '' || val.trim().length >= 2) {
                runSearch({ termVal: val, recordRecent: false });
            }
        }, 380);
    };

    const handleApplyDocFilter = (nextFilter) => {
        setDocFilter(nextFilter);
        runSearch({ termVal: searchTerm, filterVal: nextFilter, assignedVal: assignedOnly });
    };

    const handleToggleAssigned = () => {
        const next = !assignedOnly;
        setAssignedOnly(next);
        runSearch({ termVal: searchTerm, filterVal: docFilter, assignedVal: next });
    };

    const handleClearSearch = () => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        setSearchTerm('');
        setDocFilter('todos');
        setAssignedOnly(false);
        setSubserieFilter('all');
        setSelectedExpediente(null);
        setExpedienteDocs([]);
        setInlinePreviewDocId(null);
        runSearch({ termVal: '', filterVal: 'todos', assignedVal: false });
    };

    const handleQuickRecent = (term) => {
        setSearchTerm(term);
        setSelectedExpediente(null);
        setExpedienteDocs([]);
        setInlinePreviewDocId(null);
        runSearch({ termVal: term, recordRecent: true });
    };

    const fetchExpedienteDocuments = async (exp) => {
        setSelectedExpediente(exp);
        setInlinePreviewDocId(null);
        setDocSearch('');
        setLoadingDocs(true);
        try {
            const res = await axios.get(`/api/documents/expediente/${exp.id}`);
            setExpedienteDocs(res.data?.data || []);
        } catch (err) {
            console.error('Error fetching docs:', err);
            notify('No se pudieron cargar los documentos de este expediente.', 'error');
        } finally {
            setLoadingDocs(false);
        }
    };

    // Subseries disponibles en los resultados actuales
    const availableSubseries = useMemo(() => {
        const map = new Map();
        searchResults.forEach((exp) => {
            const code = String(exp.subserie || '').trim();
            if (!code) return;
            if (!map.has(code)) {
                map.set(code, {
                    code,
                    name: exp.subseries_name || exp.series_name || '',
                    count: 0
                });
            }
            map.get(code).count += 1;
        });
        return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    }, [searchResults]);

    const visibleResults = useMemo(() => {
        if (subserieFilter === 'all') return searchResults;
        return searchResults.filter((exp) => String(exp.subserie || '').trim() === subserieFilter);
    }, [searchResults, subserieFilter]);

    const withDocsCount = useMemo(
        () => visibleResults.filter((e) => Number(e.doc_count || 0) > 0).length,
        [visibleResults]
    );

    // Filtrado interno de documentos del expediente abierto
    const filteredExpDocs = useMemo(() => {
        const q = docSearch.trim().toLowerCase();
        if (!q) return expedienteDocs;
        return expedienteDocs.filter((doc) => {
            let desc = '';
            if (doc.metadata_values) {
                try {
                    const meta = typeof doc.metadata_values === 'string' ? JSON.parse(doc.metadata_values) : doc.metadata_values;
                    desc = meta?.description || '';
                } catch {
                    desc = '';
                }
            }
            const hay = `${doc.filename || ''} ${doc.typology_name || ''} ${desc}`.toLowerCase();
            return hay.includes(q);
        });
    }, [expedienteDocs, docSearch]);

    const groupedDocs = useMemo(() => {
        const groups = {};
        filteredExpDocs.forEach((doc) => {
            const type = doc.typology_name || 'Documento General';
            if (!groups[type]) groups[type] = [];
            groups[type].push(doc);
        });
        return Object.entries(groups);
    }, [filteredExpDocs]);

    // Alternar vista previa INLINE debajo del documento
    const toggleInlinePreview = (doc) => {
        setInlinePreviewDocId((prev) => (prev === doc.id ? null : doc.id));
    };

    const getDocDescription = (doc) => {
        if (!doc.metadata_values) return '';
        try {
            const meta = typeof doc.metadata_values === 'string' ? JSON.parse(doc.metadata_values) : doc.metadata_values;
            return meta?.description || '';
        } catch {
            return '';
        }
    };

    // --- Edición / Reemplazo ---
    const handleOpenEdit = async (doc) => {
        setEditingDoc({
            ...doc,
            newFilename: stripAnyExtension(doc.filename || ''),
            customFilenameEdited: false,
            newTypology: doc.typology_name || '',
            newDate: doc.document_date ? doc.document_date.substring(0, 16) : new Date().toISOString().substring(0, 16),
            newOrigen: doc.origen || 'ELECTRONICO',
            newDescription: getDocDescription(doc),
            replacementFile: null,
            syncShared: Number(doc.shared_count || 1) > 1
        });

        const subCode = doc.subserie || selectedExpediente?.subserie || '';
        try {
            let list = [];
            if (subCode) {
                const r = await axios.get(`/api/trd/typologies-for-expediente?subserie=${encodeURIComponent(subCode)}`);
                list = r.data?.data || [];
            }
            if (list.length === 0) {
                const rAll = await axios.get('/api/trd/all-typologies');
                list = rAll.data?.data || [];
            }
            setEditTypologies(list.map((t, idx) => ({ ...t, trd_order: t.trd_order || idx + 1 })));
        } catch {
            setEditTypologies([]);
        }
    };

    const handleSaveEdit = async () => {
        if (!editingDoc) return;
        setSavingEdit(true);
        try {
            const formData = new FormData();
            formData.append('filename', editingDoc.newFilename || '');
            formData.append('custom_filename_override', editingDoc.customFilenameEdited ? 'true' : 'false');
            formData.append('typology_name', editingDoc.newTypology || '');
            formData.append('document_date', editingDoc.newDate || '');
            formData.append('origen', editingDoc.newOrigen || 'ELECTRONICO');
            formData.append('metadata_values', JSON.stringify({ description: editingDoc.newDescription || '' }));
            if (Number(editingDoc.shared_count || 1) > 1) {
                formData.append('sync_shared', editingDoc.syncShared ? 'true' : 'false');
            }
            if (editingDoc.replacementFile) {
                formData.append('file', editingDoc.replacementFile);
            }
            await axios.put(`/api/documents/${editingDoc.id}`, formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            setEditingDoc(null);
            if (selectedExpediente) await fetchExpedienteDocuments(selectedExpediente);
            notify('Documento actualizado correctamente.', 'success');
        } catch (err) {
            notify('Error al actualizar documento: ' + (err.response?.data?.error || err.message), 'error');
        } finally {
            setSavingEdit(false);
        }
    };

    // --- Compartir / Relacionar ---
    const openShareModal = (doc) => {
        setSharingDoc(doc);
        setShareSearchTerm('');
        setShareSearchResults([]);
        setShareSelectedExps([]);
    };

    const handleShareSearchChange = (term) => {
        setShareSearchTerm(term);
        if (shareDebounceRef.current) clearTimeout(shareDebounceRef.current);
        if (!term || term.trim().length < 2) {
            setShareSearchResults([]);
            return;
        }
        shareDebounceRef.current = setTimeout(async () => {
            setSearchingShareExp(true);
            try {
                const res = await axios.get(`/api/expedientes/search?term=${encodeURIComponent(term.trim())}`);
                setShareSearchResults((res.data?.data || []).slice(0, 60));
            } catch {
                /* silent */
            } finally {
                setSearchingShareExp(false);
            }
        }, 300);
    };

    const submitShareDocument = async () => {
        if (!sharingDoc || shareSelectedExps.length === 0) return;
        setShareLoading(true);
        try {
            const res = await axios.post(`/api/documents/${sharingDoc.id}/share`, {
                expediente_ids: shareSelectedExps.map((e) => e.id),
                typology_name: sharingDoc.typology_name
            });
            notify(`Documento vinculado en ${res.data?.created_count || 0} expediente(s) adicional(es).`, 'success');
            setSharingDoc(null);
            if (selectedExpediente) await fetchExpedienteDocuments(selectedExpediente);
        } catch (err) {
            notify('Error al compartir documento: ' + (err.response?.data?.error || err.message), 'error');
        } finally {
            setShareLoading(false);
        }
    };

    const openSharedInfoModal = async (doc) => {
        setSharedInfoDoc(doc);
        setSharedInfoList([]);
        setLoadingSharedInfo(true);
        try {
            const res = await axios.get(`/api/documents/${doc.id}/shared-expedientes`);
            setSharedInfoList(res.data?.data || []);
        } catch {
            /* silent */
        } finally {
            setLoadingSharedInfo(false);
        }
    };

    // Render reutilizable de cada tarjeta de documento + VISTA PREVIA INLINE debajo
    const renderDocCard = (doc, showTypologyTag = false) => {
        const isOpen = inlinePreviewDocId === doc.id;
        const meta = getFormatMeta(doc.filename);
        const desc = getDocDescription(doc);

        return (
            <div key={doc.id} className={`dq-doc-card ${isOpen ? 'is-previewing' : ''}`}>
                <div
                    className="dq-doc-row"
                    onClick={() => toggleInlinePreview(doc)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleInlinePreview(doc);
                        }
                    }}
                    title={isOpen ? 'Clic para ocultar vista previa' : 'Clic para ver el documento aquí abajo'}
                >
                    <div className="dq-doc-info">
                        <span style={{ fontSize: 17, flexShrink: 0 }}>{meta.emoji}</span>
                        <div style={{ minWidth: 0 }}>
                            <p className="dq-doc-name">{doc.filename}</p>
                            <div className="dq-doc-sub">
                                <span
                                    style={{
                                        fontSize: 9.5,
                                        fontWeight: 800,
                                        padding: '1px 6px',
                                        borderRadius: 5,
                                        background: '#EFF6FF',
                                        color: '#003893',
                                        border: '1px solid #BFDBFE'
                                    }}
                                >
                                    {meta.label}
                                </span>
                                {showTypologyTag && doc.typology_name && (
                                    <span style={{ color: '#334155', fontWeight: 600 }}>
                                        {doc.typology_name}
                                    </span>
                                )}
                                {doc.document_date && (
                                    <span>{new Date(doc.document_date).toLocaleDateString()}</span>
                                )}
                                {Number(doc.shared_count || 1) > 1 && (
                                    <button
                                        type="button"
                                        className="dq-shared-pill"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            openSharedInfoModal(doc);
                                        }}
                                    >
                                        <Link2 size={10} /> Relacionado en {doc.shared_count} exp.
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="dq-doc-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                            type="button"
                            className={`dq-btn-view ${isOpen ? 'is-open' : ''}`}
                            onClick={() => toggleInlinePreview(doc)}
                        >
                            {isOpen ? <EyeOff size={13} /> : <Eye size={13} />}
                            {isOpen ? 'Ocultar' : 'Visualizar'}
                        </button>
                        <a
                            href={`/api/documents/file/${doc.id}?download=1`}
                            download={doc.filename || true}
                            className="dq-icon-btn"
                            title="Descargar archivo original"
                        >
                            <Download size={14} />
                        </a>
                        <button
                            type="button"
                            className="dq-icon-btn"
                            title="Editar datos o reemplazar archivo"
                            onClick={() => handleOpenEdit(doc)}
                        >
                            <Pencil size={13} />
                        </button>
                        <button
                            type="button"
                            className="dq-icon-btn"
                            title="Compartir / relacionar en otros expedientes"
                            onClick={() => openShareModal(doc)}
                        >
                            <Share2 size={13} />
                        </button>
                    </div>
                </div>

                {desc && <p className="dq-doc-desc">{desc}</p>}

                {/* Vista previa desplegada JUSTO DEBAJO del documento */}
                {isOpen && (
                    <div className="dq-inline-preview">
                        <div className="dq-inline-preview-bar">
                            <span className="dq-inline-preview-name" title={doc.filename}>
                                {meta.emoji} {doc.filename}
                            </span>
                            <div className="dq-inline-preview-actions">
                                <a
                                    href={`/api/documents/file/${doc.id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="dq-preview-action-btn"
                                >
                                    <ExternalLink size={12} /> Pestaña
                                </a>
                                <a
                                    href={`/api/documents/file/${doc.id}?download=1`}
                                    download={doc.filename || true}
                                    className="dq-preview-action-btn"
                                >
                                    <Download size={12} /> Descargar
                                </a>
                                <button
                                    type="button"
                                    className="dq-preview-action-btn close"
                                    onClick={() => setInlinePreviewDocId(null)}
                                >
                                    <X size={12} /> Cerrar
                                </button>
                            </div>
                        </div>
                        <UniversalDocumentViewer
                            docId={doc.id}
                            fileUrl={`/api/documents/file/${doc.id}`}
                            fileName={doc.filename}
                            height={560}
                            showOcrTools={false}
                        />
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className="dq-root">
            {/* ── HERO HEADER ─────────────────────────────────────────────── */}
            <div className="module-hero" style={{ marginBottom: 0 }}>
                <div className="module-hero-inner">
                    <div style={{ minWidth: 0 }}>
                        <h1 style={{ margin: 0, color: '#FFFFFF', fontSize: 22, fontWeight: 800, letterSpacing: '-0.01em' }}>
                            Consulta de Documentos
                        </h1>
                        <p style={{ margin: '4px 0 0', color: 'rgba(226, 232, 240, 0.88)', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <UserCheck size={14} style={{ color: '#93C5FD' }} />
                            Búsqueda avanzada, visualización inmediata aquí mismo, edición y relación de expedientes.
                        </p>
                    </div>
                    <div className="dq-hero-actions">
                        <span className="dq-hero-pill">{visibleResults.length} Expedientes</span>
                        <span className="dq-hero-pill">{withDocsCount} Con documentos</span>
                        <a href="/formatos" className="dq-hero-cta">
                            <FileSpreadsheet size={14} /> Hoja de Control
                        </a>
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            {/* ── SEARCH & FILTER CARD ────────────────────────────────────── */}
            <div className="dq-search-card">
                <form onSubmit={handleSearchSubmit} className="dq-search-row1">
                    <div className="dq-search-input-wrap">
                        <Search size={18} className="dq-search-icon" />
                        <input
                            type="text"
                            className="dq-search-input"
                            placeholder="Buscar por Cédula/TI, Nombre, Ficha, Código de Expediente, Caja o Título..."
                            value={searchTerm}
                            onChange={(e) => handleInputChange(e.target.value)}
                        />
                    </div>
                    <button type="submit" disabled={loading} className="dq-btn-primary">
                        {loading ? <RefreshCw size={15} className="spin" /> : <Search size={15} />}
                        {loading ? 'Buscando...' : 'Buscar'}
                    </button>
                    <button type="button" onClick={handleClearSearch} className="dq-btn-secondary">
                        Limpiar
                    </button>
                </form>

                <div className="dq-search-row2">
                    <div className="dq-filter-group">
                        <button
                            type="button"
                            className={`dq-pill ${docFilter === 'todos' && !assignedOnly ? 'active' : ''}`}
                            onClick={() => {
                                setAssignedOnly(false);
                                setDocFilter('todos');
                                runSearch({ termVal: searchTerm, filterVal: 'todos', assignedVal: false });
                            }}
                        >
                            Todos
                        </button>
                        <button
                            type="button"
                            className={`dq-pill ${docFilter === 'con_documentos' ? 'active' : ''}`}
                            onClick={() => handleApplyDocFilter('con_documentos')}
                        >
                            Con documentos
                        </button>
                        <button
                            type="button"
                            className={`dq-pill ${docFilter === 'sin_documentos' ? 'active' : ''}`}
                            onClick={() => handleApplyDocFilter('sin_documentos')}
                        >
                            Sin documentos
                        </button>
                        <button
                            type="button"
                            className={`dq-pill ${assignedOnly ? 'active' : ''}`}
                            onClick={handleToggleAssigned}
                        >
                            Mis asignados
                        </button>

                        {availableSubseries.length > 0 && (
                            <select
                                className="dq-subserie-select"
                                value={subserieFilter}
                                onChange={(e) => setSubserieFilter(e.target.value)}
                                aria-label="Filtrar resultados por subserie"
                            >
                                <option value="all">Subserie: Todas ({searchResults.length})</option>
                                {availableSubseries.map((s) => (
                                    <option key={s.code} value={s.code}>
                                        {s.code}{s.name ? ` · ${s.name}` : ''} ({s.count})
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    {recentSearches.length > 0 && (
                        <div className="dq-recents">
                            <Clock size={12} />
                            <span>Recientes:</span>
                            {recentSearches.map((item) => (
                                <button
                                    key={item}
                                    type="button"
                                    className="dq-recent-chip"
                                    onClick={() => handleQuickRecent(item)}
                                    title={`Buscar "${item}"`}
                                >
                                    {item}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* ── MASTER-DETAIL WORKSPACE (40% / 60%) ─────────────────────── */}
            <div className="dq-workspace">
                {/* Columna Izquierda: Lista de Expedientes */}
                <div className="dq-results-col">
                    <div className="dq-results-header">
                        <h2 className="dq-results-title">
                            <Folder size={16} style={{ color: '#003893' }} />
                            Resultados ({visibleResults.length})
                        </h2>
                    </div>

                    {visibleResults.length === 0 && !loading ? (
                        <div className="dq-empty">
                            <div className="dq-empty-icon">
                                <Info size={24} />
                            </div>
                            <strong style={{ fontSize: 14, color: '#0C2146' }}>Sin resultados</strong>
                            <p style={{ margin: 0, fontSize: 12.5, maxWidth: 280 }}>
                                No encontramos expedientes con los filtros actuales. Intente otro término o limpie la búsqueda.
                            </p>
                        </div>
                    ) : (
                        <div className="dq-results-list">
                            {visibleResults.map((exp) => {
                                const isActive = selectedExpediente?.id === exp.id;
                                const hasCode = Boolean(exp.expediente_code && String(exp.expediente_code).trim());
                                const docCount = Number(exp.doc_count || 0);
                                return (
                                    <div
                                        key={exp.id}
                                        className={`dq-exp-card ${isActive ? 'active' : ''}`}
                                        onClick={() => fetchExpedienteDocuments(exp)}
                                    >
                                        <div className="dq-exp-top">
                                            <div className="dq-exp-badges">
                                                <span className={`dq-code-badge ${hasCode ? '' : 'missing'}`}>
                                                    {hasCode ? exp.expediente_code : `Sin código · ID-${exp.id}`}
                                                </span>
                                                <span className={`dq-doc-count-pill ${docCount === 0 ? 'empty' : ''}`}>
                                                    {docCount} {docCount === 1 ? 'doc' : 'docs'}
                                                </span>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                                <button
                                                    type="button"
                                                    className="dq-manage-mini"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        navigate(`/documents?exp_id=${encodeURIComponent(exp.id)}`);
                                                    }}
                                                    title="Ir directo a Gestionar / Cargar documentos"
                                                >
                                                    <Upload size={11} /> Gestionar
                                                </button>
                                                <ChevronRight size={15} style={{ color: isActive ? '#003893' : '#94A3B8' }} />
                                            </div>
                                        </div>
                                        <h3 className="dq-exp-title">
                                            {exp.title || exp.subseries_name || exp.series_name || exp.subserie || `Expediente #${exp.id}`}
                                        </h3>
                                        <div className="dq-exp-meta">
                                            <span>{exp.subserie || 'Sin subserie'}</span>
                                            {exp.box_id && <span>· Caja {exp.box_id}</span>}
                                            {exp.opening_date && (
                                                <span>· {new Date(exp.opening_date).toLocaleDateString()}</span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Columna Derecha: Detalle del Expediente y Documentos */}
                <div style={{ minWidth: 0 }}>
                    {selectedExpediente ? (
                        <div className="dq-detail-card">
                            <div className="dq-detail-header">
                                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                                    <h2 className="dq-detail-title">
                                        {selectedExpediente.title || selectedExpediente.subseries_name || selectedExpediente.series_name || selectedExpediente.subserie}
                                    </h2>
                                    <div className="dq-detail-pills">
                                        <span className="dq-detail-pill">
                                            {selectedExpediente.expediente_code || `ID-${selectedExpediente.id}`}
                                        </span>
                                        <span className="dq-detail-pill">
                                            {selectedExpediente.subserie || 'Sin subserie'}
                                        </span>
                                        {selectedExpediente.box_id && (
                                            <span className="dq-detail-pill">Caja {selectedExpediente.box_id}</span>
                                        )}
                                        <span className="dq-detail-pill">
                                            {expedienteDocs.length} {expedienteDocs.length === 1 ? 'documento' : 'documentos'}
                                        </span>
                                    </div>
                                </div>
                                <div className="dq-detail-header-actions">
                                    <button
                                        type="button"
                                        className="dq-hero-cta"
                                        onClick={() => navigate(`/documents?exp_id=${encodeURIComponent(selectedExpediente.id)}`)}
                                    >
                                        <Upload size={13} /> Gestionar / Cargar
                                    </button>
                                    <a href="/formatos" className="dq-preview-action-btn" style={{ padding: '7px 12px' }}>
                                        <FileSpreadsheet size={13} /> Hoja de Control
                                    </a>
                                </div>
                            </div>

                            <div className="dq-detail-body">
                                <div className="dq-detail-toolbar">
                                    <div className="dq-doc-filter-wrap">
                                        <Search size={13} className="dq-doc-filter-icon" />
                                        <input
                                            type="text"
                                            className="dq-doc-filter-input"
                                            placeholder="Filtrar documentos o tipología..."
                                            value={docSearch}
                                            onChange={(e) => setDocSearch(e.target.value)}
                                        />
                                    </div>
                                    <div className="dq-segmented" role="group" aria-label="Vista de documentos">
                                        <button
                                            type="button"
                                            className={`dq-segmented-btn ${docViewMode === 'typology' ? 'active' : ''}`}
                                            onClick={() => setDocViewMode('typology')}
                                        >
                                            <FolderTree size={13} /> Por Tipología
                                        </button>
                                        <button
                                            type="button"
                                            className={`dq-segmented-btn ${docViewMode === 'compact' ? 'active' : ''}`}
                                            onClick={() => setDocViewMode('compact')}
                                        >
                                            <LayoutList size={13} /> Lista Compacta
                                        </button>
                                    </div>
                                </div>

                                {loadingDocs ? (
                                    <div className="dq-empty" style={{ borderStyle: 'solid', borderColor: '#E2E8F0' }}>
                                        <RefreshCw size={22} className="spin" style={{ color: '#003893' }} />
                                        <span style={{ fontSize: 13 }}>Cargando documentos del expediente...</span>
                                    </div>
                                ) : filteredExpDocs.length === 0 ? (
                                    <div className="dq-empty">
                                        <FileText size={28} style={{ color: '#94A3B8' }} />
                                        <p style={{ margin: 0, fontSize: 13 }}>
                                            {docSearch.trim()
                                                ? `No hay documentos que coincidan con "${docSearch}".`
                                                : 'Este expediente aún no tiene documentos cargados.'}
                                        </p>
                                    </div>
                                ) : docViewMode === 'typology' ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                        {groupedDocs.map(([typology, docs]) => (
                                            <div key={typology} className="dq-typology-group">
                                                <div className="dq-typology-head">
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                                                        <Folder size={15} style={{ color: '#003893' }} />
                                                        {typology}
                                                    </span>
                                                    <span className="dq-doc-count-pill">{docs.length}</span>
                                                </div>
                                                <div className="dq-typology-list">
                                                    {docs.map((doc) => renderDocCard(doc, false))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                                        {filteredExpDocs.map((doc) => renderDocCard(doc, true))}
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="dq-empty" style={{ minHeight: 360, justifyContent: 'center' }}>
                            <div className="dq-empty-icon">
                                <FileText size={24} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0C2146' }}>
                                Seleccione un expediente
                            </h3>
                            <p style={{ margin: 0, fontSize: 13, maxWidth: 320 }}>
                                Haga clic en cualquier expediente de la izquierda para listar sus documentos y visualizarlos aquí mismo debajo de cada archivo.
                            </p>
                        </div>
                    )}
                </div>
            </div>

            {/* ── MODAL EDICIÓN / REEMPLAZO (Azul Institucional) ───────────── */}
            {editingDoc && (
                <div className="dq-modal-overlay" onClick={() => !savingEdit && setEditingDoc(null)}>
                    <div className="dq-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="dq-modal-header">
                            <div style={{ minWidth: 0 }}>
                                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 7 }}>
                                    <Pencil size={16} /> Editar Datos o Reemplazar Archivo
                                </h3>
                                <p style={{ margin: '3px 0 0', fontSize: 11.5, color: '#BFDBFE', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 410 }}>
                                    Actual: {editingDoc.filename}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !savingEdit && setEditingDoc(null)}
                                style={{ background: 'rgba(255,255,255,0.14)', border: 'none', color: '#FFFFFF', width: 28, height: 28, borderRadius: 7, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="dq-modal-body">
                            <div>
                                <label className="dq-label">Tipología Documental (TRD)</label>
                                {editTypologies.length > 0 ? (
                                    <select
                                        className="dq-select"
                                        value={editingDoc.newTypology || ''}
                                        onChange={(e) => {
                                            const chosenName = e.target.value;
                                            const matched = editTypologies.find((t) => t.name === chosenName);
                                            const suggestedName = matched
                                                ? `${String(matched.trd_order || 99).padStart(2, '0')}_${chosenName.replace(/[^a-zA-Z0-9\s-_]/g, '').trim()}`
                                                : editingDoc.newFilename;
                                            setEditingDoc({
                                                ...editingDoc,
                                                newTypology: chosenName,
                                                newFilename: editingDoc.customFilenameEdited ? editingDoc.newFilename : suggestedName
                                            });
                                        }}
                                    >
                                        {editingDoc.newTypology && !editTypologies.some((t) => t.name === editingDoc.newTypology) && (
                                            <option value={editingDoc.newTypology}>{editingDoc.newTypology} (Actual)</option>
                                        )}
                                        <option value="">-- Seleccione una tipología --</option>
                                        {editTypologies.map((t, idx) => (
                                            <option key={t.id || idx} value={t.name}>
                                                {String(t.trd_order || idx + 1).padStart(2, '0')} - {t.name}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        className="dq-input"
                                        value={editingDoc.newTypology}
                                        onChange={(e) => setEditingDoc({ ...editingDoc, newTypology: e.target.value })}
                                    />
                                )}
                            </div>

                            <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10, padding: 12 }}>
                                <label className="dq-label" style={{ color: '#B45309', display: 'flex', alignItems: 'center', gap: 5 }}>
                                    <Upload size={13} /> Seleccionar archivo de reemplazo (opcional)
                                </label>
                                <input
                                    type="file"
                                    accept={UNIVERSAL_FILE_ACCEPT}
                                    onChange={(e) => setEditingDoc({ ...editingDoc, replacementFile: e.target.files?.[0] || null })}
                                    style={{ fontSize: 12, width: '100%' }}
                                />
                                {editingDoc.replacementFile && (
                                    <p style={{ margin: '6px 0 0', fontSize: 11.5, color: '#003893', fontWeight: 700 }}>
                                        Reemplazar por: {editingDoc.replacementFile.name}
                                    </p>
                                )}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
                                <div>
                                    <label className="dq-label">Fecha del Documento</label>
                                    <input
                                        type="datetime-local"
                                        className="dq-input"
                                        value={editingDoc.newDate}
                                        onChange={(e) => setEditingDoc({ ...editingDoc, newDate: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="dq-label">Soporte</label>
                                    <select
                                        className="dq-select"
                                        value={editingDoc.newOrigen}
                                        onChange={(e) => setEditingDoc({ ...editingDoc, newOrigen: e.target.value })}
                                    >
                                        <option value="ELECTRONICO">ELECTRÓNICO</option>
                                        <option value="FISICO">FÍSICO</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="dq-label">Nombre del Archivo (Sin extensión)</label>
                                <input
                                    type="text"
                                    className="dq-input"
                                    value={editingDoc.newFilename}
                                    onChange={(e) => setEditingDoc({ ...editingDoc, newFilename: e.target.value, customFilenameEdited: true })}
                                />
                            </div>

                            <div>
                                <label className="dq-label">Texto / Descripción</label>
                                <textarea
                                    rows="2"
                                    className="dq-textarea"
                                    value={editingDoc.newDescription || ''}
                                    onChange={(e) => setEditingDoc({ ...editingDoc, newDescription: e.target.value })}
                                    placeholder="Descripción opcional..."
                                />
                            </div>

                            {Number(editingDoc.shared_count || 1) > 1 && (
                                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#0C2146', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: '8px 11px', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        checked={Boolean(editingDoc.syncShared)}
                                        onChange={(e) => setEditingDoc({ ...editingDoc, syncShared: e.target.checked })}
                                    />
                                    <span>Sincronizar cambios en los <strong>{editingDoc.shared_count} expedientes</strong> relacionados</span>
                                </label>
                            )}

                            <div style={{ display: 'flex', gap: 10, paddingTop: 4 }}>
                                <button
                                    type="button"
                                    className="dq-btn-primary"
                                    style={{ flex: 1 }}
                                    onClick={handleSaveEdit}
                                    disabled={savingEdit}
                                >
                                    <Save size={15} /> {savingEdit ? 'Guardando...' : 'Guardar Cambios'}
                                </button>
                                <button
                                    type="button"
                                    className="dq-btn-secondary"
                                    style={{ flex: 1 }}
                                    onClick={() => setEditingDoc(null)}
                                    disabled={savingEdit}
                                >
                                    Cancelar
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL COMPARTIR EN OTROS EXPEDIENTES (Azul Institucional) ── */}
            {sharingDoc && (
                <div className="dq-modal-overlay" onClick={() => !shareLoading && setSharingDoc(null)}>
                    <div className="dq-modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
                        <div className="dq-modal-header">
                            <div style={{ minWidth: 0 }}>
                                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 7 }}>
                                    <Share2 size={16} /> Compartir y Relacionar en Otros Expedientes
                                </h3>
                                <p style={{ margin: '3px 0 0', fontSize: 11.5, color: '#BFDBFE', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 440 }}>
                                    {sharingDoc.filename}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !shareLoading && setSharingDoc(null)}
                                style={{ background: 'rgba(255,255,255,0.14)', border: 'none', color: '#FFFFFF', width: 28, height: 28, borderRadius: 7, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="dq-modal-body">
                            <div>
                                <label className="dq-label">Buscar Expedientes Destino (Cédula, Nombre, Ficha o Código)</label>
                                <input
                                    type="text"
                                    className="dq-input"
                                    value={shareSearchTerm}
                                    onChange={(e) => handleShareSearchChange(e.target.value)}
                                    placeholder="Escriba Ficha, Cédula o Nombre..."
                                    autoFocus
                                />
                            </div>
                            {searchingShareExp && <p style={{ margin: 0, fontSize: 12, color: '#64748B' }}>Buscando...</p>}
                            {shareSearchResults.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
                                            {shareSearchResults.length} resultado(s)
                                        </span>
                                        {shareSearchResults.length > 1 && (
                                            <button
                                                type="button"
                                                className="dq-manage-mini"
                                                onClick={() => {
                                                    const srcId = Number(sharingDoc.expediente_id || 0);
                                                    setShareSelectedExps((prev) => {
                                                        const setIds = new Set(prev.map((x) => Number(x.id)));
                                                        return [...prev, ...shareSearchResults.filter((e) => Number(e.id) !== srcId && !setIds.has(Number(e.id)))];
                                                    });
                                                }}
                                            >
                                                <Plus size={12} /> Agregar todos ({shareSearchResults.length})
                                            </button>
                                        )}
                                    </div>
                                    <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 10 }}>
                                        {shareSearchResults.map((exp) => {
                                            const isSource = Number(exp.id) === Number(sharingDoc.expediente_id);
                                            const isAdded = shareSelectedExps.some((x) => Number(x.id) === Number(exp.id));
                                            return (
                                                <div
                                                    key={exp.id}
                                                    style={{
                                                        padding: '8px 12px',
                                                        borderBottom: '1px solid #F1F5F9',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'space-between',
                                                        gap: 10,
                                                        fontSize: 12
                                                    }}
                                                >
                                                    <div style={{ minWidth: 0 }}>
                                                        <div style={{ fontWeight: 700, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                            {exp.title}
                                                        </div>
                                                        <div style={{ fontSize: 11, color: '#64748B' }}>
                                                            {exp.expediente_code || `ID-${exp.id}`}
                                                        </div>
                                                    </div>
                                                    {isSource ? (
                                                        <span style={{ fontSize: 11, color: '#64748B', fontWeight: 700 }}>Origen</span>
                                                    ) : isAdded ? (
                                                        <span style={{ fontSize: 11, color: '#003893', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                                            <Check size={12} /> Agregado
                                                        </span>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            className="dq-btn-view"
                                                            style={{ padding: '4px 10px', fontSize: 11 }}
                                                            onClick={() => setShareSelectedExps((prev) => [...prev, exp])}
                                                        >
                                                            + Agregar
                                                        </button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {shareSelectedExps.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 110, overflowY: 'auto', padding: 10, background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 10 }}>
                                    {shareSelectedExps.map((exp) => (
                                        <span
                                            key={exp.id}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 5,
                                                background: '#FFFFFF',
                                                border: '1px solid #93C5FD',
                                                color: '#0C2146',
                                                borderRadius: 999,
                                                padding: '3px 10px',
                                                fontSize: 11.5,
                                                fontWeight: 600
                                            }}
                                        >
                                            <span style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {exp.title || exp.expediente_code}
                                            </span>
                                            <button
                                                type="button"
                                                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', display: 'inline-flex', padding: 0 }}
                                                onClick={() => setShareSelectedExps((prev) => prev.filter((x) => Number(x.id) !== Number(exp.id)))}
                                            >
                                                <X size={12} />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}

                            <div style={{ display: 'flex', gap: 10, paddingTop: 4 }}>
                                <button
                                    type="button"
                                    className="dq-btn-primary"
                                    style={{ flex: 1 }}
                                    onClick={submitShareDocument}
                                    disabled={shareLoading || shareSelectedExps.length === 0}
                                >
                                    <Share2 size={14} /> {shareLoading ? 'Vinculando...' : `Vincular en ${shareSelectedExps.length} Expediente(s)`}
                                </button>
                                <button type="button" className="dq-btn-secondary" style={{ flex: 1 }} onClick={() => setSharingDoc(null)}>
                                    Cancelar
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL EXPEDIENTES RELACIONADOS (Azul Institucional) ──────── */}
            {sharedInfoDoc && (
                <div className="dq-modal-overlay" onClick={() => setSharedInfoDoc(null)}>
                    <div className="dq-modal" style={{ maxWidth: 490 }} onClick={(e) => e.stopPropagation()}>
                        <div className="dq-modal-header">
                            <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 7 }}>
                                <Link2 size={15} /> Expedientes Relacionados ({sharedInfoList.length})
                            </h3>
                            <button
                                type="button"
                                onClick={() => setSharedInfoDoc(null)}
                                style={{ background: 'rgba(255,255,255,0.14)', border: 'none', color: '#FFFFFF', width: 28, height: 28, borderRadius: 7, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="dq-modal-body">
                            {loadingSharedInfo ? (
                                <p style={{ textAlign: 'center', fontSize: 12.5, color: '#64748B', margin: '18px 0' }}>Cargando...</p>
                            ) : sharedInfoList.length === 0 ? (
                                <p style={{ textAlign: 'center', fontSize: 12.5, color: '#64748B', margin: '18px 0' }}>No hay otros expedientes vinculados.</p>
                            ) : (
                                sharedInfoList.map((item) => (
                                    <div
                                        key={item.id}
                                        style={{
                                            padding: '10px 12px',
                                            border: '1px solid #E2E8F0',
                                            borderRadius: 10,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 10,
                                            background: '#F8FAFC'
                                        }}
                                    >
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0C2146', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {item.title || `Expediente #${item.expediente_id}`}
                                            </div>
                                            <div style={{ fontSize: 11, color: '#64748B' }}>
                                                {item.expediente_code || `ID-${item.expediente_id}`} · {item.filename}
                                            </div>
                                        </div>
                                        <span
                                            style={{
                                                fontSize: 10.5,
                                                fontWeight: 700,
                                                padding: '2px 8px',
                                                borderRadius: 999,
                                                background: item.status === 'Cargado' ? '#DBEAFE' : '#FFFBEB',
                                                color: item.status === 'Cargado' ? '#003893' : '#B45309',
                                                border: `1px solid ${item.status === 'Cargado' ? '#93C5FD' : '#FDE68A'}`,
                                                flexShrink: 0
                                            }}
                                        >
                                            {item.status || 'Pendiente'}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default DocumentQuery;
