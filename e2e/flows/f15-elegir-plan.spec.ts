// F15 y F16 (LOTE 345): elegir plan al vencer. Sandbox LOCAL en Full 34.000 vencido ayer (gracia), por precondicion SQL de run.mjs.
// F15 con el flag elegir_plan encendido: el aviso de gracia abre el modal con Basico y Full (montos del servidor) y paga con el plan elegido.
// F16 con el flag apagado: el aviso paga como siempre (POST sin cuerpo, sin modal). En ninguno se llega a Flow: el POST se intercepta.
import { test, expect, shot, goto, loginPanel, api, creds } from '../lib/base';
import { assertFlow, baseURL } from '../lib/guard';

const capturarPago = async (page: any) => {
  const cap: { body: unknown; n: number } = { body: 'SIN_POST', n: 0 };
  await page.route('**/api/payments/flow/create', async (route: any) => {
    cap.n++;
    const raw = route.request().postData();
    cap.body = raw ? JSON.parse(raw) : null;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ flowUrl: new URL('/restaurant?pago=simulado', baseURL()).toString() }) });
  });
  return cap;
};

test('F15 elegir plan con flag: aviso de gracia abre Basico y Full y paga el plan elegido', async ({ page }) => {
  assertFlow('F15');
  test.setTimeout(120_000);
  const c = creds();
  const token = await loginPanel(page, c.admin);
  const o = (await api(page, 'GET', '/billing/plan-options', token)).data;
  const precio = (p: string) => o?.options?.find((x: any) => x.plan === p)?.priceCLP;
  expect(o?.enabled, `plan-options=${JSON.stringify(o)}`).toBe(true);
  expect(precio('BASICO')).toBe(19900);
  expect(precio('TODO')).toBe(34000);
  const cap = await capturarPago(page);

  await goto(page, '/restaurant');
  await expect(page.getByTestId('grace-banner')).toBeVisible({ timeout: 20000 });
  await page.getByTestId('grace-pagar').click();
  const modal = page.getByTestId('plan-choice-modal');
  await expect(modal).toBeVisible({ timeout: 15000 });
  expect(cap.n, 'abrir el modal no paga').toBe(0);
  await expect(page.getByTestId('plan-price-BASICO')).toContainText('$19.900');
  await expect(page.getByTestId('plan-price-TODO')).toContainText('$34.000');
  const portal = await modal.evaluate((el) => ({ padre: el.parentElement?.tagName, z: getComputedStyle(el).zIndex, color: getComputedStyle(el.querySelector('[data-testid="plan-price-BASICO"]') as Element).color, peso: getComputedStyle(el.querySelector('[data-testid="plan-price-BASICO"]') as Element).fontWeight }));
  expect(portal.padre, 'modal por portal en body').toBe('BODY');
  expect(portal.z, 'z-100').toBe('100');
  expect(portal.color, 'monto naranja F97316').toBe('rgb(249, 115, 22)');
  expect(Number(portal.peso), 'monto en negrita').toBeGreaterThanOrEqual(700);
  if (o.preselect === null) {
    await expect(page.getByTestId('plan-pagar'), 'fin de trial: sin preseleccion').toBeDisabled();
  } else {
    await expect(page.getByTestId(`plan-card-${o.preselect}`), 'renovacion: plan actual preseleccionado').toHaveAttribute('aria-pressed', 'true');
  }
  await shot(page, 'F15', '01_modal_dos_planes');

  await page.getByTestId('plan-card-BASICO').click();
  await expect(page.getByTestId('plan-aviso-basico')).toBeVisible();
  await expect(page.getByTestId('plan-pagar')).toContainText('$19.900');
  for (const id of ['plan-card-BASICO', 'plan-card-TODO', 'plan-pagar']) {
    const h = (await page.getByTestId(id).boundingBox())?.height ?? 0;
    expect(h, `${id} alto >= 44`).toBeGreaterThanOrEqual(44);
  }
  await shot(page, 'F15', '02_basico_elegido');

  await page.getByTestId('plan-pagar').click();
  await page.waitForURL((u) => u.searchParams.get('pago') === 'simulado', { timeout: 15000 });
  expect(cap.n).toBe(1);
  expect(cap.body, 'el front manda solo el plan; el monto lo calcula el servidor').toEqual({ plan: 'BASICO' });
  await shot(page, 'F15', '03_redirigido_a_flow_simulado');
});

test('F16 elegir plan sin flag: el aviso paga como siempre', async ({ page }) => {
  assertFlow('F16');
  test.setTimeout(120_000);
  const c = creds();
  const token = await loginPanel(page, c.admin);
  const o = (await api(page, 'GET', '/billing/plan-options', token)).data;
  expect(o?.enabled, `plan-options=${JSON.stringify(o)}`).toBe(false);
  const cap = await capturarPago(page);

  await goto(page, '/restaurant');
  await expect(page.getByTestId('grace-banner')).toBeVisible({ timeout: 20000 });
  await shot(page, 'F16', '01_aviso_gracia');
  await page.getByTestId('grace-pagar').click();
  await page.waitForURL((u) => u.searchParams.get('pago') === 'simulado', { timeout: 15000 });
  await expect(page.getByTestId('plan-choice-modal')).toHaveCount(0);
  expect(cap.n).toBe(1);
  expect(cap.body, 'mismo POST de siempre: sin cuerpo').toBeNull();
  await shot(page, 'F16', '02_pago_directo');
});
