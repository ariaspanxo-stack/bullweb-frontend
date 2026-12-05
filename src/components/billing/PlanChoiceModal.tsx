import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import api from '@/services/api';

/**
 * LOTE 345 — elegir plan al vencer / fin de trial.
 * Con el flag del local (tenants.settings.elegir_plan) apagado, startPay hace exactamente lo de siempre:
 * POST /payments/flow/create sin cuerpo y redirige a Flow. Con el flag encendido abre este modal con
 * Basico y Full; los montos vienen de GET /billing/plan-options y el cobro lo calcula el backend.
 * En renovacion el plan actual va preseleccionado; en fin de trial no se preselecciona ninguno.
 */

export type ChoosablePlan = 'BASICO' | 'TODO';

interface PlanOption { plan: ChoosablePlan; label: string; priceCLP: number; current: boolean }
export interface PlanOptions {
  enabled: boolean;
  context: 'TRIAL' | 'RENEWAL';
  current: ChoosablePlan;
  preselect: ChoosablePlan | null;
  options: PlanOption[];
}

const DESC: Record<ChoosablePlan, string> = {
  BASICO: 'Lo esencial para vender: POS, mesas, carta QR y app mesero.',
  TODO:   'Todo BullWeb: inventario, cocina KDS, fidelización, campañas, delivery y más.',
};

const clp = (n: number) => `$${Number(n).toLocaleString('es-CL')}`;

async function goToFlow(body?: { plan: ChoosablePlan }): Promise<void> {
  const r = await api.post<{ flowUrl: string }>('/payments/flow/create', body);
  window.location.href = r.data.flowUrl;
}

/**
 * Hook comun de los botones de pago (aviso de la campanita, gracia, bloqueo y fin de trial).
 * startPay() resuelve entre el pago de siempre y el modal; modal es el elemento a renderizar.
 */
export function usePlanChoicePay(onError: (err: any) => void) {
  const [opts, setOpts] = useState<PlanOptions | null>(null);
  const [starting, setStarting] = useState(false);

  /** 'modal' = se abrio la eleccion; 'redirect' = va a Flow; 'error' = onError ya recibio el error. */
  const startPay = useCallback(async (): Promise<'modal' | 'redirect' | 'error'> => {
    setStarting(true);
    let o: PlanOptions | null = null;
    try {
      const r = await api.get<PlanOptions>('/billing/plan-options');
      o = r.data ?? null;
    } catch {
      o = null; // sin opciones: pago de siempre
    }
    try {
      if (o?.enabled && Array.isArray(o.options) && o.options.length === 2) {
        setOpts(o);
        setStarting(false);
        return 'modal';
      }
      await goToFlow();
      return 'redirect';
    } catch (e: any) {
      onError(e); // el error crudo: cada boton lo muestra como antes (429 con espera incluido)
      setStarting(false);
      return 'error';
    }
  }, [onError]);

  const modal = opts ? (
    <PlanChoiceModal
      options={opts}
      onClose={() => setOpts(null)}
    />
  ) : null;

  return { startPay, starting, choosing: opts !== null, modal };
}

/**
 * LOTE 345-B: exportado para la pagina publica /renovar (link del correo). onPay reemplaza el POST autenticado;
 * sin onClose no se muestra el boton de cerrar.
 */
export function PlanChoiceModal({ options, onClose, onPay }: { options: PlanOptions; onClose?: () => void; onPay?: (plan: ChoosablePlan) => Promise<void> }) {
  const [selected, setSelected] = useState<ChoosablePlan | null>(options.preselect);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trial = options.context === 'TRIAL';

  const pay = async () => {
    if (!selected) return;
    try {
      setError(null);
      setPaying(true);
      if (onPay) await onPay(selected); else await goToFlow({ plan: selected });
    } catch (e: any) {
      setError(e?.status === 429 ? 'Demasiados intentos: espera un momento y reintenta.' : (e?.message ?? 'Error al generar el link de pago. Intenta nuevamente.'));
      setPaying(false);
    }
  };

  const selectedOpt = options.options.find((o) => o.plan === selected) ?? null;
  const bajaABasico = selected === 'BASICO' && options.current === 'TODO';

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" data-testid="plan-choice-modal">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl p-6 sm:p-8">
        {onClose && <button
          type="button"
          onClick={onClose}
          disabled={paying}
          aria-label="Cerrar"
          className="absolute top-3 right-3 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
        >
          <X size={20} />
        </button>}
        <h2 className="text-2xl font-bold text-gray-900 mb-1 pr-10">
          {trial ? 'Elige tu plan para seguir' : 'Renueva tu plan'}
        </h2>
        <p className="text-sm text-gray-500 mb-5">
          {trial ? 'Tu prueba fue con el plan Full. Elige con qué plan sigues.' : 'Puedes mantener tu plan o cambiarlo ahora.'}
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          {options.options.map((o) => {
            const active = selected === o.plan;
            return (
              <button
                key={o.plan}
                type="button"
                onClick={() => setSelected(o.plan)}
                disabled={paying}
                aria-pressed={active}
                data-testid={`plan-card-${o.plan}`}
                className={`text-left rounded-xl border-2 p-4 min-h-[44px] transition-colors ${active ? 'border-[#F97316] bg-orange-50' : 'border-gray-200 hover:border-gray-300'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg font-bold text-gray-900">{o.label}</span>
                  {o.current && !trial && <span className="text-xs font-semibold text-gray-500">Plan actual</span>}
                </div>
                <p className="mt-1 text-2xl font-bold text-[#F97316]" data-testid={`plan-price-${o.plan}`}>
                  {clp(o.priceCLP)}<span className="text-sm font-semibold text-gray-500">/mes</span>
                </p>
                <p className="mt-2 text-sm text-gray-600">{DESC[o.plan]}</p>
              </button>
            );
          })}
        </div>

        {bajaABasico && (
          <p className="mt-4 text-sm text-gray-600" data-testid="plan-aviso-basico">
            Al pasar a Básico se ocultan los módulos Full y se pausan las campañas por correo y las automatizaciones de fidelización. Tus cupones siguen activos. No se borra nada: si vuelves a Full puedes reactivarlos.
          </p>
        )}
        {error && <p className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</p>}

        <button
          type="button"
          onClick={pay}
          disabled={!selected || paying}
          data-testid="plan-pagar"
          className="mt-5 w-full min-h-[44px] rounded-xl bg-[#F97316] hover:bg-orange-600 disabled:opacity-60 text-white font-bold py-3 px-6 inline-flex items-center justify-center gap-2"
        >
          {paying && <Loader2 size={18} className="animate-spin" />}
          {selectedOpt ? <>Pagar <b>{clp(selectedOpt.priceCLP)}</b> / mes</> : 'Elige un plan'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
