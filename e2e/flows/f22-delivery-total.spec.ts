// F22 (HOTFIX-UX1-2, solo bullweb_test): total de delivery con envio, de punta a punta.
// Por escenario (envio FIJO o TRAMOS, pago Transferencia o Mercado Pago simulado) compara lo que ve el comensal a 390 px,
// lo que guarda el pedido y la orden, lo que se manda a Mercado Pago, lo que muestran el panel, el recibo y el seguimiento.
// E22_ESPERA=fix exige ademas el desglose Productos / Envio / Total en la carta; sin la variable solo diagnostica.
import { test, expect, shot, goto, loginPanel, api, creds, guardContext } from '../lib/base';
import { assertFlow, currentEnv, puerto, MARK, SANDBOX_SLUG, SANDBOX_TENANT_ID, loadEnvFile } from '../lib/guard';
import type { Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const F = 'F22';
test.beforeAll(() => assertFlow(F));
const ESPERA_FIX = process.env.E22_ESPERA === 'fix';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pesos = (s: string | null | undefined) => { const m = String(s ?? '').match(/\$\s?([\d.]+)/); return m ? Number(m[1].replace(/\./g, '')) : null; };

function sql(q: string): string[] {
  const env = loadEnvFile();
  const r = spawnSync(`${env.E2E_PG_BIN}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

type Fila = Record<string, unknown>;
const tabla: Fila[] = [];

async function carta(cli: Page, esc390: string, prod: any, direccion: string, metodo: RegExp, cupon?: string) {
  await goto(cli, `/carta/${SANDBOX_SLUG}`);
  await cli.getByPlaceholder('Buscar en el menú...').fill(prod.name);
  await cli.getByRole('button', { name: new RegExp(`^Agregar ${esc(prod.name)}$`, 'i') }).first().click();
  const agregar = cli.getByRole('button', { name: /^Agregar \$/ });
  if (await agregar.isVisible().catch(() => false)) await agregar.click();
  await cli.getByRole('button', { name: 'Ver pedido' }).click();
  await cli.getByRole('button', { name: /Elegir forma de entrega/ }).click();
  await cli.getByRole('button', { name: /Te lo llevamos a tu domicilio/ }).click();
  await cli.getByPlaceholder('¿Cómo te llamamos?').fill(`${MARK}F22-${esc390}-${Date.now().toString(36)}`);
  await cli.getByPlaceholder('+56 9 1234 5678').fill(`+56 9 0022 ${String(Date.now()).slice(-4)}`);
  await cli.getByPlaceholder('Calle, número, piso, referencias...').fill(direccion);
  await cli.getByPlaceholder('Chillán, Santiago, Concepción...').fill('Chillan');
  await cli.getByPlaceholder('Chillán, Santiago, Concepción...').blur();
  await cli.waitForTimeout(1500);
  await cli.getByRole('button', { name: /Ir a pagar/ }).click();
  let cuponAplicado = false;
  if (cupon && await cli.getByLabel('Código de cupón').isVisible().catch(() => false)) {
    cuponAplicado = true;
    await cli.getByLabel('Código de cupón').fill(cupon);
    await cli.getByRole('button', { name: 'Aplicar' }).click();
    await expect(cli.getByText(/Cupón .*-\$/).first()).toBeVisible(); // el desglose de delivery repite la linea del cupon
  }
  await cli.getByRole('button', { name: metodo }).last().click();
  await cli.waitForTimeout(400);
  await shot(cli, F, `${esc390}_pago`);
  const pago = cli.locator('[data-testid="carta-pago-total"]');
  const visto = {
    total_a_pagar: pesos(await (await pago.count() ? pago : cli.getByText('Total a pagar').locator('..')).first().innerText()),
    boton: pesos(await cli.getByRole('button', { name: /Confirmar pedido/ }).innerText()),
    cupon_en_carta: cupon ? cuponAplicado : null,
    mp_texto: (await cli.getByRole('button', { name: /Pagar con Mercado Pago/ }).innerText()).replace(/\s+/g, ' '), // LOTE-POST-CADENA
    desglose: await cli.locator('[data-testid="carta-pago-desglose"]').count() ? (await cli.locator('[data-testid="carta-pago-desglose"]').innerText()).replace(/\s+/g, ' ') : null,
  };
  const resp = cli.waitForResponse((r) => r.url().includes('/api/public/orders') && r.request().method() === 'POST');
  await cli.getByRole('button', { name: /Confirmar pedido/ }).click();
  const r = await resp;
  const body = await r.json();
  expect(r.status(), `POST /public/orders ${JSON.stringify(body).slice(0, 200)}`).toBeLessThan(300);
  return { qrId: String(body.orderId), visto };
}

test('F22 total de delivery con envio: carta, pedido, Mercado Pago, panel, recibo y seguimiento (FIJO y TRAMOS)', async ({ page, browser, violations }) => {
  test.skip(currentEnv() !== 'local' || process.env.E2E_MP !== '1', 'solo local con MP simulado');
  test.setTimeout(420_000);
  const c = creds();
  const token = await loginPanel(page, c.admin);
  const movil = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block' });
  await guardContext(movil, violations);
  let tramos = false; let mpConectado = false; let cuponId = '';
  try {
    const menu = (await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json()).data;
    const prod = menu.categories.flatMap((x: any) => x.products ?? []).find((p: any) => p.available && !(p.modifierGroups ?? []).some((g: any) => g.required || g.minSelect > 0));
    expect(prod, 'producto simple').toBeTruthy();

    await goto(page, '/settings/pagos');
    const conectar = page.getByRole('button', { name: 'Conectar Mercado Pago' });
    await expect(conectar.or(page.getByText('Conectado', { exact: true }))).toBeVisible({ timeout: 30000 });
    if (await conectar.isVisible()) { await conectar.click(); await page.waitForURL(/\/settings\/pagos/, { timeout: 30000 }); await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30000 }); }
    mpConectado = true;

    const escenarios = [
      { id: 'fijo_transf', modo: 'FIJO', metodo: /Transferencia/, dir: 'Avenida Libertad 100' },
      { id: 'fijo_mp', modo: 'FIJO', metodo: /Pagar con Mercado Pago/, dir: 'Avenida Libertad 100' },
      { id: 'tramos_transf', modo: 'TRAMOS', metodo: /Transferencia/, dir: 'Calle T314-C 100' },
      { id: 'tramos_mp', modo: 'TRAMOS', metodo: /Pagar con Mercado Pago/, dir: 'Calle T314-C 100' },
      { id: 'tramos_cupon', modo: 'TRAMOS', metodo: /Transferencia/, dir: 'Calle T314-C 100', cupon: true },
    ];
    for (const e of escenarios) {
      if (e.modo === 'TRAMOS' && !tramos) {
        const o = await api(page, 'POST', '/delivery-zones/origen', token, { direccion: 'Local T314-L 1, Chillan' });
        expect(o.status, 'origen').toBe(200);
        const s = await api(page, 'PUT', '/delivery-zones', token, { modo_envio: 'TRAMOS', envio_gratis_desde: null, radio_maximo: null, tramos: [
          { km_hasta: 2, costo: 1500, pedido_minimo: null }, { km_hasta: 5, costo: 2500, pedido_minimo: null }, { km_hasta: 8, costo: 3500, pedido_minimo: null }] });
        expect(s.status, 'tramos').toBe(200);
        tramos = true;
      }
      let codigo: string | undefined;
      if ((e as any).cupon) {
        codigo = `E2EPWF22${Date.now().toString(36).toUpperCase()}`.slice(0, 20);
        sql(`INSERT INTO coupons ("tenantId", code, type, value, "isActive") VALUES ('${SANDBOX_TENANT_ID}', '${codigo}', 'FIXED', 1000, true)`);
      }
      const cli = await movil.newPage();
      const { qrId, visto } = await carta(cli, e.id, prod, e.dir, e.metodo, codigo);
      const acc = await api(page, 'POST', `/qr-orders/${qrId}/accept`, token, { estimatedMinutes: 30 });
      expect(acc.status, `aceptar ${e.id} ${acc.text.slice(0, 200)}`).toBeLessThan(300);
      let mp: any = null;
      if (/Mercado/.test(String(e.metodo))) {
        await cli.waitForTimeout(800);
        const pay = await page.request.post(`/api/public/mp/qr-orders/${qrId}/pay`, { data: {} });
        const pj = await pay.json();
        const url = String(pj.data?.checkoutUrl ?? '');
        const simId = url.split('/checkout/')[1];
        const simOrder = simId ? await (await page.request.get(`http://127.0.0.1:${puerto(4399)}/_sim/orders/${simId}`)).json().catch(() => null) : null;
        mp = { monto_intento: pj.data?.amount ?? null, sim_total: simOrder?.total_amount ?? null, sim_items: (simOrder?.items ?? []).map((i: any) => `${i.title}=${i.unit_price}`).join(' + ') };
        const pop = await movil.newPage();
        await pop.goto(url);
        await pop.getByRole('button', { name: 'Aprobar pago' }).click();
        await pop.close();
        await expect.poll(() => sql(`SELECT status FROM qr_pending_orders WHERE id='${qrId}'`)[0], { timeout: 45000 }).toBe('CONFIRMED');
      }
      const [q] = sql(`SELECT q.total, q.delivery_fee, q.coupon_discount, q."orderId", o.subtotal, o."deliveryFee", o.total, o.discount FROM qr_pending_orders q LEFT JOIN orders o ON o.id::text = q."orderId" WHERE q.id = '${qrId}'`);
      const [qTotal, qFee, qCup, orderId, oSub, oFee, oTotal, oDesc] = q.split('|');
      const panel = await api(page, 'GET', `/pos/orders/${orderId}`, token);
      const recibo = await (await page.request.get(`/api/public/receipt/${orderId}`)).json().catch(() => null);
      const estado = await (await page.request.get(`/api/public/qr-orders/${qrId}/status`)).json().catch(() => null);
      const tickets = sql(`SELECT count(*) FROM print_jobs WHERE "tenantId"='${SANDBOX_TENANT_ID}' AND payload LIKE '%${orderId}%'`)[0];
      await cli.waitForTimeout(11000); // un ciclo de polling del seguimiento
      await shot(cli, F, `${e.id}_seguimiento`);
      const seg = (await cli.locator('body').innerText()).replace(/\s+/g, ' ');
      const fila = {
        escenario: e.id,
        carta_total_a_pagar: visto.total_a_pagar, carta_boton: visto.boton, carta_desglose: visto.desglose,
        qr_total: Number(qTotal), qr_delivery_fee: Number(qFee), qr_cupon: Number(qCup || 0),
        orden_subtotal: Number(oSub), orden_envio: Number(oFee), orden_total: Number(oTotal), orden_descuento: Number(oDesc || 0),
        mp_intento: mp?.monto_intento ?? '-', mp_simulador: mp?.sim_total ?? '-', mp_items: mp?.sim_items ?? '-',
        panel_total: panel.data?.total ?? panel.data?.order?.total ?? null, panel_envio: panel.data?.deliveryFee ?? panel.data?.order?.deliveryFee ?? null,
        recibo_total: recibo?.data?.total ?? null, recibo_envio: recibo?.data?.deliveryFee ?? null,
        seguimiento_total: estado?.data?.total ?? null, seguimiento_envio: estado?.data?.deliveryFee ?? null,
        seguimiento_texto_monto: pesos((seg.match(/Total[^$]{0,30}\$[\d.]+/) ?? [])[0]),
        print_jobs: Number(tickets),
      };
      tabla.push(fila);
      test.info().annotations.push({ type: 'observacion', description: JSON.stringify(fila) });
      const esperado = Number(oTotal);
      expect(Number(oSub) - Number(oDesc || 0) + Number(oFee), `${e.id}: orden total = subtotal - descuento + envio`).toBe(esperado);
      if (mp) { expect(Number(mp.monto_intento), `${e.id}: MP cobra el total de la orden`).toBe(esperado); expect(Number(mp.sim_total)).toBe(esperado); }
      if (ESPERA_FIX) {
        expect(visto.boton, `${e.id}: boton Confirmar con envio`).toBe(esperado);
        expect(visto.total_a_pagar, `${e.id}: Total a pagar con envio`).toBe(esperado);
        const clp = (n: number) => '\\$' + n.toLocaleString('es-CL').replace(/\./g, '\\.');
        expect(visto.mp_texto, `${e.id}: texto de Mercado Pago con el envio calculado`).toMatch(new RegExp(`Pagas ${clp(esperado)} \\(incluye envío ${clp(Number(oFee))}\\)$`));
        expect(visto.desglose ?? '', `${e.id}: desglose`).toMatch(/Productos.*Envío.*Total/);
      }
      await cli.close();
      if (codigo) sql(`DELETE FROM coupons WHERE "tenantId"='${SANDBOX_TENANT_ID}' AND code='${codigo}'`);
    }
    if (ESPERA_FIX) { // LOTE-POST-CADENA: direccion que no se puede ubicar = envio sin calcular: el texto anterior
      const cli = await movil.newPage();
      const { visto } = await carta(cli, 'sin_cotizar', prod, 'Calle T314-X 100', /Transferencia/);
      expect(visto.mp_texto, 'sin envio calculado').toMatch(/El local confirma el costo de envío y luego pagas$/);
      await cli.close();
    }
  } finally {
    if (tramos) await api(page, 'PUT', '/delivery-zones', token, { modo_envio: 'FIJO', envio_gratis_desde: null, radio_maximo: null, tramos: [] }).catch(() => null);
    if (mpConectado) await api(page, 'POST', '/payments/mp/disconnect', token, {}).catch(() => null);
    const out = resolve(process.cwd(), '..', '_auditoria', 'evidencia', 'hotfix_ux1_2');
    mkdirSync(out, { recursive: true });
    writeFileSync(resolve(out, `f22_${ESPERA_FIX ? 'fix' : 'diagnostico'}.json`), JSON.stringify(tabla, null, 2));
    await movil.close();
  }
});

// Retiro y mesa no cambian: Total a pagar y boton = productos, sin desglose. Ademas deja escaneos de mesa y un llamado al mesero
// (carta_analytics scan, qr_scans, admin_notifications table_request) que limpieza.sql debe borrar por el T0 del montaje.
test('F22 retiro y mesa sin cambio; escaneo y llamado de mesa para la limpieza por T0', async ({ page, browser, violations }) => {
  test.skip(currentEnv() !== 'local', 'solo local');
  test.setTimeout(240_000);
  const movil = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block' });
  await guardContext(movil, violations);
  const filas: Fila[] = [];
  try {
    const menu = (await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json()).data;
    const prod = menu.categories.flatMap((x: any) => x.products ?? []).find((p: any) => p.available && !(p.modifierGroups ?? []).some((g: any) => g.required || g.minSelect > 0));
    let mesa = ''; let tableId = '';
    for (const n of ['1', '2', '3', '4', '5', '10']) {
      const r = await page.request.get(`/api/public/table?slug=${SANDBOX_SLUG}&mesa=${n}`);
      if (r.ok()) { const j = await r.json(); tableId = j.data?.table?.id ?? j.data?.choices?.[0]?.id ?? ''; mesa = tableId ? `mesaId=${tableId}` : `mesa=${n}`; break; }
    }
    expect(mesa, 'mesa del sandbox').toBeTruthy();
    const antes = sql(`SELECT (SELECT count(*) FROM carta_analytics WHERE "tenantId"='${SANDBOX_TENANT_ID}' AND event='scan') || '|' || (SELECT count(*) FROM qr_scans) || '|' || (SELECT count(*) FROM admin_notifications WHERE type='table_request' AND metadata->>'tenantId'='${SANDBOX_TENANT_ID}')`)[0];
    for (const modo of ['retiro', 'mesa'] as const) {
      const cli = await movil.newPage();
      await goto(cli, modo === 'mesa' ? `/carta/${SANDBOX_SLUG}?${mesa}` : `/carta/${SANDBOX_SLUG}`);
      await cli.getByPlaceholder('Buscar en el menú...').fill(prod.name);
      await cli.getByRole('button', { name: new RegExp(`^Agregar ${esc(prod.name)}$`, 'i') }).first().click();
      const agregar = cli.getByRole('button', { name: /^Agregar \$/ });
      if (await agregar.isVisible().catch(() => false)) await agregar.click();
      await cli.getByRole('button', { name: 'Ver pedido' }).click();
      await cli.getByRole('button', { name: /Elegir forma de entrega/ }).click();
      await cli.getByRole('button', { name: modo === 'mesa' ? /Servir en mi mesa/ : /Retiro en mostrador/ }).click();
      await cli.getByPlaceholder('¿Cómo te llamamos?').fill(`${MARK}F22${modo}-${Date.now().toString(36)}`);
      const fono = cli.getByPlaceholder('+56 9 1234 5678');
      if (await fono.isVisible().catch(() => false)) await fono.fill(`+56 9 0022 ${String(Date.now()).slice(-4)}`);
      await cli.getByRole('button', { name: /Ir a pagar/ }).click();
      const transf = cli.getByRole('button', { name: /Transferencia/ }).last();
      if (await transf.isVisible().catch(() => false)) await transf.click();
      else {
        await cli.getByRole('button', { name: /efectivo/i }).first().click();
        const conCuanto = cli.getByPlaceholder('20000');
        if (await conCuanto.isVisible().catch(() => false)) await conCuanto.fill('20000');
      }
      await cli.waitForTimeout(400);
      await shot(cli, F, `${modo}_pago`);
      const fila = {
        escenario: modo, precio_producto: Number(prod.price),
        total_a_pagar: pesos(await cli.getByText('Total a pagar').locator('..').first().innerText()),
        boton: pesos(await cli.getByRole('button', { name: /Confirmar pedido/ }).innerText()),
        desgloses: await cli.locator('[data-testid="carta-pago-desglose"]').count(),
      };
      filas.push(fila);
      test.info().annotations.push({ type: 'observacion', description: JSON.stringify(fila) });
      expect(fila.desgloses, `${modo}: sin desglose`).toBe(0);
      expect(fila.boton, `${modo}: boton = productos`).toBe(fila.precio_producto);
      expect(fila.total_a_pagar, `${modo}: Total a pagar = productos`).toBe(fila.precio_producto);
      const resp = cli.waitForResponse((r) => r.url().includes('/api/public/orders') && r.request().method() === 'POST');
      await cli.getByRole('button', { name: /Confirmar pedido/ }).click();
      expect((await resp).status(), `${modo}: pedido enviado`).toBeLessThan(300);
      await cli.close();
    }
    const llamado = await page.request.post('/api/public/table-request', { data: { slug: SANDBOX_SLUG, type: 'call_waiter', ...(tableId ? { tableId } : { tableNumber: mesa.split('=')[1] }) } });
    expect(llamado.status(), 'llamado al mesero').toBeLessThan(300);
    const despues = sql(`SELECT (SELECT count(*) FROM carta_analytics WHERE "tenantId"='${SANDBOX_TENANT_ID}' AND event='scan') || '|' || (SELECT count(*) FROM qr_scans) || '|' || (SELECT count(*) FROM admin_notifications WHERE type='table_request' AND metadata->>'tenantId'='${SANDBOX_TENANT_ID}')`)[0];
    const [a1, a2, a3] = antes.split('|').map(Number); const [d1, d2, d3] = despues.split('|').map(Number);
    test.info().annotations.push({ type: 'observacion', description: `residuos creados para la limpieza: escaneos +${d1 - a1} qr_scans +${d2 - a2} llamados +${d3 - a3}` });
    expect(d1 - a1, 'escaneo de mesa registrado').toBeGreaterThan(0);
    expect(d3 - a3, 'llamado registrado').toBe(1);
  } finally {
    const out = resolve(process.cwd(), '..', '_auditoria', 'evidencia', 'hotfix_ux1_2');
    mkdirSync(out, { recursive: true });
    writeFileSync(resolve(out, 'f22_retiro_mesa.json'), JSON.stringify(filas, null, 2));
    await movil.close();
  }
});
