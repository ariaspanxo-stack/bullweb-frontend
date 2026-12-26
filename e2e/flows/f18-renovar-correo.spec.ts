// F18 (LOTE 345-B, rehecho en LOTE-PLAN-UNICO): pagina publica /renovar del link del correo, sin sesion.
// 1) token invalido contra el backend real del montaje: mensaje de error y salida a login.
// 2) datos simulados (el sandbox local es isTest y el backend rechaza su token por diseno; el backend se prueba en la bateria propia):
//    solo el plan del local con su precio; al pagar va a /payments/flow/renew con el mismo token, sin plan ni monto.
import { test, expect, shot } from '../lib/base';
import { assertFlow, baseURL } from '../lib/guard';

const DATOS = { enabled: false, tenantName: 'Tu Mejor Sabor', charge: { plan: 'FULL', label: 'FULL', priceCLP: 29000, listPriceCLP: 34000, scheduled: false } };

test('F18 link del correo: /renovar muestra solo el plan del local y paga con el token', async ({ page }) => {
  assertFlow('F18');
  test.setTimeout(90_000);

  await page.goto(new URL('/renovar?token=malo.token', baseURL()).toString());
  await expect(page.getByTestId('renovar-error')).toBeVisible({ timeout: 20000 });
  await shot(page, 'F18', '01_token_invalido');

  const pedido: { url: string | null } = { url: null };
  await page.route('**/payments/flow/renew-options?**', async (route: any) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DATOS) });
  });
  await page.route('**/payments/flow/renew?**', async (route: any) => {
    pedido.url = route.request().url();
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body><h1 id="flow-sim">Flow simulado</h1></body></html>' });
  });

  await page.goto(new URL('/renovar?token=TOK345B.firmado', baseURL()).toString());
  const modal = page.getByTestId('plan-pay-modal');
  await expect(modal).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Tu Mejor Sabor')).toBeVisible();
  await expect(page.getByTestId('plan-precio-normal')).toHaveText('$34.000');
  await expect(page.getByTestId('plan-precio-local')).toHaveText('$29.000');
  await expect(modal).not.toContainText(/b[aá]sico/i);
  expect(await page.getByRole('button', { name: 'Cerrar' }).count(), 'sin boton de cerrar en la pagina publica').toBe(0);
  await shot(page, 'F18', '02_plan_unico_publico');

  await page.getByTestId('plan-pagar').click();
  await expect(page.locator('#flow-sim')).toBeVisible({ timeout: 15000 });
  const u = new URL(pedido.url as string);
  expect(u.pathname.endsWith('/payments/flow/renew')).toBe(true);
  expect([...u.searchParams.entries()], 'solo el token: plan y monto los pone el servidor').toEqual([['token', 'TOK345B.firmado']]);
});
