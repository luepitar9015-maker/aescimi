import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import {
    Link2, Search, CloudDownload, CheckCircle2, AlertCircle, RefreshCw,
    KeyRound, ShieldCheck, XCircle, FileSpreadsheet, FolderGit2, Sparkles,
    Archive, Eye, EyeOff, Power
} from 'lucide-react';

function formatBytes(bytes = 0) {
    const b = Number(bytes || 0);
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function SharePointImporter({ allExpedientes = [], allTypologies = [], onImportCompleted }) {
    const [subseriesOptions, setSubseriesOptions] = useState([]);
    const [usersOptions, setUsersOptions] = useState([]);
    const [currentUserRole, setCurrentUserRole] = useState('user');

    // Configuración de escaneo
    const [spUrl, setSpUrl] = useState('');
    const [mode, setMode] = useState('auto_match'); // auto_match | single
    const [subserieCode, setSubserieCode] = useState('ALL');
    const [singleExpedienteId, setSingleExpedienteId] = useState('');
    const [singleExpSearch, setSingleExpSearch] = useState('');

    // Opciones de ejecución
    const [forcedTypology, setForcedTypology] = useState('');
    const [subserieTypologies, setSubserieTypologies] = useState([]);
    const [responsibleUserId, setResponsibleUserId] = useState('');
    const [skipSecopJunk, setSkipSecopJunk] = useState(true);
    const [useAiForUnknown, setUseAiForUnknown] = useState(false);

    // Estado de sesión Microsoft 365 / MFA
    const [sessionInfo, setSessionInfo] = useState({ status: 'idle', mfaNumber: null, authPrompt: null });
    const [showAuthViewer, setShowAuthViewer] = useState(false);
    const [authFrame, setAuthFrame] = useState(null);
    const [msEmail, setMsEmail] = useState('');
    const [msPassword, setMsPassword] = useState('');
    const [authSubmitting, setAuthSubmitting] = useState(false);

    // Escaneo y previsualización
    const [scanning, setScanning] = useState(false);
    const [scanError, setScanError] = useState('');
    const [scanResult, setScanResult] = useState(null);
    const [selectedGroups, setSelectedGroups] = useState({});
    const [folderOverrides, setFolderOverrides] = useState({});

    // Job en segundo plano
    const [activeJob, setActiveJob] = useState(null);
    const [startingJob, setStartingJob] = useState(false);
    const statusInFlightRef = useRef(false);
    const frameInFlightRef = useRef(false);

    useEffect(() => {
        try {
            const uStr = localStorage.getItem('user');
            if (uStr) {
                const u = JSON.parse(uStr);
                setCurrentUserRole(u?.role || 'user');
                if (u?.id) setResponsibleUserId(String(u.id));
            }
        } catch (_) {}

        axios.get('/api/sharepoint-import/options')
            .then(res => {
                setSubseriesOptions(res.data?.subseries || []);
                const users = res.data?.users || [];
                setUsersOptions(users);
            })
            .catch(() => {});

        axios.get('/api/sharepoint-import/status')
            .then(res => {
                if (res.data?.session) setSessionInfo(res.data.session);
                if (res.data?.job) setActiveJob(res.data.job);
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (!subserieCode || subserieCode === 'ALL') {
            setSubserieTypologies(allTypologies);
            return;
        }
        axios.get(`/api/trd/typologies-for-expediente?subserie=${encodeURIComponent(subserieCode)}`)
            .then(res => {
                const list = res.data?.data || [];
                setSubserieTypologies(list.length > 0 ? list : allTypologies);
            })
            .catch(() => setSubserieTypologies(allTypologies));
    }, [subserieCode, allTypologies]);

    // Polling de progreso del job activo o espera MFA
    useEffect(() => {
        const shouldPoll = (activeJob && activeJob.status === 'running') || sessionInfo?.status === 'waiting_auth';
        if (!shouldPoll) return;

        let cancelled = false;
        let timerId = null;
        let errStreak = 0;

        const pollOnce = async () => {
            if (cancelled || statusInFlightRef.current) return;
            statusInFlightRef.current = true;
            try {
                const qs = activeJob?.id ? `?jobId=${encodeURIComponent(activeJob.id)}` : '';
                const res = await axios.get(`/api/sharepoint-import/status${qs}`);
                if (cancelled) return;
                errStreak = 0;
                if (res.data?.session) {
                    setSessionInfo(res.data.session);
                    if (res.data.session.status === 'ready' && showAuthViewer) {
                        setShowAuthViewer(false);
                    }
                }
                if (res.data?.job) {
                    const prevStatus = activeJob?.status;
                    setActiveJob(res.data.job);
                    if (prevStatus === 'running' && res.data.job.status === 'completed') {
                        onImportCompleted?.();
                    }
                }
            } catch (_) {
                errStreak++;
            } finally {
                statusInFlightRef.current = false;
                if (!cancelled) {
                    const delay = errStreak > 0 ? Math.min(15000, 3000 * (errStreak + 1)) : 2500;
                    timerId = setTimeout(pollOnce, delay);
                }
            }
        };

        timerId = setTimeout(pollOnce, 1800);
        return () => {
            cancelled = true;
            if (timerId) clearTimeout(timerId);
        };
    }, [activeJob?.id, activeJob?.status, sessionInfo?.status, showAuthViewer]);

    // Polling de screenshot bajo demanda cuando el visor MFA está abierto
    useEffect(() => {
        if (!showAuthViewer) return;
        let cancelled = false;
        let timerId = null;

        const loadFrame = async () => {
            if (cancelled || frameInFlightRef.current) return;
            frameInFlightRef.current = true;
            try {
                const res = await axios.get('/api/sharepoint-import/frame');
                if (cancelled) return;
                if (res.data?.frame) setAuthFrame(res.data.frame);
                if (res.data?.session) setSessionInfo(res.data.session);
            } catch (_) {
            } finally {
                frameInFlightRef.current = false;
                if (!cancelled) timerId = setTimeout(loadFrame, 2000);
            }
        };

        loadFrame();
        return () => {
            cancelled = true;
            if (timerId) clearTimeout(timerId);
        };
    }, [showAuthViewer]);

    const isAdmin = currentUserRole === 'admin' || currentUserRole === 'superadmin';

    const handleScanLink = async () => {
        if (!spUrl.trim()) {
            setScanError('Pegue el enlace de SharePoint o OneDrive antes de escanear.');
            return;
        }
        setScanning(true);
        setScanError('');
        setScanResult(null);
        try {
            const res = await axios.post('/api/sharepoint-import/scan', {
                url: spUrl.trim(),
                mode,
                subserieCode,
                singleExpedienteId: singleExpedienteId || null
            });
            if (res.data?.session) setSessionInfo(res.data.session);
            if (res.data?.needsAuth) {
                setShowAuthViewer(true);
                setScanError('La carpeta requiere iniciar sesión Microsoft 365 SENA. Complete la autenticación arriba y presione Escanear de nuevo.');
                return;
            }
            setScanResult(res.data);
            const initSel = {};
            const initOv = {};
            for (const g of res.data?.groups || []) {
                const expId = mode === 'single' ? (singleExpedienteId || g.matchedExpedienteId) : g.matchedExpedienteId;
                initSel[g.groupKey] = Boolean(expId);
                if (expId) initOv[g.groupKey] = String(expId);
            }
            setSelectedGroups(initSel);
            setFolderOverrides(initOv);
        } catch (err) {
            setScanError(err.response?.data?.error || err.message || 'Error escaneando el enlace SharePoint.');
        } finally {
            setScanning(false);
        }
    };

    const handleSubmitCredentials = async (e) => {
        e.preventDefault();
        setAuthSubmitting(true);
        try {
            const res = await axios.post('/api/sharepoint-import/auth/credentials', {
                email: msEmail.trim(),
                password: msPassword
            });
            if (res.data?.session) setSessionInfo(res.data.session);
            setMsPassword('');
            const fr = await axios.get('/api/sharepoint-import/frame');
            if (fr.data?.frame) setAuthFrame(fr.data.frame);
            if (!res.data?.needsAuth) {
                setShowAuthViewer(false);
                handleScanLink();
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Error enviando credenciales a Microsoft 365.');
        } finally {
            setAuthSubmitting(false);
        }
    };

    const handleImageClick = async (e) => {
        if (!isAdmin) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const x = Math.round(((e.clientX - rect.left) / rect.width) * 1366);
        const y = Math.round(((e.clientY - rect.top) / rect.height) * 860);
        try {
            const res = await axios.post('/api/sharepoint-import/auth/click', { x, y });
            if (res.data?.session) setSessionInfo(res.data.session);
            const fr = await axios.get('/api/sharepoint-import/frame');
            if (fr.data?.frame) setAuthFrame(fr.data.frame);
            if (!res.data?.needsAuth) {
                setShowAuthViewer(false);
                handleScanLink();
            }
        } catch (_) {}
    };

    const handleExecuteImport = async () => {
        if (!scanResult?.scanId) return;
        const chosenKeys = Object.entries(selectedGroups)
            .filter(([, checked]) => checked)
            .map(([k]) => k);

        if (chosenKeys.length === 0) {
            alert('Seleccione al menos una carpeta/grupo con expediente destino asignado.');
            return;
        }
        if (mode === 'single' && !singleExpedienteId) {
            alert('Seleccione el expediente de destino.');
            return;
        }

        setStartingJob(true);
        try {
            const res = await axios.post('/api/sharepoint-import/execute', {
                scanId: scanResult.scanId,
                mode,
                singleExpedienteId: singleExpedienteId || null,
                selectedGroupKeys: chosenKeys,
                folderOverrides,
                forcedTypology: forcedTypology || '',
                useAiForUnknown,
                skipSecopJunk,
                responsibleUserId: responsibleUserId || null
            });
            setActiveJob({
                id: res.data.jobId,
                status: 'running',
                totalFiles: res.data.totalFiles,
                downloadedFiles: 0,
                processedDocs: 0,
                uploadedCount: 0,
                duplicateCount: 0,
                junkCount: 0,
                errorCount: 0,
                currentItem: 'Iniciando absorción...',
                logs: []
            });
        } catch (err) {
            alert(err.response?.data?.error || err.message || 'No se pudo iniciar la importación.');
        } finally {
            setStartingJob(false);
        }
    };

    const handleCancelJob = async () => {
        if (!activeJob?.id) return;
        await axios.post(`/api/sharepoint-import/cancel/${activeJob.id}`).catch(() => {});
    };

    const handleDownloadExcelReport = () => {
        if (!activeJob?.id) return;
        const token = localStorage.getItem('token') || '';
        window.open(`/api/sharepoint-import/report/${activeJob.id}?token=${encodeURIComponent(token)}`, '_blank');
    };

    const expedienteSelectPool = (scanResult?.availableExpedientes?.length ? scanResult.availableExpedientes : allExpedientes).filter(e => {
        if (subserieCode !== 'ALL' && e.subserie !== subserieCode) return false;
        if (!singleExpSearch.trim()) return true;
        const q = singleExpSearch.toLowerCase();
        return (
            String(e.title || '').toLowerCase().includes(q) ||
            String(e.expediente_code || '').toLowerCase().includes(q) ||
            String(e.id).includes(q)
        );
    });

    const uniqueTypologyNames = Array.from(
        new Set((subserieTypologies || []).map(t => t.typology_name || t.name).filter(Boolean))
    );

    const readyGroupsCount = (scanResult?.groups || []).filter(g => {
        if (!selectedGroups[g.groupKey]) return false;
        return mode === 'single' ? Boolean(singleExpedienteId) : Boolean(folderOverrides[g.groupKey] || g.matchedExpedienteId);
    }).length;

    const progressPct = activeJob?.totalFiles > 0
        ? Math.min(100, Math.round(((activeJob.downloadedFiles + activeJob.processedDocs) / (activeJob.totalFiles * 2)) * 100))
        : 0;

    return (
        <div className="space-y-4">
            {/* 1. BARRA DE SESIÓN MICROSOFT 365 / SHAREPOINT */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className={`p-2.5 rounded-xl ${
                        sessionInfo.status === 'ready'
                            ? 'bg-blue-100 text-blue-700'
                            : sessionInfo.status === 'waiting_auth'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-slate-100 text-slate-600'
                    }`}>
                        <ShieldCheck size={20} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-slate-900">Sesión Microsoft 365 / SharePoint en Servidor</span>
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                sessionInfo.status === 'ready'
                                    ? 'bg-blue-100 text-blue-800'
                                    : sessionInfo.status === 'waiting_auth'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-slate-100 text-slate-600'
                            }`}>
                                {sessionInfo.status === 'ready' ? 'Conectada' : sessionInfo.status === 'waiting_auth' ? 'Esperando Login / MFA' : 'Lista / En espera'}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            {sessionInfo.authPrompt || 'El servidor recuerda la sesión autenticada para absorber enlaces compartidos directo a /mnt/almacen sin pasar por su PC.'}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {isAdmin && (
                        <>
                            <button
                                type="button"
                                onClick={() => setShowAuthViewer(v => !v)}
                                className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1.5"
                            >
                                {showAuthViewer ? <EyeOff size={14} /> : <Eye size={14} />}
                                {showAuthViewer ? 'Ocultar Visor M365' : 'Abrir Visor Login / MFA'}
                            </button>
                            {sessionInfo.status !== 'idle' && (
                                <button
                                    type="button"
                                    onClick={() => axios.post('/api/sharepoint-import/auth/close').then(r => setSessionInfo(r.data.session)).catch(() => {})}
                                    className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 flex items-center gap-1.5"
                                >
                                    <Power size={14} /> Cerrar Sesión
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* VISOR INTERACTIVO DE LOGIN / MFA */}
            {showAuthViewer && (
                <div className="bg-amber-50/70 rounded-2xl border-2 border-amber-300 p-4 space-y-3">
                    {sessionInfo.mfaNumber && (
                        <div className="bg-white border-2 border-amber-400 rounded-xl p-3 flex items-center justify-between">
                            <div>
                                <div className="text-xs font-bold text-amber-800 uppercase">Aprobación MFA Microsoft Authenticator</div>
                                <div className="text-xs text-slate-600">Marque este número en su aplicación Authenticator del celular:</div>
                            </div>
                            <div className="text-3xl font-black tracking-widest text-[#0C2146] bg-amber-100 px-5 py-2 rounded-xl border border-amber-300">
                                {sessionInfo.mfaNumber}
                            </div>
                        </div>
                    )}

                    {isAdmin ? (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                            <form onSubmit={handleSubmitCredentials} className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
                                <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                                    <KeyRound size={14} className="text-[#0C2146]" /> Credenciales @sena.edu.co
                                </div>
                                <input
                                    type="email"
                                    placeholder="usuario@sena.edu.co"
                                    value={msEmail}
                                    onChange={e => setMsEmail(e.target.value)}
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                                />
                                <input
                                    type="password"
                                    placeholder="Contraseña Microsoft 365"
                                    value={msPassword}
                                    onChange={e => setMsPassword(e.target.value)}
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                                />
                                <button
                                    type="submit"
                                    disabled={authSubmitting}
                                    className="w-full bg-[#0C2146] hover:bg-[#132D5E] text-white py-2 rounded-lg text-xs font-bold disabled:opacity-50"
                                >
                                    {authSubmitting ? 'Enviando...' : 'Iniciar Sesión en Microsoft 365'}
                                </button>
                                <p className="text-[11px] text-slate-500">También puede hacer clic directo en la pantalla derecha si Microsoft muestra botones o selector de cuenta.</p>
                            </form>

                            <div className="lg:col-span-2 bg-slate-900 rounded-xl overflow-hidden border border-slate-700 flex items-center justify-center min-h-[260px]">
                                {authFrame ? (
                                    <img
                                        src={authFrame}
                                        alt="Sesión Microsoft 365"
                                        onClick={handleImageClick}
                                        className="w-full h-auto cursor-crosshair select-none"
                                    />
                                ) : (
                                    <span className="text-xs text-slate-400">Cargando captura en vivo de Microsoft 365...</span>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="text-xs font-semibold text-amber-900">
                            Este enlace requiere autenticación de Microsoft 365. Solicite al administrador autorizar la sesión SharePoint en esta pantalla.
                        </div>
                    )}
                </div>
            )}

            {/* 2. CONFIGURACIÓN DEL ENLACE */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                        <Link2 size={18} className="text-[#003893]" />
                        Paso 1: Enlace SharePoint / OneDrive y Reglas de Carga
                    </h2>
                    <span className="text-[11px] text-slate-500 font-medium">
                        Descomprime .zip automáticamente · Deduplica por MD5 · Extrae fechas reales · Anti-colisión
                    </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    <div className="lg:col-span-7">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Enlace compartido de SharePoint / OneDrive</label>
                        <input
                            type="url"
                            value={spUrl}
                            onChange={e => setSpUrl(e.target.value)}
                            placeholder="https://sena4-my.sharepoint.com/:f:/g/personal/..."
                            className="w-full px-3.5 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#003893] focus:border-[#003893]"
                        />
                    </div>

                    <div className="lg:col-span-3">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Subserie TRD (Filtro / Reglas)</label>
                        <select
                            value={subserieCode}
                            onChange={e => setSubserieCode(e.target.value)}
                            className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-xl bg-white"
                        >
                            <option value="ALL">Todas / Auto-detectar por carpeta</option>
                            {subseriesOptions.map(s => (
                                <option key={s.subseries_id} value={s.subseries_code}>
                                    {s.subseries_code} · {s.subseries_name}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="lg:col-span-2 flex items-end">
                        <button
                            type="button"
                            onClick={handleScanLink}
                            disabled={scanning}
                            className="w-full bg-[#003893] hover:bg-[#0C2146] text-white px-4 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
                        >
                            {scanning ? <RefreshCw size={14} className="animate-spin" /> : <Search size={14} />}
                            {scanning ? 'Escaneando...' : 'Escanear Enlace'}
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                    <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Modo de Emparejamiento</label>
                        <select
                            value={mode}
                            onChange={e => setMode(e.target.value)}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                        >
                            <option value="auto_match">Auto-emparejar carpetas → múltiples expedientes</option>
                            <option value="single">Todo el enlace → un solo expediente</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Tipología TRD</label>
                        <select
                            value={forcedTypology}
                            onChange={e => setForcedTypology(e.target.value)}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                        >
                            <option value="">✨ Automática (Reglas TRD + IA opcional)</option>
                            {uniqueTypologyNames.map(name => (
                                <option key={name} value={name}>{name}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Usuario Responsable en BD</label>
                        <select
                            value={responsibleUserId}
                            onChange={e => setResponsibleUserId(e.target.value)}
                            disabled={!isAdmin}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white disabled:bg-slate-50"
                        >
                            {usersOptions.length === 0 && <option value={responsibleUserId}>Usuario actual</option>}
                            {usersOptions.map(u => (
                                <option key={u.id} value={u.id}>{u.full_name} ({u.email})</option>
                            ))}
                        </select>
                    </div>
                </div>

                {mode === 'single' && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">Buscar expediente destino</label>
                            <input
                                type="text"
                                value={singleExpSearch}
                                onChange={e => setSingleExpSearch(e.target.value)}
                                placeholder="Filtrar por título, código 2026EX-... o ID..."
                                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                            />
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">Expediente Destino</label>
                            <select
                                value={singleExpedienteId}
                                onChange={e => setSingleExpedienteId(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                            >
                                <option value="">-- Seleccione expediente --</option>
                                {expedienteSelectPool.slice(0, 200).map(e => (
                                    <option key={e.id} value={e.id}>
                                        #{e.id} · {e.expediente_code || 'Sin código'} · {e.title} ({e.subserie})
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                )}

                <div className="flex flex-wrap items-center gap-5 pt-1 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                        <input
                            type="checkbox"
                            checked={skipSecopJunk}
                            onChange={e => setSkipSecopJunk(e.target.checked)}
                            className="rounded text-[#003893]"
                        />
                        Omitir basura y plantillas vacías SECOP (NO APLICA, PENDIENTE, Lista de Chequeo, Formatos Proveedor)
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                        <input
                            type="checkbox"
                            checked={useAiForUnknown}
                            onChange={e => setUseAiForUnknown(e.target.checked)}
                            className="rounded text-[#0C2146]"
                        />
                        <Sparkles size={14} className="text-amber-500" />
                        Usar IA Gemini para documentos que no coincidan con reglas TRD
                    </label>
                </div>

                {scanError && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2">
                        <AlertCircle size={16} className="shrink-0" />
                        <span>{scanError}</span>
                    </div>
                )}
            </div>

            {/* 3. PREVISUALIZACIÓN Y TABLA DE EMPAREJAMIENTO */}
            {scanResult && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                                <FolderGit2 size={18} className="text-[#0C2146]" />
                                Paso 2: Previsualización del Contenido Escaneado
                            </h2>
                            <p className="text-xs text-slate-500">
                                Carpeta raíz: <span className="font-mono text-slate-700">{scanResult.urlInfo?.rootFolder}</span>
                                {scanResult.truncated && ' (Límite de 5,000 archivos alcanzado)'}
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={handleExecuteImport}
                            disabled={startingJob || activeJob?.status === 'running' || readyGroupsCount === 0}
                            className="bg-[#0C2146] hover:bg-[#132D5E] text-white px-5 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm disabled:opacity-50"
                        >
                            <CloudDownload size={16} />
                            {startingJob ? 'Iniciando...' : `Absorber y Cargar (${readyGroupsCount} grupo${readyGroupsCount === 1 ? '' : 's'})`}
                        </button>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                            <div className="text-[11px] font-bold text-slate-500">Total Elementos</div>
                            <div className="text-xl font-black text-slate-900">{scanResult.totalFiles}</div>
                        </div>
                        <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                            <div className="text-[11px] font-bold text-slate-500">Carpetas / Grupos</div>
                            <div className="text-xl font-black text-slate-900">{scanResult.groups?.length || 0}</div>
                        </div>
                        <div className="bg-amber-50 rounded-xl p-3 border border-amber-200">
                            <div className="text-[11px] font-bold text-amber-700 flex items-center gap-1"><Archive size={12} /> Paquetes .ZIP</div>
                            <div className="text-xl font-black text-amber-900">{scanResult.zipCount || 0}</div>
                        </div>
                        <div className="bg-blue-50 rounded-xl p-3 border border-blue-200">
                            <div className="text-[11px] font-bold text-blue-700">Peso Estimado</div>
                            <div className="text-xl font-black text-blue-900">{formatBytes(scanResult.totalBytes)}</div>
                        </div>
                    </div>

                    <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-[380px]">
                        <table className="min-w-full text-xs">
                            <thead className="bg-slate-100 text-slate-700 font-extrabold sticky top-0">
                                <tr>
                                    <th className="p-2.5 text-center w-10">Usar</th>
                                    <th className="p-2.5 text-left">Carpeta / Grupo SharePoint</th>
                                    <th className="p-2.5 text-right">Archivos (.zip)</th>
                                    <th className="p-2.5 text-right">Tamaño</th>
                                    <th className="p-2.5 text-left">Expediente Destino en BD</th>
                                    <th className="p-2.5 text-center">Docs Actuales</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {(scanResult.groups || []).map(g => {
                                    const assignedExpId = mode === 'single'
                                        ? singleExpedienteId
                                        : (folderOverrides[g.groupKey] ?? (g.matchedExpedienteId ? String(g.matchedExpedienteId) : ''));
                                    return (
                                        <tr key={g.groupKey} className="hover:bg-slate-50">
                                            <td className="p-2.5 text-center">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(selectedGroups[g.groupKey])}
                                                    onChange={e => setSelectedGroups(prev => ({ ...prev, [g.groupKey]: e.target.checked }))}
                                                />
                                            </td>
                                            <td className="p-2.5">
                                                <div className="font-bold text-slate-900">{g.displayLabel}</div>
                                                <div className="text-[11px] text-slate-500 truncate max-w-[260px]" title={(g.sampleFiles || []).join(', ')}>
                                                    {(g.sampleFiles || []).slice(0, 3).join(', ')}
                                                </div>
                                            </td>
                                            <td className="p-2.5 text-right font-semibold">
                                                {g.fileCount} {g.zipCount > 0 ? <span className="text-amber-700">({g.zipCount} zip)</span> : ''}
                                            </td>
                                            <td className="p-2.5 text-right text-slate-600">{formatBytes(g.totalBytes)}</td>
                                            <td className="p-2.5">
                                                {mode === 'single' ? (
                                                    <span className="text-slate-700 font-semibold">
                                                        {singleExpedienteId ? `Expediente #${singleExpedienteId}` : 'Sin seleccionar'}
                                                    </span>
                                                ) : (
                                                    <select
                                                        value={assignedExpId}
                                                        onChange={e => {
                                                            const val = e.target.value;
                                                            setFolderOverrides(prev => ({ ...prev, [g.groupKey]: val }));
                                                            setSelectedGroups(prev => ({ ...prev, [g.groupKey]: Boolean(val) }));
                                                        }}
                                                        className={`w-full max-w-[340px] px-2.5 py-1.5 rounded-lg border text-xs ${
                                                            assignedExpId ? 'border-blue-300 bg-blue-50/40' : 'border-amber-300 bg-amber-50'
                                                        }`}
                                                    >
                                                        <option value="">-- Sin asignar (omitir) --</option>
                                                        {(scanResult.availableExpedientes || []).map(ex => (
                                                            <option key={ex.id} value={ex.id}>
                                                                #{ex.id} · {ex.expediente_code || 'Sin cód.'} · {ex.title} ({ex.doc_count} docs)
                                                            </option>
                                                        ))}
                                                    </select>
                                                )}
                                                {g.matchReason && (
                                                    <div className="text-[10px] text-blue-700 font-semibold mt-0.5">Auto: {g.matchReason}</div>
                                                )}
                                            </td>
                                            <td className="p-2.5 text-center font-bold text-slate-700">
                                                {g.matchedExpedienteId && String(assignedExpId) === String(g.matchedExpedienteId) ? g.matchedCurrentDocs : '—'}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* 4. PROGRESO EN VIVO Y REPORTE EXCEL */}
            {activeJob && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            {activeJob.status === 'running' ? (
                                <RefreshCw size={20} className="text-[#003893] animate-spin" />
                            ) : activeJob.status === 'completed' ? (
                                <CheckCircle2 size={20} className="text-blue-600" />
                            ) : (
                                <AlertCircle size={20} className="text-rose-600" />
                            )}
                            <div>
                                <div className="text-sm font-extrabold text-slate-900">
                                    Absorción SharePoint · {activeJob.status === 'running' ? 'En Ejecución' : activeJob.status === 'completed' ? 'Completado' : activeJob.status}
                                </div>
                                <div className="text-xs text-slate-500">{activeJob.currentItem}</div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            {activeJob.status === 'running' && (
                                <button
                                    type="button"
                                    onClick={handleCancelJob}
                                    className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5"
                                >
                                    <XCircle size={14} /> Cancelar
                                </button>
                            )}
                            {activeJob.status !== 'running' && (
                                <button
                                    type="button"
                                    onClick={handleDownloadExcelReport}
                                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
                                >
                                    <FileSpreadsheet size={15} /> Descargar Reporte Excel (.xlsx)
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden">
                        <div
                            className="bg-[#003893] h-3 transition-all duration-300"
                            style={{ width: `${activeJob.status === 'completed' ? 100 : progressPct}%` }}
                        />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                        <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
                            <div className="text-[11px] font-bold text-slate-500">Descargados SP</div>
                            <div className="text-lg font-black text-slate-800">{activeJob.downloadedFiles} / {activeJob.totalFiles}</div>
                        </div>
                        <div className="bg-blue-50 rounded-xl p-2.5 border border-blue-200">
                            <div className="text-[11px] font-bold text-blue-700">Cargados BD</div>
                            <div className="text-lg font-black text-blue-900">{activeJob.uploadedCount}</div>
                        </div>
                        <div className="bg-blue-50 rounded-xl p-2.5 border border-blue-200">
                            <div className="text-[11px] font-bold text-blue-700">Duplicados MD5</div>
                            <div className="text-lg font-black text-blue-900">{activeJob.duplicateCount}</div>
                        </div>
                        <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
                            <div className="text-[11px] font-bold text-slate-500">Omitidos/Basura</div>
                            <div className="text-lg font-black text-slate-700">{activeJob.junkCount}</div>
                        </div>
                        <div className="bg-rose-50 rounded-xl p-2.5 border border-rose-200">
                            <div className="text-[11px] font-bold text-rose-700">Errores</div>
                            <div className="text-lg font-black text-rose-900">{activeJob.errorCount}</div>
                        </div>
                    </div>

                    {activeJob.logs?.length > 0 && (
                        <div className="bg-slate-900 text-blue-300 font-mono text-[11px] rounded-xl p-3 max-h-44 overflow-y-auto space-y-0.5">
                            {activeJob.logs.map((line, i) => (
                                <div key={i}>{line}</div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
