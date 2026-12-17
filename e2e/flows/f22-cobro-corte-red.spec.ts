// F22 (solo bullweb_test, LOTE UX2-COBRO): corte de red durante el cobro y reintento sin pagos duplicados,
// y "Guardar sin productos" con el carrito lleno pide confirmacion (H05).
// Caso de la auditoria UX-2: efectivo 10.000 + debito el resto + propina; la red se cae justo despues de que el
// servidor registra el efectivo. El modal debe bloquear Cobrar, releer la orden y mostrar lo pendiente real.
import { test, expect, shot, goto, loginPanel, api, creds, pausaApi } from '../lib/base';
import { spawnSync } from 'node:child_process';
import { assertFlow, loadEnvFile, puerto, MARK, SANDBOX_SLUG, SANDBOX_TENANT_ID } from '../lib/guard'; // INTEGRACION-1218: puerto() del montaje

const F = 'F22';
function psql(sql: string): string {
  const bin = loadEnvFile().E2E_PG_BIN ?? 'C:/Users/Francisco/bullweb_pgtest/pgsql/bin';
  const r = spawnSync(`${bin}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}
test.beforeAll(() => assertFlow(F));

const fmt = (n: number) => Math.round(n).toLocaleString('es-CL');

test('F22 corte de red en el cobro: revisa lo registrado y el reintento no duplica; guardar sin productos avisa', async ({ page }) => {
  const c = creds();
  const cliente = `${MARK}F22-${Date.now().toString(36)}`;
  const token = await loginPanel(page, c.admin);

  await test.step('abrir turno', async () => {
    await goto(page, '/restaurant');
    await page.getByRole('button', { name: 'Mostrador' }).click();
    const abrir = page.getByRole('button', { name: 'Abrir', exact: true });
    await expect(abrir.or(page.getByText('Turno abierto', { exact: true })).first()).toBeVisible();
    if (await abrir.isVisible()) {
      await abrir.click();
      await page.getByPlaceholder('0', { exact: true }).fill('10000');
      await page.getByRole('button', { name: 'Abrir turno' }).click();
    }
    await expect(page.getByText('Turno abierto', { exact: true })).toBeVisible();
  });

  await pausaApi();
  const menu = await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json();
  const simple = menu.data.categories.flatMap((x: any) => x.products ?? [])
    .find((p: any) => p.available && !(p.modifierGroups ?? []).length && Number(p.price) >= 1000);
  expect(simple, 'producto sin modificadores en la carta').toBeTruthy();

  await test.step('H05: Guardar sin productos con el carrito lleno pide confirmacion y no crea nada', async () => {
    let creadas = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/pos/orders')) creadas++; });
    await page.getByRole('button', { name: 'Nueva Orden' }).click();
    await page.getByPlaceholder('Ej: Juan Pérez').fill(`${cliente}-H05`);
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByPlaceholder('Buscar producto...').fill(simple.name);
    await page.getByRole('button', { name: new RegExp(simple.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first().click();
    const vender = page.getByRole('button', { name: 'Vender igual' });
    if (await vender.isVisible().catch(() => false)) await vender.click();
    await page.getByRole('button', { name: 'Guardar sin productos' }).click();
    await expect(page.getByText('¿Guardar sin productos?')).toBeVisible();
    await expect(page.getByText(/se crea un pedido de \$0/)).toBeVisible();
    await shot(page, F, '01_h05_confirmacion');
    await page.getByRole('button', { name: 'Volver al carrito' }).click();
    await expect(page.getByText('¿Guardar sin productos?')).toBeHidden();
    expect(creadas, 'no se creo pedido al volver').toBe(0);
    await page.keyboard.press('Escape');
  });

  let order: any;
  await test.step('pedido de mostrador por API (total sobre 10.000)', async () => {
    const qty = Math.max(1, Math.ceil(12000 / Number(simple.price)));
    const r = await api(page, 'POST', '/pos/orders', token, { type: 'TAKEAWAY', customerName: cliente, items: [{ productId: simple.id, quantity: qty }] });
    expect(r.status, 'POST /pos/orders').toBeLessThan(300);
    order = r.data;
    expect(Math.round(Number(order.total))).toBeGreaterThan(10000);
  });

  const total = () => Math.round(Number(order.total));
  let cortado = false;
  let pagosAntesDelCorte = 0;
  await test.step('cobro: efectivo 10.000 + debito el resto + propina; la red se cae tras registrar el efectivo', async () => {
    await goto(page, '/restaurant');
    await page.getByRole('button', { name: 'Mostrador' }).click();
    const tarjeta = page.locator('div').filter({ hasText: new RegExp(cliente + '(?!-H05)', 'i') }).filter({ has: page.getByRole('button', { name: 'Cobrar' }) }).last();
    await expect(tarjeta).toBeVisible({ timeout: 30000 });
    await tarjeta.getByRole('button', { name: 'Cobrar' }).click();

    const pagoSec = page.locator('section').filter({ has: page.getByRole('button', { name: 'Agregar medio' }) });
    const metodo0 = pagoSec.locator('select').first();
    const ef = await metodo0.locator('option', { hasText: /efectivo/i }).first().getAttribute('value', { timeout: 90_000 });
    await metodo0.selectOption(ef as string);
    await pagoSec.getByPlaceholder(/^Venta:/).first().fill('10000');
    await pagoSec.getByRole('button', { name: 'Agregar medio' }).click();
    const metodo1 = pagoSec.locator('select').nth(1);
    const deb = await metodo1.locator('option', { hasText: /d[eé]bito/i }).first().getAttribute('value');
    await metodo1.selectOption(deb as string);
    await pagoSec.getByPlaceholder(/^Venta:/).nth(1).fill(String(total() - 10000));
    // Propina: si el local la tiene en mostrador ya viene una fila; si la seccion existe sin filas se agrega una
    const tipSec = page.locator('section').filter({ hasText: /^Propina/ });
    if (await tipSec.count() && !(await tipSec.getByPlaceholder('Monto propina').count())) {
      await tipSec.getByRole('button', { name: 'Agregar' }).click();
    }
    const conPropina = (await page.getByPlaceholder('Monto propina').count()) > 0;
    test.info().annotations.push({ type: 'observacion', description: `total ${total()}, propina ${conPropina ? 'si' : 'no (local sin propina en mostrador)'}` });
    await shot(page, F, '02_montos');

    // Corte: el primer pago de venta llega al servidor y la respuesta se pierde; desde ahi la pagina queda sin red
    await page.route('**/api/pos/orders/*/payment', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      if (!cortado && !body.isTip) {
        const resp = await route.fetch();
        pagosAntesDelCorte = resp.status();
        cortado = true;
        await page.context().setOffline(true);
        return route.abort('internetdisconnected');
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: /^Cobrar \$/ }).click();
    await expect(page.getByTestId('cobro-revision').first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(/Se perdió la conexión|Sin conexión/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Cobrar|Reintentar cobro) \$/ })).toBeDisabled();
    expect(cortado && pagosAntesDelCorte === 201, 'el efectivo quedo registrado antes del corte').toBeTruthy();
    await shot(page, F, '03_sin_conexion_bloqueado');
  });

  await test.step('vuelve la red: revisa la orden y muestra lo pendiente real', async () => {
    await page.context().setOffline(false);
    const revisar = page.getByRole('button', { name: 'Revisar de nuevo' });
    if (await revisar.isVisible().catch(() => false)) await revisar.click();
    await expect(page.getByTestId('cobro-pendiente-real')).toHaveText(`$${fmt(total() - 10000)}`, { timeout: 30000 });
    await shot(page, F, '04_pendiente_real');
  });

  await test.step('reintento: no duplica efectivo ni propina y la orden queda pagada', async () => {
    const btn = page.getByRole('button', { name: /^Reintentar cobro \$/ });
    await expect(btn).toBeEnabled();
    await btn.click();
    await expect.poll(async () => (await api(page, 'GET', `/pos/orders/${order.id}`, token)).data.status, { timeout: 30000 }).toBe('PAID');
    const o = (await api(page, 'GET', `/pos/orders/${order.id}`, token)).data;
    const ventas = o.payments.filter((p: any) => !p.isTip);
    const propinas = o.payments.filter((p: any) => p.isTip);
    const efectivo = ventas.filter((p: any) => /efectivo/i.test(p.payment_methods?.name ?? ''));
    const debito = ventas.filter((p: any) => /d[eé]bito/i.test(p.payment_methods?.name ?? ''));
    expect(efectivo.length, '1 pago en efectivo').toBe(1);
    expect(Math.round(efectivo[0].amount)).toBe(10000);
    expect(debito.length, '1 pago con debito').toBe(1);
    expect(Math.round(debito[0].amount)).toBe(total() - 10000);
    expect(propinas.length, 'a lo mas 1 propina').toBeLessThanOrEqual(1);
    await shot(page, F, '05_pagado_sin_duplicados');
  });
});

// App mesero: el cobro llega al servidor y la respuesta se pierde. La pantalla bloquea Cobrar, relee la mesa y,
// al volver la red, informa que el cobro si quedo registrado. En la BD queda un solo pago.
test('F22 mesero: corte de red en el cobro, revisa la mesa y no cobra dos veces', async ({ page }) => {
  const c = creds();
  const token = await loginPanel(page, c.admin);

  await test.step('turno abierto (el mesero no abre turno)', async () => {
    await goto(page, '/restaurant');
    await page.getByRole('button', { name: 'Mostrador' }).click();
    const abrir = page.getByRole('button', { name: 'Abrir', exact: true });
    await expect(abrir.or(page.getByText('Turno abierto', { exact: true })).first()).toBeVisible();
    if (await abrir.isVisible()) {
      await abrir.click();
      await page.getByPlaceholder('0', { exact: true }).fill('10000');
      await page.getByRole('button', { name: 'Abrir turno' }).click();
    }
    await expect(page.getByText('Turno abierto', { exact: true })).toBeVisible();
  });

  await pausaApi();
  const menu = await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json();
  const simple = menu.data.categories.flatMap((x: any) => x.products ?? [])
    .find((p: any) => p.available && !(p.modifierGroups ?? []).length && Number(p.price) >= 1000);
  // Mesa libre en la BD (no solo en la vista derivada de /tables): al cobrar queda AVAILABLE y sin pedido, igual que antes
  const fila = psql(`SELECT id || '|' || number || '|' || COALESCE((SELECT s.name FROM sections s WHERE s.id = tables."sectionId"), '') FROM tables WHERE "tenantId"::text = '${SANDBOX_TENANT_ID}' AND status = 'AVAILABLE' AND active AND "deletedAt" IS NULL AND "currentOrderId" IS NULL
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o."tableId" = tables.id AND o.status::text IN ('PENDING', 'PREPARING', 'READY', 'DELIVERED')) ORDER BY number LIMIT 1`);
  expect(fila, 'mesa libre en la BD').toBeTruthy();
  const [mesaId, mesaNum, mesaSec] = fila.split('|');
  const mesa = { id: mesaId, number: mesaNum, section: mesaSec };
  let order: any;
  const r = await api(page, 'POST', '/pos/orders', token, { type: 'DINE_IN', tableId: mesa.id, customerName: `${MARK}F22-mesero`, items: [{ productId: simple.id, quantity: 1 }] });
  if (r.status < 300) order = r.data;
  expect(order, 'pedido de mesa creado por API').toBeTruthy();

  await test.step('mesero entra con PIN y abre el cobro de la mesa', async () => {
    await page.context().clearCookies();
    await goto(page, `/mesero/login?tenant=${SANDBOX_SLUG}`);
    await page.getByRole('button', { name: c.mesero.name }).click();
    await expect(page.getByText('Ingresa tu PIN')).toBeVisible({ timeout: 90000 });
    for (const d of c.mesero.pin) await page.getByRole('button', { name: d, exact: true }).click();
    await page.waitForURL((u) => u.pathname === '/mesero', { timeout: 90000 });
    await expect(page.getByText('Ocupadas', { exact: true })).toBeVisible({ timeout: 60000 });
    const tabSeccion = page.getByRole('button', { name: mesa.section, exact: true });
    if (mesa.section && await tabSeccion.isVisible().catch(() => false)) await tabSeccion.click();
    const tarjeta = page.getByRole('button').filter({ hasText: new RegExp(`^\\s*(?:[^·]+·\\s*)?${mesa.number}(?!\\d)\\s*Ocupada`) }).first(); // INTEGRACION-1218: con LOTE UX3 MESAS la tarjeta antepone "Seccion ·" si el numero se repite
    await expect(tarjeta).toBeVisible({ timeout: 60000 });
    await shot(page, F, '06a_mesero_mesas');
    await tarjeta.click();
    await page.getByRole('button', { name: /Más/ }).click();
    await page.getByRole('button', { name: /Cobrar mesa/ }).click();
    const ef = page.getByRole('button', { name: /Efectivo/ });
    if (await ef.first().isVisible().catch(() => false)) await ef.first().click();
    await shot(page, F, '06_mesero_cobro');
  });

  let llego = 0;
  await test.step('corte: el cobro se registra y la respuesta se pierde', async () => {
    await page.route('**/api/waiter/orders/*/charge', async (route) => {
      if (!llego) {
        const resp = await route.fetch();
        llego = resp.status();
        await page.context().setOffline(true);
        return route.abort('internetdisconnected');
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: /Cobrar \$/ }).click();
    await expect(page.getByTestId('cobro-revision').first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(/Sin conexión|Se perdió la conexión/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Cobrar \$/ })).toBeDisabled();
    expect(llego, 'el cobro llego al servidor').toBe(200);
    await shot(page, F, '07_mesero_sin_conexion');
  });

  await test.step('vuelve la red: la revision dice que la mesa ya esta pagada; un solo pago en la BD', async () => {
    await page.context().setOffline(false);
    const revisar = page.getByRole('button', { name: 'Revisar de nuevo' });
    if (await revisar.isVisible().catch(() => false)) await revisar.click();
    await expect(page.getByText('El cobro sí quedó registrado. La mesa ya está pagada.')).toBeVisible({ timeout: 30000 });
    await shot(page, F, '08_mesero_cobro_registrado');
    const o = (await api(page, 'GET', `/pos/orders/${order.id}`, token)).data;
    expect(o.status).toBe('PAID');
    expect(o.payments.filter((p: any) => !p.isTip).length, 'un solo pago').toBe(1);
    await page.getByRole('button', { name: 'Listo' }).click();
  });
});
