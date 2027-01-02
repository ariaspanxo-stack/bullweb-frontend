// ═══════════════════════════════════════════════════════════════
// Hotfix #194 / HOTFIX 272 — useQrOrderStatus
// Seguimiento del pedido QR para la pantalla "Pedido enviado" de la Carta Digital.
//
// HOTFIX 272: polling de GET /api/public/qr-orders/:id/status cada 10 s (el id es el de
// qr_pending_orders que devuelve POST /api/public/orders). Antes (#194) consultaba el receipt de
// `orders` con ese id y nunca salía de "esperando". Estados: PENDING | ACCEPTED | PREPARING | READY |
// DELIVERED | REJECTED. READY, DELIVERED y REJECTED son terminales: detienen el polling (cierre).
// Error de red → retry silencioso en el próximo tick (nunca rompe la pantalla).
// ~6 req/min, bajo el límite de 30/min del endpoint.
// ═══════════════════════════════════════════════════════════════

import { useState, useEffect, useRef } from 'react';

export type QrOrderPhase = 'AWAITING_PAYMENT' | 'PENDING' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED' | 'REJECTED';

export interface QrOrderLiveStatus {
  status:           QrOrderPhase;
  orderType:        'delivery' | 'pickup' | null;
  code:             string | null;
  estimatedMinutes: number | null;
  deliveryFee:      number | null;
  subtotal:         number | null;
  total:            number | null;
  reason:           string | null;
  whatsapp:         string | null;
  minutesSinceSent: number;
  /** HOTFIX 273 — el pedido ya tiene reseña (la carta no la vuelve a pedir). */
  reviewed:         boolean;
  /** TAREA 280 — avance por ítem del pedido aceptado (conteos y el producto en curso). */
  progress:         { ready: number; total: number; current: string | null } | null;
  /** HOTFIX 291 — detalle del pedido: productos con sus modificadores y precio por unidad (con extras). */
  items:            { name: string; quantity: number; price: number; modifiers: { name: string; price: number }[]; notes?: string }[];
  /** LOTE MP-A — pago con Mercado Pago (null si el pedido no se paga en linea). */
  payment:          { status: string; amount: number | null; canPay: boolean; deadline: string | null; checkoutUrl: string | null } | null;
  /** LOTE 324 — enlace de resenas Google del local (null si no esta configurado). */
  googleReviewUrl:  string | null;
  /** Momento (ms) en que se leyó minutesSinceSent, para contar el tiempo entre polls. */
  fetchedAt:        number;
}

const TERMINAL: QrOrderPhase[] = ['READY', 'DELIVERED', 'REJECTED'];
export const QR_STATUS_POLL_MS = 10_000;

const INITIAL: QrOrderLiveStatus = {
  status: 'PENDING', orderType: null, code: null, estimatedMinutes: null, deliveryFee: null,
  subtotal: null, total: null, reason: null, whatsapp: null, minutesSinceSent: 0, reviewed: false, progress: null, items: [], payment: null, googleReviewUrl: null, fetchedAt: Date.now(),
};

/** HOTFIX 272b: terminal opcional (la barra fija sigue consultando en READY hasta DELIVERED o REJECTED). */
export function useQrOrderStatus(orderId: string | null, terminal: QrOrderPhase[] = TERMINAL): QrOrderLiveStatus {
  const [state, setState] = useState<QrOrderLiveStatus>(INITIAL);
  const terminalRef = useRef(false);

  useEffect(() => {
    if (!orderId) return;
    terminalRef.current = false;
    setState({ ...INITIAL, fetchedAt: Date.now() });

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const poll = async () => {
      if (cancelled || terminalRef.current) return;
      try {
        const res = await fetch(`/api/public/qr-orders/${orderId}/status`);
        if (cancelled || terminalRef.current || !res.ok) return;
        const json = await res.json();
        const d = json?.data;
        if (!d?.status) return;
        setState({
          status:           d.status,
          orderType:        d.orderType ?? null,
          code:             d.code ?? null,
          estimatedMinutes: d.estimatedMinutes ?? null,
          deliveryFee:      d.deliveryFee ?? null,
          subtotal:         d.subtotal ?? null,
          total:            d.total ?? null,
          reason:           d.reason ?? null,
          whatsapp:         d.whatsapp ?? null,
          items:            Array.isArray(d.items) ? d.items : [], // HOTFIX 291
          payment:          d.payment ?? null, // LOTE MP-A
          googleReviewUrl:  typeof d.googleReviewUrl === 'string' && d.googleReviewUrl.startsWith('https://') ? d.googleReviewUrl : null, // LOTE 324
          minutesSinceSent: Number(d.minutesSinceSent ?? 0),
          reviewed:         d.reviewed === true,
          progress:         d.progress && Number(d.progress.total) > 0
            ? { ready: Number(d.progress.ready) || 0, total: Number(d.progress.total), current: d.progress.current ?? null }
            : null,
          fetchedAt:        Date.now(),
        });
        if (terminal.includes(d.status)) {
          terminalRef.current = true;
          if (timer) clearInterval(timer);
        }
      } catch {
        // Error de red: retry silencioso en el próximo tick
      }
    };

    poll();
    timer = setInterval(poll, QR_STATUS_POLL_MS);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [orderId]);

  return state;
}
