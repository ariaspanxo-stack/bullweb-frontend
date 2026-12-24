// LOTE-VUELVE: campaña automática "Te extrañamos" para clientes que no vuelven.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mail, Send, UserX } from 'lucide-react';
import vuelveService from '@/services/vuelveService';
import type { VuelveConfig, VuelveEstado } from '@/services/vuelveService';
import { usePermission } from '@/hooks/usePermission';

const DIAS = [15, 30, 60, 90] as const;
const clp = (n: number) => '$' + Math.round(n).toLocaleString('es-CL');
const clientes = (n: number) => `${n.toLocaleString('es-CL')} ${n === 1 ? 'cliente' : 'clientes'}`;

interface Borrador { days: number; couponEnabled: boolean; couponPct: string; couponDays: string; couponMin: string; dailyPct: string; couponId: string }
const aBorrador = (c: VuelveConfig): Borrador => ({
  days: c.days, couponEnabled: c.couponEnabled, couponPct: String(c.couponPct), couponDays: String(c.couponDays), couponMin: c.couponMin ? String(c.couponMin) : '', dailyPct: String(c.dailyPct ?? 20), couponId: c.couponId ?? '',
});

/** Error de los campos o los cambios listos para enviar. El tope diario solo viaja si el servidor lo conoce. */
function leer(b: Borrador, conTope: boolean): { error: string } | { patch: Partial<VuelveConfig> } {
  const pct = Number(b.couponPct), dias = Number(b.couponDays), min = b.couponMin.trim() === '' ? null : Number(b.couponMin);
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) return { error: 'El descuento va de 1 a 100 %' };
  if (!Number.isInteger(dias) || dias < 1 || dias > 60) return { error: 'La vigencia va de 1 a 60 días' };
  if (min !== null && (!Number.isInteger(min) || min < 0 || min > 10_000_000)) return { error: 'El monto mínimo debe ser un número entero, sin puntos' };
  const tope = Number(b.dailyPct);
  if (conTope && (!Number.isInteger(tope) || tope < 1 || tope > 100)) return { error: 'El tope diario va de 1 a 100 %' };
  return { patch: { ...(conTope && { dailyPct: tope }), days: b.days, couponEnabled: b.couponEnabled, couponPct: pct, couponDays: dias, couponMin: min || null, couponId: b.couponId || null } };
}

function Interruptor({ on, onChange, label, disabled, testId }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; testId: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} data-testid={testId}
      onClick={() => onChange(!on)}
      className="min-h-[44px] min-w-[52px] inline-flex items-center justify-center shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-50"
    >
      <span className={`relative inline-flex h-6 w-11 rounded-full border-2 border-transparent transition-colors ${on ? 'bg-orange-500' : 'bg-gray-300'}`}>
        <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0'}`} />
      </span>
    </button>
  );
}

const CAMPO = 'min-h-[44px] w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:bg-gray-50';

export function VuelveTab({ upsellUrl }: { upsellUrl: string }) {
  const puedeEditar = usePermission(['campaigns.manage', 'marketing.manage']);
  const [estado, setEstado] = useState<VuelveEstado | null>(null);
  const [b, setB] = useState<Borrador | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'guardar' | 'prueba' | null>(null);
  const [previa, setPrevia] = useState<{ asunto: string; html: string } | null>(null);
  const [previaError, setPreviaError] = useState<string | null>(null);
  const [alto, setAlto] = useState(560);
  const marco = useRef<HTMLIFrameElement>(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const e = await vuelveService.get();
      setEstado(e); setB(aBorrador(e.config));
    } catch (err: any) { setError(err?.message ?? 'No se pudo cargar la campaña'); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const conTope = !!estado?.tope;
  // Vista previa con los cambios sin guardar
  useEffect(() => {
    if (!b) return;
    const l = leer(b, conTope);
    if ('error' in l) return;
    let vigente = true;
    const t = setTimeout(() => {
      vuelveService.preview(l.patch)
        .then((p) => { if (vigente) { setPrevia(p); setPreviaError(null); } })
        .catch((err: any) => { if (vigente) setPreviaError(err?.message ?? 'No se pudo cargar la vista previa'); });
    }, 400);
    return () => { vigente = false; clearTimeout(t); };
  }, [b, conTope]);

  if (!estado || !b) {
    return error ? (
      <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl flex items-center justify-between flex-wrap gap-2">
        <span>{error}</span>
        <button onClick={cargar} className="min-h-[44px] px-3 text-sm underline font-medium">Reintentar</button>
      </div>
    ) : <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />;
  }

  const cambiar = (p: Partial<Borrador>) => { setB({ ...b, ...p }); setAviso(null); setError(null); };
  const leido = leer(b, conTope);
  const errorCampo = 'error' in leido ? leido.error : null;
  const sinGuardar = JSON.stringify(b) !== JSON.stringify(aBorrador(estado.config));
  const seg = estado.segmentos[b.days];
  const restan = estado.uso.remaining;
  const noAlcanza = seg.listos > restan;
  // Tope del dia con el porcentaje en pantalla: misma cuenta que el servidor (topeDiario)
  const pctTope = Number(b.dailyPct);
  const porDia = conTope && Number.isInteger(pctTope) && pctTope >= 1 && pctTope <= 100 ? Math.max(1, Math.floor((estado.uso.limit * pctTope) / 100)) : null;
  const proximos = Math.min(seg.listos, Math.max(0, restan), porDia ?? Infinity);
  const dias = porDia ? Math.ceil(Math.min(seg.listos, Math.max(0, restan)) / porDia) : 0;
  const elegido = estado.cupones.find((c) => c.id === b.couponId);

  const guardar = async (extra: Partial<VuelveConfig> = {}) => {
    if ('error' in leido) { setError(leido.error); return; }
    setOcupado('guardar'); setError(null); setAviso(null);
    try {
      const e = await vuelveService.save({ ...leido.patch, ...extra });
      setEstado(e); setB(aBorrador(e.config));
      setAviso(extra.enabled === true ? 'Campaña activada' : extra.enabled === false ? 'Campaña apagada' : 'Cambios guardados');
    } catch (err: any) { setError(err?.message ?? 'No se pudo guardar'); } finally { setOcupado(null); }
  };
  const probar = async () => {
    if ('error' in leido) { setError(leido.error); return; }
    setOcupado('prueba'); setError(null); setAviso(null);
    try { setAviso(`Prueba enviada a ${(await vuelveService.test(leido.patch)).email}`); }
    catch (err: any) { setError(err?.message ?? 'No se pudo enviar la prueba'); } finally { setOcupado(null); }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start" data-testid="vuelve-tab">
      <div className="space-y-4 min-w-0">
        <section className={`bg-white rounded-xl border p-5 ${estado.config.enabled ? 'border-orange-200' : 'border-gray-200'}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="bg-orange-50 p-3 rounded-xl shrink-0"><UserX className="h-5 w-5 text-orange-500" /></div>
              <div className="min-w-0">
                <h2 className="font-semibold text-gray-900">Te extrañamos</h2>
                <p className="text-sm text-gray-600 mt-0.5">Un correo automático a los clientes que dejaron de comprar. Sale a las 11:00 y cada cliente recibe uno cada 60 días como máximo.</p>
              </div>
            </div>
            <Interruptor testId="vuelve-switch" label="Activar la campaña Te extrañamos" on={estado.config.enabled} disabled={!puedeEditar || ocupado !== null} onChange={(v) => guardar({ enabled: v })} />
          </div>
          <p className="text-sm font-medium text-gray-800 mt-3" data-testid="vuelve-estado">{estado.config.enabled ? 'Activada' : 'Apagada'}{estado.enviados > 0 && ` · ${estado.enviados.toLocaleString('es-CL')} correos enviados`}</p>
          {estado.inactivosAnterior && !estado.config.enabled && (
            <p className="text-sm text-gray-600 mt-2">Hoy usas "Recuperar clientes inactivos". Al activar esta campaña, esa se apaga.</p>
          )}
          {!estado.recibePedidos && <p className="text-sm text-amber-800 mt-2">Tu local no recibe pedidos por ahora, así que no se envían correos.</p>}
        </section>

        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-semibold text-gray-900 text-sm mb-3">Días sin comprar</h3>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Días sin comprar">
            {DIAS.map((d) => (
              <button
                key={d} type="button" role="radio" aria-checked={b.days === d} disabled={!puedeEditar} onClick={() => cambiar({ days: d })} data-testid={`vuelve-dias-${d}`}
                className={`min-h-[56px] rounded-lg border px-1 py-2 text-center ${b.days === d ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}
              >
                <span className="block text-sm font-semibold">{d} días</span>
                <span className="block text-xs">{estado.segmentos[d].total.toLocaleString('es-CL')}</span>
              </button>
            ))}
          </div>
          <p className="text-sm text-gray-800 mt-3" data-testid="vuelve-conteo"><strong>{clientes(seg.total)}</strong> con correo {seg.total === 1 ? 'lleva' : 'llevan'} más de {b.days} días sin comprar.</p>
          <p className="text-sm text-gray-600 mt-1" data-testid="vuelve-listos">
            {proximos === 1 ? '1 recibiría' : `${proximos.toLocaleString('es-CL')} recibirían`} el correo en el próximo envío.
            {seg.sinPermiso > 0 && ` ${seg.sinPermiso} no ${seg.sinPermiso === 1 ? 'quiere' : 'quieren'} recibir correos.`}
            {seg.yaEscritos > 0 && ` A ${seg.yaEscritos} ya se les escribió en los últimos 60 días.`}
          </p>
          {conTope && (
            <div className="mt-4">
              <label className="block text-sm font-medium text-gray-700">Tope por día (% de los correos del mes)
                <input type="number" inputMode="numeric" min={1} max={100} value={b.dailyPct} disabled={!puedeEditar} onChange={(e) => cambiar({ dailyPct: e.target.value })} className={`${CAMPO} mt-1.5 sm:max-w-[160px]`} data-testid="vuelve-tope" />
              </label>
              {porDia !== null && (
                <p className="text-sm text-gray-600 mt-1.5" data-testid="vuelve-tope-texto">
                  Hasta <strong>{porDia.toLocaleString('es-CL')}</strong> {porDia === 1 ? 'correo' : 'correos'} por día, de {estado.uso.limit.toLocaleString('es-CL')} al mes.
                  {dias > 1 && ` El resto sale en los días siguientes: ${dias} días en total.`}
                </p>
              )}
            </div>
          )}
          {noAlcanza && (
            <div className="mt-3 bg-amber-50 border border-amber-200 rounded-xl p-4" data-testid="vuelve-cupo">
              <p className="text-sm font-semibold text-amber-900 flex items-center gap-2"><Mail className="h-4 w-4 shrink-0" />Los correos de este mes no alcanzan</p>
              <p className="text-sm text-amber-900 mt-1">Te quedan <strong>{restan}</strong> de {estado.uso.limit} y hay {clientes(seg.listos)} por escribir. Los demás quedan para el próximo mes.</p>
              <a href={upsellUrl} target="_blank" rel="noopener noreferrer" className="mt-3 min-h-[44px] inline-flex items-center px-4 bg-white text-slate-700 rounded-lg text-sm font-medium border border-[#128C7E] hover:bg-slate-50">Pedir más correos por WhatsApp</a>
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-gray-900 text-sm">Agregar un cupón</h3>
              <p className="text-sm text-gray-600">El código va dentro del correo.</p>
            </div>
            <Interruptor testId="vuelve-cupon-switch" label="Agregar un cupón al correo" on={b.couponEnabled} disabled={!puedeEditar} onChange={(v) => cambiar({ couponEnabled: v })} />
          </div>
          {b.couponEnabled && (
            <div className="mt-4 space-y-4">
              {(estado.cupones.length > 0 || estado.cuponVencido) && (
                <label className="block text-sm font-medium text-gray-700">Cupón
                  <select value={elegido ? b.couponId : ''} disabled={!puedeEditar} onChange={(e) => cambiar({ couponId: e.target.value })} className={`${CAMPO} mt-1.5`} data-testid="vuelve-cupon-select">
                    <option value="">Uno distinto para cada cliente</option>
                    {estado.cupones.map((c) => <option key={c.id} value={c.id}>Usar {c.code} ({c.type === 'PERCENTAGE' ? `${c.value} %` : clp(c.value)})</option>)}
                  </select>
                </label>
              )}
              {estado.cuponVencido && b.couponId === (estado.config.couponId ?? '') && <p className="text-sm text-amber-800">El cupón que elegiste ya no está vigente. Mientras tanto, cada cliente recibe uno propio.</p>}
              {!elegido && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block text-sm font-medium text-gray-700">Descuento (%)
                      <input type="number" inputMode="numeric" min={1} max={100} value={b.couponPct} disabled={!puedeEditar} onChange={(e) => cambiar({ couponPct: e.target.value })} className={`${CAMPO} mt-1.5`} data-testid="vuelve-pct" />
                    </label>
                    <label className="block text-sm font-medium text-gray-700">Vigencia (días)
                      <input type="number" inputMode="numeric" min={1} max={60} value={b.couponDays} disabled={!puedeEditar} onChange={(e) => cambiar({ couponDays: e.target.value })} className={`${CAMPO} mt-1.5`} data-testid="vuelve-vigencia" />
                    </label>
                    <label className="block text-sm font-medium text-gray-700">Pedido mínimo ($)
                      <input type="number" inputMode="numeric" min={0} value={b.couponMin} placeholder="Sin mínimo" disabled={!puedeEditar} onChange={(e) => cambiar({ couponMin: e.target.value })} className={`${CAMPO} mt-1.5`} data-testid="vuelve-minimo" />
                    </label>
                  </div>
                  <p className="text-sm text-gray-600">Cada código sirve una sola vez.</p>
                </>
              )}
            </div>
          )}
        </section>

        <div aria-live="polite">
          {(error || errorCampo) && <p className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl" data-testid="vuelve-error">{error ?? errorCampo}</p>}
          {aviso && !error && !errorCampo && <p className="bg-slate-50 border border-slate-200 text-slate-800 text-sm px-4 py-3 rounded-xl" data-testid="vuelve-aviso">{aviso}</p>}
        </div>
        {puedeEditar && (
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => guardar()} disabled={!sinGuardar || !!errorCampo || ocupado !== null} data-testid="vuelve-guardar" className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 bg-orange-500 text-white rounded-lg text-sm font-semibold hover:bg-orange-600 disabled:opacity-50">
              {ocupado === 'guardar' && <Loader2 className="h-4 w-4 animate-spin" />}Guardar cambios
            </button>
            <button type="button" onClick={probar} disabled={!!errorCampo || ocupado !== null} data-testid="vuelve-prueba" className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 bg-white border border-gray-300 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
              {ocupado === 'prueba' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Enviar prueba a mi correo
            </button>
          </div>
        )}
      </div>

      <section className="bg-white rounded-xl border border-gray-200 p-5 min-w-0">
        <h3 className="font-semibold text-gray-900 text-sm">Vista previa</h3>
        {previaError ? <p className="text-sm text-red-700 mt-3">{previaError}</p> : previa ? (
          <>
            <p className="text-sm text-gray-600 mt-1 break-words" data-testid="vuelve-asunto">Asunto: <span className="text-gray-900">{previa.asunto}</span></p>
            {/* Sin scripts; allow-same-origin solo para medir el alto. El clic queda anulado: es una muestra. */}
            <iframe
              ref={marco} title="Vista previa del correo" sandbox="allow-same-origin" srcDoc={previa.html} tabIndex={-1} data-testid="vuelve-previa"
              onLoad={() => setAlto(Math.max(300, marco.current?.contentDocument?.documentElement.scrollHeight ?? 560))}
              style={{ height: alto }} className="w-full mt-3 rounded-lg border border-gray-200 pointer-events-none"
            />
          </>
        ) : <div className="h-64 mt-3 bg-gray-100 rounded-xl animate-pulse" />}
      </section>
    </div>
  );
}
