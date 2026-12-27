import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import {
    Save, HardDrive, RefreshCw, Folder, CloudUpload, Database,
    ShieldCheck, Link2, CheckCircle2, AlertTriangle, Plus, X,
    History, Play, Square, LogIn
} from 'lucide-react';

function SharePointAuthModal({ target, onClose, onSessionUpdate }) {
    const [session, setSession] = useState(target.session || { status: 'idle' });
    const [frame, setFrame] = useState(null);
    const [email, setEmail] = useState(target.session?.userEmail || '');
    const [password, setPassword] = useState('');
    const [otpCode, setOtpCode] = useState('');
    const [manualText, setManualText] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pollRef = useRef(null);
    const emailSyncedRef = useRef(false);

    const authHeaders = () => {
        const token = localStorage.getItem('token');
        return token ? { Authorization: `Bearer ${token}` } : {};
    };

    const syncSessionEmail = useCallback((sess) => {
        if (!emailSyncedRef.current && sess?.userEmail) {
            setEmail((prev) => prev || sess.userEmail);
            emailSyncedRef.current = true;
        }
    }, []);

    const fetchFrame = useCallback(async () => {
        try {
            const res = await axios.get(`/api/sharepoint-custody/targets/${target.id}/auth/frame`, { headers: authHeaders() });
            setFrame(res.data.frame || null);
            setSession(res.data.session || { status: 'idle' });
            syncSessionEmail(res.data.session);
            onSessionUpdate?.(target.id, res.data.session);
        } catch (_) {}
    }, [target.id, onSessionUpdate, syncSessionEmail]);

    useEffect(() => {
        let mounted = true;
        const start = async () => {
            setBusy(true);
            setError('');
            try {
                const res = await axios.post(`/api/sharepoint-custody/targets/${target.id}/auth/start`, {}, { headers: authHeaders() });
                if (!mounted) return;
                setSession(res.data.session || { status: 'idle' });
                syncSessionEmail(res.data.session);
                onSessionUpdate?.(target.id, res.data.session);
                await fetchFrame();
            } catch (err) {
                if (mounted) setError(err.response?.data?.error || err.message);
            } finally {
                if (mounted) setBusy(false);
            }
        };
        start();
        pollRef.current = setInterval(() => {
            if (!document.hidden) fetchFrame();
        }, 2000);
        return () => {
            mounted = false;
            if (pollRef.current) clearInterval(pollRef.current);
        };
    }, [target.id, fetchFrame, onSessionUpdate, syncSessionEmail]);

    const handleSubmitCreds = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const res = await axios.post(
                `/api/sharepoint-custody/targets/${target.id}/auth/credentials`,
                { email, password },
                { headers: authHeaders() }
            );
            setSession(res.data.session || {});
            onSessionUpdate?.(target.id, res.data.session);
            setPassword('');
            await fetchFrame();
        } catch (err) {
            setError(err.response?.data?.error || err.message);
        } finally {
            setBusy(false);
        }
    };

    const handleImageClick = async (e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = Math.round(((e.clientX - rect.left) / rect.width) * 1366);
        const y = Math.round(((e.clientY - rect.top) / rect.height) * 860);
        try {
            const res = await axios.post(
                `/api/sharepoint-custody/targets/${target.id}/auth/click`,
                { x, y },
                { headers: authHeaders() }
            );
            setSession(res.data.session || {});
            await fetchFrame();
        } catch (_) {}
    };

    const handleResendMfa = async () => {
        setBusy(true);
        setError('');
        try {
            const res = await axios.post(`/api/sharepoint-custody/targets/${target.id}/auth/resend-mfa`, {}, { headers: authHeaders() });
            setSession(res.data.session || {});
            await fetchFrame();
        } catch (err) {
            setError(err.response?.data?.error || err.message);
        } finally {
            setBusy(false);
        }
    };

    const handleSubmitOtp = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const res = await axios.post(`/api/sharepoint-custody/targets/${target.id}/auth/otp`, { code: otpCode }, { headers: authHeaders() });
            setSession(res.data.session || {});
            setOtpCode('');
            await fetchFrame();
        } catch (err) {
            setError(err.response?.data?.error || err.message);
        } finally {
            setBusy(false);
        }
    };

    const handleResetSession = async () => {
        setBusy(true);
        setError('');
        try {
            const res = await axios.post(`/api/sharepoint-custody/targets/${target.id}/auth/reset`, {}, { headers: authHeaders() });
            setSession(res.data.session || {});
            await fetchFrame();
        } catch (err) {
            setError(err.response?.data?.error || err.message);
        } finally {
            setBusy(false);
        }
    };

    const handleDirectType = async (e) => {
        e.preventDefault();
        if (!manualText) return;
        setBusy(true);
        setError('');
        try {
            const res = await axios.post(
                `/api/sharepoint-custody/targets/${target.id}/auth/type`,
                { text: manualText, pressEnter: true },
                { headers: authHeaders() }
            );
            setSession(res.data.session || {});
            setManualText('');
            await fetchFrame();
        } catch (err) {
            setError(err.response?.data?.error || err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="hierarchy-builder-overlay" style={{ zIndex: 1100 }}>
            <div className="hierarchy-modal" style={{ maxWidth: '920px', padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <div>
                        <h3 style={{ margin: 0, color: '#0C2146' }}>Conectar Microsoft 365 · {target.name}</h3>
                        <small style={{ color: '#64748B' }}>{target.library_url}</small>
                    </div>
                    <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#475569' }}>
                        <X size={22} />
                    </button>
                </div>

                {session.status === 'ready' && (
                    <div style={{ background: '#EFF6FF', border: '1px solid #93C5FD', color: '#0C2146', padding: '10px 14px', borderRadius: '8px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
                        <CheckCircle2 size={18} color="#003893" />
                        <span>
                            Sesión lista y conectada a SharePoint.
                            {session.resolvedFolder ? ` Carpeta detectada: ${session.resolvedFolder}.` : ''} Ya puede cerrar esta ventana e iniciar la copia.
                        </span>
                    </div>
                )}

                {session.mfaNumber && (
                    <div style={{ background: '#FFFBEB', border: '2px solid #F59E0B', color: '#92400E', padding: '12px 16px', borderRadius: '8px', marginBottom: '12px', fontSize: '15px', fontWeight: 800, textAlign: 'center' }}>
                        🔐 Apruebe en Microsoft Authenticator el número: <span style={{ fontSize: '26px', marginLeft: '8px' }}>{session.mfaNumber}</span>
                    </div>
                )}

                {session.authPrompt && session.status !== 'ready' && !session.mfaNumber && (
                    <div style={{ background: '#F1F5F9', border: '1px solid #CBD5E1', color: '#334155', padding: '8px 12px', borderRadius: '8px', marginBottom: '10px', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span>{session.authPrompt}</span>
                        {session.authStateType && (
                            <span style={{ fontSize: '10px', fontWeight: 800, background: '#E2E8F0', color: '#0C2146', padding: '2px 7px', borderRadius: '999px' }}>
                                Estado: {session.authStateType}
                            </span>
                        )}
                    </div>
                )}

                {error && (
                    <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C', padding: '8px 12px', borderRadius: '8px', marginBottom: '10px', fontSize: '13px' }}>
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmitCreds} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                    <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="usuario@sena.edu.co"
                        style={{ flex: 1, minWidth: '200px', padding: '8px 10px', borderRadius: '6px', border: '1px solid #CBD5E1' }}
                    />
                    <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={session.hasSavedPassword ? 'Contraseña guardada (escriba para cambiarla)' : 'Contraseña Microsoft 365'}
                        style={{ flex: 1, minWidth: '180px', padding: '8px 10px', borderRadius: '6px', border: '1px solid #CBD5E1' }}
                    />
                    <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: 'auto', padding: '8px 16px' }}>
                        {busy ? 'Enviando...' : 'Guardar y entrar'}
                    </button>
                </form>

                {session.hasSavedPassword && (
                    <div style={{ fontSize: '11.5px', color: '#065F46', fontWeight: 700, marginBottom: '8px' }}>
                        ✓ Contraseña guardada en el servidor — deje el campo vacío para reutilizarla o escriba una nueva para actualizarla.
                    </div>
                )}

                {session.needsOtp && (
                    <form onSubmit={handleSubmitOtp} style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '10px', background: '#EFF6FF', border: '1px solid #93C5FD', padding: '8px 12px', borderRadius: '8px' }}>
                        <strong style={{ fontSize: '12px', color: '#0C2146' }}>Código 6 dígitos Authenticator:</strong>
                        <input
                            type="text"
                            inputMode="numeric"
                            maxLength={8}
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value)}
                            placeholder="123456"
                            style={{ width: '130px', padding: '6px 10px', borderRadius: '6px', border: '1px solid #3B82F6', fontWeight: 700, letterSpacing: '2px' }}
                        />
                        <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: 'auto', padding: '6px 14px', fontSize: '12px' }}>
                            Validar código
                        </button>
                    </form>
                )}

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px', alignItems: 'center' }}>
                    <button type="button" className="btn-config" disabled={busy} onClick={handleResendMfa}>
                        <RefreshCw size={13} /> Reenviar número al celular / Cambiar método MFA
                    </button>
                    <button type="button" className="btn-config" disabled={busy} onClick={handleResetSession} style={{ borderColor: '#B91C1C', color: '#B91C1C' }}>
                        <Square size={12} /> Reiniciar sesión M365 limpia
                    </button>
                    <form onSubmit={handleDirectType} style={{ display: 'flex', gap: '6px', marginLeft: 'auto', flexWrap: 'wrap' }}>
                        <input
                            type="text"
                            value={manualText}
                            onChange={(e) => setManualText(e.target.value)}
                            placeholder="Texto directo al visor..."
                            style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px', width: '170px' }}
                        />
                        <button type="submit" className="btn-config" disabled={busy || !manualText}>
                            Escribir texto directo en pantalla
                        </button>
                    </form>
                </div>

                <div style={{ border: '1px solid #CBD5E1', borderRadius: '8px', overflow: 'hidden', background: '#0F172A', minHeight: '300px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {frame ? (
                        <img
                            src={frame}
                            alt="Visor Microsoft 365"
                            onClick={handleImageClick}
                            style={{ width: '100%', display: 'block', cursor: 'crosshair' }}
                            title="Haga clic sobre la imagen para interactuar remotamente"
                        />
                    ) : (
                        <span style={{ color: '#94A3B8', fontSize: '13px' }}>
                            {busy ? 'Iniciando navegador Microsoft 365...' : 'Esperando vista previa de la sesión...'}
                        </span>
                    )}
                </div>

                {Array.isArray(session.logs) && session.logs.length > 0 && (
                    <div style={{ marginTop: '10px', maxHeight: '110px', overflowY: 'auto', background: '#0F172A', color: '#E2E8F0', fontSize: '10.5px', fontFamily: 'monospace', padding: '6px 10px', borderRadius: '6px' }}>
                        {session.logs.slice(-10).map((line, idx) => (
                            <div key={idx}>{line}</div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

function OneDriveSettings() {
    const [storagePath, setStoragePath] = useState('');
    const [dependencies, setDependencies] = useState([]);
    const [trdData, setTrdData] = useState({});
    const [loading, setLoading] = useState(true);
    const [loadingTrd, setLoadingTrd] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState({ text: '', type: '' });

    // Multi-SharePoint Custody State
    const [targets, setTargets] = useState([]);
    const [targetDrafts, setTargetDrafts] = useState({});
    const [savingTargetId, setSavingTargetId] = useState(null);
    const [authTarget, setAuthTarget] = useState(null);
    const [logsModal, setLogsModal] = useState(null); // { target, logs }
    const [showAddTarget, setShowAddTarget] = useState(false);
    const [newTarget, setNewTarget] = useState({ regional_code: '68', center_code: '', name: '', library_url: '', base_folder: '', include_db_backup: 0 });

    // Hierarchy Editor State
    const [editingItem, setEditingItem] = useState(null);
    const [tempHierarchy, setTempHierarchy] = useState([]);

    const authHeaders = () => {
        const token = localStorage.getItem('token');
        return token ? { Authorization: `Bearer ${token}` } : {};
    };

    const baseOptions = [
        { value: 'reg', label: 'Código Regional' },
        { value: 'ctr', label: 'Código Centro' },
        { value: 'dep', label: 'Código Dependencia (Sola)' },
        { value: 'dep_conc', label: 'Código Dependencia (Concatenada)' },
        { value: 'ser', label: 'Código Serie' },
        { value: 'ser_name', label: 'Nombre Serie' },
        { value: 'ser_conc', label: 'Código Serie (Concatenada)' },
        { value: 'sub', label: 'Código Subserie' },
        { value: 'sub_name', label: 'Nombre Subserie' },
        { value: 'sub_conc', label: 'Código Subserie (Concatenada)' },
        { value: 'typ_val', label: 'Valor del Tipo (OnBase/AES)' },
        { value: 'meta_1', label: 'Valor 1' },
        { value: 'meta_2', label: 'Valor 2' },
        { value: 'meta_3', label: 'Valor 3' },
        { value: 'meta_4', label: 'Valor 4' },
        { value: 'meta_5', label: 'Valor 5' },
        { value: 'meta_6', label: 'Valor 6' },
        { value: 'meta_7', label: 'Valor 7' },
        { value: 'meta_8', label: 'Valor 8' }
    ];

    const getOptions = () => baseOptions;

    const fetchTargets = useCallback(async () => {
        try {
            const res = await axios.get('/api/sharepoint-custody/targets', { headers: authHeaders() });
            const list = res.data.data || [];
            setTargets(list);
            setTargetDrafts((prev) => {
                const next = { ...prev };
                for (const t of list) {
                    if (!next[t.id]) {
                        next[t.id] = {
                            library_url: t.library_url || '',
                            base_folder: t.base_folder || '',
                            include_db_backup: Number(t.include_db_backup) === 1,
                            enabled: Number(t.enabled) === 1
                        };
                    }
                }
                return next;
            });
        } catch (err) {
            console.error('Error fetching SharePoint custody targets:', err);
        }
    }, []);

    const fetchSettings = async () => {
        setLoading(true);
        try {
            const pathRes = await axios.get('/api/settings/storage_path', { headers: authHeaders() });
            setStoragePath(pathRes.data.value || '');
        } catch (err) {
            console.error('Error fetching settings:', err);
            setMessage({ text: 'Error al cargar la ruta base', type: 'error' });
        } finally {
            setLoading(false);
        }
    };

    const fetchTrds = async () => {
        setLoadingTrd(true);
        try {
            const opts = { headers: authHeaders() };
            const orgRes = await axios.get('/api/organization', opts);
            const deps = orgRes.data.data || [];
            setDependencies(deps);

            const trdMap = {};
            for (const dep of deps) {
                try {
                    const trdRes = await axios.get(`/api/trd/${dep.id}`, opts);
                    trdMap[dep.id] = trdRes.data;
                } catch (e) {
                    console.error(`Error fetching TRD for dep ${dep.id}:`, e);
                }
            }
            setTrdData(trdMap);
        } catch (err) {
            console.error('Error fetching TRD info:', err);
        } finally {
            setLoadingTrd(false);
        }
    };

    useEffect(() => {
        fetchSettings();
        fetchTargets();
        fetchTrds();
    }, [fetchTargets]);

    // Refrescar automáticamente mientras exista algún job corriendo
    useEffect(() => {
        const anyRunning = targets.some((t) => t.job?.status === 'running');
        if (!anyRunning) return;
        const timer = setInterval(() => {
            if (!document.hidden) fetchTargets();
        }, 2500);
        return () => clearInterval(timer);
    }, [targets, fetchTargets]);

    const handleSessionUpdate = useCallback((targetId, session) => {
        setTargets((prev) => prev.map((t) => (t.id === targetId ? { ...t, session } : t)));
    }, []);

    const handleDraftChange = (id, patch) => {
        setTargetDrafts((prev) => ({
            ...prev,
            [id]: { ...(prev[id] || {}), ...patch }
        }));
    };

    const handleSaveTarget = async (target) => {
        const draft = targetDrafts[target.id] || {};
        setSavingTargetId(target.id);
        setMessage({ text: '', type: '' });
        try {
            await axios.put(`/api/sharepoint-custody/targets/${target.id}`, {
                library_url: draft.library_url,
                base_folder: draft.base_folder,
                include_db_backup: draft.include_db_backup ? 1 : 0,
                enabled: draft.enabled ? 1 : 0,
                transfer_mode: 'copy'
            }, { headers: authHeaders() });
            setMessage({ text: `Configuración guardada para ${target.name}`, type: 'success' });
            await fetchTargets();
        } catch (err) {
            setMessage({ text: err.response?.data?.error || 'Error guardando destino SharePoint', type: 'error' });
        } finally {
            setSavingTargetId(null);
        }
    };

    const handleCreateTarget = async (e) => {
        e.preventDefault();
        try {
            await axios.post('/api/sharepoint-custody/targets', {
                ...newTarget,
                transfer_mode: 'copy',
                enabled: newTarget.library_url ? 1 : 0
            }, { headers: authHeaders() });
            setShowAddTarget(false);
            setNewTarget({ regional_code: '68', center_code: '', name: '', library_url: '', base_folder: '', include_db_backup: 0 });
            await fetchTargets();
        } catch (err) {
            setMessage({ text: err.response?.data?.error || 'Error creando destino SharePoint', type: 'error' });
        }
    };

    const handleStartJob = async (target, endpoint) => {
        try {
            await axios.post(`/api/sharepoint-custody/targets/${target.id}/${endpoint}`, {}, { headers: authHeaders() });
            await fetchTargets();
        } catch (err) {
            setMessage({ text: err.response?.data?.error || 'No se pudo iniciar la copia', type: 'error' });
        }
    };

    const handleCancelJob = async (target) => {
        try {
            await axios.post(`/api/sharepoint-custody/targets/${target.id}/job/cancel`, {}, { headers: authHeaders() });
            await fetchTargets();
        } catch (_) {}
    };

    const handleOpenLogs = async (target) => {
        try {
            const res = await axios.get(`/api/sharepoint-custody/targets/${target.id}/logs?limit=80`, { headers: authHeaders() });
            setLogsModal({ target, logs: res.data.data || [] });
        } catch (err) {
            setMessage({ text: 'Error cargando historial de copias', type: 'error' });
        }
    };

    const startEditing = (type, item) => {
        const defaultHierarchy = [
            { id: '1', type: 'reg', label: 'Código Regional' },
            { id: '2', type: 'ctr', label: 'Código Centro' },
            { id: '3', type: 'dep', label: 'Código Dependencia' },
            { id: '4', type: 'ser', label: 'Código Serie' },
            { id: '5', type: 'sub', label: 'Código Subserie' },
            { id: '6', type: 'meta_1', label: 'Valor 1' },
            { id: '7', type: 'meta_2', label: 'Valor 2' }
        ];
        setEditingItem({ type, id: item.id, name: item.name || item.code });
        setTempHierarchy(item.folder_hierarchy || defaultHierarchy);
    };

    const addLevel = () => {
        const newId = (tempHierarchy.length + 1).toString();
        const firstMeta = getOptions().find((o) => o.value === 'meta_1');
        setTempHierarchy([...tempHierarchy, { id: newId, type: 'meta_1', label: firstMeta.label }]);
    };

    const removeLevel = (id) => setTempHierarchy(tempHierarchy.filter((item) => item.id !== id));

    const updateLevelType = (id, type) => {
        const option = getOptions().find((o) => o.value === type);
        setTempHierarchy(tempHierarchy.map((item) => (item.id === id ? { ...item, type, label: option.label } : item)));
    };

    const saveHierarchy = async () => {
        setSaving(true);
        try {
            await axios.post('/api/trd/hierarchy', {
                type: editingItem.type,
                id: editingItem.id,
                hierarchy: tempHierarchy
            }, { headers: authHeaders() });
            setMessage({ text: 'Configuración de carpetas guardada correctamente', type: 'success' });
            setEditingItem(null);
            fetchTrds();
        } catch (err) {
            setMessage({ text: `Error al guardar: ${err.response?.data?.error || err.message}`, type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    const handleSavePath = async (e) => {
        e.preventDefault();
        setSaving(true);
        setMessage({ text: '', type: '' });
        try {
            await axios.post('/api/settings', { key: 'storage_path', value: storagePath }, { headers: authHeaders() });
            setMessage({ text: 'Ruta del repositorio guardada exitosamente', type: 'success' });
        } catch (err) {
            setMessage({ text: 'Error al guardar la ruta', type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    const fmtDate = (v) => {
        if (!v) return 'Nunca';
        const d = new Date(v);
        if (Number.isNaN(d.getTime())) return String(v);
        return d.toLocaleString('es-CO', { timeZone: 'America/Bogota' });
    };

    const fmtEta = (sec) => {
        if (!sec || sec <= 0) return '';
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = Math.floor(sec % 60);
        if (h > 0) return `${h}h ${m}m`;
        if (m > 0) return `${m}m ${s}s`;
        return `${s}s`;
    };

    if (loading) return <div className="p-4">Cargando configuración de almacenamiento y SharePoint...</div>;

    return (
        <div className="settings-container">
            <style>{`
                .hierarchy-builder-overlay {
                    position: fixed;
                    top: 0; left: 0; right: 0; bottom: 0;
                    background: rgba(0,0,0,0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 1000;
                    backdrop-filter: blur(4px);
                }
                .hierarchy-modal {
                    background: white;
                    padding: 30px;
                    border-radius: 12px;
                    width: 100%;
                    max-width: 650px;
                    box-shadow: 0 10px 25px rgba(0,0,0,0.2);
                    max-height: 90vh;
                    overflow-y: auto;
                }
                .btn-config {
                    background: #f0f4f8;
                    color: #1976d2;
                    border: 1px solid #1976d2;
                    padding: 6px 12px;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 13px;
                    display: flex;
                    align-items: center;
                    gap: 5px;
                    transition: all 0.2s;
                }
                .btn-config:hover { background: #1976d2; color: white; }
                .hierarchy-summary { font-size: 11px; color: #666; margin-top: 4px; display: block; font-style: italic; }
                .level-item {
                    display: flex; align-items: center; gap: 10px; margin-bottom: 10px;
                    background: #f8f9fa; padding: 10px; border-radius: 6px; border-left: 4px solid #ff9800;
                }
                .sp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 18px; margin-bottom: 28px; }
                .sp-card { background: #fff; border: 1px solid #cbd5e1; border-top: 4px solid #003893; border-radius: 12px; padding: 18px; box-shadow: 0 2px 8px rgba(15,23,42,0.06); }
                .sp-card.pending { border-top-color: #f59e0b; }
                .sp-kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0; }
                .sp-kpi { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px; text-align: center; }
                .sp-kpi-num { font-size: 17px; font-weight: 800; color: #0c2146; }
                .sp-kpi-lbl { font-size: 10.5px; color: #64748b; font-weight: 600; }
            `}</style>

            <div className="module-hero">
                <div className="module-hero-inner">
                    <div style={{ minWidth: 0 }}>
                        <h1 style={{ margin: 0, color: '#FFFFFF', fontSize: '22px', fontWeight: 800 }}>
                            Almacenamiento, Custodia SharePoint y Carpetas TRD
                        </h1>
                        <p style={{ margin: '4px 0 0', color: 'rgba(226, 232, 240, 0.88)', fontSize: '12.5px' }}>
                            Gestione la ruta local, la copia de custodia aislada por Centro / Dirección Regional en SharePoint y los respaldos de la base de datos.
                        </p>
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            {message.text && (
                <div className={`status ${message.type}`} style={{ marginBottom: '16px', padding: '10px 14px', borderRadius: '8px' }}>
                    {message.text}
                </div>
            )}

            {/* ── SECCIÓN MULTI-SHAREPOINT DE CUSTODIA ── */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <CloudUpload size={24} color="#003893" />
                    <div>
                        <h3 style={{ margin: 0, color: '#0C2146' }}>Custodia en SharePoint por Centro / Dirección Regional</h3>
                        <small style={{ color: '#64748B' }}>
                            Cada SharePoint recibe únicamente los archivos de su propio código de centro (aislamiento estricto en modo <strong>Copia de custodia</strong>).
                        </small>
                    </div>
                </div>
                <button
                    type="button"
                    className="btn-config"
                    onClick={() => setShowAddTarget(true)}
                >
                    <Plus size={15} /> Agregar Centro SharePoint
                </button>
            </div>

            <div className="sp-grid">
                {targets.map((target) => {
                    const draft = targetDrafts[target.id] || {};
                    const hasUrl = Boolean(target.site_url || target.library_url);
                    const isResolved = Boolean(target.library_server_rel);
                    const isReady = target.session?.status === 'ready';
                    const isRunning = target.job?.status === 'running';
                    const pct = target.job && target.job.total > 0
                        ? Math.min(100, Math.round((target.job.processed / target.job.total) * 100))
                        : 0;

                    return (
                        <div key={target.id} className={`sp-card ${hasUrl ? '' : 'pending'}`}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                                <div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '4px' }}>
                                        <span style={{ fontSize: '10.5px', fontWeight: 800, background: '#0C2146', color: '#fff', padding: '2px 8px', borderRadius: '999px' }}>
                                            {target.center_code === '1010' ? 'DIRECCIÓN REGIONAL' : 'CENTRO DE FORMACIÓN'} · {target.regional_code}/{target.center_code}
                                        </span>
                                        <span style={{ fontSize: '10.5px', fontWeight: 700, background: hasUrl ? '#DBEAFE' : '#FEF3C7', color: hasUrl ? '#1D4ED8' : '#92400E', padding: '2px 8px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                            {hasUrl ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                                            {hasUrl ? 'Configurado' : 'Pendiente de enlace'}
                                        </span>
                                        {Number(target.include_db_backup) === 1 && (
                                            <span style={{ fontSize: '10.5px', fontWeight: 700, background: '#ECFDF5', color: '#065F46', border: '1px solid #A7F3D0', padding: '2px 8px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                <Database size={11} /> Incluye Respaldo BD
                                            </span>
                                        )}
                                    </div>
                                    <h4 style={{ margin: '4px 0 2px', color: '#0F172A', fontSize: '15px' }}>{target.name}</h4>
                                    <small style={{ color: '#64748B' }}>
                                        <ShieldCheck size={12} style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                                        Solo archivos del código <strong>{target.center_code}</strong> · Modo: <strong>Copia de custodia</strong>
                                    </small>
                                </div>
                                <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '3px 8px', borderRadius: '6px', background: isReady ? '#DCFCE7' : '#F1F5F9', color: isReady ? '#166534' : '#475569' }}>
                                    {isReady ? 'M365 Conectado' : 'Sin sesión'}
                                </span>
                            </div>

                            <div className="sp-kpi-row">
                                <div className="sp-kpi">
                                    <div className="sp-kpi-num">{target.total_docs ?? 0}</div>
                                    <div className="sp-kpi-lbl">Total archivos</div>
                                </div>
                                <div className="sp-kpi">
                                    <div className="sp-kpi-num" style={{ color: '#166534' }}>{target.synced_docs ?? 0}</div>
                                    <div className="sp-kpi-lbl">Copiados</div>
                                </div>
                                <div className="sp-kpi">
                                    <div className="sp-kpi-num" style={{ color: '#B45309' }}>{target.pending_docs ?? 0}</div>
                                    <div className="sp-kpi-lbl">Pendientes</div>
                                </div>
                                <div className="sp-kpi">
                                    <div className="sp-kpi-num" style={{ color: target.error_logs > 0 ? '#B91C1C' : '#475569' }}>{target.error_logs ?? 0}</div>
                                    <div className="sp-kpi-lbl">Errores log</div>
                                </div>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                                <div>
                                    <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        <Link2 size={13} /> URL de la biblioteca SharePoint
                                    </label>
                                    <input
                                        type="url"
                                        value={draft.library_url ?? ''}
                                        onChange={(e) => handleDraftChange(target.id, { library_url: e.target.value })}
                                        placeholder="https://sena4.sharepoint.com/teams/.../Forms/AllItems.aspx"
                                        style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px', marginTop: '3px', boxSizing: 'border-box' }}
                                    />
                                    <div style={{ fontSize: '11px', color: isResolved ? '#065F46' : '#92400E', marginTop: '3px', fontWeight: 600 }}>
                                        {isResolved
                                            ? `✓ Carpeta destino resuelta: ${target.library_server_rel}${draft.base_folder ? `/${draft.base_folder}/Archivos_TRD` : ''}`
                                            : (hasUrl ? '⏳ Enlace compartido detectado — se resolverá automáticamente al conectar Microsoft 365.' : '')}
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                                    <div style={{ flex: 1, minWidth: '160px' }}>
                                        <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155' }}>Subcarpeta opcional (vacío = directo en el enlace)</label>
                                        <input
                                            type="text"
                                            value={draft.base_folder ?? ''}
                                            onChange={(e) => handleDraftChange(target.id, { base_folder: e.target.value })}
                                            placeholder="Vacío = copiar carpetas directo en el enlace"
                                            style={{ width: '100%', padding: '6px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px', marginTop: '3px', boxSizing: 'border-box' }}
                                        />
                                    </div>
                                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: '#334155', cursor: 'pointer', marginTop: '16px' }}>
                                        <input
                                            type="checkbox"
                                            checked={Boolean(draft.include_db_backup)}
                                            onChange={(e) => handleDraftChange(target.id, { include_db_backup: e.target.checked })}
                                        />
                                        Respaldar BD
                                    </label>
                                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: '#334155', cursor: 'pointer', marginTop: '16px' }}>
                                        <input
                                            type="checkbox"
                                            checked={Boolean(draft.enabled)}
                                            onChange={(e) => handleDraftChange(target.id, { enabled: e.target.checked })}
                                        />
                                        Habilitado
                                    </label>
                                </div>
                            </div>

                            <div style={{ fontSize: '11px', color: '#64748B', marginTop: '8px' }}>
                                Última copia archivos: <strong>{fmtDate(target.last_sync_at)}</strong>
                                {Number(target.include_db_backup) === 1 && (
                                    <> · Último respaldo BD: <strong>{fmtDate(target.last_db_backup_at)}</strong></>
                                )}
                            </div>

                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #E2E8F0' }}>
                                <button
                                    type="button"
                                    className="btn-config"
                                    onClick={() => handleSaveTarget(target)}
                                    disabled={savingTargetId === target.id}
                                >
                                    <Save size={14} /> {savingTargetId === target.id ? 'Guardando...' : 'Guardar'}
                                </button>
                                <button
                                    type="button"
                                    className="btn-config"
                                    style={{ borderColor: '#0C2146', color: '#0C2146' }}
                                    disabled={!hasUrl}
                                    onClick={() => setAuthTarget(target)}
                                >
                                    <LogIn size={14} /> {isReady ? 'Revisar sesión M365' : 'Conectar Microsoft 365'}
                                </button>
                                <button
                                    type="button"
                                    className="btn-config"
                                    style={{ background: '#003893', color: '#fff', borderColor: '#003893' }}
                                    disabled={!hasUrl || !isReady || isRunning}
                                    onClick={() => handleStartJob(target, 'sync-files')}
                                >
                                    <Play size={13} /> Copiar Archivos
                                </button>
                                {Number(target.include_db_backup) === 1 && (
                                    <button
                                        type="button"
                                        className="btn-config"
                                        style={{ background: '#065F46', color: '#fff', borderColor: '#065F46' }}
                                        disabled={!hasUrl || !isReady || isRunning}
                                        onClick={() => handleStartJob(target, 'backup-db')}
                                    >
                                        <Database size={13} /> Respaldar BD
                                    </button>
                                )}
                                {Number(target.include_db_backup) === 1 && (
                                    <button
                                        type="button"
                                        className="btn-config"
                                        style={{ background: '#1D4ED8', color: '#fff', borderColor: '#1D4ED8' }}
                                        disabled={!hasUrl || !isReady || isRunning}
                                        onClick={() => handleStartJob(target, 'sync-all')}
                                    >
                                        <CloudUpload size={13} /> Copiar Todo (Archivos + BD)
                                    </button>
                                )}
                                {isRunning && (
                                    <button
                                        type="button"
                                        className="btn-config"
                                        style={{ background: '#FEF2F2', color: '#B91C1C', borderColor: '#FCA5A5' }}
                                        onClick={() => handleCancelJob(target)}
                                    >
                                        <Square size={12} /> Cancelar
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="btn-config"
                                    style={{ marginLeft: 'auto', borderColor: '#94A3B8', color: '#475569' }}
                                    onClick={() => handleOpenLogs(target)}
                                >
                                    <History size={14} /> Historial
                                </button>
                            </div>

                            {target.job && (
                                <div style={{ marginTop: '12px', background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '10px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, color: '#0C2146' }}>
                                        <span>{target.job.currentItem || target.job.status}</span>
                                        <span>{pct}%</span>
                                    </div>
                                    <div style={{ width: '100%', height: '8px', background: '#E2E8F0', borderRadius: '999px', overflow: 'hidden', margin: '6px 0' }}>
                                        <div style={{ width: `${pct}%`, height: '100%', background: target.job.status === 'error' ? '#CE1126' : '#003893', transition: 'width 0.3s ease' }} />
                                    </div>
                                    <div style={{ fontSize: '11px', color: '#475569' }}>
                                        Procesados: {target.job.processed}/{target.job.total} · Copiados: {target.job.transferred}
                                        {target.job.bytesTransferred > 0 && (
                                            <> ({(target.job.bytesTransferred / (1024 * 1024)).toFixed(1)} MB)</>
                                        )}
                                        {' '}· Sin cambios: {target.job.skipped} · Errores: {target.job.errors}
                                        {target.job.status === 'running' && target.job.filesPerSec > 0 && (
                                            <> · Vel: <strong>{target.job.filesPerSec} arch/s</strong>{target.job.etaSeconds > 0 ? ` · ETA: ${fmtEta(target.job.etaSeconds)}` : ''}</>
                                        )}
                                    </div>
                                    {Array.isArray(target.job.logs) && target.job.logs.length > 0 && (
                                        <div style={{ marginTop: '6px', maxHeight: '110px', overflowY: 'auto', background: '#0F172A', color: '#E2E8F0', fontSize: '10.5px', fontFamily: 'monospace', padding: '6px 8px', borderRadius: '6px' }}>
                                            {target.job.logs.slice(-12).map((line, i) => (
                                                <div key={i}>{line}</div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            <form onSubmit={handleSavePath}>
                <div className="card" style={{ maxWidth: '600px', marginBottom: '30px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '15px' }}>
                        <HardDrive size={24} color="#1976d2" />
                        <h3 style={{ margin: 0 }}>Ruta del Repositorio Local</h3>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label>Ruta Base (Servidor / OneDrive)</label>
                        <div style={{ display: 'flex', gap: '10px' }}>
                            <input
                                type="text"
                                value={storagePath}
                                onChange={(e) => setStoragePath(e.target.value)}
                                placeholder="/mnt/almacen"
                                required
                                style={{ flex: 1 }}
                            />
                            <button type="submit" className="btn btn-primary" disabled={saving} style={{ width: 'auto' }}>
                                <Save size={18} />
                            </button>
                        </div>
                        <small style={{ color: '#666' }}>Ruta base donde se crean las subcarpetas dinámicas.</small>
                    </div>
                </div>
            </form>

            {/* TRD Visualization & Config */}
            <div className="trd-visualization">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '15px' }}>
                    <RefreshCw size={24} color="#1D4ED8" className={loadingTrd ? 'spin' : ''} />
                    <h3 style={{ margin: 0 }}>Estructura TRD y Configuración de Carpetas</h3>
                </div>

                {loadingTrd ? (
                    <p>Cargando listado de TRDs...</p>
                ) : (
                    <div className="trd-table-container">
                        {dependencies.map((dep) => (
                            <div key={dep.id} className="dependency-section" style={{ marginBottom: '25px', background: '#fff', padding: '15px', borderRadius: '8px', border: '1px solid #ddd' }}>
                                <h4 style={{ color: '#1976d2', borderBottom: '2px solid #1976d2', paddingBottom: '5px' }}>
                                    Dependencia: {dep.subsection_code || dep.section_code} - {dep.subsection_name || dep.section_name}
                                </h4>

                                <div style={{ marginTop: '10px' }}>
                                    {trdData[dep.id] && trdData[dep.id].length > 0 ? (
                                        <table className="trd-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                                            <thead>
                                                <tr style={{ background: '#f5f5f5', textAlign: 'left' }}>
                                                    <th style={{ padding: '10px', border: '1px solid #eee' }}>Serie</th>
                                                    <th style={{ padding: '10px', border: '1px solid #eee' }}>Subserie</th>
                                                    <th style={{ padding: '10px', border: '1px solid #eee', width: '250px' }}>Configuración Carpeta</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {trdData[dep.id].map((series) => (
                                                    series.subseries && series.subseries.length > 0 ? (
                                                        series.subseries.map((sub, idx) => (
                                                            <tr key={`${series.id}-${sub.id}`}>
                                                                {idx === 0 && (
                                                                    <td rowSpan={series.subseries.length} style={{ padding: '10px', border: '1px solid #eee', verticalAlign: 'top' }}>
                                                                        <div style={{ fontWeight: 'bold' }}>{series.code}</div>
                                                                        <div style={{ fontSize: '12px' }}>{series.name}</div>
                                                                    </td>
                                                                )}
                                                                <td style={{ padding: '10px', border: '1px solid #eee' }}>
                                                                    <div style={{ fontWeight: 'bold' }}>{sub.code}</div>
                                                                    <div style={{ fontSize: '12px' }}>{sub.name}</div>
                                                                </td>
                                                                <td style={{ padding: '10px', border: '1px solid #eee' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '5px' }}>
                                                                        <button className="btn-config" onClick={() => startEditing('subseries', sub)}>
                                                                            <Folder size={16} /> Configurar Niveles
                                                                        </button>
                                                                        {sub.folder_hierarchy ? (
                                                                            <span style={{ fontSize: '11px', background: '#EFF6FF', color: '#0C2146', padding: '2px 8px', borderRadius: '12px', border: '1px solid #0C2146', fontWeight: 'bold' }}>Configurado</span>
                                                                        ) : (
                                                                            <span style={{ fontSize: '11px', background: '#fff3e0', color: '#ef6c00', padding: '2px 8px', borderRadius: '12px', border: '1px solid #ef6c00', fontWeight: 'bold' }}>Pendiente</span>
                                                                        )}
                                                                    </div>
                                                                    {sub.folder_hierarchy && (
                                                                        <span className="hierarchy-summary">Estructura: {sub.folder_hierarchy.map((h) => h.label).join(' > ')}</span>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        ))
                                                    ) : (
                                                        <tr key={series.id}>
                                                            <td style={{ padding: '10px', border: '1px solid #eee' }}>
                                                                <div style={{ fontWeight: 'bold' }}>{series.code}</div>
                                                                <div style={{ fontSize: '12px' }}>{series.name}</div>
                                                            </td>
                                                            <td style={{ padding: '10px', border: '1px solid #eee', color: '#888' }}>(Serie Simple)</td>
                                                            <td style={{ padding: '10px', border: '1px solid #eee' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '5px' }}>
                                                                    <button className="btn-config" onClick={() => startEditing('series', series)}>
                                                                        <Folder size={16} /> Configurar Niveles
                                                                    </button>
                                                                    {series.folder_hierarchy ? (
                                                                        <span style={{ fontSize: '11px', background: '#EFF6FF', color: '#0C2146', padding: '2px 8px', borderRadius: '12px', border: '1px solid #0C2146', fontWeight: 'bold' }}>Configurado</span>
                                                                    ) : (
                                                                        <span style={{ fontSize: '11px', background: '#fff3e0', color: '#ef6c00', padding: '2px 8px', borderRadius: '12px', border: '1px solid #ef6c00', fontWeight: 'bold' }}>Pendiente</span>
                                                                    )}
                                                                </div>
                                                                {series.folder_hierarchy && (
                                                                    <span className="hierarchy-summary">Estructura: {series.folder_hierarchy.map((h) => h.label).join(' > ')}</span>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    )
                                                ))}
                                            </tbody>
                                        </table>
                                    ) : (
                                        <p className="text-muted">No hay series configuradas para esta dependencia.</p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {authTarget && (
                <SharePointAuthModal
                    target={authTarget}
                    onClose={() => { setAuthTarget(null); fetchTargets(); }}
                    onSessionUpdate={handleSessionUpdate}
                />
            )}

            {showAddTarget && (
                <div className="hierarchy-builder-overlay">
                    <div className="hierarchy-modal" style={{ maxWidth: '520px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                            <h3 style={{ margin: 0 }}>Agregar SharePoint de Centro</h3>
                            <button onClick={() => setShowAddTarget(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
                        </div>
                        <form onSubmit={handleCreateTarget} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                <div>
                                    <label style={{ fontSize: '12px', fontWeight: 700 }}>Código Regional</label>
                                    <input type="text" value={newTarget.regional_code} onChange={(e) => setNewTarget({ ...newTarget, regional_code: e.target.value })} required style={{ width: '100%', padding: '7px', border: '1px solid #CBD5E1', borderRadius: '6px' }} />
                                </div>
                                <div>
                                    <label style={{ fontSize: '12px', fontWeight: 700 }}>Código Centro *</label>
                                    <input type="text" value={newTarget.center_code} onChange={(e) => setNewTarget({ ...newTarget, center_code: e.target.value })} placeholder="Ej: 9225" required style={{ width: '100%', padding: '7px', border: '1px solid #CBD5E1', borderRadius: '6px' }} />
                                </div>
                            </div>
                            <div>
                                <label style={{ fontSize: '12px', fontWeight: 700 }}>Nombre *</label>
                                <input type="text" value={newTarget.name} onChange={(e) => setNewTarget({ ...newTarget, name: e.target.value })} required style={{ width: '100%', padding: '7px', border: '1px solid #CBD5E1', borderRadius: '6px' }} />
                            </div>
                            <div>
                                <label style={{ fontSize: '12px', fontWeight: 700 }}>URL Biblioteca SharePoint (opcional)</label>
                                <input type="url" value={newTarget.library_url} onChange={(e) => setNewTarget({ ...newTarget, library_url: e.target.value })} style={{ width: '100%', padding: '7px', border: '1px solid #CBD5E1', borderRadius: '6px' }} />
                            </div>
                            <div>
                                <label style={{ fontSize: '12px', fontWeight: 700 }}>Carpeta Base</label>
                                <input type="text" value={newTarget.base_folder} onChange={(e) => setNewTarget({ ...newTarget, base_folder: e.target.value })} placeholder="Custodia_Centro" style={{ width: '100%', padding: '7px', border: '1px solid #CBD5E1', borderRadius: '6px' }} />
                            </div>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 600 }}>
                                <input type="checkbox" checked={Boolean(newTarget.include_db_backup)} onChange={(e) => setNewTarget({ ...newTarget, include_db_backup: e.target.checked ? 1 : 0 })} />
                                Incluir respaldo de Base de Datos en este SharePoint
                            </label>
                            <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
                                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>Crear Destino</button>
                                <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setShowAddTarget(false)}>Cancelar</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {logsModal && (
                <div className="hierarchy-builder-overlay">
                    <div className="hierarchy-modal" style={{ maxWidth: '880px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                            <h3 style={{ margin: 0 }}>Historial de Copias · {logsModal.target.name}</h3>
                            <button onClick={() => setLogsModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
                        </div>
                        {logsModal.logs.length === 0 ? (
                            <p style={{ color: '#64748B' }}>Aún no hay registros de copia para este SharePoint.</p>
                        ) : (
                            <div style={{ overflowX: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                    <thead>
                                        <tr style={{ background: '#F1F5F9', textAlign: 'left' }}>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Fecha</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Tipo</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Archivo</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Estado</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Detalle</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {logsModal.logs.map((l) => (
                                            <tr key={l.id}>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', whiteSpace: 'nowrap' }}>{fmtDate(l.transferred_at)}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{l.transfer_kind === 'db_backup' ? 'Respaldo BD' : 'Documento'}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{l.filename || l.local_path}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', fontWeight: 700, color: l.status === 'error' ? '#B91C1C' : '#166534' }}>{l.status}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{l.error_message || l.remote_path}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Hierarchy Editor Modal */}
            {editingItem && (
                <div className="hierarchy-builder-overlay">
                    <div className="hierarchy-modal">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                            <Folder size={28} color="#ff9800" />
                            <h3 style={{ margin: 0 }}>Configuración de Carpeta</h3>
                        </div>
                        <p style={{ marginBottom: '20px', fontSize: '14px', color: '#666' }}>
                            Configure la estructura de carpetas para:
                            <strong style={{ color: '#333', display: 'block', marginTop: '5px' }}>{editingItem.name}</strong>
                        </p>
                        <div style={{ marginBottom: '10px' }}>
                            <h4 style={{ fontSize: '14px', marginBottom: '10px', color: '#1976d2' }}>Niveles de Carpeta</h4>
                            <div className="levels-container">
                                {tempHierarchy.map((level, index) => (
                                    <div key={level.id} className="level-item">
                                        <span style={{ fontWeight: 'bold', minWidth: '70px' }}>Nivel {index + 1}:</span>
                                        <select
                                            value={level.type}
                                            onChange={(e) => updateLevelType(level.id, e.target.value)}
                                            style={{ flex: 1, padding: '8px', borderRadius: '4px', border: '1px solid #ccc' }}
                                        >
                                            {getOptions().map((opt) => (
                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                            ))}
                                        </select>
                                        <button className="btn-danger" onClick={() => removeLevel(level.id)} style={{ padding: '5px 10px' }}>&times;</button>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <button className="btn btn-secondary" onClick={addLevel} style={{ width: '100%', marginTop: '10px', border: '1px dashed #666', background: '#fff', color: '#666' }}>
                            + Agregar Nivel de Carpeta
                        </button>
                        <div style={{ borderTop: '1px solid #eee', marginTop: '25px', paddingTop: '20px', display: 'flex', gap: '15px' }}>
                            <button className="btn btn-primary" onClick={saveHierarchy} disabled={saving} style={{ flex: 1, padding: '12px' }}>
                                {saving ? 'Guardando...' : 'Guardar Todo'}
                            </button>
                            <button className="btn btn-secondary" onClick={() => setEditingItem(null)} style={{ flex: 1, padding: '12px' }}>
                                Cancelar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default OneDriveSettings;
