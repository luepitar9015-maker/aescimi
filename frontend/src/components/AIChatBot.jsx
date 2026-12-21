import { useState, useRef, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  MessageCircle, X, Send, Bot, User, Loader2,
  Sparkles, Maximize2, Minimize2, Trash2, ArrowRight
} from 'lucide-react';

function renderRichText(text) {
  const lines = String(text || '').split('\n');
  return lines.map((line, li) => {
    // Bold **...** and inline code `...`
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    const rendered = parts.map((part, pi) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={pi}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={pi}
            style={{
              background: '#EFF6FF',
              color: '#0C2146',
              padding: '1px 5px',
              borderRadius: 4,
              fontSize: '11.5px',
              fontFamily: 'ui-monospace, SFMono-Regular, monospace'
            }}
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <span key={pi}>{part}</span>;
    });
    return (
      <div key={li} style={{ minHeight: line === '' ? 6 : undefined }}>
        {rendered}
      </div>
    );
  });
}

function getQuickPrompts(pathname, role) {
  const isAdmin = role === 'admin' || role === 'superadmin';
  if (pathname.startsWith('/cargue-aes')) {
    return [
      'Resumen de cargue AES y pendientes hoy',
      '¿Cómo auditar con el Verificador MD5?',
      isAdmin ? '¿Qué responsables tienen expedientes vacíos?' : '¿Qué expedientes tengo pendientes por subir?'
    ];
  }
  if (pathname.startsWith('/seguimiento')) {
    return [
      '¿Cuántos expedientes vacíos hay actualmente?',
      'Dame el avance global de PDFs en AES',
      isAdmin ? 'Top responsables con expedientes vacíos' : '¿Cómo voy con mi cumplimiento?'
    ];
  }
  if (pathname.startsWith('/documents')) {
    return [
      '¿Cuántos expedientes tengo con documentos y vacíos?',
      '¿Cómo clasificar y subir PDFs más rápido?',
      '¿Qué tipologías exige una Historia Académica?'
    ];
  }
  return [
    'Dame un resumen en vivo de mi avance',
    '¿Cuántos expedientes vacíos pendientes hay?',
    '¿Cómo descargar mi Inventario FUID PDF?'
  ];
}

const INITIAL_MSG = {
  role: 'model',
  content: '¡Hola! Soy tu **Asistente Documental IA** conectado en vivo a la base de datos. Pregúntame por tu avance, expedientes vacíos, un código `2026EX-...` o cómo usar cualquier módulo.'
};

export default function AIChatBot() {
  const location = useLocation();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState([INITIAL_MSG]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);

  const currentUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, [isOpen]);

  const quickPrompts = useMemo(
    () => getQuickPrompts(location.pathname || '/dashboard', currentUser?.role || 'user'),
    [location.pathname, currentUser?.role]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  const sendMessageText = async (rawText) => {
    const userMessage = String(rawText || '').trim();
    if (!userMessage || isLoading) return;

    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
    setIsLoading(true);

    try {
      const token = localStorage.getItem('token');
      const res = await axios.post('/api/ai/chat', {
        message: userMessage,
        history: messages.slice(-8),
        currentRoute: location.pathname
      }, {
        headers: { Authorization: `Bearer ${token}` }
      });

      setMessages(prev => [...prev, {
        role: 'model',
        content: res.data.reply,
        actions: Array.isArray(res.data.actions) ? res.data.actions : [],
        source: res.data.source
      }]);
    } catch (error) {
      console.error('Error in chat:', error);
      const serverErrorMsg = error.response?.data?.error || 'No se pudo conectar en este momento. Intente nuevamente.';
      setMessages(prev => [...prev, {
        role: 'model',
        content: serverErrorMsg
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSend = (e) => {
    e.preventDefault();
    sendMessageText(input);
  };

  return (
    <>
      {!isOpen && (
        <button
          className="ai-fab-btn"
          onClick={() => setIsOpen(true)}
          title="Asistente Documental IA (en vivo)"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            background: 'linear-gradient(135deg, #003893 0%, #0C2146 100%)',
            color: 'white',
            border: '2px solid rgba(255,255,255,0.22)',
            borderRadius: '50%',
            width: '56px',
            height: '56px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 8px 22px rgba(12,33,70,0.38)',
            cursor: 'pointer',
            zIndex: 9999,
            transition: 'transform 0.2s'
          }}
          onMouseOver={(e) => { e.currentTarget.style.transform = 'scale(1.08)'; }}
          onMouseOut={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
        >
          <MessageCircle size={26} />
        </button>
      )}

      {isOpen && (
        <div
          className="ai-chat-panel"
          style={{
            position: 'fixed',
            bottom: '22px',
            right: '22px',
            width: expanded ? '480px' : '375px',
            height: expanded ? '620px' : '525px',
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 'calc(100dvh - 48px)',
            background: '#FFFFFF',
            borderRadius: '16px',
            boxShadow: '0 16px 42px rgba(12,33,70,0.22)',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 9999,
            overflow: 'hidden',
            border: '1px solid #CBD5E1',
            transition: 'width 0.18s ease, height 0.18s ease'
          }}
        >
          {/* Cabecera Institucional */}
          <div style={{
            background: 'linear-gradient(120deg, #0C2146 0%, #003893 100%)',
            color: 'white',
            padding: '13px 15px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '3px solid transparent',
            borderImage: 'linear-gradient(90deg, #1D4ED8 0%, #0EA5E9 52%, #38BDF8 100%) 1'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
              <div style={{ background: 'rgba(255,255,255,0.16)', padding: 6, borderRadius: 9, display: 'flex' }}>
                <Bot size={18} />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '13.5px', lineHeight: 1.15 }}>Asistente Documental IA</div>
                <div style={{ fontSize: '10px', color: '#BFDBFE', fontWeight: 600 }}>En vivo · Conectado a BD</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={() => setMessages([INITIAL_MSG])}
                title="Limpiar conversación"
                style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: 'white', cursor: 'pointer', padding: 5, borderRadius: 6, display: 'flex' }}
              >
                <Trash2 size={14} />
              </button>
              <button
                type="button"
                onClick={() => setExpanded(v => !v)}
                title={expanded ? 'Reducir' : 'Ampliar'}
                style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: 'white', cursor: 'pointer', padding: 5, borderRadius: 6, display: 'flex' }}
              >
                {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Cerrar"
                style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', padding: 4, display: 'flex' }}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Consultas rápidas contextuales */}
          <div style={{
            padding: '8px 12px',
            background: '#F8FAFC',
            borderBottom: '1px solid #E2E8F0',
            display: 'flex',
            gap: 6,
            overflowX: 'auto',
            scrollbarWidth: 'none'
          }}>
            {quickPrompts.map((p, i) => (
              <button
                key={i}
                type="button"
                disabled={isLoading}
                onClick={() => sendMessageText(p)}
                style={{
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: '#EFF6FF',
                  color: '#003893',
                  border: '1px solid #BFDBFE',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: isLoading ? 'not-allowed' : 'pointer'
                }}
              >
                <Sparkles size={11} />
                {p}
              </button>
            ))}
          </div>

          {/* Mensajes */}
          <div style={{
            flex: 1,
            overflowY: 'auto',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            background: '#F4F6FA'
          }}>
            {messages.map((msg, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '7px',
                  alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '90%'
                }}
              >
                {msg.role === 'model' && (
                  <div style={{ background: '#DBEAFE', color: '#003893', padding: '5px', borderRadius: '50%', flexShrink: 0, display: 'flex' }}>
                    <Bot size={14} />
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                  <div style={{
                    background: msg.role === 'user' ? '#003893' : '#FFFFFF',
                    color: msg.role === 'user' ? '#FFFFFF' : '#1E293B',
                    padding: '9px 12px',
                    borderRadius: msg.role === 'user' ? '13px 13px 2px 13px' : '13px 13px 13px 2px',
                    fontSize: '12.5px',
                    boxShadow: '0 1px 3px rgba(15,23,42,0.06)',
                    border: msg.role === 'user' ? 'none' : '1px solid #E2E8F0',
                    lineHeight: 1.45,
                    wordBreak: 'break-word'
                  }}>
                    {msg.role === 'model' ? renderRichText(msg.content) : msg.content}
                  </div>

                  {msg.role === 'model' && Array.isArray(msg.actions) && msg.actions.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {msg.actions.map((act, ai) => (
                        <button
                          key={ai}
                          type="button"
                          onClick={() => {
                            navigate(act.path);
                            if (window.innerWidth < 768) setIsOpen(false);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '4px 10px',
                            borderRadius: 7,
                            background: '#FFFFFF',
                            color: '#003893',
                            border: '1px solid #93C5FD',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          <span>{act.label}</span>
                          <ArrowRight size={11} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div style={{ background: '#E2E8F0', color: '#334155', padding: '5px', borderRadius: '50%', flexShrink: 0, display: 'flex' }}>
                    <User size={14} />
                  </div>
                )}
              </div>
            ))}

            {isLoading && (
              <div style={{ display: 'flex', gap: '8px', alignSelf: 'flex-start', alignItems: 'center' }}>
                <div style={{ background: '#DBEAFE', color: '#003893', padding: '5px', borderRadius: '50%', display: 'flex' }}>
                  <Bot size={14} />
                </div>
                <div style={{ padding: '6px 10px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Loader2 size={13} className="animate-spin" /> Consultando base de datos...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Entrada */}
          <form onSubmit={handleSend} style={{
            padding: '10px 12px',
            borderTop: '1px solid #E2E8F0',
            background: '#FFFFFF',
            display: 'flex',
            gap: '8px'
          }}>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ej: estado de 2026EX-226808 o vacíos..."
              disabled={isLoading}
              style={{
                flex: 1,
                padding: '9px 14px',
                border: '1px solid #CBD5E1',
                borderRadius: '999px',
                outline: 'none',
                fontSize: '12.5px',
                color: '#0F172A'
              }}
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              style={{
                background: input.trim() && !isLoading ? '#003893' : '#E2E8F0',
                color: input.trim() && !isLoading ? '#FFFFFF' : '#94A3B8',
                border: 'none',
                borderRadius: '50%',
                width: '36px',
                height: '36px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: input.trim() && !isLoading ? 'pointer' : 'not-allowed',
                flexShrink: 0
              }}
            >
              {isLoading ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            </button>
          </form>
        </div>
      )}
    </>
  );
}
