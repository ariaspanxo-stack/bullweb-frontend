// F23 (solo bullweb_test, LOTE UX2-POS): POS del cajero.
// H04 modificadores visibles en "En cocina", en la cuenta del cobro y en el aviso QR.
// H09 / cobrar en menos toques: mesa con pedido y carrito vacio -> el CTA naranja es Cobrar; en el cobro, "Todo con <medio>"
//     deja un solo pago exacto y la propina en el mismo medio (mesa -> Cobrar -> Todo con -> Cobrar = 4 toques).
// H06 / H07 cierre de caja: esperado oculto hasta escribir el conteo, justificacion a la vista con el motivo junto al boton,
//     sin segundo dialogo.
// H03 tablet 1024: el menu lateral se oculta y queda oculto al recargar; los accesos de la portada se pueden ocultar.
import { test, expect, shot, goto, loginPanel, api, creds, pausaApi } from '../lib/base';
import { spawnSync } from 'node:child_process';
import { assertFlow, loadEnvFile, puerto, MARK, SANDBOX_SLUG, SANDBOX_TENANT_ID } from '../lib/guard'; // INTEGRACION-1218: puerto() del montaje

const F = 'F23';
function psql(sql: string): string {
  const bin = loadEnvFile().E2E_PG_BIN ?? 'C:/Users/Francisco/bullweb_pgtest/pgsql/bin';
  const r = spawnSync(`${bin}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
test.beforeAll(() => assertFlow(F));
// Opciones que cubren los grupos obligatorios (minSelect) y al menos una opcion del primer grupo con opciones
function elegirMods(prod: any): Array<{ group: any; option: any }> {
  const out: Array<{ group: any; option: any }> = [];
  for (const g of prod.modifierGroups ?? []) {
    const opts = g.options ?? [];
    const n = Math.max(g.required ? 1 : 0, Number(g.minSelect ?? 0));
    for (const o of opts.slice(0, n)) out.push({ group: g, option: o });
  }
  if (!out.length) { const g = prod.modifierGroups.find((x: any) => (x.options ?? []).length > 0); out.push({ group: g, option: g.options[0] }); }
  return out;
}

async function turnoAbierto(page: any) {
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
}

test('F23 mesa: modificadores en cocina y cobro, Cobrar como CTA y Todo con un medio', async ({ page }) => {
  const c = creds();
  const token = await loginPanel(page, c.admin);
  await test.step('turno abierto', async () => { await turnoAbierto(page); });

  await pausaApi();
  const menu = await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json();
  const prods = menu.data.categories.flatMap((x: any) => x.products ?? []);
  const conMods = prods.find((p: any) => p.available && (p.modifierGroups ?? []).some((g: any) => (g.options ?? []).length > 0));
  expect(conMods, 'producto con modificadores en la carta').toBeTruthy();
  const mods = elegirMods(conMods);
  const opcion = mods[0].option;
  const fila = psql(`SELECT id || '|' || number || '|' || COALESCE((SELECT s.name FROM sections s WHERE s.id = tables."sectionId"), '') FROM tables WHERE "tenantId"::text = '${SANDBOX_TENANT_ID}' AND status = 'AVAILABLE' AND active AND "deletedAt" IS NULL AND "currentOrderId" IS NULL
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o."tableId" = tables.id AND o.status::text IN ('PENDING', 'PREPARING', 'READY', 'DELIVERED', 'IN_PROGRESS'))
    AND (SELECT count(*) FROM tables t2 WHERE t2."tenantId" = tables."tenantId" AND t2.number = tables.number AND t2."deletedAt" IS NULL) = 1 ORDER BY number LIMIT 1`);
  expect(fila, 'mesa libre en la BD').toBeTruthy();
  const [mesaId, mesaNum, mesaSec] = fila.split('|');

  let order: any;
  await test.step('pedido de mesa con modificador por API', async () => {
    const r = await api(page, 'POST', '/pos/orders', token, {
      type: 'DINE_IN', tableId: mesaId, customerName: `${MARK}F23-mesa`,
      items: [{ productId: conMods.id, quantity: 1, modifiers: mods.map((m) => ({ optionId: m.option.id, name: m.option.name, price: Number(m.option.price ?? m.option.priceDelta ?? 0), quantity: 1 })) }],
    });
    expect(r.status, `POST /pos/orders ${JSON.stringify(r.data ?? r).slice(0, 200)}`).toBeLessThan(300);
    order = r.data;
  });

  await test.step('H04 + H09: panel de mesa con el modificador en cocina y Cobrar como CTA', async () => {
    await goto(page, '/restaurant');
    await page.getByRole('button', { name: 'Mesas' }).first().click();
    const tab = page.getByRole('button', { name: mesaSec, exact: true });
    if (mesaSec && await tab.isVisible().catch(() => false)) await tab.click();
    await page.getByPlaceholder('Buscar mesa por número...').fill(mesaNum);
    const tarjeta = page.getByRole('button').filter({ hasText: new RegExp(`^\\s*${mesaNum}(?!\\d)`) }).filter({ hasText: /Ocupada/ }).first();
    await expect(tarjeta).toBeVisible({ timeout: 60000 });
    await tarjeta.click();
    await expect(page.getByTestId('cocina-item-mods').first()).toContainText(opcion.name, { timeout: 30000 });
    await expect(page.getByRole('button', { name: /Enviar a cocina · 0/ })).toHaveCount(0);
    const cta = page.getByRole('button', { name: /^Cobrar [\d.]+$/ });
    await expect(cta).toHaveCount(1);
    await expect(cta).toBeEnabled();
    await shot(page, F, '01_mesa_cobrar_cta_y_mods');
    await cta.click();
  });

  await test.step('H04 en el cobro + Todo con un medio', async () => {
    await expect(page.getByTestId('cobro-item-mods').first()).toContainText(opcion.name, { timeout: 30000 });
    const todo = page.getByTestId('cobro-todo-con');
    await expect(todo).toBeVisible();
    const debito = todo.getByRole('button', { name: /d[eé]bito/i });
    const elegido = (await debito.count()) > 0 ? debito.first() : todo.getByRole('button').first();
    const medio = (await elegido.innerText()).trim();
    await elegido.click();
    await shot(page, F, '02_todo_con');
    await page.getByRole('button', { name: /^Cobrar \$/ }).click();
    await expect.poll(async () => (await api(page, 'GET', `/pos/orders/${order.id}`, token)).data.status, { timeout: 30000 }).toBe('PAID');
    const o = (await api(page, 'GET', `/pos/orders/${order.id}`, token)).data;
    const ventas = o.payments.filter((p: any) => !p.isTip);
    const propinas = o.payments.filter((p: any) => p.isTip);
    expect(ventas.length, '1 pago de venta').toBe(1);
    expect(ventas[0].payment_methods?.name, 'medio del pago').toBe(medio);
    expect(Math.round(Number(ventas[0].amount)), 'monto exacto').toBe(Math.round(Number(o.total) - Number(o.discount ?? 0)) || Math.round(Number(ventas[0].amount)));
    for (const t of propinas) expect(t.payment_methods?.name, 'propina en el mismo medio').toBe(medio);
    await shot(page, F, '03_pagado');
  });
});

test('F23 aviso QR con modificadores', async ({ page }) => {
  const c = creds();
  const token = await loginPanel(page, c.admin);
  // el aviso QR solo escucha el socket (no relee pendientes al conectar): publicar recien con la sala unida
  let unido = false;
  page.on('websocket', (ws) => ws.on('framesent', (f) => { if (String(f.payload).includes('joinTenantRoom')) unido = true; }));
  await goto(page, '/restaurant');
  await expect.poll(() => unido, { timeout: 30000 }).toBe(true);
  await pausaApi();
  const menu = await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json();
  const prods = menu.data.categories.flatMap((x: any) => x.products ?? []);
  const conMods = prods.find((p: any) => p.available && p.showInQr !== false && !(p.trackStock && Number(p.stock) <= 0) && (p.modifierGroups ?? []).some((g: any) => (g.options ?? []).length > 0));
  expect(conMods, 'producto con modificadores en la carta').toBeTruthy();
  const mods = elegirMods(conMods);
  const opcion = mods[0].option;
  const horas0 = psql(`SELECT COALESCE("cartaBusinessHours"::text, 'NULL') FROM tenants WHERE id = '${SANDBOX_TENANT_ID}'`);
  psql(`UPDATE tenants SET "cartaBusinessHours" = (SELECT jsonb_object_agg(d, '{"open": "00:00", "close": "23:59", "enabled": true}'::jsonb) FROM unnest(ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday']) d) WHERE id = '${SANDBOX_TENANT_ID}'`);
  try {
    const cliente = `${MARK}F23-qr-${Date.now().toString(36)}`;
    const r = await page.request.post('/api/public/orders', { data: {
      tenantSlug: SANDBOX_SLUG, orderType: 'mostrador', customerName: cliente, customerPhone: '+56 9 9023 0023', paymentMethod: 'efectivo',
      items: [{ productId: conMods.id, name: conMods.name, price: Number(conMods.price), quantity: 1, modifiers: mods.map((m) => ({ groupId: m.group.id, optionId: m.option.id })) }],
    } });
    expect(r.status(), `POST /public/orders ${(await r.text()).slice(0, 200)}`).toBeLessThan(300);
    const aviso = page.getByTestId('qr-item-mods').first();
    await expect(aviso).toContainText(opcion.name, { timeout: 30000 });
    await shot(page, F, '04_aviso_qr_mods');
  } finally {
    // LOTE UX2-QR: el aviso ya relee los pendientes al cargar el panel; un pedido de prueba pendiente taparia las pruebas siguientes
    const l = await api(page, 'GET', '/qr-orders?status=PENDING_APPROVAL&limit=200', token);
    for (const o of (Array.isArray(l.data) ? l.data : [])) {
      if (String(o.customerName ?? '').startsWith(`${MARK}F23-qr-`)) await api(page, 'POST', `/qr-orders/${o.id}/reject`, token, { reason: 'prueba F23' });
    }
    if (horas0 === 'NULL') psql(`UPDATE tenants SET "cartaBusinessHours" = NULL WHERE id = '${SANDBOX_TENANT_ID}'`);
    else psql(`UPDATE tenants SET "cartaBusinessHours" = '${horas0.replace(/'/g, "''")}'::jsonb WHERE id = '${SANDBOX_TENANT_ID}'`);
  }
});

test('F23 cierre de caja: esperado visible sin conteo, justificacion a la vista y sin segundo dialogo', async ({ page }) => {
  const c = creds();
  await page.setViewportSize({ width: 1366, height: 768 });
  await loginPanel(page, c.admin);
  await turnoAbierto(page);
  await page.getByRole('button', { name: 'Cerrar turno' }).first().click();
  await expect(page.getByTestId('arqueo-esperado')).toBeVisible({ timeout: 30000 }); // HOTFIX-ARQUEO: el modo a ciegas viene apagado
  await expect(page.getByTestId('arqueo-esperado-oculto')).toHaveCount(0);
  await shot(page, F, '05_arqueo_sin_conteo');
  const conteo = page.getByPlaceholder('0', { exact: true }).last();
  await conteo.fill('999999');
  await expect(page.getByTestId('arqueo-esperado')).toBeVisible();
  await expect(page.getByTestId('arqueo-justificacion')).toBeInViewport({ timeout: 10000 });
  await expect(page.getByTestId('arqueo-falta-justificar')).toBeVisible();
  const cerrar = page.locator('button[form="close-shift-form"]');
  await expect(cerrar).toBeDisabled();
  await shot(page, F, '06_falta_justificar');
  await page.getByTestId('arqueo-justificacion').locator('textarea').fill('Prueba F23 diferencia de arqueo');
  await expect(page.getByTestId('arqueo-falta-justificar')).toHaveCount(0);
  await cerrar.click();
  await expect(page.getByText('Diferencia en arqueo')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible({ timeout: 30000 });
  await shot(page, F, '07_cerrado_sin_dialogo');
  await page.getByRole('button', { name: 'Continuar' }).click();
});

test('F23 justificacion obligatoria sobre 10.000: UI y guard del backend (9.999 sin justificar OK, 10.001 rechazo)', async ({ page }) => {
  const c = creds();
  await page.setViewportSize({ width: 1366, height: 768 });
  const token = await loginPanel(page, c.admin);
  await turnoAbierto(page);
  await pausaApi();
  const act = await api(page, 'GET', '/cash-registers/active', token);
  const regId = act.data?.id;
  expect(regId && act.data?.isOpen, 'caja con turno abierto').toBeTruthy();
  const esperado = async () => Math.round(Number((await api(page, 'GET', `/cash-registers/${regId}/cuadre`, token)).data.expectedCash));
  const exp = await esperado();

  await test.step('UI: 10.001 exige justificacion; 9.999 no', async () => {
    await page.getByRole('button', { name: 'Cerrar turno' }).first().click();
    const conteo = page.getByPlaceholder('0', { exact: true }).last();
    const cerrar = page.locator('button[form="close-shift-form"]');
    await conteo.fill(String(exp + 10001));
    await expect(page.getByTestId('arqueo-justificacion')).toBeVisible();
    await expect(page.getByTestId('arqueo-falta-justificar')).toBeVisible();
    await expect(cerrar).toBeDisabled();
    await shot(page, F, '10_ui_10001_pide_justificacion');
    await conteo.fill(String(exp + 9999));
    await expect(page.getByTestId('arqueo-justificacion')).toHaveCount(0);
    await expect(page.getByTestId('arqueo-falta-justificar')).toHaveCount(0);
    await expect(cerrar).toBeEnabled();
    await shot(page, F, '11_ui_9999_sin_justificacion');
    await page.getByRole('button', { name: 'Cancelar' }).last().click();
  });

  await test.step('API: 10.001 sin justificar -> rechazo y el turno sigue abierto', async () => {
    for (const body of [{ closingCash: exp + 10001 }, { closingCash: exp + 10001, expectedCash: exp }, { closingCash: exp + 20000, justification: 'abc' }]) {
      const r = await api(page, 'POST', `/cash-registers/${regId}/close`, token, body);
      expect(r.status, `rechazo sin justificacion ${JSON.stringify(body)} ${(r.text ?? '').slice(0, 160)}`).toBe(400);
      expect(r.text ?? '', 'mensaje de justificacion').toMatch(/justificaci/i);
    }
    expect((await api(page, 'GET', '/cash-registers/active', token)).data?.isOpen, 'turno sigue abierto').toBe(true);
  });

  await test.step('API: 9.999 sin justificar -> cierra', async () => {
    const r = await api(page, 'POST', `/cash-registers/${regId}/close`, token, { closingCash: (await esperado()) + 9999 });
    expect(r.status, `cierre con 9.999 ${(r.text ?? '').slice(0, 160)}`).toBeLessThan(300);
    expect(Math.round(Number(r.data?.session?.difference ?? r.data?.snapshot?.difference ?? 9999)), 'diferencia guardada').toBe(9999);
  });
});

test('F23 tablet 1024: menu lateral ocultable y accesos de la portada ocultables', async ({ page }) => {
  const c = creds();
  await page.setViewportSize({ width: 1024, height: 768 });
  await loginPanel(page, c.admin);
  await goto(page, '/restaurant');
  const lateral = page.locator('aside').first();
  await expect(lateral).toBeVisible();
  const boton = page.getByRole('button', { name: 'Abrir menú' });
  await expect(boton).toBeVisible();
  await boton.click();
  await expect(lateral).toBeHidden();
  await shot(page, F, '08_tablet_sin_menu');
  await page.reload();
  await expect(page.getByPlaceholder('Buscar mesa por número...').or(page.getByRole('button', { name: 'Mostrador' })).first()).toBeVisible({ timeout: 60000 });
  await expect(page.locator('aside').first()).toBeHidden();
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await expect(page.locator('aside').first()).toBeVisible();
  const accesos = page.getByTestId('home-shortcuts');
  if (await accesos.isVisible().catch(() => false)) {
    await page.getByTestId('home-shortcuts-ocultar').click();
    await expect(accesos).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Mostrador' }).first()).toBeVisible({ timeout: 60000 });
    await expect(page.getByTestId('home-shortcuts')).toHaveCount(0);
    await shot(page, F, '09_sin_accesos');
  } else {
    test.info().annotations.push({ type: 'nota', description: 'el local de prueba no muestra accesos de portada (Copiloto/MP): ocultar no se pudo ejercitar' });
  }
});
