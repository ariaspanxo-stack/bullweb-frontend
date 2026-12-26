// LOTE 325: ficha del local en el superadmin -> "Plan y precio" y "Modulos".
// El superadmin (o la vendedora) cambia plan, precio o apaga un modulo en un minuto. Cada cambio queda en auditoria.
// LOTE-PLAN-UNICO: "Cambiar plan" pide plan y precio, muestra que pierde el local y cuando corre, y exige confirmar. Apagar un modulo no borra datos.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Layers, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import superadminService, { type PlanChangeSA, type TenantModulesSA } from '@/services/superadmin/superadminService';
import { isoToClDate, planLabel as toPlanLabel } from '@/lib/planLabel'; // TAREA 332

const fmtCLP = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;
const planLabel = (p?: string | null) => toPlanLabel(p); // TAREA 332: mapa unico BÁSICO | FULL

const modulesKey = (id: string) => ['superadmin', 'tenant-modules', id];

// ── Plan y precio ───────────────────────────────────────────────────────────
type Plan = 'BASICO' | 'FULL';
const parsePrice = (s: string): number | null => {
  const v = Number(s.replace(/[.\s$]/g, ''));
  return Number.isInteger(v) && v >= 1000 && v <= 1000000 ? v : null;
};
const PRICE_ERROR = 'Precio: ingresa un entero entre 1.000 y 1.000.000';
const planChangeKey = (id: string) => ['superadmin', 'plan-change', id];

export function PlanPriceBlock({ tenantId, planRaw, priceCLP }: { tenantId: string; planRaw?: string | null; priceCLP?: number | null }) {
  const qc = useQueryClient();
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const effective: Plan = String(planRaw ?? '').toUpperCase() === 'BASICO' ? 'BASICO' : 'FULL';
  // LOTE-PLAN-UNICO: cambio programado y cuando corre un cambio nuevo
  const { data: change } = useQuery({ queryKey: planChangeKey(tenantId), queryFn: () => superadminService.getPlanChange(tenantId), retry: false });
  const scheduled = change?.scheduled ?? null;

  useEffect(() => { setPrice(priceCLP != null ? String(priceCLP) : ''); }, [priceCLP]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['superadmin', 'tenant-detail', tenantId] });
    qc.invalidateQueries({ queryKey: planChangeKey(tenantId) });
    qc.invalidateQueries({ queryKey: modulesKey(tenantId) });
  };

  const run = async (fn: () => Promise<string>, fallback: string) => {
    setBusy(true);
    try {
      toast.success(await fn());
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? fallback);
    } finally {
      setBusy(false);
    }
  };

  const savePrice = () => {
    const v = parsePrice(price);
    if (v === null) { toast.error(PRICE_ERROR); return; }
    if (priceCLP != null && v === Number(priceCLP)) return;
    run(async () => { await superadminService.changePrice(tenantId, v); return `Precio guardado: ${fmtCLP(v)}/mes`; }, 'No se pudo guardar el precio');
  };

  const cancelScheduled = () =>
    run(async () => { await superadminService.cancelPlanChange(tenantId); return 'Cambio de plan anulado'; }, 'No se pudo anular el cambio');

  return (
    <div className="bg-gray-900/60 border border-white/5 rounded-2xl p-5" data-testid="sa-plan-price">
      <h3 className="text-sm font-bold text-gray-300 uppercase tracking-wider mb-4 flex items-center gap-2">
        <Wallet className="w-4 h-4 text-[#F97316]" />
        Plan y precio
        <span className="text-xs text-gray-600 font-normal normal-case tracking-normal ml-1">Cada cambio queda en auditoría</span>
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-3 bg-gray-800 rounded-xl border border-gray-700">
          <p className="text-xs text-gray-500">Plan actual</p>
          <p className="text-lg font-bold text-gray-100" data-testid="sa-plan-actual">{planLabel(effective)}</p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={busy || !change}
            data-testid="sa-cambiar-plan"
            className="mt-2 w-full min-h-[44px] rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-sm font-semibold disabled:opacity-50"
          >
            Cambiar plan
          </button>
        </div>
        <label className="block p-3 bg-gray-800 rounded-xl border border-gray-700">
          <span className="text-xs text-gray-500">Precio guardado (lo que cobra Flow)</span>
          <span className="block text-lg font-bold text-gray-100 mb-2">{priceCLP != null ? `${fmtCLP(priceCLP)}/mes` : '—'}</span>
          <div className="flex gap-2">
            <input
              type="text" inputMode="numeric"
              value={price}
              disabled={busy || scheduled !== null}
              onChange={(e) => setPrice(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') savePrice(); }}
              data-testid="sa-precio"
              className="flex-1 min-w-0 min-h-[44px] bg-gray-950 border border-white/10 rounded-lg px-3 text-sm font-bold text-gray-100 focus:border-[#F97316] focus:ring-1 focus:ring-[#F97316] outline-none disabled:opacity-50"
            />
            <button
              type="button"
              onClick={savePrice}
              disabled={busy || scheduled !== null}
              data-testid="sa-guardar-precio"
              className="min-h-[44px] px-4 rounded-lg border border-[#F97316] text-[#F97316] text-sm font-semibold hover:bg-orange-500/10 disabled:opacity-50"
            >
              Guardar
            </button>
          </div>
        </label>
      </div>

      {scheduled && (
        <div className="mt-3 p-3 bg-gray-800 rounded-xl border border-[#F97316]/50 flex flex-col sm:flex-row sm:items-center gap-3" data-testid="sa-plan-programado">
          <p className="flex-1 text-sm text-gray-300">
            Programado: <b className="text-gray-100">{planLabel(scheduled.toPlan)} por {fmtCLP(scheduled.toPrice)}/mes</b> desde el próximo cobro{change?.dueAt ? ` (${isoToClDate(change.dueAt)})` : ''}.
            <span className="block text-xs text-gray-500">Lo dejó {scheduled.requestedBy} el {isoToClDate(scheduled.createdAt)}.</span>
          </p>
          <button type="button" onClick={cancelScheduled} disabled={busy} data-testid="sa-anular-programado"
            className="min-h-[44px] px-4 rounded-lg border border-white/10 text-gray-300 text-sm font-semibold hover:bg-white/5 disabled:opacity-50">
            Anular cambio
          </button>
        </div>
      )}

      {open && change && (
        <PlanChangeModal
          tenantId={tenantId}
          change={change}
          busy={busy}
          onClose={() => setOpen(false)}
          onConfirm={(plan, v) => run(async () => {
            const r = await superadminService.changePlan(tenantId, plan, v);
            setOpen(false);
            return r.applies === 'now' ? `Plan cambiado a ${planLabel(plan)}` : `Cambio a ${planLabel(plan)} programado para el próximo cobro`;
          }, 'No se pudo cambiar el plan')}
        />
      )}
    </div>
  );
}

/** Plan y precio nuevos, que pierde el local y cuando corre. Nada cambia hasta confirmar. */
function PlanChangeModal({ tenantId, change, busy, onClose, onConfirm }: {
  tenantId: string; change: PlanChangeSA; busy: boolean; onClose: () => void; onConfirm: (plan: Plan, priceCLP: number) => void;
}) {
  const start = change.scheduled ? { plan: change.scheduled.toPlan, price: change.scheduled.toPrice } : { plan: change.plan, price: change.priceCLP };
  const [plan, setPlan] = useState<Plan>(start.plan);
  const [price, setPrice] = useState(String(start.price));
  const { data: impact, isError } = useQuery({
    queryKey: ['superadmin', 'plan-impact', tenantId, plan],
    queryFn: () => superadminService.getPlanImpact(tenantId, plan),
    staleTime: 0,
  });

  // Al elegir otro plan se propone su precio normal; con el plan actual, el de la ficha. Siempre editable.
  const choose = async (p: Plan) => {
    setPlan(p);
    if (p === change.plan) { setPrice(String(change.priceCLP)); return; }
    setPrice('');
    const i = await superadminService.getPlanImpact(tenantId, p).catch(() => null);
    if (i?.targetPriceCLP) setPrice((actual) => (actual === '' ? String(i.targetPriceCLP) : actual));
  };

  const value = parsePrice(price);
  const same = plan === change.plan && value === change.priceCLP;
  const f = impact?.figures;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 px-4" data-superadmin role="dialog" aria-modal="true" data-testid="sa-aviso-plan">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-gray-900 border border-white/10 rounded-2xl p-6 shadow-2xl">
        <h4 className="text-lg font-bold text-gray-100 mb-1">Cambiar plan</h4>
        <p className="text-sm text-gray-400 mb-4">Hoy: <b className="text-gray-200">{planLabel(change.plan)} por {fmtCLP(change.priceCLP)}/mes</b></p>

        <div className="flex gap-2 mb-3" role="radiogroup" aria-label="Plan">
          {(['BASICO', 'FULL'] as const).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={plan === p} disabled={busy} onClick={() => choose(p)} data-testid={`sa-plan-${p}`}
              className={`flex-1 min-h-[44px] rounded-lg text-sm font-semibold border ${plan === p ? 'bg-[#F97316] border-[#F97316] text-white' : 'border-white/10 text-gray-300 hover:bg-white/5'}`}>
              {planLabel(p)}
            </button>
          ))}
        </div>
        <label className="block mb-4">
          <span className="text-xs text-gray-500">Precio mensual en pesos</span>
          <input type="text" inputMode="numeric" value={price} disabled={busy} onChange={(e) => setPrice(e.target.value)} data-testid="sa-plan-precio"
            className="mt-1 w-full min-h-[44px] bg-gray-950 border border-white/10 rounded-lg px-3 text-sm font-bold text-gray-100 focus:border-[#F97316] focus:ring-1 focus:ring-[#F97316] outline-none" />
          {price !== '' && value === null && <span className="block mt-1 text-xs text-rose-400">{PRICE_ERROR}</span>}
        </label>

        <p className="text-sm text-gray-300 mb-4 p-3 bg-gray-800 rounded-xl" data-testid="sa-plan-cuando">
          {change.applies === 'now'
            ? <>Corre <b>de inmediato</b>: el local está vencido y esperando el pago. Verá este plan y este precio al pagar.</>
            : <>Corre desde el <b>próximo cobro{change.dueAt ? ` (${isoToClDate(change.dueAt)})` : ''}</b>. Hasta que pague sigue con su plan de hoy.</>}
        </p>

        {isError && <p className="text-sm text-rose-400 mb-4">No se pudo calcular qué pierde el local. Cierra y vuelve a abrir.</p>}
        {impact && impact.warnings.length > 0 && (
          <ul className="space-y-2 mb-4">
            {impact.warnings.map((w) => (
              <li key={w} className="flex gap-2 text-sm text-amber-300">
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}
        {f && plan === 'BASICO' && change.plan === 'FULL' && (
          <div className="grid grid-cols-2 gap-2 text-xs text-gray-400 mb-5">
            <span>Ingredientes: <b className="text-gray-200">{f.ingredientes}</b></span>
            <span>Compras 7 días: <b className="text-gray-200">{f.compras7d}</b></span>
            <span>Clientes: <b className="text-gray-200">{f.clientes}</b></span>
            <span>Puntos 7 días: <b className="text-gray-200">{f.movimientosPuntos7d}</b></span>
            <span>Estaciones: <b className="text-gray-200">{f.estaciones}</b></span>
            <span>Sobre el tope: <b className="text-gray-200">{f.estacionesSobreTope}</b></span>
          </div>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="flex-1 min-h-[44px] rounded-lg border border-white/10 text-gray-300 text-sm font-semibold hover:bg-white/5">
            Cancelar
          </button>
          <button type="button" onClick={() => value !== null && onConfirm(plan, value)} disabled={busy || value === null || same || !impact} data-testid="sa-confirmar-plan"
            className="flex-1 min-h-[44px] rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-sm font-semibold disabled:opacity-50">
            Confirmar cambio
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ── Modulos ─────────────────────────────────────────────────────────────────
const STATE_LABEL: Record<'plan' | 'on' | 'off', string> = { plan: 'Según plan', on: 'Encendido', off: 'Apagado' };

export function TenantModulesBlock({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery<TenantModulesSA>({
    queryKey: modulesKey(tenantId),
    queryFn: () => superadminService.getTenantModules(tenantId),
  });
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const setState = async (key: string, state: 'plan' | 'on' | 'off') => {
    setBusyKey(key);
    try {
      const r = await superadminService.setTenantModule(tenantId, key, state);
      qc.setQueryData(modulesKey(tenantId), r);
      toast.success(`Módulo: ${STATE_LABEL[state].toLowerCase()}`);
    } catch (e: any) {
      toast.error(e?.message ?? 'No se pudo guardar el módulo');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="bg-gray-900/60 border border-white/5 rounded-2xl p-5" data-testid="sa-modulos">
      <h3 className="text-sm font-bold text-gray-300 uppercase tracking-wider mb-1 flex items-center gap-2">
        <Layers className="w-4 h-4 text-[#F97316]" />
        Módulos
      </h3>
      <p className="text-xs text-gray-500 mb-4">"Según plan" usa lo que trae el plan. Apagar un módulo lo oculta del local sin borrar datos.</p>
      {isLoading && <p className="text-sm text-gray-500">Cargando...</p>}
      {isError && <p className="text-sm text-rose-400">No se pudieron leer los módulos.</p>}
      {data && (
        <div className="space-y-2">
          {data.modules.map((m) => (
            <div key={m.key} className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 bg-gray-800 rounded-xl border border-gray-700" data-testid={`sa-modulo-${m.key}`}>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm text-gray-200">{m.label}</p>
                <p className="text-xs text-gray-500">
                  {m.enabled ? 'Visible para el local' : 'Oculto para el local'}
                  {m.state === 'plan' ? ` · el plan lo ${m.planDefault ? 'incluye' : 'no incluye'}` : ' · forzado'}
                </p>
              </div>
              <div className="flex rounded-lg border border-white/10 overflow-hidden" role="radiogroup" aria-label={m.label}>
                {(['plan', 'on', 'off'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={m.state === s}
                    disabled={busyKey === m.key}
                    onClick={() => m.state !== s && setState(m.key, s)}
                    data-testid={`sa-modulo-${m.key}-${s}`}
                    className={`min-h-[44px] px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      m.state === s ? 'bg-[#F97316] text-white' : 'bg-gray-900 text-gray-400 hover:bg-white/5'
                    }`}
                  >
                    {STATE_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
