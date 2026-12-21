import { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';

function classifyMessage(raw) {
  const text = String(raw ?? '').trim();
  const lower = text.toLowerCase();
  if (
    /error|fall[oó]|inv[aá]lid|no se pudo|no encontrad|denegad|rechazad|corrupt|excepci|timeout|❌|🚫/.test(lower)
  ) {
    return 'error';
  }
  if (
    /advertencia|atenci[oó]n|requiere|obligatori|pendiente|debe |seleccione|ingrese|complete|falta|sin |⚠|🟡/.test(lower)
  ) {
    return 'warning';
  }
  if (
    /[eé]xito|exitos|guardad|cread|actualizad|eliminad|enviad|completad|aprobado|copiad|descargad|cargad|sincronizad|listo|✅|🎉|✔/.test(lower)
  ) {
    return 'success';
  }
  return 'info';
}

function cleanEmojiPrefix(text) {
  return String(text ?? '')
    .replace(/^[✅❌⚠️ℹ️🎉🚀✔🔔]+\s*/u, '')
    .trim();
}

const TYPE_META = {
  success: { icon: CheckCircle2, accent: '#003893', bg: '#EFF6FF', label: 'Completado' },
  info:    { icon: Info,         accent: '#1D4ED8', bg: '#EFF6FF', label: 'Información' },
  warning: { icon: AlertTriangle,accent: '#D97706', bg: '#FFFBEB', label: 'Atención' },
  error:   { icon: AlertCircle,  accent: '#CE1126', bg: '#FEF2F2', label: 'Error' },
};

export default function ToastProvider() {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const pushToast = useCallback((rawMessage, explicitType) => {
    const raw = typeof rawMessage === 'object' ? JSON.stringify(rawMessage) : String(rawMessage ?? '');
    if (!raw.trim()) return;
    const type = explicitType && TYPE_META[explicitType] ? explicitType : classifyMessage(raw);
    const message = cleanEmojiPrefix(raw) || raw;
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const duration = type === 'error' ? 7000 : type === 'warning' ? 5800 : 4600;

    setToasts(prev => {
      const next = [...prev, { id, type, message, duration }];
      return next.slice(-5);
    });

    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, duration);
  }, []);

  useEffect(() => {
    const nativeAlert = window.alert.bind(window);
    window.showToast = pushToast;
    window.__nativeAlert = nativeAlert;
    window.alert = (msg) => {
      try {
        pushToast(msg);
      } catch {
        nativeAlert(msg);
      }
    };
    window.appConfirm = ({ title = 'Confirmar acción', message = '', confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false } = {}) =>
      new Promise((resolve) => {
        setConfirmState({ title, message, confirmText, cancelText, danger, resolve });
      });

    return () => {
      window.alert = nativeAlert;
      delete window.showToast;
      delete window.appConfirm;
    };
  }, [pushToast]);

  const handleConfirmClose = (result) => {
    if (confirmState?.resolve) confirmState.resolve(result);
    setConfirmState(null);
  };

  return (
    <>
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map(t => {
            const meta = TYPE_META[t.type] || TYPE_META.info;
            const Icon = meta.icon;
            return (
              <div
                key={t.id}
                className="toast-item"
                style={{ borderLeftColor: meta.accent }}
              >
                <div className="toast-icon-wrap" style={{ background: meta.bg, color: meta.accent }}>
                  <Icon size={17} />
                </div>
                <div className="toast-content">
                  <div className="toast-title" style={{ color: meta.accent }}>{meta.label}</div>
                  <div className="toast-message">{t.message}</div>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  className="toast-close"
                  aria-label="Cerrar notificación"
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {confirmState && (
        <div className="cmdk-overlay" onClick={() => handleConfirmClose(false)}>
          <div className="confirm-dialog" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3 className="confirm-title">{confirmState.title}</h3>
            {confirmState.message && <p className="confirm-message">{confirmState.message}</p>}
            <div className="confirm-actions">
              <button
                type="button"
                className="btn-inst-secondary"
                onClick={() => handleConfirmClose(false)}
              >
                {confirmState.cancelText}
              </button>
              <button
                type="button"
                className={confirmState.danger ? 'btn-inst-danger' : 'btn-inst-primary'}
                onClick={() => handleConfirmClose(true)}
              >
                {confirmState.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
