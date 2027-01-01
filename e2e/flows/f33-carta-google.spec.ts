// F33 (LOTE 349-B): Superadmin > ficha del local "Carta visible para Google" y ciudad obligatoria al crear. La API va simulada; el servidor se prueba en la bateria propia.
import { test, expect, shot, esperarCupoGuarda } from '../lib/base';
import { assertFlow, SANDBOX_TENANT_ID as TA } from '../lib/guard';

test('F33 Superadmin: interruptor de la carta en Google y ciudad al crear un local', async ({ page }) => {
  assertFlow('F33');
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1366, height: 800 });
  await esperarCupoGuarda('superadmin');
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);
  const cambios: any[] = []; const altas: any[] = []; let enabled = false; const disenos: any[] = [];
  await page.route('**/api/superadmin/**', async (r) => {
    const p = new URL(r.request().url()).pathname.replace('/api/superadmin', ''); const m = r.request().method(); let data: any = {};
    const local = { id: TA, name: 'Local de prueba', slug: 'local-prueba', status: 'ACTIVE', plan: 'FULL', isArchived: false, isTest: false, created_at: '2026-11-01T12:00:00.000Z' };
    if (p.endsWith('/carta-diseno')) { if (m === 'PATCH') disenos.push(r.request().postDataJSON()); data = { enabled: disenos.at(-1)?.enabled ?? false, url: 'https://app.bullwebchile.com/carta/local-prueba' }; } // REDISENO-CARTA
    else if (p.endsWith('/carta-seo')) { if (m === 'PATCH') { cambios.push(r.request().postDataJSON()); enabled = cambios.at(-1).enabled; } data = { enabled, indexable: true, city: null, url: 'https://app.bullwebchile.com/carta/local-prueba' }; }
    else if (p === '/tenants' && m === 'POST') { altas.push(r.request().postDataJSON()); data = { tenant: local, tempPassword: 'X' }; }
    else if (p.endsWith('/detail')) data = { tenant: local, kpis: {}, users: [], recentOrders: [], printers: [], notes: [], chart14: [] };
    else if (p.endsWith('/cobranza')) data = { status: 'ACTIVE', plan: 'FULL', planLabel: 'FULL', priceCLP: 29000, graceDays: 3, dueAt: null, daysToDue: 9, inGrace: false, payUntil: null, blockAt: null, blocked: false };
    else if (p.endsWith('/payments')) data = { payments: [], totalPaid: 0 };
    else if (p.endsWith('/modules')) data = { plan: 'FULL', modules: [] };
    else if (p.endsWith('/config/plans')) data = [{ plan: 'FULL', displayName: 'Full', priceCLP: 29000, isActive: true }];
    else if (p.endsWith('/online-payments')) data = { available: true, enabled: false, feeOnlinePct: 3, feePointPct: 3, source: 'db' };
    else if (p.endsWith('/portfolio-alerts')) data = { ready: true, unread: 0, items: [] };
    else if (/alerts/.test(p)) data = { alerts: [] };
    else if (p === '/cartera' || p === '/tenants' || p.endsWith('/health')) data = [];
    await r.fulfill({ json: { success: true, data } });
  });

  await page.goto(`/superadmin/tenants/${TA}`);
  const sw = page.getByRole('switch', { name: 'Carta visible para Google' });
  await expect(sw).toHaveAttribute('aria-checked', 'false', { timeout: 70000 });
  expect((await sw.boundingBox())!.height, '44 px').toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId('sa-carta-seo')).toContainText('Falta la ciudad');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  expect(cambios).toEqual([{ enabled: true }]);
  await sw.scrollIntoViewIfNeeded();
  await shot(page, 'F33', '01_interruptor');
  // REDISENO-CARTA: diseño nuevo apagado por defecto; se enciende y se apaga desde la ficha
  const dis = page.getByRole('switch', { name: 'Diseño nuevo de la carta' });
  await expect(dis).toHaveAttribute('aria-checked', 'false');
  expect((await dis.boundingBox())!.height, '44 px').toBeGreaterThanOrEqual(44);
  await dis.click();
  await expect(dis).toHaveAttribute('aria-checked', 'true');
  await dis.scrollIntoViewIfNeeded();
  await shot(page, 'F33', '03_diseno');
  await dis.click();
  await expect(dis).toHaveAttribute('aria-checked', 'false');
  expect(disenos).toEqual([{ enabled: true }, { enabled: false }]);

  await page.goto('/superadmin/tenants/new');
  const ciudad = page.getByTestId('sa-nuevo-ciudad');
  await expect(ciudad).toBeVisible({ timeout: 70000 });
  await page.getByPlaceholder('Ej: Restaurante La Canoa').fill('Local nuevo');
  await page.getByPlaceholder('la-canoa').fill('local-nuevo');
  await page.getByPlaceholder('Juan Pérez').fill('Prueba');
  await page.getByPlaceholder('juan@restaurante.cl').fill('f33@example.test');
  await page.getByRole('button', { name: 'Crear cliente' }).click();
  await expect(page.getByText('Completa todos los campos')).toBeVisible();
  expect(altas, 'sin ciudad no se envia').toHaveLength(0);
  await ciudad.fill('Chillán');
  await shot(page, 'F33', '02_alta_ciudad');
  await page.getByRole('button', { name: 'Crear cliente' }).click();
  await expect(page.getByText('¡Cliente creado!')).toBeVisible();
  expect(altas[0]).toMatchObject({ city: 'Chillán', slug: 'local-nuevo' });
});
