// F16 (LOTE 345): elegir plan con el flag APAGADO. Sandbox LOCAL en Full 34.000 vencido ayer (gracia), precondicion SQL de run.mjs (flag=false).
// El aviso de gracia paga como siempre: POST sin cuerpo y sin modal. No se llega a Flow: el POST se intercepta.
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
