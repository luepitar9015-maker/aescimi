import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
    Plus,
    Trash2,
    Database,
    Map as MapIcon,
    Building2,
    Layers,
    FolderTree,
    Upload,
    Download,
    HardDrive,
    CheckCircle2,
    Search,
    Pencil,
    X,
    ArrowRight,
    AlertTriangle,
    FileSpreadsheet,
    Network,
    ListTree,
    ChevronDown,
    ChevronRight,
    Save,
    RotateCcw
} from 'lucide-react';
import axios from 'axios';
import './CreationModule.css';

const API_URL = '/api';

const STAGE_OPTIONS = [
    { value: '', label: 'Sin etapa' },
    { value: '1. Ingreso', label: '1. Ingreso' },
    { value: '2. Ejecución', label: '2. Ejecución' },
    { value: '3. Certificación', label: '3. Certificación' }
];

const notify = (msg, type) => {
    if (typeof window.showToast === 'function') {
        window.showToast(msg, type);
    } else if (typeof window.__nativeAlert === 'function') {
        window.__nativeAlert(msg);
    } else {
        console.log(`[${type || 'info'}] ${msg}`);
    }
};

const confirmAction = async ({ title, message, confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false }) => {
    if (typeof window.appConfirm === 'function') {
        return await window.appConfirm({ title, message, confirmText, cancelText, danger });
    }
    return window.confirm(`${title}\n\n${message}`);
};

const getStageBadgeStyle = (stage) => {
    if (!stage) return { background: '#F1F5F9', color: '#475569', borderColor: '#CBD5E1' };
    const s = stage.toLowerCase();
    if (s.includes('ingreso')) return { background: '#DBEAFE', color: '#1D4ED8', borderColor: '#93C5FD' };
    if (s.includes('ejecucion') || s.includes('ejecución')) return { background: '#FFFBEB', color: '#B45309', borderColor: '#FDE68A' };
    if (s.includes('certificacion') || s.includes('certificación')) return { background: '#0C2146', color: '#FFFFFF', borderColor: '#0C2146' };
    return { background: '#EFF6FF', color: '#003893', borderColor: '#BFDBFE' };
};

const formatFileSize = (bytes) => {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const compareNodeCode = (a, b) =>
    String(a?.code || '').localeCompare(String(b?.code || ''), undefined, { numeric: true });

const buildTree = (flatData) => {
    const tree = {};
    const subsectionIndex = {};
    if (!Array.isArray(flatData)) return {};

    try {
        flatData.forEach((item) => {
            const regKey = item.regional_code || 'UNK';
            if (!tree[regKey]) {
                tree[regKey] = {
                    type: 'regional',
                    code: item.regional_code || '?',
                    name: item.regional_name || 'Desconocido',
                    children: {}
                };
            }

            const cenKey = item.center_code || 'UNK';
            if (!tree[regKey].children[cenKey]) {
                tree[regKey].children[cenKey] = {
                    type: 'center',
                    code: item.center_code || '?',
                    name: item.center_name || 'Desconocido',
                    children: {}
                };
            }

            const secKey = item.section_code || 'UNK';
            if (!tree[regKey].children[cenKey].children[secKey]) {
                tree[regKey].children[cenKey].children[secKey] = {
                    type: 'section',
                    code: item.section_code || '?',
                    name: item.section_name || 'Desconocido',
                    regional_code: item.regional_code || '68',
                    children: {}
                };
            }

            if (item.subsection_code) {
                const subKey = item.subsection_code;
                const subNode = {
                    type: 'subsection',
                    code: item.subsection_code,
                    name: item.subsection_name,
                    regional_code: item.regional_code || '68',
                    id: item.id,
                    storage_path: item.storage_path,
                    children: {}
                };
                tree[regKey].children[cenKey].children[secKey].children[subKey] = subNode;
                if (!subsectionIndex[regKey]) subsectionIndex[regKey] = {};
                if (!subsectionIndex[regKey][cenKey]) subsectionIndex[regKey][cenKey] = {};
                subsectionIndex[regKey][cenKey][subKey] = subNode;
            } else {
                tree[regKey].children[cenKey].children[secKey].id = item.id;
                tree[regKey].children[cenKey].children[secKey].storage_path = item.storage_path;
            }
        });

        const normalizeOrgLabel = (str) =>
            String(str || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toUpperCase()
                .trim();

        const isRegionalSubGroupCode = (code) => /^10(?!10$)\d{2}(\.\d+)?$/.test(String(code || '').trim());

        const mergeIntoParent = (parentMap, key, incomingNode) => {
            if (!parentMap[key]) {
                parentMap[key] = {
                    ...incomingNode,
                    type: 'subsection',
                    children: { ...(incomingNode.children || {}) }
                };
            } else {
                const target = parentMap[key];
                if (!target.id && incomingNode.id) target.id = incomingNode.id;
                if (!target.storage_path && incomingNode.storage_path) target.storage_path = incomingNode.storage_path;
                if ((!target.name || target.name === 'Desconocido') && incomingNode.name) target.name = incomingNode.name;
                Object.entries(incomingNode.children || {}).forEach(([cKey, cNode]) => {
                    mergeIntoParent(target.children, cKey, cNode);
                });
            }
        };

        // Paso 1: Reubicar subsecciones anidadas dentro del mismo centro (ej. 1010 -> 1020 -> 1023)
        Object.entries(tree).forEach(([regKey, regional]) => {
            Object.entries(regional.children || {}).forEach(([cenKey, center]) => {
                const subMap = subsectionIndex[regKey]?.[cenKey];
                if (!subMap) return;
                Object.keys(center.children || {}).forEach((secKey) => {
                    const secNode = center.children[secKey];
                    if (subMap[secKey] && subMap[secKey] !== secNode) {
                        if (!subMap[secKey].id && secNode.id) subMap[secKey].id = secNode.id;
                        if (!subMap[secKey].storage_path && secNode.storage_path) {
                            subMap[secKey].storage_path = secNode.storage_path;
                        }
                        Object.entries(secNode.children || {}).forEach(([cKey, cNode]) => {
                            mergeIntoParent(subMap[secKey].children, cKey, cNode);
                        });
                        delete center.children[secKey];
                    }
                });
            });

            // Paso 2: Garantizar que en Dirección Regional todo grupo regional (ej. 1020 -> 1023, 1040, 1050, 1060, 1080)
            // cuelgue siempre DEBAJO del Despacho del Director / Despacho Dirección Regional (1010)
            const centers = regional.children || {};
            let despachoCenterKey = null;
            let despachoSectionNode = null;

            Object.entries(centers).forEach(([cenKey, center]) => {
                Object.values(center.children || {}).forEach((secNode) => {
                    const secCode = String(secNode.code || '').trim();
                    const secName = normalizeOrgLabel(secNode.name);
                    if (
                        !despachoSectionNode &&
                        (secCode === '1010' || secName.includes('DESPACHO DEL DIRECTOR') || secName.includes('DESPACHO DIRECCION'))
                    ) {
                        despachoCenterKey = cenKey;
                        despachoSectionNode = secNode;
                    }
                });
            });

            if (despachoSectionNode && despachoCenterKey) {
                const dirCenter = centers[despachoCenterKey];
                // 2a. Mover cualquier otra sección hermana dentro de Dirección Regional debajo del Despacho del Director
                Object.keys(dirCenter.children || {}).forEach((secKey) => {
                    const secNode = dirCenter.children[secKey];
                    if (secNode === despachoSectionNode) return;
                    mergeIntoParent(despachoSectionNode.children, secKey, secNode);
                    delete dirCenter.children[secKey];
                });

                // 2b. Si algún grupo regional 10xx (ej. 1020) fue registrado por error como centro aparte, bajarlo debajo del Despacho
                Object.keys(centers).forEach((cenKey) => {
                    if (cenKey === despachoCenterKey) return;
                    if (!isRegionalSubGroupCode(cenKey)) return;
                    const strayCenter = centers[cenKey];
                    Object.entries(strayCenter.children || {}).forEach(([secKey, secNode]) => {
                        mergeIntoParent(despachoSectionNode.children, secKey, secNode);
                    });
                    delete centers[cenKey];
                });
            }
        });
    } catch (e) {
        console.error('Error building tree:', e);
    }

    return tree;
};

const flattenTree = (treeObj) => {
    const rows = [];
    const walk = (node, depth = 0) => {
        if (!node) return;
        rows.push({ ...node, depth });
        if (node.children) {
            Object.values(node.children)
                .sort(compareNodeCode)
                .forEach((child) => walk(child, depth + 1));
        }
    };
    Object.values(treeObj || {})
        .sort(compareNodeCode)
        .forEach((root) => walk(root, 0));
    return rows;
};

const LEVEL_META = {
    regional: { label: 'REGIONAL', nodeClass: 'cm-node-regional', pillClass: 'regional' },
    center: { label: 'CENTRO DE FORMACIÓN', nodeClass: 'cm-node-center', pillClass: 'center' },
    section: { label: 'SECCIÓN', nodeClass: 'cm-node-section', pillClass: 'section' },
    subsection: { label: 'SUBSECCIÓN', nodeClass: 'cm-node-subsection', pillClass: 'subsection' }
};

const isRegionalDirectionNode = (node) => {
    if (!node || node.type !== 'center') return false;
    const code = String(node.code || '').trim();
    const name = String(node.name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();
    return code === '1010' || name.includes('DIRECCION REGIONAL');
};

const getLevelMeta = (node) => {
    if (node?.type === 'center') {
        return {
            ...LEVEL_META.center,
            label: isRegionalDirectionNode(node) ? 'DIRECCIÓN REGIONAL' : 'CENTRO DE FORMACIÓN'
        };
    }
    return LEVEL_META[node?.type] || LEVEL_META.subsection;
};

function CreationModule() {
    const [activeTab, setActiveTab] = useState('organogram');
    const [orgView, setOrgView] = useState('organogram');
    const [structure, setStructure] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const [form, setForm] = useState({
        entity_name: 'SENA',
        regional_code: '',
        regional_name: '',
        center_code: '',
        center_name: '',
        section_code: '',
        section_name: '',
        subsection_code: '',
        subsection_name: '',
        storage_path: '',
        isComplex: false
    });
    const [creatingDep, setCreatingDep] = useState(false);

    // --- Global Storage Paths ---
    const [editStoragePath, setEditStoragePath] = useState('');
    const [editBackupPath, setEditBackupPath] = useState('');
    const [savingPaths, setSavingPaths] = useState(false);

    // --- TRD Management State ---
    const [selectedNode, setSelectedNode] = useState(null);
    const [trdData, setTrdData] = useState([]);
    const [loadingTrd, setLoadingTrd] = useState(false);
    const [trdSearch, setTrdSearch] = useState('');
    const [collapsedSeries, setCollapsedSeries] = useState({});
    const trdPanelRef = useRef(null);

    // --- Mass Excel Import State ---
    const [importDepId, setImportDepId] = useState('');
    const [importMode, setImportMode] = useState('add'); // 'add' | 'replace'
    const [importFile, setImportFile] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [uploadingExcel, setUploadingExcel] = useState(false);
    const fileInputRef = useRef(null);

    // --- Institutional Modal State (replaces prompt()) ---
    const [trdModal, setTrdModal] = useState(null);
    const [modalBusy, setModalBusy] = useState(false);

    const showApiError = useCallback((err, defaultMsg = 'Ocurrió un error inesperado') => {
        if (err.response?.status === 401) {
            notify('Su sesión ha expirado. Por favor vuelva a iniciar sesión para continuar.', 'error');
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            window.location.href = '/login';
            return;
        }
        notify(err.response?.data?.error || err.message || defaultMsg, 'error');
    }, []);

    const fetchStructure = useCallback(async () => {
        try {
            const res = await axios.get(`${API_URL}/organization`);
            setStructure(res.data.data || []);
            setLoading(false);
        } catch (err) {
            console.error('Error fetching organization structure:', err);
            setError(err.response?.data?.error || err.message);
            setLoading(false);
        }
    }, []);

    const fetchGlobalSettings = useCallback(async () => {
        try {
            const [resStorage, resBackup] = await Promise.all([
                axios.get(`${API_URL}/settings/storage_path`),
                axios.get(`${API_URL}/settings/backup_path`)
            ]);
            const storageVal = resStorage.data.value || '';
            setEditStoragePath(storageVal);
            setForm((prev) => ({ ...prev, storage_path: storageVal }));
            setEditBackupPath(resBackup.data.value || '');
        } catch (err) {
            console.error('Error fetching settings:', err);
        }
    }, []);

    const fetchTRD = useCallback(async (nodeId) => {
        if (!nodeId) return;
        setLoadingTrd(true);
        try {
            const res = await axios.get(`${API_URL}/trd/${nodeId}`);
            setTrdData(Array.isArray(res.data) ? res.data : []);
        } catch (err) {
            console.error('Error fetching TRD:', err);
            showApiError(err, 'No se pudo cargar la TRD de esta dependencia.');
        } finally {
            setLoadingTrd(false);
        }
    }, [showApiError]);

    useEffect(() => {
        fetchStructure();
        fetchGlobalSettings();
    }, [fetchStructure, fetchGlobalSettings]);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === 'Escape' && trdModal && !modalBusy) {
                setTrdModal(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [trdModal, modalBusy]);

    // --- Derived Data & KPIs ---
    const organogramData = useMemo(() => buildTree(structure), [structure]);
    const flatTreeRows = useMemo(() => flattenTree(organogramData), [organogramData]);

    const kpis = useMemo(() => {
        let regionalCount = 0;
        let centerCount = 0;
        let sectionCount = 0;
        let subsectionCount = 0;

        flatTreeRows.forEach((node) => {
            if (node.type === 'regional') regionalCount += 1;
            else if (node.type === 'center') centerCount += 1;
            else if (node.type === 'section') sectionCount += 1;
            else if (node.type === 'subsection') subsectionCount += 1;
        });

        return { regionalCount, centerCount, sectionCount, subsectionCount };
    }, [flatTreeRows]);

    const existingRegionals = useMemo(() => {
        const map = new Map();
        structure.forEach((item) => {
            if (item.regional_code && !map.has(item.regional_code)) {
                map.set(item.regional_code, item.regional_name || '');
            }
        });
        return Array.from(map.entries()).map(([code, name]) => ({ code, name }));
    }, [structure]);

    const existingCenters = useMemo(() => {
        const map = new Map();
        structure.forEach((item) => {
            if (item.center_code && !map.has(item.center_code)) {
                map.set(item.center_code, {
                    code: item.center_code,
                    name: item.center_name || '',
                    regional_code: item.regional_code || '',
                    regional_name: item.regional_name || ''
                });
            }
        });
        return Array.from(map.values());
    }, [structure]);

    const trdStats = useMemo(() => {
        let subseriesCount = 0;
        let typologyCount = 0;
        trdData.forEach((s) => {
            typologyCount += Array.isArray(s.typologies) ? s.typologies.length : 0;
            if (Array.isArray(s.subseries)) {
                subseriesCount += s.subseries.length;
                s.subseries.forEach((sub) => {
                    typologyCount += Array.isArray(sub.typologies) ? sub.typologies.length : 0;
                });
            }
        });
        return { seriesCount: trdData.length, subseriesCount, typologyCount };
    }, [trdData]);

    const filteredTrdData = useMemo(() => {
        const q = trdSearch.trim().toLowerCase();
        if (!q) return trdData;
        return trdData
            .map((series) => {
                const seriesMatch =
                    (series.code || '').toLowerCase().includes(q) ||
                    (series.name || '').toLowerCase().includes(q);
                const matchingSeriesTypologies = (series.typologies || []).filter((t) =>
                    (t.name || '').toLowerCase().includes(q) || (t.stage || '').toLowerCase().includes(q)
                );
                const matchingSubseries = (series.subseries || [])
                    .map((sub) => {
                        const subMatch =
                            (sub.code || '').toLowerCase().includes(q) ||
                            (sub.name || '').toLowerCase().includes(q);
                        const subTyps = (sub.typologies || []).filter((t) =>
                            (t.name || '').toLowerCase().includes(q) || (t.stage || '').toLowerCase().includes(q)
                        );
                        if (seriesMatch || subMatch || subTyps.length > 0) {
                            return { ...sub, typologies: seriesMatch || subMatch ? sub.typologies || [] : subTyps };
                        }
                        return null;
                    })
                    .filter(Boolean);

                if (seriesMatch || matchingSeriesTypologies.length > 0 || matchingSubseries.length > 0) {
                    return {
                        ...series,
                        typologies: seriesMatch ? series.typologies || [] : matchingSeriesTypologies,
                        subseries: seriesMatch ? series.subseries || [] : matchingSubseries
                    };
                }
                return null;
            })
            .filter(Boolean);
    }, [trdData, trdSearch]);

    // --- Handlers ---
    const handleUpdatePath = async () => {
        setSavingPaths(true);
        try {
            await axios.post(`${API_URL}/settings`, { key: 'storage_path', value: editStoragePath });
            await axios.post(`${API_URL}/settings`, { key: 'backup_path', value: editBackupPath });
            notify('Rutas globales actualizadas correctamente. Se usarán en todo el sistema.', 'success');
            await fetchGlobalSettings();
        } catch (err) {
            showApiError(err, 'No se pudieron actualizar las rutas.');
        } finally {
            setSavingPaths(false);
        }
    };

    const handleCreate = async (e) => {
        e.preventDefault();
        setCreatingDep(true);
        try {
            const payload = { ...form };
            if (!form.isComplex) {
                payload.subsection_code = '';
                payload.subsection_name = '';
            }
            await axios.post(`${API_URL}/organization`, payload);
            setForm((prev) => ({
                ...prev,
                section_code: '',
                section_name: '',
                subsection_code: '',
                subsection_name: ''
            }));
            await fetchStructure();
            notify('Dependencia creada exitosamente.', 'success');
            setActiveTab('organogram');
        } catch (err) {
            showApiError(err, 'No se pudo crear la dependencia.');
        } finally {
            setCreatingDep(false);
        }
    };

    const handleClearAll = () => {
        setForm({
            entity_name: 'SENA',
            regional_code: '',
            regional_name: '',
            center_code: '',
            center_name: '',
            section_code: '',
            section_name: '',
            subsection_code: '',
            subsection_name: '',
            storage_path: editStoragePath || '',
            isComplex: false
        });
    };

    const handleDeleteNode = async (node) => {
        if (!node?.id) return;
        const ok = await confirmAction({
            title: 'Eliminar dependencia',
            message: `¿Está seguro de eliminar "${node.code} - ${node.name}"? Esta acción no se puede deshacer.`,
            confirmText: 'Sí, eliminar',
            danger: true
        });
        if (!ok) return;
        try {
            await axios.delete(`${API_URL}/organization/${node.id}`);
            notify('Dependencia eliminada correctamente.', 'success');
            if (selectedNode && selectedNode.id === node.id) {
                setSelectedNode(null);
                setTrdData([]);
            }
            await fetchStructure();
        } catch (err) {
            showApiError(err, 'Error al eliminar la dependencia.');
        }
    };

    const handleNodeClick = (node) => {
        if (!node?.id) return;
        if (node.type === 'section' || node.type === 'subsection') {
            setSelectedNode(node);
            setTrdSearch('');
            setCollapsedSeries({});
            fetchTRD(node.id);
            setTimeout(() => {
                trdPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 80);
        }
    };

    const toggleSeriesCollapse = (seriesId) => {
        setCollapsedSeries((prev) => ({ ...prev, [seriesId]: !prev[seriesId] }));
    };

    // --- TRD Modal Openers ---
    const openCreateSeriesModal = () => {
        if (!selectedNode) return;
        setTrdModal({
            mode: 'create_series',
            title: 'Nueva Serie Documental',
            prefix: `${selectedNode.regional_code || '68'}.${selectedNode.code}-`,
            code: '',
            name: '',
            stage: ''
        });
    };

    const openEditSeriesModal = (series) => {
        setTrdModal({
            mode: 'edit_series',
            title: 'Editar Serie Documental',
            id: series.id,
            code: series.code || '',
            name: series.name || '',
            stage: ''
        });
    };

    const openCreateSubseriesModal = (series) => {
        setTrdModal({
            mode: 'create_subseries',
            title: `Nueva Subserie · Serie ${series.code}`,
            seriesId: series.id,
            prefix: `${series.code}.`,
            code: '',
            name: '',
            stage: ''
        });
    };

    const openEditSubseriesModal = (sub) => {
        setTrdModal({
            mode: 'edit_subseries',
            title: 'Editar Subserie Documental',
            id: sub.id,
            code: sub.code || '',
            name: sub.name || '',
            stage: ''
        });
    };

    const openCreateTypologyModal = (seriesId, subseriesId = null, label = '') => {
        setTrdModal({
            mode: 'create_typology',
            title: label ? `Nueva Tipología · ${label}` : 'Nueva Tipología Documental',
            seriesId,
            subseriesId,
            code: '',
            name: '',
            stage: ''
        });
    };

    const openEditTypologyModal = (t) => {
        setTrdModal({
            mode: 'edit_typology',
            title: 'Editar Tipología Documental',
            id: t.id,
            code: '',
            name: t.name || '',
            stage: t.stage || ''
        });
    };

    const handleModalSubmit = async (e) => {
        e.preventDefault();
        if (!trdModal || !selectedNode) return;
        const name = (trdModal.name || '').trim();
        const code = (trdModal.code || '').trim();

        if (!name) {
            notify('Por favor ingrese el nombre.', 'warning');
            return;
        }
        if (['create_series', 'edit_series', 'create_subseries', 'edit_subseries'].includes(trdModal.mode) && !code) {
            notify('Por favor ingrese el código.', 'warning');
            return;
        }

        setModalBusy(true);
        try {
            if (trdModal.mode === 'create_series') {
                await axios.post(`${API_URL}/trd/series`, {
                    dependency_id: selectedNode.id,
                    code,
                    name
                });
                notify('Serie creada exitosamente.', 'success');
            } else if (trdModal.mode === 'edit_series') {
                await axios.put(`${API_URL}/trd/series/${trdModal.id}`, { code, name });
                notify('Serie actualizada correctamente.', 'success');
            } else if (trdModal.mode === 'create_subseries') {
                await axios.post(`${API_URL}/trd/subseries`, {
                    series_id: trdModal.seriesId,
                    code,
                    name
                });
                notify('Subserie creada exitosamente.', 'success');
            } else if (trdModal.mode === 'edit_subseries') {
                await axios.put(`${API_URL}/trd/subseries/${trdModal.id}`, { code, name });
                notify('Subserie actualizada correctamente.', 'success');
            } else if (trdModal.mode === 'create_typology') {
                await axios.post(`${API_URL}/trd/typology`, {
                    series_id: trdModal.seriesId,
                    subseries_id: trdModal.subseriesId,
                    name,
                    stage: trdModal.stage ? trdModal.stage.trim() : null
                });
                notify('Tipología agregada exitosamente.', 'success');
            } else if (trdModal.mode === 'edit_typology') {
                await axios.put(`${API_URL}/trd/typology/${trdModal.id}`, {
                    name,
                    stage: trdModal.stage ? trdModal.stage.trim() : null
                });
                notify('Tipología actualizada correctamente.', 'success');
            }
            setTrdModal(null);
            await fetchTRD(selectedNode.id);
        } catch (err) {
            showApiError(err);
        } finally {
            setModalBusy(false);
        }
    };

    const handleDeleteSeries = async (series) => {
        const ok = await confirmAction({
            title: 'Eliminar serie documental',
            message: `¿Eliminar la serie "${series.code} - ${series.name}" y TODAS sus subseries y tipologías?`,
            confirmText: 'Sí, eliminar serie',
            danger: true
        });
        if (!ok) return;
        try {
            await axios.delete(`${API_URL}/trd/series/${series.id}`);
            notify('Serie eliminada correctamente.', 'success');
            await fetchTRD(selectedNode.id);
        } catch (err) {
            showApiError(err);
        }
    };

    const handleDeleteSubseries = async (sub) => {
        const ok = await confirmAction({
            title: 'Eliminar subserie',
            message: `¿Eliminar la subserie "${sub.code} - ${sub.name}" y sus tipologías?`,
            confirmText: 'Sí, eliminar subserie',
            danger: true
        });
        if (!ok) return;
        try {
            await axios.delete(`${API_URL}/trd/subseries/${sub.id}`);
            notify('Subserie eliminada correctamente.', 'success');
            await fetchTRD(selectedNode.id);
        } catch (err) {
            showApiError(err);
        }
    };

    const handleDeleteTypology = async (t) => {
        const ok = await confirmAction({
            title: 'Eliminar tipología',
            message: `¿Eliminar la tipología "${t.name}"?`,
            confirmText: 'Eliminar',
            danger: true
        });
        if (!ok) return;
        try {
            await axios.delete(`${API_URL}/trd/typology/${t.id}`);
            notify('Tipología eliminada correctamente.', 'success');
            await fetchTRD(selectedNode.id);
        } catch (err) {
            showApiError(err);
        }
    };

    const handleUpdateTypologyStage = async (t, newStage) => {
        try {
            await axios.put(`${API_URL}/trd/typology/${t.id}`, {
                name: t.name,
                stage: newStage || null
            });
            await fetchTRD(selectedNode.id);
        } catch (err) {
            showApiError(err);
        }
    };

    // --- Excel Import Handlers ---
    const handleSelectImportFile = (file) => {
        if (!file) return;
        const lower = (file.name || '').toLowerCase();
        if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
            notify('Solo se permiten archivos Excel (.xlsx o .xls).', 'warning');
            return;
        }
        setImportFile(file);
    };

    const handleProcessImport = async () => {
        if (!importDepId) {
            notify('Por favor seleccione primero una dependencia destino.', 'warning');
            return;
        }
        if (!importFile) {
            notify('Por favor seleccione un archivo Excel (.xlsx o .xls).', 'warning');
            return;
        }

        const depItem = structure.find((i) => String(i.id) === String(importDepId));
        const depLabel = depItem
            ? `${depItem.section_code} - ${depItem.section_name}${depItem.subsection_code ? ` > ${depItem.subsection_code} - ${depItem.subsection_name}` : ''}`
            : 'la dependencia seleccionada';

        const isReplace = importMode === 'replace';
        const ok = await confirmAction({
            title: isReplace ? 'Reemplazar toda la TRD actual' : 'Cargar TRD desde Excel',
            message: isReplace
                ? `ADVERTENCIA: Se eliminará TODA la TRD actual de "${depLabel}" y se reemplazará con "${importFile.name}". ¿Desea continuar?`
                : `¿Desea agregar los registros de "${importFile.name}" en "${depLabel}" sin borrar lo existente?`,
            confirmText: isReplace ? 'Sí, reemplazar TRD' : 'Sí, cargar Excel',
            danger: isReplace
        });
        if (!ok) return;

        setUploadingExcel(true);
        const formData = new FormData();
        formData.append('file', importFile);
        formData.append('dependency_id', importDepId);

        const endpoint = isReplace ? `${API_URL}/trd/update-upload` : `${API_URL}/trd/upload`;
        try {
            const res = await axios.post(endpoint, formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            notify(res.data?.message || (isReplace ? 'TRD reemplazada con éxito.' : 'Carga masiva exitosa.'), 'success');
            setImportFile(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
            await fetchStructure();
            if (selectedNode && String(selectedNode.id) === String(importDepId)) {
                await fetchTRD(selectedNode.id);
            }
        } catch (err) {
            showApiError(err, 'Error al procesar el archivo Excel.');
        } finally {
            setUploadingExcel(false);
        }
    };

    const jumpToImportForNode = () => {
        if (selectedNode?.id) {
            setImportDepId(String(selectedNode.id));
        }
        setImportMode('add');
        setActiveTab('import');
    };

    // --- Org Chart Node Renderer ---
    const renderTreeNode = (node) => {
        if (!node) return null;
        const meta = getLevelMeta(node);
        const children = node.children ? Object.values(node.children).sort(compareNodeCode) : [];
        const isClickable = Boolean(node.id && (node.type === 'section' || node.type === 'subsection'));
        const isSelected = Boolean(
            selectedNode && node.id && selectedNode.id === node.id && selectedNode.code === node.code
        );

        return (
            <li key={`${node.type}-${node.code}-${node.id || 'grp'}`} className="cm-tree-li">
                <div
                    className={`cm-node ${meta.nodeClass} ${isClickable ? 'is-clickable' : ''} ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => isClickable && handleNodeClick(node)}
                    role={isClickable ? 'button' : undefined}
                    tabIndex={isClickable ? 0 : undefined}
                    onKeyDown={(e) => {
                        if (isClickable && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            handleNodeClick(node);
                        }
                    }}
                >
                    <div className="cm-node-top">
                        <span className={`cm-level-pill ${meta.pillClass}`}>{meta.label}</span>
                        <span className="cm-node-code">{node.code}</span>
                    </div>
                    <div className="cm-node-name">{node.name}</div>

                    {isClickable && (
                        <div className="cm-node-footer">
                            <span className="cm-node-link">
                                Gestionar TRD <ArrowRight size={12} />
                            </span>
                            <button
                                type="button"
                                className="cm-node-delete"
                                title="Eliminar dependencia"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteNode(node);
                                }}
                            >
                                <Trash2 size={13} />
                            </button>
                        </div>
                    )}
                </div>

                {children.length > 0 && (
                    <ul className="cm-tree-ul">
                        {children.map((child) => renderTreeNode(child))}
                    </ul>
                )}
            </li>
        );
    };

    const renderTypologyList = (typologies) => {
        if (!Array.isArray(typologies) || typologies.length === 0) return null;
        return (
            <div className="cm-typology-list">
                {typologies.map((t, index) => (
                    <div key={t.id} className="cm-typology-item">
                        <span style={{ flex: 1, minWidth: 0 }}>
                            <strong style={{ color: '#003893', marginRight: 5 }}>
                                {String(index + 1).padStart(2, '0')}.
                            </strong>
                            {t.name}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            <select
                                className="cm-stage-select"
                                value={t.stage || ''}
                                onChange={(e) => handleUpdateTypologyStage(t, e.target.value)}
                                title="Fase o etapa de la tipología"
                                style={getStageBadgeStyle(t.stage)}
                            >
                                {STAGE_OPTIONS.map((opt) => (
                                    <option
                                        key={opt.value || 'none'}
                                        value={opt.value}
                                        style={{ background: '#FFFFFF', color: '#0F172A' }}
                                    >
                                        {opt.label}
                                    </option>
                                ))}
                                {t.stage && !STAGE_OPTIONS.some((o) => o.value === t.stage) && (
                                    <option value={t.stage} style={{ background: '#FFFFFF', color: '#0F172A' }}>
                                        {t.stage}
                                    </option>
                                )}
                            </select>
                            <button
                                type="button"
                                className="cm-tiny-icon-btn"
                                title="Editar tipología"
                                onClick={() => openEditTypologyModal(t)}
                            >
                                <Pencil size={12} />
                            </button>
                            <button
                                type="button"
                                className="cm-tiny-icon-btn danger"
                                title="Eliminar tipología"
                                onClick={() => handleDeleteTypology(t)}
                            >
                                <Trash2 size={12} />
                            </button>
                        </div>
                    </div>
                ))}
            </div>
        );
    };

    if (error) {
        return (
            <div className="cm-root">
                <div className="cm-card">
                    <div className="cm-card-body" style={{ color: '#CE1126', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <AlertTriangle size={18} /> Error cargando estructura organizacional: {error}
                    </div>
                </div>
            </div>
        );
    }

    const storageConfigured = Boolean(editStoragePath && editStoragePath.trim());

    return (
        <div className="cm-root">
            {/* ── HERO HEADER ─────────────────────────────────────────────── */}
            <div className="module-hero" style={{ marginBottom: 0 }}>
                <div className="module-hero-inner">
                    <div style={{ minWidth: 0 }}>
                        <h1 style={{ margin: 0, color: '#FFFFFF', fontSize: 22, fontWeight: 800, letterSpacing: '-0.01em' }}>
                            Estructura Documental y TRD
                        </h1>
                        <p style={{ margin: '4px 0 0', color: 'rgba(226, 232, 240, 0.88)', fontSize: 12.5 }}>
                            Gestión de organigrama institucional, dependencias, series, subseries y tipologías.
                        </p>
                    </div>
                    <div className="cm-hero-actions">
                        <button
                            type="button"
                            className={`cm-hero-status ${storageConfigured ? '' : 'is-pending'}`}
                            onClick={() => setActiveTab('routes')}
                            title="Ver o editar rutas de almacenamiento"
                        >
                            {storageConfigured ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                            {storageConfigured ? 'Ruta Base: Configurada' : 'Ruta Base: Pendiente'}
                        </button>
                        <button
                            type="button"
                            className="cm-hero-cta"
                            onClick={() => setActiveTab('create')}
                        >
                            <Plus size={15} /> Nueva Dependencia
                        </button>
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            {/* ── NAVIGATION TABS ─────────────────────────────────────────── */}
            <div className="cm-tabs" role="tablist" aria-label="Secciones de Estructura Documental y TRD">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'organogram'}
                    className={`cm-tab ${activeTab === 'organogram' ? 'active' : ''}`}
                    onClick={() => setActiveTab('organogram')}
                >
                    <Network size={15} /> Organigrama y TRD
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'create'}
                    className={`cm-tab ${activeTab === 'create' ? 'active' : ''}`}
                    onClick={() => setActiveTab('create')}
                >
                    <Building2 size={15} /> Crear Dependencia
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'import'}
                    className={`cm-tab ${activeTab === 'import' ? 'active' : ''}`}
                    onClick={() => setActiveTab('import')}
                >
                    <FileSpreadsheet size={15} /> Carga Masiva Excel
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'routes'}
                    className={`cm-tab ${activeTab === 'routes' ? 'active' : ''}`}
                    onClick={() => setActiveTab('routes')}
                >
                    <HardDrive size={15} /> Rutas de Almacenamiento
                    {!storageConfigured && <span className="cm-tab-dot" title="Pendiente configurar" />}
                </button>
            </div>

            {/* ── TAB 1: ORGANIGRAMA Y TRD ────────────────────────────────── */}
            {activeTab === 'organogram' && (
                <>
                    <div className="cm-kpi-grid">
                        <div className="cm-kpi-card">
                            <div>
                                <div className="cm-kpi-label">Regionales / Dir. Regional y Centros</div>
                                <div className="cm-kpi-value">
                                    {kpis.regionalCount} · {kpis.centerCount}
                                </div>
                            </div>
                            <div className="cm-kpi-icon">
                                <MapIcon size={18} />
                            </div>
                        </div>
                        <div className="cm-kpi-card">
                            <div>
                                <div className="cm-kpi-label">Secciones Activas</div>
                                <div className="cm-kpi-value">{kpis.sectionCount}</div>
                            </div>
                            <div className="cm-kpi-icon">
                                <Building2 size={18} />
                            </div>
                        </div>
                        <div className="cm-kpi-card">
                            <div>
                                <div className="cm-kpi-label">Subsecciones</div>
                                <div className="cm-kpi-value">{kpis.subsectionCount}</div>
                            </div>
                            <div className="cm-kpi-icon">
                                <Layers size={18} />
                            </div>
                        </div>
                        <div
                            className="cm-kpi-card clickable"
                            onClick={() => setActiveTab('routes')}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => e.key === 'Enter' && setActiveTab('routes')}
                        >
                            <div>
                                <div className="cm-kpi-label">Ruta Almacenamiento</div>
                                <div className={`cm-kpi-badge ${storageConfigured ? '' : 'pending'}`}>
                                    {storageConfigured ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                                    {storageConfigured ? 'Activa' : 'Sin configurar'}
                                </div>
                            </div>
                            <div className="cm-kpi-icon">
                                <HardDrive size={18} />
                            </div>
                        </div>
                    </div>

                    <div className="cm-card">
                        <div className="cm-card-header">
                            <div>
                                <h2 className="cm-card-title">
                                    <FolderTree size={17} style={{ color: '#003893' }} />
                                    Estructura Organizacional
                                </h2>
                                <p className="cm-card-subtitle">
                                    Haga clic en una <strong>Sección</strong> o <strong>Subsección</strong> para gestionar sus series, subseries y tipologías.
                                </p>
                            </div>
                            <div className="cm-org-controls">
                                <div className="cm-legend" aria-label="Leyenda de niveles jerárquicos">
                                    <span className="cm-legend-item">
                                        <span className="cm-legend-swatch regional" /> Regional
                                    </span>
                                    <span className="cm-legend-item">
                                        <span className="cm-legend-swatch center" /> Dirección Regional / Centros de Formación
                                    </span>
                                    <span className="cm-legend-item">
                                        <span className="cm-legend-swatch section" /> Secciones
                                    </span>
                                    <span className="cm-legend-item">
                                        <span className="cm-legend-swatch subsection" /> Subsecciones
                                    </span>
                                </div>
                                <div className="cm-segmented" role="group" aria-label="Modo de visualización">
                                    <button
                                        type="button"
                                        className={`cm-segmented-btn ${orgView === 'organogram' ? 'active' : ''}`}
                                        onClick={() => setOrgView('organogram')}
                                    >
                                        <Network size={13} /> Organigrama
                                    </button>
                                    <button
                                        type="button"
                                        className={`cm-segmented-btn ${orgView === 'list' ? 'active' : ''}`}
                                        onClick={() => setOrgView('list')}
                                    >
                                        <ListTree size={13} /> Árbol Lateral
                                    </button>
                                </div>
                            </div>
                        </div>

                        {loading ? (
                            <div className="cm-empty">Cargando estructura organizacional...</div>
                        ) : Object.keys(organogramData).length === 0 ? (
                            <div className="cm-empty">
                                <p style={{ margin: '0 0 12px' }}>No hay dependencias registradas todavía.</p>
                                <button type="button" className="cm-btn-primary" onClick={() => setActiveTab('create')}>
                                    <Plus size={14} /> Crear primera dependencia
                                </button>
                            </div>
                        ) : orgView === 'organogram' ? (
                            <div className="cm-org-scroll">
                                <div className="cm-org-canvas">
                                    {Object.values(organogramData).map((regional) => (
                                        <ul key={regional.code} className="cm-tree-ul cm-tree-root-ul">
                                            {renderTreeNode(regional)}
                                        </ul>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="cm-card-body">
                                <div className="cm-list-tree">
                                    {flatTreeRows.map((node) => {
                                        const meta = getLevelMeta(node);
                                        const isClickable = Boolean(node.id && (node.type === 'section' || node.type === 'subsection'));
                                        const isSelected = Boolean(selectedNode && node.id && selectedNode.id === node.id);
                                        return (
                                            <div
                                                key={`list-${node.type}-${node.code}-${node.id || 'grp'}`}
                                                className={`cm-list-node level-${node.type} ${isClickable ? 'is-clickable' : ''} ${isSelected ? 'is-selected' : ''}`}
                                                style={node.depth > 3 ? { marginLeft: `${22 * node.depth}px` } : undefined}
                                                onClick={() => isClickable && handleNodeClick(node)}
                                            >
                                                <div className="cm-list-meta">
                                                    <span className={`cm-level-pill ${meta.pillClass}`}>{meta.label}</span>
                                                    <strong style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{node.code}</strong>
                                                    <span style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {node.name}
                                                    </span>
                                                </div>
                                                {isClickable && (
                                                    <div className="cm-list-actions">
                                                        <span className="cm-node-link">
                                                            Gestionar TRD <ArrowRight size={12} />
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="cm-node-delete"
                                                            title="Eliminar dependencia"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleDeleteNode(node);
                                                            }}
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* ── PANEL INTEGRADO DE GESTIÓN DE TRD ──────────────── */}
                    {selectedNode && (
                        <div ref={trdPanelRef} className="cm-trd-panel" id="trd-panel">
                            <div className="cm-trd-header">
                                <div style={{ minWidth: 0 }}>
                                    <h3 className="cm-trd-title">
                                        Gestión de TRD · {selectedNode.code} {selectedNode.name}
                                    </h3>
                                    <div className="cm-trd-pills">
                                        <span className="cm-stat-pill">{trdStats.seriesCount} Series</span>
                                        <span className="cm-stat-pill">{trdStats.subseriesCount} Subseries</span>
                                        <span className="cm-stat-pill">{trdStats.typologyCount} Tipologías</span>
                                        {editStoragePath && (
                                            <span className="cm-stat-pill subtle" title={editStoragePath}>
                                                <HardDrive size={11} /> {editStoragePath}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <div className="cm-trd-toolbar">
                                    <div className="cm-search-wrap">
                                        <Search size={14} className="cm-search-icon" />
                                        <input
                                            type="text"
                                            className="cm-search-input"
                                            placeholder="Buscar serie, subserie o tipología..."
                                            value={trdSearch}
                                            onChange={(e) => setTrdSearch(e.target.value)}
                                        />
                                    </div>
                                    <button type="button" className="cm-btn-primary" onClick={openCreateSeriesModal}>
                                        <Plus size={14} /> Nueva Serie
                                    </button>
                                    <button type="button" className="cm-btn-secondary" onClick={jumpToImportForNode}>
                                        <Upload size={14} /> Importar Excel
                                    </button>
                                    <button
                                        type="button"
                                        className="cm-btn-icon-close"
                                        title="Cerrar panel de TRD"
                                        onClick={() => setSelectedNode(null)}
                                    >
                                        <X size={16} />
                                    </button>
                                </div>
                            </div>

                            {loadingTrd ? (
                                <div className="cm-empty">Cargando tabla de retención documental...</div>
                            ) : filteredTrdData.length === 0 ? (
                                <div className="cm-empty">
                                    {trdSearch.trim()
                                        ? `No se encontraron resultados para "${trdSearch}".`
                                        : 'No hay series registradas para esta dependencia. Cree una nueva serie o importe un archivo Excel.'}
                                </div>
                            ) : (
                                <div className="table-scroll-frame" style={{ border: 'none', borderRadius: 0 }}>
                                    <table className="cm-trd-table">
                                        <thead>
                                            <tr>
                                                <th style={{ width: 170 }}>Código</th>
                                                <th style={{ width: 260 }}>Nombre de Serie / Subserie</th>
                                                <th>Fase / Tipologías Documentales</th>
                                                <th style={{ width: 190, textAlign: 'right' }}>Acciones</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredTrdData.map((series) => {
                                                const hasSubseries = Array.isArray(series.subseries) && series.subseries.length > 0;
                                                const isCollapsed = Boolean(collapsedSeries[series.id]);
                                                return (
                                                    <React.Fragment key={`s-${series.id}`}>
                                                        <tr className="cm-trd-row-series">
                                                            <td>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                                                    {hasSubseries && (
                                                                        <button
                                                                            type="button"
                                                                            className="cm-tiny-icon-btn"
                                                                            title={isCollapsed ? 'Expandir subseries' : 'Colapsar subseries'}
                                                                            onClick={() => toggleSeriesCollapse(series.id)}
                                                                        >
                                                                            {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                                                                        </button>
                                                                    )}
                                                                    <span className="cm-code-badge">{series.code}</span>
                                                                </div>
                                                            </td>
                                                            <td>
                                                                <strong style={{ color: '#0C2146' }}>{series.name}</strong>
                                                                {hasSubseries && (
                                                                    <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                                                                        {series.subseries.length} subserie(s)
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td>
                                                                {Array.isArray(series.typologies) && series.typologies.length > 0 ? (
                                                                    renderTypologyList(series.typologies)
                                                                ) : !hasSubseries ? (
                                                                    <span style={{ fontSize: 11.5, color: '#64748B', fontStyle: 'italic' }}>
                                                                        Sin tipologías registradas
                                                                    </span>
                                                                ) : (
                                                                    <span style={{ fontSize: 11.5, color: '#64748B' }}>
                                                                        Gestionada por subseries
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td style={{ textAlign: 'right' }}>
                                                                <div className="cm-row-actions" style={{ justifyContent: 'flex-end' }}>
                                                                    {!hasSubseries && (
                                                                        <button
                                                                            type="button"
                                                                            className="cm-mini-btn"
                                                                            title="Agregar tipología"
                                                                            onClick={() => openCreateTypologyModal(series.id, null, series.code)}
                                                                        >
                                                                            <Plus size={12} /> Tipología
                                                                        </button>
                                                                    )}
                                                                    <button
                                                                        type="button"
                                                                        className="cm-mini-btn"
                                                                        title="Agregar subserie"
                                                                        onClick={() => openCreateSubseriesModal(series)}
                                                                    >
                                                                        <Plus size={12} /> Subserie
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="cm-mini-btn icon-only"
                                                                        title="Editar serie"
                                                                        onClick={() => openEditSeriesModal(series)}
                                                                    >
                                                                        <Pencil size={12} />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="cm-mini-btn icon-only danger"
                                                                        title="Eliminar serie"
                                                                        onClick={() => handleDeleteSeries(series)}
                                                                    >
                                                                        <Trash2 size={12} />
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>

                                                        {hasSubseries &&
                                                            !isCollapsed &&
                                                            series.subseries.map((sub) => (
                                                                <tr key={`sub-${sub.id}`} className="cm-trd-row-subseries">
                                                                    <td>
                                                                        <span className="cm-code-badge sub">↳ {sub.code}</span>
                                                                    </td>
                                                                    <td style={{ color: '#334155', fontWeight: 600 }}>{sub.name}</td>
                                                                    <td>
                                                                        {Array.isArray(sub.typologies) && sub.typologies.length > 0 ? (
                                                                            renderTypologyList(sub.typologies)
                                                                        ) : (
                                                                            <span style={{ fontSize: 11.5, color: '#94A3B8', fontStyle: 'italic' }}>
                                                                                Sin tipologías
                                                                            </span>
                                                                        )}
                                                                    </td>
                                                                    <td style={{ textAlign: 'right' }}>
                                                                        <div className="cm-row-actions" style={{ justifyContent: 'flex-end' }}>
                                                                            <button
                                                                                type="button"
                                                                                className="cm-mini-btn"
                                                                                title="Agregar tipología"
                                                                                onClick={() => openCreateTypologyModal(series.id, sub.id, sub.code)}
                                                                            >
                                                                                <Plus size={12} /> Tipología
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="cm-mini-btn icon-only"
                                                                                title="Editar subserie"
                                                                                onClick={() => openEditSubseriesModal(sub)}
                                                                            >
                                                                                <Pencil size={12} />
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="cm-mini-btn icon-only danger"
                                                                                title="Eliminar subserie"
                                                                                onClick={() => handleDeleteSubseries(sub)}
                                                                            >
                                                                                <Trash2 size={12} />
                                                                            </button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                    </React.Fragment>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {/* ── TAB 2: CREAR DEPENDENCIA ────────────────────────────────── */}
            {activeTab === 'create' && (
                <div className="cm-card">
                    <div className="cm-card-header">
                        <div>
                            <h2 className="cm-card-title">
                                <Building2 size={17} style={{ color: '#003893' }} />
                                Registrar Nueva Dependencia
                            </h2>
                            <p className="cm-card-subtitle">
                                Seleccione una Regional y Dirección Regional / Centro de Formación existentes con un clic o registre unos nuevos para agregar secciones y subsecciones.
                            </p>
                        </div>
                    </div>
                    <div className="cm-card-body">
                        <form onSubmit={handleCreate}>
                            <div className="cm-form-grid">
                                {/* REGIONAL */}
                                <div className="cm-form-section navy">
                                    <h3 className="cm-form-section-title">
                                        <MapIcon size={16} style={{ color: '#0C2146' }} /> 1. Regional
                                    </h3>
                                    {existingRegionals.length > 0 && (
                                        <div className="cm-quick-chips">
                                            <span className="cm-chip-label">Usar existente:</span>
                                            {existingRegionals.map((r) => (
                                                <button
                                                    key={r.code}
                                                    type="button"
                                                    className={`cm-chip ${form.regional_code === r.code ? 'active' : ''}`}
                                                    onClick={() => setForm((prev) => ({
                                                        ...prev,
                                                        regional_code: r.code,
                                                        regional_name: r.name
                                                    }))}
                                                >
                                                    {r.code} · {r.name}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    <div className="cm-field-row">
                                        <div className="cm-field">
                                            <label className="cm-label">Código Regional</label>
                                            <input
                                                type="text"
                                                className="cm-input"
                                                value={form.regional_code}
                                                onChange={(e) => setForm({ ...form, regional_code: e.target.value })}
                                                placeholder="68"
                                                required
                                            />
                                        </div>
                                        <div className="cm-field">
                                            <label className="cm-label">Nombre Regional</label>
                                            <input
                                                type="text"
                                                className="cm-input"
                                                value={form.regional_name}
                                                onChange={(e) => setForm({ ...form, regional_name: e.target.value })}
                                                placeholder="REGIONAL SANTANDER"
                                                required
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* CENTRO */}
                                <div className="cm-form-section royal">
                                    <h3 className="cm-form-section-title">
                                        <Building2 size={16} style={{ color: '#003893' }} /> 2. Dirección Regional / Centro de Formación
                                    </h3>
                                    {existingCenters.length > 0 && (
                                        <div className="cm-quick-chips">
                                            <span className="cm-chip-label">Usar existente:</span>
                                            {existingCenters.map((c) => (
                                                <button
                                                    key={c.code}
                                                    type="button"
                                                    className={`cm-chip ${form.center_code === c.code ? 'active' : ''}`}
                                                    onClick={() => setForm((prev) => ({
                                                        ...prev,
                                                        regional_code: c.regional_code || prev.regional_code,
                                                        regional_name: c.regional_name || prev.regional_name,
                                                        center_code: c.code,
                                                        center_name: c.name
                                                    }))}
                                                >
                                                    {c.code} · {c.name}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    <div className="cm-field-row">
                                        <div className="cm-field">
                                            <label className="cm-label">Código Dirección Regional / Centro de Formación</label>
                                            <input
                                                type="text"
                                                className="cm-input"
                                                value={form.center_code}
                                                onChange={(e) => setForm({ ...form, center_code: e.target.value })}
                                                placeholder="9224"
                                                required
                                            />
                                        </div>
                                        <div className="cm-field">
                                            <label className="cm-label">Nombre Dirección Regional / Centro de Formación</label>
                                            <input
                                                type="text"
                                                className="cm-input"
                                                value={form.center_name}
                                                onChange={(e) => setForm({ ...form, center_name: e.target.value })}
                                                placeholder="CENTRO INDUSTRIAL DE MANTENIMIENTO INTEGRAL"
                                                required
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* DEPENDENCIA */}
                                <div className="cm-form-section blue">
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                                        <h3 className="cm-form-section-title">
                                            <Layers size={16} style={{ color: '#1D4ED8' }} /> 3. Sección y Subsección
                                        </h3>
                                        <div className="cm-segmented" role="group" aria-label="Tipo de dependencia">
                                            <button
                                                type="button"
                                                className={`cm-segmented-btn ${!form.isComplex ? 'active' : ''}`}
                                                onClick={() => setForm({ ...form, isComplex: false })}
                                            >
                                                Simple (Solo Sección)
                                            </button>
                                            <button
                                                type="button"
                                                className={`cm-segmented-btn ${form.isComplex ? 'active' : ''}`}
                                                onClick={() => setForm({ ...form, isComplex: true })}
                                            >
                                                Compleja (Sección + Subsección)
                                            </button>
                                        </div>
                                    </div>

                                    <div className="cm-field-row">
                                        <div className="cm-field">
                                            <label className="cm-label">Código Sección</label>
                                            <input
                                                type="text"
                                                className="cm-input"
                                                value={form.section_code}
                                                onChange={(e) => setForm({ ...form, section_code: e.target.value })}
                                                placeholder="9224"
                                                required
                                            />
                                        </div>
                                        <div className="cm-field">
                                            <label className="cm-label">Nombre Sección</label>
                                            <input
                                                type="text"
                                                className="cm-input"
                                                value={form.section_name}
                                                onChange={(e) => setForm({ ...form, section_name: e.target.value })}
                                                placeholder="SUBDIRECCIÓN DE CENTRO DE FORMACIÓN PROFESIONAL"
                                                required
                                            />
                                        </div>
                                    </div>

                                    {form.isComplex && (
                                        <div className="cm-subsection-box">
                                            <div style={{ fontSize: 12, fontWeight: 700, color: '#003893' }}>
                                                Datos de la Subsección
                                            </div>
                                            <div className="cm-field-row">
                                                <div className="cm-field">
                                                    <label className="cm-label">Código Subsección</label>
                                                    <input
                                                        type="text"
                                                        className="cm-input"
                                                        value={form.subsection_code}
                                                        onChange={(e) => setForm({ ...form, subsection_code: e.target.value })}
                                                        placeholder="9224.4"
                                                        required
                                                    />
                                                </div>
                                                <div className="cm-field">
                                                    <label className="cm-label">Nombre Subsección</label>
                                                    <input
                                                        type="text"
                                                        className="cm-input"
                                                        value={form.subsection_name}
                                                        onChange={(e) => setForm({ ...form, subsection_name: e.target.value })}
                                                        placeholder="GRUPO DE FORMACIÓN PROFESIONAL INTEGRAL"
                                                        required
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    <div className="cm-form-footer">
                                        <button type="button" className="cm-btn-secondary" onClick={handleClearAll}>
                                            <RotateCcw size={14} /> Limpiar
                                        </button>
                                        <button type="submit" className="cm-btn-primary" disabled={creatingDep}>
                                            <Plus size={15} /> {creatingDep ? 'Creando...' : 'Crear Dependencia'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ── TAB 3: CARGA MASIVA EXCEL ───────────────────────────────── */}
            {activeTab === 'import' && (
                <div className="cm-card">
                    <div className="cm-card-header">
                        <div>
                            <h2 className="cm-card-title">
                                <FileSpreadsheet size={17} style={{ color: '#003893' }} />
                                Carga Masiva de TRD desde Excel
                            </h2>
                            <p className="cm-card-subtitle">
                                Descargue la plantilla oficial, elija la dependencia destino y cargue el archivo para crear o actualizar en bloque.
                            </p>
                        </div>
                    </div>
                    <div className="cm-card-body">
                        <div className="cm-import-steps">
                            {/* Paso 1 */}
                            <div className="cm-step-card">
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <span className="cm-step-num">1</span>
                                    <div>
                                        <strong style={{ fontSize: 13.5, color: '#0C2146' }}>Descargar Plantilla Oficial</strong>
                                        <div style={{ fontSize: 12, color: '#64748B' }}>
                                            Incluye las columnas requeridas para series, subseries y tipologías.
                                        </div>
                                    </div>
                                </div>
                                <div style={{ marginTop: 'auto', paddingTop: 6 }}>
                                    <button
                                        type="button"
                                        className="cm-btn-secondary"
                                        onClick={() => window.open(`${API_URL}/trd/template`, '_blank')}
                                    >
                                        <Download size={15} /> Descargar Plantilla Excel (.xlsx)
                                    </button>
                                </div>
                            </div>

                            {/* Paso 2 */}
                            <div className="cm-step-card">
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <span className="cm-step-num">2</span>
                                    <div>
                                        <strong style={{ fontSize: 13.5, color: '#0C2146' }}>Dependencia Destino</strong>
                                        <div style={{ fontSize: 12, color: '#64748B' }}>
                                            Seleccione la sección o subsección donde se cargará la TRD.
                                        </div>
                                    </div>
                                </div>
                                <select
                                    className="cm-select"
                                    value={importDepId}
                                    onChange={(e) => setImportDepId(e.target.value)}
                                >
                                    <option value="">-- Seleccione una dependencia --</option>
                                    {structure.map((item) => (
                                        <option key={item.id} value={item.id}>
                                            {item.section_code} - {item.section_name}
                                            {item.subsection_code ? ` > ${item.subsection_code} - ${item.subsection_name}` : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Paso 3 */}
                            <div className="cm-step-card full">
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <span className="cm-step-num">3</span>
                                    <div>
                                        <strong style={{ fontSize: 13.5, color: '#0C2146' }}>Modo de Importación y Archivo Excel</strong>
                                        <div style={{ fontSize: 12, color: '#64748B' }}>
                                            Elija si desea agregar registros sin borrar los actuales o reemplazar completamente la TRD de esa dependencia.
                                        </div>
                                    </div>
                                </div>

                                <div className="cm-mode-grid">
                                    <button
                                        type="button"
                                        className={`cm-mode-card ${importMode === 'add' ? 'active' : ''}`}
                                        onClick={() => setImportMode('add')}
                                    >
                                        <div className="cm-mode-title">
                                            <Database size={14} /> Agregar sin borrar (Recomendado)
                                        </div>
                                        <div className="cm-mode-desc">
                                            Incorpora nuevas series, subseries y tipologías conservando todo lo existente en la dependencia.
                                        </div>
                                    </button>
                                    <button
                                        type="button"
                                        className={`cm-mode-card danger-mode ${importMode === 'replace' ? 'active' : ''}`}
                                        onClick={() => setImportMode('replace')}
                                    >
                                        <div className="cm-mode-title">
                                            <AlertTriangle size={14} /> Reemplazar TRD actual
                                        </div>
                                        <div className="cm-mode-desc">
                                            Elimina toda la TRD actual de la dependencia seleccionada y la reemplaza íntegramente con el archivo Excel.
                                        </div>
                                    </button>
                                </div>

                                <div
                                    className={`cm-dropzone ${isDragging ? 'dragging' : ''}`}
                                    onClick={() => fileInputRef.current?.click()}
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setIsDragging(true);
                                    }}
                                    onDragLeave={() => setIsDragging(false)}
                                    onDrop={(e) => {
                                        e.preventDefault();
                                        setIsDragging(false);
                                        const file = e.dataTransfer.files?.[0];
                                        if (file) handleSelectImportFile(file);
                                    }}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            fileInputRef.current?.click();
                                        }
                                    }}
                                >
                                    <div className="cm-dropzone-icon">
                                        <Upload size={22} />
                                    </div>
                                    <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0C2146' }}>
                                        Arrastre su archivo Excel aquí o haga clic para seleccionarlo
                                    </div>
                                    <div style={{ fontSize: 12, color: '#64748B' }}>
                                        Formatos admitidos: .xlsx, .xls
                                    </div>

                                    {importFile && (
                                        <div className="cm-selected-file" onClick={(e) => e.stopPropagation()}>
                                            <FileSpreadsheet size={15} style={{ color: '#003893' }} />
                                            <span>{importFile.name}</span>
                                            <span style={{ color: '#64748B', fontWeight: 500 }}>
                                                ({formatFileSize(importFile.size)})
                                            </span>
                                            <button
                                                type="button"
                                                className="cm-tiny-icon-btn danger"
                                                title="Quitar archivo"
                                                onClick={() => {
                                                    setImportFile(null);
                                                    if (fileInputRef.current) fileInputRef.current.value = '';
                                                }}
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    )}

                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".xlsx,.xls"
                                        style={{ display: 'none' }}
                                        onChange={(e) => handleSelectImportFile(e.target.files?.[0])}
                                    />
                                </div>

                                <div className="cm-form-footer">
                                    <button
                                        type="button"
                                        className={importMode === 'replace' ? 'cm-btn-warning' : 'cm-btn-primary'}
                                        disabled={uploadingExcel || !importDepId || !importFile}
                                        onClick={handleProcessImport}
                                    >
                                        <Upload size={15} />
                                        {uploadingExcel
                                            ? 'Procesando archivo...'
                                            : importMode === 'replace'
                                                ? 'Reemplazar TRD desde Excel'
                                                : 'Procesar Carga Excel'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ── TAB 4: RUTAS DE ALMACENAMIENTO ──────────────────────────── */}
            {activeTab === 'routes' && (
                <div className="cm-card">
                    <div className="cm-card-header">
                        <div>
                            <h2 className="cm-card-title">
                                <HardDrive size={17} style={{ color: '#003893' }} />
                                Rutas Globales de Almacenamiento
                            </h2>
                            <p className="cm-card-subtitle">
                                Defina la ubicación base donde el sistema organiza carpetas y expedientes. Solo requiere configurarse una vez.
                            </p>
                        </div>
                    </div>
                    <div className="cm-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <div className="cm-route-card">
                            <label className="cm-label" htmlFor="storage-path-input">
                                Ruta Base (OneDrive / Servidor)
                            </label>
                            <input
                                id="storage-path-input"
                                type="text"
                                className="cm-input"
                                value={editStoragePath}
                                onChange={(e) => setEditStoragePath(e.target.value)}
                                placeholder="C:\Users\Usuario\OneDrive - SENA\Gestión Documental"
                            />
                            {editStoragePath && (
                                <span className="cm-route-status">
                                    <CheckCircle2 size={13} /> Configurada: {editStoragePath}
                                </span>
                            )}
                        </div>

                        <div className="cm-route-card">
                            <label className="cm-label" htmlFor="backup-path-input">
                                Ruta de Copia de Seguridad (Backup en tiempo real)
                            </label>
                            <input
                                id="backup-path-input"
                                type="text"
                                className="cm-input"
                                value={editBackupPath}
                                onChange={(e) => setEditBackupPath(e.target.value)}
                                placeholder="D:\Backup_SENA\Gestion_Documental"
                            />
                            {editBackupPath && (
                                <span className="cm-route-status">
                                    <CheckCircle2 size={13} /> Backup configurado: {editBackupPath}
                                </span>
                            )}
                        </div>

                        <div className="cm-form-footer">
                            <button
                                type="button"
                                className="cm-btn-primary"
                                onClick={handleUpdatePath}
                                disabled={savingPaths}
                            >
                                <Save size={15} /> {savingPaths ? 'Guardando...' : 'Guardar Rutas'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL INSTITUCIONAL (SERIES / SUBSERIES / TIPOLOGÍAS) ───── */}
            {trdModal && (
                <div
                    className="cm-modal-overlay"
                    onClick={() => !modalBusy && setTrdModal(null)}
                    role="dialog"
                    aria-modal="true"
                >
                    <div className="cm-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="cm-modal-header">
                            <h3>{trdModal.title}</h3>
                            <button
                                type="button"
                                className="cm-modal-close"
                                onClick={() => !modalBusy && setTrdModal(null)}
                                aria-label="Cerrar modal"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <form onSubmit={handleModalSubmit}>
                            <div className="cm-modal-body">
                                {['create_series', 'edit_series', 'create_subseries', 'edit_subseries'].includes(trdModal.mode) && (
                                    <div className="cm-field">
                                        <label className="cm-label">Código</label>
                                        {trdModal.prefix ? (
                                            <div className="cm-prefix-group">
                                                <span className="cm-prefix-tag">{trdModal.prefix}</span>
                                                <input
                                                    type="text"
                                                    className="cm-prefix-input"
                                                    value={trdModal.code}
                                                    onChange={(e) => setTrdModal({ ...trdModal, code: e.target.value })}
                                                    placeholder={trdModal.mode === 'create_series' ? 'Ej: 51' : 'Ej: 1'}
                                                    autoFocus
                                                    required
                                                />
                                            </div>
                                        ) : (
                                            <input
                                                type="text"
                                                className="cm-input"
                                                value={trdModal.code}
                                                onChange={(e) => setTrdModal({ ...trdModal, code: e.target.value })}
                                                autoFocus
                                                required
                                            />
                                        )}
                                    </div>
                                )}

                                <div className="cm-field">
                                    <label className="cm-label">
                                        {trdModal.mode.includes('typology') ? 'Nombre de la Tipología' : 'Nombre'}
                                    </label>
                                    <input
                                        type="text"
                                        className="cm-input"
                                        value={trdModal.name}
                                        onChange={(e) => setTrdModal({ ...trdModal, name: e.target.value })}
                                        placeholder={
                                            trdModal.mode.includes('typology')
                                                ? 'Ej: REGISTRO DE MATRÍCULA'
                                                : trdModal.mode.includes('subseries')
                                                    ? 'Ej: FORMACIÓN TITULADA'
                                                    : 'Ej: HISTORIAS ACADÉMICAS'
                                        }
                                        autoFocus={trdModal.mode.includes('typology')}
                                        required
                                    />
                                </div>

                                {trdModal.mode.includes('typology') && (
                                    <div className="cm-field">
                                        <label className="cm-label">Etapa o Fase (Opcional)</label>
                                        <select
                                            className="cm-select"
                                            value={trdModal.stage || ''}
                                            onChange={(e) => setTrdModal({ ...trdModal, stage: e.target.value })}
                                        >
                                            {STAGE_OPTIONS.map((opt) => (
                                                <option key={opt.value || 'none'} value={opt.value}>
                                                    {opt.label}
                                                </option>
                                            ))}
                                            {trdModal.stage && !STAGE_OPTIONS.some((o) => o.value === trdModal.stage) && (
                                                <option value={trdModal.stage}>{trdModal.stage}</option>
                                            )}
                                        </select>
                                    </div>
                                )}
                            </div>
                            <div className="cm-modal-footer">
                                <button
                                    type="button"
                                    className="cm-btn-secondary"
                                    disabled={modalBusy}
                                    onClick={() => setTrdModal(null)}
                                >
                                    Cancelar
                                </button>
                                <button type="submit" className="cm-btn-primary" disabled={modalBusy}>
                                    <Save size={14} /> {modalBusy ? 'Guardando...' : 'Guardar'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

export default CreationModule;
