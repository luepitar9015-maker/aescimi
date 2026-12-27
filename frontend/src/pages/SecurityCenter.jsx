import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
    Shield, ShieldAlert, ShieldCheck, Lock, Unlock, RefreshCw, Ban,
    Activity, KeyRound, LogOut, CheckCircle2, AlertTriangle, Server
} from 'lucide-react';

const SEVERITY_STYLES = {
    CRITICAL: { bg: '#FEF2F2', color: '#B91C1C', border: '#FCA5A5' },
    HIGH: { bg: '#FFF7ED', color: '#C2410C', border: '#FDBA74' },
    MEDIUM: { bg: '#FFFBEB', color: '#B45309', border: '#FCD34D' },
    LOW: { bg: '#F0F9FF', color: '#0369A1', border: '#BAE6FD' },
};

function SecurityCenter() {
    const [tab, setTab] = useState('events'); // 'events' | 'blocks' | 'vault'
    const [overview, setOverview] = useState(null);
    const [events, setEvents] = useState([]);
    const [blockedIps, setBlockedIps] = useState([]);
    const [lockouts, setLockouts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [msg, setMsg] = useState({ text: '', type: '' });

    // Filtros eventos
    const [sevFilter, setSevFilter] = useState('ALL');
    const [ipFilter, setIpFilter] = useState('');

    // Form bloqueo manual IP
    const [blockIpInput, setBlockIpInput] = useState('');
    const [blockReason, setBlockReason] = useState('Actividad sospechosa detectada');
    const [blockDuration, setBlockDuration] = useState('60');

    const currentUser = (() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
    })();
    const isSuperAdmin = currentUser?.role === 'superadmin';

    const fetchAll = useCallback(async () => {
        try {
            const [ovRes, evRes, blRes] = await Promise.all([
                axios.get('/api/security/overview'),
                axios.get('/api/security/events', {
                    params: {
                        limit: 120,
                        severity: sevFilter,
                        ip: ipFilter.trim() || undefined,
                    },
                }),
                axios.get('/api/security/blocked-ips'),
            ]);
            setOverview(ovRes.data);
            setEvents(evRes.data?.data || []);
            setBlockedIps(blRes.data?.data || []);
            setLockouts(blRes.data?.lockouts || []);
        } catch (err) {
            setMsg({ text: err.response?.data?.error || 'Error cargando Centro de Seguridad.', type: 'error' });
        } finally {
            setLoading(false);
        }
    }, [sevFilter, ipFilter]);

    useEffect(() => {
        fetchAll();
        const timer = setInterval(() => {
            if (!document.hidden) fetchAll();
        }, 15000);
        return () => clearInterval(timer);
    }, [fetchAll]);

    const fmtDate = (v) => {
        if (!v) return 'Permanente';
        const d = new Date(v);
        if (Number.isNaN(d.getTime())) return String(v);
        return d.toLocaleString('es-CO', { timeZone: 'America/Bogota' });
    };

    const handleBlockIp = async (e, overrideIp = null) => {
        if (e?.preventDefault) e.preventDefault();
        const targetIp = (overrideIp || blockIpInput).trim();
        if (!targetIp) return;
        setMsg({ text: '', type: '' });
        try {
            const res = await axios.post('/api/security/block-ip', {
                ip_address: targetIp,
                reason: blockReason,
                duration_minutes: Number(blockDuration),
            });
            setMsg({ text: res.data?.message || 'IP bloqueada.', type: 'success' });
            setBlockIpInput('');
            await fetchAll();
        } catch (err) {
            setMsg({ text: err.response?.data?.error || 'No se pudo bloquear la IP.', type: 'error' });
        }
    };

    const handleUnblockIp = async (id) => {
        try {
            const res = await axios.delete(`/api/security/blocked-ips/${id}`);
            setMsg({ text: res.data?.message || 'IP desbloqueada.', type: 'success' });
            await fetchAll();
        } catch (err) {
            setMsg({ text: err.response?.data?.error || 'No se pudo desbloquear la IP.', type: 'error' });
        }
    };

    const handleUnlockAccount = async (account, ip) => {
        try {
            const res = await axios.post('/api/security/unlock-account', { account, ip });
            setMsg({ text: res.data?.message || 'Cuenta desbloqueada.', type: 'success' });
            await fetchAll();
        } catch (err) {
            setMsg({ text: err.response?.data?.error || 'Error desbloqueando cuenta.', type: 'error' });
        }
    };

    const handleMigrateVault = async () => {
        try {
            const res = await axios.post('/api/security/migrate-secrets');
            const s = res.data?.summary || {};
            setMsg({
                text: `Bóveda AES-256-GCM verificada. Nuevos cifrados — settings: ${s.system_settings_encrypted || 0}, dependencias: ${s.organization_encrypted || 0}, series: ${s.trd_series_encrypted || 0} (ya cifrados: ${s.already_encrypted || 0}).`,
                type: 'success',
            });
            await fetchAll();
        } catch (err) {
            setMsg({ text: err.response?.data?.error || 'Error ejecutando cifrado.', type: 'error' });
        }
    };

    const handleRevokeAllSessions = async () => {
        if (!window.confirm('¿Está seguro de CERRAR TODAS las sesiones activas de todos los usuarios? Tendrán que volver a iniciar sesión.')) return;
        try {
            const res = await axios.post('/api/security/revoke-all-sessions');
            setMsg({ text: res.data?.message || 'Sesiones revocadas.', type: 'success' });
        } catch (err) {
            setMsg({ text: err.response?.data?.error || 'Error revocando sesiones.', type: 'error' });
        }
    };

    const kpis = overview?.kpis || {};
    const health = overview?.health || {};

    const healthChecks = [
        { label: 'Escudo WAF Activo (SQLi / XSS / Escáneres)', ok: health.waf_active },
        { label: 'Autenticación Global por Defecto en /api/*', ok: health.global_auth_enforced },
        { label: 'Cabeceras HTTP Estrictas (CSP / HSTS / Nosniff)', ok: health.headers_hardened },
        { label: 'CORS Restringido a Red Institucional', ok: health.cors_strict },
        { label: 'Protección /uploads y Deserciones', ok: health.uploads_protected },
        { label: 'Anti-SSRF en Generador de Cartas Puppeteer', ok: health.ssrf_puppeteer_guard },
        { label: `JWT Fuerte (${health.jwt_source === 'env' ? 'Variable .env' : 'Keystore local'})`, ok: health.jwt_hardened },
        { label: `Bóveda AES-256-GCM (${kpis.vault_encrypted_count || 0} cifrados / ${kpis.vault_plaintext_count || 0} pendientes)`, ok: (kpis.vault_plaintext_count || 0) === 0 },
        { label: 'Tráfico HTTPS Detectado', ok: health.https_detected },
    ];

    return (
        <div style={{ paddingBottom: '32px' }}>
            <div className="module-hero">
                <div className="module-hero-inner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                        <h1 style={{ margin: 0, color: '#FFFFFF', fontSize: '22px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <ShieldCheck size={24} color="#38BDF8" /> Centro de Ciberseguridad
                        </h1>
                        <p style={{ margin: '4px 0 0', color: 'rgba(226, 232, 240, 0.88)', fontSize: '12.5px' }}>
                            Monitoreo WAF en tiempo real, bloqueo automático de atacantes, bóveda AES-256-GCM y control de sesiones.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={fetchAll}
                        style={{
                            background: 'rgba(255,255,255,0.14)',
                            color: '#FFFFFF',
                            border: '1px solid rgba(255,255,255,0.28)',
                            borderRadius: '8px',
                            padding: '8px 14px',
                            cursor: 'pointer',
                            fontWeight: 700,
                            fontSize: '12.5px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                        }}
                    >
                        <RefreshCw size={14} /> Actualizar
                    </button>
                </div>
                <div className="tricolor-bar" />
            </div>

            {msg.text && (
                <div
                    style={{
                        marginBottom: '14px',
                        padding: '10px 14px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: 600,
                        background: msg.type === 'error' ? '#FEF2F2' : '#ECFDF5',
                        color: msg.type === 'error' ? '#B91C1C' : '#065F46',
                        border: `1px solid ${msg.type === 'error' ? '#FCA5A5' : '#A7F3D0'}`,
                    }}
                >
                    {msg.text}
                </div>
            )}

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '18px' }}>
                <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderTop: '4px solid #003893', borderRadius: '12px', padding: '14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <ShieldAlert size={14} color="#003893" /> ATAQUES WAF (24H)
                    </div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#0C2146', marginTop: '4px' }}>{kpis.waf_blocked_24h ?? 0}</div>
                    <small style={{ color: '#64748B' }}>Total eventos 7 días: {kpis.events_7d ?? 0}</small>
                </div>
                <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderTop: '4px solid #F59E0B', borderRadius: '12px', padding: '14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Lock size={14} color="#B45309" /> ALERTAS LOGIN (24H)
                    </div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#B45309', marginTop: '4px' }}>{kpis.login_alerts_24h ?? 0}</div>
                    <small style={{ color: '#64748B' }}>Cuentas en lockout ahora: {kpis.active_login_lockouts ?? 0}</small>
                </div>
                <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderTop: '4px solid #CE1126', borderRadius: '12px', padding: '14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Ban size={14} color="#CE1126" /> IPS BLOQUEADAS
                    </div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#CE1126', marginTop: '4px' }}>{kpis.active_blocked_ips ?? 0}</div>
                    <small style={{ color: '#64748B' }}>Críticos (24h): {kpis.critical_24h ?? 0}</small>
                </div>
                <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderTop: '4px solid #059669', borderRadius: '12px', padding: '14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <KeyRound size={14} color="#059669" /> BÓVEDA AES-256-GCM
                    </div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#065F46', marginTop: '4px' }}>{kpis.vault_encrypted_count ?? 0}</div>
                    <small style={{ color: kpis.vault_plaintext_count > 0 ? '#B91C1C' : '#065F46', fontWeight: 600 }}>
                        {kpis.vault_plaintext_count > 0 ? `${kpis.vault_plaintext_count} sin cifrar` : '100% secretos cifrados'}
                    </small>
                </div>
            </div>

            {/* Checklist de salud */}
            <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderRadius: '12px', padding: '14px 16px', marginBottom: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                    <h3 style={{ margin: 0, fontSize: '14px', color: '#0C2146', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Activity size={16} color="#003893" /> Estado de Controles de Seguridad
                    </h3>
                    <span style={{ fontSize: '11px', color: '#475569' }}>
                        Whitelist sin auto-ban: <strong>{(health.whitelist_ranges || []).join(', ') || '127.0.0.1, ::1, 192.168.8.0/24'}</strong>
                    </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '8px' }}>
                    {healthChecks.map((chk, idx) => (
                        <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', padding: '6px 10px', borderRadius: '8px', background: chk.ok ? '#ECFDF5' : '#FFFBEB', border: `1px solid ${chk.ok ? '#A7F3D0' : '#FCD34D'}`, color: chk.ok ? '#065F46' : '#92400E', fontWeight: 600 }}>
                            {chk.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                            <span>{chk.label}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Pestañas */}
            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
                {[
                    { id: 'events', label: `Eventos de Seguridad (${events.length})`, icon: Shield },
                    { id: 'blocks', label: `IPs Bloqueadas (${blockedIps.length}) & Lockouts (${lockouts.length})`, icon: Ban },
                    { id: 'vault', label: 'Sesiones, Bóveda e Infraestructura', icon: Server },
                ].map((t) => {
                    const Icon = t.icon;
                    const active = tab === t.id;
                    return (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => setTab(t.id)}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '8px 14px',
                                borderRadius: '8px',
                                cursor: 'pointer',
                                fontWeight: 700,
                                fontSize: '12.5px',
                                border: `1px solid ${active ? '#003893' : '#CBD5E1'}`,
                                background: active ? '#003893' : '#FFFFFF',
                                color: active ? '#FFFFFF' : '#334155',
                            }}
                        >
                            <Icon size={14} /> {t.label}
                        </button>
                    );
                })}
            </div>

            {loading ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748B' }}>Cargando monitoreo de seguridad...</div>
            ) : tab === 'events' ? (
                <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderRadius: '12px', padding: '14px' }}>
                    <div style={{ display: 'flex', gap: '10px', marginBottom: '12px', flexWrap: 'wrap' }}>
                        <select value={sevFilter} onChange={(e) => setSevFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }}>
                            <option value="ALL">Todas las severidades</option>
                            <option value="CRITICAL">CRITICAL</option>
                            <option value="HIGH">HIGH</option>
                            <option value="MEDIUM">MEDIUM</option>
                            <option value="LOW">LOW</option>
                        </select>
                        <input
                            type="text"
                            value={ipFilter}
                            onChange={(e) => setIpFilter(e.target.value)}
                            placeholder="Filtrar por IP..."
                            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px', minWidth: '180px' }}
                        />
                    </div>

                    {events.length === 0 ? (
                        <p style={{ color: '#64748B', fontSize: '13px', margin: 0 }}>No hay eventos de seguridad registrados con el filtro actual.</p>
                    ) : (
                        <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                <thead>
                                    <tr style={{ background: '#F1F5F9', textAlign: 'left' }}>
                                        <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Fecha</th>
                                        <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Severidad</th>
                                        <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Tipo</th>
                                        <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>IP</th>
                                        <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Ruta / Detalle</th>
                                        <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Acción</th>
                                        <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Control</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {events.map((ev) => {
                                        const st = SEVERITY_STYLES[ev.severity] || SEVERITY_STYLES.LOW;
                                        return (
                                            <tr key={ev.id}>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', whiteSpace: 'nowrap' }}>{fmtDate(ev.created_at)}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>
                                                    <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                                                        {ev.severity}
                                                    </span>
                                                </td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', fontWeight: 700, color: '#0C2146' }}>{ev.event_type}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', fontFamily: 'monospace' }}>{ev.ip_address}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', maxWidth: '340px', wordBreak: 'break-word' }}>
                                                    <div style={{ fontWeight: 600 }}>{ev.method} {ev.path}</div>
                                                    {ev.payload_snippet && <small style={{ color: '#64748B' }}>{ev.payload_snippet}</small>}
                                                </td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{ev.action_taken}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>
                                                    {ev.ip_address && ev.ip_address !== 'origin' && ev.ip_address !== 'unknown' && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleBlockIp(null, ev.ip_address)}
                                                            style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '6px', border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#B91C1C', cursor: 'pointer', fontWeight: 700 }}
                                                        >
                                                            Bloquear
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            ) : tab === 'blocks' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <form onSubmit={handleBlockIp} style={{ background: '#fff', border: '1px solid #CBD5E1', borderRadius: '12px', padding: '14px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                        <div style={{ flex: 1, minWidth: '160px' }}>
                            <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '4px' }}>IP a bloquear</label>
                            <input type="text" value={blockIpInput} onChange={(e) => setBlockIpInput(e.target.value)} placeholder="Ej: 185.220.101.5" required style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }} />
                        </div>
                        <div style={{ flex: 2, minWidth: '200px' }}>
                            <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '4px' }}>Motivo</label>
                            <input type="text" value={blockReason} onChange={(e) => setBlockReason(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }} />
                        </div>
                        <div style={{ minWidth: '140px' }}>
                            <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '4px' }}>Duración</label>
                            <select value={blockDuration} onChange={(e) => setBlockDuration(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #CBD5E1' }}>
                                <option value="30">30 minutos</option>
                                <option value="60">1 hora</option>
                                <option value="1440">24 horas</option>
                                <option value="10080">7 días</option>
                                <option value="0">Permanente</option>
                            </select>
                        </div>
                        <button type="submit" style={{ padding: '8px 16px', background: '#CE1126', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <Ban size={14} /> Bloquear IP
                        </button>
                    </form>

                    <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderRadius: '12px', padding: '14px' }}>
                        <h4 style={{ margin: '0 0 10px', color: '#0C2146' }}>IPs Bloqueadas Activas ({blockedIps.length})</h4>
                        {blockedIps.length === 0 ? (
                            <p style={{ color: '#64748B', fontSize: '13px', margin: 0 }}>No hay IPs bloqueadas actualmente.</p>
                        ) : (
                            <div style={{ overflowX: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                    <thead>
                                        <tr style={{ background: '#F1F5F9', textAlign: 'left' }}>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>IP</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Motivo</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Origen</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Strikes</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Expira</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Acción</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {blockedIps.map((b) => (
                                            <tr key={b.id}>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', fontFamily: 'monospace', fontWeight: 700 }}>{b.ip_address}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{b.reason}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{b.blocked_by}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{b.strikes}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', whiteSpace: 'nowrap' }}>{fmtDate(b.expires_at)}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>
                                                    <button type="button" onClick={() => handleUnblockIp(b.id)} style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '6px', border: '1px solid #A7F3D0', background: '#ECFDF5', color: '#065F46', cursor: 'pointer', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                        <Unlock size={12} /> Desbloquear
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderRadius: '12px', padding: '14px' }}>
                        <h4 style={{ margin: '0 0 10px', color: '#0C2146' }}>Cuentas en Lockout Temporal por Fuerza Bruta ({lockouts.length})</h4>
                        {lockouts.length === 0 ? (
                            <p style={{ color: '#64748B', fontSize: '13px', margin: 0 }}>Ninguna cuenta está bloqueada por intentos fallidos.</p>
                        ) : (
                            <div style={{ overflowX: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                    <thead>
                                        <tr style={{ background: '#F1F5F9', textAlign: 'left' }}>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Cuenta</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>IP</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Intentos</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Min. restantes</th>
                                            <th style={{ padding: '8px', border: '1px solid #E2E8F0' }}>Acción</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {lockouts.map((l) => (
                                            <tr key={l.key}>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', fontWeight: 700 }}>{l.account}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0', fontFamily: 'monospace' }}>{l.ip_address}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{l.attempts}</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>{l.minutes_remaining} min</td>
                                                <td style={{ padding: '6px 8px', border: '1px solid #E2E8F0' }}>
                                                    <button type="button" onClick={() => handleUnlockAccount(l.account, l.ip_address)} style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '6px', border: '1px solid #93C5FD', background: '#EFF6FF', color: '#1D4ED8', cursor: 'pointer', fontWeight: 700 }}>
                                                        Desbloquear cuenta
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
                    <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderRadius: '12px', padding: '16px' }}>
                        <h4 style={{ margin: '0 0 8px', color: '#0C2146', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <KeyRound size={16} color="#059669" /> Bóveda Criptográfica AES-256-GCM
                        </h4>
                        <p style={{ fontSize: '12.5px', color: '#475569', marginTop: 0 }}>
                            Todas las contraseñas de OnBase, SMTP y SharePoint almacenadas en PostgreSQL se cifran con AES-256-GCM.
                        </p>
                        <div style={{ fontSize: '12.5px', marginBottom: '12px' }}>
                            Secretos cifrados: <strong>{kpis.vault_encrypted_count ?? 0}</strong> · Sin cifrar: <strong>{kpis.vault_plaintext_count ?? 0}</strong>
                        </div>
                        {isSuperAdmin ? (
                            <button type="button" onClick={handleMigrateVault} style={{ padding: '8px 14px', background: '#059669', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}>
                                Verificar y cifrar secretos ahora
                            </button>
                        ) : (
                            <small style={{ color: '#64748B' }}>Solo disponible para Superadministrador.</small>
                        )}
                    </div>

                    <div style={{ background: '#fff', border: '1px solid #FCA5A5', borderRadius: '12px', padding: '16px' }}>
                        <h4 style={{ margin: '0 0 8px', color: '#B91C1C', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <LogOut size={16} /> Control de Emergencia de Sesiones
                        </h4>
                        <p style={{ fontSize: '12.5px', color: '#475569', marginTop: 0 }}>
                            Cierra instantáneamente todos los tokens JWT activos en el servidor (útil ante sospecha de compromiso de credenciales).
                        </p>
                        {isSuperAdmin ? (
                            <button type="button" onClick={handleRevokeAllSessions} style={{ padding: '8px 14px', background: '#CE1126', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}>
                                Cerrar TODAS las sesiones activas
                            </button>
                        ) : (
                            <small style={{ color: '#64748B' }}>Solo disponible para Superadministrador.</small>
                        )}
                    </div>

                    <div style={{ background: '#fff', border: '1px solid #CBD5E1', borderRadius: '12px', padding: '16px', gridColumn: '1 / -1' }}>
                        <h4 style={{ margin: '0 0 8px', color: '#0C2146' }}>Hardening de Infraestructura del Servidor (`192.168.8.164`)</h4>
                        <p style={{ fontSize: '12.5px', color: '#475569', margin: '0 0 8px' }}>
                            El script idempotente de Fase 5 quedó listo en <code>scripts/harden_server_linux.sh</code> para aplicar en el servidor Ubuntu:
                            enlace de Node.js en <code>127.0.0.1</code>, rotación de <code>JWT_SECRET</code> / <code>SECRETS_ENCRYPTION_KEY</code>, reglas <strong>Nginx/OpenResty</strong>, <strong>Fail2Ban</strong> y <strong>UFW</strong>.
                        </p>
                        <pre style={{ background: '#0F172A', color: '#E2E8F0', padding: '10px 12px', borderRadius: '8px', fontSize: '11.5px', overflowX: 'auto', margin: 0 }}>
{`# 1. Simular sin aplicar cambios:
sudo bash /home/cimi/aescimi/scripts/harden_server_linux.sh --dry-run

# 2. Aplicar hardening completo (incluyendo UFW seguro para LAN CIMI):
sudo bash /home/cimi/aescimi/scripts/harden_server_linux.sh --apply-ufw`}
                        </pre>
                    </div>
                </div>
            )}
        </div>
    );
}

export default SecurityCenter;
