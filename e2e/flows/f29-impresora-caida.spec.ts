// F29 (LOTE-ALERTA-IMPRESORA, solo bullweb_test): la impresora falla 3 veces por la via real (la extension confirma por HTTP), el POS muestra el banner rojo
// y suena una vez, "Reintentar todo" reenvia, la vencida se reimprime desde la lista, y al imprimir el banner se va solo. Tarjeta en Superadmin > Alertas.
import { test, expect, shot, goto, loginPanel, creds, esperarCupoGuarda, pausaApi } from '../lib/base';
import { spawnSync } from 'node:child_process';
import { assertFlow, loadEnvFile, puerto, SANDBOX_TENANT_ID as TA } from '../lib/guard';

const F = 'F29';
test.beforeAll(() => assertFlow(F));
function psql(sql: string): string {
  const r = spawnSync(`${loadEnvFile().E2E_PG_BIN}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}
const [AG, PR, J1, J2, J3, J4] = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((x) => `9057ca29-0000-4000-8000-0000000000${x}`); const KEY = 'f29-agente-local';

test('F29 impresora caida: banner, sonido una vez, reintentar, reimprimir y vuelve', async ({ page }) => {
  test.setTimeout(300_000);
  const limpiar = () => psql(`DELETE FROM print_jobs WHERE printer_id = '${PR}'; DELETE FROM printers WHERE id = '${PR}'; DELETE FROM print_agents WHERE id = '${AG}'`);
  // El sonido se cuenta por osciladores creados: 4 pitidos por aviso
  await page.addInitScript(() => { const o = AudioContext.prototype.createOscillator; (window as any).__pitidos = 0; AudioContext.prototype.createOscillator = function () { (window as any).__pitidos++; return o.call(this); }; });
  let unido = false; page.on('websocket', (ws) => ws.on('framesent', (f) => { if (String(f.payload).includes('joinTenantRoom')) unido = true; }));
  const ack = async (id: string, status: string) => { await pausaApi(); const r = await page.request.patch(`/api/admin/agents/jobs/${id}/ext-ack`, { headers: { 'x-api-key': KEY }, data: { status, error_msg: status === 'failed' ? 'Se ha eliminado la impresora especificada.' : undefined } }); expect(r.status()).toBe(200); };
  const banner = page.getByTestId('impresora-caida-fila').filter({ hasText: 'F29 Cocina' }); const pitidos = () => page.evaluate(() => (window as any).__pitidos as number);
  await page.setViewportSize({ width: 1366, height: 768 });
  await loginPanel(page, creds().admin);
  try {
    limpiar();
    psql(`INSERT INTO print_agents (id, name, api_key, "tenantId") VALUES ('${AG}', 'F29 agente', '${KEY}', '${TA}'); INSERT INTO printers (id, name, type, agent_id, "tenantId") VALUES ('${PR}', 'F29 Cocina', 'kitchen', '${AG}', '${TA}');
      INSERT INTO print_jobs (id, printer_id, agent_id, "tenantId", payload, status, created_at) VALUES ('${J1}', '${PR}', '${AG}', '${TA}', '{"trigger": "kitchen", "order_number": "F29-UNO"}', 'pending', now()),
      ('${J2}', '${PR}', '${AG}', '${TA}', '{"trigger": "kitchen", "order_number": "F29-DOS"}', 'pending', now()), ('${J3}', '${PR}', '${AG}', '${TA}', '{"trigger": "kitchen", "order_number": "F29-TRES"}', 'pending', now())`);
    const vencida = () => psql(`INSERT INTO print_jobs (id, printer_id, agent_id, "tenantId", payload, status, created_at) VALUES ('${J4}', '${PR}', '${AG}', '${TA}', '{"trigger": "kitchen", "order_number": "F29-VENCIDA"}', 'expired', now() - interval '50 minutes')`);
    await goto(page, '/restaurant'); await expect.poll(() => unido, { timeout: 30000 }).toBe(true); await page.waitForTimeout(1500);
    await expect(banner).toHaveCount(0); const p0 = await pitidos();
    await ack(J1, 'failed'); await ack(J2, 'failed'); await page.waitForTimeout(1500); await expect(banner, 'con 2 fallas no hay banner').toHaveCount(0);
    vencida(); await ack(J3, 'failed'); // una vencida sin otra impresion buena ya basta para marcarla caida: entra junto con la tercera falla
    await expect(banner, 'aparece solo, sin recargar').toBeVisible({ timeout: 15000 });
    await expect(banner).toContainText(/La impresora F29 Cocina no está imprimiendo desde .*\d{2}:\d{2} · 4 comandas sin salir/);
    expect(await pitidos() - p0, 'suena una vez').toBe(4); await shot(page, F, '01_pos_banner');
    expect(await banner.locator('..').evaluate((e) => getComputedStyle(e).backgroundColor), 'rojo').toBe('rgb(185, 28, 28)');
    for (const b of await banner.getByRole('button').all()) expect((await b.boundingBox())!.height, 'botones de 44').toBeGreaterThanOrEqual(44);
    await page.reload(); await expect(banner).toBeVisible({ timeout: 75000 }); await page.waitForTimeout(1000); expect(await pitidos(), 'recargar no repite el sonido').toBe(0);
    await goto(page, '/products'); await expect(banner, 'tambien en el panel').toBeVisible({ timeout: 75000 });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(600);
    if (await page.locator('div.fixed.inset-0').first().isVisible().catch(() => false)) { await page.mouse.click(360, 600); await page.waitForTimeout(600); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'sin desborde a 390').toBe(true); await shot(page, F, '02_panel_390');
    await page.setViewportSize({ width: 1366, height: 768 });

    await banner.getByRole('button', { name: 'Ver lista' }).click(); await expect(banner.locator('li')).toHaveCount(4); await expect(banner.locator('li').filter({ hasText: 'F29-VENCIDA' })).toContainText('Vencida'); await shot(page, F, '03_lista');
    await banner.getByRole('button', { name: 'Reintentar todo' }).click();
    await expect(page.getByText(/3 impresiones reenviadas\. Queda 1 en la lista/)).toBeVisible({ timeout: 75000 });
    expect(psql(`SELECT string_agg(status, ',' ORDER BY id) FROM print_jobs WHERE printer_id = '${PR}'`)).toBe('pending,pending,pending,expired');
    await banner.locator('li').filter({ hasText: 'F29-VENCIDA' }).getByRole('button', { name: 'Reimprimir' }).click();
    await expect.poll(() => psql(`SELECT status FROM print_jobs WHERE id = '${J4}'`), { timeout: 75000 }).toBe('pending'); await expect(banner, 'sigue hasta que imprima').toBeVisible();
    await page.waitForTimeout(1500); await ack(J1, 'printed'); await expect(banner, 'se va solo al imprimir').toHaveCount(0, { timeout: 15000 }); await shot(page, F, '04_vuelve');
  } finally { limpiar(); }
});

test('F29 Superadmin > Alertas: tarjeta de impresora caida', async ({ page }) => {
  await esperarCupoGuarda('superadmin'); const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);
  const alerts = [{ id: 'printer-down-1', type: 'PRINTER_DOWN', severity: 'critical', title: '🖨️ Local de prueba: impresora caída', message: 'Cocina no imprime desde 24-12-2026 13:10 · 5 comandas sin salir', tenantId: TA, tenantName: 'Local de prueba', actionLabel: 'Ver cliente', actionUrl: `/superadmin/tenants/${TA}`, createdAt: new Date().toISOString() }];
  await page.route('**/api/superadmin/**', (r) => r.fulfill({ json: { success: true, data: r.request().url().includes('/superadmin/alerts') ? { alerts, total: 1, critical: 1 } : /\/superadmin\/(metrics|tenants\?|tenants$)/.test(r.request().url()) ? {} : [] } }));
  await page.goto('/superadmin'); await expect(page.getByText('Local de prueba: impresora caída')).toBeVisible({ timeout: 70000 }); await expect(page.getByText('Cocina no imprime desde 24-12-2026 13:10 · 5 comandas sin salir')).toBeVisible();
  await page.getByText('Local de prueba: impresora caída').scrollIntoViewIfNeeded(); await shot(page, F, '05_superadmin_alertas');
});
