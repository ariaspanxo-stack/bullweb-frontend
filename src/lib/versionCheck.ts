// LOTE 346-B: pestañas con un bundle viejo (La Cueva pago el 07-12 con un bundle anterior al 345 y nunca vio el selector).
// El build publica /version.json con el mismo hash corto que __APP_VERSION__. Si la version servida difiere de la cargada:
//   - al abrir la app (nada en curso): recarga al tiro;
//   - con la app en uso (al volver a la pestaña o cada 5 min): recarga en el siguiente cambio de pantalla, nunca a mitad de una venta.
// Una sola recarga por version servida (sessionStorage): si tras recargar sigue distinta, no se insiste (sin bucle).
// Antes de recargar se pide al service worker que se actualice, para que el index nuevo no salga del precache viejo.
// El service worker nuevo (sw.ts) avisa al activarse; esta pagina responde para que no la recargue el (solo recarga las que no responden,
// es decir, las que traen un bundle anterior a este codigo).

const CLAVE = 'bullweb:version-recargada';
const CADA_MS = 5 * 60 * 1000;
let pendiente: string | null = null; // version servida que espera el siguiente cambio de pantalla
let enCurso = false;

async function versionServida(): Promise<string | null> {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j?.version === 'string' && j.version ? j.version : null;
  } catch {
    return null;
  }
}

async function actualizarServiceWorker(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return;
    await reg.update();
    const sw = reg.installing || reg.waiting;
    if (!sw) return;
    await new Promise<void>((ok) => {
      const fin = setTimeout(ok, 5000);
      navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(fin); ok(); }, { once: true });
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    });
  } catch { /* sin service worker: recarga igual */ }
}

// true si ya se recargo una vez por esta version servida (o no hay sessionStorage para recordarlo): no se recarga de nuevo.
function yaIntentada(objetivo: string): boolean {
  try { return sessionStorage.getItem(CLAVE) === objetivo; } catch { return true; }
}

async function recargar(objetivo: string, destino?: string): Promise<void> {
  if (yaIntentada(objetivo)) { pendiente = null; return; } // sin bucle
  try { sessionStorage.setItem(CLAVE, objetivo); } catch { return; }
  console.log(`[version] cargada ${__APP_VERSION__}, servida ${objetivo}: recarga`);
  await actualizarServiceWorker();
  if (destino) window.location.assign(destino); else window.location.reload();
}

async function comprobar(alAbrir: boolean): Promise<void> {
  if (enCurso) return;
  enCurso = true;
  try {
    const v = await versionServida();
    if (!v || v === __APP_VERSION__) { pendiente = null; return; }
    if (yaIntentada(v)) { pendiente = null; return; }
    if (alAbrir) await recargar(v);
    else pendiente = v;
  } finally {
    enCurso = false;
  }
}

export function iniciarControlDeVersion(): void {
  if (!import.meta.env.PROD || typeof window === 'undefined') return;

  // Cambio de pantalla con version pendiente: navegacion completa a la pantalla pedida (carga el bundle nuevo).
  const push = history.pushState.bind(history);
  history.pushState = (data: unknown, unused: string, url?: string | URL | null) => {
    if (pendiente && url && !yaIntentada(pendiente)) {
      const destino = new URL(String(url), window.location.href).toString();
      const objetivo = pendiente;
      pendiente = null;
      recargar(objetivo, destino);
      return;
    }
    push(data, unused, url);
  };

  // Aviso del service worker nuevo al activarse: se responde (esta pagina se maneja sola) y se compara la version.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
      if (e.data?.type !== 'BULLWEB_SW_ACTIVO') return;
      e.ports?.[0]?.postMessage({ ok: true, version: __APP_VERSION__ });
      comprobar(false);
    });
    navigator.serviceWorker.startMessages();
  }

  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') comprobar(false); });
  setInterval(() => comprobar(false), CADA_MS);
  setTimeout(() => comprobar(true), 1500);
}
