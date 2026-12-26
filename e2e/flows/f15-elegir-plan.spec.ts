// F15 (LOTE 345, rehecho en LOTE-PLAN-UNICO): aviso de gracia. Sandbox LOCAL en Full 29.000 vencido ayer, con el flag elegir_plan ENCENDIDO
// a proposito: aun asi el local ve solo su plan, con $34.000 tachado y su precio en grande. No se llega a Flow: el POST se intercepta.
import { test, expect, shot, goto, loginPanel, api, creds } from '../lib/base';
import { assertFlow, baseURL } from '../lib/guard';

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
