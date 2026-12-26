// F17 (LOTE 345-B, rehecho en LOTE-PLAN-UNICO): /subscription y bloqueo por pago. Sandbox LOCAL en Full 29.000 vencido ayer (precondicion del F15).
// La pagina muestra solo el plan del local con su precio y paga directo, sin elegir. Se simula el estado para ver el Basico (sin tachado),
// el cambio programado y la pantalla de bloqueo. No se llega a Flow: el POST se intercepta.
import { test, expect, shot, goto, loginPanel, creds } from '../lib/base';
import { assertFlow, baseURL } from '../lib/guard';

test('F17 Suscripcion y bloqueo: solo el plan del local, su precio y pago directo', async ({ page }) => {
  assertFlow('F17');
  test.setTimeout(150_000);
  await loginPanel(page, creds().admin);
  const cap: { body: unknown; n: number } = { body: 'SIN_POST', n: 0 };
  await page.route('**/api/payments/flow/create', async (route: any) => {
    cap.n++;
    cap.body = route.request().postData();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ flowUrl: new URL('/restaurant?pago=simulado', baseURL()).toString() }) });
  });

  await goto(page, '/subscription');
  const pagar = page.getByTestId('sub-pagar');
  await expect(pagar).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('plan-precio-normal')).toHaveText('$34.000');
  await expect(page.getByTestId('plan-precio-local')).toHaveText('$29.000');
  await expect(page.getByText('Precio de lanzamiento')).toBeVisible();
  for (const t of [/Mejorar/i, /Desbloquea/i, /elige/i, /cambiar (el|de) plan/i]) await expect(page.getByText(t), String(t)).toHaveCount(0);
  await shot(page, 'F17', '01_suscripcion_plan_unico');
  await pagar.click();
  await page.waitForURL((u) => u.searchParams.get('pago') === 'simulado', { timeout: 15000 });
  expect(cap.n, 'paga directo, sin selector').toBe(1);
  expect(cap.body ?? '', 'el front no manda plan ni monto').not.toMatch(/plan|amount|price|monto/i);

  // Basico vencido: su precio, sin tachado
  const simular = async (cambio: (d: any) => any) => {
    await page.unroute('**/api/billing/status');
    await page.route('**/api/billing/status', async (route: any) => {
      const r = await route.fetch();
      const j = await r.json();
      const d = j.data ?? j;
      Object.assign(d, cambio(d));
      await route.fulfill({ response: r, json: j });
    });
  };
  const BAS = { plan: 'BASICO', label: 'BÁSICO', priceCLP: 19900, listPriceCLP: null, scheduled: false };
  await simular((d) => ({ plan: 'BASICO', planLabel: 'BÁSICO', priceCLP: 19900, charge: BAS, subscription: { ...d.subscription, plan: 'BASICO', priceCLP: 19900 } }));
  await goto(page, '/subscription');
  await expect(page.getByTestId('plan-precio-local')).toHaveText('$19.900', { timeout: 20000 });
  await expect(page.getByTestId('plan-precio-normal')).toHaveCount(0);
  await expect(page.getByText('Precio de lanzamiento')).toHaveCount(0);
  await expect(page.getByText(/Mejorar|Desbloquea/i)).toHaveCount(0);
  await shot(page, 'F17', '02_basico_sin_tachado');

  // cambio programado por BullWeb: hoy Full 29.000, desde el proximo cobro Basico 19.900
  await simular(() => ({ charge: { ...BAS, scheduled: true } }));
  await goto(page, '/subscription');
  await expect(page.getByTestId('sub-cambio-programado')).toContainText('$19.900', { timeout: 20000 });
  await shot(page, 'F17', '03_cambio_programado');

  // pantalla de bloqueo
  await page.unroute('**/api/billing/status');
  await simular(() => ({ status: 'PAST_DUE', inGrace: false, expiredReason: 'SUBSCRIPTION_EXPIRED' }));
  await goto(page, '/restaurant');
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('billing:payment_required')));
  await expect(page.getByRole('heading', { name: 'Tu suscripción venció' })).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('plan-precio-normal')).toHaveText('$34.000');
  await expect(page.getByTestId('plan-precio-local')).toHaveText('$29.000');
  await expect(page.getByRole('button', { name: /^Pagar \$29\.000/ })).toBeVisible();
  await shot(page, 'F17', '04_bloqueo_plan_unico');
});
