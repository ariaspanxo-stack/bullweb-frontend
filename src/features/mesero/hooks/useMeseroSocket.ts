// ═══════════════════════════════════════════════════════════════
// HOOK: useMeseroSocket — WebSocket centralizado para la app mesero
// Usa el mismo servidor Socket.io que el KDS
// También escucha table_request para alertas de mesero/cuenta
// ═══════════════════════════════════════════════════════════════

import { useEffect, useRef, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { waiterSocketAuth } from '@/lib/socketAuth';
import { playOrderAlert } from '@/lib/alert-sound';

// ── Tipos de solicitudes de mesa ──
export interface MeseroTableRequest {
  id:          string;
  type:        'call_waiter' | 'request_bill';
  tableNumber: string | null;
  message:     string;
  tenantId:    string;
  createdAt:   string;
}

interface MeseroSocketEvents {
  onOrderUpdated?: (order: any) => void;
  onOrderReady?:   (data: { orderId: string; order: any }) => void;
  onItemsProgress?: (data: { orderId: string; status: string; items: { id: string; status: string }[] }) => void; // TAREA 280
  onOrdersChanged?: () => void; // HOTFIX 300: escritura de pedidos/mesas en el tenant (POS, mesero, QR)
  onReconnect?: () => void; // LOTE UX3 (#2): reconexion, red de vuelta o app a primer plano (por defecto, onOrdersChanged)
}

let _idCounter = 0;

export function useMeseroSocket(events: MeseroSocketEvents) {
  const socketRef   = useRef<Socket | null>(null);
  const eventsRef   = useRef(events);
  const alertIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Solicitudes de mesa pendientes ──
  const [pendingRequests, setPendingRequests] = useState<MeseroTableRequest[]>([]);

  // Mantener referencia actualizada sin reconectar
  eventsRef.current = events;

  // ── Repetir sonido cada 15s mientras haya solicitudes ──
  useEffect(() => {
    if (pendingRequests.length > 0) {
      alertIntervalRef.current = setInterval(() => {
        const vol = parseFloat(localStorage.getItem('qr_alert_volume') ?? '0.8');
        playOrderAlert(vol);
      }, 15_000);
    } else {
      if (alertIntervalRef.current) {
        clearInterval(alertIntervalRef.current);
        alertIntervalRef.current = null;
      }
    }
    return () => {
      if (alertIntervalRef.current) clearInterval(alertIntervalRef.current);
    };
  }, [pendingRequests.length]);

  useEffect(() => {
    // Mismo origen que el KDS
    const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)
      ?.replace('/api', '') ?? window.location.origin;

    const socket = io(apiUrl, {
      path:                '/socket.io',
      auth:                waiterSocketAuth, // TAREA 281: handshake autenticado
      transports:          ['websocket', 'polling'],
      reconnection:        true,
      // LOTE UX3 (#2): reintentos sin tope (antes 5: tras ~20 s sin red el telefono quedaba sin tiempo real hasta recargar)
      reconnectionAttempts: 30, // LOTE UX3 (F1): tope; onBack (online / primer plano) reconecta de nuevo
      reconnectionDelay:   1000,
      reconnectionDelayMax: 10000,
    });

    socketRef.current = socket;
    let everConnected = false; // LOTE UX3 (#2)

    socket.on('connect', () => {
      console.log('[Mesero WS] Conectado:', socket.id);
      socket.emit('joinStation', 'mesero');

      // Unirse al room del tenant para recibir table_request
      const tid = getTenantId();
      if (tid) {
        socket.emit('joinTenantRoom', { tenantId: tid, room: 'mesero' });
      }
      // LOTE UX3 (#2): al reconectar se recargan mesas y pedidos (lo cambiado sin conexion no llega por socket)
      if (everConnected) (eventsRef.current.onReconnect ?? eventsRef.current.onOrdersChanged)?.();
      everConnected = true;
    });

    // LOTE UX3 (#2): al volver la red o la app a primer plano, reconecta al tiro y recarga
    const onBack = () => {
      if (document.visibilityState === 'hidden') return;
      if (!socket.connected) socket.connect();
      (eventsRef.current.onReconnect ?? eventsRef.current.onOrdersChanged)?.();
    };
    window.addEventListener('online', onBack);
    document.addEventListener('visibilitychange', onBack);

    socket.on('disconnect', (reason) => {
      console.log('[Mesero WS] Desconectado:', reason);
    });

    socket.on('connect_error', (err) => {
      // No es crítico — el polling sigue como fallback
      console.warn('[Mesero WS] Error de conexión:', err.message);
    });

    socket.on('order.updated', (order: any) => {
      eventsRef.current.onOrderUpdated?.(order);
    });

    socket.on('order.ready', (data: { orderId: string; order: any }) => {
      eventsRef.current.onOrderReady?.(data);
    });

    // TAREA 280: avance por ítem (cocina marca PREPARANDO / LISTO)
    socket.on('order.items.progress', (data: any) => {
      eventsRef.current.onItemsProgress?.(data);
    });

    // HOTFIX 300 (B1-10): cobro, liberar, abrir o cambiar un pedido desde cualquier origen -> recargar mesas
    socket.on('orders.changed', () => {
      eventsRef.current.onOrdersChanged?.();
    });

    // ── Escuchar solicitudes de mesa (mesero/cuenta) ──
    // LOTE 323 (B4-14): un llamado atendido en otro equipo se quita aqui tambien
    socket.on('table_request.ack', (data: { requestId?: string }) => {
      if (data?.requestId) setPendingRequests(prev => prev.filter(r => r.id !== data.requestId));
    });

    socket.on('table_request', (data: Omit<MeseroTableRequest, 'id'> & { requestId?: string | null }) => {
      const request: MeseroTableRequest = {
        ...data,
        id: data.requestId ? String(data.requestId) : `mr_${Date.now()}_${++_idCounter}`, // LOTE 323 (B4-14)
      };
      setPendingRequests(prev => {
        const isDuplicate = prev.some(r =>
          r.tableNumber === request.tableNumber &&
          r.type === request.type &&
          (Date.now() - new Date(r.createdAt).getTime()) < 10_000
        );
        if (isDuplicate) return prev;
        return [...prev, request];
      });
      // Sonido inmediato
      const vol = parseFloat(localStorage.getItem('qr_alert_volume') ?? '0.8');
      playOrderAlert(vol);
      // Vibrar en móvil
      if ('vibrate' in navigator) navigator.vibrate([200, 100, 200, 100, 400]);
    });

    return () => {
      window.removeEventListener('online', onBack);
      document.removeEventListener('visibilitychange', onBack);
      const tid = getTenantId();
      if (tid) {
        socket.emit('leaveTenantRoom', { tenantId: tid, room: 'mesero' });
      }
      socket.emit('leaveStation', 'mesero');
      socket.disconnect();
      socketRef.current = null;
    };
  }, []); // Conectar solo una vez

  // ── Helper para descartar solicitud ──
  const dismissRequest = useCallback((id: string) => {
    setPendingRequests(prev => prev.filter(r => r.id !== id));
  }, []);

  return { socketRef, pendingRequests, dismissRequest };
}

/** Lee el tenantId del usuario almacenado en localStorage */
const getTenantId = (): string | undefined => {
  try {
    const raw = localStorage.getItem('bullweb_user');
    if (!raw) return undefined;
    return (JSON.parse(raw) as { tenantId?: string }).tenantId;
  } catch {
    return undefined;
  }
};
