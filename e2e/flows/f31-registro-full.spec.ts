// F31 (LOTE-REGISTRO-FULL): /register sin eleccion de plan. El alta se intercepta (no crea locales); el servidor se prueba en la bateria propia.
import { test, expect, shot } from '../lib/base';
import { assertFlow, baseURL } from '../lib/guard';

test('F31 registro: prueba gratis del plan Full, sin elegir plan', async ({ page }) => {
  assertFlow('F31');
  test.setTimeout(60_000);
  let cuerpo: any = null;
  await page.route('**/onboarding/register', async (r: any) => {
    cuerpo = r.request().postDataJSON();
    await r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Este email ya está registrado' }) });
  });
  for (const [ancho, alto, foto] of [[1280, 900, '01_registro'], [360, 740, '02_registro_360']] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.goto(new URL('/register', baseURL()).toString());
    await expect(page.getByTestId('registro-plan-texto')).toHaveText('Prueba gratis del plan Full · después $29.000 (antes $34.000)', { timeout: 20000 });
    await expect(page.locator('body')).not.toContainText(/b[aá]sico|elige tu plan|cambiar de plan|19\.900/i);
    expect(await page.getByTestId('registro-plan').locator('button, input, a').count(), 'nada que elegir').toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'sin desborde').toBe(true);
    await shot(page, 'F31', foto);
  }
  await page.locator('input[name=restaurantName]').fill('Local E2E');
  await page.locator('input[name=city]').fill('Chillán'); // LOTE 349-B
  await page.locator('input[name=ownerName]').fill('Prueba E2E');
  await page.locator('input[name=email]').fill('f31@example.test');
  const clave = `Prueba${Date.now() % 10000}x`;
  await page.locator('input[name=password]').fill(clave);
  await page.locator('input[name=confirmPassword]').fill(clave);
  await page.getByRole('button', { name: 'Crear cuenta gratis' }).click();
  await expect(page.getByText('Este email ya está registrado', { exact: false }).first()).toBeVisible({ timeout: 15000 });
  expect(Object.keys(cuerpo), 'la pantalla no manda plan').not.toContain('plan');
});
