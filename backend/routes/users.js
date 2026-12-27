const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const multer = require('multer');
const xlsx = require('xlsx');
const fs = require('fs');
const { requireAuth, requireAdmin, invalidateUserActiveCache } = require('../middleware/authMiddleware');
const { logActivity } = require('../middleware/auditMiddleware');
const { pool } = require('../database_pg');
const {
    getBogotaTodayYmd,
    formatYmd,
    normalizeUserType,
    isContractExpired,
    computeContractMeta,
    enforceExpiredContractors
} = require('../utils/userLifecycle');

const upload = multer({ dest: 'uploads/' });

const enrichUserRow = (u, todayYmd = getBogotaTodayYmd()) => {
    const startYmd = formatYmd(u.contract_start_date);
    const endYmd = formatYmd(u.contract_end_date);
    const meta = computeContractMeta({ ...u, contract_end_date: endYmd }, todayYmd);
    return {
        ...u,
        contract_start_date: startYmd,
        contract_end_date: endYmd,
        contract_status: meta.contract_status,
        days_remaining: meta.days_remaining
    };
};

// Change own password (for must_change_password flow) — exige política mínima y revoca sesiones previas
router.post('/change-password', requireAuth, async (req, res) => {
    const { password } = req.body || {};
    const pwd = String(password || '');
    if (pwd.length < 8 || !/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres, incluyendo letras y números.' });
    }

    try {
        const salt = bcrypt.genSaltSync(10);
        const hash = bcrypt.hashSync(pwd, salt);
        await pool.query(
            'UPDATE users SET password_hash=$1, must_change_password=0, token_version=COALESCE(token_version,1)+1 WHERE id=$2',
            [hash, req.user.id]
        );
        invalidateUserActiveCache([Number(req.user.id)]);
        res.json({ message: 'Contraseña actualizada exitosamente. Inicie sesión nuevamente.' });
    } catch (err) {
        console.error('[USERS] CHANGE PASSWORD error:', err);
        res.status(500).json({ error: 'Error al actualizar contraseña.' });
    }
});

// List active users for assignment (accessible by any authenticated user)
router.get('/active', requireAuth, async (req, res) => {
    try {
        await enforceExpiredContractors(pool, invalidateUserActiveCache, logActivity).catch(() => {});
        const result = await pool.query(
            `SELECT u.id, u.full_name, u.area, u.position, u.document_no, u.email, u.role, u.user_type, u.organization_id,
                    u.supervisor_id, u.is_supervisor, u.contract_number, u.contract_start_date, u.contract_end_date,
                    sup.full_name AS supervisor_name, sup.position AS supervisor_position
             FROM users u
             LEFT JOIN users sup ON sup.id = u.supervisor_id
             WHERE u.is_active = 1 AND u.role != 'superadmin'
             ORDER BY u.full_name`
        );
        const todayYmd = getBogotaTodayYmd();
        res.json({ data: result.rows.map((r) => enrichUserRow(r, todayYmd)) });
    } catch (err) {
        console.error('[USERS] GET active error:', err);
        res.status(500).json({ error: 'Error al obtener usuarios activos.' });
    }
});

// Download Excel template for mass user creation
router.get('/template', requireAuth, requireAdmin, (req, res) => {
    const wb = xlsx.utils.book_new();
    const headers = [
        'Nombre Completo',
        'Documento',
        'Email',
        'Cargo',
        'Tipo Usuario',
        'Numero Contrato',
        'Fecha Inicio Contrato',
        'Fecha Fin Contrato',
        'Contraseña'
    ];
    const examples = [
        ['Juan Pérez Gómez', '1098765432', 'jperez@sena.edu.co', 'Profesional Universitario', 'Funcionario', '', '', '', ''],
        ['María López Díaz', '63512345', 'mlopez@sena.edu.co', 'Apoyo a la Gestión', 'Contratista', 'CO1.PCCNTR.9200490', '2026-01-15', '2026-12-31', ''],
        ['Carlos Ruiz', '91234567', 'cruiz@sena.edu.co', 'Coordinador', 'Administrador', '', '', '', ''],
        ['Ana Torres', '37890123', 'atorres@sena.edu.co', 'Instructor', 'Instructor FUID', '', '', '', '']
    ];
    const ws = xlsx.utils.aoa_to_sheet([headers, ...examples]);
    ws['!cols'] = [{ wch: 28 }, { wch: 15 }, { wch: 26 }, { wch: 24 }, { wch: 18 }, { wch: 22 }, { wch: 20 }, { wch: 20 }, { wch: 16 }];
    xlsx.utils.book_append_sheet(wb, ws, 'Usuarios');

    const wsInstr = xlsx.utils.aoa_to_sheet([
        ['INSTRUCCIONES PLANTILLA DE USUARIOS SENA'],
        ['Tipo Usuario válidos:', 'Administrador | Funcionario | Contratista | Instructor FUID'],
        ['Fechas de contrato:', 'Obligatorias para Contratista en formato YYYY-MM-DD (ej. 2026-01-15)'],
        ['Contraseña:', 'Si se deja en blanco se asigna el número de documento']
    ]);
    wsInstr['!cols'] = [{ wch: 24 }, { wch: 70 }];
    xlsx.utils.book_append_sheet(wb, wsInstr, 'Instrucciones');

    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename="plantilla_usuarios.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
});

// List all users
router.get('/', requireAuth, requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    try {
        await enforceExpiredContractors(pool, invalidateUserActiveCache, logActivity).catch(() => {});
        const result = await pool.query(
            `SELECT u.id, u.full_name, u.area, u.position, u.document_no, u.email, u.role, u.user_type, u.organization_id, u.is_active,
                    u.supervisor_id, COALESCE(u.is_supervisor, 0) AS is_supervisor, u.contract_number,
                    u.contract_start_date, u.contract_end_date,
                    u.suspended_at, u.suspended_reason, u.suspended_by,
                    susp_u.full_name AS suspended_by_name,
                    sup.full_name AS supervisor_name, sup.position AS supervisor_position
             FROM users u
             LEFT JOIN users sup ON sup.id = u.supervisor_id
             LEFT JOIN users susp_u ON susp_u.id = u.suspended_by
             WHERE u.role != 'superadmin'
             ORDER BY u.id`
        );
        const todayYmd = getBogotaTodayYmd();
        res.json({ data: result.rows.map((r) => enrichUserRow(r, todayYmd)) });
    } catch (err) {
        console.error('[USERS] GET error:', err);
        res.status(500).json({ error: 'Error al obtener usuarios.' });
    }
});

// Create a new user (admin only)
router.post('/', requireAuth, requireAdmin, async (req, res) => {
    const {
        full_name, area, position, document_no, password, email,
        role, user_type, organization_id, supervisor_id, is_supervisor,
        contract_number, contract_start_date, contract_end_date, must_change_password
    } = req.body;
    const cleanDoc = String(document_no || '').trim();
    const cleanName = String(full_name || '').trim();

    if (!cleanDoc || !cleanName) {
        return res.status(400).json({ error: 'Nombre completo y número de documento son obligatorios.' });
    }

    if (role === 'superadmin' || user_type === 'superadmin') {
        return res.status(403).json({ error: 'No se permite la creación de usuarios superadmin por la API.' });
    }

    const { user_type: effectiveType, role: effectiveRole } = normalizeUserType(user_type, role, {
        contract_number,
        contract_start_date,
        contract_end_date
    });

    const startYmd = effectiveType === 'contratista' ? formatYmd(contract_start_date) : null;
    const endYmd = effectiveType === 'contratista' ? formatYmd(contract_end_date) : null;

    if (effectiveType === 'contratista') {
        if (!startYmd || !endYmd) {
            return res.status(400).json({ error: 'Para usuarios de tipo Contratista, las fechas de inicio y fin de contrato son obligatorias.' });
        }
        if (endYmd < startYmd) {
            return res.status(400).json({ error: 'La fecha final del contrato no puede ser anterior a la fecha de inicio.' });
        }
    }

    const todayYmd = getBogotaTodayYmd();
    const isExpired = effectiveType === 'contratista' && endYmd && endYmd < todayYmd;
    const initialActive = isExpired ? 0 : 1;
    const initialSuspReason = isExpired ? 'TERMINACION_CONTRATO' : null;
    const effectiveMustChange = (effectiveRole === 'instructor_fuid' || must_change_password === 0 || must_change_password === '0' || must_change_password === false) ? 0 : 1;

    try {
        const passwordToHash = String(password || cleanDoc).trim() || cleanDoc;
        const salt = bcrypt.genSaltSync(10);
        const hash = bcrypt.hashSync(passwordToHash, salt);

        const existingRes = await pool.query(
            'SELECT id, role, contract_number FROM users WHERE TRIM(document_no) = $1 LIMIT 1',
            [cleanDoc]
        );

        if (existingRes.rows.length > 0) {
            const existing = existingRes.rows[0];
            if (existing.role === 'superadmin') {
                return res.status(403).json({ error: 'El documento corresponde a una cuenta superadmin protegida.' });
            }
            const upd = await pool.query(
                `UPDATE users
                 SET full_name = $1,
                     area = $2,
                     position = $3,
                     email = $4,
                     role = $5,
                     user_type = $13,
                     organization_id = $6,
                     password_hash = $7,
                     must_change_password = $12,
                     supervisor_id = $8,
                     is_supervisor = $9,
                     contract_number = COALESCE(NULLIF($10, ''), contract_number),
                     contract_start_date = $14,
                     contract_end_date = $15,
                     is_active = $16,
                     suspended_at = CASE WHEN $16 = 0 THEN CURRENT_TIMESTAMP ELSE NULL END,
                     suspended_reason = $17,
                     suspended_by = NULL
                 WHERE id = $11
                 RETURNING id`,
                [
                    cleanName,
                    area || null,
                    position || null,
                    email || null,
                    effectiveRole,
                    organization_id ? Number(organization_id) : null,
                    hash,
                    supervisor_id ? Number(supervisor_id) : null,
                    Number(is_supervisor) === 1 ? 1 : 0,
                    contract_number || null,
                    existing.id,
                    effectiveMustChange,
                    effectiveType,
                    startYmd,
                    endYmd,
                    initialActive,
                    initialSuspReason
                ]
            );
            invalidateUserActiveCache([existing.id]);
            return res.json({
                message: isExpired
                    ? `Usuario actualizado, pero quedó suspendido porque su contrato terminó el ${endYmd}.`
                    : 'Usuario existente actualizado y activado exitosamente',
                data: {
                    id: upd.rows[0].id,
                    full_name: cleanName, area, position, document_no: cleanDoc, email,
                    role: effectiveRole, user_type: effectiveType, organization_id,
                    supervisor_id, is_supervisor, contract_number,
                    contract_start_date: startYmd, contract_end_date: endYmd,
                    is_active: initialActive
                },
                id: upd.rows[0].id,
                updatedExisting: true
            });
        }

        const result = await pool.query(
            `INSERT INTO users (
                full_name, area, position, document_no, password_hash, email, role, user_type,
                organization_id, must_change_password, supervisor_id, is_supervisor,
                contract_number, contract_start_date, contract_end_date,
                is_active, suspended_at, suspended_reason, suspended_by
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NULL) RETURNING id`,
            [
                cleanName, area, position, cleanDoc, hash, email, effectiveRole, effectiveType,
                organization_id ? Number(organization_id) : null, effectiveMustChange,
                supervisor_id ? Number(supervisor_id) : null,
                Number(is_supervisor) === 1 ? 1 : 0,
                contract_number || null, startYmd, endYmd,
                initialActive,
                isExpired ? new Date() : null,
                initialSuspReason
            ]
        );

        res.json({
            message: isExpired
                ? `Usuario creado en estado suspendido porque su contrato finalizó el ${endYmd}.`
                : 'Usuario creado exitosamente',
            data: {
                id: result.rows[0].id,
                full_name: cleanName, area, position, document_no: cleanDoc, email,
                role: effectiveRole, user_type: effectiveType, organization_id,
                supervisor_id, is_supervisor, contract_number,
                contract_start_date: startYmd, contract_end_date: endYmd,
                is_active: initialActive
            },
            id: result.rows[0].id
        });
    } catch (err) {
        console.error('[USERS] POST error:', err);
        res.status(400).json({ error: 'Error al crear usuario. Verifique los datos ingresados (' + (err.detail || err.message) + ').' });
    }
});

// Update a user (admin only)
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
    const {
        full_name, area, position, document_no, email,
        role, user_type, organization_id, supervisor_id, is_supervisor,
        contract_number, contract_start_date, contract_end_date
    } = req.body;

    if (role === 'superadmin' || user_type === 'superadmin') {
        return res.status(403).json({ error: 'No se permite asignar el rol superadmin por la API.' });
    }

    let currentUser = null;
    try {
        const checkUser = await pool.query('SELECT id, role, is_active, user_type, suspended_reason FROM users WHERE id = $1', [req.params.id]);
        currentUser = checkUser.rows[0];
        if (!currentUser) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        if (currentUser.role === 'superadmin') {
            return res.status(403).json({ error: 'No tiene permiso para modificar una cuenta de superadministrador.' });
        }
    } catch (err) {
        console.error('[USERS] PUT check superadmin error:', err);
        return res.status(500).json({ error: 'Error de base de datos.' });
    }

    const { user_type: effectiveType, role: effectiveRole } = normalizeUserType(user_type, role, {
        contract_number,
        contract_start_date,
        contract_end_date
    });

    const startYmd = effectiveType === 'contratista' ? formatYmd(contract_start_date) : null;
    const endYmd = effectiveType === 'contratista' ? formatYmd(contract_end_date) : null;

    if (effectiveType === 'contratista') {
        if (!startYmd || !endYmd) {
            return res.status(400).json({ error: 'Para usuarios de tipo Contratista, las fechas de inicio y fin de contrato son obligatorias.' });
        }
        if (endYmd < startYmd) {
            return res.status(400).json({ error: 'La fecha final del contrato no puede ser anterior a la fecha de inicio.' });
        }
    }

    const todayYmd = getBogotaTodayYmd();
    const shouldAutoSuspend = effectiveType === 'contratista' && endYmd && endYmd < todayYmd;

    try {
        const result = await pool.query(
            `UPDATE users
             SET full_name=$1, area=$2, position=$3, document_no=$4, email=$5,
                 role=$6, user_type=$7, organization_id=$8,
                 supervisor_id=$9, is_supervisor=$10,
                 contract_number=$11, contract_start_date=$12, contract_end_date=$13,
                 is_active = CASE WHEN $14::boolean THEN 0 ELSE is_active END,
                 suspended_at = CASE WHEN $14::boolean THEN COALESCE(suspended_at, CURRENT_TIMESTAMP) ELSE suspended_at END,
                 suspended_reason = CASE WHEN $14::boolean THEN 'TERMINACION_CONTRATO' ELSE suspended_reason END,
                 suspended_by = CASE WHEN $14::boolean THEN NULL ELSE suspended_by END
             WHERE id=$15`,
            [
                full_name, area, position, document_no, email,
                effectiveRole, effectiveType, organization_id || null,
                supervisor_id ? Number(supervisor_id) : null,
                Number(is_supervisor) === 1 ? 1 : 0,
                contract_number || null, startYmd, endYmd,
                Boolean(shouldAutoSuspend),
                req.params.id
            ]
        );
        invalidateUserActiveCache([Number(req.params.id)]);
        res.json({
            message: shouldAutoSuspend
                ? `Usuario actualizado y suspendido automáticamente porque su contrato terminó el ${endYmd}.`
                : 'Usuario actualizado',
            changes: result.rowCount,
            auto_suspended: shouldAutoSuspend
        });
    } catch (err) {
        console.error('[USERS] PUT error:', err);
        res.status(400).json({ error: 'Error al actualizar usuario.' });
    }
});

// Delete a user (admin only)
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
    if (parseInt(req.params.id, 10) === req.user.id) {
        return res.status(400).json({ error: 'No puede eliminar su propia cuenta.' });
    }

    try {
        const checkUser = await pool.query('SELECT role FROM users WHERE id = $1', [req.params.id]);
        if (checkUser.rows[0] && checkUser.rows[0].role === 'superadmin') {
            return res.status(403).json({ error: 'No tiene permiso para eliminar una cuenta de superadministrador.' });
        }
    } catch (err) {
        console.error('[USERS] DELETE check superadmin error:', err);
        return res.status(500).json({ error: 'Error de base de datos.' });
    }

    try {
        const result = await pool.query('DELETE FROM users WHERE id = $1', [req.params.id]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        invalidateUserActiveCache([Number(req.params.id)]);
        res.json({ message: 'Usuario eliminado', changes: result.rowCount });
    } catch (err) {
        console.error('[USERS] DELETE error:', err);
        res.status(400).json({ error: 'Error al eliminar usuario: ' + err.message });
    }
});

// Reset Password (admin only)
router.put('/:id/password', requireAuth, requireAdmin, async (req, res) => {
    const { password } = req.body;
    if (!password || password.length < 6) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
    }

    try {
        const checkUser = await pool.query('SELECT role FROM users WHERE id = $1', [req.params.id]);
        if (checkUser.rows[0] && checkUser.rows[0].role === 'superadmin') {
            return res.status(403).json({ error: 'No tiene permiso para restablecer la contraseña de una cuenta de superadministrador.' });
        }
    } catch (err) {
        console.error('[USERS] PASSWORD check superadmin error:', err);
        return res.status(500).json({ error: 'Error de base de datos.' });
    }

    try {
        const salt = bcrypt.genSaltSync(10);
        const hash = bcrypt.hashSync(password, salt);
        const result = await pool.query(
            'UPDATE users SET password_hash=$1, token_version=COALESCE(token_version,1)+1 WHERE id=$2',
            [hash, req.params.id]
        );
        invalidateUserActiveCache([Number(req.params.id)]);
        res.json({ message: 'Contraseña actualizada', changes: result.rowCount });
    } catch (err) {
        console.error('[USERS] PASSWORD error:', err);
        res.status(400).json({ error: 'Error al actualizar contraseña.' });
    }
});

async function processMassUserRows(rows) {
    const results = { created: 0, skipped: 0, errors: [] };
    const todayYmd = getBogotaTodayYmd();

    for (const [i, row] of rows.entries()) {
        const full_name = String(row['Nombre Completo'] || row['full_name'] || '').trim();
        const document_no = String(row['Documento'] || row['document_no'] || '').trim();
        const email = String(row['Email'] || row['Correo'] || row['email'] || '').trim();
        const area = String(row['Area'] || row['Área'] || row['area'] || '').trim();
        const position = String(row['Cargo'] || row['position'] || '').trim();
        const rawType = row['Tipo Usuario'] || row['Tipo_Usuario'] || row['user_type'] || '';
        const rawRole = row['Rol'] || row['role'] || '';
        const contract_number = String(row['Numero Contrato'] || row['Numero_Contrato'] || row['No. Contrato'] || row['contract_number'] || '').trim() || null;
        const startRaw = row['Fecha Inicio Contrato'] || row['Fecha_Inicio_Contrato'] || row['contract_start_date'] || '';
        const endRaw = row['Fecha Fin Contrato'] || row['Fecha_Fin_Contrato'] || row['contract_end_date'] || '';
        const password_raw = String(row['Contraseña'] || row['Password'] || document_no).trim() || document_no;

        if (!document_no || !full_name) {
            results.errors.push({ row: i + 2, error: 'Faltan campos obligatorios (Nombre Completo y Documento).' });
            continue;
        }

        const { user_type, role } = normalizeUserType(rawType, rawRole, {
            contract_number,
            contract_start_date: startRaw,
            contract_end_date: endRaw
        });
        const safeType = user_type === 'superadmin' ? 'funcionario' : user_type;
        const safeRole = role === 'superadmin' ? 'user' : role;

        const startYmd = safeType === 'contratista' ? formatYmd(startRaw) : null;
        const endYmd = safeType === 'contratista' ? formatYmd(endRaw) : null;

        if (safeType === 'contratista' && startYmd && endYmd && endYmd < startYmd) {
            results.errors.push({ row: i + 2, error: `Fecha fin (${endYmd}) anterior a inicio (${startYmd}).` });
            continue;
        }

        const isExpired = safeType === 'contratista' && endYmd && endYmd < todayYmd;

        try {
            const salt = bcrypt.genSaltSync(10);
            const hash = bcrypt.hashSync(password_raw, salt);
            await pool.query(
                `INSERT INTO users (
                    full_name, area, position, document_no, password_hash, email,
                    role, user_type, contract_number, contract_start_date, contract_end_date,
                    must_change_password, is_active, suspended_at, suspended_reason
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
                [
                    full_name, area || null, position || null, document_no, hash, email || null,
                    safeRole, safeType, contract_number, startYmd, endYmd,
                    safeRole === 'instructor_fuid' ? 0 : 1,
                    isExpired ? 0 : 1,
                    isExpired ? new Date() : null,
                    isExpired ? 'TERMINACION_CONTRATO' : null
                ]
            );
            results.created++;
        } catch (err) {
            if (err.code === '23505') {
                results.skipped++;
            } else {
                results.errors.push({ row: i + 2, error: err.message });
            }
        }
    }

    return results;
}

// Mass Create Users from Excel file upload (used by UsersManagement.jsx)
router.post('/bulk', requireAuth, requireAdmin, upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No se recibió archivo.' });
    }
    try {
        const wb = xlsx.readFile(req.file.path, { cellDates: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(ws, { defval: '' });
        const results = await processMassUserRows(rows);
        res.json({
            message: `Proceso completado: ${results.created} creados, ${results.skipped} duplicados omitidos, ${results.errors.length} errores.`,
            ...results
        });
    } catch (err) {
        console.error('[USERS] BULK error:', err);
        res.status(400).json({ error: 'Error procesando el archivo: ' + err.message });
    } finally {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
    }
});

// Mass Create Users from JSON array
router.post('/mass', requireAuth, requireAdmin, async (req, res) => {
    const rows = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(400).json({ error: 'No se recibieron datos. Envíe un arreglo de usuarios.' });
    }
    const results = await processMassUserRows(rows);
    res.json({
        message: `Proceso completado: ${results.created} creados, ${results.skipped} duplicados omitidos, ${results.errors.length} errores.`,
        ...results
    });
});

// Set explicit user active/suspended status (idempotent, admin only)
router.put('/:id/status', requireAuth, requireAdmin, async (req, res) => {
    const userId = parseInt(req.params.id, 10);
    const rawActive = req.body?.is_active;
    const targetActive = (rawActive === 1 || rawActive === '1' || rawActive === true) ? 1 : 0;
    const reason = String(req.body?.reason || '').trim() || 'SUSPENSION_MANUAL';

    if (!Number.isFinite(userId)) {
        return res.status(400).json({ error: 'ID de usuario inválido.' });
    }
    if (userId === req.user.id) {
        return res.status(400).json({ error: 'No puede cambiar el estado de su propia cuenta.' });
    }
    try {
        const chk = await pool.query(
            'SELECT id, role, user_type, contract_end_date, full_name FROM users WHERE id = $1 LIMIT 1',
            [userId]
        );
        if (!chk.rows.length) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        const target = chk.rows[0];
        if (target.role === 'superadmin') {
            return res.status(403).json({ error: 'No puede suspender una cuenta de superadministrador.' });
        }
        if (targetActive === 1 && isContractExpired(target)) {
            const endYmd = formatYmd(target.contract_end_date);
            return res.status(400).json({
                error: `El contrato finalizó el ${endYmd}. Actualice la fecha final del contrato antes de reactivar la cuenta.`
            });
        }

        if (targetActive === 0) {
            await pool.query(
                `UPDATE users
                 SET is_active = 0,
                     suspended_at = CURRENT_TIMESTAMP,
                     suspended_reason = $1,
                     suspended_by = $2
                 WHERE id = $3`,
                [reason, req.user.id, userId]
            );
            try {
                logActivity(req.user.id, req.user.name, req.user.role, 'SUSPENSION_MANUAL_USUARIO', `Usuario suspendido: ${target.full_name} (motivo: ${reason})`, req.ip);
            } catch (_) {}
        } else {
            await pool.query(
                `UPDATE users
                 SET is_active = 1,
                     suspended_at = NULL,
                     suspended_reason = NULL,
                     suspended_by = NULL
                 WHERE id = $1`,
                [userId]
            );
            try {
                logActivity(req.user.id, req.user.name, req.user.role, 'REACTIVACION_USUARIO', `Usuario reactivado: ${target.full_name}`, req.ip);
            } catch (_) {}
        }
        invalidateUserActiveCache([userId]);
        const newStatus = targetActive === 1 ? 'Activo' : 'Suspendido';
        res.json({
            message: `${target.full_name} → ${newStatus} exitosamente.`,
            id: userId,
            is_active: targetActive
        });
    } catch (err) {
        console.error('[USERS] SET-STATUS error:', err);
        res.status(500).json({ error: 'Error al actualizar el estado del usuario.' });
    }
});

// Bulk activate/suspend multiple users (admin only)
router.post('/bulk-status', requireAuth, requireAdmin, async (req, res) => {
    const rawIds = Array.isArray(req.body?.user_ids) ? req.body.user_ids : [];
    const targetActive = (req.body?.is_active === 1 || req.body?.is_active === '1' || req.body?.is_active === true) ? 1 : 0;
    const reason = String(req.body?.reason || '').trim() || 'SUSPENSION_MANUAL';
    const ids = [...new Set(rawIds.map((id) => parseInt(id, 10)).filter((id) => Number.isFinite(id) && id !== req.user.id))];

    if (ids.length === 0) {
        return res.status(400).json({ error: 'Seleccione al menos un usuario válido.' });
    }

    try {
        if (targetActive === 0) {
            const result = await pool.query(
                `UPDATE users
                 SET is_active = 0,
                     suspended_at = CURRENT_TIMESTAMP,
                     suspended_reason = $1,
                     suspended_by = $2
                 WHERE id = ANY($3::int[])
                   AND role != 'superadmin'
                 RETURNING id`,
                [reason, req.user.id, ids]
            );
            const updatedIds = result.rows.map((r) => r.id);
            invalidateUserActiveCache(updatedIds);
            return res.json({
                message: `${updatedIds.length} cuenta(s) suspendida(s) correctamente.`,
                updated_count: updatedIds.length,
                updated_ids: updatedIds,
                skipped_expired: 0,
                is_active: 0
            });
        }

        // Activación: omitir contratistas cuyo contrato ya finalizó
        const checkRes = await pool.query(
            `SELECT id, user_type, contract_end_date, full_name FROM users WHERE id = ANY($1::int[]) AND role != 'superadmin'`,
            [ids]
        );
        const eligibleIds = [];
        const skippedExpired = [];
        for (const u of checkRes.rows) {
            if (isContractExpired(u)) skippedExpired.push(u.id);
            else eligibleIds.push(u.id);
        }

        let updatedIds = [];
        if (eligibleIds.length > 0) {
            const result = await pool.query(
                `UPDATE users
                 SET is_active = 1,
                     suspended_at = NULL,
                     suspended_reason = NULL,
                     suspended_by = NULL
                 WHERE id = ANY($1::int[])
                   AND role != 'superadmin'
                 RETURNING id`,
                [eligibleIds]
            );
            updatedIds = result.rows.map((r) => r.id);
            invalidateUserActiveCache(updatedIds);
        }

        const extraMsg = skippedExpired.length > 0
            ? ` (${skippedExpired.length} contratista(s) con contrato terminado omitido(s); actualice primero su fecha final).`
            : '';
        res.json({
            message: `${updatedIds.length} cuenta(s) activada(s) correctamente.${extraMsg}`,
            updated_count: updatedIds.length,
            updated_ids: updatedIds,
            skipped_expired: skippedExpired.length,
            is_active: 1
        });
    } catch (err) {
        console.error('[USERS] BULK-STATUS error:', err);
        res.status(500).json({ error: 'Error en actualización masiva de usuarios.' });
    }
});

// Toggle user active/suspended status (admin only)
router.put('/:id/toggle-status', requireAuth, requireAdmin, async (req, res) => {
    const userId = parseInt(req.params.id, 10);
    if (userId === req.user.id) {
        return res.status(400).json({ error: 'No puede cambiar el estado de su propia cuenta.' });
    }
    try {
        const chk = await pool.query(
            'SELECT role, is_active, user_type, contract_end_date, full_name FROM users WHERE id = $1 LIMIT 1',
            [userId]
        );
        if (!chk.rows.length) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        const target = chk.rows[0];
        if (target.role === 'superadmin') {
            return res.status(403).json({ error: 'No puede suspender una cuenta de superadministrador.' });
        }
        const nextActive = Number(target.is_active) === 1 ? 0 : 1;
        if (nextActive === 1 && isContractExpired(target)) {
            const endYmd = formatYmd(target.contract_end_date);
            return res.status(400).json({
                error: `El contrato finalizó el ${endYmd}. Actualice la fecha final del contrato antes de reactivar la cuenta.`
            });
        }
        if (nextActive === 0) {
            await pool.query(
                `UPDATE users
                 SET is_active = 0,
                     token_version = COALESCE(token_version, 1) + 1,
                     suspended_at = CURRENT_TIMESTAMP,
                     suspended_reason = 'SUSPENSION_MANUAL',
                     suspended_by = $1
                 WHERE id = $2`,
                [req.user.id, userId]
            );
        } else {
            await pool.query(
                `UPDATE users
                 SET is_active = 1,
                     suspended_at = NULL,
                     suspended_reason = NULL,
                     suspended_by = NULL
                 WHERE id = $1`,
                [userId]
            );
        }
        invalidateUserActiveCache([userId]);
        const newStatus = nextActive === 1 ? 'Activo' : 'Suspendido';
        res.json({ message: `Usuario ${newStatus} exitosamente.`, is_active: nextActive });
    } catch (err) {
        console.error('[USERS] TOGGLE-STATUS error:', err);
        res.status(500).json({ error: 'Error al cambiar el estado del usuario.' });
    }
});

module.exports = router;
