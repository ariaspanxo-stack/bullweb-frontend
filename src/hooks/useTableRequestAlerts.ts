// ─────────────────────────────────────────────────────────────────────────────
// HOOK: useTableRequestAlerts — escucha solicitudes de mesa vía Socket.IO
// Replica el mismo mecanismo que useQROrderAlerts para pedidos QR
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useRef, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { contextSocketAuth } from '@/lib/socketAuth';
import { playOrderAlert } from '@/lib/alert-sound';
import api from '@/services/api'; // LOTE 323 (B4-14)

// LOTE 323 (B4-14): los llamados se confirman en el servidor. En la app mesero (token de mesero) se usan las rutas
// /waiter/table-requests; en el panel, /pos/table-requests. Al atender en un equipo, desaparece de todos.
const isWaiterApp = () => window.location.pathname.startsWith('/mesero') && !!localStorage.getItem('waiterToken');
// LOTE UX3 (F1): token de la sesion actual (mesero o panel). Sin token el hook no conecta ni pide llamados.
const tokenActual = () => (isWaiterApp() ? localStorage.getItem('waiterToken') : localStorage.getItem('bullweb_token'));
async function trFetch(method: 'GET' | 'POST', path: string, signal?: AbortSignal): Promise<any> {
  if (!tokenActual() || signal?.aborted) return null;
  if (isWaiterApp()) {
    const base = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';
    const tenant = localStorage.getItem('waiterTenant') ?? '';
    const r = await fetch(`${base}/waiter${path}`, {
      method,
      signal,
      headers: { Authorization: `Bearer ${localStorage.getItem('waiterToken') ?? ''}`, ...(tenant ? { 'x-tenant-slug': tenant } : {}) },
    });
    const j = await r.json().catch(() => null);
    return j?.data ?? null;
  }
  const r: any = method === 'GET' ? await api.get(`/pos${path}`) : await api.post(`/pos${path}`);
  if (signal?.aborted) return null; // LOTE UX3 (F1): la sesion se cerro mientras volaba: se descarta
  return r?.data ?? null;
}

export interface TableRequest {
  requestId?: string | null; // LOTE 323 (B4-14): id del llamado en el servidor
  id:          string;
  type:        'call_waiter' | 'request_bill';
  tableNumber: string | null;
  tableId?:    string | null; // LOTE UX3 MESAS: para mostrar la seccion si el numero se repite
  message:     string;
  tenantId:    string;
  createdAt:   string;
}

/** LOTE UX3 MESAS: misma mesa = mismo tableId si los dos lo traen; si no, mismo numero (comportamiento anterior) */
const mismaMesa = (a: { tableId?: string | null; tableNumber: string | null }, b: { tableId?: string | null; tableNumber: string | null }) =>
  a.tableId && b.tableId ? a.tableId === b.tableId : a.tableNumber === b.tableNumber;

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

let idCounter = 0;

export function useTableRequestAlerts() {
  const [pendingRequests, setPendingRequests] = useState<TableRequest[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const alertIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortRef = useRef<AbortController | null>(null); // LOTE UX3 (F1): cancela las peticiones del hook al cerrar sesion

  // ── Repetir sonido cada 15 s mientras haya solicitudes pendientes ──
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

  // ── Socket connection ──────────────────────────────────────────
  useEffect(() => {
    if (!tokenActual()) return; // LOTE UX3 (F1): sin sesion no se conecta
    const ac = new AbortController();
    abortRef.current = ac;
    const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)
      ?.replace('/api', '') ?? window.location.origin;

    const socket = io(apiUrl, {
      path:                 '/socket.io',
      auth:                 contextSocketAuth, // TAREA 281: handshake autenticado
      transports:           ['websocket', 'polling'],
      reconnection:         true,
      // LOTE UX3 (F1): espera creciente de 1 s a 10 s con tope de 30 intentos (unos 5 min); al volver la red o la app
      // a primer plano (onBack) se reconecta de nuevo, asi que un corte largo tambien se recupera
      reconnectionAttempts: 30,
      reconnectionDelay:    1000,
      reconnectionDelayMax: 10000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      if (!tokenActual()) { socket.disconnect(); return; } // LOTE UX3 (F1): sesion cerrada entretanto
      const tid = getTenantId();
      if (tid) {
        socket.emit('joinTenantRoom', { tenantId: tid, room: 'mesero' });
      }
      // LOTE UX3 (#2): al (re)conectar se piden los llamados pendientes: los hechos sin conexion no llegan por socket
      loadPendingRef.current();
    });

    // LOTE UX3 (#2): al volver la red o la app a primer plano, reconecta al tiro y pide los pendientes
    const onBack = () => {
      if (document.visibilityState === 'hidden' || ac.signal.aborted || !tokenActual()) return;
      // LOTE UX3 (F1): una sola peticion por conexion: si el socket estaba caido, el connect pide los pendientes.
      // disconnect + connect reinicia la espera de reintento (connect solo, en plena espera, esperaba hasta 10 s)
      if (!socket.connected) { socket.disconnect(); socket.connect(); return; }
      loadPendingRef.current();
    };
    window.addEventListener('online', onBack);
    document.addEventListener('visibilitychange', onBack);
    // LOTE UX3 (F1): al cerrar sesion (authStore.logout emite bw:logout) se corta el socket y lo que este en vuelo
    const onLogout = () => { ac.abort(); socket.disconnect(); };
    window.addEventListener('bw:logout', onLogout);

    // ── Escuchar evento table_request del backend ──
    // LOTE 323 (B4-14): otro equipo atendio el llamado -> se quita aqui tambien
    socket.on('table_request.ack', (data: { requestId?: string }) => {
      if (data?.requestId) setPendingRequests(prev => prev.filter(r => r.requestId !== data.requestId));
    });

    // LOTE-ALERTA-IMPRESORA: una impresora cayo o volvio; el banner del panel vuelve a consultar (sin abrir otro socket)
    socket.on('printer.status', () => { window.dispatchEvent(new Event('bw:printer-status')); });

    socket.on('table_request', (data: Omit<TableRequest, 'id'>) => {
      const request: TableRequest = {
        ...data,
        id: data.requestId ? String(data.requestId) : `tr_${Date.now()}_${++idCounter}`,
      };
      setPendingRequests(prev => {
        // LOTE UX3 (#2): mismo llamado ya traido por la recarga -> no se duplica
        if (request.requestId && prev.some(r => r.requestId === request.requestId)) return prev;
        // Evitar duplicados de la misma mesa y tipo en los últimos 10s.
        // LOTE UX3 MESAS: con id de mesa se compara el id (Salon 11 y Terraza 11 son dos avisos); sin id, el numero
        const isDuplicate = prev.some(r =>
          mismaMesa(r, request) &&
          r.type === request.type &&
          (Date.now() - new Date(r.createdAt).getTime()) < 10_000
        );
        if (isDuplicate) return prev;
        return [...prev, request];
      });
      // Reproducir sonido inmediatamente (mismo que pedidos QR)
      const vol = parseFloat(localStorage.getItem('qr_alert_volume') ?? '0.8');
      playOrderAlert(vol);
    });

    return () => {
      window.removeEventListener('online', onBack);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('bw:logout', onLogout);
      ac.abort();
      if (abortRef.current === ac) abortRef.current = null;
      const tid = getTenantId();
      if (tid) {
        socket.emit('leaveTenantRoom', { tenantId: tid, room: 'mesero' });
      }
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // LOTE 323 (B4-14): al abrir, los llamados sin atender de las ultimas 2 h (un equipo que se conecta tarde los ve)
  // LOTE UX3 (#2): la misma carga corre en cada (re)conexion, al volver la red y al volver a primer plano
  const enVueloRef = useRef(false); // LOTE UX3 (F1): si ya hay una carga de pendientes en vuelo, no sale otra
  const loadPending = useCallback(() => {
    const signal = abortRef.current?.signal; // LOTE UX3 (F1): sin conexion viva del hook no se pide nada
    if (!signal || signal.aborted || enVueloRef.current) return;
    enVueloRef.current = true;
    trFetch('GET', '/table-requests', signal).then((rows: any[] | null) => {
      if (signal.aborted || !Array.isArray(rows) || !rows.length) return;
      setPendingRequests(prev => {
        // LOTE UX3 (#2): un llamado que llego por socket sin requestId se reemplaza por el del servidor (sin duplicar)
        const pending = rows.filter(r => r?.requestId);
        prev = prev.filter(p => p.requestId || !pending.some(r =>
          mismaMesa({ tableId: r.tableId ?? null, tableNumber: r.tableNumber ?? null }, p) && (r.type === 'call_waiter' ? 'call_waiter' : 'request_bill') === p.type));
        const have = new Set(prev.map(r => r.requestId).filter(Boolean));
        const add = rows.filter(r => r?.requestId && !have.has(r.requestId)).map(r => ({
          requestId: String(r.requestId), id: String(r.requestId), type: r.type === 'call_waiter' ? 'call_waiter' as const : 'request_bill' as const,
          tableNumber: r.tableNumber ?? null, tableId: r.tableId ?? null, message: String(r.message ?? ''), tenantId: getTenantId() ?? '', createdAt: String(r.createdAt),
        }));
        return add.length ? [...prev, ...add] : prev;
      });
    }).catch(() => {}).finally(() => { enVueloRef.current = false; });
  }, []);
  const loadPendingRef = useRef(loadPending);
  loadPendingRef.current = loadPending;

  // ── Helper para descartar ──────────────────────────────────────
  // LOTE 323 (B4-14): descartar = atendido: se confirma en el servidor y se quita de todos los equipos
  const dismissRequest = useCallback((id: string) => {
    setPendingRequests(prev => {
      const r = prev.find(x => x.id === id);
      if (r?.requestId) trFetch('POST', `/table-requests/${encodeURIComponent(r.requestId)}/ack`).catch(() => {});
      return prev.filter(x => x.id !== id);
    });
  }, []);

  return { pendingRequests, dismissRequest };
}