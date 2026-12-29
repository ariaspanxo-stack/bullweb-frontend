// LOTE-SA-TRANSFERENCIA: boton "Registrar transferencia · +30 días" junto a cada "Cortesía +7" y su modal.
// La API del superadmin va simulada (el calculo y el registro reales los cubre _deploy/_transf_test_local.js).
import { test, expect, shot, esperarCupoGuarda } from '../lib/base';
import { assertFlow, SANDBOX_TENANT_ID as TA } from '../lib/guard';

test('F32 Superadmin: registrar transferencia desde alertas, lista y ficha', async ({ page }) => {
  assertFlow('F32');
  test.setTimeout(170_000);
  await page.setViewportSize({ width: 1366, height: 800 });
  await esperarCupoGuarda('superadmin');
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);

  page.on('pageerror', (e) => console.log(`F32 pageerror: ${e.message}`));
  const enviados: any[] = [];
  let respuesta: 'ok' | 'duplicado' | 'red' = 'ok';
  let estado = 'TRIAL';
  let desconocida = false;
  const vence = '2027-01-03T02:59:59.000Z';
  const hasta: Record<string, string> = { '2027-01-05': '2027-02-05T02:59:59.000Z', '2027-01-02': '2027-02-02T02:59:59.000Z' };
  await page.route('**/api/superadmin/**', async (r) => {
    const u = new URL(r.request().url()); const m = r.request().method(); const p = u.pathname.replace('/api/superadmin', '');
    if (p.endsWith('/transfer') && m === 'POST') {
      enviados.push(r.request().postDataJSON());
      if (respuesta === 'red') { await r.abort('connectionreset'); return; }
      if (respuesta === 'duplicado' && !enviados[enviados.length - 1].confirmDuplicate) { await r.fulfill({ status: 409, json: { success: false, code: 'DUPLICATE_TRANSFER', error: 'Ya hay una' } }); return; }
      await new Promise((ok) => setTimeout(ok, 400));
      await r.fulfill({ json: { success: true, data: { paymentId: 'x', dueAt: hasta['2027-01-05'], repeated: false } } });
      return;
    }
    let data: any = {};
    const local = { id: TA, name: 'Local de prueba', slug: 'local-prueba', status: estado, plan: 'FULL', isArchived: false, isTest: false, created_at: '2026-11-01T12:00:00.000Z', trialEndsAt: vence, contact_email: 'f32@example.test', subscriptions: { plan: 'FULL', priceCLP: 29000, status: estado, currentPeriodEnd: vence }, _count: { users: 1 } };
    if (p.endsWith('/transfer')) {
      const paidOn = u.searchParams.get('paidOn') || '2027-01-05';
      if (paidOn === '2026-12-20') { await r.fulfill({ status: 400, json: { success: false, code: 'RESULT_EXPIRED', error: 'Con esa fecha de pago el local quedaría vencido' } }); return; }
      data = { name: 'Local de prueba', planLabel: 'FULL', priceCLP: 29000, today: '2027-01-05', minPaidOn: '2026-12-06', paidOn, dueAt: vence, newDueAt: hasta[paidOn], courtesyUnknown: desconocida, scheduledChange: desconocida };
    } else if (p.endsWith('/detail')) data = { tenant: local, kpis: {}, users: [], recentOrders: [], printers: [], notes: [], chart14: [] };
    else if (p.endsWith('/cobranza')) data = { status: estado, plan: 'FULL', planLabel: 'FULL', priceCLP: 29000, graceDays: 3, dueAt: vence, daysToDue: -3, inGrace: true, payUntil: '2027-01-05', blockAt: null, blocked: false };
    else if (p.endsWith('/payments')) data = { payments: [], totalPaid: 0 };
    else if (p.endsWith('/plan-change')) data = { name: 'Local de prueba', plan: 'FULL', priceCLP: 29000, applies: 'next', dueAt: vence, scheduled: null };
    else if (p.endsWith('/modules')) data = { plan: 'FULL', modules: [] };
    else if (p.endsWith('/config/plans')) data = [];
    else if (p === '/cartera') data = [];
    else if (p.endsWith('/online-payments')) data = { available: true, enabled: false, feeOnlinePct: 3, feePointPct: 3, source: 'db' };
    else if (p.endsWith('/portfolio-alerts')) data = { ready: true, unread: 0, items: [] };
    else if (/alerts/.test(p)) data = { alerts: [{ id: 'a1', type: 'TRIAL_EXPIRED', severity: 'critical', title: 'Trial vencido', message: 'Local de prueba', tenantId: TA, tenantName: 'Local de prueba', createdAt: vence }], total: 1, critical: 1 };
    else if (p === '/tenants') data = [local];
    else if (p.endsWith('/health')) data = [];
    await r.fulfill({ json: { success: true, data } });
  });

  // Lista: fila en prueba
  await page.goto('/superadmin/tenants');
  const boton = page.getByTestId('sa-transferencia');
  await expect(boton).toHaveCount(1, { timeout: 70000 });
  await expect(boton).toHaveText('Registrar transferencia · +30 días');
  await expect(page.getByRole('button', { name: 'Cortesía +7' })).toHaveCount(1);
  expect((await boton.boundingBox())!.height, 'boton de 44 px').toBeGreaterThanOrEqual(44);
  await shot(page, 'F32', '01_lista');

  // Modal: datos, monto de la ficha, fecha de hoy y vencimiento del servidor
  await boton.click();
  const modal = page.getByTestId('sa-transf-modal');
  const monto = page.getByTestId('sa-transf-monto');
  const fecha = page.getByTestId('sa-transf-fecha');
  const confirmar = page.getByTestId('sa-transf-confirmar');
  await expect(page.getByTestId('sa-transf-local')).toContainText('Local de prueba');
  await expect(page.getByTestId('sa-transf-local')).toContainText('02-01-2027');
  await expect(monto).toHaveValue('29000');
  await expect(fecha).toHaveValue('2027-01-05');
  await expect(fecha).toHaveAttribute('max', '2027-01-05');
  await expect(fecha).toHaveAttribute('min', '2026-12-06');
  await expect(page.getByTestId('sa-transf-hasta')).toHaveText('Quedará activo hasta 04-02-2027');
  await expect(modal.getByTestId('sa-transf-aviso-monto')).toHaveCount(0);
  await expect(modal.getByTestId('sa-transf-aviso-cortesia')).toHaveCount(0);
  await shot(page, 'F32', '02_modal');

  // Fecha atrasada recalcula; una que deja el local vencido no se puede registrar
  await fecha.fill('2027-01-02');
  await expect(page.getByTestId('sa-transf-hasta')).toHaveText('Quedará activo hasta 01-02-2027');
  await fecha.fill('2026-12-20');
  await expect(page.getByTestId('sa-transf-hasta')).toContainText('quedaría vencido');
  await expect(confirmar).toBeDisabled();
  await fecha.fill('2027-01-05');
  for (const malo of ['0', '-5', 'abc', '', '29,5', '1000001']) { await monto.fill(malo); await expect(confirmar, malo).toBeDisabled(); }

  // Monto distinto avisa y deja registrar; doble clic = un solo envio
  await monto.fill('25.000');
  await expect(page.getByTestId('sa-transf-aviso-monto')).toContainText('el precio no cambia');
  await page.getByTestId('sa-transf-nota').fill('Banco Estado');
  await shot(page, 'F32', '03_monto_distinto');
  await confirmar.dblclick();
  await expect(modal).toHaveCount(0);
  await expect(page.getByText('Transferencia registrada: activo hasta el 04-02-2027')).toBeVisible();
  expect(enviados.length).toBe(1);
  expect(enviados[0]).toMatchObject({ amount: 25000, paidOn: '2027-01-05', note: 'Banco Estado' });
  expect(enviados[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);

  // Corte de red: el reintento usa la misma clave. Duplicado: pide confirmacion
  respuesta = 'red';
  await boton.click();
  await expect(page.getByTestId('sa-transf-hasta')).toContainText('04-02-2027');
  await confirmar.click();
  await expect.poll(() => enviados.length).toBe(2);
  respuesta = 'duplicado';
  await expect(confirmar).toBeEnabled();
  await confirmar.click();
  await expect(page.getByTestId('sa-transf-aviso-duplicado')).toBeVisible();
  await expect(confirmar).toHaveText('Registrar igual');
  await shot(page, 'F32', '04_duplicado');
  await monto.fill('28000');
  await expect(confirmar, 'otro monto: ya no es el duplicado').toHaveText('Registrar');
  await monto.fill('29000');
  await confirmar.click();
  await expect(confirmar).toHaveText('Registrar igual');
  await confirmar.click();
  await expect(modal).toHaveCount(0);
  expect(new Set(enviados.slice(1).map((e) => e.idempotencyKey)).size, 'una clave por ventana').toBe(1);
  expect(enviados[1].idempotencyKey).not.toBe(enviados[0].idempotencyKey);
  expect(enviados[enviados.length - 1].confirmDuplicate).toBe(true);

  // Alertas del panel principal
  await page.goto('/superadmin');
  await expect(boton.first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('button', { name: 'Cortesía +7' }).first()).toBeVisible();
  await boton.first().scrollIntoViewIfNeeded();
  await shot(page, 'F32', '05_alertas');

  // Ficha: encabezado, Administracion de periodo y Cobranza; avisos de cortesia sin historial y de cambio de plan
  desconocida = true;
  await page.goto(`/superadmin/tenants/${TA}`);
  await expect(page.getByTestId('sa-cobranza').getByTestId('sa-transferencia')).toBeVisible({ timeout: 30000 });
  await expect(boton).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Cortesía +7' })).toHaveCount(3);
  expect((await page.getByRole('heading', { name: 'Local de prueba', level: 1 }).boundingBox())!.height, 'el nombre cabe en una linea').toBeLessThan(45);
  await shot(page, 'F32', '06_ficha');
  await page.getByTestId('sa-cobranza').scrollIntoViewIfNeeded();
  await shot(page, 'F32', '07_ficha_cobranza');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByTestId('sa-cobranza').getByTestId('sa-transferencia').click();
  await expect(page.getByTestId('sa-transf-aviso-cortesia')).toContainText('Se cuenta desde la fecha de pago');
  await expect(page.getByTestId('sa-transf-aviso-plan')).toBeVisible();
  await confirmar.scrollIntoViewIfNeeded();
  await expect(confirmar).toBeInViewport();
  await shot(page, 'F32', '08_modal_360');

  // Cancelado: bloqueado (Administracion de periodo ya se ocultaba en ese caso)
  await page.setViewportSize({ width: 1366, height: 800 });
  estado = 'CANCELLED';
  await page.goto(`/superadmin/tenants/${TA}`);
  await expect(boton).toHaveCount(2, { timeout: 30000 });
  for (let i = 0; i < 2; i++) await expect(boton.nth(i)).toBeDisabled();
});

// SA-TRANSF-B: "Cortesía +7" en un local pagado informa el periodo, y Registrar pago avisa si el monto no es el de la ficha.
test('F32 Superadmin: Cortesia +7 en local pagado y aviso de monto en Registrar pago', async ({ page }) => {
  assertFlow('F32');
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1366, height: 800 });
  await esperarCupoGuarda('superadmin');
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);
  const vence = '2027-01-10T15:00:00.000Z';
  const local = { id: TA, name: 'Local de prueba', slug: 'local-prueba', status: 'ACTIVE', plan: 'FULL', isArchived: false, isTest: false, created_at: '2026-11-01T12:00:00.000Z', trialEndsAt: null, subscriptions: { plan: 'FULL', priceCLP: 29000, status: 'ACTIVE', currentPeriodEnd: vence }, _count: { users: 1 } };
  const enviados: any[] = [];
  await page.route('**/api/superadmin/**', async (r) => {
    const m = r.request().method(); const p = new URL(r.request().url()).pathname.replace('/api/superadmin', '');
    let data: any = {};
    if (p.endsWith('/extend-trial') && m === 'PUT') { enviados.push(p); data = { ok: true, newPeriodEnd: '2027-01-17T15:00:00.000Z', previousPeriodEnd: vence, plan: 'FULL' }; }
    else if (p === '/payments' && m === 'POST') { enviados.push(r.request().postDataJSON()); data = { id: 'x', status: 'PAID' }; }
    else if (p.endsWith('/detail')) data = { tenant: local, kpis: {}, users: [], recentOrders: [], printers: [], notes: [], chart14: [] };
    else if (p.endsWith('/cobranza')) data = { status: 'ACTIVE', plan: 'FULL', planLabel: 'FULL', priceCLP: 29000, graceDays: 3, dueAt: vence, daysToDue: 5, inGrace: false, payUntil: '2027-01-13', blockAt: null, blocked: false };
    else if (p.startsWith('/payments/')) { await r.fulfill({ status: 404, json: { success: false, error: 'simulado' } }); return; }
    else if (p.endsWith('/payments')) data = { payments: [], totalPaid: 0, total: 0 };
    else if (p.endsWith('/plan-change')) data = { name: 'Local de prueba', plan: 'FULL', priceCLP: 29000, applies: 'next', dueAt: vence, scheduled: null };
    else if (p.endsWith('/modules')) data = { plan: 'FULL', modules: [] };
    else if (p.endsWith('/online-payments')) data = { available: true, enabled: false, feeOnlinePct: 3, feePointPct: 3, source: 'db' };
    else if (p.endsWith('/config/plans')) data = [{ id: '1', plan: 'FULL', displayName: 'Full', priceCLP: 34000, isActive: true }];
    else if (p.endsWith('/portfolio-alerts')) data = { ready: true, unread: 0, items: [] };
    else if (/alerts/.test(p)) data = { alerts: [], total: 0, critical: 0 };
    else if (p === '/tenants') data = [local];
    await r.fulfill({ json: { success: true, data } });
  });

  await page.goto(`/superadmin/tenants/${TA}`);
  const mas7 = page.getByRole('button', { name: 'Cortesía +7' }).first();
  await expect(mas7).toBeVisible({ timeout: 70000 });
  await mas7.click();
  await expect(page.getByText('Cortesía +7: activo hasta el 17-01-2027')).toBeVisible();
  expect(enviados).toEqual([`/tenants/${TA}/extend-trial`]);

  const aviso = page.getByTestId('sa-pago-aviso-monto');
  await page.getByRole('button', { name: /Registrar pago/ }).first().click();
  const monto = page.locator('input[type="number"][placeholder="Monto de plan_config"]');
  await expect(monto).toHaveValue('29000');
  await expect(aviso, 'monto igual: sin aviso').toHaveCount(0);
  await monto.fill('25000');
  await expect(aviso).toContainText('no cambia el precio');
  await expect(aviso).toContainText('$29.000');
  await shot(page, 'F32', '09_pago_ficha');
  await page.getByRole('button', { name: '✅ Registrar' }).click();
  await expect(page.getByText('Pago registrado')).toBeVisible();
  expect(enviados[1]).toMatchObject({ amount: '25000', status: 'PAID' });

  await page.goto('/superadmin/payments');
  await page.getByRole('button', { name: /Registrar pago/ }).first().click();
  await page.locator('select').filter({ hasText: 'Seleccionar cliente' }).selectOption(TA);
  const monto2 = page.locator('input[type="number"][placeholder="29990"]');
  await expect(monto2).toHaveValue('29000');
  await expect(aviso).toHaveCount(0);
  await monto2.fill('34000');
  await expect(aviso).toContainText('no cambia el precio');
  await shot(page, 'F32', '10_pago_pagos');
});
