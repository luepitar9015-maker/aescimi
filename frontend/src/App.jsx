import { useState, useEffect, lazy, Suspense, Component } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { LogOut, FileText, User, Settings as SettingsIcon, FolderKanban, Database, Play, Network, Folder, Cloud, Globe, Shield, FileSpreadsheet, Upload, BarChart2, Server, FileDown, Menu, X, Home, Zap, PanelLeftClose, PanelLeftOpen, ChevronRight, Search, Moon, Sun } from 'lucide-react';
import AIChatBot from './components/AIChatBot'; // IA Assistant
import InventoryPdfModal from './components/InventoryPdfModal';
import ToastProvider from './components/ToastProvider';
import CommandPalette from './components/CommandPalette';
import './App.css';

// Auto-recuperación global ante chunks desactualizados tras un despliegue (cooldown 15s)
const CHUNK_RELOAD_KEY = 'sena_chunk_reload_ts';
const tryChunkAutoReload = () => {
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (now - last > 15000) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
      window.location.reload();
      return true;
    }
  } catch {}
  return false;
};

if (typeof window !== 'undefined' && !window.__senaPreloadErrorHooked) {
  window.__senaPreloadErrorHooked = true;
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    tryChunkAutoReload();
  });
}

// Lazy loaded page components con auto-recuperación ante actualizaciones de versión (chunk hash)
const lazyWithRetry = (importer) =>
  lazy(async () => {
    try {
      const mod = await importer();
      return mod;
    } catch (err) {
      if (tryChunkAutoReload()) {
        return new Promise(() => {});
      }
      throw err;
    }
  });

class ModuleErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'No se pudo cargar este módulo.' };
  }
  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          maxWidth: 520,
          margin: '48px auto',
          background: '#FFFFFF',
          border: '1px solid #CBD5E1',
          borderTop: '4px solid #003893',
          borderRadius: 14,
          padding: '28px 24px',
          textAlign: 'center',
          boxShadow: '0 8px 24px -8px rgba(12,33,70,0.16)'
        }}>
          <h3 style={{ margin: '0 0 8px', color: '#0C2146', fontSize: 17, fontWeight: 800 }}>
            Actualización disponible del módulo
          </h3>
          <p style={{ margin: '0 0 18px', color: '#475569', fontSize: 13 }}>
            El navegador conservaba una versión anterior de este módulo. Recárguelo para continuar normalmente.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              background: '#003893',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 9,
              padding: '9px 18px',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Recargar Módulo
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const CreationModule = lazyWithRetry(() => import('./pages/CreationModule'));
const ExpedienteCreation = lazyWithRetry(() => import('./pages/ExpedienteCreation'));
const UsersManagement = lazyWithRetry(() => import('./pages/UsersManagement'));
const Automation = lazyWithRetry(() => import('./pages/Automation'));
const DocumentManagement = lazyWithRetry(() => import('./pages/DocumentManagement'));
const BatchClassification = lazyWithRetry(() => import('./pages/BatchClassification'));
const DocumentQuery = lazyWithRetry(() => import('./pages/DocumentQuery'));
const CargueAes = lazyWithRetry(() => import('./pages/CargueAes'));
const OneDriveSettings = lazyWithRetry(() => import('./pages/OneDriveSettings'));
const AesSettings = lazyWithRetry(() => import('./pages/AesSettings'));
const PermissionsManagement = lazyWithRetry(() => import('./pages/PermissionsManagement'));
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard'));
const TRDQuery = lazyWithRetry(() => import('./pages/TRDQuery'));
const SuperuserModule = lazyWithRetry(() => import('./pages/SuperuserModule'));
const ExploradorDocumental = lazyWithRetry(() => import('./pages/ExploradorDocumental'));
const Formatos = lazyWithRetry(() => import('./pages/Formatos'));
const ComunicacionesProducidas = lazyWithRetry(() => import('./pages/ComunicacionesProducidas'));
const DesercionesModule = lazyWithRetry(() => import('./pages/DesercionesModule'));
const SeguimientoExpedientes = lazyWithRetry(() => import('./pages/SeguimientoExpedientes'));
const InteractivePresentation = lazyWithRetry(() => import('./pages/InteractivePresentation'));
const HistoriasAcademicasCorreo = lazyWithRetry(() => import('./pages/HistoriasAcademicasCorreo'));
const AsignacionExpedientes = lazyWithRetry(() => import('./pages/AsignacionExpedientes'));
const SecurityCenter = lazyWithRetry(() => import('./pages/SecurityCenter'));

// --- Global Axios Interceptors ---
axios.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      if (!config.headers) {
          config.headers = {};
      }
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 403 && error.response.data?.licenseExpired) {
      if (window.location.pathname !== '/login') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
      return Promise.reject(error);
    }
    if (error.response && error.response.status === 401) {
      console.warn('Axios Interceptor: 401 detectado, expulsando al usuario...');
      
      // Permitir reintentos fallidos en login (credenciales incorrectas) sin expulsar infinitamente
      if (window.location.pathname !== '/login') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        
        // Forzar redireccionamiento agresivo.
        setTimeout(() => {
            window.location.href = "/login";
        }, 100);
      }
    }
    return Promise.reject(error);
  }
);

// --- Components ---

// Login Component
function Login() {
  const [doc, setDoc] = useState('');
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [requirePasswordChange, setRequirePasswordChange] = useState(false);
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [tempToken, setTempToken] = useState(null);
  const [showPass, setShowPass] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState(null);

  useEffect(() => {
    axios.get('/api/license/status')
      .then(res => setLicenseStatus(res.data))
      .catch(() => {});
  }, []);

  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await axios.post('/api/auth/login', {
        document_no: doc,
        password: pass
      });
      
      if (res.data.user.mustChangePassword) {
         setTempToken(res.data.token);
         setRequirePasswordChange(true);
         setError('Por seguridad, debe crear una nueva contraseña.');
         return;
      }

      localStorage.setItem('token', res.data.token);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      if (licenseStatus && !licenseStatus.valid && res.data.user.role === 'superadmin') {
        navigate('/superuser');
      } else if (res.data.user.role === 'instructor_fuid') {
        navigate('/formatos');
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      console.error("Login error:", err);
      if (err.response) {
        setError(err.response.data.error || 'Error de autenticación');
      } else if (err.request) {
        setError('Error de conexión con el servidor. Verifique que el backend esté corriendo.');
      } else {
        setError('Error al procesar la solicitud.');
      }
    }
  };

  const handleChangePassword = async (e) => {
      e.preventDefault();
      if (newPass !== confirmPass) {
          setError('Las contraseñas no coinciden');
          return;
      }
      try {
          await axios.post('/api/users/change-password', { password: newPass }, {
              headers: { Authorization: `Bearer ${tempToken}` }
          });
          alert("Contraseña actualizada exitosamente. Ingrese con su nueva contraseña.");
          setRequirePasswordChange(false);
          setPass('');
          setNewPass('');
          setConfirmPass('');
          setError('');
      } catch (err) {
          setError(err.response?.data?.error || 'Error al cambiar la contraseña');
      }
  };

  // ── Cambio de contraseña obligatorio ─────────────────────────────────────
  if (requirePasswordChange) {
    return (
      <div className="login-wrapper" style={styles.wrapper}>
        <div className="login-left-panel" style={styles.leftPanel}>
          <div className="brand-accent-bar" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4 }} />
          <BrandPanel />
        </div>
        <div className="login-right-panel" style={styles.rightPanel}>
          <div className="login-form-box" style={styles.formBox}>
            <div style={styles.formHeader}>
              <span style={{ fontSize: 32 }}>🔑</span>
              <h2 style={styles.formTitle}>Cambio de Contraseña</h2>
              <p style={styles.formSubtitle}>Por seguridad, cree una nueva contraseña para continuar.</p>
            </div>
            <form onSubmit={handleChangePassword} style={{ width: '100%' }}>
              <div style={styles.field}>
                <label style={styles.label}>Nueva Contraseña</label>
                <input style={styles.input} type="password" value={newPass}
                  onChange={e => setNewPass(e.target.value)} required placeholder="Mínimo 6 caracteres" minLength={6} />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Confirmar Contraseña</label>
                <input style={styles.input} type="password" value={confirmPass}
                  onChange={e => setConfirmPass(e.target.value)} required placeholder="Repita la nueva contraseña" minLength={6} />
              </div>
              {error && <p style={styles.errorBox}>{error}</p>}
              <button type="submit" style={styles.btnPrimary}>Actualizar Contraseña</button>
              <button type="button" style={styles.btnSecondary}
                onClick={() => { setRequirePasswordChange(false); setError(''); setPass(''); }}>
                Cancelar
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ── Login principal ───────────────────────────────────────────────────────
  return (
    <div className="login-wrapper" style={styles.wrapper}>
      {/* Panel izquierdo — Branding */}
      <div className="login-left-panel" style={styles.leftPanel}>
        <div className="brand-accent-bar" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4 }} />
        <BrandPanel />
      </div>

      {/* Panel derecho — Formulario */}
      <div className="login-right-panel" style={styles.rightPanel}>
        <div className="login-form-box" style={styles.formBox}>
          <div style={styles.formHeader}>
            <h2 style={styles.formTitle}>Iniciar Sesión</h2>
            <p style={styles.formSubtitle}>Ingresa tus credenciales institucionales</p>
          </div>

          <form onSubmit={handleLogin} style={{ width: '100%' }}>
            <div style={styles.field}>
              <label style={styles.label}>Usuario (Documento o Correo)</label>
              <input
                id="login-doc"
                style={styles.input}
                type="text"
                value={doc}
                onChange={e => setDoc(e.target.value)}
                required
                placeholder="Ingrese su documento o correo electrónico"
                autoComplete="username"
              />
            </div>

            <div style={styles.field}>
              <label style={styles.label}>Contraseña</label>
              <div style={{ position: 'relative' }}>
                <input
                  id="login-pass"
                  style={{ ...styles.input, paddingRight: '44px' }}
                  type={showPass ? 'text' : 'password'}
                  value={pass}
                  onChange={e => setPass(e.target.value)}
                  required
                  placeholder="Ingrese su contraseña"
                  autoComplete="current-password"
                />
                <button type="button"
                  onClick={() => setShowPass(s => !s)}
                  style={styles.eyeBtn}
                  title={showPass ? 'Ocultar' : 'Mostrar'}
                >
                  {showPass ? '🙈' : '👁️'}
                </button>
              </div>
            </div>

            {error && <p style={styles.errorBox}>{error}</p>}

            <button type="submit" style={styles.btnPrimary}>
              Ingresar al Sistema
            </button>
            <p style={styles.creditBelowBtn}>
              Elaborado por Estrategia 180 - Luis Parada
            </p>
          </form>

          {licenseStatus && !licenseStatus.valid && (
            <div style={{ width: '100%', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px', marginTop: '14px', textAlign: 'center' }}>
              <div style={{ color: '#dc2626', fontWeight: '800', fontSize: '13px', marginBottom: '4px' }}>
                🔒 LICENCIA DEL SISTEMA VENCIDA
              </div>
              <div style={{ color: '#7f1d1d', fontSize: '12px', fontWeight: '600' }}>
                Debe ingresar con el Superusuario para activarlo.
              </div>
            </div>
          )}

          <p style={styles.footerNote}>
            Sistema de uso institucional — Acceso restringido
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Panel de branding izquierdo (Zafiro & Cian Digital) ─────────────────────
function BrandPanel() {
  return (
    <div className="login-brand" style={styles.brand}>
      <div className="login-decor-circle" style={styles.circle1} />
      <div className="login-decor-circle" style={styles.circle2} />

      <div style={styles.brandContent}>
        {/* Escudo hexagonal orbital Zafiro-Cian con ícono de carpeta automatizada */}
        <div className="login-brand-icon" style={styles.brandIcon}>
          <svg width="168" height="168" viewBox="0 0 180 180" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="loginHexGrad" x1="22" y1="18" x2="158" y2="162" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#38BDF8" />
                <stop offset="52%" stopColor="#0EA5E9" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
              <radialGradient id="loginHexFill" cx="50%" cy="45%" r="55%">
                <stop offset="0%" stopColor="rgba(56, 189, 248, 0.18)" />
                <stop offset="100%" stopColor="rgba(14, 165, 233, 0.04)" />
              </radialGradient>
            </defs>
            {/* Halo orbital exterior */}
            <circle cx="90" cy="90" r="80" stroke="rgba(56, 189, 248, 0.2)" strokeWidth="2" strokeDasharray="6 7" />
            <circle cx="90" cy="10" r="3.5" fill="#38BDF8" />
            <circle cx="159" cy="130" r="3" fill="#0EA5E9" />
            <circle cx="21" cy="130" r="3" fill="#1D4ED8" />

            {/* Escudo hexagonal tecnológico */}
            <polygon
              points="90,22 149,56 149,124 90,158 31,124 31,56"
              fill="url(#loginHexFill)"
              stroke="url(#loginHexGrad)"
              strokeWidth="4.2"
              strokeLinejoin="round"
            />
            <polygon
              points="90,31 141,60.5 141,119.5 90,149 39,119.5 39,60.5"
              fill="none"
              stroke="rgba(186, 230, 253, 0.16)"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />

            {/* Carpeta digital con trazas de automatización */}
            <g transform="translate(52, 56)">
              <path
                d="M6 12C6 7.58 9.58 4 14 4h14l7 8h27c4.42 0 8 3.58 8 8v34c0 4.42-3.58 8-8 8H14c-4.42 0-8-3.58-8-8V12z"
                stroke="#FFFFFF"
                strokeWidth="3.5"
                strokeLinejoin="round"
              />
              <path d="M22 36h12l5-7h15" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M22 46h20l4-4h8" stroke="#BAE6FD" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="57" cy="29" r="3.2" fill="#38BDF8" />
              <circle cx="57" cy="42" r="3" fill="#FFFFFF" />
              <circle cx="22" cy="36" r="2.5" fill="#FFFFFF" />
            </g>
          </svg>
        </div>

        {/* Divisor de pulso luminoso Zafiro-Cian */}
        <div className="login-brand-divider" style={styles.brandDivider}>
          <span style={{ flex: 1, height: '2px', borderRadius: '999px', background: 'linear-gradient(90deg, transparent, #0EA5E9)' }} />
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#38BDF8', boxShadow: '0 0 10px rgba(56, 189, 248, 0.9)', flexShrink: 0 }} />
          <span style={{ flex: 1, height: '2px', borderRadius: '999px', background: 'linear-gradient(90deg, #0EA5E9, transparent)' }} />
        </div>

        <h1 className="login-brand-title" style={styles.brandTitle}>
          AUTOMATIZADOR DE<br />GESTIÓN DOCUMENTAL
        </h1>
        <p className="login-brand-desc" style={styles.brandDesc}>
          Plataforma Inteligente de Archivo Electrónico y Control Documental
        </p>

        <div className="login-badges" style={styles.badges}>
          {['Expedientes', 'Automatización', 'Control y FUID'].map(b => (
            <span key={b} style={styles.badge}>{b}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Estilos en objeto (sin dependencia de CSS externo) ────────────────────────
const styles = {
  wrapper: {
    display: 'flex',
    minHeight: '100vh',
    fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
  },
  leftPanel: {
    flex: '1 1 50%',
    background: 'radial-gradient(circle at 50% 42%, #132D5E 0%, #0C2146 68%, #081733 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
    minHeight: '100vh',
  },
  brand: {
    position: 'relative',
    zIndex: 1,
    color: 'white',
    padding: '44px 36px',
    maxWidth: '500px',
    textAlign: 'center',
  },
  brandContent: { position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'center' },
  brandIcon: { marginBottom: '20px', display: 'flex', justifyContent: 'center' },
  brandDivider: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    width: '132px',
    height: '10px',
    marginBottom: '20px',
  },
  brandTitle: {
    fontSize: '30px',
    fontWeight: '800',
    lineHeight: '1.2',
    letterSpacing: '0.4px',
    color: '#ffffff',
    margin: '0 0 14px',
  },
  brandDesc: {
    fontSize: '14.5px',
    lineHeight: '1.6',
    color: 'rgba(226, 232, 240, 0.85)',
    margin: '0 0 28px',
    maxWidth: '380px',
  },
  badges: { display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' },
  badge: {
    background: 'rgba(14, 165, 233, 0.12)',
    border: '1px solid rgba(56, 189, 248, 0.34)',
    color: '#F0F9FF',
    fontSize: '12px',
    fontWeight: '600',
    padding: '5px 14px',
    borderRadius: '999px',
  },
  circle1: {
    position: 'absolute', top: '-90px', right: '-90px',
    width: '320px', height: '320px', borderRadius: '50%',
    background: 'rgba(56, 189, 248, 0.06)',
  },
  circle2: {
    position: 'absolute', bottom: '-120px', left: '-70px',
    width: '380px', height: '380px', borderRadius: '50%',
    background: 'rgba(0,56,147,0.14)',
  },
  rightPanel: {
    flex: '1 1 50%',
    background: '#F4F6FA',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px 24px',
    minHeight: '100vh',
    boxSizing: 'border-box',
  },
  formBox: {
    width: '100%',
    maxWidth: '410px',
    background: '#ffffff',
    borderRadius: '16px',
    border: '1px solid #E2E8F0',
    padding: '40px 36px',
    boxShadow: '0 10px 35px -10px rgba(12, 33, 70, 0.12)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    boxSizing: 'border-box',
  },
  formHeader: { textAlign: 'center', marginBottom: '26px' },
  formTitle: {
    fontSize: '26px', fontWeight: '800', color: '#0C2146', margin: '0 0 6px',
  },
  formSubtitle: { fontSize: '14px', color: '#64748B', margin: 0 },
  field: { width: '100%', marginBottom: '16px' },
  label: {
    display: 'block', fontSize: '13px', fontWeight: '600',
    color: '#334155', marginBottom: '6px',
  },
  input: {
    width: '100%', padding: '11px 14px', fontSize: '14px',
    border: '1.5px solid #CBD5E1', borderRadius: '10px',
    outline: 'none', transition: 'border-color 0.2s',
    boxSizing: 'border-box', color: '#0F172A', background: '#F8FAFC',
  },
  eyeBtn: {
    position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)',
    background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', padding: '4px',
  },
  errorBox: {
    width: '100%', background: '#fef2f2', border: '1px solid #fecaca',
    color: '#CE1126', borderRadius: '8px', padding: '10px 14px',
    fontSize: '13px', margin: '0 0 14px', boxSizing: 'border-box',
  },
  btnPrimary: {
    width: '100%', padding: '12.5px', fontSize: '14.5px', fontWeight: '700',
    background: 'linear-gradient(135deg, #003893 0%, #0C2146 100%)',
    color: 'white', border: 'none', borderRadius: '10px',
    cursor: 'pointer', marginTop: '6px', marginBottom: '8px',
    boxShadow: '0 4px 14px rgba(0, 56, 147, 0.3)',
    transition: 'opacity 0.2s',
  },
  creditBelowBtn: {
    margin: '4px 0 0',
    fontSize: '11.5px',
    fontWeight: '500',
    color: '#64748B',
    textAlign: 'center',
    letterSpacing: '0.01em',
  },
  btnSecondary: {
    width: '100%', padding: '11px', fontSize: '14px', fontWeight: '600',
    background: '#f1f5f9', color: '#475569', border: 'none',
    borderRadius: '10px', cursor: 'pointer',
  },
  footerNote: {
    marginTop: '20px', fontSize: '11px', color: '#94A3B8', textAlign: 'center',
  },
};


// Protected Route Wrapper

const ALLOWED_USER_MODULES = ['dashboard', 'expedientes', 'documents', 'clasificacion-masiva', 'query', 'historias-academicas', 'seguimiento', 'formatos', 'trd_query', 'cargue-aes'];
const ALLOWED_USER_PATHS = ['/dashboard', '/expedientes', '/documents', '/clasificacion-masiva', '/query', '/historias-academicas', '/seguimiento', '/formatos', '/trd-query', '/cargue-aes'];

function ProtectedRoute({ children }) {
  const token = localStorage.getItem('token');
  if (!token) return <Navigate to="/login" replace />;
  try {
    const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
    const currentPath = window.location.pathname;
    if (storedUser.role === 'instructor_fuid') {
      if (!['/dashboard', '/formatos'].includes(currentPath)) {
        return <Navigate to="/formatos" replace />;
      }
    } else if (storedUser.role && storedUser.role !== 'admin' && storedUser.role !== 'superadmin') {
      if (!ALLOWED_USER_PATHS.includes(currentPath)) {
        return <Navigate to="/dashboard" replace />;
      }
    }
  } catch (e) {}
  return children;
}

const MOBILE_ROUTE_TITLES = {
  '/dashboard': 'Panel Principal',
  '/seguimiento': 'Estadísticas y Seguimiento',
  '/documents': 'Gestión Documental',
  '/clasificacion-masiva': 'Clasificación Masiva',
  '/query': 'Consulta Documental',
  '/cargue-aes': 'Cargue AES (OnBase)',
  '/comunicaciones-producidas': 'Comunicaciones Producidas',
  '/deserciones': 'Deserciones y Comunicaciones',
  '/formatos': 'Formatos FUID / Control',
  '/expedientes': 'Crear Expedientes',
  '/asignar-expedientes': 'Asignar Expedientes',
  '/creation': 'Estructura y TRD',
  '/trd-query': 'Consulta TRD',
  '/historias-academicas': 'Historias Académicas',
  '/config-onedrive': 'Configuración OneDrive',
  '/config-aes': 'Configuración AES',
  '/automation': 'Automatización',
  '/users': 'Gestión de Usuarios',
  '/permissions': 'Permisos',
  '/seguridad': 'Centro de Seguridad',
  '/superuser': 'Monitoreo Servidor',
  '/explorador': 'Explorador de Archivos',
  '/ponencia': 'Ponencia e IA',
};

const ROUTE_GROUPS = {
  '/dashboard': 'Operación Documental',
  '/expedientes': 'Operación Documental',
  '/asignar-expedientes': 'Operación Documental',
  '/documents': 'Operación Documental',
  '/clasificacion-masiva': 'Operación Documental',
  '/query': 'Operación Documental',
  '/explorador': 'Operación Documental',
  '/cargue-aes': 'Automatización y AES',
  '/deserciones': 'Automatización y AES',
  '/historias-academicas': 'Automatización y AES',
  '/comunicaciones-producidas': 'Automatización y AES',
  '/formatos': 'Automatización y AES',
  '/seguimiento': 'Control y TRD',
  '/creation': 'Control y TRD',
  '/trd-query': 'Control y TRD',
  '/users': 'Administración',
  '/permissions': 'Administración',
  '/seguridad': 'Administración',
  '/config-aes': 'Administración',
  '/config-onedrive': 'Administración',
  '/automation': 'Administración',
  '/superuser': 'Administración',
  '/ponencia': 'Administración',
};

// Layout Component (Sidebar + Topbar + Content)
function Layout({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [permissions, setPermissions] = useState([]);
  const [isLoadingPerms, setIsLoadingPerms] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [showInventoryPdfModal, setShowInventoryPdfModal] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('sgd_sidebar_collapsed') === '1'; } catch { return false; }
  });
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem('sgd_dark_mode') === '1'; } catch { return false; }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark-mode', darkMode);
  }, [darkMode]);

  const toggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      try { localStorage.setItem('sgd_dark_mode', next ? '1' : '0'); } catch {}
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdkOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem('sgd_sidebar_collapsed', next ? '1' : '0'); } catch {}
      return next;
    });
  };

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    try {
      const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
      setCurrentUser(storedUser);
      if (!storedUser.role || storedUser.role === 'admin' || storedUser.role === 'superadmin') {
        setIsLoadingPerms(false);
        return;
      }
      const cacheKey = `dash_perms_v2_${storedUser.id || 'anon'}`;
      try {
        const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
        if (Array.isArray(cached) && cached.length > 0) {
          setPermissions(cached);
          setIsLoadingPerms(false);
        }
      } catch (_) {}
      fetchPermissions(storedUser.role, cacheKey);
    } catch (e) {
      console.error("Error parsing user data:", e);
      setIsLoadingPerms(false);
    }
  }, []);

  const fetchPermissions = async (role, cacheKey, attempt = 0) => {
    try {
      const res = await axios.get(`/api/permissions/${role}`, { timeout: 12000 });
      const rows = res.data?.data || [];
      setPermissions(rows);
      if (cacheKey) {
        try { sessionStorage.setItem(cacheKey, JSON.stringify(rows)); } catch (_) {}
      }
    } catch (err) {
      const status = err?.response?.status;
      if (attempt < 1 && (!status || status >= 500)) {
        await new Promise(r => setTimeout(r, 800));
        return fetchPermissions(role, cacheKey, attempt + 1);
      }
      console.warn("Usando permisos base por latencia temporal de red:", status || err.message);
    } finally {
      setIsLoadingPerms(false);
    }
  };

  const logout = () => {
    axios.post('/api/auth/logout').catch(() => {});
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  const canView = (moduleId) => {
    if (!currentUser) return false;
    if (currentUser.role === 'admin' || currentUser.role === 'superadmin') return true;
    if (currentUser.role === 'instructor_fuid') {
      return ['dashboard', 'formatos'].includes(moduleId);
    }
    if (!ALLOWED_USER_MODULES.includes(moduleId)) return false;
    const perm = permissions.find(p => p.module_id === moduleId);
    return perm ? Number(perm.can_view) === 1 : ['dashboard', 'documents', 'clasificacion-masiva', 'query'].includes(moduleId);
  };

  if (!currentUser) return <div className="p-8">Cargando perfil...</div>;

  const isAdminOrSuper = currentUser.role === 'admin' || currentUser.role === 'superadmin';
  const isFuidOnly = currentUser.role === 'instructor_fuid';
  const mobileTitle = MOBILE_ROUTE_TITLES[location.pathname] || 'Gestión Documental';
  const shortUserName = String(currentUser.name || 'Usuario').split(' ').slice(0, 2).join(' ');

  return (
    <div className="app-layout">
      {/* Barra superior compacta exclusiva para celular/tablet */}
      <header className="mobile-topbar">
        <button
          type="button"
          className="mobile-menu-trigger"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menú"
        >
          <Menu size={20} />
        </button>
        <div className="mobile-topbar-center" onClick={() => navigate('/dashboard')}>
          <span className="mobile-topbar-dot" />
          <div className="mobile-topbar-texts">
            <span className="mobile-topbar-title">{mobileTitle}</span>
            <span className="mobile-topbar-sub">{shortUserName}</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Modo claro' : 'Modo descanso visual'}
            title={darkMode ? 'Volver a modo claro' : 'Activar modo descanso visual'}
            style={{
              width: 32, height: 32, borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(255,255,255,0.08)', color: '#38BDF8',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
            }}
          >
            {darkMode ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            className="mobile-topbar-action"
            onClick={() => setShowInventoryPdfModal(true)}
            title="Descargar Inventario FUID PDF"
          >
            <FileDown size={15} />
            <span>FUID</span>
          </button>
        </div>
      </header>

      {/* Fondo oscuro al abrir el menú lateral en celular */}
      {mobileMenuOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside className={`app-sidebar ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${mobileMenuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-accent-bar" />
        <div className="app-sidebar-inner">
          <div className="sidebar-header">
            <div className="sidebar-brand-row">
              <div className="sidebar-brand-identity">
                <span className="sidebar-brand-emblem" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 36 36" fill="none">
                    <polygon points="18,3 31,10.5 31,25.5 18,33 5,25.5 5,10.5" fill="rgba(56,189,248,0.14)" stroke="#38BDF8" strokeWidth="2.2" strokeLinejoin="round" />
                    <path d="M11 13.5c0-1 .8-1.8 1.8-1.8h3.4l1.6 1.8h5.4c1 0 1.8.8 1.8 1.8v7.4c0 1-.8 1.8-1.8 1.8H12.8c-1 0-1.8-.8-1.8-1.8v-7.4z" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />
                    <path d="M14.5 19h3.2l1.4-2h3" stroke="#38BDF8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <h3 className="sidebar-brand-title">Automatizador de<br />Gestión Documental</h3>
              </div>
              <button
                type="button"
                className="sidebar-collapse-btn"
                onClick={toggleSidebarCollapse}
                title={sidebarCollapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
                aria-label={sidebarCollapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
              >
                {sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
              </button>
              <button
                type="button"
                className="sidebar-close-btn"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
              >
                <X size={19} />
              </button>
            </div>
            <div className="sidebar-user-card">
              <p className="user-info" title={currentUser.name}>{currentUser.name}</p>
              <span className="role-badge">{currentUser.role === 'instructor_fuid' ? 'FUID' : currentUser.role}</span>
            </div>
          </div>

          <nav className="sidebar-nav" onClick={(e) => { if (e.target.closest('a')) setMobileMenuOpen(false); }}>
            {(() => {
              const navCls = (path) => (location.pathname === path ? 'nav-item active' : 'nav-item');
              const showGroup1 = canView('dashboard') || canView('expedientes') || isAdminOrSuper || canView('documents') || canView('clasificacion-masiva') || canView('query');
              const showGroup2 = canView('cargue-aes') || canView('historias-academicas') || isAdminOrSuper || canView('formatos');
              const showGroup3 = isAdminOrSuper || canView('seguimiento') || canView('trd') || canView('trd_query');
              const showGroup4 = isAdminOrSuper || canView('onedrive') || canView('config-aes') || canView('automation') || canView('permissions') || canView('users');

              return (
                <>
                  {showGroup1 && <div className="sidebar-section-label">Operación Documental</div>}
                  {canView('dashboard') && <Link to="/dashboard" className={navCls('/dashboard')} title="Dashboard"><User size={17} /><span className="nav-label">Dashboard</span></Link>}
                  {canView('expedientes') && <Link to="/expedientes" className={navCls('/expedientes')} title="Crear Expedientes"><FolderKanban size={17} /><span className="nav-label">Crear Expedientes</span></Link>}
                  {isAdminOrSuper && <Link to="/asignar-expedientes" className={navCls('/asignar-expedientes')} title="Asignar Expedientes"><Zap size={17} /><span className="nav-label">Asignar Expedientes</span></Link>}
                  {canView('documents') && <Link to="/documents" className={navCls('/documents')} title="Gestión Documental"><Folder size={17} /><span className="nav-label">Gestión Documental</span></Link>}
                  {canView('clasificacion-masiva') && <Link to="/clasificacion-masiva" className={navCls('/clasificacion-masiva')} title="Clasificación Masiva"><Upload size={17} /><span className="nav-label">Clasificación Masiva</span></Link>}
                  {canView('query') && <Link to="/query" className={navCls('/query')} title="Consulta de Documentos"><Globe size={17} /><span className="nav-label">Consulta de Documentos</span></Link>}
                  {currentUser.role === 'superadmin' && <Link to="/explorador" className={navCls('/explorador')} title="Explorador de Archivos"><Folder size={17} /><span className="nav-label">Explorador Archivos</span></Link>}

                  {showGroup2 && <div className="sidebar-section-label">Automatización y AES</div>}
                  {canView('cargue-aes') && <Link to="/cargue-aes" className={navCls('/cargue-aes')} title="Cargue AES (OnBase)"><Play size={17} /><span className="nav-label">Cargue AES (OnBase)</span></Link>}
                  {isAdminOrSuper && <Link to="/deserciones" className={navCls('/deserciones')} title="Deserciones (OnBase)"><FileSpreadsheet size={17} /><span className="nav-label">Deserciones</span></Link>}
                  {canView('historias-academicas') && <Link to="/historias-academicas" className={navCls('/historias-academicas')} title="Historias Académicas (Correo)"><FileText size={17} /><span className="nav-label">Historias Académicas</span></Link>}
                  {canView('cargue-aes') && isAdminOrSuper && <Link to="/comunicaciones-producidas" className={navCls('/comunicaciones-producidas')} title="Comunicaciones Producidas"><Network size={17} /><span className="nav-label">Com. Producidas</span></Link>}
                  {canView('formatos') && <Link to="/formatos" className={navCls('/formatos')} title="Formatos FUID / Control"><FileSpreadsheet size={17} /><span className="nav-label">{currentUser?.role === 'instructor_fuid' ? 'Formato FUID (GD-F-004)' : 'Formatos (FUID)'}</span></Link>}
                  <button
                    type="button"
                    onClick={() => { setMobileMenuOpen(false); setShowInventoryPdfModal(true); }}
                    className="nav-item"
                    title={isAdminOrSuper ? 'Inventario PDF (Usuarios)' : 'Mi Inventario PDF'}
                    style={{ width: '100%', background: 'none', borderTop: 'none', borderRight: 'none', borderBottom: 'none', cursor: 'pointer', textAlign: 'left', font: 'inherit' }}
                  >
                    <FileDown size={17} />
                    <span className="nav-label">{isAdminOrSuper ? 'Inventario PDF' : 'Mi Inventario PDF'}</span>
                  </button>

                  {showGroup3 && <div className="sidebar-section-label">Control y TRD</div>}
                  {(isAdminOrSuper || canView('seguimiento')) && <Link to="/seguimiento" className={navCls('/seguimiento')} title="Estadísticas y Control"><BarChart2 size={17} /><span className="nav-label">Estadísticas y Control</span></Link>}
                  {canView('trd') && <Link to="/creation" className={navCls('/creation')} title="Estructura y TRD"><Network size={17} /><span className="nav-label">Estructura y TRD</span></Link>}
                  {canView('trd_query') && <Link to="/trd-query" className={navCls('/trd-query')} title="Consulta TRD"><Database size={17} /><span className="nav-label">Consulta TRD</span></Link>}

                  {showGroup4 && <div className="sidebar-section-label">Administración</div>}
                  {isAdminOrSuper && canView('users') && <Link to="/users" className={navCls('/users')} title="Usuarios"><User size={17} /><span className="nav-label">Usuarios</span></Link>}
                  {isAdminOrSuper && canView('permissions') && <Link to="/permissions" className={navCls('/permissions')} title="Permisos"><Shield size={17} /><span className="nav-label">Permisos</span></Link>}
                  {isAdminOrSuper && <Link to="/seguridad" className={navCls('/seguridad')} title="Centro de Seguridad"><Shield size={17} /><span className="nav-label">Ciberseguridad</span></Link>}
                  {canView('config-aes') && <Link to="/config-aes" className={navCls('/config-aes')} title="Configuración AES"><Globe size={17} /><span className="nav-label">Config. AES</span></Link>}
                  {canView('onedrive') && <Link to="/config-onedrive" className={navCls('/config-onedrive')} title="Configuración OneDrive"><Cloud size={17} /><span className="nav-label">Config. OneDrive</span></Link>}
                  {canView('automation') && <Link to="/automation" className={navCls('/automation')} title="Automatización"><Zap size={17} /><span className="nav-label">Automatización</span></Link>}
                  {currentUser.role === 'superadmin' && (
                    <>
                      <Link to="/superuser" className={navCls('/superuser')} title="Monitoreo Servidor"><Server size={17} /><span className="nav-label">Monitoreo Servidor</span></Link>
                      <Link to="/ponencia" className={navCls('/ponencia')} title="Ponencia e IA"><Play size={17} /><span className="nav-label">Ponencia e IA</span></Link>
                    </>
                  )}
                </>
              );
            })()}
          </nav>

          <div className="sidebar-bottom">
            <div className="sidebar-credit">Elaborado por Estrategia 180 - Luis Parada</div>
            <button onClick={logout} className="logout-btn" title="Cerrar sesión">
              <LogOut size={16} />
              <span className="logout-label">Salir</span>
            </button>
          </div>
        </div>
      </aside>
      <main className="content-area">
        <div className="desktop-topbar">
          <div className="desktop-breadcrumb">
            <span>{ROUTE_GROUPS[location.pathname] || 'Sistema'}</span>
            <ChevronRight size={14} style={{ color: '#94A3B8', flexShrink: 0 }} />
            <strong>{mobileTitle}</strong>
          </div>
          <div className="desktop-topbar-actions">
            <button
              type="button"
              className="topbar-search-btn"
              onClick={() => setCmdkOpen(true)}
              title="Buscar módulo, expediente, ficha o cédula (Ctrl+K)"
            >
              <Search size={14} style={{ color: '#003893', flexShrink: 0 }} />
              <span>Buscar o ir a...</span>
              <kbd className="topbar-search-kbd">Ctrl K</kbd>
            </button>
            <button
              type="button"
              className="topbar-fuid-btn"
              onClick={() => setShowInventoryPdfModal(true)}
              title="Descargar Inventario FUID PDF"
            >
              <FileDown size={14} />
              <span>FUID PDF</span>
            </button>
            <button
              type="button"
              className="topbar-theme-btn"
              onClick={toggleDarkMode}
              title={darkMode ? 'Cambiar a modo claro' : 'Modo descanso visual (oscuro)'}
              aria-label={darkMode ? 'Cambiar a modo claro' : 'Modo descanso visual'}
            >
              {darkMode ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <span className="topbar-user-pill">
              <span className="topbar-user-dot" />
              <span>{shortUserName}</span>
            </span>
          </div>
        </div>
        <div className="content-area-body">
          {isLoadingPerms ? (
            <div className="p-8 text-center text-gray-500">Verificando permisos...</div>
          ) : (
            <ModuleErrorBoundary resetKey={location.pathname}>
              <Suspense key={location.pathname} fallback={
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '350px', color: '#0C2146', fontWeight: '600', gap: '12px' }}>
                  <div style={{ width: '32px', height: '32px', border: '3px solid #E2E8F0', borderTopColor: '#003893', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                  <span>Cargando módulo...</span>
                </div>
              }>
                {children}
              </Suspense>
            </ModuleErrorBoundary>
          )}
        </div>
      </main>
      
      {/* Barra inferior compacta de navegación rápida en celular */}
      <nav className="mobile-bottom-nav" aria-label="Navegación rápida móvil">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className={`mobile-bottom-item ${location.pathname === '/dashboard' ? 'active' : ''}`}
        >
          <Home size={17} />
          <span>Inicio</span>
        </button>

        {isFuidOnly ? (
          <button
            type="button"
            onClick={() => navigate('/formatos')}
            className={`mobile-bottom-item ${location.pathname === '/formatos' ? 'active' : ''}`}
          >
            <FileSpreadsheet size={17} />
            <span>Formatos</span>
          </button>
        ) : isAdminOrSuper ? (
          <>
            <button
              type="button"
              onClick={() => navigate('/seguimiento')}
              className={`mobile-bottom-item ${location.pathname === '/seguimiento' ? 'active' : ''}`}
            >
              <BarChart2 size={17} />
              <span>Control</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/cargue-aes')}
              className={`mobile-bottom-item ${location.pathname === '/cargue-aes' ? 'active' : ''}`}
            >
              <Play size={17} />
              <span>AES</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/documents')}
              className={`mobile-bottom-item ${location.pathname === '/documents' ? 'active' : ''}`}
            >
              <Folder size={17} />
              <span>Docs</span>
            </button>
          </>
        ) : (
          <>
            {canView('documents') && (
              <button
                type="button"
                onClick={() => navigate('/documents')}
                className={`mobile-bottom-item ${location.pathname === '/documents' ? 'active' : ''}`}
              >
                <Folder size={17} />
                <span>Docs</span>
              </button>
            )}
            {canView('cargue-aes') && (
              <button
                type="button"
                onClick={() => navigate('/cargue-aes')}
                className={`mobile-bottom-item ${location.pathname === '/cargue-aes' ? 'active' : ''}`}
              >
                <Play size={17} />
                <span>AES</span>
              </button>
            )}
            {canView('seguimiento') && (
              <button
                type="button"
                onClick={() => navigate('/seguimiento')}
                className={`mobile-bottom-item ${location.pathname === '/seguimiento' ? 'active' : ''}`}
              >
                <BarChart2 size={17} />
                <span>Avance</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowInventoryPdfModal(true)}
              className="mobile-bottom-item"
            >
              <FileDown size={17} />
              <span>FUID</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setMobileMenuOpen(v => !v)}
          className={`mobile-bottom-item ${mobileMenuOpen ? 'active' : ''}`}
        >
          <Menu size={17} />
          <span>Menú</span>
        </button>
      </nav>

      {/* Bot Chat de Inteligencia Artificial Flotante */}
      <AIChatBot />
      <InventoryPdfModal
        isOpen={showInventoryPdfModal}
        onClose={() => setShowInventoryPdfModal(false)}
      />
      <CommandPalette
        open={cmdkOpen}
        onClose={() => setCmdkOpen(false)}
        items={[
          { path: '/dashboard', label: 'Dashboard', group: ROUTE_GROUPS['/dashboard'], icon: Home, show: true },
          { path: '/expedientes', label: 'Crear Expedientes', group: ROUTE_GROUPS['/expedientes'], icon: FolderKanban, show: canView('expedientes') },
          { path: '/documents', label: 'Gestión Documental', group: ROUTE_GROUPS['/documents'], icon: Folder, show: canView('documents') },
          { path: '/clasificacion-masiva', label: 'Clasificación Masiva', group: ROUTE_GROUPS['/clasificacion-masiva'], icon: Upload, show: canView('clasificacion-masiva') },
          { path: '/query', label: 'Consulta de Documentos', group: ROUTE_GROUPS['/query'], icon: Globe, show: canView('query') },
          { path: '/explorador', label: 'Explorador de Archivos', group: ROUTE_GROUPS['/explorador'], icon: Folder, show: canView('documents') },
          { path: '/cargue-aes', label: 'Cargue AES (OnBase)', group: ROUTE_GROUPS['/cargue-aes'], icon: Play, show: canView('cargue-aes') },
          { path: '/deserciones', label: 'Deserciones', group: ROUTE_GROUPS['/deserciones'], icon: FileText, show: isAdminOrSuper || canView('deserciones') },
          { path: '/historias-academicas', label: 'Historias Académicas', group: ROUTE_GROUPS['/historias-academicas'], icon: FileText, show: canView('historias-academicas') },
          { path: '/comunicaciones-producidas', label: 'Com. Producidas', group: ROUTE_GROUPS['/comunicaciones-producidas'], icon: Upload, show: canView('comunicaciones-producidas') },
          { path: '/formatos', label: 'Formatos (FUID / Control)', group: ROUTE_GROUPS['/formatos'], icon: FileSpreadsheet, show: canView('formatos') },
          { path: '/seguimiento', label: 'Estadísticas y Control', group: ROUTE_GROUPS['/seguimiento'], icon: BarChart2, show: canView('seguimiento') },
          { path: '/creation', label: 'Estructura y TRD', group: ROUTE_GROUPS['/creation'], icon: Network, show: canView('trd') },
          { path: '/trd-query', label: 'Consulta TRD', group: ROUTE_GROUPS['/trd-query'], icon: Database, show: canView('trd_query') },
          { path: '/users', label: 'Usuarios', group: ROUTE_GROUPS['/users'], icon: User, show: canView('users') },
          { path: '/permissions', label: 'Permisos', group: ROUTE_GROUPS['/permissions'], icon: Shield, show: isAdminOrSuper },
          { path: '/seguridad', label: 'Centro de Ciberseguridad', group: ROUTE_GROUPS['/seguridad'], icon: Shield, show: isAdminOrSuper },
          { path: '/config-aes', label: 'Config. AES / OnBase', group: ROUTE_GROUPS['/config-aes'], icon: SettingsIcon, show: canView('config-aes') },
          { path: '/config-onedrive', label: 'Config. OneDrive', group: ROUTE_GROUPS['/config-onedrive'], icon: Cloud, show: canView('onedrive') },
          { path: '/automation', label: 'Automatización', group: ROUTE_GROUPS['/automation'], icon: Zap, show: canView('automation') },
          { path: '/superuser', label: 'Monitoreo Servidor', group: ROUTE_GROUPS['/superuser'], icon: Server, show: currentUser.role === 'superadmin' },
          { path: '/ponencia', label: 'Ponencia e IA', group: ROUTE_GROUPS['/ponencia'], icon: Play, show: currentUser.role === 'superadmin' },
        ].filter(it => it.show)}
      />
    </div>
  );
}

// Dashboard Component - Now imported from ./pages/Dashboard

function App() {
  return (
    <Router>
      <ToastProvider />
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route path="/dashboard" element={
          <ProtectedRoute><Layout><Dashboard /></Layout></ProtectedRoute>
        } />
        <Route path="/creation" element={
          <ProtectedRoute><Layout><CreationModule /></Layout></ProtectedRoute>
        } />
        <Route path="/expedientes" element={
          <ProtectedRoute><Layout><ExpedienteCreation /></Layout></ProtectedRoute>
        } />
        <Route path="/asignar-expedientes" element={
          <ProtectedRoute><Layout><AsignacionExpedientes /></Layout></ProtectedRoute>
        } />
        <Route path="/automation" element={
          <ProtectedRoute><Layout><Automation /></Layout></ProtectedRoute>
        } />
        <Route path="/documents" element={
          <ProtectedRoute><Layout><DocumentManagement /></Layout></ProtectedRoute>
        } />
        <Route path="/clasificacion-masiva" element={
          <ProtectedRoute><Layout><BatchClassification /></Layout></ProtectedRoute>
        } />
        <Route path="/historias-academicas" element={
          <ProtectedRoute><Layout><HistoriasAcademicasCorreo /></Layout></ProtectedRoute>
        } />
        <Route path="/query" element={
          <ProtectedRoute><Layout><DocumentQuery /></Layout></ProtectedRoute>
        } />
        <Route path="/cargue-aes" element={
          <ProtectedRoute><Layout><CargueAes /></Layout></ProtectedRoute>
        } />
        <Route path="/config-onedrive" element={
          <ProtectedRoute><Layout><OneDriveSettings /></Layout></ProtectedRoute>
        } />
        <Route path="/config-aes" element={
          <ProtectedRoute><Layout><AesSettings /></Layout></ProtectedRoute>
        } />
        <Route path="/users" element={
          <ProtectedRoute><Layout><UsersManagement /></Layout></ProtectedRoute>
        } />
        <Route path="/permissions" element={
          <ProtectedRoute><Layout><PermissionsManagement /></Layout></ProtectedRoute>
        } />
        <Route path="/seguridad" element={
          <ProtectedRoute><Layout><SecurityCenter /></Layout></ProtectedRoute>
        } />
        <Route path="/trd-query" element={
          <ProtectedRoute><Layout><TRDQuery /></Layout></ProtectedRoute>
        } />
        <Route path="/formatos" element={
          <ProtectedRoute><Layout><Formatos /></Layout></ProtectedRoute>
        } />
        <Route path="/comunicaciones-producidas" element={
          <ProtectedRoute><Layout><ComunicacionesProducidas /></Layout></ProtectedRoute>
        } />
        <Route path="/deserciones" element={
          <ProtectedRoute><Layout><DesercionesModule /></Layout></ProtectedRoute>
        } />
        <Route path="/superuser" element={
          <ProtectedRoute><Layout><SuperuserModule /></Layout></ProtectedRoute>
        } />
        <Route path="/explorador" element={
          <ProtectedRoute><Layout><ExploradorDocumental /></Layout></ProtectedRoute>
        } />
        <Route path="/seguimiento" element={
          <ProtectedRoute><Layout><SeguimientoExpedientes /></Layout></ProtectedRoute>
        } />
        <Route path="/ponencia" element={
          <ProtectedRoute><Layout><InteractivePresentation /></Layout></ProtectedRoute>
        } />

        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Router>
  );
}

export default App;
