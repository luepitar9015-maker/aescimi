import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { Plus, Edit, Trash2, Key, X, ShieldAlert, Upload, Download, Power, Zap, Search, Users, RefreshCw } from 'lucide-react';
import QuickExpedientePermissionsModal from '../components/QuickExpedientePermissionsModal';

const EMPTY_FORM = {
    full_name: '',
    document_no: '',
    email: '',
    area: '',
    position: '',
    role: 'user',
    user_type: 'funcionario',
    organization_id: '',
    supervisor_id: '',
    is_supervisor: 0,
    contract_number: '',
    contract_start_date: '',
    contract_end_date: '',
    password: ''
};

const getEffectiveUserType = (u) => {
    if (u?.user_type) return u.user_type;
    if (u?.role === 'admin') return 'administrador';
    if (u?.role === 'instructor_fuid') return 'instructor_fuid';
    if (String(u?.contract_number || '').trim()) return 'contratista';
    return 'funcionario';
};

const mapUserTypeToRole = (t) => {
    if (t === 'administrador') return 'admin';
    if (t === 'instructor_fuid') return 'instructor_fuid';
    return 'user';
};

const USER_TYPE_META = {
    administrador: { label: 'Administrador', badgeClass: 'bg-purple-100 text-purple-800 border-purple-200' },
    funcionario: { label: 'Funcionario', badgeClass: 'bg-sky-100 text-sky-800 border-sky-200' },
    contratista: { label: 'Contratista', badgeClass: 'bg-blue-100 text-blue-800 border-blue-200' },
    instructor_fuid: { label: 'Instructor FUID', badgeClass: 'bg-amber-100 text-amber-800 border-amber-200' }
};

const formatDateShort = (val) => {
    if (!val) return '';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString('es-CO', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
};

const formatReasonLabel = (reason) => {
    if (!reason) return 'Suspensión';
    if (reason === 'TERMINACION_CONTRATO') return 'Terminación de contrato';
    if (reason === 'SUSPENSION_MANUAL') return 'Suspensión manual';
    return reason;
};

export default function UsersManagement() {

    const [users, setUsers] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [quickCategory, setQuickCategory] = useState('all'); // 'all' | 'administrador' | 'funcionario' | 'contratista' | 'instructor_fuid' | 'supervisors' | 'expiring' | 'suspended'
    const [supervisorFilter, setSupervisorFilter] = useState('all');
    const [showModal, setShowModal] = useState(false);
    const [showTrdModal, setShowTrdModal] = useState(false);
    const [showQuickPermsModal, setShowQuickPermsModal] = useState(false);
    const [quickPermsUser, setQuickPermsUser] = useState(null);
    const [showMassUploadModal, setShowMassUploadModal] = useState(false);
    const [uploadFile, setUploadFile] = useState(null);
    const [uploading, setUploading] = useState(false);
    const [editingUser, setEditingUser] = useState(null);
    const [selectedUserTrd, setSelectedUserTrd] = useState(null);
    const [userTrdPerms, setUserTrdPerms] = useState([]);
    const [allTrdItems, setAllTrdItems] = useState([]);
    const [trdSearchTerm, setTrdSearchTerm] = useState('');
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [dependencies, setDependencies] = useState([]);
    const [error, setError] = useState('');
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [togglingUserId, setTogglingUserId] = useState(null);
    const [bulkUpdating, setBulkUpdating] = useState(false);

    const fetchDependencies = async () => {
        try {
            const res = await axios.get('/api/organization');
            setDependencies(res.data.data);
        } catch (err) {
            console.error("Error fetching dependencies:", err);
        }
    };

    const fetchUsers = async () => {
        try {
            const res = await axios.get('/api/users', { params: { _t: Date.now() } });
            setUsers(res.data.data || []);
            setError('');
        } catch (err) {
            console.error("Error fetching users:", err);
            setError('Error al cargar usuarios');
        }
    };

    useEffect(() => {
        fetchUsers();
        fetchDependencies();
    }, []);

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (formData.user_type === 'contratista') {
            if (!formData.contract_start_date || !formData.contract_end_date) {
                setError('Para contratistas, la fecha de inicio y fecha final del contrato son obligatorias.');
                return;
            }
            if (formData.contract_end_date < formData.contract_start_date) {
                setError('La fecha final del contrato no puede ser anterior a la fecha de inicio.');
                return;
            }
        }
        const payload = {
            ...formData,
            role: mapUserTypeToRole(formData.user_type)
        };
        try {
            let res;
            if (editingUser) {
                res = await axios.put(`/api/users/${editingUser.id}`, payload);
            } else {
                res = await axios.post('/api/users', payload);
            }
            if (res?.data?.message && typeof window.showToast === 'function') {
                window.showToast(res.data.message, res.data.auto_suspended ? 'warning' : 'success');
            }
            fetchUsers();
            setShowModal(false);
            setEditingUser(null);
            setFormData(EMPTY_FORM);
            setError('');
        } catch (err) {
            console.error("Error saving user:", err);
            setError(err.response?.data?.error || 'Error al guardar usuario');
        }
    };

    const handleEdit = (user) => {
        const effType = getEffectiveUserType(user);
        setEditingUser(user);
        setFormData({
            full_name: user.full_name,
            document_no: user.document_no,
            email: user.email || '',
            area: user.area || '',
            position: user.position || '',
            role: mapUserTypeToRole(effType),
            user_type: effType,
            organization_id: user.organization_id || '',
            supervisor_id: user.supervisor_id || '',
            is_supervisor: Number(user.is_supervisor) === 1 ? 1 : 0,
            contract_number: user.contract_number || '',
            contract_start_date: user.contract_start_date || '',
            contract_end_date: user.contract_end_date || '',
            password: ''
        });
        setShowModal(true);
    };

    const handleDelete = async (id) => {
        if (window.confirm('¿Está seguro de eliminar este usuario?')) {
            try {
                await axios.delete(`/api/users/${id}`);
                fetchUsers();
            } catch (err) {
                console.error("Error deleting user:", err);
                setError('Error al eliminar usuario');
            }
        }
    };

    const handleToggleStatus = async (user) => {
        if (togglingUserId !== null) return;
        const targetActive = Number(user.is_active) === 1 ? 0 : 1;
        const actionLabel = targetActive === 0 ? 'suspender' : 'activar';
        const confirmed = window.appConfirm
            ? await window.appConfirm({
                title: targetActive === 0 ? 'Suspender cuenta' : 'Activar cuenta',
                message: `¿Está seguro de ${actionLabel} la cuenta de ${user.full_name}?${targetActive === 0 ? '\nSu sesión activa será cerrada de inmediato.' : ''}`,
                confirmText: targetActive === 0 ? 'Sí, suspender' : 'Sí, activar',
                danger: targetActive === 0
            })
            : window.confirm(`¿Está seguro de ${actionLabel} a ${user.full_name}?`);
        if (!confirmed) return;

        setTogglingUserId(user.id);
        try {
            const res = await axios.put(`/api/users/${user.id}/status`, { is_active: targetActive });
            const savedActive = Number(res.data?.is_active ?? targetActive);
            setUsers(prev => prev.map(u => (u.id === user.id ? { ...u, is_active: savedActive } : u)));
            setError('');
            if (typeof window.showToast === 'function') {
                window.showToast(
                    res.data?.message || `${user.full_name} → ${savedActive === 1 ? 'Activo' : 'Suspendido'}`,
                    savedActive === 1 ? 'success' : 'warning'
                );
            }
            await fetchUsers();
        } catch (err) {
            console.error("Error changing status:", err);
            const msg = err.response?.data?.error || 'Error al cambiar estado del usuario';
            setError(msg);
            if (typeof window.showToast === 'function') window.showToast(msg, 'error');
        } finally {
            setTogglingUserId(null);
        }
    };

    const handleBulkStatus = async (targetActive) => {
        if (bulkUpdating || selectedUserIds.length === 0) return;
        const actionWord = targetActive === 0 ? 'suspender' : 'activar';
        const confirmed = window.appConfirm
            ? await window.appConfirm({
                title: targetActive === 0 ? `Suspender ${selectedUserIds.length} cuenta(s)` : `Activar ${selectedUserIds.length} cuenta(s)`,
                message: `¿Está seguro de ${actionWord} las ${selectedUserIds.length} cuentas seleccionadas?${targetActive === 0 ? '\nTodas sus sesiones activas se cerrarán de inmediato.' : ''}`,
                confirmText: targetActive === 0 ? 'Sí, suspender todas' : 'Sí, activar todas',
                danger: targetActive === 0
            })
            : window.confirm(`¿${actionWord} ${selectedUserIds.length} cuentas?`);
        if (!confirmed) return;

        setBulkUpdating(true);
        try {
            const res = await axios.post('/api/users/bulk-status', {
                user_ids: selectedUserIds,
                is_active: targetActive
            });
            const updatedSet = new Set(res.data?.updated_ids || selectedUserIds);
            setUsers(prev => prev.map(u => (updatedSet.has(u.id) ? { ...u, is_active: targetActive } : u)));
            setSelectedUserIds([]);
            setError('');
            if (typeof window.showToast === 'function') {
                window.showToast(res.data?.message || 'Actualización masiva completada', targetActive === 1 ? 'success' : 'warning');
            }
            await fetchUsers();
        } catch (err) {
            const msg = err.response?.data?.error || 'Error en la actualización masiva';
            setError(msg);
            if (typeof window.showToast === 'function') window.showToast(msg, 'error');
        } finally {
            setBulkUpdating(false);
        }
    };

    const toggleSelectUser = (userId) => {
        setSelectedUserIds(prev => (
            prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
        ));
    };

    const handlePasswordReset = async (id) => {
        const newPassword = prompt("Ingrese la nueva contraseña:");
        if (newPassword) {
            try {
                await axios.put(`/api/users/${id}/password`, { password: newPassword });
                alert("Contraseña actualizada correctamente");
            } catch (err) {
                console.error("Error resetting password:", err);
                alert("Error al restablecer contraseña");
            }
        }
    }

    const downloadTemplate = async () => {
        try {
            const res = await axios.get('/api/users/template', { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'plantilla_usuarios.xlsx');
            document.body.appendChild(link);
            link.click();
            link.remove();
        } catch (err) {
            console.error("Error descargando la plantilla:", err);
            alert("No se pudo descargar la plantilla.");
        }
    };

    const handleFileChange = (e) => {
        if (e.target.files && e.target.files[0]) {
            setUploadFile(e.target.files[0]);
        }
    };

    const handleMassUpload = async (e) => {
        e.preventDefault();
        if (!uploadFile) {
            alert("Por favor seleccione un archivo Excel/CSV.");
            return;
        }

        const formData = new FormData();
        formData.append('file', uploadFile);

        setUploading(true);
        try {
            const res = await axios.post('/api/users/bulk', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            const data = res.data;
            if (data.errors && data.errors.length > 0) {
                let errorMsg = `Se procesaron ${data.success} usuarios exitosamente. Fallaron ${data.failed}:\n\n`;
                data.errors.slice(0, 5).forEach(e => errorMsg += `- ${e}\n`);
                if (data.errors.length > 5) errorMsg += `... y ${data.errors.length - 5} más.`;
                alert(errorMsg);
            } else {
                alert(`Carga masiva completada: ${data.success} usuarios creados exitosamente.`);
            }

            fetchUsers();
            setShowMassUploadModal(false);
            setUploadFile(null);
        } catch (err) {
            console.error("Error en carga masiva:", err);
            alert(err.response?.data?.error || "Error al procesar el archivo de carga masiva.");
        } finally {
            setUploading(false);
        }
    };

    const openTrdPermissions = async (user) => {
        setSelectedUserTrd(user);
        setTrdSearchTerm('');
        setShowTrdModal(true);
        fetchUserTrdPerms(user.id);
        fetchAllTrdItems();
    };

    const fetchUserTrdPerms = async (userId) => {
        try {
            const res = await axios.get(`/api/trd-permissions/user/${userId}`);
            setUserTrdPerms(res.data.data);
        } catch (err) { console.error(err); }
    };

    const fetchAllTrdItems = async () => {
        try {
            const res = await axios.get('/api/trd/subseries/all');
            setAllTrdItems(res.data.data);
        } catch (err) { console.error(err); }
    };

    const addTrdPermission = async (trd, allowedStages = null) => {
        const isSub = trd.type === 'subseries';
        try {
            await axios.post('/api/trd-permissions', {
                user_id: selectedUserTrd.id,
                series_id: isSub ? null : trd.id,
                subseries_id: isSub ? trd.id : null,
                can_view: 1,
                can_upload: 1,
                allowed_stages: allowedStages
            });
            fetchUserTrdPerms(selectedUserTrd.id);
        } catch { alert("Error asignando permiso"); }
    };

    const updatePermissionStages = async (perm, nextStages) => {
        try {
            await axios.put(`/api/trd-permissions/${perm.id}`, {
                allowed_stages: nextStages && nextStages.length > 0 ? nextStages : null
            });
            fetchUserTrdPerms(selectedUserTrd.id);
        } catch {
            alert("Error actualizando etapas del permiso");
        }
    };

    const toggleStageForPerm = (perm, stageName, availableStages) => {
        const current = Array.isArray(perm.allowed_stages) ? perm.allowed_stages : [];
        let next;
        if (current.length === 0) {
            // Estaba en "Todas", pasa a solo la etapa seleccionada
            next = [stageName];
        } else if (current.includes(stageName)) {
            next = current.filter(s => s !== stageName);
        } else {
            next = [...current, stageName];
        }
        // Si seleccionó todas las disponibles o quedó vacío, dejamos null ("Todas las etapas")
        if (availableStages && next.length === availableStages.length) {
            next = null;
        }
        updatePermissionStages(perm, next);
    };

    const deleteTrdPermission = async (id) => {
        try {
            await axios.delete(`/api/trd-permissions/${id}`);
            fetchUserTrdPerms(selectedUserTrd.id);
        } catch { alert("Error eliminando permiso"); }
    };

    const supervisorsList = useMemo(() => {
        return users
            .filter(u => Number(u.is_supervisor) === 1)
            .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''), 'es'));
    }, [users]);

    const counts = useMemo(() => ({
        all: users.length,
        administrador: users.filter(u => getEffectiveUserType(u) === 'administrador').length,
        funcionario: users.filter(u => getEffectiveUserType(u) === 'funcionario').length,
        contratista: users.filter(u => getEffectiveUserType(u) === 'contratista').length,
        instructor_fuid: users.filter(u => getEffectiveUserType(u) === 'instructor_fuid').length,
        supervisors: users.filter(u => Number(u.is_supervisor) === 1).length,
        expiring: users.filter(u => u.contract_status === 'POR_VENCER').length,
        suspended: users.filter(u => Number(u.is_active) !== 1).length,
    }), [users]);

    const filteredUsers = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return users.filter(u => {
            const effType = getEffectiveUserType(u);
            if (quickCategory === 'administrador' && effType !== 'administrador') return false;
            if (quickCategory === 'funcionario' && effType !== 'funcionario') return false;
            if (quickCategory === 'contratista' && effType !== 'contratista') return false;
            if (quickCategory === 'instructor_fuid' && effType !== 'instructor_fuid') return false;
            if (quickCategory === 'supervisors' && Number(u.is_supervisor) !== 1) return false;
            if (quickCategory === 'expiring' && u.contract_status !== 'POR_VENCER') return false;
            if (quickCategory === 'suspended' && Number(u.is_active) === 1) return false;

            if (supervisorFilter === 'none' && u.supervisor_id) return false;
            if (supervisorFilter !== 'all' && supervisorFilter !== 'none' && String(u.supervisor_id) !== String(supervisorFilter)) return false;

            if (q) {
                const depObj = dependencies.find(d => d.id === u.organization_id);
                const hay = [
                    u.full_name,
                    u.document_no,
                    u.email,
                    u.position,
                    u.area,
                    u.contract_number,
                    u.supervisor_name,
                    depObj?.section_name,
                    depObj?.subsection_name
                ].filter(Boolean).join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [users, searchTerm, quickCategory, supervisorFilter, dependencies]);

    const formatDependencyShort = (user) => {
        const dep = dependencies.find(d => d.id === user.organization_id);
        if (dep) {
            if (dep.subsection_name) {
                return `${dep.subsection_code ? dep.subsection_code + ' · ' : ''}${dep.subsection_name}`;
            }
            return dep.section_name || user.area || '—';
        }
        return user.area || '—';
    };

    return (
        <div className="w-full min-w-0">
            {/* Cabecera Institucional */}
            <div className="module-hero">
                <div className="module-hero-inner">
                    <div className="min-w-0">
                        <h1 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2.5 m-0">
                            <Users size={22} className="text-[#93C5FD]" />
                            Gestión de Usuarios
                        </h1>
                        <p className="text-xs sm:text-[13px] text-slate-200 mt-1 mb-0">
                            Administre cuentas, supervisores, contratos, contraseñas y permisos documentales.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={fetchUsers}
                            className="bg-white/12 hover:bg-white/22 border border-white/25 text-white px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                            title="Refrescar listado"
                        >
                            <RefreshCw size={14} /> Actualizar
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setQuickPermsUser(null);
                                setShowQuickPermsModal(true);
                            }}
                            className="bg-white text-[#0C2146] hover:bg-[#EFF6FF] px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                            <Zap size={14} className="text-[#003893]" /> Asignar Expedientes (Ágil)
                        </button>
                        <button
                            onClick={() => setShowMassUploadModal(true)}
                            className="bg-white/15 hover:bg-white/25 border border-white/25 text-white px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                            <Upload size={14} /> Carga Masiva
                        </button>
                        <button
                            onClick={() => {
                                setEditingUser(null);
                                setFormData(EMPTY_FORM);
                                setShowModal(true);
                            }}
                            className="bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                            <Plus size={16} /> Nuevo Usuario
                        </button>
                    </div>
                </div>
                <div className="tricolor-bar" />
            </div>

                {error && <div className="bg-red-100 text-red-700 px-3 py-2 rounded-lg text-xs font-semibold mb-3">{error}</div>}

                {/* Barra de Resumen KPI + Buscador y Filtros */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-3 mb-4 space-y-3">
                    {/* Píldoras de filtro rápido */}
                    <div className="flex flex-wrap items-center gap-1.5">
                        {[
                            { id: 'all', label: `👥 Todos (${counts.all})`, activeClass: 'bg-slate-800 text-white border-slate-800' },
                            { id: 'administrador', label: `🛡️ Administradores (${counts.administrador})`, activeClass: 'bg-purple-600 text-white border-purple-600' },
                            { id: 'funcionario', label: `🏛️ Funcionarios (${counts.funcionario})`, activeClass: 'bg-sky-700 text-white border-sky-700' },
                            { id: 'contratista', label: `📋 Contratistas (${counts.contratista})`, activeClass: 'bg-[#003893] text-white border-[#003893]' },
                            { id: 'instructor_fuid', label: `📄 Instructores FUID (${counts.instructor_fuid})`, activeClass: 'bg-amber-600 text-white border-amber-600' },
                            { id: 'supervisors', label: `👔 Supervisores (${counts.supervisors})`, activeClass: 'bg-indigo-600 text-white border-indigo-600' },
                            { id: 'expiring', label: `⏳ Por vencer ≤15d (${counts.expiring})`, activeClass: 'bg-orange-600 text-white border-orange-600' },
                            { id: 'suspended', label: `🚫 Terminados / Suspendidos (${counts.suspended})`, activeClass: 'bg-red-600 text-white border-red-600' },
                        ].map(pill => {
                            const active = quickCategory === pill.id;
                            return (
                                <button
                                    key={pill.id}
                                    type="button"
                                    onClick={() => setQuickCategory(active && pill.id !== 'all' ? 'all' : pill.id)}
                                    className={`px-3 py-1 rounded-full text-xs font-bold border transition-all cursor-pointer ${active
                                        ? pill.activeClass
                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                        }`}
                                >
                                    {pill.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Buscador instantáneo + Selector por Supervisor */}
                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative flex-1 min-w-[220px]">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Buscar por nombre, cédula, correo, cargo o número de contrato..."
                                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#003893] focus:ring-1 focus:ring-[#003893]"
                            />
                            {searchTerm && (
                                <button
                                    type="button"
                                    onClick={() => setSearchTerm('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                                    title="Limpiar búsqueda"
                                >
                                    <X size={15} />
                                </button>
                            )}
                        </div>

                        <select
                            value={supervisorFilter}
                            onChange={(e) => setSupervisorFilter(e.target.value)}
                            className="px-3 py-2 text-xs sm:text-sm font-semibold border border-slate-300 rounded-lg bg-slate-50 text-slate-700 focus:outline-none focus:border-[#003893] max-w-full sm:max-w-[300px]"
                        >
                            <option value="all">👔 Filtrar por Supervisor (Todos)</option>
                            <option value="none">— Sin Supervisor asignado —</option>
                            {supervisorsList.map(sup => (
                                <option key={sup.id} value={sup.id}>
                                    👔 {sup.full_name}
                                </option>
                            ))}
                        </select>

                        {(searchTerm || quickCategory !== 'all' || supervisorFilter !== 'all') && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchTerm('');
                                    setQuickCategory('all');
                                    setSupervisorFilter('all');
                                }}
                                className="px-3 py-2 text-xs font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg flex items-center gap-1 cursor-pointer"
                            >
                                <X size={14} /> Limpiar
                            </button>
                        )}

                        <span className="text-xs font-bold text-slate-500 ml-auto">
                            Mostrando <strong className="text-slate-800">{filteredUsers.length}</strong> de {users.length}
                        </span>
                    </div>
                </div>

                {/* Barra de Acciones Masivas (cuando hay usuarios seleccionados) */}
                {selectedUserIds.length > 0 && (
                    <div className="mb-3 bg-[#EFF6FF] border border-[#93C5FD] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                        <span className="text-xs font-bold text-[#0C2146]">
                            {selectedUserIds.length} cuenta(s) seleccionada(s)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                disabled={bulkUpdating}
                                onClick={() => handleBulkStatus(0)}
                                className="px-3 py-1.5 rounded-lg bg-[#CE1126] hover:bg-[#A50D1E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                                <Power size={13} /> Suspender seleccionadas ({selectedUserIds.length})
                            </button>
                            <button
                                type="button"
                                disabled={bulkUpdating}
                                onClick={() => handleBulkStatus(1)}
                                className="px-3 py-1.5 rounded-lg bg-[#003893] hover:bg-[#0C2146] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                                <Power size={13} /> Activar seleccionadas ({selectedUserIds.length})
                            </button>
                            <button
                                type="button"
                                disabled={bulkUpdating}
                                onClick={() => setSelectedUserIds([])}
                                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-xs font-semibold cursor-pointer"
                            >
                                Limpiar
                            </button>
                        </div>
                    </div>
                )}

                {/* Tabla Completa, Compacta y Sin Recortes */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
                    <table className="w-full table-auto border-collapse">
                        <thead className="bg-slate-50 border-b border-slate-200">
                            <tr>
                                <th className="px-3 py-2.5 text-center w-[40px]">
                                    <input
                                        type="checkbox"
                                        className="accent-[#003893] cursor-pointer"
                                        title="Seleccionar todos los filtrados"
                                        checked={filteredUsers.length > 0 && filteredUsers.every(u => selectedUserIds.includes(u.id))}
                                        onChange={(e) => {
                                            if (e.target.checked) {
                                                setSelectedUserIds(filteredUsers.map(u => u.id));
                                            } else {
                                                setSelectedUserIds([]);
                                            }
                                        }}
                                    />
                                </th>
                                <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider w-[135px]">Documento / Contrato</th>
                                <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider min-w-[190px]">Nombre y Correo</th>
                                <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider min-w-[165px]">Dependencia / Cargo</th>
                                <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider min-w-[160px]">Supervisor</th>
                                <th className="px-3 py-2.5 text-center text-[11px] font-bold text-slate-600 uppercase tracking-wider w-[155px]">Tipo / Estado</th>
                                <th className="px-3 py-2.5 text-right text-[11px] font-bold text-slate-600 uppercase tracking-wider sticky right-0 bg-slate-50 shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)] w-[215px]">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="bg-white divide-y divide-slate-100">
                            {filteredUsers.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400 font-medium">
                                        No se encontraron usuarios con los criterios actuales.
                                    </td>
                                </tr>
                            ) : filteredUsers.map((user) => (
                                <tr key={user.id} className={`group transition-colors ${selectedUserIds.includes(user.id) ? 'bg-[#EFF6FF]/70' : 'hover:bg-slate-50/90'}`}>
                                    <td className="px-3 py-2.5 text-center align-middle">
                                        <input
                                            type="checkbox"
                                            className="accent-[#003893] cursor-pointer"
                                            checked={selectedUserIds.includes(user.id)}
                                            onChange={() => toggleSelectUser(user.id)}
                                        />
                                    </td>
                                    <td className="px-3 py-2.5 align-middle">
                                        <div className="font-mono text-xs font-bold text-slate-800">{user.document_no}</div>
                                        {user.contract_number && (
                                            <div className="text-[10px] font-semibold text-slate-500 bg-slate-100 inline-block px-1.5 py-0.5 rounded mt-0.5 max-w-[140px] truncate" title={user.contract_number}>
                                                {user.contract_number}
                                            </div>
                                        )}
                                        {getEffectiveUserType(user) === 'contratista' && (
                                            <div className="mt-1 space-y-0.5">
                                                {(user.contract_start_date || user.contract_end_date) ? (
                                                    <div className="text-[10px] font-mono text-slate-600 leading-tight">
                                                        {user.contract_start_date || '—'} → {user.contract_end_date || '—'}
                                                    </div>
                                                ) : (
                                                    <div className="text-[10px] text-amber-700 font-semibold">Sin fechas de contrato</div>
                                                )}
                                                {user.contract_status === 'TERMINADO' && (
                                                    <span className="inline-block text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-red-100 text-red-800 border border-red-200">
                                                        Contrato terminado
                                                    </span>
                                                )}
                                                {user.contract_status === 'POR_VENCER' && (
                                                    <span className="inline-block text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-200">
                                                        Vence en {user.days_remaining} día(s)
                                                    </span>
                                                )}
                                                {user.contract_status === 'VIGENTE' && (
                                                    <span className="inline-block text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                        Vigente ({user.days_remaining}d)
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </td>
                                <td className="px-3 py-2.5 align-middle max-w-[250px]">
                                    <div className="font-bold text-xs sm:text-[13px] text-slate-900 leading-snug flex flex-wrap items-center gap-1.5">
                                        <span className="break-words">{user.full_name}</span>
                                        {Number(user.is_supervisor) === 1 && (
                                            <span className="px-1.5 py-0.5 text-[9.5px] font-extrabold rounded-full bg-blue-100 text-blue-800 border border-blue-200 shrink-0">
                                                SUPERVISOR
                                            </span>
                                        )}
                                    </div>
                                    {user.email ? (
                                        <div className="text-[11px] text-slate-500 truncate mt-0.5" title={user.email}>{user.email}</div>
                                    ) : (
                                        <div className="text-[10.5px] text-slate-300 italic">Sin correo</div>
                                    )}
                                </td>
                                    <td className="px-3 py-2.5 align-middle max-w-[220px]">
                                        <div className="text-[11.5px] font-semibold text-slate-800 leading-tight line-clamp-2" title={formatDependencyShort(user)}>
                                            {formatDependencyShort(user)}
                                        </div>
                                        {user.position && (
                                            <div className="text-[11px] text-slate-500 leading-tight mt-0.5 truncate" title={user.position}>
                                                {user.position}
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-3 py-2.5 align-middle max-w-[205px]">
                                        {user.supervisor_name ? (
                                            <div>
                                                <div className="text-[11.5px] font-bold text-blue-800 leading-tight line-clamp-2">{user.supervisor_name}</div>
                                                <div className="text-[10px] text-slate-500 truncate">{user.supervisor_position || 'Supervisor de Contrato'}</div>
                                            </div>
                                        ) : (
                                            <span className="text-xs text-slate-300">—</span>
                                        )}
                                    </td>
                                    <td className="px-3 py-2.5 align-middle text-center">
                                        {(() => {
                                            const effType = getEffectiveUserType(user);
                                            const meta = USER_TYPE_META[effType] || USER_TYPE_META.funcionario;
                                            const isAct = Number(user.is_active) === 1;
                                            return (
                                                <div className="flex flex-col items-center gap-1">
                                                    <span className={`px-2 py-0.5 inline-flex text-[10px] font-extrabold rounded-full border whitespace-nowrap ${meta.badgeClass}`}>
                                                        {meta.label}
                                                    </span>
                                                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${isAct
                                                        ? 'bg-[#DBEAFE] text-[#0C2146] border-[#93C5FD]'
                                                        : 'bg-[#FEE2E2] text-[#B91C1C] border-[#FCA5A5]'
                                                        }`}>
                                                        <span className={`w-1.5 h-1.5 rounded-full ${isAct ? 'bg-[#003893]' : 'bg-[#CE1126]'}`} />
                                                        {isAct ? 'Activo' : (user.suspended_reason === 'TERMINACION_CONTRATO' ? 'Terminado' : 'Suspendido')}
                                                    </span>
                                                    {!isAct && (user.suspended_at || user.suspended_reason) && (
                                                        <div className="text-[9.5px] leading-tight text-red-700 max-w-[155px]" title={`${formatReasonLabel(user.suspended_reason)}${user.suspended_by_name ? ` · por ${user.suspended_by_name}` : ''}`}>
                                                            <div className="font-semibold">{formatReasonLabel(user.suspended_reason)}</div>
                                                            {user.suspended_at && <div className="text-slate-500 font-mono">{formatDateShort(user.suspended_at)}</div>}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    <td className="px-2.5 py-2.5 align-middle whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">
                                        <div className="flex items-center justify-end gap-1">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setQuickPermsUser(user);
                                                    setShowQuickPermsModal(true);
                                                }}
                                                className="bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 px-2 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                                title="Asignar expedientes creados, fichas o series TRD de forma rápida"
                                            >
                                                <Zap size={13} /> Exp.
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => openTrdPermissions(user)}
                                                className="p-1.5 rounded-md text-pink-600 hover:bg-pink-50 hover:text-pink-800 cursor-pointer"
                                                title="Permisos TRD Granulares por Etapas"
                                            >
                                                <ShieldAlert size={16} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleEdit(user)}
                                                className="p-1.5 rounded-md text-indigo-600 hover:bg-indigo-50 hover:text-indigo-900 cursor-pointer"
                                                title="Editar usuario"
                                            >
                                                <Edit size={16} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handlePasswordReset(user.id)}
                                                className="p-1.5 rounded-md text-amber-600 hover:bg-amber-50 hover:text-amber-800 cursor-pointer"
                                                title="Restablecer / Cambiar Contraseña"
                                            >
                                                <Key size={16} />
                                            </button>
                                            <button
                                                type="button"
                                                disabled={togglingUserId === user.id}
                                                onClick={() => handleToggleStatus(user)}
                                                className={`px-2 py-1 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer border disabled:opacity-50 ${Number(user.is_active) === 1
                                                    ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FCA5A5] hover:bg-[#FEE2E2]'
                                                    : 'bg-[#EFF6FF] text-[#003893] border-[#93C5FD] hover:bg-[#DBEAFE]'
                                                    }`}
                                                title={Number(user.is_active) === 1 ? 'Suspender cuenta inmediatamente' : 'Reactivar cuenta'}
                                            >
                                                <Power size={13} />
                                                {togglingUserId === user.id ? '...' : (Number(user.is_active) === 1 ? 'Suspender' : 'Activar')}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(user.id)}
                                                className="p-1.5 rounded-md text-red-600 hover:bg-red-50 hover:text-red-900 cursor-pointer"
                                                title="Eliminar usuario"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {showModal && (
                    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
                        <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
                            <div className="flex justify-between items-center px-6 py-4 border-b sticky top-0 bg-white z-10">
                                <h2 className="text-lg font-bold text-slate-900">
                                    {editingUser ? 'Editar Usuario' : 'Nuevo Usuario'}
                                </h2>
                                <button onClick={() => setShowModal(false)} className="text-gray-500 hover:text-gray-700 cursor-pointer">
                                    <X size={22} />
                                </button>
                            </div>

                            <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Nombre Completo</label>
                                    <input
                                        type="text"
                                        name="full_name"
                                        value={formData.full_name}
                                        onChange={handleInputChange}
                                        required
                                        className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Documento (Usuario)</label>
                                    <input
                                        type="text"
                                        name="document_no"
                                        value={formData.document_no}
                                        onChange={handleInputChange}
                                        required
                                        className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2"
                                    />
                                </div>

                                {!editingUser && (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700">Contraseña</label>
                                        <input
                                            type="password"
                                            name="password"
                                            value={formData.password}
                                            onChange={handleInputChange}
                                            placeholder="Dejar en blanco para usar Documento"
                                            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2"
                                        />
                                    </div>
                                )}

                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700">Cargo / Posición</label>
                                        <input
                                            type="text"
                                            name="position"
                                            value={formData.position}
                                            onChange={handleInputChange}
                                            required
                                            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700">Dependencia (SENA)</label>
                                        <select
                                            name="organization_id"
                                            value={formData.organization_id}
                                            onChange={(e) => {
                                                const depId = e.target.value;
                                                const dep = dependencies.find(d => String(d.id) === String(depId));
                                                setFormData(prev => ({
                                                    ...prev,
                                                    organization_id: depId,
                                                    area: dep ? dep.section_name : ''
                                                }));
                                            }}
                                            required
                                            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2"
                                        >
                                            <option value="">Seleccione Dependencia</option>
                                            {dependencies.map(dep => (
                                                <option key={dep.id} value={dep.id}>
                                                    {dep.section_name} {dep.subsection_name ? `- ${dep.subsection_name}` : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700">Correo Electrónico</label>
                                        <input
                                            type="email"
                                            name="email"
                                            value={formData.email}
                                            onChange={handleInputChange}
                                            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700">Tipo de Usuario</label>
                                        <select
                                            name="user_type"
                                            value={formData.user_type}
                                            onChange={(e) => {
                                                const nextType = e.target.value;
                                                setFormData(prev => ({
                                                    ...prev,
                                                    user_type: nextType,
                                                    role: mapUserTypeToRole(nextType),
                                                    ...(nextType !== 'contratista' ? { contract_start_date: '', contract_end_date: '' } : {})
                                                }));
                                            }}
                                            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm font-semibold"
                                        >
                                            <option value="funcionario">Funcionario (Sin fecha de vencimiento)</option>
                                            <option value="contratista">Contratista (Con fechas de contrato)</option>
                                            <option value="administrador">Administrador</option>
                                            <option value="instructor_fuid">Instructor FUID (Solo Descarga FUID)</option>
                                        </select>
                                    </div>
                                </div>

                                {formData.user_type === 'contratista' && (
                                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-2.5">
                                        <div className="text-xs font-extrabold text-[#003893] uppercase tracking-wide">
                                            Vigencia del Contrato (Suspensión Automática al Vencer)
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-700">No. de Contrato</label>
                                            <input
                                                type="text"
                                                name="contract_number"
                                                value={formData.contract_number || ''}
                                                onChange={handleInputChange}
                                                placeholder="Ej: CO1.PCCNTR.9200490"
                                                className="mt-1 block w-full rounded-md border-gray-300 bg-white border p-2 text-sm"
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-700">Fecha Inicio *</label>
                                                <input
                                                    type="date"
                                                    name="contract_start_date"
                                                    value={formData.contract_start_date || ''}
                                                    onChange={handleInputChange}
                                                    required
                                                    className="mt-1 block w-full rounded-md border-gray-300 bg-white border p-2 text-sm"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-700">Fecha Final (Terminación) *</label>
                                                <input
                                                    type="date"
                                                    name="contract_end_date"
                                                    value={formData.contract_end_date || ''}
                                                    onChange={handleInputChange}
                                                    required
                                                    className="mt-1 block w-full rounded-md border-gray-300 bg-white border p-2 text-sm"
                                                />
                                            </div>
                                        </div>
                                        <p className="text-[11px] text-slate-600 m-0">
                                            Al finalizar el día de la <strong>Fecha Final</strong> (hora Colombia), la cuenta se suspenderá automáticamente y registrará el motivo <em>Terminación de contrato</em>.
                                        </p>
                                    </div>
                                )}

                                {editingUser && Number(editingUser.is_active) !== 1 && (
                                    <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-800 space-y-1">
                                        <div className="font-bold">Cuenta actualmente suspendida · {formatReasonLabel(editingUser.suspended_reason)}</div>
                                        {editingUser.suspended_at && (
                                            <div>Fecha/hora de suspensión: <strong>{formatDateShort(editingUser.suspended_at)}</strong></div>
                                        )}
                                        {editingUser.suspended_by_name && (
                                            <div>Suspendida por: <strong>{editingUser.suspended_by_name}</strong></div>
                                        )}
                                        {editingUser.suspended_reason === 'TERMINACION_CONTRATO' && (
                                            <div className="text-red-700">Para reactivarla, actualice la Fecha Final del contrato y luego pulse <strong>Activar</strong> en la tabla.</div>
                                        )}
                                    </div>
                                )}

                                <div className="flex items-center py-1">
                                    <label className="inline-flex items-center gap-2 cursor-pointer text-sm font-semibold text-blue-800">
                                        <input
                                            type="checkbox"
                                            checked={Number(formData.is_supervisor) === 1}
                                            onChange={(e) => setFormData(prev => ({ ...prev, is_supervisor: e.target.checked ? 1 : 0 }))}
                                            className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                        />
                                        Es Supervisor de Contrato
                                    </label>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Supervisor de Contrato Asignado (RECIBIDO POR en FUID)</label>
                                    <select
                                        name="supervisor_id"
                                        value={formData.supervisor_id || ''}
                                        onChange={handleInputChange}
                                        className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                                    >
                                        <option value="">— Sin Supervisor asignado —</option>
                                        {users
                                            .filter(u => Number(u.is_supervisor) === 1 || u.role === 'admin' || String(u.id) === String(formData.supervisor_id))
                                            .map(sup => (
                                                <option key={sup.id} value={sup.id}>
                                                    {sup.full_name} ({sup.document_no})
                                                </option>
                                            ))}
                                    </select>
                                </div>

                                <div className="flex justify-end gap-3 mt-6">
                                    <button
                                        type="button"
                                        onClick={() => setShowModal(false)}
                                        className="px-4 py-2 text-gray-700 bg-gray-100 rounded hover:bg-gray-200"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-4 py-2 text-white bg-blue-600 rounded hover:bg-blue-700"
                                    >
                                        Guardar
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {showMassUploadModal && (
                    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
                        <div className="bg-white rounded-lg shadow-xl w-full max-w-md">
                            <div className="flex justify-between items-center p-6 border-b">
                                <h2 className="text-xl font-semibold">Carga Masiva de Usuarios</h2>
                                <button onClick={() => setShowMassUploadModal(false)} className="text-gray-500 hover:text-gray-700">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="p-6">
                                <div className="bg-blue-50 text-blue-800 p-4 rounded-lg mb-6 text-sm">
                                    <p className="mb-2">Para realizar la carga masiva, por favor utilice la plantilla estandarizada.</p>
                                    <button
                                        onClick={downloadTemplate}
                                        className="flex items-center gap-2 text-blue-700 font-medium hover:text-blue-900"
                                    >
                                        <Download size={18} /> Descargar Plantilla
                                    </button>
                                </div>

                                <form onSubmit={handleMassUpload} className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">Archivo Excel (.xlsx, .csv)</label>
                                        <input
                                            type="file"
                                            accept=".xlsx, .csv"
                                            onChange={handleFileChange}
                                            className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 border rounded-lg"
                                            required
                                        />
                                    </div>
                                    <div className="flex justify-end gap-3 mt-6 pt-4 border-t">
                                        <button
                                            type="button"
                                            onClick={() => setShowMassUploadModal(false)}
                                            className="px-4 py-2 text-gray-700 bg-gray-100 rounded hover:bg-gray-200"
                                            disabled={uploading}
                                        >
                                            Cancelar
                                        </button>
                                        <button
                                            type="submit"
                                            className="px-4 py-2 text-white bg-blue-600 rounded hover:bg-blue-700 flex items-center gap-2"
                                            disabled={uploading || !uploadFile}
                                        >
                                            {uploading ? (
                                                <>Procesando...</>
                                            ) : (
                                                <><Upload size={18} /> Cargar Usuarios</>
                                            )}
                                        </button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    </div>
                )}

                {showTrdModal && selectedUserTrd && (
                    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
                        <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
                            <div className="flex justify-between items-center p-6 border-b">
                                <div>
                                    <h2 className="text-xl font-semibold">Permisos TRD Granulares</h2>
                                    <p className="text-sm text-gray-500">Usuario: {selectedUserTrd.full_name}</p>
                                </div>
                                <button onClick={() => setShowTrdModal(false)} className="text-gray-500 hover:text-gray-700">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="p-4 sm:p-6 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div>
                                    <h3 className="font-bold mb-2 text-gray-700 border-b pb-2">Series/Subseries Disponibles</h3>
                                    <input
                                        type="text"
                                        placeholder="Buscar serie, subserie o código (ej. Historias Académicas)..."
                                        value={trdSearchTerm}
                                        onChange={(e) => setTrdSearchTerm(e.target.value)}
                                        className="w-full mb-3 px-3 py-1.5 text-xs border border-gray-300 rounded focus:outline-none focus:border-blue-500"
                                    />
                                    <div className="space-y-2 max-h-[48vh] overflow-y-auto pr-2">
                                        {allTrdItems
                                            .filter(item => {
                                                if (!trdSearchTerm.trim()) return true;
                                                const q = trdSearchTerm.toLowerCase();
                                                return (
                                                    (item.subseries_name || '').toLowerCase().includes(q) ||
                                                    (item.series_name || '').toLowerCase().includes(q) ||
                                                    (item.concatenated_code || '').toLowerCase().includes(q)
                                                );
                                            })
                                            .map(item => {
                                                const stages = item.available_stages && item.available_stages.length > 0
                                                    ? item.available_stages
                                                    : ((item.subseries_name || item.series_name || '').toUpperCase().includes('HISTORIA') ? ['1. Ingreso', '2. Ejecución', '3. Certificación'] : []);
                                                return (
                                                    <div key={`${item.type}-${item.id}`} className="p-2.5 bg-gray-50 rounded border text-sm space-y-2">
                                                        <div className="flex justify-between items-center gap-2">
                                                            <span className="leading-snug">
                                                                <strong className="text-blue-600 mr-2">[{item.concatenated_code}]</strong>
                                                                {item.subseries_name}
                                                            </span>
                                                            <button
                                                                onClick={() => addTrdPermission(item, null)}
                                                                className="bg-blue-600 text-white hover:bg-blue-700 px-2.5 py-1 rounded text-xs font-semibold shrink-0"
                                                            >
                                                                Asignar {stages.length > 0 ? 'Todas' : ''}
                                                            </button>
                                                        </div>
                                                        {stages.length > 0 && (
                                                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-gray-200">
                                                                <span className="text-[10px] font-bold text-gray-500 uppercase">Asignar por etapa:</span>
                                                                {stages.map(st => (
                                                                    <button
                                                                        key={st}
                                                                        type="button"
                                                                        onClick={() => addTrdPermission(item, [st])}
                                                                        className="text-[10px] px-2 py-0.5 rounded-full font-semibold border bg-white hover:bg-indigo-50 text-indigo-700 border-indigo-200 transition-colors"
                                                                        title={`Asignar únicamente la etapa ${st}`}
                                                                    >
                                                                        + {st}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                    </div>
                                </div>

                                <div>
                                    <h3 className="font-bold mb-3 text-gray-700 border-b pb-2">Permisos Asignados</h3>
                                    <div className="space-y-2 max-h-[54vh] overflow-y-auto pr-2">
                                        {userTrdPerms.length === 0 && <p className="text-gray-400 italic text-sm">No hay permisos asignados.</p>}
                                        {userTrdPerms.map(p => {
                                            const matchedItem = allTrdItems.find(it =>
                                                (p.subseries_id && it.type === 'subseries' && it.id === p.subseries_id) ||
                                                (p.series_id && it.type === 'series' && it.id === p.series_id)
                                            );
                                            const availableStages = (matchedItem?.available_stages && matchedItem.available_stages.length > 0)
                                                ? matchedItem.available_stages
                                                : (((p.subseries_name || p.series_name || '').toUpperCase().includes('HISTORIA'))
                                                    ? ['1. Ingreso', '2. Ejecución', '3. Certificación']
                                                    : []);
                                            const activeStages = Array.isArray(p.allowed_stages) ? p.allowed_stages : [];

                                            return (
                                                <div key={p.id} className="p-3 bg-pink-50 rounded border border-pink-100 text-sm space-y-2">
                                                    <div className="flex justify-between items-start gap-2">
                                                        <div>
                                                            <div className="font-semibold text-gray-800">
                                                                {p.subseries_name || p.series_name}
                                                            </div>
                                                            <div className="text-[10px] text-gray-500">
                                                                Ver: {p.can_view ? 'SÍ' : 'NO'} | Cargar: {p.can_upload ? 'SÍ' : 'NO'}
                                                            </div>
                                                        </div>
                                                        <button
                                                            onClick={() => deleteTrdPermission(p.id)}
                                                            className="text-red-600 hover:bg-red-100 px-2 py-1 rounded text-xs font-semibold"
                                                        >
                                                            Quitar
                                                        </button>
                                                    </div>

                                                    {availableStages.length > 0 && (
                                                        <div className="pt-2 border-t border-pink-200/70">
                                                            <div className="text-[10px] font-bold text-gray-600 uppercase mb-1.5">
                                                                Etapas habilitadas para este usuario:
                                                            </div>
                                                            <div className="flex flex-wrap gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => updatePermissionStages(p, null)}
                                                                    className={`text-[10px] px-2.5 py-1 rounded-full font-bold border transition-all ${activeStages.length === 0
                                                                        ? 'bg-blue-600 text-white border-blue-700 shadow-sm'
                                                                        : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-100'
                                                                        }`}
                                                                >
                                                                    ✓ Todas las etapas
                                                                </button>
                                                                {availableStages.map(st => {
                                                                    const isSelected = activeStages.includes(st);
                                                                    return (
                                                                        <button
                                                                            key={st}
                                                                            type="button"
                                                                            onClick={() => toggleStageForPerm(p, st, availableStages)}
                                                                            className={`text-[10px] px-2.5 py-1 rounded-full font-bold border transition-all ${isSelected
                                                                                ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm'
                                                                                : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-100'
                                                                                }`}
                                                                        >
                                                                            {st}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            <div className="p-4 border-t bg-gray-50 flex justify-end">
                                <button onClick={() => setShowTrdModal(false)} className="bg-gray-800 text-white px-6 py-2 rounded">
                                    Cerrar
                                </button>
                            </div>
                        </div>
                    </div>
                )}
                <QuickExpedientePermissionsModal
                    isOpen={showQuickPermsModal}
                    onClose={() => setShowQuickPermsModal(false)}
                    initialUser={quickPermsUser}
                    onSaved={() => fetchUsers()}
                />
            </div>
            );
}
