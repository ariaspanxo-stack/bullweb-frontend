// ─────────────────────────────────────────────────────────────────────────────
// LOTE UX2-QR: cuenta de pedidos QR por aceptar, compartida por el aviso de la portada (Layout) y el badge del menu
// (Sidebar). GET /qr-orders/online/count se pide UNA vez por carga del panel (y por local); despues la mantiene el
// aviso QR (useQROrderAlerts), que relee los pendientes al conectar el socket y sigue los eventos del socket.
// ─────────────────────────────────────────────────────────────────────────────
import api from '@/services/api';

type Listener = (n: number) => void;

let tenantKey: string | null = null;  // local de la cuenta en memoria (otro login en la misma carga vuelve a pedirla)
let pedida: Promise<number> | null = null;
let base = 0;          // valor del endpoint
let delAviso = 0;      // pedidos QR que tiene el aviso
let sincronizada = false; // true: el aviso ya leyo la lista de pendientes y su largo es la cuenta
let actual = 0;
const oyentes = new Set<Listener>();

const tenantActual = (): string | null => {
  try {
    const u = JSON.parse(localStorage.getItem('bullweb_user') ?? 'null');
    return u?.tenantId || u?.tenant_id || u?.tenant?.id || null;
  } catch { return null; }
};

function publicar() {
  const n = Math.max(0, sincronizada ? delAviso : base + delAviso);
  if (n === actual) return;
  actual = n;
  oyentes.forEach(f => f(n));
}

function revisarLocal() {
  const t = tenantActual();
  if (t === tenantKey) return;
  tenantKey = t; pedida = null; base = 0; delAviso = 0; sincronizada = false; actual = 0;
  oyentes.forEach(f => f(0));
}

/** Pide la cuenta al backend solo la primera vez en esta carga (y local); las demas llamadas reciben la misma promesa. */
export function cargarCuentaQrUnaVez(): Promise<number> {
  revisarLocal();
  if (!pedida) {
    pedida = api.get('/qr-orders/online/count')
      .then(r => { base = Number(r.data?.count ?? 0) || 0; publicar(); return base; })
      .catch(() => 0);
  }
  return pedida;
}

/** El aviso QR informa cuantos pedidos QR tiene y si ya leyo la lista completa de pendientes. */
export function cuentaDesdeAviso(pedidosQr: number, listaLeida: boolean) {
  revisarLocal();
  delAviso = pedidosQr;
  if (listaLeida) sincronizada = true;
  publicar();
}

export function cuentaQrActual(): number { return actual; }

export function suscribirCuentaQr(f: Listener): () => void {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
}
