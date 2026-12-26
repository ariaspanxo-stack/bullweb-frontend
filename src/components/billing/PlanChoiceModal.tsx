import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import api from '@/services/api';
import { useBillingStatus, type BillingCharge } from '@/hooks/useBillingStatus';

/**
 * LOTE-PLAN-UNICO — el local ve y paga SOLO su plan, al precio de su ficha. Ya no hay eleccion de plan (el
 * archivo conserva el nombre del LOTE 345): el plan lo cambia BullWeb desde el Superadmin y el monto lo
 * calcula el backend (charge de /billing/status).
 */
export const clp = (n: number) => `$${Number(n).toLocaleString('es-CL')}`;

/** Precio del plan. listPriceCLP solo llega si es Full y paga menos que el precio normal: se muestra tachado. */
export function PlanPrice({ charge }: { charge: BillingCharge }) {
  return (
    <div data-testid="plan-precio">
      <p className="text-sm font-semibold text-gray-500">Plan {charge.label}</p>
      {charge.listPriceCLP != null && (
        <p className="text-lg text-gray-500"><s data-testid="plan-precio-normal">{clp(charge.listPriceCLP)}</s></p>
      )}
      <p className="text-4xl font-bold text-gray-900">
        <b data-testid="plan-precio-local">{clp(charge.priceCLP)}</b><span className="text-base font-semibold text-gray-500">/mes</span>
      </p>
      {charge.listPriceCLP != null && <p className="mt-1 text-sm font-bold text-[#F97316]">Precio de lanzamiento</p>}
    </div>
  );
}

/** POST sin cuerpo: el backend cobra el plan y el precio del local. */
export async function goToFlow(): Promise<void> {
  const r = await api.post<{ flowUrl: string }>('/payments/flow/create');
  window.location.href = r.data.flowUrl;
}

/** Botones "Pagar" que no muestran el precio (campanita y aviso de gracia): abren el modal con el plan del local. */
export function usePlanPay(onError: (err: any) => void) {
  const charge = useBillingStatus().data?.charge;
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);

  /** 'modal' = se abrio el modal; 'redirect' = va a Flow (backend sin charge); 'error' = onError ya recibio el error. */
  const startPay = useCallback(async (): Promise<'modal' | 'redirect' | 'error'> => {
    if (charge) { setOpen(true); return 'modal'; }
    setStarting(true);
    try {
      await goToFlow();
      return 'redirect';
    } catch (e: any) {
      onError(e);
      setStarting(false);
      return 'error';
    }
  }, [charge, onError]);

  const modal = open && charge ? <PlanPayModal charge={charge} onClose={() => setOpen(false)} /> : null;
  return { startPay, starting, modal };
}

/** onPay reemplaza el POST autenticado (pagina publica /renovar); sin onClose no se muestra el boton de cerrar. */
export function PlanPayModal({ charge, onClose, onPay }: { charge: BillingCharge; onClose?: () => void; onPay?: () => Promise<void> }) {
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pay = async () => {
    try {
      setError(null);
      setPaying(true);
      await (onPay ?? goToFlow)();
    } catch (e: any) {
      setError(e?.status === 429 ? 'Demasiados intentos: espera un momento y reintenta.' : (e?.message ?? 'Error al generar el link de pago. Intenta nuevamente.'));
      setPaying(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" data-testid="plan-pay-modal">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 sm:p-8 text-center">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            disabled={paying}
            aria-label="Cerrar"
            className="absolute top-3 right-3 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
          >
            <X size={20} />
          </button>
        )}
        <h2 className="text-2xl font-bold text-gray-900 mb-4">Renueva tu plan</h2>
        <PlanPrice charge={charge} />
        {error && <p className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</p>}
        <button
          type="button"
          onClick={pay}
          disabled={paying}
          data-testid="plan-pagar"
          className="mt-6 w-full min-h-[44px] rounded-xl bg-[#F97316] hover:bg-orange-600 disabled:opacity-60 text-white font-bold py-3 px-6 inline-flex items-center justify-center gap-2"
        >
          {paying && <Loader2 size={18} className="animate-spin" />}
          <span>Pagar <b>{clp(charge.priceCLP)}</b> / mes</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
