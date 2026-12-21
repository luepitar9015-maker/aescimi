const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { requireAuth, requireAdmin, invalidateUserActiveCache } = require('../middleware/authMiddleware');
const { pool } = require('../database_pg');

// Change own password (for must_change_password flow)
router.post('/change-password', requireAuth, async (req, res) => {
    const { password } = req.body;
    if (!password || password.length < 6) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
    }

    try {
        const salt = bcrypt.genSaltSync(10);
        const hash = bcrypt.hashSync(password, salt);
        // Reseteamos el flag must_change_password a 0
        await pool.query('UPDATE users SET password_hash=$1, must_change_password=0 WHERE id=$2', [hash, req.user.id]);
        res.json({ message: 'Contraseña actualizada exitosamente' });
    } catch (err) {
        console.error('[USERS] CHANGE PASSWORD error:', err);
        res.status(500).json({ error: 'Error al actualizar contraseña.' });
    }
});

// List active users for assignment (accessible by any authenticated user)
router.get('/active', requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT u.id, u.full_name, u.area, u.position, u.document_no, u.email, u.role, u.organization_id,
                    u.supervisor_id, u.is_supervisor, u.contract_number,
                    sup.full_name AS supervisor_name, sup.position AS supervisor_position
             FROM users u
             LEFT JOIN users sup ON sup.id = u.supervisor_id
             WHERE u.is_active = 1 AND u.role != 'superadmin'
             ORDER BY u.full_name`
        );
        res.json({ data: result.rows });
    } catch (err) {
        console.error('[USERS] GET active error:', err);
        res.status(500).json({ error: 'Error al obtener usuarios activos.' });
    }
});

// List all users
router.get('/', requireAuth, requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    try {
        const result = await pool.query(
            `SELECT u.id, u.full_name, u.area, u.position, u.document_no, u.email, u.role, u.organization_id, u.is_active,
                    u.supervisor_id, COALESCE(u.is_supervisor, 0) AS is_supervisor, u.contract_number,
                    sup.full_name AS supervisor_name, sup.position AS supervisor_position
             FROM users u
             LEFT JOIN users sup ON sup.id = u.supervisor_id
             WHERE u.role != 'superadmin'
             ORDER BY u.id`
        );
        res.json({ data: result.rows });
    } catch (err) {
        console.error('[USERS] GET error:', err);
        res.status(500).json({ error: 'Error al obtener usuarios.' });
    }
});

// Create a new user (admin only)
router.post('/', requireAuth, requireAdmin, async (req, res) => {
    const { full_name, area, position, document_no, password, email, role, organization_id, supervisor_id, is_supervisor, contract_number, must_change_password } = req.body;
    const cleanDoc = String(document_no || '').trim();
    const cleanName = String(full_name || '').trim();
    const effectiveRole = role || 'user';
    const effectiveMustChange = (effectiveRole === 'instructor_fuid' || must_change_password === 0 || must_change_password === '0' || must_change_password === false) ? 0 : 1;

    if (!cleanDoc || !cleanName) {
        return res.status(400).json({ error: 'Nombre completo y número de documento son obligatorios.' });
    }

    if (role === 'superadmin') {
        return res.status(403).json({ error: 'No se permite la creación de usuarios superadmin por la API.' });
    }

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
                     organization_id = $6,
                     password_hash = $7,
                     must_change_password = $12,
                     supervisor_id = $8,
                     is_supervisor = $9,
                     contract_number = COALESCE(NULLIF($10, ''), contract_number),
                     is_active = 1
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
                    effectiveMustChange
                ]
            );
            return res.json({
                message: 'Usuario existente actualizado y activado exitosamente',
                data: { id: upd.rows[0].id, full_name: cleanName, area, position, document_no: cleanDoc, email, role: role || 'user', organization_id, supervisor_id, is_supervisor, contract_number },
                id: upd.rows[0].id,
                updatedExisting: true
            });
        }

        const result = await pool.query(
            `INSERT INTO users (full_name, area, position, document_no, password_hash, email, role, organization_id, must_change_password, supervisor_id, is_supervisor, contract_number, is_active)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,1) RETURNING id`,
            [
                cleanName, area, position, cleanDoc, hash, email, effectiveRole,
                organization_id ? Number(organization_id) : null, effectiveMustChange,
                supervisor_id ? Number(supervisor_id) : null,
                Number(is_supervisor) === 1 ? 1 : 0,
                contract_number || null
            ]
        );

        res.json({
            message: 'Usuario creado exitosamente',
            data: { id: result.rows[0].id, full_name: cleanName, area, position, document_no: cleanDoc, email, role: role || 'user', organization_id, supervisor_id, is_supervisor, contract_number },
            id: result.rows[0].id
        });
    } catch (err) {
        console.error('[USERS] POST error:', err);
        res.status(400).json({ error: 'Error al crear usuario. Verifique los datos ingresados (' + (err.detail || err.message) + ').' });
    }
});

// Update a user (admin only)
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
    const { full_name, area, position, document_no, email, role, organization_id, supervisor_id, is_supervisor, contract_number } = req.body;

    if (role === 'superadmin') {
        return res.status(403).json({ error: 'No se permite asignar el rol superadmin por la API.' });
    }

    try {
        const checkUser = await pool.query('SELECT role FROM users WHERE id = $1', [req.params.id]);
        if (checkUser.rows[0] && checkUser.rows[0].role === 'superadmin') {
            return res.status(403).json({ error: 'No tiene permiso para modificar una cuenta de superadministrador.' });
        }
    } catch (err) {
        console.error('[USERS] PUT check superadmin error:', err);
        return res.status(500).json({ error: 'Error de base de datos.' });
    }

    try {
        const result = await pool.query(
            `UPDATE users
             SET full_name=$1, area=$2, position=$3, document_no=$4, email=$5, role=$6, organization_id=$7,
                 supervisor_id=$8, is_supervisor=$9, contract_number=$10
             WHERE id=$11`,
            [
                full_name, area, position, document_no, email, role,
                organization_id || null,
                supervisor_id ? Number(supervisor_id) : null,
                Number(is_supervisor) === 1 ? 1 : 0,
                contract_number || null,
                req.params.id
            ]
        );
        res.json({ message: 'Usuario actualizado', changes: result.rowCount });
    } catch (err) {
        console.error('[USERS] PUT error:', err);
        res.status(400).json({ error: 'Error al actualizar usuario.' });
    }
});

// Delete a user (admin only)
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
    if (parseInt(req.params.id) === req.user.id) {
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
        const result = await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, req.params.id]);
        res.json({ message: 'Contraseña actualizada', changes: result.rowCount });
    } catch (err) {
        console.error('[USERS] PASSWORD error:', err);
        res.status(400).json({ error: 'Error al actualizar contraseña.' });
    }
});

// ─── Mass Create Users from Excel ─────────────────────────────────────────────
router.post('/mass', requireAuth, requireAdmin, async (req, res) => {
    const rows = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(400).json({ error: 'No se recibieron datos. Envíe un arreglo de usuarios.' });
    }

    const results = { created: 0, skipped: 0, errors: [] };

    for (const [i, row] of rows.entries()) {
        const full_name    = String(row['Nombre Completo'] || row['full_name'] || '').trim();
        const document_no  = String(row['Documento'] || row['document_no'] || '').trim();
        const email        = String(row['Email'] || row['Correo'] || row['email'] || '').trim();
        const area         = String(row['Area'] || row['Área'] || row['area'] || '').trim();
        const position     = String(row['Cargo'] || row['position'] || '').trim();
        const role         = String(row['Rol'] || row['role'] || 'user').trim().toLowerCase();
        const password_raw = String(row['Contraseña'] || row['Password'] || document_no).trim();

        if (!document_no || !full_name) {
            results.errors.push({ row: i + 2, error: 'Faltan campos obligatorios (Nombre y Documento).' });
            continue;
        }

        // Block privilege escalation from Excel
        const safeRole = ['admin', 'user'].includes(role) ? role : 'user';

        try {
            const salt = bcrypt.genSaltSync(10);
            const hash = bcrypt.hashSync(password_raw, salt);
            await pool.query(
                'INSERT INTO users (full_name, area, position, document_no, password_hash, email, role, must_change_password) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
                [full_name, area, position, document_no, hash, email, safeRole, 1]
            );
            results.created++;
        } catch (err) {
            if (err.code === '23505') { // unique violation
                results.skipped++;
            } else {
                results.errors.push({ row: i + 2, error: err.message });
            }
        }
    }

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

    if (!Number.isFinite(userId)) {
        return res.status(400).json({ error: 'ID de usuario inválido.' });
    }
    if (userId === req.user.id) {
        return res.status(400).json({ error: 'No puede cambiar el estado de su propia cuenta.' });
    }
    try {
        const chk = await pool.query('SELECT id, role, full_name FROM users WHERE id = $1 LIMIT 1', [userId]);
        if (!chk.rows.length) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        if (chk.rows[0].role === 'superadmin') {
            return res.status(403).json({ error: 'No puede suspender una cuenta de superadministrador.' });
        }
        await pool.query('UPDATE users SET is_active = $1 WHERE id = $2', [targetActive, userId]);
        invalidateUserActiveCache([userId]);
        const newStatus = targetActive === 1 ? 'Activo' : 'Suspendido';
        res.json({
            message: `${chk.rows[0].full_name} → ${newStatus} exitosamente.`,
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
    const ids = [...new Set(rawIds.map(id => parseInt(id, 10)).filter(id => Number.isFinite(id) && id !== req.user.id))];

    if (ids.length === 0) {
        return res.status(400).json({ error: 'Seleccione al menos un usuario válido.' });
    }

    try {
        const result = await pool.query(
            `UPDATE users
             SET is_active = $1
             WHERE id = ANY($2::int[])
               AND role != 'superadmin'
             RETURNING id`,
            [targetActive, ids]
        );
        const updatedIds = result.rows.map(r => r.id);
        invalidateUserActiveCache(updatedIds);
        const label = targetActive === 1 ? 'activada(s)' : 'suspendida(s)';
        res.json({
            message: `${updatedIds.length} cuenta(s) ${label} correctamente.`,
            updated_count: updatedIds.length,
            updated_ids: updatedIds,
            is_active: targetActive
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
        const chk = await pool.query('SELECT role FROM users WHERE id = $1 LIMIT 1', [userId]);
        if (!chk.rows.length) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        if (chk.rows[0].role === 'superadmin') {
            return res.status(403).json({ error: 'No puede suspender una cuenta de superadministrador.' });
        }
        const result = await pool.query(
            'UPDATE users SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END WHERE id = $1 RETURNING is_active',
            [userId]
        );
        invalidateUserActiveCache([userId]);
        const newStatus = result.rows[0].is_active === 1 ? 'Activo' : 'Suspendido';
        res.json({ message: `Usuario ${newStatus} exitosamente.`, is_active: result.rows[0].is_active });
    } catch (err) {
        console.error('[USERS] TOGGLE-STATUS error:', err);
        res.status(500).json({ error: 'Error al cambiar el estado del usuario.' });
    }
});

module.exports = router;
