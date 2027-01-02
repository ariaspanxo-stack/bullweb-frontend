// F35 (CARTA-NOTA, solo bullweb_test): la nota del cliente por producto, desde la carta hasta la comanda impresa.
// Con la carta nueva: el mismo producto con dos notas va en dos lineas; retiro (390 px), delivery (1536 px), mesa (app mesero) y Mercado Pago simulado
// (con E2E_MP=1). Tildes, enie, emojis, 140 caracteres e intento de codigo. Sin notas el pedido viaja como siempre.
// Con la carta de siempre (interruptor apagado): no aparece nada nuevo y el servidor conserva el tope de 300.
import { spawnSync } from 'node:child_process';
import type { Browser, Page } from '@playwright/test';
import { test, expect, shot, goto, loginPanel, api, creds, guardContext, pausaApi, esperarCupoGuarda } from '../lib/base';
import { assertFlow, loadEnvFile, puerto, MARK, SANDBOX_SLUG, SANDBOX_TENANT_ID as TA } from '../lib/guard';

const F = 'F35';
test.beforeAll(() => assertFlow(F));
function psql(sql: string): string {
  const bin = loadEnvFile().E2E_PG_BIN ?? 'C:/Users/Francisco/bullweb_pgtest/pgsql/bin';
  const r = spawnSync(`${bin}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').replace(/\r/g, '').trim();
}
const [AG, P58, P80] = ['b1', 'b2', 'b3'].map((x) => `9057ca35-0000-4000-8000-0000000000${x}`);
const largo = (s: string) => Array.from(s).length;
const BASE = 'Soy alérgico al maní 🥜 y a la leche. Sin cebolla ni ají, ñoquis bien cocidos, salsa aparte 🚫 y cortado en dos, ¡muchas gracias! ';
const N1 = BASE + 'x'.repeat(140 - Array.from(BASE).length);
const ATAQUE = '<script>alert(1)</script><img src=x onerror=alert(2)>Sin mayonesa & "palta" aparte';
const N2 = 'Sin mayonesa & "palta" aparte';
const enPapel = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¡¿]/g, '').replace(/🥜/gu, '[mani]').replace(/🚫/gu, '[NO]').replace(/\s+/g, '');

const menuPublico = async (p: Page) => { await pausaApi(); return (await (await p.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json()).data; };
const simple = (menu: any) => menu.categories.flatMap((c: any) => c.products).find((p: any) => p.available !== false && p.price > 0 && p.promoPrice == null && !p.promoLabel && !(p.modifierGroups ?? []).length);
const re = (s: string) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

async function cliente(browser: Browser, violations: string[], w: number, h: number) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500, locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block' });
  await guardContext(ctx, violations);
  // WhatsApp ficticio solo en el navegador: el local de prueba no tiene y sin el no aparece "Pedir por WhatsApp"
  await ctx.route('**/api/public/menu**', async (r) => { const x = await r.fetch(); const j = await x.json(); j.data.cartaSettings.whatsapp = '+56900000000'; await r.fulfill({ response: x, json: j }); });
  const p = await ctx.newPage(); const errores: string[] = [];
  p.on('pageerror', (e) => errores.push(e.message)); p.on('dialog', (d) => { errores.push(`se ejecuto codigo: ${d.message()}`); void d.dismiss(); });
  return { ctx, p, errores };
}
async function abrirCarta(p: Page, nombre: string, extra = '') {
  await goto(p, `/carta/${SANDBOX_SLUG}${extra}`);
  await p.locator('#root').getByPlaceholder('Buscar en el menú...').fill(nombre);
  await p.waitForTimeout(500);
}
/** Abre la ventana del producto, escribe la nota y agrega. */
async function agregarConNota(p: Page, nombre: string, nota: string) {
  await p.locator('#root article').filter({ hasText: re(nombre) }).first().locator('h3 button').click();
  const v = p.getByTestId('carta-ventana'); await expect(v).toBeVisible();
  await v.getByTestId('nota-campo').fill(nota);
  await v.getByRole('button', { name: /^Agregar \$/ }).click();
  await expect(v).toHaveCount(0);
}
const abrirPedido = (p: Page) => p.getByRole('button', { name: /^(Ver (mi )?pedido|Continuar pedido)$/ }).first().click();
async function enviar(p: Page, quien: string, modo: 'retiro' | 'delivery', medio: RegExp) {
  await p.getByRole('button', { name: /Elegir forma de entrega/ }).click();
  await p.getByRole('button', { name: modo === 'retiro' ? /Retiro en mostrador/ : /Delivery/ }).first().click();
  await p.getByPlaceholder('¿Cómo te llamamos?').fill(quien);
  await p.getByPlaceholder('+56 9 1234 5678').fill('+56 9 0000 3535');
  if (modo === 'delivery') { await p.getByPlaceholder('Calle, número, piso, referencias...').fill('Calle de prueba 100'); await p.getByPlaceholder('Chillán, Santiago, Concepción...').fill('Chillan'); }
  await p.getByRole('button', { name: /Ir a pagar/ }).click({ timeout: 45000 });
  await p.locator('[data-bw-sheet] button').filter({ hasText: medio }).first().click();
  const conCuanto = p.getByPlaceholder('20000'); if (await conCuanto.isVisible()) await conCuanto.fill('200000');
  const wa = decodeURIComponent((await p.locator('a', { hasText: 'Pedir por WhatsApp' }).getAttribute('href')) ?? '');
  const [resp] = await Promise.all([p.waitForResponse((r) => r.url().endsWith('/api/public/orders') && r.request().method() === 'POST', { timeout: 75000 }), p.getByRole('button', { name: /Confirmar pedido/ }).click()]);
  const j = await resp.json(); expect(resp.status(), JSON.stringify(j).slice(0, 200)).toBeLessThan(300);
  return { id: String(j.orderId), cuerpo: resp.request().postDataJSON(), wa };
}
/** Notas completas y enteras a la vista: sin puntos suspensivos ni texto fuera de su caja. */
async function notasCompletas(raiz: ReturnType<Page['locator']>, donde: string, esperadas = [N1, N2]) {
  for (const n of esperadas) {
    const e = raiz.locator('[data-testid="nota-producto"],[data-testid="nota-texto"],[data-testid="kds-nota"]').filter({ hasText: n }).first();
    await expect(e, `${donde}: ${n.slice(0, 20)}`).toBeVisible({ timeout: 45000 });
    const m = await e.evaluate((x) => { let corte = false; for (let y: HTMLElement | null = x as HTMLElement, i = 0; y && i < 4; y = y.parentElement, i++) { const s = getComputedStyle(y); if (s.textOverflow === 'ellipsis' && y.scrollWidth > y.clientWidth + 1) corte = true; if (i === 0 && (y.scrollWidth > y.clientWidth + 1 || y.scrollHeight > y.clientHeight + 2)) corte = true; } return { corte, peso: Number(getComputedStyle(x).fontWeight) }; });
    expect(m.corte, `${donde}: nota cortada`).toBe(false); expect(m.peso, `${donde}: destacada`).toBeGreaterThanOrEqual(600);
  }
}
/** Comanda de 58 y 80 mm tal como sale a la impresora. */
function comandas(orderId: string) {
  const filas = JSON.parse(psql(`SELECT COALESCE(json_agg(json_build_object('p', printer_id, 'x', payload) ORDER BY created_at), '[]') FROM print_jobs WHERE printer_id IN ('${P58}','${P80}') AND payload::text LIKE '%${orderId}%'`));
  return filas.map((f: any) => { const x = typeof f.x === 'string' ? JSON.parse(f.x) : f.x; return { mm: f.p === P58 ? 58 : 80, w: x.rendered?.w, t: Buffer.from(x.rendered?.b64 ?? '', 'base64').toString('utf8') }; });
}
function revisarComandas(orderId: string, minimo: number, esperadas = [N1, N2]) {
  const c = comandas(orderId); expect(c.length, 'comandas en cola').toBeGreaterThanOrEqual(minimo);
  const numero = psql(`SELECT "orderNumber" FROM orders WHERE id = '${orderId}'`).trim(); expect(numero).toMatch(/-\d{3,}$/);
  for (const x of c) {
    const filas = x.t.split('\n'); const g = filas.indexOf('\x1d\x21\x22');
    expect(filas[g + 1]?.trim(), `comanda ${x.mm} mm: ultimos 3 digitos en grande`).toBe(numero.slice(-3)); expect(filas.slice(g + 2, g + 5).join('\n'), `comanda ${x.mm} mm: codigo completo debajo`).toContain(numero);
    const plano = x.t.replace(/\x1d\x21[\s\S]/g, '').replace(/\x1b[a-zA-Z@][\s\S]?/g, ''); const junto = plano.replace(/\s+/g, '');
    for (const n of esperadas) expect(junto, `comanda ${x.mm} mm lleva la nota completa`).toContain('*NOTA:' + enPapel(n));
    expect(Math.max(...plano.split('\n').map((l: string) => l.length)), `comanda ${x.mm} mm dentro del papel`).toBeLessThanOrEqual(x.w);
    expect(x.t, 'nota en alto doble').toContain('\x1d\x21\x01'); expect(plano).not.toMatch(/alert|script|onerror/);
  }
}
const aceptar = async (page: Page, token: string, qr: string) => {
  const r = await api(page, 'POST', `/qr-orders/${qr}/accept`, token, { estimatedMinutes: 20, deliveryFee: 0 }); expect(r.status, r.text.slice(0, 200)).toBeLessThan(300);
  return String(r.json.orderId);
};
const notasGuardadas = (orderId: string) => JSON.parse(psql(`SELECT json_agg(json_build_object('n', notes, 'q', quantity, 'p', "productId", 's', subtotal) ORDER BY notes) FROM order_items WHERE "orderId" = '${orderId}'`)) as any[];

const limpiar = () => psql(`DELETE FROM print_jobs WHERE printer_id IN ('${P58}','${P80}'); DELETE FROM printers WHERE id IN ('${P58}','${P80}'); DELETE FROM print_agents WHERE id = '${AG}';`);
function impresoras() {
  limpiar();
  psql(`INSERT INTO print_agents (id, name, api_key, "tenantId") VALUES ('${AG}', 'F35 agente', 'f35-agente-local', '${TA}');
    INSERT INTO printers (id, name, type, agent_id, "tenantId", paper_width) VALUES ('${P58}', 'F35 58', 'kitchen', '${AG}', '${TA}', 58), ('${P80}', 'F35 80', 'kitchen', '${AG}', '${TA}', 80);`);
}

for (const [w, h] of [[390, 844], [1536, 730]] as const) {
  test(`F35 reglas de la nota en la carta a ${w} px`, async ({ browser, page, violations }) => {
    test.setTimeout(180_000);
    const menu = await menuPublico(page); const prod = simple(menu); expect(prod, 'producto sin opciones').toBeTruthy();
    const { ctx, p, errores } = await cliente(browser, violations, w, h);
    await abrirCarta(p, prod.name);
    if (menu.cartaSettings.diseno !== 'B') {
      await p.locator('#root').getByText(re(prod.name)).first().click(); await expect(p.getByTestId('carta-ventana')).toBeVisible();
      await expect(p.getByTestId('nota-campo'), 'carta de siempre: sin campo nuevo').toHaveCount(0); await ctx.close(); return;
    }
    const hoja = w < 1024 ? p.locator('[data-bw-sheet]') : p.getByTestId('carta-mi-pedido'); const notas = hoja.getByTestId('nota-texto');
    const clp = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`; const abrir = async () => { if (w < 1024) await abrirPedido(p); };
    const mas = p.locator('#root article').filter({ hasText: re(prod.name) }).first().getByRole('button', { name: /^Agregar/ });
    await mas.click(); await p.waitForTimeout(300); await mas.click(); await abrir();
    await test.step('+ nota en Mi pedido: guia, contador, tope de 140 y aviso de alergia', async () => {
      await expect(notas).toHaveCount(0); await hoja.getByTestId('nota-agregar').click();
      const campo = hoja.getByTestId('nota-campo'); await expect(campo).toBeFocused();
      await expect(campo).toHaveAttribute('placeholder', 'Ej: sin cebolla, soy alérgico al maní');
      await expect(hoja.getByText('Si tu alergia es grave, confirma con el local antes de pedir')).toBeVisible(); await expect(hoja.getByText('La nota va para las 2 unidades.')).toBeVisible();
      await campo.fill('ñ'.repeat(200)); await expect(hoja.getByTestId('nota-contador')).toHaveText('140/140'); expect(largo(await campo.inputValue())).toBe(140);
      await campo.fill('🥜'.repeat(3)); await expect(hoja.getByTestId('nota-contador')).toHaveText('3/140');
      await campo.fill(N1); await expect(hoja.getByTestId('nota-contador')).toHaveText('140/140'); await shot(p, F, `${w}_01_editor`);
      await hoja.getByTestId('nota-guardar').click(); await notasCompletas(hoja, 'Mi pedido', [N1]);
      for (const b of await hoja.locator('button:visible').all()) { const c = (await b.boundingBox())!; expect(Math.min(c.width, c.height), `boton de 44: ${await b.getAttribute('aria-label')}`).toBeGreaterThanOrEqual(43.5); }
    });
    if (w < 1024) await p.locator('[data-bw-sheet]').getByRole('button', { name: /Cerrar/i }).first().click().catch(() => p.mouse.click(w / 2, 8));
    await test.step('otra nota va en otra linea; sin nota se agrupa; recargar conserva', async () => {
      await agregarConNota(p, prod.name, ATAQUE); await mas.or(p.getByRole('button', { name: /^Agregar otro/ })).first().click(); await p.waitForTimeout(200);
      await p.reload(); await p.locator('#root').getByPlaceholder('Buscar en el menú...').waitFor(); await p.waitForTimeout(600); await abrir();
      await notasCompletas(hoja, 'Mi pedido tras recargar'); await expect(notas).toHaveCount(2); await expect(hoja.getByTestId('nota-agregar')).toHaveCount(1);
      await expect(hoja.getByText(clp(prod.price * 4)).last(), 'el total no cambia con las notas').toBeVisible(); await shot(p, F, `${w}_02_mi_pedido`);
    });
    await test.step('editar y borrar; al quedar iguales las lineas se juntan', async () => {
      await hoja.getByTestId('nota-editar').nth(1).click(); await expect(hoja.getByTestId('nota-campo')).toHaveValue(N2); await hoja.getByTestId('nota-campo').fill('otra cosa'); await hoja.getByTestId('nota-guardar').click();
      await expect(notas.filter({ hasText: 'otra cosa' })).toHaveCount(1);
      await hoja.getByTestId('nota-borrar').last().click(); await expect(notas).toHaveCount(1); await expect(hoja.getByTestId('nota-agregar'), 'sin nota: una sola linea').toHaveCount(1);
      await hoja.getByTestId('nota-borrar').click(); await expect(notas).toHaveCount(0); await expect(hoja.getByTestId('nota-agregar')).toHaveCount(1); await expect(hoja.getByText(clp(prod.price * 4)).last()).toBeVisible();
    });
    await test.step('una nota escrita sin apretar Guardar no se pierde al seguir con el pedido', async () => {
      await hoja.getByTestId('nota-agregar').click(); await hoja.getByTestId('nota-campo').fill('sin gluten');
      if (w < 1024) { await expect(p.getByRole('button', { name: /Elegir forma de entrega/ }), 'el pie deja el lugar al campo').toBeHidden(); await p.mouse.click(w / 2, 8); await expect(p.locator('[data-bw-sheet]')).toHaveCount(0); await abrir(); }
      else await hoja.getByRole('button', { name: /^(Ver mi pedido|Continuar pedido)$/ }).click();
      await expect(p.locator('[data-bw-sheet]').getByTestId('nota-texto')).toHaveText('Nota: sin gluten');
    });
    expect(errores).toEqual([]); await ctx.close();
  });
}

test('F35 retiro: dos notas del mismo producto de la carta a la comanda, KDS, caja, seguimiento y reimpresion', async ({ page, browser, violations }) => {
  test.setTimeout(300_000);
  const menu = await menuPublico(page); const prod = simple(menu); const on = menu.cartaSettings.diseno === 'B'; const quien = `${MARK}F35R-${Date.now().toString(36)}`;
  impresoras(); const { ctx, p, errores } = await cliente(browser, violations, 390, 844);
  try {
    const token = await loginPanel(page, creds().admin);
    if (!on) { // carta de siempre: el servidor limpia el codigo y conserva el tope de 300
      await pausaApi(); const r = await page.request.post('/api/public/orders', { data: { tenantSlug: SANDBOX_SLUG, orderType: 'mostrador', customerName: quien, customerPhone: '+56900003535', items: [{ productId: prod.id, name: prod.name, price: prod.price, quantity: 1, notes: `<b>${'a'.repeat(350)}</b>` }] } });
      const j = await r.json(); expect(r.status(), JSON.stringify(j)).toBeLessThan(300); expect(psql(`SELECT items->0->>'notes' FROM qr_pending_orders WHERE id = '${j.orderId}'`)).toBe('a'.repeat(300));
      await api(page, 'PATCH', `/qr-orders/${j.orderId}/cancel`, token, { reason: 'E2E' }); return;
    }
    await abrirCarta(p, prod.name); await agregarConNota(p, prod.name, N1); await agregarConNota(p, prod.name, ATAQUE); await abrirPedido(p);
    const { id, cuerpo, wa } = await enviar(p, quien, 'retiro', /efectivo/i);
    for (const n of [N1, N2]) expect(wa, 'el pedido por WhatsApp lleva la nota').toContain(`Nota: ${n}`);
    expect(cuerpo.items.map((i: any) => [i.quantity, i.notes]), 'viaja en dos lineas').toEqual([[1, N1], [1, N2]]);
    await notasCompletas(p.locator('[data-bw-sheet]'), 'seguimiento enviado');
    // aviso del panel y Pedidos Online
    await goto(page, '/online-orders'); const aviso = page.locator('div.fixed.inset-0').filter({ hasText: re(quien) }); await expect(aviso).toBeVisible({ timeout: 75000 });
    await notasCompletas(aviso, 'aviso de pedido nuevo'); await shot(page, F, '10_aviso'); await notasCompletas(page.locator('#root'), 'Pedidos Online');
    const orden = await aceptar(page, token, id);
    const g = notasGuardadas(orden); expect(g.map((x) => x.n).sort(), 'notas en la orden').toEqual([N1, N2].sort()); expect(new Set(g.map((x) => x.p)).size, 'mismo producto').toBe(1); expect(g.reduce((s, x) => s + Number(x.s), 0), 'el precio no cambia').toBe(prod.price * 2);
    await expect.poll(() => comandas(orden).length, { timeout: 20000 }).toBeGreaterThanOrEqual(2); revisarComandas(orden, 2); const antes = comandas(orden).length;
    const re1 = await api(page, 'POST', '/admin/printers/reprint', token, { order_id: orden, printer_id: P58, type: 'kitchen' }); expect(re1.status, re1.text.slice(0, 200)).toBeLessThan(300);
    await expect.poll(() => comandas(orden).length).toBeGreaterThan(antes); revisarComandas(orden, antes + 1);
    await expect(p.getByText(/Pedido aceptado\./)).toBeVisible({ timeout: 75000 }); await notasCompletas(p.locator('[data-bw-sheet]'), 'seguimiento aceptado'); await shot(p, F, '11_seguimiento');
    await goto(p, `/carta/${SANDBOX_SLUG}/pedido/${id}`); await notasCompletas(p.locator('#root'), 'seguimiento recargado');
    await esperarCupoGuarda('kds'); await page.setViewportSize({ width: 1920, height: 1080 }); await goto(page, '/kds'); const t = page.getByTestId('kds-ticket').filter({ hasText: re(quien) }); await notasCompletas(t, 'KDS'); await shot(page, F, '12_kds');
    await page.setViewportSize({ width: 1366, height: 768 }); await goto(page, '/restaurant'); await page.getByRole('button', { name: 'Mostrador' }).click(); const caja = page.locator('div').filter({ hasText: re(quien) }).filter({ has: page.getByTestId('nota-producto') }).last();
    await notasCompletas(page.locator('#root'), 'tarjeta de caja'); await shot(page, F, '13_caja'); await caja.getByText(re(quien)).first().click(); await page.waitForTimeout(1200);
    await notasCompletas(page.locator('div.fixed').filter({ has: page.getByTestId('nota-producto') }).last(), 'detalle de la orden'); await shot(page, F, '14_detalle');
    expect(errores).toEqual([]);
  } finally { limpiar(); await ctx.close(); }
});

test('F35 delivery a 1536 px y pedido sin notas igual que siempre', async ({ page, browser, violations }) => {
  test.setTimeout(240_000); const menu = await menuPublico(page); test.skip(menu.cartaSettings.diseno !== 'B', 'carta de siempre');
  const prod = simple(menu); const quien = `${MARK}F35D-${Date.now().toString(36)}`; impresoras(); const { ctx, p, errores } = await cliente(browser, violations, 1536, 730);
  try {
    const token = await loginPanel(page, creds().admin);
    await abrirCarta(p, prod.name); await agregarConNota(p, prod.name, N1); await agregarConNota(p, prod.name, ATAQUE); await abrirPedido(p);
    const a = await enviar(p, quien, 'delivery', re((menu.cartaSettings.paymentMethodsDelivery?.[0] ?? menu.cartaSettings.paymentMethods[0]).name)); const orden = await aceptar(page, token, a.id); expect(notasGuardadas(orden).map((x) => x.n).sort()).toEqual([N1, N2].sort());
    await expect.poll(() => comandas(orden).length, { timeout: 20000 }).toBeGreaterThanOrEqual(2); revisarComandas(orden, 2);
    await page.setViewportSize({ width: 1366, height: 768 }); await goto(page, '/restaurant'); await page.getByRole('button', { name: 'Delivery' }).first().click(); await notasCompletas(page.locator('#root'), 'tarjeta delivery'); await shot(page, F, '20_delivery');
    await ctx.clearCookies(); await p.evaluate(() => localStorage.clear()); await abrirCarta(p, prod.name); // sin notas
    const mas = p.locator('#root article').filter({ hasText: re(prod.name) }).first().getByRole('button', { name: /^Agregar/ }); await mas.click(); await p.waitForTimeout(300); await mas.last().click(); await abrirPedido(p);
    const b = await enviar(p, `${quien}S`, 'retiro', /efectivo/i); expect(b.wa).not.toContain('Nota:'); expect(b.cuerpo.items, 'mismo cuerpo de siempre').toEqual([{ productId: prod.id, name: prod.name, price: prod.price, quantity: 2 }]);
    const o2 = await aceptar(page, token, b.id); expect(notasGuardadas(o2).map((x) => [x.n, x.q])).toEqual([[null, 2]]); await expect.poll(() => comandas(o2).length, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
    for (const c of comandas(o2)) { expect(c.t).not.toContain('NOTA'); expect(c.t).not.toContain('\x1d\x21\x01'); }
    expect(errores).toEqual([]);
  } finally { limpiar(); await ctx.close(); }
});

test('F35 nota en la app del mesero y nota de mas de 140 rechazada', async ({ page, browser, violations }) => {
  test.setTimeout(240_000); const menu = await menuPublico(page); test.skip(menu.cartaSettings.diseno !== 'B', 'carta de siempre');
  const prod = simple(menu); const quien = `${MARK}F35M-${Date.now().toString(36)}`; const c = creds(); const token = await loginPanel(page, c.admin);
  const mesa = JSON.parse(psql(`SELECT json_build_object('id', t.id, 'n', t.number) FROM tables t WHERE t."tenantId" = '${TA}' AND t.status = 'AVAILABLE' AND t."currentOrderId" IS NULL AND (SELECT count(*) FROM tables x WHERE x."tenantId" = t."tenantId" AND x.number = t.number) = 1 ORDER BY t.number LIMIT 1`));
  const pedir = async (notes: string) => { await pausaApi(); return page.request.post('/api/public/orders', { data: { tenantSlug: SANDBOX_SLUG, orderType: 'mostrador', tableNumber: mesa.n, tableId: mesa.id, customerName: quien, customerPhone: '+56900003535', items: [{ productId: prod.id, name: prod.name, price: prod.price, quantity: 1, notes }, { productId: prod.id, name: prod.name, price: prod.price, quantity: 1, notes: ATAQUE }] } }); };
  const larga = await pedir('a'.repeat(141)); expect(larga.status()).toBe(400); expect((await larga.json()).code).toBe('ITEM_NOTE_TOO_LONG');
  const r = await pedir(N1); const j = await r.json(); expect(r.status(), JSON.stringify(j)).toBeLessThan(300); await aceptar(page, token, j.orderId);
  const { ctx, p } = await cliente(browser, violations, 390, 844);
  try {
    await goto(p, `/mesero/login?tenant=${SANDBOX_SLUG}`); await p.getByRole('button', { name: c.mesero.name }).click(); await expect(p.getByText('Ingresa tu PIN')).toBeVisible(); for (const d of c.mesero.pin) await p.getByRole('button', { name: d, exact: true }).click();
    await p.waitForURL((u) => u.pathname === '/mesero', { timeout: 20000 }); await expect(p.getByText('Libres').first()).toBeVisible({ timeout: 20000 });
    const ped = p.getByRole('button', { name: /Pedidos|Activos|Órdenes/ }).first(); await ped.click(); await notasCompletas(p.locator('#root'), 'mesero: pedidos activos'); await shot(p, F, '30_mesero_activos');
    await p.getByRole('button').filter({ has: p.getByTestId('nota-producto').filter({ hasText: N2 }) }).first().click(); await p.waitForTimeout(1500); await notasCompletas(p.locator('#root'), 'mesero: pedido de la mesa'); await shot(p, F, '31_mesero_pedido');
  } finally { await ctx.close(); }
});

test('F35 Mercado Pago simulado: la nota sigue al volver del pago y llega a la comanda', async ({ page, browser, violations }) => {
  test.setTimeout(300_000); const menu = await menuPublico(page); test.skip(menu.cartaSettings.diseno !== 'B' || process.env.E2E_MP !== '1', 'carta nueva con MP simulado');
  const prod = simple(menu); const quien = `${MARK}F35P-${Date.now().toString(36)}`; await loginPanel(page, creds().admin); impresoras(); let conectado = false; const { ctx, p, errores } = await cliente(browser, violations, 390, 844);
  try {
    await goto(page, '/settings/pagos'); await page.getByRole('button', { name: 'Conectar Mercado Pago' }).click(); await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 45000 }); conectado = true;
    await abrirCarta(p, prod.name); await agregarConNota(p, prod.name, N1); await agregarConNota(p, prod.name, ATAQUE); await abrirPedido(p); const { id } = await enviar(p, quien, 'retiro', /Mercado Pago/);
    await expect(p.getByText(/Total a pagar/)).toBeVisible({ timeout: 45000 }); await notasCompletas(p.locator('[data-bw-sheet]'), 'antes de pagar');
    const [pop] = await Promise.all([ctx.waitForEvent('page'), p.getByRole('button', { name: /^Pagar con Mercado Pago$/ }).click()]); await pop.getByRole('button', { name: 'Aprobar pago' }).click({ timeout: 45000 }); await expect(pop.locator('#resultado')).toBeVisible(); await pop.close();
    await expect(p.getByText(/Pago recibido con Mercado Pago/)).toBeVisible({ timeout: 75000 }); await notasCompletas(p.locator('[data-bw-sheet]'), 'al volver del pago'); await shot(p, F, '40_mp_pagado');
    await goto(p, `/carta/${SANDBOX_SLUG}/pedido/${id}`); await notasCompletas(p.locator('#root'), 'seguimiento tras pagar');
    const orden = psql(`SELECT "orderId" FROM qr_pending_orders WHERE id = '${id}'`); expect(notasGuardadas(orden).map((x) => x.n).sort()).toEqual([N1, N2].sort()); await expect.poll(() => comandas(orden).length, { timeout: 20000 }).toBeGreaterThanOrEqual(2); revisarComandas(orden, 2); expect(errores).toEqual([]);
  } finally { if (conectado) { await goto(page, '/settings/pagos'); await page.getByRole('button', { name: 'Desconectar' }).click(); await page.getByRole('button', { name: 'Desconectar' }).last().click(); await expect(page.getByRole('button', { name: 'Conectar Mercado Pago' })).toBeVisible(); } limpiar(); await ctx.close(); }
});
