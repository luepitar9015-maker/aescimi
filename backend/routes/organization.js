const express = require('express');
const router = express.Router();
const db = require('../database');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const { encryptSecret } = require('../utils/cryptoVault');

const sanitizeOrgRow = (row) => {
    if (!row) return row;
    const { onbase_pass, onbase_password, ...rest } = row;
    return {
        ...rest,
        has_onbase_pass: Boolean((onbase_pass && String(onbase_pass).trim()) || (onbase_password && String(onbase_password).trim())),
    };
};

// GET all organization entries (autenticado, sin exponer contraseñas OnBase)
router.get('/', requireAuth, (req, res) => {
    db.all('SELECT * FROM organization_structure ORDER BY created_at DESC', [], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: err.message });
        }
        res.json({ data: (rows || []).map(sanitizeOrgRow) });
    });
});

// POST new organization entry (solo admin)
router.post('/', requireAuth, requireAdmin, (req, res) => {
    const {
        entity_name,
        regional_code, regional_name,
        center_code, center_name,
        section_code, section_name,
        subsection_code, subsection_name,
    } = req.body || {};

    const sql = `INSERT INTO organization_structure (
        entity_name,
        regional_code, regional_name,
        center_code, center_name,
        section_code, section_name,
        subsection_code, subsection_name,
        storage_path
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const params = [
        entity_name || 'SENA',
        regional_code, regional_name,
        center_code, center_name,
        section_code, section_name,
        subsection_code, subsection_name,
        req.body.storage_path || '',
    ];

    db.run(sql, params, function (err) {
        if (err) {
            console.error('DEBUG [POST /organization] Error:', err.message);
            return res.status(500).json({ error: err.message });
        }
        res.json({
            message: 'Organization structure created successfully',
            id: this.lastID,
            data: sanitizeOrgRow(req.body),
        });
    });
});

// UPDATE organization entry (solo admin, cifra onbase_pass con AES-256-GCM)
router.put('/:id', requireAuth, requireAdmin, (req, res) => {
    const { id } = req.params;
    const { storage_path, onbase_user, onbase_pass } = req.body || {};

    const u = onbase_user !== undefined ? onbase_user : null;
    const rawPass = onbase_pass !== undefined ? String(onbase_pass || '').trim() : '';
    const p = rawPass && rawPass !== '********' ? encryptSecret(rawPass) : null;

    db.run(
        `UPDATE organization_structure
         SET storage_path = COALESCE(?, storage_path),
             onbase_user = COALESCE(?, onbase_user),
             onbase_pass = COALESCE(?, onbase_pass),
             onbase_username = COALESCE(?, onbase_username),
             onbase_password = COALESCE(?, onbase_password)
         WHERE id = ?`,
        [storage_path !== undefined ? storage_path : null, u, p, u, p, id],
        function (err) {
            if (err) {
                return db.run(
                    `UPDATE organization_structure
                     SET storage_path = COALESCE(?, storage_path),
                         onbase_user = COALESCE(?, onbase_user),
                         onbase_pass = COALESCE(?, onbase_pass)
                     WHERE id = ?`,
                    [storage_path !== undefined ? storage_path : null, u, p, id],
                    function (err2) {
                        if (err2) return res.status(500).json({ error: err2.message });
                        res.json({ message: 'Updated successfully', changes: this.changes });
                    }
                );
            }
            res.json({ message: 'Updated successfully', changes: this.changes });
        }
    );
});

// DELETE organization entry (solo admin)
router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
    const { id } = req.params;
    db.run('DELETE FROM organization_structure WHERE id = ?', [id], function (err) {
        if (err) {
            return res.status(500).json({ error: err.message });
        }
        res.json({ message: 'Deleted successfully', changes: this.changes });
    });
});

module.exports = router;
