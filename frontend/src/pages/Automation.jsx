import { useState, useEffect } from 'react';
import axios from 'axios';
import { Play, CheckCircle, AlertCircle, Monitor, Globe, FileInput, Settings, ListTree } from 'lucide-react';
import ProcessFlow from '../components/ProcessFlow';

function Automation() {
    const [activeTab, setActiveTab] = useState('web'); // 'web' or 'unity'
    const [viewMode, setViewMode] = useState('visual'); // 'visual' (screenshot/logs) or 'workflow' (flowchart)
    
    // Web State
    const [url, setUrl] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    
    // Unity State
    const [unityData, setUnityData] = useState({
        asunto: '',
        remitente: '',
        tipo: 'Entrante'
    });

    const [logs, setLogs] = useState([]);
    const [screenshot, setScreenshot] = useState(null);
    const [liveFrame, setLiveFrame] = useState(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [manualText, setManualText] = useState('');
    const [isInteracting, setIsInteracting] = useState(false);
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

            console.log(`[AUTOMATION-CLICK] Viewport (${x}, ${y})`);

            try {
                const token = localStorage.getItem('token');
                await axios.post('/api/automation/click', { x, y, button: e.button === 2 ? 'right' : 'left' }, {
                    headers: { Authorization: `Bearer ${token}` }
                });
            } catch (err) {
                console.error('Manual click failed:', err);
            }
        }
        setIsInteracting(false);
    };

    const sendManualText = async () => {
        if (!manualText || isInteracting) return;
        setIsInteracting(true);
        try {
            const token = localStorage.getItem('token');
            await axios.post('/api/automation/type', { text: manualText }, {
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
            await axios.post('/api/automation/press-key', { key }, {
                headers: { Authorization: `Bearer ${token}` }
            });
        } catch (err) {
            alert('Error al enviar tecla: ' + (err.response?.data?.error || err.message));
        } finally {
            setIsInteracting(false);
        }
    };

    const killAutomation = async () => {
        if (!window.confirm('¿Seguro que deseas forzar el cierre de la automatización activa?')) return;
        setIsInteracting(true);
        try {
            const token = localStorage.getItem('token');
            await axios.post('/api/automation/kill', {}, {
                headers: { Authorization: `Bearer ${token}` }
            });
            alert('Automatización finalizada por el usuario.');
        } catch (err) {
            alert('Error al detener: ' + (err.response?.data?.error || err.message));
        } finally {
            setIsInteracting(false);
        }
    };

    // Load settings on mount
    useEffect(() => {
        const fetchSettings = async () => {
            try {
                const keys = ['onbase_url', 'onbase_user', 'onbase_pass'];
                const values = await Promise.all(keys.map(k => 
                    axios.get(`/api/settings/${k}`).then(r => r.data.value)
                ));
                
                if (values[0]) setUrl(values[0]);
                if (values[1]) setUsername(values[1]);
                if (values[2]) setPassword(values[2]);
            } catch (err) {
                console.error("Error loading automation settings:", err);
            }
        };
        fetchSettings();
    }, []);

    const handleSaveSettings = async () => {
        setSaving(true);
        try {
            await Promise.all([
                axios.post('/api/settings', { key: 'onbase_url', value: url }),
                axios.post('/api/settings', { key: 'onbase_user', value: username }),
                axios.post('/api/settings', { key: 'onbase_pass', value: password })
            ]);
            alert("Configuración guardada exitosamente");
        } catch (err) {
            console.error("Error saving settings:", err);
            alert("Error al guardar la configuración");
        } finally {
            setSaving(false);
        }
    };

    const handleRunWeb = async () => {
        if (!url) return alert("Por favor ingresa una URL");
        setLoading(true);
        setError('');
        setLogs(['Iniciando automatización Web...', 'Conectando con Puppeteer...']);
        setScreenshot(null);
        setLiveFrame(null);

        try {
            const token = localStorage.getItem('token');
            const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
            const res = await axios.post('/api/automation/execute', { 
                url, username, password
            }, { headers: authHeaders });

            if (res.data?.logs) setLogs(res.data.logs);

            const pollInterval = setInterval(async () => {
                try {
                    const statusRes = await axios.get('/api/automation/status', { headers: authHeaders });
                    const st = statusRes.data;
                    if (st.logs) setLogs(st.logs);
                    if (st.hasFrame) setLiveFrame(`/api/automation/frame?t=${Date.now()}&token=${token}`);
                    if (st.screenshot) setScreenshot(st.screenshot);
                    if (st.error) setError(st.error);

                    if (!st.running) {
                        clearInterval(pollInterval);
                        setLoading(false);
                    }
                } catch (e) {}
            }, 1500);
        } catch (err) {
            setError(err.response?.data?.error || 'Error en automatización Web');
            setLogs(prev => [...prev, 'Error: Fallo en la automatización.']);
            setLoading(false);
        }
    };

    const handleRunUnity = async () => {
        setLoading(true);
        setError('');
        setLogs(['Iniciando automatización Unity (Escritorio)...', 'Verificando proceso OnBase...']);
        
        try {
            const res = await axios.post('/api/automation/unity-execute', { 
                action: 'radicacion_correspondencia',
                data: unityData
            });
            setLogs(prev => [...prev, ...res.data.logs, 'Comandos enviados a Unity.']);
        } catch (err) {
            setError(err.response?.data?.error || 'Error en automatización Unity');
            setLogs(prev => [...prev, 'Error: No se pudo interactuar con Unity.']);
        } finally {
            setLoading(false);
        }
    };

    const webSteps = [
        { title: 'Navegación', description: 'Abrir URL de OnBase Web Client.' },
        { title: 'Autenticación', description: 'Credenciales del sistema.' },
        { title: 'Menú Grid', description: 'Apertura del lanzador de apps.' },
        { title: 'Nuevo Formulario', description: 'Opción de ingreso documental.' },
        { title: 'Filtrar SGDEA', description: 'Selección de proceso SENA.' },
        { title: 'Indexación', description: 'Cargue automático de metadatos.' },
        { title: 'Importar Archivo', description: 'Cargue físico del documento.' },
        { title: 'Finalizar', description: 'Guardado de cambios en BD.' }
    ];

    const unitySteps = [
        { title: 'Detección', description: 'Búsqueda del proceso OnBase.' },
        { title: 'Activación', description: 'Enfoque de ventana Unity.' },
        { title: 'Navegación', description: 'Atajo Alt+F+N.' },
        { title: 'Diligenciamiento', description: 'Escritura de campos remota.' }
    ];

    const getCurrentStep = () => {
        if (!loading && logs.length === 0) return -1;
        const lastLog = logs[logs.length - 1] || '';
        
        if (activeTab === 'web') {
            if (lastLog.includes('Navigating')) return 0;
            if (lastLog.includes('login fields')) return 1;
            if (lastLog.includes('menu icon')) return 2;
            if (lastLog.includes('Nuevo formulario')) return 3;
            if (lastLog.includes('Filtering for')) return 4;
            if (lastLog.includes('keywords')) return 5;
            if (lastLog.includes('Importar')) return 6;
            if (lastLog.includes('saved successfully')) return 7;
            return loading ? 0 : -1;
        } else {
            if (lastLog.includes('Verificando')) return 0;
            if (lastLog.includes('Generando script')) return 1;
            if (lastLog.includes('Alt+F')) return 2;
            if (lastLog.includes('Resultado')) return 3;
            return loading ? 0 : -1;
        }
    }

    return (
        <div className="automation-container">
            <div className="module-hero">
                <div className="module-hero-inner">
                    <div style={{ minWidth: 0 }}>
                        <h1 style={{ margin: 0, color: '#FFFFFF', fontSize: '22px', fontWeight: 800 }}>
                            Módulo de Automatización
                        </h1>
                        <p style={{ margin: '4px 0 0', color: 'rgba(226, 232, 240, 0.88)', fontSize: '12.5px' }}>
                            Ejecución de flujos automáticos en Web Client y Unity Desktop.
                        </p>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', background: 'rgba(255,255,255,0.12)', padding: '4px', borderRadius: '9px', border: '1px solid rgba(255,255,255,0.2)' }}>
                        <button 
                            type="button"
                            onClick={() => setActiveTab('web')}
                            style={{ padding: '7px 14px', borderRadius: '7px', border: 'none', display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer', fontSize: '12px', fontWeight: 700, background: activeTab === 'web' ? '#FFFFFF' : 'transparent', color: activeTab === 'web' ? '#0C2146' : '#FFFFFF' }}
                        >
                            <Globe size={14} /> Web Client
                        </button>
                        <button 
                            type="button"
                            onClick={() => setActiveTab('unity')}
                            style={{ padding: '7px 14px', borderRadius: '7px', border: 'none', display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer', fontSize: '12px', fontWeight: 700, background: activeTab === 'unity' ? '#FFFFFF' : 'transparent', color: activeTab === 'unity' ? '#0C2146' : '#FFFFFF' }}
                        >
                            <Monitor size={14} /> Unity Desktop
                        </button>
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginBottom: '14px' }}>
                
                <div style={{ display: 'flex', gap: '5px', border: '1px solid #ddd', padding: '3px', borderRadius: '8px' }}>
                    <button 
                        onClick={() => setViewMode('visual')}
                        className={`btn ${viewMode === 'visual' ? 'btn-secondary' : ''}`}
                        style={{ padding: '6px 12px', borderRadius: '6px', fontSize: '12px', border: 'none' }}
                    > Visual </button>
                    <button 
                        onClick={() => setViewMode('workflow')}
                        className={`btn ${viewMode === 'workflow' ? 'btn-secondary' : ''}`}
                        style={{ padding: '6px 12px', borderRadius: '6px', fontSize: '12px', border: 'none' }}
                    > <ListTree size={14} style={{ verticalAlign: 'middle' }} /> Flujo </button>
                </div>
            </div>

            <div className="workspace" style={{ display: 'flex', gap: '20px' }}>
                <div style={{ flex: '1' }}>
                    {activeTab === 'web' ? (
                        <div className="card">
                            <h3>OnBase Web Automation</h3>
                            <div className="form-group">
                                <label>URL de Inicio</label>
                                <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://..." style={{ width: '100%', marginBottom: '10px' }} />
                                <div style={{ display: 'flex', gap: '10px' }}>
                                    <input type="text" value={username} onChange={e => setUsername(e.target.value)} placeholder="Usuario" style={{ flex: 1 }} />
                                    <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Contraseña" style={{ flex: 1 }} />
                                </div>
                                <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                                    <button 
                                        className="btn btn-secondary" 
                                        onClick={handleSaveSettings} 
                                        disabled={saving} 
                                        style={{ flex: 1, padding: '8px', fontSize: '13px' }}
                                    >
                                        {saving ? 'Guardando...' : '💾 Guardar Configuración'}
                                    </button>
                                    <button 
                                        className="btn btn-primary" 
                                        onClick={handleRunWeb} 
                                        disabled={loading} 
                                        style={{ flex: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                                    >
                                        {loading ? 'Procesando...' : <><Play size={18} /> Iniciar Flujo Web</>}
                                    </button>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="card">
                            <h3>Radicación de Correspondencia (Unity)</h3>
                            <div className="form-group">
                                <label>Asunto / Descripción</label>
                                <input 
                                    type="text" 
                                    value={unityData.asunto} 
                                    onChange={e => setUnityData({...unityData, asunto: e.target.value})} 
                                    placeholder="Ej: Solicitud de información" 
                                    style={{ width: '100%', marginBottom: '10px' }} 
                                />
                                <label>Remitente</label>
                                <input 
                                    type="text" 
                                    value={unityData.remitente} 
                                    onChange={e => setUnityData({...unityData, remitente: e.target.value})} 
                                    placeholder="Nombre o ID del remitente" 
                                    style={{ width: '100%', marginBottom: '10px' }} 
                                />
                                <label>Tipo de Correspondencia</label>
                                <select 
                                    value={unityData.tipo} 
                                    onChange={e => setUnityData({...unityData, tipo: e.target.value})} 
                                    style={{ width: '100%', marginBottom: '15px', padding: '8px' }}
                                >
                                    <option>Entrante</option>
                                    <option>Saliente</option>
                                    <option>Interna</option>
                                </select>
                                <button className="btn btn-primary" onClick={handleRunUnity} disabled={loading} style={{ width: '100%' }}>
                                    {loading ? 'Ejecutando script...' : <><FileInput size={18} /> Radicar en Unity</>}
                                </button>
                                <small style={{ display: 'block', marginTop: '10px', color: '#666' }}>
                                    Asegúrese de que OnBase Unity esté abierto en la pantalla de Radicación.
                                </small>
                            </div>
                        </div>
                    )}

                    <div className="card" style={{ marginTop: '20px' }}>
                        <h3>Logs de Ejecución</h3>
                        <div style={{ background: '#1e1e1e', color: '#0f0', padding: '10px', borderRadius: '4px', height: '200px', overflowY: 'auto', fontFamily: 'monospace', fontSize: '13px' }}>
                            {logs.map((log, i) => <div key={i}>&gt; {log}</div>)}
                            {loading && <div className="blink">&gt; _</div>}
                        </div>
                        {error && <div style={{ color: 'red', marginTop: '10px', fontSize: '14px' }}><AlertCircle size={16} inline /> {error}</div>}
                    </div>
                </div>

                <div style={{ flex: '1' }}>
                    <div className="card" style={{ height: '100%', minHeight: '400px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                           <h3>{viewMode === 'visual' ? (activeTab === 'web' ? 'Vista en Vivo' : 'Vigilancia Unity') : 'Diagrama de Flujo'}</h3>
                           {loading && <div style={{ fontSize: '12px', color: '#3b82f6', fontWeight: 'bold' }}>EJECUTANDO...</div>}
                        </div>

                        {viewMode === 'workflow' ? (
                            <div style={{ background: '#f9fafb', borderRadius: '12px', height: 'calc(100% - 40px)', overflowY: 'auto' }}>
                                <ProcessFlow 
                                    steps={activeTab === 'web' ? webSteps : unitySteps} 
                                    currentStep={getCurrentStep()} 
                                />
                            </div>
                        ) : activeTab === 'web' ? (
                            liveFrame ? (
                                <div style={{ border: '2px solid #000', borderRadius: '8px', overflow: 'hidden', background: '#000', position: 'relative' }}>
                                    <img 
                                        src={liveFrame} 
                                        alt="Live Stream" 
                                        onMouseDown={handleImageClick}
                                        onContextMenu={(e) => e.preventDefault()}
                                        onDragStart={(e) => e.preventDefault()}
                                        style={{ width: '100%', display: 'block', cursor: isInteracting ? 'wait' : 'crosshair' }} 
                                    />
                                    {clickPoint && (
                                        <div style={{
                                            position: 'absolute',
                                            left: `${clickPoint.x}px`,
                                            top: `${clickPoint.y}px`,
                                            width: '16px',
                                            height: '16px',
                                            borderRadius: '50%',
                                            backgroundColor: 'rgba(255, 0, 0, 0.8)',
                                            border: '2px solid #fff',
                                            transform: 'translate(-50%, -50%)',
                                            pointerEvents: 'none',
                                            boxShadow: '0 0 10px red',
                                            zIndex: 10
                                        }} />
                                    )}
                                    <div style={{ background: '#ff0000', color: '#fff', fontSize: '10px', padding: '4px 8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <span>LIVE — OnBase Web (Haz clic en la imagen para interactuar)</span>
                                    </div>
                                    {/* Manual controls panel */}
                                    <div style={{ padding: '10px', background: '#1a1a1a', borderTop: '1px solid #333', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        <div style={{ display: 'flex', gap: '6px' }}>
                                            <input 
                                                type="text" 
                                                placeholder="Texto para enviar a OnBase..." 
                                                value={manualText}
                                                onChange={e => setManualText(e.target.value)}
                                                onKeyDown={e => { if (e.key === 'Enter') sendManualText(); }}
                                                disabled={isInteracting}
                                                style={{ flex: 1, padding: '6px 10px', borderRadius: '4px', border: '1px solid #444', background: '#333', color: '#fff', fontSize: '12px' }}
                                            />
                                            <button onClick={sendManualText} disabled={isInteracting || !manualText} style={{ background: '#003893', color: '#fff', border: 'none', borderRadius: '4px', padding: '6px 12px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>Enviar</button>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                                            <div style={{ display: 'flex', gap: '4px' }}>
                                                {['Enter', 'Tab', 'Escape', 'Backspace'].map(k => (
                                                    <button key={k} onClick={() => sendManualKey(k)} disabled={isInteracting} style={{ background: '#2a2a2a', color: '#eee', border: '1px solid #444', borderRadius: '4px', padding: '4px 8px', fontSize: '11px', fontWeight: '600', cursor: 'pointer' }}>
                                                        {k === 'Backspace' ? 'Borrar' : k === 'Escape' ? 'Esc' : k}
                                                    </button>
                                                ))}
                                            </div>
                                            <button onClick={killAutomation} disabled={isInteracting} style={{ background: '#d32f2f', color: '#fff', border: 'none', borderRadius: '4px', padding: '4px 10px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer' }}>Forzar Cierre</button>
                                        </div>
                                    </div>
                                </div>
                            ) : screenshot ? (
                                <div>
                                    <img src={screenshot} alt="Visual Result" style={{ width: '100%', border: '1px solid #ddd' }} />
                                    <div style={{ background: '#666', color: '#fff', fontSize: '10px', padding: '2px 8px' }}>CAPTURA FINAL</div>
                                </div>
                            ) : (
                                <div style={{ height: '300px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5f5f5', border: '2px dashed #ddd', color: '#999' }}>
                                    {loading ? 'Cargando video en vivo...' : 'Esperando ejecución...'}
                                </div>
                            )
                        ) : (
                            <div style={{ padding: '20px', textAlign: 'center', color: '#666' }}>
                                <Monitor size={48} style={{ marginBottom: '10px', opacity: 0.5 }} />
                                <p>La automatización Unity se ejecuta directamente en su escritorio.</p>
                                <p style={{ fontSize: '12px' }}>Revise los logs para confirmar el estado de las pulsaciones de teclado.</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default Automation;
