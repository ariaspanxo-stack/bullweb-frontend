// LOTE-UX3-MESERO: bateria en pantalla del lote contra el montaje local (bullweb_test, tenant sandbox, frontend lote-ux3-mesero).
// D: "Agregar al pedido" con modificadores, 5 corridas. #1 menu a 390 y 360 px. #3 Imprimir boleta tras cobrar (y cerrar sin cobrar
// sin comprobante). #2 llamado y pedido hechos sin conexion aparecen en 5 s o menos tras reconectar, sin duplicarse. #10 KDS 1920x1080:
// modificadores y notas en 20 px o mas y tarjeta de 8 items sin cortarse. Datos con marca E2E-PW-UX3M: los pedidos que crea el mesero llevan
// customerName E2E-PW-UX3M-MESA desde su creacion. Las mesas se eligen por id (hay numeros repetidos entre secciones) y el spec solo
// cobra o cierra pedidos con la marca E2E-PW-. Corre con: --grep UX3M (fuera de FLUJOS_LOCAL). Nunca imprime claves: las lee de frontend/.env.e2e con creds().
import { test, expect, chromium, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { guardContext, api, loginPanel, goto, pausaApi } from '../lib/base';
import { creds, puerto, SANDBOX_SLUG } from '../lib/guard'; // INTEGRACION-1218: puerto() del montaje propio

const OUT = process.env.UX3M_OUT ?? 'C:/Users/Francisco/wt_ux3m/_auditoria/evidencia/_ux3m/pantalla';
mkdirSync(OUT, { recursive: true });
const MARK = 'E2E-PW-UX3M';
const R: any = { inicio: new Date().toISOString(), checks: [] as any[], diagnostico: [] as any[], medidas: {}, latencias: {}, consola: {}, websockets: {}, ids: { pedidos: [] as string[], mesas: [] as any[] }, errores: [] as string[], notas: [] as string[] };
const guardar = () => writeFileSync(join(OUT, 'ux3m_resultados.json'), JSON.stringify(R, null, 2));
const chk = (nombre: string, ok: boolean, detalle: any = '') => { R.checks.push({ nombre, ok, detalle }); guardar(); };

async function shot(p: Page, name: string) {
  let buf: Buffer = Buffer.alloc(0);
  for (const quality of [70, 55, 40, 28, 18]) {
    buf = await p.screenshot({ type: 'jpeg', quality, animations: 'disabled', timeout: 15000 });
    if (buf.length <= 200 * 1024) break;
  }
  writeFileSync(join(OUT, `${name}.jpg`), buf);
}
async function paso(nombre: string, fn: () => Promise<void>) {
  const t = Date.now();
  try { await fn(); } catch (e: any) { R.errores.push(`${nombre}: ${String(e?.message ?? e).replace(/\u001b\[[0-9;]*m/g, '').slice(0, 700)}`); chk(`${nombre} sin excepcion`, false, String(e?.message ?? e).slice(0, 200)); }
  R.medidas[`ms_${nombre}`] = Date.now() - t;
  guardar();
}
// Precondicion: si falla, la prueba se corta aqui con un mensaje claro (sin fallas en cascada).
async function obligatorio(nombre: string, fn: () => Promise<void>) {
  try { await fn(); } catch (e: any) {
    const msg = `ABORTA en "${nombre}": ${String(e?.message ?? e).replace(/\u001b\[[0-9;]*m/g, '').slice(0, 300)}`;
    R.errores.push(msg); chk(`${nombre} (precondicion)`, false, msg); guardar();
    throw new Error(msg);
  }
}
const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wGet = (m: Page, path: string) => m.evaluate(async (p) => {
  const r = await fetch(`/api${p}`, { headers: { Authorization: `Bearer ${localStorage.getItem('waiterToken')}`, 'x-tenant-slug': localStorage.getItem('waiterTenant') ?? '' } });
  return r.json();
}, path);
async function turnoAbierto(panel: Page, token: string) {
  const r: any = await api(panel, 'GET', '/cash-registers/active', token);
  const d = r?.data?.data ?? r?.data; return d?.isOpen === true;
}
// Turno de caja OBLIGATORIO para cobrar (HOTFIX 299: sin turno el backend responde 409 CASH_SESSION_REQUIRED).
async function abrirTurno(panel: Page, token: string) {
  if (await turnoAbierto(panel, token)) return 'ya abierto';
  await goto(panel, '/restaurant');
  await panel.getByRole('button', { name: 'Mostrador' }).click({ timeout: 15000 });
  const abrir = panel.getByRole('button', { name: 'Abrir', exact: true });
  await expect(abrir.or(panel.getByText('Turno abierto', { exact: true })).first()).toBeVisible();
  if (await abrir.isVisible()) { await abrir.click(); await panel.getByPlaceholder('0', { exact: true }).fill('10000'); await panel.getByRole('button', { name: 'Abrir turno' }).click(); }
  await expect.poll(() => turnoAbierto(panel, token), { timeout: 20000, message: 'el turno de caja no quedo abierto' }).toBe(true);
  return 'abierto por el spec';
}
async function loginMesero(m: Page, c: any) {
  await goto(m, `/mesero/login?tenant=${SANDBOX_SLUG}`);
  await m.getByRole('button', { name: c.mesero.name }).click();
  await expect(m.getByText('Ingresa tu PIN')).toBeVisible();
  for (const d of c.mesero.pin) await m.getByRole('button', { name: d, exact: true }).click();
  await m.waitForURL((u) => u.pathname === '/mesero', { timeout: 20000 });
  await expect(m.getByText('Libres').first()).toBeVisible({ timeout: 20000 });
}
// Mesa libre por id: numero unico en el tenant, sin pedido activo.
async function mesaLibrePorId(m: Page) {
  const j = await wGet(m, '/waiter/tables');
  const ts: any[] = j?.data?.tables ?? []; const ss: any[] = j?.data?.sections ?? [];
  const porNum = new Map<string, number>(); for (const t of ts) porNum.set(String(t.number), (porNum.get(String(t.number)) ?? 0) + 1);
  for (const t of ts) {
    const num = String(t.number); const sec = String(ss.find((x) => x.id === t.sectionId)?.name ?? '');
    if (t.status !== 'AVAILABLE' || t.currentOrderId || t.active === false || porNum.get(num) !== 1 || !sec) continue;
    if ((await wGet(m, `/waiter/orders/table/${t.id}/active`))?.data) continue;
    return { id: String(t.id), sec, num };
  }
  return null;
}
// Cobra solo el pedido activo de la mesa si lleva la marca E2E-PW-.
const cobrarPropio = (m: Page, tableId: string) => m.evaluate(async (id) => {
  const h = { Authorization: `Bearer ${localStorage.getItem('waiterToken')}`, 'x-tenant-slug': localStorage.getItem('waiterTenant') ?? '', 'Content-Type': 'application/json' };
  const a = await (await fetch(`/api/waiter/orders/table/${id}/active`, { headers: h })).json();
  const o = a?.data; if (!o?.id) return 'sin pedido';
  if (!String(o.customerName ?? '').startsWith('E2E-PW-')) return `${o.orderNumber ?? o.id} ajeno: no se cobra`;
  const pm = await (await fetch('/api/waiter/payment-methods', { headers: h })).json();
  const r = await fetch(`/api/waiter/orders/${o.id}/charge`, { method: 'POST', headers: h, body: JSON.stringify({ paymentMethodId: pm?.data?.[0]?.id, discountPct: 0 }) });
  return `${o.id} ${r.status}`;
}, tableId);

function vigilar(p: Page, clave: string) {
  R.consola[clave] = []; R.websockets[clave] = 0;
  p.on('console', (m) => { if (m.type() === 'error') R.consola[clave].push(`error: ${m.text().slice(0, 200)}`); });
  p.on('pageerror', (e) => R.consola[clave].push(`pageerror: ${String(e.message).slice(0, 200)}`));
  p.on('websocket', () => { R.websockets[clave] += 1; });
}

// Corre en la pagina: desborde horizontal de la vista de mesa, precios, objetivos tactiles del menu.
function medirVista() {
  const v = document.querySelector('div.fixed.inset-0.z-50') as HTMLElement | null;
  if (!v) return { error: 'sin vista de mesa' };
  const vw = innerWidth;
  const vis = (e: Element) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight; };
  const enScrollX = (e: Element) => !!e.parentElement?.closest('.overflow-x-auto');
  const fuera = Array.from(v.querySelectorAll('*')).filter((e) => vis(e) && !enScrollX(e) && e.getBoundingClientRect().right > vw + 1)
    .slice(0, 8).map((e) => `${e.tagName.toLowerCase()}.${String((e as HTMLElement).className || '').slice(0, 40)} right=${Math.round(e.getBoundingClientRect().right)}`);
  const filas = Array.from(v.querySelectorAll('button.rounded-2xl.text-left')).filter(vis);
  const precios = filas.map((f) => { const p = Array.from(f.querySelectorAll('span')).find((s) => /^\$/.test((s.textContent || '').trim())); if (!p) return null; const r = p.getBoundingClientRect(); return { right: Math.round(r.right), peso: Number(getComputedStyle(p).fontWeight) }; }).filter(Boolean) as { right: number; peso: number }[];
  const chips = Array.from(v.querySelectorAll('div.overflow-x-auto > button')).filter(vis).map((b) => Math.round(b.getBoundingClientRect().height));
  const tgt = Array.from(v.querySelectorAll('button,input:not([type=hidden]),textarea,[role=button]')).filter(vis);
  const label = (e: Element) => ((e.getAttribute('aria-label') || (e as HTMLElement).innerText || e.getAttribute('placeholder') || '') as string).trim().replace(/\s+/g, ' ').slice(0, 30) || (e.querySelector('svg')?.getAttribute('class') ?? e.tagName).replace('lucide ', '').slice(0, 30);
  const chicos = tgt.map((e) => { const r = e.getBoundingClientRect(); return { t: label(e), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.w < 44 || x.h < 44);
  const buscador = v.querySelector('input[placeholder="Buscar producto..."]') as HTMLElement | null;
  return {
    vw, docScrollW: document.documentElement.scrollWidth, vistaScrollW: v.scrollWidth, vistaClientW: v.clientWidth,
    buscador: buscador && vis(buscador) ? { right: Math.round(buscador.getBoundingClientRect().right), h: Math.round(buscador.getBoundingClientRect().height) } : null,
    filas: filas.length, filaMinH: filas.length ? Math.min(...filas.map((f) => Math.round(f.getBoundingClientRect().height))) : null,
    precios: precios.length, precioMaxRight: precios.length ? Math.max(...precios.map((p) => p.right)) : null, precioMinPeso: precios.length ? Math.min(...precios.map((p) => p.peso)) : null,
    chipMinH: chips.length ? Math.min(...chips) : null, chips: chips.length, fuera, chicos,
  };
}

test('UX3M mesero 390/360 + KDS 1080p + reconexion', async () => {
  const c = creds();
  const browser = await chromium.launch();
  const viol: string[] = [];
  const nuevo = async (opts: any) => { const ctx = await browser.newContext({ baseURL: `http://127.0.0.1:${puerto(5175)}`, locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block', ...opts }); await guardContext(ctx, viol); return ctx; };

  const ctxPanel = await nuevo({ viewport: { width: 1366, height: 900 } });
  const panel = await ctxPanel.newPage(); vigilar(panel, 'panel');
  let token = '';
  await obligatorio('Login panel (admin)', async () => { token = await loginPanel(panel, c.admin); });
  const ctxKds = await nuevo({ viewport: { width: 1920, height: 1080 } });
  const kds = await ctxKds.newPage(); vigilar(kds, 'kds');
  await loginPanel(kds, c.admin);
  const ctxM = await nuevo({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const m = await ctxM.newPage(); vigilar(m, 'mesero');
  const vistaM = m.locator('div.fixed.inset-0.z-50');
  const sinToast = async () => { await m.locator('[role="status"]').first().waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {}); };
  const kdsTicketMesa = (num: string) => kds.getByTestId('kds-ticket').filter({ has: kds.getByTestId('kds-canal').filter({ hasText: new RegExp(`^Mesa ${num}$`) }) });
  m.on('response', async (r) => {
    if (r.request().method() === 'POST' && /\/api\/waiter\/orders$/.test(new URL(r.url()).pathname)) {
      try { const j = await r.json(); const id = j?.data?.id ?? j?.id; if (id) R.ids.pedidos.push(id); } catch { /* sin json */ }
    }
  });
  await m.route('**/api/waiter/orders', async (route) => {
    const q = route.request();
    if (q.method() !== 'POST') return route.fallback();
    let b: any = {}; try { b = JSON.parse(q.postData() ?? '{}'); } catch { /* sin cuerpo */ }
    if (!b.customerName) b.customerName = `${MARK}-MESA`;
    return route.fallback({ postData: JSON.stringify(b) });
  });
  const prints: { status: number; kind: string; t: number }[] = [];
  let chargeAt = 0;
  m.on('response', (r) => {
    const p = new URL(r.url()).pathname;
    if (r.request().method() === 'POST' && /\/api\/waiter\/orders\/[^/]+\/print$/.test(p)) { let kind = '?'; try { kind = JSON.parse(r.request().postData() ?? '{}').kind; } catch { /* sin cuerpo */ } prints.push({ status: r.status(), kind, t: Date.now() }); }
    if (r.request().method() === 'POST' && /\/charge$/.test(p)) chargeAt = Date.now();
  });
  const emitidas: { path: string; t: number }[] = [];
  m.on('request', (q) => { const p = new URL(q.url()).pathname; if (/\/api\/waiter\/orders/.test(p) && q.method() !== 'OPTIONS') emitidas.push({ path: `${q.method()} ${p}${new URL(q.url()).search ? '?' : ''}`, t: Date.now() }); });
  let trGets = 0;
  m.on('request', (q) => { if (q.method() === 'GET' && /\/api\/waiter\/table-requests$/.test(new URL(q.url()).pathname)) trGets += 1; });

  await paso('KDS abrir', async () => {
    await goto(kds, '/kds');
    await expect(kds.getByTestId('kds-root')).toBeVisible();
    await expect(kds.getByTestId('kds-en-vivo')).toHaveText(/En vivo/, { timeout: 20000 });
  });

  await obligatorio('Login mesero PIN', async () => {
    await goto(m, `/mesero/login?tenant=${SANDBOX_SLUG}`);
    await m.getByRole('button', { name: c.mesero.name }).click();
    await expect(m.getByText('Ingresa tu PIN')).toBeVisible();
    for (const d of c.mesero.pin) await m.getByRole('button', { name: d, exact: true }).click();
    await m.waitForURL((u) => u.pathname === '/mesero', { timeout: 20000 });
    await expect(m.getByText('Libres').first()).toBeVisible({ timeout: 20000 });
    await m.waitForTimeout(1200);
  });

  // avisos de llamado pendientes de una corrida anterior (2 h): se atienden antes de empezar
  for (let i = 0; i < 8 && (await m.locator('div.fixed.inset-0.z-\\[100\\]').getByRole('button', { name: /Voy/ }).isVisible().catch(() => false)); i++) { await m.locator('div.fixed.inset-0.z-\\[100\\]').getByRole('button', { name: /Voy/ }).first().click(); await m.waitForTimeout(500); }
  const chips = m.locator('main div.overflow-x-auto button');
  const waiterGet = (path: string) => m.evaluate(async (p) => {
    const r = await fetch(`/api${p}`, { headers: { Authorization: `Bearer ${localStorage.getItem('waiterToken')}`, 'x-tenant-slug': localStorage.getItem('waiterTenant') ?? '' } });
    return r.json();
  }, path);
  const mesasLibres: { id: string; sec: string; num: string }[] = [];
  await obligatorio('Leer mesas libres (por id)', async () => {
    const j = await waiterGet('/waiter/tables');
    const ts: any[] = j?.data?.tables ?? []; const ss: any[] = j?.data?.sections ?? [];
    const secName = (id: string) => String(ss.find((x) => x.id === id)?.name ?? '');
    const porNum = new Map<string, number>(); for (const t of ts) porNum.set(String(t.number), (porNum.get(String(t.number)) ?? 0) + 1);
    R.medidas.numeros_repetidos = [...porNum].filter(([, n]) => n > 1).map(([k, n]) => ({ num: k, n, secciones: ts.filter((t) => String(t.number) === k).map((t) => secName(t.sectionId)) }));
    const descartadas: string[] = [];
    for (const t of ts) {
      if (mesasLibres.length >= 12) break;
      const num = String(t.number); const sec = secName(t.sectionId);
      if (t.status !== 'AVAILABLE' || t.currentOrderId || t.active === false || porNum.get(num) !== 1 || num === 'Z740' || !sec) continue;
      const act = await waiterGet(`/waiter/orders/table/${t.id}/active`);
      if (act?.data) { descartadas.push(`${num} (pedido ${act.data.orderNumber ?? act.data.id})`); continue; }
      mesasLibres.push({ id: t.id, sec, num });
    }
    R.medidas.mesas_descartadas_por_pedido_ajeno = descartadas;
    expect(mesasLibres.length).toBeGreaterThanOrEqual(4);
  });
  const tA = mesasLibres[0]; const tC = mesasLibres[mesasLibres.length - 3]; const tO = mesasLibres[mesasLibres.length - 2]; const tL = mesasLibres[mesasLibres.length - 1];
  R.ids.mesas = mesasLibres;
  const card = (num: string) => m.locator('button').filter({ has: m.locator('span.text-3xl', { hasText: new RegExp(`^${num}$`) }) }).first();
  const irSeccion = async (t: { sec: string; num: string }) => {
    if (!(await card(t.num).isVisible().catch(() => false))) await chips.filter({ hasText: new RegExp(`^${esc(t.sec)}$`) }).first().click();
  };
  const irMesa = async (t: { sec: string; num: string }) => { await irSeccion(t); await card(t.num).click(); await expect(vistaM.getByRole('heading', { name: `Mesa ${t.num}` })).toBeVisible(); };
  const asegurarPropio = async (t: { id: string; num: string }) => {
    const o = (await waiterGet(`/waiter/orders/table/${t.id}/active`))?.data;
    if (!o || !String(o.customerName ?? '').startsWith('E2E-PW-')) throw new Error(`mesa ${t.num}: pedido ajeno o sin marca (${o?.orderNumber ?? 'sin pedido'}); no se cobra ni se cierra`);
    return o;
  };
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cerrarVista = async () => { await sinToast(); await vistaM.locator('button:has(svg.lucide-x)').first().click(); await expect(vistaM).toHaveCount(0); };

  // ── numeros repetidos: la lista de mesas muestra la seccion junto al numero? (hallazgo, no se arregla en este lote) ──
  await paso('Mesas con numero repetido', async () => {
    const rep0 = (R.medidas.numeros_repetidos ?? [])[0];
    if (!rep0) { R.notas.push('sin numeros de mesa repetidos en el tenant'); return; }
    const res: any[] = [];
    for (const w of [390, 360]) {
      await m.setViewportSize({ width: w, height: 844 }); await m.waitForTimeout(300);
      for (const sec of rep0.secciones) {
        await chips.filter({ hasText: new RegExp(`^${esc(sec)}$`) }).first().click(); await m.waitForTimeout(500);
        const txt = (await card(rep0.num).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        res.push({ w, sec, tarjeta: txt, muestraSeccion: txt.toLowerCase().includes(sec.toLowerCase()) });
      }
      await shot(m, `m12_mesas_repetidas_${w}`);
    }
    await m.setViewportSize({ width: 390, height: 844 }); await chips.first().click();
    R.medidas.repetidos_lista = res;
    R.hallazgos = res.every((x) => x.muestraSeccion) ? [] : [`Lista de mesas del mesero: el numero ${rep0.num} esta en ${rep0.secciones.join(' y ')} y la tarjeta no muestra la seccion junto al numero (solo la indica el chip activo)`];
  });

  // ── #1 menu a 390 px ──
  await paso('Menu 390', async () => {
    await irMesa(tA);
    await vistaM.getByRole('button', { name: /^Menú/ }).click();
    await m.waitForTimeout(800);
    const d = await m.evaluate(medirVista); R.medidas.menu390 = d;
    await shot(m, 'm01_menu_390');
    chk('#1 390 sin scroll horizontal (doc y vista)', (d as any).docScrollW <= 390 && (d as any).vistaScrollW <= (d as any).vistaClientW, d);
    chk('#1 390 buscador dentro de pantalla y >=44 px', !!(d as any).buscador && (d as any).buscador.right <= 390 && (d as any).buscador.h >= 44, (d as any).buscador);
    chk('#1 390 precios visibles y en negrita', (d as any).precios > 0 && (d as any).precioMaxRight <= 390 && (d as any).precioMinPeso >= 700, { n: (d as any).precios, right: (d as any).precioMaxRight, peso: (d as any).precioMinPeso });
    chk('#1 390 chips y filas >=44 px', (d as any).chipMinH >= 44 && (d as any).filaMinH >= 44, { chips: (d as any).chipMinH, filas: (d as any).filaMinH });
    chk('#1 390 nada fuera de pantalla', (d as any).fuera.length === 0, (d as any).fuera);
  });

  // ── D: "Agregar al pedido" con modificadores, 5 corridas ──
  let pmNombre = '';
  await paso('Diagnostico modificadores x5', async () => {
    const menu = await api(panel, 'GET', `/public/menu?slug=${SANDBOX_SLUG}`, token);
    const todos = (menu.data?.categories ?? []).flatMap((x: any) => x.products ?? []).filter((p: any) => p.available !== false && p.price > 0);
    const pm = todos.find((p: any) => (p.modifierGroups ?? []).some((g: any) => (g.minSelections ?? g.minSelect ?? 0) > 0)) ?? todos.find((p: any) => (p.modifierGroups ?? []).length > 0);
    expect(pm, 'producto con opciones en el menu').toBeTruthy();
    pmNombre = pm.name;
    const hoja = m.locator('div.fixed.inset-0.z-\\[70\\]');
    const agregar = hoja.getByRole('button', { name: /Agregar al pedido/ });
    for (let k = 1; k <= 5; k++) {
      const fila: any = { corrida: k };
      try {
        await vistaM.getByRole('button', { name: /^Menú/ }).click();
        await vistaM.getByPlaceholder('Buscar producto...').fill(pm.name);
        await m.waitForTimeout(400);
        await vistaM.locator('button').filter({ hasText: '+ opciones' }).first().click();
        await expect(agregar).toBeVisible();
        if (k === 1) {
          // causa del timeout de la auditoria: el selector p.font-semibold tomaba el precio del encabezado y su boton siguiente es la X
          R.diagnosticoCausa = await hoja.evaluate((h) => {
            const ps = Array.from(h.querySelectorAll('p.font-semibold'));
            return ps.map((p) => { const it = document.evaluate('following::button[1]', p, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue as HTMLElement | null; return { p: (p.textContent || '').trim().slice(0, 30), botonSiguiente: it ? ((it.innerText || '').trim().slice(0, 30) || (it.querySelector('svg')?.getAttribute('class') ?? 'icono')) : null }; });
          });
          await shot(m, 'm02_modificadores');
          await agregar.click(); // sin elegir: debe avisar y no cerrar
          fila.sinElegirAvisa = await hoja.getByRole('alert').first().isVisible().catch(() => false);
          fila.sinElegirSigueAbierta = await hoja.isVisible();
        }
        const grupos = hoja.locator('div.space-y-5 > div').filter({ has: m.locator('div.space-y-2') });
        const ng = await grupos.count();
        for (let g = 0; g < ng; g++) {
          const gr = grupos.nth(g);
          if (await gr.getByText('Requerido').count()) {
            const ops = gr.locator('div.space-y-2 > button');
            await ops.nth((k - 1) % Math.max(1, await ops.count())).click();
          }
        }
        const t0 = Date.now();
        await agregar.click();
        await expect(hoja).toHaveCount(0, { timeout: 5000 });
        fila.ok = true; fila.ms = Date.now() - t0;
      } catch (e: any) {
        fila.ok = false; fila.error = String(e?.message ?? e).replace(/\u001b\[[0-9;]*m/g, '').slice(0, 300);
        await shot(m, `m02_modificadores_falla_${k}`);
        if (await hoja.isVisible().catch(() => false)) await hoja.locator('div.absolute.inset-0').click({ position: { x: 10, y: 10 } }).catch(() => {});
      }
      R.diagnostico.push(fila); guardar();
    }
    await vistaM.getByPlaceholder('Buscar producto...').fill('').catch(() => {});
    chk('D agregar con modificadores 5 de 5', R.diagnostico.filter((x: any) => x.ok).length === 5, R.diagnostico);
  });

  // ── #10 tarjeta de 8 items con modificadores y nota ──
  await paso('Pedido 8 items a cocina', async () => {
    await vistaM.getByRole('button', { name: /^Menú/ }).click();
    const lineas = () => vistaM.locator('div.bg-orange-50.border').count();
    await vistaM.getByRole('button', { name: /^Orden/ }).click();
    let n = await lineas();
    R.notas.push(`lineas con modificadores tras el diagnostico: ${n}`);
    await vistaM.getByRole('button', { name: /^Menú/ }).click();
    // la categoria inicial puede traer solo productos con opciones: se busca 'a' para listar varios sin opciones
    await vistaM.getByPlaceholder('Buscar producto...').fill('a'); await m.waitForTimeout(400);
    const simples = vistaM.locator('button.rounded-2xl.text-left').filter({ hasNotText: '+ opciones' });
    for (let i = 0; n < 8 && i < 20; i++) {
      await vistaM.getByPlaceholder('Buscar producto...').fill('a'); await m.waitForTimeout(300);
      await simples.nth(i).click(); await m.waitForTimeout(250);
      await vistaM.getByRole('button', { name: /^Orden/ }).click(); n = await lineas();
      await vistaM.getByRole('button', { name: /^Menú/ }).click();
    }
    await vistaM.getByPlaceholder('Buscar producto...').fill('');
    await vistaM.getByRole('button', { name: /^Orden/ }).click();
    R.notas.push(`lineas sin enviar: ${await lineas()}`);
    const nota = vistaM.getByPlaceholder('Nota: ej. sin mayonesa...').last();
    await nota.fill(`${MARK} sin cebolla, salsa aparte, bien cocido`);
    await shot(m, 'm03_orden_8_items');
    const espera = kds.waitForFunction((txt) => Array.from(document.querySelectorAll('[data-testid="kds-canal"]')).some((e) => e.textContent?.trim() === txt), `Mesa ${tA.num}`, { polling: 50, timeout: 90_000 });
    const resp = m.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/waiter\/orders$/.test(new URL(r.url()).pathname), { timeout: 60000 });
    const t0 = Date.now();
    await vistaM.getByRole('button', { name: /^Cocina/ }).click();
    const r = await resp; R.latencias.post_pedido_status = r.status(); R.latencias.post_pedido_ms = Date.now() - t0;
    chk('D pedido con modificadores aceptado por el backend', r.status() === 201 || r.status() === 200, r.status());
    await espera; R.latencias.mesero_a_kds_ms = Date.now() - t0;
  });

  await paso('KDS 1080p legibilidad y 8 items', async () => {
    const t = kdsTicketMesa(tA.num);
    await expect(t).toBeVisible();
    await t.scrollIntoViewIfNeeded();
    await kds.waitForTimeout(600);
    const L = await t.evaluate((art) => {
      const px = (sel: string) => Array.from(art.querySelectorAll(sel)).map((e) => parseFloat(getComputedStyle(e).fontSize));
      const r = art.getBoundingClientRect();
      const recortados = Array.from(art.querySelectorAll('*')).filter((e) => { const s = getComputedStyle(e); return (s.overflow === 'hidden' || s.textOverflow === 'ellipsis') && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1); }).map((e) => (e.textContent || '').trim().slice(0, 40));
      const mod = art.querySelector('[data-testid="kds-modificadores"]') as HTMLElement | null;
      return {
        items: art.querySelectorAll('[data-testid="kds-item"]').length,
        modPx: px('[data-testid="kds-modificadores"]'), notaPx: px('[data-testid="kds-nota"]'),
        modColor: mod ? getComputedStyle(mod).color : null, modPeso: mod ? getComputedStyle(mod).fontWeight : null,
        alto: Math.round(r.height), arriba: Math.round(r.top), abajo: Math.round(r.bottom), ancho: Math.round(r.width), vh: innerHeight, recortados,
      };
    });
    R.medidas.kds1080 = L;
    await shot(kds, 'k01_kds_8_items_1080');
    await t.screenshot({ type: 'jpeg', quality: 60, path: join(OUT, 'k02_tarjeta_8_items.jpg') });
    chk('#10 tarjeta con 8 items', L.items >= 8, L.items);
    chk('#10 modificadores >=20 px y ambar', L.modPx.length > 0 && Math.min(...L.modPx) >= 20 && L.modColor === 'rgb(252, 211, 77)', { px: L.modPx, color: L.modColor });
    chk('#10 nota >=20 px', L.notaPx.length > 0 && Math.min(...L.notaPx) >= 20, L.notaPx);
    // referencia: la misma tarjeta con el tamano anterior (0.9em = 21,6 px) para comparar el alto
    R.medidas.kds1080_alto_con_09em = await t.evaluate((art) => { const els = Array.from(art.querySelectorAll('[data-testid="kds-modificadores"],[data-testid="kds-nota"]')) as HTMLElement[]; els.forEach((e) => { e.style.fontSize = '0.9em'; }); const h = Math.round(art.getBoundingClientRect().height); els.forEach((e) => { e.style.fontSize = ''; }); return h; });
    R.medidas.kds_scroll = await kds.evaluate(() => ({ docScrollH: document.documentElement.scrollHeight, vh: innerHeight }));
    chk('#10 tarjeta de 8 items sin texto recortado ni items ocultos', L.recortados.length === 0 && L.items >= 8, { recortados: L.recortados, items: L.items });
    R.notas.push(`#10 alto tarjeta 8 items: ${L.alto} px con el lote, ${R.medidas.kds1080_alto_con_09em} px con el tamano anterior; pantalla ${L.vh} px`);
    // misma tarjeta en una pantalla chica (base 18 px): el piso de 20 px se mantiene
    await kds.setViewportSize({ width: 1366, height: 768 }); await kds.waitForTimeout(500);
    const chico = await t.evaluate((art) => Array.from(art.querySelectorAll('[data-testid="kds-modificadores"],[data-testid="kds-nota"]')).map((e) => parseFloat(getComputedStyle(e).fontSize)));
    R.medidas.kds1366 = chico;
    chk('#10 1366 px: modificadores y nota >=20 px', chico.length > 0 && Math.min(...chico) >= 20, chico);
    await kds.setViewportSize({ width: 1920, height: 1080 }); await kds.waitForTimeout(300);
  });

  await paso('Orden 390 tras enviar', async () => {
    await m.waitForTimeout(800);
    const d = await m.evaluate(medirVista); R.medidas.orden390 = d;
    await shot(m, 'm04_orden_enviada_390');
    chk('#1 390 pestana Orden sin scroll horizontal', (d as any).docScrollW <= 390 && (d as any).vistaScrollW <= (d as any).vistaClientW && (d as any).fuera.length === 0, d);
  });

  // ── #1 menu a 360 px ──
  await paso('Menu 360', async () => {
    await m.setViewportSize({ width: 360, height: 780 }); await m.waitForTimeout(600);
    await vistaM.getByRole('button', { name: /^Menú/ }).click();
    await vistaM.getByPlaceholder('Buscar producto...').fill(''); await m.waitForTimeout(500);
    const d = await m.evaluate(medirVista); R.medidas.menu360 = d;
    await shot(m, 'm05_menu_360');
    chk('#1 360 sin scroll horizontal (doc y vista)', (d as any).docScrollW <= 360 && (d as any).vistaScrollW <= (d as any).vistaClientW, d);
    chk('#1 360 precios visibles y en negrita', (d as any).precios > 0 && (d as any).precioMaxRight <= 360 && (d as any).precioMinPeso >= 700, { right: (d as any).precioMaxRight, peso: (d as any).precioMinPeso });
    chk('#1 360 chips, buscador y filas >=44 px', (d as any).chipMinH >= 44 && (d as any).filaMinH >= 44 && (d as any).buscador?.h >= 44, { chips: (d as any).chipMinH, filas: (d as any).filaMinH, buscador: (d as any).buscador });
    chk('#1 360 nada fuera de pantalla', (d as any).fuera.length === 0, (d as any).fuera);
    await vistaM.getByRole('button', { name: /^Orden/ }).click(); await m.waitForTimeout(400);
    const o = await m.evaluate(medirVista); R.medidas.orden360 = o;
    await shot(m, 'm06_orden_360');
    chk('#1 360 pestana Orden sin scroll horizontal', (o as any).docScrollW <= 360 && (o as any).fuera.length === 0, o);
    await m.setViewportSize({ width: 390, height: 844 }); await m.waitForTimeout(400);
  });

  // ── #3 cobrar e imprimir boleta ──
  await obligatorio('Mesa con pedido E2E-PW- creada', async () => { const o = await asegurarPropio(tA); R.ids.pedido_mesa = o.id; });
  await obligatorio('Abrir turno de caja (admin)', async () => { R.notas.push(`turno de caja: ${await abrirTurno(panel, token)}`); });

  await paso('Cobrar e imprimir boleta', async () => {
    await asegurarPropio(tA);
    await m.waitForTimeout(61000); // vacia la ventana de la guarda de la suite (100/min): la medida del cobro queda limpia
    await sinToast();
    await vistaM.getByRole('button', { name: /^Orden/ }).click();
    await m.getByRole('button', { name: 'Más' }).click();
    await m.getByRole('button', { name: /Cobrar mesa/ }).click();
    const efectivo = m.getByRole('button', { name: /Efectivo/ }).first();
    await expect(efectivo).toBeVisible({ timeout: 60000 }); await efectivo.click();
    const cobrar = m.getByRole('button', { name: /Cobrar \$/ });
    await expect(cobrar).toBeEnabled({ timeout: 60000 });
    const pr = m.waitForResponse((r) => /\/charge$/.test(new URL(r.url()).pathname), { timeout: 30000 });
    await sinToast();
    const t0 = Date.now();
    await cobrar.click();
    R.latencias.cobro_click_ms = Date.now() - t0;
    R.latencias.cobro_status = (await pr).status();
    await shot(m, 'm07a_cobro_respuesta');
    if (R.latencias.cobro_status !== 200) throw new Error(`ABORTA: el cobro respondio ${R.latencias.cobro_status}`);
    const comp = m.getByTestId('mesero-cobrado');
    const visto = await comp.waitFor({ state: 'visible', timeout: 70000 }).then(() => true, () => false);
    R.latencias.cobro_a_comprobante_ms = Date.now() - t0; R.latencias.respuesta_cobro_a_comprobante_ms = chargeAt ? Date.now() - chargeAt : null;
    const eCharge = emitidas.find((e) => e.t >= t0 && /\/charge$/.test(e.path)); const ePaid = emitidas.find((e) => e.t >= t0 && /\/waiter\/orders\?$/.test(e.path));
    R.latencias.cobro_emitido_ms = eCharge ? eCharge.t - t0 : null; R.latencias.consulta_pago_emitida_tras_respuesta_cobro_ms = ePaid && chargeAt ? ePaid.t - chargeAt : null;
    await shot(m, 'm07_comprobante');
    chk('#3 comprobante visible tras cobrar', visto, R.latencias.cobro_a_comprobante_ms);
    const portal = await comp.evaluate((e) => ({ enRoot: !!document.getElementById('root')?.contains(e), z: getComputedStyle(e.parentElement as Element).zIndex, monto: getComputedStyle(e.querySelector('span.font-bold') as Element).fontWeight, botones: Array.from(e.querySelectorAll('button')).map((b) => Math.round(b.getBoundingClientRect().height)) }));
    chk('#3 comprobante en portal z-100, monto en negrita, botones >=44', !portal.enRoot && portal.z === '100' && Number(portal.monto) >= 700 && portal.botones.every((h) => h >= 44), portal);
    const imp = m.getByTestId('mesero-cobrado-imprimir');
    const n0 = prints.length;
    const tClick = Date.now();
    await imp.click();
    const emit = await expect.poll(() => emitidas.find((e) => e.t >= tClick && /\/print$/.test(e.path))?.t ?? 0, { timeout: 5000 }).toBeGreaterThan(0).then(() => (emitidas.find((e) => e.t >= tClick && /\/print$/.test(e.path))!.t - tClick), () => -1);
    R.latencias.imprimir_emitida_ms = emit;
    chk('#3 Imprimir boleta emite POST /print al tocar (<=1 s)', emit >= 0 && emit <= 1000, emit);
    await expect.poll(() => prints.length, { timeout: 70000 }).toBeGreaterThan(n0);
    const rp = prints[prints.length - 1]; R.latencias.imprimir_status = rp.status; R.latencias.imprimir_kind = rp.kind;
    await m.waitForTimeout(700);
    R.notas.push(`toast tras Imprimir boleta: ${(await m.locator('[role="status"]').allTextContents()).join(' | ').slice(0, 150)}`);
    await shot(m, 'm08_boleta_solicitada');
    chk('#3 Imprimir boleta alcanzable sin reabrir la mesa (POST /print kind receipt)', R.latencias.imprimir_kind === 'receipt' && [200, 201, 409].includes(rp.status), { status: rp.status, kind: rp.kind });
    await m.getByTestId('mesero-cobrado-listo').click();
    await expect(vistaM).toHaveCount(0);
    await irSeccion(tA); await m.waitForTimeout(1200);
    R.latencias.mesa_libre_tras_listo = true;
    const txt = (await card(tA.num).innerText().catch(() => '?')).replace(/\s+/g, ' ');
    chk('#3 tras Listo la mesa queda Libre', /Libre/.test(txt), txt);
  });

  if (await m.getByTestId('mesero-cobrado-listo').isVisible().catch(() => false)) { await m.getByTestId('mesero-cobrado-listo').click(); await m.waitForTimeout(800); }
  await paso('Cerrar sin cobrar no muestra comprobante', async () => {
    await irMesa(tC);
    await vistaM.getByRole('button', { name: /^Menú/ }).click();
    await vistaM.locator('button.rounded-2xl.text-left').filter({ hasNotText: '+ opciones' }).first().click();
    await vistaM.getByRole('button', { name: /^Orden/ }).click();
    await vistaM.getByRole('button', { name: /^Cocina/ }).click();
    await m.waitForTimeout(1500); await sinToast();
    await m.getByRole('button', { name: 'Más' }).click();
    await m.getByRole('button', { name: /Cobrar mesa/ }).click();
    await asegurarPropio(tC);
    const cerrar = m.getByRole('button', { name: /Cerrar mesa sin cobrar/ });
    await expect(cerrar).toBeVisible({ timeout: 60000 });
    await cerrar.click();
    await m.waitForTimeout(2000);
    const toastCerrar = (await m.locator('[role="status"]').allTextContents()).join(' | ').slice(0, 150);
    await shot(m, 'm09_cerrar_sin_cobrar_rechazado');
    chk('#3 cerrar sin cobrar (rechazado por pedido pendiente): sin comprobante', (await m.getByTestId('mesero-cobrado').count()) === 0, toastCerrar);
    // segunda muestra del comprobante, cobrando desde la misma hoja
    const ef = m.getByRole('button', { name: /Efectivo/ }).first(); await expect(ef).toBeVisible({ timeout: 60000 }); await ef.click();
    await sinToast();
    await m.getByRole('button', { name: /Cobrar \$/ }).click();
    const visto2 = await m.getByTestId('mesero-cobrado').waitFor({ state: 'visible', timeout: 70000 }).then(() => true, () => false);
    chk('#3 segunda mesa: comprobante tras cobrar', visto2);
    if (visto2) { await m.getByTestId('mesero-cobrado-listo').click(); await expect(vistaM).toHaveCount(0); }
  });

  // ── #2 reconexion del mesero ──
  const llamar = async (mesa: string, type: 'call_waiter' | 'request_bill', ip: string, pausar = true) => {
    if (pausar) await pausaApi();
    const r = await panel.request.post('/api/public/table-request', { data: { slug: SANDBOX_SLUG, type, tableNumber: mesa }, headers: { 'X-Forwarded-For': ip }, failOnStatusCode: false });
    return r.status();
  };
  const cobrarMesaApi = async (tableId: string) => m.evaluate(async (id) => {
    const h = { Authorization: `Bearer ${localStorage.getItem('waiterToken')}`, 'x-tenant-slug': localStorage.getItem('waiterTenant') ?? '', 'Content-Type': 'application/json' };
    const a = await (await fetch(`/api/waiter/orders/table/${id}/active`, { headers: h })).json();
    const oid = a?.data?.id; if (!oid) return 'sin pedido';
    if (!String(a.data.customerName ?? '').startsWith('E2E-PW-')) return `${a.data.orderNumber ?? oid} ajeno: no se cobra`;
    const pm = await (await fetch('/api/waiter/payment-methods', { headers: h })).json();
    const r = await fetch(`/api/waiter/orders/${oid}/charge`, { method: 'POST', headers: h, body: JSON.stringify({ paymentMethodId: pm?.data?.[0]?.id, discountPct: 0 }) });
    return `${oid} ${r.status}`;
  }, tableId);
  const capa = m.locator('div.fixed.inset-0.z-\\[100\\]');
  const aviso = capa.filter({ has: m.getByRole('button', { name: /Voy/ }) });
  const vaciarAvisos = async () => { for (let i = 0; i < 8 && (await aviso.first().isVisible().catch(() => false)); i++) { await aviso.first().getByRole('button', { name: /Voy/ }).click(); await m.waitForTimeout(500); } };

  await paso('Llamado en linea', async () => {
    await vaciarAvisos();
    await pausaApi(); // la pausa del limitador de la suite queda fuera del cronometro
    const t0 = Date.now();
    R.latencias.llamado_status = await llamar(tL.num, 'call_waiter', '10.99.31.1', false);
    await expect(capa.filter({ hasText: `Mesa ${tL.num}` })).toBeVisible({ timeout: 30000 });
    R.latencias.llamado_a_mesero_ms = Date.now() - t0;
    await vaciarAvisos();
  });

  await paso('Reconexion mesero', async () => {
    const tO_id = tO.id;
    expect(tO_id, 'id de la mesa offline').toBeTruthy();
    await irSeccion(tO);
    const wsAntes = R.websockets.mesero;
    if (await m.getByTestId('mesero-cobrado-listo').isVisible().catch(() => false)) await m.getByTestId('mesero-cobrado-listo').click();
    await ctxM.setOffline(true);
    await m.waitForTimeout(3000);
    R.latencias.offline_llamado_status = await llamar(tO.num, 'call_waiter', '10.99.31.2');
    const menu = await api(panel, 'GET', `/public/menu?slug=${SANDBOX_SLUG}`, token);
    const prods = (menu.data?.categories ?? []).flatMap((x: any) => x.products ?? []).filter((p: any) => p.available !== false && p.price > 0 && !(p.modifierGroups ?? []).some((g: any) => (g.minSelections ?? g.minSelect ?? 0) > 0 || g.required) && !(p.trackStock && Number(p.stock) <= 2));
    const ro = await api(panel, 'POST', '/pos/orders', token, { type: 'DINE_IN', tableId: tO_id, customerName: `${MARK}-OFF`, items: [{ productId: prods[0].id, quantity: 1 }] });
    R.latencias.offline_pedido_status = ro.status;
    await m.waitForTimeout(59000); // corte de ~62 s en total
    R.latencias.offline_segundos = 62;
    await shot(m, 'm10_mesero_offline');
    await ctxM.setOffline(false);
    const t0 = Date.now();
    const llamado = capa.filter({ hasText: `Mesa ${tO.num}` });
    const llego = await llamado.waitFor({ state: 'visible', timeout: 15000 }).then(() => Date.now() - t0, () => -1);
    const ocupada = await expect.poll(async () => (await card(tO.num).innerText().catch(() => '')).replace(/\s+/g, ' '), { timeout: 15000, intervals: [250] }).not.toMatch(/Libre/).then(() => Date.now() - t0, () => -1);
    R.latencias.reconexion_llamado_ms = llego; R.latencias.reconexion_pedido_ms = ocupada;
    await shot(m, 'm11_mesero_reconectado');
    chk('#2 llamado hecho sin conexion aparece en <=5 s tras reconectar', llego >= 0 && llego <= 5000, llego);
    chk('#2 pedido hecho sin conexion se ve en la mesa en <=5 s tras reconectar', ocupada >= 0 && ocupada <= 5000, ocupada);
    await m.waitForTimeout(6000);
    const enEspera = await capa.getByText(/más en espera/).count();
    chk('#2 sin duplicar tras reconectar (un solo aviso, sin "+N en espera")', (await llamado.count()) === 1 && enEspera === 0, { avisos: await llamado.count(), enEspera });
    // volver a primer plano: pide los pendientes otra vez y no duplica
    const antes = trGets;
    await m.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await m.waitForTimeout(2000);
    chk('#2 primer plano pide los llamados pendientes sin duplicar', trGets > antes && (await capa.getByText(/más en espera/).count()) === 0, { gets: trGets - antes });
    R.medidas.websockets_mesero_en_reconexion = R.websockets.mesero - wsAntes;
    await vaciarAvisos();
    // la mesa del pedido hecho sin conexion se libera como lo haria el mesero (cerrar sin cobrar), para no dejarla ocupada
    R.latencias.cobro_mesa_offline = await cobrarMesaApi(tO_id);
  });

  await paso('Reconexion KDS', async () => {
    await ctxKds.setOffline(true);
    R.medidas.kds_detecta_caida = await kds.getByTestId('kds-en-vivo').filter({ hasNotText: 'En vivo' }).waitFor({ timeout: 20000 }).then(() => true, () => false);
    const menu = await api(panel, 'GET', `/public/menu?slug=${SANDBOX_SLUG}`, token);
    const prods = (menu.data?.categories ?? []).flatMap((x: any) => x.products ?? []).filter((p: any) => p.available !== false && p.price > 0 && !(p.modifierGroups ?? []).some((g: any) => (g.minSelections ?? g.minSelect ?? 0) > 0 || g.required) && !(p.trackStock && Number(p.stock) <= 2));
    const nombre = `${MARK}-KOFF-${Date.now().toString(36)}`;
    await api(panel, 'POST', '/pos/orders', token, { type: 'TAKEAWAY', customerName: nombre, items: [{ productId: prods[0].id, quantity: 1, notes: 'Sin sal' }] });
    await kds.waitForTimeout(3000);
    await ctxKds.setOffline(false);
    const t0 = Date.now();
    const ap = await kds.getByTestId('kds-ticket').filter({ hasText: new RegExp(nombre, 'i') }).waitFor({ timeout: 60000 }).then(() => Date.now() - t0, () => -1);
    R.latencias.kds_pedido_perdido_ms = ap;
    chk('KDS reconexion: pedido hecho sin conexion aparece', ap >= 0, ap);
    const capaK = kds.locator('div.fixed.inset-0.z-\\[100\\]');
    for (let i = 0; i < 8 && (await capaK.isVisible().catch(() => false)); i++) { await capaK.getByRole('button').last().click(); await kds.waitForTimeout(400); }
  });

  await paso('Cobrar mesas propias pendientes', async () => {
    const ids = (process.env.UX3M_PEND ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    R.latencias.cobro_pendientes = [];
    for (const id of ids) R.latencias.cobro_pendientes.push(await cobrarMesaApi(id));
  });

  const pe = (k: string) => R.consola[k].filter((x: string) => x.startsWith('pageerror')).length;
  chk('consola sin pageerror (mesero, KDS, panel)', pe('mesero') + pe('kds') + pe('panel') === 0, { mesero: pe('mesero'), kds: pe('kds'), panel: pe('panel') });
  chk('guarda sin violaciones', viol.length === 0, viol);
  R.fin = new Date().toISOString();
  R.resumen = { ok: R.checks.filter((x: any) => x.ok).length, falla: R.checks.filter((x: any) => !x.ok).length };
  guardar();
  await browser.close();
  expect(R.resumen.falla, JSON.stringify(R.checks.filter((x: any) => !x.ok)).slice(0, 1500)).toBe(0);
});

// Chequeo A (cierre del lote): solo "pedido hecho sin conexion se ve en la mesa en 5 s o menos tras reconectar".
// Correr con --grep "pedido sin conexion". Cada corrida agrega una fila a chequeo_a.json. Corte de UX3M_CORTE_S segundos (62 por defecto).
test('UX3M pedido sin conexion se ve en la mesa en 5 s o menos', async () => {
  const c = creds();
  const browser = await chromium.launch();
  const viol: string[] = [];
  const A: any = { inicio: new Date().toISOString(), corte_s: Number(process.env.UX3M_CORTE_S ?? 62) };
  const nuevo = async (opts: any) => { const ctx = await browser.newContext({ baseURL: `http://127.0.0.1:${puerto(5175)}`, locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block', ...opts }); await guardContext(ctx, viol); return ctx; };
  const aborta = (que: string) => (e: any) => { throw new Error(`ABORTA: ${que}: ${String(e?.message ?? e).replace(/\u001b\[[0-9;]*m/g, '').slice(0, 200)}`); };
  try {
    const panel = await (await nuevo({ viewport: { width: 1366, height: 900 } })).newPage();
    const token = await loginPanel(panel, c.admin).catch(aborta('login del panel'));
    A.turno = await abrirTurno(panel, token).catch(aborta('no se pudo abrir el turno de caja'));
    const ctxM = await nuevo({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const m = await ctxM.newPage();
    await loginMesero(m, c).catch(aborta('login del mesero'));
    const mesa = await mesaLibrePorId(m);
    if (!mesa) throw new Error('ABORTA: no hay mesa libre de numero unico y sin pedido');
    A.mesa = mesa;
    await m.locator('main div.overflow-x-auto button').filter({ hasText: new RegExp(`^${escRe(mesa.sec)}$`) }).first().click();
    const card = m.locator('button').filter({ has: m.locator('span.text-3xl', { hasText: new RegExp(`^${escRe(mesa.num)}$`) }) }).first();
    await expect(card).toContainText('Libre').catch(aborta(`la mesa ${mesa.num} no aparece Libre`));
    await ctxM.setOffline(true);
    await m.waitForTimeout(3000);
    const menu: any = await api(panel, 'GET', `/public/menu?slug=${SANDBOX_SLUG}`, token);
    const prods = (menu.data?.categories ?? []).flatMap((x: any) => x.products ?? []).filter((p: any) => p.available !== false && p.price > 0 && !(p.modifierGroups ?? []).some((g: any) => (g.minSelections ?? g.minSelect ?? 0) > 0 || g.required) && !(p.trackStock && Number(p.stock) <= 2));
    const ro: any = await api(panel, 'POST', '/pos/orders', token, { type: 'DINE_IN', tableId: mesa.id, customerName: `${MARK}-OFF`, items: [{ productId: prods[0]?.id, quantity: 1 }] });
    A.pedido_status = ro.status;
    if (![200, 201].includes(ro.status)) throw new Error(`ABORTA: no se pudo crear el pedido E2E-PW- en la mesa ${mesa.num} (status ${ro.status})`);
    await m.waitForTimeout(A.corte_s * 1000 - 3000);
    await ctxM.setOffline(false);
    const t0 = Date.now();
    A.ms = await expect.poll(async () => (await card.innerText().catch(() => '')).replace(/\s+/g, ' '), { timeout: 15000, intervals: [250] }).not.toMatch(/Libre/).then(() => Date.now() - t0, () => -1);
    A.tarjeta = (await card.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 80);
    await shot(m, `a_pedido_sin_conexion_${Date.now().toString(36)}`);
    A.cobro = await cobrarPropio(m, mesa.id);
  } finally {
    A.fin = new Date().toISOString(); A.guarda = viol;
    const fa = join(OUT, 'chequeo_a.json');
    let filas: any[] = []; try { filas = JSON.parse(readFileSync(fa, 'utf8')); } catch { /* primera corrida */ }
    filas.push(A); writeFileSync(fa, JSON.stringify(filas, null, 2));
    await browser.close();
  }
  expect(viol, 'guarda sin violaciones').toEqual([]);
  expect(A.ms, `pedido sin conexion visible tras reconectar: ${A.ms} ms`).toBeGreaterThanOrEqual(0);
  expect(A.ms).toBeLessThanOrEqual(5000);
});
