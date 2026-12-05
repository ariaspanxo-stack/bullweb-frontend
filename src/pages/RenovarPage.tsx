import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { PlanChoiceModal, type ChoosablePlan, type PlanOptions } from '@/components/billing/PlanChoiceModal';

/**
 * LOTE 345-B — pagina publica del link de renovacion del correo (/renovar?token=...).
 * El backend solo redirige aqui cuando el local tiene el flag elegir_plan encendido. Las opciones y montos
 * vienen de GET /payments/flow/renew-options (token firmado); al pagar se vuelve a /payments/flow/renew con
 * el plan elegido y el backend calcula el monto y redirige a Flow. Sin flag: el link de siempre (la ficha).
 */
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4200/api';

type Opts = PlanOptions & { tenantName?: string | null };

export default function RenovarPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [opts, setOpts] = useState<Opts | null>(null);
  const [error, setError] = useState<string | null>(null);

  const renewUrl = (plan?: ChoosablePlan) =>
    `${API_BASE_URL}/payments/flow/renew?token=${encodeURIComponent(token)}${plan ? `&plan=${plan}` : ''}`;

  useEffect(() => {
    if (!token) { setError('El enlace de renovación no es válido.'); return; }
    let vivo = true;
    fetch(`${API_BASE_URL}/payments/flow/renew-options?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (!r.ok) { setError(body?.error ?? 'El enlace de renovación no es válido o expiró.'); return; }
        if (!body?.enabled || !Array.isArray(body.options) || body.options.length !== 2) {
          window.location.href = renewUrl(); // sin eleccion de plan: el pago de siempre
          return;
        }
        setOpts(body as Opts);
      })
      .catch(() => { if (vivo) setError('No pudimos cargar las opciones. Intenta nuevamente.'); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4" data-testid="renovar-page">
      {error ? (
        <div className="max-w-md w-full bg-white rounded-2xl shadow p-6 text-center">
          <p className="text-red-700 font-semibold mb-4" data-testid="renovar-error">{error}</p>
          <a href="/login" className="inline-flex min-h-[44px] items-center justify-center px-6 rounded-xl bg-[#F97316] text-white font-bold">
            Ir a iniciar sesión
          </a>
        </div>
      ) : opts ? (
        <>
          {opts.tenantName && <p className="absolute top-6 text-lg font-bold text-gray-700">{opts.tenantName}</p>}
          <PlanChoiceModal
            options={opts}
            onPay={async (plan) => { window.location.href = renewUrl(plan); }}
          />
        </>
      ) : (
        <Loader2 className="animate-spin text-[#F97316]" size={32} />
      )}
    </div>
  );
}
