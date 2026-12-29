import { useState, useEffect, useRef, useMemo, Fragment } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import { Play, CheckCircle, CheckSquare, Clock, AlertCircle, FileText, Search, RefreshCw, Monitor, X, Globe, Settings as SettingsIcon, Save, Download, Trash, Database, Eye, EyeOff, Key, Lock, ChevronDown, ChevronRight, Maximize2, Columns2, Tv, Table2, LayoutGrid } from 'lucide-react';
import AesConfirmationsPanel from '../components/AesConfirmationsPanel';
import CargueAesLiveMonitor from '../components/CargueAesLiveMonitor';
import './CargueAes.css';

function CargueAes() {
    const currentUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
    const isAdmin = currentUser.role === 'admin' || currentUser.role === 'superadmin';
    const scopedDepKey = !isAdmin && Number(currentUser.organization_id) === 9 ? '681040' : null;
    const [hasModuleAccess, setHasModuleAccess] = useState(isAdmin ? true : null);
    const isAuthorized = isAdmin || hasModuleAccess === true;

    const [myCreds, setMyCreds] = useState({ loading: false, loaded: false, depName: 'Grupo de Promoción y Relaciones Corporativas', onbase_user: '', hasPassword: false });
    const [credsModalOpen, setCredsModalOpen] = useState(false);
    const [credsForm, setCredsForm] = useState({ onbase_user: '', onbase_pass: '' });
    const [showCredsPass, setShowCredsPass] = useState(false);
    const [savingCreds, setSavingCreds] = useState(false);
    const [credsError, setCredsError] = useState('');

    useEffect(() => {
        if (isAdmin) {
            setHasModuleAccess(true);
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const token = localStorage.getItem('token');
                const res = await axios.get(`/api/permissions/${currentUser.role || 'user'}`, {
                    headers: token ? { Authorization: `Bearer ${token}` } : {}
                });
                const rows = res.data?.data || [];
                const allowed = rows.some(p => p.module_id === 'cargue-aes' && Number(p.can_view) === 1);
                if (!cancelled) setHasModuleAccess(allowed);
            } catch {
                if (!cancelled) setHasModuleAccess(false);
            }
        })();
        return () => { cancelled = true; };
    }, [isAdmin, currentUser.role]);

    const [activeTab, setActiveTab] = useState('cargue'); // 'cargue' or 'creacion'
    const activeTabRef = useRef('cargue');
    const verifierDirtyRef = useRef(true);
    useEffect(() => { activeTabRef.current = activeTab; }, [activeTab]);
    const [cargueExpLimit, setCargueExpLimit] = useState(100);
    const [verifExpLimit, setVerifExpLimit] = useState(100);
    const [showLiveMonitor, setShowLiveMonitor] = useState(true);
    const [layoutMode, setLayoutMode] = useState('split'); // 'split' | 'live' | 'table'
    const [showBotDrawer, setShowBotDrawer] = useState(false);
    const [expandedExpedientes, setExpandedExpedientes] = useState([]);

    // Cargue AES State
    const [configDoc, setConfigDoc] = useState(null);
    const [editingModal, setEditingModal] = useState(false);
    const [modalEditFields, setModalEditFields] = useState({});
    const [editingCode, setEditingCode] = useState({});
    const [statusFilter, setStatusFilter] = useState(() => {
        const urlStatus = new URLSearchParams(window.location.search).get('status');
        return ['Todos', 'Pendiente', 'Cargado', 'SinCodigo'].includes(urlStatus) ? urlStatus : 'Pendiente';
    }); // 'Todos', 'Pendiente', 'Cargado'
    const [dependencyFilter, setDependencyFilter] = useState(scopedDepKey || 'all'); // 'all', '9224', '9224.4', '9224.2', '681040'
    const [subserieFilter, setSubserieFilter] = useState('all'); // 'all' o código de subserie documental TRD
    const [selectedOnBaseUser, setSelectedOnBaseUser] = useState(scopedDepKey || 'auto'); // 'auto', 'JRROZO', 'EDHERNANDEZM', 'luepitar', '681040'
    const [documents, setDocuments] = useState([]);
    const [loading, setLoading] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [logs, setLogs] = useState([]);
    const [automationLoading, setAutomationLoading] = useState(false);
    const [liveFrame, setLiveFrame] = useState(null);
    const [isMonitorExpanded, setIsMonitorExpanded] = useState(false);
    const [manualText, setManualText] = useState('');
    const [isInteracting, setIsInteracting] = useState(false);

    // ── ESTADO MULTI-BOT (BOTS CONCURRENTES POR DEPENDENCIA) ──
    const [activeMonitorBot, setActiveMonitorBot] = useState(scopedDepKey || '9224.4'); // '9224' | '9224.4' | '9224.2' | '681040'
    const activeMonitorBotRef = useRef(scopedDepKey || '9224.4');
    const statusFilterRef = useRef('Pendiente');
    const dependencyFilterRef = useRef(scopedDepKey || 'all');
    useEffect(() => { activeMonitorBotRef.current = activeMonitorBot; }, [activeMonitorBot]);
    useEffect(() => { statusFilterRef.current = statusFilter; }, [statusFilter]);
    useEffect(() => { dependencyFilterRef.current = dependencyFilter; }, [dependencyFilter]);
    const [mobileCarguePane, setMobileCarguePane] = useState('cola'); // 'cola' | 'monitor' (solo móvil)
    const [mosaicView, setMosaicView] = useState(false);
    const [frameTick, setFrameTick] = useState(Date.now());
    const pollIntervalRef = useRef(null);
    const lastProcessedTotalRef = useRef(0);
    const isMountedRef = useRef(true);
    const isStatusPollInFlightRef = useRef(false);
    const lastPendingRefreshAtRef = useRef(0);
    const statusPollErrorStreakRef = useRef(0);
    const pollSkipTicksRef = useRef(0);
    const [botsStatus, setBotsStatus] = useState({
        '9224': { botKey: '9224', label: 'Bot 1 · Subdirección (9224)', shortName: 'Subdirección', onbaseUser: 'TVILLAMIZARJ', running: false, completed: false, error: null, logs: [], totalDocs: 0, processedDocs: 0, currentStep: '', currentDocName: '', hasFrame: false, waitingForVerifier: false, stepStuckSeconds: 0, isBlocked: false },
        '9224.4': { botKey: '9224.4', label: 'Bot 2 · Formación (9224.4)', shortName: 'Formación', onbaseUser: 'EDHERNANDEZM', running: false, completed: false, error: null, logs: [], totalDocs: 0, processedDocs: 0, currentStep: '', currentDocName: '', hasFrame: false, waitingForVerifier: false, stepStuckSeconds: 0, isBlocked: false },
        '9224.2': { botKey: '9224.2', label: 'Bot 3 · Adm. Educativa (9224.2)', shortName: 'Adm. Educativa', onbaseUser: 'luepitar', running: false, completed: false, error: null, logs: [], totalDocs: 0, processedDocs: 0, currentStep: '', currentDocName: '', hasFrame: false, waitingForVerifier: false, stepStuckSeconds: 0, isBlocked: false },
        '681040': { botKey: '681040', label: 'Bot 5 · Relaciones Corporativas (681040)', shortName: 'Rel. Corporativas', onbaseUser: 'Sin configurar', running: false, completed: false, error: null, logs: [], totalDocs: 0, processedDocs: 0, currentStep: '', currentDocName: '', hasFrame: false, waitingForVerifier: false, stepStuckSeconds: 0, isBlocked: false },
        'VERIFICADOR': { botKey: 'VERIFICADOR', label: 'Bot 4 · Verificador OnBase (SGDEA Expediente)', shortName: 'Verificador OnBase', onbaseUser: 'AUDITOR-SGDEA', running: false, completed: false, error: null, logs: [], totalDocs: 0, processedDocs: 0, currentStep: '⏸️ En espera (listo para verificar 50% / 100%)', currentDocName: '', hasFrame: false, autoVerifyEnabled: true, stepStuckSeconds: 0, isBlocked: false }
    });
    const [systemAlerts, setSystemAlerts] = useState([]);
    const [autoVerifyEvery5Min, setAutoVerifyEvery5Min] = useState(true);
    const [verifyingExpCode, setVerifyingExpCode] = useState(null);
    const [liveVerification, setLiveVerification] = useState(null);
    const [recentVerifications, setRecentVerifications] = useState([]);
    const [showVerifierPanel, setShowVerifierPanel] = useState(true);
    const [unlockingBotKey, setUnlockingBotKey] = useState(null);
    const [alertModalOpen, setAlertModalOpen] = useState(false);
    const [savingAlertSettings, setSavingAlertSettings] = useState(false);
    const [testingAlert, setTestingAlert] = useState(false);
    const [alertSettingsForm, setAlertSettingsForm] = useState({
        onbase_alert_email: '',
        onbase_alert_ntfy_topic: 'sena-cimi-onbase-alertas',
        onbase_alert_telegram_token: '',
        onbase_alert_telegram_chat_id: '',
        onbase_watchdog_timeout_sec: '90',
        onbase_auto_verify_5min: 'true'
    });
    const seenAlertIdsRef = useRef(new Set());
    const prevVerifierRunningRef = useRef(false);
    const lastVerifierProcRef = useRef(0);

    // Sonido Web Audio API + Notificación nativa del navegador
    const playNotificationSound = (type = 'success') => {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            if (type === 'critical' || type === 'warning') {
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(520, ctx.currentTime);
                osc.frequency.setValueAtTime(360, ctx.currentTime + 0.18);
                osc.frequency.setValueAtTime(520, ctx.currentTime + 0.36);
                gain.gain.setValueAtTime(0.18, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);
                osc.start();
                osc.stop(ctx.currentTime + 0.65);
            } else {
                osc.type = 'sine';
                osc.frequency.setValueAtTime(587.33, ctx.currentTime);
                osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
                gain.gain.setValueAtTime(0.12, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
                osc.start();
                osc.stop(ctx.currentTime + 0.45);
            }
        } catch {}
    };

    const notifyIncomingAlerts = (incomingAlerts = []) => {
        if (!Array.isArray(incomingAlerts)) return;
        setSystemAlerts(incomingAlerts);
        incomingAlerts.forEach(al => {
            if (!al || !al.id || seenAlertIdsRef.current.has(al.id)) return;
            seenAlertIdsRef.current.add(al.id);
            playNotificationSound(al.level || 'info');
            try {
                if ('Notification' in window && Notification.permission === 'granted') {
                    new Notification(al.title || 'Aviso Sistema OnBase SENA', {
                        body: al.message || '',
                        tag: al.id
                    });
                }
            } catch {}
        });
    };

    // Estado dinámico de usuarios OnBase asignados a dependencias
    const [orgUsers, setOrgUsers] = useState({
        '9224': 'TVILLAMIZARJ',
        '9224.4': 'EDHERNANDEZM',
        '9224.2': 'luepitar',
        '681040': 'Sin configurar'
    });

    const fetchMyCredentials = async () => {
        if (!isAuthorized) return;
        setMyCreds(prev => ({ ...prev, loading: true }));
        try {
            const token = localStorage.getItem('token');
            const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
            const res = await axios.get('/api/automation/my-onbase-credentials', { headers: authHeaders });
            const d = res.data || {};
            setMyCreds({
                loading: false,
                loaded: true,
                depName: d.depName || 'Grupo de Promoción y Relaciones Corporativas',
                onbase_user: d.onbase_user || '',
                hasPassword: Boolean(d.hasPassword)
            });
            setCredsForm(f => ({ ...f, onbase_user: d.onbase_user || '', onbase_pass: '' }));
            if (d.depKey && d.onbase_user) {
                setOrgUsers(prev => ({ ...prev, [d.depKey]: d.onbase_user }));
            }
        } catch (e) {
            setMyCreds(prev => ({ ...prev, loading: false, loaded: true }));
        }
    };

    const handleSaveMyCredentials = async (e) => {
        e.preventDefault();
        setCredsError('');
        const u = String(credsForm.onbase_user || '').trim();
        const p = String(credsForm.onbase_pass || '').trim();
        if (!u) {
            setCredsError('Debe ingresar el Usuario de OnBase.');
            return;
        }
        if (!myCreds.hasPassword && !p) {
            setCredsError('Debe ingresar la Contraseña de OnBase.');
            return;
        }
        setSavingCreds(true);
        try {
            const token = localStorage.getItem('token');
            const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
            const res = await axios.put('/api/automation/my-onbase-credentials', {
                onbase_user: u,
                onbase_pass: p
            }, { headers: authHeaders });
            const d = res.data || {};
            setMyCreds(prev => ({
                ...prev,
                loaded: true,
                onbase_user: d.onbase_user || u,
                hasPassword: true
            }));
            setOrgUsers(prev => ({ ...prev, [d.depKey || scopedDepKey || '681040']: d.onbase_user || u }));
            setBotsStatus(prev => ({
                ...prev,
                [d.depKey || scopedDepKey || '681040']: {
                    ...(prev[d.depKey || scopedDepKey || '681040'] || {}),
                    onbaseUser: d.onbase_user || u
                }
            }));
            setCredsForm(f => ({ ...f, onbase_user: d.onbase_user || u, onbase_pass: '' }));
            setCredsModalOpen(false);
            alert(`✅ ${d.message || 'Credenciales OnBase guardadas correctamente.'}`);
        } catch (err) {
            setCredsError(err.response?.data?.error || err.message || 'Error guardando credenciales.');
        } finally {
            setSavingCreds(false);
        }
    };

    useEffect(() => {
        if (!isAuthorized) return;
        if (!isAdmin) {
            fetchMyCredentials();
            return;
        }
        (async () => {
            try {
                const token = localStorage.getItem('token');
                const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
                const res = await axios.get('/api/organization', { headers: authHeaders });
                const list = res.data?.data || [];
                const mapping = {};
                list.forEach(o => {
                    const sec = (o.section_code || '').trim();
                    const sub = (o.subsection_code || '').trim();
                    const ctr = (o.center_code || '').trim();
                    const u = (o.onbase_user || o.onbase_username || '').trim();
                    if ((sec === '681040' || ctr === '681040' || Number(o.id) === 9) && u) mapping['681040'] = u;
                    else if (sub === '9224.4' && u) mapping['9224.4'] = u;
                    else if (sub === '9224.2' && u) mapping['9224.2'] = u;
                    else if ((sec === '9224' && !sub) && u) mapping['9224'] = u;
                });
                setOrgUsers(prev => ({ ...prev, ...mapping }));
            } catch (e) {
                console.error('Error fetching org users:', e);
            }
        })();
    }, [isAuthorized, isAdmin]);

    // Helper de Dependencia y Usuario OnBase
    const getDepBadge = (code, user) => {
        const u = (user || '').toUpperCase();
        const c = String(code || '');
        if (c.includes('681040') || c.includes('68.1080')) {
            return {
                label: 'Grupo de Promoción y Relaciones Corporativas',
                shortLabel: 'Rel. Corporativas (681040)',
                code: '681040',
                user: (user && user !== 'Sin configurar') ? user : (orgUsers['681040'] || 'Sin configurar'),
                icon: '🏛️',
                bg: '#EFF6FF',
                color: '#003893',
                border: '#93C5FD',
                pillBg: '#DBEAFE'
            };
        }
        if (c.includes('9224.4') || u.includes('EDHERNANDEZ')) {
            return {
                label: 'Grupo de Formación Profesional Integral',
                shortLabel: 'Formación (9224.4)',
                code: '9224.4',
                user: user || orgUsers['9224.4'] || 'EDHERNANDEZM',
                icon: '🎓',
                bg: '#EFF6FF',
                color: '#0C2146',
                border: '#93C5FD',
                pillBg: '#BFDBFE'
            };
        }
        if (c.includes('9224.2') || u.includes('LUEPITAR')) {
            return {
                label: 'Grupo Administración Educativa',
                shortLabel: 'Adm. Educativa (9224.2)',
                code: '9224.2',
                user: user || orgUsers['9224.2'] || 'luepitar',
                icon: '📚',
                bg: '#EFF6FF',
                color: '#0C2146',
                border: '#93C5FD',
                pillBg: '#DBEAFE'
            };
        }
        return {
            label: 'Subdirección de Centro',
            shortLabel: 'Subdirección (9224)',
            code: '9224',
            user: user || orgUsers['9224'] || 'TVILLAMIZARJ',
            icon: '🏢',
            bg: '#EFF6FF',
            color: '#003893',
            border: '#93C5FD',
            pillBg: '#DBEAFE'
        };
    };

    // Helper que clasifica un documento en su Bot ('9224', '9224.4', '9224.2', '681040')
    const getDocBotKey = (doc) => {
        if (!doc) return scopedDepKey || '9224';
        const dep = String(doc.dependency_code || '').trim();
        const sub = String(doc.subserie || '').trim();
        const u = String(doc.target_onbase_user || '').toUpperCase();
        if (dep === '681040' || sub.includes('681040') || sub.includes('68.1080') || Number(doc.organization_id) === 9) return '681040';
        if (dep === '9224.4' || sub.includes('9224.4') || u.includes('EDHERNANDEZ')) return '9224.4';
        if (dep === '9224.2' || sub.includes('9224.2') || u.includes('LUEPITAR')) return '9224.2';
        return '9224';
    };

    // Automation Flow Tracking
    const [currentStepIndex, setCurrentStepIndex] = useState(-1);
    const [automationError, setAutomationError] = useState(false);
    const [selectedDocs, setSelectedDocs] = useState([]);
    const [launchingBot, setLaunchingBot] = useState(false);
    const selectedDocsSet = useMemo(() => new Set(selectedDocs), [selectedDocs]);

    const automationSteps = [
        { id: 'start', label: '1. Conectando e Iniciando Sesión (OnBase Web Client)', match: ['Iniciando proceso', 'Conectando con OnBase', 'Autenticación exitosa', 'Post-login URL', 'PASO 1'] },
        { id: 'nav', label: '2. Abriendo Menú y "Nuevo Formulario"', match: ['Buscando menú principal', 'Menú hamburguesa', 'Nuevo Formulario" seleccionado', 'PASO 2'] },
        { id: 'type', label: '3. Seleccionando "SGDEA - Ingreso a Expediente" / Código de Expediente', match: ['Buscando tipo documental SGDEA', 'Tipo documental seleccionado:', 'ETAPA 3 DIRECTA', 'Código de Expediente', 'PASO 3'] },
        { id: 'fill', label: '4. Diligenciando Metadatos e Índices', match: ['Diligenciando metadatos', 'Metadatos diligenciados', 'PASO 4'] },
        { id: 'upload', label: '5. Adjuntando Archivo Electrónico PDF', match: ['Adjuntando archivo', 'Click en botón "Importar"', 'Archivo PDF cargado', 'PASO 5'] },
        { id: 'save', label: '6. Guardando y Radicando Documento', match: ['Guardando y radicando', 'Botón guardar activado', 'Documento radicado exitosamente', 'Ventana aceptada', 'PASO 6'] },
        { id: 'restart', label: '7. Continuar Siguiente Documento (Inicia en Etapa 3)', match: ['Esperando para procesar', 'Reiniciando ciclo', 'ETAPA 3 DIRECTA'] }
    ];

    // Sincronizar vista del Monitor Activo (logs, frame, paso actual y estado de error) cuando cambia el bot seleccionado o su estado
    const activeBotState = botsStatus[activeMonitorBot] || botsStatus['9224.4'] || {};
    useEffect(() => {
        const botLogs = activeBotState.logs || [];
        setLogs(botLogs);
        if (activeBotState.hasFrame) {
            const token = localStorage.getItem('token');
            setLiveFrame(`/api/automation/frame?bot=${encodeURIComponent(activeMonitorBot)}&t=${frameTick}&token=${token}`);
        } else {
            setLiveFrame(null);
        }
        if (activeBotState.error) {
            setAutomationError(true);
        } else if (!activeBotState.running && activeBotState.completed) {
            setAutomationError(false);
            setCurrentStepIndex(automationSteps.length);
        } else if (!activeBotState.running && botLogs.length === 0) {
            setAutomationError(false);
            setCurrentStepIndex(-1);
        }
    }, [activeMonitorBot, botsStatus, frameTick]);

    useEffect(() => {
        if (logs.length > 0) {
            const lastLog = logs[logs.length - 1] || '';
            const isError = lastLog.includes('Error:') || lastLog.includes('[ERROR]') || lastLog.includes('falló') || lastLog.includes('WARN] Could not find a way') || lastLog.includes('failed:');

            if (isError) {
                setAutomationError(true);
            } else {
                let foundIndex = -1;
                for (let i = automationSteps.length - 1; i >= 0; i--) {
                    if (automationSteps[i].match.some(m => lastLog.includes(m))) {
                        foundIndex = i;
                        break;
                    }
                }

                if (foundIndex !== -1) {
                    setCurrentStepIndex(foundIndex);
                    setAutomationError(false);
                } else if (lastLog.includes('form saved successfully') || lastLog.includes('Proceso de cargue completado')) {
                    setCurrentStepIndex(automationSteps.length); // All done
                }
            }
        }
    }, [logs]);

    // Creación Masiva State
    const [expedientes, setExpedientes] = useState([]);
    const [massCreationLoading, setMassCreationLoading] = useState(false);
    const [massCreationStatus, setMassCreationStatus] = useState('');
    const [autoLote, setAutoLote] = useState(true); // Nuevo estado para auto-lote

    // Preview modal states
    const [previewData, setPreviewData] = useState([]);
    const [showPreviewModal, setShowPreviewModal] = useState(false);
    const [previewLabels, setPreviewLabels] = useState({});
    
    // Asignación de Responsables State
    const [activeUsers, setActiveUsers] = useState([]);
    const [selectedResponsibles, setSelectedResponsibles] = useState([]);
    const [userSearchText, setUserSearchText] = useState('');
    const [showUserDropdown, setShowUserDropdown] = useState(false);
    const [individualResponsible, setIndividualResponsible] = useState(null);
    const [individualSearchText, setIndividualSearchText] = useState('');
    const [showIndividualDropdown, setShowIndividualDropdown] = useState(false);
    
    const [formData, setFormData] = useState({
        expediente_code: '',
        box_id: '',
        opening_date: '',
        subserie: '',
        storage_type: '',
        title: '',
        valor1: '', valor2: '', valor3: '', valor4: '',
        valor5: '', valor6: '', valor7: '', valor8: ''
    });
    const [allSubseries, setAllSubseries] = useState([]);
    const [currentLabels, setCurrentLabels] = useState({});
    const fetchDocuments = async (filter, dep, silent = false) => {
        const activeFilter = filter !== undefined ? filter : statusFilterRef.current;
        const activeDep = dep !== undefined ? dep : dependencyFilterRef.current;
        if (!silent) setLoading(true);
        try {
            let url = `/api/ades/pending?status=${activeFilter}`;
            if (activeDep && activeDep !== 'all') {
                url += `&dependency=${activeDep}`;
            }
            const res = await axios.get(url);
            const data = res.data || [];
            setDocuments(data);
            if (!silent) setEditingCode({});
        } catch (err) {
            console.error("Error fetching documents:", err);
        } finally {
            if (!silent) setLoading(false);
        }
    };

    // alias for backward compat
    const fetchPending = (silent = false) => fetchDocuments(statusFilterRef.current, dependencyFilterRef.current, silent);

    useEffect(() => {
        if (!isAuthorized) return;
        fetchDocuments(statusFilter, dependencyFilter);
        fetchSubseriesList();
    }, [statusFilter, dependencyFilter, isAuthorized]);

    useEffect(() => {
        const fetchActiveUsers = async () => {
            try {
                const res = await axios.get('/api/users/active');
                const users = res.data.data || [];
                setActiveUsers(users);
                const defaultResp = users.find(u => u.full_name.toLowerCase().includes('luis ernesto parada moreno'));
                if (defaultResp) {
                    setIndividualResponsible(defaultResp);
                    setIndividualSearchText(defaultResp.full_name);
                    setSelectedResponsibles([defaultResp]);
                }
            } catch (err) {
                console.error("Error fetching active users:", err);
            }
        };
        fetchActiveUsers();
    }, []);


    const fetchSubseriesList = async () => {
        try {
            const res = await axios.get('/api/trd/subseries/all');
            setAllSubseries(res.data.data || []);
            const typRes = await axios.get('/api/trd/all-typologies');
            setAllTypologies(typRes.data?.data || []);
        } catch (err) {
            console.error("Error fetching subseries list:", err);
        }
    };

    const startStatusPolling = () => {
        if (!isMountedRef.current || pollIntervalRef.current) return; // Ya hay un polling activo

        pollIntervalRef.current = setInterval(async () => {
            if (!isMountedRef.current) {
                if (pollIntervalRef.current) {
                    clearInterval(pollIntervalRef.current);
                    pollIntervalRef.current = null;
                }
                return;
            }
            if (isStatusPollInFlightRef.current || document.hidden) return;
            if (pollSkipTicksRef.current > 0) {
                pollSkipTicksRef.current -= 1;
                return;
            }
            isStatusPollInFlightRef.current = true;
            try {
                const token = localStorage.getItem('token');
                const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
                const statusRes = await axios.get('/api/automation/status', { headers: authHeaders, timeout: 15000 });
                if (!isMountedRef.current) return;
                statusPollErrorStreakRef.current = 0;
                const st = statusRes.data;

                if (st.bots) {
                    setBotsStatus(st.bots);
                    const anyFrame = Object.values(st.bots).some(b => b?.hasFrame);
                    if (anyFrame) {
                        setFrameTick(Date.now());
                    }

                    // Si la pestaña actual del monitor no está en ejecución pero otro Bot sí está cargando, enfocar automáticamente el Bot activo
                    const curBotKey = activeMonitorBotRef.current;
                    if (!st.bots[curBotKey]?.running) {
                        const runningBotKey = ['9224.4', '9224', '9224.2', '681040', 'VERIFICADOR'].find(k => st.bots[k]?.running);
                        if (runningBotKey && runningBotKey !== curBotKey) {
                            setActiveMonitorBot(runningBotKey);
                        }
                    }

                    const vBot = st.bots.VERIFICADOR || {};
                    const wasVerifierRunning = prevVerifierRunningRef.current;
                    const prevVerifierProc = lastVerifierProcRef.current;
                    const liveVerif = st.liveVerification || vBot.liveVerification || null;
                    const recentVerif = st.recentVerifications || vBot.recentVerifications || [];
                    if (liveVerif) setLiveVerification(liveVerif);
                    if (Array.isArray(recentVerif) && recentVerif.length > 0) setRecentVerifications(recentVerif);

                    // Actualizar en tiempo real el estado de los documentos en pantalla conforme el Verificador los valida uno por uno
                    const verifSnapshots = [];
                    if (Array.isArray(recentVerif) && recentVerif.length > 0) {
                        for (let ri = recentVerif.length - 1; ri >= 0; ri--) {
                            if (recentVerif[ri]) verifSnapshots.push(recentVerif[ri]);
                        }
                    }
                    if (liveVerif) verifSnapshots.push(liveVerif);

                    if (vBot.running && verifSnapshots.length > 0) {
                        const docMap = new Map();
                        verifSnapshots.forEach(snap => {
                            if (Array.isArray(snap.documents)) {
                                snap.documents.forEach(ld => {
                                    if (ld && ld.id) docMap.set(ld.id, ld);
                                });
                            }
                        });
                        if (docMap.size > 0) {
                            const applyLiveDocState = (list) => list.map(d => {
                                const ld = docMap.get(d.id);
                                if (!ld) return d;
                                if (ld.verifyState === 'cargado') {
                                    return {
                                        ...d,
                                        status: 'Cargado',
                                        file_md5: ld.file_md5 || d.file_md5,
                                        onbase_doc_id: ld.onbase_doc_id || d.onbase_doc_id,
                                        onbase_verified: 2,
                                        onbase_verify_stage: ld.onbase_verify_stage || (ld.matchedRow?.includes('MD5')
                                            ? 'Confirmado OK por Auditoría (MD5 Índice) ✅'
                                            : 'Confirmado OK por Auditoría (Índice Electrónico) ✅'),
                                        _liveMatchedRow: ld.matchedRow
                                    };
                                }
                                if (ld.verifyState === 'no_cargado') {
                                    if (Number(d.onbase_verified) === 2) return d;
                                    return {
                                        ...d,
                                        status: ld.dbStatus || d.status,
                                        file_md5: ld.file_md5 || d.file_md5,
                                        onbase_verified: -1,
                                        onbase_verify_stage: 'Faltante en Índice Electrónico OnBase ⚠️',
                                        _liveMatchedRow: ld.matchedRow
                                    };
                                }
                                return {
                                    ...d,
                                    file_md5: ld.file_md5 || d.file_md5,
                                    _liveVerifying: true
                                };
                            });
                            setDocuments(prev => applyLiveDocState(prev));
                            setVerifierDocs(prev => prev.length > 0 ? applyLiveDocState(prev) : prev);
                        }
                    }

                    const vProc = vBot.processedDocs || 0;
                    if (vBot.running && vProc > prevVerifierProc) {
                        const stepInterval = (vBot.totalDocs || 0) <= 25 ? 1 : 3;
                        if (vProc - prevVerifierProc >= stepInterval || vProc >= (vBot.totalDocs || 0)) {
                            lastVerifierProcRef.current = vProc;
                            if (activeTabRef.current === 'verificador') fetchVerifierDocuments(true);
                            else { verifierDirtyRef.current = true; }
                        }
                    }

                    if (wasVerifierRunning && !vBot.running) {
                        prevVerifierRunningRef.current = false;
                        lastVerifierProcRef.current = 0;
                        setVerifyingExpCode(null);
                        fetchPending(true);
                        refreshVerifierIfActive(true);
                        showVerifierNotice('✅ Auditoría OnBase finalizada: expedientes confirmados pasaron a OK en AES');
                    } else {
                        prevVerifierRunningRef.current = !!vBot.running;
                        if (!vBot.running) {
                            lastVerifierProcRef.current = 0;
                            setVerifyingExpCode(null);
                        }
                    }

                    // Actualizar en memoria (0 ms, sin descargar 28 MB ni congelar la interfaz) los documentos recién radicados por los Bots activos
                    const loadedDocsMap = new Map();
                    Object.values(st.bots).forEach(b => {
                        if (Array.isArray(b?.recentlyLoadedDocs)) {
                            b.recentlyLoadedDocs.forEach(item => {
                                if (item && item.id) loadedDocsMap.set(Number(item.id), item.load_date || new Date().toISOString());
                            });
                        }
                    });
                    if (loadedDocsMap.size > 0) {
                        setDocuments(prev => {
                            let changed = false;
                            const next = prev.map(d => {
                                const loadedAt = loadedDocsMap.get(Number(d.id));
                                if (!loadedAt || d.status === 'Cargado') return d;
                                changed = true;
                                return {
                                    ...d,
                                    status: 'Cargado',
                                    load_date: loadedAt,
                                    onbase_verified: Math.max(1, Number(d.onbase_verified || 0)),
                                    onbase_verify_stage: d.onbase_verify_stage || 'Radicado en OnBase ✅'
                                };
                            });
                            return changed ? next : prev;
                        });
                        setSelectedDocs(prev => {
                            if (!prev || prev.length === 0) return prev;
                            const filtered = prev.filter(id => !loadedDocsMap.has(Number(id)));
                            return filtered.length === prev.length ? prev : filtered;
                        });
                    }
                }
                if (st.alerts) {
                    notifyIncomingAlerts(st.alerts);
                }
                if (st.autoVerifyEvery5Min !== undefined) {
                    setAutoVerifyEvery5Min(!!st.autoVerifyEvery5Min);
                }

                const anyActive = st.anyRunning !== undefined ? st.anyRunning : st.running;
                setAutomationLoading(!!anyActive);

                if (!anyActive) {
                    if (pollIntervalRef.current) {
                        clearInterval(pollIntervalRef.current);
                        pollIntervalRef.current = null;
                    }
                    lastProcessedTotalRef.current = 0;
                    lastPendingRefreshAtRef.current = Date.now();
                    await fetchPending(true);
                    refreshVerifierIfActive(true);
                }
            } catch (pollErr) {
                statusPollErrorStreakRef.current += 1;
                pollSkipTicksRef.current = 2; // Esperar ~7.5s antes de reintentar tras error transitorio
                if (statusPollErrorStreakRef.current <= 2) {
                    console.warn("Error al consultar estado de automatización (reintentando):", pollErr?.message || pollErr);
                }
            } finally {
                isStatusPollInFlightRef.current = false;
            }
        }, 2500);
    };

    // Al montar la vista, consultar si ya hay Bots ejecutándose en segundo plano
    useEffect(() => {
        if (!isAuthorized) return;
        isMountedRef.current = true;
        let cancelled = false;
        const syncAutomationStatusNow = async () => {
            try {
                const token = localStorage.getItem('token');
                const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
                const statusRes = await axios.get('/api/automation/status', { headers: authHeaders, timeout: 15000 });
                if (cancelled || !isMountedRef.current) return;
                const st = statusRes.data;
                if (st?.bots) {
                    setBotsStatus(prev => ({ ...prev, ...st.bots }));
                    setFrameTick(Date.now());
                    const vBot = st.bots.VERIFICADOR || {};
                    prevVerifierRunningRef.current = !!vBot.running;
                    lastVerifierProcRef.current = vBot.processedDocs || 0;
                    if (st.liveVerification || vBot.liveVerification) {
                        setLiveVerification(st.liveVerification || vBot.liveVerification);
                    }
                    if (Array.isArray(st.recentVerifications || vBot.recentVerifications)) {
                        setRecentVerifications(st.recentVerifications || vBot.recentVerifications);
                    }
                }
                const runningKeyOnMount = st?.bots
                    ? ['9224.4', '9224', '9224.2', '681040', 'VERIFICADOR'].find(k => st.bots[k]?.running)
                    : null;
                if (runningKeyOnMount) {
                    setActiveMonitorBot(runningKeyOnMount);
                } else if (st?.activeBotKey) {
                    setActiveMonitorBot(st.activeBotKey);
                }
                if (st?.alerts) {
                    st.alerts.forEach(a => a?.id && seenAlertIdsRef.current.add(a.id));
                    setSystemAlerts(st.alerts);
                }
                if (st?.autoVerifyEvery5Min !== undefined) {
                    setAutoVerifyEvery5Min(!!st.autoVerifyEvery5Min);
                }
                if (st?.anyRunning || st?.running) {
                    setAutomationLoading(true);
                    startStatusPolling();
                } else {
                    setAutomationLoading(false);
                }
            } catch {}
        };
        syncAutomationStatusNow();
        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => {});
        }
        const onVisibilityChange = () => {
            if (!document.hidden && isMountedRef.current) {
                pollSkipTicksRef.current = 0;
                syncAutomationStatusNow();
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            cancelled = true;
            isMountedRef.current = false;
            document.removeEventListener('visibilitychange', onVisibilityChange);
            if (pollIntervalRef.current) {
                clearInterval(pollIntervalRef.current);
                pollIntervalRef.current = null;
            }
        };
    }, [isAuthorized]);

    const handleRunAutomation = async (specificDocId = null, targetBotKey = null) => {
        if (launchingBot) return;

        // Filtrar documentos pendientes a procesar (individual, por Bot específico o todos los seleccionados) con Set O(1)
        let docsToProcess = [];
        if (specificDocId) {
            docsToProcess = documents.filter(d => d.id === specificDocId);
        } else if (selectedDocs.length > 0) {
            docsToProcess = documents.filter(d => selectedDocsSet.has(d.id) && d.status === 'Pendiente');
            if (targetBotKey && targetBotKey !== 'all') {
                docsToProcess = docsToProcess.filter(d => getDocBotKey(d) === targetBotKey);
            }
        } else if (targetBotKey && targetBotKey !== 'all') {
            return alert(`Seleccione al menos un documento pendiente de ${targetBotKey} marcando las casillas.`);
        } else {
            return alert("Seleccione al menos un documento pendiente de la lista marcando las casillas.");
        }

        if (docsToProcess.length === 0) {
            return alert(targetBotKey
                ? `No hay documentos pendientes seleccionados para el Bot ${targetBotKey}.`
                : "Los documentos seleccionados no son válidos o ya están cargados."
            );
        }

        setLaunchingBot(true);
        if (specificDocId) setConfigDoc(null);
        setAutomationLoading(true);
        setAutomationError(false);

        const focusBot = targetBotKey && targetBotKey !== 'all'
            ? targetBotKey
            : getDocBotKey(docsToProcess[0]);
        setActiveMonitorBot(focusBot);
        setLogs([`⏳ Validando lote (${docsToProcess.length} documento(s)) e iniciando Bot ${focusBot}...`]);

        const token = localStorage.getItem('token');
        const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

        try {
            // ── VALIDACIÓN MASIVA EN 1 SOLA PETICIÓN (<50ms en lugar de N peticiones secuenciales) ──
            const uniqueExpIds = [...new Set(docsToProcess.map(d => d.expediente_id).filter(Boolean))];
            if (uniqueExpIds.length > 0) {
                try {
                    const valRes = await axios.post(
                        '/api/seguimiento/validar-primer-doc-lote',
                        { expedienteIds: uniqueExpIds },
                        { headers: authHeaders, timeout: 8000 }
                    );
                    const missingMap = valRes.data?.missingByExpId || {};
                    const missingExps = Object.entries(missingMap);
                    if (missingExps.length > 0) {
                        const expSampleByExpId = new Map();
                        docsToProcess.forEach(d => {
                            if (d.expediente_id && !expSampleByExpId.has(d.expediente_id)) {
                                expSampleByExpId.set(d.expediente_id, d.expediente_code || d.filename);
                            }
                        });
                        const previewLines = missingExps.slice(0, 10).map(([eId, reqTyp]) =>
                            `• ${expSampleByExpId.get(Number(eId)) || `Exp #${eId}`} → falta: "${reqTyp}"`
                        ).join('\n');
                        const moreTxt = missingExps.length > 10 ? `\n... y ${missingExps.length - 10} expediente(s) más.` : '';
                        const continuar = window.confirm(
                            `⚠️ ADVERTENCIA: ${missingExps.length} expediente(s) NO tienen el primer documento obligatorio cargado:\n\n${previewLines}${moreTxt}\n\n¿Desea continuar de todas formas?`
                        );
                        if (!continuar) {
                            setAutomationLoading(false);
                            setLaunchingBot(false);
                            return;
                        }
                    }
                } catch { /* no bloquear si falla la validación */ }
            }

            if (scopedDepKey && (!myCreds.onbase_user || !myCreds.hasPassword)) {
                setLogs([`⚠️ Falta configurar Usuario y Contraseña de OnBase antes de iniciar tu robot.`]);
                setAutomationLoading(false);
                setLaunchingBot(false);
                setCredsError('Configure su Usuario y Contraseña de OnBase para iniciar el robot.');
                setCredsModalOpen(true);
                return;
            }

            let settings = {};
            if (isAdmin) {
                try {
                    const settingsRes = await axios.get('/api/settings/all', { headers: authHeaders });
                    settings = settingsRes.data;
                    if (!settings.ades_url) throw new Error("La URL de AES no está configurada. Vaya a Configuración AES.");
                } catch (err) {
                    setLogs([`Error de configuración: ${err.message}`]);
                    setAutomationError(true);
                    setAutomationLoading(false);
                    return;
                }
            }

            const docIdsToProcess = docsToProcess.map(d => d.id);
            const execPayload = isAdmin
                ? {
                    url: settings.ades_url,
                    username: settings.ades_username,
                    password: settings.ades_password,
                    target_user: targetBotKey && targetBotKey !== 'all' ? targetBotKey : selectedOnBaseUser,
                    bot_key: targetBotKey && targetBotKey !== 'all' ? targetBotKey : undefined,
                    documentIds: docIdsToProcess
                }
                : {
                    target_user: scopedDepKey || focusBot,
                    bot_key: scopedDepKey || focusBot,
                    documentIds: docIdsToProcess
                };
            const res = await axios.post('/api/automation/execute', execPayload, { headers: authHeaders });

            if (res.data?.bots) {
                setBotsStatus(prev => ({ ...prev, ...res.data.bots }));
                setFrameTick(Date.now());
            }
            if (res.data?.activeBotKey) {
                setActiveMonitorBot(res.data.activeBotKey);
            }
            // Desmarcar de la selección los documentos que ya se enviaron a este(os) Bot(s)
            const sentSet = new Set(docIdsToProcess);
            setSelectedDocs(prev => prev.filter(id => !sentSet.has(id)));

            // Iniciar o mantener el polling de los Bots
            startStatusPolling();

        } catch (err) {
            console.error("Automation error:", err);
            const errMsg = err.response?.data?.error || err.message || 'El proceso falló. Revise la conexión con OnBase.';
            setLogs(prev => [...prev, `Error: ${errMsg}`]);
            setAutomationError(true);
            setAutomationLoading(false);
            if (err.response?.data?.code === 'ONBASE_CREDS_REQUIRED') {
                setCredsError(errMsg);
                setCredsModalOpen(true);
            }
        } finally {
            setLaunchingBot(false);
        }
    };
    // Conteos precalculados por dependencia (evita 4 recorridos O(N) en cada render)
    const depCountsMap = useMemo(() => {
        const counts = { all: documents.length, '9224': 0, '9224.4': 0, '9224.2': 0, '681040': 0 };
        for (let i = 0; i < documents.length; i++) {
            const k = getDocBotKey(documents[i]);
            if (counts[k] !== undefined) counts[k] += 1;
        }
        return counts;
    }, [documents]);

    // Documentos filtrados por dependencia (base para calcular subcategorías de Subserie TRD)
    const depFilteredDocs = useMemo(() => {
        if (dependencyFilter === 'all') return documents;
        return documents.filter(doc => getDocBotKey(doc) === dependencyFilter);
    }, [documents, dependencyFilter]);

    // Subcategorías de Subserie Documental TRD disponibles (ordenadas por código de subserie)
    const subseriesSummaryList = useMemo(() => {
        const map = new Map();
        const catByCode = new Map();
        for (const s of allSubseries) {
            if (s.subseries_code) catByCode.set(s.subseries_code, s);
            if (s.concatenated_code) catByCode.set(s.concatenated_code, s);
            if (s.series_code) catByCode.set(s.series_code, s);
        }
        depFilteredDocs.forEach(doc => {
            const code = String(doc.subserie || '').trim() || 'SIN-SUBSERIE';
            if (!map.has(code)) {
                const catMatch = catByCode.get(code);
                map.set(code, {
                    code,
                    name: doc.subserie_name || doc.series_name || catMatch?.subseries_name || catMatch?.series_name || (code === 'SIN-SUBSERIE' ? 'Sin Subserie Asignada' : 'Subserie Documental'),
                    expIds: new Set(),
                    docCount: 0,
                    pendingCount: 0
                });
            }
            const item = map.get(code);
            if (doc.expediente_id) item.expIds.add(doc.expediente_id);
            item.docCount += 1;
            if (doc.status === 'Pendiente' && !doc.is_duplicate_typology) item.pendingCount += 1;
        });
        return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    }, [depFilteredDocs, allSubseries]);

    const filteredDocs = useMemo(() => {
        const s = searchTerm ? searchTerm.toLowerCase().trim() : '';
        const getStr = (v) => (v === null || v === undefined) ? '' : String(v).toLowerCase();

        return depFilteredDocs.filter(doc => {
            if (subserieFilter !== 'all') {
                const docSub = String(doc.subserie || '').trim() || 'SIN-SUBSERIE';
                if (docSub !== subserieFilter) return false;
            }
            if (!s) return true;

            const mExp = doc.expediente_metadata && typeof doc.expediente_metadata === 'object'
                ? Object.values(doc.expediente_metadata).map(getStr).join(' ')
                : '';
            const mDoc = doc.document_metadata && typeof doc.document_metadata === 'object'
                ? Object.values(doc.document_metadata).map(getStr).join(' ')
                : '';

            const searchableText = [
                doc.filename,
                doc.expediente_code,
                doc.title,
                doc.typology_name,
                doc.box_id,
                doc.subserie,
                doc.subserie_name,
                doc.dependency_name,
                doc.dependency_code,
                doc.target_onbase_user,
                mExp,
                mDoc
            ].map(getStr).join(' ');

            return searchableText.includes(s);
        });
    }, [depFilteredDocs, subserieFilter, searchTerm]);

    useEffect(() => {
        setCargueExpLimit(100);
    }, [statusFilter, dependencyFilter, subserieFilter, searchTerm]);

    const handleConfig = (doc) => {
        let meta = { ...(doc.expediente_metadata || {}), ...(doc.document_metadata || {}) };

        // Join metadata 1-8 by space
        let joinedName = [1, 2, 3, 4, 5, 6, 7, 8]
            .map(i => meta[`valor${i}`] || meta[`Metadato ${i}`])
            .filter(v => v)
            .join(' ');

        // Append description/text if it exists
        const docDesc = doc.document_metadata?.description;
        if (docDesc) {
            joinedName = `${joinedName} ${docDesc}`;
        }

        setConfigDoc({
            ...doc,
            joinedName: joinedName || doc.filename,
            grupo: 'TRD',
            _initTyp: setEditingTypology(prev => ({ ...prev, [doc.id]: doc.typology_name || '' }))
        });
    };

    const updateExpedienteCode = (id, val) => {
        setEditingCode(prev => ({ ...prev, [id]: val }));
    };

    const handleView = (doc) => {
        setEditingTypology(prev => ({
            ...prev,
            [doc.id]: prev[doc.id] !== undefined ? prev[doc.id] : (doc.typology_name || '')
        }));
        setInlinePreviewDocIds(prev =>
            prev.includes(doc.id) ? prev.filter(id => id !== doc.id) : [...prev, doc.id]
        );
    };

    const [allTypologies, setAllTypologies] = useState([]);
    const [inlinePreviewDocIds, setInlinePreviewDocIds] = useState([]);
    const [editingTypology, setEditingTypology] = useState({});
    const [savingTypologyId, setSavingTypologyId] = useState(null);
    const [showModalPreview, setShowModalPreview] = useState(false);

    const getTypologiesForDoc = (doc) => {
        if (!allTypologies || allTypologies.length === 0) return [];
        const rawSub = String(doc?.subserie || '').trim().toUpperCase();
        const bareCode = rawSub.includes('-') ? rawSub.split('-').pop().trim() : rawSub;
        let matched = allTypologies.filter(t => {
            const sCode = String(t.series_code || '').trim().toUpperCase();
            const subCode = String(t.subseries_code || '').trim().toUpperCase();
            if (!rawSub) return false;
            return (
                subCode === rawSub ||
                sCode === rawSub ||
                (bareCode && (subCode.endsWith(`-${bareCode}`) || sCode.endsWith(`-${bareCode}`) || subCode === bareCode || sCode === bareCode))
            );
        });
        const source = matched.length > 0 ? matched : allTypologies;
        const seen = new Set();
        const unique = [];
        source.forEach(t => {
            const nameKey = String(t.name || '').trim().toUpperCase();
            if (nameKey && !seen.has(nameKey)) {
                seen.add(nameKey);
                unique.push(t);
            }
        });
        return unique;
    };

    const saveDocTypology = async (docId, newTypologyValue) => {
        const cleanTyp = String(newTypologyValue ?? editingTypology[docId] ?? '').trim();
        if (!cleanTyp) {
            return alert('⚠️ Por favor seleccione o escriba una tipología documental válida.');
        }
        setSavingTypologyId(docId);
        try {
            const token = localStorage.getItem('token');
            const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
            const res = await axios.post('/api/ades/update-typology', {
                id: docId,
                typology_name: cleanTyp
            }, { headers: authHeaders });

            const updatedFilename = res.data?.filename;
            const updatedPath = res.data?.path;
            const updatedOnbase = res.data?.onbase_name;

            setDocuments(prev => prev.map(d => d.id === docId ? {
                ...d,
                typology_name: cleanTyp,
                filename: updatedFilename || d.filename,
                path: updatedPath || d.path,
                onbase_name: updatedOnbase !== undefined ? updatedOnbase : d.onbase_name
            } : d));

            setEditingTypology(prev => ({ ...prev, [docId]: cleanTyp }));

            if (configDoc && configDoc.id === docId) {
                setConfigDoc(prev => prev ? ({
                    ...prev,
                    typology_name: cleanTyp,
                    filename: updatedFilename || prev.filename,
                    path: updatedPath || prev.path,
                    onbase_name: updatedOnbase !== undefined ? updatedOnbase : prev.onbase_name
                }) : null);
            }
            alert(`✅ Tipología actualizada a: "${cleanTyp}"`);
        } catch (err) {
            alert('❌ Error al actualizar la tipología: ' + (err.response?.data?.error || err.message));
        } finally {
            setSavingTypologyId(null);
        }
    };

    const [clickPoint, setClickPoint] = useState(null);

    const handleImageClick = async (e) => {
        if (!liveFrame || isInteracting) return;
        setIsInteracting(true);
        const target = e.currentTarget;
        const rect = target.getBoundingClientRect();

        const clickX = e.nativeEvent ? e.nativeEvent.offsetX : (e.clientX - rect.left);
        const clickY = e.nativeEvent ? e.nativeEvent.offsetY : (e.clientY - rect.top);

        setClickPoint({ x: clickX, y: clickY });
        setTimeout(() => setClickPoint(null), 700);

        const naturalWidth = target.naturalWidth || 1366;
        const naturalHeight = target.naturalHeight || 900;

        const imageRatio = naturalWidth / naturalHeight;
        const elementRatio = rect.width / rect.height;

        let renderedWidth = rect.width;
        let renderedHeight = rect.height;
        let leftOffset = 0;
        let topOffset = 0;

        if (imageRatio > elementRatio) {
            renderedHeight = rect.width / imageRatio;
            topOffset = (rect.height - renderedHeight) / 2;
        } else {
            renderedWidth = rect.height * imageRatio;
            leftOffset = (rect.width - renderedWidth) / 2;
        }

        const relativeX = clickX - leftOffset;
        const relativeY = clickY - topOffset;

        if (relativeX >= 0 && relativeX <= renderedWidth && relativeY >= 0 && relativeY <= renderedHeight) {
            const x = Math.round((relativeX / renderedWidth) * 1366);
            const y = Math.round((relativeY / renderedHeight) * 900);

            console.log(`[CLICK-SENT] Display (${clickX.toFixed(0)}, ${clickY.toFixed(0)}) -> OnBase Viewport (${x}, ${y})`);

            try {
                const token = localStorage.getItem('token');
                await axios.post('/api/automation/click', { x, y, button: e.button === 2 ? 'right' : 'left', bot: activeMonitorBot }, {
                    headers: { Authorization: `Bearer ${token}` }
                });
            } catch (err) {
                console.error('Manual click failed:', err);
                alert('No se pudo enviar el clic: ' + (err.response?.data?.error || err.message));
            }
        }
        setIsInteracting(false);
    };

    const sendManualText = async () => {
        if (!manualText || isInteracting) return;
        setIsInteracting(true);
        try {
            const token = localStorage.getItem('token');
            await axios.post('/api/automation/type', { text: manualText, bot: activeMonitorBot }, {
                headers: { Authorization: `Bearer ${token}` }
            });
            setManualText('');
        } catch (err) {
            alert('Error al escribir: ' + (err.response?.data?.error || err.message));
        } finally {
            setIsInteracting(false);
        }
    };

    const sendManualKey = async (key) => {
        if (isInteracting) return;
        setIsInteracting(true);
        try {
            const token = localStorage.getItem('token');
            await axios.post('/api/automation/press-key', { key, bot: activeMonitorBot }, {
                headers: { Authorization: `Bearer ${token}` }
            });
        } catch (err) {
            alert('Error al enviar tecla: ' + (err.response?.data?.error || err.message));
        } finally {
            setIsInteracting(false);
        }
    };

    const killAutomation = async (botKeyToKill = null) => {
        const targetBot = typeof botKeyToKill === 'string' ? botKeyToKill : activeMonitorBot;
        const msg = targetBot === 'all'
            ? '¿Seguro que deseas detener TODOS los Bots de automatización activos?'
            : `¿Seguro que deseas detener el Bot ${targetBot} (${orgUsers[targetBot] || targetBot})? Los demás Bots seguirán ejecutándose normalmente.`;
        if (!window.confirm(msg)) return;
        setIsInteracting(true);
        try {
            const token = localStorage.getItem('token');
            const res = await axios.post('/api/automation/kill', { bot: targetBot }, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.data?.bots) {
                setBotsStatus(res.data.bots);
            }
            if (targetBot === 'all') {
                setIsMonitorExpanded(false);
            }
            alert(res.data?.message || 'Bot detenido por el usuario.');
        } catch (err) {
            alert('Error al detener: ' + (err.response?.data?.error || err.message));
        } finally {
            setIsInteracting(false);
        }
    };

    // Destrabar sesión de Bot OnBase (Watchdog Manual / Remoto)
    const handleUnlockBot = async (botKeyToUnlock = null) => {
        const targetBot = botKeyToUnlock || activeMonitorBot || '9224.4';
        setUnlockingBotKey(targetBot);
        try {
            const token = localStorage.getItem('token');
            const res = await axios.post('/api/automation/unlock-bot', {
                bot: targetBot,
                action: 'escape_and_close_modals'
            }, { headers: { Authorization: `Bearer ${token}` } });
            if (res.data?.bots) setBotsStatus(res.data.bots);
            setFrameTick(Date.now());
            alert(`🔓 ${res.data?.message || `Maniobra de desbloqueo ejecutada en Bot ${targetBot}.`}`);
        } catch (err) {
            alert('Error al destrabar Bot: ' + (err.response?.data?.error || err.message));
        } finally {
            setUnlockingBotKey(null);
        }
    };

    // Adelantar espera de 3 minutos entre oleadas para ingresar a verificar de inmediato
    const handleSkipVerifierWait = async (botKey = 'all') => {
        try {
            const token = localStorage.getItem('token');
            const res = await axios.post('/api/automation/skip-verifier-wait', { bot: botKey }, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.data?.bots) setBotsStatus(res.data.bots);
        } catch (err) {
            alert('Error al adelantar verificación: ' + (err.response?.data?.error || err.message));
        }
    };

    // Lanzar Bot 4 · Verificador OnBase (SGDEA Expediente) para un expediente o para todos los expedientes visibles
    const handleVerifyExpedientesOnBase = async (singleExpCode = null, autoReuploadMissing = true) => {
        const token = localStorage.getItem('token');
        const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
        let expCodes = [];
        if (singleExpCode) {
            expCodes = [singleExpCode];
        } else {
            const selectedDocsList = documents.filter(d => selectedDocsSet.has(d.id));
            const sourceDocs = selectedDocsList.length > 0 ? selectedDocsList : filteredDocs;
            expCodes = [...new Set(sourceDocs.map(d => (d.expediente_code || '').trim()).filter(Boolean))];
        }
        if (expCodes.length === 0) {
            return alert('No hay códigos de expediente válidos para verificar en OnBase.');
        }

        // Expandir automáticamente las carpetas (expedientes) que se van a verificar para ver sus documentos en tiempo real
        const matchingExpIds = documents
            .filter(d => expCodes.includes((d.expediente_code || '').trim()) && d.expediente_id)
            .map(d => d.expediente_id);
        if (matchingExpIds.length > 0) {
            setExpandedExpedientes(prev => [...new Set([...prev, ...matchingExpIds])]);
        }

        // Inicializar vista previa en tiempo real mientras conecta con OnBase
        const firstCode = expCodes[0];
        const firstExpDocs = documents
            .filter(d => (d.expediente_code || '').trim() === firstCode)
            .map((d, idx) => ({
                id: d.id,
                index: idx + 1,
                filename: d.filename,
                typology_name: d.typology_name,
                dbStatus: d.status,
                verifyState: 'verificando',
                matchedRow: 'Conectando con OnBase para verificar...'
            }));
        setLiveVerification({
            expedienteCode: firstCode,
            status: 'VERIFICANDO',
            step: `Iniciando sesión en OnBase y consultando carpeta "${firstCode}"...`,
            foundInOnBaseCount: 0,
            verifiedCount: 0,
            missingCount: 0,
            documents: firstExpDocs
        });
        setShowVerifierPanel(true);
        setVerifyingExpCode(singleExpCode || 'ALL');
        setActiveMonitorBot('VERIFICADOR');
        try {
            const res = await axios.post('/api/automation/verify-expedientes', {
                expedienteCodes: expCodes,
                stage: 'MANUAL',
                autoReuploadMissing
            }, { headers: authHeaders });
            if (res.data?.bots) {
                setBotsStatus(prev => ({ ...prev, ...res.data.bots }));
                setFrameTick(Date.now());
            }
            startStatusPolling();
        } catch (err) {
            setVerifyingExpCode(null);
            if (err.response?.data?.code === 'ONBASE_CREDS_REQUIRED') {
                setCredsError(err.response.data.error);
                setCredsModalOpen(true);
            }
            alert('Error al iniciar verificación en OnBase: ' + (err.response?.data?.error || err.message));
        }
    };

    const handleToggleAutoVerify5Min = async () => {
        try {
            const token = localStorage.getItem('token');
            const nextState = !autoVerifyEvery5Min;
            const res = await axios.post('/api/automation/toggle-auto-verify', {
                enabled: nextState
            }, { headers: { Authorization: `Bearer ${token}` } });
            setAutoVerifyEvery5Min(!!res.data?.autoVerifyEvery5Min);
            if (res.data?.bots) setBotsStatus(res.data.bots);
        } catch (err) {
            alert('Error al cambiar verificación periódica: ' + (err.response?.data?.error || err.message));
        }
    };

    const openAlertSettingsModal = async () => {
        setAlertModalOpen(true);
        try {
            const token = localStorage.getItem('token');
            const res = await axios.get('/api/automation/alert-settings', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.data?.settings) {
                setAlertSettingsForm(prev => ({ ...prev, ...res.data.settings }));
            }
        } catch {}
    };

    const handleSaveAlertSettings = async (e) => {
        if (e) e.preventDefault();
        setSavingAlertSettings(true);
        try {
            const token = localStorage.getItem('token');
            await axios.post('/api/automation/alert-settings', alertSettingsForm, {
                headers: { Authorization: `Bearer ${token}` }
            });
            alert('✅ Configuración de alertas a Móvil y Equipo guardada correctamente.');
            setAlertModalOpen(false);
        } catch (err) {
            alert('Error al guardar alertas: ' + (err.response?.data?.error || err.message));
        } finally {
            setSavingAlertSettings(false);
        }
    };

    const handleSendTestAlert = async () => {
        setTestingAlert(true);
        try {
            const token = localStorage.getItem('token');
            await axios.post('/api/automation/alert-settings', alertSettingsForm, {
                headers: { Authorization: `Bearer ${token}` }
            });
            const res = await axios.post('/api/automation/test-alert', {}, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.data?.alerts) notifyIncomingAlerts(res.data.alerts);
            alert('📲 Alerta de prueba enviada al Móvil (Ntfy / Telegram), Correo y Panel del Sistema.');
        } catch (err) {
            alert('Error enviando alerta de prueba: ' + (err.response?.data?.error || err.message));
        } finally {
            setTestingAlert(false);
        }
    };

    const handleClearAlerts = async () => {
        try {
            const token = localStorage.getItem('token');
            await axios.post('/api/automation/clear-alerts', {}, {
                headers: { Authorization: `Bearer ${token}` }
            });
            setSystemAlerts([]);
        } catch {}
    };

    const saveExpedienteCode = async (docId) => {
        try {
            const doc = documents.find(d => d.id === docId);
            if (!doc) return;
            const newCode = editingCode[docId];
            if (newCode === undefined || newCode === doc.expediente_code) return;

            await axios.put(`/api/expedientes/${doc.expediente_id}`, {
                expediente_code: newCode
            });
            setDocuments(prev => prev.map(d =>
                d.expediente_id === doc.expediente_id ? { ...d, expediente_code: newCode } : d
            ));
            console.log(`[CARGUE-AES] Código de expediente actualizado silenciosamente a: ${newCode}`);
        } catch (err) {
            console.error("Error al actualizar código de expediente:", err);
        }
    };

    // Sincronizar estado local (documentos, verificador y snapshots en vivo) tras OK manual o devolución a Pendiente
    const syncManualVerifyLocalState = ({ isOk = true, documentIds = [], expedienteIds = [] }) => {
        const docIdSet = new Set((Array.isArray(documentIds) ? documentIds : []).map(Number).filter(Boolean));
        const expIdSet = new Set((Array.isArray(expedienteIds) ? expedienteIds : []).map(Number).filter(Boolean));
        if (docIdSet.size === 0 && expIdSet.size === 0) return;

        const applyListUpdate = (list) => list.map(d => {
            const hit = docIdSet.has(Number(d.id)) || expIdSet.has(Number(d.expediente_id));
            if (!hit) return d;
            return {
                ...d,
                status: isOk ? 'Cargado' : 'Pendiente',
                onbase_verified: isOk ? 2 : 0,
                onbase_verify_stage: isOk ? 'Verificado Manualmente OK ✅' : null
            };
        });
        setDocuments(prev => applyListUpdate(prev));
        setVerifierDocs(prev => prev.length > 0 ? applyListUpdate(prev) : prev);

        const patchSnap = (snap) => {
            if (!snap || !Array.isArray(snap.documents)) return snap;
            const expHit = snap.expedienteId && expIdSet.has(Number(snap.expedienteId));
            let changed = false;
            const nextDocs = snap.documents.map(ld => {
                if (!ld) return ld;
                const hit = expHit || (ld.id && docIdSet.has(Number(ld.id)));
                if (!hit) return ld;
                changed = true;
                return {
                    ...ld,
                    verifyState: isOk ? 'cargado' : 'pendiente',
                    dbStatus: isOk ? 'Cargado' : 'Pendiente',
                    onbase_verify_stage: isOk ? 'Verificado Manualmente OK ✅' : null
                };
            });
            return changed ? { ...snap, documents: nextDocs } : snap;
        };
        setLiveVerification(prev => patchSnap(prev));
        setRecentVerifications(prev => Array.isArray(prev) ? prev.map(patchSnap) : prev);
    };

    // Marcar manualmente lote de documentos seleccionados como Cargado
    const handleMarkSelectedAsCargado = async () => {
        if (selectedDocs.length === 0) {
            alert('Seleccione al menos un documento marcando las casillas.');
            return;
        }
        if (!window.confirm(`¿Confirmas marcar ${selectedDocs.length} documento(s) seleccionado(s) como "Cargado" en AES (OnBase)?`)) {
            return;
        }
        try {
            const token = localStorage.getItem('token');
            const targetIds = [...selectedDocs];
            syncManualVerifyLocalState({ isOk: true, documentIds: targetIds });
            const res = await axios.post('/api/ades/mark-documents-cargado',
                { document_ids: targetIds },
                { headers: { Authorization: `Bearer ${token}` } }
            );
            alert(`✅ ${res.data?.message || 'Documentos marcados como Cargados correctamente en AES.'}`);
            setSelectedDocs([]);
            fetchPending();
            refreshVerifierIfActive(true);
        } catch (err) {
            alert('Error al marcar como cargado: ' + (err.response?.data?.error || err.message));
            fetchPending();
        }
    };

    // Marcar todo un expediente como Cargado
    const handleMarkExpedienteAsCargado = async (exp) => {
        if (!window.confirm(`¿Confirmas marcar TODOS los documentos del expediente "${exp.title}" (${exp.expediente_code}) como "Cargado" en AES (OnBase)?`)) {
            return;
        }
        try {
            const token = localStorage.getItem('token');
            syncManualVerifyLocalState({ isOk: true, expedienteIds: [exp.expediente_id] });
            const res = await axios.post('/api/ades/mark-documents-cargado',
                { expediente_ids: [exp.expediente_id] },
                { headers: { Authorization: `Bearer ${token}` } }
            );
            alert(`✅ ${res.data?.message || 'Expediente marcado como Cargado correctamente en AES.'}`);
            fetchPending();
            refreshVerifierIfActive(true);
        } catch (err) {
            alert('Error al marcar expediente: ' + (err.response?.data?.error || err.message));
            fetchPending();
        }
    };

    // Marcar un solo documento como Cargado
    const handleMarkSingleDocumentAsCargado = async (doc) => {
        if (!window.confirm(`¿Confirmas marcar el documento "${doc.typology_name}" (${doc.filename}) como "Cargado" en AES?`)) {
            return;
        }
        try {
            const token = localStorage.getItem('token');
            syncManualVerifyLocalState({ isOk: true, documentIds: [doc.id] });
            const res = await axios.post('/api/ades/mark-documents-cargado',
                { document_ids: [doc.id] },
                { headers: { Authorization: `Bearer ${token}` } }
            );
            alert(`✅ Documento marcado como Cargado en AES.`);
            fetchPending();
            refreshVerifierIfActive(true);
        } catch (err) {
            alert('Error al marcar documento: ' + (err.response?.data?.error || err.message));
            fetchPending();
        }
    };

    // ── ESTADO Y FUNCIONES DE LA PESTAÑA "VERIFICADOR" MANUAL DEL DIRECTOR ──
    const [verifierDocs, setVerifierDocs] = useState([]);
    const [verifierLoading, setVerifierLoading] = useState(false);
    const [verifierFilter, setVerifierFilter] = useState('PorRevisar'); // 'PorRevisar' | 'Todos' | 'VerificadosOK' | 'ConPendientes'
    const [verifierDepFilter, setVerifierDepFilter] = useState(scopedDepKey || 'all');
    const [verifierSearch, setVerifierSearch] = useState('');
    useEffect(() => {
        setVerifExpLimit(100);
    }, [verifierFilter, verifierDepFilter, verifierSearch]);
    const [verifierExpandedExps, setVerifierExpandedExps] = useState([]);
    const [verifierSelectedDocs, setVerifierSelectedDocs] = useState([]);
    const verifierSelectedSet = useMemo(() => new Set(verifierSelectedDocs), [verifierSelectedDocs]);
    const [verifierPreviewDocIds, setVerifierPreviewDocIds] = useState([]);
    const [copiedExpCode, setCopiedExpCode] = useState(null);
    const [verifierToast, setVerifierToast] = useState(null);
    const [autoRequeueMissing, setAutoRequeueMissing] = useState(true);
    const [downloadingVerifyExcel, setDownloadingVerifyExcel] = useState(false);

    const handleLaunchIndiceAudit = async ({ codes = null, scope = null, label = '' } = {}) => {
        try {
            if (scopedDepKey && (!myCreds.onbase_user || !myCreds.hasPassword)) {
                setCredsError('Configure su Usuario y Contraseña de OnBase antes de usar el Bot Auditor.');
                setCredsModalOpen(true);
                return;
            }
            const token = localStorage.getItem('token');
            const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
            const payload = {
                autoRequeueMissing,
                dependency: scopedDepKey || verifierDepFilter,
                search: verifierSearch || ''
            };
            if (Array.isArray(codes) && codes.length > 0) {
                payload.expedienteCodes = codes;
            } else if (scope) {
                payload.scope = scope;
                payload.limit = 600;
            }
            setActiveMonitorBot('VERIFICADOR');
            const res = await axios.post('/api/automation/verify-expedientes', payload, { headers: authHeaders });
            if (res.data?.bots) {
                setBotsStatus(prev => ({ ...prev, ...res.data.bots }));
                setFrameTick(Date.now());
            }
            showVerifierNotice(res.data?.message || `🔍 Auditoría Índice Electrónico iniciada${label ? ` (${label})` : ''}`);
            startStatusPolling();
        } catch (err) {
            if (err.response?.data?.code === 'ONBASE_CREDS_REQUIRED') {
                setCredsError(err.response.data.error);
                setCredsModalOpen(true);
            }
            alert('No se pudo iniciar la auditoría por Índice Electrónico: ' + (err.response?.data?.error || err.message));
        }
    };

    const handleDownloadVerifyExcel = async () => {
        setDownloadingVerifyExcel(true);
        try {
            const token = localStorage.getItem('token');
            const params = new URLSearchParams();
            if (verifierDepFilter && verifierDepFilter !== 'all') params.set('dependency', verifierDepFilter);
            if (verifierFilter && verifierFilter !== 'Todos') params.set('filter', verifierFilter);
            if (verifierSearch && verifierSearch.trim()) params.set('search', verifierSearch.trim());

            const res = await axios.get(`/api/automation/verification-excel?${params.toString()}`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                responseType: 'blob'
            });
            const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = blobUrl;
            link.setAttribute('download', `Conciliacion_Indice_Electronico_AES_${new Date().toISOString().slice(0, 10)}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(blobUrl);
        } catch (err) {
            alert('Error descargando Excel de conciliación: ' + (err.response?.data?.error || err.message));
        } finally {
            setDownloadingVerifyExcel(false);
        }
    };

    const showVerifierNotice = (msg) => {
        setVerifierToast(msg);
        setTimeout(() => setVerifierToast(null), 2600);
    };

    const fetchVerifierDocuments = async (silent = false) => {
        if (!silent) setVerifierLoading(true);
        try {
            const res = await axios.get('/api/ades/pending?status=Todos');
            const data = Array.isArray(res.data) ? res.data : [];
            verifierDirtyRef.current = false;
            setVerifierDocs(data);
        } catch (err) {
            console.error('Error cargando documentos del Verificador:', err);
        } finally {
            if (!silent) setVerifierLoading(false);
        }
    };

    const refreshVerifierIfActive = (silent = true) => {
        if (activeTabRef.current === 'verificador') {
            fetchVerifierDocuments(silent);
        } else {
            verifierDirtyRef.current = true;
        }
    };

    useEffect(() => {
        if (activeTab === 'verificador' && (verifierDirtyRef.current || verifierDocs.length === 0)) {
            fetchVerifierDocuments();
        }
    }, [activeTab]);

    const openExpedienteInVerificador = (exp) => {
        setActiveTab('verificador');
        if (exp?.expediente_code) {
            setVerifierSearch(exp.expediente_code);
            setVerifierFilter('Todos');
        }
        if (exp?.expediente_id) {
            setVerifierExpandedExps(prev => prev.includes(exp.expediente_id) ? prev : [...prev, exp.expediente_id]);
        }
        fetchVerifierDocuments();
    };

    const handleManualVerifyAction = async ({ action = 'ok', documentIds = [], expedienteIds = [], label = '' }) => {
        try {
            const token = localStorage.getItem('token');
            const isOk = action === 'ok';
            // Actualización optimista inmediata en ambas tablas (Verificador, Gestión de Cargue y snapshots en vivo)
            syncManualVerifyLocalState({ isOk, documentIds, expedienteIds });

            await axios.post(
                '/api/ades/manual-verify',
                { action, document_ids: documentIds, expediente_ids: expedienteIds },
                { headers: { Authorization: `Bearer ${token}` } }
            );

            if (documentIds.length > 0) {
                setVerifierSelectedDocs(prev => prev.filter(id => !documentIds.includes(id)));
            }
            showVerifierNotice(
                isOk
                    ? `✅ OK confirmado${label ? `: ${label}` : ''}`
                    : `↩️ Devuelto a Pendiente para cargue${label ? `: ${label}` : ''}`
            );
            fetchPending();
            fetchVerifierDocuments(true);
        } catch (err) {
            alert('Error al actualizar estado de verificación: ' + (err.response?.data?.error || err.message));
            fetchPending();
            fetchVerifierDocuments();
        }
    };

    const handleCopyExpCode = (code) => {
        if (!code) return;
        try {
            navigator.clipboard.writeText(code);
            setCopiedExpCode(code);
            setTimeout(() => setCopiedExpCode(null), 1800);
        } catch {}
    };

    // --- CREACION MASIVA LOGIC ---
    const handleMassChange = (e) => {
        const { id, value } = e.target;
        setFormData({ ...formData, [id]: value });

        if (id === 'subserie') {
            const selected = allSubseries.find(s => s.subseries_code === value);
            if (selected && selected.metadata_labels) {
                let labels = {};
                try {
                    labels = typeof selected.metadata_labels === 'string'
                        ? JSON.parse(selected.metadata_labels)
                        : selected.metadata_labels;
                } catch { labels = {}; }
                setCurrentLabels(labels);
            } else {
                setCurrentLabels({});
            }
        }
    };

    const handleMassSubmit = (e) => {
        e.preventDefault();
        
        let val1 = formData.valor1 || '';
        let val3 = formData.valor3 || '';
        const v1Clean = val1.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
        const v3Clean = val3.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

        if (v1Clean === 'tecnico' && v3Clean.startsWith('tecnologo')) {
            val1 = 'TECNÓLOGO';
            setFormData(prev => ({ ...prev, valor1: 'TECNÓLOGO' }));
        }

        const metadata = {
            valor1: val1, valor2: formData.valor2,
            valor3: formData.valor3, valor4: formData.valor4,
            valor5: formData.valor5, valor6: formData.valor6,
            valor7: formData.valor7, valor8: formData.valor8
        };
        const newExpediente = {
            ...formData,
            metadata_values: metadata,
            assigned_user_id: individualResponsible ? individualResponsible.id : null,
            assigned_user_name: individualResponsible ? individualResponsible.full_name : '',
            id: Date.now()
        };
        setExpedientes([...expedientes, newExpediente]);
        setFormData({
            ...formData,
            expediente_code: '',
            title: '',
            valor1: '', valor2: '', valor3: '', valor4: '',
            valor5: '', valor6: '', valor7: '', valor8: ''
        });
        setIndividualResponsible(null);
        setIndividualSearchText('');
    };

    const handleMassDelete = (index) => {
        const newExps = [...expedientes];
        newExps.splice(index, 1);
        setExpedientes(newExps);
    };

    const handleSaveToBackend = async () => {
        if (expedientes.length === 0) return alert("No hay datos para guardar.");
        setMassCreationLoading(true);
        setMassCreationStatus('Guardando...');
        const expedientesSnapshot = [...expedientes];
        const responsiblesSnapshot = [...selectedResponsibles];
        try {
            const token = localStorage.getItem('token');
            const res = await axios.post('/api/expedientes/mass', {
                expedientes: expedientesSnapshot,
                assigned_user_ids: responsiblesSnapshot.map(u => u.id)
            }, { headers: { Authorization: `Bearer ${token}` } });
            
            const { message, errors, created_ids } = res.data;
            
            if (errors && errors.length > 0) {
                const errDetail = errors.slice(0, 3).map(e => `• ${e.expediente}: ${e.error}`).join('\n');
                const moreMsg = errors.length > 3 ? `\n...y ${errors.length - 3} más.` : '';
                setMassCreationStatus(`⚠️ ${message}`);
                alert(`${message}\n\nErrores detectados:\n${errDetail}${moreMsg}`);
            } else {
                setMassCreationStatus('¡Guardado exitoso en base de datos!');
                setExpedientes([]);
                setSelectedResponsibles([]);
                
                // Si el autoLote está activado y se crearon expedientes
                if (autoLote && created_ids && created_ids.length > 0) {
                    try {
                        const nombreLote = `Lote Excel (AES) - ${new Date().toLocaleString('es-CO')}`;
                        let fallbackUserId = null;
                        try {
                           const payload = JSON.parse(atob(token.split('.')[1]));
                           if (payload.role !== 'superadmin') {
                               fallbackUserId = payload.id;
                           }
                        } catch(e) {}

                        const packagesToCreate = [];
                        if (responsiblesSnapshot.length > 0) {
                            for (const resp of responsiblesSnapshot) {
                                packagesToCreate.push({
                                    nombre: responsiblesSnapshot.length > 1 ? `${nombreLote} (${resp.full_name})` : nombreLote,
                                    user_id: resp.id,
                                    expediente_ids: created_ids
                                });
                            }
                        } else {
                            const byAssignedUser = new Map();
                            expedientesSnapshot.forEach((exp, idx) => {
                                const expId = created_ids[idx];
                                if (!expId) return;
                                const targetUid = Number(exp.assigned_user_id) || fallbackUserId;
                                if (!targetUid) return;
                                if (!byAssignedUser.has(targetUid)) byAssignedUser.set(targetUid, []);
                                byAssignedUser.get(targetUid).push(expId);
                            });
                            if (byAssignedUser.size === 0 && fallbackUserId) {
                                packagesToCreate.push({ nombre: nombreLote, user_id: fallbackUserId, expediente_ids: created_ids });
                            } else {
                                for (const [uid, idsForUser] of byAssignedUser.entries()) {
                                    packagesToCreate.push({
                                        nombre: nombreLote,
                                        user_id: uid,
                                        expediente_ids: idsForUser
                                    });
                                }
                            }
                        }

                        for (const pkg of packagesToCreate) {
                            await axios.post('/api/seguimiento/paquetes', {
                                nombre: pkg.nombre,
                                descripcion: 'Lote creado automáticamente desde Cargue AES',
                                user_id: pkg.user_id,
                                expediente_ids: pkg.expediente_ids
                            }, { headers: { Authorization: `Bearer ${token}` } });
                        }
                        
                        if (packagesToCreate.length > 0) {
                            alert(`✅ ¡Guardado exitoso!\nSe creó automáticamente el paquete de seguimiento "${nombreLote}".`);
                        } else {
                            alert('✅ ¡Guardado exitoso en base de datos!');
                        }
                    } catch (loteErr) {
                        console.error('Error creando lote automático:', loteErr);
                        alert(`Los expedientes se guardaron, pero hubo un error al crear el lote de seguimiento: ${loteErr.response?.data?.error || loteErr.message}`);
                    }
                } else if (created_ids && created_ids.length > 0) {
                    alert('✅ ¡Guardado exitoso en base de datos!');
                }
            }
        } catch (err) {
            console.error(err);
            setMassCreationStatus('Error: ' + (err.response?.data?.error || err.message));
        } finally {
            setMassCreationLoading(false);
        }
    };

    const handleExportTemplate = () => {
        const dataToExport = expedientes.length > 0 ? expedientes.map(exp => {
            const row = {
                "Codigo Expediente": exp.expediente_code,
                "Id Caja": exp.box_id,
                "Fecha Apertura": exp.opening_date,
                "Subserie": exp.subserie,
                "Tipo Almacenamiento": exp.storage_type,
                "Titulo": exp.title,
            };
            for (let i = 1; i <= 8; i++) {
                const label = currentLabels[`meta_${i}`] || `Valor${i}`;
                row[label] = exp.metadata_values[`valor${i}`] || '';
            }
            return row;
        }) : [{
            "Codigo Expediente": "EXP-001", "Id Caja": "123", "Fecha Apertura": "2026-01-01",
            "Subserie": "100.1", "Tipo Almacenamiento": "Fisico", "Titulo": "Ejemplo"
        }];

        const ws = XLSX.utils.json_to_sheet(dataToExport);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Expedientes");
        XLSX.writeFile(wb, "Plantilla_Expedientes_AES.xlsx");
    };

    const normalizeText = (str) => {
        if (!str) return '';
        return str.toString()
            .toLowerCase()
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Remove accents
            .replace(/[\s\-_]/g, '') // Remove spaces, dashes, underscores
            .trim();
    };

    const parseDate = (val) => {
        if (!val) return '';
        if (typeof val === 'number') {
            // Excel serial date to YYYY-MM-DD
            const date = new Date(Math.round((val - 25569) * 86400 * 1000));
            return date.toISOString().split('T')[0];
        }
        return String(val).trim();
    };

    const autoSaveLabels = async (subseriesCode, labels) => {
        try {
            const resSub = await axios.get(`/api/trd/subseries/all`);
            const sub = (resSub.data.data || []).find(s => s.subseries_code === subseriesCode);
            if (!sub) return;

            await axios.post('/api/trd/metadata-labels', {
                type: sub.type || 'subseries',
                id: sub.id,
                labels: labels
            });
        } catch (err) {
            console.error("Error auto-saving labels:", err);
        }
    };

    const getRowWarnings = (exp) => {
        const w = [];
        if (!exp.subserie) w.push('Sin código TRD');
        if (!exp.title || exp.title.trim() === '' || exp.title === 'Sin Título') w.push('⚠️ Sin título — la carpeta se creará mal');
        if (!exp.opening_date) w.push('Sin fecha');
        return w;
    };

    const hasCriticalWarnings = (exp) => {
        return !exp.title || exp.title.trim() === '' || exp.title === 'Sin Título';
    };

    const updatePreviewRow = (idx, field, value) => {
        setPreviewData(prev => prev.map((row, i) => i === idx ? { ...row, [field]: value } : row));
    };

    // Valida si un código TRD existe en el catálogo del sistema
    const validTRDCodes = new Set(
        allSubseries.flatMap(s => [
            s.subseries_code, s.concatenated_code, s.series_code
        ].filter(Boolean)).map(c => String(c).trim())
    );
    const isValidTRD = (code) => !!code && validTRDCodes.has(String(code).trim());

    const handleConfirmPreview = async () => {
        setExpedientes(prev => [...prev, ...previewData]);
        if (Object.keys(previewLabels).length > 0) {
            setCurrentLabels(previewLabels);
            const uniqueSubseries = [...new Set(previewData.map(e => e.subserie).filter(Boolean))];
            for (const subserieCod of uniqueSubseries) {
                await autoSaveLabels(subserieCod, previewLabels);
            }
            try {
                const res = await axios.get('/api/trd/subseries/all');
                setAllSubseries(res.data.data || []);
            const typRes = await axios.get('/api/trd/all-typologies');
            setAllTypologies(typRes.data?.data || []);
            } catch (e) { console.error(e); }
        }
        setShowPreviewModal(false);
        setPreviewData([]);
        setPreviewLabels({});
    };

    const handleMassFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        console.log("Iniciando carga de archivo:", file.name);

        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const data = evt.target.result;
                const wb = XLSX.read(data, { type: 'array' });
                const wsname = wb.SheetNames[0];
                const ws = wb.Sheets[wsname];

                // ── Detección automática de fila de encabezados ──────────────
                const range = XLSX.utils.decode_range(ws['!ref']);
                const knownColSynonyms = [
                    'Codigo Expediente','Cod Exp','Nro Expediente','Expediente',
                    'Id Caja','Caja','Caja No',
                    'Fecha Apertura','Fecha Inicio','Apertura','Fecha',
                    'Subserie','Cod Subserie','Codigo Subserie',
                    'Tipo Almacenamiento','Tipo Almacen','Soporte',
                    'Titulo','Nombre Expediente','Asunto','Descripcion',
                    'Valor 1','Valor 2','Valor 3','Valor 4','Metadato 1','Meta 1',
                ];
                const normalizedKnown = knownColSynonyms.map(normalizeText);

                let bestHeaderRow = range.s.r;
                let bestScore = 0;
                const scanLimit = Math.min(range.s.r + 14, range.e.r);
                for (let R = range.s.r; R <= scanLimit; ++R) {
                    let score = 0;
                    for (let C = range.s.c; C <= range.e.c; ++C) {
                        const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
                        if (cell && cell.v) {
                            if (normalizedKnown.includes(normalizeText(String(cell.v)))) score++;
                        }
                    }
                    if (score > bestScore) { bestScore = score; bestHeaderRow = R; }
                }
                console.log(`[EXCEL] Encabezados en fila ${bestHeaderRow + 1} (score: ${bestScore})`);

                // Recortar el sheet desde la fila de encabezados detectada
                const wsClipped = {};
                for (const addr in ws) {
                    if (addr.startsWith('!')) continue;
                    const cc = XLSX.utils.decode_cell(addr);
                    if (cc.r >= bestHeaderRow) wsClipped[addr] = ws[addr];
                }
                wsClipped['!ref'] = XLSX.utils.encode_range({ s: { r: bestHeaderRow, c: range.s.c }, e: range.e });

                const jsonData = XLSX.utils.sheet_to_json(wsClipped, { defVal: '' });
                console.log(`[EXCEL] Registros extraídos: ${jsonData.length}`);

                if (jsonData.length === 0) {
                    alert("El archivo está vacío o no tiene datos legibles.");
                    return;
                }

                // Leer encabezados de la fila detectada
                const firstRow = [];
                for (let C = range.s.c; C <= range.e.c; ++C) {
                    const cell = ws[XLSX.utils.encode_cell({ r: bestHeaderRow, c: C })];
                    if (cell && cell.v) firstRow.push(String(cell.v));
                }
                const allHeaders = firstRow.length > 0 ? firstRow : Object.keys(jsonData[0] || {});
                console.log("Cabeceras reales detectadas:", allHeaders);
                const normalizedHeaders = allHeaders.map(h => ({ original: h, normalized: normalizeText(h) }));

                // --- MAPPING LOGIC ---
                const findHeader = (synonyms) => {
                    const found = normalizedHeaders.find(h => synonyms.some(s => h.normalized === normalizeText(s)));
                    return found ? found.original : null;
                };

                const colMap = {
                    expediente_code: findHeader([
                        'Codigo Expediente', 'Cod Exp', 'Nro Expediente', 'Expediente',
                        'Numero Expediente', 'No Expediente', 'No. Expediente',
                        'ID Expediente', 'Codigo', 'Cod', 'No', 'Numero', 'N'
                    ]),
                    box_id: findHeader(['Id Caja', 'Caja', 'Caja No', 'No Caja', 'Numero Caja', 'Box']),
                    opening_date: findHeader([
                        'Fecha Apertura', 'Fecha Inicio', 'Apertura', 'Fecha',
                        'Fecha Ingreso', 'Fecha Creacion', 'Fecha Matricula', 'Fecha de Inicio',
                        'Fecha de Grado', 'Fecha Grado', 'Ano', 'Year', 'Vigencia'
                    ]),
                    subserie: findHeader([
                        'Subserie', 'Cod Subserie', 'Codigo Subserie',
                        'Codigo Serie Subserie', 'Cod Serie Subserie', 'Serie Subserie',
                        'TRD', 'Cod TRD', 'Codigo TRD', 'Codigo de la Serie',
                        'Cod Serie', 'Codigo Serie', 'Serie', 'Clasificacion TRD',
                        'Clasificacion', 'Tabla Retencion', 'Tabla de Retencion',
                        'Tipo Expediente', 'Tipo de Expediente'
                    ]),
                    storage_type: findHeader([
                        'Tipo Almacenamiento', 'Tipo Almacen', 'Soporte', 'Medio',
                        'Tipo Soporte', 'Formato', 'Tipo'
                    ]),
                    title: findHeader([
                        'Titulo', 'Nombre Expediente', 'Asunto', 'Descripcion',
                        'Nombre', 'Nombres', 'Nombre Completo', 'Nombre del Estudiante',
                        'Aprendiz', 'Nombre Aprendiz', 'Beneficiario',
                        'Nombre del Trabajador', 'Trabajador', 'Funcionario',
                        'Contratista', 'Nombre Contratista', 'Denominacion'
                    ]),
                    responsable: findHeader(['Responsable', 'Asignado a', 'AsignadoA', 'Responsables', 'Asignado'])
                };

                // Detect metadata headers (Valor 1 - 8)
                const metadataCols = Array(8).fill(null);
                for (let i = 1; i <= 8; i++) {
                    const h = findHeader([`Valor ${i}`, `Valor${i}`, `Metadato ${i}`, `Metadato${i}`, `Meta ${i}`, `Meta${i}`]);
                    if (h) metadataCols[i - 1] = h;
                }

                // If some slots are still empty, use headers that are NOT standard
                const standardOriginals = Object.values(colMap).filter(Boolean);
                const metadataOriginals = metadataCols.filter(Boolean);
                const unmappedHeaders = allHeaders.filter(h => !standardOriginals.includes(h) && !metadataOriginals.includes(h));

                unmappedHeaders.forEach(h => {
                    for (let i = 0; i < 8; i++) {
                        if (!metadataCols[i]) {
                            metadataCols[i] = h;
                            break;
                        }
                    }
                });

                const newExpedientes = jsonData.map((row, index) => {
                    const metadata = {};
                    for (let i = 1; i <= 8; i++) {
                        const colName = metadataCols[i - 1];
                        let val = '';
                        if (colName && row[colName] !== undefined) {
                            val = String(row[colName]);
                        } else {
                            const altH = findHeader([`valor${i}`, `valor ${i}`, `valor_${i}`]);
                            if (altH && row[altH] !== undefined) val = String(row[altH]);
                        }
                        metadata[`valor${i}`] = val.trim();
                    }

                    // Auto-correction rule Técnico -> Tecnólogo
                    const v1 = metadata.valor1 || '';
                    const v3 = metadata.valor3 || '';
                    const v1Clean = v1.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                    const v3Clean = v3.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                    if (v1Clean === 'tecnico' && v3Clean.startsWith('tecnologo')) {
                        metadata.valor1 = 'TECNÓLOGO';
                    }

                    let assigned_user_id = null;
                    let assigned_user_name = '';
                    if (colMap.responsable && row[colMap.responsable]) {
                        const respVal = normalizeText(String(row[colMap.responsable]));
                        const foundUser = activeUsers.find(u => 
                            normalizeText(u.full_name) === respVal || 
                            normalizeText(u.email) === respVal || 
                            normalizeText(u.document_no) === respVal
                        );
                        if (foundUser) {
                            assigned_user_id = foundUser.id;
                            assigned_user_name = foundUser.full_name;
                        }
                    }

                    return {
                        id: Date.now() + index + Math.random(),
                        expediente_code: colMap.expediente_code ? String(row[colMap.expediente_code] || '').trim() : '',
                        box_id: colMap.box_id ? String(row[colMap.box_id] || '').trim() : '',
                        opening_date: parseDate(colMap.opening_date ? row[colMap.opening_date] : ''),
                        subserie: colMap.subserie ? String(row[colMap.subserie] || '').trim() : '',
                        storage_type: colMap.storage_type ? String(row[colMap.storage_type] || '').trim() : 'Fisico',
                        title: colMap.title ? String(row[colMap.title] || '').trim() : '',
                        metadata_values: metadata,
                        assigned_user_id,
                        assigned_user_name
                    };
                });

                if (newExpedientes.length > 0) {
                    const labelsMap = {};
                    metadataCols.forEach((h, i) => {
                        if (h && i < 8) labelsMap[`meta_${i + 1}`] = h;
                    });
                    setPreviewLabels(labelsMap);
                    setPreviewData(newExpedientes);
                    setShowPreviewModal(true);
                } else {
                    alert("No se pudieron extraer registros válidos del archivo.");
                }

            } catch (err) {
                console.error("Error leyendo el archivo:", err);
                alert("Error crítico al leer el archivo Excel.");
            }
        };
        reader.readAsArrayBuffer(file);
        e.target.value = null;
    };

    const toggleExpediente = (expId) => {
        setExpandedExpedientes(prev =>
            prev.includes(expId) ? prev.filter(id => id !== expId) : [...prev, expId]
        );
    };

    const handleSelectExpediente = (exp, checked) => {
        const pendingDocIds = exp.documents.filter(d => d.status === 'Pendiente' && !d.is_duplicate_typology).map(d => d.id);
        if (checked) {
            setSelectedDocs(prev => [...new Set([...prev, ...pendingDocIds])]);
        } else {
            setSelectedDocs(prev => prev.filter(id => !pendingDocIds.includes(id)));
        }
    };

    const handleSelectSubserieGroup = (subCode, checked) => {
        const targetSub = String(subCode || '').trim() || 'SIN-SUBSERIE';
        const subDocIds = filteredDocs
            .filter(d => (String(d.subserie || '').trim() || 'SIN-SUBSERIE') === targetSub && d.status === 'Pendiente' && !d.is_duplicate_typology)
            .map(d => d.id);
        if (checked) {
            setSelectedDocs(prev => [...new Set([...prev, ...subDocIds])]);
        } else {
            setSelectedDocs(prev => prev.filter(id => !subDocIds.includes(id)));
        }
    };

    // Group filteredDocs by expediente and sort by Subcategoría Subserie TRD -> Código Expediente -> Orden Tipología TRD (memoizado)
    const { groupedExpedientes, subserieGroupMeta } = useMemo(() => {
        const list = [];
        const expGroupMap = new Map();
        const catByCode = new Map();
        for (const s of allSubseries) {
            if (s.subseries_code) catByCode.set(s.subseries_code, s);
            if (s.concatenated_code) catByCode.set(s.concatenated_code, s);
            if (s.series_code) catByCode.set(s.series_code, s);
        }

        for (let i = 0; i < filteredDocs.length; i++) {
            const doc = filteredDocs[i];
            const expId = doc.expediente_id || 999999;
            let group = expGroupMap.get(expId);
            if (!group) {
                const codeSub = String(doc.subserie || '').trim();
                const catMatch = catByCode.get(codeSub);
                group = {
                    expediente_id: doc.expediente_id,
                    expediente_code: doc.expediente_code || '',
                    title: doc.title || 'Expediente Sin Título',
                    subserie: codeSub,
                    subserie_name: doc.subserie_name || doc.series_name || catMatch?.subseries_name || catMatch?.series_name || '',
                    box_id: doc.box_id || '',
                    storage_type: doc.storage_type || '',
                    opening_date: doc.opening_date || '',
                    expediente_metadata: doc.expediente_metadata || {},
                    has_first_three_typologies: doc.has_first_three_typologies ?? true,
                    dependency_name: doc.dependency_name || 'Subdirección de Centro',
                    dependency_code: doc.dependency_code || getDocBotKey(doc),
                    target_onbase_user: doc.target_onbase_user || getDepBadge(getDocBotKey(doc)).user,
                    documents: []
                };
                expGroupMap.set(expId, group);
                list.push(group);
            }
            group.documents.push(doc);
        }

        for (let i = 0; i < list.length; i++) {
            list[i].documents.sort((a, b) => {
                const ordA = Number(a.typology_order ?? 9999);
                const ordB = Number(b.typology_order ?? 9999);
                if (ordA !== ordB) return ordA - ordB;
                return (a.id || 0) - (b.id || 0);
            });
        }

        list.sort((a, b) => {
            const subA = a.subserie || 'ZZZZ';
            const subB = b.subserie || 'ZZZZ';
            if (subA !== subB) return subA.localeCompare(subB, undefined, { numeric: true });
            return String(a.expediente_code || '').localeCompare(String(b.expediente_code || ''), undefined, { numeric: true });
        });

        const subMeta = new Map();
        for (let i = 0; i < list.length; i++) {
            const g = list[i];
            const k = g.subserie || 'SIN-SUBSERIE';
            let entry = subMeta.get(k);
            if (!entry) {
                entry = { exps: [], pendingDocIds: [], maxWaves: 0 };
                subMeta.set(k, entry);
            }
            entry.exps.push(g);
            let nonDupCount = 0;
            for (let j = 0; j < g.documents.length; j++) {
                const d = g.documents[j];
                if (!d.is_duplicate_typology) {
                    nonDupCount += 1;
                    if (d.status === 'Pendiente') entry.pendingDocIds.push(d.id);
                }
            }
            if (nonDupCount > entry.maxWaves) entry.maxWaves = nonDupCount;
        }

        return { groupedExpedientes: list, subserieGroupMeta: subMeta };
    }, [filteredDocs, allSubseries, orgUsers]);

    const visibleGroupedExpedientes = useMemo(
        () => groupedExpedientes.slice(0, cargueExpLimit),
        [groupedExpedientes, cargueExpLimit]
    );

    if (!isAdmin && hasModuleAccess === null) {
        return (
            <div style={{ padding: '60px', textAlign: 'center', color: '#475569', fontWeight: '600' }}>
                Verificando permisos de Cargue AES...
            </div>
        );
    }

    if (!isAuthorized) {
        return (
            <div style={{ padding: '40px', maxWidth: '600px', margin: '80px auto', textAlign: 'center', background: '#fff', borderRadius: '16px', boxShadow: '0 10px 25px rgba(0,0,0,0.05)', border: '1px solid #ffebee' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '80px', height: '80px', borderRadius: '50%', backgroundColor: '#ffebee', color: '#c62828', marginBottom: '24px' }}>
                    <AlertCircle size={40} />
                </div>
                <h1 style={{ fontSize: '24px', fontWeight: 'bold', color: '#b71c1c', margin: '0 0 12px 0' }}>Acceso Restringido</h1>
                <p style={{ fontSize: '15px', color: '#555', lineHeight: '1.6', margin: '0 0 24px 0' }}>
                    Esta sección y la ejecución del <strong>Cargue AES (OnBase)</strong> requieren permiso habilitado por el Administrador del sistema.
                </p>
                <div style={{ fontSize: '13px', color: '#888', borderTop: '1px solid #eee', paddingTop: '16px' }}>
                    Si considera que esto es un error, por favor comuníquese con el Administrador de TI.
                </div>
            </div>
        );
    }

    const anyBotRunning = Object.values(botsStatus || {}).some(b => b?.running);

    const selectedPendingDocsList = documents.filter(d => selectedDocsSet.has(d.id) && d.status === 'Pendiente');
    const sharedBotCards = isAdmin ? [
        { key: '9224', icon: '🏢', title: 'Bot 1 · Subdirección', code: '9224', user: orgUsers['9224'] || 'TVILLAMIZARJ', count: selectedPendingDocsList.filter(d => getDocBotKey(d) === '9224').length, bg: '#EFF6FF', border: '#93C5FD', color: '#003893', isVerifier: false },
        { key: '9224.4', icon: '🎓', title: 'Bot 2 · Formación', code: '9224.4', user: orgUsers['9224.4'] || 'EDHERNANDEZM', count: selectedPendingDocsList.filter(d => getDocBotKey(d) === '9224.4').length, bg: '#EFF6FF', border: '#93C5FD', color: '#0C2146', isVerifier: false },
        { key: '9224.2', icon: '📚', title: 'Bot 3 · Adm. Educativa', code: '9224.2', user: orgUsers['9224.2'] || 'luepitar', count: selectedPendingDocsList.filter(d => getDocBotKey(d) === '9224.2').length, bg: '#EFF6FF', border: '#93C5FD', color: '#0C2146', isVerifier: false },
        ...(dependencyFilter === '681040' || documents.some(d => getDocBotKey(d) === '681040')
            ? [{ key: '681040', icon: '🏛️', title: 'Bot 5 · Rel. Corporativas', code: '681040', user: orgUsers['681040'] || 'Sin configurar', count: selectedPendingDocsList.filter(d => getDocBotKey(d) === '681040').length, bg: '#EFF6FF', border: '#93C5FD', color: '#003893', isVerifier: false }]
            : [])
    ] : [
        { key: '681040', icon: '🏛️', title: 'Bot 5 · Relaciones Corporativas', code: '681040', user: myCreds.onbase_user || orgUsers['681040'] || 'Sin configurar', count: selectedPendingDocsList.filter(d => getDocBotKey(d) === '681040').length, bg: '#EFF6FF', border: '#93C5FD', color: '#003893', isVerifier: false }
    ];

    const liveMonitorSharedProps = {
        isAdmin,
        orgUsers,
        myCreds,
        botsStatus,
        activeMonitorBot,
        setActiveMonitorBot,
        activeBotState,
        liveFrame,
        frameTick,
        logs,
        automationSteps,
        currentStepIndex,
        automationError,
        automationLoading,
        mosaicView,
        setMosaicView,
        handleImageClick,
        clickPoint,
        manualText,
        setManualText,
        sendManualText,
        sendManualKey,
        isInteracting,
        handleUnlockBot,
        unlockingBotKey,
        killAutomation,
        handleRunAutomation,
        handleVerifyExpedientesOnBase,
        verifyingExpCode,
        handleSkipVerifierWait,
        launchingBot,
        botCards: sharedBotCards
    };

    return (
        <div className="cargue-ades-container" style={{ padding: 0, width: '100%', maxWidth: '100%', minWidth: 0 }}>
            <div className="module-hero">
                <div className="module-hero-inner">
                    <div style={{ minWidth: 0 }}>
                        <h1 className="aes-page-title" style={{ margin: 0, color: '#FFFFFF', fontSize: '22px', fontWeight: 800, letterSpacing: '-0.01em' }}>
                            {scopedDepKey ? 'Cargue AES · Relaciones Corporativas' : 'Cargue AES (OnBase)'}
                        </h1>
                        <p style={{ margin: '4px 0 0', color: 'rgba(226, 232, 240, 0.88)', fontSize: '12.5px' }}>
                            Automatización multi-bot, auditoría SGDEA por huella MD5 y control de cargue
                        </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        {!isAdmin && (
                            <button
                                type="button"
                                onClick={() => { setCredsError(''); setCredsModalOpen(true); }}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '7px',
                                    padding: '8px 13px', borderRadius: '8px',
                                    border: (myCreds.onbase_user && myCreds.hasPassword) ? '1px solid rgba(255,255,255,0.28)' : '2px solid #F59E0B',
                                    backgroundColor: (myCreds.onbase_user && myCreds.hasPassword) ? 'rgba(255,255,255,0.14)' : '#FEF3C7',
                                    color: (myCreds.onbase_user && myCreds.hasPassword) ? '#FFFFFF' : '#78350F',
                                    fontWeight: 700, fontSize: '12px', cursor: 'pointer'
                                }}
                            >
                                <Key size={14} />
                                {(myCreds.onbase_user && myCreds.hasPassword)
                                    ? `OnBase: ${myCreds.onbase_user}`
                                    : 'Configurar Credenciales OnBase'}
                            </button>
                        )}
                        {activeTab === 'cargue' && (
                            <div className="ca-view-switcher" role="group" aria-label="Modo de vista Cargue AES">
                                <button
                                    type="button"
                                    className={`ca-view-btn ${layoutMode === 'split' ? 'active' : ''}`}
                                    onClick={() => { setLayoutMode('split'); setShowLiveMonitor(true); }}
                                    title="Ver tabla de expedientes junto al monitor en vivo"
                                >
                                    <Columns2 size={14} /> Tabla + Monitor
                                </button>
                                <button
                                    type="button"
                                    className={`ca-view-btn ${layoutMode === 'live' ? 'active' : ''}`}
                                    onClick={() => { setLayoutMode('live'); setShowLiveMonitor(true); }}
                                    title="Abrir Sala de Control en pantalla grande para ver trabajar al Bot"
                                >
                                    <Tv size={14} /> Ver Bot en Vivo
                                    {anyBotRunning && (
                                        <span className="ca-live-badge">
                                            <span className="ca-live-dot solid-white" /> EN VIVO
                                        </span>
                                    )}
                                </button>
                                <button
                                    type="button"
                                    className={`ca-view-btn ${layoutMode === 'table' ? 'active' : ''}`}
                                    onClick={() => { setLayoutMode('table'); setShowLiveMonitor(false); }}
                                    title="Ocultar monitor y ampliar tabla a ancho completo"
                                >
                                    <Table2 size={14} /> Solo Tabla
                                </button>
                            </div>
                        )}
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            <div className="aes-header-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px', borderBottom: '1px solid #E2E8F0' }}>
                <div className="tabs aes-main-tabs" style={{ display: 'flex', gap: '6px' }}>
                    <button
                        type="button"
                        onClick={() => setActiveTab('cargue')}
                        style={{ padding: '9px 18px', borderRadius: '8px 8px 0 0', border: 'none', background: activeTab === 'cargue' ? '#FFFFFF' : 'transparent', color: activeTab === 'cargue' ? '#003893' : '#64748B', fontWeight: activeTab === 'cargue' ? 700 : 600, fontSize: '12.5px', cursor: 'pointer', borderBottom: activeTab === 'cargue' ? '2px solid #003893' : '2px solid transparent', marginBottom: -1 }}
                    >
                        Gestión de Cargue
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('verificador')}
                        style={{ padding: '9px 18px', borderRadius: '8px 8px 0 0', border: 'none', background: activeTab === 'verificador' ? '#FFFFFF' : 'transparent', color: activeTab === 'verificador' ? '#003893' : '#64748B', fontWeight: activeTab === 'verificador' ? 700 : 600, fontSize: '12.5px', cursor: 'pointer', borderBottom: activeTab === 'verificador' ? '2px solid #003893' : '2px solid transparent', marginBottom: -1 }}
                    >
                        Verificador
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('confirmaciones')}
                        style={{ padding: '9px 18px', borderRadius: '8px 8px 0 0', border: 'none', background: activeTab === 'confirmaciones' ? '#FFFFFF' : 'transparent', color: activeTab === 'confirmaciones' ? '#003893' : '#64748B', fontWeight: activeTab === 'confirmaciones' ? 700 : 600, fontSize: '12.5px', cursor: 'pointer', borderBottom: activeTab === 'confirmaciones' ? '2px solid #003893' : '2px solid transparent', marginBottom: -1 }}
                    >
                        Confirmación
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('creacion')}
                        style={{ padding: '9px 18px', borderRadius: '8px 8px 0 0', border: 'none', background: activeTab === 'creacion' ? '#FFFFFF' : 'transparent', color: activeTab === 'creacion' ? '#003893' : '#64748B', fontWeight: activeTab === 'creacion' ? 700 : 600, fontSize: '12.5px', cursor: 'pointer', borderBottom: activeTab === 'creacion' ? '2px solid #003893' : '2px solid transparent', marginBottom: -1 }}
                    >
                        Creación Exp.
                    </button>
                </div>
            </div>

            {!isAdmin && myCreds.loaded && (!myCreds.onbase_user || !myCreds.hasPassword) && (
                <div style={{
                    marginBottom: '14px',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    backgroundColor: '#fffbeb',
                    border: '1.5px solid #f59e0b',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px'
                }}>
                    <div style={{ fontSize: '13px', color: '#78350f' }}>
                        <strong>🔐 Credenciales OnBase requeridas:</strong> Tu robot (<strong>Bot 5 · Relaciones Corporativas</strong>) es completamente independiente. Ingresa tu usuario y contraseña de OnBase para iniciar cargues y auditorías.
                    </div>
                    <button
                        type="button"
                        onClick={() => { setCredsError(''); setCredsModalOpen(true); }}
                        style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', backgroundColor: '#d97706', color: '#fff', fontWeight: 'bold', fontSize: '12px', cursor: 'pointer' }}
                    >
                        Configurar Ahora
                    </button>
                </div>
            )}

            {activeTab === 'cargue' && (
                <div className="aes-mobile-pane-switch">
                    <button
                        type="button"
                        onClick={() => setMobileCarguePane('cola')}
                        className={`aes-mobile-pane-btn ${mobileCarguePane === 'cola' ? 'active' : ''}`}
                    >
                        📋 Cola y Bots ({filteredDocs.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => { setShowLiveMonitor(true); setMobileCarguePane('monitor'); }}
                        className={`aes-mobile-pane-btn ${mobileCarguePane === 'monitor' ? 'active' : ''}`}
                    >
                        {isAdmin ? 'Monitor en Vivo (4 Bots)' : 'Monitor en Vivo (Mi Robot)'}
                    </button>
                </div>
            )}

            {activeTab === 'cargue' ? (
                layoutMode === 'live' ? (
                    <CargueAesLiveMonitor
                        mode="studio"
                        {...liveMonitorSharedProps}
                    />
                ) : (
                <div className="workspace aes-workspace" style={{ display: 'flex', gap: '15px', width: '100%', alignItems: 'flex-start' }}>
                    <div className={`aes-left-col ${mobileCarguePane === 'monitor' ? 'aes-mobile-hidden' : ''}`} style={{ flex: '1', minWidth: 0 }}>
                        <div className="card" style={{ padding: '14px', backgroundColor: '#fff', borderRadius: '12px', boxShadow: '0 4px 15px rgba(12,33,70,0.06)', border: '1px solid #E2E8F0', width: '100%' }}>
                            {/* Barra compacta de filtros en 2 líneas (Opción 1: Tabla visible de inmediato) */}
                            <div className="ca-filter-panel">
                                <div className="ca-filter-row1">
                                    <div className="ca-search-box">
                                        <Search className="ca-search-icon" size={16} />
                                        <input
                                            type="text"
                                            className="ca-search-input"
                                            placeholder="Buscar por Nombre, ID, Caja, Expediente..."
                                            value={searchTerm}
                                            onChange={e => setSearchTerm(e.target.value)}
                                        />
                                    </div>
                                    <div className="ca-status-pills">
                                        {[
                                            { id: 'SinCódigo', label: 'Sin Código' },
                                            { id: 'Pendiente', label: 'Pendientes (Con Código)' },
                                            { id: 'Cargado', label: 'Cargados' },
                                            { id: 'Todos', label: 'Todos' }
                                        ].map(tab => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                className={`ca-status-pill ${statusFilter === tab.id ? 'active' : ''}`}
                                                onClick={() => setStatusFilter(tab.id)}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={fetchPending}
                                        className="ca-refresh-btn"
                                        disabled={loading}
                                        title="Actualizar lista de expedientes"
                                    >
                                        <RefreshCw size={14} className={loading ? 'spin' : ''} /> Actualizar
                                    </button>
                                </div>

                                <div className="ca-filter-row2">
                                    <select
                                        className="ca-dep-select"
                                        value={dependencyFilter}
                                        onChange={e => { setDependencyFilter(e.target.value); setSubserieFilter('all'); }}
                                        aria-label="Filtrar por dependencia TRD"
                                    >
                                        {isAdmin ? (
                                            <>
                                                <option value="all">Dependencia: Todas ({depCountsMap.all})</option>
                                                <option value="9224">Subdirección 9224 · {orgUsers['9224'] || 'TVILLAMIZARJ'} ({depCountsMap['9224']})</option>
                                                <option value="9224.4">Formación 9224.4 · {orgUsers['9224.4'] || 'EDHERNANDEZM'} ({depCountsMap['9224.4']})</option>
                                                <option value="9224.2">Adm. Educativa 9224.2 · {orgUsers['9224.2'] || 'luepitar'} ({depCountsMap['9224.2']})</option>
                                                {depCountsMap['681040'] > 0 && (
                                                    <option value="681040">Rel. Corporativas 681040 · {orgUsers['681040'] || 'Sin configurar'} ({depCountsMap['681040']})</option>
                                                )}
                                            </>
                                        ) : (
                                            <option value={scopedDepKey || '681040'}>
                                                Rel. Corporativas 681040 · {myCreds.onbase_user || orgUsers['681040'] || 'Sin configurar'} ({documents.length})
                                            </option>
                                        )}
                                    </select>

                                    {subseriesSummaryList.length > 0 && (
                                        <div className="ca-subserie-chips" role="group" aria-label="Filtrar por subserie TRD">
                                            <button
                                                type="button"
                                                className={`ca-sub-chip ${subserieFilter === 'all' ? 'active' : ''}`}
                                                onClick={() => setSubserieFilter('all')}
                                            >
                                                Todas
                                                <span className="ca-sub-chip-count">{depFilteredDocs.length}</span>
                                            </button>
                                            {subseriesSummaryList.map(subItem => {
                                                const isSubSelected = subserieFilter === subItem.code;
                                                return (
                                                    <button
                                                        type="button"
                                                        key={subItem.code}
                                                        className={`ca-sub-chip ${isSubSelected ? 'active' : ''}`}
                                                        onClick={() => setSubserieFilter(isSubSelected ? 'all' : subItem.code)}
                                                        title={`${subItem.code} — ${subItem.name} (${subItem.expIds.size} expediente(s), ${subItem.docCount} documento(s))`}
                                                    >
                                                        <span>{subItem.code}</span>
                                                        {subItem.name && (
                                                            <span style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500, opacity: 0.9 }}>
                                                                · {subItem.name}
                                                            </span>
                                                        )}
                                                        <span className="ca-sub-chip-count">
                                                            {subItem.expIds.size} exp / {subItem.docCount} docs
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div style={{ overflowX: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                    <thead>
                                        <tr style={{ backgroundColor: '#EFF6FF', textAlign: 'left', borderBottom: '2px solid #0C2146' }}>
                                            <th style={{ padding: '12px', width: '70px', textAlign: 'center' }}>
                                                <input
                                                    type="checkbox"
                                                    onChange={(e) => {
                                                        const pendingIds = filteredDocs.filter(d => d.status === 'Pendiente' && !d.is_duplicate_typology).map(d => d.id);
                                                        if (e.target.checked) setSelectedDocs(pendingIds);
                                                        else setSelectedDocs([]);
                                                    }}
                                                    checked={filteredDocs.filter(d => d.status === 'Pendiente' && !d.is_duplicate_typology).length > 0 && selectedDocs.length === filteredDocs.filter(d => d.status === 'Pendiente' && !d.is_duplicate_typology).length}
                                                    style={{ transform: 'scale(1.2)', cursor: 'pointer' }}
                                                />
                                            </th>
                                            <th style={{ padding: '12px', width: '140px' }}>Código Expediente</th>
                                            <th style={{ padding: '12px' }}>Detalle de Expediente</th>
                                            <th style={{ padding: '12px', width: '130px' }}>Cant. Documentos</th>
                                            <th style={{ padding: '12px', width: '140px' }}>Subserie TRD</th>
                                            <th style={{ padding: '12px', width: '220px' }}>Dependencia & Usuario OnBase</th>
                                            <th style={{ padding: '12px', width: '200px', textAlign: 'center' }}>Seguimiento / Estado</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {visibleGroupedExpedientes.length > 0 ? visibleGroupedExpedientes.map((exp, expIdx) => {
                                            const isExpanded = expandedExpedientes.includes(exp.expediente_id);
                                            const firstDoc = exp.documents[0];
                                            const firstDocId = firstDoc?.id;
                                            const pendingDocs = exp.documents.filter(d => d.status === 'Pendiente' && !d.is_duplicate_typology);
                                            const isAllSelected = pendingDocs.length > 0 && pendingDocs.every(d => selectedDocsSet.has(d.id));
                                            const isSomeSelected = !isAllSelected && pendingDocs.some(d => selectedDocsSet.has(d.id));

                                            // Detectar si inicia una nueva Subcategoría de Subserie Documental TRD
                                            const currentSubKey = exp.subserie || 'SIN-SUBSERIE';
                                            const prevSubKey = expIdx > 0 ? (visibleGroupedExpedientes[expIdx - 1].subserie || 'SIN-SUBSERIE') : null;
                                            const isFirstOfSubserie = expIdx === 0 || currentSubKey !== prevSubKey;

                                            const subStats = isFirstOfSubserie ? subserieGroupMeta.get(currentSubKey) : null;
                                            const subserieExps = subStats ? subStats.exps : [];
                                            const subseriePendingDocIds = subStats ? subStats.pendingDocIds : [];
                                            const isSubAllSelected = subseriePendingDocIds.length > 0 && subseriePendingDocIds.every(id => selectedDocsSet.has(id));
                                            const maxWavesInSub = subStats ? subStats.maxWaves : 0;

                                            return (
                                                <Fragment key={exp.expediente_id || Math.random()}>
                                                    {/* Cabecera de Subcategoría por Subserie Documental TRD */}
                                                    {isFirstOfSubserie && (
                                                        <tr style={{ backgroundColor: '#EFF6FF', borderTop: '2px solid #0C2146', borderBottom: '1px solid #93C5FD' }}>
                                                            <td colSpan="7" style={{ padding: '8px 14px' }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={isSubAllSelected}
                                                                            disabled={subseriePendingDocIds.length === 0}
                                                                            onChange={(e) => handleSelectSubserieGroup(currentSubKey, e.target.checked)}
                                                                            title="Seleccionar todos los expedientes pendientes de esta Subserie Documental"
                                                                            style={{ transform: 'scale(1.2)', cursor: subseriePendingDocIds.length === 0 ? 'not-allowed' : 'pointer' }}
                                                                        />
                                                                        <span style={{ fontWeight: 'bold', fontSize: '13px', color: '#0C2146' }}>
                                                                            🗂️ SUBSERIE DOCUMENTAL: {currentSubKey} {exp.subserie_name ? `— ${exp.subserie_name}` : ''}
                                                                        </span>
                                                                        <span style={{ fontSize: '11px', fontWeight: 'bold', backgroundColor: '#ffffff', color: '#0C2146', padding: '2px 9px', borderRadius: '12px', border: '1px solid #93C5FD' }}>
                                                                            {subserieExps.length} expediente(s) · {maxWavesInSub} oleada(s)
                                                                        </span>
                                                                    </div>
                                                                    <span style={{ fontSize: '11px', color: '#003893', fontWeight: '600' }}>
                                                                        Orden continuo por tipología · Revisión en Verificador
                                                                    </span>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                    {/* Parent Row */}
                                                    <tr style={{ 
                                                        borderTop: '1px solid #E2E8F0', 
                                                        backgroundColor: isAllSelected ? '#EFF6FF' : isExpanded ? '#F8FAFC' : 'transparent',
                                                        transition: 'background-color 0.2s'
                                                    }}>
                                                        <td style={{ padding: '12px', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={isAllSelected}
                                                                disabled={pendingDocs.length === 0}
                                                                ref={el => {
                                                                    if (el) el.indeterminate = isSomeSelected;
                                                                }}
                                                                onChange={(e) => handleSelectExpediente(exp, e.target.checked)}
                                                                style={{ transform: 'scale(1.2)', cursor: pendingDocs.length === 0 ? 'not-allowed' : 'pointer' }}
                                                            />
                                                            <button
                                                                onClick={() => toggleExpediente(exp.expediente_id)}
                                                                style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '4px', color: '#0C2146' }}
                                                                title={isExpanded ? "Contraer" : "Expandir"}
                                                            >
                                                                {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                                                            </button>
                                                        </td>
                                                        <td style={{ padding: '12px' }}>
                                                            {firstDocId ? (
                                                                <input
                                                                    type="text"
                                                                    value={editingCode[firstDocId] !== undefined ? editingCode[firstDocId] : (exp.expediente_code || '')}
                                                                    onChange={(e) => {
                                                                        const val = e.target.value;
                                                                        setEditingCode(prev => ({ ...prev, [firstDocId]: val }));
                                                                    }}
                                                                    onBlur={() => saveExpedienteCode(firstDocId)}
                                                                    style={{ width: '110px', padding: '6px', border: '2px solid #003893', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', color: '#0C2146', outline: 'none' }}
                                                                    placeholder="Código"
                                                                />
                                                            ) : '-'}
                                                        </td>
                                                        <td style={{ padding: '12px' }}>
                                                            <div style={{ fontWeight: 'bold', fontSize: '14px', color: '#0C2146', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                                <span>{exp.title}</span>
                                                                {!exp.has_first_three_typologies && (
                                                                    <span style={{
                                                                        padding: '2px 8px',
                                                                        borderRadius: '12px',
                                                                        fontSize: '11px',
                                                                        backgroundColor: '#ffebee',
                                                                        color: '#c62828',
                                                                        border: '1px solid #ffcdd2',
                                                                        fontWeight: 'bold',
                                                                        display: 'inline-flex',
                                                                        alignItems: 'center',
                                                                        gap: '4px'
                                                                    }}>
                                                                        <AlertCircle size={12} /> Falta 3 primeras tipologías (Seguimiento)
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div style={{ fontSize: '11px', color: '#666', marginTop: '4px' }}>
                                                                ID Caja: {exp.box_id || '-'} | Almacenamiento: {exp.storage_type || '-'} | Apertura: {exp.opening_date ? new Date(exp.opening_date).toLocaleDateString() : '-'}
                                                            </div>
                                                        </td>
                                                        <td style={{ padding: '12px', fontWeight: 'bold', color: '#555' }}>
                                                            <span style={{ 
                                                                padding: '4px 10px', 
                                                                borderRadius: '12px', 
                                                                backgroundColor: '#EFF6FF', 
                                                                color: '#003893',
                                                                fontSize: '12px' 
                                                            }}>
                                                                {exp.documents.length} documento(s)
                                                            </span>
                                                        </td>
                                                        <td style={{ padding: '12px', color: '#333', fontSize: '12px' }}>
                                                            {exp.subserie || '-'}
                                                        </td>
                                                        <td style={{ padding: '12px' }}>
                                                            {(() => {
                                                                const b = getDepBadge(exp.dependency_code, exp.target_onbase_user);
                                                                return (
                                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                                                        <span style={{
                                                                            display: 'inline-flex',
                                                                            alignItems: 'center',
                                                                            gap: '4px',
                                                                            padding: '3px 8px',
                                                                            borderRadius: '6px',
                                                                            fontSize: '11px',
                                                                            fontWeight: 'bold',
                                                                            backgroundColor: b.bg,
                                                                            color: b.color,
                                                                            border: `1px solid ${b.border}`,
                                                                            width: 'fit-content'
                                                                        }}>
                                                                            <span>{b.icon}</span>
                                                                            <span>{b.shortLabel}</span>
                                                                        </span>
                                                                        <div style={{ fontSize: '11px', color: '#555', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                            OnBase: <strong style={{ color: '#111', backgroundColor: '#f0f0f0', padding: '1px 5px', borderRadius: '4px' }}>{exp.target_onbase_user || b.user}</strong>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>
                                                        <td style={{ padding: '12px', textAlign: 'center' }}>
                                                            {(() => {
                                                                const verified100Count = exp.documents.filter(d => Number(d.onbase_verified) === 2).length;
                                                                const verified50Count = exp.documents.filter(d => Number(d.onbase_verified) === 1).length;
                                                                const missingVerifiedCount = exp.documents.filter(d => Number(d.onbase_verified) === -1).length;
                                                                const allVerified100 = exp.documents.length > 0 && verified100Count === exp.documents.length;
                                                                const has50Checkpoint = verified50Count > 0 || verified100Count > 0;
                                                                return (
                                                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px' }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                            <span style={{
                                                                                padding: '3px 9px',
                                                                                borderRadius: '10px',
                                                                                fontSize: '11px',
                                                                                fontWeight: 'bold',
                                                                                backgroundColor: pendingDocs.length === 0 ? '#EFF6FF' : '#fff3e0',
                                                                                color: pendingDocs.length === 0 ? '#0C2146' : '#ef6c00',
                                                                                border: `1px solid ${pendingDocs.length === 0 ? '#BFDBFE' : '#ffe0b2'}`
                                                                            }}>
                                                                                {pendingDocs.length === 0 ? 'Cargado Local' : `${pendingDocs.length} pendiente(s)`}
                                                                            </span>
                                                                            {allVerified100 ? (
                                                                                <span style={{ padding: '3px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 'bold', backgroundColor: '#EFF6FF', color: '#003893', border: '1px solid #93C5FD' }} title="Verificado 100% en OnBase mediante Consulta Personalizada SGDEA Expediente">
                                                                                    🛡️ Verificado 100% OnBase ({verified100Count}/{exp.documents.length})
                                                                                </span>
                                                                            ) : missingVerifiedCount > 0 ? (
                                                                                <span style={{ padding: '3px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 'bold', backgroundColor: '#ffebee', color: '#c62828', border: '1px solid #ef9a9a' }}>
                                                                                    ⚠️ {missingVerifiedCount} faltante(s) en OnBase
                                                                                </span>
                                                                            ) : has50Checkpoint ? (
                                                                                <span style={{ padding: '3px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 'bold', backgroundColor: '#e3f2fd', color: '#0d47a1', border: '1px solid #90caf9' }}>
                                                                                    ⏳ Verificado 50% ({verified100Count + verified50Count}/{exp.documents.length})
                                                                                </span>
                                                                            ) : null}
                                                                        </div>
                                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => openExpedienteInVerificador(exp)}
                                                                                title="Abrir este expediente en la pestaña Verificador para revisar sus archivos y dar el OK"
                                                                                style={{
                                                                                    padding: '5px 9px',
                                                                                    background: '#EFF6FF',
                                                                                    border: '1px solid #93C5FD',
                                                                                    color: '#003893',
                                                                                    borderRadius: '6px',
                                                                                    cursor: 'pointer',
                                                                                    fontSize: '11px',
                                                                                    fontWeight: 'bold',
                                                                                    display: 'flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '4px'
                                                                                }}
                                                                            >
                                                                                🔍 Ir a Verificador
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleManualVerifyAction({
                                                                                    action: 'ok',
                                                                                    expedienteIds: [exp.expediente_id],
                                                                                    label: `Expediente ${exp.expediente_code || exp.title}`
                                                                                })}
                                                                                title={allVerified100 ? 'OK completo confirmado en AES' : 'Dar OK a todos los documentos de este expediente (confirmar como Cargados)'}
                                                                                style={{ 
                                                                                    padding: '5px 10px', 
                                                                                    background: allVerified100 ? '#EFF6FF' : '#0C2146', 
                                                                                    border: '1px solid #0C2146', 
                                                                                    color: allVerified100 ? '#0C2146' : '#fff',
                                                                                    borderRadius: '6px', 
                                                                                    cursor: 'pointer', 
                                                                                    fontSize: '11px', 
                                                                                    fontWeight: 'bold',
                                                                                    display: 'flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '4px'
                                                                                }}
                                                                            >
                                                                                <CheckCircle size={13} /> {allVerified100 ? 'OK Confirmado ✓' : 'Dar OK'}
                                                                            </button>
                                                                            <button
                                                                                onClick={() => toggleExpediente(exp.expediente_id)}
                                                                                style={{ 
                                                                                    padding: '5px 10px', 
                                                                                    background: '#f5f5f5', 
                                                                                    border: '1px solid #ccc', 
                                                                                    borderRadius: '6px', 
                                                                                    cursor: 'pointer', 
                                                                                    fontSize: '11px', 
                                                                                    fontWeight: 'bold',
                                                                                    display: 'flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '4px'
                                                                                }}
                                                                            >
                                                                                {isExpanded ? 'Ocultar' : 'Ver Documentos'}
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>
                                                    </tr>

                                                    {/* Child Row (Expanded Documents List) */}
                                                    {isExpanded && (
                                                        <tr style={{ backgroundColor: '#fafafa' }}>
                                                            <td colSpan="7" style={{ padding: '15px 15px 15px 50px', borderTop: '1px dashed #BFDBFE', borderBottom: '1px solid #e0e0e0' }}>
                                                                <div style={{ 
                                                                    backgroundColor: '#fff', 
                                                                    borderRadius: '8px', 
                                                                    border: '1px solid #e0e0e0', 
                                                                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.02)',
                                                                    overflow: 'hidden'
                                                                }}>
                                                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                                                        <thead>
                                                                            <tr style={{ backgroundColor: '#f5f5f5', textAlign: 'left', borderBottom: '1px solid #e0e0e0' }}>
                                                                                <th style={{ padding: '8px 12px', width: '40px', textAlign: 'center' }}></th>
                                                                                <th style={{ padding: '8px 12px' }}>Archivo Original</th>
                                                                                <th style={{ padding: '8px 12px' }}>Tipología</th>
                                                                                <th style={{ padding: '8px 12px', width: '160px' }}>Usuario OnBase</th>
                                                                                <th style={{ padding: '8px 12px', width: '110px' }}>Fecha</th>
                                                                                <th style={{ padding: '8px 12px', width: '110px' }}>Estado</th>
                                                                                <th style={{ padding: '8px 12px', width: '160px', textAlign: 'center' }}>Acciones</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody>
                                                                            {exp.documents.map((doc, docIdx) => {
                                                                                const docBadge = getDepBadge(doc.dependency_code || exp.dependency_code, doc.target_onbase_user || exp.target_onbase_user);
                                                                                const isDupTyp = !!doc.is_duplicate_typology;
                                                                                return (
                                                                                <Fragment key={doc.id}>
                                                                                <tr style={{ borderBottom: '1px solid #E2E8F0', backgroundColor: inlinePreviewDocIds.includes(doc.id) ? '#DBEAFE' : (selectedDocsSet.has(doc.id) ? '#EFF6FF' : (isDupTyp ? '#FFFBEB' : 'transparent')) }}>
                                                                                    <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                                                                                        <input
                                                                                            type="checkbox"
                                                                                            checked={selectedDocsSet.has(doc.id)}
                                                                                            disabled={doc.status === 'Cargado' || isDupTyp}
                                                                                            onChange={(e) => {
                                                                                                if (e.target.checked) setSelectedDocs(prev => [...prev, doc.id]);
                                                                                                else setSelectedDocs(prev => prev.filter(id => id !== doc.id));
                                                                                            }}
                                                                                            style={{ transform: 'scale(1.1)', cursor: (doc.status === 'Cargado' || isDupTyp) ? 'not-allowed' : 'pointer' }}
                                                                                        />
                                                                                    </td>
                                                                                    <td style={{ padding: '8px 12px' }}>
                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '500' }}>
                                                                                            <FileText size={14} color="#1976d2" />
                                                                                            <span onClick={() => handleView(doc)} title="Clic para ver/ocultar vista previa debajo" style={{ wordBreak: 'break-all', cursor: 'pointer', color: inlinePreviewDocIds.includes(doc.id) ? '#1565c0' : 'inherit', textDecoration: inlinePreviewDocIds.includes(doc.id) ? 'underline' : 'none' }}>{doc.filename}</span>
                                                                                        </div>
                                                                                    </td>
                                                                                    <td style={{ padding: '8px 12px', color: '#555' }}>
                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                                            <span style={{ padding: '1px 6px', borderRadius: '8px', fontSize: '10px', fontWeight: 'bold', backgroundColor: '#EFF6FF', color: '#003893', border: '1px solid #93C5FD' }}>
                                                                                                🌊 Oleada #{docIdx + 1}
                                                                                            </span>
                                                                                            <span>{doc.typology_name}</span>
                                                                                            {isDupTyp && (
                                                                                                <span style={{ padding: '1px 6px', borderRadius: '8px', fontSize: '10px', fontWeight: 'bold', backgroundColor: '#ffecb3', color: '#e65100', border: '1px solid #ffb300' }} title="Tipología repetida dentro del mismo expediente: se bloquea automáticamente para evitar duplicados en OnBase">
                                                                                                    🛡️ Duplicado omitido
                                                                                                </span>
                                                                                            )}
                                                                                        </div>
                                                                                    </td>
                                                                                    <td style={{ padding: '8px 12px' }}>
                                                                                        <span style={{
                                                                                            display: 'inline-flex',
                                                                                            alignItems: 'center',
                                                                                            gap: '4px',
                                                                                            padding: '2px 7px',
                                                                                            borderRadius: '4px',
                                                                                            fontSize: '11px',
                                                                                            fontWeight: 'bold',
                                                                                            backgroundColor: docBadge.bg,
                                                                                            color: docBadge.color,
                                                                                            border: `1px solid ${docBadge.border}`
                                                                                        }}>
                                                                                            {docBadge.icon} {doc.target_onbase_user || docBadge.user}
                                                                                        </span>
                                                                                    </td>
                                                                                    <td style={{ padding: '8px 12px', color: '#666' }}>
                                                                                        {new Date(doc.document_date).toLocaleDateString()}
                                                                                    </td>
                                                                                    <td style={{ padding: '8px 12px' }}>
                                                                                        {(() => {
                                                                                            const liveDoc = (liveVerification?.expedienteCode && String(liveVerification.expedienteCode).trim() === String(exp.expediente_code).trim() && Array.isArray(liveVerification.documents))
                                                                                                ? liveVerification.documents.find(ld => Number(ld.id) === Number(doc.id))
                                                                                                : null;
                                                                                            const isVerifyingNow = (liveDoc && liveDoc.verifyState === 'verificando') || (verifyingExpCode === exp.expediente_code && liveVerification?.status === 'VERIFICANDO' && !liveDoc);
                                                                                            const isVerifiedOk = (Number(doc.onbase_verified) === 2) || (Number(doc.onbase_verified) > 0 && !(liveDoc && liveDoc.verifyState === 'no_cargado')) || (liveDoc && liveDoc.verifyState === 'cargado');
                                                                                            const isVerifiedMissing = !isVerifiedOk && (Number(doc.onbase_verified) === -1 || (!!botsStatus.VERIFICADOR?.running && liveDoc && liveDoc.verifyState === 'no_cargado'));
                                                                                            return (
                                                                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                                                                                                    <span style={{
                                                                                                        padding: '2px 8px',
                                                                                                        borderRadius: '10px',
                                                                                                        fontSize: '11px',
                                                                                                        fontWeight: 'bold',
                                                                                                        backgroundColor: (doc.status === 'Cargado' || isVerifiedOk) ? '#EFF6FF' : '#fff3e0',
                                                                                                        color: (doc.status === 'Cargado' || isVerifiedOk) ? '#0C2146' : '#ef6c00',
                                                                                                        border: `1px solid ${(doc.status === 'Cargado' || isVerifiedOk) ? '#BFDBFE' : '#ffe0b2'}`
                                                                                                    }}>
                                                                                                        {(doc.status === 'Cargado' || isVerifiedOk) ? 'Cargado' : doc.status}
                                                                                                    </span>
                                                                                                    {isVerifyingNow && (
                                                                                                        <span style={{ fontSize: '10px', fontWeight: 'bold', color: '#003893', backgroundColor: '#DBEAFE', padding: '2px 7px', borderRadius: '8px', border: '1px solid #93C5FD', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                                                                            Verificando en OnBase...
                                                                                                        </span>
                                                                                                    )}
                                                                                                    {!isVerifyingNow && isVerifiedOk && (
                                                                                                        <span title={liveDoc?.matchedRow || doc.onbase_verify_note || 'Confirmado en SGDEA Expediente'} style={{ fontSize: '10px', fontWeight: 'bold', color: '#003893', backgroundColor: '#EFF6FF', padding: '2px 7px', borderRadius: '8px', border: '1px solid #93C5FD' }}>
                                                                                                            ✅ SÍ CARGADO EN AES ({doc.onbase_verify_stage || 'OnBase OK'})
                                                                                                        </span>
                                                                                                    )}
                                                                                                    {!isVerifyingNow && isVerifiedMissing && (
                                                                                                        <span title={doc.onbase_verify_note || 'No aparece en Consultas personalizadas -> SGDEA Expediente'} style={{ fontSize: '10px', fontWeight: 'bold', color: '#c62828', backgroundColor: '#ffebee', padding: '2px 7px', borderRadius: '8px', border: '1px solid #ef9a9a' }}>
                                                                                                            ❌ NO CARGADO EN AES
                                                                                                        </span>
                                                                                                    )}
                                                                                                </div>
                                                                                            );
                                                                                        })()}
                                                                                    </td>
                                                                                    <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                                                                                        <div style={{ display: 'flex', gap: '5px', justifyContent: 'center' }}>
                                                                                            <button
                                                                                                onClick={() => handleView(doc)}
                                                                                                title="Visualizar Archivo"
                                                                                                style={{ padding: '5px', background: inlinePreviewDocIds.includes(doc.id) ? '#0C2146' : '#EFF6FF', border: '1px solid #0C2146', borderRadius: '4px', color: inlinePreviewDocIds.includes(doc.id) ? '#fff' : '#0C2146', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                                                                                            >
                                                                                                <Eye size={13} />
                                                                                            </button>
                                                                                            {doc.status === 'Cargado' ? (
                                                                                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center', justifyContent: 'center' }}>
                                                                                                    {Number(doc.onbase_verified) === 2 && (
                                                                                                        <span style={{ padding: '3px 7px', background: '#EFF6FF', border: '1px solid #93C5FD', borderRadius: '4px', color: '#003893', fontSize: '10px', fontWeight: 'bold' }} title={doc.onbase_verify_stage || 'OK confirmado en AES'}>
                                                                                                            OK
                                                                                                        </span>
                                                                                                    )}
                                                                                                    <button
                                                                                                        title="Revertir a Pendiente"
                                                                                                        onClick={async () => {
                                                                                                            if (!window.confirm(`¿Revertir "${doc.typology_name}" a estado Pendiente?`)) return;
                                                                                                            try {
                                                                                                                const token = localStorage.getItem('token');
                                                                                                                await axios.post('/api/ades/update-status',
                                                                                                                    { id: doc.id, status: 'Pendiente', ades_id: null },
                                                                                                                    { headers: { Authorization: `Bearer ${token}` } }
                                                                                                                );
                                                                                                                alert(`✅ Documento "${doc.typology_name}" revertido a Pendiente.`);
                                                                                                                fetchPending();
                                                                                                            } catch (err) {
                                                                                                                alert('Error al revertir: ' + (err.response?.data?.error || err.message));
                                                                                                            }
                                                                                                        }}
                                                                                                        style={{ padding: '3px 8px', background: '#fff3e0', border: '1px solid #ffcc02', borderRadius: '4px', color: '#e65100', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '3px' }}
                                                                                                    >
                                                                                                        <RefreshCw size={11} /> Revertir
                                                                                                    </button>
                                                                                                </div>
                                                                                            ) : (
                                                                                                <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                                                                                                    <button
                                                                                                        onClick={() => handleMarkSingleDocumentAsCargado(doc)}
                                                                                                        title="Marcar este documento como Cargado en AES (OnBase)"
                                                                                                        style={{ padding: '3px 8px', background: '#EFF6FF', border: '1px solid #93C5FD', borderRadius: '4px', color: '#0C2146', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '3px' }}
                                                                                                    >
                                                                                                        <CheckCircle size={11} /> Cargado
                                                                                                    </button>
                                                                                                    <button
                                                                                                        onClick={() => handleConfig(doc)}
                                                                                                        className="btn-config"
                                                                                                        title="Formulario de Configuración"
                                                                                                        style={{ padding: '3px 8px', background: '#e3f2fd', border: '1px solid #90caf9', borderRadius: '4px', color: '#1976d2', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '3px' }}
                                                                                                    >
                                                                                                        <SettingsIcon size={12} /> Config
                                                                                                    </button>
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                    </td>
                                                                                </tr>
                                                                                {inlinePreviewDocIds.includes(doc.id) && (
                                                                                    <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #90caf9' }}>
                                                                                        <td colSpan="7" style={{ padding: '12px 16px' }}>
                                                                                            <div style={{ border: '1px solid #90caf9', borderRadius: '8px', overflow: 'hidden', backgroundColor: '#fff', boxShadow: '0 4px 12px rgba(25, 118, 210, 0.12)' }}>
                                                                                                {/* Barra superior de Vista Previa y Edición Rápida de Tipología */}
                                                                                                <div style={{ background: 'linear-gradient(90deg, #EFF6FF 0%, #F8FAFC 100%)', padding: '10px 14px', borderBottom: '1px solid #BFDBFE', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                                                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: 1 }}>
                                                                                                        <span style={{ fontWeight: 'bold', color: '#0d47a1', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                                                                            <Eye size={15} /> Vista Previa: <span style={{ color: '#0C2146' }}>{doc.filename}</span>
                                                                                                        </span>
                                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginLeft: '8px', flex: 1, minWidth: '320px' }}>
                                                                                                            <span style={{ fontSize: '11px', fontWeight: 'bold', color: '#333' }}>Tipología TRD:</span>
                                                                                                            <select
                                                                                                                value=""
                                                                                                                onChange={(e) => {
                                                                                                                    if (e.target.value) {
                                                                                                                        setEditingTypology(prev => ({ ...prev, [doc.id]: e.target.value }));
                                                                                                                    }
                                                                                                                }}
                                                                                                                style={{ padding: '5px 8px', borderRadius: '5px', border: '1px solid #1976d2', fontSize: '11px', backgroundColor: '#fff', color: '#0d47a1', fontWeight: '600', maxWidth: '250px', cursor: 'pointer' }}
                                                                                                            >
                                                                                                                <option value="">📋 Elegir de lista TRD...</option>
                                                                                                                {getTypologiesForDoc(doc).map(t => (
                                                                                                                    <option key={t.id} value={t.name}>
                                                                                                                        {t.trd_order ? `${String(t.trd_order).padStart(2, '0')}. ` : ''}{t.name}{t.stage ? ` (${t.stage})` : ''}
                                                                                                                    </option>
                                                                                                                ))}
                                                                                                            </select>
                                                                                                            <input
                                                                                                                type="text"
                                                                                                                value={editingTypology[doc.id] !== undefined ? editingTypology[doc.id] : (doc.typology_name || '')}
                                                                                                                onChange={(e) => setEditingTypology(prev => ({ ...prev, [doc.id]: e.target.value }))}
                                                                                                                placeholder="Escriba o seleccione la tipología..."
                                                                                                                style={{ flex: 1, minWidth: '200px', padding: '5px 8px', borderRadius: '5px', border: '1px solid #003893', fontSize: '11px', fontWeight: 'bold', color: '#0C2146', backgroundColor: '#fff' }}
                                                                                                            />
                                                                                                            <button
                                                                                                                onClick={() => saveDocTypology(doc.id)}
                                                                                                                disabled={savingTypologyId === doc.id}
                                                                                                                title="Guardar cambio de Tipología"
                                                                                                                style={{ padding: '5px 10px', background: '#003893', color: '#fff', border: 'none', borderRadius: '5px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                                                                                            >
                                                                                                                <Save size={12} /> {savingTypologyId === doc.id ? 'Guardando...' : 'Guardar Tipología'}
                                                                                                            </button>
                                                                                                        </div>
                                                                                                    </div>
                                                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                                                        <button
                                                                                                            onClick={() => window.open(`/api/ades/view/${doc.id}`, '_blank')}
                                                                                                            title="Abrir documento en pestaña aparte"
                                                                                                            style={{ padding: '4px 8px', background: '#fff', color: '#1976d2', border: '1px solid #90caf9', borderRadius: '5px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                                                                                        >
                                                                                                            <Maximize2 size={11} /> Pestaña
                                                                                                        </button>
                                                                                                        <button
                                                                                                            onClick={() => handleView(doc)}
                                                                                                            title="Cerrar vista previa"
                                                                                                            style={{ padding: '4px 8px', background: '#ffebee', color: '#c62828', border: '1px solid #ffcdd2', borderRadius: '5px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                                                                                        >
                                                                                                            <X size={12} /> Cerrar Vista Previa
                                                                                                        </button>
                                                                                                    </div>
                                                                                                </div>
                                                                                                {/* Visor PDF embebido debajo del documento */}
                                                                                                <iframe
                                                                                                    src={`/api/ades/view/${doc.id}#toolbar=1&navpanes=0&view=FitH`}
                                                                                                    title={`Vista previa ${doc.filename}`}
                                                                                                    style={{ width: '100%', height: '580px', border: 'none', display: 'block', backgroundColor: '#525659' }}
                                                                                                />
                                                                                            </div>
                                                                                        </td>
                                                                                    </tr>
                                                                                )}
                                                                                </Fragment>
                                                                                );
                                                                            })}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </Fragment>
                                            );
                                        }) : (
                                            <tr>
                                                <td colSpan="7" style={{ padding: '60px', textAlign: 'center' }}>
                                                    <div style={{ color: '#999', fontSize: '16px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                                        {loading ? (
                                                            <p>Cargando expedientes...</p>
                                                        ) : searchTerm ? (
                                                            <>
                                                                <Search size={40} style={{ marginBottom: '15px', opacity: 0.3 }} />
                                                                <p>No se encontraron resultados para "<strong>{searchTerm}</strong>"</p>
                                                                <button
                                                                    onClick={() => setSearchTerm('')}
                                                                    style={{ marginTop: '10px', color: '#1976d2', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', fontSize: '14px' }}
                                                                >
                                                                    Limpiar búsqueda
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <FileText size={40} style={{ marginBottom: '15px', opacity: 0.3 }} />
                                                                <p>No hay expedientes con documentos pendientes de cargue.</p>
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                                {groupedExpedientes.length > cargueExpLimit && (
                                    <div style={{ padding: '14px', textAlign: 'center', backgroundColor: '#F8FAFC', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                        <span style={{ fontSize: '12.5px', color: '#475569', fontWeight: 600 }}>
                                            Mostrando <strong>{visibleGroupedExpedientes.length.toLocaleString('es-CO')}</strong> de <strong>{groupedExpedientes.length.toLocaleString('es-CO')}</strong> expedientes (para máxima agilidad)
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setCargueExpLimit(prev => prev + 150)}
                                            style={{ padding: '6px 14px', borderRadius: '8px', border: '1px solid #003893', backgroundColor: '#003893', color: '#fff', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                        >
                                            Mostrar 150 más
                                        </button>
                                        {groupedExpedientes.length <= 800 && (
                                            <button
                                                type="button"
                                                onClick={() => setCargueExpLimit(groupedExpedientes.length)}
                                                style={{ padding: '6px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#fff', color: '#0C2146', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                            >
                                                Ver todos ({groupedExpedientes.length})
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Barra flotante fija inferior de lanzamiento (Opción 1) */}
                            {filteredDocs.length > 0 && (
                                <>
                                    <div className="ca-sticky-dock">
                                        <div className="ca-dock-left">
                                            <span className="ca-dock-count">
                                                {selectedDocs.length > 0
                                                    ? `${selectedDocs.length} documento(s) seleccionado(s)`
                                                    : `${groupedExpedientes.length} expediente(s) en cola`}
                                            </span>
                                            {isAdmin && (
                                                <select
                                                    className="ca-dock-select"
                                                    value={selectedOnBaseUser}
                                                    onChange={(e) => setSelectedOnBaseUser(e.target.value)}
                                                    aria-label="Seleccionar modo de envío a Bots"
                                                >
                                                    <option value="auto">Automático por Dependencia (3 Bots)</option>
                                                    <option value={orgUsers['9224'] || 'TVILLAMIZARJ'}>Bot 1 · Subdirección ({orgUsers['9224'] || 'TVILLAMIZARJ'})</option>
                                                    <option value={orgUsers['9224.4'] || 'EDHERNANDEZM'}>Bot 2 · Formación ({orgUsers['9224.4'] || 'EDHERNANDEZM'})</option>
                                                    <option value={orgUsers['9224.2'] || 'luepitar'}>Bot 3 · Adm. Educativa ({orgUsers['9224.2'] || 'luepitar'})</option>
                                                    <option value="681040">Bot 5 · Rel. Corporativas ({orgUsers['681040'] || '681040'})</option>
                                                </select>
                                            )}
                                        </div>
                                        <div className="ca-dock-actions">
                                            <button
                                                type="button"
                                                className="ca-dock-btn-primary"
                                                onClick={() => handleRunAutomation()}
                                                disabled={selectedDocs.length === 0 || launchingBot}
                                            >
                                                <Play size={14} />
                                                {launchingBot
                                                    ? 'Iniciando Bot...'
                                                    : 'Iniciar Cargue AES'}
                                            </button>
                                            <button
                                                type="button"
                                                className="ca-dock-btn-light"
                                                onClick={handleMarkSelectedAsCargado}
                                                disabled={selectedDocs.length === 0}
                                            >
                                                <CheckSquare size={14} /> Marcar como Cargados
                                            </button>
                                            {selectedDocs.length > 0 && (
                                                <button
                                                    type="button"
                                                    className="ca-dock-btn-ghost"
                                                    onClick={() => setSelectedDocs([])}
                                                >
                                                    Limpiar
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                className="ca-dock-btn-light"
                                                onClick={() => { setMosaicView(true); setLayoutMode('live'); }}
                                                title="Ver todos los Bots en vivo en vista mosaico 2×2"
                                            >
                                                <LayoutGrid size={14} /> Mosaico Bots
                                            </button>
                                        </div>
                                    </div>

                                    {/* Panel colapsable de Bots individuales */}
                                    <div className="ca-bots-drawer">
                                        <button
                                            type="button"
                                            className="ca-bots-drawer-toggle"
                                            onClick={() => setShowBotDrawer(v => !v)}
                                        >
                                            <span>
                                                Panel de Bots Individuales y Verificador ({sharedBotCards.length} bots cargadores)
                                            </span>
                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#003893' }}>
                                                {showBotDrawer ? 'Ocultar' : 'Mostrar controles'}
                                                {showBotDrawer ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                            </span>
                                        </button>
                                        {showBotDrawer && (
                                            <div className="ca-bots-drawer-body">
                                                {sharedBotCards.map(b => {
                                                    const st = botsStatus[b.key] || {};
                                                    const isFocused = activeMonitorBot === b.key;
                                                    return (
                                                        <div
                                                            key={b.key}
                                                            onClick={() => setActiveMonitorBot(b.key)}
                                                            style={{
                                                                background: st.isBlocked ? '#FEF2F2' : '#FFFFFF',
                                                                border: st.isBlocked ? '1.5px solid #CE1126' : (isFocused ? '1.5px solid #003893' : '1px solid #CBD5E1'),
                                                                borderRadius: 10,
                                                                padding: '10px 12px',
                                                                cursor: 'pointer',
                                                                display: 'flex',
                                                                flexDirection: 'column',
                                                                gap: 6
                                                            }}
                                                        >
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                                                <strong style={{ fontSize: 12, color: '#0C2146' }}>{b.title}</strong>
                                                                <span className={`ca-fleet-pill ${st.isBlocked ? 'blocked' : (st.running ? 'running' : (st.completed ? 'done' : ''))}`}>
                                                                    {st.isBlocked ? `Bloqueado (${st.stepStuckSeconds || 0}s)` : (st.running ? `Activo ${st.processedDocs || 0}/${st.totalDocs || 0}` : (st.completed ? 'Listo' : 'En espera'))}
                                                                </span>
                                                            </div>
                                                            <div style={{ fontSize: 11, color: '#475569', display: 'flex', justifyContent: 'space-between' }}>
                                                                <span>{st.onbaseUser || b.user}</span>
                                                                <strong style={{ color: '#003893' }}>{b.count} sel.</strong>
                                                            </div>
                                                            <div style={{ display: 'flex', gap: 6, marginTop: 2 }} onClick={e => e.stopPropagation()}>
                                                                {st.running ? (
                                                                    <button
                                                                        type="button"
                                                                        className="ca-btn-outline-sm danger"
                                                                        style={{ flex: 1, justifyContent: 'center' }}
                                                                        onClick={() => killAutomation(b.key)}
                                                                    >
                                                                        Detener
                                                                    </button>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        className="ca-dock-btn-primary"
                                                                        style={{ flex: 1, justifyContent: 'center', padding: '5px 8px', fontSize: 11 }}
                                                                        disabled={b.count === 0 || launchingBot}
                                                                        onClick={() => handleRunAutomation(null, b.key)}
                                                                    >
                                                                        Lanzar ({b.count})
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    className="ca-btn-outline-sm"
                                                                    onClick={() => { setActiveMonitorBot(b.key); setMosaicView(false); setLayoutMode('live'); }}
                                                                >
                                                                    Ver
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                                <div
                                                    style={{
                                                        background: '#EFF6FF',
                                                        border: '1px solid #93C5FD',
                                                        borderRadius: 10,
                                                        padding: '10px 12px',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        justifyContent: 'space-between',
                                                        gap: 8
                                                    }}
                                                >
                                                    <div>
                                                        <strong style={{ fontSize: 12, color: '#0C2146', display: 'block' }}>Auditoría SGDEA · Bot 4</strong>
                                                        <span style={{ fontSize: 11, color: '#475569' }}>
                                                            Revisa los archivos y confirma OK en la pestaña Verificador.
                                                        </span>
                                                    </div>
                                                    <div style={{ display: 'flex', gap: 6 }}>
                                                        <button
                                                            type="button"
                                                            className="ca-dock-btn-primary"
                                                            style={{ flex: 1, justifyContent: 'center', padding: '5px 8px', fontSize: 11 }}
                                                            disabled={verifyingExpCode !== null}
                                                            onClick={() => handleVerifyExpedientesOnBase(null, true)}
                                                        >
                                                            Verificar Ahora
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="ca-btn-outline-sm"
                                                            onClick={() => setActiveTab('verificador')}
                                                        >
                                                            Abrir
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>

                    {layoutMode === 'split' && (
                        <div className={`aes-right-col ${mobileCarguePane === 'cola' ? 'aes-mobile-hidden' : ''}`} style={{ width: '430px', flexShrink: 0 }}>
                            <CargueAesLiveMonitor
                                mode="sidebar"
                                onOpenStudio={() => { setMosaicView(false); setLayoutMode('live'); }}
                                {...liveMonitorSharedProps}
                            />
                        </div>
                    )}
                </div>
                )
            ) : activeTab === 'verificador' ? (
                (() => {
                    const sourceDocs = verifierDocs.length > 0 ? verifierDocs : documents;
                    const docsWithExpCode = sourceDocs.filter(d => d.expediente_code && String(d.expediente_code).trim() !== '');

                    // Filtrar por Dependencia
                    const depDocs = docsWithExpCode.filter(doc => {
                        if (verifierDepFilter === 'all') return true;
                        return getDocBotKey(doc) === verifierDepFilter;
                    });

                    // Agrupar por Expediente
                    const verifExpMap = {};
                    const verifExpedientesAll = [];
                    depDocs.forEach(doc => {
                        const expId = doc.expediente_id || `CODE_${doc.expediente_code}`;
                        if (!verifExpMap[expId]) {
                            const dKey = getDocBotKey(doc);
                            verifExpMap[expId] = {
                                expediente_id: doc.expediente_id,
                                expediente_code: String(doc.expediente_code || '').trim(),
                                title: doc.title || 'Expediente Sin Título',
                                subserie: String(doc.subserie || '').trim(),
                                subserie_name: doc.subserie_name || doc.series_name || '',
                                box_id: doc.box_id || '',
                                opening_date: doc.opening_date || '',
                                dependency_code: doc.dependency_code || dKey,
                                target_onbase_user: doc.target_onbase_user || getDepBadge(dKey).user,
                                documents: []
                            };
                            verifExpedientesAll.push(verifExpMap[expId]);
                        }
                        verifExpMap[expId].documents.push(doc);
                    });

                    verifExpedientesAll.forEach(exp => {
                        exp.documents.sort((a, b) => {
                            const ordA = Number(a.typology_order ?? 9999);
                            const ordB = Number(b.typology_order ?? 9999);
                            if (ordA !== ordB) return ordA - ordB;
                            return (a.id || 0) - (b.id || 0);
                        });
                        exp.totalCount = exp.documents.length;
                        exp.okCount = exp.documents.filter(d => Number(d.onbase_verified) === 2).length;
                        exp.cargadoCount = exp.documents.filter(d => d.status === 'Cargado').length;
                        exp.pendingCount = exp.documents.filter(d => d.status === 'Pendiente').length;
                        exp.unverifiedCargadoCount = exp.documents.filter(d => d.status === 'Cargado' && Number(d.onbase_verified) !== 2).length;
                        exp.isAllOk = exp.totalCount > 0 && exp.okCount === exp.totalCount && exp.pendingCount === 0;
                        exp.needsAudit = exp.unverifiedCargadoCount > 0;
                    });

                    verifExpedientesAll.sort((a, b) => {
                        const subA = a.subserie || 'ZZZZ';
                        const subB = b.subserie || 'ZZZZ';
                        if (subA !== subB) return subA.localeCompare(subB, undefined, { numeric: true });
                        return String(a.expediente_code || '').localeCompare(String(b.expediente_code || ''), undefined, { numeric: true });
                    });

                    // Totales globales para las tarjetas de resumen
                    const totalExpsCount = verifExpedientesAll.length;
                    const totalExpsAllOk = verifExpedientesAll.filter(e => e.isAllOk).length;
                    const totalExpsNeedsAudit = verifExpedientesAll.filter(e => e.needsAudit).length;
                    const totalExpsWithPendientes = verifExpedientesAll.filter(e => e.pendingCount > 0).length;
                    const totalDocsCount = depDocs.length;
                    const totalDocsOk = depDocs.filter(d => Number(d.onbase_verified) === 2).length;
                    const totalUnverifiedCargadoDocs = depDocs.filter(d => d.status === 'Cargado' && Number(d.onbase_verified) !== 2).length;
                    const totalDocsPendingUpload = depDocs.filter(d => d.status === 'Pendiente').length;

                    // Filtrar por pestaña de estado del Verificador y por texto de búsqueda
                    const filteredVerifExps = verifExpedientesAll.filter(exp => {
                        if (verifierFilter === 'PorRevisar' && !exp.needsAudit) return false;
                        if (verifierFilter === 'VerificadosOK' && !exp.isAllOk) return false;
                        if (verifierFilter === 'ConPendientes' && exp.pendingCount === 0) return false;

                        if (!verifierSearch.trim()) return true;
                        const q = verifierSearch.toLowerCase().trim();
                        const matchExp = `${exp.expediente_code} ${exp.title} ${exp.subserie} ${exp.subserie_name} ${exp.target_onbase_user}`.toLowerCase().includes(q);
                        if (matchExp) return true;
                        return exp.documents.some(d => `${d.filename || ''} ${d.typology_name || ''}`.toLowerCase().includes(q));
                    });

                    const visibleDocIds = filteredVerifExps.flatMap(e => e.documents.map(d => d.id));

                    return (
                        <div className="verificador-manual-container" style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
                            {verifierToast && (
                                <div style={{
                                    position: 'fixed',
                                    bottom: '24px',
                                    right: '24px',
                                    zIndex: 9999,
                                    backgroundColor: '#0C2146',
                                    color: '#fff',
                                    padding: '12px 20px',
                                    borderRadius: '10px',
                                    fontWeight: 'bold',
                                    fontSize: '14px',
                                    boxShadow: '0 8px 20px rgba(0,0,0,0.25)',
                                    border: '2px solid #81c784'
                                }}>
                                    {verifierToast}
                                </div>
                            )}

                            {/* Tarjetas de Resumen del Verificador Manual (Estilo Ejecutivo Azul) */}
                            <div className="aes-verif-kpis" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
                                <div style={{ background: '#FFFFFF', borderRadius: '12px', padding: '14px 18px', border: '1px solid #E2E8F0', borderTop: '3px solid #0C2146', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
                                    <div style={{ fontSize: '12px', color: '#475569', fontWeight: 700 }}>Total Carpetas con Código</div>
                                    <div style={{ fontSize: '25px', fontWeight: 900, color: '#0C2146', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>{totalExpsCount.toLocaleString('es-CO')}</div>
                                    <div style={{ fontSize: '11px', color: '#64748B' }}>{totalDocsCount.toLocaleString('es-CO')} documentos en total</div>
                                </div>
                                <div style={{ background: '#FFFFFF', borderRadius: '12px', padding: '14px 18px', border: '1px solid #E2E8F0', borderTop: '3px solid #F59E0B', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
                                    <div style={{ fontSize: '12px', color: '#475569', fontWeight: 700 }}>Carpetas por Auditar / Dar OK</div>
                                    <div style={{ fontSize: '25px', fontWeight: 900, color: '#B45309', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>{totalExpsNeedsAudit.toLocaleString('es-CO')}</div>
                                    <div style={{ fontSize: '11px', color: '#64748B' }}>{totalUnverifiedCargadoDocs.toLocaleString('es-CO')} doc(s) esperando OK del Auditor</div>
                                </div>
                                <div style={{ background: '#FFFFFF', borderRadius: '12px', padding: '14px 18px', border: '1px solid #E2E8F0', borderTop: '3px solid #003893', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
                                    <div style={{ fontSize: '12px', color: '#475569', fontWeight: 700 }}>Validados OK en AES</div>
                                    <div style={{ fontSize: '25px', fontWeight: 900, color: '#003893', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>{totalDocsOk.toLocaleString('es-CO')} <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#475569' }}>({totalExpsAllOk.toLocaleString('es-CO')} carpetas)</span></div>
                                    <div style={{ fontSize: '11px', color: '#64748B' }}>Confirmados por Auditoría o manual</div>
                                </div>
                                <div style={{ background: '#FFFFFF', borderRadius: '12px', padding: '14px 18px', border: '1px solid #E2E8F0', borderTop: '3px solid #1D4ED8', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
                                    <div style={{ fontSize: '12px', color: '#475569', fontWeight: 700 }}>En Cola Pendientes de Cargue</div>
                                    <div style={{ fontSize: '25px', fontWeight: 900, color: '#1D4ED8', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>{totalDocsPendingUpload.toLocaleString('es-CO')}</div>
                                    <div style={{ fontSize: '11px', color: '#64748B' }}>Listos para subir con los Bots</div>
                                </div>
                            </div>

                            {/* Barra de Auditoría Automática por SGDEA - Índice Electrónico (Huella MD5) */}
                            {(() => {
                                const vBotSt = botsStatus.VERIFICADOR || {};
                                const isBusyByOther = Boolean(!isAdmin && vBotSt.busyByOtherDep);
                                const isVerifRunning = Boolean(vBotSt.running);
                                const verifDisabled = isVerifRunning || isBusyByOther;
                                const selectedExpCodesFromVerifier = [...new Set(
                                    depDocs.filter(d => verifierSelectedDocs.includes(d.id)).map(d => String(d.expediente_code || '').trim()).filter(Boolean)
                                )];
                                const visibleExpCodes = filteredVerifExps.map(e => e.expediente_code).filter(Boolean);
                                const targetCodesForBtn = selectedExpCodesFromVerifier.length > 0 ? selectedExpCodesFromVerifier : visibleExpCodes.slice(0, 600);
                                const verifPct = vBotSt.totalDocs > 0 ? Math.round(((vBotSt.processedDocs || 0) / vBotSt.totalDocs) * 100) : 0;

                                return (
                                    <div style={{
                                        background: 'linear-gradient(135deg, #EFF6FF 0%, #F8FAFC 100%)',
                                        border: '1.5px solid #93C5FD',
                                        borderLeft: '4px solid #003893',
                                        borderRadius: '12px',
                                        padding: '15px 18px',
                                        boxShadow: '0 2px 10px rgba(12, 33, 70, 0.06)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '12px'
                                    }}>
                                        {isBusyByOther && (
                                            <div style={{ padding: '10px 12px', backgroundColor: '#fef3c7', border: '1px solid #f59e0b', borderRadius: '8px', color: '#92400e', fontSize: '12px', fontWeight: 'bold' }}>
                                                ⏳ El Bot Auditor (Bot 4) está siendo utilizado actualmente por otra dependencia. Podrás lanzar tu auditoría apenas termine, sin interrumpir su proceso.
                                            </div>
                                        )}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                                            <div>
                                                <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#0C2146', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    Auditoría Automática por «SGDEA - Índice Electrónico» (Huella MD5)
                                                </div>
                                                <div style={{ fontSize: '12px', color: '#0f172a', marginTop: '3px' }}>
                                                    El Bot abre <strong>Consultas personalizadas → SGDEA Expediente</strong>, hace clic en <strong>SGDEA - Indice Electronico</strong>, extrae las 14 columnas oficiales (<code>ID</code>, <code>Tipología</code>, <code>Valor Huella MD5</code>, <code>Tamaño</code>) y concilia 1 a 1 contra los PDFs locales.
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                <button
                                                    type="button"
                                                    disabled={verifDisabled || targetCodesForBtn.length === 0}
                                                    onClick={() => handleLaunchIndiceAudit({
                                                        codes: targetCodesForBtn,
                                                        label: selectedExpCodesFromVerifier.length > 0 ? `${selectedExpCodesFromVerifier.length} seleccionados` : `${targetCodesForBtn.length} visibles`
                                                    })}
                                                    style={{
                                                        padding: '9px 15px',
                                                        backgroundColor: verifDisabled ? '#94a3b8' : '#003893',
                                                        color: '#fff',
                                                        border: 'none',
                                                        borderRadius: '8px',
                                                        fontWeight: 'bold',
                                                        fontSize: '12px',
                                                        cursor: verifDisabled ? 'not-allowed' : 'pointer',
                                                        boxShadow: '0 2px 6px rgba(0,0,0,0.15)'
                                                    }}
                                                >
                                                    🔍 {selectedExpCodesFromVerifier.length > 0
                                                        ? `Auditar Seleccionados en Índice (${selectedExpCodesFromVerifier.length})`
                                                        : `Auditar Carpetas Filtradas (${targetCodesForBtn.length})`}
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={verifDisabled}
                                                    onClick={() => handleLaunchIndiceAudit({
                                                        scope: 'cargados_sin_verificar',
                                                        label: 'Cargados sin verificar'
                                                    })}
                                                    style={{
                                                        padding: '9px 15px',
                                                        backgroundColor: verifDisabled ? '#94a3b8' : '#1565c0',
                                                        color: '#fff',
                                                        border: 'none',
                                                        borderRadius: '8px',
                                                        fontWeight: 'bold',
                                                        fontSize: '12px',
                                                        cursor: verifDisabled ? 'not-allowed' : 'pointer'
                                                    }}
                                                    title="Audita masivamente los expedientes con documentos marcados como Cargado que aún no tienen confirmación por Índice Electrónico"
                                                >
                                                    🚀 Barrido Masivo Cargados Sin Auditar
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={downloadingVerifyExcel}
                                                    onClick={handleDownloadVerifyExcel}
                                                    style={{
                                                        padding: '9px 15px',
                                                        backgroundColor: '#0C2146',
                                                        color: '#fff',
                                                        border: 'none',
                                                        borderRadius: '8px',
                                                        fontWeight: 'bold',
                                                        fontSize: '12px',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '6px'
                                                    }}
                                                >
                                                    <Download size={14} /> {downloadingVerifyExcel ? 'Generando Excel...' : 'Descargar Excel Conciliación MD5'}
                                                </button>
                                                {!isBusyByOther && (
                                                    <button
                                                        type="button"
                                                        onClick={() => { setActiveMonitorBot('VERIFICADOR'); setMosaicView(false); setIsMonitorExpanded(true); }}
                                                        style={{
                                                            padding: '9px 13px',
                                                            backgroundColor: '#0f172a',
                                                            color: '#38bdf8',
                                                            border: '1px solid #0284c7',
                                                            borderRadius: '8px',
                                                            fontWeight: 'bold',
                                                            fontSize: '12px',
                                                            cursor: 'pointer',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '6px'
                                                        }}
                                                    >
                                                        <Monitor size={14} /> Ver Pantalla Bot 4
                                                    </button>
                                                )}
                                                {isVerifRunning && !isBusyByOther && (
                                                    <button
                                                        type="button"
                                                        onClick={() => killAutomation('VERIFICADOR')}
                                                        style={{
                                                            padding: '9px 13px',
                                                            backgroundColor: '#dc2626',
                                                            color: '#fff',
                                                            border: 'none',
                                                            borderRadius: '8px',
                                                            fontWeight: 'bold',
                                                            fontSize: '12px',
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        🛑 Detener
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', paddingTop: '6px', borderTop: '1px dashed #80deea' }}>
                                            <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12px', fontWeight: 'bold', color: '#0C2146', cursor: 'pointer' }}>
                                                <input
                                                    type="checkbox"
                                                    checked={autoRequeueMissing}
                                                    onChange={e => setAutoRequeueMissing(e.target.checked)}
                                                    style={{ transform: 'scale(1.15)', cursor: 'pointer' }}
                                                />
                                                ↩️ Auto-curación activa: Si un documento marcado «Cargado» NO aparece en el Índice Electrónico de OnBase, pasarlo automáticamente a «Pendiente» para re-cargue limpio.
                                            </label>
                                            <div style={{ fontSize: '12px', fontWeight: 'bold', color: isVerifRunning ? '#0C2146' : '#475569' }}>
                                                {isBusyByOther
                                                    ? '⏳ Bot Auditor ocupado por otra dependencia'
                                                    : isVerifRunning
                                                        ? `🟢 Auditando en vivo (${vBotSt.onbaseUser || 'OnBase'}): [${vBotSt.processedDocs || 0}/${vBotSt.totalDocs || 0} carpetas · ${verifPct}%] — ${vBotSt.currentStep || ''}`
                                                        : `⚪ Estado Bot 4: ${vBotSt.currentStep || 'Listo para auditar Índice Electrónico'}`}
                                            </div>
                                        </div>

                                        {isVerifRunning && !isBusyByOther && vBotSt.totalDocs > 0 && (
                                            <div style={{ width: '100%', height: '8px', backgroundColor: '#cbd5e1', borderRadius: '999px', overflow: 'hidden' }}>
                                                <div style={{ width: `${verifPct}%`, height: '100%', backgroundColor: '#003893', transition: 'width 0.3s ease' }} />
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* Panel Principal de Revisión Manual */}
                            <div className="card" style={{ padding: '18px', backgroundColor: '#fff', borderRadius: '12px', boxShadow: '0 4px 15px rgba(0,0,0,0.05)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '15px', paddingBottom: '12px', borderBottom: '1px solid #e0e0e0' }}>
                                    <div>
                                        <h2 style={{ margin: 0, fontSize: '19px', color: '#0C2146', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            ✅ Verificador Manual de Expedientes y Documentos (Control Directo)
                                        </h2>
                                        <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#555' }}>
                                            Copie el código del expediente, revise sus archivos PDF o en OnBase y presione <strong>"✅ Dar OK"</strong> por documento o por carpeta completa. Si falta algún archivo en OnBase, presione <strong>"↩️ Pasar a Pendiente"</strong> para que el Bot lo vuelva a cargar.
                                        </p>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <a
                                            href="https://onbase.sena.edu.co/AppNet/Login.aspx"
                                            target="_blank"
                                            rel="noreferrer"
                                            style={{
                                                padding: '9px 14px',
                                                backgroundColor: '#0d47a1',
                                                color: '#fff',
                                                borderRadius: '8px',
                                                textDecoration: 'none',
                                                fontWeight: 'bold',
                                                fontSize: '12px',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px'
                                            }}
                                        >
                                            <Globe size={15} /> Abrir OnBase Web
                                        </a>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (verifierExpandedExps.length === filteredVerifExps.length) {
                                                    setVerifierExpandedExps([]);
                                                } else {
                                                    setVerifierExpandedExps(filteredVerifExps.map(e => e.expediente_id));
                                                }
                                            }}
                                            style={{
                                                padding: '9px 14px',
                                                backgroundColor: '#EFF6FF',
                                                color: '#0C2146',
                                                border: '1px solid #93C5FD',
                                                borderRadius: '8px',
                                                fontWeight: 'bold',
                                                fontSize: '12px',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {verifierExpandedExps.length === filteredVerifExps.length && filteredVerifExps.length > 0
                                                ? '📁 Contraer Todas las Carpetas'
                                                : '📂 Desplegar Todos los Archivos'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={fetchVerifierDocuments}
                                            disabled={verifierLoading}
                                            style={{
                                                padding: '9px 14px',
                                                backgroundColor: '#f5f5f5',
                                                color: '#333',
                                                border: '1px solid #ccc',
                                                borderRadius: '8px',
                                                fontWeight: 'bold',
                                                fontSize: '12px',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px'
                                            }}
                                        >
                                            <RefreshCw size={15} className={verifierLoading ? 'spin' : ''} /> Actualizar Lista
                                        </button>
                                    </div>
                                </div>

                                {/* Buscador y Filtros de Estado del Verificador */}
                                <div className="aes-verif-search-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                                    <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 0 }}>
                                        <Search style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#666' }} size={18} />
                                        <input
                                            type="text"
                                            placeholder="Buscar en el Verificador por Código (2026EX-...), Nombre, Subserie o Tipología..."
                                            value={verifierSearch}
                                            onChange={e => setVerifierSearch(e.target.value)}
                                            style={{ width: '100%', padding: '10px 12px 10px 40px', borderRadius: '8px', border: '2px solid #0C2146', outline: 'none', fontSize: '14px', fontWeight: '500' }}
                                        />
                                    </div>
                                    <div style={{ display: 'flex', gap: '5px', background: '#f0f0f0', padding: '5px', borderRadius: '8px', flexWrap: 'wrap' }}>
                                        {[
                                            { id: 'PorRevisar', label: `🔎 Por Auditar / Sin OK (${totalExpsNeedsAudit})` },
                                            { id: 'VerificadosOK', label: `✅ Validados OK en AES (${totalExpsAllOk})` },
                                            { id: 'ConPendientes', label: `⏳ Con Pendientes de Subir (${totalExpsWithPendientes})` },
                                            { id: 'Todos', label: `📁 Todos (${totalExpsCount})` }
                                        ].map(t => (
                                            <button
                                                key={t.id}
                                                type="button"
                                                onClick={() => setVerifierFilter(t.id)}
                                                style={{
                                                    padding: '7px 13px',
                                                    border: 'none',
                                                    borderRadius: '6px',
                                                    fontSize: '12px',
                                                    fontWeight: 'bold',
                                                    cursor: 'pointer',
                                                    backgroundColor: verifierFilter === t.id ? '#0C2146' : 'transparent',
                                                    color: verifierFilter === t.id ? '#fff' : '#444'
                                                }}
                                            >
                                                {t.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Filtro por Dependencia y Acciones Masivas en Lote */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '15px', padding: '10px 14px', backgroundColor: '#f9fbf9', borderRadius: '10px', border: '1px solid #e0ede0' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#0C2146' }}>🏛️ Dependencia:</span>
                                        {(isAdmin ? [
                                            { id: 'all', label: 'Todas' },
                                            { id: '9224', label: `🏢 Subdirección (9224)` },
                                            { id: '9224.4', label: `🎓 Formación Profesional (9224.4)` },
                                            { id: '9224.2', label: `📚 Adm. Educativa (9224.2)` },
                                            { id: '681040', label: `🏛️ Rel. Corporativas (681040)` }
                                        ] : [
                                            { id: scopedDepKey || '681040', label: `🏛️ Relaciones Corporativas (681040)` }
                                        ]).map(dep => (
                                            <button
                                                key={dep.id}
                                                type="button"
                                                onClick={() => setVerifierDepFilter(dep.id)}
                                                style={{
                                                    padding: '5px 12px',
                                                    borderRadius: '16px',
                                                    border: verifierDepFilter === dep.id ? '2px solid #0C2146' : '1px solid #ccc',
                                                    backgroundColor: verifierDepFilter === dep.id ? '#EFF6FF' : '#fff',
                                                    color: verifierDepFilter === dep.id ? '#0C2146' : '#555',
                                                    fontWeight: 'bold',
                                                    fontSize: '11px',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                {dep.label}
                                            </button>
                                        ))}
                                    </div>

                                    {verifierSelectedDocs.length > 0 && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#0C2146' }}>
                                                {verifierSelectedDocs.length} documento(s) seleccionado(s):
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleManualVerifyAction({
                                                    action: 'ok',
                                                    documentIds: verifierSelectedDocs,
                                                    label: `${verifierSelectedDocs.length} documento(s)`
                                                })}
                                                style={{
                                                    padding: '6px 14px',
                                                    backgroundColor: '#0C2146',
                                                    color: '#fff',
                                                    border: 'none',
                                                    borderRadius: '6px',
                                                    fontWeight: 'bold',
                                                    fontSize: '12px',
                                                    cursor: 'pointer',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '5px'
                                                }}
                                            >
                                                <CheckCircle size={14} /> Dar OK a Seleccionados ({verifierSelectedDocs.length})
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleManualVerifyAction({
                                                    action: 'pendiente',
                                                    documentIds: verifierSelectedDocs,
                                                    label: `${verifierSelectedDocs.length} documento(s)`
                                                })}
                                                style={{
                                                    padding: '6px 14px',
                                                    backgroundColor: '#fff3e0',
                                                    color: '#e65100',
                                                    border: '1px solid #ffb74d',
                                                    borderRadius: '6px',
                                                    fontWeight: 'bold',
                                                    fontSize: '12px',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                ↩️ Pasar Seleccionados a Pendiente
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setVerifierSelectedDocs([])}
                                                style={{
                                                    padding: '6px 10px',
                                                    backgroundColor: '#f5f5f5',
                                                    color: '#555',
                                                    border: '1px solid #ccc',
                                                    borderRadius: '6px',
                                                    fontSize: '11px',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                Limpiar
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {/* Tabla Maestra de Expedientes y Documentos para Dar OK */}
                                <div style={{ overflowX: 'auto' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                        <thead>
                                            <tr style={{ backgroundColor: '#EFF6FF', textAlign: 'left', borderBottom: '2px solid #0C2146' }}>
                                                <th style={{ padding: '12px', width: '65px', textAlign: 'center' }}>
                                                    <input
                                                        type="checkbox"
                                                        checked={visibleDocIds.length > 0 && visibleDocIds.every(id => verifierSelectedSet.has(id))}
                                                        onChange={e => {
                                                            if (e.target.checked) {
                                                                setVerifierSelectedDocs(prev => [...new Set([...prev, ...visibleDocIds])]);
                                                            } else {
                                                                setVerifierSelectedDocs(prev => prev.filter(id => !visibleDocIds.includes(id)));
                                                            }
                                                        }}
                                                        style={{ transform: 'scale(1.2)', cursor: 'pointer' }}
                                                    />
                                                </th>
                                                <th style={{ padding: '12px', width: '190px' }}>Código Expediente</th>
                                                <th style={{ padding: '12px' }}>Expediente / Aprendiz o Contratista</th>
                                                <th style={{ padding: '12px', width: '160px' }}>Subserie TRD</th>
                                                <th style={{ padding: '12px', width: '180px' }}>Progreso Revisión</th>
                                                <th style={{ padding: '12px', width: '320px', textAlign: 'center' }}>Acción Manual (Dar OK / Revisar)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredVerifExps.length > 0 ? filteredVerifExps.slice(0, verifExpLimit).map(exp => {
                                                const isExpOpen = verifierExpandedExps.includes(exp.expediente_id);
                                                const expDocIds = exp.documents.map(d => d.id);
                                                const isExpSelected = expDocIds.length > 0 && expDocIds.every(id => verifierSelectedSet.has(id));
                                                const depBadge = getDepBadge(exp.dependency_code, exp.target_onbase_user);

                                                return (
                                                    <Fragment key={exp.expediente_id || exp.expediente_code}>
                                                        <tr style={{
                                                            borderTop: '1px solid #BFDBFE',
                                                            backgroundColor: exp.isAllOk ? '#f1f8e9' : (isExpOpen ? '#fffde7' : '#ffffff')
                                                        }}>
                                                            <td style={{ padding: '12px', textAlign: 'center' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={isExpSelected}
                                                                        onChange={e => {
                                                                            if (e.target.checked) {
                                                                                setVerifierSelectedDocs(prev => [...new Set([...prev, ...expDocIds])]);
                                                                            } else {
                                                                                setVerifierSelectedDocs(prev => prev.filter(id => !expDocIds.includes(id)));
                                                                            }
                                                                        }}
                                                                        style={{ transform: 'scale(1.2)', cursor: 'pointer' }}
                                                                    />
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setVerifierExpandedExps(prev => prev.includes(exp.expediente_id) ? prev.filter(i => i !== exp.expediente_id) : [...prev, exp.expediente_id])}
                                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0C2146', padding: '2px', display: 'flex', alignItems: 'center' }}
                                                                    >
                                                                        {isExpOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                                                                    </button>
                                                                </div>
                                                            </td>
                                                            <td style={{ padding: '12px' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                    <span style={{
                                                                        fontFamily: 'monospace',
                                                                        fontWeight: 'bold',
                                                                        fontSize: '13px',
                                                                        color: '#0C2146',
                                                                        backgroundColor: '#EFF6FF',
                                                                        padding: '4px 8px',
                                                                        borderRadius: '6px',
                                                                        border: '1px solid #81c784'
                                                                    }}>
                                                                        {exp.expediente_code}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleCopyExpCode(exp.expediente_code)}
                                                                        title="Copiar código para buscarlo en OnBase"
                                                                        style={{
                                                                            padding: '3px 7px',
                                                                            fontSize: '10px',
                                                                            fontWeight: 'bold',
                                                                            borderRadius: '5px',
                                                                            border: '1px solid #90caf9',
                                                                            backgroundColor: copiedExpCode === exp.expediente_code ? '#1976d2' : '#e3f2fd',
                                                                            color: copiedExpCode === exp.expediente_code ? '#fff' : '#0d47a1',
                                                                            cursor: 'pointer'
                                                                        }}
                                                                    >
                                                                        {copiedExpCode === exp.expediente_code ? '✓ Copiado' : '📋 Copiar'}
                                                                    </button>
                                                                </div>
                                                            </td>
                                                            <td style={{ padding: '12px' }}>
                                                                <div style={{ fontWeight: 'bold', color: '#0C2146', fontSize: '14px' }}>{exp.title}</div>
                                                                <div style={{ fontSize: '11px', color: '#666', marginTop: '3px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                                                                    <span>{depBadge.icon} {depBadge.shortLabel} ({exp.target_onbase_user})</span>
                                                                    {exp.opening_date && <span>· Apertura: {new Date(exp.opening_date).toLocaleDateString()}</span>}
                                                                </div>
                                                            </td>
                                                            <td style={{ padding: '12px', fontSize: '12px', color: '#333' }}>
                                                                <div style={{ fontWeight: 'bold' }}>{exp.subserie || '-'}</div>
                                                                {exp.subserie_name && <div style={{ fontSize: '11px', color: '#666' }}>{exp.subserie_name}</div>}
                                                            </td>
                                                            <td style={{ padding: '12px' }}>
                                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                                    <span style={{
                                                                        padding: '3px 9px',
                                                                        borderRadius: '10px',
                                                                        fontSize: '11px',
                                                                        fontWeight: 'bold',
                                                                        width: 'fit-content',
                                                                        backgroundColor: exp.isAllOk ? '#BFDBFE' : '#fff3e0',
                                                                        color: exp.isAllOk ? '#0C2146' : '#e65100',
                                                                        border: `1px solid ${exp.isAllOk ? '#81c784' : '#ffcc80'}`
                                                                    }}>
                                                                        {exp.isAllOk
                                                                            ? `✅ OK Completo (${exp.okCount}/${exp.totalCount})`
                                                                            : `🔎 OK: ${exp.okCount}/${exp.totalCount} docs`}
                                                                    </span>
                                                                    <span style={{ fontSize: '11px', color: '#555' }}>
                                                                        📤 Cargados: <strong>{exp.cargadoCount}</strong> · ⏳ Pendientes: <strong>{exp.pendingCount}</strong>
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td style={{ padding: '12px', textAlign: 'center' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleManualVerifyAction({
                                                                            action: 'ok',
                                                                            expedienteIds: [exp.expediente_id],
                                                                            label: `Carpeta ${exp.expediente_code}`
                                                                        })}
                                                                        style={{
                                                                            padding: '6px 12px',
                                                                            backgroundColor: exp.isAllOk ? '#EFF6FF' : '#0C2146',
                                                                            color: exp.isAllOk ? '#0C2146' : '#ffffff',
                                                                            border: '1px solid #0C2146',
                                                                            borderRadius: '6px',
                                                                            fontWeight: 'bold',
                                                                            fontSize: '12px',
                                                                            cursor: 'pointer',
                                                                            display: 'flex',
                                                                            alignItems: 'center',
                                                                            gap: '5px'
                                                                        }}
                                                                        title="Confirmar y dar OK a todos los documentos de este expediente"
                                                                    >
                                                                        <CheckCircle size={14} /> {exp.isAllOk ? 'OK Confirmado ✓' : 'Dar OK a Carpeta'}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            if (!verifierExpandedExps.includes(exp.expediente_id)) {
                                                                                setVerifierExpandedExps(prev => [...prev, exp.expediente_id]);
                                                                            }
                                                                            handleLaunchIndiceAudit({ codes: [exp.expediente_code], label: exp.expediente_code });
                                                                        }}
                                                                        style={{
                                                                            padding: '6px 10px',
                                                                            backgroundColor: '#e0f7fa',
                                                                            color: '#0C2146',
                                                                            border: '1px solid #4dd0e1',
                                                                            borderRadius: '6px',
                                                                            fontWeight: 'bold',
                                                                            fontSize: '11px',
                                                                            cursor: 'pointer'
                                                                        }}
                                                                        title="Verificar automáticamente esta carpeta abriendo su SGDEA - Indice Electronico (MD5) en OnBase"
                                                                    >
                                                                        🔍 Bot Índice MD5
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setVerifierExpandedExps(prev => prev.includes(exp.expediente_id) ? prev.filter(i => i !== exp.expediente_id) : [...prev, exp.expediente_id])}
                                                                        style={{
                                                                            padding: '6px 10px',
                                                                            backgroundColor: isExpOpen ? '#1976d2' : '#e3f2fd',
                                                                            color: isExpOpen ? '#fff' : '#0d47a1',
                                                                            border: '1px solid #90caf9',
                                                                            borderRadius: '6px',
                                                                            fontWeight: 'bold',
                                                                            fontSize: '11px',
                                                                            cursor: 'pointer'
                                                                        }}
                                                                    >
                                                                        {isExpOpen ? '▲ Ocultar Archivos' : `📂 Revisar Archivos (${exp.totalCount})`}
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>

                                                        {/* Subtabla de Documentos del Expediente en la Pestaña Verificador */}
                                                        {isExpOpen && (
                                                            <tr style={{ backgroundColor: '#f8faf8' }}>
                                                                <td colSpan="6" style={{ padding: '12px 18px 16px 46px', borderBottom: '2px solid #BFDBFE' }}>
                                                                    <div style={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #BFDBFE', overflow: 'hidden' }}>
                                                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                                                            <thead>
                                                                                <tr style={{ backgroundColor: '#f1f8e9', color: '#0C2146', textAlign: 'left', borderBottom: '1px solid #BFDBFE' }}>
                                                                                    <th style={{ padding: '8px 10px', width: '40px', textAlign: 'center' }}>#</th>
                                                                                    <th style={{ padding: '8px 10px' }}>Archivo PDF</th>
                                                                                    <th style={{ padding: '8px 10px' }}>Tipología Documental TRD</th>
                                                                                    <th style={{ padding: '8px 10px', width: '110px' }}>Fecha</th>
                                                                                    <th style={{ padding: '8px 10px', width: '190px' }}>Estado de Verificación</th>
                                                                                    <th style={{ padding: '8px 10px', width: '290px', textAlign: 'center' }}>Tu Decisión (OK / Ver PDF / Re-cargar)</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {exp.documents.map((doc, dIdx) => {
                                                                                    const isDocOk = Number(doc.onbase_verified) === 2;
                                                                                    const isDocCargado = doc.status === 'Cargado';
                                                                                    const isPreviewOpen = verifierPreviewDocIds.includes(doc.id);
                                                                                    return (
                                                                                        <Fragment key={doc.id}>
                                                                                            <tr style={{
                                                                                                borderBottom: '1px solid #eee',
                                                                                                backgroundColor: isDocOk ? '#f1f8e9' : (isDocCargado ? '#ffffff' : '#fff8e1')
                                                                                            }}>
                                                                                                <td style={{ padding: '8px 10px', textAlign: 'center', fontWeight: 'bold', color: '#555' }}>
                                                                                                    <input
                                                                                                        type="checkbox"
                                                                                                        checked={verifierSelectedDocs.includes(doc.id)}
                                                                                                        onChange={e => {
                                                                                                            if (e.target.checked) setVerifierSelectedDocs(prev => [...prev, doc.id]);
                                                                                                            else setVerifierSelectedDocs(prev => prev.filter(id => id !== doc.id));
                                                                                                        }}
                                                                                                        style={{ marginRight: '6px', cursor: 'pointer' }}
                                                                                                    />
                                                                                                    {dIdx + 1}
                                                                                                </td>
                                                                                                <td style={{ padding: '8px 10px' }}>
                                                                                                    <div
                                                                                                        onClick={() => setVerifierPreviewDocIds(prev => prev.includes(doc.id) ? prev.filter(id => id !== doc.id) : [...prev, doc.id])}
                                                                                                        style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: '600', color: '#1565c0' }}
                                                                                                        title="Haz clic para abrir/cerrar el visor PDF de este archivo"
                                                                                                    >
                                                                                                        <FileText size={14} />
                                                                                                        <span style={{ textDecoration: 'underline' }}>{doc.filename}</span>
                                                                                                    </div>
                                                                                                </td>
                                                                                                <td style={{ padding: '8px 10px', color: '#333', fontWeight: '500' }}>
                                                                                                    {doc.typology_name}
                                                                                                </td>
                                                                                                <td style={{ padding: '8px 10px', color: '#666' }}>
                                                                                                    {doc.document_date ? new Date(doc.document_date).toLocaleDateString() : '-'}
                                                                                                </td>
                                                                                                <td style={{ padding: '8px 10px' }}>
                                                                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                                                                                        {isDocOk ? (
                                                                                                            <span style={{ padding: '3px 9px', borderRadius: '10px', backgroundColor: '#BFDBFE', color: '#0C2146', fontWeight: 'bold', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px', width: 'fit-content' }}>
                                                                                                                {String(doc.onbase_verify_stage || '').includes('MD5') ? '🔐 OK Auditoría (MD5) ✅' : (/Índice|Auditoría|SGDEA/i.test(String(doc.onbase_verify_stage || '')) ? '🤖 OK Auditoría OnBase ✅' : '✅ OK Confirmado')}
                                                                                                            </span>
                                                                                                        ) : Number(doc.onbase_verified) === -1 ? (
                                                                                                            <span style={{ padding: '3px 9px', borderRadius: '10px', backgroundColor: '#ffebee', color: '#c62828', fontWeight: 'bold', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px', width: 'fit-content' }}>
                                                                                                                ⚠️ Faltante en Índice OnBase
                                                                                                            </span>
                                                                                                        ) : isDocCargado ? (
                                                                                                            <span style={{ padding: '3px 9px', borderRadius: '10px', backgroundColor: '#e3f2fd', color: '#0d47a1', fontWeight: 'bold', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px', width: 'fit-content' }}>
                                                                                                                📤 Cargado (Sin Auditar Índice)
                                                                                                            </span>
                                                                                                        ) : (
                                                                                                            <span style={{ padding: '3px 9px', borderRadius: '10px', backgroundColor: '#fff3e0', color: '#e65100', fontWeight: 'bold', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px', width: 'fit-content' }}>
                                                                                                                ⏳ Pendiente de Cargue
                                                                                                            </span>
                                                                                                        )}
                                                                                                        {(doc.onbase_doc_id || doc.file_md5) && (
                                                                                                            <div style={{ fontSize: '10px', fontFamily: 'monospace', color: '#475569', display: 'flex', gap: '6px', flexWrap: 'wrap' }} title={doc.file_md5 ? `Huella MD5 Local: ${doc.file_md5}` : ''}>
                                                                                                                {doc.onbase_doc_id && <span style={{ color: '#0C2146', fontWeight: 'bold' }}>ID:{doc.onbase_doc_id}{doc.onbase_orden ? ` (#${doc.onbase_orden})` : ''}</span>}
                                                                                                                {doc.file_md5 && <span>MD5:{String(doc.file_md5).substring(0, 10)}…</span>}
                                                                                                            </div>
                                                                                                        )}
                                                                                                    </div>
                                                                                                </td>
                                                                                                <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                                                                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            onClick={() => setVerifierPreviewDocIds(prev => prev.includes(doc.id) ? prev.filter(id => id !== doc.id) : [...prev, doc.id])}
                                                                                                            style={{
                                                                                                                padding: '4px 9px',
                                                                                                                backgroundColor: isPreviewOpen ? '#1565c0' : '#e3f2fd',
                                                                                                                color: isPreviewOpen ? '#fff' : '#0d47a1',
                                                                                                                border: '1px solid #90caf9',
                                                                                                                borderRadius: '5px',
                                                                                                                fontWeight: 'bold',
                                                                                                                fontSize: '11px',
                                                                                                                cursor: 'pointer',
                                                                                                                display: 'flex',
                                                                                                                alignItems: 'center',
                                                                                                                gap: '4px'
                                                                                                            }}
                                                                                                        >
                                                                                                            <Eye size={12} /> {isPreviewOpen ? 'Ocultar PDF' : 'Ver PDF'}
                                                                                                        </button>
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            onClick={() => handleManualVerifyAction({
                                                                                                                action: 'ok',
                                                                                                                documentIds: [doc.id],
                                                                                                                label: doc.filename
                                                                                                            })}
                                                                                                            style={{
                                                                                                                padding: '4px 10px',
                                                                                                                backgroundColor: isDocOk ? '#BFDBFE' : '#0C2146',
                                                                                                                color: isDocOk ? '#0C2146' : '#fff',
                                                                                                                border: '1px solid #0C2146',
                                                                                                                borderRadius: '5px',
                                                                                                                fontWeight: 'bold',
                                                                                                                fontSize: '11px',
                                                                                                                cursor: 'pointer',
                                                                                                                display: 'flex',
                                                                                                                alignItems: 'center',
                                                                                                                gap: '4px'
                                                                                                            }}
                                                                                                            title="Confirmar que este documento está OK en OnBase"
                                                                                                        >
                                                                                                            <CheckCircle size={12} /> {isDocOk ? 'OK ✓' : 'Dar OK'}
                                                                                                        </button>
                                                                                                        {(isDocCargado || isDocOk) && (
                                                                                                            <button
                                                                                                                type="button"
                                                                                                                onClick={() => handleManualVerifyAction({
                                                                                                                    action: 'pendiente',
                                                                                                                    documentIds: [doc.id],
                                                                                                                    label: doc.filename
                                                                                                                })}
                                                                                                                style={{
                                                                                                                    padding: '4px 8px',
                                                                                                                    backgroundColor: '#fff3e0',
                                                                                                                    color: '#e65100',
                                                                                                                    border: '1px solid #ffb74d',
                                                                                                                    borderRadius: '5px',
                                                                                                                    fontWeight: 'bold',
                                                                                                                    fontSize: '11px',
                                                                                                                    cursor: 'pointer'
                                                                                                                }}
                                                                                                                title="Devolver a estado Pendiente para que el Bot lo vuelva a cargar en OnBase"
                                                                                                            >
                                                                                                                ↩️ Falta (Pendiente)
                                                                                                            </button>
                                                                                                        )}
                                                                                                    </div>
                                                                                                </td>
                                                                                            </tr>
                                                                                            {isPreviewOpen && (
                                                                                                <tr style={{ backgroundColor: '#f0f4f8' }}>
                                                                                                    <td colSpan="6" style={{ padding: '10px 14px' }}>
                                                                                                        <div style={{ border: '1px solid #90caf9', borderRadius: '8px', overflow: 'hidden', backgroundColor: '#fff' }}>
                                                                                                            <div style={{ padding: '6px 12px', backgroundColor: '#e3f2fd', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                                                                <span style={{ fontWeight: 'bold', fontSize: '12px', color: '#0d47a1' }}>
                                                                                                                    📄 Vista Previa PDF: {doc.filename} ({doc.typology_name})
                                                                                                                </span>
                                                                                                                <div style={{ display: 'flex', gap: '8px' }}>
                                                                                                                    <button
                                                                                                                        type="button"
                                                                                                                        onClick={() => window.open(`/api/ades/view/${doc.id}`, '_blank')}
                                                                                                                        style={{ padding: '3px 8px', background: '#fff', color: '#0d47a1', border: '1px solid #90caf9', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer' }}
                                                                                                                    >
                                                                                                                        Abrir en pestaña nueva ↗
                                                                                                                    </button>
                                                                                                                    <button
                                                                                                                        type="button"
                                                                                                                        onClick={() => setVerifierPreviewDocIds(prev => prev.filter(id => id !== doc.id))}
                                                                                                                        style={{ padding: '3px 8px', background: '#ffebee', color: '#c62828', border: '1px solid #ef9a9a', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer' }}
                                                                                                                    >
                                                                                                                        ✕ Cerrar
                                                                                                                    </button>
                                                                                                                </div>
                                                                                                            </div>
                                                                                                            <iframe
                                                                                                                src={`/api/ades/view/${doc.id}#toolbar=1&navpanes=0&view=FitH`}
                                                                                                                title={`Verificador PDF ${doc.filename}`}
                                                                                                                style={{ width: '100%', height: '520px', border: 'none', display: 'block' }}
                                                                                                            />
                                                                                                        </div>
                                                                                                    </td>
                                                                                                </tr>
                                                                                            )}
                                                                                        </Fragment>
                                                                                    );
                                                                                })}
                                                                            </tbody>
                                                                        </table>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        )}
                                                    </Fragment>
                                                );
                                            }) : (
                                                <tr>
                                                    <td colSpan="6" style={{ padding: '45px', textAlign: 'center', color: '#777', fontSize: '14px' }}>
                                                        {verifierLoading ? 'Cargando expedientes y documentos para verificar...' : 'No hay expedientes en este filtro.'}
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                    {filteredVerifExps.length > verifExpLimit && (
                                        <div style={{ padding: '14px', textAlign: 'center', backgroundColor: '#F8FAFC', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: '12.5px', color: '#475569', fontWeight: 600 }}>
                                                Mostrando <strong>{Math.min(verifExpLimit, filteredVerifExps.length).toLocaleString('es-CO')}</strong> de <strong>{filteredVerifExps.length.toLocaleString('es-CO')}</strong> expedientes
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setVerifExpLimit(prev => prev + 150)}
                                                style={{ padding: '6px 14px', borderRadius: '8px', border: '1px solid #003893', backgroundColor: '#003893', color: '#fff', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                            >
                                                Mostrar 150 más
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })()
            ) : activeTab === 'confirmaciones' ? (
                <AesConfirmationsPanel />
            ) : (
                <div className="mass-creation-container">
                    <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
                        <div style={{ flex: 1, background: '#fff', padding: '20px', borderRadius: '12px', boxShadow: '0 4px 15px rgba(0,0,0,0.05)' }}>
                            <h2 style={{ color: '#0C2146', marginTop: 0 }}>Módulo de Creación Masiva</h2>
                            <p style={{ color: '#666', fontSize: '14px' }}>Complete la plantilla de expedientes para el cargue AES.</p>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px', marginTop: '20px' }}>
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                                    <label className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                                        <Database size={18} /> Cargar Excel
                                        <input type="file" accept=".xlsx, .xls" onChange={handleMassFileUpload} style={{ display: 'none' }} />
                                    </label>
                                    <button onClick={handleExportTemplate} className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Download size={18} /> Descargar Plantilla
                                    </button>
                                    <button onClick={handleSaveToBackend} disabled={massCreationLoading || expedientes.length === 0} className="btn" style={{ background: '#0C2146', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Save size={18} /> {massCreationLoading ? 'Guardando...' : 'Guardar en BD'}
                                    </button>
                                    <label style={{ fontSize: '12px', color: '#666', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginLeft: '10px' }}>
                                        <input type="checkbox" checked={autoLote} onChange={e => setAutoLote(e.target.checked)} style={{ cursor: 'pointer' }} />
                                        Crear lote de seguimiento automático
                                    </label>
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '5px' }}>
                                    <div style={{ position: 'relative', width: '260px' }}>
                                        <input
                                            type="text"
                                            placeholder="Asignar responsables al lote..."
                                            value={userSearchText}
                                            onChange={e => {
                                                setUserSearchText(e.target.value);
                                                setShowUserDropdown(true);
                                            }}
                                            onFocus={() => setShowUserDropdown(true)}
                                            onBlur={() => setTimeout(() => setShowUserDropdown(false), 250)}
                                            style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #ccc', fontSize: '12px', outline: 'none' }}
                                        />
                                        {showUserDropdown && (
                                            <div style={{ position: 'absolute', zIndex: 100, backgroundColor: '#fff', border: '1px solid #ccc', borderRadius: '8px', boxShadow: '0 4px 15px rgba(0,0,0,0.15)', width: '100%', maxH: '200px', overflowY: 'auto', marginTop: '4px', right: 0, textAlign: 'left' }}>
                                                {activeUsers
                                                    .filter(u => {
                                                        const term = userSearchText.toLowerCase();
                                                        return !term || 
                                                            u.full_name.toLowerCase().includes(term) || 
                                                            (u.area && u.area.toLowerCase().includes(term));
                                                    })
                                                    .map(u => (
                                                        <div
                                                            key={u.id}
                                                            onMouseDown={() => {
                                                                if (!selectedResponsibles.some(su => su.id === u.id)) {
                                                                    setSelectedResponsibles([...selectedResponsibles, u]);
                                                                }
                                                                setUserSearchText('');
                                                                setShowUserDropdown(false);
                                                            }}
                                                            style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #f0f0f0', fontSize: '11px' }}
                                                            onMouseEnter={(e) => e.target.style.backgroundColor = '#f1f8e9'}
                                                            onMouseLeave={(e) => e.target.style.backgroundColor = '#fff'}
                                                        >
                                                            <strong>{u.full_name}</strong> <span style={{ color: '#666' }}>({u.area || 'Sin área'})</span>
                                                        </div>
                                                    ))
                                                }
                                            </div>
                                        )}
                                    </div>
                                    {selectedResponsibles.length > 0 && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', maxWidth: '300px', justifyContent: 'flex-end' }}>
                                            {selectedResponsibles.map(u => (
                                                <span key={u.id} style={{ backgroundColor: '#EFF6FF', color: '#0C2146', fontSize: '10px', padding: '2px 8px', borderRadius: '12px', border: '1px solid #93C5FD', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                    {u.full_name.split(' ')[0]}
                                                    <button type="button" onClick={() => setSelectedResponsibles(prev => prev.filter(x => x.id !== u.id))} style={{ color: '#d32f2f', border: 'none', background: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px', padding: 0 }}>×</button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                            {massCreationStatus && <div style={{ marginTop: '10px', padding: '10px', borderRadius: '6px', background: massCreationStatus.includes('Error') ? '#ffebee' : '#EFF6FF', color: massCreationStatus.includes('Error') ? '#c62828' : '#0C2146' }}>{massCreationStatus}</div>}
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '20px' }}>
                        {/* FORMULARIO */}
                        <div className="card" style={{ flex: '1', padding: '20px', backgroundColor: '#fff', borderRadius: '12px' }}>
                            <h3 style={{ marginTop: 0, borderBottom: '1px solid #eee', paddingBottom: '10px' }}>Nuevo Expediente</h3>
                            <form onSubmit={handleMassSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px', marginTop: '15px' }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>CÓDIGO EXPEDIENTE</label>
                                    <input type="text" id="expediente_code" value={formData.expediente_code} onChange={handleMassChange} placeholder="M-00XX" style={{ width: '100%', padding: '8px', border: '1px solid #ddd', borderRadius: '4px' }} />
                                </div>
                                <div style={{ display: 'flex', gap: '10px' }}>
                                    <div style={{ flex: 1 }}>
                                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>FECHA APERTURA</label>
                                        <input type="date" id="opening_date" value={formData.opening_date} onChange={handleMassChange} style={{ width: '100%', padding: '8px', border: '1px solid #ddd', borderRadius: '4px' }} />
                                    </div>
                                    <div style={{ flex: 1 }}>
                                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>SUBSERIE</label>
                                        <input type="text" id="subserie" list="sub-list" value={formData.subserie} onChange={handleMassChange} placeholder="100.1" style={{ width: '100%', padding: '8px', border: '1px solid #ddd', borderRadius: '4px' }} />
                                        <datalist id="sub-list">
                                            {allSubseries.map(s => <option key={s.id} value={s.subseries_code}>{s.subseries_name}</option>)}
                                        </datalist>
                                    </div>
                                </div>
                                <div>
                                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>TÍTULO EXPEDIENTE</label>
                                    <input type="text" id="title" value={formData.title} onChange={handleMassChange} placeholder="Nombre descriptivo" style={{ width: '100%', padding: '8px', border: '1px solid #ddd', borderRadius: '4px' }} />
                                </div>

                                {/* Selector de Responsable Individual */}
                                <div style={{ position: 'relative' }}>
                                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>Responsable del Expediente</label>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <div style={{ position: 'relative', flexGrow: 1 }}>
                                            <input
                                                type="text"
                                                placeholder="Buscar usuario por nombre o área..."
                                                value={individualSearchText}
                                                onChange={e => {
                                                    setIndividualSearchText(e.target.value);
                                                    setShowIndividualDropdown(true);
                                                }}
                                                onFocus={() => setShowIndividualDropdown(true)}
                                                onBlur={() => setTimeout(() => setShowIndividualDropdown(false), 250)}
                                                style={{ width: '100%', padding: '8px', border: '1px solid #ddd', borderRadius: '4px' }}
                                            />
                                            {showIndividualDropdown && (
                                                <div style={{ position: 'absolute', zIndex: 100, backgroundColor: '#fff', border: '1px solid #ccc', borderRadius: '8px', boxShadow: '0 4px 15px rgba(0,0,0,0.15)', width: '100%', maxHeight: '180px', overflowY: 'auto', marginTop: '4px' }}>
                                                    {activeUsers
                                                        .filter(u => {
                                                            const term = individualSearchText.toLowerCase();
                                                            return !term || 
                                                                u.full_name.toLowerCase().includes(term) || 
                                                                (u.area && u.area.toLowerCase().includes(term));
                                                        })
                                                        .map(u => (
                                                            <div
                                                                key={u.id}
                                                                onMouseDown={() => {
                                                                    setIndividualResponsible(u);
                                                                    setIndividualSearchText(u.full_name);
                                                                    setShowIndividualDropdown(false);
                                                                }}
                                                                style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #f0f0f0', fontSize: '11px' }}
                                                                onMouseEnter={(e) => e.target.style.backgroundColor = '#f1f8e9'}
                                                                onMouseLeave={(e) => e.target.style.backgroundColor = '#fff'}
                                                            >
                                                                <strong>{u.full_name}</strong> <span style={{ color: '#666' }}>({u.area || 'Sin área'} - {u.position || 'Sin cargo'})</span>
                                                            </div>
                                                        ))
                                                    }
                                                    {activeUsers.filter(u => {
                                                        const term = individualSearchText.toLowerCase();
                                                        return !term || u.full_name.toLowerCase().includes(term) || (u.area && u.area.toLowerCase().includes(term));
                                                    }).length === 0 && (
                                                        <div style={{ padding: '10px', textAlign: 'center', fontSize: '11px', color: '#999' }}>No se encontraron usuarios activos</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        {individualResponsible && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIndividualResponsible(null);
                                                    setIndividualSearchText('');
                                                }}
                                                style={{ background: '#ffebee', color: '#c62828', border: '1px solid #ffcdd2', borderRadius: '4px', padding: '0 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                                title="Quitar responsable"
                                            >
                                                <X size={16} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                                    {[1, 2, 3, 4, 5, 6, 7, 8].map(i => (
                                        <div key={i}>
                                            <label style={{ display: 'block', fontSize: '10px', color: '#888' }}>{currentLabels[`meta_${i}`] || `Valor ${i}`}</label>
                                            <input type="text" id={`valor${i}`} value={formData[`valor${i}`]} onChange={handleMassChange} style={{ width: '100%', padding: '6px', border: '1px solid #eee', borderRadius: '4px', fontSize: '11px' }} />
                                        </div>
                                    ))}
                                </div>
                                <button type="submit" className="btn btn-primary" style={{ marginTop: '10px', background: '#0C2146' }}>Agregar a la Lista</button>
                            </form>
                        </div>

                        {/* TABLA DE REGISTROS */}
                        <div className="card" style={{ flex: '2', padding: '20px', backgroundColor: '#fff', borderRadius: '12px', display: 'flex', flexDirection: 'column' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                                <h3 style={{ margin: 0 }}>Registros para Cargar ({expedientes.length})</h3>
                                <button onClick={() => setExpedientes([])} style={{ fontSize: '11px', color: 'red', border: 'none', background: 'none', cursor: 'pointer' }}>Vaciar Todo</button>
                            </div>
                            <div style={{ overflowX: 'auto', flexGrow: 1, maxHeight: '400px' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                                    <thead>
                                        <tr style={{ backgroundColor: '#f9f9f9', textAlign: 'left' }}>
                                            <th style={{ padding: '8px' }}>Código</th>
                                            <th style={{ padding: '8px' }}>Título</th>
                                            <th style={{ padding: '8px' }}>Subserie</th>
                                            <th style={{ padding: '8px' }}>Responsable</th>
                                            <th style={{ padding: '8px' }}>Acción</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {expedientes.length > 0 ? expedientes.map((exp, idx) => (
                                            <tr key={idx} style={{ borderTop: '1px solid #eee' }}>
                                                <td style={{ padding: '8px' }}>{exp.expediente_code}</td>
                                                <td style={{ padding: '8px' }}>{exp.title}</td>
                                                <td style={{ padding: '8px' }}>{exp.subserie}</td>
                                                <td style={{ padding: '8px', color: '#666', fontWeight: 'bold' }}>{exp.assigned_user_name || 'Sin asignar'}</td>
                                                <td style={{ padding: '8px' }}>
                                                    <button onClick={() => handleMassDelete(idx)} style={{ color: 'red', border: 'none', background: 'none', cursor: 'pointer' }}><Trash size={14} /></button>
                                                </td>
                                            </tr>
                                        )) : (
                                            <tr>
                                                <td colSpan="5" style={{ padding: '40px', textAlign: 'center', color: '#999' }}>Lista vacía. Cargue un Excel o use el formulario.</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL CONFIGURACIÓN AES */}
            {configDoc && (
                <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
                    <div className="modal-content" style={{ background: '#white', borderRadius: '12px', width: '100%', maxWidth: showModalPreview ? '920px' : '620px', backgroundColor: '#fff', boxShadow: '0 10px 25px rgba(0,0,0,0.1)', overflow: 'hidden', maxHeight: '92vh', overflowY: 'auto', transition: 'max-width 0.2s ease' }}>
                        <div style={{ background: editingModal ? '#e65100' : '#1976d2', color: '#fff', padding: '15px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <SettingsIcon size={20} />
                                {editingModal ? '✏️ Editando Documento' : 'Formulario de Configuración AES'}
                            </h3>
                            <button onClick={() => { setConfigDoc(null); setEditingModal(false); setModalEditFields({}); }} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={20} /></button>
                        </div>
                        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '15px' }}>

                            {/* Código Expediente - siempre editable */}
                            <div className="form-group">
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>CÓDIGO EXPEDIENTE</label>
                                <div style={{ display: 'flex', gap: '5px' }}>
                                    <input
                                        type="text"
                                        value={editingCode[configDoc.id] !== undefined ? editingCode[configDoc.id] : (configDoc.expediente_code || '')}
                                        onChange={(e) => updateExpedienteCode(configDoc.id, e.target.value)}
                                        style={{ flex: 1, padding: '10px', border: '2px solid #003893', borderRadius: '6px', fontWeight: 'bold', color: '#0C2146' }}
                                        placeholder="2025EX-XXXXXX"
                                    />
                                    <button
                                        onClick={() => saveExpedienteCode(configDoc.id)}
                                        className="btn-save"
                                        title="Guardar código"
                                        style={{ padding: '10px', background: '#003893', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                    >
                                        <Save size={18} />
                                    </button>
                                </div>
                            </div>

                            {/* Información Institucional TRD y OnBase */}
                            {(() => {
                                const mb = getDepBadge(configDoc.dependency_code, configDoc.target_onbase_user);
                                return (
                                    <div style={{ padding: '12px', borderRadius: '8px', background: mb.bg, border: `1px solid ${mb.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div>
                                            <div style={{ fontSize: '11px', color: '#666', fontWeight: 'bold' }}>DEPENDENCIA TRD / SECCIÓN</div>
                                            <div style={{ fontSize: '13px', fontWeight: 'bold', color: mb.color }}>
                                                {mb.icon} {configDoc.dependency_name || mb.label} ({configDoc.dependency_code || mb.code})
                                            </div>
                                        </div>
                                        <div style={{ textAlign: 'right' }}>
                                            <div style={{ fontSize: '10px', color: '#666', fontWeight: 'bold' }}>USUARIO ONBASE</div>
                                            <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: '6px', backgroundColor: mb.pillBg, color: mb.color, fontWeight: 'bold', fontSize: '12px' }}>
                                                {configDoc.target_onbase_user || mb.user}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="form-group">
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>GRUPO DOCUMENTAL</label>
                                <input type="text" value="TRD" readOnly style={{ width: '100%', padding: '10px', border: '1px solid #ddd', borderRadius: '6px', backgroundColor: '#f9f9f9' }} />
                            </div>

                            <div className="form-group">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                                    <label style={{ fontSize: '11px', fontWeight: 'bold', color: '#666' }}>TIPO DOCUMENTAL (TRD)</label>
                                    {configDoc.onbase_name && (
                                        <span style={{ fontSize: '10px', fontWeight: 'bold', color: '#1565c0', background: '#e3f2fd', padding: '2px 6px', borderRadius: '4px' }}>
                                            En OnBase/AES: {configDoc.onbase_name}
                                        </span>
                                    )}
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    <select
                                        value=""
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (val) {
                                                setEditingTypology(prev => ({ ...prev, [configDoc.id]: val }));
                                                setModalEditFields(f => ({ ...f, typology_name: val }));
                                            }
                                        }}
                                        style={{ width: '100%', padding: '9px 10px', border: '1px solid #1976d2', borderRadius: '6px', backgroundColor: '#e3f2fd', color: '#0d47a1', fontWeight: 'bold', fontSize: '12px', cursor: 'pointer' }}
                                    >
                                        <option value="">📋 Seleccionar Tipología Oficial de la TRD ({getTypologiesForDoc(configDoc).length} disponibles)...</option>
                                        {getTypologiesForDoc(configDoc).map(t => (
                                            <option key={t.id} value={t.name}>
                                                {t.trd_order ? `${String(t.trd_order).padStart(2, '0')}. ` : ''}{t.name}{t.stage ? ` — [${t.stage}]` : ''}
                                            </option>
                                        ))}
                                    </select>
                                    <div style={{ display: 'flex', gap: '6px' }}>
                                        <input
                                            type="text"
                                            value={editingModal ? (modalEditFields.typology_name ?? editingTypology[configDoc.id] ?? configDoc.typology_name ?? '') : (editingTypology[configDoc.id] ?? configDoc.typology_name ?? '')}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setEditingTypology(prev => ({ ...prev, [configDoc.id]: val }));
                                                if (editingModal) setModalEditFields(f => ({ ...f, typology_name: val }));
                                            }}
                                            placeholder="Escriba o seleccione la tipología documental..."
                                            style={{ flex: 1, padding: '10px', border: '2px solid #003893', borderRadius: '6px', backgroundColor: '#fff', fontWeight: 'bold', color: '#0C2146' }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const valToSave = editingModal
                                                    ? (modalEditFields.typology_name ?? editingTypology[configDoc.id] ?? configDoc.typology_name)
                                                    : (editingTypology[configDoc.id] ?? configDoc.typology_name);
                                                saveDocTypology(configDoc.id, valToSave);
                                            }}
                                            disabled={savingTypologyId === configDoc.id}
                                            title="Guardar cambio de Tipología Documental"
                                            style={{ padding: '10px 14px', background: '#003893', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}
                                        >
                                            <Save size={16} /> {savingTypologyId === configDoc.id ? 'Guardando...' : 'Guardar Tipología'}
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setShowModalPreview(prev => !prev)}
                                        style={{ marginTop: '2px', padding: '8px 12px', background: showModalPreview ? '#1565c0' : '#EFF6FF', color: showModalPreview ? '#fff' : '#0C2146', border: `1px solid ${showModalPreview ? '#0d47a1' : '#93C5FD'}`, borderRadius: '6px', fontWeight: 'bold', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                                    >
                                        <Eye size={15} /> {showModalPreview ? 'Ocultar Vista Previa del Documento' : `Ver Vista Previa del Documento (${configDoc.filename}) aquí debajo`}
                                    </button>
                                    {showModalPreview && (
                                        <div style={{ marginTop: '6px', border: '1px solid #90caf9', borderRadius: '8px', overflow: 'hidden', backgroundColor: '#525659' }}>
                                            <iframe
                                                src={`/api/ades/view/${configDoc.id}#toolbar=1&navpanes=0&view=FitH`}
                                                title={`Vista previa ${configDoc.filename}`}
                                                style={{ width: '100%', height: '480px', border: 'none', display: 'block' }}
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="form-group">
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>ORIGEN</label>
                                <input type="text" value="ELECTRONICO" readOnly style={{ width: '100%', padding: '10px', border: '1px solid #ddd', borderRadius: '6px', backgroundColor: '#EFF6FF', fontWeight: 'bold', color: '#0C2146' }} />
                            </div>

                            <div className="form-group">
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>NOMBRE DEL DOCUMENTO (Metadatos Concatenados)</label>
                                <textarea
                                    value={editingModal ? (modalEditFields.filename ?? configDoc.joinedName ?? '') : configDoc.joinedName}
                                    readOnly={!editingModal}
                                    onChange={(e) => setModalEditFields(f => ({ ...f, filename: e.target.value }))}
                                    rows={3}
                                    style={{ width: '100%', padding: '10px', border: editingModal ? '2px solid #e65100' : '1px solid #ddd', borderRadius: '6px', backgroundColor: editingModal ? '#fff3e0' : '#f9f9f9', fontFamily: 'inherit', fontSize: '13px', resize: 'vertical' }}
                                />
                            </div>

                            {/* TEXTO ADICIONAL DEL DOCUMENTO */}
                            {editingModal ? (
                                <div className="form-group">
                                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>TEXTO ADICIONAL DEL DOCUMENTO</label>
                                    <textarea
                                        value={modalEditFields.description ?? configDoc.document_metadata?.description ?? ''}
                                        onChange={(e) => setModalEditFields(f => ({ ...f, description: e.target.value }))}
                                        rows={2}
                                        style={{ width: '100%', padding: '10px', border: '2px solid #e65100', borderRadius: '6px', backgroundColor: '#fff3e0', fontFamily: 'inherit', fontSize: '13px', resize: 'vertical' }}
                                        placeholder="Escriba texto adicional si aplica..."
                                    />
                                </div>
                            ) : (
                                configDoc.document_metadata?.description && (
                                    <div className="form-group">
                                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>TEXTO ADICIONAL DEL DOCUMENTO</label>
                                        <textarea
                                            value={configDoc.document_metadata.description}
                                            readOnly
                                            rows={2}
                                            style={{ width: '100%', padding: '10px', border: '1px solid #ddd', borderRadius: '6px', backgroundColor: '#f9f9f9', fontFamily: 'inherit', fontSize: '13px', resize: 'vertical' }}
                                        />
                                    </div>
                                )
                            )}

                            {/* Mostrar metadatos individuales */}
                            <div className="form-group" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                                {[1, 2, 3, 4, 5, 6, 7, 8].map(i => {
                                    const meta = { ...(configDoc.expediente_metadata || {}), ...(configDoc.document_metadata || {}) };
                                    const val = meta[`valor${i}`] || meta[`Metadato ${i}`] || '';
                                    if (!val && !editingModal) return null; // Ocultar si está vacío en modo lectura
                                    return (
                                        <div key={i}>
                                            <label style={{ display: 'block', fontSize: '10px', fontWeight: 'bold', color: '#666', marginBottom: '4px', textTransform: 'uppercase' }}>VALOR {i}</label>
                                            <input
                                                type="text"
                                                value={editingModal ? (modalEditFields[`valor${i}`] ?? val) : val}
                                                readOnly={!editingModal}
                                                onChange={(e) => {
                                                    const newVal = e.target.value;
                                                    setModalEditFields(f => ({ ...f, [`valor${i}`]: newVal }));
                                                }}
                                                style={{ width: '100%', padding: '8px', border: editingModal ? '1px solid #e65100' : '1px solid #ddd', borderRadius: '6px', backgroundColor: editingModal ? '#fff' : '#f9f9f9', fontSize: '12px' }}
                                            />
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="form-group">
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>FECHA DE CREACIÓN DOCUMENTO</label>
                                <input
                                    type={editingModal ? 'date' : 'text'}
                                    value={editingModal
                                        ? (modalEditFields.document_date ?? (configDoc.document_date ? configDoc.document_date.split('T')[0] : ''))
                                        : new Date(configDoc.document_date).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(',', '')}
                                    readOnly={!editingModal}
                                    onChange={(e) => setModalEditFields(f => ({ ...f, document_date: e.target.value }))}
                                    style={{ width: '100%', padding: '10px', border: editingModal ? '2px solid #e65100' : '1px solid #ddd', borderRadius: '6px', backgroundColor: editingModal ? '#fff3e0' : '#f9f9f9' }}

                                />
                            </div>

                            <div className="form-group">
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#666', marginBottom: '5px' }}>IMPORTAR (Ruta OneDrive)</label>
                                <div style={{ display: 'flex', gap: '5px' }}>
                                    <input
                                        type="text"
                                        value={editingModal ? (modalEditFields.path ?? configDoc.path ?? '') : (configDoc.path ? configDoc.path.substring(0, Math.max(configDoc.path.lastIndexOf('\\'), configDoc.path.lastIndexOf('/')) + 1) : '')}
                                        readOnly={!editingModal}
                                        onChange={(e) => setModalEditFields(f => ({ ...f, path: e.target.value }))}
                                        style={{ flex: 1, padding: '10px', border: editingModal ? '2px solid #e65100' : '1px solid #ddd', borderRadius: '6px', backgroundColor: editingModal ? '#fff3e0' : '#f9f9f9', fontSize: '11px' }}
                                    />
                                    {!editingModal && (
                                        <a href={`file://${configDoc.path ? configDoc.path.substring(0, Math.max(configDoc.path.lastIndexOf('\\'), configDoc.path.lastIndexOf('/')) + 1) : ''}`} target="_blank" rel="noreferrer" style={{ padding: '10px', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '6px', color: '#0C2146', textDecoration: 'none', display: 'flex', alignItems: 'center' }}>
                                            <Globe size={16} />
                                        </a>
                                    )}
                                </div>
                            </div>

                            <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>

                                {editingModal ? (
                                    <>
                                        {/* Botón Guardar Cambios */}
                                        <button
                                            onClick={async () => {
                                                try {
                                                    const authHeaders = { Authorization: `Bearer ${localStorage.getItem('token')}` };
                                                    const { description, filename: _ignoredJoinedName, ...restFields } = modalEditFields;
                                                    const resolvedTypology = modalEditFields.typology_name ?? editingTypology[configDoc.id] ?? configDoc.typology_name;
                                                    const payload = {
                                                        ...restFields,
                                                        typology_name: resolvedTypology,
                                                        metadata_values: JSON.stringify({ description: description || '' })
                                                    };
                                                    await axios.put(`/api/documents/${configDoc.id}`, payload, { headers: authHeaders });
                                                    setEditingTypology(prev => ({ ...prev, [configDoc.id]: resolvedTypology }));
                                                    // Actualizar configDoc localmente
                                                    setConfigDoc(prev => {
                                                        const updatedDoc = {
                                                            ...prev,
                                                            ...restFields,
                                                            document_metadata: {
                                                                ...(prev.document_metadata || {}),
                                                                description: description || ''
                                                            }
                                                        };
                                                        let meta = { ...(updatedDoc.expediente_metadata || {}), ...(updatedDoc.document_metadata || {}) };
                                                        let joined = [1, 2, 3, 4, 5, 6, 7, 8]
                                                            .map(i => meta[`valor${i}`] || meta[`Metadato ${i}`])
                                                            .filter(v => v)
                                                            .join(' ');
                                                        
                                                        const docDesc = updatedDoc.document_metadata?.description;
                                                        if (docDesc) {
                                                            joined = `${joined} ${docDesc}`;
                                                        }
                                                        updatedDoc.joinedName = restFields.filename ?? joined;
                                                        return updatedDoc;
                                                    });
                                                    setEditingModal(false);
                                                    setModalEditFields({});
                                                    fetchPending();
                                                    alert('✅ Datos actualizados correctamente.');
                                                } catch (err) {
                                                    alert('❌ Error al guardar: ' + (err.response?.data?.error || err.message));
                                                }
                                            }}
                                            style={{ width: '100%', padding: '12px', background: '#e65100', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                                        >
                                            <Save size={18} /> Guardar Cambios
                                        </button>
                                        <button
                                            onClick={() => { setEditingModal(false); setModalEditFields({}); }}
                                            style={{ width: '100%', padding: '10px', background: '#f5f5f5', color: '#666', border: '1px solid #ddd', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}
                                        >
                                            Cancelar Edición
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        {/* Botón Editar Datos */}
                                        <button
                                            onClick={() => {
                                                setEditingModal(true);
                                                setModalEditFields({
                                                    typology_name: configDoc.typology_name || '',
                                                    filename: configDoc.joinedName || '',
                                                    document_date: configDoc.document_date ? configDoc.document_date.split('T')[0] : '',
                                                    path: configDoc.path || '',
                                                    description: configDoc.document_metadata?.description || ''
                                                });
                                            }}
                                            style={{ width: '100%', padding: '10px', background: '#fff3e0', color: '#e65100', border: '2px solid #e65100', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                                        >
                                            ✏️ Editar Datos del Documento
                                        </button>

                                        {/* Botón Iniciar Cargue */}
                                        <button
                                            onClick={() => handleRunAutomation(configDoc.id)}
                                            disabled={automationLoading}
                                            style={{ width: '100%', padding: '12px', background: '#0C2146', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                                        >
                                            {automationLoading ? 'Procesando...' : <><Play size={18} /> Iniciar Cargue de este Documento</>}
                                        </button>

                                        <button
                                            onClick={() => setConfigDoc(null)}
                                            style={{ width: '100%', padding: '10px', background: '#f5f5f5', color: '#666', border: '1px solid #ddd', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}
                                        >
                                            Cerrar y Regresar
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════
                MODAL VISTA PREVIA — IMPORTACIÓN EXCEL
            ══════════════════════════════════════════ */}
            {showPreviewModal && (
                <div className="fixed inset-0 z-[200]" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.7)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '15px', backdropFilter: 'blur(4px)' }}>
                    <div style={{ backgroundColor: '#fff', borderRadius: '16px', display: 'flex', flexDirection: 'column', width: '96vw', height: '94vh', overflow: 'hidden', border: '1px solid #BFDBFE', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)' }}>

                        {/* ── Header ── */}
                        <div style={{background: 'linear-gradient(135deg, #0C2146 0%, #0C2146 60%, #003893 100%)', padding: '20px', color: '#fff'}}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '15px' }}>
                                <div>
                                    <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <FileText size={22}/> Vista Previa — Revisión antes de Cargar
                                    </h2>
                                    <p style={{ margin: '5px 0 0 0', color: '#93C5FD', fontSize: '13px' }}>Revise cada fila. Los datos con advertencias se marcan en naranja/rojo. Confirme sólo si todo está correcto.</p>
                                </div>
                                <button
                                    onClick={() => { setShowPreviewModal(false); setPreviewData([]); setPreviewLabels({}); }}
                                    style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', cursor: 'pointer', padding: '8px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                ><X size={20}/></button>
                            </div>

                            {/* Stats and Batch Assignment */}
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '15px', marginTop: '10px' }}>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                                    <div style={{ background: 'rgba(255,255,255,0.15)', borderRadius: '12px', padding: '10px 20px', textAlign: 'center', minWidth: '90px' }}>
                                        <div style={{ fontSize: '24px', fontWeight: '900' }}>{previewData.length}</div>
                                        <div style={{ fontSize: '10px', color: '#BFDBFE', textTransform: 'uppercase', tracking: '0.1em', marginTop: '2px' }}>Total</div>
                                    </div>
                                    <div style={{ background: 'rgba(76,175,80,0.25)', borderRadius: '12px', padding: '10px 20px', textAlign: 'center', minWidth: '90px' }}>
                                        <div style={{ fontSize: '24px', fontWeight: '900', color: '#93C5FD' }}>{previewData.filter(e => getRowWarnings(e).length === 0).length}</div>
                                        <div style={{ fontSize: '10px', color: '#93C5FD', textTransform: 'uppercase', tracking: '0.1em', marginTop: '2px' }}>Sin errores</div>
                                    </div>
                                    <div style={{ background: 'rgba(255,152,0,0.25)', borderRadius: '12px', padding: '10px 20px', textAlign: 'center', minWidth: '90px' }}>
                                        <div style={{ fontSize: '24px', fontWeight: '900', color: '#ffe082' }}>{previewData.filter(e => getRowWarnings(e).length > 0 && e.subserie).length}</div>
                                        <div style={{ fontSize: '10px', color: '#ffe082', textTransform: 'uppercase', tracking: '0.1em', marginTop: '2px' }}>Advertencias</div>
                                    </div>
                                    <div style={{ background: 'rgba(244,67,54,0.25)', borderRadius: '12px', padding: '10px 20px', textAlign: 'center', minWidth: '90px' }}>
                                        <div style={{ fontSize: '24px', fontWeight: '900', color: '#ffcdd2' }}>{previewData.filter(e => !e.subserie).length}</div>
                                        <div style={{ fontSize: '10px', color: '#ffcdd2', textTransform: 'uppercase', tracking: '0.1em', marginTop: '2px' }}>Sin TRD</div>
                                    </div>
                                </div>
                                
                                {/* Asignador masivo en el modal */}
                                <div style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', padding: '10px 15px', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase', color: '#EFF6FF' }}>
                                        Asignar responsable a todo el lote:
                                    </div>
                                    <select
                                        style={{ backgroundColor: '#0C2146', border: '1px solid #0C2146', borderRadius: '8px', padding: '8px', fontSize: '12px', color: '#fff', outline: 'none', cursor: 'pointer', minWidth: '200px' }}
                                        value=""
                                        onChange={e => {
                                            const val = e.target.value;
                                            if (!val) return;
                                            const foundUser = activeUsers.find(u => u.id === parseInt(val));
                                            if (foundUser && window.confirm(`¿Desea asignar a ${foundUser.full_name} como responsable para TODOS los ${previewData.length} expedientes en vista previa?`)) {
                                                setPreviewData(prev => prev.map(row => ({
                                                    ...row,
                                                    assigned_user_id: foundUser.id,
                                                    assigned_user_name: foundUser.full_name
                                                })));
                                            }
                                        }}
                                    >
                                        <option value="" style={{color: '#111'}}>— Seleccionar responsable —</option>
                                        {activeUsers.map(u => (
                                            <option key={u.id} value={u.id} style={{color: '#111'}}>
                                                {u.full_name} ({u.area || 'Sin área'})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>

                        {/* Datalist compartido para autocomplete de códigos TRD */}
                        <datalist id="preview-subseries-list">
                            {allSubseries.map(s => (
                                <option key={s.id} value={s.subseries_code || s.concatenated_code}>
                                    {s.subseries_name || s.series_name}
                                </option>
                            ))}
                        </datalist>

                        <div style={{ overflow: 'auto', flex: 1, padding: '0 15px' }}>
                            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '12px' }}>
                                <thead style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 10 }}>
                                    <tr style={{ borderBottom: '2px solid #e2e8f0', textAlign: 'left' }}>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold' }}>#</th>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold' }}>Estado</th>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold' }}>Cód. Expediente</th>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold' }}>Fecha Apertura</th>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold', minWidth: '180px' }}>Subserie / TRD 🗒️</th>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold' }}>Tipo Almac.</th>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold', minWidth: '200px' }}>Título</th>
                                        <th style={{ padding: '12px 8px', fontWeight: 'bold', minWidth: '150px' }}>Responsable</th>
                                        {Object.entries(previewLabels).map(([k, lbl]) => (
                                            <th key={k} style={{ padding: '12px 8px', fontWeight: 'bold', color: '#1976d2' }}>{lbl || k}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {previewData.map((exp, rowIdx) => {
                                        const warns = getRowWarnings(exp);
                                        const trdValid = isValidTRD(exp.subserie);
                                        const isError = !exp.subserie;
                                        const rowBg = isError ? '#fff7f7' : warns.length > 0 ? '#fffbeb' : (rowIdx % 2 === 0 ? '#ffffff' : '#F0F5FF');
                                        
                                        const cellInput = {
                                            width: '100%', background: 'transparent', border: 'none',
                                            outline: 'none', padding: '2px 4px', fontSize: '12px',
                                            borderBottom: '1px dashed #cbd5e1', color: '#111827',
                                            minWidth: '80px'
                                        };
                                        return (
                                            <tr key={rowIdx} style={{ backgroundColor: rowBg, borderBottom: '1px solid #e5e7eb' }}>
                                                {/* # */}
                                                <td style={{ padding: '8px', color: '#9ca3af', fontFamily: 'monospace' }}>{rowIdx + 1}</td>

                                                {/* Estado */}
                                                <td style={{ padding: '8px' }}>
                                                    {warns.length === 0 ? (
                                                        <span style={{ background: '#DBEAFE', color: '#003893', fontSize: '11px', padding: '2px 8px', borderRadius: '999px', fontWeight: 700 }}>✓ OK</span>
                                                    ) : (
                                                        <span title={warns.join(' | ')} style={{
                                                            background: isError ? '#fee2e2' : '#ffedd5',
                                                            color: isError ? '#dc2626' : '#c2410c',
                                                            fontSize: '10px', padding: '2px 8px', borderRadius: '999px', fontWeight: 700,
                                                            cursor: 'help', display: 'inline-block', maxWidth: '180px',
                                                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                                                        }}>
                                                            ⚠ {warns.join(' · ')}
                                                        </span>
                                                    )}
                                                </td>

                                                {/* Código expediente */}
                                                <td style={{ padding: '8px' }}>
                                                    <input
                                                        style={{...cellInput, fontFamily: 'monospace'}}
                                                        value={exp.expediente_code || ''}
                                                        onChange={e => updatePreviewRow(rowIdx, 'expediente_code', e.target.value)}
                                                        placeholder="—"
                                                        title="Editar código de expediente"
                                                    />
                                                </td>

                                                {/* Fecha */}
                                                <td style={{ padding: '8px' }}>
                                                    <input
                                                        type="date"
                                                        style={cellInput}
                                                        value={exp.opening_date || ''}
                                                        onChange={e => updatePreviewRow(rowIdx, 'opening_date', e.target.value)}
                                                        title="Editar fecha"
                                                    />
                                                </td>

                                                {/* Subserie TRD — con autocomplete y validación */}
                                                <td style={{ padding: '8px' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <input
                                                            list="preview-subseries-list"
                                                            style={{
                                                                ...cellInput,
                                                                fontFamily: 'monospace', fontWeight: 700,
                                                                borderBottomColor: trdValid ? '#1D4ED8' : (exp.subserie ? '#dc2626' : '#cbd5e1'),
                                                                borderBottomStyle: 'solid',
                                                                color: trdValid ? '#003893' : (exp.subserie ? '#dc2626' : '#6b7280'),
                                                                minWidth: '130px'
                                                            }}
                                                            value={exp.subserie || ''}
                                                            onChange={e => updatePreviewRow(rowIdx, 'subserie', e.target.value)}
                                                            placeholder="Ingrese código TRD..."
                                                            title={trdValid ? 'Código TRD válido ✓' : (exp.subserie ? 'Código TRD no reconocido – verifíquelo' : 'Ingrese el código TRD')}
                                                        />
                                                        {exp.subserie && (
                                                            <span style={{ fontSize: '14px', fontWeight: 900, color: trdValid ? '#1D4ED8' : '#dc2626', flexShrink: 0 }}>
                                                                {trdValid ? '✓' : '✗'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {exp.subserie && trdValid && (
                                                        <div style={{ fontSize: '9px', color: '#1D4ED8', marginTop: '1px', paddingLeft: '4px' }}>
                                                            {allSubseries.find(s => (s.subseries_code || s.concatenated_code) === exp.subserie.trim())?.subseries_name || ''}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Tipo almacenamiento */}
                                                <td style={{ padding: '8px' }}>
                                                    <select
                                                        style={{...cellInput, cursor: 'pointer'}}
                                                        value={exp.storage_type || ''}
                                                        onChange={e => updatePreviewRow(rowIdx, 'storage_type', e.target.value)}
                                                    >
                                                        <option value="">— Seleccionar —</option>
                                                        <option value="Fisico">Físico</option>
                                                        <option value="Digital">Digital</option>
                                                        <option value="Electronico">Electronico</option>
                                                        <option value="Hibrido">Híbrido</option>
                                                    </select>
                                                </td>

                                                {/* Título */}
                                                <td style={{ padding: '8px' }}>
                                                    <input
                                                        style={{...cellInput, fontWeight: 500}}
                                                        value={exp.title === 'Sin Título' ? '' : (exp.title || '')}
                                                        onChange={e => updatePreviewRow(rowIdx, 'title', e.target.value)}
                                                        placeholder="Sin título..."
                                                        title="Editar título"
                                                    />
                                                </td>

                                                {/* Responsable */}
                                                <td style={{ padding: '8px' }}>
                                                    <select
                                                        style={{...cellInput, cursor: 'pointer', minWidth: '150px'}}
                                                        value={exp.assigned_user_id || ''}
                                                        onChange={e => {
                                                            const val = e.target.value;
                                                            const foundUser = activeUsers.find(u => u.id === parseInt(val));
                                                            updatePreviewRow(rowIdx, 'assigned_user_id', foundUser ? foundUser.id : null);
                                                            updatePreviewRow(rowIdx, 'assigned_user_name', foundUser ? foundUser.full_name : '');
                                                        }}
                                                    >
                                                        <option value="">— Sin Responsable —</option>
                                                        {activeUsers.map(u => (
                                                            <option key={u.id} value={u.id}>{u.full_name} ({u.area || 'Sin área'})</option>
                                                        ))}
                                                    </select>
                                                </td>

                                                {/* Metadatos */}
                                                {Object.entries(previewLabels).map(([k], metaIdx) => {
                                                    const val = exp.metadata_values?.[`valor${metaIdx + 1}`] || '';
                                                    return (
                                                        <td key={k} style={{ padding: '8px', maxWidth: '130px' }}>
                                                            <input
                                                                style={cellInput}
                                                                value={val}
                                                                onChange={e => {
                                                                    const newMeta = { ...(exp.metadata_values || {}), [`valor${metaIdx + 1}`]: e.target.value };
                                                                    updatePreviewRow(rowIdx, 'metadata_values', newMeta);
                                                                }}
                                                                placeholder="—"
                                                                title={`Editar ${previewLabels[k] || k}`}
                                                            />
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {/* ── Footer ── */}
                        <div style={{ background: '#f8fafc', padding: '15px 20px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ fontSize: '13px', color: '#6b7280' }}>
                                {previewData.filter(e => !e.subserie).length > 0 && (
                                    <span style={{ color: '#dc2626', fontWeight: 600 }}>
                                        ⚠ {previewData.filter(e => !e.subserie).length} fila(s) sin código TRD — se cargarán pero no se podrán vincular a permisos.
                                    </span>
                                )}
                                {previewData.filter(e => !e.subserie).length === 0 && (
                                    <span style={{ color: '#003893', fontWeight: 500 }}>✓ Todos los registros tienen código TRD asignado.</span>
                                )}
                            </div>
                            <div style={{ display: 'flex', gap: '10px' }}>
                                <button
                                    onClick={() => { setShowPreviewModal(false); setPreviewData([]); setPreviewLabels({}); }}
                                    style={{ padding: '10px 20px', borderRadius: '8px', border: '1px solid #ccc', background: '#fff', color: '#333', cursor: 'pointer', fontWeight: 'bold' }}
                                >
                                    ✕ Cancelar
                                </button>
                                <button
                                    onClick={handleConfirmPreview}
                                    style={{ padding: '10px 25px', borderRadius: '8px', border: 'none', background: 'linear-gradient(135deg, #0C2146, #0C2146)', color: '#fff', cursor: 'pointer', fontWeight: 'bold', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}
                                >
                                    Confirmar y Cargar {previewData.length} Registros →
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* Modal de Monitoreo Ampliado (Sala de Control Institucional Azul) */}
            {isMonitorExpanded && (
                <div className="ca-modal-backdrop" onClick={() => setIsMonitorExpanded(false)}>
                    <div className="ca-modal-shell" onClick={(e) => e.stopPropagation()}>
                        <CargueAesLiveMonitor
                            mode="studio"
                            isModal
                            onCloseModal={() => setIsMonitorExpanded(false)}
                            {...liveMonitorSharedProps}
                        />
                    </div>
                </div>
            )}

            {/* Modal de Configuración de Alertas a Móvil y Equipo (Watchdog Anti-Bloqueo y Verificador OnBase) */}
            {alertModalOpen && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.65)', zIndex: 9998, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
                    <div style={{ backgroundColor: '#fff', borderRadius: '12px', maxWidth: '560px', width: '100%', overflow: 'hidden', boxShadow: '0 15px 35px rgba(0,0,0,0.25)' }}>
                        <div style={{ background: 'linear-gradient(135deg, #0C2146 0%, #003893 100%)', color: '#fff', padding: '14px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h3 style={{ margin: 0, fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                📱 Alertas a Móvil / PC y Watchdog Anti-Bloqueo OnBase
                            </h3>
                            <button onClick={() => setAlertModalOpen(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleSaveAlertSettings} style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12px' }}>
                            <div style={{ backgroundColor: '#e0f7fa', border: '1px solid #80deea', borderRadius: '8px', padding: '10px 12px', color: '#0C2146', lineHeight: 1.4 }}>
                                <strong>¿Cómo funciona?</strong> Cuando cualquiera de los Bots se quede pensando o bloqueado en OnBase o cuando un expediente complete su verificación al <strong>50% y 100%</strong>, el sistema intentará destrabarlo automáticamente y enviará una notificación instantánea a su celular y correo.
                            </div>
                            <div>
                                <label style={{ display: 'block', fontWeight: 'bold', color: '#333', marginBottom: '4px' }}>
                                    📲 Canal Push para Celular (App gratuita Ntfy.sh — Android / iPhone)
                                </label>
                                <input
                                    type="text"
                                    value={alertSettingsForm.onbase_alert_ntfy_topic || ''}
                                    onChange={e => setAlertSettingsForm(f => ({ ...f, onbase_alert_ntfy_topic: e.target.value }))}
                                    placeholder="sena-cimi-onbase-alertas"
                                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #ccc', fontWeight: 'bold', color: '#0C2146' }}
                                />
                                <div style={{ fontSize: '10px', color: '#666', marginTop: '3px' }}>
                                    Descargue la app <strong>ntfy</strong> en su celular y suscríbase al tema: <code>{alertSettingsForm.onbase_alert_ntfy_topic || 'sena-cimi-onbase-alertas'}</code> (o abra <code>https://ntfy.sh/{alertSettingsForm.onbase_alert_ntfy_topic || 'sena-cimi-onbase-alertas'}</code>).
                                </div>
                            </div>
                            <div>
                                <label style={{ display: 'block', fontWeight: 'bold', color: '#333', marginBottom: '4px' }}>
                                    📧 Correo(s) Electrónico(s) de Alerta (recibe captura de pantalla del bloqueo)
                                </label>
                                <input
                                    type="text"
                                    value={alertSettingsForm.onbase_alert_email || ''}
                                    onChange={e => setAlertSettingsForm(f => ({ ...f, onbase_alert_email: e.target.value }))}
                                    placeholder="ejemplo@sena.edu.co, soporte@sena.edu.co"
                                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #ccc' }}
                                />
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                                <div>
                                    <label style={{ display: 'block', fontWeight: 'bold', color: '#333', marginBottom: '4px' }}>
                                        🤖 Telegram Bot Token (Opcional)
                                    </label>
                                    <input
                                        type="text"
                                        value={alertSettingsForm.onbase_alert_telegram_token || ''}
                                        onChange={e => setAlertSettingsForm(f => ({ ...f, onbase_alert_telegram_token: e.target.value }))}
                                        placeholder="123456:ABC-DEF..."
                                        style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #ccc' }}
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', fontWeight: 'bold', color: '#333', marginBottom: '4px' }}>
                                        💬 Telegram Chat ID (Opcional)
                                    </label>
                                    <input
                                        type="text"
                                        value={alertSettingsForm.onbase_alert_telegram_chat_id || ''}
                                        onChange={e => setAlertSettingsForm(f => ({ ...f, onbase_alert_telegram_chat_id: e.target.value }))}
                                        placeholder="987654321"
                                        style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #ccc' }}
                                    />
                                </div>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '8px', pt: '10px', borderTop: '1px solid #eee' }}>
                                <button
                                    type="button"
                                    onClick={handleSendTestAlert}
                                    disabled={testingAlert}
                                    style={{ padding: '9px 14px', borderRadius: '6px', border: '1px solid #ef6c00', backgroundColor: '#fff3e0', color: '#e65100', fontWeight: 'bold', cursor: 'pointer' }}
                                >
                                    📲 {testingAlert ? 'Enviando Prueba...' : 'Enviar Alerta de Prueba al Móvil/PC'}
                                </button>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <button
                                        type="button"
                                        onClick={() => setAlertModalOpen(false)}
                                        style={{ padding: '9px 14px', borderRadius: '6px', border: '1px solid #ccc', backgroundColor: '#f5f5f5', color: '#555', fontWeight: 'bold', cursor: 'pointer' }}
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingAlertSettings}
                                        style={{ padding: '9px 16px', borderRadius: '6px', border: 'none', backgroundColor: '#003893', color: '#fff', fontWeight: 'bold', cursor: 'pointer' }}
                                    >
                                        💾 {savingAlertSettings ? 'Guardando...' : 'Guardar Configuración'}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {credsModalOpen && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.65)', zIndex: 10050,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                }}>
                    <div style={{
                        backgroundColor: '#fff', borderRadius: '14px', width: '480px', maxWidth: '95vw',
                        boxShadow: '0 20px 50px rgba(0,0,0,0.35)', overflow: 'hidden', border: '2px solid #003893'
                    }}>
                        <div style={{ padding: '14px 18px', backgroundColor: '#003893', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontWeight: 'bold', fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <Key size={18} /> Credenciales OnBase · Mi Robot (681040)
                            </span>
                            <button type="button" onClick={() => setCredsModalOpen(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                                <X size={18} />
                            </button>
                        </div>
                        <form onSubmit={handleSaveMyCredentials} style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div style={{ fontSize: '12.5px', color: '#334155', backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', padding: '10px 12px', borderRadius: '8px', lineHeight: '1.5' }}>
                                Estas credenciales son <strong>exclusivas de tu robot independiente (Bot 5)</strong> y del Bot Auditor cuando revisa tus expedientes de <strong>{myCreds.depName}</strong>. No afectan las cuentas de otras dependencias.
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#1e293b', marginBottom: '5px' }}>
                                    Usuario OnBase
                                </label>
                                <input
                                    type="text"
                                    value={credsForm.onbase_user}
                                    onChange={e => setCredsForm(f => ({ ...f, onbase_user: e.target.value }))}
                                    placeholder="Ej. NSACUNAM"
                                    required
                                    style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1.5px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#1e293b', marginBottom: '5px' }}>
                                    Contraseña OnBase {myCreds.hasPassword ? '(dejar vacía para conservar la actual)' : ''}
                                </label>
                                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                                    <input
                                        type={showCredsPass ? 'text' : 'password'}
                                        value={credsForm.onbase_pass}
                                        onChange={e => setCredsForm(f => ({ ...f, onbase_pass: e.target.value }))}
                                        placeholder={myCreds.hasPassword ? '•••••••• (guardada)' : 'Ingrese su contraseña de OnBase'}
                                        required={!myCreds.hasPassword}
                                        style={{ width: '100%', padding: '9px 38px 9px 12px', borderRadius: '8px', border: '1.5px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowCredsPass(p => !p)}
                                        style={{ position: 'absolute', right: '8px', background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                                    >
                                        {showCredsPass ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                            </div>
                            {credsError && (
                                <div style={{ padding: '8px 10px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', color: '#b91c1c', fontSize: '12px', fontWeight: '600' }}>
                                    {credsError}
                                </div>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                                <button
                                    type="button"
                                    onClick={() => setCredsModalOpen(false)}
                                    style={{ padding: '9px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', color: '#475569', fontWeight: 'bold', cursor: 'pointer', fontSize: '12px' }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingCreds}
                                    style={{ padding: '9px 16px', borderRadius: '8px', border: 'none', backgroundColor: '#003893', color: '#fff', fontWeight: 'bold', cursor: 'pointer', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}
                                >
                                    <Save size={15} /> {savingCreds ? 'Guardando...' : 'Guardar Credenciales'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <style>{`
                .spin { animation: spin 1s linear infinite; }
                @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
                .blink { animation: blink 1s step-end infinite; }
                @keyframes blink { 50% { opacity: 0; } }
                .btn-config:hover { background-color: #bbdefb !important; }
            `}</style>
        </div>
    );
}

export default CargueAes;
