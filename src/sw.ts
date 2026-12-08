import { cleanupOutdatedCaches, precacheAndRoute, createHandlerBoundToURL } from 'workbox-precaching';
import { clientsClaim, skipWaiting } from 'workbox-core';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { BackgroundSyncPlugin } from 'workbox-background-sync';

declare let self: ServiceWorkerGlobalScope;

// Activar inmediatamente sin esperar que cierren pestañas
skipWaiting();
clientsClaim();

// Limpiar cachés viejas de Workbox (precache entries obsoletas)
cleanupOutdatedCaches();

// Precachear todos los assets generados por Vite
precacheAndRoute(self.__WB_MANIFEST);

// HTML offline fallback — no depende de assets externos
const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1.0"/>
<title>Sin conexión — BullWeb</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;
       background:#fff;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px}
  svg{width:80px;height:80px;color:#d1d5db;margin-bottom:24px}
  h1{font-size:24px;font-weight:700;color:#111827;margin-bottom:8px}
  p{font-size:16px;color:#6b7280;margin-bottom:32px}
  button{padding:12px 32px;background:#f97316;color:#fff;font-size:16px;font-weight:700;
         border:none;border-radius:12px;cursor:pointer;box-shadow:0 4px 14px rgba(249,115,22,.3)}
  button:hover{background:#ea580c}
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
  <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15a9 9 0 0 1 15.67-6.69M2.25 9a9 9 0 0 1 15.67-2.69M3.75 3.75l16.5 16.5M7.5 17.25a9 9 0 0 1-2.49-4.5M12 12.75a9 9 0 0 1-1.88-2.25"/>
</svg>
<h1>Sin conexión a internet</h1>
<p>Verifica tu conexión e intenta de nuevo</p>
<button onclick="location.reload()">Reintentar</button>
</body></html>`;

// Rutas de navegación SPA con offline fallback
registerRoute(
  new NavigationRoute(
    async ({ event }) => {
      try {
        const handler = createHandlerBoundToURL('index.html');
        return await handler({ event } as any);
      } catch {
        return new Response(OFFLINE_HTML, {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
          status: 503,
        });
      }
    }
  )
);

// API: Notificaciones — StaleWhileRevalidate (polling frecuente)
registerRoute(
  /^https:\/\/app\.bullwebchile\.com\/api\/notifications\/recent/i,
  new StaleWhileRevalidate({
    cacheName: 'notifications-cache',
    plugins: [new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 5 })],
  }),
  'GET'
);

// API: QR orders count — StaleWhileRevalidate (polling frecuente)
registerRoute(
  /^https:\/\/app\.bullwebchile\.com\/api\/qr-orders\/online\/count/i,
  new StaleWhileRevalidate({
    cacheName: 'qr-count-cache',
    plugins: [new ExpirationPlugin({ maxEntries: 5, maxAgeSeconds: 60 * 2 })],
  }),
  'GET'
);

// API: Órdenes y Reportes — SIEMPRE red, NUNCA caché (datos sensibles a rango de fechas)
registerRoute(
  ({ url }) =>
    url.pathname.startsWith('/api/pos/orders') ||
    url.pathname.startsWith('/api/reports') ||
    url.pathname.startsWith('/api/suppliers'), // LOTE 321: la lista de proveedores siempre del servidor (NetworkFirst con 10 s servia la vieja)
  new NetworkOnly(),
  'GET'
);

// API: Pública (carta) — NetworkFirst agresivo, frescura máxima ~60s
// Registrada ANTES de la regla general: workbox matchea en orden de registro.
registerRoute(
  /^https:\/\/app\.bullwebchile\.com\/api\/public\/.*/i,
  new NetworkFirst({
    cacheName: 'public-api-cache',
    networkTimeoutSeconds: 5,
    plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 })],
  }),
  'GET'
);

// API: NetworkFirst con TTL corto (regla general — va DESPUÉS de las específicas)
registerRoute(
  /^https:\/\/app\.bullwebchile\.com\/api\/.*/i,
  new NetworkFirst({
    cacheName: 'api-cache-v2',
    networkTimeoutSeconds: 10,
    plugins: [new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 300 })],
  }),
  'GET'
);

// ── Background Sync: encolar POST de pedidos del POS cuando no hay red ──
// (Fase 2 — Modo Offline)
// LOTE 323 (B4-17): solo se encola CREAR pedido (POST exacto a /api/pos/orders, siempre con idempotencyKey: el backend
// no duplica) y por 60 min. Antes entraba todo POST bajo /api/pos/orders (pago, descuento, cupon, cerrar, dividir) y se
// reenviaba hasta 24 h despues: un cobro o descuento podia aplicarse horas mas tarde.
const bgSyncPlugin = new BackgroundSyncPlugin('posOrdersQueue', {
  maxRetentionTime: 60, // minutos
});

registerRoute(
  ({ url, request }) =>
    url.pathname.replace(/\/+$/, '') === '/api/pos/orders' && request.method === 'POST',
  new NetworkOnly({ plugins: [bgSyncPlugin] }),
  'POST'
);

// Notificar al frontend cuando un pedido encolado se sincronice
self.addEventListener('message', (event: any) => {
  if (event.data?.type === 'ORDER_SYNCED') {
    (self as any).clients.matchAll().then((clients: any[]) =>
      clients.forEach((c) => c.postMessage({ type: 'ORDER_SYNCED' }))
    );
  }
});

// Al activar: borrar cachés viejas. skipWaiting + clientsClaim ya garantizan
// que el nuevo SW toma control inmediatamente sin necesidad de forzar reload.
self.addEventListener('activate', (event: ExtendableEvent) => {
  const KEEP_CACHES = ['api-cache-v2', 'public-api-cache', 'notifications-cache', 'qr-count-cache'];
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames
          .filter((name) => !KEEP_CACHES.includes(name) && !name.startsWith('workbox-precache-v2'))
          .map((name) => caches.delete(name))
      )
    )
  );
});

// LOTE 346-B: pestañas con un bundle viejo. Al activarse una version nueva del service worker se toma control de todas
// las pestañas y se les avisa. El codigo desde el 346-B responde (y se recarga solo en el siguiente cambio de pantalla, ver
// src/lib/versionCheck.ts); una pestaña que no responde en 1,5 s trae un bundle anterior y se recarga UNA vez aqui
// (cada version del service worker se activa una sola vez: no hay bucle).
const preguntar = (c: any): Promise<boolean> => new Promise((ok) => {
  const canal = new MessageChannel();
  const fin = setTimeout(() => ok(false), 1500);
  canal.port1.onmessage = () => { clearTimeout(fin); ok(true); };
  try { c.postMessage({ type: 'BULLWEB_SW_ACTIVO' }, [canal.port2]); } catch { clearTimeout(fin); ok(false); }
});
(self as any).addEventListener('activate', (event: any) => {
  event.waitUntil((async () => {
    try {
      await (self as any).clients.claim();
      const pestanas: any[] = await (self as any).clients.matchAll({ type: 'window', includeUncontrolled: true });
      await Promise.all(pestanas.map(async (c: any) => {
        if (await preguntar(c)) return;
        // sin await: la navegacion pasa por este service worker y debe esperar a que termine de activarse
        c.navigate(c.url).catch(() => { /* pestaña cerrada o de otro origen */ });
      }));
    } catch { /* nunca bloquear la activacion */ }
  })());
});
