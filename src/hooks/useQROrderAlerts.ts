// ─────────────────────────────────────────────────────────────────────────────
// HOOK: useQROrderAlerts — escucha pedidos QR nuevos vía Socket.IO
// Permite al panel (Layout) mostrar alertas con sonido y aceptar/cancelar
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useRef, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { staffSocketAuth } from '@/lib/socketAuth';
import { playOrderAlert } from '@/lib/alert-sound';
import toast from 'react-hot-toast'; // HOTFIX 304 (B5-01/02)
import api from '@/services/api';
import { cuentaDesdeAviso } from '@/lib/qrOnlineCount'; // LOTE UX2-QR

export interface QROrder {
  orderId:         string;
  orderNumber:     string;
  orderType:       'mostrador' | 'delivery';
  /** Origen del pedido: 'qr' (Carta QR) o nombre de plataforma (ubereats, rappi, pedidosya). */
  platform?:       string;
  customerName:    string;
  customerPhone:   string;
  customerAddress: string | null;
  total:           number;
  items:           Array<{ name: string; quantity: number; price: number; notes?: string | null }>;
  createdAt:       string;
  paymentMethod:   string | null;
  cashAmount:      number | null;
  /** Hotfix #166 — envío del pedido (hoy 0 desde la carta) y default del tenant
   *  (viaja en el mismo payload del WS para prellenar el campo del modal). */
  deliveryFee?:         number;
  deliveryFeeDefault?:  number;
  /** LOTE 314: cotizacion de tramos (solo locales en modo TRAMOS) */
  deliveryQuoteFee?:    number | null;
  deliveryKm?:          number | null;
  deliveryTier?:        number | null;
  deliveryEstimated?:   boolean | null;
  /** Hotfix #200 (B1) — segmento CRM del cliente (VIP/FREQUENT/...) por teléfono;
   *  lookup backend en public/orders → badge ⭐ VIP del modal. Sin match → undefined. */
  customerSegment?:     string;
  /** Hotfix #242 — mesa del pedido ("Servir en mi mesa" del QR por mesa).
   *  El WS new_qr_order la envía desde #241; el modal del panel la muestra.
   *  Sin mesa (retiro en mostrador/delivery) → null: NO se renderiza fila. */
  tableNumber?:         string | null;
  /** HOTFIX 272 — instante (ms, reloj del navegador) en que llegó el aviso por socket. created_at viaja sin
   *  zona horaria y no sirve para contar minutos en el cliente; el aviso llega en el momento del envío. */
  receivedAt?:          number;
}

/** Lee el tenantId del usuario almacenado en localStorage (mismo origen que authService).
 *  Robusto: busca en camelCase, snake_case y objetos anidados por si el backend cambia el formato. */
const getTenantId = (): string | null => {
  try {
    const raw = localStorage.getItem('bullweb_user');
    if (!raw) return null;
    const user = JSON.parse(raw) as {
      tenantId?: string;
      tenant_id?: string;
      tenant?: { id?: string };
    };
    return user.tenantId || user.tenant_id || user.tenant?.id || null;
  } catch {
    return null;
  }
};

/** LOTE UX2-QR: fila de GET /qr-orders?status=PENDING_APPROVAL con la misma forma del aviso por socket */
const filaAPedido = (r: any): QROrder => {
  let items: any[] = [];
  try { items = Array.isArray(r.items) ? r.items : JSON.parse(r.items ?? '[]'); } catch { items = []; }
  const minutos = Number(r.minutesAgo) || 0;
  return {
    orderId:         String(r.id),
    orderNumber:     `QR-${String(r.id).split('-')[0].toUpperCase()}`,
    orderType:       r.orderType,
    platform:        'qr',
    customerName:    r.customerName ?? '',
    customerPhone:   r.customerPhone ?? '',
    customerAddress: r.orderType === 'delivery' ? (r.deliveryAddress ?? '') : null,
    total:           (Number(r.total) || 0) - (Number(r.couponDiscount) || 0),
    items:           (Array.isArray(items) ? items : []).map((i: any) => ({ ...i, price: Number(i.price) || 0 })),
    createdAt:       String(r.createdAt ?? ''),
    paymentMethod:   r.paymentMethod ?? null,
    cashAmount:      r.cashAmount != null ? Number(r.cashAmount) : null,
    deliveryFee:     Number(r.deliveryFee ?? 0) || 0,
    // sin cotizacion de tramos el modal usa el envio por defecto del local (GET /qr-orders/defaults)
    deliveryFeeDefault: r.deliveryQuoteFee != null ? Number(r.deliveryQuoteFee) : undefined,
    deliveryQuoteFee:   r.deliveryQuoteFee != null ? Number(r.deliveryQuoteFee) : null,
    deliveryKm:         r.deliveryKm ?? null,
    deliveryTier:       r.deliveryTier ?? null,
    deliveryEstimated:  r.deliveryEstimated ?? null,
    customerSegment:    r.customerSegment ?? undefined,
    tableNumber:        r.tableNumber ?? null,
    receivedAt:         Date.now() - minutos * 60_000,
  };
};

/** LOTE UX2-QR: fila de GET /integrations/orders/pending (Uber Eats, Rappi, PedidosYa) con la forma del aviso por socket */
const filaPlataformaAPedido = (r: any): QROrder => {
  const plat = String(r.platform ?? '');
  const items: any[] = Array.isArray(r.items) ? r.items : [];
  const recibido = Date.parse(r.receivedAt ?? '') || Date.now();
  return {
    orderId:         String(r.id),
    orderNumber:     `${plat.slice(0, 3).toUpperCase()}-${String(r.id).split('-')[0].toUpperCase()}`,
    orderType:       'delivery',
    platform:        plat,
    customerName:    r.customerName ?? '',
    customerPhone:   r.customerPhone ?? '',
    customerAddress: r.deliveryAddress ?? null,
    total:           Number(r.total) || 0,
    items:           items.map((i: any) => ({ name: i.name, quantity: Number(i.quantity) || 0, price: Number(i.unitPrice ?? i.price) || 0 })),
    createdAt:       String(r.receivedAt ?? ''),
    paymentMethod:   null,
    cashAmount:      null,
    receivedAt:      recibido,
  };
};
const SONDEO_MS = 120_000; // LOTE UX2-QR: sondeo de respaldo, solo con la pestana visible
const VENTANA_PLATAFORMA_MS = 24 * 60 * 60_000; // como la cuenta de QR: pendientes de las ultimas 24 h

export function useQROrderAlerts() {
  const [pendingOrders, setPendingOrders] = useState<QROrder[]>([]);
  const [listaLeida, setListaLeida] = useState(false); // LOTE UX2-QR: ya se leyeron los pendientes del backend
  const socketRef = useRef<Socket | null>(null);
  const alertIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Repetir sonido cada 30 s mientras haya pedidos pendientes ──
  // Hotfix #168 — TOPE de repeticiones: máximo 5 beeps (~primeros 2,5 min) y
  // luego silencia. La urgencia VISUAL persiste (estado atrasado del modal +
  // badge minutesAgo de la lista) — el sonido no castiga para siempre.
  useEffect(() => {
    if (pendingOrders.length > 0) {
      let beeps = 0;
      alertIntervalRef.current = setInterval(() => {
        if (beeps >= 5) return; // tope alcanzado: silencio
        beeps++;
        const vol = parseFloat(localStorage.getItem('qr_alert_volume') ?? '0.8');
        playOrderAlert(vol);
      }, 30_000);
    } else {
      if (alertIntervalRef.current) {
        clearInterval(alertIntervalRef.current);
        alertIntervalRef.current = null;
      }
    }
    return () => {
      if (alertIntervalRef.current) clearInterval(alertIntervalRef.current);
    };
  }, [pendingOrders.length]);

  // LOTE UX2-QR: la cuenta del menu y de la portada sale de los pedidos QR del aviso (sin volver a pedirla)
  useEffect(() => {
    cuentaDesdeAviso(pendingOrders.filter(o => !o.platform || o.platform === 'qr').length, listaLeida);
  }, [pendingOrders, listaLeida]);

  // ── Socket connection ──────────────────────────────────────────
  useEffect(() => {
    let cerrado = false;
    // LOTE UX2-QR: una sola peticion de pendientes en vuelo; si se pide otra mientras tanto, se hace UNA mas al terminar
    let enVuelo = false;
    let otraVez = false;
    const cargarPendientes = async (): Promise<void> => {
      if (cerrado) return;
      if (enVuelo) { otraVez = true; return; }
      enVuelo = true;
      try {
        // QR y plataformas en paralelo, una peticion de cada una; sin permiso (403) una de ellas, queda la otra
        const [qr, plat] = await Promise.allSettled([
          api.get<any[]>('/qr-orders', { params: { status: 'PENDING_APPROVAL', limit: 50 } }),
          api.get<any[]>('/integrations/orders/pending'),
        ]);
        if (cerrado) return;
        const filasQr = qr.status === 'fulfilled' && Array.isArray(qr.value.data) ? qr.value.data : [];
        const filasPlat = plat.status === 'fulfilled' && Array.isArray(plat.value.data) ? plat.value.data : [];
        const ya = new Set(pendingOrdersRef.current.map(o => o.orderId));
        const nuevos = [
          ...filasQr.map(filaAPedido),
          ...filasPlat.map(filaPlataformaAPedido).filter(o => Date.now() - (o.receivedAt ?? 0) <= VENTANA_PLATAFORMA_MS),
        ].filter(o => !ya.has(o.orderId));
        if (nuevos.length) {
          setPendingOrders(prev => {
            const enLista = new Set(prev.map(o => o.orderId));
            const sumar = nuevos.filter(o => !enLista.has(o.orderId));
            return sumar.length ? [...prev, ...sumar] : prev;
          });
          // un solo sonido por lectura aunque traiga varios pedidos
          const vol = parseFloat(localStorage.getItem('qr_alert_volume') ?? '0.8');
          playOrderAlert(vol);
        }
        if (qr.status === 'fulfilled') setListaLeida(true);
      } catch { /* sin permiso o sin red: queda lo que llegue por socket */ }
      finally {
        enVuelo = false;
        if (otraVez && !cerrado) { otraVez = false; void cargarPendientes(); }
      }
    };

    const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)
      ?.replace('/api', '') ?? window.location.origin;

    const socket = io(apiUrl, {
      path:                 '/socket.io',
      auth:                 staffSocketAuth, // TAREA 281: handshake autenticado
      transports:           ['websocket', 'polling'],
      reconnection:         true,
      reconnectionAttempts: 10,
      reconnectionDelay:    2000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      const tid = getTenantId();
      if (tid) {
        socket.emit('joinTenantRoom', { tenantId: tid, room: 'mesero' });
      } else {
        // fallback: sala legacy (sin multi-tenant)
        socket.emit('joinStation', 'mesero');
      }
      // LOTE UX2-QR: aceptado o rechazado en otro equipo (qr_order_confirmed va a la estacion mesero)
      socket.emit('joinStation', 'mesero');
      // LOTE UX2-QR: al (re)conectar se piden los pendientes: lo que llego mientras el socket conectaba no vuelve a sonar
      void cargarPendientes();
    });

    // LOTE UX2-QR: mismo patron que la app mesero (UX3): al volver la red o el panel a primer plano, reconecta al tiro
    // (disconnect + connect reinicia la espera de reintento) y el connect pide los pendientes; conectado, los pide aqui
    const onBack = () => {
      if (document.visibilityState === 'hidden' || cerrado) return;
      if (!socket.connected) { socket.disconnect(); socket.connect(); return; }
      void cargarPendientes();
    };
    window.addEventListener('online', onBack);
    document.addEventListener('visibilitychange', onBack);
    // LOTE UX2-QR: sondeo de respaldo por si el socket queda mudo; con el socket sano no duplica (se filtra por orderId)
    const sondeo = setInterval(() => {
      if (document.visibilityState === 'visible' && !cerrado) void cargarPendientes();
    }, SONDEO_MS);

    // LOTE UX2-QR: otro equipo lo acepto o rechazo, o expiro sin pago: se quita del aviso y de la cuenta
    const quitar = (d: { orderId?: string }) => {
      if (d?.orderId) setPendingOrders(prev => prev.filter(o => o.orderId !== String(d.orderId)));
    };
    socket.on('qr_order_confirmed', quitar);
    socket.on('qr_order_cancelled', quitar);

    socket.on('new_qr_order', (order: QROrder) => {
      // Normalizar tipos numéricos al recibir el payload del WebSocket
      const normalized: QROrder = {
        ...order,
        // LOTE 308b (CUP-9): el total del aviso ya descuenta el cupon de la carta
        total:      (Number(order.total) || 0) - (Number((order as any).couponDiscount) || 0),
        cashAmount: order.cashAmount != null ? Number(order.cashAmount) : null,
        deliveryFee:        Number(order.deliveryFee ?? 0) || 0,
        deliveryFeeDefault: Number(order.deliveryFeeDefault ?? 2000) || 2000,
        receivedAt: Date.now(),
        items:      (order.items ?? []).map(i => ({
          ...i,
          price: Number(i.price) || 0,
        })),
      };

      setPendingOrders(prev => {
        if (prev.some(o => o.orderId === normalized.orderId)) return prev;
        return [...prev, normalized];
      });
      const vol = parseFloat(localStorage.getItem('qr_alert_volume') ?? '0.8');
      playOrderAlert(vol);
    });

    return () => {
      cerrado = true;
      clearInterval(sondeo);
      window.removeEventListener('online', onBack);
      document.removeEventListener('visibilitychange', onBack);
      const tid = getTenantId();
      if (tid) {
        socket.emit('leaveTenantRoom', { tenantId: tid, room: 'mesero' });
      } else {
        socket.emit('leaveStation', 'mesero');
      }
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // ── Helpers para aceptar / cancelar ──────────────────────────
  const removeOrder = useCallback((orderId: string) => {
    setPendingOrders(prev => prev.filter(o => o.orderId !== orderId));
  }, []);

  const getToken = () => localStorage.getItem('bullweb_token') ?? '';

  // Ref para acceder al estado actual dentro de callbacks sin re-crearlos.
  const pendingOrdersRef = useRef<QROrder[]>([]);
  useEffect(() => {
    pendingOrdersRef.current = pendingOrders;
  }, [pendingOrders]);

  // Devuelve la base de la ruta segun el origen del pedido.
  // QR usa /api/qr-orders, las integraciones usan /api/integrations/orders.
  const buildBasePath = (orderId: string): string => {
    const order = pendingOrdersRef.current.find(o => o.orderId === orderId);
    const platform = order?.platform;
    if (platform && platform !== 'qr') {
      return '/api/integrations/orders';
    }
    return '/api/qr-orders';
  };

  // Hotfix #168 — El pedido se descarta de la lista de alertas SOLO tras
  // respuesta real del endpoint (aceptar/rechazar). Si el fetch falla (red
  // caída), el pedido PERMANECE en pantalla — jamás optimista-sin-restore.
  // Misma filosofía del guard del #158: si algo no viajó, el usuario lo ve.
  const acceptOrder = useCallback(async (orderId: string, deliveryFee?: number, estimatedMinutes?: number, deliveryFeeReason?: string) => {
    try {
      const order = pendingOrdersRef.current.find(o => o.orderId === orderId);
      // HOTFIX 272 — pedidos QR nativos: POST /accept con minutos de demora; integraciones siguen con PATCH
      const isQrNative = !order?.platform || order.platform === 'qr';
      // Sanitizar campos numéricos: el backend puede guardar strings con ceros
      // extra (ej. "4.6000") si llegan como string. Envolver con Number() garantiza
      // que total, cashAmount y precios de items viajen como número real.
      const payload = order
        ? {
            total:      Number(order.total)      || 0,
            cashAmount: order.cashAmount != null ? Number(order.cashAmount) : null,
            items:      (order.items ?? []).map(i => ({
              ...i,
              price:    Number(i.price) || 0,
              quantity: Number(i.quantity) || 0,
            })),
            // Hotfix #166 — envío editable del modal. Solo para pedidos QR nativos
            // (las integraciones tienen su propio flujo — no se les envía el campo).
            ...(isQrNative && deliveryFee != null
              ? { deliveryFee: Math.max(0, Math.round(Number(deliveryFee) || 0)) }
              : {}),
            ...(isQrNative && estimatedMinutes != null ? { estimatedMinutes } : {}),
            ...(isQrNative && deliveryFeeReason ? { deliveryFeeReason } : {}), // LOTE 314
          }
        : {};

      const res = await fetch(`${buildBasePath(orderId)}/${orderId}/accept`, {
        method:  isQrNative ? 'POST' : 'PATCH',
        headers: {
          Authorization:  `Bearer ${getToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      if (res.status === 422) { const j = await res.json().catch(() => null); toast.error(j?.error ?? 'Revisa el costo de envío'); return; } // LOTE 314
      // HOTFIX 304 (B5-01/02): 409 = otro equipo ya lo aceptó o rechazó; se quita de la alerta y se avisa el estado real
      if (res.status === 409) { const j = await res.json().catch(() => null); toast.error(j?.error ?? 'Este pedido ya fue procesado desde otro equipo'); removeOrder(orderId); return; }
      if (res.ok) removeOrder(orderId);
    } catch { /* fetch falló: el pedido PERMANECE en la lista de alertas */ }
  }, [removeOrder]);

  const cancelOrder = useCallback(async (orderId: string, reason?: string) => {
    try {
      // HOTFIX 272 — pedidos QR nativos: POST /reject (motivo opcional); integraciones siguen con PATCH /cancel
      const order = pendingOrdersRef.current.find(o => o.orderId === orderId);
      const isQrNative = !order?.platform || order.platform === 'qr';
      const res = await fetch(`${buildBasePath(orderId)}/${orderId}/${isQrNative ? 'reject' : 'cancel'}`, {
        method:  isQrNative ? 'POST' : 'PATCH',
        headers: {
          Authorization:  `Bearer ${getToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason }),
      });
      // HOTFIX 304 (B5-01/02): 409 = otro equipo ya lo aceptó o rechazó; se quita de la alerta y se avisa el estado real
      if (res.status === 409) { const j = await res.json().catch(() => null); toast.error(j?.error ?? 'Este pedido ya fue procesado desde otro equipo'); removeOrder(orderId); return; }
      if (res.ok) removeOrder(orderId);
    } catch { /* fetch falló: el pedido PERMANECE en la lista de alertas */ }
  }, [removeOrder]);

  return { pendingOrders, acceptOrder, cancelOrder };
}
