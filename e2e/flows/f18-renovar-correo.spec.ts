// F18 (LOTE 345-B): pagina publica /renovar del link del correo, sin sesion.
// 1) token invalido contra el backend real del montaje: mensaje de error y salida a login.
// 2) opciones simuladas (el sandbox local es isTest y el backend rechaza su token por diseno; el backend se prueba en la bateria R):
//    Basico y Full, sin preseleccion en fin de trial; al pagar va a /payments/flow/renew con el mismo token y plan=BASICO, sin monto.
import { test, expect, shot } from '../lib/base';
import { assertFlow, baseURL } from '../lib/guard';

const OPCIONES = {
  enabled: true, context: 'TRIAL', current: 'TODO', preselect: null, tenantName: 'Tu Mejor Sabor',
  options: [
    { plan: 'BASICO', label: 'Básico', priceCLP: 19900, current: false },
    { plan: 'TODO', label: 'Full', priceCLP: 34000, current: true },
  ],
};

test('F18 link del correo: /renovar muestra el selector y paga el plan elegido con el token', async ({ page }) => {
  assertFlow('F18');
  test.setTimeout(90_000);

  await page.goto(new URL('/renovar?token=malo.token', baseURL()).toString());
  await expect(page.getByTestId('renovar-error')).toBeVisible({ timeout: 20000 });
  await shot(page, 'F18', '01_token_invalido');

  const pedido: { url: string | null } = { url: null };
  await page.route('**/payments/flow/renew-options?**', async (route: any) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OPCIONES) });
  });
  await page.route('**/payments/flow/renew?**', async (route: any) => {
    pedido.url = route.request().url();
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body><h1 id="flow-sim">Flow simulado</h1></body></html>' });
  });

  await page.goto(new URL('/renovar?token=TOK345B.firmado', baseURL()).toString());
  const modal = page.getByTestId('plan-choice-modal');
  await expect(modal).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Tu Mejor Sabor')).toBeVisible();
  await expect(page.getByTestId('plan-price-BASICO')).toContainText('$19.900');
  await expect(page.getByTestId('plan-price-TODO')).toContainText('$34.000');
  await expect(page.getByTestId('plan-pagar'), 'fin de trial: sin preseleccion').toBeDisabled();
  expect(await page.getByRole('button', { name: 'Cerrar' }).count(), 'sin boton de cerrar en la pagina publica').toBe(0);
  await shot(page, 'F18', '02_selector_publico');

  await page.getByTestId('plan-card-BASICO').click();
  await expect(page.getByTestId('plan-aviso-basico')).toContainText('Tus cupones siguen activos');
  await page.getByTestId('plan-pagar').click();
  await expect(page.locator('#flow-sim')).toBeVisible({ timeout: 15000 });
  const u = new URL(pedido.url as string);
  expect(u.pathname.endsWith('/payments/flow/renew')).toBe(true);
  expect(u.searchParams.get('token')).toBe('TOK345B.firmado');
  expect(u.searchParams.get('plan')).toBe('BASICO');
  expect([...u.searchParams.keys()].sort(), 'solo token y plan: el monto lo calcula el servidor').toEqual(['plan', 'token']);
  await shot(page, 'F18', '03_va_al_cobro_con_plan');
});
