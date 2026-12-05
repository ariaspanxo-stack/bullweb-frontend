// F17 (LOTE 345-B): pagina de Suscripcion con flag elegir_plan. Sandbox LOCAL en Full 34.000 vencido ayer (gracia), misma precondicion SQL del F15 (flag=true).
// El boton "Pagar ahora" de /subscription abre el selector (montos del servidor) y paga el plan elegido. No se llega a Flow: el POST se intercepta.
import { test, expect, shot, goto, loginPanel, api, creds } from '../lib/base';
import { assertFlow, baseURL } from '../lib/guard';

test('F17 Suscripcion con flag: Pagar ahora abre Basico y Full, aviso sin cupones, paga el plan elegido', async ({ page }) => {
  assertFlow('F17');
  test.setTimeout(120_000);
  const c = creds();
  const token = await loginPanel(page, c.admin);
  const o = (await api(page, 'GET', '/billing/plan-options', token)).data;
  expect(o?.enabled, `plan-options=${JSON.stringify(o)}`).toBe(true);
  const cap: { body: unknown; n: number } = { body: 'SIN_POST', n: 0 };
  await page.route('**/api/payments/flow/create', async (route: any) => {
    cap.n++;
    const raw = route.request().postData();
    cap.body = raw ? JSON.parse(raw) : null;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ flowUrl: new URL('/restaurant?pago=simulado', baseURL()).toString() }) });
  });

  await goto(page, '/subscription');
  const pagar = page.getByTestId('sub-pagar');
  await expect(pagar).toBeVisible({ timeout: 20000 });
  await shot(page, 'F17', '01_suscripcion_pagar_ahora');
  await pagar.click();
  const modal = page.getByTestId('plan-choice-modal');
  await expect(modal).toBeVisible({ timeout: 15000 });
  expect(cap.n, 'abrir el selector no paga').toBe(0);
  await expect(page.getByTestId('plan-price-BASICO')).toContainText('$19.900');
  await expect(page.getByTestId('plan-price-TODO')).toContainText('$34.000');
  expect(await modal.evaluate((el) => el.parentElement?.tagName), 'selector por portal en body').toBe('BODY');
  await page.getByTestId('plan-card-BASICO').click();
  const aviso = page.getByTestId('plan-aviso-basico');
  await expect(aviso).toContainText('Tus cupones siguen activos');
  await expect(aviso).toContainText('automatizaciones de fidelización');
  await expect(page.getByTestId('plan-pagar')).toContainText('$19.900');
  await shot(page, 'F17', '02_basico_elegido');

  await page.getByTestId('plan-pagar').click();
  await page.waitForURL((u) => u.searchParams.get('pago') === 'simulado', { timeout: 15000 });
  expect(cap.n).toBe(1);
  expect(cap.body, 'el front manda solo el plan; el monto lo calcula el servidor').toEqual({ plan: 'BASICO' });
  await shot(page, 'F17', '03_redirigido_a_flow_simulado');
});
