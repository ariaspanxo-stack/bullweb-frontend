// F19 (LOTE 345-B, SOLO SANDBOX de produccion): con el flag elegir_plan del sandbox tu-mejor-sabor-216e63 encendido,
// abrir el selector, elegir Basico y llegar a la pantalla de pago de Flow SIN PAGAR.
// El sandbox esta ACTIVE hasta 2027: para que /subscription muestre "Pagar ahora" solo se marca inGrace en la respuesta
// de /billing/status dentro del navegador (no se toca la BD). plan-options y flow/create son los reales de produccion.
// Deja 1 PENDING de 19.900 (UPGRADE_PLAN:BASICO) del sandbox sin pagar; el flujo no completa el pago.
import { test, expect, shot, goto, loginPanel, api, creds } from '../lib/base';
import { assertFlow } from '../lib/guard';

test('F19 sandbox: selector en Suscripcion, elige Basico y llega a Flow sin pagar', async ({ page }) => {
  assertFlow('F19');
  test.setTimeout(150_000);
  const c = creds();
  const token = await loginPanel(page, c.admin);
  const o = (await api(page, 'GET', '/billing/plan-options', token)).data;
  const precio = (p: string) => o?.options?.find((x: any) => x.plan === p)?.priceCLP;
  expect(o?.enabled, `plan-options=${JSON.stringify(o)}`).toBe(true);
  expect(precio('BASICO'), 'Basico del servidor').toBe(19900);
  console.log(`F19 plan-options context=${o.context} current=${o.current} preselect=${o.preselect} BASICO=${precio('BASICO')} TODO=${precio('TODO')}`);

  await page.route('**/api/billing/status', async (route: any) => {
    const r = await route.fetch();
    const j = await r.json();
    const d = j && typeof j === 'object' && j.data && typeof j.data === 'object' ? j.data : j;
    d.inGrace = true;
    await route.fulfill({ response: r, json: j });
  });
  const cap: { body: unknown; flowUrl: string | null; status: number } = { body: null, flowUrl: null, status: 0 };
  page.on('request', (rq: any) => { if (rq.url().endsWith('/api/payments/flow/create') && rq.method() === 'POST') { const raw = rq.postData(); cap.body = raw ? JSON.parse(raw) : null; } });
  page.on('response', async (rs: any) => {
    if (rs.url().endsWith('/api/payments/flow/create') && rs.request().method() === 'POST') {
      cap.status = rs.status();
      try { cap.flowUrl = (await rs.json())?.flowUrl ?? null; } catch { cap.flowUrl = null; }
    }
  });

  await goto(page, '/subscription');
  await expect(page.getByTestId('sub-pagar')).toBeVisible({ timeout: 20000 });
  await page.getByTestId('sub-pagar').click();
  await expect(page.getByTestId('plan-choice-modal')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('plan-price-BASICO')).toContainText('$19.900');
  await shot(page, 'F19', '01_selector_sandbox_prod');
  await page.getByTestId('plan-card-BASICO').click();
  await expect(page.getByTestId('plan-aviso-basico')).toContainText('Tus cupones siguen activos');
  await expect(page.getByTestId('plan-pagar')).toContainText('$19.900');
  await shot(page, 'F19', '02_basico_elegido');

  await page.getByTestId('plan-pagar').click();
  await page.waitForURL((u) => u.host === 'www.flow.cl', { timeout: 30000 });
  expect(cap.status, 'flow/create respondio 200').toBe(200);
  expect(cap.body, 'el front manda solo el plan').toEqual({ plan: 'BASICO' });
  expect(new URL(page.url()).host, 'pantalla de pago de Flow (el cuerpo de la respuesta ya no se lee tras navegar)').toBe('www.flow.cl');
  await page.waitForTimeout(4000);
  await shot(page, 'F19', '03_pantalla_de_pago_flow_sin_pagar');
  console.log(`F19 flow_host=${new URL(page.url()).host} flow_path=${new URL(page.url()).pathname} (token no se imprime)`);
  await page.goto('about:blank'); // se sale de Flow sin pagar
});
