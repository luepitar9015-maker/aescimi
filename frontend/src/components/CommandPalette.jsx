import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ArrowRight, FolderOpen, Globe, CornerDownLeft, X } from 'lucide-react';

export default function CommandPalette({ open, onClose, items = [] }) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const actions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedModules = items
      .filter(it => !q || `${it.label} ${it.group || ''} ${it.path || ''}`.toLowerCase().includes(q))
      .map(it => ({
        id: `mod_${it.path}`,
        kind: 'module',
        label: it.label,
        sub: it.group || 'Módulo',
        path: it.path,
        icon: it.icon || ArrowRight,
      }));

    if (query.trim().length >= 2) {
      const encoded = encodeURIComponent(query.trim());
      return [
        {
          id: 'search_docs',
          kind: 'search',
          label: `Buscar "${query.trim()}" en Gestión Documental`,
          sub: 'Expedientes, código 2026EX, ficha o cédula',
          path: `/documents?search=${encoded}`,
          icon: FolderOpen,
        },
        {
          id: 'search_query',
          kind: 'search',
          label: `Buscar "${query.trim()}" en Consulta de Documentos`,
          sub: 'Todos los PDFs y tipologías',
          path: `/query?q=${encoded}`,
          icon: Globe,
        },
        ...matchedModules,
      ];
    }

    return matchedModules;
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex(i => (actions.length ? (i + 1) % actions.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(i => (actions.length ? (i - 1 + actions.length) % actions.length : 0));
      } else if (e.key === 'Enter' && actions[activeIndex]) {
        e.preventDefault();
        navigate(actions[activeIndex].path);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, actions, activeIndex, navigate, onClose]);

  if (!open) return null;

  return (
    <div className="cmdk-overlay" onClick={onClose}>
      <div className="cmdk-dialog" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Búsqueda rápida">
        <div className="cmdk-input-row">
          <Search size={17} style={{ color: '#003893', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Ir a un módulo o buscar expediente (2026EX..., cédula, ficha)..."
            className="cmdk-input"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="cmdk-clear-btn" aria-label="Limpiar">
              <X size={15} />
            </button>
          )}
          <kbd className="cmdk-kbd">Esc</kbd>
        </div>

        <div className="cmdk-results">
          {actions.length === 0 ? (
            <div className="cmdk-empty">Sin coincidencias para "{query}"</div>
          ) : (
            actions.map((act, idx) => {
              const Icon = act.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={act.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    navigate(act.path);
                    onClose();
                  }}
                  className={`cmdk-item ${isSelected ? 'active' : ''}`}
                >
                  <div className={`cmdk-item-icon ${act.kind === 'search' ? 'search' : ''}`}>
                    <Icon size={15} />
                  </div>
                  <div className="cmdk-item-text">
                    <span className="cmdk-item-label">{act.label}</span>
                    <span className="cmdk-item-sub">{act.sub}</span>
                  </div>
                  {isSelected && <CornerDownLeft size={14} style={{ color: '#003893', flexShrink: 0 }} />}
                </button>
              );
            })
          )}
        </div>

        <div className="cmdk-footer">
          <span><strong>↑↓</strong> navegar</span>
          <span><strong>Enter</strong> abrir</span>
          <span><strong>Ctrl+K</strong> alternar buscador</span>
        </div>
      </div>
    </div>
  );
}
