import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import {
    ExternalLink, Download, Maximize2, Minimize2, Search,
    ChevronLeft, ChevronRight, FileText, Folder, Mail
} from 'lucide-react';
import { getFormatMeta, formatFileSize } from '../utils/fileFormatUtils';

export default function UniversalDocumentViewer({
    fileUrl,
    docId = null,
    rawFile = null,
    fileName = '',
    onTextExtracted,
    activeTargetName,
    height = 780,
    showOcrTools = true
}) {
    const [viewerMode, setViewerMode] = useState('native'); // 'native' | 'ocr'
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [resolvedBlobUrl, setResolvedBlobUrl] = useState(null);
    const [mediaKind, setMediaKind] = useState('pdf'); // 'pdf' | 'image' | 'video' | 'audio' | 'rich'
    const [richPreview, setRichPreview] = useState(null);
    const [activeSheetIdx, setActiveSheetIdx] = useState(0);
    const [sheetSearch, setSheetSearch] = useState('');
    const [activeSlideIdx, setActiveSlideIdx] = useState(0);
    const [showAllSlides, setShowAllSlides] = useState(true);
    const [loadingDoc, setLoadingDoc] = useState(false);
    const [loadError, setLoadError] = useState(null);

    const [pdf, setPdf] = useState(null);
    const [pageNumber, setPageNumber] = useState(1);
    const [numPages, setNumPages] = useState(0);
    const [scale, setScale] = useState(1.15);
    const [isOcrLoading, setIsOcrLoading] = useState(false);

    const pdfBytesRef = useRef(null);
    const canvasRef = useRef(null);
    const containerRef = useRef(null);
    const renderTaskRef = useRef(null);
    const isSelectingRef = useRef(false);
    const startCoordsRef = useRef({ x: 0, y: 0 });
    const [selection, setSelection] = useState(null);

    const inferredDocId = docId || (() => {
        const m = String(fileUrl || '').match(/\/api\/documents\/file\/(\d+)/);
        return m ? m[1] : null;
    })();

    const effectiveName = rawFile?.name || fileName || '';
    const fmt = getFormatMeta(effectiveName || fileUrl || '');

    useEffect(() => {
        const handleGlobalMouseUp = () => {
            if (isSelectingRef.current) {
                isSelectingRef.current = false;
                setSelection(prev => (prev && (prev.width < 10 || prev.height < 10) ? null : prev));
            }
        };
        window.addEventListener('mouseup', handleGlobalMouseUp);
        return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
    }, []);

    useEffect(() => {
        if (!isFullscreen) return;
        const onKey = (e) => {
            if (e.key === 'Escape') setIsFullscreen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isFullscreen]);

    useEffect(() => {
        let cancelled = false;
        let createdUrl = null;

        setLoadError(null);
        setPdf(null);
        setNumPages(0);
        setPageNumber(1);
        setSelection(null);
        setRichPreview(null);
        setActiveSheetIdx(0);
        setSheetSearch('');
        setActiveSlideIdx(0);
        setViewerMode('native');
        pdfBytesRef.current = null;

        const lowerName = String(effectiveName || fileUrl || '').toLowerCase();
        const isTiff = Boolean((rawFile?.type && /tiff?/i.test(rawFile.type)) || /\.tiff?$/i.test(lowerName));
        const isImg = !isTiff && (
            Boolean(rawFile?.type && rawFile.type.startsWith('image/')) ||
            /\.(jpe?g|png|gif|webp|bmp)$/i.test(lowerName)
        );
        const isPdf = Boolean(
            rawFile?.type === 'application/pdf' ||
            /\.pdf$/i.test(lowerName) ||
            (!effectiveName && !rawFile && fileUrl && fmt.kind === 'pdf')
        );
        const isVideo = Boolean((rawFile?.type && rawFile.type.startsWith('video/')) || /\.(mp4|webm|mov|m4v|ogv)$/i.test(lowerName));
        const isAudio = Boolean((rawFile?.type && rawFile.type.startsWith('audio/')) || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(lowerName));

        const loadSource = async () => {
            if (!rawFile && !fileUrl && !inferredDocId) {
                setResolvedBlobUrl(null);
                return;
            }
            setLoadingDoc(true);
            try {
                if (isTiff && rawFile) {
                    const fd = new FormData();
                    fd.append('file', rawFile);
                    const resp = await axios.post('/api/documents/preview-tiff', fd, { responseType: 'blob' });
                    if (cancelled) return;
                    createdUrl = URL.createObjectURL(new Blob([resp.data], { type: 'image/png' }));
                    setMediaKind('image');
                    setResolvedBlobUrl(createdUrl);
                    return;
                }

                if (isImg) {
                    if (rawFile) {
                        createdUrl = URL.createObjectURL(rawFile);
                        if (cancelled) return;
                        setMediaKind('image');
                        setResolvedBlobUrl(createdUrl);
                    } else if (fileUrl) {
                        const resp = await axios.get(fileUrl, { responseType: 'blob' });
                        if (cancelled) return;
                        createdUrl = URL.createObjectURL(resp.data);
                        setMediaKind('image');
                        setResolvedBlobUrl(createdUrl);
                    }
                    return;
                }

                if (isVideo || isAudio) {
                    const mKind = isVideo ? 'video' : 'audio';
                    if (rawFile) {
                        createdUrl = URL.createObjectURL(rawFile);
                        if (cancelled) return;
                        setMediaKind(mKind);
                        setResolvedBlobUrl(createdUrl);
                    } else if (fileUrl) {
                        setMediaKind(mKind);
                        setResolvedBlobUrl(fileUrl);
                    }
                    return;
                }

                if (isPdf) {
                    if (rawFile) {
                        const ab = await rawFile.arrayBuffer();
                        if (cancelled) return;
                        pdfBytesRef.current = ab;
                        createdUrl = URL.createObjectURL(new Blob([ab], { type: 'application/pdf' }));
                        setMediaKind('pdf');
                        setResolvedBlobUrl(createdUrl);
                    } else if (fileUrl) {
                        if (String(fileUrl).startsWith('blob:')) {
                            const r = await fetch(fileUrl);
                            const ab = await r.arrayBuffer();
                            if (cancelled) return;
                            pdfBytesRef.current = ab;
                            createdUrl = URL.createObjectURL(new Blob([ab], { type: 'application/pdf' }));
                            setMediaKind('pdf');
                            setResolvedBlobUrl(createdUrl);
                        } else {
                            const resp = await axios.get(fileUrl, { responseType: 'arraybuffer' });
                            if (cancelled) return;
                            const ct = String(resp.headers?.['content-type'] || '').toLowerCase();
                            if (ct.startsWith('image/')) {
                                createdUrl = URL.createObjectURL(new Blob([resp.data], { type: ct }));
                                setMediaKind('image');
                                setResolvedBlobUrl(createdUrl);
                            } else {
                                pdfBytesRef.current = resp.data;
                                createdUrl = URL.createObjectURL(new Blob([resp.data], { type: 'application/pdf' }));
                                setMediaKind('pdf');
                                setResolvedBlobUrl(createdUrl);
                            }
                        }
                    }
                    return;
                }

                // Non-PDF, non-image, non-media -> Word, Excel, PowerPoint, Email, ZIP, Text, Other!
                if (rawFile) {
                    createdUrl = URL.createObjectURL(rawFile);
                    setResolvedBlobUrl(createdUrl);
                    const fd = new FormData();
                    fd.append('file', rawFile);
                    const resp = await axios.post('/api/documents/preview-staged', fd);
                    if (cancelled) return;
                    setMediaKind('rich');
                    setRichPreview(resp.data);
                } else if (inferredDocId) {
                    setResolvedBlobUrl(`/api/documents/file/${inferredDocId}?download=1`);
                    const resp = await axios.get(`/api/documents/preview/${inferredDocId}`);
                    if (cancelled) return;
                    setMediaKind('rich');
                    setRichPreview(resp.data);
                } else if (fileUrl) {
                    setResolvedBlobUrl(fileUrl);
                    setMediaKind('rich');
                    setRichPreview({ kind: 'other', fileName: effectiveName, ext: fmt.ext });
                }
            } catch (err) {
                if (!cancelled) {
                    console.error('Error cargando vista previa:', err);
                    let msg = 'No se pudo generar la vista previa del documento.';
                    try {
                        if (err.response?.data instanceof ArrayBuffer) {
                            const parsed = JSON.parse(new TextDecoder().decode(err.response.data));
                            if (parsed?.error) msg = parsed.error;
                        } else if (err.response?.data?.error) {
                            msg = err.response.data.error;
                        }
                    } catch (_) {}
                    setLoadError(msg);
                }
            } finally {
                if (!cancelled) setLoadingDoc(false);
            }
        };

        loadSource();

        return () => {
            cancelled = true;
            if (createdUrl) {
                try { URL.revokeObjectURL(createdUrl); } catch (_) {}
            }
        };
    }, [rawFile, fileUrl, fileName, inferredDocId]);

    // Load pdfjsLib from in-memory ArrayBuffer when OCR mode is selected
    useEffect(() => {
        if (viewerMode !== 'ocr' || mediaKind !== 'pdf' || !pdfBytesRef.current) return;
        let cancelled = false;

        const loadForOcr = () => {
            if (!window.pdfjsLib) {
                setTimeout(() => { if (!cancelled) loadForOcr(); }, 120);
                return;
            }
            try {
                const copyBytes = new Uint8Array(pdfBytesRef.current.slice(0));
                const loadingTask = window.pdfjsLib.getDocument({ data: copyBytes });
                loadingTask.promise.then(
                    (loadedPdf) => {
                        if (cancelled) return;
                        setPdf(loadedPdf);
                        setNumPages(loadedPdf.numPages);
                    },
                    () => {
                        if (!cancelled) setViewerMode('native');
                    }
                );
            } catch (_) {
                if (!cancelled) setViewerMode('native');
            }
        };

        loadForOcr();
        return () => { cancelled = true; };
    }, [viewerMode, mediaKind, resolvedBlobUrl]);

    useEffect(() => {
        if (viewerMode !== 'ocr' || !pdf) return;
        pdf.getPage(pageNumber).then((page) => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const context = canvas.getContext('2d');
            const viewport = page.getViewport({ scale });
            canvas.height = viewport.height;
            canvas.width = viewport.width;

            if (renderTaskRef.current) {
                try { renderTaskRef.current.cancel(); } catch (_) {}
            }

            const renderTask = page.render({ canvasContext: context, viewport });
            renderTaskRef.current = renderTask;
            renderTask.promise.then(
                () => { renderTaskRef.current = null; },
                () => {}
            );
        });
    }, [viewerMode, pdf, pageNumber, scale]);

    const handleMouseDown = (e) => {
        if (isOcrLoading || !containerRef.current) return;
        e.preventDefault();
        const rect = containerRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        isSelectingRef.current = true;
        startCoordsRef.current = { x, y };
        setSelection({ x, y, width: 0, height: 0 });
    };

    const handleMouseMove = (e) => {
        if (!isSelectingRef.current || !containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        const currentX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const currentY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        setSelection({
            x: Math.min(startCoordsRef.current.x, currentX),
            y: Math.min(startCoordsRef.current.y, currentY),
            width: Math.abs(startCoordsRef.current.x - currentX),
            height: Math.abs(startCoordsRef.current.y - currentY)
        });
    };

    const handleExtract = async () => {
        if (!selection || !canvasRef.current) return;
        setIsOcrLoading(true);
        try {
            const canvas = canvasRef.current;
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / rect.width;
            const scaleY = canvas.height / rect.height;

            const cropCanvas = document.createElement('canvas');
            cropCanvas.width = selection.width * scaleX;
            cropCanvas.height = selection.height * scaleY;
            const cropCtx = cropCanvas.getContext('2d');
            cropCtx.fillStyle = '#FFFFFF';
            cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
            cropCtx.drawImage(
                canvas,
                selection.x * scaleX,
                selection.y * scaleY,
                selection.width * scaleX,
                selection.height * scaleY,
                0,
                0,
                cropCanvas.width,
                cropCanvas.height
            );

            const base64Image = cropCanvas.toDataURL('image/jpeg', 0.95);
            const token = localStorage.getItem('token');
            const response = await axios.post('/api/ai/ocr-image', { image: base64Image }, {
                headers: { Authorization: `Bearer ${token}` }
            });

            if (response.data.text && response.data.text.trim()) {
                onTextExtracted(response.data.text.trim());
                setSelection(null);
            } else {
                alert('La IA no detectó texto claro en la zona seleccionada.');
            }
        } catch (error) {
            alert('Error al extraer texto con IA: ' + (error.response?.data?.error || error.message));
        } finally {
            setIsOcrLoading(false);
        }
    };

    const downloadHref = inferredDocId
        ? `/api/documents/file/${inferredDocId}?download=1`
        : resolvedBlobUrl;

    const renderRichBody = () => {
        if (!richPreview) return null;

        if (richPreview.kind === 'spreadsheet') {
            const sheets = richPreview.sheets || [];
            const curSheet = sheets[activeSheetIdx] || sheets[0];
            const q = sheetSearch.trim().toLowerCase();
            const visibleRows = curSheet
                ? (curSheet.rows || []).filter((r, rIdx) => rIdx === 0 || !q || r.some(c => String(c || '').toLowerCase().includes(q)))
                : [];

            return (
                <div className="w-full h-full flex flex-col bg-white">
                    <div className="bg-blue-50 border-b border-blue-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
                            {sheets.map((sh, sIdx) => (
                                <button
                                    key={sh.name || sIdx}
                                    type="button"
                                    onClick={() => setActiveSheetIdx(sIdx)}
                                    className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
                                        activeSheetIdx === sIdx
                                            ? 'bg-blue-700 text-white shadow-sm'
                                            : 'bg-white text-blue-900 border border-blue-200 hover:bg-blue-100'
                                    }`}
                                >
                                    📗 {sh.name} ({sh.totalRows})
                                </button>
                            ))}
                        </div>
                        <div className="relative">
                            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={sheetSearch}
                                onChange={(e) => setSheetSearch(e.target.value)}
                                placeholder="Filtrar celdas en esta hoja..."
                                className="pl-7 pr-3 py-1 text-xs border border-blue-300 rounded-lg bg-white focus:ring-2 focus:ring-blue-500 outline-none w-52"
                            />
                        </div>
                    </div>

                    <div className="flex-1 overflow-auto">
                        {!curSheet || visibleRows.length === 0 ? (
                            <div className="p-10 text-center text-xs text-slate-400">Hoja sin filas visibles para este filtro.</div>
                        ) : (
                            <table className="min-w-full border-collapse text-xs text-slate-800">
                                <thead className="sticky top-0 z-10 bg-slate-100 shadow-sm">
                                    <tr>
                                        <th className="border border-slate-300 px-2 py-1.5 text-center text-[10px] font-bold text-slate-500 bg-slate-200 w-10">#</th>
                                        {visibleRows[0].map((hdr, cIdx) => (
                                            <th key={cIdx} className="border border-slate-300 px-2.5 py-1.5 text-left font-bold text-slate-800 bg-slate-100 whitespace-nowrap">
                                                {hdr !== '' ? hdr : `Col ${cIdx + 1}`}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleRows.slice(1).map((row, rIdx) => (
                                        <tr key={rIdx} className={rIdx % 2 === 0 ? 'bg-white hover:bg-blue-50/50' : 'bg-slate-50/70 hover:bg-blue-50/50'}>
                                            <td className="border border-slate-200 px-2 py-1 text-center text-[10px] text-slate-400 font-mono bg-slate-100">{rIdx + 2}</td>
                                            {row.map((cell, cIdx) => (
                                                <td key={cIdx} className="border border-slate-200 px-2.5 py-1 max-w-[320px] break-words">
                                                    {cell}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </div>
            );
        }

        if (richPreview.kind === 'html_doc') {
            return (
                <div className="w-full h-full overflow-auto bg-slate-200 p-4 sm:p-6">
                    <div
                        className="max-w-4xl mx-auto bg-white shadow-xl rounded-lg p-6 sm:p-10 text-slate-800 text-sm leading-relaxed border border-slate-300 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-3 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_p]:mb-2.5 [&_img]:max-w-full [&_img]:h-auto"
                        dangerouslySetInnerHTML={{ __html: richPreview.html }}
                    />
                </div>
            );
        }

        if (richPreview.kind === 'slides') {
            const slides = richPreview.slides || [];
            const shown = showAllSlides ? slides : (slides[activeSlideIdx] ? [slides[activeSlideIdx]] : []);
            return (
                <div className="w-full h-full flex flex-col bg-slate-700">
                    <div className="bg-orange-50 border-b border-orange-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-orange-900">
                            📙 Presentación ({slides.length} diapositiva{slides.length !== 1 ? 's' : ''})
                        </span>
                        <div className="flex items-center gap-2">
                            {!showAllSlides && slides.length > 1 && (
                                <div className="flex items-center gap-1">
                                    <button
                                        type="button"
                                        disabled={activeSlideIdx <= 0}
                                        onClick={() => setActiveSlideIdx(i => Math.max(0, i - 1))}
                                        className="px-2 py-0.5 rounded bg-white border border-orange-300 disabled:opacity-40"
                                    >
                                        <ChevronLeft size={14} />
                                    </button>
                                    <span className="font-bold text-orange-950">{activeSlideIdx + 1} / {slides.length}</span>
                                    <button
                                        type="button"
                                        disabled={activeSlideIdx >= slides.length - 1}
                                        onClick={() => setActiveSlideIdx(i => Math.min(slides.length - 1, i + 1))}
                                        className="px-2 py-0.5 rounded bg-white border border-orange-300 disabled:opacity-40"
                                    >
                                        <ChevronRight size={14} />
                                    </button>
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowAllSlides(s => !s)}
                                className="px-2.5 py-1 rounded-md bg-orange-600 hover:bg-orange-700 text-white font-bold"
                            >
                                {showAllSlides ? 'Ver 1 por 1' : 'Ver todas'}
                            </button>
                        </div>
                    </div>
                    <div className="flex-1 overflow-auto p-5 space-y-5">
                        {shown.length === 0 ? (
                            <div className="bg-white rounded-xl p-8 text-center text-xs text-slate-500 max-w-lg mx-auto">
                                Presentación sin texto estructurado visible. Use el botón <strong>Descargar</strong> arriba a la derecha para abrirla en PowerPoint.
                            </div>
                        ) : shown.map((sl) => (
                            <div key={sl.number} className="max-w-4xl mx-auto bg-white rounded-xl shadow-2xl border-t-8 border-orange-500 p-6 sm:p-8 min-h-[340px] flex flex-col justify-between">
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase">
                                        <span>Diapositiva {sl.number}</span>
                                        <span>{effectiveName}</span>
                                    </div>
                                    <h3 className="text-lg sm:text-xl font-extrabold text-[#0C2146] border-b border-slate-100 pb-2">
                                        {sl.title}
                                    </h3>
                                    {sl.bullets?.length > 0 && (
                                        <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                                            {sl.bullets.map((b, bi) => <li key={bi}>{b}</li>)}
                                        </ul>
                                    )}
                                    {sl.images?.length > 0 && (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                                            {sl.images.map((src, ii) => (
                                                <img key={ii} src={src} alt={`Slide ${sl.number}`} className="max-h-64 object-contain rounded-lg border border-slate-200 mx-auto" />
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            );
        }

        if (richPreview.kind === 'email') {
            return (
                <div className="w-full h-full overflow-auto bg-slate-200 p-4 sm:p-6">
                    <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-xl border border-slate-300 overflow-hidden">
                        <div className="bg-indigo-50 border-b border-indigo-200 p-4 space-y-1.5 text-xs text-slate-700">
                            <div className="text-base font-extrabold text-indigo-950 flex items-center gap-2">
                                <Mail size={18} className="text-indigo-600 shrink-0" />
                                <span>{richPreview.subject}</span>
                            </div>
                            {richPreview.from && <div><strong>De:</strong> {richPreview.from}</div>}
                            {richPreview.to && <div><strong>Para:</strong> {richPreview.to}</div>}
                            {richPreview.cc && <div><strong>CC:</strong> {richPreview.cc}</div>}
                            {richPreview.date && <div><strong>Fecha:</strong> {richPreview.date}</div>}
                            {richPreview.attachments?.length > 0 && (
                                <div className="pt-1 flex flex-wrap gap-1.5">
                                    {richPreview.attachments.map((att, ai) => (
                                        <span key={ai} className="bg-white border border-indigo-200 text-indigo-900 px-2 py-0.5 rounded font-semibold text-[11px]">
                                            📎 {att.filename} ({formatFileSize(att.size)})
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="p-6 text-sm text-slate-800">
                            {richPreview.htmlBody ? (
                                <div dangerouslySetInnerHTML={{ __html: richPreview.htmlBody }} />
                            ) : (
                                <pre className="whitespace-pre-wrap font-sans text-sm">{richPreview.textBody || '(Sin cuerpo de texto)'}</pre>
                            )}
                        </div>
                    </div>
                </div>
            );
        }

        if (richPreview.kind === 'archive') {
            return (
                <div className="w-full h-full overflow-auto bg-slate-100 p-5">
                    <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-lg border border-purple-200 overflow-hidden">
                        <div className="bg-purple-50 border-b border-purple-200 p-4 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h4 className="text-sm font-extrabold text-purple-950 flex items-center gap-1.5">
                                    <Folder size={16} className="text-purple-700" />
                                    Paquete Comprimido ({richPreview.ext?.toUpperCase()}) — {formatFileSize(richPreview.fileSize)}
                                </h4>
                                <p className="text-xs text-purple-700 mt-0.5">
                                    {richPreview.totalFiles > 0
                                        ? `${richPreview.totalFiles} archivo(s) internos detectados`
                                        : 'Archivo comprimido listo para custodia y descarga directa'}
                                </p>
                            </div>
                            {downloadHref && (
                                <a
                                    href={downloadHref}
                                    download={effectiveName || true}
                                    className="bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 shadow-sm"
                                >
                                    <Download size={14} /> Descargar archivo comprimido
                                </a>
                            )}
                        </div>
                        {richPreview.entries?.length > 0 && (
                            <div className="max-h-[560px] overflow-auto">
                                <table className="w-full text-xs text-left text-slate-700">
                                    <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] sticky top-0">
                                        <tr>
                                            <th className="px-4 py-2">Archivo interno</th>
                                            <th className="px-4 py-2 text-right">Tamaño</th>
                                            <th className="px-4 py-2">Fecha</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {richPreview.entries.map((en, ei) => (
                                            <tr key={ei} className="hover:bg-purple-50/40">
                                                <td className="px-4 py-1.5 font-mono break-all">{en.name}</td>
                                                <td className="px-4 py-1.5 text-right whitespace-nowrap">{en.size ? formatFileSize(en.size) : '-'}</td>
                                                <td className="px-4 py-1.5 whitespace-nowrap text-slate-400">{en.date || '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            );
        }

        if (richPreview.kind === 'text') {
            return (
                <div className="w-full h-full overflow-auto bg-slate-900 p-5 text-slate-100">
                    <pre className="text-xs font-mono whitespace-pre-wrap break-words leading-relaxed">
                        {richPreview.content}
                    </pre>
                </div>
            );
        }

        return (
            <div className="bg-white rounded-xl p-8 max-w-md mx-4 text-center shadow-lg space-y-3">
                <div className="text-3xl">{fmt.emoji}</div>
                <div className="font-extrabold text-slate-800 text-sm break-all">{effectiveName || 'Documento Electrónico'}</div>
                <p className="text-xs text-slate-500">
                    Formato electrónico <strong>{fmt.label}</strong> ({formatFileSize(richPreview.fileSize || rawFile?.size || 0)}). Puede descargarlo directamente con su formato original.
                </p>
                {downloadHref && (
                    <a
                        href={downloadHref}
                        download={effectiveName || true}
                        className="bg-[#0C2146] hover:bg-[#0b4a6f] text-white text-xs font-bold px-4 py-2 rounded-lg inline-flex items-center gap-1.5"
                    >
                        <Download size={14} /> Descargar archivo original
                    </a>
                )}
            </div>
        );
    };

    return (
        <div
            className={
                isFullscreen
                    ? 'fixed inset-2 sm:inset-4 z-[220] flex flex-col bg-slate-100 rounded-xl overflow-hidden border-2 border-blue-500 shadow-2xl'
                    : 'flex flex-col bg-slate-100 rounded-lg overflow-hidden border border-slate-200'
            }
            style={isFullscreen ? undefined : { height: `${height}px` }}
        >
            {/* Toolbar */}
            <div className="bg-slate-800 text-white px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs select-none">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="bg-slate-700 text-blue-300 px-2 py-0.5 rounded font-extrabold text-[10px] shrink-0">
                        {fmt.emoji} {fmt.label}
                    </span>

                    {showOcrTools && onTextExtracted && mediaKind === 'pdf' && (
                        <div className="flex items-center bg-slate-900/80 p-0.5 rounded-lg border border-slate-700">
                            <button
                                type="button"
                                onClick={() => setViewerMode('native')}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all ${
                                    viewerMode === 'native' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-300 hover:text-white'
                                }`}
                            >
                                📄 Visor PDF
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewerMode('ocr')}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all ${
                                    viewerMode === 'ocr' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:text-white'
                                }`}
                            >
                                ✨ Capturar Texto IA
                            </button>
                        </div>
                    )}

                    {viewerMode === 'ocr' && mediaKind === 'pdf' && (
                        <>
                            <button
                                type="button"
                                disabled={pageNumber <= 1}
                                onClick={() => { setPageNumber(prev => prev - 1); setSelection(null); }}
                                className="bg-slate-700 hover:bg-slate-600 disabled:opacity-40 px-2 py-1 rounded font-bold"
                            >
                                ◀ Ant.
                            </button>
                            <span className="font-semibold px-1">Pág {pageNumber} de {numPages || 1}</span>
                            <button
                                type="button"
                                disabled={pageNumber >= numPages}
                                onClick={() => { setPageNumber(prev => prev + 1); setSelection(null); }}
                                className="bg-slate-700 hover:bg-slate-600 disabled:opacity-40 px-2 py-1 rounded font-bold"
                            >
                                Sig. ▶
                            </button>
                        </>
                    )}
                </div>

                <div className="flex items-center gap-1.5">
                    {(viewerMode === 'ocr' || mediaKind === 'image') && (
                        <div className="flex items-center gap-1 mr-1">
                            <button type="button" onClick={() => setScale(s => Math.max(s - 0.15, 0.45))} className="bg-slate-700 hover:bg-slate-600 px-2 py-0.5 rounded font-bold text-sm">−</button>
                            <span className="font-semibold min-w-[40px] text-center">{Math.round(scale * 100)}%</span>
                            <button type="button" onClick={() => setScale(s => Math.min(s + 0.15, 3.0))} className="bg-slate-700 hover:bg-slate-600 px-2 py-0.5 rounded font-bold text-sm">+</button>
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={() => setIsFullscreen(f => !f)}
                        className={`${
                            isFullscreen ? 'bg-blue-600 hover:bg-blue-700' : 'bg-slate-700 hover:bg-slate-600'
                        } text-white px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-colors`}
                    >
                        {isFullscreen ? <><Minimize2 size={12} /> Reducir</> : <><Maximize2 size={12} /> Pantalla Completa</>}
                    </button>
                    {downloadHref && (
                        <a
                            href={downloadHref}
                            download={effectiveName || true}
                            className="bg-blue-700 hover:bg-blue-600 text-white px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-colors"
                            title="Descargar archivo en su formato original"
                        >
                            <Download size={12} /> Descargar
                        </a>
                    )}
                    {mediaKind === 'pdf' && resolvedBlobUrl && (
                        <a
                            href={resolvedBlobUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="bg-slate-700 hover:bg-slate-600 text-white px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-colors"
                            title="Abrir PDF en pestaña nueva"
                        >
                            <ExternalLink size={12} /> Pestaña
                        </a>
                    )}
                </div>
            </div>

            {viewerMode === 'ocr' && showOcrTools && onTextExtracted && (
                <div className="bg-indigo-50 border-b border-indigo-200 px-4 py-1.5 text-[11px] text-indigo-900 font-medium flex items-center justify-between">
                    <span className="truncate max-w-[80%]">
                        {activeTargetName
                            ? `📌 Destino activo para captura IA: ${activeTargetName} (arrastre un recuadro sobre el texto)`
                            : '⚠️ Active "¿Agregar texto? -> Sí" a la izquierda para capturar texto con IA.'}
                    </span>
                    {selection && (
                        <button type="button" onClick={() => setSelection(null)} className="text-red-600 hover:text-red-800 underline font-bold shrink-0">
                            Quitar selección
                        </button>
                    )}
                </div>
            )}

            {/* Main Viewer Body */}
            <div className="flex-1 overflow-auto relative bg-slate-600 flex items-center justify-center">
                {loadingDoc ? (
                    <div className="flex flex-col items-center justify-center gap-2 text-white py-12">
                        <div className="w-8 h-8 border-3 border-blue-400 border-t-transparent rounded-full animate-spin"></div>
                        <span className="text-xs font-semibold text-slate-200">Cargando vista previa ({fmt.label})...</span>
                    </div>
                ) : loadError ? (
                    <div className="bg-white rounded-xl p-6 max-w-md mx-4 text-center shadow-lg space-y-3">
                        <div className="text-amber-500 font-bold text-sm">⚠️ Vista previa directa no disponible</div>
                        <p className="text-xs text-gray-600 leading-relaxed">{loadError}</p>
                        {downloadHref && (
                            <a
                                href={downloadHref}
                                download={effectiveName || true}
                                className="bg-[#0C2146] hover:bg-[#0b4a6f] text-white text-xs font-bold px-4 py-2 rounded-lg inline-flex items-center gap-1.5"
                            >
                                <Download size={13} /> Descargar archivo original
                            </a>
                        )}
                    </div>
                ) : mediaKind === 'rich' ? (
                    renderRichBody()
                ) : mediaKind === 'video' && resolvedBlobUrl ? (
                    <div className="w-full h-full flex items-center justify-center p-4 bg-black">
                        <video src={resolvedBlobUrl} controls className="max-w-full max-h-full rounded-lg shadow-2xl" />
                    </div>
                ) : mediaKind === 'audio' && resolvedBlobUrl ? (
                    <div className="bg-white rounded-2xl p-8 shadow-2xl text-center space-y-4 max-w-md w-full mx-4">
                        <div className="text-4xl">🎵</div>
                        <div className="text-sm font-extrabold text-slate-800 break-all">{effectiveName}</div>
                        <audio src={resolvedBlobUrl} controls className="w-full" />
                    </div>
                ) : !resolvedBlobUrl ? (
                    <div className="text-slate-300 text-xs">Seleccione un documento para visualizarlo</div>
                ) : mediaKind === 'image' ? (
                    <div className="w-full h-full overflow-auto p-4 flex items-start justify-center">
                        <img
                            src={resolvedBlobUrl}
                            alt={effectiveName || 'Documento adjunto'}
                            style={{ transform: `scale(${scale})`, transformOrigin: 'top center' }}
                            className="max-w-full rounded shadow-xl bg-white transition-transform"
                        />
                    </div>
                ) : viewerMode === 'native' ? (
                    <iframe
                        key={resolvedBlobUrl}
                        src={`${resolvedBlobUrl}#toolbar=1&navpanes=0&zoom=page-width&view=FitH`}
                        title={effectiveName || 'Visualizador PDF'}
                        className="w-full h-full border-0 bg-white"
                    />
                ) : (
                    <div className="w-full h-full overflow-auto p-4 flex justify-center items-start">
                        <div
                            ref={containerRef}
                            className="relative shadow-xl select-none bg-white"
                            style={{ position: 'relative', height: 'fit-content', width: 'fit-content' }}
                            onMouseDown={handleMouseDown}
                            onMouseMove={handleMouseMove}
                        >
                            <canvas ref={canvasRef} className="block select-none pointer-events-none" />
                            {selection && (
                                <>
                                    <div
                                        style={{
                                            position: 'absolute',
                                            left: selection.x + 'px',
                                            top: selection.y + 'px',
                                            width: selection.width + 'px',
                                            height: selection.height + 'px',
                                            border: '2px dashed #2563EB',
                                            backgroundColor: 'rgba(34, 197, 94, 0.15)',
                                            pointerEvents: 'none'
                                        }}
                                    />
                                    <button
                                        type="button"
                                        style={{
                                            position: 'absolute',
                                            left: Math.max(0, selection.x + selection.width / 2 - 50) + 'px',
                                            top: (selection.y + selection.height + 6) + 'px',
                                            zIndex: 50
                                        }}
                                        disabled={isOcrLoading}
                                        onClick={() => {
                                            if (!activeTargetName) {
                                                alert("Por favor, active la opción '¿Se agregará un texto?' a la izquierda y haga clic en el cuadro de texto destino.");
                                                return;
                                            }
                                            handleExtract();
                                        }}
                                        className={`px-2.5 py-1 text-[11px] font-bold text-white rounded shadow-md flex items-center gap-1 transition-all ${
                                            activeTargetName ? 'bg-blue-600 hover:bg-blue-700' : 'bg-orange-500 hover:bg-orange-600 animate-pulse'
                                        }`}
                                    >
                                        {isOcrLoading ? 'Procesando...' : (activeTargetName ? '✨ Extraer texto' : '⚠️ Sin destino activo')}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
