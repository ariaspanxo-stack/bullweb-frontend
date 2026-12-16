// LOTE UX3 (#3): comprobante tras cobrar. La hoja de cobro se cierra al cobrar y "Imprimir boleta" quedaba
// inalcanzable; aqui queda a un toque sin volver a abrir la mesa. Portal z-100 (sistema de diseno).
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { meseroService } from '../meseroService';

interface Props {
  orderId:  string;
  tableNum: string | number;
  total:    number;
  canPrint: boolean;
  onDone:   () => void;
}

export function MeseroCobrado({ orderId, tableNum, total, canPrint, onDone }: Props) {
  const [printing, setPrinting] = useState(false);
  const [printed, setPrinted]   = useState(false);

  const handlePrint = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      await meseroService.printReceipt(orderId, 'receipt');
      setPrinted(true);
      toast.success('Boleta enviada a la impresora');
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo enviar la boleta');
    } finally {
      setPrinting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50">
      <div
        data-testid="mesero-cobrado"
        role="dialog"
        aria-label="Mesa cobrada"
        className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-8 h-8 text-orange-500 flex-shrink-0" />
          <div>
            <h3 className="text-lg font-bold text-gray-900">Mesa {tableNum} cobrada</h3>
            <p className="text-sm text-gray-500">
              Total <span className="font-bold text-gray-900">${Math.round(total).toLocaleString('es-CL', { maximumFractionDigits: 0 })}</span>
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {canPrint && (
            <button
              type="button"
              data-testid="mesero-cobrado-imprimir"
              onClick={handlePrint}
              disabled={printing}
              className="flex-1 min-h-[44px] rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {printing && <Loader2 className="w-4 h-4 animate-spin" />}
              {printed ? 'Imprimir otra vez' : 'Imprimir boleta'}
            </button>
          )}
          <button
            type="button"
            data-testid="mesero-cobrado-listo"
            onClick={onDone}
            className="flex-1 min-h-[44px] rounded-xl border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50"
          >
            Listo
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
