import { useState, useEffect, useCallback, useMemo } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import {
  BarChart2, Users, FolderOpen, CheckCircle, Clock,
  UserCheck, Search, X, RefreshCw, Trash2, Package, Eye,
  FileSpreadsheet, Download, AlertCircle, Filter, Check, FileDown,
  ShieldCheck, UploadCloud, ChevronDown, ChevronUp, FileText, ExternalLink,
  Bell, Edit3, Upload, Send
} from 'lucide-react';
import InventoryPdfModal from '../components/InventoryPdfModal';
import QuickExpedientePermissionsModal from '../components/QuickExpedientePermissionsModal';

/* ─── Barra de progreso ─────────────────────────────────── */
function ProgressBar({ value, color = '#003893', height = 8, bg = '#e5e7eb' }) {
  const pct = Math.min(100, Math.max(0, Number(value) || 0));
  return (
    <div style={{ background: bg, borderRadius: 99, height, width: '100%', overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, background: color, borderRadius: 99, height: '100%', transition: 'width .45s ease' }} />
    </div>
  );
}

/* ─── Tarjeta KPI Interactiva (Diseño Ejecutivo Azul) ────── */
function KPICard({ icon, label, value, sub, badge, color = '#003893', active = false, onClick }) {
  return (
    <div
      className="seg-kpi-card"
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      title={onClick ? `Clic para filtrar por: ${label}` : undefined}
      style={{
        background: active ? '#EFF6FF' : '#FFFFFF',
        borderRadius: 12,
        padding: '15px 18px',
        boxShadow: active ? '0 4px 14px rgba(0, 56, 147, 0.12)' : '0 1px 4px rgba(15, 23, 42, 0.04)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        border: active ? '1.5px solid #003893' : '1px solid #E2E8F0',
        borderTop: `3px solid ${color}`,
        cursor: onClick ? 'pointer' : 'default',
        transition: 'all .16s ease',
        position: 'relative',
        minWidth: 0
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#475569', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {label}
        </div>
        {icon && (
          <div style={{ color, opacity: 0.85, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
            {icon}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <div style={{
          fontSize: 24, fontWeight: 900, color: color === '#F59E0B' || color === '#d97706' ? '#B45309' : (color === '#003893' || color === '#1D4ED8' ? '#003893' : '#0C2146'),
          lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em'
        }}>
          {typeof value === 'number' ? value.toLocaleString('es-CO') : value}
        </div>
        {badge && (
          <span style={{
            fontSize: 11.5, fontWeight: 800,
            color: color === '#F59E0B' || color === '#d97706' ? '#B45309' : color,
            fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'
          }}>
            {badge}
          </span>
        )}
      </div>
      {sub && <div style={{ fontSize: 11, color: '#64748B', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>}
    </div>
  );
}

/* ─── Gráfico Comparativo Horizontal (Local vs Cargado en AES) ─── */
function DualInteractiveBarChart({ data, onSelect, selectedId }) {
  // data: [{ id, label, subLabel, pctLocal, pctAes, docsLocal, docsAes, expCount }]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 380, overflowY: 'auto', paddingRight: 4 }}>
      {data.length === 0 ? (
        <div style={{ padding: 32, textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
          Sin registros para mostrar con los filtros seleccionados.
        </div>
      ) : data.map((item, index) => {
        const isSelected = selectedId && String(selectedId) === String(item.id);
        return (
          <div
            key={item.id || index}
            onClick={() => onSelect && item.id && onSelect(item.id)}
            title={onSelect ? `Clic para filtrar por ${item.label} · Local: ${item.pctLocal}% · AES: ${item.pctAes}% (${item.docsAes}/${item.docsLocal} PDFs)` : undefined}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(180px, 240px) minmax(0, 1fr) 72px',
              alignItems: 'center',
              gap: 14,
              padding: '8px 12px',
              borderRadius: 10,
              background: isSelected ? '#EFF6FF' : 'transparent',
              border: isSelected ? '1px solid #93C5FD' : '1px solid transparent',
              borderBottom: isSelected ? '1px solid #93C5FD' : '1px solid #F1F5F9',
              cursor: onSelect ? 'pointer' : 'default',
              transition: 'all .14s ease'
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.label}
              </div>
              {item.subLabel && (
                <div style={{ fontSize: 10.5, color: '#64748B', fontWeight: 500 }}>
                  {item.subLabel} · {item.docsAes.toLocaleString('es-CO')}/{item.docsLocal.toLocaleString('es-CO')} PDFs
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
              <ProgressBar value={item.pctLocal} color="#0C2146" height={7} bg="#E2E8F0" />
              <ProgressBar value={item.pctAes} color="#60A5FA" height={7} bg="#EFF6FF" />
            </div>
            <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0C2146' }}>{Number(item.pctAes).toFixed(1)}%</div>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#64748B' }}>Loc {item.pctLocal}%</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ─── Gráfico de Dona SVG Interactivo ───────────────────── */
function SVGDoughnutChart({ data, size = 165, centerTitle = 'Total', onSliceClick, activeFilter }) {
  // data: [{ id, label, value, color }]
  const total = data.reduce((sum, item) => sum + (Number(item.value) || 0), 0);
  const radius = size * 0.35;
  const strokeWidth = radius * 0.32;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  let currentAngle = -90;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {total === 0 ? (
          <circle cx={center} cy={center} r={radius} fill="transparent" stroke="#e5e7eb" strokeWidth={strokeWidth} />
        ) : (
          data.map((item, idx) => {
            const val = Number(item.value) || 0;
            const percentage = (val / total) * 100;
            const strokeLength = (percentage / 100) * circumference;
            const strokeOffset = circumference - strokeLength;
            const angle = (percentage / 100) * 360;
            const rotation = currentAngle;
            currentAngle += angle;
            const isSelected = activeFilter && activeFilter === item.id;

            return (
              <circle
                key={idx}
                cx={center}
                cy={center}
                r={radius}
                fill="transparent"
                stroke={item.color}
                strokeWidth={isSelected ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={circumference}
                strokeDashoffset={strokeOffset}
                transform={`rotate(${rotation} ${center} ${center})`}
                onClick={() => onSliceClick && item.id && onSliceClick(item.id)}
                style={{ transition: 'all 0.45s ease-out', cursor: onSliceClick ? 'pointer' : 'default' }}
              >
                <title>{item.label}: {val.toLocaleString('es-CO')} ({Math.round(percentage)}%) — Clic para filtrar</title>
              </circle>
            );
          })
        )}
        <circle cx={center} cy={center} r={radius - strokeWidth / 2 - 2} fill="#fff" />
        <text x={center} y={center - 2} textAnchor="middle" style={{ fontSize: 16, fontWeight: '900', fill: '#0C2146', fontFamily: 'sans-serif', fontVariantNumeric: 'tabular-nums' }}>
          {total.toLocaleString('es-CO')}
        </text>
        <text x={center} y={center + 14} textAnchor="middle" style={{ fontSize: 10, fontWeight: '700', fill: '#64748B', fontFamily: 'sans-serif' }}>
          {centerTitle}
        </text>
      </svg>
      {/* Leyendas clicables */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', fontSize: 11.5, width: '100%' }}>
        {data.map((item, idx) => {
          const isSelected = activeFilter && activeFilter === item.id;
          const pct = total > 0 ? Math.round(((Number(item.value) || 0) / total) * 100) : 0;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSliceClick && item.id && onSliceClick(item.id)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                background: isSelected ? '#EFF6FF' : 'transparent',
                padding: '4px 10px', borderRadius: 99,
                border: isSelected ? `1.5px solid ${item.color}` : '1px solid transparent',
                cursor: onSliceClick ? 'pointer' : 'default',
                fontWeight: 600, color: '#334155', fontSize: 11.5,
                fontVariantNumeric: 'tabular-nums'
              }}
              title="Clic para filtrar por este estado"
            >
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: item.color, display: 'inline-block', flexShrink: 0 }} />
              <span>{item.label}: <strong style={{ color: '#0F172A' }}>{(Number(item.value) || 0).toLocaleString('es-CO')}</strong> ({pct}%)</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Badge de Estado AES (OnBase) ──────────────────────── */
function AesStatusBadge({ estadoAes, docsAes, totalDocs, docsVerif }) {
  const tot = Number(totalDocs) || 0;
  const aes = Number(docsAes) || 0;
  const ver = Number(docsVerif) || 0;

  if (estadoAes === 'CARGADO_AES' || (tot > 0 && aes >= tot)) {
    return (
      <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 5,
          padding: '3px 10px', borderRadius: 99, fontSize: 11, fontWeight: 800,
          background: '#DBEAFE', color: '#0C2146', border: '1px solid #93C5FD', width: 'fit-content'
        }}>
          ✅ Ya Cargado en AES ({aes}/{tot})
        </span>
        {ver > 0 && (
          <span style={{ fontSize: 10, fontWeight: 700, color: '#003893', paddingLeft: 4 }}>
            {ver} verificado(s) en OnBase
          </span>
        )}
      </div>
    );
  }
  if (estadoAes === 'PARCIAL_AES' || (aes > 0 && aes < tot)) {
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '3px 10px', borderRadius: 99, fontSize: 11, fontWeight: 800,
        background: '#dbeafe', color: '#1e40af', border: '1px solid #93c5fd', width: 'fit-content'
      }}>
        🔄 Parcial en AES ({aes}/{tot} docs)
      </span>
    );
  }
  if (estadoAes === 'PENDIENTE_AES' || (tot > 0 && aes === 0)) {
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '3px 10px', borderRadius: 99, fontSize: 11, fontWeight: 800,
        background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d', width: 'fit-content'
      }}>
        ⏳ Pendiente Subir a AES (0/{tot})
      </span>
    );
  }
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 99, fontSize: 11, fontWeight: 700,
      background: '#f1f5f9', color: '#64748b', border: '1px solid #cbd5e1', width: 'fit-content'
    }}>
      ⚪ Sin PDFs en Sistema
    </span>
  );
}

/* ═══════════════════════════════════════════════════════════
   COMPONENTE PRINCIPAL
═══════════════════════════════════════════════════════════ */
export default function SeguimientoExpedientes() {
  const [tab, setTab] = useState('estadisticas');
  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(false);

  /* Filtros Interactivos Unificados */
  const [searchExpedienteTerm, setSearchExpedienteTerm] = useState('');
  const [filtroUsuarioStats, setFiltroUsuarioStats] = useState('todos');
  const [filtroSupervisorStats, setFiltroSupervisorStats] = useState('todos');
  const [filtroDependencia, setFiltroDependencia] = useState('todas');
  const [filtroVigencia, setFiltroVigencia] = useState('todas');
  const [filtroSerieTrd, setFiltroSerieTrd] = useState('todas');
  const [searchSerieTerm, setSearchSerieTerm] = useState('');
  const [vistaSeriesTrd, setVistaSeriesTrd] = useState('catalogo'); // 'catalogo' | 'vigencia'
  const [filtroEstadoCatalogoTrd, setFiltroEstadoCatalogoTrd] = useState('TODOS'); // 'TODOS' | 'CARGADA_AUTOMATIZADOR' | 'PENDIENTE_TRAMITE_ALL' | 'SIN_INICIAR' | 'EN_APERTURA_SIN_PDFS' | 'CON_CARGUE_AES'
  const [filtroFichaGrupo, setFiltroFichaGrupo] = useState('todas');
  const [filtroEstadoAes, setFiltroEstadoAes] = useState('TODOS'); // 'TODOS' | 'CARGADO_AES' | 'PARCIAL_AES' | 'PENDIENTE_AES' | 'CON_DOCS' | 'SIN_DOCS' | 'VERIFICADO_AES'
  const [searchUserTerm, setSearchUserTerm] = useState('');
  const [expPage, setExpPage] = useState(1);
  const EXP_PAGE_SIZE = 50;

  /* Desplegable de Documentos AES por Expediente */
  const [expandedExpId, setExpandedExpId] = useState(null);
  const [expDocsMap, setExpDocsMap] = useState({});
  const [loadingExpDocsId, setLoadingExpDocsId] = useState(null);

  /* Asignaciones */
  const [asignaciones, setAsignaciones] = useState([]);
  const [loadingAsig, setLoadingAsig] = useState(false);
  const [filtroEstado, setFiltroEstado] = useState('');
  const [filtroSearch, setFiltroSearch] = useState('');

  /* Modal asignar */
  const [showModal, setShowModal] = useState(false);
  const [users, setUsers] = useState([]);
  const [expSinAsignar, setExpSinAsignar] = useState([]);
  const [searchExp, setSearchExp] = useState('');
  const [selectedUser, setSelectedUser] = useState('');
  const [selectedExps, setSelectedExps] = useState([]);
  const [obsModal, setObsModal] = useState('');
  const [saving, setSaving] = useState(false);

  /* Paquetes */
  const [paquetes, setPaquetes] = useState([]);
  const [loadingPaq, setLoadingPaq] = useState(false);
  const [showPaqModal, setShowPaqModal] = useState(false);
  const [paqNombre, setPaqNombre] = useState('');
  const [paqDesc, setPaqDesc] = useState('');
  const [paqUser, setPaqUser] = useState('');
  const [paqExps, setPaqExps] = useState([]);
  const [searchPaqExp, setSearchPaqExp] = useState('');
  const [expParaPaq, setExpParaPaq] = useState([]);
  const [savingPaq, setSavingPaq] = useState(false);
  const [viewPaq, setViewPaq] = useState(null);
  const [paqItems, setPaqItems] = useState([]);

  /* Modal y opciones de Exportación Excel */
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportUser, setExportUser] = useState('todos');
  const [exportSoloPendientes, setExportSoloPendientes] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [showInventoryPdfModal, setShowInventoryPdfModal] = useState(false);
  const [pdfTargetUserId, setPdfTargetUserId] = useState(null);

  /* Asistente de Metadatos (Hoja CENTROS DE FORMACIÓN) y Notificaciones de Cargue */
  const [metaModalExp, setMetaModalExp] = useState(null);
  const [metaForm, setMetaForm] = useState({
    title: '', opening_date: '', storage_type: 'ELECTRÓNICO',
    valor1: '', valor2: '', valor3: '', valor4: '',
    valor5: '', valor6: '', valor7: '', valor8: '',
    observaciones: ''
  });
  const [savingMeta, setSavingMeta] = useState(false);
  const [importingMetaExcel, setImportingMetaExcel] = useState(false);
  const [notifyingBatch, setNotifyingBatch] = useState(false);
  const [filtroNotifExpIds, setFiltroNotifExpIds] = useState(null); // Array<number> | null
  const [showNotifInbox, setShowNotifInbox] = useState(false);
  const [showMetaPanel, setShowMetaPanel] = useState(false);
  const [subVistaStats, setSubVistaStats] = useState('resumen'); // 'resumen' | 'trd' | 'ranking' | 'expedientes'
  const [showQuickPermsModal, setShowQuickPermsModal] = useState(false);

  /* ── Descargar Excel de Expedientes Pendientes por Responsable / Supervisor ── */
  const descargarExcelPendientes = async (userId = exportUser, soloPendientes = exportSoloPendientes, supId = filtroSupervisorStats) => {
    setIsExporting(true);
    try {
      const res = await axios.get('/api/seguimiento/exportar-pendientes-excel', {
        params: {
          user_id: userId,
          supervisor_id: (userId === 'todos' && supId && supId !== 'todos') ? supId : undefined,
          solo_pendientes: soloPendientes ? 'true' : 'false'
        },
        responseType: 'blob'
      });

      let filename = 'Informe_Direccion_Expedientes_Pendientes.xlsx';
      const disposition = res.headers['content-disposition'];
      if (disposition && disposition.indexOf('filename=') !== -1) {
        const matches = /filename="?([^"]+)"?/.exec(disposition);
        if (matches != null && matches[1]) {
          filename = matches[1];
        }
      }

      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setShowExportModal(false);
    } catch (err) {
      console.error('Error al exportar a Excel:', err);
      alert('Error al exportar expedientes a Excel: ' + (err.response?.data?.error || err.message));
    } finally {
      setIsExporting(false);
    }
  };

  /* ── Descargar Excel de Estadística por Series, Subseries TRD y Vigencia ── */
  const descargarExcelSeriesVigencia = async () => {
    setIsExporting(true);
    try {
      const res = await axios.get('/api/seguimiento/exportar-series-vigencia-excel', {
        params: {
          vigencia: filtroVigencia !== 'todas' ? filtroVigencia : undefined,
          dependencia: filtroDependencia !== 'todas' ? filtroDependencia : undefined,
          codigo_trd: filtroSerieTrd !== 'todas' ? filtroSerieTrd : undefined
        },
        responseType: 'blob'
      });

      let filename = 'Estadistica_Series_Subseries_Vigencia_AES.xlsx';
      const disposition = res.headers['content-disposition'];
      if (disposition && disposition.indexOf('filename=') !== -1) {
        const matches = /filename="?([^"]+)"?/.exec(disposition);
        if (matches != null && matches[1]) filename = matches[1];
      }

      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error al exportar Series y Vigencia a Excel:', err);
      alert('Error al exportar estadística de Series y Vigencia: ' + (err.response?.data?.error || err.message));
    } finally {
      setIsExporting(false);
    }
  };

  /* ── Abrir Modal Guiado de Metadatos Oficiales (Hoja CENTROS DE FORMACIÓN) ── */
  const openMetaModal = (exp) => {
    const mv = exp.metadatos_valores || {};
    setMetaModalExp(exp);
    setMetaForm({
      title: exp.title || '',
      opening_date: exp.fecha_apertura || '',
      storage_type: exp.storage_type || 'ELECTRÓNICO',
      valor1: mv.valor1 || '',
      valor2: mv.valor2 || '',
      valor3: mv.valor3 || '',
      valor4: mv.valor4 || '',
      valor5: mv.valor5 || '',
      valor6: mv.valor6 || '',
      valor7: mv.valor7 || '',
      valor8: mv.valor8 || '',
      observaciones: ''
    });
  };

  /* ── Guardar Metadatos Oficiales de un Expediente (con opción de Notificar Listo para AES) ── */
  const guardarMetadatosExpediente = async (notificar = false) => {
    if (!metaModalExp) return;
    setSavingMeta(true);
    try {
      const r = await axios.put(`/api/seguimiento/expediente/${metaModalExp.id}/metadatos`, {
        title: metaForm.title,
        opening_date: metaForm.opening_date,
        storage_type: metaForm.storage_type,
        metadata_values: {
          valor1: metaForm.valor1,
          valor2: metaForm.valor2,
          valor3: metaForm.valor3,
          valor4: metaForm.valor4,
          valor5: metaForm.valor5,
          valor6: metaForm.valor6,
          valor7: metaForm.valor7,
          valor8: metaForm.valor8
        },
        notificar_cargue: notificar,
        observaciones: metaForm.observaciones
      });
      alert(r.data.message || '✅ Metadatos guardados.');
      setMetaModalExp(null);
      fetchStats();
    } catch (err) {
      alert(err.response?.data?.error || ('Error al guardar metadatos: ' + err.message));
      if (err.response?.data?.saved) fetchStats();
    } finally {
      setSavingMeta(false);
    }
  };

  /* ── Descargar Plantilla Excel Oficial de Metadatos según Serie/Subserie y Usuario ── */
  const descargarFormatoMetadatosExcel = async (soloIncompletos = false) => {
    setIsExporting(true);
    try {
      const res = await axios.get('/api/seguimiento/plantilla-metadatos-excel', {
        params: {
          codigo_trd: filtroSerieTrd !== 'todas' ? filtroSerieTrd : undefined,
          user_id: filtroUsuarioStats !== 'todos' ? filtroUsuarioStats : undefined,
          vigencia: filtroVigencia !== 'todas' ? filtroVigencia : undefined,
          solo_incompletos: soloIncompletos ? 'true' : 'false'
        },
        responseType: 'blob'
      });
      let filename = 'Formato_Metadatos_TRD_Centros_Formacion.xlsx';
      const disposition = res.headers['content-disposition'];
      if (disposition && disposition.indexOf('filename=') !== -1) {
        const matches = /filename="?([^"]+)"?/.exec(disposition);
        if (matches != null && matches[1]) filename = matches[1];
      }
      const blob = new Blob([res.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert('Error al descargar formato de metadatos: ' + (err.response?.data?.error || err.message));
    } finally {
      setIsExporting(false);
    }
  };

  /* ── Subir Formato Excel de Metadatos Diligenciado por el Usuario ── */
  const subirFormatoMetadatosExcel = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const deseaNotificar = window.confirm(
      '¿Desea además NOTIFICAR automáticamente en el sistema como "Listos para Cargue AES" los expedientes de este Excel que ya tengan PDFs cargados?'
    );

    setImportingMetaExcel(true);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
      if (!rows.length) {
        alert('El archivo Excel no contiene filas para procesar.');
        return;
      }
      const r = await axios.post('/api/seguimiento/importar-metadatos-excel', {
        rows,
        notificar_cargue: deseaNotificar,
        observaciones: `Formato Excel cargado: ${file.name}`
      });
      alert(r.data.message || '✅ Formato de metadatos importado.');
      fetchStats();
    } catch (err) {
      alert('Error al importar formato de metadatos: ' + (err.response?.data?.error || err.message));
    } finally {
      setImportingMetaExcel(false);
    }
  };

  /* ── Notificar 1 o varios Expedientes como Listos (Metadatos + PDFs completos) ── */
  const notificarCargueExpedientes = async (expIds, singleExpObj = null) => {
    if (singleExpObj && (!singleExpObj.metadatos_completos || Number(singleExpObj.total_docs) === 0)) {
      if (!singleExpObj.metadatos_completos) {
        openMetaModal(singleExpObj);
        return;
      }
      alert('⚠️ Este expediente aún tiene 0 archivos PDF cargados en el sistema. Cargue primero los PDFs para poder notificarlo.');
      return;
    }

    const obs = window.prompt(
      `🔔 Va a notificar ${expIds.length} expediente(s) como LISTOS (Metadatos diligenciados + PDFs cargados) para subir a AES.\n\nOpcional: agregue una nota para su Supervisor / Dirección:`,
      ''
    );
    if (obs === null) return;

    setNotifyingBatch(true);
    try {
      const r = await axios.post('/api/seguimiento/notificar-cargue', {
        expediente_ids: expIds,
        observaciones: obs
      });
      alert(r.data.message || '✅ Notificación registrada.');
      fetchStats();
    } catch (err) {
      alert(err.response?.data?.error || ('Error al notificar: ' + err.message));
    } finally {
      setNotifyingBatch(false);
    }
  };

  /* ── Gestionar estado de una notificación recibida (Director / Supervisor) ── */
  const cambiarEstadoNotificacion = async (notifId, nuevoEstado) => {
    let nota = '';
    if (nuevoEstado === 'DEVUELTO_AJUSTES') {
      nota = window.prompt('Indique qué ajuste debe realizar el usuario en los metadatos o documentos:', '') || '';
    }
    try {
      await axios.put(`/api/seguimiento/notificaciones-cargue/${notifId}/estado`, {
        estado: nuevoEstado,
        respuesta_revision: nota
      });
      fetchStats();
    } catch (err) {
      alert('Error actualizando notificación: ' + (err.response?.data?.error || err.message));
    }
  };

  /* ── Carga de estadísticas ── */
  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const r = await axios.get('/api/seguimiento/estadisticas');
      const d = r.data || {};
      setStats(d);
      if (d.viewer?.mode === 'contratista' && d.viewer?.id) {
        setFiltroUsuarioStats(String(d.viewer.id));
      } else if (d.viewer?.mode === 'supervisor' && d.viewer?.id) {
        setFiltroSupervisorStats(String(d.viewer.id));
      }
    } catch (e) {
      console.error(e);
    } finally { setLoadingStats(false); }
  }, []);

  /* ── Marcar / quitar Series TRD como "No Aplica" (cuentan como cumplidas en el % de cumplimiento) ── */
  const [savingNoAplica, setSavingNoAplica] = useState(null);
  const toggleNoAplicaTrd = async (codigoTrd, marcar) => {
    let motivo = '';
    if (marcar) {
      const resp = window.prompt(`Motivo por el que la serie ${codigoTrd} No Aplica (opcional):`, '');
      if (resp === null) return; // cancelado
      motivo = resp.trim();
    } else if (!window.confirm(`¿Volver a contar la serie ${codigoTrd} como requerida en el % de cumplimiento?`)) {
      return;
    }
    setSavingNoAplica(codigoTrd);
    const sendNoAplica = () => axios.post(
      '/api/seguimiento/no-aplica',
      { codigo_trd: codigoTrd, no_aplica: marcar, motivo },
      { timeout: 20000 }
    );
    try {
      let r;
      try {
        r = await sendNoAplica();
      } catch (firstErr) {
        const stCode = firstErr?.response?.status;
        if (stCode === 502 || stCode === 503 || stCode === 504 || firstErr?.code === 'ECONNABORTED') {
          await new Promise(resolve => setTimeout(resolve, 1500));
          r = await sendNoAplica();
        } else {
          throw firstErr;
        }
      }
      setStats(prev => (prev ? { ...prev, trd_no_aplica: r.data?.data || [] } : prev));
    } catch (e) {
      const stCode = e?.response?.status;
      if (stCode === 502 || stCode === 503 || stCode === 504 || e?.code === 'ECONNABORTED') {
        alert('Hubo un timeout temporal del servidor/proxy (504) al guardar la marcación No Aplica. Por favor intente nuevamente.');
      } else {
        alert(e.response?.data?.error || 'No se pudo guardar la marcación No Aplica.');
      }
    } finally {
      setSavingNoAplica(null);
    }
  };

  /* ── Consultar documentos PDF de un expediente específico al desplegarlo ── */
  const toggleExpandExpediente = async (expId) => {
    if (expandedExpId === expId) {
      setExpandedExpId(null);
      return;
    }
    setExpandedExpId(expId);
    if (expDocsMap[expId]) return;
    setLoadingExpDocsId(expId);
    try {
      const r = await axios.get(`/api/seguimiento/expediente/${expId}/documentos`);
      setExpDocsMap(prev => ({ ...prev, [expId]: r.data?.data || [] }));
    } catch (e) {
      console.error('Error cargando documentos del expediente:', e);
      setExpDocsMap(prev => ({ ...prev, [expId]: [] }));
    } finally {
      setLoadingExpDocsId(null);
    }
  };

  /* ── Carga de asignaciones ── */
  const fetchAsignaciones = useCallback(async () => {
    setLoadingAsig(true);
    try {
      const r = await axios.get('/api/seguimiento/asignaciones', {
        params: { estado: filtroEstado || undefined, search: filtroSearch || undefined }
      });
      setAsignaciones(r.data.data || []);
    } catch (e) { console.error(e); }
    finally { setLoadingAsig(false); }
  }, [filtroEstado, filtroSearch]);

  /* Paquetes fetch */
  const fetchPaquetes = useCallback(async () => {
    setLoadingPaq(true);
    try {
      const r = await axios.get('/api/seguimiento/paquetes');
      setPaquetes(r.data.data || []);
    } catch (e) { console.error(e); }
    finally { setLoadingPaq(false); }
  }, []);

  useEffect(() => {
    if (tab === 'estadisticas') {
      fetchStats();
      fetchPaquetes();
    }
  }, [tab, fetchStats, fetchPaquetes]);
  useEffect(() => { if (tab === 'asignaciones') fetchAsignaciones(); }, [tab, fetchAsignaciones]);
  useEffect(() => { if (tab === 'paquetes') fetchPaquetes(); }, [tab, fetchPaquetes]);

  // Resetear paginación cuando cambia algún filtro
  useEffect(() => {
    setExpPage(1);
  }, [filtroUsuarioStats, filtroSupervisorStats, filtroDependencia, filtroVigencia, filtroSerieTrd, filtroFichaGrupo, filtroEstadoAes, searchExpedienteTerm]);

  /* ── Abrir modal asignar ── */
  const openModal = async () => {
    setShowModal(true);
    setSelectedExps([]); setSelectedUser(''); setObsModal(''); setSearchExp('');
    try {
      const [ru, re] = await Promise.all([
        axios.get('/api/users'),
        axios.get('/api/seguimiento/expedientes-sin-asignar', { params: { search: '' } })
      ]);
      setUsers(ru.data.data || []);
      setExpSinAsignar(re.data.data || []);
    } catch (e) { console.error(e); }
  };

  /* ── Abrir modal paquete ── */
  const openPaqModal = async () => {
    setShowPaqModal(true);
    setPaqNombre(''); setPaqDesc(''); setPaqUser(''); setPaqExps([]); setSearchPaqExp('');
    try {
      const [ru, re] = await Promise.all([
        axios.get('/api/users'),
        axios.get('/api/seguimiento/expedientes-sin-asignar', { params: { search: '' } })
      ]);
      setUsers(ru.data.data || []);
      setExpParaPaq(re.data.data || []);
    } catch (e) { console.error(e); }
  };

  const buscarExpPaq = async () => {
    try {
      const r = await axios.get('/api/seguimiento/expedientes-sin-asignar', { params: { search: searchPaqExp } });
      setExpParaPaq(r.data.data || []);
    } catch (e) { console.error(e); }
  };

  const guardarPaquete = async () => {
    if (!paqNombre || !paqUser || paqExps.length === 0) {
      alert('Complete nombre, usuario y seleccione expedientes.'); return;
    }
    setSavingPaq(true);
    try {
      const r = await axios.post('/api/seguimiento/paquetes', {
        nombre: paqNombre, descripcion: paqDesc,
        user_id: parseInt(paqUser), expediente_ids: paqExps
      });
      alert(`✅ ${r.data.message}`);
      setShowPaqModal(false);
      fetchPaquetes();
    } catch (e) {
      alert('Error: ' + (e.response?.data?.error || e.message));
    } finally { setSavingPaq(false); }
  };

  const verPaquete = async (paq) => {
    setViewPaq(paq);
    try {
      const r = await axios.get(`/api/seguimiento/paquetes/${paq.id}/expedientes`);
      setPaqItems(r.data.data || []);
    } catch (e) { console.error(e); }
  };

  const eliminarPaquete = async (id) => {
    if (!confirm('¿Eliminar este paquete?')) return;
    try {
      await axios.delete(`/api/seguimiento/paquetes/${id}`);
      fetchPaquetes();
    } catch (e) { alert('Error: ' + (e.response?.data?.error || e.message)); }
  };

  const buscarExp = async () => {
    try {
      const r = await axios.get('/api/seguimiento/expedientes-sin-asignar', { params: { search: searchExp } });
      setExpSinAsignar(r.data.data || []);
    } catch (e) { console.error(e); }
  };

  const toggleExp = (id) => setSelectedExps(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
  );

  const guardarAsignacion = async () => {
    if (!selectedUser || selectedExps.length === 0) {
      alert('Seleccione usuario y al menos un expediente.'); return;
    }
    setSaving(true);
    try {
      const r = await axios.post('/api/seguimiento/asignar', {
        expediente_ids: selectedExps, user_id: parseInt(selectedUser), observaciones: obsModal
      });
      alert(`✅ ${r.data.message}`);
      setShowModal(false);
      fetchAsignaciones();
    } catch (e) {
      alert('Error: ' + (e.response?.data?.error || e.message));
    } finally { setSaving(false); }
  };

  const eliminarAsignacion = async (id) => {
    if (!confirm('¿Eliminar esta asignación?')) return;
    try {
      await axios.delete(`/api/seguimiento/asignaciones/${id}`);
      fetchAsignaciones();
    } catch (e) { alert('Error: ' + (e.response?.data?.error || e.message)); }
  };

  const cambiarEstado = async (id, estado) => {
    try {
      await axios.put(`/api/seguimiento/asignaciones/${id}`, { estado });
      fetchAsignaciones();
    } catch (e) { console.error(e); }
  };

  /* ═══════════════════════════════════════════════════════════
     CÁLCULOS DINÁMICOS DE FILTRADO CRUZADO (MEMOIZED)
  ═══════════════════════════════════════════════════════════ */
  const G = stats?.global || {};

  // Lista de usuarios filtrados por supervisor y buscador de usuario
  const filteredUsersList = useMemo(() => {
    if (!stats?.usuarios) return [];
    return stats.usuarios.filter(u => {
      if (stats.viewer?.mode === 'supervisor') {
        if (Number(u.supervisor_id) !== Number(stats.viewer.id) && Number(u.user_id) !== Number(stats.viewer.id)) return false;
      } else if (filtroSupervisorStats !== 'todos') {
        if (Number(u.supervisor_id) !== Number(filtroSupervisorStats)) return false;
      }
      if (searchUserTerm.trim()) {
        const q = searchUserTerm.toLowerCase().trim();
        const matchName = (u.usuario || '').toLowerCase().includes(q);
        const matchDoc = (u.document_no || '').toLowerCase().includes(q);
        const matchContract = (u.contract_number || '').toLowerCase().includes(q);
        const matchSup = (u.supervisor_nombre || '').toLowerCase().includes(q);
        if (!matchName && !matchDoc && !matchContract && !matchSup) return false;
      }
      return Number(u.expedientes_asignados) > 0 || Number(u.total_documentos) > 0;
    });
  }, [stats, filtroSupervisorStats, searchUserTerm]);

  const selectedUserObj = useMemo(() => {
    if (!stats?.usuarios || filtroUsuarioStats === 'todos') return null;
    return stats.usuarios.find(u => Number(u.user_id) === Number(filtroUsuarioStats)) || null;
  }, [stats, filtroUsuarioStats]);

  const selectedSupObj = useMemo(() => {
    if (!stats?.supervisores || filtroSupervisorStats === 'todos') return null;
    return stats.supervisores.find(s => Number(s.supervisor_id) === Number(filtroSupervisorStats)) || null;
  }, [stats, filtroSupervisorStats]);

  // Expedientes filtrados por Usuario, Supervisor y Dependencia (base para calcular el cuadro de Series/Subseries y Vigencias en vivo)
  const expedientesForSeriesTable = useMemo(() => {
    if (!stats?.expedientes) return [];
    const uid = filtroUsuarioStats !== 'todos' ? Number(filtroUsuarioStats) : null;
    const sid = filtroSupervisorStats !== 'todos' ? Number(filtroSupervisorStats) : null;
    const dep = filtroDependencia !== 'todas' ? filtroDependencia : null;

    return stats.expedientes.filter(exp => {
      if (uid) {
        const uIds = Array.isArray(exp.assigned_user_ids) ? exp.assigned_user_ids.map(Number) : [];
        const isSelfContratista = stats.viewer?.mode === 'contratista' && Number(uid) === Number(stats.viewer?.id);
        const seriesWideCodes = Array.isArray(stats.viewer?.series_wide_trd_codes) ? stats.viewer.series_wide_trd_codes : [];
        const expTrdCode = exp.codigo_trd || exp.subserie || '';
        const matchesSeriesWide = isSelfContratista && seriesWideCodes.includes(expTrdCode);
        if (!uIds.includes(uid) && !matchesSeriesWide) return false;
      } else if (sid) {
        const sIds = Array.isArray(exp.assigned_supervisor_ids) ? exp.assigned_supervisor_ids.map(Number) : [];
        if (!sIds.includes(sid)) return false;
      }
      if (dep && exp.dependencia !== dep) return false;
      return true;
    });
  }, [stats, filtroUsuarioStats, filtroSupervisorStats, filtroDependencia]);

  // Consolidado por Vigencia (ej. 2026, 2025) para las píldoras superiores
  const vigenciaBreakdown = useMemo(() => {
    const vMap = new Map();
    for (const exp of expedientesForSeriesTable) {
      const vig = String(exp.vigencia || '2026');
      if (!vMap.has(vig)) {
        vMap.set(vig, { vigencia: vig, totExp: 0, expAes: 0, expCompAes: 0, totDocs: 0, docsAes: 0 });
      }
      const v = vMap.get(vig);
      v.totExp += 1;
      const td = Number(exp.total_docs) || 0;
      const da = Number(exp.docs_cargados_aes) || 0;
      if (da > 0) v.expAes += 1;
      if (td > 0 && da >= td) v.expCompAes += 1;
      v.totDocs += td;
      v.docsAes += da;
    }
    return Array.from(vMap.values()).sort((a, b) => b.vigencia.localeCompare(a.vigencia));
  }, [expedientesForSeriesTable]);

  // Tabla interactiva de Series y Subseries Documentales TRD y Vigencia recalculada según filtros activos
  const activeSeriesVigencia = useMemo(() => {
    const svMap = new Map();
    const q = searchSerieTerm.toLowerCase().trim();

    for (const exp of expedientesForSeriesTable) {
      const vig = String(exp.vigencia || '2026');
      if (filtroVigencia !== 'todas' && vig !== String(filtroVigencia)) continue;

      const cod = exp.codigo_trd || exp.subserie || 'SIN_TRD';
      const nom = exp.nombre_trd || cod;
      const dep = exp.dependencia || 'Sin dependencia';
      const tipo = exp.tipo_trd || 'TRD';

      if (q) {
        const matchCod = cod.toLowerCase().includes(q);
        const matchNom = nom.toLowerCase().includes(q);
        const matchDep = dep.toLowerCase().includes(q);
        const matchVig = vig.toLowerCase().includes(q);
        if (!matchCod && !matchNom && !matchDep && !matchVig) continue;
      }

      const key = `${cod}||${vig}`;
      if (!svMap.has(key)) {
        svMap.set(key, {
          key,
          codigo_trd: cod,
          nombre_trd: nom,
          tipo_trd: tipo,
          dependencia: dep,
          vigencia: vig,
          total_expedientes: 0,
          expedientes_con_docs: 0,
          expedientes_sin_docs: 0,
          expedientes_cargados_aes: 0,
          expedientes_completos_aes: 0,
          expedientes_pendientes_aes: 0,
          total_documentos: 0,
          documentos_cargados_aes: 0,
          documentos_pendientes_aes: 0,
          documentos_verificados_aes: 0
        });
      }
      const sv = svMap.get(key);
      sv.total_expedientes += 1;
      const td = Number(exp.total_docs) || 0;
      const da = Number(exp.docs_cargados_aes) || 0;
      const dp = Number(exp.docs_pendientes_aes) || 0;
      const dv = Number(exp.docs_verificados_aes) || 0;
      if (td > 0) {
        sv.expedientes_con_docs += 1;
        if (da > 0) sv.expedientes_cargados_aes += 1;
        if (da >= td) sv.expedientes_completos_aes += 1;
        if (dp > 0) sv.expedientes_pendientes_aes += 1;
      } else {
        sv.expedientes_sin_docs += 1;
      }
      sv.total_documentos += td;
      sv.documentos_cargados_aes += da;
      sv.documentos_pendientes_aes += dp;
      sv.documentos_verificados_aes += dv;
    }

    return Array.from(svMap.values())
      .sort((a, b) => b.vigencia.localeCompare(a.vigencia) || b.total_expedientes - a.total_expedientes || a.codigo_trd.localeCompare(b.codigo_trd))
      .map(sv => ({
        ...sv,
        porcentaje_cargue: sv.total_expedientes > 0 ? Number(((sv.expedientes_con_docs / sv.total_expedientes) * 100).toFixed(1)) : 0,
        porcentaje_exp_aes: sv.total_expedientes > 0 ? Number(((sv.expedientes_cargados_aes / sv.total_expedientes) * 100).toFixed(1)) : 0,
        porcentaje_aes: sv.total_documentos > 0 ? Number(((sv.documentos_cargados_aes / sv.total_documentos) * 100).toFixed(1)) : 0
      }));
  }, [expedientesForSeriesTable, filtroVigencia, searchSerieTerm]);

  // Cobertura completa del Catálogo Oficial de Series y Subseries TRD (Cargadas en Automatizador vs Pendientes para Trámite)
  const catalogoTrdBase = useMemo(() => {
    const rawCat = Array.isArray(stats?.cobertura_catalogo_trd) ? stats.cobertura_catalogo_trd : [];
    const noAplicaMap = new Map((Array.isArray(stats?.trd_no_aplica) ? stats.trd_no_aplica : []).map(it => [String(it.codigo_trd), it]));
    const depFilter = filtroDependencia !== 'todas' ? filtroDependencia : null;
    const vigFilter = filtroVigencia !== 'todas' ? String(filtroVigencia) : null;

    const map = new Map();
    for (const item of rawCat) {
      if (depFilter && item.dependencia !== depFilter) continue;
      map.set(item.codigo_trd, {
        codigo_trd: item.codigo_trd,
        nombre_serie: item.nombre_serie || item.nombre_trd || item.codigo_trd,
        nombre_subserie: item.nombre_subserie || null,
        nombre_trd: item.nombre_trd || item.codigo_trd,
        tipo_trd: item.tipo_trd || 'TRD',
        dependencia: item.dependencia || 'Sin dependencia',
        total_tipologias_trd: Number(item.total_tipologias_trd) || 0,
        vigenciasSet: new Set(),
        total_expedientes: 0,
        expedientes_con_docs: 0,
        expedientes_sin_docs: 0,
        expedientes_cargados_aes: 0,
        expedientes_completos_aes: 0,
        expedientes_pendientes_aes: 0,
        total_documentos: 0,
        documentos_cargados_aes: 0,
        documentos_pendientes_aes: 0,
        documentos_verificados_aes: 0
      });
    }

    for (const exp of expedientesForSeriesTable) {
      const vig = String(exp.vigencia || '2026');
      if (vigFilter && vig !== vigFilter) continue;
      const rawCod = String(exp.codigo_trd || exp.subserie || 'SIN_TRD').trim();
      let entry = map.get(rawCod);
      if (!entry) {
        for (const [k, v] of map.entries()) {
          if (rawCod.toUpperCase().endsWith('-' + k.toUpperCase())) {
            entry = v;
            break;
          }
        }
      }
      if (!entry) {
        entry = {
          codigo_trd: rawCod,
          nombre_serie: exp.nombre_trd || rawCod,
          nombre_subserie: exp.tipo_trd === 'SUBSERIE' ? (exp.nombre_trd || rawCod) : null,
          nombre_trd: exp.nombre_trd || rawCod,
          tipo_trd: exp.tipo_trd || 'TRD',
          dependencia: exp.dependencia || 'Sin dependencia',
          total_tipologias_trd: Number(exp.total_requeridos) || 0,
          vigenciasSet: new Set(),
          total_expedientes: 0,
          expedientes_con_docs: 0,
          expedientes_sin_docs: 0,
          expedientes_cargados_aes: 0,
          expedientes_completos_aes: 0,
          expedientes_pendientes_aes: 0,
          total_documentos: 0,
          documentos_cargados_aes: 0,
          documentos_pendientes_aes: 0,
          documentos_verificados_aes: 0
        };
        map.set(rawCod, entry);
      }

      entry.vigenciasSet.add(vig);
      entry.total_expedientes += 1;
      const td = Number(exp.total_docs) || 0;
      const da = Number(exp.docs_cargados_aes) || 0;
      const dp = Number(exp.docs_pendientes_aes) || 0;
      const dv = Number(exp.docs_verificados_aes) || 0;
      if (td > 0) {
        entry.expedientes_con_docs += 1;
        if (da > 0) entry.expedientes_cargados_aes += 1;
        if (da >= td) entry.expedientes_completos_aes += 1;
        if (dp > 0) entry.expedientes_pendientes_aes += 1;
      } else {
        entry.expedientes_sin_docs += 1;
      }
      entry.total_documentos += td;
      entry.documentos_cargados_aes += da;
      entry.documentos_pendientes_aes += dp;
      entry.documentos_verificados_aes += dv;
    }

    return Array.from(map.values())
      .map(c => {
        const vigencias = Array.from(c.vigenciasSet).sort().reverse();
        const naItem = noAplicaMap.get(String(c.codigo_trd));
        const estado_automatizador = c.total_documentos > 0
          ? 'CARGADA_AUTOMATIZADOR'
          : (naItem ? 'NO_APLICA' : (c.total_expedientes > 0 ? 'EN_APERTURA_SIN_PDFS' : 'PENDIENTE_TRAMITE'));
        return {
          ...c,
          no_aplica: Boolean(naItem),
          no_aplica_motivo: naItem?.motivo || '',
          no_aplica_por: naItem?.marcado_por || '',
          vigencias,
          vigencias_label: vigencias.length > 0 ? vigencias.join(', ') : 'Sin iniciar',
          estado_automatizador,
          porcentaje_cargue: c.total_expedientes > 0 ? Number(((c.expedientes_con_docs / c.total_expedientes) * 100).toFixed(1)) : 0,
          porcentaje_exp_aes: c.total_expedientes > 0 ? Number(((c.expedientes_cargados_aes / c.total_expedientes) * 100).toFixed(1)) : 0,
          porcentaje_aes: c.total_documentos > 0 ? Number(((c.documentos_cargados_aes / c.total_documentos) * 100).toFixed(1)) : 0
        };
      })
      .sort((a, b) => {
        const rk = s => s === 'CARGADA_AUTOMATIZADOR' ? 0 : (s === 'EN_APERTURA_SIN_PDFS' ? 1 : (s === 'NO_APLICA' ? 3 : 2));
        return rk(a.estado_automatizador) - rk(b.estado_automatizador) || b.total_expedientes - a.total_expedientes || a.codigo_trd.localeCompare(b.codigo_trd);
      });
  }, [stats, expedientesForSeriesTable, filtroDependencia, filtroVigencia]);

  const resumenCatalogoTrd = useMemo(() => {
    const total = catalogoTrdBase.length;
    const cargadasAutomatizador = catalogoTrdBase.filter(c => c.estado_automatizador === 'CARGADA_AUTOMATIZADOR').length;
    const enAperturaSinPdfs = catalogoTrdBase.filter(c => c.estado_automatizador === 'EN_APERTURA_SIN_PDFS').length;
    const sinIniciar = catalogoTrdBase.filter(c => c.estado_automatizador === 'PENDIENTE_TRAMITE').length;
    const noAplica = catalogoTrdBase.filter(c => c.estado_automatizador === 'NO_APLICA').length;
    const pendientesTramiteTotal = enAperturaSinPdfs + sinIniciar;
    const conCargueAes = catalogoTrdBase.filter(c => c.expedientes_cargados_aes > 0).length;
    // % de Cumplimiento: series cargadas + series marcadas "No Aplica" sobre el total del catálogo
    const porcentajeCumplimiento = total > 0 ? Number((((cargadasAutomatizador + noAplica) / total) * 100).toFixed(1)) : 0;
    return { total, cargadasAutomatizador, enAperturaSinPdfs, sinIniciar, noAplica, pendientesTramiteTotal, conCargueAes, porcentajeCumplimiento };
  }, [catalogoTrdBase]);

  const activeCatalogoTrd = useMemo(() => {
    const q = searchSerieTerm.toLowerCase().trim();
    return catalogoTrdBase.filter(c => {
      if (filtroEstadoCatalogoTrd === 'CARGADA_AUTOMATIZADOR' && c.estado_automatizador !== 'CARGADA_AUTOMATIZADOR') return false;
      if (filtroEstadoCatalogoTrd === 'PENDIENTE_TRAMITE_ALL' && (c.estado_automatizador === 'CARGADA_AUTOMATIZADOR' || c.estado_automatizador === 'NO_APLICA')) return false;
      if (filtroEstadoCatalogoTrd === 'NO_APLICA' && c.estado_automatizador !== 'NO_APLICA') return false;
      if (filtroEstadoCatalogoTrd === 'SIN_INICIAR' && c.estado_automatizador !== 'PENDIENTE_TRAMITE') return false;
      if (filtroEstadoCatalogoTrd === 'EN_APERTURA_SIN_PDFS' && c.estado_automatizador !== 'EN_APERTURA_SIN_PDFS') return false;
      if (filtroEstadoCatalogoTrd === 'CON_CARGUE_AES' && !(c.expedientes_cargados_aes > 0)) return false;

      if (q) {
        const hay = `${c.codigo_trd} ${c.nombre_serie || ''} ${c.nombre_subserie || ''} ${c.nombre_trd || ''} ${c.dependencia || ''} ${c.vigencias_label || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [catalogoTrdBase, filtroEstadoCatalogoTrd, searchSerieTerm]);

  // Expedientes que pertenecen al contexto actual (Usuario, Supervisor, Dependencia, Vigencia, Serie TRD, Ficha) ANTES del filtro de Estado AES
  const baseContextExpedientes = useMemo(() => {
    const vig = filtroVigencia !== 'todas' ? String(filtroVigencia) : null;
    const serie = filtroSerieTrd !== 'todas' ? String(filtroSerieTrd) : null;
    const ficha = filtroFichaGrupo !== 'todas' ? String(filtroFichaGrupo) : null;

    return expedientesForSeriesTable.filter(exp => {
      if (filtroNotifExpIds && Array.isArray(filtroNotifExpIds)) {
        if (!filtroNotifExpIds.includes(Number(exp.id))) return false;
      }
      if (vig && String(exp.vigencia || '2026') !== vig) return false;
      if (serie && String(exp.codigo_trd || exp.subserie) !== serie && String(exp.subserie) !== serie) return false;
      if (ficha && String(exp.ficha_grupo) !== ficha && String(exp.subserie) !== ficha) return false;
      return true;
    });
  }, [expedientesForSeriesTable, filtroNotifExpIds, filtroVigencia, filtroSerieTrd, filtroFichaGrupo]);

  // Métricas KPI recalculadas en vivo según los filtros activos
  const activeMetrics = useMemo(() => {
    let totExp = 0, conDocs = 0, sinDocs = 0, expAes = 0, expCompAes = 0, expPendAes = 0;
    let totDocs = 0, docsAes = 0, docsPendAes = 0, docsVerifAes = 0;
    let metaCompletos = 0, metaIncompletos = 0, notificadosListos = 0;
    const readyToNotifyIds = [];

    for (const e of baseContextExpedientes) {
      totExp += 1;
      const td = Number(e.total_docs) || 0;
      const da = Number(e.docs_cargados_aes) || 0;
      const dp = Number(e.docs_pendientes_aes) || 0;
      const dv = Number(e.docs_verificados_aes) || 0;
      if (td > 0) {
        conDocs += 1;
        if (da > 0) expAes += 1;
        if (da >= td) expCompAes += 1;
        if (dp > 0) expPendAes += 1;
      } else {
        sinDocs += 1;
      }
      if (e.metadatos_completos) metaCompletos += 1;
      else metaIncompletos += 1;
      if (e.notificado_listo_aes) notificadosListos += 1;
      if (td > 0 && e.metadatos_completos && !e.notificado_listo_aes && da < td) {
        readyToNotifyIds.push(e.id);
      }
      totDocs += td;
      docsAes += da;
      docsPendAes += dp;
      docsVerifAes += dv;
    }

    const pctLocal = totExp > 0 ? Number(((conDocs / totExp) * 100).toFixed(1)) : 0;
    const pctExpAes = totExp > 0 ? Number(((expAes / totExp) * 100).toFixed(1)) : 0;
    const pctAes = totDocs > 0 ? Number(((docsAes / totDocs) * 100).toFixed(1)) : 0;
    return {
      totExp, conDocs, sinDocs, expAes, expCompAes, expPendAes,
      totDocs, docsAes, docsPendAes, docsVerifAes, pctLocal, pctExpAes, pctAes,
      metaCompletos, metaIncompletos, notificadosListos, readyToNotifyIds
    };
  }, [baseContextExpedientes]);

  // Expedientes finales aplicando también filtroEstadoAes y término de búsqueda
  const filteredExpedientes = useMemo(() => {
    const term = searchExpedienteTerm.toLowerCase().trim();
    return baseContextExpedientes.filter(exp => {
      const td = Number(exp.total_docs) || 0;
      const da = Number(exp.docs_cargados_aes) || 0;
      const dp = Number(exp.docs_pendientes_aes) || 0;
      const dv = Number(exp.docs_verificados_aes) || 0;

      if (filtroEstadoAes === 'CARGADO_AES' && !(td > 0 && da >= td)) return false;
      if (filtroEstadoAes === 'CON_ALGUNO_AES' && !(da > 0)) return false;
      if (filtroEstadoAes === 'PARCIAL_AES' && !(da > 0 && da < td)) return false;
      if (filtroEstadoAes === 'PENDIENTE_AES' && !(dp > 0)) return false;
      if (filtroEstadoAes === 'CON_DOCS' && !(td > 0)) return false;
      if (filtroEstadoAes === 'SIN_DOCS' && !(td === 0)) return false;
      if (filtroEstadoAes === 'VERIFICADO_AES' && !(dv > 0)) return false;
      if (filtroEstadoAes === 'META_INCOMPLETOS' && exp.metadatos_completos) return false;
      if (filtroEstadoAes === 'NOTIFICADOS_LISTOS' && !exp.notificado_listo_aes) return false;

      if (term) {
        const matchCode = (exp.expediente_code || '').toLowerCase().includes(term);
        const matchTitle = (exp.title || '').toLowerCase().includes(term);
        const matchDep = (exp.dependencia || '').toLowerCase().includes(term);
        const matchSub = (exp.subserie || '').toLowerCase().includes(term);
        const matchNomTrd = (exp.nombre_trd || '').toLowerCase().includes(term);
        const matchFicha = (exp.ficha_grupo || '').toLowerCase().includes(term);
        const matchResp = (exp.responsables_nombres || '').toLowerCase().includes(term);
        if (!matchCode && !matchTitle && !matchDep && !matchSub && !matchNomTrd && !matchFicha && !matchResp) return false;
      }
      return true;
    });
  }, [baseContextExpedientes, filtroEstadoAes, searchExpedienteTerm]);

  // Fichas / Series TRD del usuario seleccionado (o consolidadas si no hay usuario)
  const userFichasList = useMemo(() => {
    if (!stats?.fichas_por_usuario) return [];
    if (filtroUsuarioStats !== 'todos') {
      return stats.fichas_por_usuario.filter(f => Number(f.user_id) === Number(filtroUsuarioStats));
    }
    return [];
  }, [stats, filtroUsuarioStats]);

  const limpiarTodosLosFiltros = () => {
    if (stats?.viewer?.mode !== 'contratista') setFiltroUsuarioStats('todos');
    if (stats?.viewer?.mode === 'admin') setFiltroSupervisorStats('todos');
    setFiltroDependencia('todas');
    setFiltroVigencia('todas');
    setFiltroSerieTrd('todas');
    setSearchSerieTerm('');
    setFiltroEstadoCatalogoTrd('TODOS');
    setFiltroFichaGrupo('todas');
    setFiltroEstadoAes('TODOS');
    setFiltroNotifExpIds(null);
    setSearchExpedienteTerm('');
    setSearchUserTerm('');
  };

  const hayFiltrosActivos =
    (stats?.viewer?.mode !== 'contratista' && filtroUsuarioStats !== 'todos') ||
    (stats?.viewer?.mode === 'admin' && filtroSupervisorStats !== 'todos') ||
    filtroDependencia !== 'todas' ||
    filtroVigencia !== 'todas' ||
    filtroSerieTrd !== 'todas' ||
    filtroFichaGrupo !== 'todas' ||
    filtroEstadoAes !== 'TODOS' ||
    filtroNotifExpIds !== null ||
    searchExpedienteTerm.trim() !== '';

  const totalExpPages = Math.max(1, Math.ceil(filteredExpedientes.length / EXP_PAGE_SIZE));
  const paginatedExpedientes = filteredExpedientes.slice((expPage - 1) * EXP_PAGE_SIZE, expPage * EXP_PAGE_SIZE);

  const notifsPendientesCount = (stats?.notificaciones_cargue || []).filter(n => n.estado === 'PENDIENTE_REVISION').length;
  const activeFilterChips = [
    (stats?.viewer?.mode === 'admin' && filtroSupervisorStats !== 'todos') && {
      key: 'sup',
      label: `Supervisor: ${selectedSupObj?.supervisor_nombre || filtroSupervisorStats}`,
      onRemove: () => { setFiltroSupervisorStats('todos'); setFiltroUsuarioStats('todos'); setFiltroFichaGrupo('todas'); }
    },
    (stats?.viewer?.mode !== 'contratista' && filtroUsuarioStats !== 'todos') && {
      key: 'usr',
      label: `Usuario: ${selectedUserObj?.usuario || filtroUsuarioStats}`,
      onRemove: () => { setFiltroUsuarioStats('todos'); setFiltroFichaGrupo('todas'); }
    },
    filtroDependencia !== 'todas' && {
      key: 'dep',
      label: `Dependencia: ${filtroDependencia}`,
      onRemove: () => { setFiltroDependencia('todas'); setFiltroSerieTrd('todas'); }
    },
    filtroVigencia !== 'todas' && {
      key: 'vig',
      label: `Vigencia: ${filtroVigencia}`,
      onRemove: () => setFiltroVigencia('todas')
    },
    filtroSerieTrd !== 'todas' && {
      key: 'trd',
      label: `TRD: ${filtroSerieTrd}`,
      onRemove: () => setFiltroSerieTrd('todas')
    },
    filtroFichaGrupo !== 'todas' && {
      key: 'ficha',
      label: `Ficha: ${filtroFichaGrupo}`,
      onRemove: () => setFiltroFichaGrupo('todas')
    },
    filtroEstadoAes !== 'TODOS' && {
      key: 'aes',
      label: `Estado: ${filtroEstadoAes.replace(/_/g, ' ')}`,
      onRemove: () => setFiltroEstadoAes('TODOS')
    },
    filtroNotifExpIds !== null && {
      key: 'notif',
      label: `Lote Notificado (${filtroNotifExpIds.length} exp.)`,
      onRemove: () => setFiltroNotifExpIds(null)
    }
  ].filter(Boolean);

  return (
    <div className="seg-mobile-root" style={{ padding: 0, fontFamily: "'Inter','Segoe UI',sans-serif", width: '100%', minWidth: 0 }}>

      {/* Encabezado Institucional (Hero Azul Marino + Barra Tricolor) */}
      <div className="module-hero">
        <div className="module-hero-inner">
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: '#FFFFFF', margin: 0, letterSpacing: '-0.01em' }}>
              Estadísticas y Control Documental
            </h1>
            <p style={{ color: 'rgba(226, 232, 240, 0.88)', fontSize: 12.5, marginTop: 4, marginBottom: 0 }}>
              Seguimiento interactivo de expedientes, cobertura TRD y auditoría AES OnBase
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                setExportUser(filtroUsuarioStats);
                setShowExportModal(true);
              }}
              disabled={isExporting}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 14px',
                background: '#FFFFFF', color: '#0C2146', border: 'none', borderRadius: 8,
                cursor: isExporting ? 'not-allowed' : 'pointer',
                fontSize: 12, fontWeight: 700, boxShadow: '0 2px 6px rgba(0, 0, 0, 0.14)'
              }}
            >
              <FileSpreadsheet size={14} />
              {isExporting ? 'Generando...' : 'Exportar Excel'}
            </button>

            {stats?.viewer?.mode === 'admin' && (
              <button
                type="button"
                onClick={() => setShowQuickPermsModal(true)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 13px',
                  background: 'rgba(255, 255, 255, 0.14)', color: '#FFFFFF',
                  border: '1px solid rgba(255, 255, 255, 0.25)', borderRadius: 8,
                  cursor: 'pointer', fontSize: 12, fontWeight: 600
                }}
                title="Asignar de forma ágil Series TRD, Fichas o Expedientes creados a uno o varios usuarios"
              >
                <UserCheck size={14} />
                Asignar Ágil
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPdfTargetUserId(filtroUsuarioStats !== 'todos' ? filtroUsuarioStats : 'all');
                setShowInventoryPdfModal(true);
              }}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px',
                background: 'rgba(255, 255, 255, 0.10)', color: '#FFFFFF',
                border: '1px solid rgba(255, 255, 255, 0.22)', borderRadius: 8,
                cursor: 'pointer', fontSize: 12, fontWeight: 600
              }}
              title="Generar y descargar en PDF el Inventario Documental (FUID GD-F-004)"
            >
              <FileDown size={14} />
              FUID PDF
            </button>

            <button
              type="button"
              onClick={fetchStats}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px',
                background: 'rgba(255, 255, 255, 0.10)', color: '#FFFFFF',
                border: '1px solid rgba(255, 255, 255, 0.22)', borderRadius: 8,
                cursor: 'pointer', fontSize: 12, fontWeight: 600
              }}
            >
              <RefreshCw size={14} />
              Actualizar
            </button>

            <button
              type="button"
              onClick={() => { setTab('estadisticas'); setShowNotifInbox(v => !v); }}
              style={{
                position: 'relative',
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px',
                background: showNotifInbox ? '#1D4ED8' : 'rgba(255, 255, 255, 0.14)',
                color: '#FFFFFF', border: '1px solid rgba(255, 255, 255, 0.28)', borderRadius: 8,
                cursor: 'pointer', fontSize: 12, fontWeight: 700
              }}
              title="Ver/ocultar bandeja de notificaciones de metadatos y cargue"
            >
              <Bell size={14} />
              Notificaciones
              {(stats?.notificaciones_cargue || []).length > 0 && (
                <span style={{
                  position: 'absolute', top: -6, right: -6,
                  minWidth: 19, height: 19, padding: '0 5px',
                  borderRadius: 999,
                  background: notifsPendientesCount > 0 ? '#F59E0B' : '#60A5FA',
                  color: '#0C2146', fontSize: 10.5, fontWeight: 900,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.25)',
                  fontVariantNumeric: 'tabular-nums'
                }}>
                  {notifsPendientesCount > 0 ? notifsPendientesCount : (stats?.notificaciones_cargue || []).length}
                </span>
              )}
            </button>
          </div>
        </div>
        <div className="tricolor-bar" />
      </div>

      {/* Pestañas Principales del Módulo */}
      <div className="seg-tabs-bar" style={{ display: 'flex', gap: 6, marginBottom: 14, borderBottom: '1px solid #E2E8F0', flexWrap: 'wrap' }}>
        {[
          { id: 'estadisticas', label: 'Tablero Interactivo y Cargue AES', icon: <BarChart2 size={14} /> },
          { id: 'paquetes', label: 'Lotes / Paquetes', icon: <Package size={14} /> },
          { id: 'asignaciones', label: 'Asignación de Expedientes', icon: <Users size={14} /> }
        ].map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 7,
              padding: '9px 16px', borderRadius: '8px 8px 0 0', border: 'none', cursor: 'pointer',
              fontWeight: tab === t.id ? 700 : 600, fontSize: 12.5,
              background: tab === t.id ? '#FFFFFF' : 'transparent',
              color: tab === t.id ? '#003893' : '#64748B',
              marginBottom: -1,
              borderBottom: tab === t.id ? '2px solid #003893' : '2px solid transparent',
              boxShadow: tab === t.id ? '0 -1px 0 #E2E8F0, 1px 0 0 #E2E8F0, -1px 0 0 #E2E8F0' : 'none'
            }}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* ═══ TAB: ESTADÍSTICAS INTERACTIVAS ═══ */}
      {tab === 'estadisticas' && (
        <div>
          {loadingStats ? (
            <div style={{ textAlign: 'center', padding: 60, color: '#9ca3af', fontWeight: 600 }}>
              Cargando estadísticas en tiempo real...
            </div>
          ) : stats ? (
            <>
              {/* ── 1. BARRA COMPACTA DE FILTROS + CHIPS ACTIVOS ── */}
              <div style={{
                background: '#FFFFFF', borderRadius: 12, padding: '14px 16px',
                boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)', marginBottom: 14,
                border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 10
              }}>
                {/* Fila 1: Selectores compactos en grid adaptable */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                  gap: 10,
                  alignItems: 'center'
                }}>
                  <select
                    value={filtroDependencia}
                    onChange={e => {
                      setFiltroDependencia(e.target.value);
                      setFiltroSerieTrd('todas');
                    }}
                    style={{
                      padding: '8px 10px', border: filtroDependencia !== 'todas' ? '1.5px solid #003893' : '1px solid #CBD5E1',
                      borderRadius: 8, fontSize: 12, fontWeight: 600,
                      background: filtroDependencia !== 'todas' ? '#EFF6FF' : '#FFFFFF',
                      color: filtroDependencia !== 'todas' ? '#0C2146' : '#334155',
                      outline: 'none', cursor: 'pointer', width: '100%'
                    }}
                  >
                    <option value="todas">Dependencia: Todas</option>
                    {(stats.dependencias || []).map((d, i) => (
                      <option key={i} value={d.dependencia}>
                        {d.dependencia} ({d.total_expedientes} exp.)
                      </option>
                    ))}
                  </select>

                  <select
                    value={filtroVigencia}
                    onChange={e => setFiltroVigencia(e.target.value)}
                    style={{
                      padding: '8px 10px', border: filtroVigencia !== 'todas' ? '1.5px solid #003893' : '1px solid #CBD5E1',
                      borderRadius: 8, fontSize: 12, fontWeight: 600,
                      background: filtroVigencia !== 'todas' ? '#EFF6FF' : '#FFFFFF',
                      color: filtroVigencia !== 'todas' ? '#0C2146' : '#334155',
                      outline: 'none', cursor: 'pointer', width: '100%'
                    }}
                  >
                    <option value="todas">Vigencia: Todas</option>
                    {vigenciaBreakdown.map(v => (
                      <option key={v.vigencia} value={v.vigencia}>
                        Vigencia {v.vigencia} ({v.totExp.toLocaleString('es-CO')} exp.)
                      </option>
                    ))}
                  </select>

                  <select
                    value={filtroSerieTrd}
                    onChange={e => setFiltroSerieTrd(e.target.value)}
                    style={{
                      padding: '8px 10px', border: filtroSerieTrd !== 'todas' ? '1.5px solid #003893' : '1px solid #CBD5E1',
                      borderRadius: 8, fontSize: 12, fontWeight: 600,
                      background: filtroSerieTrd !== 'todas' ? '#EFF6FF' : '#FFFFFF',
                      color: filtroSerieTrd !== 'todas' ? '#0C2146' : '#334155',
                      outline: 'none', cursor: 'pointer', width: '100%'
                    }}
                  >
                    <option value="todas">Serie / Subserie: Todas ({catalogoTrdBase.length})</option>
                    {catalogoTrdBase.map(s => (
                      <option key={s.codigo_trd} value={s.codigo_trd}>
                        {s.codigo_trd} — {s.nombre_trd} ({s.total_expedientes} exp.)
                      </option>
                    ))}
                  </select>

                  {stats.viewer?.mode === 'admin' && (
                    <select
                      value={filtroSupervisorStats}
                      onChange={e => {
                        setFiltroSupervisorStats(e.target.value);
                        setFiltroUsuarioStats('todos');
                        setFiltroFichaGrupo('todas');
                      }}
                      style={{
                        padding: '8px 10px', border: filtroSupervisorStats !== 'todos' ? '1.5px solid #003893' : '1px solid #CBD5E1',
                        borderRadius: 8, fontSize: 12, fontWeight: 600,
                        background: filtroSupervisorStats !== 'todos' ? '#EFF6FF' : '#FFFFFF',
                        color: filtroSupervisorStats !== 'todos' ? '#0C2146' : '#334155',
                        outline: 'none', cursor: 'pointer', width: '100%'
                      }}
                    >
                      <option value="todos">Supervisor: Todos ({(stats.supervisores || []).length})</option>
                      {(stats.supervisores || []).map(s => (
                        <option key={s.supervisor_id} value={s.supervisor_id}>
                          {s.supervisor_nombre} (AES: {s.porcentaje_aes || 0}%)
                        </option>
                      ))}
                    </select>
                  )}

                  {stats.viewer?.mode !== 'contratista' && (
                    <select
                      value={filtroUsuarioStats}
                      onChange={e => {
                        setFiltroUsuarioStats(e.target.value);
                        setFiltroFichaGrupo('todas');
                      }}
                      style={{
                        padding: '8px 10px', border: filtroUsuarioStats !== 'todos' ? '1.5px solid #003893' : '1px solid #CBD5E1',
                        borderRadius: 8, fontSize: 12, fontWeight: 600,
                        background: filtroUsuarioStats !== 'todos' ? '#EFF6FF' : '#FFFFFF',
                        color: filtroUsuarioStats !== 'todos' ? '#0C2146' : '#334155',
                        outline: 'none', cursor: 'pointer', width: '100%'
                      }}
                    >
                      <option value="todos">
                        {stats.viewer?.mode === 'supervisor' || filtroSupervisorStats !== 'todos'
                          ? 'Usuario: Todos del Equipo'
                          : 'Usuario: Todos (Global)'}
                      </option>
                      {(stats.usuarios || [])
                        .filter(u => {
                          if (stats.viewer?.mode === 'supervisor') {
                            return Number(u.supervisor_id) === Number(stats.viewer.id) || Number(u.user_id) === Number(stats.viewer.id);
                          }
                          if (filtroSupervisorStats !== 'todos') {
                            return Number(u.supervisor_id) === Number(filtroSupervisorStats);
                          }
                          return true;
                        })
                        .map(u => (
                          <option key={u.user_id} value={u.user_id}>
                            {u.usuario} ({u.expedientes_asignados} exp. · {u.porcentaje_aes || 0}% AES)
                          </option>
                        ))}
                    </select>
                  )}

                  <select
                    value={filtroEstadoAes}
                    onChange={e => setFiltroEstadoAes(e.target.value)}
                    style={{
                      padding: '8px 10px', border: filtroEstadoAes !== 'TODOS' ? '1.5px solid #003893' : '1px solid #CBD5E1',
                      borderRadius: 8, fontSize: 12, fontWeight: 600,
                      background: filtroEstadoAes !== 'TODOS' ? '#EFF6FF' : '#FFFFFF',
                      color: filtroEstadoAes !== 'TODOS' ? '#0C2146' : '#334155',
                      outline: 'none', cursor: 'pointer', width: '100%'
                    }}
                  >
                    <option value="TODOS">Estado: Todos ({activeMetrics.totExp.toLocaleString('es-CO')})</option>
                    <option value="CARGADO_AES">100% en AES ({activeMetrics.expCompAes.toLocaleString('es-CO')} exp.)</option>
                    <option value="CON_ALGUNO_AES">Con Docs en AES ({activeMetrics.expAes.toLocaleString('es-CO')} exp.)</option>
                    <option value="PENDIENTE_AES">Pendientes AES ({activeMetrics.expPendAes.toLocaleString('es-CO')} exp.)</option>
                    <option value="VERIFICADO_AES">Verificados OK OnBase ({activeMetrics.docsVerifAes.toLocaleString('es-CO')} PDFs)</option>
                    <option value="META_INCOMPLETOS">Faltan Metadatos TRD ({(activeMetrics.metaIncompletos || 0).toLocaleString('es-CO')} exp.)</option>
                    <option value="NOTIFICADOS_LISTOS">Notificados Listos ({(activeMetrics.notificadosListos || 0).toLocaleString('es-CO')} exp.)</option>
                    <option value="SIN_DOCS">Vacíos sin PDFs ({activeMetrics.sinDocs.toLocaleString('es-CO')} exp.)</option>
                  </select>
                </div>

                {/* Fila 2: Chips de filtros activos + Herramientas de Metadatos (colapsable) + Limpiar */}
                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  flexWrap: 'wrap', gap: 8, paddingTop: 8, borderTop: '1px solid #F1F5F9'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                    {activeFilterChips.length === 0 ? (
                      <span style={{ fontSize: 11.5, color: '#64748B', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Filter size={12} color="#64748B" /> Vista consolidada global · Haga clic en cualquier gráfico, tarjeta o fila para filtrar
                      </span>
                    ) : (
                      activeFilterChips.map(chip => (
                        <button
                          key={chip.key}
                          type="button"
                          onClick={chip.onRemove}
                          title="Quitar este filtro"
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 5,
                            padding: '3px 10px', borderRadius: 999,
                            background: '#EFF6FF', color: '#003893',
                            border: '1px solid #BFDBFE', fontSize: 11.5, fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          <span>{chip.label}</span>
                          <X size={12} />
                        </button>
                      ))
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    {filtroUsuarioStats !== 'todos' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPdfTargetUserId(filtroUsuarioStats);
                            setShowInventoryPdfModal(true);
                          }}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px',
                            background: '#0C2146', color: '#FFFFFF', border: 'none',
                            borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700
                          }}
                        >
                          <FileDown size={12} /> FUID Usuario
                        </button>
                        <button
                          type="button"
                          onClick={() => descargarExcelPendientes(filtroUsuarioStats, false)}
                          disabled={isExporting}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px',
                            background: '#EFF6FF', color: '#003893', border: '1px solid #BFDBFE',
                            borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700
                          }}
                        >
                          <Download size={12} /> Excel Usuario
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowMetaPanel(v => !v)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px',
                        background: showMetaPanel ? '#EFF6FF' : '#F8FAFC',
                        color: showMetaPanel ? '#003893' : '#475569',
                        border: `1px solid ${showMetaPanel ? '#93C5FD' : '#CBD5E1'}`,
                        borderRadius: 6, fontSize: 11.5, fontWeight: 700, cursor: 'pointer'
                      }}
                    >
                      <Edit3 size={12} />
                      Metadatos ({(activeMetrics.metaCompletos || 0).toLocaleString('es-CO')} ok)
                      {showMetaPanel ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>

                    {hayFiltrosActivos && (
                      <button
                        type="button"
                        onClick={limpiarTodosLosFiltros}
                        style={{
                          background: 'transparent', border: 'none', cursor: 'pointer',
                          color: '#003893', fontSize: 12, fontWeight: 700, padding: '3px 4px',
                          textDecoration: 'underline'
                        }}
                      >
                        Limpiar filtros
                      </button>
                    )}
                  </div>
                </div>

                {/* Panel colapsable de Herramientas de Metadatos Oficiales */}
                {showMetaPanel && (
                  <div style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10,
                    padding: '10px 12px', borderRadius: 9, background: '#F8FAFC', border: '1px solid #E2E8F0'
                  }}>
                    <div style={{ fontSize: 12, color: '#0F172A', fontWeight: 600 }}>
                      <strong>Esquema Oficial de Metadatos (Centros de Formación):</strong>{' '}
                      <span style={{ color: '#003893', fontWeight: 800 }}>{(activeMetrics.metaCompletos || 0).toLocaleString('es-CO')} completos</span>
                      {' · '}
                      <span style={{ color: activeMetrics.metaIncompletos > 0 ? '#B45309' : '#64748B', fontWeight: 800 }}>
                        {(activeMetrics.metaIncompletos || 0).toLocaleString('es-CO')} pendientes
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => descargarFormatoMetadatosExcel(false)}
                        disabled={isExporting}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px',
                          background: '#EFF6FF', color: '#003893', border: '1px solid #93C5FD',
                          borderRadius: 7, fontSize: 11.5, fontWeight: 700, cursor: 'pointer'
                        }}
                      >
                        <Download size={13} />
                        Descargar Formato {filtroSerieTrd !== 'todas' ? `(${filtroSerieTrd})` : 'Excel'}
                      </button>

                      <label style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px',
                        background: '#FFFFFF', color: '#0C2146', border: '1px solid #CBD5E1',
                        borderRadius: 7, fontSize: 11.5, fontWeight: 700, cursor: importingMetaExcel ? 'wait' : 'pointer'
                      }}>
                        <Upload size={13} />
                        {importingMetaExcel ? 'Procesando...' : 'Subir Formato Diligenciado'}
                        <input
                          type="file"
                          accept=".xlsx,.xls"
                          onChange={subirFormatoMetadatosExcel}
                          disabled={importingMetaExcel}
                          style={{ display: 'none' }}
                        />
                      </label>

                      <button
                        type="button"
                        disabled={notifyingBatch || (activeMetrics.readyToNotifyIds || []).length === 0}
                        onClick={() => notificarCargueExpedientes(activeMetrics.readyToNotifyIds)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 13px',
                          background: (activeMetrics.readyToNotifyIds || []).length > 0 ? '#003893' : '#E2E8F0',
                          color: (activeMetrics.readyToNotifyIds || []).length > 0 ? '#FFFFFF' : '#64748B',
                          border: 'none', borderRadius: 7, fontSize: 11.5, fontWeight: 700,
                          cursor: (activeMetrics.readyToNotifyIds || []).length > 0 ? 'pointer' : 'not-allowed'
                        }}
                      >
                        <Send size={13} />
                        Notificar Listos ({(activeMetrics.readyToNotifyIds || []).length})
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* ── BANDEJA DE NOTIFICACIONES COLAPSABLE (controlada por botón campana en cabecera) ── */}
              {showNotifInbox && (
                <div style={{
                  background: '#FFFFFF', borderRadius: 12, padding: '16px 18px', marginBottom: 16,
                  border: '1px solid #BFDBFE', borderLeft: '4px solid #003893',
                  boxShadow: '0 4px 16px rgba(12, 33, 70, 0.08)'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ background: '#EFF6FF', color: '#003893', padding: 8, borderRadius: 9, display: 'flex' }}>
                        <Bell size={18} />
                      </div>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 800, color: '#0C2146', display: 'flex', alignItems: 'center', gap: 8 }}>
                          Notificaciones de Cargue y Metadatos
                          <span style={{
                            background: notifsPendientesCount > 0 ? '#FEF3C7' : '#EFF6FF',
                            color: notifsPendientesCount > 0 ? '#B45309' : '#003893',
                            border: `1px solid ${notifsPendientesCount > 0 ? '#FCD34D' : '#BFDBFE'}`,
                            fontSize: 11, fontWeight: 800, padding: '1px 8px', borderRadius: 99
                          }}>
                            {notifsPendientesCount} nuevas
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: '#64748B' }}>
                          Reportes confirmando que el Formato de Metadatos y los PDFs están listos para subir a AES.
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      {filtroNotifExpIds !== null && (
                        <button
                          type="button"
                          onClick={() => setFiltroNotifExpIds(null)}
                          style={{
                            padding: '5px 10px', background: '#EFF6FF', color: '#003893',
                            border: '1px solid #93C5FD', borderRadius: 7, fontSize: 11.5, fontWeight: 700, cursor: 'pointer'
                          }}
                        >
                          Quitar filtro lote ({filtroNotifExpIds.length} exp.)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowNotifInbox(false)}
                        style={{
                          padding: '5px 10px', background: '#F8FAFC', color: '#334155',
                          border: '1px solid #CBD5E1', borderRadius: 7, fontSize: 11.5, fontWeight: 700, cursor: 'pointer'
                        }}
                      >
                        Cerrar
                      </button>
                    </div>
                  </div>

                  {(stats.notificaciones_cargue || []).length === 0 ? (
                    <div style={{ padding: '18px 8px 6px', textAlign: 'center', fontSize: 12.5, color: '#64748B' }}>
                      No hay notificaciones de cargue registradas en este momento.
                    </div>
                  ) : (
                    <div style={{ marginTop: 12, overflowX: 'auto', background: '#FFFFFF', borderRadius: 9, border: '1px solid #E2E8F0' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: '#F8FAFC' }}>
                            {['Fecha / Hora', 'Usuario que Notifica', 'Supervisor', 'Serie / Subserie TRD', 'Lote Listo', 'Observación', 'Estado', 'Acciones'].map(h => (
                              <th key={h} style={{ padding: '9px 10px', textAlign: 'left', fontWeight: 700, color: '#334155', borderBottom: '1px solid #E2E8F0' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {(stats.notificaciones_cargue || []).slice(0, 15).map(n => {
                            const isFilteringThis = Array.isArray(filtroNotifExpIds) && Array.isArray(n.expediente_ids) && filtroNotifExpIds.join(',') === n.expediente_ids.join(',');
                            return (
                              <tr key={n.id} style={{ borderBottom: '1px solid #F1F5F9', background: isFilteringThis ? '#EFF6FF' : 'transparent' }}>
                                <td style={{ padding: '9px 10px', color: '#475569', whiteSpace: 'nowrap', fontWeight: 600 }}>
                                  {n.created_at ? new Date(n.created_at).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                                </td>
                                <td style={{ padding: '9px 10px', fontWeight: 700, color: '#0F172A' }}>
                                  {n.usuario_nombre || `Usuario #${n.user_id}`}
                                  {n.usuario_documento && <div style={{ fontSize: 10.5, color: '#64748B', fontWeight: 500 }}>CC {n.usuario_documento}</div>}
                                </td>
                                <td style={{ padding: '9px 10px', color: '#003893', fontWeight: 600 }}>
                                  {n.supervisor_nombre || '—'}
                                </td>
                                <td style={{ padding: '9px 10px', fontWeight: 600, color: '#334155' }}>
                                  <span style={{ fontFamily: 'monospace', fontWeight: 800 }}>{n.codigo_trd}</span> — {n.nombre_trd}
                                  <div style={{ fontSize: 10.5, color: '#64748B' }}>Vigencia {n.vigencia || '2026'}</div>
                                </td>
                                <td style={{ padding: '9px 10px', fontWeight: 800, color: '#0C2146' }}>
                                  {n.total_expedientes} exp. · {n.total_documentos} PDFs
                                </td>
                                <td style={{ padding: '9px 10px', color: '#475569', maxWidth: 250 }}>
                                  {n.observaciones || '—'}
                                  {n.respuesta_revision && (
                                    <div style={{ fontSize: 10.5, color: '#B45309', fontWeight: 700, marginTop: 2 }}>
                                      Nota revisión: {n.respuesta_revision}
                                    </div>
                                  )}
                                </td>
                                <td style={{ padding: '9px 10px' }}>
                                  <span style={{
                                    display: 'inline-block', padding: '2px 8px', borderRadius: 99, fontSize: 10.5, fontWeight: 700,
                                    background: n.estado === 'EN_COLA_AES' || n.estado === 'REVISADO_OK' ? '#DBEAFE' : n.estado === 'DEVUELTO_AJUSTES' ? '#FEE2E2' : '#FEF3C7',
                                    color: n.estado === 'EN_COLA_AES' || n.estado === 'REVISADO_OK' ? '#0C2146' : n.estado === 'DEVUELTO_AJUSTES' ? '#B91C1C' : '#92400E'
                                  }}>
                                    {n.estado === 'EN_COLA_AES' ? 'En Cola AES' : n.estado === 'REVISADO_OK' ? 'Revisado OK' : n.estado === 'DEVUELTO_AJUSTES' ? 'Ajuste Solicitado' : 'Pendiente Revisar'}
                                  </span>
                                </td>
                                <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                                  <div style={{ display: 'flex', gap: 5 }}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFiltroNotifExpIds(isFilteringThis ? null : (n.expediente_ids || []));
                                        if (!isFilteringThis) setSubVistaStats('expedientes');
                                      }}
                                      style={{
                                        padding: '4px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                                        background: isFilteringThis ? '#003893' : '#EFF6FF',
                                        color: isFilteringThis ? '#FFFFFF' : '#003893',
                                        border: '1px solid #BFDBFE', cursor: 'pointer'
                                      }}
                                    >
                                      {isFilteringThis ? 'Viendo Lote' : 'Ver Expedientes'}
                                    </button>
                                    {stats.viewer?.mode !== 'contratista' && n.estado === 'PENDIENTE_REVISION' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => cambiarEstadoNotificacion(n.id, 'EN_COLA_AES')}
                                          style={{
                                            padding: '4px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                                            background: '#0C2146', color: '#FFFFFF', border: 'none', cursor: 'pointer'
                                          }}
                                          title="Aprobar metadatos y pasar a Cola de Cargue AES"
                                        >
                                          Aprobar AES
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => cambiarEstadoNotificacion(n.id, 'DEVUELTO_AJUSTES')}
                                          style={{
                                            padding: '4px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                                            background: '#FEE2E2', color: '#B91C1C', border: '1px solid #FCA5A5', cursor: 'pointer'
                                          }}
                                          title="Solicitar corrección de metadatos al usuario"
                                        >
                                          Ajuste
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── 4 SUB-VISTAS INSTANTÁNEAS (Fin del scroll infinito) ── */}
              <div style={{
                display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center',
                marginBottom: 16
              }}>
                {[
                  { id: 'resumen', label: 'Resumen y Gráficos' },
                  { id: 'trd', label: 'Cobertura TRD y No Aplica', count: resumenCatalogoTrd.total },
                  { id: 'ranking', label: 'Supervisores y Usuarios', count: filteredUsersList.length },
                  { id: 'expedientes', label: 'Detalle de Expedientes', count: filteredExpedientes.length.toLocaleString('es-CO') }
                ].map(sv => {
                  const isActive = subVistaStats === sv.id;
                  return (
                    <button
                      key={sv.id}
                      type="button"
                      onClick={() => setSubVistaStats(sv.id)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 7,
                        padding: '8px 16px', borderRadius: 999,
                        border: isActive ? '1px solid #003893' : '1px solid transparent',
                        background: isActive ? '#003893' : 'transparent',
                        color: isActive ? '#FFFFFF' : '#475569',
                        fontSize: 12.5, fontWeight: isActive ? 700 : 600,
                        cursor: 'pointer', transition: 'all .15s ease',
                        boxShadow: isActive ? '0 2px 8px rgba(0, 56, 147, 0.22)' : 'none'
                      }}
                    >
                      <span>{sv.label}</span>
                      {sv.count !== undefined && (
                        <span style={{
                          fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 999,
                          background: isActive ? 'rgba(255,255,255,0.22)' : '#E2E8F0',
                          color: isActive ? '#FFFFFF' : '#475569',
                          fontVariantNumeric: 'tabular-nums'
                        }}>
                          {sv.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* ── Banner de Usuario Seleccionado (cuando se filtra por 1 usuario) ── */}
              {selectedUserObj && (
                <div style={{
                  background: 'linear-gradient(120deg, #0C2146 0%, #003893 100%)',
                  color: '#fff', borderRadius: 12, padding: '14px 20px', marginBottom: 16,
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14,
                  boxShadow: '0 4px 12px rgba(12, 33, 70, 0.16)'
                }}>
                  <div>
                    <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#93C5FD', fontWeight: 700 }}>
                      Filtrado por Responsable / Contratista
                    </div>
                    <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>
                      {selectedUserObj.usuario}
                    </div>
                    <div style={{ fontSize: 12, color: '#CBD5E1', marginTop: 2 }}>
                      CC: <strong>{selectedUserObj.document_no || '—'}</strong> · Cargo: <strong>{selectedUserObj.position || 'Contratista'}</strong>
                      {selectedUserObj.contract_number ? ` · Contrato No. ${selectedUserObj.contract_number}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{
                      background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.22)',
                      borderRadius: 9, padding: '7px 12px'
                    }}>
                      <div style={{ fontSize: 10, textTransform: 'uppercase', color: '#93C5FD', fontWeight: 700 }}>
                        Supervisor (FUID)
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: '#FFFFFF', marginTop: 1 }}>
                        {selectedUserObj.supervisor_nombre || 'Sin Supervisor Asignado'}
                      </div>
                    </div>
                    {stats.viewer?.mode !== 'contratista' && (
                      <button
                        type="button"
                        onClick={() => { setFiltroUsuarioStats('todos'); setFiltroFichaGrupo('todas'); }}
                        style={{
                          padding: '7px 13px', background: '#FFFFFF', color: '#0C2146',
                          border: 'none', borderRadius: 7, fontWeight: 700, fontSize: 12, cursor: 'pointer'
                        }}
                      >
                        ← Ver Todos
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* ═══ SUB-VISTA 1: RESUMEN Y GRÁFICOS ═══ */}
              {subVistaStats === 'resumen' && (
              <>
              {/* 4 KPIs Ejecutivos Principales */}
              <div className="seg-kpi-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginBottom: 14 }}>
                <KPICard
                  icon={<FolderOpen size={17} />}
                  label="Expedientes"
                  value={activeMetrics.totExp}
                  sub={`${activeMetrics.conDocs.toLocaleString('es-CO')} con PDFs · ${activeMetrics.sinDocs.toLocaleString('es-CO')} vacíos`}
                  color="#0C2146"
                  active={filtroEstadoAes === 'TODOS'}
                  onClick={() => setFiltroEstadoAes('TODOS')}
                />
                <KPICard
                  icon={<FileText size={17} />}
                  label="PDFs Totales"
                  value={activeMetrics.totDocs}
                  sub={`${activeMetrics.docsVerifAes.toLocaleString('es-CO')} verificados OK en OnBase`}
                  color="#0C2146"
                  active={filtroEstadoAes === 'CON_DOCS'}
                  onClick={() => setFiltroEstadoAes(filtroEstadoAes === 'CON_DOCS' ? 'TODOS' : 'CON_DOCS')}
                />
                <KPICard
                  icon={<CheckCircle size={17} />}
                  label="En AES (Confirmados)"
                  value={activeMetrics.docsAes}
                  badge={`· ${activeMetrics.pctAes}%`}
                  sub={`${activeMetrics.expCompAes.toLocaleString('es-CO')} exp. al 100% en AES`}
                  color="#003893"
                  active={filtroEstadoAes === 'CARGADO_AES' || filtroEstadoAes === 'CON_ALGUNO_AES'}
                  onClick={() => setFiltroEstadoAes(filtroEstadoAes === 'CON_ALGUNO_AES' ? 'TODOS' : 'CON_ALGUNO_AES')}
                />
                <KPICard
                  icon={<Clock size={17} />}
                  label="Pendientes AES"
                  value={activeMetrics.docsPendAes}
                  badge={`· ${activeMetrics.totDocs > 0 ? (100 - activeMetrics.pctAes).toFixed(1) : '0.0'}%`}
                  sub={`En ${activeMetrics.expPendAes.toLocaleString('es-CO')} expediente(s) por subir`}
                  color="#F59E0B"
                  active={filtroEstadoAes === 'PENDIENTE_AES'}
                  onClick={() => setFiltroEstadoAes(filtroEstadoAes === 'PENDIENTE_AES' ? 'TODOS' : 'PENDIENTE_AES')}
                />
              </div>

              {/* Termómetro de Cargue AES (OnBase) — Estilo Limpio Institucional */}
              <div style={{
                background: '#FFFFFF', borderRadius: 12, padding: '16px 20px', marginBottom: 16,
                border: '1px solid #E2E8F0', boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 800, color: '#0C2146' }}>
                      Termómetro de Cargue AES (OnBase)
                    </span>
                    <span style={{
                      fontSize: 11, fontWeight: 700, color: '#003893',
                      background: '#EFF6FF', border: '1px solid #BFDBFE',
                      padding: '2px 9px', borderRadius: 999
                    }}>
                      Meta: 100%
                    </span>
                    {(selectedUserObj || selectedSupObj) && (
                      <span style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>
                        {selectedUserObj ? `· ${selectedUserObj.usuario}` : `· Supervisor: ${selectedSupObj.supervisor_nombre}`}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 900, color: '#003893', fontVariantNumeric: 'tabular-nums' }}>
                    {activeMetrics.pctAes}%
                  </div>
                </div>
                <ProgressBar value={activeMetrics.pctAes} color="#003893" height={11} bg="#E2E8F0" />
                <div style={{
                  display: 'flex', justifyContent: 'space-between', fontSize: 10.5,
                  fontWeight: 600, color: '#64748B', marginTop: 6, fontVariantNumeric: 'tabular-nums'
                }}>
                  <span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span>
                </div>
              </div>

              {/* 2 Gráficos de Anillo (50% / 50%) */}
              <div className="seg-charts-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 16, marginBottom: 16 }}>
                <div style={{ background: '#FFFFFF', borderRadius: 12, padding: '18px 20px', boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)', border: '1px solid #E2E8F0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h3 style={{ fontSize: 13.5, fontWeight: 800, color: '#0C2146', margin: 0 }}>
                      Estado de Documentos en AES (OnBase)
                    </h3>
                    <span style={{ fontSize: 10.5, color: '#64748B', fontWeight: 600 }}>Clic para filtrar</span>
                  </div>
                  <SVGDoughnutChart
                    centerTitle="PDFs"
                    activeFilter={filtroEstadoAes}
                    onSliceClick={(id) => {
                      setFiltroEstadoAes(filtroEstadoAes === id ? 'TODOS' : id);
                      if (filtroEstadoAes !== id) setSubVistaStats('expedientes');
                    }}
                    data={[
                      { id: 'CON_ALGUNO_AES', label: 'Confirmados en AES', value: activeMetrics.docsAes, color: '#003893' },
                      { id: 'PENDIENTE_AES', label: 'Pendientes por subir', value: activeMetrics.docsPendAes, color: '#F59E0B' }
                    ]}
                  />
                </div>

                <div style={{ background: '#FFFFFF', borderRadius: 12, padding: '18px 20px', boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)', border: '1px solid #E2E8F0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h3 style={{ fontSize: 13.5, fontWeight: 800, color: '#0C2146', margin: 0 }}>
                      Estado de Expedientes (Local vs AES)
                    </h3>
                    <span style={{ fontSize: 10.5, color: '#64748B', fontWeight: 600 }}>Clic para filtrar</span>
                  </div>
                  <SVGDoughnutChart
                    centerTitle="Exp."
                    activeFilter={filtroEstadoAes}
                    onSliceClick={(id) => {
                      setFiltroEstadoAes(filtroEstadoAes === id ? 'TODOS' : id);
                      if (filtroEstadoAes !== id) setSubVistaStats('expedientes');
                    }}
                    data={[
                      { id: 'CARGADO_AES', label: '100% en AES', value: activeMetrics.expCompAes, color: '#003893' },
                      { id: 'PENDIENTE_AES', label: 'Con PDFs pendientes', value: Math.max(0, activeMetrics.conDocs - activeMetrics.expCompAes), color: '#60A5FA' },
                      { id: 'SIN_DOCS', label: 'Vacíos', value: activeMetrics.sinDocs, color: '#CE1126' }
                    ]}
                  />
                </div>
              </div>

              {/* Gráfico Horizontal Comparativo a Todo lo Ancho */}
              <div style={{ background: '#FFFFFF', borderRadius: 12, padding: '18px 20px', boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)', border: '1px solid #E2E8F0', marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                  <h3 style={{ fontSize: 13.5, fontWeight: 800, color: '#0C2146', margin: 0 }}>
                    {filtroUsuarioStats === 'todos'
                      ? 'Comparativo Local vs AES por Responsable'
                      : 'Comparativo Local vs AES por Ficha / Serie TRD'}
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 11.5, fontWeight: 600, color: '#334155' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 2, background: '#0C2146', display: 'inline-block' }} />
                      Local (PDFs)
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 2, background: '#60A5FA', display: 'inline-block' }} />
                      Cargados en AES
                    </span>
                  </div>
                </div>
                {filtroUsuarioStats === 'todos' ? (
                  <DualInteractiveBarChart
                    selectedId={filtroUsuarioStats}
                    onSelect={(uid) => setFiltroUsuarioStats(String(uid))}
                    data={filteredUsersList.slice(0, 12).map(u => ({
                      id: u.user_id,
                      label: u.usuario,
                      subLabel: `${u.expedientes_asignados} exp.`,
                      pctLocal: Number(u.porcentaje_cargue) || 0,
                      pctAes: Number(u.porcentaje_aes) || 0,
                      docsLocal: Number(u.total_documentos) || 0,
                      docsAes: Number(u.documentos_cargados_aes) || 0
                    }))}
                  />
                ) : (
                  <DualInteractiveBarChart
                    selectedId={filtroFichaGrupo}
                    onSelect={(fcode) => setFiltroFichaGrupo(filtroFichaGrupo === fcode ? 'todas' : fcode)}
                    data={userFichasList.map(f => ({
                      id: f.grupo_codigo,
                      label: `${f.grupo_codigo} — ${f.grupo_nombre || ''}`,
                      subLabel: `${f.expedientes_asignados} exp.`,
                      pctLocal: Number(f.porcentaje_cargue) || 0,
                      pctAes: Number(f.porcentaje_aes) || 0,
                      docsLocal: Number(f.total_documentos) || 0,
                      docsAes: Number(f.documentos_cargados_aes) || 0
                    }))}
                  />
                )}
              </div>
              </>
              )}

              {/* ═══ SUB-VISTA 2: COBERTURA TRD Y NO APLICA ═══ */}
              {/* ── 4.5. ESTADÍSTICA INTERACTIVA POR SERIES Y SUBSERIES DOCUMENTALES TRD: CARGADAS EN AUTOMATIZADOR VS PENDIENTES PARA TRÁMITE + VIGENCIA ── */}
              {subVistaStats === 'trd' && (
              <div style={{
                background: '#fff', borderRadius: 14, padding: 22,
                boxShadow: '0 2px 14px rgba(0,0,0,.06)', marginBottom: 24,
                border: '2px solid #cbd5e1'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14, marginBottom: 14 }}>
                  <div>
                    <h2 style={{ fontSize: 17, fontWeight: 900, color: '#0C2146', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                      🗂️ Control de Series y Subseries Documentales TRD — Cargadas en el Automatizador vs. Pendientes para Trámite
                    </h2>
                    <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
                      Visibilidad integral del catálogo oficial TRD: identifique al instante qué <strong>Series y Subseries ya están cargadas en el Automatizador</strong>, cuáles ya están en <strong>AES (OnBase)</strong> y cuáles están <strong>Pendientes para Trámite</strong>.
                    </p>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {/* Selector de Vista: Catálogo Completo TRD vs Desglose por Vigencia */}
                    <div style={{ display: 'flex', background: '#f1f5f9', padding: 3, borderRadius: 9, border: '1px solid #cbd5e1' }}>
                      <button
                        type="button"
                        onClick={() => setVistaSeriesTrd('catalogo')}
                        style={{
                          padding: '6px 12px', borderRadius: 7, border: 'none', cursor: 'pointer',
                          fontSize: 11.5, fontWeight: 800,
                          background: vistaSeriesTrd === 'catalogo' ? '#0C2146' : 'transparent',
                          color: vistaSeriesTrd === 'catalogo' ? '#fff' : '#475569'
                        }}
                      >
                        🗂️ Catálogo TRD ({resumenCatalogoTrd.cargadasAutomatizador} Cargadas · {resumenCatalogoTrd.pendientesTramiteTotal} Pendientes)
                      </button>
                      <button
                        type="button"
                        onClick={() => setVistaSeriesTrd('vigencia')}
                        style={{
                          padding: '6px 12px', borderRadius: 7, border: 'none', cursor: 'pointer',
                          fontSize: 11.5, fontWeight: 800,
                          background: vistaSeriesTrd === 'vigencia' ? '#0C2146' : 'transparent',
                          color: vistaSeriesTrd === 'vigencia' ? '#fff' : '#475569'
                        }}
                      >
                        📅 Desglose por Vigencia
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: 8, padding: '6px 12px' }}>
                      <Search size={14} color="#64748b" />
                      <input
                        type="text"
                        placeholder="Buscar código TRD, serie, subserie o dependencia..."
                        value={searchSerieTerm}
                        onChange={e => setSearchSerieTerm(e.target.value)}
                        style={{ border: 'none', outline: 'none', background: 'transparent', fontSize: 12, width: 255, fontWeight: 600 }}
                      />
                      {searchSerieTerm && (
                        <button onClick={() => setSearchSerieTerm('')} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#9ca3af', padding: 0 }}>
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={descargarExcelSeriesVigencia}
                      disabled={isExporting}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px',
                        background: 'linear-gradient(135deg, #003893 0%, #0C2146 100%)',
                        color: '#fff', border: 'none', borderRadius: 8, cursor: isExporting ? 'not-allowed' : 'pointer',
                        fontSize: 12, fontWeight: 700, boxShadow: '0 2px 8px rgba(12, 33, 70, 0.2)'
                      }}
                      title="Descargar Excel con el Catálogo TRD completo (Cargadas en Automatizador vs Pendientes para Trámite) y Desglose por Vigencia"
                    >
                      <FileSpreadsheet size={14} />
                      Exportar Catálogo TRD (Excel)
                    </button>
                  </div>
                </div>

                {/* Tarjetas Resumen Clicables de Cobertura TRD (Cargadas en Automatizador vs Pendientes para Trámite) */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14 }}>
                  {[
                    {
                      id: 'TODOS',
                      title: '📚 Total Series y Subseries TRD',
                      value: resumenCatalogoTrd.total,
                      sub: 'Catálogo oficial configurado en el Centro',
                      color: '#0C2146',
                      bg: '#f8fafc',
                      border: '#cbd5e1'
                    },
                    {
                      id: 'CARGADA_AUTOMATIZADOR',
                      title: '✅ Cargadas en el Automatizador',
                      value: resumenCatalogoTrd.cargadasAutomatizador,
                      sub: `${resumenCatalogoTrd.total > 0 ? Math.round((resumenCatalogoTrd.cargadasAutomatizador / resumenCatalogoTrd.total) * 100) : 0}% del catálogo ya tiene expedientes con PDFs`,
                      color: '#003893',
                      bg: '#F0F5FF',
                      border: '#93C5FD'
                    },
                    {
                      id: 'CUMPLIMIENTO',
                      title: '% Cumplimiento TRD',
                      value: `${resumenCatalogoTrd.porcentajeCumplimiento}%`,
                      sub: `${resumenCatalogoTrd.cargadasAutomatizador} cargadas + ${resumenCatalogoTrd.noAplica} No Aplica de ${resumenCatalogoTrd.total}`,
                      color: '#0C2146',
                      bg: '#EFF6FF',
                      border: '#93C5FD'
                    },
                    {
                      id: 'NO_APLICA',
                      title: '🚫 No Aplica',
                      value: resumenCatalogoTrd.noAplica,
                      sub: 'Series marcadas como No Aplica (suman al cumplimiento)',
                      color: '#0C2146',
                      bg: '#F8FAFC',
                      border: '#BFDBFE'
                    },
                    {
                      id: 'PENDIENTE_TRAMITE_ALL',
                      title: '⏳ Pendientes para Trámite',
                      value: resumenCatalogoTrd.pendientesTramiteTotal,
                      sub: `${resumenCatalogoTrd.sinIniciar} sin iniciar (0 exp.) · ${resumenCatalogoTrd.enAperturaSinPdfs} en apertura sin PDFs`,
                      color: '#b45309',
                      bg: '#fffbeb',
                      border: '#fcd34d'
                    },
                    {
                      id: 'CON_CARGUE_AES',
                      title: '🚀 Con Expedientes Cargados en AES',
                      value: resumenCatalogoTrd.conCargueAes,
                      sub: 'Series/Subseries ya radicadas en OnBase',
                      color: '#1d4ed8',
                      bg: '#eff6ff',
                      border: '#93c5fd'
                    }
                  ].map(card => {
                    const isCardActive = vistaSeriesTrd === 'catalogo' && filtroEstadoCatalogoTrd === card.id;
                    return (
                      <div
                        key={card.id}
                        onClick={() => {
                          setVistaSeriesTrd('catalogo');
                          if (card.id === 'CUMPLIMIENTO') { setFiltroEstadoCatalogoTrd('TODOS'); return; }
                          setFiltroEstadoCatalogoTrd(isCardActive && card.id !== 'TODOS' ? 'TODOS' : card.id);
                        }}
                        title={`Clic para ver: ${card.title}`}
                        style={{
                          padding: '12px 15px',
                          borderRadius: 11,
                          background: isCardActive ? `${card.color}12` : card.bg,
                          border: isCardActive ? `2px solid ${card.color}` : `1.5px solid ${card.border}`,
                          cursor: 'pointer',
                          transition: 'all .15s ease'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: card.color }}>{card.title}</span>
                          <span style={{ fontSize: 22, fontWeight: 900, color: '#0f172a' }}>{card.value}</span>
                        </div>
                        <div style={{ fontSize: 11, color: '#475569', marginTop: 3, fontWeight: 600 }}>{card.sub}</div>
                      </div>
                    );
                  })}
                </div>

                {/* Píldoras Interactivas por Estado en Automatizador + Vigencia Documental */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14, paddingBottom: 12, borderBottom: '1px dashed #e2e8f0' }}>
                  {vistaSeriesTrd === 'catalogo' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#334155', textTransform: 'uppercase' }}>
                        🔎 Ver en Tabla TRD:
                      </span>
                      {[
                        { id: 'TODOS', label: `Todas (${resumenCatalogoTrd.total})`, color: '#334155', bg: '#f1f5f9' },
                        { id: 'CARGADA_AUTOMATIZADOR', label: `✅ Cargadas en Automatizador (${resumenCatalogoTrd.cargadasAutomatizador})`, color: '#0C2146', bg: '#DBEAFE' },
                        { id: 'PENDIENTE_TRAMITE_ALL', label: `⏳ Pendientes para Trámite (${resumenCatalogoTrd.pendientesTramiteTotal})`, color: '#b45309', bg: '#fef3c7' },
                        { id: 'SIN_INICIAR', label: `⚪ Sin Iniciar — 0 Exp. (${resumenCatalogoTrd.sinIniciar})`, color: '#475569', bg: '#f8fafc' },
                        { id: 'EN_APERTURA_SIN_PDFS', label: `🟡 En Apertura — Faltan PDFs (${resumenCatalogoTrd.enAperturaSinPdfs})`, color: '#c2410c', bg: '#ffedd5' },
                        { id: 'NO_APLICA', label: `🚫 No Aplica (${resumenCatalogoTrd.noAplica})`, color: '#0C2146', bg: '#F8FAFC' },
                        { id: 'CON_CARGUE_AES', label: `🚀 Ya en AES (${resumenCatalogoTrd.conCargueAes})`, color: '#1d4ed8', bg: '#dbeafe' }
                      ].map(p => {
                        const act = filtroEstadoCatalogoTrd === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setFiltroEstadoCatalogoTrd(act && p.id !== 'TODOS' ? 'TODOS' : p.id)}
                            style={{
                              padding: '5px 11px', borderRadius: 99, fontSize: 11, fontWeight: act ? 800 : 700,
                              background: act ? p.color : p.bg, color: act ? '#fff' : p.color,
                              border: `1.5px solid ${p.color}`, cursor: 'pointer'
                            }}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#334155', textTransform: 'uppercase' }}>
                      📅 Vigencia:
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiltroVigencia('todas')}
                      style={{
                        padding: '5px 12px', borderRadius: 99, fontSize: 11, fontWeight: 800,
                        background: filtroVigencia === 'todas' ? '#0C2146' : '#f1f5f9',
                        color: filtroVigencia === 'todas' ? '#fff' : '#0C2146',
                        border: '1.5px solid #0C2146', cursor: 'pointer'
                      }}
                    >
                      Todas ({expedientesForSeriesTable.length.toLocaleString('es-CO')} exp.)
                    </button>
                    {vigenciaBreakdown.map(v => {
                      const active = String(filtroVigencia) === String(v.vigencia);
                      return (
                        <button
                          key={v.vigencia}
                          type="button"
                          onClick={() => setFiltroVigencia(active ? 'todas' : String(v.vigencia))}
                          style={{
                            padding: '5px 12px', borderRadius: 99, fontSize: 11, fontWeight: 800,
                            background: active ? '#0284c7' : '#e0f2fe',
                            color: active ? '#fff' : '#0369a1',
                            border: '1.5px solid #0284c7', cursor: 'pointer',
                            display: 'inline-flex', alignItems: 'center', gap: 6
                          }}
                        >
                          <span>{v.vigencia}: <strong>{v.totExp.toLocaleString('es-CO')}</strong> exp.</span>
                          <span style={{
                            background: active ? 'rgba(255,255,255,0.22)' : '#DBEAFE',
                            color: active ? '#fff' : '#0C2146',
                            padding: '1px 7px', borderRadius: 99, fontSize: 10, fontWeight: 900
                          }}>
                            🚀 {v.expAes.toLocaleString('es-CO')} AES
                          </span>
                        </button>
                      );
                    })}
                    {filtroSerieTrd !== 'todas' && (
                      <button
                        type="button"
                        onClick={() => setFiltroSerieTrd('todas')}
                        style={{
                          padding: '5px 11px', borderRadius: 99, fontSize: 11, fontWeight: 800,
                          background: '#EFF6FF', color: '#003893', border: '1.5px solid #8b5cf6', cursor: 'pointer'
                        }}
                      >
                        ✕ Quitar Serie ({filtroSerieTrd})
                      </button>
                    )}
                  </div>
                </div>

                {/* VISTA A: CATÁLOGO COMPLETO TRD (CARGADAS EN AUTOMATIZADOR VS PENDIENTES PARA TRÁMITE) */}
                {vistaSeriesTrd === 'catalogo' ? (
                  <div style={{ overflowX: 'auto', maxHeight: 560, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 10 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
                        <tr style={{ background: '#f8fafc' }}>
                          {[
                            'Estado en Automatizador',
                            'Código TRD',
                            'Serie / Subserie Documental y Dependencia',
                            'Tipologías TRD',
                            'Vigencias',
                            'Total Expedientes',
                            'Con Docs (Local)',
                            'Total PDFs',
                            '🚀 Expedientes en AES',
                            '🚀 PDFs en AES / ⏳ Pend.',
                            '% Cargue AES'
                          ].map(h => (
                            <th key={h} style={{ padding: '10px 11px', textAlign: 'left', fontWeight: 800, color: '#0f172a', borderBottom: '2px solid #cbd5e1', background: '#f8fafc' }}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeCatalogoTrd.map((c) => {
                          const isSelected = String(filtroSerieTrd) === String(c.codigo_trd);
                          const isCargada = c.estado_automatizador === 'CARGADA_AUTOMATIZADOR';
                          const isEnApertura = c.estado_automatizador === 'EN_APERTURA_SIN_PDFS';
                          const isNoAplica = c.estado_automatizador === 'NO_APLICA';
                          const canToggleNoAplica = stats.viewer?.mode === 'admin' && !isCargada;
                          const noAplicaToggle = canToggleNoAplica ? (
                            <button
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); toggleNoAplicaTrd(c.codigo_trd, !isNoAplica); }}
                              disabled={savingNoAplica === c.codigo_trd}
                              title={isNoAplica ? 'Volver a contar esta serie como requerida' : 'Marcar esta serie como No Aplica: contará como cumplida en el % de cumplimiento'}
                              style={{
                                marginTop: 4, padding: '3px 8px', borderRadius: 6, fontSize: 10.5, fontWeight: 800,
                                background: isNoAplica ? '#fff' : '#F8FAFC', color: '#0C2146',
                                border: '1px solid #BFDBFE', cursor: 'pointer', width: 'fit-content'
                              }}
                            >
                              {savingNoAplica === c.codigo_trd ? 'Guardando...' : (isNoAplica ? '↩️ Quitar No Aplica' : '🚫 Marcar No Aplica')}
                            </button>
                          ) : null;
                          return (
                            <tr
                              key={c.codigo_trd}
                              onClick={() => {
                                if (c.total_expedientes > 0) {
                                  setFiltroSerieTrd(isSelected ? 'todas' : c.codigo_trd);
                                }
                              }}
                              title={c.total_expedientes > 0 ? 'Clic para filtrar los expedientes de esta Serie/Subserie TRD' : 'Serie/Subserie pendiente para trámite (sin expedientes aperturados aún)'}
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: isSelected
                                  ? '#DBEAFE'
                                  : isCargada
                                    ? '#ffffff'
                                    : isEnApertura
                                      ? '#fff7ed'
                                      : '#fafafa',
                                cursor: c.total_expedientes > 0 ? 'pointer' : 'default',
                                transition: 'background .15s'
                              }}
                            >
                              <td style={{ padding: '10px 11px', whiteSpace: 'nowrap' }}>
                                {isCargada ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                    <span style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 5,
                                      padding: '4px 10px', borderRadius: 99, fontSize: 11, fontWeight: 900,
                                      background: '#DBEAFE', color: '#0C2146', border: '1px solid #93C5FD', width: 'fit-content'
                                    }}>
                                      ✅ Cargada en Automatizador
                                    </span>
                                    {c.expedientes_cargados_aes > 0 ? (
                                      <span style={{ fontSize: 10, fontWeight: 800, color: '#1d4ed8', paddingLeft: 4 }}>
                                        🚀 Con cargue activo en AES
                                      </span>
                                    ) : (
                                      <span style={{ fontSize: 10, fontWeight: 700, color: '#b45309', paddingLeft: 4 }}>
                                        ⏳ Lista / Pendiente subir a AES
                                      </span>
                                    )}
                                  </div>
                                ) : isNoAplica ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                    <span style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 5,
                                      padding: '4px 10px', borderRadius: 99, fontSize: 11, fontWeight: 900,
                                      background: '#f3e8ff', color: '#0C2146', border: '1px solid #BFDBFE', width: 'fit-content'
                                    }}>
                                      🚫 No Aplica (cuenta como cumplida)
                                    </span>
                                    {(c.no_aplica_motivo || c.no_aplica_por) && (
                                      <span style={{ fontSize: 10, fontWeight: 600, color: '#7e22ce', paddingLeft: 4, whiteSpace: 'normal', maxWidth: 220 }}>
                                        {c.no_aplica_motivo ? `Motivo: ${c.no_aplica_motivo}` : ''}{c.no_aplica_por ? ` · ${c.no_aplica_por}` : ''}
                                      </span>
                                    )}
                                    {noAplicaToggle}
                                  </div>
                                ) : isEnApertura ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                    <span style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 5,
                                      padding: '4px 10px', borderRadius: 99, fontSize: 11, fontWeight: 900,
                                      background: '#ffedd5', color: '#9a3412', border: '1px solid #fdba74', width: 'fit-content'
                                    }}>
                                      🟡 Pendiente Trámite (En Apertura)
                                    </span>
                                    <span style={{ fontSize: 10, fontWeight: 700, color: '#c2410c', paddingLeft: 4 }}>
                                      {c.total_expedientes} exp. creados sin PDFs aún
                                    </span>
                                    {noAplicaToggle}
                                  </div>
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                    <span style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 5,
                                      padding: '4px 10px', borderRadius: 99, fontSize: 11, fontWeight: 800,
                                      background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', width: 'fit-content'
                                    }}>
                                      ⏳ Pendiente para Trámite
                                    </span>
                                    {noAplicaToggle}
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: '10px 11px', fontFamily: 'monospace', fontWeight: 900, color: '#0f172a', whiteSpace: 'nowrap' }}>
                                <div>{c.codigo_trd}</div>
                                <span style={{
                                  fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 4,
                                  background: c.tipo_trd === 'SUBSERIE' ? '#f3e8ff' : '#e0f2fe',
                                  color: c.tipo_trd === 'SUBSERIE' ? '#0C2146' : '#0369a1'
                                }}>
                                  {c.tipo_trd}
                                </span>
                              </td>
                              <td style={{ padding: '10px 11px' }}>
                                {c.nombre_subserie ? (
                                  <>
                                    <div style={{ fontWeight: 800, color: '#0f172a' }}>{c.nombre_subserie}</div>
                                    <div style={{ fontSize: 11, color: '#475569', fontWeight: 600 }}>Serie: {c.nombre_serie}</div>
                                  </>
                                ) : (
                                  <div style={{ fontWeight: 800, color: '#0f172a' }}>{c.nombre_trd}</div>
                                )}
                                <div style={{ fontSize: 10.5, color: '#64748b', fontWeight: 500, marginTop: 2 }}>
                                  🏛️ {c.dependencia}
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#475569', textAlign: 'center' }}>
                                {c.total_tipologias_trd}
                              </td>
                              <td style={{ padding: '10px 11px', whiteSpace: 'nowrap' }}>
                                {c.vigencias.length > 0 ? (
                                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                    {c.vigencias.map(v => (
                                      <span key={v} style={{
                                        padding: '2px 7px', borderRadius: 99, fontSize: 10.5, fontWeight: 800,
                                        background: v === '2026' ? '#dbeafe' : '#fef3c7',
                                        color: v === '2026' ? '#1e40af' : '#92400e'
                                      }}>
                                        {v}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600 }}>Sin iniciar</span>
                                )}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 900, color: c.total_expedientes > 0 ? '#0f172a' : '#94a3b8', fontSize: 13 }}>
                                {c.total_expedientes.toLocaleString('es-CO')}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: c.expedientes_con_docs > 0 ? '#2563eb' : '#94a3b8' }}>
                                {c.expedientes_con_docs.toLocaleString('es-CO')}
                                {c.total_expedientes > 0 && (
                                  <span style={{ fontSize: 11, color: '#64748b', marginLeft: 4 }}>({c.porcentaje_cargue}%)</span>
                                )}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: c.total_documentos > 0 ? '#0f172a' : '#94a3b8' }}>
                                {c.total_documentos.toLocaleString('es-CO')}
                              </td>
                              <td style={{ padding: '10px 11px', background: c.expedientes_cargados_aes > 0 ? '#F0F5FF' : 'transparent', fontWeight: 800, color: c.expedientes_cargados_aes > 0 ? '#003893' : '#94a3b8' }}>
                                {c.expedientes_cargados_aes > 0 ? (
                                  <>
                                    <div>🚀 {c.expedientes_cargados_aes.toLocaleString('es-CO')} exp.</div>
                                    <div style={{ fontSize: 10.5, color: '#0C2146', fontWeight: 700 }}>
                                      ✅ {c.expedientes_completos_aes.toLocaleString('es-CO')} al 100%
                                    </div>
                                  </>
                                ) : '0 exp.'}
                              </td>
                              <td style={{ padding: '10px 11px', fontSize: 11.5 }}>
                                {c.total_documentos > 0 ? (
                                  <>
                                    <div style={{ fontWeight: 800, color: '#003893' }}>🚀 {c.documentos_cargados_aes.toLocaleString('es-CO')} AES</div>
                                    <div style={{ fontWeight: 700, color: c.documentos_pendientes_aes > 0 ? '#b45309' : '#64748b' }}>
                                      ⏳ {c.documentos_pendientes_aes.toLocaleString('es-CO')} pend.
                                    </div>
                                  </>
                                ) : (
                                  <span style={{ color: '#94a3b8' }}>—</span>
                                )}
                              </td>
                              <td style={{ padding: '10px 11px', minWidth: 135 }}>
                                {c.total_documentos > 0 ? (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <ProgressBar value={c.porcentaje_aes} color="#1D4ED8" height={8} bg="#DBEAFE" />
                                    <span style={{ fontSize: 12, fontWeight: 800, color: '#003893', minWidth: 40 }}>{c.porcentaje_aes}%</span>
                                  </div>
                                ) : (
                                  <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>Pendiente trámite</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {activeCatalogoTrd.length === 0 && (
                          <tr>
                            <td colSpan={11} style={{ padding: 26, textAlign: 'center', color: '#9ca3af' }}>
                              No hay Series o Subseries TRD que coincidan con el filtro seleccionado.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  /* VISTA B: TABLA DE SERIES Y SUBSERIES DOCUMENTALES TRD DESGLOSADA POR VIGENCIA */
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: '#f8fafc' }}>
                          {[
                            'Vigencia',
                            'Código TRD',
                            'Serie / Subserie Documental y Dependencia',
                            'Total Expedientes',
                            'Con Docs (Local)',
                            'Sin Docs',
                            '🚀 Expedientes Cargados en AES',
                            '⏳ Exp. Pendientes AES',
                            'Total PDFs',
                            '🚀 PDFs en AES / ⏳ Pend.',
                            '% Cargue AES'
                          ].map(h => (
                            <th key={h} style={{ padding: '10px 11px', textAlign: 'left', fontWeight: 800, color: '#0f172a', borderBottom: '2px solid #cbd5e1' }}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeSeriesVigencia.map((sv) => {
                          const isSelected =
                            String(filtroSerieTrd) === String(sv.codigo_trd) &&
                            (filtroVigencia === 'todas' || String(filtroVigencia) === String(sv.vigencia));
                          return (
                            <tr
                              key={sv.key}
                              onClick={() => {
                                if (isSelected) {
                                  setFiltroSerieTrd('todas');
                                } else {
                                  setFiltroSerieTrd(sv.codigo_trd);
                                  setFiltroVigencia(sv.vigencia);
                                }
                              }}
                              title="Clic para filtrar el tablero por esta Serie/Subserie TRD y Vigencia"
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: isSelected ? '#F0F5FF' : 'transparent',
                                cursor: 'pointer',
                                transition: 'background .15s'
                              }}
                            >
                              <td style={{ padding: '10px 11px' }}>
                                <span style={{
                                  display: 'inline-block', padding: '3px 9px', borderRadius: 99,
                                  fontSize: 11, fontWeight: 900,
                                  background: sv.vigencia === '2026' ? '#dbeafe' : '#fef3c7',
                                  color: sv.vigencia === '2026' ? '#1e40af' : '#92400e',
                                  border: sv.vigencia === '2026' ? '1px solid #93c5fd' : '1px solid #fcd34d'
                                }}>
                                  📅 {sv.vigencia}
                                </span>
                              </td>
                              <td style={{ padding: '10px 11px', fontFamily: 'monospace', fontWeight: 900, color: '#0f172a' }}>
                                <div>{sv.codigo_trd}</div>
                                <span style={{
                                  fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 4,
                                  background: sv.tipo_trd === 'SUBSERIE' ? '#f3e8ff' : '#e0f2fe',
                                  color: sv.tipo_trd === 'SUBSERIE' ? '#0C2146' : '#0369a1'
                                }}>
                                  {sv.tipo_trd}
                                </span>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: '#0f172a' }}>
                                {sv.nombre_trd}
                                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 500, marginTop: 2 }}>
                                  🏛️ {sv.dependencia}
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 900, color: '#0f172a', fontSize: 13 }}>
                                {sv.total_expedientes.toLocaleString('es-CO')}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#2563eb' }}>
                                {sv.expedientes_con_docs.toLocaleString('es-CO')}
                                <span style={{ fontSize: 11, color: '#64748b', marginLeft: 4 }}>({sv.porcentaje_cargue}%)</span>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: sv.expedientes_sin_docs > 0 ? '#dc2626' : '#64748b' }}>
                                {sv.expedientes_sin_docs.toLocaleString('es-CO')}
                              </td>
                              <td style={{ padding: '10px 11px', background: '#F0F5FF', fontWeight: 900, color: '#003893' }}>
                                <div style={{ fontSize: 13 }}>
                                  🚀 {sv.expedientes_cargados_aes.toLocaleString('es-CO')} exp. en AES
                                </div>
                                <div style={{ fontSize: 10.5, color: '#0C2146', fontWeight: 700 }}>
                                  ✅ {sv.expedientes_completos_aes.toLocaleString('es-CO')} al 100% ({sv.porcentaje_exp_aes}% del total)
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: sv.expedientes_pendientes_aes > 0 ? '#b45309' : '#64748b' }}>
                                {sv.expedientes_pendientes_aes.toLocaleString('es-CO')} exp.
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: '#334155' }}>
                                {sv.total_documentos.toLocaleString('es-CO')}
                              </td>
                              <td style={{ padding: '10px 11px', fontSize: 11.5 }}>
                                <div style={{ fontWeight: 800, color: '#003893' }}>
                                  🚀 {sv.documentos_cargados_aes.toLocaleString('es-CO')} en AES
                                </div>
                                <div style={{ fontWeight: 700, color: sv.documentos_pendientes_aes > 0 ? '#b45309' : '#64748b' }}>
                                  ⏳ {sv.documentos_pendientes_aes.toLocaleString('es-CO')} pend.
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px', minWidth: 140 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <ProgressBar value={sv.porcentaje_aes} color="#1D4ED8" height={8} bg="#DBEAFE" />
                                  <span style={{ fontSize: 12, fontWeight: 800, color: '#003893', minWidth: 42 }}>
                                    {sv.porcentaje_aes}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {activeSeriesVigencia.length === 0 && (
                          <tr>
                            <td colSpan={11} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>
                              No se encontraron Series o Subseries TRD con los filtros actuales.
                            </td>
                          </tr>
                        )}
                      </tbody>
                      {activeSeriesVigencia.length > 0 && (() => {
                        const totExp = activeSeriesVigencia.reduce((acc, r) => acc + r.total_expedientes, 0);
                        const conDocs = activeSeriesVigencia.reduce((acc, r) => acc + r.expedientes_con_docs, 0);
                        const sinDocs = activeSeriesVigencia.reduce((acc, r) => acc + r.expedientes_sin_docs, 0);
                        const expAes = activeSeriesVigencia.reduce((acc, r) => acc + r.expedientes_cargados_aes, 0);
                        const expCompAes = activeSeriesVigencia.reduce((acc, r) => acc + r.expedientes_completos_aes, 0);
                        const expPendAes = activeSeriesVigencia.reduce((acc, r) => acc + r.expedientes_pendientes_aes, 0);
                        const totDocs = activeSeriesVigencia.reduce((acc, r) => acc + r.total_documentos, 0);
                        const docsAes = activeSeriesVigencia.reduce((acc, r) => acc + r.documentos_cargados_aes, 0);
                        const docsPendAes = activeSeriesVigencia.reduce((acc, r) => acc + r.documentos_pendientes_aes, 0);
                        const pctLocal = totExp > 0 ? ((conDocs / totExp) * 100).toFixed(1) : '0.0';
                        const pctAes = totDocs > 0 ? Number(((docsAes / totDocs) * 100).toFixed(1)) : 0;
                        return (
                          <tfoot>
                            <tr style={{ background: '#f1f5f9', borderTop: '2px solid #94a3a8', fontWeight: 900 }}>
                              <td colSpan={3} style={{ padding: '11px', color: '#0C2146', fontSize: 12.5 }}>
                                Σ TOTAL CONSOLIDADO ({activeSeriesVigencia.length} Series / Subseries × Vigencia)
                              </td>
                              <td style={{ padding: '11px', color: '#0f172a', fontSize: 13 }}>{totExp.toLocaleString('es-CO')}</td>
                              <td style={{ padding: '11px', color: '#2563eb' }}>{conDocs.toLocaleString('es-CO')} ({pctLocal}%)</td>
                              <td style={{ padding: '11px', color: sinDocs > 0 ? '#dc2626' : '#64748b' }}>{sinDocs.toLocaleString('es-CO')}</td>
                              <td style={{ padding: '11px', background: '#DBEAFE', color: '#0C2146' }}>
                                🚀 {expAes.toLocaleString('es-CO')} exp. en AES
                                <div style={{ fontSize: 10.5, fontWeight: 700 }}>✅ {expCompAes.toLocaleString('es-CO')} al 100%</div>
                              </td>
                              <td style={{ padding: '11px', color: '#b45309' }}>{expPendAes.toLocaleString('es-CO')} exp.</td>
                              <td style={{ padding: '11px', color: '#0f172a' }}>{totDocs.toLocaleString('es-CO')}</td>
                              <td style={{ padding: '11px', fontSize: 11.5 }}>
                                <div style={{ color: '#003893' }}>🚀 {docsAes.toLocaleString('es-CO')} AES</div>
                                <div style={{ color: '#b45309' }}>⏳ {docsPendAes.toLocaleString('es-CO')} pend.</div>
                              </td>
                              <td style={{ padding: '11px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <ProgressBar value={pctAes} color="#1D4ED8" height={8} bg="#93C5FD" />
                                  <span style={{ fontSize: 12.5, fontWeight: 900, color: '#003893' }}>{pctAes}%</span>
                                </div>
                              </td>
                            </tr>
                          </tfoot>
                        );
                      })()}
                    </table>
                  </div>
                )}
              </div>
              )}

              {/* ═══ SUB-VISTA 3: SUPERVISORES Y USUARIOS ═══ */}
              {subVistaStats === 'ranking' && (
              <>
              {/* ── 5. TABLA INTERACTIVA DE SUPERVISORES (Vista Admin) ── */}
              {stats.viewer?.mode === 'admin' && filtroUsuarioStats === 'todos' && (stats.supervisores || []).length > 0 && (
                <div style={{ background: '#fff', borderRadius: 14, padding: 22, boxShadow: '0 2px 12px rgba(0,0,0,.06)', marginBottom: 24, border: '1.5px solid #bfdbfe' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <h2 style={{ fontSize: 16, fontWeight: 800, color: '#0C2146', margin: 0 }}>
                        👔 Avance por Supervisor de Contrato (Sistema Local vs Cargado en AES)
                      </h2>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
                        Haga clic en un Supervisor para filtrar sus contratistas y expedientes.
                      </p>
                    </div>
                    {filtroSupervisorStats !== 'todos' && (
                      <button
                        type="button"
                        onClick={() => setFiltroSupervisorStats('todos')}
                        style={{
                          padding: '6px 12px', background: '#eff6ff', color: '#1e40af',
                          border: '1px solid #93c5fd', borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer'
                        }}
                      >
                        ✕ Ver Todos los Supervisores
                      </button>
                    )}
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: '#eff6ff' }}>
                          {['Supervisor de Contrato', 'Contratistas', 'Exp. Asignados', 'Con Docs (Local)', 'Sin Docs', '🚀 Exp. Cargados en AES', 'Total PDFs', '🚀 PDFs Ya en AES', '⏳ Pendientes AES', '% Cargue AES', 'Acciones'].map(h => (
                            <th key={h} style={{ padding: '10px 11px', textAlign: 'left', fontWeight: 800, color: '#1e3a8a', borderBottom: '1px solid #bfdbfe' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(stats.supervisores || []).map((s, idx) => {
                          const isSupSelected = String(filtroSupervisorStats) === String(s.supervisor_id);
                          return (
                            <tr
                              key={s.supervisor_id || idx}
                              onClick={() => {
                                setFiltroSupervisorStats(isSupSelected ? 'todos' : String(s.supervisor_id));
                                setFiltroUsuarioStats('todos');
                              }}
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: isSupSelected ? '#eff6ff' : 'transparent',
                                cursor: 'pointer'
                              }}
                            >
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: '#0f172a' }}>
                                👔 {s.supervisor_nombre}
                                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 500 }}>CC {s.supervisor_documento || '—'} · {s.supervisor_cargo || 'SUPERVISOR'}</div>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#1e40af' }}>{s.total_contratistas}</td>
                              <td style={{ padding: '10px 11px', fontWeight: 700 }}>{(Number(s.expedientes_asignados) || 0).toLocaleString('es-CO')}</td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#2563eb' }}>{(Number(s.expedientes_con_docs) || 0).toLocaleString('es-CO')} ({s.porcentaje_cargue}%)</td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: Number(s.expedientes_sin_docs) > 0 ? '#dc2626' : '#64748b' }}>{(Number(s.expedientes_sin_docs) || 0).toLocaleString('es-CO')}</td>
                              <td style={{ padding: '10px 11px', fontWeight: 900, color: '#003893', background: '#F0F5FF' }}>
                                🚀 {(Number(s.expedientes_cargados_aes) || 0).toLocaleString('es-CO')} exp.
                                <div style={{ fontSize: 10, color: '#0C2146', fontWeight: 600 }}>✅ {s.expedientes_completos_aes || 0} al 100%</div>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#475569' }}>{(Number(s.total_documentos) || 0).toLocaleString('es-CO')}</td>
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: '#003893', background: '#F0F5FF' }}>
                                ✅ {(Number(s.documentos_cargados_aes) || 0).toLocaleString('es-CO')} PDFs
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: Number(s.documentos_pendientes_aes) > 0 ? '#b45309' : '#64748b' }}>
                                {(Number(s.documentos_pendientes_aes) || 0).toLocaleString('es-CO')} PDFs
                              </td>
                              <td style={{ padding: '10px 11px', minWidth: 135 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <ProgressBar value={s.porcentaje_aes || 0} color="#1D4ED8" height={8} bg="#DBEAFE" />
                                  <span style={{ fontSize: 12, fontWeight: 800, color: '#003893', minWidth: 42 }}>{s.porcentaje_aes || 0}%</span>
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px' }} onClick={e => e.stopPropagation()}>
                                <div style={{ display: 'flex', gap: 6 }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFiltroSupervisorStats(isSupSelected ? 'todos' : String(s.supervisor_id));
                                      setFiltroUsuarioStats('todos');
                                    }}
                                    style={{
                                      padding: '5px 9px', background: isSupSelected ? '#1e3a8a' : '#1e40af', color: '#fff',
                                      border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700
                                    }}
                                  >
                                    {isSupSelected ? '✓ Filtrado' : '👥 Filtrar'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => descargarExcelPendientes('todos', true, s.supervisor_id)}
                                    style={{
                                      padding: '5px 9px', background: '#EFF6FF', color: '#003893',
                                      border: '1px solid #93C5FD', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700
                                    }}
                                  >
                                    📊 Excel
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ── 6. TABLA INTERACTIVA DE CONTRATISTAS / USUARIOS (CON BUSCADOR Y COLUMNAS AES) ── */}
              {stats.viewer?.mode !== 'contratista' && (
                <div style={{ background: '#fff', borderRadius: 14, padding: 22, boxShadow: '0 2px 12px rgba(0,0,0,.06)', marginBottom: 24, border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 12 }}>
                    <div>
                      <h2 style={{ fontSize: 16, fontWeight: 800, color: '#0f172a', margin: 0 }}>
                        👤 Avance por Usuario / Contratista — Sistema Local vs. Cargado en AES (OnBase)
                      </h2>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
                        Haga clic en cualquier usuario para ver sus fichas encargadas y sus expedientes cargados en AES.
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: 8, padding: '6px 12px' }}>
                        <Search size={14} color="#64748b" />
                        <input
                          type="text"
                          placeholder="Buscar usuario, cédula o contrato..."
                          value={searchUserTerm}
                          onChange={e => setSearchUserTerm(e.target.value)}
                          style={{ border: 'none', outline: 'none', background: 'transparent', fontSize: 12, width: 230, fontWeight: 600 }}
                        />
                        {searchUserTerm && (
                          <button onClick={() => setSearchUserTerm('')} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#9ca3af', padding: 0 }}>
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: '#f8fafc' }}>
                          {['Usuario / Contratista', 'Supervisor (FUID)', 'Exp. Asignados', 'Con Docs (Local)', 'Sin Docs', '🚀 Exp. Cargados en AES', 'Total PDFs', '🚀 PDFs Ya en AES', '⏳ Pendientes AES', '% Cargue AES', 'Acciones'].map(h => (
                            <th key={h} style={{ padding: '10px 11px', textAlign: 'left', fontWeight: 800, color: '#334155', borderBottom: '2px solid #e2e8f0' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredUsersList.map((u, i) => {
                          const isUserSelected = String(filtroUsuarioStats) === String(u.user_id);
                          return (
                            <tr
                              key={u.user_id || i}
                              onClick={() => {
                                setFiltroUsuarioStats(isUserSelected ? 'todos' : String(u.user_id));
                                setFiltroFichaGrupo('todas');
                              }}
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: isUserSelected ? '#F0F5FF' : 'transparent',
                                cursor: 'pointer',
                                transition: 'background .15s'
                              }}
                            >
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: '#0f172a' }}>
                                👤 {u.usuario}
                                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 500 }}>
                                  CC {u.document_no || '—'} {u.contract_number ? `· Contrato ${u.contract_number}` : ''}
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px' }}>
                                {u.supervisor_nombre ? (
                                  <span style={{
                                    display: 'inline-block', padding: '2px 8px', borderRadius: 6,
                                    background: '#eff6ff', color: '#1e40af', border: '1px solid #bfdbfe',
                                    fontSize: 11, fontWeight: 700
                                  }}>
                                    👔 {u.supervisor_nombre}
                                  </span>
                                ) : <span style={{ color: '#9ca3af', fontSize: 11 }}>—</span>}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 800 }}>{(Number(u.expedientes_asignados) || 0).toLocaleString('es-CO')}</td>
                              <td style={{ padding: '10px 11px', color: '#2563eb', fontWeight: 700 }}>
                                {(Number(u.expedientes_con_docs) || 0).toLocaleString('es-CO')} ({u.porcentaje_cargue}%)
                              </td>
                              <td style={{ padding: '10px 11px', color: Number(u.expedientes_sin_docs) > 0 ? '#dc2626' : '#64748b', fontWeight: 700 }}>
                                {(Number(u.expedientes_sin_docs) || 0).toLocaleString('es-CO')}
                              </td>
                              <td style={{ padding: '10px 11px', background: '#F0F5FF', fontWeight: 900, color: '#003893' }}>
                                🚀 {(Number(u.expedientes_cargados_aes) || 0).toLocaleString('es-CO')} exp.
                                <div style={{ fontSize: 10, color: '#0C2146', fontWeight: 600 }}>
                                  ✅ {u.expedientes_completos_aes || 0} al 100%
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#334155' }}>
                                {(Number(u.total_documentos) || 0).toLocaleString('es-CO')}
                              </td>
                              <td style={{ padding: '10px 11px', background: '#F0F5FF', fontWeight: 800, color: '#003893' }}>
                                ✅ {(Number(u.documentos_cargados_aes) || 0).toLocaleString('es-CO')} PDFs
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: Number(u.documentos_pendientes_aes) > 0 ? '#b45309' : '#64748b' }}>
                                {(Number(u.documentos_pendientes_aes) || 0).toLocaleString('es-CO')} PDFs
                              </td>
                              <td style={{ padding: '10px 11px', minWidth: 140 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <ProgressBar value={u.porcentaje_aes || 0} color="#1D4ED8" height={8} bg="#DBEAFE" />
                                  <span style={{ fontSize: 12, fontWeight: 800, color: '#003893', minWidth: 42 }}>{u.porcentaje_aes || 0}%</span>
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px' }} onClick={e => e.stopPropagation()}>
                                <div style={{ display: 'flex', gap: 5 }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFiltroUsuarioStats(isUserSelected ? 'todos' : String(u.user_id));
                                      setFiltroFichaGrupo('todas');
                                    }}
                                    style={{
                                      padding: '5px 9px',
                                      background: isUserSelected ? '#003893' : '#F0F5FF',
                                      color: isUserSelected ? '#fff' : '#003893',
                                      border: '1px solid #93C5FD', borderRadius: 6, cursor: 'pointer',
                                      fontSize: 11, fontWeight: 800
                                    }}
                                  >
                                    {isUserSelected ? '✓ Viendo Usuario' : '🔎 Filtrar Usuario'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPdfTargetUserId(u.user_id);
                                      setShowInventoryPdfModal(true);
                                    }}
                                    style={{
                                      padding: '5px 8px', background: '#0C2146', color: '#fff',
                                      border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700
                                    }}
                                    title="Descargar FUID PDF"
                                  >
                                    FUID
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredUsersList.length === 0 && (
                          <tr>
                            <td colSpan={10} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>
                              No se encontraron usuarios con esos criterios.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ── 7. TABLA DE FICHAS / SERIES TRD DEL USUARIO SELECCIONADO (CLIC PARA FILTRAR FICHA) ── */}
              {filtroUsuarioStats !== 'todos' && (
                <div style={{ background: '#fff', borderRadius: 14, padding: 22, boxShadow: '0 2px 12px rgba(0,0,0,.06)', marginBottom: 24, border: '2px solid #93C5FD' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <h2 style={{ fontSize: 16, fontWeight: 800, color: '#0C2146', margin: 0 }}>
                        📊 Fichas / Series Documentales Asignadas a {selectedUserObj?.usuario} (Local vs Cargue AES)
                      </h2>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
                        Haga clic en cualquier Ficha o Serie TRD para filtrar abajo únicamente los expedientes de esa ficha.
                      </p>
                    </div>
                    {filtroFichaGrupo !== 'todas' && (
                      <button
                        type="button"
                        onClick={() => setFiltroFichaGrupo('todas')}
                        style={{
                          padding: '6px 12px', background: '#DBEAFE', color: '#0C2146',
                          border: '1px solid #93C5FD', borderRadius: 7, fontSize: 12, fontWeight: 800, cursor: 'pointer'
                        }}
                      >
                        ✕ Mostrar Todas las Fichas ({userFichasList.length})
                      </button>
                    )}
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: '#F0F5FF' }}>
                          {['Ficha / Serie', 'Programa / Subserie TRD', 'Exp. Asignados', 'Con Docs (Local)', 'Vacíos', 'Total PDFs', '🚀 PDFs Ya en AES', '⏳ Pendientes AES', '% Cargue AES'].map(h => (
                            <th key={h} style={{ padding: '10px 11px', textAlign: 'left', fontWeight: 800, color: '#0C2146', borderBottom: '1px solid #93C5FD' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {userFichasList.map((f, idx) => {
                          const code = f.grupo_codigo || f.ficha_grupo;
                          const isFichaSelected = String(filtroFichaGrupo) === String(code);
                          const pctAes = Number(f.porcentaje_aes) || 0;
                          return (
                            <tr
                              key={idx}
                              onClick={() => setFiltroFichaGrupo(isFichaSelected ? 'todas' : String(code))}
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: isFichaSelected ? '#DBEAFE' : 'transparent',
                                cursor: 'pointer'
                              }}
                            >
                              <td style={{ padding: '10px 11px', fontWeight: 900, color: '#0f172a', fontFamily: 'monospace' }}>
                                📁 {code}
                              </td>
                              <td style={{ padding: '10px 11px', color: '#334155', fontWeight: 600 }}>
                                {f.grupo_nombre || f.programa_o_serie}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 800 }}>{f.expedientes_asignados}</td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#2563eb' }}>
                                {f.expedientes_con_docs} ({f.porcentaje_cargue}%)
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: Number(f.expedientes_sin_docs) > 0 ? '#dc2626' : '#64748b' }}>
                                {f.expedientes_sin_docs}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700 }}>{f.total_documentos}</td>
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: '#003893', background: '#F0F5FF' }}>
                                ✅ {f.documentos_cargados_aes || 0} PDFs ({f.expedientes_completos_aes || 0} exp. 100%)
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: Number(f.documentos_pendientes_aes) > 0 ? '#b45309' : '#64748b' }}>
                                {f.documentos_pendientes_aes || 0} PDFs
                              </td>
                              <td style={{ padding: '10px 11px', minWidth: 150 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <ProgressBar value={pctAes} color="#1D4ED8" height={8} bg="#DBEAFE" />
                                  <span style={{ fontSize: 12, fontWeight: 800, color: '#003893', minWidth: 40 }}>{pctAes}%</span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {userFichasList.length === 0 && (
                          <tr>
                            <td colSpan={9} style={{ padding: 20, textAlign: 'center', color: '#9ca3af' }}>
                              Este usuario no tiene fichas o series asignadas.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              </>
              )}

              {/* ═══ SUB-VISTA 4: DETALLE DE EXPEDIENTES Y PDFs ═══ */}
              {subVistaStats === 'expedientes' && (
              <>
              {/* Píldoras de Filtro Rápido por Estado AES y Metadatos */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap',
                marginBottom: 14, padding: '12px 14px', background: '#FFFFFF',
                borderRadius: 12, border: '1px solid #E2E8F0'
              }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginRight: 4 }}>
                  Filtro rápido:
                </span>
                {[
                  { id: 'TODOS', label: `Todos (${activeMetrics.totExp.toLocaleString('es-CO')})`, color: '#0C2146', bg: '#F1F5F9' },
                  { id: 'CARGADO_AES', label: `100% en AES (${activeMetrics.expCompAes.toLocaleString('es-CO')})`, color: '#003893', bg: '#EFF6FF' },
                  { id: 'CON_ALGUNO_AES', label: `Con Docs AES (${activeMetrics.expAes.toLocaleString('es-CO')})`, color: '#1D4ED8', bg: '#DBEAFE' },
                  { id: 'PENDIENTE_AES', label: `Pendientes AES (${activeMetrics.expPendAes.toLocaleString('es-CO')})`, color: '#B45309', bg: '#FEF3C7' },
                  { id: 'VERIFICADO_AES', label: `Verificados OK (${activeMetrics.docsVerifAes.toLocaleString('es-CO')} PDFs)`, color: '#003893', bg: '#EFF6FF' },
                  { id: 'META_INCOMPLETOS', label: `Faltan Metadatos (${(activeMetrics.metaIncompletos || 0).toLocaleString('es-CO')})`, color: '#9A3412', bg: '#FFEDD5' },
                  { id: 'NOTIFICADOS_LISTOS', label: `Notificados (${(activeMetrics.notificadosListos || 0).toLocaleString('es-CO')})`, color: '#1E40AF', bg: '#DBEAFE' },
                  { id: 'SIN_DOCS', label: `Vacíos (${activeMetrics.sinDocs.toLocaleString('es-CO')})`, color: '#B91C1C', bg: '#FEE2E2' }
                ].map(p => {
                  const active = filtroEstadoAes === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setFiltroEstadoAes(active && p.id !== 'TODOS' ? 'TODOS' : p.id)}
                      style={{
                        padding: '4px 11px', borderRadius: 999, fontSize: 11.5,
                        fontWeight: active ? 700 : 600,
                        background: active ? p.color : p.bg,
                        color: active ? '#FFFFFF' : p.color,
                        border: `1px solid ${active ? p.color : 'transparent'}`,
                        cursor: 'pointer', transition: 'all .14s ease',
                        fontVariantNumeric: 'tabular-nums'
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              {/* ── 8. TABLA DETALLADA DE EXPEDIENTES CON SEMÁFORO AES Y DESPLEGABLE DE PDFS ── */}
              <div style={{ background: '#fff', borderRadius: 14, padding: 22, boxShadow: '0 2px 12px rgba(0,0,0,.06)', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <h2 style={{ fontSize: 16, fontWeight: 800, color: '#0f172a', margin: 0 }}>
                      📁 Detalle de Expedientes y Verificación de Cargue en AES ({filteredExpedientes.length.toLocaleString('es-CO')} expedientes)
                    </h2>
                    <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
                      Haga clic en <strong>"👁️ Ver Docs AES"</strong> en cualquier expediente para inspeccionar cuáles archivos PDF ya están cargados en OnBase y cuáles están pendientes.
                    </p>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: 8, padding: '7px 12px' }}>
                      <Search size={14} style={{ color: '#64748b' }} />
                      <input
                        type="text"
                        placeholder="Buscar por código (2026EX...), aprendiz, ficha, radicado o usuario..."
                        value={searchExpedienteTerm}
                        onChange={e => setSearchExpedienteTerm(e.target.value)}
                        style={{ border: 'none', outline: 'none', background: 'transparent', fontSize: 12.5, width: 320, fontWeight: 600 }}
                      />
                      {searchExpedienteTerm && (
                        <button onClick={() => setSearchExpedienteTerm('')} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#9ca3af', padding: 0 }}>
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ background: '#f8fafc' }}>
                        {['Código AES', 'Expediente / Titular', 'Ficha / Radicado', 'Subserie TRD', 'ResponsableAsignado', '📋 Metadatos (Centros)', 'PDFs en Sistema', '🚀 Estado en AES (OnBase)', '% Cargue AES', 'Acciones / Notificar'].map(h => (
                          <th key={h} style={{ padding: '10px 11px', textAlign: 'left', fontWeight: 800, color: '#334155', borderBottom: '2px solid #e2e8f0' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedExpedientes.map((exp) => {
                        const isExpanded = expandedExpId === exp.id;
                        const docsList = expDocsMap[exp.id] || [];
                        const pctAes = Number(exp.porcentaje_aes) || 0;
                        const reqMeta = Number(exp.metadatos_requeridos) || 0;
                        const dilMeta = Number(exp.metadatos_diligenciados) || 0;
                        const faltanMeta = exp.metadatos_faltantes || [];
                        return (
                          <>
                            <tr
                              key={exp.id}
                              onClick={() => toggleExpandExpediente(exp.id)}
                              style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: isExpanded ? '#F0F5FF' : 'transparent',
                                cursor: 'pointer'
                              }}
                            >
                              <td style={{ padding: '10px 11px', fontWeight: 800, color: exp.expediente_code ? '#003893' : '#64748b', fontFamily: 'monospace' }}>
                                {exp.expediente_code || `ID #${exp.id}`}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#0f172a' }} title={exp.title}>
                                {exp.title || exp.titular_o_asunto || 'Sin Título'}
                                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 500 }}>{exp.dependencia}</div>
                              </td>
                              <td style={{ padding: '10px 11px', fontFamily: 'monospace', fontWeight: 700, color: '#334155' }}>
                                {exp.ficha_grupo || '—'}
                              </td>
                              <td style={{ padding: '10px 11px', color: '#475569', fontWeight: 600 }}>
                                <div>{exp.subserie || '—'}</div>
                                <div style={{ fontSize: 10, color: '#64748b' }}>Vig. {exp.vigencia || '2026'}</div>
                              </td>
                              <td style={{ padding: '10px 11px', color: '#334155', fontSize: 11.5, fontWeight: 600 }}>
                                {exp.responsables_nombres || 'Sin Asignar'}
                              </td>
                              <td style={{ padding: '10px 11px' }} onClick={e => { e.stopPropagation(); openMetaModal(exp); }} title="Clic para abrir el Asistente Oficial de Metadatos de esta Serie">
                                {exp.metadatos_completos ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                    <span style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 4, width: 'fit-content',
                                      padding: '2px 8px', borderRadius: 99, fontSize: 10.5, fontWeight: 800,
                                      background: '#DBEAFE', color: '#0C2146', border: '1px solid #93C5FD'
                                    }}>
                                      ✅ Completos ({dilMeta}/{reqMeta})
                                    </span>
                                    {exp.notificado_listo_aes && (
                                      <span style={{
                                        display: 'inline-flex', alignItems: 'center', gap: 3, width: 'fit-content',
                                        padding: '1px 7px', borderRadius: 99, fontSize: 10, fontWeight: 800,
                                        background: '#DBEAFE', color: '#003893', border: '1px solid #93C5FD'
                                      }}>
                                        🔔 Notificado Listo
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                    <span style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 4, width: 'fit-content',
                                      padding: '2px 8px', borderRadius: 99, fontSize: 10.5, fontWeight: 800,
                                      background: '#ffedd5', color: '#9a3412', border: '1px solid #fdba74'
                                    }}>
                                      ⚠️ Faltan ({dilMeta}/{reqMeta})
                                    </span>
                                    <span style={{ fontSize: 10, color: '#c2410c', fontWeight: 600, maxWidth: 165, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={`Faltan: ${faltanMeta.join(', ')}`}>
                                      {faltanMeta.slice(0, 2).join(', ')}{faltanMeta.length > 2 ? '...' : ''}
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: '10px 11px', fontWeight: 700, color: '#1e293b' }}>
                                {exp.total_docs} PDF(s)
                                <div style={{ fontSize: 10, color: '#64748b', fontWeight: 500 }}>
                                  TRD: {exp.cargados}/{exp.total_requeridos} tipologías
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px' }}>
                                <AesStatusBadge
                                  estadoAes={exp.estado_aes}
                                  docsAes={exp.docs_cargados_aes}
                                  totalDocs={exp.total_docs}
                                  docsVerif={exp.docs_verificados_aes}
                                />
                              </td>
                              <td style={{ padding: '10px 11px', minWidth: 120 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <ProgressBar value={pctAes} color={pctAes >= 100 ? '#1D4ED8' : pctAes > 0 ? '#2563eb' : '#f59e0b'} height={8} />
                                  <span style={{ fontSize: 12, fontWeight: 800, minWidth: 38 }}>{pctAes}%</span>
                                </div>
                              </td>
                              <td style={{ padding: '10px 11px' }} onClick={e => e.stopPropagation()}>
                                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    onClick={() => openMetaModal(exp)}
                                    style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 4,
                                      padding: '5px 8px', borderRadius: 6, fontSize: 11, fontWeight: 800,
                                      background: exp.metadatos_completos ? '#f8fafc' : '#fff7ed',
                                      color: exp.metadatos_completos ? '#334155' : '#c2410c',
                                      border: exp.metadatos_completos ? '1px solid #cbd5e1' : '1.5px solid #fb923c',
                                      cursor: 'pointer'
                                    }}
                                    title="Diligenciar o verificar el Formato Oficial de Metadatos de esta Serie (Hoja Centros de Formación)"
                                  >
                                    <Edit3 size={12} /> Metadatos
                                  </button>
                                  {exp.estado_aes !== 'CARGADO_AES' && !exp.notificado_listo_aes && (
                                    <button
                                      type="button"
                                      onClick={() => notificarCargueExpedientes([exp.id], exp)}
                                      style={{
                                        display: 'inline-flex', alignItems: 'center', gap: 4,
                                        padding: '5px 8px', borderRadius: 6, fontSize: 11, fontWeight: 800,
                                        background: '#EFF6FF', color: '#0C2146',
                                        border: '1px solid #93C5FD', cursor: 'pointer'
                                      }}
                                      title="Notificar que este expediente ya tiene Metadatos y Documentos PDF cargados"
                                    >
                                      <Bell size={12} /> Notificar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandExpediente(exp.id)}
                                    style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 4,
                                      padding: '5px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                                      background: isExpanded ? '#003893' : '#eff6ff',
                                      color: isExpanded ? '#fff' : '#1d4ed8',
                                      border: isExpanded ? 'none' : '1px solid #bfdbfe',
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                    {isExpanded ? 'Ocultar' : `PDFs (${exp.total_docs})`}
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* Fila desplegable con los PDFs y su estado en AES (OnBase) */}
                            {isExpanded && (
                              <tr style={{ background: '#f8fafc' }}>
                                <td colSpan={10} style={{ padding: '14px 22px', borderBottom: '2px solid #93C5FD' }}>
                                  <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #cbd5e1', padding: 14 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                      <span style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>
                                        📄 Documentos del Expediente {exp.expediente_code || `#${exp.id}`} — {exp.title}
                                      </span>
                                      <span style={{ fontSize: 12, fontWeight: 700, color: '#003893' }}>
                                        ✅ {exp.docs_cargados_aes} de {exp.total_docs} documento(s) Ya Cargados en AES (OnBase)
                                      </span>
                                    </div>
                                    {loadingExpDocsId === exp.id ? (
                                      <div style={{ padding: 16, textAlign: 'center', color: '#64748b', fontSize: 12 }}>
                                        Consultando documentos y estado AES...
                                      </div>
                                    ) : docsList.length === 0 ? (
                                      <div style={{ padding: 16, textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>
                                        Este expediente aún no tiene archivos PDF cargados en el sistema.
                                      </div>
                                    ) : (
                                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                                        <thead>
                                          <tr style={{ background: '#f1f5f9' }}>
                                            {['#', 'Archivo PDF', 'Tipología Documental TRD', 'Fecha Doc.', 'Estado en AES (OnBase)', 'Verificación OnBase', 'Fecha/Hora Cargue AES', 'Ver PDF'].map(th => (
                                              <th key={th} style={{ padding: '7px 10px', textAlign: 'left', fontWeight: 700, color: '#334155' }}>{th}</th>
                                            ))}
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {docsList.map((doc, dIdx) => {
                                            const isAesLoaded = doc.status === 'Cargado';
                                            const isVerified = Number(doc.onbase_verified) > 0;
                                            return (
                                              <tr key={doc.id} style={{ borderBottom: '1px solid #f1f5f9', background: isAesLoaded ? '#F0F5FF40' : '#fffbeb40' }}>
                                                <td style={{ padding: '7px 10px', fontWeight: 700, color: '#64748b' }}>{dIdx + 1}</td>
                                                <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0f172a' }}>{doc.filename}</td>
                                                <td style={{ padding: '7px 10px', color: '#334155' }}>{doc.typology_name || '—'}</td>
                                                <td style={{ padding: '7px 10px', color: '#64748b' }}>
                                                  {doc.document_date ? new Date(doc.document_date).toLocaleDateString('es-CO') : '—'}
                                                </td>
                                                <td style={{ padding: '7px 10px' }}>
                                                  {isAesLoaded ? (
                                                    <span style={{
                                                      padding: '2px 9px', borderRadius: 99, fontSize: 11, fontWeight: 800,
                                                      background: '#DBEAFE', color: '#0C2146', border: '1px solid #93C5FD'
                                                    }}>
                                                      ✅ CARGADO EN AES
                                                    </span>
                                                  ) : (
                                                    <span style={{
                                                      padding: '2px 9px', borderRadius: 99, fontSize: 11, fontWeight: 800,
                                                      background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d'
                                                    }}>
                                                      ⏳ PENDIENTE SUBIR A AES
                                                    </span>
                                                  )}
                                                </td>
                                                <td style={{ padding: '7px 10px' }}>
                                                  {isVerified ? (
                                                    <span style={{ fontSize: 11, fontWeight: 700, color: '#003893' }}>
                                                      {doc.onbase_verify_stage || 'Verificado en OnBase'}
                                                    </span>
                                                  ) : (
                                                    <span style={{ fontSize: 11, color: '#94a3b8' }}>—</span>
                                                  )}
                                                </td>
                                                <td style={{ padding: '7px 10px', color: '#475569', fontSize: 11 }}>
                                                  {doc.load_date ? new Date(doc.load_date).toLocaleString('es-CO') : '—'}
                                                </td>
                                                <td style={{ padding: '7px 10px' }}>
                                                  <a
                                                    href={`/api/ades/view/${doc.id}`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    style={{
                                                      display: 'inline-flex', alignItems: 'center', gap: 4,
                                                      padding: '3px 8px', background: '#eff6ff', color: '#1d4ed8',
                                                      borderRadius: 5, textDecoration: 'none', fontWeight: 700, fontSize: 11
                                                    }}
                                                  >
                                                    <ExternalLink size={11} /> Abrir PDF
                                                  </a>
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </>
                        );
                      })}
                      {paginatedExpedientes.length === 0 && (
                        <tr>
                          <td colSpan={9} style={{ padding: 32, textAlign: 'center', color: '#9ca3af' }}>
                            No se encontraron expedientes con los filtros seleccionados.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Paginación de la tabla de expedientes */}
                {filteredExpedientes.length > EXP_PAGE_SIZE && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, paddingTop: 12, borderTop: '1px solid #e2e8f0', flexWrap: 'wrap', gap: 10 }}>
                    <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>
                      Mostrando {((expPage - 1) * EXP_PAGE_SIZE) + 1} – {Math.min(expPage * EXP_PAGE_SIZE, filteredExpedientes.length)} de {filteredExpedientes.length.toLocaleString('es-CO')} expedientes
                    </span>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <button
                        type="button"
                        disabled={expPage <= 1}
                        onClick={() => setExpPage(p => Math.max(1, p - 1))}
                        style={{
                          padding: '6px 12px', borderRadius: 7, border: '1px solid #cbd5e1',
                          background: expPage <= 1 ? '#f1f5f9' : '#fff', cursor: expPage <= 1 ? 'not-allowed' : 'pointer',
                          fontSize: 12, fontWeight: 700
                        }}
                      >
                        ← Anterior
                      </button>
                      <span style={{ fontSize: 12, fontWeight: 800, color: '#0f172a', padding: '0 8px' }}>
                        Página {expPage} de {totalExpPages}
                      </span>
                      <button
                        type="button"
                        disabled={expPage >= totalExpPages}
                        onClick={() => setExpPage(p => Math.min(totalExpPages, p + 1))}
                        style={{
                          padding: '6px 12px', borderRadius: 7, border: '1px solid #cbd5e1',
                          background: expPage >= totalExpPages ? '#f1f5f9' : '#fff', cursor: expPage >= totalExpPages ? 'not-allowed' : 'pointer',
                          fontSize: 12, fontWeight: 700
                        }}
                      >
                        Siguiente →
                      </button>
                    </div>
                  </div>
                )}
              </div>
              </>
              )}
            </>
          ) : (
            <div style={{ textAlign: 'center', padding: 60, color: '#9ca3af' }}>Sin datos. Haga clic en Actualizar.</div>
          )}
        </div>
      )}

      {/* ═══ TAB: PAQUETES ═══ */}
      {tab === 'paquetes' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <span style={{ fontSize: 13, color: '#6b7280' }}>{paquetes.length} paquete(s) registrado(s)</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={fetchPaquetes} style={{ padding: '8px 14px', background: '#f3f4f6', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                <RefreshCw size={14} /> Actualizar
              </button>
              <button onClick={openPaqModal} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: '#003893', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>
                <Package size={15} /> Crear Paquete
              </button>
            </div>
          </div>

          {loadingPaq ? (
            <div style={{ padding: 60, textAlign: 'center', color: '#9ca3af' }}>Cargando paquetes...</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
              {paquetes.map(p => (
                <div key={p.id} style={{ background: '#fff', borderRadius: 14, padding: 20, boxShadow: '0 2px 12px rgba(0,0,0,.07)', borderLeft: '4px solid #003893' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 15, color: '#111' }}>{p.nombre}</div>
                      <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{p.descripcion || 'Sin descripción'}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => verPaquete(p)} style={{ padding: '5px 10px', background: '#dbeafe', border: 'none', borderRadius: 6, cursor: 'pointer', color: '#1d4ed8', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Eye size={13} /> Ver
                      </button>
                      <button onClick={() => eliminarPaquete(p.id)} style={{ padding: '5px 8px', background: '#fef2f2', border: 'none', borderRadius: 6, cursor: 'pointer', color: '#ef4444' }}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 16, marginTop: 14, fontSize: 12 }}>
                    <div><span style={{ color: '#9ca3af' }}>Usuario: </span><strong>{p.usuario_nombre}</strong></div>
                    <div><span style={{ color: '#9ca3af' }}>Expedientes: </span><strong>{p.total_expedientes}</strong></div>
                  </div>
                  <div style={{ marginTop: 12, fontSize: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ color: '#6b7280', fontWeight: 600 }}>Avance Lote (AES):</span>
                      <strong style={{ color: '#003893' }}>
                        {p.total_docs > 0 ? Math.round((Number(p.docs_cargados) / Number(p.total_docs)) * 100) : 0}%
                      </strong>
                    </div>
                    <ProgressBar value={p.total_docs > 0 ? (Number(p.docs_cargados) / Number(p.total_docs)) * 100 : 0} color="#003893" />
                    <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 4, textAlign: 'right' }}>
                      {p.docs_cargados || 0} / {p.total_docs || 0} docs cargados en AES
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 6 }}>
                    Creado: {new Date(p.created_at).toLocaleDateString('es-CO')} por {p.creado_por || '—'}
                  </div>
                </div>
              ))}
              {paquetes.length === 0 && (
                <div style={{ gridColumn: '1/-1', padding: 60, textAlign: 'center', color: '#9ca3af' }}>
                  Sin paquetes. Haga clic en "Crear Paquete" para asignar expedientes por grupo a un usuario.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal ver paquete */}
      {viewPaq && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 700, maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>📦 {viewPaq.nombre}</h2>
              <button onClick={() => setViewPaq(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f9fafb' }}>
                  {['Código', 'Título', 'Estado', 'Automatizador', 'AES', '% Cargue'].map(h => (
                    <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 600, color: '#374151', borderBottom: '1px solid #e5e7eb' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paqItems.map(e => {
                  const pct = e.doc_count > 0 ? Math.round((Number(e.docs_cargados) / Number(e.doc_count)) * 100) : 0;
                  return (
                    <tr key={e.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td style={{ padding: '8px 12px', fontWeight: 600 }}>{e.expediente_code || `#${e.id}`}</td>
                      <td style={{ padding: '8px 12px', color: '#374151' }}>{e.title?.substring(0, 40)}</td>
                      <td style={{ padding: '8px 12px' }}>
                        <span style={{
                          padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 700,
                          background: e.estado_asignacion === 'Completado' ? '#DBEAFE' : e.estado_asignacion === 'En Proceso' ? '#dbeafe' : '#fef9c3',
                          color: e.estado_asignacion === 'Completado' ? '#0C2146' : e.estado_asignacion === 'En Proceso' ? '#1d4ed8' : '#92400e'
                        }}>{e.estado_asignacion || 'Pendiente'}</span>
                      </td>
                      <td style={{ padding: '8px 12px', color: '#111', fontWeight: 600 }}>{e.doc_count} <span style={{ fontSize: 10, color: '#6b7280', fontWeight: 'normal' }}>docs</span></td>
                      <td style={{ padding: '8px 12px', color: '#003893', fontWeight: 600 }}>{e.docs_cargados || 0} <span style={{ fontSize: 10, color: '#6b7280', fontWeight: 'normal' }}>docs</span></td>
                      <td style={{ padding: '8px 12px', minWidth: 100 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div style={{ flex: 1 }}><ProgressBar value={pct} color={pct >= 100 ? '#003893' : '#f59e0b'} /></div>
                          <span style={{ fontSize: 11, fontWeight: 700 }}>{pct}%</span>
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {paqItems.length === 0 && (
                  <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#9ca3af' }}>Sin expedientes en este paquete.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal crear paquete */}
      {showPaqModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 700, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>📦 Crear Paquete de Expedientes</h2>
              <button onClick={() => setShowPaqModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>NOMBRE DEL PAQUETE *</label>
                <input value={paqNombre} onChange={e => setPaqNombre(e.target.value)} placeholder="Ej: Paquete Regional Bogotá" style={{ width: '100%', padding: '9px 12px', border: '1.5px solid #d1d5db', borderRadius: 8, fontSize: 13, boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>ASIGNAR A USUARIO *</label>
                <select value={paqUser} onChange={e => setPaqUser(e.target.value)} style={{ width: '100%', padding: '9px 12px', border: '1.5px solid #d1d5db', borderRadius: 8, fontSize: 13 }}>
                  <option value=''>— Seleccione —</option>
                  {users.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                </select>
              </div>
            </div>
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>DESCRIPCIÓN (opcional)</label>
              <input value={paqDesc} onChange={e => setPaqDesc(e.target.value)} placeholder="Descripción del paquete..." style={{ width: '100%', padding: '9px 12px', border: '1px solid #d1d5db', borderRadius: 8, fontSize: 13, boxSizing: 'border-box' }} />
            </div>
            <div style={{ marginBottom: 20 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>EXPEDIENTES *</label>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <input value={searchPaqExp} onChange={e => setSearchPaqExp(e.target.value)} onKeyDown={e => e.key === 'Enter' && buscarExpPaq()} placeholder="Buscar expediente..." style={{ flex: 1, padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 8, fontSize: 13 }} />
                <button onClick={buscarExpPaq} style={{ padding: '8px 14px', background: '#003893', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>Buscar</button>
              </div>
              <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, maxHeight: 220, overflowY: 'auto' }}>
                {expParaPaq.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>Sin expedientes disponibles</div>
                ) : expParaPaq.map(e => (
                  <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', cursor: 'pointer', borderBottom: '1px solid #f3f4f6', background: paqExps.includes(e.id) ? '#F0F5FF' : '#fff' }}>
                    <input type="checkbox" checked={paqExps.includes(e.id)} onChange={() => setPaqExps(prev => prev.includes(e.id) ? prev.filter(x => x !== e.id) : [...prev, e.id])} style={{ accentColor: '#003893', width: 15, height: 15 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{e.expediente_code || `#${e.id}`} — {e.title?.substring(0, 45)}</div>
                      <div style={{ fontSize: 11, color: '#9ca3af' }}>{e.dependencia || 'Sin dep.'} · {e.doc_count} doc(s)</div>
                    </div>
                  </label>
                ))}
              </div>
              <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>{paqExps.length} expediente(s) seleccionado(s)</div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowPaqModal(false)} style={{ padding: '9px 20px', background: '#f3f4f6', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>Cancelar</button>
              <button onClick={guardarPaquete} disabled={savingPaq} style={{ padding: '9px 20px', background: savingPaq ? '#9ca3af' : '#003893', color: '#fff', border: 'none', borderRadius: 8, cursor: savingPaq ? 'not-allowed' : 'pointer', fontWeight: 700, fontSize: 13 }}>
                {savingPaq ? 'Creando...' : `Crear Paquete (${paqExps.length} exp.)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ TAB: ASIGNACIONES ═══ */}
      {tab === 'asignaciones' && (
        <div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 20, flexWrap: 'wrap' }}>
            <button onClick={openModal} style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px',
              background: '#003893', color: '#fff', border: 'none', borderRadius: 8,
              cursor: 'pointer', fontWeight: 700, fontSize: 13
            }}>
              <UserCheck size={15} /> Asignar Expedientes
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: '6px 12px' }}>
              <Search size={14} style={{ color: '#9ca3af' }} />
              <input value={filtroSearch} onChange={e => setFiltroSearch(e.target.value)}
                placeholder="Buscar..." style={{ border: 'none', outline: 'none', fontSize: 13, width: 180 }} />
            </div>
            <select value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)}
              style={{ padding: '8px 12px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 13, background: '#fff' }}>
              <option value="">Todos los estados</option>
              <option value="Pendiente">Pendiente</option>
              <option value="En Proceso">En Proceso</option>
              <option value="Completado">Completado</option>
            </select>
            <button onClick={fetchAsignaciones} style={{
              padding: '8px 14px', background: '#f3f4f6', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6
            }}><RefreshCw size={14} /> Actualizar</button>
          </div>

          <div style={{ background: '#fff', borderRadius: 14, boxShadow: '0 2px 12px rgba(0,0,0,.07)', overflow: 'hidden' }}>
            {loadingAsig ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af' }}>Cargando...</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f9fafb' }}>
                    {['Expediente', 'Usuario', 'Dependencia', 'Docs', 'Estado', 'Asignado', 'Acciones'].map(h => (
                      <th key={h} style={{ padding: '12px 14px', textAlign: 'left', fontWeight: 600, color: '#374151', borderBottom: '1px solid #e5e7eb' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {asignaciones.map(a => (
                    <tr key={a.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ fontWeight: 600, color: '#111' }}>{a.expediente_code || '—'}</div>
                        <div style={{ color: '#6b7280', fontSize: 11 }}>{a.expediente_titulo?.substring(0, 40)}</div>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 600 }}>{a.usuario_nombre}</td>
                      <td style={{ padding: '10px 14px', color: '#6b7280' }}>{a.dependencia || '—'}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{
                          background: Number(a.doc_count) > 0 ? '#DBEAFE' : '#fef9c3',
                          color: Number(a.doc_count) > 0 ? '#0C2146' : '#92400e',
                          padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 700
                        }}>{a.doc_count}</span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <select value={a.estado} onChange={e => cambiarEstado(a.id, e.target.value)}
                          style={{
                            padding: '4px 8px', borderRadius: 6, fontSize: 12, fontWeight: 600, border: '1px solid #e5e7eb',
                            background: a.estado === 'Completado' ? '#DBEAFE' : a.estado === 'En Proceso' ? '#dbeafe' : '#fef9c3',
                            color: a.estado === 'Completado' ? '#0C2146' : a.estado === 'En Proceso' ? '#1d4ed8' : '#92400e'
                          }}>
                          <option>Pendiente</option>
                          <option>En Proceso</option>
                          <option>Completado</option>
                        </select>
                      </td>
                      <td style={{ padding: '10px 14px', color: '#9ca3af', fontSize: 11 }}>
                        {a.assigned_at ? new Date(a.assigned_at).toLocaleDateString('es-CO') : '—'}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <button onClick={() => eliminarAsignacion(a.id)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ef4444', padding: 4 }}
                          title="Eliminar asignación">
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {asignaciones.length === 0 && (
                    <tr><td colSpan={7} style={{ padding: 40, textAlign: 'center', color: '#9ca3af' }}>
                      Sin asignaciones. Use el botón "Asignar Expedientes" para comenzar.
                    </td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ═══ MODAL: ASIGNAR ═══ */}
      {showModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 1000,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
        }}>
          <div style={{
            background: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 700,
            maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.2)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Asignar Expedientes a Usuario</h2>
              <button onClick={() => setShowModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>
                USUARIO *
              </label>
              <select value={selectedUser} onChange={e => setSelectedUser(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', border: '1.5px solid #d1d5db', borderRadius: 8, fontSize: 13 }}>
                <option value="">— Seleccione un usuario —</option>
                {users.map(u => (
                  <option key={u.id} value={u.id}>{u.full_name} {u.area ? `· ${u.area}` : ''}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>
                EXPEDIENTES SIN ASIGNAR
              </label>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <input value={searchExp} onChange={e => setSearchExp(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && buscarExp()}
                  placeholder="Buscar expediente..." style={{
                    flex: 1, padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 8, fontSize: 13
                  }} />
                <button onClick={buscarExp} style={{
                  padding: '8px 14px', background: '#003893', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13
                }}>Buscar</button>
              </div>
              <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, maxHeight: 220, overflowY: 'auto' }}>
                {expSinAsignar.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>Sin expedientes disponibles</div>
                ) : expSinAsignar.map(e => (
                  <label key={e.id} style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px',
                    cursor: 'pointer', borderBottom: '1px solid #f3f4f6',
                    background: selectedExps.includes(e.id) ? '#F0F5FF' : '#fff'
                  }}>
                    <input type="checkbox" checked={selectedExps.includes(e.id)}
                      onChange={() => toggleExp(e.id)} style={{ accentColor: '#003893', width: 15, height: 15 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, color: '#111' }}>
                        {e.expediente_code || `#${e.id}`} — {e.title?.substring(0, 50)}
                      </div>
                      <div style={{ fontSize: 11, color: '#9ca3af' }}>
                        {e.dependencia || 'Sin dep.'} · {e.doc_count} doc(s)
                      </div>
                    </div>
                  </label>
                ))}
              </div>
              <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>
                {selectedExps.length} expediente(s) seleccionado(s)
              </div>
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>
                OBSERVACIONES (opcional)
              </label>
              <textarea value={obsModal} onChange={e => setObsModal(e.target.value)} rows={2}
                style={{ width: '100%', padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 8, fontSize: 13, resize: 'vertical', boxSizing: 'border-box' }}
                placeholder="Instrucciones o notas..." />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowModal(false)} style={{
                padding: '9px 20px', background: '#f3f4f6', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 13
              }}>Cancelar</button>
              <button onClick={guardarAsignacion} disabled={saving} style={{
                padding: '9px 20px', background: saving ? '#9ca3af' : '#003893', color: '#fff',
                border: 'none', borderRadius: 8, cursor: saving ? 'not-allowed' : 'pointer', fontWeight: 700, fontSize: 13
              }}>
                {saving ? 'Guardando...' : `Asignar (${selectedExps.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ MODAL: EXPORTAR A EXCEL PARA DIRECCIÓN ═══ */}
      {showExportModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 1100,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
          backdropFilter: 'blur(3px)'
        }}>
          <div style={{
            background: '#fff', borderRadius: 16, padding: 30, width: '100%', maxWidth: 650,
            maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 25px 60px rgba(0,0,0,.25)',
            border: '1px solid #e5e7eb'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{
                  background: 'linear-gradient(135deg, #DBEAFE, #93C5FD)',
                  color: '#003893', padding: 12, borderRadius: 12, display: 'flex',
                  alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(34, 197, 94, 0.2)'
                }}>
                  <FileSpreadsheet size={28} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#111' }}>
                      Exportador de Expedientes (Sistema Local + Estado AES)
                    </h2>
                    <span style={{
                      background: '#EFF6FF', color: '#003893', border: '1px solid #93C5FD',
                      fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 99, textTransform: 'uppercase'
                    }}>
                      Dirección & Auditoría
                    </span>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: '#6b7280' }}>
                    Genera el informe institucional en Excel (.xlsx) incluyendo estado de cargue en AES (OnBase).
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowExportModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af', padding: 4 }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 8 }}>
                1. SELECCIONAR RESPONSABLE:
              </label>
              <select
                value={exportUser}
                onChange={e => setExportUser(e.target.value)}
                style={{
                  width: '100%', padding: '11px 14px', border: '1.5px solid #d1d5db',
                  borderRadius: 10, fontSize: 13, fontWeight: 600, color: '#1f2937',
                  background: '#f9fafb', outline: 'none'
                }}
              >
                <option value="todos">📊 Todos los Responsables (Consolidado Institucional Completo)</option>
                {(stats?.usuarios || []).map(u => (
                  <option key={u.user_id} value={u.user_id}>
                    👤 {u.usuario} {u.area ? `· ${u.area}` : ''} ({u.expedientes_asignados} exp. · AES: {u.porcentaje_aes || 0}%)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: 22 }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 8 }}>
                2. CRITERIO DE EXPEDIENTES:
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 16px',
                  borderRadius: 10, border: exportSoloPendientes ? '1.5px solid #003893' : '1px solid #e5e7eb',
                  background: exportSoloPendientes ? '#F0F5FF' : '#fff', cursor: 'pointer'
                }}>
                  <input
                    type="radio"
                    name="filtroPendientes"
                    checked={exportSoloPendientes}
                    onChange={() => setExportSoloPendientes(true)}
                    style={{ marginTop: 2, accentColor: '#003893' }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#111' }}>
                      Solo expedientes pendientes por cargar <span style={{ color: '#1D4ED8', fontWeight: 800 }}>(Recomendado)</span>
                    </div>
                    <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                      Filtra únicamente los expedientes que aún tienen tipologías pendientes.
                    </div>
                  </div>
                </label>

                <label style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 16px',
                  borderRadius: 10, border: !exportSoloPendientes ? '1.5px solid #003893' : '1px solid #e5e7eb',
                  background: !exportSoloPendientes ? '#F0F5FF' : '#fff', cursor: 'pointer'
                }}>
                  <input
                    type="radio"
                    name="filtroPendientes"
                    checked={!exportSoloPendientes}
                    onChange={() => setExportSoloPendientes(false)}
                    style={{ marginTop: 2, accentColor: '#003893' }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#111' }}>
                      Todos los expedientes asignados (Completos + Pendientes + Estado AES)
                    </div>
                    <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                      Incluye todos los expedientes con sus conteos de PDFs ya cargados en AES y pendientes.
                    </div>
                  </div>
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                disabled={isExporting}
                style={{
                  padding: '10px 20px', background: '#f1f5f9', border: 'none',
                  borderRadius: 10, cursor: 'pointer', fontWeight: 600, fontSize: 13, color: '#475569'
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => descargarExcelPendientes(exportUser, exportSoloPendientes)}
                disabled={isExporting}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '11px 24px',
                  background: isExporting ? '#94a3b8' : 'linear-gradient(135deg, #107c41, #0b5e31)',
                  color: '#fff', border: 'none', borderRadius: 10,
                  cursor: isExporting ? 'not-allowed' : 'pointer', fontWeight: 700, fontSize: 13,
                  boxShadow: '0 4px 14px rgba(16, 124, 65, 0.35)'
                }}
              >
                <Download size={16} />
                {isExporting ? 'Generando archivo Excel...' : 'Descargar Excel (.xlsx)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ MODAL GUIADO: ASISTENTE OFICIAL DE METADATOS (HOJA CENTROS DE FORMACIÓN) ═══ */}
      {metaModalExp && (() => {
        const schemaObj = stats?.catalogo_metadatos_trd?.[metaModalExp.codigo_trd] || stats?.catalogo_metadatos_trd?.[metaModalExp.subserie] || null;
        const camposOficiales = schemaObj?.campos && schemaObj.campos.length > 0
          ? schemaObj.campos
          : [1, 2, 3, 4, 5, 6, 7, 8].map(i => ({ idx: i, key: `valor${i}`, label: `Valor ${i}` }));
        const filledInModal = camposOficiales.filter(c => String(metaForm[c.key] || '').trim().length > 0).length;
        const allMetaReady = filledInModal >= camposOficiales.length;
        const hasDocs = Number(metaModalExp.total_docs) > 0;

        return (
          <div style={{
            position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.58)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 16
          }}>
            <div style={{
              background: '#fff', borderRadius: 16, width: 680, maxWidth: '100%',
              maxHeight: '92vh', overflowY: 'auto', padding: '24px 28px',
              boxShadow: '0 24px 60px rgba(0,0,0,.28)', border: '2px solid #93C5FD'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 900, color: '#003893', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    📋 Esquema Oficial de Metadatos SENA — Hoja Centros de Formación (TRD v11)
                  </div>
                  <h2 style={{ fontSize: 18, fontWeight: 900, color: '#0f172a', margin: '4px 0 0' }}>
                    {metaModalExp.codigo_trd || metaModalExp.subserie} — {metaModalExp.nombre_trd || schemaObj?.nombre_trd || ''}
                  </h2>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
                    Expediente <strong>{metaModalExp.expediente_code || `ID #${metaModalExp.id}`}</strong> · Documentos PDF cargados: <strong>{metaModalExp.total_docs || 0}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMetaModalExp(null)}
                  style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, padding: 6, cursor: 'pointer', color: '#475569' }}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Barra de estado de completitud */}
              <div style={{
                padding: '10px 14px', borderRadius: 10, marginBottom: 16,
                background: allMetaReady ? '#F0F5FF' : '#fff7ed',
                border: allMetaReady ? '1.5px solid #93C5FD' : '1.5px solid #fdba74',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8
              }}>
                <span style={{ fontSize: 12.5, fontWeight: 800, color: allMetaReady ? '#0C2146' : '#9a3412' }}>
                  {allMetaReady
                    ? `✅ ¡Todos los ${camposOficiales.length} metadatos obligatorios de esta Serie están diligenciados!`
                    : `⚠️ Avance de Metadatos: ${filledInModal} de ${camposOficiales.length} campo(s) obligatorio(s) diligenciados`}
                </span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: hasDocs ? '#003893' : '#b91c1c' }}>
                  {hasDocs ? `📄 ${metaModalExp.total_docs} PDF(s) en expediente` : '⚪ 0 PDFs cargados aún'}
                </span>
              </div>

              {/* Datos base del expediente */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                    TÍTULO DESCRIPTIVO DEL EXPEDIENTE
                  </label>
                  <input
                    type="text"
                    value={metaForm.title}
                    onChange={e => setMetaForm(prev => ({ ...prev, title: e.target.value }))}
                    placeholder="Se autogenera si lo deja en blanco"
                    style={{ width: '100%', padding: '8px 11px', border: '1.5px solid #cbd5e1', borderRadius: 8, fontSize: 12.5, fontWeight: 600, boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                    FECHA APERTURA
                  </label>
                  <input
                    type="date"
                    value={metaForm.opening_date}
                    onChange={e => setMetaForm(prev => ({ ...prev, opening_date: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', border: '1.5px solid #cbd5e1', borderRadius: 8, fontSize: 12.5, fontWeight: 600, boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                    SOPORTE
                  </label>
                  <select
                    value={metaForm.storage_type}
                    onChange={e => setMetaForm(prev => ({ ...prev, storage_type: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', border: '1.5px solid #cbd5e1', borderRadius: 8, fontSize: 12.5, fontWeight: 600, boxSizing: 'border-box' }}
                  >
                    <option value="ELECTRÓNICO">ELECTRÓNICO</option>
                    <option value="HÍBRIDO">HÍBRIDO</option>
                    <option value="FÍSICO">FÍSICO</option>
                  </select>
                </div>
              </div>

              {/* Casillas exactas exigidas por la hoja CENTROS DE FORMACIÓN */}
              <div style={{
                background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: 12,
                padding: 16, marginBottom: 16
              }}>
                <div style={{ fontSize: 12, fontWeight: 900, color: '#0C2146', marginBottom: 12 }}>
                  🗂️ Campos Exigidos en OnBase para {metaModalExp.codigo_trd || metaModalExp.subserie} ({camposOficiales.length} campo{camposOficiales.length === 1 ? '' : 's'}):
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: camposOficiales.length === 1 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                  {camposOficiales.map(campo => {
                    const isEmpty = !String(metaForm[campo.key] || '').trim();
                    return (
                      <div key={campo.key}>
                        <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: isEmpty ? '#c2410c' : '#0C2146', marginBottom: 4 }}>
                          VALOR {campo.idx}: {campo.label} *
                        </label>
                        <input
                          type="text"
                          value={metaForm[campo.key] || ''}
                          onChange={e => setMetaForm(prev => ({ ...prev, [campo.key]: e.target.value }))}
                          placeholder={`Escriba ${campo.label}...`}
                          style={{
                            width: '100%', padding: '9px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 700,
                            border: isEmpty ? '1.5px solid #fb923c' : '1.5px solid #2563EB',
                            background: '#fff', outline: 'none', boxSizing: 'border-box'
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Observación opcional para la notificación */}
              <div style={{ marginBottom: 18 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#475569', marginBottom: 4 }}>
                  OBSERVACIÓN PARA SUPERVISOR / DIRECCIÓN (Opcional al notificar):
                </label>
                <input
                  type="text"
                  value={metaForm.observaciones}
                  onChange={e => setMetaForm(prev => ({ ...prev, observaciones: e.target.value }))}
                  placeholder="Ej: Metadatos verificados y 18 soportes PDF completos para cargue en AES..."
                  style={{ width: '100%', padding: '8px 12px', border: '1.5px solid #cbd5e1', borderRadius: 8, fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setMetaModalExp(null)}
                  disabled={savingMeta}
                  style={{
                    padding: '9px 16px', background: '#f1f5f9', color: '#475569',
                    border: 'none', borderRadius: 9, fontWeight: 700, fontSize: 12.5, cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={savingMeta}
                    onClick={() => guardarMetadatosExpediente(false)}
                    style={{
                      padding: '9px 18px', background: '#0f172a', color: '#fff',
                      border: 'none', borderRadius: 9, fontWeight: 800, fontSize: 12.5, cursor: 'pointer'
                    }}
                  >
                    {savingMeta ? 'Guardando...' : '💾 Solo Guardar Metadatos'}
                  </button>

                  <button
                    type="button"
                    disabled={savingMeta || !allMetaReady || !hasDocs}
                    onClick={() => guardarMetadatosExpediente(true)}
                    title={!hasDocs ? 'Debe tener al menos 1 PDF cargado en el expediente para notificarlo como listo' : !allMetaReady ? 'Complete primero todas las casillas obligatorias' : 'Guarda los metadatos y envía notificación inmediata a Supervisión y Dirección'}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      padding: '9px 18px',
                      background: (allMetaReady && hasDocs) ? 'linear-gradient(135deg, #1D4ED8 0%, #003893 100%)' : '#cbd5e1',
                      color: '#fff', border: 'none', borderRadius: 9, fontWeight: 900, fontSize: 12.5,
                      cursor: (allMetaReady && hasDocs) ? 'pointer' : 'not-allowed',
                      boxShadow: (allMetaReady && hasDocs) ? '0 4px 12px rgba(29, 78, 216, 0.3)' : 'none'
                    }}
                  >
                    <Send size={14} />
                    🔔 Guardar y Notificar Listo para AES
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <InventoryPdfModal
        isOpen={showInventoryPdfModal}
        onClose={() => setShowInventoryPdfModal(false)}
        initialUserId={pdfTargetUserId}
      />
      <QuickExpedientePermissionsModal
        isOpen={showQuickPermsModal}
        onClose={() => setShowQuickPermsModal(false)}
        onSaved={() => {
          fetchStats();
          if (tab === 'asignaciones') fetchAsignaciones();
        }}
      />
    </div>
  );
}
