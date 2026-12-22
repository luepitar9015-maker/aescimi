import { useState, lazy, Suspense } from 'react';
import { FileSpreadsheet, ClipboardList, LayoutDashboard, FileDown, Tag, Package } from 'lucide-react';
import InventoryPdfModal from '../components/InventoryPdfModal';

const HojaControl = lazy(() => import('./HojaControl'));
const InventarioDocumental = lazy(() => import('./InventarioDocumental'));
const RotulosArchivo = lazy(() => import('./RotulosArchivo'));

function Formatos() {
    const [activeTab, setActiveTab] = useState('inventario');
    const [showInventoryPdfModal, setShowInventoryPdfModal] = useState(false);
    const storedUser = (() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); }
        catch { return {}; }
    })();
    const isFuidOnly = storedUser.role === 'instructor_fuid';

    return (
        <div className="w-full min-w-0">
            <div className="module-hero">
                <div className="module-hero-inner">
                    <div className="min-w-0">
                        <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight flex items-center gap-2.5 m-0">
                            <FileSpreadsheet size={24} className="text-[#93C5FD]" />
                            Módulo de Formatos y Rótulos Oficiales SENA
                        </h1>
                        <p className="text-slate-200 mt-1 mb-0 text-xs sm:text-[13px]">
                            {isFuidOnly
                                ? 'Descarga oficial de Inventario Documental FUID (GD-F-004)'
                                : 'Formatos Oficiales Diligenciados: FUID (GD-F-004), Hoja de Control (GD-F-003), Rótulo Carpeta (GD-F-017) y Rótulo Caja (GD-F-018)'}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowInventoryPdfModal(true)}
                        className="bg-white text-[#0C2146] hover:bg-[#EFF6FF] px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-2 shadow transition-all cursor-pointer"
                    >
                        <FileDown size={15} className="text-[#003893]" />
                        {isFuidOnly ? 'Descargar Mi FUID (GD-F-004)' : 'Descargar FUID / Control (PDF)'}
                    </button>
                </div>
                <div className="tricolor-bar" />
            </div>

            {/* Navigation Tabs */}
            <div className="bg-white rounded-t-xl border-b border-slate-200 flex overflow-x-auto shadow-sm">
                <button
                    onClick={() => setActiveTab('inventario')}
                    className={`flex items-center gap-2 px-4 sm:px-5 py-3.5 font-bold text-xs sm:text-sm transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                        activeTab === 'inventario'
                            ? 'border-[#003893] text-[#003893] bg-[#EFF6FF]'
                            : 'border-transparent text-slate-500 hover:text-[#0C2146] hover:bg-slate-50'
                    }`}
                >
                    <LayoutDashboard size={16} />
                    Inventario FUID (GD-F-004 v06)
                </button>
                {!isFuidOnly && (
                    <>
                        <button
                            onClick={() => setActiveTab('hoja_control')}
                            className={`flex items-center gap-2 px-4 sm:px-5 py-3.5 font-bold text-xs sm:text-sm transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                                activeTab === 'hoja_control'
                                    ? 'border-[#003893] text-[#003893] bg-[#EFF6FF]'
                                    : 'border-transparent text-slate-500 hover:text-[#0C2146] hover:bg-slate-50'
                            }`}
                        >
                            <ClipboardList size={16} />
                            Hoja de Control (GD-F-003 v04)
                        </button>
                        <button
                            onClick={() => setActiveTab('rotulos_carpeta')}
                            className={`flex items-center gap-2 px-4 sm:px-5 py-3.5 font-bold text-xs sm:text-sm transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                                activeTab === 'rotulos_carpeta'
                                    ? 'border-[#003893] text-[#003893] bg-[#EFF6FF]'
                                    : 'border-transparent text-slate-500 hover:text-[#0C2146] hover:bg-slate-50'
                            }`}
                        >
                            <Tag size={16} />
                            Rótulos de Carpeta (GD-F-017 v04)
                        </button>
                        <button
                            onClick={() => setActiveTab('rotulos_caja')}
                            className={`flex items-center gap-2 px-4 sm:px-5 py-3.5 font-bold text-xs sm:text-sm transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                                activeTab === 'rotulos_caja'
                                    ? 'border-[#003893] text-[#003893] bg-[#EFF6FF]'
                                    : 'border-transparent text-slate-500 hover:text-[#0C2146] hover:bg-slate-50'
                            }`}
                        >
                            <Package size={16} />
                            Rótulos de Caja (GD-F-018 v03)
                        </button>
                    </>
                )}
            </div>

            {/* Tab Content */}
            <div className="bg-white p-5 sm:p-6 rounded-b-xl shadow-sm border border-t-0 border-gray-200 min-h-[500px]">
                <Suspense fallback={
                    <div className="flex flex-col items-center justify-center py-20 text-slate-500 gap-3 text-xs font-semibold">
                        <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-[#003893] animate-spin" />
                        <span>Cargando formato oficial...</span>
                    </div>
                }>
                    {activeTab === 'inventario' && (
                        <div className="animate-fadeIn">
                            <InventarioDocumental />
                        </div>
                    )}

                    {!isFuidOnly && activeTab === 'hoja_control' && (
                        <div className="animate-fadeIn">
                            <HojaControl />
                        </div>
                    )}

                    {!isFuidOnly && activeTab === 'rotulos_carpeta' && (
                        <div className="animate-fadeIn">
                            <RotulosArchivo mode="gdf017" />
                        </div>
                    )}

                    {!isFuidOnly && activeTab === 'rotulos_caja' && (
                        <div className="animate-fadeIn">
                            <RotulosArchivo mode="gdf018" />
                        </div>
                    )}
                </Suspense>
            </div>

            <style>{`
                .animate-fadeIn {
                    animation: fadeIn 0.3s ease-in-out;
                }
                @keyframes fadeIn {
                    from { opacity: 0; transform: translateY(5px); }
                    to { opacity: 1; transform: translateY(0); }
                }
            `}</style>
            <InventoryPdfModal
                isOpen={showInventoryPdfModal}
                onClose={() => setShowInventoryPdfModal(false)}
            />
        </div>
    );
}

export default Formatos;
