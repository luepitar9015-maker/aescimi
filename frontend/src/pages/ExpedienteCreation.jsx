import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { 
    Save, Download, Trash, FileText, Database, FileSpreadsheet, 
    Search, RefreshCw, X, Upload, CheckCircle2, AlertTriangle, 
    AlertCircle, ChevronDown, Check, Pencil, Plus, Users, FolderPlus
} from 'lucide-react';
import './ExpedienteCreation.css';

function ExpedienteCreation() {
    const [activeTab, setActiveTab] = useState('creacion');
    
    // Visualizador State
    const [savedExpedientes, setSavedExpedientes] = useState([]);
    const [savedLoading, setSavedLoading] = useState(false);
    const [savedSearchTerm, setSavedSearchTerm] = useState('');
    const [editExpModal, setEditExpModal] = useState(null);

    const fetchSavedExpedientes = async () => {
        setSavedLoading(true);
        try {
            const res = await axios.get('/api/expedientes/search', { params: { term: savedSearchTerm } });
            setSavedExpedientes(res.data.data || []);
        } catch (err) {
            console.error("Error fetching saved expedientes:", err);
        } finally {
            setSavedLoading(false);
        }
    };

    const handleDeleteSaved = async (id) => {
        if (!window.confirm('¿Está seguro de que desea eliminar este expediente de la base de datos? Esta acción no se puede deshacer.')) return;
        try {
            const token = localStorage.getItem('token');
            await axios.delete(`/api/expedientes/${id}`, { headers: { Authorization: `Bearer ${token}` } });
            alert('✅ Expediente eliminado correctamente.');
            fetchSavedExpedientes();
        } catch (err) {
            alert('❌ Error al eliminar: ' + (err.response?.data?.error || err.message));
        }
    };

    const handleUpdateExpediente = async () => {
        try {
            const token = localStorage.getItem('token');
            await axios.put(`/api/expedientes/${editExpModal.id}`, editExpModal, { headers: { Authorization: `Bearer ${token}` } });
            alert('✅ Expediente actualizado correctamente.');
            setEditExpModal(null);
            fetchSavedExpedientes();
        } catch (err) {
            alert('❌ Error al actualizar: ' + (err.response?.data?.error || err.message));
        }
    };

    useEffect(() => {
        if (activeTab === 'visualizador') {
            fetchSavedExpedientes();
        }
    }, [activeTab]);

    const [expedientes, setExpedientes] = useState([]);
    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState('');
    const [autoLote, setAutoLote] = useState(true); // Nuevo estado para auto-lote
    
    // Asignación de Responsables State
    const [activeUsers, setActiveUsers] = useState([]);
    const [selectedResponsibles, setSelectedResponsibles] = useState([]);
    const [userSearchText, setUserSearchText] = useState('');
    const [showUserDropdown, setShowUserDropdown] = useState(false);
    const [individualResponsible, setIndividualResponsible] = useState(null);
    const [individualSearchText, setIndividualSearchText] = useState('');
    const [showIndividualDropdown, setShowIndividualDropdown] = useState(false);
    
    // Form State
    const [formData, setFormData] = useState({
        expediente_code: '',
        box_id: '',
        opening_date: '',
        subserie: '',
        regional: '',
        centro: '',
        dependencia: '',
        storage_type: '',
        title: '',
        valor1: '', valor2: '', valor3: '', valor4: '',
        valor5: '', valor6: '', valor7: '', valor8: ''
    });

    const [allSubseries, setAllSubseries] = useState([]);
    const [currentLabels, setCurrentLabels] = useState({});
    const [typologies, setTypologies] = useState([]);
    const [loadingTypologies, setLoadingTypologies] = useState(false);

    // ── Vista previa importación Excel (Creación) ──
    const [previewData, setPreviewData] = useState([]);
    const [showPreviewModal, setShowPreviewModal] = useState(false);
    const [previewLabels, setPreviewLabels] = useState({});

    // ── Actualización Masiva de Metadatos (Excel) ──
    const [updatePreviewData, setUpdatePreviewData] = useState(null); // { summary, previewRows }
    const [showUpdateModal, setShowUpdateModal] = useState(false);
    const [updateFilter, setUpdateFilter] = useState('changed'); // 'changed' | 'all' | 'not_found' | 'unchanged'
    const [ignoreEmptyCells, setIgnoreEmptyCells] = useState(true);
    const [isApplyingUpdates, setIsApplyingUpdates] = useState(false);
    const [showUpdateMenu, setShowUpdateMenu] = useState(false);
    const [selectedUpdateIds, setSelectedUpdateIds] = useState(new Set());
    const updateMenuRef = useRef(null);

    useEffect(() => {
        if (!showUpdateMenu) return;
        const onDocClick = (e) => {
            if (updateMenuRef.current && !updateMenuRef.current.contains(e.target)) {
                setShowUpdateMenu(false);
            }
        };
        document.addEventListener('mousedown', onDocClick);
        return () => document.removeEventListener('mousedown', onDocClick);
    }, [showUpdateMenu]);

    const fetchTypologies = async (subserieCode) => {
        if (!subserieCode) { setTypologies([]); return; }
        setLoadingTypologies(true);
        try {
            const res = await axios.get('/api/trd/typologies-for-expediente', {
                params: { subserie: subserieCode }
            });
            setTypologies(res.data.data || []);
        } catch (err) {
            console.error('Error fetching typologies:', err);
            setTypologies([]);
        } finally {
            setLoadingTypologies(false);
        }
    };

    const autoSaveLabels = async (subseriesCode, labels) => {
        try {
            // Find ID for the code
            const resSub = await axios.get(`/api/trd/subseries/all`);
            const sub = (resSub.data.data || []).find(s => s.subseries_code === subseriesCode);
            if (!sub) return;

            await axios.post('/api/trd/metadata-labels', {
                type: sub.type || 'subseries',
                id: sub.id,
                labels: labels
            });
        } catch (err) {
            console.error("Error auto-saving labels:", err);
        }
    };

    useEffect(() => {
        const fetchSubseriesList = async () => {
            try {
                const res = await axios.get('/api/trd/subseries/all');
                setAllSubseries(res.data.data || []);
            } catch (err) {
                console.error("Error fetching subseries list:", err);
            }
        };
        const fetchActiveUsers = async () => {
            try {
                const storedUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
                const isAdminUser = storedUser.role === 'admin' || storedUser.role === 'superadmin';
                const res = await axios.get('/api/users/active');
                const users = res.data.data || [];
                setActiveUsers(users);
                const selfResp = !isAdminUser && storedUser.id
                    ? users.find(u => Number(u.id) === Number(storedUser.id))
                    : null;
                const defaultResp = selfResp || users.find(u => (u.full_name || '').toLowerCase().includes('luis ernesto parada moreno'));
                if (defaultResp) {
                    setIndividualResponsible(defaultResp);
                    setIndividualSearchText(defaultResp.full_name);
                    setSelectedResponsibles([defaultResp]);
                }
            } catch (err) {
                console.error("Error fetching active users:", err);
            }
        };
        fetchSubseriesList();
        fetchActiveUsers();
    }, []);

    const handleChange = (e) => {
        const { id, value } = e.target;
        setFormData({ ...formData, [id]: value });

        // If subserie changes, update labels, organizational fields, and typologies
        if (id === 'subserie') {
            const selected = allSubseries.find(s =>
                s.subseries_code === value ||
                s.series_code === value ||
                s.concatenated_code === value
            );
            if (selected) {
                setCurrentLabels(selected.metadata_labels || {});
                setFormData(prev => ({
                    ...prev,
                    subserie: value,
                    regional: selected.regional_code || prev.regional,
                    centro: selected.center_code || prev.centro,
                    dependencia: selected.section_code || prev.dependencia
                }));
                // Fetch typologies for this series/subserie
                fetchTypologies(value);
            } else {
                setCurrentLabels({});
                setTypologies([]);
            }
        }
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        
        let val1 = formData.valor1 || '';
        let val3 = formData.valor3 || '';
        const v1Clean = val1.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
        const v3Clean = val3.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

        if (v1Clean === 'tecnico' && v3Clean.startsWith('tecnologo')) {
            val1 = 'TECNÓLOGO';
            setFormData(prev => ({ ...prev, valor1: 'TECNÓLOGO' }));
        }

        // Combine values into metadata object
        const metadata = {
            valor1: val1, valor2: formData.valor2,
            valor3: formData.valor3, valor4: formData.valor4,
            valor5: formData.valor5, valor6: formData.valor6,
            valor7: formData.valor7, valor8: formData.valor8
        };

        const newExpediente = {
            ...formData,
            metadata_values: metadata,
            assigned_user_id: individualResponsible ? individualResponsible.id : null,
            assigned_user_name: individualResponsible ? individualResponsible.full_name : '',
            id: Date.now() // Temp ID for frontend list
        };

        setExpedientes([...expedientes, newExpediente]);
        
        // Reset form but keep some consistent fields if needed? No, reset all for now.
        setFormData({
            ...formData,
            expediente_code: '',
            title: '',
            valor1: '', valor2: '', valor3: '', valor4: '',
            valor5: '', valor6: '', valor7: '', valor8: ''
        });
        setIndividualResponsible(null);
        setIndividualSearchText('');
    };

    const handleDelete = (index) => {
        const newExpedientes = [...expedientes];
        newExpedientes.splice(index, 1);
        setExpedientes(newExpedientes);
    };

    const handleSelectRow = (exp) => {
        setFormData({
            expediente_code: exp.expediente_code || '',
            box_id: exp.box_id || '',
            opening_date: exp.opening_date || '',
            subserie: exp.subserie || '',
            storage_type: exp.storage_type || '',
            title: exp.title || '',
            valor1: exp.metadata_values?.valor1 || '',
            valor2: exp.metadata_values?.valor2 || '',
            valor3: exp.metadata_values?.valor3 || '',
            valor4: exp.metadata_values?.valor4 || '',
            valor5: exp.metadata_values?.valor5 || '',
            valor6: exp.metadata_values?.valor6 || '',
            valor7: exp.metadata_values?.valor7 || '',
            valor8: exp.metadata_values?.valor8 || '',
        });
        
        // Update labels if subserie is present
        if (exp.subserie) {
            const selected = allSubseries.find(s => s.subseries_code === exp.subserie);
            if (selected && selected.metadata_labels) {
                setCurrentLabels(selected.metadata_labels);
            }
        }

        // Scroll to form for better UX
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleClearTable = () => {
        if (confirm("¿Estás seguro de que deseas eliminar todos los registros ingresados?")) {
            setExpedientes([]);
        }
    };

    const saveToBackend = async () => {
        if (expedientes.length === 0) return alert("No hay datos para guardar.");
        
        setLoading(true);
        setStatus('Guardando...');

        const expedientesSnapshot = [...expedientes];
        const responsiblesSnapshot = [...selectedResponsibles];

        try {
            const res = await axios.post('/api/expedientes/mass', {
                expedientes: expedientesSnapshot,
                assigned_user_ids: responsiblesSnapshot.map(u => u.id)
            });
            const { message, errors, created_ids } = res.data;
            
            if (errors && errors.length > 0) {
                // Hubo errores parciales
                const errDetail = errors.slice(0, 3).map(e => `• ${e.expediente}: ${e.error}`).join('\n');
                const moreMsg = errors.length > 3 ? `\n...y ${errors.length - 3} más.` : '';
                setStatus(`⚠️ ${message}`);
                alert(`${message}\n\nErrores detectados:\n${errDetail}${moreMsg}\n\nRevise la consola del servidor para detalles completos.`);
            } else {
                setStatus('✅ ¡Guardado exitoso en base de datos!');
                setExpedientes([]);
                setSelectedResponsibles([]);
                
                // Si el autoLote está activado y se crearon expedientes
                if (autoLote && created_ids && created_ids.length > 0) {
                    try {
                        const token = localStorage.getItem('token');
                        const nombreBase = `Lote Excel - ${new Date().toLocaleString('es-CO')}`;

                        let fallbackUserId = null;
                        try {
                            const payload = JSON.parse(atob(token.split('.')[1]));
                            if (payload.role !== 'superadmin') {
                                fallbackUserId = payload.id;
                            }
                        } catch (e) {}

                        // Agrupar paquetes por el responsable seleccionado/asignado sin anclar por defecto al superadmin
                        const packagesToCreate = [];
                        if (responsiblesSnapshot.length > 0) {
                            for (const resp of responsiblesSnapshot) {
                                packagesToCreate.push({
                                    nombre: responsiblesSnapshot.length > 1 ? `${nombreBase} (${resp.full_name})` : nombreBase,
                                    user_id: resp.id,
                                    expediente_ids: created_ids
                                });
                            }
                        } else {
                            const byAssignedUser = new Map();
                            expedientesSnapshot.forEach((exp, idx) => {
                                const expId = created_ids[idx];
                                if (!expId) return;
                                const targetUid = Number(exp.assigned_user_id) || fallbackUserId;
                                if (!targetUid) return;
                                if (!byAssignedUser.has(targetUid)) byAssignedUser.set(targetUid, []);
                                byAssignedUser.get(targetUid).push(expId);
                            });
                            if (byAssignedUser.size === 0 && fallbackUserId) {
                                packagesToCreate.push({ nombre: nombreBase, user_id: fallbackUserId, expediente_ids: created_ids });
                            } else {
                                for (const [uid, idsForUser] of byAssignedUser.entries()) {
                                    packagesToCreate.push({
                                        nombre: nombreBase,
                                        user_id: uid,
                                        expediente_ids: idsForUser
                                    });
                                }
                            }
                        }

                        for (const pkg of packagesToCreate) {
                            await axios.post('/api/seguimiento/paquetes', {
                                nombre: pkg.nombre,
                                descripcion: 'Lote creado automáticamente desde importación masiva',
                                user_id: pkg.user_id,
                                expediente_ids: pkg.expediente_ids
                            }, { headers: { Authorization: `Bearer ${token}` } });
                        }
                        
                        if (packagesToCreate.length > 0) {
                            alert(`✅ ¡Guardado exitoso!\nSe creó automáticamente el paquete de seguimiento "${nombreBase}".`);
                        } else {
                            alert('✅ ¡Guardado exitoso en base de datos!');
                        }
                    } catch (loteErr) {
                        console.error('Error creando lote automático:', loteErr);
                        alert(`Los expedientes se guardaron, pero hubo un error al crear el lote de seguimiento: ${loteErr.response?.data?.error || loteErr.message}`);
                    }
                } else if (created_ids && created_ids.length > 0) {
                    alert('✅ ¡Guardado exitoso en base de datos!');
                }
            }
        } catch (err) {
            console.error(err);
            setStatus('Error al guardar: ' + (err.response?.data?.error || err.message));
        } finally {
            setLoading(false);
        }
    };

    const exportToCSV = async () => {
        if (expedientes.length === 0) {
            alert("No hay datos para exportar. Ingresa al menos un expediente.");
            return;
        }

        const XLSX = await import('xlsx');
        const dataToExport = expedientes.map(exp => {
            const row = {
                "Codigo Expediente": exp.expediente_code,
                "Id Caja": exp.box_id,
                "Fecha Apertura": exp.opening_date,
                "Subserie": exp.subserie,
                "Tipo Almacenamiento": exp.storage_type,
                "Titulo": exp.title,
            };
            // Use dynamic labels for metadata columns
            for (let i = 1; i <= 8; i++) {
                const label = currentLabels[`meta_${i}`] || `Valor${i}`;
                row[label] = exp.metadata_values[`valor${i}`] || '';
            }
            return row;
        });

        const ws = XLSX.utils.json_to_sheet(dataToExport);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Expedientes");
        XLSX.writeFile(wb, "Nuevos_Expedientes_AES.xlsx");
    };

    const handleDownloadTemplate = async () => {
        try {
            const response = await axios.get('/api/expedientes/template', {
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'Plantilla_Creacion_Expedientes.xlsx');
            document.body.appendChild(link);
            link.click();
            link.remove();
        } catch (err) {
            console.error("Error downloading template:", err);
            alert("Error al descargar la plantilla.");
        }
    };


    // Normalization helper
    const normalize = (str) => {
        if (!str) return '';
        return str.toString()
            .toLowerCase()
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Remove accents
            .replace(/[\s\-_]/g, '') // Remove spaces, dashes, underscores
            .trim();
    };

    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        console.log("Iniciando carga de archivo:", file.name);

        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const XLSX = await import('xlsx');
                const data = evt.target.result;
                const wb = XLSX.read(data, { type: 'array' });
                const wsname = wb.SheetNames[0];
                const ws = wb.Sheets[wsname];

                // ── Detección automática de fila de encabezados ──────────────
                // Escanea las primeras 15 filas para encontrar cuál tiene más
                // nombres de columna reconocibles. Esto permite importar Excels
                // con filas de título/info antes de los encabezados reales.
                const range = XLSX.utils.decode_range(ws['!ref']);
                const knownColSynonyms = [
                    'Codigo Expediente','Cod Exp','Nro Expediente','Expediente',
                    'Id Caja','Caja','Caja No',
                    'Fecha Apertura','Fecha Inicio','Apertura','Fecha',
                    'Subserie','Cod Subserie','Codigo Subserie',
                    'Tipo Almacenamiento','Tipo Almacen','Soporte',
                    'Titulo','Nombre Expediente','Asunto','Descripcion',
                    'Valor 1','Valor 2','Valor 3','Valor 4','Metadato 1','Meta 1',
                ];
                const normalizedKnown = knownColSynonyms.map(normalize);

                let bestHeaderRow = range.s.r;
                let bestScore = 0;
                const scanLimit = Math.min(range.s.r + 14, range.e.r);
                for (let R = range.s.r; R <= scanLimit; ++R) {
                    let score = 0;
                    for (let C = range.s.c; C <= range.e.c; ++C) {
                        const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
                        if (cell && cell.v) {
                            if (normalizedKnown.includes(normalize(String(cell.v)))) score++;
                        }
                    }
                    if (score > bestScore) { bestScore = score; bestHeaderRow = R; }
                }
                console.log(`[EXCEL] Encabezados en fila ${bestHeaderRow + 1} (score: ${bestScore})`);

                // Recortar el sheet desde la fila de encabezados detectada
                const wsClipped = {};
                for (const addr in ws) {
                    if (addr.startsWith('!')) continue;
                    const cc = XLSX.utils.decode_cell(addr);
                    if (cc.r >= bestHeaderRow) wsClipped[addr] = ws[addr];
                }
                wsClipped['!ref'] = XLSX.utils.encode_range({ s: { r: bestHeaderRow, c: range.s.c }, e: range.e });

                const jsonData = XLSX.utils.sheet_to_json(wsClipped, { defVal: '' });
                console.log(`[EXCEL] Registros extraídos: ${jsonData.length}`);

                if (jsonData.length === 0) {
                    alert("El archivo está vacío o no tiene datos legibles.");
                    return;
                }

                // Leer encabezados de la fila detectada
                const firstRow = [];
                for (let C = range.s.c; C <= range.e.c; ++C) {
                    const cell = ws[XLSX.utils.encode_cell({ r: bestHeaderRow, c: C })];
                    if (cell && cell.v) firstRow.push(String(cell.v));
                }
                const allHeaders = firstRow.length > 0 ? firstRow : Object.keys(jsonData[0] || {});
                console.log("Cabeceras reales detectadas:", allHeaders);
                const normalizedHeaders = allHeaders.map(h => ({ original: h, normalized: normalize(h) }));


                // --- MAPPING LOGIC ---
                const findHeader = (synonyms) => {
                    const found = normalizedHeaders.find(h => synonyms.some(s => h.normalized === normalize(s)));
                    return found ? found.original : null;
                };

                const colMap = {
                    expediente_code: findHeader([
                        'Codigo Expediente', 'Cod Exp', 'Nro Expediente', 'Expediente',
                        'Numero Expediente', 'No Expediente', 'No. Expediente',
                        'ID Expediente', 'Codigo', 'Cod', 'No', 'Numero', 'N'
                    ]),
                    box_id: findHeader(['Id Caja', 'Caja', 'Caja No', 'No Caja', 'Numero Caja', 'Box']),
                    opening_date: findHeader([
                        'Fecha Apertura', 'Fecha Inicio', 'Apertura', 'Fecha',
                        'Fecha Ingreso', 'Fecha Creacion', 'Fecha Matricula', 'Fecha de Inicio',
                        'Fecha de Grado', 'Fecha Grado', 'Ano', 'Year', 'Vigencia'
                    ]),
                    subserie: findHeader([
                        'Subserie', 'Cod Subserie', 'Codigo Subserie',
                        'Codigo Serie Subserie', 'Cod Serie Subserie', 'Serie Subserie',
                        'TRD', 'Cod TRD', 'Codigo TRD', 'Codigo de la Serie',
                        'Cod Serie', 'Codigo Serie', 'Serie', 'Clasificacion TRD',
                        'Clasificacion', 'Tabla Retencion', 'Tabla de Retencion',
                        'Tipo Expediente', 'Tipo de Expediente'
                    ]),
                    storage_type: findHeader([
                        'Tipo Almacenamiento', 'Tipo Almacen', 'Soporte', 'Medio',
                        'Tipo Soporte', 'Formato', 'Tipo'
                    ]),
                    title: findHeader([
                        'Titulo', 'Nombre Expediente', 'Asunto', 'Descripcion',
                        'Nombre', 'Nombres', 'Nombre Completo', 'Nombre del Estudiante',
                        'Aprendiz', 'Nombre Aprendiz', 'Beneficiario',
                        'Nombre del Trabajador', 'Trabajador', 'Funcionario',
                        'Contratista', 'Nombre Contratista', 'Denominacion'
                    ]),
                    responsable: findHeader(['Responsable', 'Asignado a', 'AsignadoA', 'Responsables', 'Asignado'])
                };


                // Detect metadata headers (Valor 1 - 8)
                const metadataCols = Array(8).fill(null);
                for (let i = 1; i <= 8; i++) {
                    const h = findHeader([`Valor ${i}`, `Valor${i}`, `Metadato ${i}`, `Metadato${i}`, `Meta ${i}`, `Meta${i}`]);
                    if (h) metadataCols[i - 1] = h;
                }

                // If some slots are still empty, use headers that are NOT standard
                const standardOriginals = Object.values(colMap).filter(Boolean);
                const metadataOriginals = metadataCols.filter(Boolean);
                const unmappedHeaders = allHeaders.filter(h => !standardOriginals.includes(h) && !metadataOriginals.includes(h));

                unmappedHeaders.forEach(h => {
                    for (let i = 0; i < 8; i++) {
                        if (!metadataCols[i]) {
                            metadataCols[i] = h;
                            break;
                        }
                    }
                });

                const parseDate = (val) => {
                    if (!val) return '';
                    if (typeof val === 'number') {
                        // Excel serial date to YYYY-MM-DD
                        const date = new Date(Math.round((val - 25569) * 86400 * 1000));
                        return date.toISOString().split('T')[0];
                    }
                    return String(val).trim();
                };

                const newExpedientes = jsonData.map((row, index) => {
                    const metadata = {};
                    for (let i = 1; i <= 8; i++) {
                        const colName = metadataCols[i - 1];
                        let val = '';
                        if (colName && row[colName] !== undefined) {
                            val = String(row[colName]);
                        } else {
                            // Try explicit fallback if column map missed it
                            const altH = findHeader([`valor${i}`, `valor ${i}`, `valor_${i}`]);
                            if (altH && row[altH] !== undefined) val = String(row[altH]);
                        }
                        metadata[`valor${i}`] = val.trim();
                    }

                    // Auto-correction rule Técnico -> Tecnólogo
                    const v1 = metadata.valor1 || '';
                    const v3 = metadata.valor3 || '';
                    const v1Clean = v1.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                    const v3Clean = v3.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                    if (v1Clean === 'tecnico' && v3Clean.startsWith('tecnologo')) {
                        metadata.valor1 = 'TECNÓLOGO';
                    }

                    let assigned_user_id = null;
                    let assigned_user_name = '';
                    if (colMap.responsable && row[colMap.responsable]) {
                        const respVal = normalize(String(row[colMap.responsable]));
                        const foundUser = activeUsers.find(u => 
                            normalize(u.full_name) === respVal || 
                            normalize(u.email) === respVal || 
                            normalize(u.document_no) === respVal
                        );
                        if (foundUser) {
                            assigned_user_id = foundUser.id;
                            assigned_user_name = foundUser.full_name;
                        }
                    }

                    return {
                        id: Date.now() + index + Math.random(),
                        expediente_code: colMap.expediente_code ? String(row[colMap.expediente_code] || '').trim() : '',
                        box_id: colMap.box_id ? String(row[colMap.box_id] || '').trim() : '',
                        opening_date: parseDate(colMap.opening_date ? row[colMap.opening_date] : ''),
                        subserie: colMap.subserie ? String(row[colMap.subserie] || '').trim() : '',
                        storage_type: colMap.storage_type ? String(row[colMap.storage_type] || '').trim() : 'Fisico',
                        title: colMap.title ? String(row[colMap.title] || '').trim() : '',
                        metadata_values: metadata,
                        assigned_user_id,
                        assigned_user_name
                    };
                });

                if (newExpedientes.length > 0) {
                    // Construir mapa de etiquetas de columnas de metadatos
                    const labelsMap = {};
                    metadataCols.forEach((h, i) => {
                        if (h && i < 8) labelsMap[`meta_${i + 1}`] = h;
                    });
                    // Mostrar vista previa en lugar de cargar directamente
                    setPreviewLabels(labelsMap);
                    setPreviewData(newExpedientes);
                    setShowPreviewModal(true);
                } else {
                    alert("No se pudieron extraer registros válidos del archivo.");
                }

            } catch (err) {
                console.error("Error leyendo el archivo:", err);
                alert("Error crítico al leer el archivo Excel.");
            }
        };
        reader.readAsArrayBuffer(file);
        e.target.value = null;
    };

    // ── Descargar Plantilla Editable con Datos Existentes ──
    const handleDownloadEditableTemplate = async () => {
        try {
            setLoading(true);
            setStatus('Generando plantilla de actualización con datos existentes...');
            const response = await axios.get('/api/expedientes/export-editable', { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'Expedientes_Para_Actualizacion_Masiva.xlsx');
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            setStatus('Plantilla descargada correctamente.');
        } catch (err) {
            console.error("Error descargando plantilla editable:", err);
            alert("Error al descargar plantilla de actualización.");
            setStatus('Error al descargar plantilla.');
        } finally {
            setLoading(false);
        }
    };

    // ── Subir y Analizar Excel para Actualización Masiva (Comparación Diff) ──
    const handleFileUploadForUpdate = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        console.log("Iniciando análisis de archivo para actualización masiva:", file.name);
        setLoading(true);
        setStatus('Analizando archivo y comparando con la base de datos...');

        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const XLSX = await import('xlsx');
                const data = evt.target.result;
                const wb = XLSX.read(data, { type: 'array' });
                const wsname = wb.SheetNames[0];
                const ws = wb.Sheets[wsname];
                const jsonData = XLSX.utils.sheet_to_json(ws);

                if (jsonData.length === 0) {
                    alert("El archivo está vacío o no contiene filas con datos legibles.");
                    setLoading(false);
                    setStatus('');
                    return;
                }

                const token = localStorage.getItem('token');
                const res = await axios.post('/api/expedientes/mass-update-preview', jsonData, {
                    headers: { Authorization: `Bearer ${token}` }
                });

                const validChangedIds = (res.data.previewRows || [])
                    .filter(r => r.status === 'changed' && r.id)
                    .map(r => r.id);
                setSelectedUpdateIds(new Set(validChangedIds));

                setUpdatePreviewData(res.data);
                setShowUpdateModal(true);
                setUpdateFilter(res.data.summary?.withChanges > 0 ? 'changed' : 'all');
                setStatus('');
            } catch (err) {
                console.error("Error analizando archivo para actualización:", err);
                alert(err.response?.data?.error || "Error al procesar el archivo Excel.");
                setStatus('Error en análisis.');
            } finally {
                setLoading(false);
            }
        };
        reader.readAsArrayBuffer(file);
        e.target.value = null;
    };

    // Alias para compatibilidad
    const handleFileUpdateMassive = handleFileUploadForUpdate;

    // ── Funciones para Seleccionar / Deseleccionar Expedientes ──
    const toggleSelectRow = (id) => {
        if (!id) return;
        setSelectedUpdateIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const selectAllChanges = () => {
        const allIds = (updatePreviewData?.previewRows || [])
            .filter(r => r.status === 'changed' && r.id)
            .map(r => r.id);
        setSelectedUpdateIds(new Set(allIds));
    };

    const deselectAllChanges = () => {
        setSelectedUpdateIds(new Set());
    };

    // ── Aplicar las Actualizaciones Verificadas a la Base de Datos ──
    const handleApplyMassiveUpdates = async () => {
        if (!updatePreviewData || !updatePreviewData.previewRows) return;
        
        // Filtrar SOLO los que tienen cambios Y que el usuario haya seleccionado con el checkbox
        const selectedRows = updatePreviewData.previewRows.filter(
            r => r.status === 'changed' && r.id && selectedUpdateIds.has(r.id)
        );

        if (selectedRows.length === 0) {
            alert("No ha seleccionado ningún expediente para actualizar. Marque las casillas de los expedientes que desea actualizar.");
            return;
        }

        if (!confirm(`¿Confirmas aplicar la actualización a los ${selectedRows.length} expediente(s) seleccionados? Los datos anteriores serán reemplazados con los nuevos valores del Excel.`)) {
            return;
        }

        setIsApplyingUpdates(true);
        setStatus('Aplicando actualizaciones en la base de datos...');

        try {
            const token = localStorage.getItem('token');
            const updatesPayload = selectedRows.map(r => ({
                id: r.id,
                changes: r.changes
            }));

            const res = await axios.post('/api/expedientes/mass-update-apply', {
                updates: updatesPayload,
                ignoreEmpty: ignoreEmptyCells
            }, {
                headers: { Authorization: `Bearer ${token}` }
            });

            const msg = `✅ ¡Actualización completada! ${res.data.updatedCount} expedientes actualizados exitosamente.`;
            alert(msg);
            setStatus(msg);
            setShowUpdateModal(false);
            setUpdatePreviewData(null);
            setSelectedUpdateIds(new Set());

            if (activeTab === 'visualizador') {
                fetchSavedExpedientes();
            }
        } catch (err) {
            console.error("Error aplicando actualizaciones masivas:", err);
            alert(err.response?.data?.error || "Ocurrió un error al aplicar las actualizaciones.");
            setStatus('Error al aplicar cambios.');
        } finally {
            setIsApplyingUpdates(false);
        }
    };

    // ── Confirmar carga desde vista previa ──
    const handleConfirmPreview = async () => {
        setExpedientes(prev => [...prev, ...previewData]);
        if (Object.keys(previewLabels).length > 0) {
            setCurrentLabels(previewLabels);
            const uniqueSubseries = [...new Set(previewData.map(e => e.subserie).filter(Boolean))];
            for (const subserieCod of uniqueSubseries) {
                await autoSaveLabels(subserieCod, previewLabels);
            }
            try {
                const res = await axios.get('/api/trd/subseries/all');
                setAllSubseries(res.data.data || []);
            } catch (e) { console.error(e); }
        }
        setShowPreviewModal(false);
        setPreviewData([]);
        setPreviewLabels({});
    };

    const getRowWarnings = (exp) => {
        const w = [];
        if (!exp.subserie) w.push('Sin código TRD');
        if (!exp.title || exp.title.trim() === '' || exp.title === 'Sin Título') w.push('⚠️ Sin título — la carpeta se creará mal');
        if (!exp.opening_date) w.push('Sin fecha');
        return w;
    };

    const hasCriticalWarnings = (exp) => {
        return !exp.title || exp.title.trim() === '' || exp.title === 'Sin Título';
    };

    // ── Edición inline en Vista Previa ──
    const updatePreviewRow = (idx, field, value) => {
        setPreviewData(prev => prev.map((row, i) => i === idx ? { ...row, [field]: value } : row));
    };

    // Valida si un código TRD existe en el catálogo del sistema
    const validTRDCodes = new Set(
        allSubseries.flatMap(s => [
            s.subseries_code, s.concatenated_code, s.series_code
        ].filter(Boolean)).map(c => String(c).trim())
    );
    const isValidTRD = (code) => !!code && validTRDCodes.has(String(code).trim());

    // Columnas dinámicas activas para la Bandeja de Registros (evita 8 columnas vacías)
    const activeMetaIndices = [1, 2, 3, 4, 5, 6, 7, 8].filter((i) => {
        const lbl = String(currentLabels[`meta_${i}`] || '').trim();
        if (lbl && !/^valor\s*\d+$/i.test(lbl)) return true;
        return expedientes.some((e) => String(e.metadata_values?.[`valor${i}`] || '').trim() !== '');
    });

    return (
        <div className="ec-root">
            {/* ── ENCABEZADO INSTITUCIONAL ────────────────────────────────── */}
            <div className="module-hero" style={{ marginBottom: 0 }}>
                <div className="module-hero-inner">
                    <div style={{ minWidth: 0 }}>
                        <h1 style={{ margin: 0, color: '#FFFFFF', fontSize: 22, fontWeight: 800, letterSpacing: '-0.01em' }}>
                            Creación Masiva de Expedientes
                        </h1>
                        <p style={{ margin: '4px 0 0', color: 'rgba(226, 232, 240, 0.88)', fontSize: 12.5 }}>
                            Registro, apertura y actualización masiva de expedientes en el sistema.
                        </p>
                    </div>
                    <div className="ec-hero-actions">
                        <span className="ec-hero-pill">{expedientes.length} en bandeja</span>
                        <label className="ec-hero-cta">
                            <Upload size={14} /> Cargar Excel
                            <input
                                type="file"
                                accept=".xlsx,.xls"
                                onChange={(e) => { handleFileUpload(e); e.target.value = ''; }}
                                style={{ display: 'none' }}
                            />
                        </label>
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

            {/* ── PESTAÑAS ────────────────────────────────────────────────── */}
            <div className="ec-tabs" role="tablist">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'creacion'}
                    className={`ec-tab ${activeTab === 'creacion' ? 'active' : ''}`}
                    onClick={() => setActiveTab('creacion')}
                >
                    <FolderPlus size={15} /> Creación de Expedientes
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'visualizador'}
                    className={`ec-tab ${activeTab === 'visualizador' ? 'active' : ''}`}
                    onClick={() => setActiveTab('visualizador')}
                >
                    <Database size={15} /> Expedientes Creados
                </button>
            </div>

            {/* ── BARRA DE HERRAMIENTAS EN 2 ZONAS (Solo en Creación) ────── */}
            {activeTab === 'creacion' && (
                <div className="ec-toolbar-card">
                    <div className="ec-excel-tools">
                        <label className="ec-btn-primary" style={{ cursor: 'pointer' }}>
                            <Database size={14} /> Cargar Nuevos (.xlsx)
                            <input
                                type="file"
                                accept=".xlsx,.xls"
                                onChange={(e) => { handleFileUpload(e); e.target.value = ''; }}
                                style={{ display: 'none' }}
                            />
                        </label>

                        <div ref={updateMenuRef} style={{ position: 'relative' }}>
                            <button
                                type="button"
                                className="ec-btn-secondary warn"
                                onClick={() => setShowUpdateMenu((prev) => !prev)}
                                title="Actualizar masivamente metadatos, códigos o información de expedientes existentes"
                            >
                                <RefreshCw size={14} />
                                Actualizar Metadatos (Excel)
                                <ChevronDown size={14} style={{ transform: showUpdateMenu ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                            </button>
                            {showUpdateMenu && (
                                <div style={{
                                    position: 'absolute',
                                    left: 0,
                                    marginTop: 6,
                                    width: 280,
                                    background: '#FFFFFF',
                                    borderRadius: 12,
                                    border: '1px solid #E2E8F0',
                                    boxShadow: '0 14px 32px -8px rgba(12,33,70,0.22)',
                                    padding: 6,
                                    zIndex: 150
                                }}>
                                    <button
                                        type="button"
                                        onClick={() => { setShowUpdateMenu(false); handleDownloadEditableTemplate(); }}
                                        style={{ width: '100%', textAlign: 'left', padding: '9px 10px', borderRadius: 8, border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', gap: 9, alignItems: 'flex-start' }}
                                    >
                                        <Download size={15} style={{ color: '#B45309', marginTop: 2, flexShrink: 0 }} />
                                        <div>
                                            <div style={{ fontSize: 12, fontWeight: 700, color: '#0C2146' }}>1. Descargar Plantilla con Datos</div>
                                            <div style={{ fontSize: 11, color: '#64748B' }}>Excel con los expedientes listos para editar</div>
                                        </div>
                                    </button>
                                    <div style={{ borderTop: '1px solid #F1F5F9', margin: '4px 0' }} />
                                    <label style={{ width: '100%', textAlign: 'left', padding: '9px 10px', borderRadius: 8, cursor: 'pointer', display: 'flex', gap: 9, alignItems: 'flex-start', boxSizing: 'border-box' }}>
                                        <Upload size={15} style={{ color: '#003893', marginTop: 2, flexShrink: 0 }} />
                                        <div>
                                            <div style={{ fontSize: 12, fontWeight: 700, color: '#0C2146' }}>2. Cargar Excel con Cambios</div>
                                            <div style={{ fontSize: 11, color: '#64748B' }}>Analiza diferencias (Antes vs Después)</div>
                                        </div>
                                        <input
                                            type="file"
                                            accept=".xlsx,.xls"
                                            onChange={(e) => { setShowUpdateMenu(false); handleFileUploadForUpdate(e); e.target.value = ''; }}
                                            style={{ display: 'none' }}
                                        />
                                    </label>
                                </div>
                            )}
                        </div>

                        <button type="button" className="ec-btn-secondary" onClick={handleDownloadTemplate}>
                            <FileSpreadsheet size={14} /> Plantilla
                        </button>
                        <button type="button" className="ec-btn-secondary" onClick={exportToCSV} disabled={expedientes.length === 0}>
                            <Download size={14} /> Exportar Bandeja
                        </button>
                    </div>

                    <div className="ec-batch-bar">
                        <div className="ec-resp-picker">
                            <Users size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#64748B', pointerEvents: 'none' }} />
                            <input
                                type="text"
                                className="ec-resp-input"
                                placeholder="Responsables del lote..."
                                value={userSearchText}
                                onChange={(e) => {
                                    setUserSearchText(e.target.value);
                                    setShowUserDropdown(true);
                                }}
                                onFocus={() => setShowUserDropdown(true)}
                                onBlur={() => setTimeout(() => setShowUserDropdown(false), 250)}
                            />
                            {showUserDropdown && (
                                <div style={{
                                    position: 'absolute',
                                    right: 0,
                                    width: '100%',
                                    minWidth: 240,
                                    maxHeight: 200,
                                    overflowY: 'auto',
                                    marginTop: 4,
                                    background: '#FFFFFF',
                                    border: '1px solid #CBD5E1',
                                    borderRadius: 10,
                                    boxShadow: '0 10px 24px rgba(12,33,70,0.16)',
                                    zIndex: 80
                                }}>
                                    {activeUsers
                                        .filter((u) => {
                                            const term = userSearchText.toLowerCase();
                                            return !term || u.full_name.toLowerCase().includes(term) || (u.area && u.area.toLowerCase().includes(term));
                                        })
                                        .map((u) => (
                                            <div
                                                key={u.id}
                                                onMouseDown={() => {
                                                    if (!selectedResponsibles.some((su) => su.id === u.id)) {
                                                        setSelectedResponsibles([...selectedResponsibles, u]);
                                                    }
                                                    setUserSearchText('');
                                                    setShowUserDropdown(false);
                                                }}
                                                style={{ padding: '8px 10px', fontSize: 11.5, borderBottom: '1px solid #F1F5F9', cursor: 'pointer' }}
                                            >
                                                <strong style={{ color: '#0C2146' }}>{u.full_name}</strong>{' '}
                                                <span style={{ color: '#64748B' }}>({u.area || 'Sin área'})</span>
                                            </div>
                                        ))}
                                </div>
                            )}
                        </div>

                        <label style={{ fontSize: 11.5, fontWeight: 600, color: '#475569', display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                            <input type="checkbox" checked={autoLote} onChange={(e) => setAutoLote(e.target.checked)} style={{ accentColor: '#003893' }} />
                            Lote automático
                        </label>

                        <button
                            type="button"
                            className="ec-btn-navy"
                            onClick={saveToBackend}
                            disabled={loading || expedientes.length === 0}
                        >
                            <Save size={14} />
                            {loading ? 'Guardando...' : `Guardar en BD (${expedientes.length})`}
                        </button>
                    </div>

                    {selectedResponsibles.length > 0 && (
                        <div className="ec-resp-chips">
                            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>Responsables asignados al lote:</span>
                            {selectedResponsibles.map((u) => (
                                <span key={u.id} className="ec-chip">
                                    {u.full_name}
                                    <button
                                        type="button"
                                        onClick={() => setSelectedResponsibles((prev) => prev.filter((x) => x.id !== u.id))}
                                        style={{ background: 'none', border: 'none', color: '#CE1126', fontWeight: 800, cursor: 'pointer', padding: 0, lineHeight: 1 }}
                                        title="Quitar responsable"
                                    >
                                        ×
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {status && (
                <div className={`ec-status-banner ${status.includes('Error') ? 'error' : ''}`}>
                    {status}
                </div>
            )}

            {/* ── TAB 1: CREACIÓN DE EXPEDIENTES ──────────────────────────── */}
            {activeTab === 'creacion' && (
                <div className="ec-workspace">
                    {/* IZQUIERDA: FORMULARIO */}
                    <div className="ec-form-card">
                        <div className="ec-card-head">
                            <h2 className="ec-card-title">
                                <FolderPlus size={16} style={{ color: '#003893' }} />
                                Nuevo Expediente
                            </h2>
                        </div>
                        <div className="ec-card-body">
                            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                                {/* Hidden organizational links */}
                                <div style={{ display: 'none' }}>
                                    <input type="text" id="regional" value={formData.regional} onChange={handleChange} />
                                    <input type="text" id="centro" value={formData.centro} onChange={handleChange} />
                                    <input type="text" id="dependencia" value={formData.dependencia} onChange={handleChange} />
                                </div>

                                {/* Selector TRD a ancho completo arriba */}
                                <div>
                                    <label className="ec-label" htmlFor="subserie">Serie / Subserie Documental (TRD)</label>
                                    <select
                                        id="subserie"
                                        className="ec-select highlight"
                                        value={formData.subserie}
                                        onChange={handleChange}
                                    >
                                        <option value="">{allSubseries.length > 0 ? '-- Seleccione un código TRD --' : 'Cargando catálogo TRD...'}</option>
                                        {allSubseries.map((s) => {
                                            const code = s.concatenated_code || s.subseries_code || s.series_code || '';
                                            const name = s.subseries_name || s.series_name || '';
                                            return (
                                                <option key={`${s.type}-${s.id}`} value={code}>
                                                    {code} - {name}
                                                </option>
                                            );
                                        })}
                                    </select>
                                    {loadingTypologies && (
                                        <p style={{ margin: '6px 0 0', fontSize: 11, color: '#64748B' }}>Cargando tipologías...</p>
                                    )}
                                    {!loadingTypologies && typologies.length > 0 && (
                                        <div className="ec-typology-box">
                                            <div style={{ fontSize: 10.5, fontWeight: 800, color: '#003893', marginBottom: 5 }}>
                                                Tipologías disponibles ({typologies.length})
                                            </div>
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                                {typologies.map((t) => (
                                                    <span key={t.id} className="ec-typology-chip">{t.name}</span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    {!loadingTypologies && formData.subserie && typologies.length === 0 && (
                                        <p style={{ margin: '6px 0 0', fontSize: 11, color: '#B45309', fontWeight: 600 }}>
                                            Sin tipologías registradas para este código TRD.
                                        </p>
                                    )}
                                </div>

                                <div className="ec-field-grid">
                                    <div>
                                        <label className="ec-label" htmlFor="expediente_code">Código Expediente (Opcional)</label>
                                        <input
                                            type="text"
                                            id="expediente_code"
                                            className="ec-input"
                                            value={formData.expediente_code}
                                            onChange={handleChange}
                                            placeholder="Ej: 2026EX-000123"
                                        />
                                    </div>
                                    <div>
                                        <label className="ec-label" htmlFor="storage_type">Tipo Almacenamiento</label>
                                        <select
                                            id="storage_type"
                                            className="ec-select"
                                            value={formData.storage_type}
                                            onChange={handleChange}
                                        >
                                            <option value="">-- Seleccionar --</option>
                                            <option value="Electrónico">Electrónico</option>
                                            <option value="Físico">Físico</option>
                                            <option value="Digital">Digital</option>
                                            <option value="Híbrido">Híbrido</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="ec-field-grid">
                                    <div>
                                        <label className="ec-label" htmlFor="box_id">ID Caja</label>
                                        <input
                                            type="text"
                                            id="box_id"
                                            className="ec-input"
                                            value={formData.box_id}
                                            onChange={handleChange}
                                            placeholder="Opcional"
                                        />
                                    </div>
                                    <div>
                                        <label className="ec-label" htmlFor="opening_date">Fecha Apertura</label>
                                        <input
                                            type="date"
                                            id="opening_date"
                                            className="ec-input"
                                            value={formData.opening_date}
                                            onChange={handleChange}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="ec-label" htmlFor="title">Título del Expediente</label>
                                    <input
                                        type="text"
                                        id="title"
                                        className="ec-input"
                                        value={formData.title}
                                        onChange={handleChange}
                                        placeholder="Nombre descriptivo del expediente"
                                    />
                                </div>

                                <div style={{ position: 'relative' }}>
                                    <label className="ec-label">Responsable del Expediente</label>
                                    <div style={{ display: 'flex', gap: 6 }}>
                                        <div style={{ position: 'relative', flex: 1 }}>
                                            <input
                                                type="text"
                                                className="ec-input"
                                                placeholder="Buscar usuario por nombre o área..."
                                                value={individualSearchText}
                                                onChange={(e) => {
                                                    setIndividualSearchText(e.target.value);
                                                    setShowIndividualDropdown(true);
                                                }}
                                                onFocus={() => setShowIndividualDropdown(true)}
                                                onBlur={() => setTimeout(() => setShowIndividualDropdown(false), 250)}
                                            />
                                            {showIndividualDropdown && (
                                                <div style={{
                                                    position: 'absolute',
                                                    left: 0,
                                                    right: 0,
                                                    maxHeight: 210,
                                                    overflowY: 'auto',
                                                    marginTop: 4,
                                                    background: '#FFFFFF',
                                                    border: '1px solid #CBD5E1',
                                                    borderRadius: 10,
                                                    boxShadow: '0 10px 24px rgba(12,33,70,0.16)',
                                                    zIndex: 60
                                                }}>
                                                    {activeUsers
                                                        .filter((u) => {
                                                            const term = individualSearchText.toLowerCase();
                                                            return !term || u.full_name.toLowerCase().includes(term) || (u.area && u.area.toLowerCase().includes(term));
                                                        })
                                                        .map((u) => (
                                                            <div
                                                                key={u.id}
                                                                onMouseDown={() => {
                                                                    setIndividualResponsible(u);
                                                                    setIndividualSearchText(u.full_name);
                                                                    setShowIndividualDropdown(false);
                                                                }}
                                                                style={{ padding: '8px 10px', fontSize: 12, borderBottom: '1px solid #F1F5F9', cursor: 'pointer' }}
                                                            >
                                                                <strong style={{ color: '#0C2146' }}>{u.full_name}</strong>{' '}
                                                                <span style={{ color: '#64748B', fontSize: 11 }}>({u.area || 'Sin área'})</span>
                                                            </div>
                                                        ))}
                                                </div>
                                            )}
                                        </div>
                                        {individualResponsible && (
                                            <button
                                                type="button"
                                                className="ec-icon-btn danger"
                                                title="Quitar responsable"
                                                onClick={() => {
                                                    setIndividualResponsible(null);
                                                    setIndividualSearchText('');
                                                }}
                                            >
                                                <X size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Esquema Oficial de Metadatos */}
                                <div className="ec-meta-section">
                                    {(() => {
                                        const officialIdx = [1, 2, 3, 4, 5, 6, 7, 8].filter((i) => {
                                            const lbl = String(currentLabels[`meta_${i}`] || '').trim();
                                            return lbl && !/^valor\s*\d+$/i.test(lbl);
                                        });
                                        const hasOfficialSchema = officialIdx.length > 0;
                                        const indicesToRender = hasOfficialSchema ? officialIdx : [1, 2, 3, 4];
                                        return (
                                            <>
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
                                                    <span style={{ fontSize: 11.5, fontWeight: 800, color: '#0C2146', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                                                        Metadatos {formData.subserie ? `(${formData.subserie})` : ''}
                                                    </span>
                                                    {hasOfficialSchema && (
                                                        <span className="ec-count-badge">{officialIdx.length} campos TRD</span>
                                                    )}
                                                </div>
                                                {hasOfficialSchema && (
                                                    <div style={{ marginBottom: 10 }}>
                                                        <a
                                                            href={`/api/seguimiento/plantilla-metadatos-excel?codigo_trd=${encodeURIComponent(formData.subserie)}`}
                                                            style={{ fontSize: 11.5, fontWeight: 700, color: '#003893', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                                                        >
                                                            <Download size={12} /> Descargar Formato Excel Oficial ({formData.subserie})
                                                        </a>
                                                    </div>
                                                )}
                                                <div className="ec-field-grid">
                                                    {indicesToRender.map((i) => {
                                                        const lbl = currentLabels[`meta_${i}`] || `Valor ${i}`;
                                                        return (
                                                            <div key={i} className={hasOfficialSchema ? 'ec-meta-field' : ''}>
                                                                <label className="ec-label" htmlFor={`valor${i}`} style={{ fontSize: 11 }}>
                                                                    {hasOfficialSchema ? `V${i}. ${lbl} *` : lbl}
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    id={`valor${i}`}
                                                                    className="ec-input"
                                                                    required={hasOfficialSchema}
                                                                    value={formData[`valor${i}`]}
                                                                    onChange={handleChange}
                                                                    placeholder={lbl}
                                                                />
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </>
                                        );
                                    })()}
                                </div>

                                <button type="submit" className="ec-btn-primary" style={{ width: '100%', padding: '10px 14px', marginTop: 4 }}>
                                    <Plus size={16} /> Agregar a la Bandeja
                                </button>
                            </form>
                        </div>
                    </div>

                    {/* DERECHA: BANDEJA DE REGISTROS */}
                    <div className="ec-staging-card">
                        <div className="ec-card-head">
                            <h2 className="ec-card-title">
                                <FileText size={16} style={{ color: '#003893' }} />
                                Bandeja de Registros
                                <span className="ec-count-badge">{expedientes.length}</span>
                            </h2>
                            {expedientes.length > 0 && (
                                <button type="button" className="ec-btn-danger-outline" onClick={handleClearTable}>
                                    <Trash size={12} /> Vaciar Bandeja
                                </button>
                            )}
                        </div>

                        {expedientes.length === 0 ? (
                            <div className="ec-empty-state">
                                <div className="ec-empty-icon">
                                    <FileSpreadsheet size={28} />
                                </div>
                                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0C2146' }}>
                                    La bandeja está vacía
                                </h3>
                                <p style={{ margin: 0, fontSize: 12.5, maxWidth: 360, lineHeight: 1.45 }}>
                                    Diligencia el formulario de la izquierda y haz clic en <strong>“Agregar a la Bandeja”</strong>, o importa varios expedientes de una sola vez desde Excel.
                                </p>
                                <label className="ec-btn-primary" style={{ marginTop: 6, cursor: 'pointer' }}>
                                    <Upload size={14} /> Cargar desde Excel (.xlsx)
                                    <input
                                        type="file"
                                        accept=".xlsx,.xls"
                                        onChange={(e) => { handleFileUpload(e); e.target.value = ''; }}
                                        style={{ display: 'none' }}
                                    />
                                </label>
                            </div>
                        ) : (
                            <>
                                <div style={{ overflowX: 'auto', maxHeight: 540 }}>
                                    <table className="ec-table">
                                        <thead>
                                            <tr>
                                                <th>Código</th>
                                                <th>Subserie</th>
                                                <th>Título</th>
                                                <th>Responsable</th>
                                                <th>Caja / Apertura</th>
                                                {activeMetaIndices.map((i) => (
                                                    <th key={i}>{currentLabels[`meta_${i}`] || `Valor ${i}`}</th>
                                                ))}
                                                <th style={{ textAlign: 'center' }}>Acción</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {expedientes.map((exp, index) => (
                                                <tr key={exp.id || index}>
                                                    <td style={{ fontWeight: 700, color: '#0C2146', whiteSpace: 'nowrap' }}>
                                                        {exp.expediente_code || '—'}
                                                    </td>
                                                    <td style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11.5, color: '#003893', whiteSpace: 'nowrap' }}>
                                                        {exp.subserie || '—'}
                                                    </td>
                                                    <td style={{ fontWeight: 600, color: '#0F172A', maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={exp.title}>
                                                        {exp.title || 'Sin título'}
                                                    </td>
                                                    <td style={{ fontSize: 11.5, color: '#475569' }}>
                                                        {exp.assigned_user_name || 'Sin asignar'}
                                                    </td>
                                                    <td style={{ fontSize: 11.5, color: '#64748B', whiteSpace: 'nowrap' }}>
                                                        {exp.box_id || '—'} · {exp.opening_date || '—'}
                                                    </td>
                                                    {activeMetaIndices.map((i) => (
                                                        <td key={i} style={{ fontSize: 11.5, color: '#475569' }}>
                                                            {exp.metadata_values?.[`valor${i}`] || '—'}
                                                        </td>
                                                    ))}
                                                    <td style={{ textAlign: 'center' }}>
                                                        <div style={{ display: 'inline-flex', gap: 5 }}>
                                                            <button
                                                                type="button"
                                                                className="ec-icon-btn"
                                                                title="Editar en el formulario"
                                                                onClick={() => handleSelectRow(exp)}
                                                            >
                                                                <Pencil size={13} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="ec-icon-btn danger"
                                                                title="Quitar de la bandeja"
                                                                onClick={() => handleDelete(index)}
                                                            >
                                                                <Trash size={13} />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="ec-staging-footer">
                                    <span style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>
                                        <strong>{expedientes.length}</strong> expediente(s) listos para registrar en la base de datos.
                                    </span>
                                    <button
                                        type="button"
                                        className="ec-btn-navy"
                                        disabled={loading}
                                        onClick={saveToBackend}
                                    >
                                        <Save size={14} /> {loading ? 'Guardando...' : `Guardar ${expedientes.length} en BD`}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* ── TAB 2: EXPEDIENTES CREADOS ──────────────────────────────── */}
            {activeTab === 'visualizador' && (
                <div className="ec-saved-card">
                    <div className="ec-card-head">
                        <h2 className="ec-card-title">
                            <Database size={16} style={{ color: '#003893' }} />
                            Expedientes Creados en el Sistema
                            <span className="ec-count-badge">{savedExpedientes.length}</span>
                        </h2>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', flex: '1 1 320px', justifyContent: 'flex-end' }}>
                            <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 380 }}>
                                <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#64748B', pointerEvents: 'none' }} />
                                <input
                                    type="text"
                                    className="ec-input"
                                    style={{ paddingLeft: 32 }}
                                    placeholder="Buscar por código, título, caja o subserie..."
                                    value={savedSearchTerm}
                                    onChange={(e) => setSavedSearchTerm(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && fetchSavedExpedientes()}
                                />
                            </div>
                            <button type="button" className="ec-btn-primary" onClick={fetchSavedExpedientes} disabled={savedLoading}>
                                <RefreshCw size={14} className={savedLoading ? 'animate-spin' : ''} />
                                {savedLoading ? 'Buscando...' : 'Buscar / Actualizar'}
                            </button>
                        </div>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                        <table className="ec-table">
                            <thead>
                                <tr>
                                    <th>Código</th>
                                    <th>Título</th>
                                    <th>Caja</th>
                                    <th>Subserie</th>
                                    <th>Fecha Apertura</th>
                                    <th style={{ textAlign: 'center' }}>Acciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {savedLoading ? (
                                    <tr>
                                        <td colSpan="6" style={{ padding: 36, textAlign: 'center', color: '#64748B', fontWeight: 600 }}>
                                            Buscando en la base de datos...
                                        </td>
                                    </tr>
                                ) : savedExpedientes.length > 0 ? (
                                    savedExpedientes.map((exp) => (
                                        <tr key={exp.id}>
                                            <td style={{ fontWeight: 800, color: '#0C2146', whiteSpace: 'nowrap' }}>
                                                {exp.expediente_code || `ID-${exp.id}`}
                                            </td>
                                            <td style={{ color: '#0F172A', fontWeight: 500 }}>
                                                {exp.title || <span style={{ color: '#94A3B8', fontStyle: 'italic' }}>Sin título</span>}
                                            </td>
                                            <td style={{ color: '#475569' }}>{exp.box_id || '—'}</td>
                                            <td style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11.5, color: '#003893' }}>{exp.subserie || '—'}</td>
                                            <td style={{ color: '#475569', whiteSpace: 'nowrap' }}>{exp.opening_date ? exp.opening_date.slice(0, 10) : '—'}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <div style={{ display: 'inline-flex', gap: 6 }}>
                                                    <button
                                                        type="button"
                                                        className="ec-btn-secondary"
                                                        style={{ padding: '5px 10px', fontSize: 11.5 }}
                                                        onClick={() => setEditExpModal(exp)}
                                                    >
                                                        <Pencil size={12} /> Editar
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="ec-btn-danger-outline"
                                                        onClick={() => handleDeleteSaved(exp.id)}
                                                    >
                                                        <Trash size={12} /> Eliminar
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan="6" style={{ padding: 48, textAlign: 'center', color: '#64748B' }}>
                                            No se encontraron expedientes en el sistema.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ── MODAL EDITAR EXPEDIENTE (Azul Institucional) ─────────────── */}
            {editExpModal && (
                <div className="fixed inset-0 bg-[#0C2146]/55 backdrop-blur-xs z-50 flex items-center justify-center p-4" onClick={() => setEditExpModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh] border border-slate-200" onClick={(e) => e.stopPropagation()}>
                        <div style={{ background: 'linear-gradient(120deg, #0C2146 0%, #003893 100%)' }} className="text-white p-4 flex justify-between items-center">
                            <h3 className="font-bold text-base flex items-center gap-2 m-0">
                                <Pencil size={16} /> Editar Expediente
                            </h3>
                            <button type="button" onClick={() => setEditExpModal(null)} className="text-white/80 hover:text-white bg-white/10 rounded-lg p-1 cursor-pointer border-0">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-5 space-y-3.5 overflow-y-auto">
                            <div>
                                <label className="ec-label">Código Expediente</label>
                                <input
                                    type="text"
                                    className="ec-input"
                                    value={editExpModal.expediente_code || ''}
                                    onChange={(e) => setEditExpModal({ ...editExpModal, expediente_code: e.target.value })}
                                />
                            </div>
                            <div>
                                <label className="ec-label">Título</label>
                                <input
                                    type="text"
                                    className="ec-input"
                                    value={editExpModal.title || ''}
                                    onChange={(e) => setEditExpModal({ ...editExpModal, title: e.target.value })}
                                />
                            </div>
                            <div className="ec-field-grid">
                                <div>
                                    <label className="ec-label">Subserie</label>
                                    <input
                                        type="text"
                                        className="ec-input"
                                        value={editExpModal.subserie || ''}
                                        onChange={(e) => setEditExpModal({ ...editExpModal, subserie: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="ec-label">ID Caja</label>
                                    <input
                                        type="text"
                                        className="ec-input"
                                        value={editExpModal.box_id || ''}
                                        onChange={(e) => setEditExpModal({ ...editExpModal, box_id: e.target.value })}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                            <button type="button" className="ec-btn-secondary" onClick={() => setEditExpModal(null)}>
                                Cancelar
                            </button>
                            <button type="button" className="ec-btn-primary" onClick={handleUpdateExpediente}>
                                <Save size={15} /> Guardar Cambios
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════
                MODAL VISTA PREVIA — IMPORTACIÓN EXCEL
            ══════════════════════════════════════════ */}
            {showPreviewModal && (
                <div className="fixed inset-0 z-[200] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[96vw] max-h-[94vh] flex flex-col overflow-hidden border border-blue-200">

                        {/* ── Header ── */}
                        <div style={{background: 'linear-gradient(135deg, #0C2146 0%, #0C2146 60%, #003893 100%)'}} className="p-5 text-white">
                            <div className="flex justify-between items-start mb-4">
                                <div>
                                    <h2 className="text-xl font-bold flex items-center gap-2">
                                        <FileText size={22}/> Vista Previa — Revisión antes de Cargar
                                    </h2>
                                    <p className="text-blue-300 text-sm mt-1">Revise cada fila. Los datos con advertencias se marcan en naranja/rojo. Confirme sólo si todo está correcto.</p>
                                </div>
                                <button
                                    onClick={() => { setShowPreviewModal(false); setPreviewData([]); setPreviewLabels({}); }}
                                    className="text-white/60 hover:text-white p-2 rounded-xl hover:bg-white/20 transition-all"
                                ><X size={20}/></button>
                            </div>

                            {/* Stats and Batch Assignment */}
                            <div className="flex flex-wrap items-end justify-between gap-4 mt-2">
                                <div className="flex flex-wrap gap-3">
                                    <div className="bg-white/15 rounded-xl px-5 py-2.5 text-center min-w-[90px]">
                                        <div className="text-2xl font-black">{previewData.length}</div>
                                        <div className="text-[10px] text-blue-200 uppercase tracking-widest">Total</div>
                                    </div>
                                    <div className="bg-blue-500/25 rounded-xl px-5 py-2.5 text-center min-w-[90px]">
                                        <div className="text-2xl font-black text-blue-200">{previewData.filter(e => getRowWarnings(e).length === 0).length}</div>
                                        <div className="text-[10px] text-blue-300 uppercase tracking-widest">Sin errores</div>
                                    </div>
                                    <div className="bg-orange-400/25 rounded-xl px-5 py-2.5 text-center min-w-[90px]">
                                        <div className="text-2xl font-black text-orange-200">{previewData.filter(e => getRowWarnings(e).length > 0 && e.subserie).length}</div>
                                        <div className="text-[10px] text-orange-300 uppercase tracking-widest">Advertencias</div>
                                    </div>
                                    <div className="bg-red-500/25 rounded-xl px-5 py-2.5 text-center min-w-[90px]">
                                        <div className="text-2xl font-black text-red-300">{previewData.filter(e => !e.subserie).length}</div>
                                        <div className="text-[10px] text-red-300 uppercase tracking-widest">Sin TRD</div>
                                    </div>
                                </div>
                                
                                {/* Asignador masivo en el modal */}
                                <div className="bg-white/10 backdrop-blur-md border border-white/20 p-3 rounded-xl flex items-center gap-3">
                                    <div className="text-xs font-bold uppercase tracking-wider text-blue-100">
                                        Asignar responsable a todo el lote:
                                    </div>
                                    <select
                                        className="bg-blue-900 border border-blue-700 rounded-lg p-2 text-xs text-white outline-none focus:ring-1 focus:ring-blue-400 cursor-pointer min-w-[200px]"
                                        value=""
                                        onChange={e => {
                                            const val = e.target.value;
                                            if (!val) return;
                                            const foundUser = activeUsers.find(u => u.id === parseInt(val));
                                            if (foundUser && window.confirm(`¿Desea asignar a ${foundUser.full_name} como responsable para TODOS los ${previewData.length} expedientes en vista previa?`)) {
                                                setPreviewData(prev => prev.map(row => ({
                                                    ...row,
                                                    assigned_user_id: foundUser.id,
                                                    assigned_user_name: foundUser.full_name
                                                })));
                                            }
                                        }}
                                    >
                                        <option value="" style={{color: '#111'}}>— Seleccionar responsable —</option>
                                        {activeUsers.map(u => (
                                            <option key={u.id} value={u.id} style={{color: '#111'}}>
                                                {u.full_name} ({u.area || 'Sin área'})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>

                        {/* ── Table ── */}
                        {/* Datalist compartido para autocomplete de códigos TRD */}
                        <datalist id="preview-subseries-list">
                            {allSubseries.map(s => (
                                <option key={s.id} value={s.subseries_code || s.concatenated_code}>
                                    {s.subseries_name || s.series_name}
                                </option>
                            ))}
                        </datalist>

                        <div className="overflow-auto flex-1">
                            <table className="w-full text-sm text-left" style={{borderCollapse: 'separate', borderSpacing: 0}}>
                                <thead className="text-[10px] uppercase text-gray-500 tracking-wider" style={{background: '#f8fafc', position: 'sticky', top: 0, zIndex: 10}}>
                                    <tr style={{borderBottom: '2px solid #e2e8f0'}}>
                                        <th className="px-3 py-3 font-bold">#</th>
                                        <th className="px-3 py-3 font-bold">Estado</th>
                                        <th className="px-3 py-3 font-bold">Cód. Expediente</th>
                                        <th className="px-3 py-3 font-bold">Fecha Apertura</th>
                                        <th className="px-3 py-3 font-bold" style={{minWidth: '180px'}}>Subserie / TRD 🗒️</th>
                                        <th className="px-3 py-3 font-bold">Tipo Almac.</th>
                                        <th className="px-3 py-3 font-bold" style={{minWidth: '200px'}}>Título</th>
                                        <th className="px-3 py-3 font-bold" style={{minWidth: '150px'}}>Responsable</th>
                                        {Object.entries(previewLabels).map(([k, lbl]) => (
                                            <th key={k} className="px-3 py-3 font-bold" style={{color: '#3b82f6'}}>{lbl || k}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {previewData.map((exp, rowIdx) => {
                                        const warns = getRowWarnings(exp);
                                        const trdValid = isValidTRD(exp.subserie);
                                        const isError = !exp.subserie;
                                        const rowBg = isError ? '#fff7f7' : warns.length > 0 ? '#fffbeb' : (rowIdx % 2 === 0 ? '#ffffff' : '#F0F5FF');
                                        // Estilos reutilizables para inputs inline
                                        const cellInput = {
                                            width: '100%', background: 'transparent', border: 'none',
                                            outline: 'none', padding: '2px 4px', fontSize: '12px',
                                            borderBottom: '1px dashed #cbd5e1', color: '#111827',
                                            minWidth: '80px'
                                        };
                                        return (
                                            <tr key={rowIdx} style={{background: rowBg, borderBottom: '1px solid #e5e7eb'}}>
                                                {/* # */}
                                                <td className="px-3 py-2" style={{color: '#9ca3af', fontSize: '11px', fontFamily: 'monospace'}}>{rowIdx + 1}</td>

                                                {/* Estado */}
                                                <td className="px-3 py-2">
                                                    {warns.length === 0 ? (
                                                        <span style={{background: '#DBEAFE', color: '#003893', fontSize: '11px', padding: '2px 8px', borderRadius: '999px', fontWeight: 700}}>✓ OK</span>
                                                    ) : (
                                                        <span title={warns.join(' | ')} style={{
                                                            background: isError ? '#fee2e2' : '#ffedd5',
                                                            color: isError ? '#dc2626' : '#c2410c',
                                                            fontSize: '10px', padding: '2px 8px', borderRadius: '999px', fontWeight: 700,
                                                            cursor: 'help', display: 'inline-block', maxWidth: '180px',
                                                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                                                        }}>
                                                            ⚠ {warns.join(' · ')}
                                                        </span>
                                                    )}
                                                </td>

                                                {/* Código expediente */}
                                                <td className="px-2 py-1.5">
                                                    <input
                                                        style={{...cellInput, fontFamily: 'monospace'}}
                                                        value={exp.expediente_code || ''}
                                                        onChange={e => updatePreviewRow(rowIdx, 'expediente_code', e.target.value)}
                                                        placeholder="—"
                                                        title="Editar código de expediente"
                                                    />
                                                </td>

                                                {/* Fecha */}
                                                <td className="px-2 py-1.5">
                                                    <input
                                                        type="date"
                                                        style={cellInput}
                                                        value={exp.opening_date || ''}
                                                        onChange={e => updatePreviewRow(rowIdx, 'opening_date', e.target.value)}
                                                        title="Editar fecha"
                                                    />
                                                </td>

                                                {/* Subserie TRD — con autocomplete y validación */}
                                                <td className="px-2 py-1.5">
                                                    <div style={{display: 'flex', alignItems: 'center', gap: '4px'}}>
                                                        <input
                                                            list="preview-subseries-list"
                                                            style={{
                                                                ...cellInput,
                                                                fontFamily: 'monospace', fontWeight: 700,
                                                                borderBottomColor: trdValid ? '#1D4ED8' : (exp.subserie ? '#dc2626' : '#cbd5e1'),
                                                                borderBottomStyle: 'solid',
                                                                color: trdValid ? '#003893' : (exp.subserie ? '#dc2626' : '#6b7280'),
                                                                minWidth: '130px'
                                                            }}
                                                            value={exp.subserie || ''}
                                                            onChange={e => updatePreviewRow(rowIdx, 'subserie', e.target.value)}
                                                            placeholder="Ingrese código TRD..."
                                                            title={trdValid ? 'Código TRD válido ✓' : (exp.subserie ? 'Código TRD no reconocido – verifíquelo' : 'Ingrese el código TRD')}
                                                        />
                                                        {exp.subserie && (
                                                            <span style={{fontSize: '14px', fontWeight: 900, color: trdValid ? '#1D4ED8' : '#dc2626', flexShrink: 0}}>
                                                                {trdValid ? '✓' : '✗'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {exp.subserie && trdValid && (
                                                        <div style={{fontSize: '9px', color: '#1D4ED8', marginTop: '1px', paddingLeft: '4px'}}>
                                                            {allSubseries.find(s => (s.subseries_code || s.concatenated_code) === exp.subserie.trim())?.subseries_name || ''}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Tipo almacenamiento */}
                                                <td className="px-2 py-1.5">
                                                    <select
                                                        style={{...cellInput, cursor: 'pointer', paddingRight: '4px'}}
                                                        value={exp.storage_type || ''}
                                                        onChange={e => updatePreviewRow(rowIdx, 'storage_type', e.target.value)}
                                                    >
                                                        <option value="">— Seleccionar —</option>
                                                        <option value="Fisico">Físico</option>
                                                        <option value="Digital">Digital</option>
                                                        <option value="Electronico">Electronico</option>
                                                        <option value="Hibrido">Híbrido</option>
                                                    </select>
                                                </td>

                                                {/* Título */}
                                                <td className="px-2 py-1.5">
                                                    <input
                                                        style={{...cellInput, fontWeight: 500}}
                                                        value={exp.title === 'Sin Título' ? '' : (exp.title || '')}
                                                        onChange={e => updatePreviewRow(rowIdx, 'title', e.target.value)}
                                                        placeholder="Sin título..."
                                                        title="Editar título"
                                                    />
                                                </td>

                                                {/* Responsable */}
                                                <td className="px-2 py-1.5">
                                                    <select
                                                        style={{...cellInput, cursor: 'pointer', paddingRight: '4px', minWidth: '150px'}}
                                                        value={exp.assigned_user_id || ''}
                                                        onChange={e => {
                                                            const val = e.target.value;
                                                            const foundUser = activeUsers.find(u => u.id === parseInt(val));
                                                            updatePreviewRow(rowIdx, 'assigned_user_id', foundUser ? foundUser.id : null);
                                                            updatePreviewRow(rowIdx, 'assigned_user_name', foundUser ? foundUser.full_name : '');
                                                        }}
                                                    >
                                                        <option value="">— Sin Responsable —</option>
                                                        {activeUsers.map(u => (
                                                            <option key={u.id} value={u.id}>{u.full_name} ({u.area || 'Sin área'})</option>
                                                        ))}
                                                    </select>
                                                </td>

                                                {/* Metadatos */}
                                                {Object.entries(previewLabels).map(([k], metaIdx) => {
                                                    const val = exp.metadata_values?.[`valor${metaIdx + 1}`] || '';
                                                    return (
                                                        <td key={k} className="px-2 py-1.5" style={{maxWidth: '130px'}}>
                                                            <input
                                                                style={cellInput}
                                                                value={val}
                                                                onChange={e => {
                                                                    const newMeta = { ...(exp.metadata_values || {}), [`valor${metaIdx + 1}`]: e.target.value };
                                                                    updatePreviewRow(rowIdx, 'metadata_values', newMeta);
                                                                }}
                                                                placeholder="—"
                                                                title={`Editar ${previewLabels[k] || k}`}
                                                            />
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {/* ── Footer ── */}
                        <div className="p-4 border-t flex justify-between items-center" style={{background: '#f8fafc'}}>
                            <div style={{fontSize: '13px', color: '#6b7280'}}>
                                {previewData.filter(e => !e.subserie).length > 0 && (
                                    <span style={{color: '#dc2626', fontWeight: 600}}>
                                        ⚠ {previewData.filter(e => !e.subserie).length} fila(s) sin código TRD — se cargarán pero no se podrán vincular a permisos.
                                    </span>
                                )}
                                {previewData.filter(e => !e.subserie).length === 0 && (
                                    <span style={{color: '#003893', fontWeight: 500}}>✓ Todos los registros tienen código TRD asignado.</span>
                                )}
                            </div>
                            <div className="flex gap-3">
                                <button
                                    onClick={() => { setShowPreviewModal(false); setPreviewData([]); setPreviewLabels({}); }}
                                    className="px-5 py-2.5 rounded-xl font-semibold text-gray-700 border border-gray-300 hover:bg-gray-100 transition-colors"
                                >
                                    ✕ Cancelar
                                </button>
                                <button
                                    onClick={handleConfirmPreview}
                                    className="px-6 py-2.5 rounded-xl font-bold text-white shadow-lg transition-all flex items-center gap-2"
                                    style={{background: 'linear-gradient(135deg, #1D4ED8, #003893)', boxShadow: '0 4px 15px rgba(29, 78, 216,0.4)'}}
                                >
                                    <Save size={16}/> Confirmar y Cargar {previewData.length} Registros →
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
                MODAL VISTA PREVIA — ACTUALIZACIÓN MASIVA DE METADATOS
            ══════════════════════════════════════════════════════════════ */}
            {showUpdateModal && updatePreviewData && (
                <div className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[96vw] max-h-[94vh] flex flex-col overflow-hidden border border-amber-300">

                        {/* ── Header Institucional Azul ── */}
                        <div style={{background: 'linear-gradient(120deg, #0C2146 0%, #003893 100%)'}} className="p-5 text-white">
                            <div className="flex justify-between items-start mb-3">
                                <div>
                                    <h2 className="text-xl font-bold flex items-center gap-2">
                                        <RefreshCw size={22} className="animate-spin-slow"/> Vista Previa — Actualización Masiva de Metadatos
                                    </h2>
                                    <p className="text-amber-100 text-xs sm:text-sm mt-1">
                                        Se cotejó el archivo Excel contra la base de datos. Revise las diferencias detectadas (Antes vs. Después) antes de confirmar.
                                    </p>
                                </div>
                                <button
                                    onClick={() => { setShowUpdateModal(false); setUpdatePreviewData(null); }}
                                    className="text-white/70 hover:text-white p-2 rounded-xl hover:bg-white/20 transition-all"
                                >
                                    <X size={22}/>
                                </button>
                            </div>

                            {/* Tarjetas de Métricas */}
                            <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-white/20">
                                <div className="flex flex-wrap gap-2.5">
                                    <div className="bg-white/15 backdrop-blur-sm rounded-xl px-4 py-2 text-center min-w-[80px]">
                                        <div className="text-xl font-black">{updatePreviewData.summary?.total || 0}</div>
                                        <div className="text-[10px] text-amber-100 uppercase tracking-wider font-semibold">Total Excel</div>
                                    </div>
                                    <div className="bg-blue-500/30 backdrop-blur-sm border border-blue-400/40 rounded-xl px-4 py-2 text-center min-w-[80px]">
                                        <div className="text-xl font-black text-blue-200">{updatePreviewData.summary?.withChanges || 0}</div>
                                        <div className="text-[10px] text-blue-100 uppercase tracking-wider font-bold">Con Cambios</div>
                                    </div>
                                    <div className="bg-blue-500/25 backdrop-blur-sm border border-blue-400/30 rounded-xl px-4 py-2 text-center min-w-[80px]">
                                        <div className="text-xl font-black text-blue-100">{updatePreviewData.summary?.unchanged || 0}</div>
                                        <div className="text-[10px] text-blue-200 uppercase tracking-wider font-semibold">Sin Cambios</div>
                                    </div>
                                    {updatePreviewData.summary?.notFound > 0 && (
                                        <div className="bg-red-500/30 backdrop-blur-sm border border-red-400/40 rounded-xl px-4 py-2 text-center min-w-[80px]">
                                            <div className="text-xl font-black text-red-200">{updatePreviewData.summary?.notFound || 0}</div>
                                            <div className="text-[10px] text-red-100 uppercase tracking-wider font-semibold">No Encontrados</div>
                                        </div>
                                    )}
                                    {updatePreviewData.summary?.ambiguous > 0 && (
                                        <div className="bg-amber-500/30 backdrop-blur-sm border border-amber-400/40 rounded-xl px-4 py-2 text-center min-w-[80px]">
                                            <div className="text-xl font-black text-amber-100">{updatePreviewData.summary?.ambiguous || 0}</div>
                                            <div className="text-[10px] text-amber-50 uppercase tracking-wider font-semibold">Ambiguos</div>
                                        </div>
                                    )}
                                </div>

                                {/* Opciones de Fusión */}
                                <div className="bg-white/10 backdrop-blur-md border border-white/20 px-3.5 py-2 rounded-xl flex items-center gap-2">
                                    <input 
                                        type="checkbox" 
                                        id="chk-ignore-empty" 
                                        checked={ignoreEmptyCells} 
                                        onChange={e => setIgnoreEmptyCells(e.target.checked)}
                                        className="accent-amber-500 cursor-pointer h-4 w-4"
                                    />
                                    <label htmlFor="chk-ignore-empty" className="text-xs text-amber-50 font-medium cursor-pointer select-none">
                                        Conservar datos en BD si la celda de Excel está vacía
                                    </label>
                                </div>
                            </div>
                        </div>

                        {/* ── Barra de Filtros y Selección ── */}
                        <div className="px-5 py-2.5 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-gray-500 uppercase tracking-wider mr-2">Filtrar:</span>
                                <button
                                    onClick={() => setUpdateFilter('changed')}
                                    className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                                        updateFilter === 'changed' 
                                            ? 'bg-blue-600 text-white shadow-sm' 
                                            : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
                                    }`}
                                >
                                    Solo Con Cambios ({updatePreviewData.summary?.withChanges || 0})
                                </button>
                                <button
                                    onClick={() => setUpdateFilter('all')}
                                    className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                                        updateFilter === 'all' 
                                            ? 'bg-amber-600 text-white shadow-sm' 
                                            : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
                                    }`}
                                >
                                    Todos ({updatePreviewData.summary?.total || 0})
                                </button>
                                <button
                                    onClick={() => setUpdateFilter('unchanged')}
                                    className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                                        updateFilter === 'unchanged' 
                                            ? 'bg-blue-600 text-white shadow-sm' 
                                            : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
                                    }`}
                                >
                                    Sin Cambios ({updatePreviewData.summary?.unchanged || 0})
                                </button>
                                {updatePreviewData.summary?.notFound > 0 && (
                                    <button
                                        onClick={() => setUpdateFilter('not_found')}
                                        className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                                            updateFilter === 'not_found' 
                                                ? 'bg-red-600 text-white shadow-sm' 
                                                : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
                                        }`}
                                    >
                                        No Encontrados ({updatePreviewData.summary?.notFound || 0})
                                    </button>
                                )}
                            </div>

                            {/* Controles de Selección Rápida */}
                            <div className="flex items-center gap-2">
                                <span className="text-gray-500 font-medium">
                                    <strong>{selectedUpdateIds.size}</strong> de {updatePreviewData.summary?.withChanges || 0} elegidos
                                </span>
                                <button
                                    type="button"
                                    onClick={selectAllChanges}
                                    className="text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                                >
                                    ✓ Seleccionar Todos
                                </button>
                                <button
                                    type="button"
                                    onClick={deselectAllChanges}
                                    className="text-[11px] font-bold text-gray-600 bg-white hover:bg-gray-100 border border-gray-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                                >
                                    ✕ Desmarcar Todos
                                </button>
                            </div>
                        </div>

                        {/* ── Tabla de Diferencias (Antes vs Después con Checkboxes) ── */}
                        <div className="overflow-auto flex-1 p-4 bg-gray-50/50">
                            <table className="w-full text-sm text-left bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden" style={{borderCollapse: 'separate', borderSpacing: 0}}>
                                <thead className="text-[10px] uppercase text-gray-500 tracking-wider bg-gray-100 sticky top-0 z-10">
                                    <tr className="border-b border-gray-200">
                                        <th className="px-3 py-3 font-bold text-center w-16">
                                            <div className="flex items-center justify-center gap-1">
                                                <input
                                                    type="checkbox"
                                                    title="Marcar / Desmarcar todos los que tienen cambios"
                                                    checked={
                                                        (updatePreviewData.summary?.withChanges || 0) > 0 &&
                                                        (updatePreviewData.previewRows || [])
                                                            .filter(r => r.status === 'changed' && r.id)
                                                            .every(r => selectedUpdateIds.has(r.id))
                                                    }
                                                    onChange={(e) => {
                                                        if (e.target.checked) selectAllChanges();
                                                        else deselectAllChanges();
                                                    }}
                                                    className="accent-[#003893] h-4 w-4 cursor-pointer"
                                                />
                                                <span className="text-[10px] text-gray-500">#</span>
                                            </div>
                                        </th>
                                        <th className="px-3 py-3 font-bold w-44">Coincidencia BD</th>
                                        <th className="px-3 py-3 font-bold w-60">Expediente / Título</th>
                                        <th className="px-3 py-3 font-bold w-36">Estado</th>
                                        <th className="px-4 py-3 font-bold">Detalle de Modificaciones (Valor Actual ➔ Valor Nuevo)</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {(updatePreviewData.previewRows || [])
                                        .filter(r => {
                                            if (updateFilter === 'changed') return r.status === 'changed';
                                            if (updateFilter === 'unchanged') return r.status === 'unchanged';
                                            if (updateFilter === 'not_found') return r.status === 'not_found' || r.status === 'ambiguous';
                                            return true;
                                        })
                                        .map((row) => (
                                            <tr 
                                                key={row.rowIndex} 
                                                className={`transition-colors ${
                                                    row.status === 'changed' && row.id && selectedUpdateIds.has(row.id)
                                                        ? 'bg-blue-50/40 hover:bg-blue-50/70' 
                                                        : 'hover:bg-gray-50'
                                                }`}
                                            >
                                                <td className="px-3 py-3 text-center text-xs font-mono text-gray-500">
                                                    <div className="flex items-center justify-center gap-1.5">
                                                        {row.status === 'changed' && row.id ? (
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedUpdateIds.has(row.id)}
                                                                onChange={() => toggleSelectRow(row.id)}
                                                                className="accent-[#003893] h-4 w-4 cursor-pointer"
                                                                title={`Seleccionar para actualizar #${row.id}`}
                                                            />
                                                        ) : (
                                                            <span className="w-4 inline-block text-gray-300 text-center font-bold">—</span>
                                                        )}
                                                        <span>{row.rowIndex}</span>
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3 text-xs">
                                                    <span className="font-semibold text-gray-800 font-mono block">
                                                        {row.matchType}
                                                    </span>
                                                    {row.id && (
                                                        <span className="text-[10px] text-gray-500">ID BD: #{row.id}</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-3 text-xs">
                                                    <div className="font-bold text-gray-900 line-clamp-1" title={row.title}>
                                                        {row.title || 'Sin Título'}
                                                    </div>
                                                    <div className="text-[11px] text-gray-500 font-mono">
                                                        {row.expediente_code || '(Sin código asignado)'}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3 text-xs whitespace-nowrap">
                                                    {row.status === 'changed' && (
                                                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                                            row.id && selectedUpdateIds.has(row.id)
                                                                ? 'bg-blue-100 text-blue-800 border border-blue-300 shadow-xs'
                                                                : 'bg-gray-100 text-gray-600 border border-gray-200'
                                                        }`}>
                                                            <CheckCircle2 size={13} /> {row.statusText}
                                                        </span>
                                                    )}
                                                    {row.status === 'unchanged' && (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-600 border border-gray-200">
                                                            <Check size={13} /> Idéntico
                                                        </span>
                                                    )}
                                                    {row.status === 'not_found' && (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-100 text-red-800 border border-red-200">
                                                            <AlertCircle size={13} /> No coincide
                                                        </span>
                                                    )}
                                                    {row.status === 'ambiguous' && (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                                            <AlertTriangle size={13} /> Múltiples
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-xs">
                                                    {row.status === 'changed' && (
                                                        <div className="flex flex-wrap gap-2">
                                                            {row.changes.map((ch, chIdx) => (
                                                                <div 
                                                                    key={chIdx} 
                                                                    className="inline-flex items-center gap-1.5 bg-white border border-gray-200 shadow-xs rounded-lg px-2.5 py-1 text-xs"
                                                                >
                                                                    <span className="font-bold text-gray-700">{ch.label}:</span>
                                                                    <span className="text-red-700 bg-red-50 border border-red-100 line-through px-1.5 py-0.5 rounded text-[11px] font-mono">
                                                                        {ch.oldVal || '(Vacío)'}
                                                                    </span>
                                                                    <ArrowRight size={12} className="text-gray-400 shrink-0" />
                                                                    <span className="text-blue-800 bg-blue-100 border border-blue-200 font-bold px-1.5 py-0.5 rounded text-[11px] font-mono">
                                                                        {ch.newVal}
                                                                    </span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {row.status === 'unchanged' && (
                                                        <span className="text-gray-400 italic text-[11px]">
                                                            Todos los campos y metadatos coinciden exactamente con los registros actuales.
                                                        </span>
                                                    )}
                                                    {(row.status === 'not_found' || row.status === 'ambiguous') && (
                                                        <span className="text-red-600 text-[11px] font-medium">
                                                            {row.statusText}
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                </tbody>
                            </table>
                        </div>

                        {/* ── Footer de Confirmación ── */}
                        <div className="p-4 border-t flex flex-col sm:flex-row justify-between items-center gap-3 bg-white">
                            <div className="text-xs text-gray-600">
                                <span className="font-bold text-gray-800">
                                    {selectedUpdateIds.size} de {updatePreviewData.summary?.withChanges || 0} expediente(s) seleccionados
                                </span> para ser actualizados en la base de datos.
                            </div>
                            <div className="flex gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => { setShowUpdateModal(false); setUpdatePreviewData(null); }}
                                    disabled={isApplyingUpdates}
                                    className="px-5 py-2.5 rounded-xl font-semibold text-gray-700 border border-gray-300 hover:bg-gray-100 transition-colors text-sm"
                                >
                                    ✕ Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleApplyMassiveUpdates}
                                    disabled={isApplyingUpdates || selectedUpdateIds.size === 0}
                                    className="px-6 py-2.5 rounded-xl font-bold text-white shadow-lg transition-all flex items-center gap-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                                    style={{
                                        background: 'linear-gradient(135deg, #1D4ED8, #003893)',
                                        boxShadow: '0 4px 15px rgba(29, 78, 216,0.35)'
                                    }}
                                >
                                    {isApplyingUpdates ? (
                                        <>
                                            <RefreshCw size={16} className="animate-spin" />
                                            <span>Guardando en BD...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Save size={16} />
                                            <span>Aplicar Cambios ({selectedUpdateIds.size} Seleccionado{selectedUpdateIds.size === 1 ? '' : 's'}) →</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

        </div>
    );
}

export default ExpedienteCreation;
