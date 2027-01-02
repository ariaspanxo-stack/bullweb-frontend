// ─────────────────────────────────────────────────────────────────────────────
// QROrderAlert — Modal de alerta para nuevos pedidos QR
// Se muestra en el panel cuando llega un pedido (Parte 3 del flujo)
// ─────────────────────────────────────────────────────────────────────────────
import { displayName } from '@/utils/displayFormat';
import { NotaProducto } from './NotaProducto'; // CARTA-NOTA
import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle, XCircle, Phone, MapPin, ShoppingBag, Clock } from 'lucide-react';
import type { QROrder } from '@/hooks/useQROrderAlerts';
import { formatCurrency } from '@/lib/utils';
import { CustomerSegmentBadge } from '@/components/customers/CustomerSegmentBadge';
import { QrAcceptForm, QrRejectForm, SinResponderBadge, useQrAcceptDefaults, QR_UNANSWERED_MINUTES } from './QrDecisionForms';
import { isCashMethodName } from '@/lib/cartaUi'; // HOTFIX 304 (B5-04)
import { modifierNames } from '@/components/restaurant/shared/ModifierGroupsModal'; // LOTE UX2-POS (H04)

const COUNTDOWN_SEC = 120;

// Alias local del formateador blindado (formato manual, independiente del locale de Windows)
const fmtCLP = (n: number) => formatCurrency(n);

interface Props {
  order:    QROrder;
  onAccept: (orderId: string, deliveryFee?: number, estimatedMinutes?: number, deliveryFeeReason?: string) => void;
  onCancel: (orderId: string, reason?: string) => void;
  /** LOTE UX2-QR: pedidos en espera; con mas de uno sale UN aviso "N pedidos nuevos" y se atienden de a uno */
  pendientes?: number;
}

export function QROrderAlert({ order, onAccept, onCancel, pendientes = 1 }: Props) {
  const navigate = useNavigate();
  const [remaining,      setRemaining]      = useState(COUNTDOWN_SEC);
  const [isProcessing,   setIsProcessing]   = useState(false);
  // HOTFIX 272 — Aceptar abre el mini formulario (minutos + envío si delivery); Rechazar, la lista de motivos
  const [mode,           setMode]           = useState<'idle' | 'accept' | 'reject'>('idle');
  const acceptDefaults = useQrAcceptDefaults();
  useEffect(() => { setMode('idle'); setIsProcessing(false); }, [order.orderId]);

  // Hotfix #168 — El countdown es INFORMATIVO: nunca dispara una decisión.
  // Al llegar a 0 NO se rechaza nada: el modal permanece abierto con estado
  // "atrasado" (contador ASCENDENTE en rojo desde 0) y el pedido sigue
  // aceptable/rechazable — la decisión es SIEMPRE humana.
  useEffect(() => {
    const t = setInterval(() => {
      setRemaining(r => r - 1);
    }, 1000);
    return () => clearInterval(t);
  }, [order.orderId]);

  const isDelivery  = order.orderType === 'delivery';
  const isOverdue   = remaining <= 0;                        // estado atrasado: pasó el tiempo sugerido
  const pct         = isOverdue ? 100 : (remaining / COUNTDOWN_SEC) * 100;
  const urgentColor = remaining <= 30 ? '#ef4444' : remaining <= 60 ? '#f97316' : '#22c55e';

  // Hotfix #166 / HOTFIX 272 — el envío (solo delivery) y los minutos se editan en el mini formulario de aceptar,
  // prellenados con el envío del pedido o el default del tenant y los minutos por defecto (Config → Carta QR).
  const isQrNative = !order.platform || order.platform === 'qr';
  // HOTFIX 272 — > 3 min desde que llegó el pedido sin respuesta: badge ámbar (re-render cada segundo por el contador).
  // Se cuenta desde la llegada del aviso (receivedAt): created_at viaja sin zona horaria.
  const unanswered = order.receivedAt != null && Date.now() - order.receivedAt > QR_UNANSWERED_MINUTES * 60_000;

  const handleAccept = async (estimatedMinutes?: number, deliveryFee?: number, deliveryFeeReason?: string) => {
    setIsProcessing(true);
    try {
      await onAccept(order.orderId, isDelivery && isQrNative ? deliveryFee : undefined, isQrNative ? estimatedMinutes : undefined, isQrNative ? deliveryFeeReason : undefined);
      // Navegar al tab correcto en /restaurant
      const tabValue = order.orderType === 'delivery' ? 'delivery' : 'mostrador';
      navigate('/restaurant', { state: { openTab: tabValue } });
    } catch {
      setIsProcessing(false);
    }
  };

  const handleReject = async (reason?: string) => {
    setIsProcessing(true);
    try {
      await onCancel(order.orderId, reason);
    } catch {
      setIsProcessing(false);
    }
  };

  return (
    createPortal(<div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 text-slate-900">
      <div className="bg-gray-900 rounded-3xl shadow-2xl w-full max-w-md border border-orange-500/40 overflow-hidden">

        {/* Barra de progreso countdown */}
        <div className="h-1.5 bg-gray-800">
          <div
            className="h-full transition-all duration-1000 ease-linear"
            style={{ width: `${pct}%`, background: urgentColor }}
          />
        </div>

        {/* LOTE UX2-QR: varios pendientes = un solo aviso con la cuenta */}
        {pendientes > 1 && (
          <div data-testid="qr-aviso-varios" className="px-5 pt-3 text-sm font-bold text-orange-400">
            {pendientes} pedidos nuevos · atiende uno a la vez
          </div>
        )}

        {/* Header */}
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-orange-500/20 rounded-2xl flex items-center justify-center shrink-0">
              <ShoppingBag className="w-6 h-6 text-orange-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-white font-bold text-lg">
                  {order.platform && order.platform !== 'qr'
                    ? `Pedido ${order.platform.charAt(0).toUpperCase() + order.platform.slice(1)}`
                    : 'Nuevo pedido'}
                </h2>
                <span
                  className="text-xs font-bold px-2 py-0.5 rounded-full"
                  style={{ background: isDelivery ? '#1d4ed8' : '#92400e', color: 'white' }}
                >
                  {isDelivery ? '🛵 Delivery' : '🏪 Retiro'}
                </span>
                {unanswered && <SinResponderBadge />}
                {/* Hotfix #242 — la mesa del pedido ("Servir en mi mesa" del QR
                    por mesa; el WS la envía desde #241). Sin mesa (retiro en
                    mostrador/delivery) NO se renderiza: sin fila vacía. */}
                {order.tableNumber && (
                  <span
                    className="text-xs font-bold px-2 py-0.5 rounded-full"
                    style={{ background: '#166534', color: 'white' }}
                  >
                    🧉 Mesa {order.tableNumber}
                  </span>
                )}
              </div>
              <p className="text-orange-400 font-mono font-bold">{order.orderNumber}</p>
            </div>
          </div>
          {/* Countdown badge — Hotfix #168: informativo; al llegar a 0 pasa a
              estado atrasado (contador ascendente en rojo), NUNCA auto-rechaza */}
          <div className="flex items-center gap-1 shrink-0" style={{ color: isOverdue ? '#ef4444' : urgentColor }}>
            <Clock className="w-4 h-4" />
            <span className="font-mono font-bold text-sm">
              {isOverdue ? `+${Math.abs(remaining)}s` : `${remaining}s`}
            </span>
            {isOverdue && (
              <span className="font-bold text-[10px] uppercase tracking-wide bg-red-500/20 text-red-400 px-1.5 py-0.5 rounded-full animate-pulse">
                ¡Atrasado!
              </span>
            )}
          </div>
        </div>

        {/* Datos cliente */}
        <div className="px-5 pb-3 space-y-2">
          <div className="bg-gray-800 rounded-xl p-3 space-y-2">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-gray-400 font-medium w-16 shrink-0">Cliente</span>
              {/* Hotfix #200 (B1) — badge ⭐ VIP junto al nombre (el dueño VE
                  que es VIP al atender). Sin segment → sin badge. */}
              <span className="text-white font-semibold">{order.customerName}</span>
              <CustomerSegmentBadge segment={order.customerSegment} />
            </div>
            <div className="flex items-center gap-2 text-sm">
              <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              <a
                href={`tel:${order.customerPhone}`}
                className="text-slate-500 hover:text-slate-500 transition-colors"
              >
                {order.customerPhone}
              </a>
            </div>
            {isDelivery && order.customerAddress && (
              <div className="flex items-start gap-2 text-sm">
                <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" />
                <span className="text-gray-300">{order.customerAddress}</span>
              </div>
            )}
          </div>
        </div>

        {/* Método de pago */}
        {order.paymentMethod && (
          <div className="px-5 pb-3">
            <div className="bg-gray-800 rounded-xl p-3">
              <div className="text-gray-400 text-xs mb-2">💳 Método de pago</div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xl">
                    {isCashMethodName(order.paymentMethod) ? '💵'
                     : order.paymentMethod === 'transferencia' ? '📱'
                     : '💳'}
                  </span>
                  <span className="text-white font-semibold capitalize">{order.paymentMethod}</span>
                </div>
                {isCashMethodName(order.paymentMethod) && order.cashAmount != null && ( /* HOTFIX 304 (B5-04): Efectivo por nombre */
                  <div className="text-right">
                    <div className="text-gray-400 text-xs">Paga con</div>
                    <div className="text-slate-500 font-bold">{fmtCLP(order.cashAmount)}</div>
                    {order.cashAmount > order.total && (
                      <div className="text-gray-500 text-xs">
                        Vuelto: {fmtCLP(order.cashAmount - order.total)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Items */}
        <div className="px-5 pb-3">
          <div className={`bg-gray-800/60 rounded-xl divide-y divide-gray-700/50 ${order.items.some(i => i.notes) ? 'max-h-72' : 'max-h-36'} overflow-y-auto`}>
            {order.items.map((item, i) => (
              <div key={i} className="flex justify-between items-center px-3 py-2 text-sm">
                <span className="text-gray-300">
                  <span className="text-orange-400 font-bold">{item.quantity}×</span>{' '}
                  {displayName(item.name)}
                  {modifierNames((item as any).modifiers) && ( /* LOTE UX2-POS (H04) */
                    <span data-testid="qr-item-mods" className="block text-xs text-gray-400">+ {modifierNames((item as any).modifiers)}</span>
                  )}
                  <NotaProducto nota={item.notes} />
                </span>
                <span className="text-white font-semibold shrink-0 ml-2">
                  {fmtCLP(item.price * item.quantity)}
                </span>
              </div>
            ))}
          </div>
          {mode !== 'accept' && (
            <div className="flex justify-between items-center mt-2 px-1">
              <span className="text-gray-400 text-sm">Total{isDelivery ? ' (sin envío)' : ''}</span>
              <span className="text-white font-black text-lg">{fmtCLP(order.total)}</span>
            </div>
          )}
        </div>

        {/* Acciones — HOTFIX 272: Aceptar (naranja) abre minutos + envío; Rechazar (contorno) abre motivos */}
        <div className="px-5 pb-5 space-y-3">
          {mode === 'idle' && (
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setMode('reject')}
                disabled={isProcessing}
                className="flex items-center justify-center gap-2 min-h-[44px] py-3.5 rounded-2xl border-2 border-gray-600 text-gray-300 hover:border-red-500 hover:text-red-400 font-semibold transition-all active:scale-95 disabled:opacity-50"
              >
                <XCircle className="w-4 h-4" />
                Rechazar
              </button>
              <button
                onClick={() => (isQrNative ? setMode('accept') : handleAccept())}
                disabled={isProcessing}
                className="flex items-center justify-center gap-2 min-h-[44px] py-3.5 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-bold transition-colors active:scale-95 disabled:opacity-50"
              >
                <CheckCircle className="w-4 h-4" />
                {isProcessing ? 'Procesando...' : 'Aceptar'}
              </button>
            </div>
          )}
          {mode === 'accept' && (
            <QrAcceptForm
              dark
              isDelivery={isDelivery}
              subtotal={order.total}
              defaults={{ ...acceptDefaults, deliveryFee: Math.max(0, Math.round(Number(order.deliveryFeeDefault ?? acceptDefaults.deliveryFee) || 0)) }}
              initialFee={order.deliveryFee}
              quoteFee={order.deliveryQuoteFee != null ? Number(order.deliveryQuoteFee) : null}
              quoteKm={order.deliveryKm != null ? Number(order.deliveryKm) : null}
              quoteTier={order.deliveryTier ?? null}
              quoteEstimated={order.deliveryEstimated ?? null}
              busy={isProcessing}
              onBack={() => setMode('idle')}
              onConfirm={(minutes, fee, reason) => handleAccept(minutes, fee, reason)}
            />
          )}
          {mode === 'reject' && (
            <QrRejectForm
              dark
              busy={isProcessing}
              onBack={() => setMode('idle')}
              onConfirm={reason => handleReject(reason)}
            />
          )}
        </div>
      </div>
    </div>, document.body)
  );
}
