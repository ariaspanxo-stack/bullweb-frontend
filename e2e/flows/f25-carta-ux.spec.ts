// F25 (antes F23 de LOTE-UX1-CARTA, renombrado en INTEGRACION-1218, solo bullweb_test): carta del comensal en celular.
// #1 el teclado no tapa el campo Telefono (390x470 y 360x420, enfocando antes y despues de achicar el alto visible);
// #3/#4 ningun aviso tapa ni bloquea los botones Agregar y Confirmar; #5 el encabezado del seguimiento sigue el estado del pedido.
import { test, expect, shot, goto, loginPanel, api, creds, guardContext } from '../lib/base';
import { assertFlow, currentEnv, puerto, MARK, SANDBOX_SLUG, SANDBOX_TENANT_ID, loadEnvFile } from '../lib/guard';
import type { Browser, Locator, Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const F = 'F25';
test.beforeAll(() => assertFlow(F));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const medidas: Record<string, unknown>[] = [];
const OUT = resolve(process.cwd(), '..', '_auditoria', 'evidencia', 'lote_ux1_carta');

function sql(q: string): string[] {
  const env = loadEnvFile();
  const r = spawnSync(`${env.E2E_PG_BIN}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

async function movil(browser: Browser, violations: string[], w: number, h: number) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block' });
  await guardContext(ctx, violations);
  return { ctx, p: await ctx.newPage() };
}

/** El centro del elemento lo recibe el propio elemento (nada encima) y cae dentro del alto visible. */
async function libre(loc: Locator) {
  return loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), alto: Math.round(r.height), ancho: Math.round(r.width), vh: Math.round(vh), visible: r.top >= 0 && r.bottom <= vh, encima: !!top && (top === el || el.contains(top)) };
  });
}

async function productos(page: Page) {
  const menu = (await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json()).data;
  const todos = menu.categories.flatMap((x: any) => x.products ?? []).filter((p: any) => p.available);
  const simple = todos.find((p: any) => !(p.modifierGroups ?? []).some((g: any) => g.required || g.minSelect > 0));
  const conObligatorio = todos.find((p: any) => (p.modifierGroups ?? []).some((g: any) => g.required));
  return { simple, conObligatorio };
}

async function alCarro(p: Page, prod: any) {
  await p.getByPlaceholder('Buscar en el menú...').fill(prod.name);
  await p.getByRole('button', { name: new RegExp(`^Agregar ${esc(prod.name)}$`, 'i') }).first().click();
  const agregar = p.getByRole('button', { name: /^Agregar \$/ });
  if (await agregar.isVisible().catch(() => false)) await agregar.click();
  await p.getByPlaceholder('Buscar en el menú...').fill('');
}

async function hastaDatos(p: Page, prod: any, entrega: RegExp) {
  await goto(p, `/carta/${SANDBOX_SLUG}`);
  await alCarro(p, prod);
  await p.getByRole('button', { name: 'Ver pedido' }).click();
  await p.getByRole('button', { name: /Elegir forma de entrega/ }).click();
  await p.getByRole('button', { name: entrega }).click();
  await p.getByPlaceholder('¿Cómo te llamamos?').fill(`${MARK}F25-${Date.now().toString(36)}`);
}

test('F25 #1 teclado: el campo Telefono queda a la vista a 390x470 y 360x420', async ({ page, browser, violations }) => {
  test.skip(currentEnv() !== 'local', 'solo local');
  test.setTimeout(240_000);
  const { simple } = await productos(page);
  for (const [w, h, alto] of [[390, 470, 844], [360, 420, 780]] as const) {
    for (const modo of ['enfoca_y_achica', 'achica_y_enfoca'] as const) {
      for (const entrega of [/Retiro en mostrador/, /Te lo llevamos a tu domicilio/]) {
        const { ctx, p } = await movil(browser, violations, w, alto);
        await hastaDatos(p, simple, entrega);
        const fono = p.getByPlaceholder('+56 9 1234 5678');
        if (modo === 'achica_y_enfoca') { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(300); await fono.tap(); }
        else { await fono.tap(); await p.setViewportSize({ width: w, height: h }); }
        await p.waitForTimeout(900);
        await p.keyboard.type('9');
        const m = { caso: `teclado_${w}x${h}_${modo}_${String(entrega).includes('Retiro') ? 'retiro' : 'delivery'}`, ...(await libre(fono)), enfocado: await fono.evaluate((el) => el === document.activeElement), pie: await libre(p.getByRole('button', { name: /Ir a pagar/ })) };
        medidas.push(m);
        await shot(p, F, m.caso);
        expect(m.enfocado, `${m.caso}: el campo sigue enfocado`).toBe(true);
        expect(m.visible, `${m.caso}: el campo cae dentro del alto visible ${JSON.stringify(m)}`).toBe(true);
        expect(m.encima, `${m.caso}: nada tapa el campo (pie fijo) ${JSON.stringify(m)}`).toBe(true);
        expect((m.pie as any).encima && (m.pie as any).visible, `${m.caso}: el pie Ir a pagar sigue a la vista y usable`).toBe(true);
        await ctx.close();
      }
    }
  }
});

test('F25 #3/#4 avisos: nada tapa ni bloquea Agregar ni Confirmar', async ({ page, browser, violations }) => {
  test.skip(currentEnv() !== 'local', 'solo local');
  test.setTimeout(240_000);
  const { simple, conObligatorio } = await productos(page);
  expect(conObligatorio, 'producto con grupo obligatorio en el sandbox').toBeTruthy();
  for (const [w, h] of [[390, 844], [360, 640]] as const) {
    const { ctx, p } = await movil(browser, violations, w, h);
    await goto(p, `/carta/${SANDBOX_SLUG}`);
    await alCarro(p, simple); // con un item en el carro la barra flotante esta visible
    await p.getByPlaceholder('Buscar en el menú...').fill(conObligatorio.name);
    await p.getByRole('button', { name: new RegExp(`^Agregar ${esc(conObligatorio.name)}$`, 'i') }).first().click();
    const agregar = p.getByRole('button', { name: /^Agregar \$/ });
    await expect(agregar).toBeVisible();
    await agregar.scrollIntoViewIfNeeded();
    const antes = await libre(agregar);
    await agregar.click();
    const aviso = p.getByTestId('modal-aviso-obligatorio');
    await expect(aviso).toBeVisible();
    await p.waitForTimeout(700); // scroll suave al grupo que falta
    const grupo = p.locator(`[id^="bw-grupo-"]`).first();
    const grupoVisible = await grupo.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top < window.innerHeight && r.bottom > 0; });
    await agregar.scrollIntoViewIfNeeded();
    const conAviso = await libre(agregar);
    const avisoRect = await aviso.boundingBox();
    const btnRect = await agregar.boundingBox();
    const solapa = !!avisoRect && !!btnRect && avisoRect.y < btnRect.y + btnRect.height && avisoRect.y + avisoRect.height > btnRect.y && avisoRect.x < btnRect.x + btnRect.width && avisoRect.x + avisoRect.width > btnRect.x;
    await shot(p, F, `aviso_obligatorio_${w}x${h}`);
    const m = { caso: `agregar_${w}x${h}`, antes, conAviso, solapa, grupoVisible, barraFlotanteVisible: await p.getByRole('button', { name: 'Ver pedido', exact: true }).isVisible().catch(() => false) };
    medidas.push(m);
    expect(conAviso.encima, `${m.caso}: nada tapa Agregar con el aviso ${JSON.stringify(m)}`).toBe(true);
    expect(solapa, `${m.caso}: el aviso no se monta sobre Agregar`).toBe(false);
    expect(conAviso.alto, `${m.caso}: Agregar en una linea (no aplastado)`).toBeLessThanOrEqual(60);
    expect(conAviso.ancho, `${m.caso}: Agregar conserva su ancho`).toBeGreaterThanOrEqual(antes.ancho - 2);
    expect(m.barraFlotanteVisible, `${m.caso}: la barra del carro no se monta sobre el detalle`).toBe(false);
    expect(grupoVisible, `${m.caso}: el aviso lleva al grupo que falta`).toBe(true);
    // elegir la opcion: el aviso se va solo y Agregar funciona
    for (const g of conObligatorio.modifierGroups.filter((x: any) => x.required)) {
      await p.locator(`#bw-grupo-${g.id}`).getByRole('button').first().click();
    }
    await expect(aviso).toHaveCount(0);
    await agregar.click();
    await expect(p.getByText(/Ver pedido · 2 ítems/)).toBeVisible();
    // Confirmar: sin metodo, el motivo va arriba y legible; con metodo, el boton recibe el clic
    await p.getByRole('button', { name: 'Ver pedido', exact: true }).click();
    await p.getByRole('button', { name: /Elegir forma de entrega/ }).click();
    await p.getByRole('button', { name: /Retiro en mostrador/ }).click();
    await p.getByPlaceholder('¿Cómo te llamamos?').fill(`${MARK}F25av-${Date.now().toString(36)}`);
    await p.getByPlaceholder('+56 9 1234 5678').fill(`+56 9 0023 ${String(Date.now()).slice(-4)}`);
    await p.getByRole('button', { name: /Ir a pagar/ }).click();
    const confirmar = p.getByTestId('carta-confirmar');
    const motivo = p.getByTestId('carta-confirmar-motivo');
    await expect(confirmar).toBeDisabled();
    await expect(motivo).toBeVisible();
    await confirmar.scrollIntoViewIfNeeded();
    const estilo = await confirmar.evaluate((el) => { const c = getComputedStyle(el); return { color: c.color, fondo: c.backgroundColor }; });
    const mr = await motivo.boundingBox(); const cr = await confirmar.boundingBox();
    const motivoArriba = !!mr && !!cr && mr.y + mr.height <= cr.y + 1;
    await shot(p, F, `confirmar_deshabilitado_${w}x${h}`);
    await p.getByRole('button', { name: /Transferencia/ }).last().click();
    await expect(motivo).toHaveCount(0);
    await expect(confirmar).toBeEnabled();
    await confirmar.scrollIntoViewIfNeeded();
    const conf = await libre(confirmar);
    medidas.push({ caso: `confirmar_${w}x${h}`, estilo, motivoArriba, conf });
    expect(motivoArriba, 'el motivo va arriba del boton, sin taparlo').toBe(true);
    expect(estilo.fondo, 'deshabilitado sin el gris claro de antes').not.toBe('rgb(209, 213, 219)');
    expect(conf.encima, `confirmar_${w}x${h}: nada tapa Confirmar ${JSON.stringify(conf)}`).toBe(true);
    const resp = p.waitForResponse((r) => r.url().includes('/api/public/orders') && r.request().method() === 'POST');
    await confirmar.click();
    expect((await resp).status(), 'el clic en Confirmar envia el pedido').toBeLessThan(300);
    await ctx.close();
  }
});

test('F25 #5 encabezado del seguimiento: enviado, aceptado, listo, entregado y rechazado', async ({ page, browser, violations }) => {
  test.skip(currentEnv() !== 'local', 'solo local');
  test.setTimeout(300_000);
  const token = await loginPanel(page, creds().admin);
  const { simple } = await productos(page);
  const pedir = async (p: Page) => {
    await hastaDatos(p, simple, /Retiro en mostrador/);
    await p.getByPlaceholder('+56 9 1234 5678').fill(`+56 9 0023 ${String(Date.now()).slice(-4)}`);
    await p.getByRole('button', { name: /Ir a pagar/ }).click();
    await p.getByRole('button', { name: /Transferencia/ }).last().click();
    const resp = p.waitForResponse((r) => r.url().includes('/api/public/orders') && r.request().method() === 'POST');
    await p.getByTestId('carta-confirmar').click();
    const body = await (await resp).json();
    return String(body.orderId);
  };
  const enc = (p: Page) => p.getByTestId('seguimiento-encabezado');
  const espera = async (p: Page, estado: string, titulo: RegExp, foto: string) => {
    await expect(enc(p)).toHaveAttribute('data-estado', estado, { timeout: 25_000 });
    await expect(enc(p).getByRole('heading')).toHaveText(titulo);
    await shot(p, F, foto);
    medidas.push({ caso: `encabezado_${foto}`, estado, titulo: await enc(p).getByRole('heading').innerText(), detalle: await enc(p).locator('p').innerText() });
  };
  const { ctx, p } = await movil(browser, violations, 390, 844);
  const qr1 = await pedir(p);
  await espera(p, 'PENDING', /Pedido enviado/, 'enc_1_enviado');
  const acc = await api(page, 'POST', `/qr-orders/${qr1}/accept`, token, { estimatedMinutes: 15 });
  expect(acc.status).toBeLessThan(300);
  await espera(p, 'ACCEPTED', /Pedido aceptado/, 'enc_2_aceptado');
  const orderId = sql(`SELECT "orderId" FROM qr_pending_orders WHERE id='${qr1}'`)[0];
  const det = await api(page, 'GET', `/pos/orders/${orderId}`, token);
  const items = (det.data?.order_items ?? det.data?.items ?? det.data?.order?.order_items ?? []) as any[];
  expect(items.length, 'items del pedido').toBeGreaterThan(0);
  for (const it of items) { const r = await api(page, 'PATCH', `/pos/orders/${orderId}/items/${it.id}/status`, token, { status: 'READY' }); expect(r.status).toBeLessThan(300); }
  await espera(p, 'READY', /Tu pedido está listo/, 'enc_3_listo');
  // la pagina de seguimiento por enlace muestra el mismo encabezado
  const link = await ctx.newPage();
  await goto(link, `/carta/${SANDBOX_SLUG}/pedido/${qr1}`);
  await espera(link, 'READY', /Tu pedido está listo/, 'enc_3b_enlace_listo');
  await link.close();
  sql(`UPDATE orders SET status = 'DELIVERED' WHERE id = '${orderId}' AND "tenantId" = '${SANDBOX_TENANT_ID}'`);
  await espera(p, 'DELIVERED', /Pedido entregado/, 'enc_4_entregado');
  await ctx.close();
  const b = await movil(browser, violations, 390, 844);
  const qr2 = await pedir(b.p);
  await espera(b.p, 'PENDING', /Pedido enviado/, 'enc_5_enviado');
  const rej = await api(page, 'POST', `/qr-orders/${qr2}/reject`, token, { reason: `${MARK}F25 rechazo` });
  expect(rej.status).toBeLessThan(300);
  await espera(b.p, 'REJECTED', /Pedido rechazado/, 'enc_6_rechazado');
  await b.ctx.close();
});

test.afterAll(() => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, `f23_medidas_${Date.now()}.json`), JSON.stringify(medidas, null, 2));
});
