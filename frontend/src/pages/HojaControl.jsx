import React, { useState, useEffect, useRef, useMemo } from 'react';
import axios from 'axios';
import {
    Search, FileText, Download, Briefcase, Save, CheckCircle2,
    AlertCircle, Users, Layers, RefreshCw, Tag, ArrowLeft, Sparkles, StickyNote
} from 'lucide-react';
import { buildQrSvgDataUri, computeIntegrityCode } from '../utils/qrSvg';

const INTERNAL_HOJA_KEYS = new Set([
    'hoja_control_documentos', 'responsable_hoja_control',
    'regional_code', 'center_code', 'section_code', 'subsection_code',
    'regional_name', 'center_name', 'section_name', 'subsection_name'
]);

const SENA_LOGO_SVG_B64 = 'data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiIHN0YW5kYWxvbmU9Im5vIj8+CjxzdmcKICAgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIgogICB4bWxuczpjYz0iaHR0cDovL2NyZWF0aXZlY29tbW9ucy5vcmcvbnMjIgogICB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiCiAgIHhtbG5zOnN2Zz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciCiAgIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIKICAgeG1sbnM6c29kaXBvZGk9Imh0dHA6Ly9zb2RpcG9kaS5zb3VyY2Vmb3JnZS5uZXQvRFREL3NvZGlwb2RpLTAuZHRkIgogICB4bWxuczppbmtzY2FwZT0iaHR0cDovL3d3dy5pbmtzY2FwZS5vcmcvbmFtZXNwYWNlcy9pbmtzY2FwZSIKICAgd2lkdGg9IjEwMCIKICAgaGVpZ2h0PSI5OCIKICAgdmlld0JveD0iMCAwIDc0Ljk5OTk5NyA3My41IgogICB2ZXJzaW9uPSIxLjEiCiAgIGlkPSJzdmcxMiIKICAgc29kaXBvZGk6ZG9jbmFtZT0iU0VOQSBsb2dvLnN2ZyIKICAgaW5rc2NhcGU6dmVyc2lvbj0iMC45Mi40ICg1ZGE2ODljMzEzLCAyMDE5LTAxLTE0KSI+CiAgPHRpdGxlCiAgICAgaWQ9InRpdGxlMjIyIj5TRU5BIENvbG9tYmlhIGxvZ288L3RpdGxlPgogIDxtZXRhZGF0YQogICAgIGlkPSJtZXRhZGF0YTE4Ij4KICAgIDxyZGY6UkRGPgogICAgICA8Y2M6V29yawogICAgICAgICByZGY6YWJvdXQ9IiI+CiAgICAgICAgPGRjOmZvcm1hdD5pbWFnZS9zdmcreG1sPC9kYzpmb3JtYXQ+CiAgICAgICAgPGRjOnR5cGUKICAgICAgICAgICByZGY6cmVzb3VyY2U9Imh0dHA6Ly9wdXJsLm9yZy9kYy9kY21pdHlwZS9TdGlsbEltYWdlIiAvPgogICAgICAgIDxkYzp0aXRsZT5TRU5BIENvbG9tYmlhIGxvZ288L2RjOnRpdGxlPgogICAgICA8L2NjOldvcms+CiAgICA8L3JkZjpSREY+CiAgPC9tZXRhZGF0YT4KICA8ZGVmcwogICAgIGlkPSJkZWZzMTYiPgogICAgPHBhdHRlcm4KICAgICAgIHk9IjAiCiAgICAgICB4PSIwIgogICAgICAgaGVpZ2h0PSI2IgogICAgICAgd2lkdGg9IjYiCiAgICAgICBwYXR0ZXJuVW5pdHM9InVzZXJTcGFjZU9uVXNlIgogICAgICAgaWQ9IkVNRmhiYXNlcGF0dGVybiIgLz4KICAgIDxwYXR0ZXJuCiAgICAgICB5PSIwIgogICAgICAgeD0iMCIKICAgICAgIGhlaWdodD0iNiIKICAgICAgIHdpZHRoPSI2IgogICAgICAgcGF0dGVyblVuaXRzPSJ1c2VyU3BhY2VPblVzZSIKICAgICAgIGlkPSJFTUZoYmFzZXBhdHRlcm4tMCIgLz4KICA8L2RlZnM+CiAgPHNvZGlwb2RpOm5hbWVkdmlldwogICAgIHBhZ2Vjb2xvcj0iI2ZmZmZmZiIKICAgICBib3JkZXJjb2xvcj0iIzY2NjY2NiIKICAgICBib3JkZXJvcGFjaXR5PSIxIgogICAgIG9iamVjdHRvbGVyYW5jZT0iMSIKICAgICBncmlkdG9sZXJhbmNlPSIxIgogICAgIGd1aWRldG9sZXJhbmNlPSIxIgogICAgIGlua3NjYXBlOnBhZ2VvcGFjaXR5PSIwIgogICAgIGlua3NjYXBlOnBhZ2VzaGFkb3c9IjIiCiAgICAgaW5rc2NhcGU6d2luZG93LXdpZHRoPSIxMzY2IgogICAgIGlua3NjYXBlOndpbmRvdy1oZWlnaHQ9IjcwNSIKICAgICBpZD0ibmFtZWR2aWV3MTQiCiAgICAgc2hvd2dyaWQ9ImZhbHNlIgogICAgIHVuaXRzPSJweCIKICAgICBpbmtzY2FwZTpzaG93cGFnZXNoYWRvdz0iZmFsc2UiCiAgICAgaW5rc2NhcGU6em9vbT0iMSIKICAgICBpbmtzY2FwZTpjeD0iOTYuMjY1MTA0IgogICAgIGlua3NjYXBlOmN5PSI1Ni43NDcyOTQiCiAgICAgaW5rc2NhcGU6d2luZG93LXg9Ii04IgogICAgIGlua3NjYXBlOndpbmRvdy15PSItOCIKICAgICBpbmtzY2FwZTp3aW5kb3ctbWF4aW1pemVkPSIxIgogICAgIGlua3NjYXBlOmN1cnJlbnQtbGF5ZXI9InN2ZzEyIj4KICAgIDxpbmtzY2FwZTpncmlkCiAgICAgICB0eXBlPSJ4eWdyaWQiCiAgICAgICBpZD0iZ3JpZDU4IiAvPgogIDwvc29kaXBvZGk6bmFtZWR2aWV3PgogIDxnCiAgICAgaWQ9IiNmZmZmZmZmZiIKICAgICB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLC0xMzAuNSkiIC8+CiAgPHBhdGgKICAgICBzdHlsZT0iZmlsbDojMzlBOTAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZTpub25lO3N0cm9rZS13aWR0aDowLjE1MzU2Njk0cHg7c3Ryb2tlLWxpbmVjYXA6YnV0dDtzdHJva2UtbGluZWpvaW46bWl0ZXI7c3Ryb2tlLW1pdGVybGltaXQ6NDtzdHJva2UtZGFzaGFycmF5Om5vbmU7c3Ryb2tlLW9wYWNpdHk6MSIKICAgICBkPSJNIDM3LjcyOTMxMiwwLjc2NzA5MjExIEEgNy45NjcxMjI1LDcuOTY3MTIyNSAwIDAgMCAyOS43NzMzNzEsOC43NDE1NDUgNy45NjcxMjI1LDcuOTY3MTIyNSAwIDAgMCAzNy43NDQ2MDUsMTYuNzAxMTA3IDcuOTY3MTIyNSw3Ljk2NzEyMjUgMCAwIDAgNDUuNzA3Nzg4LDguNzMzODk4IFYgOC43MTg2MDggQSA3Ljk2NzEyMjUsNy45NjcxMjI1IDAgMCAwIDM3LjcyOTMxMiwwLjc2NzA5MjExIFogTSAxMS40NDY5ODIsMTkuMTY5NTUzIGMgLTEuNDAwMDYyLDAuMDA4NCAtMi44MjM0ODYyLDAuMDg1OTkgLTQuMTU4NDg1NywwLjQyMjYxIC0wLjg3OTU5MDUsMC4yMjI2OTQgLTEuNzMxNTQ0OSwwLjU4OTIzNCAtMi4yODQxMDg2LDEuMTU5NTYyIC0wLjY5Mzk1NzMsMC43MTQ2OSAtMC43ODMwNTE2LDEuNjgzMzc1IC0wLjQ0NDc0NjMsMi41MTA3MDggMC4zMDI3Mzc4LDAuNzI4OTMyIDEuMTE2NDEyLDEuMjc1OTM0IDIuMDIyODkzNiwxLjU4ODYxMiAxLjk1MDAxNzUsMC42NjgwNzkgNC4xMTc0NTUsMC44MDk2MTIgNi4xNjgwOTYsMS4yMzAzOTkgMC4zNzgyMDcsMC4wOTI1NyAwLjc5NjU1NiwwLjE5NDQ5OCAxLjAzMDc2NiwwLjQ1Mjc5NiAwLjI0Mjg4NSwwLjMwNjg1MiAwLjA5ODcxLDAuNzI5OTg2IC0wLjI5OTQ0NiwwLjkyMjkwMSAtMC42NjYyMDQsMC4zMzg1NzIgLTEuNTE3MDY3LDAuMzQxMjg5IC0yLjI5MjU2LDAuMzI5NjM2IC0wLjcwODcwOSwtMC4wMjkxMyAtMS40ODYwMjQ3LC0wLjA4ODc4IC0yLjA0OTg2MzQsLTAuNDQzNTQgLTAuNDE0NjM4MiwtMC4yNTUwNjEgLTAuNDg3MjUzLC0wLjg2OTI3OCAtMC4zOTQ0MzQzLC0xLjA2MjE2MSBsIC00LjU3MTQzNzQsNC4xM2UtNCBjIC0wLjAxMjE0NCwwLjY5NTkxNyAwLjEyMzA1MjgsMS40MjIxNTcgMC42MzMxMTA4LDIuMDE5Njc0IDAuNDI1OTE2OCwwLjUxMDEyNCAxLjExMzg1NjEsMC44Njk0NDMgMS44NTQ2NTUyLDEuMDg2MzEgMS4xODIzMjc0LDAuMzQ3NjM1IDIuNDYzMzM5NywwLjQ1MjQ3IDMuNzI0NjA2MSwwLjQ4NDE5MSAxLjcxMTQ2OCwwLjAyOTEzIDMuNDU2MDg2LC0wLjAyMTcyIDUuMDk5ODk1LC0wLjQxMDEzMyAwLjk3OTM0OSwtMC4yMzgyMzEgMS45NDIzMTEsLTAuNjI0Mjc4IDIuNTY5NDczLC0xLjI1MDkyNyAxLjExMzc5OCwtMS4xMTc5OTggMC44NTE2NDMsLTIuODg4NTk5IC0wLjYyOTA4NiwtMy43NTgwMTEgLTAuNzM3MzI5LC0wLjQyOTIwMyAtMS42MjAzNjIsLTAuNjk1ODA1IC0yLjUyMDc3LC0wLjg2NzM1NyAtMS4zMTY3ODEsLTAuMjczMTg4IC0yLjY1NzcyNCwtMC40NzI5NzcgLTMuOTkxODU1LC0wLjY5MzA4MSAtMC40Njg0MjEsLTAuMDkxMjcgLTAuOTYzNzY0MSwtMC4xNzE4MyAtMS4zNTc1ODY3LC0wLjM5MzIyOSAtMC40MTIwMzQ3LC0wLjIyMTM5OSAtMC40NDUxOTg4LC0wLjc0MjUyMSAtMC4wMjUzNTUsLTAuOTcwMzkzIDAuNTQzMDIwNywtMC4zMDYyMDMgMS4yNjY1MTQ3LC0wLjMwNDAzNSAxLjkxNjIzNzcsLTAuMzA0NjgxIDAuNjg1MjgsMC4wMTE2NSAxLjQzMDQ3NiwwLjA1NDgzIDEuOTk0MzE1LDAuMzc1OTIxIDAuMzE1NzUsMC4xNzY3MyAwLjQ0MjQ4NSwwLjQ3MzQ0MyAwLjQ0NTk1NSwwLjc1ODI4MyBsIDQuMzQ0ODM3LC0wLjAxMDA0IGMgLTAuMDE3MzQsLTAuNTUwOTI1IC0wLjExODczMSwtMS4xMjMxMjMgLTAuNTIxMjI3LC0xLjU5ODI4OSAtMC40NjY2ODYsLTAuNTg1MjE4IC0xLjI4NzQ3NywtMC45NTQwNTIgLTIuMTMyMzcsLTEuMTY5NjI1IC0xLjMyNTQ1NywtMC4zMzUzMzQgLTIuNzQxMDAyLC0wLjQwNDA2MSAtNC4xMzE1MTUsLTAuNDEwNTM1IHogbSA5LjQyNTgxNywwLjMyODgzMSAtMC4wMDE5LDEwLjM4MTMyIDEyLjY3MDI1Niw0LjEyZS00IC0wLjAwMTEsLTIuMjYzMTc4IEggMjUuNTE4MTU3IFYgMjUuNjAxNjkgaCA3LjE1NDU5MiB2IC0yLjIxMjQ2NSBoIC03LjE1NDU5MiBsIC0wLjAwMTYsLTEuNjUyNjA3IDcuNzM0MTY3LC0wLjAwMiAtMC4wMDQ0LC0yLjIzNjIxMyB6IG0gMjAuODc0OTMyLDAuMDAzNiBjIDAsMCAtMy45MTQ5MSwwLjAwMTIgLTUuODcxODY4LDAuMDAxMiBsIC04LjI1ZS00LDEwLjM4MjEyNSA0LjQ0ODI3NCw0LjEyZS00IC0wLjAwMjgsLTYuOTg2MzUxIDYuMDkzMjM1LDYuOTgwNzE2IDYuMTA0OTA1LDAuMDA1NiAtMC4wMDE2LC0xMC4zODI1MjcgLTQuNDUxODk3LDcuOTdlLTQgMC4wMDUyLDYuOTM2NDQzIHogbSAxOC43MDI3MTMsMC4wMTczMSBjIDAsMCAtNC43OTUxMzUsNi45MjU3NTcgLTcuMjA0ODk5LDEwLjM4MzMzMiBsIDQuNjY5MjM5LDQuMTJlLTQgMS4xMjAxMTgsLTEuODczMTY5IGggNy4yMTQ1NiBsIDEuMDQ1MjU2LDEuODczOTc0IDUuMTg2NDM0LC03Ljk2ZS00IC02Ljg3Mjg0OCwtMTAuMzgyMTI1IHogbSAyLjMzMzIxNCwyLjQ3ODEwNSAyLjIxNDA3NCwzLjc2MDgzIC00LjU3NjY2OSwwLjAwNjUgeiBtIC02Mi4yNjgxOTQ4OSwxMC44MTg4MSAwLjA0MDI0NTksNS42NTE3MDcgMjEuMTE4ODM3OTksLTAuMDc1MjcgYyAxLjA3NzA2LDAuMjMxODQxIDEuNzAyNCwwLjkzMjk2NCAxLjQ4MjM1NSwyLjUyNjgwNyBsIC0xMi45ODk0MjcsMjIuNzM4MDcgNC4yMzEzMzUsMy45NTU2MzEgMjAuMTE4NjYyLC0zNC43OTY5MTggeiBtIDQwLjI5OTMwMjg5LDAuMDQ4MyAxOS43ODQxOTYsMzQuNjQ5MjA4IDQuMzcyMjA1LC0zLjkzMDI3NSAtMTMuMTQwMzYsLTIyLjY3ODQ3MiBjIC0wLjIyMDExLC0xLjU5ODc2MyAwLjQwNTQ0NCwtMi4zMDc5NjMgMS40ODI3NTksLTIuNTQwNDkxIGwgMjEuMTIzMjY0LDAuMDc1MjcgLTAuMDA1NiwtNS41NTc5MjggeiBtIC0zLjMzNzgxNCw1LjczMzgxNCAtMTguNTUyOTkyLDMxLjg0NTQ5MSA0LjkyODAzOCwyLjQwMTYzNSAxMi4zODAwNjUsLTIwLjkyNDAzNSBjIDAuNDI2NTIyLC0wLjM0ODkyMyAwLjg1ODQ5NywtMC41MzQ4NDcgMS4yOTA3NzIsLTAuNTUyMjEyIDAuNDU1MzI1LC0wLjAxNzQ0IDAuOTE2NjU1LDAuMTUxMDA0IDEuMzc3NzA5LDAuNTExNTU4IGwgMTIuMzUxNDg3LDIwLjk4ODAzMyA1LjA4MzM5OCwtMi42NTE1OCB6IgogICAgIGlkPSJwYXRoNDctNSIKICAgICBpbmtzY2FwZTpjb25uZWN0b3ItY3VydmF0dXJlPSIwIiAvPgogIDxnCiAgICAgaWQ9IiMwMDAwMDBmZi0yIgogICAgIHRyYW5zZm9ybT0ibWF0cml4KDAuMzE1NzA2MTEsMCwwLDAuMjM1NjA3NzQsLTM5MS40OTY5OCwtMTAuNjAxMTI2KSIKICAgICBzdHlsZT0iZmlsbDojMzlBOTAwO2ZpbGwtb3BhY2l0eToxIiAvPgo8L3N2Zz4K';

const extractDocNota = (rawMeta) => {
    if (!rawMeta) return '';
    try {
        const obj = typeof rawMeta === 'string' ? JSON.parse(rawMeta) : rawMeta;
        if (obj && typeof obj === 'object') {
            return String(obj.description ?? obj.nota_adicional ?? obj.nota ?? obj.notes ?? '').trim();
        }
    } catch (_) {}
    return '';
};

const formatIdentificacionExpediente = (exp) => {
    if (!exp) return '';
    if (exp.is_virtual_note && exp.virtual_identificacion) {
        return exp.virtual_identificacion;
    }
    const cleanTitle = String(exp.title || '').trim();
    const normTitle = cleanTitle.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const hasRealTitle = Boolean(cleanTitle) && normTitle !== 'sin titulo';
    let metaObj = {};
    if (exp.metadata_values) {
        try {
            metaObj = typeof exp.metadata_values === 'string' ? JSON.parse(exp.metadata_values) : exp.metadata_values;
        } catch (_) {}
    }
    const orderedKeys = [
        'valor1', 'valor2', 'valor3', 'valor4', 'valor5', 'valor6', 'valor7', 'valor8',
        ...Object.keys(metaObj).filter(k => !/^valor[1-8]$/.test(k))
    ];
    const seen = new Set();
    const vals = [];
    for (const k of orderedKeys) {
        if (seen.has(k) || INTERNAL_HOJA_KEYS.has(k)) continue;
        seen.add(k);
        const v = metaObj[k];
        if ((typeof v === 'string' || typeof v === 'number') && String(v).trim() !== '') {
            const sv = String(v).trim();
            if (!cleanTitle.toUpperCase().includes(sv.toUpperCase())) {
                vals.push(sv);
            }
        }
    }
    const metaJoined = vals.join(', ');
    if (hasRealTitle && metaJoined) return `${cleanTitle} - ${metaJoined}`;
    return hasRealTitle ? cleanTitle : (metaJoined || exp.expediente_code || `ID-${exp.id}`);
};

const parseFolioRange = (rawFolios, fallbackPages = 1, fallbackStart = 1) => {
    const str = String(rawFolios || '').trim();
    const mRange = str.match(/^(\d+)\s*(?:[-–—]|al?|hasta)\s*(\d+)$/i);
    if (mRange) {
        const s = Math.max(1, parseInt(mRange[1], 10));
        const e = Math.max(s, parseInt(mRange[2], 10));
        return { start: s, end: e, pages: e - s + 1, formatted: `${s} - ${e}` };
    }
    const mSingle = str.match(/^(\d+)$/);
    if (mSingle) {
        const s = Math.max(1, parseInt(mSingle[1], 10));
        return { start: s, end: s, pages: 1, formatted: `${s} - ${s}` };
    }
    const p = Math.max(1, parseInt(fallbackPages, 10) || 1);
    const s = Math.max(1, fallbackStart);
    const e = s + p - 1;
    return { start: s, end: e, pages: p, formatted: `${s} - ${e}` };
};

function HojaControl() {
    const storedUser = useMemo(() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); }
        catch { return {}; }
    }, []);

    // Estado de Bandeja Automática por Usuario, Serie/Subserie y Nota Adicional
    const [inboxLoading, setInboxLoading] = useState(true);
    const [canPickUser, setCanPickUser] = useState(false);
    const [isAdmin, setIsAdmin] = useState(storedUser.role === 'admin' || storedUser.role === 'superadmin');
    const [usersList, setUsersList] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState(String(storedUser.id || ''));
    const [targetUserInfo, setTargetUserInfo] = useState({ id: storedUser.id, full_name: storedUser.full_name || 'Mi Usuario' });
    const [seriesAsignadas, setSeriesAsignadas] = useState([]);
    const [selectedSubserie, setSelectedSubserie] = useState('all');
    const [noteSplitMode, setNoteSplitMode] = useState('auto'); // 'auto' (Bienestar por Programa) | 'exacta' | 'programa' | 'none'
    const [includeAuthorLabel, setIncludeAuthorLabel] = useState(true);
    const [inboxExpedientes, setInboxExpedientes] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');

    // Estado del Expediente / Sub-Carpeta Seleccionada y Edición de Folios
    const [selectedExp, setSelectedExp] = useState(null);
    const [rawExpDocs, setRawExpDocs] = useState([]);
    const [docScope, setDocScope] = useState('user');
    const [cascadeFolios, setCascadeFolios] = useState(true);
    const [documentos, setDocumentos] = useState([]);
    const [loadingExp, setLoadingExp] = useState(false);
    const [generandoPDF, setGenerandoPDF] = useState(false);
    const [descargandoRotulo, setDescargandoRotulo] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [mensajeEstado, setMensajeEstado] = useState({ type: '', text: '' });

    // Campos de Metadatos de Hoja de Control GD-F-003
    const [responsable, setResponsable] = useState('');
    const [formSede, setFormSede] = useState('');
    const [formCodSede, setFormCodSede] = useState('');
    const [formUnidad, setFormUnidad] = useState('');
    const [formCodUnidad, setFormCodUnidad] = useState('');
    const [formOficina, setFormOficina] = useState('');
    const [formCodOficina, setFormCodOficina] = useState('');

    const templateRef = useRef(null);

    const getAuthHeaders = () => {
        const token = localStorage.getItem('token');
        return token ? { Authorization: `Bearer ${token}` } : {};
    };

    const extractDateISO = (val) => {
        if (!val) return '';
        const str = String(val).trim();
        const matchISO = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (matchISO) {
            return `${matchISO[1]}-${matchISO[2].padStart(2, '0')}-${matchISO[3].padStart(2, '0')}`;
        }
        const matchCol = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
        if (matchCol) {
            return `${matchCol[3]}-${matchCol[2].padStart(2, '0')}-${matchCol[1].padStart(2, '0')}`;
        }
        const d = new Date(str);
        if (!isNaN(d.getTime())) {
            return d.toISOString().split('T')[0];
        }
        return '';
    };

    const loadMisExpedientes = async (opts = {}) => {
        const uid = opts.userId !== undefined ? opts.userId : selectedUserId;
        const sub = opts.subserie !== undefined ? opts.subserie : selectedSubserie;
        const nSplit = opts.noteSplit !== undefined ? opts.noteSplit : noteSplitMode;
        const incAuth = opts.includeAuthor !== undefined ? opts.includeAuthor : includeAuthorLabel;
        setInboxLoading(true);
        try {
            const params = new URLSearchParams();
            if (uid) params.set('user_id', uid);
            if (sub && sub !== 'all') params.set('subserie', sub);
            params.set('note_split', nSplit);
            params.set('include_author_label', incAuth ? '1' : '0');
            const res = await axios.get(`/api/expedientes/mis-expedientes-hoja-control?${params.toString()}`, {
                headers: getAuthHeaders()
            });
            const d = res.data || {};
            setCanPickUser(Boolean(d.can_pick_user));
            setIsAdmin(Boolean(d.is_admin));
            setUsersList(Array.isArray(d.users_list) ? d.users_list : []);
            if (d.target_user) setTargetUserInfo(d.target_user);
            if (sub === 'all' || seriesAsignadas.length === 0) {
                setSeriesAsignadas(Array.isArray(d.series_asignadas) ? d.series_asignadas : []);
            }
            setInboxExpedientes(Array.isArray(d.expedientes) ? d.expedientes : []);
        } catch (err) {
            console.error('Error cargando bandeja de Hoja de Control:', err);
        } finally {
            setInboxLoading(false);
        }
    };

    useEffect(() => {
        loadMisExpedientes({
            userId: selectedUserId,
            subserie: selectedSubserie,
            noteSplit: noteSplitMode,
            includeAuthor: includeAuthorLabel
        });
    }, [selectedUserId, selectedSubserie, noteSplitMode, includeAuthorLabel]);

    const filteredExpedientes = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return inboxExpedientes;
        return inboxExpedientes.filter((exp) => {
            const ident = formatIdentificacionExpediente(exp).toLowerCase();
            const code = String(exp.expediente_code || '').toLowerCase();
            const sub = String(exp.subserie || exp.subseries_name || exp.series_name || '').toLowerCase();
            const note = String(exp.note_label || '').toLowerCase();
            const author = String(exp.author_name || '').toLowerCase();
            return ident.includes(q) || code.includes(q) || sub.includes(q) || note.includes(q) || author.includes(q) || `id-${exp.id}`.includes(q);
        });
    }, [inboxExpedientes, searchTerm]);

    // Construcción de filas documentales con pre-cálculo de folios (1..N dentro de la carpeta o Nota Adicional)
    const buildDocumentRows = (allDocs, expDetail, scopeMode) => {
        let docs = allDocs;
        if (expDetail?.is_virtual_note && Array.isArray(expDetail.doc_ids) && expDetail.doc_ids.length > 0) {
            // Sub-carpeta separada por Usuaria + Nota Adicional (ej. Bienestar al Aprendiz)
            const allowedIds = new Set(expDetail.doc_ids.map(Number));
            docs = allDocs.filter(d => allowedIds.has(Number(d.id)));
        } else {
            const targetUid = selectedUserId && selectedUserId !== 'all' ? Number(selectedUserId) : Number(storedUser.id);
            if (scopeMode === 'user' && selectedUserId !== 'all') {
                const ownDocs = allDocs.filter(d => Number(d.user_id) === targetUid);
                docs = ownDocs.length > 0 ? ownDocs : (isAdmin ? allDocs : []);
            }
        }

        let metaObj = {};
        if (expDetail?.metadata_values) {
            try {
                metaObj = typeof expDetail.metadata_values === 'string'
                    ? JSON.parse(expDetail.metadata_values)
                    : expDetail.metadata_values;
            } catch (_) {}
        }

        const savedDocsMap = {};
        if (Array.isArray(metaObj.hoja_control_documentos)) {
            metaObj.hoja_control_documentos.forEach(sd => {
                if (sd && sd.id) savedDocsMap[sd.id] = sd;
            });
        }

        let cursor = 1;
        return docs.map((d) => {
            const saved = savedDocsMap[d.id] || {};
            const rawDate = saved.fecha || d.document_date || d.created_at || d.load_date;
            const rawCustomFolios = d.custom_folios || saved.folios || '';
            const parsed = parseFolioRange(rawCustomFolios, d.page_count || 1, cursor);
            cursor = Math.max(cursor, parsed.end + 1);
            const notaDoc = extractDocNota(d.metadata_values);

            return {
                id: d.id,
                user_id: d.user_id,
                author_name: d.author_name || '',
                filename: d.filename || '',
                fecha: extractDateISO(rawDate),
                tipo: saved.tipo || d.typology_name || d.filename || '',
                nota_adicional: notaDoc,
                soporte: saved.soporte || d.origen || 'ELECTRONICO',
                num_folios: parsed.pages,
                folios: parsed.formatted,
                obs: d.hoja_control_obs || saved.obs || expDetail.expediente_code || ''
            };
        });
    };

    const handleSelectExpediente = async (exp) => {
        setLoadingExp(true);
        setMensajeEstado({ type: '', text: '' });
        try {
            const [expRes, docsRes] = await Promise.all([
                axios.get(`/api/expedientes/detail/${exp.id}`, { headers: getAuthHeaders() }),
                axios.get(`/api/documents/expediente/${exp.id}`, { headers: getAuthHeaders() })
            ]);
            const expDetailRaw = expRes.data.data;
            const rawDocs = docsRes.data.data || [];
            const resolvedId = expDetailRaw?.id ?? expDetailRaw?.expediente_id ?? exp.id;

            // Preservar contexto virtual si es una carpeta separada por Nota Adicional (Bienestar al Aprendiz)
            const expDetail = exp.is_virtual_note
                ? {
                    ...expDetailRaw,
                    id: resolvedId,
                    is_virtual_note: true,
                    virtual_key: exp.virtual_key,
                    note_key: exp.note_key,
                    note_label: exp.note_label,
                    author_user_id: exp.author_user_id,
                    author_name: exp.author_name,
                    responsable_saved: exp.responsable_saved,
                    doc_ids: exp.doc_ids,
                    virtual_identificacion: exp.title
                }
                : { ...expDetailRaw, id: resolvedId };

            let metaObj = {};
            if (expDetailRaw.metadata_values) {
                try {
                    metaObj = typeof expDetailRaw.metadata_values === 'string'
                        ? JSON.parse(expDetailRaw.metadata_values)
                        : expDetailRaw.metadata_values;
                } catch (_) {}
            }

            const initialScope = (!exp.is_virtual_note && selectedUserId === 'all') ? 'all' : 'user';
            const builtRows = buildDocumentRows(rawDocs, expDetail, initialScope);

            if (!isAdmin && builtRows.length === 0) {
                setMensajeEstado({
                    type: 'error',
                    text: 'Usted aún no tiene documentos cargados en esta carpeta.'
                });
                setLoadingExp(false);
                return;
            }

            setSelectedExp(expDetail);
            setRawExpDocs(rawDocs);
            setDocScope(initialScope);
            setDocumentos(builtRows);

            const defaultResp = exp.is_virtual_note
                ? (exp.responsable_saved || exp.author_name || storedUser.full_name || '')
                : (metaObj.responsable_hoja_control
                    || (targetUserInfo?.id !== 'all' ? targetUserInfo?.full_name : '')
                    || storedUser.full_name
                    || '');
            setResponsable(defaultResp);
            setFormSede(expDetail.regional_name || expDetail.regional || 'REGIONAL SANTANDER');
            setFormCodSede(metaObj.regional_code || expDetail.regional_code || '68');
            setFormUnidad(expDetail.center_name || expDetail.centro || 'CENTRO INDUSTRIAL DE MANTENIMIENTO INTEGRAL');
            setFormCodUnidad(metaObj.center_code || ((expDetail.regional_code && expDetail.center_code) ? `${expDetail.regional_code}.${expDetail.center_code}` : '68.9224'));
            setFormOficina(expDetail.subsection_name || expDetail.section_name || expDetail.dependencia || '');

            let oficinaCode = metaObj.subsection_code || expDetail.subsection_code || metaObj.section_code || expDetail.section_code || '';
            if (oficinaCode && expDetail.regional_code && !String(oficinaCode).startsWith(String(expDetail.regional_code))) {
                oficinaCode = `${expDetail.regional_code}.${oficinaCode}`;
            } else if (!oficinaCode && expDetail.regional_code && expDetail.center_code) {
                oficinaCode = `${expDetail.regional_code}.${expDetail.center_code}`;
            }
            setFormCodOficina(oficinaCode);
        } catch (err) {
            console.error(err);
            setMensajeEstado({ type: 'error', text: 'Error al cargar los documentos de la Hoja de Control.' });
        } finally {
            setLoadingExp(false);
        }
    };

    const handleToggleScope = (newScope) => {
        if (!selectedExp) return;
        setDocScope(newScope);
        setDocumentos(buildDocumentRows(rawExpDocs, selectedExp, newScope));
    };

    const autonumerarFoliosConsecutivos = (baseDocs = documentos, fromIndex = 0) => {
        const next = baseDocs.map(d => ({ ...d }));
        let cursor = 1;
        if (fromIndex > 0 && next[fromIndex - 1]) {
            const prev = parseFolioRange(next[fromIndex - 1].folios, next[fromIndex - 1].num_folios, 1);
            cursor = prev.end + 1;
        }
        for (let i = fromIndex; i < next.length; i++) {
            const pages = Math.max(1, parseInt(next[i].num_folios, 10) || 1);
            const start = cursor;
            const end = start + pages - 1;
            next[i].num_folios = pages;
            next[i].folios = `${start} - ${end}`;
            cursor = end + 1;
        }
        setDocumentos(next);
    };

    const addEmptyDocumentRow = () => {
        let nextStart = 1;
        if (documentos.length > 0) {
            const last = documentos[documentos.length - 1];
            const parsedLast = parseFolioRange(last.folios, last.num_folios, 1);
            nextStart = parsedLast.end + 1;
        }
        setDocumentos([
            ...documentos,
            {
                id: Date.now(),
                fecha: new Date().toISOString().slice(0, 10),
                tipo: '',
                nota_adicional: selectedExp?.is_virtual_note && selectedExp.note_key !== 'SIN_NOTA_ADICIONAL' ? (selectedExp.note_label || '') : '',
                soporte: 'ELECTRONICO',
                num_folios: 1,
                folios: `${nextStart} - ${nextStart}`,
                obs: selectedExp?.expediente_code || '',
                isManuallyAdded: true
            }
        ]);
    };

    const updateDocField = (idx, field, value) => {
        const next = documentos.map(d => ({ ...d }));
        next[idx][field] = value;

        if (field === 'num_folios') {
            const pages = Math.max(1, parseInt(value, 10) || 1);
            next[idx].num_folios = value === '' ? '' : pages;
            if (value !== '') {
                let start = 1;
                if (idx > 0) {
                    const prev = parseFolioRange(next[idx - 1].folios, next[idx - 1].num_folios, 1);
                    start = prev.end + 1;
                } else {
                    const cur = parseFolioRange(next[0].folios, pages, 1);
                    start = cur.start;
                }
                const end = start + pages - 1;
                next[idx].folios = `${start} - ${end}`;
                if (cascadeFolios) {
                    let cursor = end + 1;
                    for (let j = idx + 1; j < next.length; j++) {
                        const pJ = Math.max(1, parseInt(next[j].num_folios, 10) || 1);
                        next[j].folios = `${cursor} - ${cursor + pJ - 1}`;
                        cursor += pJ;
                    }
                }
            }
        } else if (field === 'folios') {
            const mRange = String(value || '').trim().match(/^(\d+)\s*(?:[-–—]|al?|hasta)\s*(\d+)$/i);
            const mSingle = !mRange ? String(value || '').trim().match(/^(\d+)$/) : null;
            if (mRange) {
                const s = parseInt(mRange[1], 10);
                const e = parseInt(mRange[2], 10);
                if (e >= s && s >= 1) {
                    next[idx].num_folios = e - s + 1;
                    if (cascadeFolios) {
                        let cursor = e + 1;
                        for (let j = idx + 1; j < next.length; j++) {
                            const pJ = Math.max(1, parseInt(next[j].num_folios, 10) || 1);
                            next[j].folios = `${cursor} - ${cursor + pJ - 1}`;
                            cursor += pJ;
                        }
                    }
                }
            } else if (mSingle) {
                const s = parseInt(mSingle[1], 10);
                if (s >= 1) next[idx].num_folios = 1;
            }
        }

        setDocumentos(next);
    };

    const removeDocRow = (idx) => {
        const filtered = documentos.filter((_, i) => i !== idx);
        if (cascadeFolios && filtered.length > 0) {
            autonumerarFoliosConsecutivos(filtered, 0);
        } else {
            setDocumentos(filtered);
        }
    };

    const resumenFolios = useMemo(() => {
        let maxFolio = 0;
        let sumPages = 0;
        for (const d of documentos) {
            const parsed = parseFolioRange(d.folios, d.num_folios, 1);
            sumPages += parsed.pages;
            if (parsed.end > maxFolio) maxFolio = parsed.end;
        }
        const total = Math.max(sumPages, maxFolio);
        const carpetasEst = Math.max(1, Math.ceil((total || 1) / 200));
        return { totalFolios: total, sumPages, carpetasEst };
    }, [documentos]);

    const guardarHojaControl = async (silent = false) => {
        if (!selectedExp) return false;
        const expId = selectedExp.id ?? selectedExp.expediente_id;
        if (!expId) {
            setMensajeEstado({
                type: 'error',
                text: 'No se pudo identificar el ID del expediente. Por favor recargue la carpeta e intente nuevamente.'
            });
            return false;
        }
        setGuardando(true);
        if (!silent) setMensajeEstado({ type: '', text: '' });
        try {
            const res = await axios.post(`/api/expedientes/hoja-control/${expId}`, {
                regional_name: formSede,
                regional_code: formCodSede,
                center_name: formUnidad,
                center_code: formCodUnidad,
                section_name: formOficina,
                section_code: formCodOficina,
                responsable: responsable,
                documentos: documentos,
                virtual_key: selectedExp.virtual_key || null,
                note_key: selectedExp.note_key || null,
                note_label: selectedExp.note_label || null,
                author_user_id: selectedExp.author_user_id || null
            }, { headers: getAuthHeaders() });

            if (!silent) {
                setMensajeEstado({
                    type: 'success',
                    text: res.data.message || 'Folios, Notas Adicionales y Hoja de Control guardados y sincronizados con FUID (GD-F-004) y Rótulos (GD-F-017).'
                });
            }
            loadMisExpedientes();
            return true;
        } catch (err) {
            console.error('Error guardando Hoja de Control:', err);
            setMensajeEstado({
                type: 'error',
                text: err.response?.data?.error || 'Error al guardar los folios de la Hoja de Control.'
            });
            return false;
        } finally {
            setGuardando(false);
        }
    };

    const descargarRotuloCarpeta = async () => {
        if (!selectedExp) return;
        const expId = selectedExp.id ?? selectedExp.expediente_id;
        if (!expId) {
            setMensajeEstado({
                type: 'error',
                text: 'No se pudo identificar el ID del expediente para generar el rótulo.'
            });
            return;
        }
        setDescargandoRotulo(true);
        try {
            await guardarHojaControl(true);
            const params = new URLSearchParams();
            params.set('expediente_id', String(expId));
            params.set('note_split', noteSplitMode);
            params.set('include_author_label', includeAuthorLabel ? '1' : '0');
            if (selectedExp.virtual_key) {
                params.set('virtual_key', selectedExp.virtual_key);
                if (selectedExp.author_user_id) params.set('user_id', String(selectedExp.author_user_id));
            }

            const dsRes = await axios.get(`/api/rotulos/dataset?${params.toString()}`, {
                headers: getAuthHeaders()
            });
            const labels = dsRes.data?.folder_labels || [];
            if (labels.length === 0) {
                setMensajeEstado({ type: 'error', text: 'No se pudo construir el rótulo para esta carpeta.' });
                return;
            }
            const expRes = await axios.post('/api/rotulos/export', {
                format: 'gdf017',
                output: 'pdf',
                per_page: 4,
                items: labels
            }, {
                headers: getAuthHeaders(),
                responseType: 'blob'
            });
            const slug = (selectedExp.note_key || selectedExp.expediente_code || expId).toString().slice(0, 35);
            const url = window.URL.createObjectURL(new Blob([expRes.data], { type: 'application/pdf' }));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Rotulo_Carpeta_GDF017_${slug}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            setMensajeEstado({
                type: 'success',
                text: `Rótulo de Carpeta GD-F-017 v04 descargado (${labels.length} carpeta(s), formato 4 por hoja listo para recortar).`
            });
        } catch (err) {
            console.error('Error descargando rótulo GD-F-017:', err);
            setMensajeEstado({ type: 'error', text: 'Error al generar el rótulo de carpeta GD-F-017.' });
        } finally {
            setDescargandoRotulo(false);
        }
    };

    const generarPDF = async () => {
        if (!selectedExp) return;
        setGenerandoPDF(true);
        if (templateRef.current) {
            templateRef.current.style.display = 'block';
        }

        const slug = selectedExp.is_virtual_note
            ? `${selectedExp.note_key || 'Nota'}_${(selectedExp.author_name || '').split(' ')[0] || selectedExp.id}`
            : (selectedExp.expediente_code || `ID_${selectedExp.id}`);

        const opt = {
            margin: [10, 10, 10, 10],
            filename: `Hoja_Control_GDF003_${slug}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true },
            jsPDF: { unit: 'mm', format: 'letter', orientation: 'portrait' }
        };

        try {
            const mod = await import('html2pdf.js');
            const html2pdf = mod.default || mod;
            await html2pdf().set(opt).from(templateRef.current).save();
        } catch (err) {
            console.error('Error generating PDF', err);
            alert('Hubo un error al generar el PDF de la Hoja de Control.');
        } finally {
            if (templateRef.current) {
                templateRef.current.style.display = 'none';
            }
            setGenerandoPDF(false);
        }
    };

    const totalAssignedDocs = useMemo(
        () => seriesAsignadas.reduce((acc, s) => acc + Number(s.doc_count || 0), 0),
        [seriesAsignadas]
    );

    const hasVirtualNoteItems = useMemo(
        () => inboxExpedientes.some(e => e.is_virtual_note),
        [inboxExpedientes]
    );

    return (
        <div className="space-y-6">
            <style>{`
                .pdf-table { width: 100%; border-collapse: collapse; font-size: 10px; font-family: "Arial", sans-serif; color: black; }
                .pdf-table th, .pdf-table td { border: 1px solid black; padding: 3px 4px; vertical-align: middle; line-height: 1.2; }
                .pdf-bold { font-weight: bold; }
                .pdf-center { text-align: center; }
            `}</style>

            {/* =========================================================================
                VISTA 1: BANDEJA AUTOMÁTICA POR USUARIA, SERIE ASIGNADA Y NOTA ADICIONAL
               ========================================================================= */}
            {!selectedExp && (
                <div className="space-y-5">
                    <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
                        <div className="flex flex-wrap justify-between items-start gap-4 mb-4">
                            <div>
                                <h2 className="text-lg sm:text-xl font-extrabold flex items-center gap-2 text-[#0C2146] m-0">
                                    <FileText size={22} className="text-[#003893]" />
                                    Hoja de Control GD-F-003 v04 · Mis Series y Carpetas Cargadas
                                </h2>
                                <p className="text-slate-500 text-xs sm:text-sm mt-1 mb-0">
                                    Muestra estrictamente lo que cada usuaria cargó en su Serie/Subserie asignada, separando automáticamente por <strong>Nota Adicional</strong> en Bienestar al Aprendiz.
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {canPickUser ? (
                                    <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                                        <Users size={15} className="text-[#003893]" />
                                        <span className="text-xs font-bold text-slate-600">Usuaria:</span>
                                        <select
                                            value={selectedUserId}
                                            onChange={(e) => {
                                                setSelectedUserId(e.target.value);
                                                setSelectedSubserie('all');
                                            }}
                                            className="text-xs font-bold text-[#0C2146] bg-transparent outline-none cursor-pointer max-w-[240px]"
                                        >
                                            {isAdmin && <option value="all">Todas las usuarias (Separado por persona)</option>}
                                            {usersList.map((u) => (
                                                <option key={u.id} value={String(u.id)}>
                                                    {u.full_name} {u.docs_count !== undefined ? `(${u.docs_count} docs)` : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                ) : (
                                    <div className="inline-flex items-center gap-2 bg-[#EFF6FF] border border-blue-200 text-[#003893] px-3 py-1.5 rounded-lg text-xs font-bold">
                                        <Users size={14} />
                                        <span>Responsable: {targetUserInfo?.full_name || storedUser.full_name}</span>
                                    </div>
                                )}

                                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                                    <StickyNote size={14} className="text-[#0EA5E9]" />
                                    <select
                                        value={noteSplitMode}
                                        onChange={(e) => setNoteSplitMode(e.target.value)}
                                        className="text-xs font-bold text-[#0C2146] bg-transparent outline-none cursor-pointer"
                                        title="Modo de separación de carpetas por Nota Adicional"
                                    >
                                        <option value="auto">Bienestar: Separar por Línea / Programa</option>
                                        <option value="exacta">Separar por Nota Adicional Exacta</option>
                                        <option value="programa">Separar todas por Línea / Nota</option>
                                        <option value="none">No separar por Nota Adicional</option>
                                    </select>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => loadMisExpedientes()}
                                    disabled={inboxLoading}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                                >
                                    <RefreshCw size={14} className={inboxLoading ? 'animate-spin text-[#003893]' : 'text-[#003893]'} />
                                    Actualizar
                                </button>
                            </div>
                        </div>

                        {/* Píldoras de Series / Subseries Asignadas */}
                        <div className="mb-4">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center justify-between flex-wrap gap-2">
                                <span className="flex items-center gap-1.5">
                                    <Layers size={13} className="text-[#0EA5E9]" />
                                    Series / Subseries TRD Asignadas ({seriesAsignadas.length})
                                </span>
                                {hasVirtualNoteItems && (
                                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#003893] cursor-pointer normal-case">
                                        <input
                                            type="checkbox"
                                            checked={includeAuthorLabel}
                                            onChange={e => setIncludeAuthorLabel(e.target.checked)}
                                            className="accent-[#003893]"
                                        />
                                        Incluir nombre de la usuaria en la identificación de carpeta
                                    </label>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={() => setSelectedSubserie('all')}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 ${
                                        selectedSubserie === 'all'
                                            ? 'bg-[#0C2146] text-white border-[#0C2146] shadow-sm'
                                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    <span>Todas mis Series</span>
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                                        selectedSubserie === 'all' ? 'bg-sky-500/30 text-sky-100' : 'bg-slate-200 text-slate-700'
                                    }`}>
                                        {totalAssignedDocs} docs
                                    </span>
                                </button>

                                {seriesAsignadas.map((sr) => {
                                    const active = selectedSubserie === sr.code;
                                    return (
                                        <button
                                            key={sr.code}
                                            type="button"
                                            onClick={() => setSelectedSubserie(sr.code)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 text-left ${
                                                active
                                                    ? 'bg-[#003893] text-white border-[#003893] shadow-sm'
                                                    : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
                                            }`}
                                        >
                                            <span className="truncate max-w-[260px]" title={`${sr.code} · ${sr.name}`}>
                                                {sr.code} · {sr.name}
                                            </span>
                                            <span className={`px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap ${
                                                active ? 'bg-white/20 text-white' : 'bg-blue-50 text-[#003893]'
                                            }`}>
                                                {sr.exp_count} carp · {sr.doc_count} docs
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="relative">
                            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Filtrar por Nota Adicional (ej. Póliza, Salud Oral, Voceros), usuaria, ficha, contrato o código..."
                                className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#003893] focus:border-[#003893] outline-none"
                            />
                        </div>
                    </div>

                    {mensajeEstado.text && (
                        <div className={`p-4 rounded-xl flex items-center gap-3 border ${
                            mensajeEstado.type === 'success'
                                ? 'bg-blue-50 border-blue-200 text-blue-800'
                                : 'bg-red-50 border-red-200 text-red-800'
                        }`}>
                            {mensajeEstado.type === 'success'
                                ? <CheckCircle2 size={18} className="text-blue-600 flex-shrink-0" />
                                : <AlertCircle size={18} className="text-red-600 flex-shrink-0" />}
                            <span className="font-semibold text-xs sm:text-sm">{mensajeEstado.text}</span>
                        </div>
                    )}

                    {/* Tabla de Carpetas / Hojas de Control Cargadas por la Usuaria */}
                    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2">
                            <span className="text-xs font-extrabold text-[#0C2146] uppercase tracking-wide">
                                Hojas de Control Disponibles ({filteredExpedientes.length})
                            </span>
                            <span className="text-[11px] text-slate-500 font-medium">
                                Cada carpeta inicia su foliación en 1..N y se sincroniza con FUID (GD-F-004) y Rótulos (GD-F-017)
                            </span>
                        </div>

                        {inboxLoading || loadingExp ? (
                            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 text-xs font-semibold">
                                <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-[#003893] animate-spin" />
                                <span>{loadingExp ? 'Abriendo Hoja de Control y calculando folios...' : 'Consultando carpetas cargadas por usuaria y Nota Adicional...'}</span>
                            </div>
                        ) : filteredExpedientes.length === 0 ? (
                            <div className="py-14 px-6 text-center text-slate-500">
                                <FileText size={34} className="mx-auto mb-2 text-slate-300" />
                                <p className="font-bold text-sm text-slate-700 m-0">
                                    No se encontraron carpetas con documentos cargados para este filtro.
                                </p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto max-h-[540px]">
                                <table className="w-full text-xs sm:text-sm text-left border-collapse">
                                    <thead className="bg-slate-100 text-slate-700 text-[11px] uppercase sticky top-0 z-10">
                                        <tr>
                                            <th className="px-4 py-3 border-b">Código</th>
                                            <th className="px-4 py-3 border-b">Identificación de Carpeta / Nota Adicional</th>
                                            <th className="px-4 py-3 border-b">Serie / Subserie Asignada</th>
                                            <th className="px-3 py-3 border-b text-center">Docs</th>
                                            <th className="px-3 py-3 border-b text-center">Folios</th>
                                            <th className="px-3 py-3 border-b text-center">Fechas Extremas</th>
                                            <th className="px-4 py-3 border-b text-center">Acción</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {filteredExpedientes.map((exp) => (
                                            <tr key={exp.virtual_key || exp.id} className="hover:bg-blue-50/40 transition-colors">
                                                <td className="px-4 py-3 font-mono font-bold text-[#003893] whitespace-nowrap">
                                                    {exp.expediente_code || `ID-${exp.id}`}
                                                </td>
                                                <td className="px-4 py-3 font-semibold text-slate-800 max-w-[360px]">
                                                    <div className="truncate font-bold text-[#0C2146]" title={formatIdentificacionExpediente(exp)}>
                                                        {formatIdentificacionExpediente(exp)}
                                                    </div>
                                                    {exp.is_virtual_note && (
                                                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                                                                Nota: {exp.note_label}
                                                            </span>
                                                            {exp.author_name && (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                                                                    {exp.author_name}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-xs text-slate-600">
                                                    <span className="font-bold text-slate-700">{exp.subserie || exp.subseries_code || exp.series_code}</span>
                                                    {(exp.subseries_name || exp.series_name) && (
                                                        <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                                                            {exp.subseries_name || exp.series_name}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-3 text-center">
                                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-[#003893] border border-blue-200">
                                                        {exp.user_doc_count}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-3 text-center font-bold text-slate-700">
                                                    {exp.user_folios_count}
                                                </td>
                                                <td className="px-3 py-3 text-center text-[11px] text-slate-500 whitespace-nowrap">
                                                    {exp.fecha_inicial || '—'} {exp.fecha_final && exp.fecha_final !== exp.fecha_inicial ? `→ ${exp.fecha_final}` : ''}
                                                </td>
                                                <td className="px-4 py-3 text-center whitespace-nowrap">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSelectExpediente(exp)}
                                                        className="bg-[#003893] hover:bg-[#0C2146] text-white text-xs font-bold px-3.5 py-1.5 rounded-lg shadow-sm transition-colors cursor-pointer"
                                                    >
                                                        Editar Folios / Abrir
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* =========================================================================
                VISTA 2: EDITOR DE FOLIOS Y HOJA DE CONTROL DE LA CARPETA SELECCIONADA
               ========================================================================= */}
            {selectedExp && (
                <div className="bg-white rounded-2xl shadow-lg overflow-hidden border border-slate-200">
                    <div className="bg-gradient-to-r from-[#0C2146] via-[#003893] to-[#0369A1] p-5 text-white flex justify-between items-center flex-wrap gap-4">
                        <div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setSelectedExp(null)}
                                    className="bg-white/15 hover:bg-white/25 text-white p-1.5 rounded-lg transition-colors cursor-pointer"
                                    title="Volver a mi bandeja de carpetas"
                                >
                                    <ArrowLeft size={17} />
                                </button>
                                <h1 className="text-lg sm:text-xl font-extrabold flex items-center gap-2 m-0">
                                    <Briefcase size={20} className="text-[#38BDF8]" />
                                    Hoja de Control GD-F-003 v04 · Edición de Folios
                                </h1>
                            </div>
                            <p className="text-sky-100 text-xs sm:text-sm mt-1 mb-0 pl-9">
                                {selectedExp.is_virtual_note ? 'Carpeta por Nota Adicional: ' : 'Expediente: '}
                                <strong>{formatIdentificacionExpediente(selectedExp)}</strong>
                            </p>
                        </div>

                        <div className="flex gap-2 flex-wrap items-center">
                            <button
                                type="button"
                                onClick={() => setSelectedExp(null)}
                                className="bg-white/15 text-white hover:bg-white/25 font-bold py-2 px-3.5 rounded-lg transition-colors text-xs cursor-pointer"
                            >
                                Cambiar Carpeta
                            </button>
                            <button
                                type="button"
                                onClick={() => guardarHojaControl(false)}
                                disabled={guardando}
                                className="bg-[#0EA5E9] hover:bg-[#0284C7] text-white font-bold py-2 px-4 rounded-lg shadow transition-colors flex items-center gap-1.5 text-xs disabled:opacity-50 cursor-pointer"
                            >
                                <Save size={16} />
                                {guardando ? 'Guardando...' : 'Guardar Folios'}
                            </button>
                            <button
                                type="button"
                                onClick={descargarRotuloCarpeta}
                                disabled={descargandoRotulo}
                                className="bg-amber-400 hover:bg-amber-300 text-[#0C2146] font-extrabold py-2 px-3.5 rounded-lg shadow transition-colors flex items-center gap-1.5 text-xs disabled:opacity-50 cursor-pointer"
                                title="Guarda los folios y descarga el Rótulo de Carpeta oficial GD-F-017 v04 de esta carpeta"
                            >
                                <Tag size={15} />
                                {descargandoRotulo ? 'Generando...' : 'Rótulo Carpeta (GD-F-017)'}
                            </button>
                            <button
                                type="button"
                                onClick={generarPDF}
                                disabled={generandoPDF}
                                className="bg-white text-[#0C2146] hover:bg-sky-50 font-extrabold py-2 px-4 rounded-lg shadow transition-colors flex items-center gap-1.5 text-xs disabled:opacity-50 cursor-pointer"
                            >
                                <Download size={16} className="text-[#003893]" />
                                {generandoPDF ? 'Generando...' : 'Descargar PDF (GD-F-003)'}
                            </button>
                        </div>
                    </div>

                    <div className="p-6 space-y-7">
                        {mensajeEstado.text && (
                            <div className={`p-4 rounded-xl flex items-center gap-3 border ${
                                mensajeEstado.type === 'success'
                                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                                    : 'bg-red-50 border-red-200 text-red-800'
                            }`}>
                                {mensajeEstado.type === 'success'
                                    ? <CheckCircle2 size={20} className="text-blue-600 flex-shrink-0" />
                                    : <AlertCircle size={20} className="text-red-600 flex-shrink-0" />}
                                <span className="font-semibold text-xs sm:text-sm">{mensajeEstado.text}</span>
                            </div>
                        )}

                        {/* 1. IDENTIFICACIÓN Y METADATOS */}
                        <div>
                            <h2 className="text-base font-extrabold text-[#0C2146] mb-3 border-b border-slate-200 pb-2 flex justify-between items-center flex-wrap gap-2">
                                <span>1. Identificación Orgánica y Serie Documental</span>
                                {selectedExp.is_virtual_note && (
                                    <span className="text-[11px] font-bold text-sky-800 bg-sky-50 px-2.5 py-1 rounded-md border border-sky-200">
                                        Carpeta independiente por Nota Adicional · Usuaria: {selectedExp.author_name}
                                    </span>
                                )}
                            </h2>
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                                <div className="md:col-span-8">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Sede</label>
                                    <input type="text" value={formSede} onChange={e => setFormSede(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-xs sm:text-sm focus:ring-[#003893] outline-none" />
                                </div>
                                <div className="md:col-span-4">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Código Sede</label>
                                    <input type="text" value={formCodSede} onChange={e => setFormCodSede(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-xs sm:text-sm focus:ring-[#003893] outline-none" />
                                </div>

                                <div className="md:col-span-8">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Unidad Administrativa</label>
                                    <input type="text" value={formUnidad} onChange={e => setFormUnidad(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-xs sm:text-sm focus:ring-[#003893] outline-none" />
                                </div>
                                <div className="md:col-span-4">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Código Unidad</label>
                                    <input type="text" value={formCodUnidad} onChange={e => setFormCodUnidad(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-xs sm:text-sm focus:ring-[#003893] outline-none" />
                                </div>

                                <div className="md:col-span-8">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Oficina Productora</label>
                                    <input type="text" value={formOficina} onChange={e => setFormOficina(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-xs sm:text-sm focus:ring-[#003893] outline-none" />
                                </div>
                                <div className="md:col-span-4">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Código Oficina</label>
                                    <input type="text" value={formCodOficina} onChange={e => setFormCodOficina(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-xs sm:text-sm focus:ring-[#003893] outline-none" />
                                </div>

                                <div className="md:col-span-8">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Serie Documental</label>
                                    <input type="text" value={selectedExp.series_name || ''} readOnly className="w-full border border-slate-200 bg-slate-50 rounded-lg p-2 text-xs sm:text-sm outline-none" />
                                </div>
                                <div className="md:col-span-4">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Código Serie</label>
                                    <input type="text" value={selectedExp.series_code || ''} readOnly className="w-full border border-slate-200 bg-slate-50 rounded-lg p-2 text-xs sm:text-sm outline-none" />
                                </div>

                                <div className="md:col-span-8">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Subserie</label>
                                    <input type="text" value={selectedExp.subseries_name || ''} readOnly className="w-full border border-slate-200 bg-slate-50 rounded-lg p-2 text-xs sm:text-sm outline-none" />
                                </div>
                                <div className="md:col-span-4">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Código Subserie</label>
                                    <input type="text" value={selectedExp.subseries_code || selectedExp.subserie || ''} readOnly className="w-full border border-slate-200 bg-slate-50 rounded-lg p-2 text-xs sm:text-sm outline-none" />
                                </div>

                                <div className="md:col-span-12">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                        Identificación del Expediente / Carpeta (Editable si desea personalizar el título impreso)
                                    </label>
                                    <input
                                        type="text"
                                        value={formatIdentificacionExpediente(selectedExp)}
                                        onChange={(e) => setSelectedExp(prev => ({ ...prev, is_virtual_note: true, virtual_identificacion: e.target.value }))}
                                        className="w-full border border-blue-200 rounded-lg p-2 text-xs sm:text-sm font-bold text-[#003893] bg-blue-50/70 outline-none focus:border-[#003893]"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* 2. REGISTRO Y EDICIÓN DE FOLIOS Y NOTA ADICIONAL */}
                        <div>
                            <div className="flex flex-wrap justify-between items-center gap-3 mb-3 border-b border-slate-200 pb-3">
                                <div>
                                    <h2 className="text-base font-extrabold text-[#0C2146] m-0">
                                        2. Registro de Tipos Documentales, Nota Adicional y Folios
                                    </h2>
                                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                                        <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold">
                                            Tipos documentales: {documentos.length}
                                        </span>
                                        <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-[#003893] border border-blue-200 font-extrabold">
                                            Total Folios: {resumenFolios.totalFolios}
                                        </span>
                                        <span className="px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 font-bold">
                                            Carpetas est. (base 200 folios): {resumenFolios.carpetasEst}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    {isAdmin && !selectedExp.is_virtual_note && selectedUserId !== 'all' && (
                                        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-xs font-bold">
                                            <button
                                                type="button"
                                                onClick={() => handleToggleScope('user')}
                                                className={`px-2.5 py-1.5 cursor-pointer ${docScope === 'user' ? 'bg-[#003893] text-white' : 'bg-white text-slate-600'}`}
                                            >
                                                Cargados por Usuaria
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleToggleScope('all')}
                                                className={`px-2.5 py-1.5 cursor-pointer ${docScope === 'all' ? 'bg-[#003893] text-white' : 'bg-white text-slate-600'}`}
                                            >
                                                Expediente Completo ({rawExpDocs.length})
                                            </button>
                                        </div>
                                    )}

                                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={cascadeFolios}
                                            onChange={(e) => setCascadeFolios(e.target.checked)}
                                            className="accent-[#003893]"
                                        />
                                        Cascada automática
                                    </label>

                                    <button
                                        type="button"
                                        onClick={() => autonumerarFoliosConsecutivos(documentos, 0)}
                                        className="text-xs bg-sky-50 hover:bg-sky-100 text-[#003893] border border-sky-200 font-bold py-1.5 px-3 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                                    >
                                        <Sparkles size={14} />
                                        Autonumerar Folios (1..N)
                                    </button>

                                    <button
                                        type="button"
                                        onClick={addEmptyDocumentRow}
                                        className="text-xs bg-blue-100 hover:bg-blue-200 text-[#003893] font-bold py-1.5 px-3 rounded-lg transition-colors cursor-pointer"
                                    >
                                        + Agregar Fila
                                    </button>
                                </div>
                            </div>

                            <div className="overflow-x-auto border border-slate-200 rounded-xl">
                                <table className="w-full text-left border-collapse min-w-[880px] text-xs sm:text-sm">
                                    <thead>
                                        <tr className="bg-slate-100 text-slate-700 text-[11px] uppercase">
                                            <th className="p-2.5 border-b w-9 text-center">#</th>
                                            <th className="p-2.5 border-b w-32">Fecha Ingreso</th>
                                            <th className="p-2.5 border-b">Tipo Documental</th>
                                            <th className="p-2.5 border-b w-56">Nota Adicional / Actividad</th>
                                            <th className="p-2.5 border-b w-32">Soporte</th>
                                            <th className="p-2.5 border-b w-20 text-center">Págs.</th>
                                            <th className="p-2.5 border-b w-28 text-center">Folios (Del-Al)</th>
                                            <th className="p-2.5 border-b w-36">Observaciones</th>
                                            <th className="p-2.5 border-b w-9 text-center">X</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {documentos.map((doc, idx) => (
                                            <tr key={doc.id || idx} className="bg-white hover:bg-blue-50/30">
                                                <td className="p-2 text-center font-bold text-slate-400 text-xs">
                                                    {idx + 1}
                                                </td>
                                                <td className="p-1.5">
                                                    <input
                                                        type="date"
                                                        value={doc.fecha}
                                                        onChange={e => updateDocField(idx, 'fecha', e.target.value)}
                                                        className="w-full p-1.5 text-xs border border-slate-300 rounded-md outline-none focus:border-[#003893]"
                                                    />
                                                </td>
                                                <td className="p-1.5">
                                                    <input
                                                        type="text"
                                                        value={doc.tipo}
                                                        onChange={e => updateDocField(idx, 'tipo', e.target.value)}
                                                        className="w-full p-1.5 text-xs font-medium border border-slate-300 rounded-md outline-none focus:border-[#003893]"
                                                    />
                                                    {doc.filename && doc.filename !== doc.tipo && (
                                                        <div className="text-[10px] text-slate-400 truncate max-w-[260px] mt-0.5" title={doc.filename}>
                                                            Archivo: {doc.filename}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="p-1.5">
                                                    <input
                                                        type="text"
                                                        value={doc.nota_adicional || ''}
                                                        onChange={e => updateDocField(idx, 'nota_adicional', e.target.value)}
                                                        placeholder="Nota / actividad..."
                                                        className="w-full p-1.5 text-xs border border-sky-300 bg-sky-50/40 rounded-md outline-none focus:border-[#003893]"
                                                    />
                                                </td>
                                                <td className="p-1.5">
                                                    <select
                                                        value={doc.soporte}
                                                        onChange={e => updateDocField(idx, 'soporte', e.target.value)}
                                                        className="w-full p-1.5 text-xs border border-slate-300 rounded-md outline-none focus:border-[#003893] bg-white"
                                                    >
                                                        <option value="FISICO">Físico</option>
                                                        <option value="ELECTRONICO">Electrónico</option>
                                                        <option value="ELECTRONICO_ORIGINAL">Electrónico Original</option>
                                                    </select>
                                                </td>
                                                <td className="p-1.5">
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        value={doc.num_folios ?? ''}
                                                        onChange={e => updateDocField(idx, 'num_folios', e.target.value)}
                                                        className="w-full p-1.5 text-xs font-bold border border-slate-300 rounded-md outline-none focus:border-[#003893] text-center"
                                                    />
                                                </td>
                                                <td className="p-1.5">
                                                    <input
                                                        type="text"
                                                        value={doc.folios}
                                                        onChange={e => updateDocField(idx, 'folios', e.target.value)}
                                                        className="w-full p-1.5 text-xs font-extrabold text-[#003893] bg-blue-50/50 border border-blue-300 rounded-md outline-none focus:border-[#003893] text-center"
                                                        placeholder="1 - 5"
                                                    />
                                                </td>
                                                <td className="p-1.5">
                                                    <input
                                                        type="text"
                                                        value={doc.obs}
                                                        onChange={e => updateDocField(idx, 'obs', e.target.value)}
                                                        className="w-full p-1.5 text-xs border border-slate-300 rounded-md outline-none focus:border-[#003893]"
                                                    />
                                                </td>
                                                <td className="p-1.5 text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => removeDocRow(idx)}
                                                        className="text-red-500 hover:bg-red-50 p-1 w-full rounded font-bold cursor-pointer"
                                                        title="Quitar fila de la vista"
                                                    >
                                                        ×
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* 3. RESPONSABLE Y GUARDADO */}
                        <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                            <div className="flex-1">
                                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                    Nombres y Apellidos del Responsable de Archivar la Información:
                                </label>
                                <input
                                    type="text"
                                    value={responsable}
                                    onChange={e => setResponsable(e.target.value)}
                                    className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:ring-[#003893] outline-none"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => guardarHojaControl(false)}
                                disabled={guardando}
                                className="bg-[#003893] hover:bg-[#0C2146] text-white font-extrabold py-2.5 px-7 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            >
                                <Save size={18} />
                                {guardando ? 'Guardando cambios...' : 'Guardar Folios y Hoja de Control'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ==========================================
                PLANTILLA PDF OCULTA (FORMATO OFICIAL GD-F-003 v04)
               ========================================== */}
            <div ref={templateRef} style={{ display: 'none', backgroundColor: 'white', padding: '20px' }} id="pdfTemplate">
                <table className="pdf-table">
                    <colgroup>
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '37%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '24%' }} />
                    </colgroup>
                    <tbody>
                        <tr>
                            <td rowSpan="2" colSpan="4" className="pdf-center" style={{ padding: '8px' }}>
                                <img src={SENA_LOGO_SVG_B64} alt="SENA" style={{ height: '45px', display: 'block', margin: '0 auto' }} />
                            </td>
                            <td colSpan="2" style={{ paddingLeft: '5px' }}>Versión: 04</td>
                        </tr>
                        <tr>
                            <td colSpan="2" style={{ paddingLeft: '5px' }}>Código:<br />GD-F-003</td>
                        </tr>
                        <tr>
                            <td colSpan="6" className="pdf-center pdf-bold" style={{ fontSize: '11px', padding: '4px' }}>
                                PROCESO GESTIÓN DOCUMENTAL
                            </td>
                        </tr>
                        <tr>
                            <td colSpan="6" className="pdf-center pdf-bold" style={{ fontSize: '11px', padding: '4px' }}>
                                HOJA DE CONTROL
                            </td>
                        </tr>

                        <tr style={{ height: '22px' }}>
                            <td className="pdf-bold">SEDE</td>
                            <td>{formSede}</td>
                            <td colSpan="2" className="pdf-center pdf-bold">CÓDIGO</td>
                            <td colSpan="2" className="pdf-center">{formCodSede}</td>
                        </tr>
                        <tr style={{ height: '22px' }}>
                            <td className="pdf-bold">UNIDAD ADMINISTRATIVA</td>
                            <td>{formUnidad}</td>
                            <td colSpan="2" className="pdf-center pdf-bold">CÓDIGO</td>
                            <td colSpan="2" className="pdf-center">{formCodUnidad}</td>
                        </tr>
                        <tr style={{ height: '22px' }}>
                            <td className="pdf-bold">OFICINA PRODUCTORA</td>
                            <td>{formOficina}</td>
                            <td colSpan="2" className="pdf-center pdf-bold">CÓDIGO</td>
                            <td colSpan="2" className="pdf-center">{formCodOficina}</td>
                        </tr>
                        <tr style={{ height: '22px' }}>
                            <td className="pdf-bold">SERIE DOCUMENTAL</td>
                            <td>{selectedExp?.series_name || ''}</td>
                            <td colSpan="2" className="pdf-center pdf-bold">CÓDIGO</td>
                            <td colSpan="2" className="pdf-center">{selectedExp?.series_code || ''}</td>
                        </tr>
                        <tr style={{ height: '22px' }}>
                            <td className="pdf-bold">SUBSERIE</td>
                            <td>{selectedExp?.subseries_name || ''}</td>
                            <td colSpan="2" className="pdf-center pdf-bold">CÓDIGO</td>
                            <td colSpan="2" className="pdf-center">{selectedExp?.subseries_code || selectedExp?.subserie || ''}</td>
                        </tr>
                        <tr style={{ height: '35px' }}>
                            <td className="pdf-bold">IDENTIFICACIÓN DEL<br />EXPEDIENTE</td>
                            <td colSpan="5" style={{ verticalAlign: 'middle' }}>
                                <span className="pdf-bold">{formatIdentificacionExpediente(selectedExp)}</span>
                            </td>
                        </tr>

                        <tr className="pdf-center pdf-bold">
                            <td rowSpan="2">FECHA DE<br />INGRESO<br />AAAA/MM/DD</td>
                            <td rowSpan="2">IDENTIFICACIÓN DEL TIPO DOCUMENTAL</td>
                            <td colSpan="2">SOPORTE</td>
                            <td rowSpan="2">No. DE<br />FOLIOS<br />DEL - AL</td>
                            <td rowSpan="2">OBSERVACIONES</td>
                        </tr>
                        <tr className="pdf-center pdf-bold">
                            <td>FÍSICO</td>
                            <td>ELECTRÓNICO</td>
                        </tr>

                        {Array.from({ length: Math.max(15, documentos.length) }).map((_, i) => {
                            const doc = documentos[i];
                            if (doc) {
                                const fechaRaw = doc.fecha;
                                let fechaFormateada = '';
                                if (fechaRaw) {
                                    const parts = fechaRaw.split('-');
                                    if (parts.length === 3) fechaFormateada = `${parts[0]}/${parts[1]}/${parts[2]}`;
                                }
                                const isFisico = doc.soporte === 'FISICO';
                                const baseTipo = String(doc.tipo || '').trim();
                                const notaClean = String(doc.nota_adicional || '').trim();
                                const printedTipo = (notaClean && !baseTipo.toUpperCase().includes(notaClean.toUpperCase()))
                                    ? `${baseTipo} — ${notaClean}`
                                    : baseTipo;
                                return (
                                    <tr key={doc.id || i}>
                                        <td className="pdf-center" style={{ height: '20px' }}>{fechaFormateada}</td>
                                        <td>{printedTipo}</td>
                                        <td className="pdf-center">{isFisico ? 'X' : ''}</td>
                                        <td className="pdf-center">{!isFisico ? 'X' : ''}</td>
                                        <td className="pdf-center">{doc.folios}</td>
                                        <td>{doc.obs}</td>
                                    </tr>
                                );
                            }
                            return (
                                <tr key={`empty-${i}`}>
                                    <td style={{ height: '20px' }}></td><td></td><td></td><td></td><td></td><td></td>
                                </tr>
                            );
                        })}

                        <tr>
                            <td colSpan="5" className="pdf-bold" style={{ paddingTop: '5px', paddingBottom: '20px', verticalAlign: 'top', borderRight: 'none' }}>
                                <span style={{ fontSize: '9px' }}>NOMBRES Y APELLIDOS DEL RESPONSABLE DE ARCHIVAR LA INFORMACIÓN:</span><br />
                                <span style={{ fontWeight: 'normal', marginTop: '10px', display: 'inline-block', fontSize: '11px' }}>{responsable}</span>
                            </td>
                            <td colSpan="1" className="pdf-center" style={{ verticalAlign: 'bottom', paddingBottom: '10px', borderLeft: 'none' }}>
                                PÁGINA 1 DE 1
                            </td>
                        </tr>
                    </tbody>
                </table>
                {selectedExp && (() => {
                    const respStr = (responsable || 'SENA CIMI').toUpperCase();
                    const dtStr = new Date().toISOString().slice(0, 10);
                    const idCode = selectedExp.virtual_key || selectedExp.id;
                    const hashStr = computeIntegrityCode(`GD-F-003-V04|${respStr}|${idCode}|${documentos.length}|${resumenFolios.totalFolios}|${dtStr}|SENA-CIMI-SGD`);
                    const qrUri = buildQrSvgDataUri(`SENA-CIMI|GD-F-003-V04|EXP:${selectedExp.expediente_code || idCode}|DOCS:${documentos.length}|FOLIOS:${resumenFolios.totalFolios}|${dtStr}|HASH:${hashStr}`);
                    return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                            <img src={qrUri} alt="QR GD-F-003" style={{ width: '32px', height: '32px', border: '1px solid #cbd5e1' }} />
                            <div style={{ fontSize: '7.5px', fontFamily: 'Arial, sans-serif', color: '#0C2146', lineHeight: 1.3 }}>
                                <strong>SELLO DIGITAL DE INTEGRIDAD ARCHIVÍSTICA SENA-SGD · HOJA DE CONTROL GD-F-003 v04 · CÓDIGO: {hashStr}</strong><br />
                                <span style={{ color: '#475569' }}>
                                    Carpeta: {formatIdentificacionExpediente(selectedExp)} · Tipos documentales: {documentos.length} · Folios: {resumenFolios.totalFolios} · Emitido: {dtStr}
                                </span>
                            </div>
                        </div>
                    );
                })()}
            </div>
        </div>
    );
}

export default HojaControl;
