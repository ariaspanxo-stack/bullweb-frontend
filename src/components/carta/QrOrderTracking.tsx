// ═══════════════════════════════════════════════════════════════
// HOTFIX 272b — Seguimiento del pedido QR reutilizable (pantalla "Pedido enviado" de la carta y ruta pública
// /carta/:slug/pedido/:orderId). Movido desde CartaDigital (HOTFIX 272/273) sin cambiar su lógica:
// polling 10 s de /api/public/qr-orders/:id/status, aviso a los 3 min con WhatsApp, aceptado/en cocina/listo/
// entregado/rechazado y reseña al llegar a listo/entregado. Nuevo: el mensaje de WhatsApp lleva el enlace de
// seguimiento, y helpers de localStorage para la barra fija del menú.
// ═══════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react';
import { NotaProducto } from '../orders/NotaProducto'; // CARTA-NOTA
import { CheckCircle, Clock, MessageCircle, X, XCircle } from 'lucide-react';
import { useQrOrderStatus, type QrOrderPhase } from '@/hooks/useQrOrderStatus';

const SEGUIMIENTO_TERMINAL: QrOrderPhase[] = ['DELIVERED', 'REJECTED'];
export const fmtCLP = (n: number) => `$${Math.round(n).toLocaleString('es-CL', { maximumFractionDigits: 0 })}`;

// LOTE-UX1-CARTA (#5): el encabezado del seguimiento sigue el estado del pedido (antes decia "¡Pedido enviado!" siempre).
export function encabezadoSeguimiento(st: QrOrderPhase, isDel: boolean, mesa?: string | null): { titulo: string; detalle: string; tono: 'ok' | 'espera' | 'error' } {
  switch (st) {
    case 'AWAITING_PAYMENT': return { titulo: 'Falta pagar tu pedido', detalle: 'El local lo prepara cuando se confirme el pago.', tono: 'espera' };
    case 'ACCEPTED':
    case 'PREPARING':        return { titulo: '¡Pedido aceptado!', detalle: isDel ? 'El local está preparando tu pedido para enviarlo.' : 'El local está preparando tu pedido.', tono: 'ok' };
    case 'READY':            return isDel
      ? { titulo: '¡Tu pedido va en camino!', detalle: 'Ya salió hacia tu dirección.', tono: 'ok' }
      : { titulo: '¡Tu pedido está listo!', detalle: mesa ? 'Te lo llevamos a tu mesa.' : 'Ya puedes retirarlo en el mostrador.', tono: 'ok' };
    case 'DELIVERED':        return { titulo: 'Pedido entregado', detalle: '¡Que lo disfrutes!', tono: 'ok' };
    case 'REJECTED':         return { titulo: 'Pedido rechazado', detalle: 'El local no pudo tomar tu pedido.', tono: 'error' };
    case 'PENDING':
    default:                 return { titulo: '¡Pedido enviado!', detalle: 'Esperando que el local lo confirme.', tono: 'espera' };
  }
}

export function EncabezadoSeguimiento({ st, isDel, mesa }: { st: QrOrderPhase; isDel: boolean; mesa?: string | null }) {
  const e = encabezadoSeguimiento(st, isDel, mesa);
  const color = e.tono === 'error' ? '239,68,68' : e.tono === 'espera' ? '249,115,22' : '34,197,94';
  return (
    <div className="flex flex-col items-center text-center" data-testid="seguimiento-encabezado" data-estado={st} role="status" aria-live="polite">
      <div className="w-20 h-20 rounded-full flex items-center justify-center mb-6 bounce-in" style={{ backgroundColor: `rgba(${color},0.12)`, border: `1px solid rgba(${color},0.25)` }}>
        {e.tono === 'error' ? <XCircle className="w-10 h-10 text-red-400" /> : e.tono === 'espera' ? <Clock className="w-10 h-10 text-orange-400" /> : <CheckCircle className="w-10 h-10 text-green-400" />}
      </div>
      <h2 className="text-white text-2xl font-bold mb-2">{e.titulo}</h2>
      <p className="text-zinc-400 text-sm mb-4">{e.detalle}</p>
    </div>
  );
}

// HOTFIX 250 T2 (F5) - normaliza un teléfono chileno para wa.me:
// strip no-dígitos → 9 dígitos empezando en 9 → anteponer 56;
// empieza con 56 → dejar; cualquier otro caso → null.
// (Lógica del patrón de SuperAdminTenants.tsx :91, copiada la LÓGICA, no el código.)
export function normalizeWhatsAppPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (/^9\d{8}$/.test(digits)) return `56${digits}`;
  if (digits.startsWith('56')) return digits;
  return null;
}

// ── HOTFIX 272b — pedido activo por carta en localStorage (barra fija del menú) ──
export interface ActiveQrOrder { id: string; code: string | null; createdAt: number }
const ACTIVE_TTL_MS = 12 * 60 * 60 * 1000; // a las 12 h se olvida aunque no haya terminado
const activeKey = (slug: string) => `bullweb:qr-order:${slug}`;

export function saveActiveQrOrder(slug: string | null, id: string, code: string | null) {
  if (!slug) return;
  try { localStorage.setItem(activeKey(slug), JSON.stringify({ id, code, createdAt: Date.now() })); } catch { /* sin storage */ }
}
export function readActiveQrOrder(slug: string | null): ActiveQrOrder | null {
  if (!slug) return null;
  try {
    const raw = localStorage.getItem(activeKey(slug));
    if (!raw) return null;
    const v = JSON.parse(raw) as ActiveQrOrder;
    if (!v?.id || !/^[0-9a-f-]{36}$/i.test(v.id) || Date.now() - Number(v.createdAt) > ACTIVE_TTL_MS) {
      localStorage.removeItem(activeKey(slug));
      return null;
    }
    return v;
  } catch { return null; }
}
export function clearActiveQrOrder(slug: string | null) {
  if (!slug) return;
  try { localStorage.removeItem(activeKey(slug)); } catch { /* sin storage */ }
}
export const qrTrackingPath = (slug: string, id: string) => `/carta/${encodeURIComponent(slug)}/pedido/${id}`;

// HOTFIX 273 — "¿Cómo estuvo tu experiencia?": 5 estrellas (44 px, naranja) + comentario opcional.
// POST /api/public/qr-orders/:id/review. >= 4 → gracias + "Dejar reseña en Google" (si el local configuró el enlace);
// <= 3 → gracias sin enlace. 409 (ya reseñado) se muestra como ya recibido.
const REVIEW_ORANGE = '#F97316';
export function QrReviewBlock({ orderId, tenantSlug }: { orderId: string; tenantSlug: string | null }) {
  const [rating,     setRating]     = useState(0);
  const [comment,    setComment]    = useState('');
  const [sending,    setSending]    = useState(false);
  const [error,      setError]      = useState<string | null>(null);
  const [done,       setDone]       = useState<null | { rating: number; googleReviewUrl: string | null; already?: boolean }>(null);

  const send = async () => {
    if (rating < 1) return;
    setSending(true);
    setError(null);
    try {
      const res  = await fetch(`/api/public/qr-orders/${orderId}/review`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ rating, comment: comment.trim() || undefined, tenantSlug: tenantSlug ?? undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 201 && json?.success) {
        setDone({ rating, googleReviewUrl: json.data?.googleReviewUrl ?? null });
      } else if (res.status === 409) {
        setDone({ rating, googleReviewUrl: null, already: true });
      } else {
        setError(json?.error ?? 'No pudimos guardar tu opinión. Intenta nuevamente.');
      }
    } catch {
      setError('No pudimos guardar tu opinión. Revisa tu conexión.');
    } finally {
      setSending(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-xl px-3 py-3 space-y-2" style={{ backgroundColor: 'rgba(249,115,22,0.10)', border: '1px solid rgba(249,115,22,0.35)' }}>
        <p className="text-sm font-semibold text-orange-300">
          {done.already
            ? 'Ya recibimos tu opinión sobre este pedido. ¡Gracias!'
            : done.rating >= 4 ? '¡Gracias por tu opinión! Nos alegra que te haya gustado.' : 'Gracias por contarnos. Tu comentario nos ayuda a mejorar.'}
        </p>
        {!done.already && done.rating >= 4 && done.googleReviewUrl && (
          <a
            href={done.googleReviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[44px] rounded-2xl font-bold text-base flex items-center justify-center gap-2 text-white transition-colors"
            style={{ background: REVIEW_ORANGE }}
          >
            Dejar reseña en Google
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl px-3 py-3 space-y-3" style={{ backgroundColor: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.10)' }}>
      <p className="text-sm font-semibold text-zinc-200">¿Cómo estuvo tu experiencia?</p>
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Calificación">
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} estrella${n === 1 ? '' : 's'}`}
            onClick={() => setRating(n)}
            disabled={sending}
            className="w-11 h-11 flex items-center justify-center rounded-lg transition-transform active:scale-90"
          >
            <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">
              <path
                d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"
                fill={n <= rating ? REVIEW_ORANGE : 'none'}
                stroke={REVIEW_ORANGE}
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ))}
      </div>
      {rating > 0 && (
        <>
          <textarea
            value={comment}
            onChange={e => setComment(e.target.value.slice(0, 500))}
            rows={2}
            placeholder="Cuéntanos más (opcional)"
            className="w-full rounded-xl px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none"
            style={{ backgroundColor: '#27272a', border: '1px solid rgba(255,255,255,0.10)' }}
          />
          <button
            type="button"
            onClick={send}
            disabled={sending}
            className="w-full min-h-[44px] rounded-2xl font-bold text-base text-white transition-opacity disabled:opacity-50"
            style={{ background: REVIEW_ORANGE }}
          >
            {sending ? 'Enviando…' : 'Enviar opinión'}
          </button>
        </>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

// LOTE MP-A — pago con Mercado Pago desde el seguimiento: abre MP en pestana nueva; rechazado o vencido ofrece Reintentar o Pagar en caja.
const MP_TEXT: Record<string, string> = {
  rejected:  'Tu pago fue rechazado. No se hizo ningun cobro.',
  expired:   'El tiempo para pagar se termino. No se hizo ningun cobro.',
  cancelled: 'El intento de pago se cancelo. No se hizo ningun cobro.',
  error:     'No pudimos abrir Mercado Pago.',
};
function MercadoPagoBlock({ orderId, payment, themeColor, isDelivery }: {
  orderId: string; payment: NonNullable<ReturnType<typeof useQrOrderStatus>['payment']>; themeColor: string; isDelivery: boolean;
}) {
  const [busy, setBusy] = useState<'pay' | 'counter' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const failed = MP_TEXT[payment.status];
  const post = async (path: string) => {
    const res = await fetch(`/api/public/mp/qr-orders/${orderId}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) throw new Error(json?.error ?? 'No pudimos completar la accion. Intenta de nuevo.');
    return json.data ?? {};
  };
  const pay = async () => {
    // Pestana abierta dentro del clic: el navegador del celular bloquea la que se abre despues de esperar la respuesta
    const tab = window.open('', '_blank');
    setBusy('pay'); setError(null);
    try {
      const data = await post('pay');
      if (data.checkoutUrl) {
        if (tab) tab.location.href = data.checkoutUrl; else window.location.href = data.checkoutUrl;
      } else {
        tab?.close();
      }
    } catch (e: any) {
      tab?.close();
      setError(e?.message ?? 'No pudimos abrir Mercado Pago.');
    } finally { setBusy(null); }
  };
  const counter = async () => {
    setBusy('counter'); setError(null);
    try { await post('pay-at-counter'); } catch (e: any) { setError(e?.message ?? 'No pudimos cambiar el pedido.'); } finally { setBusy(null); }
  };
  if (payment.status === 'review') {
    return <p className="text-sm font-semibold text-amber-300">Tu pago esta en revision. Contacta al local.</p>;
  }
  return (
    <div className="space-y-2">
      {failed && <p className="text-sm font-semibold text-red-400">{failed}</p>}
      {payment.status === 'pending' && <p className="text-sm text-zinc-300">Cuando termines en Mercado Pago, esta pantalla se actualiza sola.</p>}
      {payment.amount != null && <p className="text-sm text-zinc-300">Total a pagar: <span className="font-bold text-white">{fmtCLP(payment.amount)}</span></p>}
      {payment.canPay && <button
        type="button"
        onClick={pay}
        disabled={busy !== null}
        className="w-full min-h-[44px] py-3 rounded-2xl font-bold text-base text-white transition-opacity disabled:opacity-50"
        style={{ background: themeColor }}
      >
        {busy === 'pay' ? 'Abriendo…' : failed ? 'Reintentar pago' : 'Pagar con Mercado Pago'}
      </button>}
      {(failed || payment.status === 'pending' || !isDelivery || !payment.canPay) && (
        <button
          type="button"
          onClick={counter}
          disabled={busy !== null}
          className="w-full min-h-[44px] py-3 rounded-2xl font-semibold text-sm text-zinc-200 border border-zinc-600 transition-opacity disabled:opacity-50"
        >
          {busy === 'counter' ? 'Cambiando…' : isDelivery ? 'Pagar al recibir' : 'Pagar en caja'}
        </button>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

interface TrackingProps {
  orderId:            string;
  tenantSlug:         string | null;
  themeColor:         string;
  /** Datos que la carta ya conoce mientras llega el primer poll. */
  fallbackWhatsapp?:  string | null;
  fallbackOrderType?: 'delivery' | 'pickup' | null;
  fallbackTotal?:     number | null;
  fallbackCode?:      string | null;
  tableNumber?:       string | null;
  className?:         string;
  /** LOTE-UX1-CARTA (#5): avisa el estado vivo para que el encabezado de la pantalla lo siga. */
  onPhase?:           (st: QrOrderPhase, isDelivery: boolean) => void;
}

/** Bloque de seguimiento del pedido QR (estado vivo, avisos, WhatsApp y reseña). */
export function QrOrderTracking({
  orderId, tenantSlug, themeColor, fallbackWhatsapp, fallbackOrderType, fallbackTotal, fallbackCode, tableNumber, className = '', onPhase,
}: TrackingProps) {
  // LOTE-UX1-CARTA (#5): sigue consultando en READY hasta DELIVERED o REJECTED (como la barra fija): si no, el encabezado nunca llega a entregado
  const liveStatus = useQrOrderStatus(orderId, SEGUIMIENTO_TERMINAL);
  const isDelivery = (liveStatus.orderType ?? fallbackOrderType ?? 'pickup') === 'delivery';
  useEffect(() => { onPhase?.(liveStatus.status, isDelivery); }, [liveStatus.status, isDelivery, onPhase]);
  // reloj para el "hace N min" y el aviso de 3 min entre polls
  const [statusNow, setStatusNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setStatusNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const st         = liveStatus.status;
  const elapsedMin = Math.max(0, Math.floor(liveStatus.minutesSinceSent + (statusNow - liveStatus.fetchedAt) / 60000));
  const isDel      = (liveStatus.orderType ?? fallbackOrderType ?? 'pickup') === 'delivery';
  const liveTotal  = liveStatus.total ?? fallbackTotal ?? 0;
  const code       = liveStatus.code ?? fallbackCode ?? '';
  const waNumber   = normalizeWhatsAppPhone(liveStatus.whatsapp ?? fallbackWhatsapp ?? '');
  // patrón #250: wa.me con mensaje prearmado (código y total). HOTFIX 272b: + enlace de seguimiento del pedido
  const trackingUrl = tenantSlug ? `${window.location.origin}${qrTrackingPath(tenantSlug, orderId)}` : null;
  const waText     = `Hola! Quiero coordinar mi pedido ${code} de la carta. Total: ${fmtCLP(liveTotal)}`
    + (trackingUrl ? `\nSeguimiento: ${trackingUrl}` : '');
  const waHref     = waNumber ? `https://wa.me/${waNumber}?text=${encodeURIComponent(waText)}` : null;
  const waButton   = (label: string) => waHref ? (
    <a
      href={waHref}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-1 w-full min-h-[44px] py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2 transition-colors bg-transparent border border-[#128C7E] text-[#128C7E] hover:bg-[#128C7E]/10"
    >
      <MessageCircle className="w-5 h-5" />
      {label}
    </a>
  ) : null;
  const ok      = <CheckCircle className="w-5 h-5 text-green-400 shrink-0" />;
  const spinner = (
    <span
      className="w-5 h-5 shrink-0 rounded-full border-2 border-zinc-600 animate-spin inline-block"
      style={{ borderTopColor: themeColor }}
    />
  );
  const acceptedText = liveStatus.estimatedMinutes != null
    ? `Tu tiempo de demora es de ${liveStatus.estimatedMinutes} minutos`
      + (isDel && liveStatus.deliveryFee != null
        ? ` y el costo de envío es de ${fmtCLP(liveStatus.deliveryFee)}. Total: ${fmtCLP(liveTotal)}`
        : '')
    : null;

  // TAREA 280 — texto simple del avance por ítem
  const pr = liveStatus.progress;
  const progressText = pr
    ? `${pr.current ? `Preparando tu ${pr.current.toLocaleLowerCase('es')}… ` : ''}${pr.ready} de ${pr.total} ${pr.ready === 1 ? 'listo' : 'listos'}`
    : null;

  return (
    <div
      className={`w-full rounded-2xl px-5 py-4 space-y-3 text-left ${className}`}
      style={{ backgroundColor: '#18181b', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <div className="flex items-center gap-3">
        {ok}
        <p className="text-sm text-zinc-300 font-medium">
          Enviado{code ? ` — ${code}` : ''}{tableNumber ? ` · Mesa ${tableNumber}` : ''}
          {st === 'PENDING' ? ` · hace ${elapsedMin} min` : ''}
        </p>
      </div>

      {st === 'AWAITING_PAYMENT' && liveStatus.payment && (
        <>
          {acceptedText && (
            <div className="flex items-start gap-3">
              {ok}
              <p className="text-sm font-medium text-green-400">El local confirmó tu pedido. {acceptedText}</p>
            </div>
          )}
          <MercadoPagoBlock orderId={orderId} payment={liveStatus.payment} themeColor={themeColor} isDelivery={isDel} />
        </>
      )}

      {liveStatus.payment?.status === 'approved' && (
        <div className="flex items-center gap-3">
          {ok}
          <p className="text-sm font-medium text-green-400">Pago recibido con Mercado Pago{liveStatus.payment.amount != null ? ` · ${fmtCLP(liveStatus.payment.amount)}` : ''}</p>
        </div>
      )}
      {/* LOTE 324: con enlace de resenas Google del local, boton en la pantalla de pago aprobado */}
      {liveStatus.payment?.status === 'approved' && liveStatus.googleReviewUrl && (
        <a
          href={liveStatus.googleReviewUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="carta-google-review"
          className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white"
          style={{ background: REVIEW_ORANGE }}
        >
          Califícanos en Google
        </a>
      )}

      {st === 'PENDING' && (
        <>
          <div className="flex items-center gap-3">
            {spinner}
            <p className="text-sm font-medium text-zinc-400">Esperando confirmación del local…</p>
          </div>
          {elapsedMin >= 3 && (
            <div className="rounded-xl px-3 py-3 space-y-2" style={{ backgroundColor: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)' }}>
              <p className="text-sm font-semibold text-amber-300">El local aún no confirma</p>
              {waButton('Coordinar por WhatsApp')}
            </div>
          )}
        </>
      )}

      {(st === 'ACCEPTED' || st === 'PREPARING') && (
        <>
          <div className="flex items-start gap-3">
            {ok}
            <p className="text-sm font-medium text-green-400">
              Pedido aceptado.{acceptedText ? ` ${acceptedText}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {st === 'PREPARING' ? ok : spinner}
            <p className={`text-sm font-medium ${st === 'PREPARING' ? 'text-green-400' : 'text-zinc-400'}`}>
              {st === 'PREPARING' ? 'Tu pedido está en cocina' : 'Pronto pasa a cocina…'}
            </p>
          </div>
          {/* TAREA 280 — avance por ítem ("Preparando tu pizza… 1 de 3 listo"); se actualiza con el polling */}
          {st === 'PREPARING' && progressText && (
            <div className="flex items-center gap-3">
              {spinner}
              <p className="text-sm font-medium text-zinc-200" aria-live="polite">{progressText}</p>
            </div>
          )}
        </>
      )}

      {st === 'READY' && (
        <div className="flex items-center gap-3">
          {ok}
          <p className="text-base font-bold text-green-400">
            {isDel ? '¡Tu pedido va en camino!' : '¡Tu pedido está listo para retirar!'}
          </p>
        </div>
      )}

      {st === 'DELIVERED' && (
        <div className="flex items-center gap-3">
          {ok}
          <p className="text-base font-bold text-green-400">Pedido entregado. ¡Gracias!</p>
        </div>
      )}

      {/* HOTFIX 291 — detalle del pedido con los modificadores elegidos (precio con extras) */}
      {liveStatus.items.length > 0 && (
        <div className="border-t border-zinc-800 pt-3 space-y-1.5" aria-label="Tu pedido">
          {liveStatus.items.map((it, idx) => (
            <div key={idx} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="text-zinc-100"><span className="font-bold">{it.quantity}×</span> {it.name}</p>
                {it.modifiers.map((m, j) => (
                  <p key={j} className="text-xs text-zinc-400">+ {m.name}{m.price ? ` (${m.price > 0 ? '+' : '-'}${fmtCLP(Math.abs(m.price))})` : ''}</p>
                ))}
                <NotaProducto nota={it.notes} />
              </div>
              <p className="font-bold text-zinc-100 flex-shrink-0">{fmtCLP(it.price * it.quantity)}</p>
            </div>
          ))}
        </div>
      )}

      {/* HOTFIX 273 — reseña al llegar a listo/entregado, una sola vez por pedido */}
      {(st === 'READY' || st === 'DELIVERED') && !liveStatus.reviewed && (
        <QrReviewBlock orderId={orderId} tenantSlug={tenantSlug} />
      )}

      {st === 'REJECTED' && (
        <div className="space-y-2">
          <div className="flex items-start gap-3">
            <X className="w-5 h-5 text-red-400 shrink-0" />
            <div>
              <p className="text-sm font-bold text-red-400">El local no pudo aceptar tu pedido</p>
              {liveStatus.reason && (
                <p className="text-sm text-zinc-300 mt-0.5">Motivo: {liveStatus.reason}</p>
              )}
            </div>
          </div>
          {waButton('Escribir por WhatsApp')}
        </div>
      )}
    </div>
  );
}
