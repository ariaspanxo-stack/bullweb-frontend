// E2E-1: lista blanca. La suite aborta si el entorno, la URL o el slug no estan aqui. Nada de esto se configura por variable de entorno.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const FRONTEND_DIR = resolve(here, '..', '..');

export const SANDBOX_SLUG = 'tu-mejor-sabor-216e63';
export const SANDBOX_TENANT_ID = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
export const MARK = 'E2E-PW-';

export type E2EEnv = 'local' | 'sandbox';

// LOTE-UX1-CARTA: montaje local propio en otros puertos. El desplazamiento solo puede ser uno de esta lista (siempre 127.0.0.1).
const OFFSETS_PERMITIDOS = [0, 60];
export const E2E_OFFSET = Number(process.env.E2E_OFFSET || 0);
if (!OFFSETS_PERMITIDOS.includes(E2E_OFFSET)) throw new Error(`E2E ABORTADO: E2E_OFFSET ${process.env.E2E_OFFSET} no esta en la lista blanca`);
/** Puerto local del montaje: 5433 pg, 4299 backend, 5175 preview, 4397 google, 4398 modelo, 4399 MP, mas el desplazamiento. */
// INTEGRACION-1218: puerto(base) respeta tambien los puertos por variable de UX2-COBRO (E2E_PG_PORT, E2E_BACKEND_PORT, E2E_FRONT_PORT,
// E2E_GSIM_PORT, E2E_COP_PORT, E2E_MP_PORT); sin esas variables vale base + E2E_OFFSET.
const PUERTO_VAR: Record<number, string> = { 5433: 'E2E_PG_PORT', 4299: 'E2E_BACKEND_PORT', 5175: 'E2E_FRONT_PORT', 4397: 'E2E_GSIM_PORT', 4398: 'E2E_COP_PORT', 4399: 'E2E_MP_PORT' };
export const puerto = (base: number) => (PUERTO_VAR[base] && process.env[PUERTO_VAR[base]] ? Number(process.env[PUERTO_VAR[base]]) : base + E2E_OFFSET);

const ALLOWED: Record<E2EEnv, { baseURL: string; hosts: string[]; flows: string[] }> = {
  local: process.env.E2E_FRONT_PORT === '5194' // LOTE UX2-COBRO: cluster propio de UX2C (lista fija, sin URL libre)
    ? { baseURL: 'http://127.0.0.1:5194', hosts: ['127.0.0.1:5194', 'localhost:5194', '127.0.0.1:4409'], flows: ['F1', 'F2', 'F5', 'F8', 'F9', 'F22', 'F23', 'F24', 'F26', 'F27', 'F28'] }
    : { baseURL: `http://127.0.0.1:${puerto(5175)}`, hosts: [`127.0.0.1:${puerto(5175)}`, `localhost:${puerto(5175)}`, `127.0.0.1:${puerto(4399)}`], flows: ['F1', 'F2', 'F5', 'F8', 'F9', 'F10', 'F11', 'F12', 'F13', 'F15', 'F17', 'F18', 'F22', 'F23', 'F24', 'F25', 'F26', 'F27', 'F28', 'F29', 'F30', 'F31', 'F32', 'F33', 'F34', 'F35', 'V1', 'V2'] }, // CARTA-NOTA: F35 nota por producto (solo local). // LOTE-SA-TRANSFERENCIA: F32 (solo local). // LOTE-REGISTRO-FULL: F31 (solo local). // LOTE-ORIGEN: F28 (solo local). LOTE-VUELVE: F27 Te extrañamos (solo local). LOTE-POST-CADENA: F26 arqueo a ciegas e impresion vencida (solo local). // LOTE UX2-QR: F24 aviso QR sin pedidos perdidos (solo local). LOTE-UX1-CARTA: F23 carta, renombrado F25 en INTEGRACION-1218 (F24 es el aviso QR de UX2-QR). LOTE UX2-POS: F23 POS menos toques (solo local). LOTE UX2-COBRO: F22 corte de red en el cobro (solo local). HOTFIX-UX1-2: F22 total de delivery con envio (MP simulado, solo local); INTEGRACION-1218: --flujo F22 corre los dos specs F22. // LOTE 346-B: F21 bundle viejo (precondicion del F15). LOTE 345-B: F17 y F18 (precondicion del F15). // LOTE 345: F15 y F16 elegir plan (precondicion SQL, solo local). TAREA 335: F13 KDS TV (precondicion SQL y archivado del montaje, solo local); LOTE 321: F10 solo local (modelo simulado); LOTE 324: F11 pantalla de pedidos; LOTE 325: F12 modulos por local (precondicion SQL, solo local); LOTE 329: 127.0.0.1:4399 = MP simulado del montaje (OAuth y checkout del F5-MP), como en e2e-mp-a
  sandbox: { baseURL: 'https://app.bullwebchile.com', hosts: ['app.bullwebchile.com', 'www.flow.cl'], flows: ['F1', 'F5', 'F8', 'F9', 'F11', 'F14'] }, // LOTE-PLAN-UNICO: F16, F19, F20 y F21 (elegir plan) retirados. // LOTE 346: F20 fin de trial con selector hasta Flow sin pagar. LOTE 345-B: F19 llega a la pantalla de pago de Flow (www.flow.cl) sin pagar. // LOTE 324: F11 deja la pantalla apagada; DEPLOY 335: F14 Places en POS Delivery (solo lectura, solo con clave real)
};

export function currentEnv(): E2EEnv {
  const e = process.env.E2E_ENV;
  if (e !== 'local' && e !== 'sandbox') throw new Error(`E2E ABORTADO: E2E_ENV debe ser local o sandbox (llego ${e ?? 'vacio'})`);
  return e;
}

export const baseURL = () => ALLOWED[currentEnv()].baseURL;
export const hostAllowed = (host: string) => ALLOWED[currentEnv()].hosts.includes(host);

export function assertUrl(url: string) {
  const u = new URL(url);
  if (!hostAllowed(u.host)) throw new Error(`E2E ABORTADO: host fuera de la lista blanca: ${u.host}`);
  const m = u.pathname.match(/^\/(?:carta|mesa|kiosk)\/([^/]+)/);
  if (m && m[1] !== SANDBOX_SLUG) throw new Error(`E2E ABORTADO: slug fuera de la lista blanca: ${m[1]}`);
  const t = u.searchParams.get('tenant') ?? u.searchParams.get('slug');
  if (t && t !== SANDBOX_SLUG) throw new Error(`E2E ABORTADO: slug fuera de la lista blanca: ${t}`);
}

export function assertFlow(flow: string) {
  if (!ALLOWED[currentEnv()].flows.includes(flow)) throw new Error(`E2E ABORTADO: ${flow} no corre en ${currentEnv()}`);
}

export function assertToken(token: string) {
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  if (payload.tenantId !== SANDBOX_TENANT_ID) throw new Error('E2E ABORTADO: la sesion no es del tenant sandbox');
}

export function loadEnvFile(): Record<string, string> {
  const p = resolve(FRONTEND_DIR, '.env.e2e');
  if (!existsSync(p)) throw new Error('E2E ABORTADO: falta frontend/.env.e2e (ver .env.e2e.example)');
  const out: Record<string, string> = {};
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

export interface Creds { email: string; password: string }
export function creds() {
  const v = loadEnvFile();
  const pre = `E2E_${currentEnv().toUpperCase()}_`;
  const need = (k: string) => {
    const x = v[pre + k];
    if (!x) throw new Error(`E2E ABORTADO: falta ${pre + k} en .env.e2e`);
    return x;
  };
  return {
    admin: { email: need('ADMIN_EMAIL'), password: need('ADMIN_PASSWORD') } as Creds,
    cajero: { email: need('CAJERO_EMAIL'), password: need('CAJERO_PASSWORD') } as Creds,
    mesero: { name: need('MESERO_NAME'), pin: need('MESERO_PIN') },
    ajeno: { tenantId: need('AJENO_TENANT_ID'), orderId: need('AJENO_ORDER_ID'), productId: need('AJENO_PRODUCT_ID'), customerId: need('AJENO_CUSTOMER_ID') },
  };
}
