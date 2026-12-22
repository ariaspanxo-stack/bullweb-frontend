// LOTE-CARTA-SHARE: botón "Compartir carta" del panel (Carta QR): texto listo, copiar, WhatsApp y descargar el QR.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, Loader2, Share2, X } from 'lucide-react';

export const textoCompartir = (link: string) => `¡Mira nuestra carta y pide online! 🍔 ${link}`;

const BTN = 'min-h-[44px] w-full px-4 inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors';

export function CompartirCarta({ link, onDescargarQr }: { link: string; onDescargarQr: () => Promise<void> }) {
  const [abierto, setAbierto] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const texto = textoCompartir(link);

  useEffect(() => {
    if (!abierto) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [abierto]);

  const abrir = () => { setError(null); setCopiado(false); setAbierto(true); };
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setError(null);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setError('No se pudo copiar. Selecciona el texto y cópialo a mano.');
    }
  };
  const descargar = async () => {
    setBajando(true);
    try { await onDescargarQr(); setError(null); }
    catch { setError('No se pudo generar el QR. Intenta de nuevo.'); }
    finally { setBajando(false); }
  };

  return (
    <>
      <button type="button" onClick={abrir} data-testid="compartir-carta"
        className="min-h-[44px] px-5 inline-flex items-center justify-center gap-2 rounded-xl bg-[#F97316] hover:bg-orange-600 text-white text-sm font-semibold transition-colors">
        <Share2 className="w-4 h-4" /> Compartir carta
      </button>
      {abierto && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 p-4" onClick={() => setAbierto(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="compartir-carta-titulo" data-testid="compartir-carta-modal"
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h2 id="compartir-carta-titulo" className="text-lg font-bold text-gray-800">Compartir carta</h2>
              <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-gray-500">Envía este mensaje a tus clientes o publícalo en tus redes.</p>
            <p data-testid="compartir-carta-texto" className="mt-3 select-text break-words rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">{texto}</p>
            {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
            <div className="mt-4 space-y-2">
              <button type="button" onClick={copiar} data-testid="compartir-carta-copiar" className={`${BTN} bg-[#F97316] hover:bg-orange-600 text-white`}>
                {copiado ? <><Check className="w-4 h-4" /> Copiado</> : <><Copy className="w-4 h-4" /> Copiar mensaje</>}
              </button>
              <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer" data-testid="compartir-carta-whatsapp"
                className={`${BTN} border border-[#128C7E] text-[#128C7E] hover:bg-[#128C7E]/10`}>
                Enviar por WhatsApp
              </a>
              <button type="button" onClick={descargar} disabled={bajando} data-testid="compartir-carta-qr"
                className={`${BTN} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50`}>
                {bajando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Descargar QR
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
