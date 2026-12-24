/**
 * Helpers para ciclo de vida de usuarios (Administrador, Funcionario, Contratista, Instructor FUID)
 * y control automático de vigencia contractual en zona horaria America/Bogota.
 */

const BOGOTA_TZ = 'America/Bogota';

const getBogotaTodayYmd = () => {
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: BOGOTA_TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    return formatter.format(new Date()); // YYYY-MM-DD
};

const formatYmd = (val) => {
    if (!val) return null;
    if (val instanceof Date) {
        if (Number.isNaN(val.getTime())) return null;
        const y = val.getUTCFullYear();
        const m = String(val.getUTCMonth() + 1).padStart(2, '0');
        const d = String(val.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    const str = String(val).trim();
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    const latam = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (latam) {
        const d = String(latam[1]).padStart(2, '0');
        const m = String(latam[2]).padStart(2, '0');
        return `${latam[3]}-${m}-${d}`;
    }
    return null;
};

const normalizeUserType = (rawUserType, rawRole, extra = {}) => {
    const cleanText = (v) => String(v || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();

    const t = cleanText(rawUserType);
    const r = cleanText(rawRole);

    if (t === 'superadmin' || r === 'superadmin') {
        return { user_type: 'superadmin', role: 'superadmin' };
    }
    if (['administrador', 'admin', 'administradora'].includes(t)) {
        return { user_type: 'administrador', role: 'admin' };
    }
    if (['instructor_fuid', 'instructor fuid', 'fuid', 'solo fuid', 'instructor'].includes(t)) {
        return { user_type: 'instructor_fuid', role: 'instructor_fuid' };
    }
    if (['contratista', 'contractor', 'cps'].includes(t)) {
        return { user_type: 'contratista', role: 'user' };
    }
    if (['funcionario', 'planta', 'empleado'].includes(t)) {
        return { user_type: 'funcionario', role: 'user' };
    }

    // Fallback según role existente
    if (r === 'admin' || r === 'administrador') {
        return { user_type: 'administrador', role: 'admin' };
    }
    if (r === 'instructor_fuid') {
        return { user_type: 'instructor_fuid', role: 'instructor_fuid' };
    }
    const hasContract = Boolean(
        String(extra.contract_number || '').trim() ||
        formatYmd(extra.contract_start_date) ||
        formatYmd(extra.contract_end_date)
    );
    if (hasContract) {
        return { user_type: 'contratista', role: 'user' };
    }
    return { user_type: 'funcionario', role: 'user' };
};

const isContractExpired = (user, todayYmd = getBogotaTodayYmd()) => {
    if (!user) return false;
    const type = String(user.user_type || '').toLowerCase();
    if (type !== 'contratista') return false;
    const endYmd = formatYmd(user.contract_end_date);
    if (!endYmd) return false;
    return endYmd < todayYmd;
};

const diffDaysYmd = (targetYmd, baseYmd) => {
    const t = Date.parse(`${targetYmd}T00:00:00Z`);
    const b = Date.parse(`${baseYmd}T00:00:00Z`);
    if (Number.isNaN(t) || Number.isNaN(b)) return null;
    return Math.round((t - b) / (24 * 60 * 60 * 1000));
};

const computeContractMeta = (user, todayYmd = getBogotaTodayYmd()) => {
    const type = String(user?.user_type || '').toLowerCase();
    if (type !== 'contratista') {
        return { contract_status: null, days_remaining: null };
    }
    const endYmd = formatYmd(user?.contract_end_date);
    if (!endYmd) {
        return { contract_status: 'SIN_FECHAS', days_remaining: null };
    }
    const days = diffDaysYmd(endYmd, todayYmd);
    if (days < 0) return { contract_status: 'TERMINADO', days_remaining: days };
    if (days <= 15) return { contract_status: 'POR_VENCER', days_remaining: days };
    return { contract_status: 'VIGENTE', days_remaining: days };
};

const ensureUsersLifecycleSchema = async (pool) => {
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active INTEGER DEFAULT 1');
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS contract_number TEXT');
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS user_type TEXT');
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS contract_start_date DATE');
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS contract_end_date DATE');
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ');
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_reason TEXT');
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_by INTEGER');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_users_type_contract_end ON users (user_type, contract_end_date)').catch(() => {});

    // Backfill idempotente solo cuando user_type es NULL o vacío
    await pool.query(`
        UPDATE users
        SET user_type = CASE
            WHEN role = 'superadmin' THEN 'superadmin'
            WHEN role = 'admin' THEN 'administrador'
            WHEN role = 'instructor_fuid' THEN 'instructor_fuid'
            WHEN role = 'user' AND TRIM(COALESCE(contract_number, '')) <> '' THEN 'contratista'
            ELSE 'funcionario'
        END
        WHERE user_type IS NULL OR TRIM(user_type) = ''
    `);
};

const enforceExpiredContractors = async (pool, invalidateUserActiveCache, logActivity) => {
    const res = await pool.query(`
        UPDATE users
        SET is_active = 0,
            suspended_at = COALESCE(suspended_at, CURRENT_TIMESTAMP),
            suspended_reason = 'TERMINACION_CONTRATO',
            suspended_by = NULL
        WHERE user_type = 'contratista'
          AND is_active = 1
          AND contract_end_date IS NOT NULL
          AND contract_end_date < (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')::date
        RETURNING id, full_name, role, contract_number, contract_end_date
    `);

    const rows = res.rows || [];
    if (rows.length > 0) {
        if (typeof invalidateUserActiveCache === 'function') {
            invalidateUserActiveCache(rows.map((r) => r.id));
        }
        if (typeof logActivity === 'function') {
            for (const r of rows) {
                try {
                    const endStr = formatYmd(r.contract_end_date) || '';
                    logActivity(
                        r.id,
                        r.full_name,
                        r.role || 'user',
                        'SUSPENSION_AUTOMATICA_CONTRATO',
                        `Suspensión automática por terminación de contrato${r.contract_number ? ` (${r.contract_number})` : ''} — fecha fin: ${endStr}`,
                        'sistema'
                    );
                } catch (_) {}
            }
        }
    }
    return rows;
};

module.exports = {
    BOGOTA_TZ,
    getBogotaTodayYmd,
    formatYmd,
    normalizeUserType,
    isContractExpired,
    computeContractMeta,
    ensureUsersLifecycleSchema,
    enforceExpiredContractors
};
