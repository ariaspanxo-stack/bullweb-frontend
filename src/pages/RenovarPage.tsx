import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { PlanPayModal } from '@/components/billing/PlanChoiceModal';
import type { BillingCharge } from '@/hooks/useBillingStatus';

/**
 * LOTE 345-B / LOTE-PLAN-UNICO — pagina publica del link de renovacion del correo (/renovar?token=...).
 * Muestra solo el plan del local y su precio (GET /payments/flow/renew-options, token firmado); al pagar va a
 * /payments/flow/renew, donde el backend calcula el monto y redirige a Flow.
 */
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4200/api';

interface Opts { charge: BillingCharge; tenantName?: string | null }

export default function RenovarPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [opts, setOpts] = useState<Opts | null>(null);
  const [error, setError] = useState<string | null>(null);

  const renewUrl = `${API_BASE_URL}/payments/flow/renew?token=${encodeURIComponent(token)}`;

  useEffect(() => {
    if (!token) { setError('El enlace de renovación no es válido.'); return; }
    let vivo = true;
    fetch(`${API_BASE_URL}/payments/flow/renew-options?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (!r.ok) { setError(body?.error ?? 'El enlace de renovación no es válido o expiró.'); return; }
        if (!body?.charge) { window.location.href = renewUrl; return; } // backend sin charge: pago directo de la ficha
        setOpts(body as Opts);
      })
      .catch(() => { if (vivo) setError('No pudimos cargar tu plan. Intenta nuevamente.'); });
    return () => { vivo = false; };
  }, [token, renewUrl]);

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
          <PlanPayModal charge={opts.charge} onPay={async () => { window.location.href = renewUrl; }} />
        </>
      ) : (
        <Loader2 className="animate-spin text-[#F97316]" size={32} />
      )}
    </div>
  );
}
