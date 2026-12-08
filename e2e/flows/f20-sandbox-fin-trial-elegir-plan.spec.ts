// F20 (LOTE 346, SOLO SANDBOX de produccion, orden 346 punto 8): pantalla de FIN DE TRIAL con el flag elegir_plan del sandbox
// encendido. Elige Basico -> pantalla de pago de Flow; vuelve y elige Full -> pantalla de pago de Flow. Nunca paga.
// El sandbox esta ACTIVE hasta 2027: solo dentro del navegador /billing/status se responde como trial vencido (TRIAL, trialActive=false,
// TRIAL_ENDED) y se dispara el aviso de bloqueo; la BD no se toca. plan-options y flow/create son los reales de produccion.
// El monto lo calcula el servidor: Basico = plan_config 19.900; Full = la ficha del sandbox (TODO 29.000; un local real en TODO cobra 34.000).
// Deja 2 PENDING del sandbox sin pagar (Basico con concept UPGRADE_PLAN:BASICO y Full sin concept); la lectura posterior los verifica.
import { test, expect, shot, goto, loginPanel, api, creds } from '../lib/base';
import { assertFlow } from '../lib/guard';

const clp = (n: number) => `$${n.toLocaleString('es-CL')}`;

test('F20 sandbox: fin de trial abre el selector; Basico y Full llegan a Flow sin pagar', async ({ page }) => {
  assertFlow('F20');
  test.setTimeout(200_000);
  const c = creds();
  const token = await loginPanel(page, c.admin);
  const o = (await api(page, 'GET', '/billing/plan-options', token)).data;
  const precio = (p: string): number => o?.options?.find((x: any) => x.plan === p)?.priceCLP;
  expect(o?.enabled, `plan-options=${JSON.stringify(o)}`).toBe(true);
  expect(precio('BASICO'), 'Basico del servidor').toBe(19900);
  expect(precio('TODO'), 'Full del servidor = ficha del sandbox').toBeGreaterThan(0);
  console.log(`F20 plan-options context=${o.context} current=${o.current} BASICO=${precio('BASICO')} TODO=${precio('TODO')}`);

  await page.route('**/api/billing/status', async (route: any) => {
    const r = await route.fetch();
    const j = await r.json();
    const d = j && typeof j === 'object' && j.data && typeof j.data === 'object' ? j.data : j;
    Object.assign(d, { status: 'TRIAL', trialActive: false, expiredReason: 'TRIAL_ENDED', inGrace: false });
    await route.fulfill({ response: r, json: j });
  });
  const posts: { body: unknown; status: number }[] = [];
  page.on('response', async (rs: any) => {
    if (rs.url().endsWith('/api/payments/flow/create') && rs.request().method() === 'POST') {
      const raw = rs.request().postData();
      posts.push({ body: raw ? JSON.parse(raw) : null, status: rs.status() });
    }
  });

  for (const [i, plan] of (['BASICO', 'TODO'] as const).entries()) {
    await goto(page, '/restaurant');
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.dispatchEvent(new Event('billing:payment_required')));
    await expect(page.getByText('Tu período de prueba terminó')).toBeVisible({ timeout: 20000 });
    if (i === 0) await shot(page, 'F20', '01_fin_de_trial');
    await page.getByRole('button', { name: /Pagar/ }).first().click();
    const modal = page.getByTestId('plan-choice-modal');
    await expect(modal).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('plan-price-BASICO')).toContainText(clp(19900));
    await expect(page.getByTestId('plan-price-TODO')).toContainText(clp(precio('TODO')));
    // La preseleccion la decide el servidor (context): el sandbox tiene pagos PAID y responde RENEWAL (Full preseleccionado);
    // un local real en fin de trial responde TRIAL sin preseleccion (lo prueban la bateria 345/346 y el F15 local).
    if (o.preselect === null) await expect(page.getByTestId('plan-pagar'), 'TRIAL: sin preseleccion').toBeDisabled();
    else await expect(page.getByTestId(`plan-card-${o.preselect}`), 'RENEWAL: plan actual preseleccionado').toHaveAttribute('aria-pressed', 'true');
    if (i === 0) await shot(page, 'F20', '02_selector');
    await page.getByTestId(`plan-card-${plan}`).click();
    await expect(page.getByTestId('plan-pagar')).toContainText(clp(precio(plan)));
    await shot(page, 'F20', `0${3 + i * 2}_${plan === 'BASICO' ? 'basico' : 'full'}_elegido`);
    await page.getByTestId('plan-pagar').click();
    await page.waitForURL((u) => u.host === 'www.flow.cl', { timeout: 30000 });
    await page.waitForTimeout(4000);
    const enFlow = (await page.locator('body').innerText().catch(() => '')).includes(clp(precio(plan)).slice(1));
    console.log(`F20 ${plan} flow_host=${new URL(page.url()).host} flow_path=${new URL(page.url()).pathname} monto_visible_en_flow=${enFlow} (token no se imprime)`);
    await shot(page, 'F20', `0${4 + i * 2}_flow_${plan === 'BASICO' ? 'basico' : 'full'}_sin_pagar`);
    await page.goto('about:blank'); // se sale de Flow sin pagar
  }
  expect(posts.length, 'dos POST flow/create').toBe(2);
  expect(posts.map((p) => p.status), 'los dos 200').toEqual([200, 200]);
  expect(posts.map((p) => p.body), 'el front manda solo el plan').toEqual([{ plan: 'BASICO' }, { plan: 'TODO' }]);
});
