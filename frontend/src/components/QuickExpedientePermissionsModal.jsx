import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
    X, Search, Users, FolderCheck, Layers, ClipboardPaste,
    Check, Trash2, Zap, RefreshCw, ShieldCheck, CheckCircle2
} from 'lucide-react';

export default function QuickExpedientePermissionsModal({ isOpen = true, onClose = () => {}, initialUser = null, onSaved = null, embedded = false }) {
    const [loadingCatalog, setLoadingCatalog] = useState(false);
    const [users, setUsers] = useState([]);
    const [trdCatalog, setTrdCatalog] = useState([]);
    const [fichas, setFichas] = useState([]);

    // Selección de usuarios (1 o varios)
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [userSearch, setUserSearch] = useState('');
    const [supervisorFilter, setSupervisorFilter] = useState('all');

    // Pestañas del selector central: 'trd' | 'fichas' | 'buscar' | 'excel'
    const [modeTab, setModeTab] = useState('trd');

    // Estado Modo 1: Series / Subseries TRD
    const [trdSearch, setTrdSearch] = useState('');
    const [onlyTrdWithExps, setOnlyTrdWithExps] = useState(true);
    const [selectedTrdKeys, setSelectedTrdKeys] = useState(new Set()); // `${type}:${id}`
    const [assignOpenSubseriesExps, setAssignOpenSubseriesExps] = useState(true);

    // Estado Modo 2: Fichas / Grupos
    const [fichaSearch, setFichaSearch] = useState('');
    const [selectedFichas, setSelectedFichas] = useState(new Set());

    // Estado Modo 3: Búsqueda de expedientes creados
    const [expQuery, setExpQuery] = useState('');
    const [expSubserieFilter, setExpSubserieFilter] = useState('todas');
    const [expAssignFilter, setExpAssignFilter] = useState('todos');
    const [expResults, setExpResults] = useState([]);
    const [searchingExps, setSearchingExps] = useState(false);
    const [selectedExpMap, setSelectedExpMap] = useState(new Map()); // id -> expObj

    // Estado Modo 4: Pegado rápido desde Excel
    const [pasteText, setPasteText] = useState('');
    const [pasteMatchResult, setPasteMatchResult] = useState(null);
    const [matchingPaste, setMatchingPaste] = useState(false);

    // Opciones de aplicación
    const [replacePrevious, setReplacePrevious] = useState(false);
    const [observaciones, setObservaciones] = useState('');
    const [applying, setApplying] = useState(false);
    const [bannerMsg, setBannerMsg] = useState(null);

    // Panel derecho: Accesos actuales del usuario enfocado
    const [focusedUserDetail, setFocusedUserDetail] = useState(null);
    const [loadingUserDetail, setLoadingUserDetail] = useState(false);

    const focusedUserId = selectedUserIds.length > 0 ? selectedUserIds[0] : null;

    const loadCatalog = async () => {
        setLoadingCatalog(true);
        try {
            const res = await axios.get('/api/seguimiento/permisos-agiles/catalogo');
            setUsers(res.data?.users || []);
            setTrdCatalog(res.data?.trd_catalog || []);
            setFichas(res.data?.fichas || []);
        } catch (err) {
            console.error('Error cargando catálogo ágil:', err);
        } finally {
            setLoadingCatalog(false);
        }
    };

    const loadFocusedUserDetail = async (uid) => {
        if (!uid) {
            setFocusedUserDetail(null);
            return;
        }
        setLoadingUserDetail(true);
        try {
            const res = await axios.get(`/api/seguimiento/permisos-agiles/usuario/${uid}`);
            setFocusedUserDetail(res.data || null);
        } catch (err) {
            console.error('Error cargando accesos del usuario:', err);
        } finally {
            setLoadingUserDetail(false);
        }
    };

    const runExpedienteSearch = async (qVal = expQuery, subVal = expSubserieFilter, asgVal = expAssignFilter) => {
        setSearchingExps(true);
        try {
            const res = await axios.get('/api/seguimiento/permisos-agiles/buscar-expedientes', {
                params: { q: qVal, subserie: subVal, assign_filter: asgVal, limit: 150 }
            });
            setExpResults(res.data?.data || []);
        } catch (err) {
            console.error('Error buscando expedientes:', err);
        } finally {
            setSearchingExps(false);
        }
    };

    useEffect(() => {
        if (!isOpen && !embedded) return;
        loadCatalog();
        setBannerMsg(null);
        if (initialUser?.id) {
            setSelectedUserIds([Number(initialUser.id)]);
        }
    }, [isOpen, embedded, initialUser?.id]);

    useEffect(() => {
        if ((isOpen || embedded) && focusedUserId) {
            loadFocusedUserDetail(focusedUserId);
        } else {
            setFocusedUserDetail(null);
        }
    }, [isOpen, embedded, focusedUserId]);

    useEffect(() => {
        if ((isOpen || embedded) && modeTab === 'buscar' && expResults.length === 0) {
            runExpedienteSearch('', expSubserieFilter, expAssignFilter);
        }
    }, [isOpen, embedded, modeTab]);

    const supervisorsList = useMemo(() => {
        const map = new Map();
        for (const u of users) {
            if (u.supervisor_id && u.supervisor_name) {
                map.set(String(u.supervisor_id), u.supervisor_name);
            }
        }
        return Array.from(map.entries())
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [users]);

    const filteredUsers = useMemo(() => {
        const q = userSearch.toLowerCase().trim();
        return users.filter(u => {
            if (supervisorFilter !== 'all') {
                if (supervisorFilter === 'none') {
                    if (u.supervisor_id) return false;
                } else if (String(u.supervisor_id || '') !== supervisorFilter) {
                    return false;
                }
            }
            if (!q) return true;
            return (
                (u.full_name || '').toLowerCase().includes(q) ||
                (u.document_no || '').toLowerCase().includes(q) ||
                (u.contract_number || '').toLowerCase().includes(q) ||
                (u.area || '').toLowerCase().includes(q) ||
                (u.position || '').toLowerCase().includes(q) ||
                (u.supervisor_name || '').toLowerCase().includes(q)
            );
        });
    }, [users, userSearch, supervisorFilter]);

    const filteredTrd = useMemo(() => {
        const q = trdSearch.toLowerCase().trim();
        return trdCatalog.filter(t => {
            if (onlyTrdWithExps && Number(t.total_expedientes || 0) <= 0) return false;
            if (!q) return true;
            return (
                (t.code || '').toLowerCase().includes(q) ||
                (t.name || '').toLowerCase().includes(q) ||
                (t.dependencia || '').toLowerCase().includes(q)
            );
        });
    }, [trdCatalog, trdSearch, onlyTrdWithExps]);

    const filteredFichas = useMemo(() => {
        const q = fichaSearch.toLowerCase().trim();
        if (!q) return fichas;
        return fichas.filter(f =>
            (f.ficha_codigo || '').toLowerCase().includes(q) ||
            (f.programa || '').toLowerCase().includes(q)
        );
    }, [fichas, fichaSearch]);

    const toggleUser = (uid) => {
        const n = Number(uid);
        setSelectedUserIds(prev => prev.includes(n) ? prev.filter(x => x !== n) : [...prev, n]);
    };

    const toggleTrd = (item) => {
        const key = `${item.type}:${item.id}`;
        setSelectedTrdKeys(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const toggleFicha = (code) => {
        setSelectedFichas(prev => {
            const next = new Set(prev);
            if (next.has(code)) next.delete(code);
            else next.add(code);
            return next;
        });
    };

    const toggleExp = (exp) => {
        setSelectedExpMap(prev => {
            const next = new Map(prev);
            if (next.has(exp.id)) next.delete(exp.id);
            else next.set(exp.id, exp);
            return next;
        });
    };

    const selectAllVisibleExps = () => {
        setSelectedExpMap(prev => {
            const next = new Map(prev);
            expResults.forEach(e => next.set(e.id, e));
            return next;
        });
    };

    const handleMatchPasteList = async () => {
        if (!pasteText.trim()) return;
        setMatchingPaste(true);
        try {
            const res = await axios.post('/api/seguimiento/permisos-agiles/cruzar-lista', { raw_text: pasteText });
            const data = res.data || {};
            setPasteMatchResult(data);
            if (Array.isArray(data.matched) && data.matched.length > 0) {
                setSelectedExpMap(prev => {
                    const next = new Map(prev);
                    data.matched.forEach(e => next.set(e.id, e));
                    return next;
                });
            }
        } catch (err) {
            alert('Error cruzando listado: ' + (err.response?.data?.error || err.message));
        } finally {
            setMatchingPaste(false);
        }
    };

    const totalPendingSelections = selectedTrdKeys.size + selectedFichas.size + selectedExpMap.size;

    const handleApplyPermissions = async () => {
        if (selectedUserIds.length === 0) {
            alert('Seleccione primero al menos un usuario en la columna izquierda.');
            return;
        }
        if (totalPendingSelections === 0) {
            alert('Seleccione al menos una Serie/Subserie TRD, una Ficha o uno o varios Expedientes.');
            return;
        }

        const trdItemsPayload = Array.from(selectedTrdKeys).map(k => {
            const [type, idStr] = k.split(':');
            const found = trdCatalog.find(t => t.type === type && String(t.id) === String(idStr));
            return { type, id: Number(idStr), code: found?.code || '' };
        });

        setApplying(true);
        setBannerMsg(null);
        try {
            const res = await axios.post('/api/seguimiento/permisos-agiles/aplicar', {
                user_ids: selectedUserIds,
                trd_items: trdItemsPayload,
                ficha_codes: Array.from(selectedFichas),
                expediente_ids: Array.from(selectedExpMap.keys()),
                assign_open_for_subseries: assignOpenSubseriesExps,
                replace_previous_assignees: replacePrevious,
                observaciones
            });
            setBannerMsg({ type: 'success', text: res.data?.message || '✅ Permisos aplicados correctamente.' });
            setSelectedTrdKeys(new Set());
            setSelectedFichas(new Set());
            setSelectedExpMap(new Map());
            setPasteMatchResult(null);
            await loadCatalog();
            if (focusedUserId) await loadFocusedUserDetail(focusedUserId);
            if (onSaved) onSaved();
        } catch (err) {
            setBannerMsg({ type: 'error', text: err.response?.data?.error || 'Error aplicando permisos.' });
        } finally {
            setApplying(false);
        }
    };

    const handleRevoke = async (payload, confirmLabel) => {
        if (!focusedUserId) return;
        if (!window.confirm(`¿Retirar ${confirmLabel} de este usuario?`)) return;
        try {
            await axios.post('/api/seguimiento/permisos-agiles/revocar', {
                user_id: focusedUserId,
                ...payload
            });
            await loadCatalog();
            await loadFocusedUserDetail(focusedUserId);
            if (onSaved) onSaved();
        } catch (err) {
            alert('Error al retirar acceso: ' + (err.response?.data?.error || err.message));
        }
    };

    if (!embedded && !isOpen) return null;

    const focusedUserObj = users.find(u => Number(u.id) === Number(focusedUserId));
    const colMaxHeightClass = embedded ? 'max-h-[calc(100vh-200px)]' : 'max-h-[72vh]';

    const contentCard = (
            <div
                onClick={embedded ? undefined : (e) => e.stopPropagation()}
                className={
                    embedded
                        ? 'bg-white rounded-2xl shadow-sm border border-slate-200 w-full flex flex-col overflow-hidden'
                        : 'bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[1380px] max-h-[94vh] flex flex-col overflow-hidden'
                }
            >
                {/* HEADER */}
                <div className="bg-gradient-to-r from-[#0C2146] via-[#132D5E] to-[#003893] text-white px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="bg-[#0EA5E9]/20 border border-[#38BDF8]/40 p-2 rounded-xl shadow">
                            <Zap size={20} className="text-[#38BDF8]" />
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-white">
                                Centro Ágil de Permisos y Asignación de Expedientes Creados
                            </h2>
                            <p className="text-xs text-sky-200">
                                Habilite en segundos Series TRD completas, Fichas de formación o Expedientes específicos a uno o varios funcionarios
                            </p>
                        </div>
                    </div>
                    {!embedded && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-white/80 hover:text-white bg-white/10 hover:bg-white/20 p-1.5 rounded-lg transition-colors"
                        >
                            <X size={20} />
                        </button>
                    )}
                </div>
                <div className="brand-accent-bar" />

                {bannerMsg && (
                    <div className={`px-5 py-2.5 text-xs font-bold flex items-center justify-between ${
                        bannerMsg.type === 'success' ? 'bg-blue-50 text-blue-800 border-b border-blue-200' : 'bg-red-50 text-red-800 border-b border-red-200'
                    }`}>
                        <span>{bannerMsg.text}</span>
                        <button type="button" onClick={() => setBannerMsg(null)} className="underline ml-3">Cerrar</button>
                    </div>
                )}

                {/* BODY: 3 COLUMNS */}
                <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 min-h-0">

                    {/* COLUMNA 1: USUARIOS (3 cols) */}
                    <div className={`lg:col-span-3 flex flex-col bg-slate-50/60 min-h-[320px] ${colMaxHeightClass}`}>
                        <div className="p-3 border-b border-slate-200 bg-white space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-extrabold text-slate-800 uppercase flex items-center gap-1.5">
                                    <Users size={15} className="text-[#003893]" />
                                    1. Seleccionar Usuario(s) ({selectedUserIds.length})
                                </span>
                                <div className="flex items-center gap-2">
                                    {filteredUsers.length > 0 && filteredUsers.length <= 50 && (
                                        <button
                                            type="button"
                                            onClick={() => setSelectedUserIds(prev => {
                                                const next = new Set(prev);
                                                filteredUsers.forEach(u => next.add(Number(u.id)));
                                                return Array.from(next);
                                            })}
                                            className="text-[11px] text-blue-700 hover:underline font-bold"
                                        >
                                            + Marcar visibles ({filteredUsers.length})
                                        </button>
                                    )}
                                    {selectedUserIds.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setSelectedUserIds([])}
                                            className="text-[11px] text-red-600 hover:underline font-bold"
                                        >
                                            Limpiar
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className="relative">
                                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={userSearch}
                                    onChange={(e) => setUserSearch(e.target.value)}
                                    placeholder="Buscar por nombre, cédula, contrato o cargo..."
                                    className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                                {userSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setUserSearch('')}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>
                            <select
                                value={supervisorFilter}
                                onChange={(e) => setSupervisorFilter(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-[11px] font-semibold border border-slate-300 rounded-lg bg-slate-50 text-slate-700 focus:ring-2 focus:ring-blue-500 outline-none"
                            >
                                <option value="all">👔 Supervisor: Todos ({users.length})</option>
                                <option value="none">— Sin Supervisor —</option>
                                {supervisorsList.map(s => (
                                    <option key={s.id} value={s.id}>👔 {s.name}</option>
                                ))}
                            </select>
                        </div>

                        <div className="flex-1 overflow-y-auto p-2 space-y-1">
                            {loadingCatalog ? (
                                <p className="text-xs text-slate-400 text-center py-8">Cargando funcionarios...</p>
                            ) : filteredUsers.map(u => {
                                const checked = selectedUserIds.includes(Number(u.id));
                                return (
                                    <div
                                        key={u.id}
                                        onClick={() => toggleUser(u.id)}
                                        className={`flex items-start gap-2.5 p-2 rounded-xl border cursor-pointer transition-all text-xs ${
                                            checked
                                                ? 'bg-blue-50 border-blue-400 shadow-xs'
                                                : 'bg-white border-slate-200 hover:border-slate-300'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={() => toggleUser(u.id)}
                                            className="mt-0.5 accent-[#003893]"
                                        />
                                        <div className="min-w-0 flex-1">
                                            <div className="font-bold text-slate-800 truncate">{u.full_name}</div>
                                            <div className="text-[10px] text-slate-500 truncate">
                                                CC {u.document_no}{u.contract_number ? ` · ${u.contract_number}` : (u.position ? ` · ${u.position}` : '')}
                                            </div>
                                            <div className="flex flex-wrap gap-1 mt-1">
                                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 font-semibold">
                                                    📚 {u.trd_perms_count || 0} series
                                                </span>
                                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-50 text-blue-800 font-semibold">
                                                    📁 {u.assigned_count || 0} exp.
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* COLUMNA 2: SELECTOR DE EXPEDIENTES / SERIES / FICHAS (5 cols) */}
                    <div className={`lg:col-span-5 flex flex-col bg-white min-h-[360px] ${colMaxHeightClass}`}>
                        <div className="p-3 border-b border-slate-200 space-y-2.5">
                            <div className="text-xs font-extrabold text-slate-800 uppercase flex items-center gap-1.5">
                                <FolderCheck size={15} className="text-[#003893]" />
                                2. ¿Qué Expedientes o Series desea habilitarles?
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                {[
                                    { id: 'trd', label: `📚 Por Serie TRD (${selectedTrdKeys.size})` },
                                    { id: 'fichas', label: `🎓 Por Ficha (${selectedFichas.size})` },
                                    { id: 'buscar', label: `🔍 Expedientes (${selectedExpMap.size})` },
                                    { id: 'excel', label: '📋 Pegar Lista' }
                                ].map(t => (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => setModeTab(t.id)}
                                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                                            modeTab === t.id
                                                ? 'bg-[#0C2146] text-white border-[#0C2146] shadow-xs'
                                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        {t.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* TAB A: POR SERIE / SUBSERIE TRD */}
                        {modeTab === 'trd' && (
                            <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2">
                                <input
                                    type="text"
                                    value={trdSearch}
                                    onChange={(e) => setTrdSearch(e.target.value)}
                                    placeholder="Filtrar serie o subserie (ej. Informes de Gestión, Bienestar, Contratos, 53.07)..."
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                                <div className="flex flex-col gap-1.5">
                                    <label className="flex items-center gap-2 text-[11px] text-slate-700 bg-sky-50/80 border border-sky-200 rounded-lg px-2.5 py-1.5 font-semibold cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={onlyTrdWithExps}
                                            onChange={(e) => setOnlyTrdWithExps(e.target.checked)}
                                            className="accent-[#0C2146]"
                                        />
                                        Mostrar solo series con expedientes creados (evita elegir duplicados vacíos)
                                    </label>
                                    <label className="flex items-center gap-2 text-[11px] text-slate-700 bg-blue-50/70 border border-blue-200 rounded-lg px-2.5 py-1.5 font-semibold cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={assignOpenSubseriesExps}
                                            onChange={(e) => setAssignOpenSubseriesExps(e.target.checked)}
                                            className="accent-[#003893]"
                                        />
                                        Vincular automáticamente los expedientes maestros abiertos de la subserie (ej. Informes de Gestión, Planes 2026)
                                    </label>
                                </div>
                                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                                    {filteredTrd.map(item => {
                                        const key = `${item.type}:${item.id}`;
                                        const isSel = selectedTrdKeys.has(key);
                                        const hasDocs = Number(item.expedientes_con_docs || 0) > 0;
                                        return (
                                            <div
                                                key={key}
                                                onClick={() => toggleTrd(item)}
                                                className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-all ${
                                                    isSel ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-200' : 'bg-white border-slate-200 hover:bg-slate-50'
                                                }`}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                                                        <span className="text-[#0C2146]">[{item.code}]</span>
                                                        <span>{item.name}</span>
                                                        {hasDocs ? (
                                                            <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-extrabold">
                                                                ✓ {item.expedientes_con_docs} con docs
                                                            </span>
                                                        ) : (
                                                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-400 text-[10px] font-semibold">
                                                                {Number(item.total_expedientes || 0) > 0 ? 'Sin docs' : 'Sin expedientes'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500 mt-0.5">
                                                        {item.dependencia} · <strong>{item.total_expedientes}</strong> expediente(s) creados
                                                    </div>
                                                </div>
                                                <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                                                    isSel ? 'bg-[#003893] text-white' : 'bg-slate-100 text-slate-700'
                                                }`}>
                                                    {isSel ? '✓ Seleccionada' : '+ Habilitar'}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* TAB B: POR FICHA / GRUPO */}
                        {modeTab === 'fichas' && (
                            <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2.5">
                                <input
                                    type="text"
                                    value={fichaSearch}
                                    onChange={(e) => setFichaSearch(e.target.value)}
                                    placeholder="Buscar número de Ficha o Programa de formación (ej. 3186277, Software, Soldadura)..."
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                                    {filteredFichas.map(f => {
                                        const isSel = selectedFichas.has(f.ficha_codigo);
                                        return (
                                            <div
                                                key={f.ficha_codigo}
                                                onClick={() => toggleFicha(f.ficha_codigo)}
                                                className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-all ${
                                                    isSel ? 'bg-blue-50 border-blue-500' : 'bg-white border-slate-200 hover:bg-slate-50'
                                                }`}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-extrabold text-slate-900">
                                                        🎓 Ficha {f.ficha_codigo}
                                                        <span className="ml-2 text-[10px] font-bold bg-blue-50 text-blue-800 px-2 py-0.5 rounded-full">
                                                            {f.total_expedientes} aprendices
                                                        </span>
                                                    </div>
                                                    <div className="text-[10px] text-slate-600 truncate mt-0.5">{f.programa || f.subserie}</div>
                                                </div>
                                                <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                                                    isSel ? 'bg-[#003893] text-white' : 'bg-slate-100 text-slate-700'
                                                }`}>
                                                    {isSel ? '✓ Marcada' : '+ Asignar Ficha'}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* TAB C: BUSCADOR DE EXPEDIENTES INDIVIDUALES / MÚLTIPLES */}
                        {modeTab === 'buscar' && (
                            <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2">
                                <form
                                    onSubmit={(e) => { e.preventDefault(); runExpedienteSearch(); }}
                                    className="flex gap-1.5"
                                >
                                    <input
                                        type="text"
                                        value={expQuery}
                                        onChange={(e) => setExpQuery(e.target.value)}
                                        placeholder="Cédula, Aprendiz, Contrato, Código 2026EX..., Título o Subserie..."
                                        className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                    />
                                    <select
                                        value={expAssignFilter}
                                        onChange={(e) => {
                                            setExpAssignFilter(e.target.value);
                                            runExpedienteSearch(expQuery, expSubserieFilter, e.target.value);
                                        }}
                                        className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white font-semibold"
                                    >
                                        <option value="todos">Todos (Asignados y Libres)</option>
                                        <option value="sin_asignar">Solo Sin Asignar</option>
                                        <option value="asignados">Ya Asignados (Compartir/Reasignar)</option>
                                    </select>
                                    <button
                                        type="submit"
                                        disabled={searchingExps}
                                        className="bg-[#0C2146] text-white px-3 py-1.5 rounded-lg text-xs font-bold"
                                    >
                                        {searchingExps ? '...' : 'Buscar'}
                                    </button>
                                </form>

                                <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                                    <span>Mostrando {expResults.length} expediente(s) · Seleccionados: <strong>{selectedExpMap.size}</strong></span>
                                    <div className="flex gap-2">
                                        {expResults.length > 0 && (
                                            <button type="button" onClick={selectAllVisibleExps} className="text-blue-700 font-bold hover:underline">
                                                + Marcar estos {expResults.length}
                                            </button>
                                        )}
                                        {selectedExpMap.size > 0 && (
                                            <button type="button" onClick={() => setSelectedExpMap(new Map())} className="text-red-600 font-bold hover:underline">
                                                Desmarcar todos
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                                    {expResults.map(exp => {
                                        const isSel = selectedExpMap.has(exp.id);
                                        return (
                                            <div
                                                key={exp.id}
                                                onClick={() => toggleExp(exp)}
                                                className={`p-2 rounded-xl border cursor-pointer flex items-center justify-between gap-2 text-xs ${
                                                    isSel ? 'bg-blue-50 border-blue-500' : 'bg-white border-slate-200 hover:bg-slate-50'
                                                }`}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="font-bold text-slate-900 truncate">
                                                        {exp.title || exp.trd_name || `Expediente #${exp.id}`}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500">
                                                        <strong>{exp.expediente_code || `ID #${exp.id}`}</strong> · {exp.subserie} · 📄 {exp.doc_count} doc(s)
                                                    </div>
                                                    {exp.responsables && (
                                                        <div className="text-[10px] text-blue-700 truncate">
                                                            👤 Actual: {exp.responsables}
                                                        </div>
                                                    )}
                                                </div>
                                                <span className={`px-2 py-1 rounded text-[10px] font-bold shrink-0 ${
                                                    isSel ? 'bg-[#003893] text-white' : 'bg-slate-100 text-slate-700'
                                                }`}>
                                                    {isSel ? '✓' : '+ Elegir'}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* TAB D: PEGADO RÁPIDO DESDE EXCEL */}
                        {modeTab === 'excel' && (
                            <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2.5">
                                <p className="text-xs text-slate-600">
                                    Pegue aquí una columna copiada de Excel con <strong>Números de Documento (Cédula/TI)</strong>, <strong>Números de Ficha</strong> o <strong>Códigos 2026EX-...</strong>:
                                </p>
                                <textarea
                                    rows={6}
                                    value={pasteText}
                                    onChange={(e) => setPasteText(e.target.value)}
                                    placeholder={"Ejemplo:\n1098784336\n1104135292\n2026EX-216878\n3186277"}
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                                <button
                                    type="button"
                                    disabled={matchingPaste || !pasteText.trim()}
                                    onClick={handleMatchPasteList}
                                    className="bg-[#0C2146] hover:bg-[#00486e] disabled:opacity-50 text-white py-2 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2"
                                >
                                    <ClipboardPaste size={15} />
                                    {matchingPaste ? 'Cruzando contra Base de Datos...' : 'Cruzar Lista y Marcar Expedientes Automáticamente'}
                                </button>
                                {pasteMatchResult && (
                                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1">
                                        <div className="font-extrabold text-blue-900">
                                            ✅ {pasteMatchResult.matched_count} expediente(s) encontrados y agregados a la selección ({selectedExpMap.size} listos).
                                        </div>
                                        {pasteMatchResult.unmatched?.length > 0 && (
                                            <div className="text-[11px] text-amber-800">
                                                ⚠️ Sin coincidencia ({pasteMatchResult.unmatched.length}): {pasteMatchResult.unmatched.slice(0, 12).join(', ')}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* COLUMNA 3: RESUMEN DEL USUARIO + BOTÓN APLICAR EN 1 CLIC (4 cols) */}
                    <div className={`lg:col-span-4 flex flex-col bg-slate-50/50 min-h-[340px] ${colMaxHeightClass}`}>
                        <div className="p-3 border-b border-slate-200 bg-white space-y-2">
                            <div className="text-xs font-extrabold text-slate-800 uppercase flex items-center gap-1.5">
                                <ShieldCheck size={15} className="text-blue-600" />
                                3. Confirmar y Revisar Accesos Activos
                            </div>

                            {/* Resumen de la operación lista para aplicar */}
                            <div className="p-3 rounded-xl bg-gradient-to-br from-blue-50 to-blue-50 border border-blue-200 space-y-2">
                                <div className="text-xs font-bold text-slate-800">
                                    Usuarios destino: <strong className="text-blue-800">{selectedUserIds.length}</strong> ·
                                    Series TRD: <strong>{selectedTrdKeys.size}</strong> ·
                                    Fichas: <strong>{selectedFichas.size}</strong> ·
                                    Expedientes: <strong>{selectedExpMap.size}</strong>
                                </div>
                                <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={replacePrevious}
                                        onChange={(e) => setReplacePrevious(e.target.checked)}
                                        className="accent-amber-600"
                                    />
                                    Reasignar exclusivamente (reemplazar responsables anteriores en esos expedientes)
                                </label>
                                <input
                                    type="text"
                                    value={observaciones}
                                    onChange={(e) => setObservaciones(e.target.value)}
                                    placeholder="Observación opcional (ej. Apoyo cargue Bienestar 2026)..."
                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none"
                                />
                                <button
                                    type="button"
                                    disabled={applying || selectedUserIds.length === 0 || totalPendingSelections === 0}
                                    onClick={handleApplyPermissions}
                                    className="w-full bg-[#003893] hover:bg-[#0C2146] disabled:opacity-50 text-white py-2.5 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                                >
                                    <CheckCircle2 size={16} />
                                    {applying
                                        ? 'Aplicando permisos y habilitando módulos...'
                                        : `⚡ Habilitar Permisos Ahora (${selectedUserIds.length} usuario${selectedUserIds.length === 1 ? '' : 's'})`}
                                </button>
                            </div>
                        </div>

                        {/* Accesos actuales del usuario enfocado */}
                        <div className="flex-1 overflow-y-auto p-3 space-y-3">
                            {!focusedUserObj ? (
                                <p className="text-xs text-slate-400 text-center py-8 italic">
                                    Seleccione un usuario a la izquierda para inspeccionar o retirar sus series y expedientes actuales.
                                </p>
                            ) : loadingUserDetail ? (
                                <p className="text-xs text-slate-400 text-center py-8">Consultando accesos de {focusedUserObj.full_name}...</p>
                            ) : (
                                <>
                                    <div className="text-xs font-extrabold text-slate-700 border-b border-slate-200 pb-1 flex items-center justify-between">
                                        <span>Accesos actuales de: {focusedUserObj.full_name}</span>
                                        <button
                                            type="button"
                                            onClick={() => loadFocusedUserDetail(focusedUserObj.id)}
                                            className="text-slate-400 hover:text-slate-700"
                                            title="Refrescar"
                                        >
                                            <RefreshCw size={13} />
                                        </button>
                                    </div>

                                    {focusedUserDetail?.fuid_summary && (
                                        <div className={`rounded-lg px-2.5 py-2 text-[11px] font-bold border ${
                                            focusedUserDetail.fuid_summary.ready_for_fuid
                                                ? 'bg-blue-50 border-blue-200 text-blue-900'
                                                : 'bg-amber-50 border-amber-200 text-amber-800'
                                        }`}>
                                            {focusedUserDetail.fuid_summary.ready_for_fuid
                                                ? `✅ Listo para descargar FUID: ${focusedUserDetail.fuid_summary.total_expedientes} exp. · ${focusedUserDetail.fuid_summary.total_docs} docs · ${focusedUserDetail.fuid_summary.total_folios} folios`
                                                : '⚠️ Aún sin documentos para FUID (0 docs asignados)'}
                                        </div>
                                    )}

                                    {/* Series TRD habilitadas */}
                                    <div className="space-y-1">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase">
                                            📚 Series / Subseries TRD Habilitadas ({focusedUserDetail?.trd_permissions?.length || 0})
                                        </div>
                                        {(focusedUserDetail?.trd_permissions || []).length === 0 ? (
                                            <p className="text-[11px] text-slate-400 italic">Sin series TRD habilitadas.</p>
                                        ) : (
                                            (focusedUserDetail?.trd_permissions || []).map(p => (
                                                <div key={p.id} className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
                                                    <div className="min-w-0 flex-1">
                                                        <strong className="text-[#0C2146] mr-1">[{p.code}]</strong>
                                                        <span className="text-slate-700">{p.name}</span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRevoke({ trd_permission_id: p.id }, `la serie ${p.code}`)}
                                                        className="text-red-500 hover:text-red-700 p-1 shrink-0"
                                                        title="Quitar permiso de serie TRD"
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            ))
                                        )}
                                    </div>

                                    {/* Agrupación de expedientes asignados */}
                                    <div className="space-y-1">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase">
                                            📁 Expedientes Asignados por Grupo / Ficha ({focusedUserDetail?.grouped_assignments?.length || 0})
                                        </div>
                                        {(focusedUserDetail?.grouped_assignments || []).length === 0 ? (
                                            <p className="text-[11px] text-slate-400 italic">Sin expedientes asignados directamente.</p>
                                        ) : (
                                            (focusedUserDetail?.grouped_assignments || []).map((g, i) => (
                                                <div key={i} className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
                                                    <div className="min-w-0 flex-1">
                                                        <div className="font-bold text-slate-800 truncate">
                                                            {g.ficha_codigo ? `🎓 Ficha ${g.ficha_codigo}` : `📂 ${g.subserie}`}
                                                            <span className="ml-1.5 text-[10px] bg-blue-100 text-blue-800 px-1.5 py-0.2 rounded-full">
                                                                {g.count_expedientes} exp.
                                                            </span>
                                                        </div>
                                                        <div className="text-[10px] text-slate-500 truncate">{g.label}</div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRevoke(
                                                            g.ficha_codigo ? { ficha_codigo: g.ficha_codigo } : { subserie: g.subserie },
                                                            g.ficha_codigo ? `los ${g.count_expedientes} expedientes de la Ficha ${g.ficha_codigo}` : `los expedientes de ${g.subserie}`
                                                        )}
                                                        className="text-red-500 hover:text-red-700 p-1 shrink-0"
                                                        title="Retirar este grupo de expedientes"
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            ))
                                        )}
                                    </div>

                                    {/* Listado de expedientes individuales para retiro puntual */}
                                    {(focusedUserDetail?.recent_assignments || []).length > 0 && (
                                        <details className="bg-white border border-slate-200 rounded-lg p-2 text-xs">
                                            <summary className="cursor-pointer font-bold text-slate-700 text-[11px] select-none">
                                                📄 Ver expedientes individuales ({focusedUserDetail.recent_assignments.length})
                                            </summary>
                                            <div className="mt-2 space-y-1 max-h-48 overflow-y-auto pr-1">
                                                {focusedUserDetail.recent_assignments.map(r => (
                                                    <div key={r.assignment_id} className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1">
                                                        <div className="min-w-0 flex-1">
                                                            <div className="font-semibold text-slate-800 truncate">
                                                                {r.title || `Expediente #${r.expediente_id}`}
                                                            </div>
                                                            <div className="text-[10px] text-slate-500 truncate">
                                                                {r.expediente_code || `ID ${r.expediente_id}`} · {r.subserie} · {r.total_docs} docs
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRevoke(
                                                                { expediente_id: r.expediente_id },
                                                                `el expediente ${r.expediente_code || r.title || `#${r.expediente_id}`}`
                                                            )}
                                                            className="text-red-500 hover:text-red-700 p-1 shrink-0"
                                                            title="Retirar este expediente"
                                                        >
                                                            <Trash2 size={12} />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        </details>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </div>
    );

    if (embedded) return contentCard;

    return (
        <div
            className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
            onClick={onClose}
        >
            {contentCard}
        </div>
    );
}
