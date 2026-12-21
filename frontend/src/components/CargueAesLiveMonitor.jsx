import { useState, useEffect, useRef } from 'react';
import {
    Monitor,
    Maximize2,
    X,
    Check,
    Copy,
    Send,
    Unlock,
    Square,
    Zap,
    LayoutGrid,
    Play,
    AlertTriangle,
    RefreshCw,
    FileText
} from 'lucide-react';

const SHORT_STEP_LABELS = [
    '1. Login',
    '2. Menú',
    '3. Expediente',
    '4. Metadatos',
    '5. Adjuntar PDF',
    '6. Guardar',
    '7. Siguiente'
];

function classifyLog(line) {
    const t = String(line || '');
    if (/error|fall[oó]|\[ERROR\]|failed:/i.test(t)) return 'is-error';
    if (/PASO\s+\d|ETAPA\s+\d|Validando|Diligenciando|Adjuntando|Guardando/i.test(t)) return 'is-step';
    if (/exitos|CONFIRMADO OK|radicado|completado/i.test(t)) return 'is-ok';
    return '';
}

function getPct(st) {
    if (!st || !st.totalDocs) return 0;
    const raw = Math.round(((st.processedDocs || 0) / st.totalDocs) * 100);
    return Math.max(0, Math.min(100, raw));
}

export default function CargueAesLiveMonitor({
    mode = 'sidebar',
    isModal = false,
    isAdmin = false,
    orgUsers = {},
    myCreds = {},
    botsStatus = {},
    activeMonitorBot,
    setActiveMonitorBot,
    activeBotState = {},
    liveFrame = null,
    frameTick = 0,
    logs = [],
    automationSteps = [],
    currentStepIndex = -1,
    automationError = false,
    automationLoading = false,
    mosaicView = false,
    setMosaicView,
    onOpenStudio,
    onCloseModal,
    handleImageClick,
    clickPoint,
    manualText = '',
    setManualText,
    sendManualText,
    sendManualKey,
    isInteracting = false,
    handleUnlockBot,
    unlockingBotKey,
    killAutomation,
    handleRunAutomation,
    handleVerifyExpedientesOnBase,
    verifyingExpCode,
    handleSkipVerifierWait,
    launchingBot = false,
    botCards = []
}) {
    const [logFilter, setLogFilter] = useState('all'); // 'all' | 'errors'
    const [copiedLogs, setCopiedLogs] = useState(false);
    const consoleRef = useRef(null);

    const botList = isAdmin
        ? [
              { key: '9224', short: 'Bot 1 · 9224', title: 'Bot 1 · Subdirección (9224)', user: orgUsers['9224'] || 'TVILLAMIZARJ' },
              { key: '9224.4', short: 'Bot 2 · 9224.4', title: 'Bot 2 · Formación (9224.4)', user: orgUsers['9224.4'] || 'EDHERNANDEZM' },
              { key: '9224.2', short: 'Bot 3 · 9224.2', title: 'Bot 3 · Adm. Educativa (9224.2)', user: orgUsers['9224.2'] || 'luepitar' },
              ...(botsStatus['681040']?.running || activeMonitorBot === '681040'
                  ? [{ key: '681040', short: 'Bot 5 · 681040', title: 'Bot 5 · Rel. Corporativas (681040)', user: orgUsers['681040'] || '681040' }]
                  : []),
              { key: 'VERIFICADOR', short: 'Bot 4 · Verificador', title: 'Bot 4 · Verificador SGDEA', user: 'AUDITOR-SGDEA', isVerifier: true }
          ]
        : [
              { key: '681040', short: 'Bot 5 · 681040', title: 'Bot 5 · Rel. Corporativas (681040)', user: myCreds.onbase_user || orgUsers['681040'] || 'Sin configurar' },
              { key: 'VERIFICADOR', short: 'Bot 4 · Auditor', title: 'Bot 4 · Auditor SGDEA', user: myCreds.onbase_user || 'AUDITOR-SGDEA', isVerifier: true }
          ];

    const filteredLogs = logFilter === 'errors'
        ? logs.filter((l) => classifyLog(l) === 'is-error')
        : logs;

    useEffect(() => {
        if (consoleRef.current) {
            consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
        }
    }, [filteredLogs.length, activeMonitorBot]);

    const handleCopyLogs = async () => {
        try {
            await navigator.clipboard.writeText(filteredLogs.join('\n'));
            setCopiedLogs(true);
            setTimeout(() => setCopiedLogs(false), 1800);
        } catch {
            /* ignore clipboard errors */
        }
    };

    const pct = getPct(activeBotState);
    const activeStepNum = currentStepIndex >= 0 ? Math.min(currentStepIndex + 1, automationSteps.length) : 0;
    const stepSummary = activeBotState.currentStep || (activeStepNum > 0 ? SHORT_STEP_LABELS[activeStepNum - 1] : 'En espera de lote');

    // ── MODO 1: SIDEBAR COMPACTO (Opción 1: Tabla + Monitor) ────────────────
    if (mode === 'sidebar') {
        return (
            <div className="ca-monitor-card">
                <div className="ca-monitor-header">
                    <h3 className="ca-monitor-title">
                        <Monitor size={16} style={{ color: '#003893' }} />
                        Monitor en Vivo
                        {activeBotState.running && (
                            <span className="ca-live-badge">
                                <span className="ca-live-dot solid-white" /> EN VIVO
                            </span>
                        )}
                    </h3>
                    <button
                        type="button"
                        className="ca-btn-outline-sm"
                        onClick={onOpenStudio}
                        title="Abrir Sala de Control en pantalla grande"
                    >
                        <Maximize2 size={12} /> Pantalla Grande
                    </button>
                </div>

                {/* Selector 2x2 de Bots */}
                <div className="ca-bot-pills-grid">
                    {botList.map((b) => {
                        const bst = botsStatus[b.key] || {};
                        const isSel = activeMonitorBot === b.key;
                        return (
                            <button
                                key={b.key}
                                type="button"
                                className={`ca-bot-pill ${isSel ? 'active' : ''}`}
                                onClick={() => setActiveMonitorBot(b.key)}
                            >
                                <span className="ca-bot-pill-top">
                                    <span className={`ca-live-dot ${bst.running ? '' : 'idle'}`} />
                                    {b.short}
                                </span>
                                <span className="ca-bot-pill-sub">
                                    {bst.onbaseUser || b.user}
                                    {bst.totalDocs > 0 ? ` · ${bst.processedDocs || 0}/${bst.totalDocs}` : ''}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Pantalla OnBase en vivo + HUD */}
                <div className="ca-screen-frame">
                    {liveFrame ? (
                        <img
                            src={liveFrame}
                            alt="Transmisión en vivo OnBase"
                            className="ca-screen-img sidebar"
                            onClick={onOpenStudio}
                            title="Clic para abrir la Sala de Control y operar este Bot"
                        />
                    ) : (
                        <div className="ca-screen-empty sidebar">
                            <Monitor size={34} style={{ opacity: 0.4, color: '#60A5FA' }} />
                            <div style={{ fontSize: 12, fontWeight: 600, color: '#CBD5E1' }}>
                                {activeBotState.running
                                    ? `Conectando ${activeBotState.label || activeMonitorBot}...`
                                    : `Sin actividad en ${activeBotState.shortName || activeMonitorBot}`}
                            </div>
                            <div style={{ fontSize: 10.5, color: '#64748B' }}>
                                {activeBotState.running
                                    ? 'La imagen aparecerá al abrir OnBase'
                                    : 'Selecciona documentos y lanza un cargue'}
                            </div>
                        </div>
                    )}
                    <div className="ca-screen-hud">
                        <div className="ca-screen-hud-row">
                            <span className="ca-hud-step" title={stepSummary}>
                                {activeStepNum > 0 ? `Paso ${activeStepNum}/${automationSteps.length} · ` : ''}
                                {stepSummary}
                            </span>
                            <span style={{ color: '#93C5FD', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                                {activeBotState.totalDocs > 0 ? `${pct}%` : (activeBotState.running ? 'Activo' : 'Listo')}
                            </span>
                        </div>
                        <div className="ca-progress-track">
                            <div
                                className="ca-progress-fill"
                                style={{ width: `${activeBotState.totalDocs > 0 ? pct : (activeBotState.running ? 18 : 0)}%` }}
                            />
                        </div>
                    </div>
                </div>

                {/* Stepper horizontal compacto 1..7 */}
                <div className="ca-stepper-h" aria-label="Progreso de pasos del bot">
                    {automationSteps.map((step, idx) => {
                        const isDone = currentStepIndex > idx || currentStepIndex === automationSteps.length;
                        const isActive = currentStepIndex === idx && (automationLoading || automationError);
                        const cls = isDone ? 'done' : isActive ? (automationError ? 'error' : 'active') : '';
                        return (
                            <div key={step.id} className={`ca-step-item ${cls}`} title={step.label}>
                                <div className="ca-step-dot">
                                    {isDone ? <Check size={11} strokeWidth={3} /> : idx + 1}
                                </div>
                                <span className="ca-step-num">{idx + 1}</span>
                            </div>
                        );
                    })}
                </div>

                {/* Mini Consola azul oscura */}
                <div className="ca-console-wrap">
                    <div className="ca-console-head">
                        <span>Consola · {activeBotState.shortName || activeMonitorBot}</span>
                        <button type="button" className="ca-console-btn" onClick={handleCopyLogs}>
                            {copiedLogs ? 'Copiado' : 'Copiar'}
                        </button>
                    </div>
                    <div className="ca-console-body sidebar" ref={consoleRef}>
                        {filteredLogs.length > 0 ? (
                            filteredLogs.slice(-40).map((log, i) => (
                                <div key={i} className={`ca-log-line ${classifyLog(log)}`}>
                                    &gt; {log}
                                </div>
                            ))
                        ) : (
                            <div style={{ color: '#64748B' }}>Esperando ejecución...</div>
                        )}
                    </div>
                </div>

                {/* Controles rápidos */}
                <div className="ca-monitor-footer">
                    {(activeBotState.running || activeBotState.isBlocked) && (
                        <button
                            type="button"
                            className="ca-btn-outline-sm warn"
                            style={{ flex: 1, justifyContent: 'center' }}
                            disabled={unlockingBotKey === activeMonitorBot}
                            onClick={() => handleUnlockBot(activeMonitorBot)}
                        >
                            <Unlock size={12} /> {unlockingBotKey === activeMonitorBot ? 'Destrabando...' : 'Destrabar'}
                        </button>
                    )}
                    {activeBotState.waitingForVerifier && (
                        <button
                            type="button"
                            className="ca-btn-outline-sm"
                            style={{ flex: 1, justifyContent: 'center' }}
                            onClick={() => handleSkipVerifierWait(activeMonitorBot)}
                        >
                            <Zap size={12} /> Verificar Ya
                        </button>
                    )}
                    {activeBotState.running && (
                        <button
                            type="button"
                            className="ca-btn-outline-sm danger"
                            style={{ flex: 1, justifyContent: 'center' }}
                            onClick={() => killAutomation(activeMonitorBot)}
                        >
                            <Square size={12} /> Detener Bot
                        </button>
                    )}
                    {!activeBotState.running && !activeBotState.isBlocked && (
                        <button
                            type="button"
                            className="ca-btn-outline-sm"
                            style={{ width: '100%', justifyContent: 'center' }}
                            onClick={onOpenStudio}
                        >
                            <LayoutGrid size={12} /> Abrir Sala de Control / Mosaico 2×2
                        </button>
                    )}
                </div>
            </div>
        );
    }

    // ── MODO 2: SALA DE CONTROL EN VIVO ("Ver Bot en Vivo" / Modal Ampliado) ─
    const mosaicBots = isAdmin
        ? [
              { key: '9224', title: 'Bot 1 · Subdirección (9224)' },
              { key: '9224.4', title: 'Bot 2 · Formación (9224.4)' },
              { key: '9224.2', title: 'Bot 3 · Adm. Educativa (9224.2)' },
              { key: 'VERIFICADOR', title: 'Bot 4 · Verificador SGDEA' }
          ]
        : [
              { key: '681040', title: 'Bot 5 · Rel. Corporativas (681040)' },
              { key: 'VERIFICADOR', title: 'Bot 4 · Auditor SGDEA' }
          ];

    return (
        <div className="ca-studio-root">
            {/* Barra superior de flota de Bots + Mosaico + Cerrar */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 800, color: '#0C2146', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Monitor size={16} style={{ color: '#003893' }} />
                        Sala de Control Multi-Bot en Vivo
                    </span>
                    {activeBotState.running && !mosaicView && (
                        <span className="ca-live-badge">
                            <span className="ca-live-dot solid-white" /> TRANSMITIENDO
                        </span>
                    )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {isAdmin && (
                        <button
                            type="button"
                            className="ca-btn-outline-sm"
                            style={mosaicView ? { background: '#003893', color: '#FFFFFF', borderColor: '#003893' } : {}}
                            onClick={() => setMosaicView((v) => !v)}
                        >
                            <LayoutGrid size={13} /> {mosaicView ? 'Vista Individual' : 'Vista Mosaico 2×2'}
                        </button>
                    )}
                    {isModal && onCloseModal && (
                        <button type="button" className="ca-btn-outline-sm danger" onClick={onCloseModal}>
                            <X size={13} /> Cerrar
                        </button>
                    )}
                </div>
            </div>

            {/* Tira horizontal de los 4 Bots */}
            <div className="ca-studio-fleet">
                {botList.map((b) => {
                    const st = botsStatus[b.key] || {};
                    const bPct = getPct(st);
                    const cardMeta = botCards.find((c) => c.key === b.key);
                    const isActive = !mosaicView && activeMonitorBot === b.key;
                    const pillCls = st.isBlocked
                        ? 'blocked'
                        : st.waitingForVerifier
                            ? 'waiting'
                            : st.running
                                ? 'running'
                                : st.completed
                                    ? 'done'
                                    : '';
                    const pillTxt = st.isBlocked
                        ? `Bloqueado (${st.stepStuckSeconds || 0}s)`
                        : st.waitingForVerifier
                            ? 'Esperando'
                            : st.running
                                ? `ACTIVO · ${st.processedDocs || 0}/${st.totalDocs || 0}`
                                : st.completed
                                    ? `Listo (${st.processedDocs || 0})`
                                    : 'En espera';

                    return (
                        <div
                            key={b.key}
                            className={`ca-fleet-card ${isActive ? 'active' : ''} ${st.isBlocked ? 'blocked' : ''}`}
                            onClick={() => {
                                setActiveMonitorBot(b.key);
                                setMosaicView(false);
                            }}
                        >
                            <div className="ca-fleet-top">
                                <span className="ca-fleet-name">{b.title}</span>
                                <span className={`ca-fleet-pill ${pillCls}`}>{pillTxt}</span>
                            </div>
                            <div style={{ fontSize: 11, color: '#475569', display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                                <span>{st.onbaseUser || b.user}</span>
                                {st.totalDocs > 0 && <strong style={{ color: '#003893' }}>{bPct}%</strong>}
                            </div>
                            <div className="ca-progress-track light">
                                <div
                                    className="ca-progress-fill light-bg"
                                    style={{ width: `${st.totalDocs > 0 ? bPct : 0}%` }}
                                />
                            </div>
                            {st.currentDocName && (
                                <div style={{ fontSize: 10.5, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {st.currentDocName}
                                </div>
                            )}
                            {!st.running && b.isVerifier && (
                                <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 2 }}>
                                    <button
                                        type="button"
                                        className="ca-btn-outline-sm"
                                        style={{ width: '100%', justifyContent: 'center' }}
                                        disabled={verifyingExpCode !== null}
                                        onClick={() => handleVerifyExpedientesOnBase(null, true)}
                                    >
                                        <RefreshCw size={11} /> Verificar OnBase Ahora
                                    </button>
                                </div>
                            )}
                            {!st.running && !b.isVerifier && cardMeta && cardMeta.count > 0 && (
                                <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 2 }}>
                                    <button
                                        type="button"
                                        className="ca-dock-btn-primary"
                                        style={{ width: '100%', justifyContent: 'center', padding: '5px 8px', fontSize: 11 }}
                                        disabled={launchingBot}
                                        onClick={() => handleRunAutomation(null, b.key)}
                                    >
                                        <Play size={11} /> Lanzar ({cardMeta.count})
                                    </button>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Vista Mosaico 2x2 o Estudio Individual 70/30 */}
            {mosaicView && isAdmin ? (
                <div className="ca-mosaic-grid">
                    {mosaicBots.map((b) => {
                        const st = botsStatus[b.key] || {};
                        const token = localStorage.getItem('token');
                        const frameUrl = st.hasFrame
                            ? `/api/automation/frame?bot=${encodeURIComponent(b.key)}&t=${frameTick}&token=${token}`
                            : null;
                        const lastLogLine = st.logs?.length > 0 ? st.logs[st.logs.length - 1] : 'Sin actividad reciente';
                        return (
                            <div key={b.key} className={`ca-mosaic-card ${st.running ? 'running' : ''}`}>
                                <div className="ca-mosaic-head">
                                    <span>{b.title} — {st.onbaseUser || orgUsers[b.key] || 'SGDEA'}</span>
                                    <span style={{ fontSize: 11, color: '#93C5FD' }}>
                                        {st.running ? `Activo ${st.processedDocs || 0}/${st.totalDocs || 0}` : (st.completed ? 'Completado' : 'En espera')}
                                    </span>
                                </div>
                                <div style={{ height: 260, background: '#020617', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {frameUrl ? (
                                        <img
                                            src={frameUrl}
                                            alt={b.title}
                                            onClick={() => {
                                                setActiveMonitorBot(b.key);
                                                setMosaicView(false);
                                            }}
                                            style={{ width: '100%', height: '100%', objectFit: 'contain', cursor: 'pointer' }}
                                        />
                                    ) : (
                                        <div style={{ color: '#64748B', fontSize: 12, textAlign: 'center' }}>
                                            <Monitor size={30} style={{ opacity: 0.4, marginBottom: 6 }} />
                                            <div>{st.running ? 'Iniciando OnBase...' : 'Bot en espera'}</div>
                                        </div>
                                    )}
                                </div>
                                <div className="ca-mosaic-foot">
                                    <div style={{ color: '#93C5FD', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        Paso: {st.currentStep || 'En espera'}
                                    </div>
                                    <div style={{ fontFamily: 'monospace', fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        &gt; {lastLogLine}
                                    </div>
                                    <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                                        <button
                                            type="button"
                                            className="ca-dock-btn-light"
                                            style={{ flex: 1, justifyContent: 'center', padding: '5px 8px', fontSize: 11 }}
                                            onClick={() => {
                                                setActiveMonitorBot(b.key);
                                                setMosaicView(false);
                                            }}
                                        >
                                            Controlar Bot
                                        </button>
                                        {st.running && (
                                            <button
                                                type="button"
                                                className="ca-btn-outline-sm danger"
                                                onClick={() => killAutomation(b.key)}
                                            >
                                                <Square size={11} /> Detener
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="ca-studio-grid">
                    {/* IZQUIERDA 70%: PANTALLA HD + HUD + CONTROL REMOTO */}
                    <div className="ca-studio-monitor">
                        <div className="ca-studio-monitor-bar">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span className="ca-live-badge" style={!activeBotState.running ? { background: '#334155' } : {}}>
                                    <span className={`ca-live-dot ${activeBotState.running ? 'solid-white' : 'idle'}`} />
                                    {activeBotState.running ? 'TRANSMITIENDO EN VIVO' : 'EN ESPERA'}
                                </span>
                                <strong>{activeBotState.label || `Bot ${activeMonitorBot}`}</strong>
                                <span style={{ color: '#93C5FD', fontSize: 11.5 }}>
                                    {activeBotState.onbaseUser || ''}
                                </span>
                            </div>
                            <span style={{ fontSize: 11, color: '#CBD5E1' }}>Clic directo habilitado</span>
                        </div>

                        <div style={{ position: 'relative', background: '#020617', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {liveFrame ? (
                                <>
                                    <img
                                        src={liveFrame}
                                        alt="Pantalla OnBase en vivo"
                                        className="ca-screen-img studio"
                                        onMouseDown={handleImageClick}
                                        onContextMenu={(e) => e.preventDefault()}
                                        onDragStart={(e) => e.preventDefault()}
                                    />
                                    {clickPoint && (
                                        <div
                                            style={{
                                                position: 'absolute',
                                                left: `${clickPoint.x}px`,
                                                top: `${clickPoint.y}px`,
                                                width: 18,
                                                height: 18,
                                                borderRadius: '50%',
                                                backgroundColor: 'rgba(37, 99, 235, 0.78)',
                                                border: '2px solid #FFFFFF',
                                                transform: 'translate(-50%, -50%)',
                                                pointerEvents: 'none',
                                                boxShadow: '0 0 12px #60A5FA',
                                                zIndex: 10
                                            }}
                                        />
                                    )}
                                </>
                            ) : (
                                <div className="ca-screen-empty studio">
                                    <Monitor size={48} style={{ opacity: 0.4, color: '#60A5FA' }} />
                                    <div style={{ fontSize: 14, fontWeight: 700, color: '#E2E8F0' }}>
                                        Sin transmisión activa en {activeBotState.label || `Bot ${activeMonitorBot}`}
                                    </div>
                                    <div style={{ fontSize: 12, color: '#94A3B8', maxWidth: 380 }}>
                                        Cuando inicies un cargue o verificación en este Bot, aquí podrás ver OnBase en pantalla grande y controlarlo con clic y teclado.
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Barra de progreso de 7 pasos */}
                        <div className="ca-studio-steps-bar">
                            {automationSteps.map((step, idx) => {
                                const isDone = currentStepIndex > idx || currentStepIndex === automationSteps.length;
                                const isActive = currentStepIndex === idx && (automationLoading || automationError);
                                const cls = isDone ? 'done' : isActive ? (automationError ? 'error' : 'active') : '';
                                return (
                                    <span key={step.id} className={`ca-hud-chip ${cls}`} title={step.label}>
                                        {SHORT_STEP_LABELS[idx] || step.label}
                                        {isDone ? ' ✓' : isActive ? (automationError ? ' !' : ' ···') : ''}
                                    </span>
                                );
                            })}
                        </div>

                        {/* Panel de control remoto integrado */}
                        <div className="ca-remote-bar">
                            <input
                                type="text"
                                className="ca-remote-input"
                                placeholder={`Escribir en ${activeBotState.shortName || activeMonitorBot}...`}
                                value={manualText}
                                onChange={(e) => setManualText(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') sendManualText();
                                }}
                                disabled={isInteracting || !liveFrame}
                            />
                            <button
                                type="button"
                                className="ca-dock-btn-primary"
                                style={{ padding: '7px 12px' }}
                                disabled={isInteracting || !manualText || !liveFrame}
                                onClick={sendManualText}
                            >
                                <Send size={13} /> Enviar
                            </button>
                            {['Enter', 'Tab', 'Escape', 'Backspace'].map((k) => (
                                <button
                                    key={k}
                                    type="button"
                                    className="ca-remote-key"
                                    disabled={isInteracting || !liveFrame}
                                    onClick={() => sendManualKey(k)}
                                >
                                    {k === 'Backspace' ? 'Borrar' : k === 'Escape' ? 'Esc' : k}
                                </button>
                            ))}
                            <button
                                type="button"
                                className="ca-btn-outline-sm warn"
                                style={{ padding: '6px 10px' }}
                                disabled={isInteracting || unlockingBotKey === activeMonitorBot}
                                onClick={() => handleUnlockBot(activeMonitorBot)}
                            >
                                <Unlock size={12} /> Destrabar OnBase
                            </button>
                            <button
                                type="button"
                                className="ca-btn-outline-sm danger"
                                style={{ padding: '6px 10px' }}
                                disabled={isInteracting}
                                onClick={() => killAutomation(activeMonitorBot)}
                            >
                                <Square size={12} /> Detener Bot
                            </button>
                            {isAdmin && (
                                <button
                                    type="button"
                                    className="ca-btn-outline-sm danger"
                                    style={{ padding: '6px 10px', background: '#991B1B', color: '#FFFFFF', borderColor: '#CE1126' }}
                                    disabled={isInteracting}
                                    onClick={() => killAutomation('all')}
                                >
                                    Detener Todos
                                </button>
                            )}
                        </div>
                    </div>

                    {/* DERECHA 30%: TELEMETRÍA + CONSOLA EN VIVO */}
                    <div className="ca-studio-side">
                        <div className="ca-telemetry-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
                                    Telemetría · {activeBotState.shortName || activeMonitorBot}
                                </span>
                                <span style={{ fontSize: 16, fontWeight: 800, color: '#003893', fontVariantNumeric: 'tabular-nums' }}>
                                    {pct}%
                                </span>
                            </div>
                            <div style={{ fontSize: 22, fontWeight: 800, color: '#0C2146', fontVariantNumeric: 'tabular-nums' }}>
                                {activeBotState.processedDocs || 0} / {activeBotState.totalDocs || 0} docs
                            </div>
                            <div className="ca-progress-track light">
                                <div className="ca-progress-fill light-bg" style={{ width: `${pct}%` }} />
                            </div>
                            <div style={{ fontSize: 11.5, color: '#334155', display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                                {activeBotState.isBlocked ? (
                                    <AlertTriangle size={14} style={{ color: '#CE1126', flexShrink: 0, marginTop: 1 }} />
                                ) : (
                                    <FileText size={14} style={{ color: '#003893', flexShrink: 0, marginTop: 1 }} />
                                )}
                                <span style={{ wordBreak: 'break-word' }}>
                                    {activeBotState.currentDocName || stepSummary}
                                </span>
                            </div>
                        </div>

                        <div className="ca-console-wrap" style={{ flex: 1 }}>
                            <div className="ca-console-head">
                                <span>Consola en Vivo · {activeBotState.shortName || activeMonitorBot}</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <button
                                        type="button"
                                        className={`ca-console-btn ${logFilter === 'all' ? 'active' : ''}`}
                                        onClick={() => setLogFilter('all')}
                                    >
                                        Todos
                                    </button>
                                    <button
                                        type="button"
                                        className={`ca-console-btn ${logFilter === 'errors' ? 'active' : ''}`}
                                        onClick={() => setLogFilter('errors')}
                                    >
                                        Solo errores
                                    </button>
                                    <button
                                        type="button"
                                        className="ca-console-btn"
                                        onClick={handleCopyLogs}
                                        title="Copiar logs"
                                    >
                                        <Copy size={10} /> {copiedLogs ? 'OK' : 'Copiar'}
                                    </button>
                                </div>
                            </div>
                            <div className="ca-console-body studio" ref={consoleRef}>
                                {filteredLogs.length > 0 ? (
                                    filteredLogs.map((log, i) => (
                                        <div key={i} className={`ca-log-line ${classifyLog(log)}`}>
                                            &gt; {log}
                                        </div>
                                    ))
                                ) : (
                                    <div style={{ color: '#64748B' }}>
                                        {logFilter === 'errors' ? 'Sin errores registrados.' : 'Esperando ejecución del bot...'}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
