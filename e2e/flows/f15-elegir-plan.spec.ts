// F15 (LOTE 345, rehecho en LOTE-PLAN-UNICO): aviso de gracia. Sandbox LOCAL en Full 29.000 vencido ayer, con el flag elegir_plan ENCENDIDO
// a proposito: aun asi el local ve solo su plan, con $34.000 tachado y su precio en grande. No se llega a Flow: el POST se intercepta.
import { test, expect, shot, goto, loginPanel, api, creds, esperarCupoGuarda } from '../lib/base';
import { assertFlow, baseURL, SANDBOX_TENANT_ID as TA } from '../lib/guard';

test('F15 aviso de gracia: el local ve solo su plan, al precio de su ficha, y paga sin elegir', async ({ page }) => {
  assertFlow('F15');
  test.setTimeout(120_000);
  const token = await loginPanel(page, creds().admin);
  const o = (await api(page, 'GET', '/billing/plan-options', token)).data;
  expect(o?.enabled, `plan-options=${JSON.stringify(o)}`).toBe(false);
  expect(o?.options, 'no se ofrecen planes').toBeUndefined();
  const cap: { body: unknown; n: number } = { body: 'SIN_POST', n: 0 };
  await page.route('**/api/payments/flow/create', async (route: any) => {
    cap.n++;
    cap.body = route.request().postData();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ flowUrl: new URL('/restaurant?pago=simulado', baseURL()).toString() }) });
  });

  await goto(page, '/restaurant');
  await expect(page.getByTestId('grace-banner')).toBeVisible({ timeout: 20000 });
  await page.getByTestId('grace-pagar').click();
  const modal = page.getByTestId('plan-pay-modal');
  await expect(modal).toBeVisible({ timeout: 15000 });
  expect(cap.n, 'abrir el modal no paga').toBe(0);
  await expect(modal).toContainText('Plan FULL');
  await expect(modal).not.toContainText(/b[aá]sico/i);
  await expect(page.getByTestId('plan-precio-normal')).toHaveText('$34.000');
  await expect(page.getByTestId('plan-precio-local')).toHaveText('$29.000');
  await expect(modal).toContainText('Precio de lanzamiento');
  const e = await modal.evaluate((el) => {
    const s = (id: string) => getComputedStyle(el.querySelector(`[data-testid="${id}"]`) as Element);
    return { padre: el.parentElement?.tagName, z: getComputedStyle(el).zIndex, tachado: s('plan-precio-normal').textDecorationLine, peso: s('plan-precio-local').fontWeight, grande: parseFloat(s('plan-precio-local').fontSize), chico: parseFloat(s('plan-precio-normal').fontSize), boton: s('plan-pagar').backgroundColor };
  });
  expect(e.padre, 'modal por portal en body').toBe('BODY');
  expect(e.z, 'z-100').toBe('100');
  expect(e.tachado).toContain('line-through');
  expect(Number(e.peso), 'precio en negrita').toBeGreaterThanOrEqual(700);
  expect(e.grande, 'su precio es mas grande que el tachado').toBeGreaterThan(e.chico);
  expect(e.boton, 'boton naranja F97316').toBe('rgb(249, 115, 22)');
  expect((await page.getByTestId('plan-pagar').boundingBox())?.height ?? 0, 'boton >= 44').toBeGreaterThanOrEqual(44);
  await shot(page, 'F15', '01_modal_plan_unico');

  await page.getByTestId('plan-pagar').click();
  await page.waitForURL((u) => u.searchParams.get('pago') === 'simulado', { timeout: 15000 });
  expect(cap.n).toBe(1);
  expect(cap.body ?? '', 'el front no manda plan ni monto').not.toMatch(/plan|amount|price|monto/i);
  // intento directo del local: 403 y sin cobro (backend real del montaje)
  await page.unroute('**/api/payments/flow/create');
  for (const body of [{ plan: 'BASICO' }, { targetPlan: 'BASICO' }, { amount: 1000 }]) {
    const r = await api(page, 'POST', '/payments/flow/create', token, body);
    expect(r.status, JSON.stringify(body)).toBe(403);
  }
});

// Superadmin > ficha del local, con la API simulada (el backend real se prueba en la bateria propia): plan y precio editables, cuando corre,
// que pierde el local, confirmar, ver lo programado y anularlo.
test('F15 Superadmin: Cambiar plan con precio, desde el proximo cobro, y anular', async ({ page }) => {
  assertFlow('F15');
  test.setTimeout(150_000);
  await esperarCupoGuarda('superadmin');
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);
  const dueAt = '2027-01-15T15:00:00.000Z';
  let scheduled: any = null;
  const enviados: any[] = [];
  await page.route('**/api/superadmin/**', async (r) => {
    const u = new URL(r.request().url()); const m = r.request().method(); const p = u.pathname.replace('/api/superadmin', '');
    let data: any = {};
    if (p === `/tenants/${TA}/plan` && m === 'PATCH') {
      const b = r.request().postDataJSON(); enviados.push(b);
      scheduled = { toPlan: b.plan, toPrice: b.priceCLP, requestedBy: 'super@local.test', createdAt: '2026-12-26T06:00:00.000Z' };
      data = { plan: b.plan, priceCLP: b.priceCLP, applies: 'next', dueAt };
    } else if (p.endsWith('/plan-change')) {
      if (m === 'DELETE') scheduled = null;
      data = { name: 'Local de prueba', plan: 'FULL', priceCLP: 29000, applies: 'next', dueAt, scheduled };
    } else if (p.endsWith('/plan-impact')) {
      const to = u.searchParams.get('plan');
      data = { from: 'FULL', to, losesSomething: to === 'BASICO', targetPriceCLP: to === 'BASICO' ? 19900 : 34000, modulesLost: [], figures: { ingredientes: 12, compras7d: 3, clientes: 40, movimientosPuntos7d: 5, estaciones: 6, estacionesSobreTope: 1 }, warnings: to === 'BASICO' ? ['Deja de ver Inventario (12 ingredientes). Los datos quedan guardados.'] : [] };
    } else if (p.endsWith('/detail')) {
      data = { tenant: { id: TA, name: 'Local de prueba', slug: 'local', status: 'ACTIVE', plan: 'FULL', createdAt: dueAt, trialEndsAt: dueAt, subscriptions: { plan: 'FULL', priceCLP: 29000, status: 'ACTIVE', currentPeriodEnd: dueAt } }, kpis: {}, users: [], recentOrders: [], printers: [], notes: [], chart14: [] };
    } else if (p.endsWith('/modules')) data = { plan: 'FULL', modules: [] };
    else if (p.endsWith('/config/plans')) data = [];
    else if (p.endsWith('/payments')) data = { payments: [], totalPaid: 0 };
    else if (p.endsWith('/online-payments')) data = { available: true, enabled: false, feeOnlinePct: 3, feePointPct: 3, source: 'db' };
    else if (p.endsWith('/cobranza')) { await r.fulfill({ status: 404, json: { success: false, error: 'simulado' } }); return; }
    else if (/alerts/.test(p)) data = { alerts: [], total: 0, critical: 0 };
    await r.fulfill({ json: { success: true, data } });
  });
  await page.goto(`/superadmin/tenants/${TA}`);
  const boton = page.getByTestId('sa-cambiar-plan');
  await expect(boton).toBeVisible({ timeout: 70000 });
  await expect(page.getByText('Plan activo'), 'sin el selector que cambiaba el plan al tiro').toHaveCount(0);
  await boton.scrollIntoViewIfNeeded();
  await boton.click();
  const modal = page.getByTestId('sa-aviso-plan');
  await expect(modal).toBeVisible();
  await expect(page.getByTestId('sa-confirmar-plan'), 'sin cambios no se confirma').toBeDisabled();
  await page.getByTestId('sa-plan-BASICO').click();
  await expect(page.getByTestId('sa-plan-precio')).toHaveValue('19900');
  await expect(page.getByTestId('sa-plan-cuando')).toContainText('próximo cobro (15-01-2027)');
  await expect(modal).toContainText('12 ingredientes');
  await page.getByTestId('sa-plan-precio').fill('500');
  await expect(page.getByTestId('sa-confirmar-plan'), 'precio fuera de rango').toBeDisabled();
  await page.getByTestId('sa-plan-precio').fill('18.500');
  // el modal va por portal: sin data-superadmin el texto del precio queda oscuro sobre oscuro
  expect(await page.getByTestId('sa-plan-precio').evaluate((e) => Math.min(...(getComputedStyle(e).color.match(/\d+/g) ?? ['0']).slice(0, 3).map(Number)))).toBeGreaterThan(180);
  await shot(page, 'F15', '02_superadmin_cambiar_plan');
  await page.getByTestId('sa-confirmar-plan').click();
  await expect(page.getByTestId('sa-plan-programado')).toContainText('$18.500', { timeout: 15000 });
  await expect(page.getByTestId('sa-plan-programado')).toContainText('super@local.test');
  await expect(page.getByTestId('sa-guardar-precio')).toBeDisabled();
  expect(enviados).toEqual([{ plan: 'BASICO', priceCLP: 18500, confirm: true }]);
  await shot(page, 'F15', '03_superadmin_programado');
  await page.getByTestId('sa-anular-programado').click();
  await expect(page.getByTestId('sa-plan-programado')).toHaveCount(0, { timeout: 15000 });
});

// LOTE-SA-PRECIO: Superadmin > Nuevo cliente, con la API simulada (no crea locales): precio prellenado por plan, editable y validado.
test('F15 Superadmin: crear local con precio prellenado y editable', async ({ page }) => {
  assertFlow('F15');
  test.setTimeout(150_000);
  await esperarCupoGuarda('superadmin');
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);
  const enviados: any[] = [];
  await page.route('**/api/superadmin/**', async (r) => {
    const p = new URL(r.request().url()).pathname.replace('/api/superadmin', '');
    if (p === '/tenants' && r.request().method() === 'POST') { enviados.push(r.request().postDataJSON()); await r.fulfill({ status: 409, json: { success: false, error: 'El slug ya está en uso' } }); return; }
    const data: any = p.endsWith('/config/plans') ? [{ id: '1', plan: 'BASICO', displayName: 'Básico', priceCLP: 19900, isActive: true }, { id: '2', plan: 'FULL', displayName: 'Full', priceCLP: 34000, isActive: true }] : /alerts/.test(p) ? { alerts: [], total: 0, critical: 0 } : {};
    await r.fulfill({ json: { success: true, data } });
  });
  await page.goto('/superadmin/tenants/new');
  const precio = page.getByTestId('sa-nuevo-precio');
  await expect(precio, 'Full prellenado').toHaveValue('29000', { timeout: 70000 });
  await page.getByPlaceholder('Ej: Restaurante La Canoa').fill('Local E2E');
  await page.getByPlaceholder('la-canoa').fill('local-e2e');
  await page.getByPlaceholder('Juan Pérez').fill('Prueba E2E');
  await page.getByPlaceholder('juan@restaurante.cl').fill('f15@example.test');
  const crear = page.getByRole('button', { name: 'Crear cliente' });
  await crear.click();
  await expect.poll(() => enviados.length).toBe(1);
  await shot(page, 'F15', '05_superadmin_nuevo_full');
  await precio.fill('25.500');
  await crear.click();
  await expect.poll(() => enviados.length).toBe(2);
  await page.getByTestId('sa-nuevo-plan-BASICO').click();
  await expect(precio, 'Basico prellenado').toHaveValue('19900');
  await crear.click();
  await expect.poll(() => enviados.length).toBe(3);
  await shot(page, 'F15', '06_superadmin_nuevo_basico');
  for (const malo of ['0', '-5', 'abc', '', '29,5']) { await precio.fill(malo); await expect(page.getByText('Escribe un número entero mayor que 0')).toBeVisible(); await crear.click(); }
  await page.waitForTimeout(500);
  expect(enviados.map((e) => [e.plan, e.priceCLP])).toEqual([['FULL', 29000], ['FULL', 25500], ['BASICO', 19900]]);
  await page.getByTestId('sa-nuevo-plan-FULL').click();
  await expect(precio).toHaveValue('29000');
});
