import { useEffect, useState, useCallback, useMemo } from 'react';
import axios from 'axios';
import {
  Zap, Database, Copy, Trash2, Clock, Upload, FileSpreadsheet,
  FileText, Archive, Award, Mail, HardDrive, Download, RefreshCw,
  CheckCircle2, AlertTriangle, Plus, Power, Search, X, Sparkles, ShieldCheck
} from 'lucide-react';

const fmtBytes = (b) => {
  const n = Number(b) || 0;
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
};

const notify = (msg, type) => {
  if (typeof window.showToast === 'function') window.showToast(msg, type);
  else alert(msg);
};

async function downloadBlob(url, fallbackName, method = 'get', data = null) {
  const res = await axios({ url, method, data, responseType: 'blob' });
  let filename = fallbackName;
  const cd = res.headers?.['content-disposition'];
  if (cd && cd.includes('filename=')) {
    const m = /filename="?([^"]+)"?/.exec(cd);
    if (m && m[1]) filename = m[1];
  }
  const href = window.URL.createObjectURL(new Blob([res.data]));
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(href);
}

/* ── 1. RENDIMIENTO E ÍNDICES SQL ──────────────────────────────────────────── */
export function RendimientoPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [optimizing, setOptimizing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/superuser/suite/performance/status');
      setData(res.data);
    } catch (e) {
      notify('Error consultando rendimiento: ' + (e.response?.data?.error || e.message), 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleOptimize = async () => {
    setOptimizing(true);
    try {
      const res = await axios.post('/api/superuser/suite/performance/optimize-db');
      notify(res.data.message || 'Índices optimizados correctamente', 'success');
      load();
    } catch (e) {
      notify('Error optimizando base de datos: ' + (e.response?.data?.error || e.message), 'error');
    } finally {
      setOptimizing(false);
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#0C2146] flex items-center gap-2 m-0">
            <Zap size={19} className="text-[#003893]" /> Rendimiento e Índices SQL
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-0">
            Optimización exclusiva de PostgreSQL, caché de lectura y salud de almacenamiento.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} className="btn-inst-secondary text-xs">
            <RefreshCw size={14} /> Actualizar
          </button>
          <button type="button" onClick={handleOptimize} disabled={optimizing} className="btn-inst-primary text-xs">
            <Zap size={14} /> {optimizing ? 'Optimizando...' : 'Optimizar Índices + ANALYZE'}
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="py-12 text-center text-sm text-slate-400">Consultando métricas de PostgreSQL...</div>
      ) : data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Cache Hit Ratio', val: `${data.cache_hit_ratio}%`, sub: 'Ideal > 95%', accent: '#003893' },
              { label: 'Expedientes', val: (data.counts?.total_expedientes || 0).toLocaleString('es-CO'), sub: 'Registros totales', accent: '#0C2146' },
              { label: 'Documentos PDF', val: (data.counts?.total_documentos || 0).toLocaleString('es-CO'), sub: 'Archivos indexados', accent: '#1D4ED8' },
              { label: 'Disco /mnt/almacen', val: `${data.disk?.used_pct || 0}%`, sub: data.disk?.total_gb ? `${data.disk.used_gb} / ${data.disk.total_gb} GB` : (data.disk?.note || '—'), accent: (data.disk?.used_pct || 0) >= 80 ? '#CE1126' : '#003893' }
            ].map(k => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4" style={{ borderTop: `3px solid ${k.accent}` }}>
                <div className="text-[11px] font-bold text-slate-500 uppercase">{k.label}</div>
                <div className="text-2xl font-black text-[#0C2146] tabular-nums mt-1">{k.val}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{k.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="table-scroll-frame">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-[#0C2146]">
                Tamaño de Tablas Principales
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="p-2.5 text-left">Tabla</th>
                    <th className="p-2.5 text-right">Tamaño Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.table_sizes || []).map(t => (
                    <tr key={t.table_name} className="border-b border-slate-100">
                      <td className="p-2.5 font-mono font-bold text-[#0C2146]">{t.table_name}</td>
                      <td className="p-2.5 text-right font-semibold text-slate-700 tabular-nums">{t.total_size}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="table-scroll-frame max-h-72 overflow-y-auto">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-[#0C2146]">
                Índices Activos ({(data.indexes || []).length})
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="p-2.5 text-left">Tabla</th>
                    <th className="p-2.5 text-left">Índice</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.indexes || []).map(ix => (
                    <tr key={ix.indexname} className="border-b border-slate-100">
                      <td className="p-2.5 font-mono text-slate-600">{ix.tablename}</td>
                      <td className="p-2.5 font-mono text-[11px] font-semibold text-[#003893]">{ix.indexname}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ── 2. ANTI-DUPLICADOS Y PROGRAMADOR NOCTURNO ─────────────────────────────── */
export function BotsYDuplicadosPanel() {
  const [sub, setSub] = useState('duplicados');
  const [dupData, setDupData] = useState(null);
  const [loadingDup, setLoadingDup] = useState(false);
  const [schedules, setSchedules] = useState([]);
  const [form, setForm] = useState({ task_type: 'BACKUP_DB', name: 'Backup Nocturno Diario', hour: 22, minute: 0 });

  const scanDuplicates = useCallback(async () => {
    setLoadingDup(true);
    try {
      const res = await axios.get('/api/superuser/suite/duplicates/scan');
      setDupData(res.data);
    } catch (e) {
      notify('Error escaneando duplicados: ' + (e.response?.data?.error || e.message), 'error');
    } finally {
      setLoadingDup(false);
    }
  }, []);

  const loadSchedules = useCallback(async () => {
    try {
      const res = await axios.get('/api/superuser/suite/schedules');
      setSchedules(res.data.schedules || []);
    } catch (e) {
      notify('Error cargando tareas: ' + (e.response?.data?.error || e.message), 'error');
    }
  }, []);

  useEffect(() => {
    scanDuplicates();
    loadSchedules();
  }, [scanDuplicates, loadSchedules]);

  const handleDeleteEmpty = async (item) => {
    const ok = window.appConfirm
      ? await window.appConfirm({
          title: 'Eliminar expediente vacío duplicado',
          message: `¿Eliminar ID #${item.id} (${item.expediente_code || 'Sin código'}) — ${item.title}?\nVerificado con 0 documentos.`,
          confirmText: 'Eliminar vacío',
          danger: true
        })
      : window.confirm(`¿Eliminar expediente vacío #${item.id}?`);
    if (!ok) return;
    try {
      await axios.delete(`/api/superuser/suite/duplicates/${item.id}`);
      notify(`Expediente vacío #${item.id} eliminado`, 'success');
      scanDuplicates();
    } catch (e) {
      notify(e.response?.data?.error || e.message, 'error');
    }
  };

  const addSchedule = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/superuser/suite/schedules', form);
      notify('Tarea programada agregada', 'success');
      loadSchedules();
    } catch (err) {
      notify(err.response?.data?.error || err.message, 'error');
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#0C2146] flex items-center gap-2 m-0">
            <Copy size={19} className="text-[#003893]" /> Anti-Duplicados y Programador Nocturno
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-0">
            Detección de expedientes similares (ej. GRUPO I vs GRUPO 1) y programación automática.
          </p>
        </div>
        <div className="flex gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
          {[{ id: 'duplicados', label: 'Escáner Duplicados' }, { id: 'agenda', label: 'Programador Nocturno' }].map(t => (
            <button key={t.id} type="button" onClick={() => setSub(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${sub === t.id ? 'bg-[#003893] text-white' : 'text-slate-600'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {sub === 'duplicados' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-600">
              {dupData ? (
                <>Grupos detectados: <strong className="text-[#0C2146]">{dupData.total_groups}</strong> · Seguros para eliminar (0 docs): <strong className="text-[#B45309]">{dupData.total_safe_delete}</strong></>
              ) : 'Analizando...'}
            </div>
            <button type="button" onClick={scanDuplicates} disabled={loadingDup} className="btn-inst-secondary text-xs">
              <RefreshCw size={13} /> {loadingDup ? 'Escaneando...' : 'Re-escanear'}
            </button>
          </div>

          <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            {(dupData?.groups || []).length === 0 ? (
              <div className="p-10 text-center bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl text-sm text-[#003893] font-semibold">
                No se detectaron expedientes duplicados.
              </div>
            ) : (dupData?.groups || []).map((g, gi) => (
              <div key={gi} className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap justify-between gap-2 text-xs">
                  <span className="font-bold text-[#0C2146]">{g.subserie || 'SIN TRD'} · {g.label}</span>
                  <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309] border border-[#FCD34D]">
                    {g.type === 'CODIGO_DUPLICADO' ? 'Código duplicado' : g.type === 'METADATOS_EQUIVALENTES' ? 'Metadatos equivalentes' : 'Título similar'} ({g.items.length})
                  </span>
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {g.items.map(it => (
                      <tr key={it.id} className="border-t border-slate-100">
                        <td className="p-2.5 font-mono text-slate-500 w-20">#{it.id}</td>
                        <td className="p-2.5 font-mono font-bold text-[#003893] w-36">{it.expediente_code || 'SIN CÓDIGO'}</td>
                        <td className="p-2.5 text-slate-700">{it.title}</td>
                        <td className="p-2.5 text-right whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${it.doc_count > 0 ? 'bg-[#DBEAFE] text-[#0C2146]' : 'bg-[#FEE2E2] text-[#B91C1C]'}`}>
                            {it.doc_count} docs
                          </span>
                        </td>
                        <td className="p-2.5 text-right w-28">
                          {it.safe_delete ? (
                            <button type="button" onClick={() => handleDeleteEmpty(it)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#CE1126] text-white text-[11px] font-bold cursor-pointer hover:opacity-90">
                              <Trash2 size={12} /> Borrar vacío
                            </button>
                          ) : (
                            <span className="text-[10.5px] text-slate-400 font-semibold">Protegido</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={addSchedule} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <select value={form.task_type} onChange={e => setForm(f => ({ ...f, task_type: e.target.value }))}
              className="border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white font-semibold">
              <option value="BACKUP_DB">Backup PostgreSQL</option>
              <option value="AUDIT_MD5">Auditoría MD5 (Registro)</option>
              <option value="CARGUE_AES_NOCTURNO">Cargue Nocturno (Registro)</option>
              <option value="SUPERVISOR_DIGEST">Resumen Supervisores</option>
            </select>
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Nombre tarea" required
              className="sm:col-span-2 border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white" />
            <div className="flex gap-1.5 items-center">
              <input type="number" min={0} max={23} value={form.hour} onChange={e => setForm(f => ({ ...f, hour: e.target.value }))}
                className="w-16 border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white text-center font-bold" />
              <span className="font-bold text-slate-500">:</span>
              <input type="number" min={0} max={59} value={form.minute} onChange={e => setForm(f => ({ ...f, minute: e.target.value }))}
                className="w-16 border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white text-center font-bold" />
            </div>
            <button type="submit" className="btn-inst-primary text-xs"><Plus size={14} /> Agregar</button>
          </form>

          <div className="table-scroll-frame">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="p-3 text-left">Tarea</th>
                  <th className="p-3 text-left">Tipo</th>
                  <th className="p-3 text-center">Hora</th>
                  <th className="p-3 text-left">Último estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {schedules.length === 0 ? (
                  <tr><td colSpan={5} className="p-6 text-center text-slate-400">Sin tareas programadas aún.</td></tr>
                ) : schedules.map(s => (
                  <tr key={s.id} className="border-b border-slate-100">
                    <td className="p-3 font-bold text-[#0C2146]">{s.name}</td>
                    <td className="p-3 font-mono text-[11px] text-slate-600">{s.task_type}</td>
                    <td className="p-3 text-center font-bold tabular-nums">{String(s.hour).padStart(2, '0')}:{String(s.minute).padStart(2, '0')}</td>
                    <td className="p-3 text-slate-500">{s.last_status || 'Sin ejecutar'}</td>
                    <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                      <button type="button" onClick={async () => { await axios.put(`/api/superuser/suite/schedules/${s.id}/toggle`); loadSchedules(); }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${s.enabled ? 'bg-[#DBEAFE] text-[#0C2146]' : 'bg-slate-200 text-slate-600'}`}>
                        <Power size={11} /> {s.enabled ? 'Activa' : 'Pausada'}
                      </button>
                      <button type="button" onClick={async () => { await axios.delete(`/api/superuser/suite/schedules/${s.id}`); loadSchedules(); }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-bold cursor-pointer">
                        <Trash2 size={11} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── 3. CRUCE EXCEL ONBASE + CLASIFICADOR OCR / IA ─────────────────────────── */
export function CruceYClasificadorPanel() {
  const [sub, setSub] = useState('cruce');
  const [crossRes, setCrossRes] = useState(null);
  const [crossLoading, setCrossLoading] = useState(false);
  const [recoverLoading, setRecoverLoading] = useState(false);
  const [applyLoading, setApplyLoading] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [missingStats, setMissingStats] = useState(null);
  const [aiRes, setAiRes] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  const handleCrossUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCrossLoading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await axios.post('/api/superuser/suite/onbase-cross/analyze', fd);
      setCrossRes(res.data);
      const sugs = res.data?.sugerencias_vinculacion || [];
      setSuggestions(sugs);
      setSelectedIds(new Set(sugs.map(s => s.bd_id)));
      notify(`Cruce OnBase completado · ${sugs.length} código(s) 2026EX sugerido(s) para vincular`, 'success');
    } catch (err) {
      notify(err.response?.data?.error || err.message, 'error');
    } finally {
      setCrossLoading(false);
    }
  };

  const handleAutoRecoverLogs = async () => {
    setRecoverLoading(true);
    try {
      const res = await axios.get('/api/superuser/suite/onbase-cross/auto-recover-from-logs');
      setMissingStats({
        total_sin_codigo: res.data.total_sin_codigo,
        con_docs_sin_codigo: res.data.con_docs_sin_codigo
      });
      const sugs = res.data?.sugerencias_vinculacion || [];
      setSuggestions(sugs);
      setSelectedIds(new Set(sugs.map(s => s.bd_id)));
      if (sugs.length > 0) {
        notify(`Se encontraron ${sugs.length} código(s) 2026EX en bitácoras de bots listos para vincular`, 'success');
      } else {
        notify(`Escaneo completado (${res.data.con_docs_sin_codigo} exp. con docs sin código; suba el Excel de OnBase para conciliarlos por metadatos)`, 'info');
      }
    } catch (err) {
      notify(err.response?.data?.error || err.message, 'error');
    } finally {
      setRecoverLoading(false);
    }
  };

  const handleApplySelectedCodes = async () => {
    const chosen = suggestions
      .filter(s => selectedIds.has(s.bd_id))
      .map(s => ({ bd_id: s.bd_id, expediente_code: s.suggested_code }));
    if (chosen.length === 0) return;
    setApplyLoading(true);
    try {
      const res = await axios.post('/api/superuser/suite/onbase-cross/apply-codes', { mappings: chosen });
      notify(res.data.message || 'Códigos vinculados exitosamente', 'success');
      setSuggestions(prev => prev.filter(s => !selectedIds.has(s.bd_id)));
      setSelectedIds(new Set());
    } catch (err) {
      notify(err.response?.data?.error || err.message, 'error');
    } finally {
      setApplyLoading(false);
    }
  };

  const handleAiUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setAiLoading(true);
    try {
      const fd = new FormData();
      files.slice(0, 15).forEach(f => fd.append('files', f));
      const res = await axios.post('/api/superuser/suite/ai-classify/analyze', fd);
      setAiRes(res.data);
      notify(`${res.data.total} PDF(s) analizados`, 'success');
    } catch (err) {
      notify(err.response?.data?.error || err.message, 'error');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#0C2146] flex items-center gap-2 m-0">
            <Sparkles size={19} className="text-[#003893]" /> Cruce Excel OnBase y Clasificador OCR / IA
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-0">
            Conciliación instantánea con reportes de OnBase y sugerencia automática de tipología/fecha en PDFs.
          </p>
        </div>
        <div className="flex gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
          {[{ id: 'cruce', label: 'Cruce Reporte OnBase' }, { id: 'ocr', label: 'Clasificador PDF (OCR)' }].map(t => (
            <button key={t.id} type="button" onClick={() => setSub(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${sub === t.id ? 'bg-[#003893] text-white' : 'text-slate-600'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {sub === 'cruce' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#EFF6FF] border border-dashed border-[#93C5FD] rounded-xl p-5">
            <div className="text-xs text-[#0C2146]">
              <strong>Suba el Excel del corte de OnBase (.xlsx/.xls)</strong> para cruzar contra todos los expedientes de PostgreSQL.
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="btn-inst-primary text-xs cursor-pointer">
                <Upload size={14} /> {crossLoading ? 'Analizando...' : 'Subir Excel OnBase'}
                <input type="file" accept=".xlsx,.xls" className="hidden" onChange={handleCrossUpload} disabled={crossLoading} />
              </label>
              <button type="button" onClick={handleAutoRecoverLogs} disabled={recoverLoading} className="btn-inst-secondary text-xs">
                <RefreshCw size={14} /> {recoverLoading ? 'Buscando...' : 'Recuperar 2026EX desde Logs Bots'}
              </button>
              {crossRes && (
                <button type="button" onClick={() => downloadBlob('/api/superuser/suite/onbase-cross/export-excel', 'Cruce_OnBase_BD.xlsx', 'post', crossRes)}
                  className="btn-inst-secondary text-xs">
                  <FileSpreadsheet size={14} /> Exportar Excel Cuadrado
                </button>
              )}
            </div>
          </div>

          {missingStats && (
            <div className="text-xs bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-700 flex flex-wrap items-center justify-between gap-2">
              <span>
                Expedientes en BD sin código oficial OnBase: <strong className="text-[#0C2146]">{missingStats.total_sin_codigo}</strong> (con documentos cargados: <strong className="text-[#003893]">{missingStats.con_docs_sin_codigo}</strong>).
              </span>
              <span className="text-[11px] text-slate-500">Suba el reporte Excel de OnBase para cruzarlos automáticamente por Ficha, Proyecto, Grupo o Cédula.</span>
            </div>
          )}

          {suggestions.length > 0 && (
            <div className="border-2 border-[#38BDF8] rounded-xl overflow-hidden bg-white shadow-sm">
              <div className="px-4 py-3 bg-[#F0F9FF] border-b border-[#BAE6FD] flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#0C2146]">
                  <strong>Conciliador Automático 2026EX:</strong> {suggestions.length} expediente(s) sin código identificados con alta confianza ({selectedIds.size} seleccionados).
                </div>
                <button
                  type="button"
                  onClick={handleApplySelectedCodes}
                  disabled={applyLoading || selectedIds.size === 0}
                  className="btn-inst-primary text-xs"
                >
                  <ShieldCheck size={14} />
                  {applyLoading ? 'Vinculando...' : `Vincular ${selectedIds.size} Código(s) 2026EX en 1 Clic`}
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 bg-slate-50">
                      <th className="p-2.5 text-center w-10">
                        <input
                          type="checkbox"
                          checked={selectedIds.size === suggestions.length}
                          onChange={(e) => setSelectedIds(e.target.checked ? new Set(suggestions.map(s => s.bd_id)) : new Set())}
                        />
                      </th>
                      <th className="p-2.5 text-left">ID BD</th>
                      <th className="p-2.5 text-left">Código 2026EX Sugerido</th>
                      <th className="p-2.5 text-left">Expediente en BD</th>
                      <th className="p-2.5 text-left">Criterio de Cruce</th>
                      <th className="p-2.5 text-right">Docs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suggestions.map((s) => (
                      <tr key={s.bd_id} className="border-b border-slate-100 hover:bg-sky-50/40">
                        <td className="p-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(s.bd_id)}
                            onChange={(e) => {
                              setSelectedIds(prev => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(s.bd_id);
                                else next.delete(s.bd_id);
                                return next;
                              });
                            }}
                          />
                        </td>
                        <td className="p-2.5 font-mono text-slate-500">ID-{s.bd_id}</td>
                        <td className="p-2.5 font-mono font-extrabold text-[#003893]">{s.suggested_code}</td>
                        <td className="p-2.5 text-[#0C2146] font-medium">
                          {s.bd_title}
                          {s.subserie ? <span className="ml-1.5 text-[10.5px] text-slate-400">({s.subserie})</span> : null}
                        </td>
                        <td className="p-2.5 text-slate-600">{s.match_reason} ({s.confidence}%)</td>
                        <td className="p-2.5 text-right font-bold text-[#0C2146]">{s.doc_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {crossRes && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                {[
                  { l: 'Códigos en Excel', v: crossRes.summary.total_excel_codes, c: '#0C2146' },
                  { l: 'Coinciden Exacto', v: crossRes.summary.coinciden, c: '#003893' },
                  { l: 'Solo en OnBase', v: crossRes.summary.solo_en_onbase, c: '#CE1126' },
                  { l: 'Solo BD (con cód.)', v: crossRes.summary.solo_en_bd_con_codigo, c: '#D97706' },
                  { l: 'BD sin código AES', v: crossRes.summary.bd_sin_codigo, c: '#1D4ED8' }
                ].map(k => (
                  <div key={k.l} className="bg-white border border-slate-200 rounded-xl p-3" style={{ borderTop: `3px solid ${k.c}` }}>
                    <div className="text-[10.5px] font-bold text-slate-500">{k.l}</div>
                    <div className="text-xl font-black text-[#0C2146] tabular-nums mt-0.5">{Number(k.v || 0).toLocaleString('es-CO')}</div>
                  </div>
                ))}
              </div>
              <div className="table-scroll-frame max-h-80 overflow-y-auto">
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-[#0C2146]">
                  Desfases: Solo en OnBase (no encontrados en BD) — primeros {crossRes.solo_en_onbase.length}
                </div>
                <table className="w-full text-xs">
                  <thead><tr className="border-b border-slate-200 text-slate-500"><th className="p-2.5 text-left">Código AES</th><th className="p-2.5 text-left">Título en OnBase</th><th className="p-2.5 text-left">Subserie</th></tr></thead>
                  <tbody>
                    {crossRes.solo_en_onbase.length === 0 ? (
                      <tr><td colSpan={3} className="p-6 text-center text-slate-400">Sin desfases: todos los códigos existen en BD.</td></tr>
                    ) : crossRes.solo_en_onbase.slice(0, 100).map((r, i) => (
                      <tr key={i} className="border-b border-slate-100">
                        <td className="p-2.5 font-mono font-bold text-[#CE1126]">{r.expediente_code}</td>
                        <td className="p-2.5 text-slate-700">{r.onbase_title || '—'}</td>
                        <td className="p-2.5 text-slate-500">{r.subserie || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#EFF6FF] border border-dashed border-[#93C5FD] rounded-xl p-5">
            <div className="text-xs text-[#0C2146]">
              <strong>Seleccione hasta 15 PDFs</strong> para extraer fecha, documento y sugerencia automática de tipología TRD.
            </div>
            <label className="btn-inst-primary text-xs cursor-pointer">
              <FileText size={14} /> {aiLoading ? 'Extrayendo...' : 'Analizar PDFs'}
              <input type="file" accept=".pdf" multiple className="hidden" onChange={handleAiUpload} disabled={aiLoading} />
            </label>
          </div>

          {aiRes && (
            <div className="table-scroll-frame">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="p-2.5 text-left">Archivo Original</th>
                    <th className="p-2.5 text-left">Fecha Detectada</th>
                    <th className="p-2.5 text-left">Cédula / ID</th>
                    <th className="p-2.5 text-left">Tipología TRD Sugerida</th>
                    <th className="p-2.5 text-center">Confianza</th>
                  </tr>
                </thead>
                <tbody>
                  {aiRes.results.map((r, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      <td className="p-2.5 font-semibold text-[#0C2146]">{r.filename}<div className="text-[10px] text-slate-400">Sugerido: {r.nombre_sugerido_aes}</div></td>
                      <td className="p-2.5 font-mono">{r.fecha_detectada}</td>
                      <td className="p-2.5 font-mono">{r.documento_id}</td>
                      <td className="p-2.5 font-semibold text-[#003893]">{r.tipologia_sugerida}</td>
                      <td className="p-2.5 text-center"><span className="px-2 py-0.5 rounded-full bg-[#DBEAFE] text-[#0C2146] font-bold">{r.confianza}%</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── 4. ARCHIVO FÍSICO (217 m) + INFORME SUBCOMITÉ PDF ─────────────────────── */
export function ArchivoFisicoPanel() {
  const [data, setData] = useState({ summary: { total_metros: 0, metros_organizados: 0, total_cajas: 0, pct_avance: 0 }, items: [] });
  const [execSum, setExecSum] = useState(null);
  const [form, setForm] = useState({ zona_estante: '', fondo_serie: '', metros_lineales: '', cajas: 0, estado: 'Por organizar', observaciones: '' });

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        axios.get('/api/superuser/suite/physical-archive'),
        axios.get('/api/superuser/suite/executive-report/summary')
      ]);
      setData(a.data);
      setExecSum(b.data);
    } catch (e) {
      notify(e.response?.data?.error || e.message, 'error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const addItem = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/superuser/suite/physical-archive', form);
      setForm({ zona_estante: '', fondo_serie: '', metros_lineales: '', cajas: 0, estado: 'Por organizar', observaciones: '' });
      notify('Lote físico registrado', 'success');
      load();
    } catch (err) {
      notify(err.response?.data?.error || err.message, 'error');
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#0C2146] flex items-center gap-2 m-0">
            <Archive size={19} className="text-[#003893]" /> Archivo Físico (Fondo Acumulado) e Informe Subcomité
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-0">
            Control de metros lineales para transferencia al Archivo Central y diapositiva ejecutiva en 1 clic.
          </p>
        </div>
        <button type="button" onClick={() => downloadBlob('/api/superuser/suite/executive-report/download-pdf', 'Diapositiva_Subcomite_GD.pdf')}
          className="btn-inst-primary text-xs">
          <Download size={14} /> Descargar Diapositiva Subcomité (PDF)
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { l: 'Metros Lineales', v: `${data.summary.total_metros} m`, s: `${data.summary.total_cajas} cajas`, c: '#0C2146' },
          { l: 'Avance Organización', v: `${data.summary.pct_avance}%`, s: `${data.summary.metros_organizados} m organizados`, c: '#003893' },
          { l: 'Exp. Con Código Vacíos', v: (execSum?.expedientes?.con_codigo_vacios || 0).toLocaleString('es-CO'), s: 'Requieren PDFs', c: '#D97706' },
          { l: 'Asignados Vacíos', v: (execSum?.expedientes?.asignados_vacios || 0).toLocaleString('es-CO'), s: '0 documentos', c: '#CE1126' }
        ].map(k => (
          <div key={k.l} className="bg-white border border-slate-200 rounded-xl p-4" style={{ borderTop: `3px solid ${k.c}` }}>
            <div className="text-[11px] font-bold text-slate-500 uppercase">{k.l}</div>
            <div className="text-2xl font-black text-[#0C2146] tabular-nums mt-1">{k.v}</div>
            <div className="text-[11px] text-slate-400">{k.s}</div>
          </div>
        ))}
      </div>

      <form onSubmit={addItem} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-4">
        <input required value={form.zona_estante} onChange={e => setForm(f => ({ ...f, zona_estante: e.target.value }))} placeholder="Zona / Estante" className="border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white" />
        <input required value={form.fondo_serie} onChange={e => setForm(f => ({ ...f, fondo_serie: e.target.value }))} placeholder="Fondo / Serie" className="sm:col-span-2 border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white" />
        <input required type="number" step="0.01" value={form.metros_lineales} onChange={e => setForm(f => ({ ...f, metros_lineales: e.target.value }))} placeholder="Metros" className="border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white" />
        <select value={form.estado} onChange={e => setForm(f => ({ ...f, estado: e.target.value }))} className="border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white font-semibold">
          <option>Por organizar</option><option>En revisión</option><option>Organizado</option><option>Transferido</option>
        </select>
        <button type="submit" className="btn-inst-primary text-xs"><Plus size={14} /> Agregar</button>
      </form>

      <div className="table-scroll-frame">
        <table className="w-full text-xs">
          <thead><tr className="border-b border-slate-200 text-slate-600"><th className="p-3 text-left">Zona</th><th className="p-3 text-left">Fondo / Serie</th><th className="p-3 text-right">Metros</th><th className="p-3 text-center">Estado</th><th className="p-3 text-right">Acciones</th></tr></thead>
          <tbody>
            {data.items.map(it => (
              <tr key={it.id} className="border-b border-slate-100">
                <td className="p-3 font-bold text-[#0C2146]">{it.zona_estante}</td>
                <td className="p-3 text-slate-700">{it.fondo_serie}</td>
                <td className="p-3 text-right font-bold tabular-nums">{it.metros_lineales} m</td>
                <td className="p-3 text-center">
                  <select value={it.estado} onChange={async e => { await axios.put(`/api/superuser/suite/physical-archive/${it.id}`, { estado: e.target.value }); load(); }}
                    className="text-[11px] font-bold border border-slate-300 rounded-md px-2 py-1 bg-[#EFF6FF] text-[#003893]">
                    <option>Por organizar</option><option>En revisión</option><option>Organizado</option><option>Transferido</option>
                  </select>
                </td>
                <td className="p-3 text-right">
                  <button type="button" onClick={async () => { await axios.delete(`/api/superuser/suite/physical-archive/${it.id}`); load(); }}
                    className="px-2 py-1 rounded-md bg-[#FEE2E2] text-[#B91C1C] cursor-pointer"><Trash2 size={12} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── 5. PAZ Y SALVO DOCUMENTAL PDF + ALERTAS A SUPERVISORES ─────────────────── */
export function PazYSalvoPanel() {
  const [sub, setSub] = useState('paz');
  const [candidates, setCandidates] = useState([]);
  const [digests, setDigests] = useState([]);
  const [q, setQ] = useState('');
  const [onlyOk, setOnlyOk] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, d] = await Promise.all([
        axios.get('/api/superuser/suite/paz-y-salvo/candidates'),
        axios.get('/api/superuser/suite/supervisor-digest/preview')
      ]);
      setCandidates(c.data.candidates || []);
      setDigests(d.data.digests || []);
    } catch (e) {
      notify(e.response?.data?.error || e.message, 'error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return candidates.filter(u => {
      if (onlyOk && !u.elegible) return false;
      if (!term) return true;
      return `${u.full_name} ${u.document_no} ${u.supervisor_nombre}`.toLowerCase().includes(term);
    });
  }, [candidates, q, onlyOk]);

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#0C2146] flex items-center gap-2 m-0">
            <Award size={19} className="text-[#003893]" /> Paz y Salvo Documental y Alertas a Supervisores
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-0">
            Emisión inmediata de Paz y Salvo en PDF con código de verificación y resúmenes para supervisores.
          </p>
        </div>
        <div className="flex gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
          {[{ id: 'paz', label: 'Paz y Salvo PDF' }, { id: 'digest', label: `Resumen Supervisores (${digests.length})` }].map(t => (
            <button key={t.id} type="button" onClick={() => setSub(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${sub === t.id ? 'bg-[#003893] text-white' : 'text-slate-600'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {sub === 'paz' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex items-center gap-2 border border-slate-300 rounded-lg px-3 py-1.5 bg-white flex-1 min-w-[220px]">
              <Search size={14} className="text-slate-400" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar contratista, cédula o supervisor..." className="border-0 outline-none text-xs w-full" />
              {q && <button type="button" onClick={() => setQ('')}><X size={13} className="text-slate-400" /></button>}
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0C2146] cursor-pointer px-2">
              <input type="checkbox" checked={onlyOk} onChange={e => setOnlyOk(e.target.checked)} className="accent-[#003893]" />
              Solo elegibles 100%
            </label>
          </div>

          <div className="table-scroll-frame max-h-[460px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-slate-200 text-slate-600"><th className="p-2.5 text-left">Funcionario / Contratista</th><th className="p-2.5 text-left">Supervisor</th><th className="p-2.5 text-center">Exp. (Vacíos)</th><th className="p-2.5 text-center">Estado</th><th className="p-2.5 text-right">PDF</th></tr></thead>
              <tbody>
                {filtered.map(u => (
                  <tr key={u.user_id} className="border-b border-slate-100">
                    <td className="p-2.5"><div className="font-bold text-[#0C2146]">{u.full_name}</div><div className="text-[10.5px] text-slate-400">CC {u.document_no || '—'} {u.contract_number ? `· ${u.contract_number}` : ''}</div></td>
                    <td className="p-2.5 text-slate-600">{u.supervisor_nombre}</td>
                    <td className="p-2.5 text-center tabular-nums font-semibold">{u.expedientes_asignados} ({u.sin_docs})</td>
                    <td className="p-2.5 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${u.elegible ? 'bg-[#DBEAFE] text-[#0C2146]' : 'bg-[#FEF3C7] text-[#B45309]'}`}>
                        {u.elegible ? 'Elegible 100%' : `${u.porcentaje_cumplimiento}%`}
                      </span>
                    </td>
                    <td className="p-2.5 text-right">
                      <button type="button" onClick={() => downloadBlob(`/api/superuser/suite/paz-y-salvo/${u.user_id}/pdf`, `Paz_y_Salvo_${u.user_id}.pdf`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#003893] text-white text-[11px] font-bold cursor-pointer hover:bg-[#0C2146]">
                        <Download size={12} /> Emitir PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => downloadBlob('/api/superuser/suite/supervisor-digest/excel', 'Resumen_Supervisores_Pendientes.xlsx')}
              className="btn-inst-secondary text-xs"><FileSpreadsheet size={14} /> Descargar Excel Consolidado</button>
          </div>
          {digests.length === 0 ? (
            <div className="p-8 text-center bg-[#EFF6FF] rounded-xl text-xs font-semibold text-[#003893]">Todos los supervisores están al día (0 vacíos).</div>
          ) : digests.map(g => (
            <div key={g.supervisor_nombre} className="border border-slate-200 rounded-xl p-4 bg-white space-y-2">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <div className="font-bold text-sm text-[#0C2146]">{g.supervisor_nombre}</div>
                  <div className="text-[11px] text-slate-500">{g.contractors.length} contratista(s) · <strong className="text-[#CE1126]">{g.total_vacios} vacío(s)</strong></div>
                </div>
                <button type="button" onClick={() => { navigator.clipboard.writeText(g.email_body); notify('Texto de correo copiado', 'success'); }}
                  className="btn-inst-primary text-xs"><Mail size={13} /> Copiar Correo</button>
              </div>
              <pre className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-3 whitespace-pre-wrap text-slate-700 font-sans m-0">{g.email_body}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── 6. BACKUPS AUTOMÁTICOS POSTGRESQL ─────────────────────────────────────── */
export function BackupsPanel() {
  const [data, setData] = useState(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get('/api/superuser/suite/backups/status');
      setData(res.data);
    } catch (e) {
      notify(e.response?.data?.error || e.message, 'error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const runNow = async () => {
    setRunning(true);
    try {
      const res = await axios.post('/api/superuser/suite/backups/run-now');
      notify(res.data.message || 'Respaldo completado', 'success');
      load();
    } catch (e) {
      notify(e.response?.data?.error || e.message, 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#0C2146] flex items-center gap-2 m-0">
            <HardDrive size={19} className="text-[#003893]" /> Respaldos Automáticos PostgreSQL
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-0">
            Copias comprimidas (<code>.sql.gz</code>) con rotación automática (últimos 14 respaldos).
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} className="btn-inst-secondary text-xs"><RefreshCw size={14} /> Refrescar</button>
          <button type="button" onClick={runNow} disabled={running} className="btn-inst-primary text-xs">
            <ShieldCheck size={14} /> {running ? 'Generando Backup...' : 'Ejecutar Backup Ahora'}
          </button>
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4" style={{ borderTop: '3px solid #003893' }}>
              <div className="text-[11px] font-bold text-slate-500 uppercase">Respaldos Guardados</div>
              <div className="text-2xl font-black text-[#0C2146] tabular-nums mt-1">{(data.files || []).length}</div>
              <div className="text-[11px] text-slate-400 truncate">{data.backup_dir}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4" style={{ borderTop: '3px solid #0C2146' }}>
              <div className="text-[11px] font-bold text-slate-500 uppercase">Último Respaldo</div>
              <div className="text-sm font-bold text-[#0C2146] mt-1">{data.files?.[0] ? new Date(data.files[0].created_at).toLocaleString('es-CO') : 'Ninguno aún'}</div>
              <div className="text-[11px] text-slate-400">{data.files?.[0] ? fmtBytes(data.files[0].size_bytes) : '—'}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4" style={{ borderTop: `3px solid ${(data.disk?.used_pct || 0) >= 80 ? '#CE1126' : '#1D4ED8'}` }}>
              <div className="text-[11px] font-bold text-slate-500 uppercase">Uso de Disco</div>
              <div className="text-2xl font-black text-[#0C2146] tabular-nums mt-1">{data.disk?.used_pct || 0}%</div>
              <div className="text-[11px] text-slate-400">{data.disk?.avail_gb ? `${data.disk.avail_gb} GB disponibles` : (data.disk?.note || '—')}</div>
            </div>
          </div>

          <div className="table-scroll-frame">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-slate-200 text-slate-600"><th className="p-3 text-left">Archivo</th><th className="p-3 text-left">Fecha</th><th className="p-3 text-right">Tamaño</th><th className="p-3 text-right">Descargar</th></tr></thead>
              <tbody>
                {(data.files || []).length === 0 ? (
                  <tr><td colSpan={4} className="p-6 text-center text-slate-400">Sin respaldos aún. Presione "Ejecutar Backup Ahora".</td></tr>
                ) : data.files.map(f => (
                  <tr key={f.filename} className="border-b border-slate-100">
                    <td className="p-3 font-mono font-bold text-[#0C2146]">{f.filename}</td>
                    <td className="p-3 text-slate-600">{new Date(f.created_at).toLocaleString('es-CO')}</td>
                    <td className="p-3 text-right font-semibold tabular-nums">{fmtBytes(f.size_bytes)}</td>
                    <td className="p-3 text-right">
                      <button type="button" onClick={() => downloadBlob(`/api/superuser/suite/backups/download/${encodeURIComponent(f.filename)}`, f.filename)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EFF6FF] text-[#003893] border border-[#BFDBFE] font-bold text-[11px] cursor-pointer">
                        <Download size={12} /> Descargar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
