import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
    Tag, Package, Search, Download, FileSpreadsheet, Scissors,
    Users, Layers, Save, CheckCircle2, AlertCircle, RefreshCw,
    Sparkles, Minimize2, RotateCcw, Eye, StickyNote
} from 'lucide-react';

const SENA_LOGO_SVG_B64 = 'data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiIHN0YW5kYWxvbmU9Im5vIj8+CjxzdmcKICAgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIgogICB4bWxuczpjYz0iaHR0cDovL2NyZWF0aXZlY29tbW9ucy5vcmcvbnMjIgogICB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiCiAgIHhtbG5zOnN2Zz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciCiAgIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIKICAgeG1sbnM6c29kaXBvZGk9Imh0dHA6Ly9zb2RpcG9kaS5zb3VyY2Vmb3JnZS5uZXQvRFREL3NvZGlwb2RpLTAuZHRkIgogICB4bWxuczppbmtzY2FwZT0iaHR0cDovL3d3dy5pbmtzY2FwZS5vcmcvbmFtZXNwYWNlcy9pbmtzY2FwZSIKICAgd2lkdGg9IjEwMCIKICAgaGVpZ2h0PSI5OCIKICAgdmlld0JveD0iMCAwIDc0Ljk5OTk5NyA3My41IgogICB2ZXJzaW9uPSIxLjEiCiAgIGlkPSJzdmcxMiIKICAgc29kaXBvZGk6ZG9jbmFtZT0iU0VOQSBsb2dvLnN2ZyIKICAgaW5rc2NhcGU6dmVyc2lvbj0iMC45Mi40ICg1ZGE2ODljMzEzLCAyMDE5LTAxLTE0KSI+CiAgPHRpdGxlCiAgICAgaWQ9InRpdGxlMjIyIj5TRU5BIENvbG9tYmlhIGxvZ288L3RpdGxlPgogIDxtZXRhZGF0YQogICAgIGlkPSJtZXRhZGF0YTE4Ij4KICAgIDxyZGY6UkRGPgogICAgICA8Y2M6V29yawogICAgICAgICByZGY6YWJvdXQ9IiI+CiAgICAgICAgPGRjOmZvcm1hdD5pbWFnZS9zdmcreG1sPC9kYzpmb3JtYXQ+CiAgICAgICAgPGRjOnR5cGUKICAgICAgICAgICByZGY6cmVzb3VyY2U9Imh0dHA6Ly9wdXJsLm9yZy9kYy9kY21pdHlwZS9TdGlsbEltYWdlIiAvPgogICAgICAgIDxkYzp0aXRsZT5TRU5BIENvbG9tYmlhIGxvZ288L2RjOnRpdGxlPgogICAgICA8L2NjOldvcms+CiAgICA8L3JkZjpSREY+CiAgPC9tZXRhZGF0YT4KICA8ZGVmcwogICAgIGlkPSJkZWZzMTYiPgogICAgPHBhdHRlcm4KICAgICAgIHk9IjAiCiAgICAgICB4PSIwIgogICAgICAgaGVpZ2h0PSI2IgogICAgICAgd2lkdGg9IjYiCiAgICAgICBwYXR0ZXJuVW5pdHM9InVzZXJTcGFjZU9uVXNlIgogICAgICAgaWQ9IkVNRmhiYXNlcGF0dGVybiIgLz4KICAgIDxwYXR0ZXJuCiAgICAgICB5PSIwIgogICAgICAgeD0iMCIKICAgICAgIGhlaWdodD0iNiIKICAgICAgIHdpZHRoPSI2IgogICAgICAgcGF0dGVyblVuaXRzPSJ1c2VyU3BhY2VPblVzZSIKICAgICAgIGlkPSJFTUZoYmFzZXBhdHRlcm4tMCIgLz4KICA8L2RlZnM+CiAgPHNvZGlwb2RpOm5hbWVkdmlldwogICAgIHBhZ2Vjb2xvcj0iI2ZmZmZmZiIKICAgICBib3JkZXJjb2xvcj0iIzY2NjY2NiIKICAgICBib3JkZXJvcGFjaXR5PSIxIgogICAgIG9iamVjdHRvbGVyYW5jZT0iMSIKICAgICBncmlkdG9sZXJhbmNlPSIxIgogICAgIGd1aWRldG9sZXJhbmNlPSIxIgogICAgIGlua3NjYXBlOnBhZ2VvcGFjaXR5PSIwIgogICAgIGlua3NjYXBlOnBhZ2VzaGFkb3c9IjIiCiAgICAgaW5rc2NhcGU6d2luZG93LXdpZHRoPSIxMzY2IgogICAgIGlua3NjYXBlOndpbmRvdy1oZWlnaHQ9IjcwNSIKICAgICBpZD0ibmFtZWR2aWV3MTQiCiAgICAgc2hvd2dyaWQ9ImZhbHNlIgogICAgIHVuaXRzPSJweCIKICAgICBpbmtzY2FwZTpzaG93cGFnZXNoYWRvdz0iZmFsc2UiCiAgICAgaW5rc2NhcGU6em9vbT0iMSIKICAgICBpbmtzY2FwZTpjeD0iOTYuMjY1MTA0IgogICAgIGlua3NjYXBlOmN5PSI1Ni43NDcyOTQiCiAgICAgaW5rc2NhcGU6d2luZG93LXg9Ii04IgogICAgIGlua3NjYXBlOndpbmRvdy15PSItOCIKICAgICBpbmtzY2FwZTp3aW5kb3ctbWF4aW1pemVkPSIxIgogICAgIGlua3NjYXBlOmN1cnJlbnQtbGF5ZXI9InN2ZzEyIj4KICAgIDxpbmtzY2FwZTpncmlkCiAgICAgICB0eXBlPSJ4eWdyaWQiCiAgICAgICBpZD0iZ3JpZDU4IiAvPgogIDwvc29kaXBvZGk6bmFtZWR2aWV3PgogIDxnCiAgICAgaWQ9IiNmZmZmZmZmZiIKICAgICB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLC0xMzAuNSkiIC8+CiAgPHBhdGgKICAgICBzdHlsZT0iZmlsbDojMzlBOTAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZTpub25lO3N0cm9rZS13aWR0aDowLjE1MzU2Njk0cHg7c3Ryb2tlLWxpbmVjYXA6YnV0dDtzdHJva2UtbGluZWpvaW46bWl0ZXI7c3Ryb2tlLW1pdGVybGltaXQ6NDtzdHJva2UtZGFzaGFycmF5Om5vbmU7c3Ryb2tlLW9wYWNpdHk6MSIKICAgICBkPSJNIDM3LjcyOTMxMiwwLjc2NzA5MjExIEEgNy45NjcxMjI1LDcuOTY3MTIyNSAwIDAgMCAyOS43NzMzNzEsOC43NDE1NDUgNy45NjcxMjI1LDcuOTY3MTIyNSAwIDAgMCAzNy43NDQ2MDUsMTYuNzAxMTA3IDcuOTY3MTIyNSw3Ljk2NzEyMjUgMCAwIDAgNDUuNzA3Nzg4LDguNzMzODk4IFYgOC43MTg2MDggQSA3Ljk2NzEyMjUsNy45NjcxMjI1IDAgMCAwIDM3LjcyOTMxMiwwLjc2NzA5MjExIFogTSAxMS40NDY5ODIsMTkuMTY5NTUzIGMgLTEuNDAwMDYyLDAuMDA4NCAtMi44MjM0ODYyLDAuMDg1OTkgLTQuMTU4NDg1NywwLjQyMjYxIC0wLjg3OTU5MDUsMC4yMjI2OTQgLTEuNzMxNTQ0OSwwLjU4OTIzNCAtMi4yODQxMDg2LDEuMTU5NTYyIC0wLjY5Mzk1NzMsMC43MTQ2OSAtMC43ODMwNTE2LDEuNjgzMzc1IC0wLjQ0NDc0NjMsMi41MTA3MDggMC4zMDI3Mzc4LDAuNzI4OTMyIDEuMTE2NDEyLDEuMjc1OTM0IDIuMDIyODkzNiwxLjU4ODYxMiAxLjk1MDAxNzUsMC42NjgwNzkgNC4xMTc0NTUsMC44MDk2MTIgNi4xNjgwOTYsMS4yMzAzOTkgMC4zNzgyMDcsMC4wOTI1NyAwLjc5NjU1NiwwLjE5NDQ5OCAxLjAzMDc2NiwwLjQ1Mjc5NiAwLjI0Mjg4NSwwLjMwNjg1MiAwLjA5ODcxLDAuNzI5OTg2IC0wLjI5OTQ0NiwwLjkyMjkwMSAtMC42NjYyMDQsMC4zMzg1NzIgLTEuNTE3MDY3LDAuMzQxMjg5IC0yLjI5MjU2LDAuMzI5NjM2IC0wLjcwODcwOSwtMC4wMjkxMyAtMS40ODYwMjQ3LC0wLjA4ODc4IC0yLjA0OTg2MzQsLTAuNDQzNTQgLTAuNDE0NjM4MiwtMC4yNTUwNjEgLTAuNDg3MjUzLC0wLjg2OTI3OCAtMC4zOTQ0MzQzLC0xLjA2MjE2MSBsIC00LjU3MTQzNzQsNC4xM2UtNCBjIC0wLjAxMjE0NCwwLjY5NTkxNyAwLjEyMzA1MjgsMS40MjIxNTcgMC42MzMxMTA4LDIuMDE5Njc0IDAuNDI1OTE2OCwwLjUxMDEyNCAxLjExMzg1NjEsMC44Njk0NDMgMS44NTQ2NTUyLDEuMDg2MzEgMS4xODIzMjc0LDAuMzQ3NjM1IDIuNDYzMzM5NywwLjQ1MjQ3IDMuNzI0NjA2MSwwLjQ4NDE5MSAxLjcxMTQ2OCwwLjAyOTEzIDMuNDU2MDg2LC0wLjAyMTcyIDUuMDk5ODk1LC0wLjQxMDEzMyAwLjk3OTM0OSwtMC4yMzgyMzEgMS45NDIzMTEsLTAuNjI0Mjc4IDIuNTY5NDczLC0xLjI1MDkyNyAxLjExMzc5OCwtMS4xMTc5OTggMC44NTE2NDMsLTIuODg4NTk5IC0wLjYyOTA4NiwtMy43NTgwMTEgLTAuNzM3MzI5LC0wLjQyOTIwMyAtMS42MjAzNjIsLTAuNjk1ODA1IC0yLjUyMDc3LC0wLjg2NzM1NyAtMS4zMTY3ODEsLTAuMjczMTg4IC0yLjY1NzcyNCwtMC40NzI5NzcgLTMuOTkxODU1LC0wLjY5MzA4MSAtMC40Njg0MjEsLTAuMDkxMjcgLTAuOTYzNzY0MSwtMC4xNzE4MyAtMS4zNTc1ODY3LC0wLjM5MzIyOSAtMC40MTIwMzQ3LC0wLjIyMTM5OSAtMC40NDUxOTg4LC0wLjc0MjUyMSAtMC4wMjUzNTUsLTAuOTcwMzkzIDAuNTQzMDIwNywtMC4zMDYyMDMgMS4yNjY1MTQ3LC0wLjMwNDAzNSAxLjkxNjIzNzcsLTAuMzA0NjgxIDAuNjg1MjgsMC4wMTE2NSAxLjQzMDQ3NiwwLjA1NDgzIDEuOTk0MzE1LDAuMzc1OTIxIDAuMzE1NzUsMC4xNzY3MyAwLjQ0MjQ4NSwwLjQ3MzQ0MyAwLjQ0NTk1NSwwLjc1ODI4MyBsIDQuMzQ0ODM3LC0wLjAxMDA0IGMgLTAuMDE3MzQsLTAuNTUwOTI1IC0wLjExODczMSwtMS4xMjMxMjMgLTAuNTIxMjI3LC0xLjU5ODI4OSAtMC40NjY2ODYsLTAuNTg1MjE4IC0xLjI4NzQ3NywtMC45NTQwNTIgLTIuMTMyMzcsLTEuMTY5NjI1IC0xLjMyNTQ1NywtMC4zMzUzMzQgLTIuNzQxMDAyLC0wLjQwNDA2MSAtNC4xMzE1MTUsLTAuNDEwNTM1IHogbSA5LjQyNTgxNywwLjMyODgzMSAtMC4wMDE5LDEwLjM4MTMyIDEyLjY3MDI1Niw0LjEyZS00IC0wLjAwMTEsLTIuMjYzMTc4IEggMjUuNTE4MTU3IFYgMjUuNjAxNjkgaCA3LjE1NDU5MiB2IC0yLjIxMjQ2NSBoIC03LjE1NDU5MiBsIC0wLjAwMTYsLTEuNjUyNjA3IDcuNzM0MTY3LC0wLjAwMiAtMC4wMDQ0LC0yLjIzNjIxMyB6IG0gMjAuODc0OTMyLDAuMDAzNiBjIDAsMCAtMy45MTQ5MSwwLjAwMTIgLTUuODcxODY4LDAuMDAxMiBsIC04LjI1ZS00LDEwLjM4MjEyNSA0LjQ0ODI3NCw0LjEyZS00IC0wLjAwMjgsLTYuOTg2MzUxIDYuMDkzMjM1LDYuOTgwNzE2IDYuMTA0OTA1LDAuMDA1NiAtMC4wMDE2LC0xMC4zODI1MjcgLTQuNDUxODk3LDcuOTdlLTQgMC4wMDUyLDYuOTM2NDQzIHogbSAxOC43MDI3MTMsMC4wMTczMSBjIDAsMCAtNC43OTUxMzUsNi45MjU3NTcgLTcuMjA0ODk5LDEwLjM4MzMzMiBsIDQuNjY5MjM5LDQuMTJlLTQgMS4xMjAxMTgsLTEuODczMTY5IGggNy4yMTQ1NiBsIDEuMDQ1MjU2LDEuODczOTc0IDUuMTg2NDM0LC03Ljk2ZS00IC02Ljg3Mjg0OCwtMTAuMzgyMTI1IHogbSAyLjMzMzIxNCwyLjQ3ODEwNSAyLjIxNDA3NCwzLjc2MDgzIC00LjU3NjY2OSwwLjAwNjUgeiBtIC02Mi4yNjgxOTQ4OSwxMC44MTg4MSAwLjA0MDI0NTksNS42NTE3MDcgMjEuMTE4ODM3OTksLTAuMDc1MjcgYyAxLjA3NzA2LDAuMjMxODQxIDEuNzAyNCwwLjkzMjk2NCAxLjQ4MjM1NSwyLjUyNjgwNyBsIC0xMi45ODk0MjcsMjIuNzM4MDcgNC4yMzEzMzUsMy45NTU2MzEgMjAuMTE4NjYyLC0zNC43OTY5MTggeiBtIDQwLjI5OTMwMjg5LDAuMDQ4MyAxOS43ODQxOTYsMzQuNjQ5MjA4IDQuMzcyMjA1LC0zLjkzMDI3NSAtMTMuMTQwMzYsLTIyLjY3ODQ3MiBjIC0wLjIyMDExLC0xLjU5ODc2MyAwLjQwNTQ0NCwtMi4zMDc5NjMgMS40ODI3NTksLTIuNTQwNDkxIGwgMjEuMTIzMjY0LDAuMDc1MjcgLTAuMDA1NiwtNS41NTc5MjggeiBtIC0zLjMzNzgxNCw1LjczMzgxNCAtMTguNTUyOTkyLDMxLjg0NTQ5MSA0LjkyODAzOCwyLjQwMTYzNSAxMi4zODAwNjUsLTIwLjkyNDAzNSBjIDAuNDI2NTIyLC0wLjM0ODkyMyAwLjg1ODQ5NywtMC41MzQ4NDcgMS4yOTA3NzIsLTAuNTUyMjEyIDAuNDU1MzI1LC0wLjAxNzQ0IDAuOTE2NjU1LDAuMTUxMDA0IDEuMzc3NzA5LDAuNTExNTU4IGwgMTIuMzUxNDg3LDIwLjk4ODAzMyA1LjA4MzM5OCwtMi42NTE1OCB6IgogICAgIGlkPSJwYXRoNDctNSIKICAgICBpbmtzY2FwZTpjb25uZWN0b3ItY3VydmF0dXJlPSIwIiAvPgogIDxnCiAgICAgaWQ9IiMwMDAwMDBmZi0yIgogICAgIHRyYW5zZm9ybT0ibWF0cml4KDAuMzE1NzA2MTEsMCwwLDAuMjM1NjA3NzQsLTM5MS40OTY5OCwtMTAuNjAxMTI2KSIKICAgICBzdHlsZT0iZmlsbDojMzlBOTAwO2ZpbGwtb3BhY2l0eToxIiAvPgo8L3N2Zz4K';

const formatSenaDateSpaced = (iso) => {
    if (!iso) return '';
    const m = String(iso).trim().match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
    if (m) return `${m[1]}    ${m[2]}    ${m[3]}`;
    return String(iso);
};

// Identificador único de unidad documental (expediente real o sub-carpeta virtual por Nota Adicional)
const getUnitGroupId = (row) => (row.virtual_key ? `V:${row.virtual_key}` : `E:${row.expediente_id}`);

function RotulosArchivo({ mode = 'gdf017' }) {
    const is017 = mode !== 'gdf018';
    const storedUser = useMemo(() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); }
        catch { return {}; }
    }, []);

    // Filtros
    const [loading, setLoading] = useState(true);
    const [canPickUser, setCanPickUser] = useState(false);
    const [usersList, setUsersList] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState(
        storedUser.role === 'admin' || storedUser.role === 'superadmin' ? 'all' : String(storedUser.id || '')
    );
    const [seriesList, setSeriesList] = useState([]);
    const [selectedSubserie, setSelectedSubserie] = useState('all');
    const [boxesList, setBoxesList] = useState([]);
    const [selectedBoxFilter, setSelectedBoxFilter] = useState('all');
    const [noteSplitMode, setNoteSplitMode] = useState('auto');
    const [includeAuthorLabel, setIncludeAuthorLabel] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [maxFoliosRule, setMaxFoliosRule] = useState(200);

    // Datos vivos de Rótulos
    const [folderLabels, setFolderLabels] = useState([]);
    const [boxLabels, setBoxLabels] = useState([]);
    const [selectedKeys, setSelectedKeys] = useState(new Set());
    const [previewKey, setPreviewKey] = useState(null);

    // Configuración de Impresión y Acciones Masivas
    const [perPage, setPerPage] = useState(4);
    const [exporting, setExporting] = useState('');
    const [savingKey, setSavingKey] = useState('');
    const [batchClass, setBatchClass] = useState('');
    const [showAutoPack, setShowAutoPack] = useState(false);
    const [packStartBox, setPackStartBox] = useState(1);
    const [packFoldersPerBox, setPackFoldersPerBox] = useState(6);
    const [packPrefix, setPackPrefix] = useState('');
    const [packNut, setPackNut] = useState('');
    const [packYear, setPackYear] = useState(String(new Date().getFullYear()));
    const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

    const getAuthHeaders = () => {
        const token = localStorage.getItem('token');
        return token ? { Authorization: `Bearer ${token}` } : {};
    };

    const fetchDataset = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (selectedUserId) params.set('user_id', selectedUserId);
            if (selectedSubserie && selectedSubserie !== 'all') params.set('subserie', selectedSubserie);
            if (selectedBoxFilter && selectedBoxFilter !== 'all') params.set('box_id', selectedBoxFilter);
            if (maxFoliosRule && Number(maxFoliosRule) >= 10) params.set('max_folios', String(maxFoliosRule));
            params.set('note_split', noteSplitMode);
            params.set('include_author_label', includeAuthorLabel ? '1' : '0');

            const res = await axios.get(`/api/rotulos/dataset?${params.toString()}`, {
                headers: getAuthHeaders()
            });
            const d = res.data || {};
            setCanPickUser(Boolean(d.can_pick_user));
            setUsersList(Array.isArray(d.users_list) ? d.users_list : []);
            if (selectedSubserie === 'all' || seriesList.length === 0) {
                setSeriesList(Array.isArray(d.series_list) ? d.series_list : []);
            }
            if (selectedBoxFilter === 'all' || boxesList.length === 0) {
                setBoxesList(Array.isArray(d.boxes_list) ? d.boxes_list : []);
            }

            const fLabels = Array.isArray(d.folder_labels) ? d.folder_labels : [];
            const bLabels = Array.isArray(d.box_labels) ? d.box_labels : [];
            setFolderLabels(fLabels);
            setBoxLabels(bLabels);

            const activeItems = is017 ? fLabels : bLabels;
            setSelectedKeys(new Set(activeItems.map(it => it.key)));
            if (activeItems.length > 0) {
                setPreviewKey(prev => (activeItems.some(x => x.key === prev) ? prev : activeItems[0].key));
            } else {
                setPreviewKey(null);
            }
        } catch (err) {
            console.error('Error cargando dataset de rótulos:', err);
            setStatusMsg({ type: 'error', text: 'Error al consultar los datos de rótulos.' });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchDataset();
    }, [mode, selectedUserId, selectedSubserie, selectedBoxFilter, noteSplitMode, includeAuthorLabel]);

    const visibleItems = useMemo(() => {
        const list = is017 ? folderLabels : boxLabels;
        const q = searchTerm.trim().toLowerCase();
        if (!q) return list;
        return list.filter((it) => {
            const hay = [
                it.expediente_code,
                it.identificacion_expediente,
                it.note_label,
                it.author_name,
                it.series_code,
                it.series_name,
                it.subseries_code,
                it.subseries_name,
                it.box_id,
                it.deposito,
                it.estante,
                it.transfer_nut
            ].filter(Boolean).join(' ').toLowerCase();
            return hay.includes(q);
        });
    }, [is017, folderLabels, boxLabels, searchTerm]);

    const previewItem = useMemo(() => {
        if (!visibleItems.length) return null;
        return visibleItems.find(x => x.key === previewKey) || visibleItems[0];
    }, [visibleItems, previewKey]);

    const toggleSelectKey = (key) => {
        setSelectedKeys(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const toggleSelectAllVisible = () => {
        const allChecked = visibleItems.length > 0 && visibleItems.every(it => selectedKeys.has(it.key));
        setSelectedKeys(prev => {
            const next = new Set(prev);
            if (allChecked) visibleItems.forEach(it => next.delete(it.key));
            else visibleItems.forEach(it => next.add(it.key));
            return next;
        });
    };

    const updateFolderFieldLocal = (key, field, value) => {
        setFolderLabels(prev => prev.map(item => {
            if (item.key !== key) return item;
            return { ...item, [field]: value };
        }));
    };

    // Guardar ajustes de un expediente o sub-carpeta virtual por Nota Adicional
    const saveFolderLabel = async (row, overrideFields = {}) => {
        const merged = { ...row, ...overrideFields };
        const unitId = getUnitGroupId(merged);
        setSavingKey(row.key);
        try {
            const siblings = folderLabels
                .filter(f => getUnitGroupId(f) === unitId)
                .map(f => (f.key === merged.key ? merged : f));

            const customFolders = siblings.map(s => ({
                carpeta_no: Number(s.carpeta_no) || 1,
                carpeta_total: Number(s.carpeta_total) || siblings.length,
                folio_del: s.folio_del,
                folio_al: s.folio_al,
                fecha_inicial: s.fecha_inicial,
                fecha_final: s.fecha_final
            }));

            await axios.put(`/api/rotulos/expediente/${merged.expediente_id}`, {
                virtual_key: merged.virtual_key || null,
                note_key: merged.note_key || null,
                note_label: merged.note_label || null,
                author_user_id: merged.author_user_id || null,
                box_id: merged.box_id,
                box_position: merged.box_position,
                info_classification: merged.info_classification,
                transfer_nut: merged.transfer_nut,
                transfer_year: merged.transfer_year,
                max_folios_per_folder: merged.max_folios_per_folder || maxFoliosRule,
                custom_folders: customFolders
            }, { headers: getAuthHeaders() });

            setFolderLabels(prev => prev.map(f => {
                if (getUnitGroupId(f) !== unitId) return f;
                if (f.key === merged.key) return merged;
                return {
                    ...f,
                    info_classification: merged.info_classification,
                    box_id: merged.box_id,
                    transfer_nut: merged.transfer_nut,
                    transfer_year: merged.transfer_year
                };
            }));

            setStatusMsg({
                type: 'success',
                text: `Rótulo guardado (${merged.note_label || merged.expediente_code || `ID-${merged.expediente_id}`}).`
            });
        } catch (err) {
            console.error(err);
            setStatusMsg({ type: 'error', text: 'Error al guardar cambios del rótulo.' });
        } finally {
            setSavingKey('');
        }
    };

    const unifyExpedienteInSingleFolder = async (row) => {
        const unitId = getUnitGroupId(row);
        const siblings = folderLabels.filter(f => getUnitGroupId(f) === unitId);
        if (siblings.length <= 1) return;
        const first = siblings[0];
        const last = siblings[siblings.length - 1];
        const maxAl = Math.max(...siblings.map(s => Number(s.folio_al) || 0), 200);
        const dates = siblings.flatMap(s => [s.fecha_inicial, s.fecha_final]).filter(Boolean).sort();

        setSavingKey(first.key);
        try {
            await axios.put(`/api/rotulos/expediente/${row.expediente_id}`, {
                virtual_key: first.virtual_key || null,
                note_key: first.note_key || null,
                note_label: first.note_label || null,
                author_user_id: first.author_user_id || null,
                box_id: first.box_id,
                box_position: first.box_position,
                info_classification: first.info_classification,
                transfer_nut: first.transfer_nut,
                transfer_year: first.transfer_year,
                max_folios_per_folder: Math.max(maxAl, 200),
                custom_folders: [{
                    carpeta_no: 1,
                    carpeta_total: 1,
                    folio_del: first.folio_del || 1,
                    folio_al: last.folio_al || maxAl,
                    fecha_inicial: dates[0] || first.fecha_inicial,
                    fecha_final: dates[dates.length - 1] || last.fecha_final
                }]
            }, { headers: getAuthHeaders() });

            setStatusMsg({
                type: 'success',
                text: `Carpeta unificada en 1 sola unidad (Folios ${first.folio_del || 1} al ${last.folio_al || maxAl}).`
            });
            fetchDataset();
        } catch (err) {
            setStatusMsg({ type: 'error', text: 'Error al unificar carpetas.' });
        } finally {
            setSavingKey('');
        }
    };

    const resetAutoFolders = async (row) => {
        setSavingKey(row.key);
        try {
            await axios.put(`/api/rotulos/expediente/${row.expediente_id}`, {
                virtual_key: row.virtual_key || null,
                note_key: row.note_key || null,
                note_label: row.note_label || null,
                author_user_id: row.author_user_id || null,
                box_id: row.box_id,
                box_position: row.box_position,
                info_classification: row.info_classification,
                transfer_nut: row.transfer_nut,
                transfer_year: row.transfer_year,
                max_folios_per_folder: 200,
                custom_folders: null
            }, { headers: getAuthHeaders() });
            setStatusMsg({ type: 'success', text: 'Partición automática (base 200 folios) restaurada.' });
            fetchDataset();
        } catch (err) {
            setStatusMsg({ type: 'error', text: 'Error al restaurar partición automática.' });
        } finally {
            setSavingKey('');
        }
    };

    const updateBoxFieldLocal = (key, field, value) => {
        setBoxLabels(prev => prev.map(b => (b.key === key ? { ...b, [field]: value } : b)));
    };

    const saveBoxLabel = async (boxRow) => {
        setSavingKey(boxRow.key);
        try {
            await axios.put(`/api/rotulos/box/${encodeURIComponent(boxRow.box_id)}`, {
                deposito: boxRow.deposito,
                estante: boxRow.estante,
                transfer_nut: boxRow.transfer_nut,
                transfer_year: boxRow.transfer_year
            }, { headers: getAuthHeaders() });
            setStatusMsg({ type: 'success', text: `Ubicación de Caja ${boxRow.box_id} guardada correctamente.` });
        } catch (err) {
            setStatusMsg({ type: 'error', text: 'Error al guardar datos de la caja.' });
        } finally {
            setSavingKey('');
        }
    };

    // Construir payload híbrido (expedientes reales + sub-carpetas virtuales por Nota Adicional)
    const buildBatchPayloadFromRows = (rows) => {
        const expIds = [];
        const virtualMap = new Map();
        for (const r of rows) {
            if (r.virtual_key) {
                if (!virtualMap.has(r.virtual_key)) {
                    const siblingsCount = folderLabels.filter(f => f.virtual_key === r.virtual_key).length || 1;
                    virtualMap.set(r.virtual_key, {
                        virtual_key: r.virtual_key,
                        expediente_id: r.expediente_id,
                        author_user_id: r.author_user_id,
                        note_key: r.note_key,
                        note_label: r.note_label,
                        folders_count: siblingsCount
                    });
                }
            } else if (r.expediente_id) {
                expIds.push(r.expediente_id);
            }
        }
        return {
            expediente_ids: [...new Set(expIds)],
            virtual_items: Array.from(virtualMap.values())
        };
    };

    const handleApplyBatchClassification = async () => {
        const selectedRows = visibleItems.filter(it => selectedKeys.has(it.key));
        const { expediente_ids, virtual_items } = buildBatchPayloadFromRows(selectedRows);
        const totalUnits = expediente_ids.length + virtual_items.length;
        if (totalUnits === 0) {
            setStatusMsg({ type: 'error', text: 'Seleccione al menos una carpeta en la tabla.' });
            return;
        }
        setSavingKey('BATCH_CLASS');
        try {
            await axios.post('/api/rotulos/batch-update', {
                expediente_ids,
                virtual_items,
                info_classification: batchClass
            }, { headers: getAuthHeaders() });

            const vSet = new Set(virtual_items.map(v => v.virtual_key));
            setFolderLabels(prev => prev.map(f => {
                if (f.virtual_key && vSet.has(f.virtual_key)) return { ...f, info_classification: batchClass };
                if (!f.virtual_key && expediente_ids.includes(f.expediente_id)) return { ...f, info_classification: batchClass };
                return f;
            }));
            setStatusMsg({
                type: 'success',
                text: batchClass
                    ? `Clasificación "${batchClass}" aplicada a ${totalUnits} carpeta(s)/expediente(s).`
                    : `Clasificación limpiada en ${totalUnits} carpeta(s)/expediente(s).`
            });
        } catch (err) {
            setStatusMsg({ type: 'error', text: 'Error al aplicar clasificación masiva.' });
        } finally {
            setSavingKey('');
        }
    };

    const handleRunAutoPack = async () => {
        const sourceList = is017 ? visibleItems.filter(it => selectedKeys.has(it.key)) : folderLabels;
        const { expediente_ids, virtual_items } = buildBatchPayloadFromRows(sourceList);
        if (expediente_ids.length === 0 && virtual_items.length === 0) {
            setStatusMsg({ type: 'error', text: 'Seleccione carpetas para organizar en cajas.' });
            return;
        }
        setSavingKey('AUTO_PACK');
        try {
            const res = await axios.post('/api/rotulos/batch-update', {
                expediente_ids,
                virtual_items,
                auto_box: true,
                start_box: packStartBox,
                folders_per_box: packFoldersPerBox,
                box_prefix: packPrefix,
                transfer_nut: packNut || undefined,
                transfer_year: packYear || undefined
            }, { headers: getAuthHeaders() });
            setStatusMsg({ type: 'success', text: res.data?.message || 'Cajas asignadas exitosamente.' });
            setShowAutoPack(false);
            fetchDataset();
        } catch (err) {
            setStatusMsg({ type: 'error', text: err.response?.data?.error || 'Error en el auto-empaque en cajas.' });
        } finally {
            setSavingKey('');
        }
    };

    const handleExport = async (outputFormat = 'pdf', customItems = null) => {
        const itemsToExport = customItems || visibleItems.filter(it => selectedKeys.has(it.key));
        if (itemsToExport.length === 0) {
            setStatusMsg({ type: 'error', text: 'Seleccione al menos un rótulo para descargar.' });
            return;
        }

        if (is017) {
            const missingClass = itemsToExport.filter(it => !String(it.info_classification || '').trim());
            if (missingClass.length > 0) {
                const proceed = window.confirm(
                    `Hay ${missingClass.length} rótulo(s) sin Nivel de Clasificación marcado (PÚBLICA / CLASIFICADA / RESERVADA).\n\n¿Desea descargarlos con esas casillas en blanco para marcarlas manualmente, o prefiere cancelar y elegir la clasificación primero?`
                );
                if (!proceed) return;
            }
        }

        setExporting(`${outputFormat}_${customItems ? 'single' : 'batch'}`);
        try {
            const res = await axios.post('/api/rotulos/export', {
                format: is017 ? 'gdf017' : 'gdf018',
                output: outputFormat,
                per_page: perPage,
                items: itemsToExport
            }, {
                headers: getAuthHeaders(),
                responseType: 'blob'
            });

            const mime = outputFormat === 'xlsx'
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : 'application/pdf';
            const ext = outputFormat === 'xlsx' ? 'xlsx' : 'pdf';
            const codeTag = is017 ? 'GD_F_017_V04_Carpeta' : 'GD_F_018_V03_Caja';
            const layoutSlug = outputFormat === 'pdf' ? `_${perPage}xHoja` : '';
            const fn = `${codeTag}${layoutSlug}_${new Date().toISOString().slice(0, 10)}.${ext}`;

            const url = window.URL.createObjectURL(new Blob([res.data], { type: mime }));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', fn);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error('Error exportando rótulos:', err);
            setStatusMsg({ type: 'error', text: 'Error al generar el archivo de rótulos.' });
        } finally {
            setExporting('');
        }
    };

    const selectedCount = useMemo(
        () => visibleItems.filter(it => selectedKeys.has(it.key)).length,
        [visibleItems, selectedKeys]
    );

    const hasVirtualNoteLabels = useMemo(
        () => folderLabels.some(f => f.is_virtual_note),
        [folderLabels]
    );

    return (
        <div className="space-y-5">
            {/* BARRA SUPERIOR DE FILTROS Y EXPORTACIÓN */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3.5">
                <div className="flex flex-wrap justify-between items-start gap-3">
                    <div>
                        <h2 className="text-lg font-extrabold text-[#0C2146] flex items-center gap-2 m-0">
                            {is017 ? <Tag size={20} className="text-[#003893]" /> : <Package size={20} className="text-[#003893]" />}
                            {is017
                                ? 'Rótulos de Carpeta Oficial SENA (GD-F-017 Versión 04)'
                                : 'Rótulos de Caja Oficial SENA (GD-F-018 Versión 03)'}
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5 mb-0">
                            {is017
                                ? 'Separa automáticamente por Usuaria y Nota Adicional en Bienestar al Aprendiz, tope base de 200 folios flexible e impresión hasta 4 rótulos por hoja para recortar.'
                                : 'Consolidado automático por Caja física con carpetas contenidas, fechas extremas, número de transferencia, depósito y estante.'}
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5">
                            <Scissors size={14} className="text-[#003893]" />
                            <select
                                value={perPage}
                                onChange={(e) => setPerPage(Number(e.target.value))}
                                className="text-xs font-extrabold text-[#0C2146] bg-transparent outline-none cursor-pointer"
                            >
                                <option value={4}>4 por hoja Carta (2×2 para recortar)</option>
                                <option value={2}>2 por hoja Carta (con guía de corte)</option>
                                <option value={1}>1 por hoja Carta</option>
                            </select>
                        </div>

                        <button
                            type="button"
                            onClick={() => handleExport('pdf')}
                            disabled={Boolean(exporting) || selectedCount === 0}
                            className="bg-[#003893] hover:bg-[#0C2146] text-white font-extrabold px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                        >
                            <Download size={15} />
                            {exporting === 'pdf_batch' ? 'Generando PDF...' : `Descargar PDF (${selectedCount})`}
                        </button>

                        <button
                            type="button"
                            onClick={() => handleExport('xlsx')}
                            disabled={Boolean(exporting) || selectedCount === 0}
                            className="bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                        >
                            <FileSpreadsheet size={15} />
                            {exporting === 'xlsx_batch' ? 'Generando Excel...' : `Excel Oficial .xlsx (${selectedCount})`}
                        </button>
                    </div>
                </div>

                {/* Filtros de Usuaria, Serie/Subserie, Nota Adicional, Caja, Tope de Folios y Búsqueda */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end pt-1">
                    {canPickUser && (
                        <div className="lg:col-span-3">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1 flex items-center gap-1">
                                <Users size={11} /> Usuaria Responsable
                            </label>
                            <select
                                value={selectedUserId}
                                onChange={e => setSelectedUserId(e.target.value)}
                                className="w-full border border-slate-300 bg-white rounded-lg p-2 text-xs font-semibold outline-none focus:border-[#003893]"
                            >
                                <option value="all">Todas las usuarias (Separado por persona)</option>
                                {usersList.map(u => (
                                    <option key={u.id} value={String(u.id)}>
                                        {u.full_name} {u.docs_count !== undefined ? `(${u.docs_count})` : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    <div className={canPickUser ? 'lg:col-span-3' : 'lg:col-span-4'}>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1 flex items-center gap-1">
                            <Layers size={11} /> Serie / Subserie TRD
                        </label>
                        <select
                            value={selectedSubserie}
                            onChange={e => setSelectedSubserie(e.target.value)}
                            className="w-full border border-slate-300 bg-white rounded-lg p-2 text-xs font-semibold outline-none focus:border-[#003893]"
                        >
                            <option value="all">Todas las Series / Subseries</option>
                            {seriesList.map(s => (
                                <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
                            ))}
                        </select>
                    </div>

                    <div className="lg:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1 flex items-center gap-1">
                            <StickyNote size={11} /> Agrupación Nota
                        </label>
                        <select
                            value={noteSplitMode}
                            onChange={e => setNoteSplitMode(e.target.value)}
                            className="w-full border border-slate-300 bg-white rounded-lg p-2 text-xs font-semibold outline-none focus:border-[#003893]"
                        >
                            <option value="auto">Bienestar por Línea</option>
                            <option value="exacta">Por Nota Exacta</option>
                            <option value="programa">Todas por Línea</option>
                            <option value="none">Sin separar Nota</option>
                        </select>
                    </div>

                    <div className="lg:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Caja Física
                        </label>
                        <select
                            value={selectedBoxFilter}
                            onChange={e => setSelectedBoxFilter(e.target.value)}
                            className="w-full border border-slate-300 bg-white rounded-lg p-2 text-xs font-semibold outline-none focus:border-[#003893]"
                        >
                            <option value="all">Todas las cajas</option>
                            <option value="__SIN_CAJA__">Sin caja asignada</option>
                            {boxesList.map(b => (
                                <option key={b} value={b}>Caja {b}</option>
                            ))}
                        </select>
                    </div>

                    <div className={canPickUser ? 'lg:col-span-2' : 'lg:col-span-4'}>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Buscar Nota / Usuaria / Código
                        </label>
                        <div className="relative">
                            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                placeholder="Póliza, Salud Oral, ficha..."
                                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 bg-white rounded-lg outline-none focus:border-[#003893]"
                            />
                        </div>
                    </div>
                </div>

                {/* Acciones Masivas, Tope de Folios y Auto-Empaque */}
                <div className="pt-2 border-t border-slate-200 flex flex-wrap justify-between items-center gap-3">
                    {is017 ? (
                        <div className="flex flex-wrap items-center gap-2.5">
                            <span className="text-xs font-bold text-slate-700">
                                Clasificación ({selectedCount}):
                            </span>
                            <select
                                value={batchClass}
                                onChange={e => setBatchClass(e.target.value)}
                                className="border border-slate-300 bg-white rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#0C2146] outline-none"
                            >
                                <option value="">— Sin marcar (en blanco) —</option>
                                <option value="PUBLICA">PÚBLICA</option>
                                <option value="CLASIFICADA">CLASIFICADA</option>
                                <option value="RESERVADA">RESERVADA</option>
                            </select>
                            <button
                                type="button"
                                onClick={handleApplyBatchClassification}
                                disabled={savingKey === 'BATCH_CLASS' || selectedCount === 0}
                                className="bg-[#0EA5E9] hover:bg-[#0284C7] text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                            >
                                {savingKey === 'BATCH_CLASS' ? 'Aplicando...' : 'Marcar Seleccionados'}
                            </button>

                            <div className="inline-flex items-center gap-1 ml-1 bg-white border border-slate-200 rounded-lg px-2 py-1">
                                <span className="text-[11px] font-bold text-slate-600">Tope folios:</span>
                                <input
                                    type="number"
                                    min="50"
                                    max="1000"
                                    value={maxFoliosRule}
                                    onChange={e => setMaxFoliosRule(e.target.value)}
                                    className="w-14 text-xs font-bold text-center outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={fetchDataset}
                                    className="text-[11px] font-extrabold text-[#003893] hover:underline cursor-pointer"
                                >
                                    Aplicar
                                </button>
                            </div>

                            {hasVirtualNoteLabels && (
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#003893] cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={includeAuthorLabel}
                                        onChange={e => setIncludeAuthorLabel(e.target.checked)}
                                        className="accent-[#003893]"
                                    />
                                    Incluir nombre usuaria en rótulo
                                </label>
                            )}
                        </div>
                    ) : (
                        <div className="text-xs text-slate-600 font-semibold">
                            Cajas detectadas: <strong>{boxLabels.length}</strong> · Si aún no ha asignado cajas a sus carpetas, use el asistente de empaque.
                        </div>
                    )}

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setShowAutoPack(v => !v)}
                            className="bg-white hover:bg-blue-50 text-[#003893] border border-blue-200 text-xs font-extrabold px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                            <Sparkles size={14} />
                            Asistente Auto-Empaque en Cajas
                        </button>
                        <button
                            type="button"
                            onClick={fetchDataset}
                            className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold p-1.5 rounded-lg cursor-pointer"
                            title="Refrescar datos"
                        >
                            <RefreshCw size={14} className={loading ? 'animate-spin text-[#003893]' : ''} />
                        </button>
                    </div>
                </div>

                {showAutoPack && (
                    <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 flex flex-wrap items-end gap-3">
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-[#0C2146] mb-1">Caja Inicial No.</label>
                            <input type="number" min="1" value={packStartBox} onChange={e => setPackStartBox(e.target.value)} className="w-24 border border-blue-300 bg-white rounded-lg p-1.5 text-xs font-bold text-center" />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-[#0C2146] mb-1">Carpetas por Caja</label>
                            <input type="number" min="1" max="30" value={packFoldersPerBox} onChange={e => setPackFoldersPerBox(e.target.value)} className="w-28 border border-blue-300 bg-white rounded-lg p-1.5 text-xs font-bold text-center" />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-[#0C2146] mb-1">Prefijo Caja (opc.)</label>
                            <input type="text" value={packPrefix} onChange={e => setPackPrefix(e.target.value)} placeholder="Ej: C-" className="w-24 border border-blue-300 bg-white rounded-lg p-1.5 text-xs" />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-[#0C2146] mb-1">No. Transferencia (NUT)</label>
                            <input type="text" value={packNut} onChange={e => setPackNut(e.target.value)} placeholder="Opcional" className="w-36 border border-blue-300 bg-white rounded-lg p-1.5 text-xs" />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-[#0C2146] mb-1">Año Transf.</label>
                            <input type="text" value={packYear} onChange={e => setPackYear(e.target.value)} className="w-20 border border-blue-300 bg-white rounded-lg p-1.5 text-xs text-center" />
                        </div>
                        <button
                            type="button"
                            onClick={handleRunAutoPack}
                            disabled={savingKey === 'AUTO_PACK'}
                            className="bg-[#003893] hover:bg-[#0C2146] text-white text-xs font-extrabold px-4 py-2 rounded-lg shadow-sm cursor-pointer"
                        >
                            {savingKey === 'AUTO_PACK' ? 'Empacando...' : 'Numerar Cajas y Posiciones'}
                        </button>
                    </div>
                )}
            </div>

            {statusMsg.text && (
                <div className={`p-3.5 rounded-xl flex items-center gap-2.5 border text-xs sm:text-sm font-semibold ${
                    statusMsg.type === 'success'
                        ? 'bg-blue-50 border-blue-200 text-blue-800'
                        : 'bg-red-50 border-red-200 text-red-800'
                }`}>
                    {statusMsg.type === 'success' ? <CheckCircle2 size={18} className="text-blue-600 flex-shrink-0" /> : <AlertCircle size={18} className="text-red-600 flex-shrink-0" />}
                    <span>{statusMsg.text}</span>
                </div>
            )}

            {/* GRILLA PRINCIPAL: TABLA INTERACTIVA + VISTA PREVIA OFICIAL SENA */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                <div className="xl:col-span-7 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
                        <span className="text-xs font-extrabold text-[#0C2146] uppercase">
                            {is017 ? `Rótulos de Carpeta (${visibleItems.length})` : `Rótulos de Caja (${visibleItems.length})`}
                        </span>
                        <span className="text-[11px] text-slate-500">
                            Clic en una fila para previsualizar el formato oficial
                        </span>
                    </div>

                    {loading ? (
                        <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 text-xs font-semibold">
                            <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-[#003893] animate-spin" />
                            <span>Calculando rótulos separados por Usuaria y Nota Adicional...</span>
                        </div>
                    ) : visibleItems.length === 0 ? (
                        <div className="py-14 px-6 text-center text-slate-500">
                            {is017 ? <Tag size={32} className="mx-auto mb-2 text-slate-300" /> : <Package size={32} className="mx-auto mb-2 text-slate-300" />}
                            <p className="font-bold text-sm text-slate-700 m-0">
                                {is017
                                    ? 'No hay carpetas disponibles con los filtros actuales.'
                                    : 'Aún no hay cajas asignadas a las carpetas filtradas.'}
                            </p>
                        </div>
                    ) : is017 ? (
                        <div className="overflow-x-auto max-h-[600px]">
                            <table className="w-full text-xs text-left border-collapse min-w-[760px]">
                                <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase sticky top-0 z-10">
                                    <tr>
                                        <th className="p-2.5 border-b text-center w-8">
                                            <input
                                                type="checkbox"
                                                checked={visibleItems.length > 0 && visibleItems.every(it => selectedKeys.has(it.key))}
                                                onChange={toggleSelectAllVisible}
                                                className="accent-[#003893]"
                                            />
                                        </th>
                                        <th className="p-2.5 border-b">Carpeta / Nota Adicional / Serie</th>
                                        <th className="p-2.5 border-b text-center w-28">Carpeta No / DE</th>
                                        <th className="p-2.5 border-b text-center w-32">Folios (Del - Al)</th>
                                        <th className="p-2.5 border-b text-center w-28">Caja / Pos.</th>
                                        <th className="p-2.5 border-b w-36">Clasificación (Usuaria)</th>
                                        <th className="p-2.5 border-b text-center w-24">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {visibleItems.map((row) => {
                                        const isSelected = previewItem?.key === row.key;
                                        const hasMultiFolders = Number(row.carpeta_total) > 1;
                                        return (
                                            <tr
                                                key={row.key}
                                                onClick={() => setPreviewKey(row.key)}
                                                className={`cursor-pointer transition-colors ${
                                                    isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                                                }`}
                                            >
                                                <td className="p-2 text-center" onClick={e => e.stopPropagation()}>
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedKeys.has(row.key)}
                                                        onChange={() => toggleSelectKey(row.key)}
                                                        className="accent-[#003893]"
                                                    />
                                                </td>
                                                <td className="p-2 max-w-[240px]">
                                                    <div className="font-bold text-[#0C2146] truncate" title={row.identificacion_expediente}>
                                                        {row.identificacion_expediente || row.expediente_code}
                                                    </div>
                                                    {row.is_virtual_note && (
                                                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                                            <span className="px-1.5 py-0.2 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold truncate max-w-[180px]">
                                                                {row.note_label}
                                                            </span>
                                                            {row.author_name && (
                                                                <span className="text-[10px] text-slate-600 font-semibold truncate max-w-[160px]">
                                                                    · {row.author_name}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                    <div className="text-[10px] text-slate-500 truncate">
                                                        {row.subseries_code || row.series_code} · {row.doc_count} docs
                                                    </div>
                                                </td>
                                                <td className="p-1.5 text-center" onClick={e => e.stopPropagation()}>
                                                    <div className="inline-flex items-center gap-1">
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={row.carpeta_no}
                                                            onChange={e => updateFolderFieldLocal(row.key, 'carpeta_no', e.target.value)}
                                                            className="w-10 p-1 text-center border border-slate-300 rounded font-bold text-xs"
                                                        />
                                                        <span className="text-slate-400 font-bold">/</span>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={row.carpeta_total}
                                                            onChange={e => updateFolderFieldLocal(row.key, 'carpeta_total', e.target.value)}
                                                            className="w-10 p-1 text-center border border-slate-300 rounded font-bold text-xs"
                                                        />
                                                    </div>
                                                    {hasMultiFolders && Number(row.carpeta_no) === 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => unifyExpedienteInSingleFolder(row)}
                                                            className="mt-1 block mx-auto text-[10px] text-[#003893] hover:underline font-bold cursor-pointer"
                                                            title="Si tiene unos folios de más de 200 y caben en 1 sola carpeta física, unifíquelos aquí"
                                                        >
                                                            <Minimize2 size={10} className="inline mr-0.5" />
                                                            Unir en 1 carpeta
                                                        </button>
                                                    )}
                                                </td>
                                                <td className="p-1.5 text-center" onClick={e => e.stopPropagation()}>
                                                    <div className="inline-flex items-center gap-1">
                                                        <input
                                                            type="text"
                                                            value={row.folio_del ?? ''}
                                                            onChange={e => updateFolderFieldLocal(row.key, 'folio_del', e.target.value)}
                                                            className="w-12 p-1 text-center border border-blue-300 bg-blue-50/40 rounded font-bold text-[#003893] text-xs"
                                                            placeholder="Del"
                                                        />
                                                        <span className="text-slate-400">-</span>
                                                        <input
                                                            type="text"
                                                            value={row.folio_al ?? ''}
                                                            onChange={e => updateFolderFieldLocal(row.key, 'folio_al', e.target.value)}
                                                            className="w-12 p-1 text-center border border-blue-300 bg-blue-50/40 rounded font-bold text-[#003893] text-xs"
                                                            placeholder="Al"
                                                        />
                                                    </div>
                                                </td>
                                                <td className="p-1.5 text-center" onClick={e => e.stopPropagation()}>
                                                    <div className="inline-flex items-center gap-1">
                                                        <input
                                                            type="text"
                                                            value={row.box_id ?? ''}
                                                            onChange={e => updateFolderFieldLocal(row.key, 'box_id', e.target.value)}
                                                            className="w-11 p-1 text-center border border-slate-300 rounded text-xs font-bold"
                                                            placeholder="Caja"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={row.box_position ?? ''}
                                                            onChange={e => updateFolderFieldLocal(row.key, 'box_position', e.target.value)}
                                                            className="w-10 p-1 text-center border border-slate-300 rounded text-xs"
                                                            placeholder="Pos"
                                                        />
                                                    </div>
                                                </td>
                                                <td className="p-1.5" onClick={e => e.stopPropagation()}>
                                                    <select
                                                        value={row.info_classification || ''}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            updateFolderFieldLocal(row.key, 'info_classification', val);
                                                            saveFolderLabel(row, { info_classification: val });
                                                        }}
                                                        className={`w-full p-1.5 rounded border text-xs font-bold outline-none ${
                                                            row.info_classification
                                                                ? 'border-blue-300 bg-blue-50 text-[#003893]'
                                                                : 'border-amber-300 bg-amber-50/70 text-amber-800'
                                                        }`}
                                                    >
                                                        <option value="">— Elegir —</option>
                                                        <option value="PUBLICA">PÚBLICA</option>
                                                        <option value="CLASIFICADA">CLASIFICADA</option>
                                                        <option value="RESERVADA">RESERVADA</option>
                                                    </select>
                                                </td>
                                                <td className="p-1.5 text-center whitespace-nowrap" onClick={e => e.stopPropagation()}>
                                                    <div className="inline-flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => saveFolderLabel(row)}
                                                            disabled={savingKey === row.key}
                                                            className="p-1.5 rounded bg-[#003893] hover:bg-[#0C2146] text-white cursor-pointer"
                                                            title="Guardar cambios de esta carpeta"
                                                        >
                                                            <Save size={13} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleExport('pdf', [row])}
                                                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-[#0C2146] cursor-pointer"
                                                            title="Descargar PDF de este rótulo"
                                                        >
                                                            <Download size={13} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => resetAutoFolders(row)}
                                                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                                                            title="Restaurar cálculo automático (base 200 folios)"
                                                        >
                                                            <RotateCcw size={12} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="overflow-x-auto max-h-[600px]">
                            <table className="w-full text-xs text-left border-collapse min-w-[700px]">
                                <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase sticky top-0 z-10">
                                    <tr>
                                        <th className="p-2.5 border-b text-center w-8">
                                            <input
                                                type="checkbox"
                                                checked={visibleItems.length > 0 && visibleItems.every(it => selectedKeys.has(it.key))}
                                                onChange={toggleSelectAllVisible}
                                                className="accent-[#003893]"
                                            />
                                        </th>
                                        <th className="p-2.5 border-b w-20 text-center">Caja</th>
                                        <th className="p-2.5 border-b">Series / Subseries Contenidas</th>
                                        <th className="p-2.5 border-b text-center w-24">Carpetas</th>
                                        <th className="p-2.5 border-b w-28">Depósito</th>
                                        <th className="p-2.5 border-b w-28">Estante</th>
                                        <th className="p-2.5 border-b w-32">Transf. NUT / Año</th>
                                        <th className="p-2.5 border-b text-center w-20">Acción</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {visibleItems.map((b) => {
                                        const isSelected = previewItem?.key === b.key;
                                        return (
                                            <tr
                                                key={b.key}
                                                onClick={() => setPreviewKey(b.key)}
                                                className={`cursor-pointer transition-colors ${isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'}`}
                                            >
                                                <td className="p-2 text-center" onClick={e => e.stopPropagation()}>
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedKeys.has(b.key)}
                                                        onChange={() => toggleSelectKey(b.key)}
                                                        className="accent-[#003893]"
                                                    />
                                                </td>
                                                <td className="p-2 text-center">
                                                    <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-[#0C2146] text-white font-extrabold text-xs">
                                                        {b.box_id}
                                                    </span>
                                                </td>
                                                <td className="p-2 max-w-[220px]">
                                                    <div className="font-bold text-slate-800 truncate" title={b.subseries_name || b.series_name}>
                                                        {b.subseries_name || b.series_name}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500 truncate">
                                                        {b.subseries_code || b.series_code} · {b.expedientes_en_caja} unid.
                                                    </div>
                                                </td>
                                                <td className="p-1.5 text-center font-bold text-[#003893]" onClick={e => e.stopPropagation()}>
                                                    <div className="inline-flex items-center gap-1">
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={b.carpetas_de}
                                                            onChange={e => updateBoxFieldLocal(b.key, 'carpetas_de', e.target.value)}
                                                            className="w-10 p-1 text-center border border-slate-300 rounded text-xs"
                                                        />
                                                        <span>a</span>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={b.carpetas_a}
                                                            onChange={e => updateBoxFieldLocal(b.key, 'carpetas_a', e.target.value)}
                                                            className="w-10 p-1 text-center border border-slate-300 rounded text-xs"
                                                        />
                                                    </div>
                                                </td>
                                                <td className="p-1.5" onClick={e => e.stopPropagation()}>
                                                    <input
                                                        type="text"
                                                        value={b.deposito || ''}
                                                        onChange={e => updateBoxFieldLocal(b.key, 'deposito', e.target.value)}
                                                        placeholder="Ej: 1"
                                                        className="w-full p-1.5 border border-slate-300 rounded text-xs text-center font-bold"
                                                    />
                                                </td>
                                                <td className="p-1.5" onClick={e => e.stopPropagation()}>
                                                    <input
                                                        type="text"
                                                        value={b.estante || ''}
                                                        onChange={e => updateBoxFieldLocal(b.key, 'estante', e.target.value)}
                                                        placeholder="Ej: E-04"
                                                        className="w-full p-1.5 border border-slate-300 rounded text-xs text-center font-bold"
                                                    />
                                                </td>
                                                <td className="p-1.5" onClick={e => e.stopPropagation()}>
                                                    <div className="flex gap-1">
                                                        <input
                                                            type="text"
                                                            value={b.transfer_nut || ''}
                                                            onChange={e => updateBoxFieldLocal(b.key, 'transfer_nut', e.target.value)}
                                                            placeholder="NUT"
                                                            className="w-20 p-1 border border-slate-300 rounded text-xs"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={b.transfer_year || ''}
                                                            onChange={e => updateBoxFieldLocal(b.key, 'transfer_year', e.target.value)}
                                                            placeholder="Año"
                                                            className="w-12 p-1 border border-slate-300 rounded text-xs text-center"
                                                        />
                                                    </div>
                                                </td>
                                                <td className="p-1.5 text-center whitespace-nowrap" onClick={e => e.stopPropagation()}>
                                                    <div className="inline-flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => saveBoxLabel(b)}
                                                            disabled={savingKey === b.key}
                                                            className="p-1.5 rounded bg-[#003893] hover:bg-[#0C2146] text-white cursor-pointer"
                                                            title="Guardar Depósito, Estante y NUT"
                                                        >
                                                            <Save size={13} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleExport('pdf', [b])}
                                                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-[#0C2146] cursor-pointer"
                                                            title="Descargar PDF de esta caja"
                                                        >
                                                            <Download size={13} />
                                                        </button>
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

                {/* COLUMNA DERECHA: VISTA PREVIA OFICIAL EN PAPEL BLANCO (.inv-hoja) */}
                <div className="xl:col-span-5 bg-slate-100 p-4 rounded-xl border border-slate-200">
                    <div className="flex justify-between items-center mb-3">
                        <span className="text-xs font-extrabold text-[#0C2146] uppercase flex items-center gap-1.5">
                            <Eye size={14} className="text-[#003893]" />
                            Vista Previa Oficial ({is017 ? 'GD-F-017 v04' : 'GD-F-018 v03'})
                        </span>
                        {previewItem && (
                            <div className="flex gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => handleExport('pdf', [previewItem])}
                                    className="text-[11px] font-bold bg-[#003893] text-white px-2.5 py-1 rounded hover:bg-[#0C2146] cursor-pointer"
                                >
                                    PDF Individual
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleExport('xlsx', [previewItem])}
                                    className="text-[11px] font-bold bg-emerald-700 text-white px-2.5 py-1 rounded hover:bg-emerald-800 cursor-pointer"
                                >
                                    Excel .xlsx
                                </button>
                            </div>
                        )}
                    </div>

                    {!previewItem ? (
                        <div className="bg-white rounded-lg p-10 text-center text-xs text-slate-400 border border-dashed border-slate-300">
                            Seleccione una fila para previsualizar el rótulo oficial SENA.
                        </div>
                    ) : is017 ? (
                        <div className="inv-hoja bg-white p-3 rounded shadow border border-slate-300 text-black font-sans">
                            <table className="w-full border-collapse text-[10px] text-black" style={{ border: '1.5px solid #000' }}>
                                <tbody>
                                    <tr>
                                        <td rowSpan={2} colSpan={2} className="border border-black p-1.5 text-center w-20">
                                            <img src={SENA_LOGO_SVG_B64} alt="SENA" className="h-10 mx-auto" />
                                        </td>
                                        <td colSpan={4} className="border border-black p-1 text-center font-bold text-[10px]">
                                            PROCESO GESTIÓN DOCUMENTAL
                                        </td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold text-[9px]">
                                            VERSIÓN: 04
                                        </td>
                                    </tr>
                                    <tr>
                                        <td colSpan={4} className="border border-black p-1 text-center font-bold text-[10px]">
                                            FORMATO RÓTULO DE CARPETA
                                        </td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold text-[9px]">
                                            CÓDIGO: GD-F-017
                                        </td>
                                    </tr>
                                    <tr>
                                        <td colSpan={8} style={{ backgroundColor: '#575757', height: '7px', border: '1px solid #000' }} />
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">SEDE</td>
                                        <td colSpan={3} className="border border-black p-1">{previewItem.sede}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.cod_sede}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">UNIDAD ADMINISTRATIVA</td>
                                        <td colSpan={3} className="border border-black p-1">{previewItem.unidad_administrativa}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.cod_unidad}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">OFICINA PRODUCTORA</td>
                                        <td colSpan={3} className="border border-black p-1">{previewItem.oficina_productora}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.cod_oficina}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">SERIE</td>
                                        <td colSpan={3} className="border border-black p-1">{previewItem.series_name}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.series_code}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">SUBSERIE</td>
                                        <td colSpan={3} className="border border-black p-1">{previewItem.subseries_name}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.subseries_code}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1.5 font-bold">IDENTIFICACIÓN DEL EXPEDIENTE</td>
                                        <td colSpan={6} className="border border-black p-1.5 font-bold">{previewItem.identificacion_expediente}</td>
                                    </tr>
                                    <tr>
                                        <td rowSpan={2} colSpan={2} className="border border-black p-1 font-bold">FECHAS EXTREMAS</td>
                                        <td colSpan={3} className="border border-black p-0.5 text-center font-bold text-[8.5px]">INICIAL: AAAA  MM  DD</td>
                                        <td colSpan={3} className="border border-black p-0.5 text-center font-bold text-[8.5px]">FINAL: AAAA  MM  DD</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={3} className="border border-black p-1 text-center font-mono">{formatSenaDateSpaced(previewItem.fecha_inicial)}</td>
                                        <td colSpan={3} className="border border-black p-1 text-center font-mono">{formatSenaDateSpaced(previewItem.fecha_final)}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">FOLIOS</td>
                                        <td className="border border-black p-1 font-bold text-center">DEL</td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold">{previewItem.folio_del}</td>
                                        <td className="border border-black p-1 font-bold text-center">AL</td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold">{previewItem.folio_al}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">CARPETA</td>
                                        <td className="border border-black p-1 font-bold text-center">No.</td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold">{previewItem.carpeta_no}</td>
                                        <td className="border border-black p-1 font-bold text-center">DE</td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold">{previewItem.carpeta_total}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">TRANSFERENCIA</td>
                                        <td className="border border-black p-1 font-bold text-center text-[8.5px]">NÚMERO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.transfer_nut}</td>
                                        <td className="border border-black p-1 font-bold text-center">AÑO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.transfer_year}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">CAJA No</td>
                                        <td colSpan={3} className="border border-black p-1 text-center font-bold">{previewItem.box_id}</td>
                                        <td colSpan={2} className="border border-black p-1 font-bold text-center text-[8.5px]">No. POSICIÓN EN LA CAJA</td>
                                        <td className="border border-black p-1 text-center font-bold">{previewItem.box_position}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold text-[8.5px]">NIVEL DE CLASIFICACIÓN DE INFORMACIÓN</td>
                                        {(['PUBLICA', 'CLASIFICADA', 'RESERVADA']).map((lvl) => {
                                            const labelTxt = lvl === 'PUBLICA' ? 'PÚBLICA' : lvl;
                                            const active = String(previewItem.info_classification || '').toUpperCase().startsWith(lvl.slice(0, 4));
                                            return (
                                                <React.Fragment key={lvl}>
                                                    <td
                                                        onClick={() => {
                                                            const nextVal = active ? '' : lvl;
                                                            updateFolderFieldLocal(previewItem.key, 'info_classification', nextVal);
                                                            saveFolderLabel(previewItem, { info_classification: nextVal });
                                                        }}
                                                        className="border border-black p-1 font-bold text-center text-[8.5px] cursor-pointer hover:bg-yellow-50"
                                                    >
                                                        {labelTxt}
                                                    </td>
                                                    <td
                                                        onClick={() => {
                                                            const nextVal = active ? '' : lvl;
                                                            updateFolderFieldLocal(previewItem.key, 'info_classification', nextVal);
                                                            saveFolderLabel(previewItem, { info_classification: nextVal });
                                                        }}
                                                        className="border border-black p-1 text-center font-extrabold cursor-pointer hover:bg-yellow-50 w-7"
                                                    >
                                                        {active ? 'X' : ''}
                                                    </td>
                                                </React.Fragment>
                                            );
                                        })}
                                    </tr>
                                    <tr>
                                        <td colSpan={8} style={{ backgroundColor: '#575757', height: '7px', border: '1px solid #000' }} />
                                    </tr>
                                </tbody>
                            </table>
                            <div className="text-[11px] text-slate-500 mt-2 text-center">
                                Tip: También puede hacer clic directamente sobre <strong>PÚBLICA / CLASIFICADA / RESERVADA</strong> en la vista previa para colocar la <strong>X</strong>.
                            </div>
                        </div>
                    ) : (
                        <div className="inv-hoja bg-white p-3 rounded shadow border border-slate-300 text-black font-sans">
                            <table className="w-full border-collapse text-[10px] text-black" style={{ border: '1.5px solid #000' }}>
                                <tbody>
                                    <tr>
                                        <td rowSpan={2} colSpan={2} className="border border-black p-1.5 text-center w-20">
                                            <img src={SENA_LOGO_SVG_B64} alt="SENA" className="h-10 mx-auto" />
                                        </td>
                                        <td colSpan={5} className="border border-black p-1 text-center font-bold text-[10px]">
                                            PROCESO GESTIÓN DOCUMENTAL
                                        </td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold text-[9px]">
                                            VERSIÓN: 03
                                        </td>
                                    </tr>
                                    <tr>
                                        <td colSpan={5} className="border border-black p-1 text-center font-bold text-[10px]">
                                            FORMATO RÓTULO DE CAJA
                                        </td>
                                        <td colSpan={2} className="border border-black p-1 text-center font-bold text-[9px]">
                                            CÓDIGO: GD-F-018
                                        </td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">SEDE</td>
                                        <td colSpan={4} className="border border-black p-1">{previewItem.sede}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.cod_sede}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">UNIDAD ADMINISTRATIVA</td>
                                        <td colSpan={4} className="border border-black p-1">{previewItem.unidad_administrativa}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.cod_unidad}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">OFICINA PRODUCTORA</td>
                                        <td colSpan={4} className="border border-black p-1">{previewItem.oficina_productora}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.cod_oficina}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">SERIE</td>
                                        <td colSpan={4} className="border border-black p-1">{previewItem.series_name}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.series_code}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1 font-bold">SUBSERIE</td>
                                        <td colSpan={4} className="border border-black p-1">{previewItem.subseries_name}</td>
                                        <td className="border border-black p-1 font-bold text-center">CÓDIGO</td>
                                        <td colSpan={2} className="border border-black p-1 text-center">{previewItem.subseries_code}</td>
                                    </tr>
                                    <tr>
                                        <td rowSpan={2} colSpan={2} className="border border-black p-1 font-bold">FECHAS EXTREMAS</td>
                                        <td colSpan={3} className="border border-black p-0.5 text-center font-bold text-[8.5px]">INICIAL: AAAA  MM  DD</td>
                                        <td colSpan={4} className="border border-black p-0.5 text-center font-bold text-[8.5px]">FINAL: AAAA  MM  DD</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={3} className="border border-black p-1 text-center font-mono">{formatSenaDateSpaced(previewItem.fecha_inicial)}</td>
                                        <td colSpan={4} className="border border-black p-1 text-center font-mono">{formatSenaDateSpaced(previewItem.fecha_final)}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1.5 font-bold">CARPETAS</td>
                                        <td colSpan={3} className="border border-black p-1.5 font-bold">DE: &nbsp;{previewItem.carpetas_de}</td>
                                        <td colSpan={4} className="border border-black p-1.5 font-bold">A: &nbsp;{previewItem.carpetas_a}</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={2} className="border border-black p-1.5 font-bold">TRANSFERENCIA</td>
                                        <td colSpan={3} className="border border-black p-1.5 font-bold">NÚMERO: &nbsp;{previewItem.transfer_nut}</td>
                                        <td colSpan={4} className="border border-black p-1.5 font-bold">AÑO: &nbsp;{previewItem.transfer_year}</td>
                                    </tr>
                                    {previewItem.responsables && (
                                        <tr>
                                            <td colSpan={2} className="border border-black p-1 font-bold text-[8.5px]">RESPONSABLES</td>
                                            <td colSpan={7} className="border border-black p-1 font-bold text-[9px]">{previewItem.responsables}</td>
                                        </tr>
                                    )}
                                    <tr>
                                        <td colSpan={3} className="border border-black p-1 text-center font-bold bg-gray-50">CAJA</td>
                                        <td colSpan={3} className="border border-black p-1 text-center font-bold bg-gray-50">DEPÓSITO</td>
                                        <td colSpan={3} className="border border-black p-1 text-center font-bold bg-gray-50">ESTANTE</td>
                                    </tr>
                                    <tr>
                                        <td colSpan={3} className="border border-black p-3 text-center font-extrabold text-sm">{previewItem.box_id}</td>
                                        <td colSpan={3} className="border border-black p-3 text-center font-extrabold text-sm">{previewItem.deposito}</td>
                                        <td colSpan={3} className="border border-black p-3 text-center font-extrabold text-sm">{previewItem.estante}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default RotulosArchivo;
