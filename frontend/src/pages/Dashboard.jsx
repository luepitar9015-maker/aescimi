import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
    LayoutDashboard, CheckCircle, Clock, FileText,
    Network, FolderKanban, Folder, Globe, Play,
    Upload, FileSpreadsheet, Database, Cloud,
    Settings, Shield, User, ChevronRight, ArrowRight,
    Lock, Zap, FolderOpen, FolderX, Files, Server,
    BarChart2, FileDown, Search, X, Users, ChevronDown, ChevronUp
} from 'lucide-react';
import InventoryPdfModal from '../components/InventoryPdfModal';

// ── Catálogo unificado de módulos (identidad azul institucional) ───────────────
const MODULOS = [
    { id: 'documents',                label: 'Gestión Documental',      desc: 'Subir y organizar documentos en carpetas',           ruta: '/documents',                 icon: Folder,          priority: 1 },
    { id: 'cargue-aes',               label: 'Cargue AES (OnBase)',     desc: 'Automatizar cargue y verificación en AES',           ruta: '/cargue-aes',                icon: Play,            priority: 2 },
    { id: 'seguimiento',              label: 'Estadísticas y Control',  desc: 'Control de cargue, TRD y exportador Excel',          ruta: '/seguimiento',               icon: BarChart2,       priority: 3 },
    { id: 'deserciones',              label: 'Deserciones',             desc: 'Gestión masiva de citaciones y notificaciones',      ruta: '/deserciones',               icon: Users,           priority: 4 },
    { id: 'trd_query',                label: 'Consulta TRD',            desc: 'Consultar la Tabla de Retención Documental',         ruta: '/trd-query',                 icon: Database,        priority: 5 },
    { id: 'formatos',                 label: 'Inventario FUID',         desc: 'Inventario GD-F-004 y Hoja de Control',              ruta: '/formatos',                  icon: FileSpreadsheet, priority: 6 },
    { id: 'expedientes',              label: 'Crear Expedientes',       desc: 'Apertura y administración de expedientes',           ruta: '/expedientes',               icon: FolderKanban,    priority: 7 },
    { id: 'users',                    label: 'Usuarios',                desc: 'Administrar cuentas y supervisores',                 ruta: '/users',                     icon: User,            priority: 8 },
    { id: 'query',                    label: 'Consulta de Documentos',  desc: 'Buscar en toda la base documental',                  ruta: '/query',                     icon: Globe,           priority: 9 },
    { id: 'trd',                      label: 'Estructura y TRD',        desc: 'Series, subseries y tipologías documentales',        ruta: '/creation',                  icon: Network,         priority: 10 },
    { id: 'comunicaciones-producidas',label: 'Com. Producidas',         desc: 'Gestión de comunicaciones oficiales',                ruta: '/comunicaciones-producidas', icon: Upload,          priority: 11 },
    { id: 'superuser',                label: 'Monitoreo Servidor',      desc: 'CPU, RAM y procesos del servidor en vivo',           ruta: '/superuser',                 icon: Server,          priority: 12 },
    { id: 'onedrive',                 label: 'Config. OneDrive',        desc: 'Integración con carpetas de OneDrive',               ruta: '/config-onedrive',           icon: Cloud,           priority: 13 },
    { id: 'config-aes',               label: 'Config. AES / OnBase',    desc: 'Parámetros de conexión al sistema AES',              ruta: '/config-aes',                icon: Settings,        priority: 14 },
    { id: 'automation',               label: 'Automatización',          desc: 'Flujos automáticos de procesamiento',                ruta: '/automation',                icon: Zap,             priority: 15 },
    { id: 'permissions',              label: 'Permisos',                desc: 'Gestionar roles y accesos del sistema',              ruta: '/permissions',               icon: Shield,          priority: 16 },
    { id: 'dashboard',                label: 'Dashboard',               desc: 'Panel principal del sistema',                        ruta: '/dashboard',                 icon: LayoutDashboard, priority: 17 },
];

const ROLE_LABEL = {
    superadmin: 'Superadmin',
    admin: 'Administrador',
    user: 'Usuario',
    instructor_fuid: 'Instructor · Solo FUID',
};

const fmtNum = (val) => (Number(val) || 0).toLocaleString('es-CO');
const fmtPct = (num, den) => {
    const d = Number(den) || 0;
    if (d <= 0) return 0;
    return Math.min(100, Math.max(0, Number((((Number(num) || 0) / d) * 100).toFixed(1))));
};

// ── Tarjeta KPI Ejecutiva Limpia ───────────────────────────────────────────────
function StatCard({ icon: Icon, value, label, sublabel, accent = '#0C2146', valueColor, loading, onClick }) {
    const resolvedValueColor = valueColor || (accent === '#003893' || accent === '#1D4ED8' ? '#003893' : '#0C2146');
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={!onClick}
            title={onClick ? `Ver detalle: ${label}` : undefined}
            style={{ borderTop: `3px solid ${accent}` }}
            className={`group bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 text-left w-full shadow-[0_1px_4px_rgba(15,23,42,0.04)] transition-all duration-150 flex flex-col gap-1.5 min-w-0 ${
                onClick ? 'hover:border-[#93C5FD] hover:shadow-md hover:-translate-y-0.5 cursor-pointer' : 'cursor-default'
            }`}
        >
            <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11.5px] font-semibold text-slate-500 truncate">{label}</span>
                {Icon && (
                    <Icon size={15} style={{ color: accent }} className="flex-shrink-0 opacity-80" />
                )}
            </div>
            <div className="flex items-baseline justify-between gap-2">
                <span
                    className="text-xl sm:text-2xl font-black leading-tight tabular-nums tracking-tight"
                    style={{ color: resolvedValueColor }}
                >
                    {loading ? '—' : fmtNum(value)}
                </span>
                {onClick && (
                    <ArrowRight
                        size={13}
                        className="text-slate-300 group-hover:text-[#003893] group-hover:translate-x-0.5 transition-all flex-shrink-0"
                    />
                )}
            </div>
            {sublabel && (
                <span className="text-[10.5px] font-medium text-slate-400 truncate">{sublabel}</span>
            )}
        </button>
    );
}

// ── Barra de progreso limpia ───────────────────────────────────────────────────
function ProgressTrack({ value, color = '#003893', height = 9, bg = '#E2E8F0' }) {
    const pct = Math.min(100, Math.max(0, Number(value) || 0));
    return (
        <div className="w-full rounded-full overflow-hidden" style={{ background: bg, height }}>
            <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${pct}%`, background: color }}
            />
        </div>
    );
}

// ── Componente principal ───────────────────────────────────────────────────────
export default function Dashboard() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [globalStats, setGlobalStats] = useState(null);
    const [assignedStats, setAssignedStats] = useState(null);
    const [trdAuthorizedStats, setTrdAuthorizedStats] = useState(null);
    const [hasTrdSeries, setHasTrdSeries] = useState(false);
    const [userMeta, setUserMeta] = useState(null);
    const [fichaBreakdown, setFichaBreakdown] = useState([]);
    const [supervisedTeam, setSupervisedTeam] = useState(null);
    const [pdfTargetUserId, setPdfTargetUserId] = useState(null);
    const [viewMode, setViewMode] = useState('global'); // 'global' | 'trd_series' | 'assigned'
    const [permissions, setPerms] = useState([]);
    const [loadingStats, setLoadingStats] = useState(true);
    const [loadingPerms, setLoadingPerms] = useState(true);
    const [showInventoryPdfModal, setShowInventoryPdfModal] = useState(false);
    const [searchTeam, setSearchTeam] = useState('');
    const [searchFicha, setSearchFicha] = useState('');
    const [showAllModules, setShowAllModules] = useState(false);

    useEffect(() => {
        const stored = JSON.parse(localStorage.getItem('user') || '{}');
        setUser(stored);
        const uidKey = stored.id || 'anon';
        try {
            const cachedS = JSON.parse(sessionStorage.getItem(`dash_stats_v2_${uidKey}`) || 'null');
            if (cachedS) {
                if (cachedS.user_meta) setUserMeta(cachedS.user_meta);
                if (Array.isArray(cachedS.ficha_breakdown)) setFichaBreakdown(cachedS.ficha_breakdown);
                if (cachedS.supervised_team) setSupervisedTeam(cachedS.supervised_team);
                setHasTrdSeries(Boolean(cachedS.has_trd_series));
                if (cachedS.scope === 'global') {
                    setGlobalStats(cachedS.data);
                    setAssignedStats(cachedS.assigned);
                    setViewMode('global');
                } else {
                    setAssignedStats(cachedS.assigned || cachedS.data);
                    setTrdAuthorizedStats(cachedS.trd_authorized || cachedS.data);
                    setViewMode(cachedS.scope === 'trd_series' ? 'trd_series' : 'assigned');
                }
                setLoadingStats(false);
            }
            const cachedP = JSON.parse(sessionStorage.getItem(`dash_perms_v2_${uidKey}`) || 'null');
            if (Array.isArray(cachedP)) {
                setPerms(cachedP);
                setLoadingPerms(false);
            }
        } catch (_) {}
        fetchStats(uidKey);
        if (stored.role === 'admin' || stored.role === 'superadmin') {
            setLoadingPerms(false);
        } else if (stored.role) {
            fetchPerms(stored.role, uidKey);
        }
    }, []);

    const fetchStats = async (uidKey = 'anon') => {
        try {
            const res = await axios.get('/api/documents/stats/dashboard');
            const data = res.data;
            try { sessionStorage.setItem(`dash_stats_v2_${uidKey}`, JSON.stringify(data)); } catch (_) {}
            if (data.user_meta) setUserMeta(data.user_meta);
            if (Array.isArray(data.ficha_breakdown)) setFichaBreakdown(data.ficha_breakdown);
            if (data.supervised_team) setSupervisedTeam(data.supervised_team);
            setHasTrdSeries(Boolean(data.has_trd_series));
            if (data.scope === 'global') {
                setGlobalStats(data.data);
                setAssignedStats(data.assigned);
                setViewMode('global');
            } else {
                setAssignedStats(data.assigned || data.data);
                setTrdAuthorizedStats(data.trd_authorized || data.data);
                setViewMode(data.scope === 'trd_series' ? 'trd_series' : 'assigned');
            }
        } catch {
            setGlobalStats(prev => prev || {});
            setAssignedStats(prev => prev || {});
        } finally {
            setLoadingStats(false);
        }
    };

    const fetchPerms = async (role, uidKey = 'anon') => {
        try {
            const res = await axios.get(`/api/permissions/${role}`);
            const rows = res.data.data || [];
            setPerms(rows);
            try { sessionStorage.setItem(`dash_perms_v2_${uidKey}`, JSON.stringify(rows)); } catch (_) {}
        } catch {
            setPerms(prev => prev || []);
        } finally {
            setLoadingPerms(false);
        }
    };

    const canView = (moduleId) => {
        if (!user) return false;
        if (user.role === 'admin' || user.role === 'superadmin') return true;
        if (user.role === 'instructor_fuid') return ['dashboard', 'formatos'].includes(moduleId);
        const p = permissions.find(item => item.module_id === moduleId);
        return p ? p.can_view === 1 || p.can_view === true : false;
    };

    const isFuidOnlyUser = user?.role === 'instructor_fuid';
    const isSuperOrAdmin = user?.role === 'admin' || user?.role === 'superadmin';
    const isSupervisor = Number(userMeta?.is_supervisor) === 1;

    const modulosAccesibles = useMemo(
        () => MODULOS.filter(m => m.id !== 'dashboard' && canView(m.id)).sort((a, b) => a.priority - b.priority),
        [user, permissions]
    );

    const displayName = user?.name || user?.username || user?.document_no || 'Usuario';
    const roleText = ROLE_LABEL[user?.role] || user?.role || 'Usuario';
    const fechaCorte = useMemo(
        () => new Date().toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }),
        []
    );

    const activeStats = viewMode === 'global'
        ? globalStats
        : (viewMode === 'trd_series' ? (trdAuthorizedStats || assignedStats) : assignedStats);

    const totalExp = Number(activeStats?.total_expedientes) || 0;
    const expConDocs = Number(activeStats?.expedientes_con_docs) || 0;
    const expSinDocs = Number(activeStats?.expedientes_sin_docs) || 0;
    const totalDocs = Number(activeStats?.total_docs) || 0;
    const docsAes = Number(activeStats?.docs_cargados_total) || 0;
    const docsPend = Number(activeStats?.docs_pendientes) || 0;
    const docsHoy = Number(activeStats?.docs_cargados_hoy) || 0;

    const pctCobertura = fmtPct(expConDocs, totalExp);
    const pctAes = fmtPct(docsAes, totalDocs);

    const sublabelExp = viewMode === 'global'
        ? 'Total sistema'
        : (viewMode === 'trd_series' ? 'Series TRD habilitadas' : 'Asignados a mí');
    const sublabelDocs = viewMode === 'global'
        ? 'En el sistema'
        : (viewMode === 'trd_series' ? 'En mis series TRD' : 'Asignados a mí');
    const navScope = viewMode === 'assigned' ? 'assigned' : 'global';

    const filteredContractors = useMemo(() => {
        const list = supervisedTeam?.contractors || [];
        const q = searchTeam.trim().toLowerCase();
        if (!q) return list;
        return list.filter(c =>
            `${c.full_name || ''} ${c.document_no || ''}`.toLowerCase().includes(q)
        );
    }, [supervisedTeam, searchTeam]);

    const filteredFichas = useMemo(() => {
        const list = fichaBreakdown || [];
        const q = searchFicha.trim().toLowerCase();
        if (!q) return list;
        return list.filter(f =>
            `${f.grupo_codigo || ''} ${f.grupo_nombre || ''}`.toLowerCase().includes(q)
        );
    }, [fichaBreakdown, searchFicha]);

    const hasTeamPanel = Boolean(supervisedTeam && Array.isArray(supervisedTeam.contractors) && supervisedTeam.contractors.length > 0);
    const hasFichaPanel = Boolean(fichaBreakdown && fichaBreakdown.length > 0);
    const hasLowerTable = hasTeamPanel || hasFichaPanel;

    const maxQuickVisible = hasLowerTable ? 6 : 8;
    const visibleModules = showAllModules ? modulosAccesibles : modulosAccesibles.slice(0, maxQuickVisible);

    const getStatusBadge = (pct) => {
        if (pct >= 100) return { label: 'Completo', cls: 'bg-[#DBEAFE] text-[#0C2146] border-[#93C5FD]' };
        if (pct >= 40) return { label: 'En curso', cls: 'bg-[#EFF6FF] text-[#003893] border-[#BFDBFE]' };
        return { label: 'Pendiente', cls: 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]' };
    };

    const getBarColor = (pct) => (pct >= 40 ? '#003893' : pct > 0 ? '#F59E0B' : '#CE1126');

    return (
        <div className="w-full min-w-0 space-y-5">

            {/* ── ENCABEZADO EJECUTIVO (.module-hero) ─────────────────────────── */}
            <div className="module-hero relative overflow-hidden">
                <div className="module-hero-inner relative z-10">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white m-0 leading-tight">
                                Panel de Control Ejecutivo
                            </h1>
                            <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-white/15 text-white border border-white/25">
                                {roleText}
                            </span>
                            {isSupervisor && (
                                <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-[#38BDF8] text-[#0C2146]">
                                    Supervisor
                                </span>
                            )}
                        </div>
                        <p className="text-slate-200 text-xs sm:text-[13px] m-0 leading-snug">
                            Bienvenido, <strong className="text-white">{displayName}</strong> · Resumen de gestión documental y cargue AES (OnBase) · Corte: {fechaCorte}
                        </p>
                        {userMeta?.supervisor_name && (
                            <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 bg-white/10 border border-white/20 rounded-lg px-2.5 py-1 text-[11px] text-white">
                                <span className="font-semibold text-[#7DD3FC]">Supervisor:</span>
                                <span className="font-bold">{userMeta.supervisor_name}</span>
                                {userMeta.contract_number && (
                                    <span className="bg-white/15 px-1.5 py-0.5 rounded font-semibold">{userMeta.contract_number}</span>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {(isSuperOrAdmin || isSupervisor || canView('seguimiento')) && (
                            <button
                                type="button"
                                onClick={() => navigate('/seguimiento')}
                                className="bg-white text-[#0C2146] hover:bg-[#EFF6FF] text-xs font-bold px-4 py-2 rounded-lg transition-all inline-flex items-center gap-1.5 shadow cursor-pointer"
                            >
                                <span>Ver Estadísticas Completas</span>
                                <ArrowRight size={14} className="text-[#003893]" />
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setPdfTargetUserId(null);
                                setShowInventoryPdfModal(true);
                            }}
                            className="bg-white/12 hover:bg-white/20 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition-all inline-flex items-center gap-1.5 border border-white/25 cursor-pointer"
                        >
                            <FileDown size={14} />
                            <span>{(isSuperOrAdmin || isSupervisor) ? 'Inventario FUID (PDF)' : 'Mi FUID (PDF)'}</span>
                        </button>
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            {/* ── SELECTOR DE ALCANCE (Admin o Series TRD) ─────────────────────── */}
            {(isSuperOrAdmin || hasTrdSeries) && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-slate-500">
                        Vista activa:{' '}
                        <strong className="text-[#0C2146]">
                            {viewMode === 'global'
                                ? 'Sistema completo'
                                : (viewMode === 'trd_series' ? 'Mis series TRD y asignados' : 'Solo expedientes asignados a mí')}
                        </strong>
                    </div>
                    <div className="inline-flex bg-slate-200/70 p-1 rounded-xl border border-slate-200 text-xs select-none">
                        {isSuperOrAdmin ? (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('global')}
                                    className={`px-3.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                                        viewMode === 'global'
                                            ? 'bg-[#003893] text-white shadow-sm'
                                            : 'text-slate-600 hover:text-[#0C2146]'
                                    }`}
                                >
                                    Sistema completo
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('assigned')}
                                    className={`px-3.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                                        viewMode === 'assigned'
                                            ? 'bg-[#003893] text-white shadow-sm'
                                            : 'text-slate-600 hover:text-[#0C2146]'
                                    }`}
                                >
                                    Asignados a mí
                                </button>
                            </>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('trd_series')}
                                    className={`px-3.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                                        viewMode === 'trd_series'
                                            ? 'bg-[#003893] text-white shadow-sm'
                                            : 'text-slate-600 hover:text-[#0C2146]'
                                    }`}
                                >
                                    Mis Series TRD
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('assigned')}
                                    className={`px-3.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                                        viewMode === 'assigned'
                                            ? 'bg-[#003893] text-white shadow-sm'
                                            : 'text-slate-600 hover:text-[#0C2146]'
                                    }`}
                                >
                                    Solo Asignados
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* ── FRANJA GERENCIAL DE PROGRESO (2 TARJETAS 50% / 50%) ─────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Tarjeta 1: Cobertura de Expedientes */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_4px_rgba(15,23,42,0.04)] p-5 flex flex-col gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <h2 className="text-sm font-bold text-[#0C2146] m-0">Cobertura de Expedientes</h2>
                            <div className="text-3xl font-black text-[#0C2146] leading-tight mt-1 tabular-nums tracking-tight">
                                {loadingStats ? '—' : `${pctCobertura.toFixed(1).replace('.', ',')}%`}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={isFuidOnlyUser ? undefined : () => navigate(`/documents?filter=sin_documentos&scope=${navScope}`)}
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap tabular-nums ${
                                expSinDocs > 0
                                    ? 'bg-[#FEE2E2] text-[#B91C1C] border-[#FCA5A5] hover:bg-[#FECACA]'
                                    : 'bg-[#EFF6FF] text-[#003893] border-[#BFDBFE]'
                            } ${isFuidOnlyUser ? 'cursor-default' : 'cursor-pointer'}`}
                        >
                            {loadingStats ? '—' : `${fmtNum(expSinDocs)} vacíos`}
                        </button>
                    </div>
                    <ProgressTrack value={pctCobertura} color="#003893" height={10} bg="#E2E8F0" />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                        <span>
                            <strong className="text-slate-700">{loadingStats ? '—' : fmtNum(expConDocs)}</strong> con documentos ·{' '}
                            <strong className="text-slate-700">{loadingStats ? '—' : fmtNum(expSinDocs)}</strong> vacíos
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                            Total: {loadingStats ? '—' : fmtNum(totalExp)} exp.
                        </span>
                    </div>
                </div>

                {/* Tarjeta 2: Avance de Cargue AES (OnBase) */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_4px_rgba(15,23,42,0.04)] p-5 flex flex-col gap-3 min-w-0">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <h2 className="text-sm font-bold text-[#0C2146] m-0">Avance de Cargue AES (OnBase)</h2>
                            <div className="text-3xl font-black text-[#003893] leading-tight mt-1 tabular-nums tracking-tight">
                                {loadingStats ? '—' : `${pctAes.toFixed(1).replace('.', ',')}%`}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={isFuidOnlyUser ? undefined : () => navigate(`/documents?tab=guardados&filter=hoy&scope=${navScope}`)}
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#EFF6FF] text-[#003893] border border-[#BFDBFE] whitespace-nowrap tabular-nums ${
                                isFuidOnlyUser ? 'cursor-default' : 'hover:bg-[#DBEAFE] cursor-pointer'
                            }`}
                        >
                            {loadingStats ? '—' : `+${fmtNum(docsHoy)} cargados hoy`}
                        </button>
                    </div>
                    <ProgressTrack value={pctAes} color="#003893" height={10} bg="#E2E8F0" />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                        <span>
                            <strong className="text-slate-700">{loadingStats ? '—' : fmtNum(docsAes)}</strong> confirmados en AES ·{' '}
                            <strong className="text-[#B45309]">{loadingStats ? '—' : fmtNum(docsPend)}</strong> pendientes
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                            Total: {loadingStats ? '—' : fmtNum(totalDocs)} PDFs
                        </span>
                    </div>
                </div>
            </div>

            {/* ── KPIs REORGANIZADOS EN 2 BLOQUES CLAROS (3 + 4) ───────────────── */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                {/* Bloque 1: Expedientes */}
                <div className="xl:col-span-5 space-y-2.5 min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-0.5">
                        Expedientes
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <StatCard
                            icon={FolderOpen}
                            value={totalExp}
                            label="Aperturados"
                            sublabel={sublabelExp}
                            accent="#0C2146"
                            loading={loadingStats}
                            onClick={isFuidOnlyUser ? () => setShowInventoryPdfModal(true) : () => navigate(`/documents?filter=todos&scope=${navScope}`)}
                        />
                        <StatCard
                            icon={FileText}
                            value={expConDocs}
                            label="Con Documentos"
                            sublabel="Con PDFs cargados"
                            accent="#003893"
                            loading={loadingStats}
                            onClick={isFuidOnlyUser ? () => setShowInventoryPdfModal(true) : () => navigate(`/documents?filter=con_documentos&scope=${navScope}`)}
                        />
                        <StatCard
                            icon={FolderX}
                            value={expSinDocs}
                            label="Sin Documentos"
                            sublabel="Vacíos pendientes"
                            accent="#CE1126"
                            valueColor={expSinDocs > 0 ? '#B91C1C' : '#0C2146'}
                            loading={loadingStats}
                            onClick={isFuidOnlyUser ? undefined : () => navigate(`/documents?filter=sin_documentos&scope=${navScope}`)}
                        />
                    </div>
                </div>

                {/* Bloque 2: Documentos y AES */}
                <div className="xl:col-span-7 space-y-2.5 min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-0.5">
                        Documentos y AES
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <StatCard
                            icon={Files}
                            value={totalDocs}
                            label="Total PDFs"
                            sublabel={sublabelDocs}
                            accent="#0C2146"
                            loading={loadingStats}
                            onClick={isFuidOnlyUser ? () => setShowInventoryPdfModal(true) : () => navigate(`/documents?tab=guardados&scope=${navScope}`)}
                        />
                        <StatCard
                            icon={CheckCircle}
                            value={docsAes}
                            label="Confirmados AES"
                            sublabel="Histórico OnBase"
                            accent="#003893"
                            loading={loadingStats}
                            onClick={isFuidOnlyUser ? () => setShowInventoryPdfModal(true) : () => canView('cargue-aes') ? navigate('/cargue-aes?status=Cargado') : navigate(`/documents?tab=guardados&status=Cargado&scope=${navScope}`)}
                        />
                        <StatCard
                            icon={Zap}
                            value={docsHoy}
                            label="Cargados Hoy"
                            sublabel="Procesados hoy"
                            accent="#1D4ED8"
                            loading={loadingStats}
                            onClick={isFuidOnlyUser ? undefined : () => navigate(`/documents?tab=guardados&filter=hoy&scope=${navScope}`)}
                        />
                        <StatCard
                            icon={Clock}
                            value={docsPend}
                            label="Pendientes AES"
                            sublabel="Por subir a OnBase"
                            accent="#F59E0B"
                            valueColor={docsPend > 0 ? '#B45309' : '#0C2146'}
                            loading={loadingStats}
                            onClick={isFuidOnlyUser ? undefined : () => canView('cargue-aes') ? navigate('/cargue-aes?status=Pendiente') : navigate(`/documents?tab=guardados&status=Pendiente&scope=${navScope}`)}
                        />
                    </div>
                </div>
            </div>

            {/* ── SECCIÓN INFERIOR: SUPERVISIÓN / FICHAS + ACCESOS RÁPIDOS ─────── */}
            <div className={`grid grid-cols-1 gap-4 ${hasLowerTable ? 'xl:grid-cols-12' : ''}`}>

                {/* Columna izquierda: Tablas de Supervisión y/o Fichas */}
                {hasLowerTable && (
                    <div className="xl:col-span-8 space-y-4 min-w-0">

                        {/* Tabla 1: Equipo de Supervisión */}
                        {hasTeamPanel && (
                            <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_4px_rgba(15,23,42,0.04)] p-5 space-y-4 min-w-0">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="min-w-0">
                                        <h2 className="text-[15px] font-bold text-[#0C2146] m-0">
                                            Avance por Equipo de Supervisión
                                        </h2>
                                        <p className="text-xs text-slate-500 mt-0.5 mb-0">
                                            {fmtNum(supervisedTeam.summary.total_contratistas)} contratistas ·{' '}
                                            {fmtNum(supervisedTeam.summary.total_expedientes)} exp. ·{' '}
                                            <strong className="text-[#003893]">{supervisedTeam.summary.porcentaje}% cumplimiento</strong>
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 w-full sm:w-60">
                                        <Search size={14} className="text-slate-400 flex-shrink-0" />
                                        <input
                                            type="text"
                                            value={searchTeam}
                                            onChange={e => setSearchTeam(e.target.value)}
                                            placeholder="Buscar contratista..."
                                            className="bg-transparent border-0 outline-none text-xs text-slate-700 w-full"
                                        />
                                        {searchTeam && (
                                            <button type="button" onClick={() => setSearchTeam('')} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                                <X size={13} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="table-scroll-frame">
                                    <table className="w-full text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                                <th className="py-2.5 px-3 text-left font-bold">Contratista</th>
                                                <th className="py-2.5 px-3 text-right font-bold">Expedientes</th>
                                                <th className="py-2.5 px-3 text-right font-bold">Documentos</th>
                                                <th className="py-2.5 px-3 text-left font-bold">Avance</th>
                                                <th className="py-2.5 px-3 text-center font-bold">Estado</th>
                                                <th className="py-2.5 px-3 text-center font-bold">FUID</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredContractors.map((c) => {
                                                const pct = Number(c.porcentaje) || 0;
                                                const badge = getStatusBadge(pct);
                                                return (
                                                    <tr key={c.user_id} className="border-b border-slate-100 hover:bg-[#EFF6FF]/50 transition-colors">
                                                        <td className="py-2.5 px-3">
                                                            <div className="font-bold text-slate-800">{c.full_name}</div>
                                                            <div className="text-[10.5px] text-slate-400">CC {c.document_no || '—'}</div>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-semibold text-slate-700 tabular-nums">
                                                            {fmtNum(c.total_expedientes)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-semibold text-slate-700 tabular-nums">
                                                            {fmtNum(c.total_docs)}
                                                        </td>
                                                        <td className="py-2.5 px-3 min-w-[130px]">
                                                            <div className="flex items-center gap-2">
                                                                <div className="flex-1">
                                                                    <ProgressTrack value={pct} color={getBarColor(pct)} height={7} />
                                                                </div>
                                                                <span className="font-bold text-slate-700 tabular-nums w-9 text-right">{pct}%</span>
                                                            </div>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center">
                                                            <span className={`inline-block text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border ${badge.cls}`}>
                                                                {badge.label}
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setPdfTargetUserId(c.user_id);
                                                                    setShowInventoryPdfModal(true);
                                                                }}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0C2146] text-white font-semibold hover:bg-[#003893] transition-colors cursor-pointer"
                                                            >
                                                                <FileDown size={12} /> PDF
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            {filteredContractors.length === 0 && (
                                                <tr>
                                                    <td colSpan={6} className="py-8 text-center text-slate-400">
                                                        Sin resultados para "{searchTeam}".
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {/* Tabla 2: Mis Fichas / Series Encargadas */}
                        {hasFichaPanel && (
                            <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_4px_rgba(15,23,42,0.04)] p-5 space-y-4 min-w-0">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="min-w-0">
                                        <h2 className="text-[15px] font-bold text-[#0C2146] m-0">
                                            Avance por Ficha / Serie Encargada
                                        </h2>
                                        <p className="text-xs text-slate-500 mt-0.5 mb-0">
                                            Haga clic en una fila para abrir sus expedientes o previsualizar su FUID.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 w-full sm:w-56">
                                        <Search size={14} className="text-slate-400 flex-shrink-0" />
                                        <input
                                            type="text"
                                            value={searchFicha}
                                            onChange={e => setSearchFicha(e.target.value)}
                                            placeholder="Buscar ficha o serie..."
                                            className="bg-transparent border-0 outline-none text-xs text-slate-700 w-full"
                                        />
                                        {searchFicha && (
                                            <button type="button" onClick={() => setSearchFicha('')} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                                <X size={13} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="table-scroll-frame">
                                    <table className="w-full text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                                <th className="py-2.5 px-3 text-left font-bold">Ficha / Serie</th>
                                                <th className="py-2.5 px-3 text-left font-bold">Programa / Subserie TRD</th>
                                                <th className="py-2.5 px-3 text-right font-bold">Expedientes</th>
                                                <th className="py-2.5 px-3 text-right font-bold">Vacíos</th>
                                                <th className="py-2.5 px-3 text-right font-bold">PDFs</th>
                                                <th className="py-2.5 px-3 text-left font-bold">Cumplimiento</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredFichas.map((f, idx) => {
                                                const pct = Number(f.porcentaje) || 0;
                                                return (
                                                    <tr
                                                        key={`${f.grupo_codigo}_${idx}`}
                                                        onClick={() => isFuidOnlyUser ? setShowInventoryPdfModal(true) : navigate(`/documents?search=${encodeURIComponent(f.grupo_codigo)}`)}
                                                        className="border-b border-slate-100 hover:bg-[#EFF6FF]/60 cursor-pointer transition-colors"
                                                    >
                                                        <td className="py-2.5 px-3 font-bold text-[#0C2146] font-mono whitespace-nowrap">{f.grupo_codigo}</td>
                                                        <td className="py-2.5 px-3 text-slate-600">{f.grupo_nombre}</td>
                                                        <td className="py-2.5 px-3 text-right font-semibold text-slate-700 tabular-nums">{fmtNum(f.total_expedientes)}</td>
                                                        <td className={`py-2.5 px-3 text-right font-bold tabular-nums ${Number(f.expedientes_sin_docs) > 0 ? 'text-[#B45309]' : 'text-slate-400'}`}>
                                                            {fmtNum(f.expedientes_sin_docs)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-semibold text-slate-700 tabular-nums">{fmtNum(f.total_docs)}</td>
                                                        <td className="py-2.5 px-3 min-w-[130px]">
                                                            <div className="flex items-center gap-2">
                                                                <div className="flex-1">
                                                                    <ProgressTrack value={pct} color={getBarColor(pct)} height={7} />
                                                                </div>
                                                                <span className="font-bold text-slate-700 tabular-nums w-9 text-right">{pct}%</span>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            {filteredFichas.length === 0 && (
                                                <tr>
                                                    <td colSpan={6} className="py-8 text-center text-slate-400">
                                                        Sin resultados para "{searchFicha}".
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Columna derecha (o ancho completo si no hay tablas): Accesos Rápidos */}
                <div className={`${hasLowerTable ? 'xl:col-span-4' : 'w-full'} min-w-0`}>
                    <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_4px_rgba(15,23,42,0.04)] p-5 h-full flex flex-col gap-3.5">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-[15px] font-bold text-[#0C2146] m-0">Accesos Rápidos</h2>
                            <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                                {loadingPerms ? '...' : `${modulosAccesibles.length} habilitados`}
                            </span>
                        </div>

                        {loadingPerms ? (
                            <div className={`grid gap-3 ${hasLowerTable ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-4'}`}>
                                {Array.from({ length: 6 }).map((_, i) => (
                                    <div key={i} className="h-20 bg-slate-100 rounded-xl animate-pulse" />
                                ))}
                            </div>
                        ) : modulosAccesibles.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-10 rounded-xl border border-dashed border-slate-300 text-center">
                                <Lock size={28} className="text-slate-300 mb-2" />
                                <p className="text-xs font-semibold text-slate-500 m-0">Sin módulos habilitados</p>
                                <p className="text-[11px] text-slate-400 mt-1 mb-0">Contacte al administrador para solicitar acceso.</p>
                            </div>
                        ) : (
                            <>
                                <div className={`grid gap-2.5 ${hasLowerTable ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
                                    {visibleModules.map((mod) => {
                                        const Icon = mod.icon;
                                        return (
                                            <button
                                                key={mod.id}
                                                type="button"
                                                onClick={() => navigate(mod.ruta)}
                                                className="group text-left p-3.5 bg-slate-50/70 hover:bg-[#EFF6FF] rounded-xl border border-slate-200 hover:border-[#93C5FD] transition-all duration-150 cursor-pointer flex flex-col gap-2 min-w-0"
                                            >
                                                <div className="flex items-center justify-between w-full">
                                                    <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE]/60 group-hover:bg-[#003893] flex items-center justify-center transition-colors">
                                                        <Icon size={16} className="text-[#0C2146] group-hover:text-white transition-colors" />
                                                    </div>
                                                    <ChevronRight size={14} className="text-slate-300 group-hover:text-[#003893] transition-colors flex-shrink-0" />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="text-[12.5px] font-bold text-[#0C2146] leading-snug truncate">
                                                        {mod.label}
                                                    </div>
                                                    {!hasLowerTable && (
                                                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                                            {mod.desc}
                                                        </div>
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>

                                {modulosAccesibles.length > maxQuickVisible && (
                                    <button
                                        type="button"
                                        onClick={() => setShowAllModules(v => !v)}
                                        className="mt-auto inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#003893] hover:text-[#0C2146] py-2 rounded-lg border border-slate-200 hover:border-[#93C5FD] hover:bg-[#EFF6FF]/60 transition-colors cursor-pointer"
                                    >
                                        {showAllModules ? (
                                            <>
                                                <ChevronUp size={14} /> Mostrar menos
                                            </>
                                        ) : (
                                            <>
                                                <ChevronDown size={14} /> Ver todos los módulos ({modulosAccesibles.length})
                                            </>
                                        )}
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </div>

            <InventoryPdfModal
                isOpen={showInventoryPdfModal}
                onClose={() => setShowInventoryPdfModal(false)}
                initialUserId={pdfTargetUserId}
            />
        </div>
    );
}
