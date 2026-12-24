// F27 (LOTE-VUELVE, solo bullweb_test): pantalla "Te extrañamos". Interruptor, dias con conteo, cupon, vista previa, aviso de cupo y prueba al correo propio.
// El correo de prueba llega a un SMTP falso de este proceso (puerto backend + 1000, ver montaje.sh). Los ajustes del local se reponen al final.
import { test, expect, shot, goto, loginPanel, creds } from '../lib/base';
import { spawnSync } from 'node:child_process';
import { createServer, type Server } from 'node:net';
import { assertFlow, loadEnvFile, puerto, SANDBOX_TENANT_ID as TA } from '../lib/guard';

const F = 'F27';
function psql(sql: string): string {
  const r = spawnSync(`${loadEnvFile().E2E_PG_BIN}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}
const recibidos: string[] = [];
let smtp: Server;
const borrar = () => psql(`DELETE FROM campaign_logs WHERE "customerId" LIKE 'f27-%'; DELETE FROM orders WHERE id LIKE 'f27-%'; DELETE FROM customers WHERE id LIKE 'f27-%'; DELETE FROM coupons WHERE code = 'F27VUELVE'`);

test.beforeAll(async () => {
  assertFlow(F);
  borrar();
  psql(`DROP TABLE IF EXISTS _bkf27; CREATE TABLE _bkf27 AS SELECT id, settings FROM tenants WHERE id = '${TA}'`);
  psql(`UPDATE tenants SET settings = settings || '{"emailMonthlyLimit": 1000, "autoInactiveEnabled": true}'::jsonb WHERE id = '${TA}'`);
  [20, 40, 45, 70, 100].forEach((d, i) => psql(`INSERT INTO customers (id, name, email, "tenantId", "updatedAt") VALUES ('f27-${i}', 'F27 Cliente ${i}', 'f27-${i}@cliente.test', '${TA}', now()); INSERT INTO orders (id, "orderNumber", type, status, "userId", "waiterId", "customerId", subtotal, total, "createdAt", "updatedAt", "tenantId") SELECT 'f27-o${i}', 'F27-${i}', 'TAKEAWAY', 'PAID', u.id, u.id, 'f27-${i}', 1000, 1000, now() - interval '${d} days', now(), '${TA}' FROM users u WHERE u."tenantId" = '${TA}' ORDER BY u."createdAt" LIMIT 1`));
  smtp = createServer((s) => {
    let datos = false; let cola = ''; s.on('error', () => {}); s.write('220 falso\r\n');
    s.on('data', (d) => {
      const t = d.toString('latin1');
      if (datos) { cola = (cola + t).slice(-5); if (cola === '\r\n.\r\n') { datos = false; cola = ''; s.write('250 ok\r\n'); } return; }
      if (/^EHLO/i.test(t)) s.write('250-falso\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH/i.test(t)) s.write('235 ok\r\n');
      else if (/^RCPT/i.test(t)) { recibidos.push(/<([^>]*)>/.exec(t)?.[1] ?? ''); s.write('250 ok\r\n'); } else if (/^DATA/i.test(t)) { datos = true; s.write('354 va\r\n'); } else if (/^QUIT/i.test(t)) s.end('221 chao\r\n'); else s.write('250 ok\r\n');
    });
  });
  await new Promise<void>((ok) => smtp.listen(puerto(4299) + 1000, '127.0.0.1', ok));
});
test.afterAll(() => { smtp?.close(); borrar(); psql(`UPDATE tenants t SET settings = b.settings FROM _bkf27 b WHERE b.id = t.id; DROP TABLE _bkf27`); });

test('F27 Te extrañamos: interruptor, dias, cupon, vista previa, cupo y prueba', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginPanel(page, creds().admin);
  const base = (d: number) => Number(psql(`SELECT count(*) FROM (SELECT c.id FROM customers c JOIN orders o ON o."customerId" = c.id AND o.status <> 'CANCELLED' AND o."deletedAt" IS NULL WHERE c."tenantId" = '${TA}' AND c.email LIKE '%@%.%' AND c."deletedAt" IS NULL AND c.active AND NOT c.is_generic GROUP BY c.id HAVING bool_or(o.status = 'PAID') AND GREATEST(max(o."createdAt"), max(c."lastVisit")) < now() - interval '${d} days') x`));
  const abrir = async () => { await goto(page, '/campaigns'); await page.getByRole('button', { name: 'Te extrañamos' }).click({ timeout: 60000 }); await expect(page.getByTestId('vuelve-tab')).toBeVisible({ timeout: 60000 }); };
  const previa = page.frameLocator('[data-testid="vuelve-previa"]');
  const interruptor = page.getByTestId('vuelve-switch');
  await abrir();

  await test.step('parte apagada, 30 dias, conteo igual a la BD', async () => {
    await expect(interruptor).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('vuelve-dias-30')).toHaveAttribute('aria-checked', 'true');
    for (const d of [15, 30, 60, 90]) await expect(page.getByTestId(`vuelve-dias-${d}`)).toContainText(`${d} días${base(d)}`);
    await expect(page.getByTestId('vuelve-conteo')).toContainText(`${base(30)} clientes`);
    await expect(page.getByText('Al activar esta campaña, esa se apaga.')).toBeVisible();
    await expect(previa.getByText('Ver la carta')).toBeVisible(); await expect(previa.getByText('VUELVE-EJEMPLO')).toHaveCount(0);
    await shot(page, F, '01_apagada');
  });
  await test.step('cupon y vista previa sin guardar', async () => {
    await page.getByTestId('vuelve-cupon-switch').click();
    await expect(previa.getByText('10% de descuento')).toBeVisible(); await expect(previa.getByText('VUELVE-EJEMPLO')).toBeVisible();
    await page.getByTestId('vuelve-pct').fill('150'); await expect(page.getByTestId('vuelve-error')).toContainText('1 a 100'); await expect(page.getByTestId('vuelve-guardar')).toBeDisabled();
    await page.getByTestId('vuelve-pct').fill('15'); await page.getByTestId('vuelve-minimo').fill('12000');
    await expect(previa.getByText('15% de descuento')).toBeVisible(); await expect(previa.getByText(/pedido mínimo \$12\.000/)).toBeVisible();
    expect(psql(`SELECT settings ? 'vuelveCouponPct' FROM tenants WHERE id = '${TA}'`)).toBe('f');
  });
  await test.step('guardar, recargar y encender', async () => {
    await page.getByTestId('vuelve-dias-60').click(); await page.getByTestId('vuelve-guardar').click();
    await expect(page.getByTestId('vuelve-aviso')).toContainText('Cambios guardados'); await expect(interruptor).toHaveAttribute('aria-checked', 'false');
    await interruptor.click(); await expect(page.getByTestId('vuelve-estado')).toContainText('Activada');
    await abrir(); await expect(interruptor).toHaveAttribute('aria-checked', 'true'); await expect(page.getByTestId('vuelve-dias-60')).toHaveAttribute('aria-checked', 'true'); await expect(page.getByTestId('vuelve-pct')).toHaveValue('15');
    expect(psql(`SELECT concat_ws('|', settings->>'autoVuelveEnabled', settings->>'autoInactiveEnabled', settings->>'vuelveDays', settings->>'vuelveCouponPct', settings->>'vuelveCouponMin') FROM tenants WHERE id = '${TA}'`)).toBe('true|false|60|15|12000');
    await expect(previa.getByText('15% de descuento')).toBeVisible(); await shot(page, F, '02_encendida_con_cupon');
  });
  await test.step('tope diario: 20 % por defecto, valida, reparte en dias y se guarda', async () => {
    const tope = page.getByTestId('vuelve-tope'); const texto = page.getByTestId('vuelve-tope-texto');
    await expect(tope).toHaveValue('20'); await expect(texto).toContainText('Hasta 200 correos por día, de 1.000 al mes');
    await tope.fill('0'); await expect(page.getByTestId('vuelve-error')).toContainText('El tope diario va de 1 a 100'); await expect(page.getByTestId('vuelve-guardar')).toBeDisabled();
    psql(`UPDATE tenants SET settings = settings || '{"emailMonthlyLimit": 10}'::jsonb WHERE id = '${TA}'`); await abrir();
    await page.getByTestId('vuelve-dias-30').click(); await tope.fill('10'); await expect(texto).toContainText('Hasta 1 correo por día, de 10 al mes');
    await expect(texto).toContainText(`${Math.min(10, base(30))} días en total`); await expect(page.getByTestId('vuelve-listos')).toContainText('1 recibiría');
    await page.getByTestId('vuelve-guardar').click(); await expect(page.getByTestId('vuelve-aviso')).toContainText('Cambios guardados'); await abrir(); await expect(tope).toHaveValue('10');
    expect(psql(`SELECT settings->>'vuelveDailyPct' FROM tenants WHERE id = '${TA}'`)).toBe('10');
    await tope.scrollIntoViewIfNeeded(); await shot(page, F, '06_tope_diario');
    psql(`UPDATE tenants SET settings = settings || '{"emailMonthlyLimit": 1000}'::jsonb WHERE id = '${TA}'`); await abrir();
  });
  await test.step('prueba a mi correo', async () => {
    await page.getByTestId('vuelve-prueba').click(); await expect(page.getByTestId('vuelve-aviso')).toContainText(`Prueba enviada a ${creds().admin.email}`, { timeout: 30000 });
    expect(recibidos).toEqual([creds().admin.email]); expect(psql(`SELECT count(*) FROM campaign_logs WHERE "tenantId" = '${TA}' AND type = 'VUELVE'`)).toBe('0');
  });
  await test.step('reutilizar un cupon del local y aviso de cupo', async () => {
    psql(`INSERT INTO coupons ("tenantId", code, type, value) VALUES ('${TA}', 'F27VUELVE', 'PERCENTAGE', 20); UPDATE tenants SET settings = settings || '{"emailMonthlyLimit": 1}'::jsonb WHERE id = '${TA}'; INSERT INTO campaign_logs (id, "tenantId", "customerId", type, status) VALUES ('f27-log', '${TA}', 'f27-0', 'WELCOME', 'SENT')`);
    await abrir(); await page.getByTestId('vuelve-cupon-select').selectOption({ label: 'Usar F27VUELVE (20 %)' });
    await expect(previa.getByText('F27VUELVE')).toBeVisible(); await expect(page.getByTestId('vuelve-pct')).toHaveCount(0);
    await expect(page.getByTestId('vuelve-cupo')).toContainText('Te quedan 0 de 1'); await expect(page.getByTestId('vuelve-listos')).toContainText('0 recibirían');
    await page.getByTestId('vuelve-cupo').scrollIntoViewIfNeeded(); await shot(page, F, '03_cupo_y_cupon_del_local');
  });
  await test.step('celular: sin desborde y botones de 44 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 }); await abrir(); await expect(page.getByTestId('vuelve-guardar')).toBeVisible();
    expect(await page.getByTestId('vuelve-tab').evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth)).toBe(true);
    const bajos = await page.getByTestId('vuelve-tab').locator('button, select, input, a').evaluateAll((xs) => xs.filter((x) => x.getBoundingClientRect().height < 44).map((x) => x.outerHTML.slice(0, 80))); expect(bajos).toEqual([]);
    await page.getByTestId('vuelve-tab').scrollIntoViewIfNeeded(); await shot(page, F, '04_celular'); await page.getByTestId('vuelve-guardar').scrollIntoViewIfNeeded(); await shot(page, F, '05_celular_cupon');
  });
  await test.step('apagar', async () => {
    await interruptor.click(); await expect(page.getByTestId('vuelve-estado')).toContainText('Apagada'); expect(psql(`SELECT settings->>'autoVuelveEnabled' FROM tenants WHERE id = '${TA}'`)).toBe('false');
    await page.getByRole('button', { name: 'Automatizaciones' }).click(); await expect(page.getByText('Felicitar cumpleaños')).toBeVisible({ timeout: 60000 }); await expect(page.getByText('Recuperar clientes inactivos')).toHaveCount(0);
  });
});
