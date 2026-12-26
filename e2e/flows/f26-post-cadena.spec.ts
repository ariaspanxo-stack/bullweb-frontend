// F26 (LOTE-POST-CADENA, solo bullweb_test): arqueo a ciegas en las tres pantallas de cierre y vencimiento de la cola de impresion.
// Los montos ocultos se leen del cuadre del backend: ninguno puede estar en pantalla antes del conteo y todos aparecen despues.
import { test, expect, shot, goto, loginPanel, api, creds, esperarCupoGuarda, guardContext, pausaApi } from '../lib/base';
import type { Locator, Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { assertFlow, loadEnvFile, MARK, puerto, SANDBOX_TENANT_ID as TA } from '../lib/guard';

const F = 'F26';
test.beforeAll(() => assertFlow(F));
function psql(sql: string): string {
  const r = spawnSync(`${loadEnvFile().E2E_PG_BIN}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}
const visto = async (z: Locator, n: number) => new RegExp(`(^|[^\\d.])${n.toLocaleString('es-CL').replace(/\./g, '\\.')}(?![\\d.]*\\d)`).test((await z.innerText()).replace(/\s+/g, ' '));

const conAjuste = async (page: Page, token: string) => typeof (await api(page, 'GET', '/settings/local', token)).data?.arqueoACiegas === 'boolean';
const SALTO = 'el backend no trae el ajuste Arqueo a ciegas (parte A)';
async function turnoAbierto(page: Page, apertura = '41230') {
  await goto(page, '/restaurant');
  await page.getByRole('button', { name: 'Mostrador' }).click();
  const abrir = page.getByRole('button', { name: 'Abrir', exact: true });
  await expect(abrir.or(page.getByText('Turno abierto', { exact: true })).first()).toBeVisible();
  if (await abrir.isVisible()) {
    await abrir.click();
    await page.getByPlaceholder('0', { exact: true }).fill(apertura);
    await page.getByRole('button', { name: 'Abrir turno' }).click();
  }
  await expect(page.getByText('Turno abierto', { exact: true })).toBeVisible();
}

async function ventaMixta(page: Page, token: string) {
  const ef = psql(`SELECT id FROM payment_methods WHERE "tenantId" = '${TA}' AND active AND lower(name) = 'efectivo' LIMIT 1`);
  const deb = psql(`SELECT id FROM payment_methods WHERE "tenantId" = '${TA}' AND active AND lower(name) LIKE 'd_bito%' LIMIT 1`);
  const prod = psql(`SELECT id FROM products p WHERE p."tenantId" = '${TA}' AND p.available AND p."deletedAt" IS NULL AND p.price >= 3000 AND NOT EXISTS (SELECT 1 FROM product_modifiers pm WHERE pm."productId" = p.id AND pm.required) ORDER BY p.price DESC LIMIT 1`);
  const o = await api(page, 'POST', '/pos/orders', token, { type: 'TAKEAWAY', customerName: `${MARK}F26`, items: [{ productId: prod, quantity: 2 }] });
  expect(o.status, o.text.slice(0, 200)).toBeLessThan(300);
  const total = Math.round(Number(o.data.total)); const parte = Math.round(total * 0.37) + 7;
  for (const b of [{ paymentMethodId: ef, amount: 1213, isTip: true }, { paymentMethodId: ef, amount: parte }, { paymentMethodId: deb, amount: total - parte }]) {
    const r = await api(page, 'POST', `/pos/orders/${o.data.id}/payment`, token, b); expect(r.status, r.text.slice(0, 200)).toBeLessThan(300);
  }
  const reg = (await api(page, 'GET', '/cash-registers/active', token)).data;
  const c = (await api(page, 'GET', `/cash-registers/${reg.id}/cuadre`, token)).data;
  const sec: Record<string, number> = { apertura: c.openingCash, ventas_efectivo: c.cashSales, propinas_efectivo: c.tips.cash, total_ventas: c.totalSales, esperado: c.expectedCash };
  for (const k of Object.keys(sec)) { sec[k] = Math.round(Number(sec[k])); if (sec[k] <= 0) { expect(k, 'solo la apertura puede ser 0').toBe('apertura'); delete sec[k]; } }
  return { sec, debito: Math.round(Number(c.byMethod.find((m: any) => /^d.bito/i.test(m.method)).total)) };
}

// HOTFIX-ARQUEO (25-12): con el ajuste apagado (por defecto) nadie escribe su conteo para ver ni para cerrar, tampoco el Cajero.
test('F26 arqueo a ciegas apagado: Administrador y Cajero ven todo sin conteo en POS, Cajas y Arqueos, y el Cajero cierra sin conteo', async ({ page, browser, violations }) => {
  test.setTimeout(400_000);
  psql(`UPDATE tenants SET settings = settings - 'arqueoACiegas' WHERE id = '${TA}'`);
  await page.setViewportSize({ width: 1366, height: 768 });
  const token = await loginPanel(page, creds().admin); const nuevo = await conAjuste(page, token);
  await turnoAbierto(page, '38710'); // otra apertura: este turno queda cerrado y visible en los Excel de las pruebas siguientes
  const { sec } = await ventaMixta(page, token);
  const revisar = async (z: Locator, claves: string[], donde: string) => { for (const k of claves) if (sec[k]) expect(await visto(z, sec[k]), `${donde}: ${k} ${sec[k]} visible`).toBe(true); };
  const rol = psql(`SELECT "roleId" FROM users WHERE "tenantId"::text = '${TA}' AND lower(email) = lower('${creds().cajero.email}') LIMIT 1`);
  psql(`DROP TABLE IF EXISTS _bkf26_off; CREATE TABLE _bkf26_off AS SELECT id, permissions FROM roles WHERE id = '${rol}'`);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); await guardContext(ctx, violations); const caj = await ctx.newPage();
  try {
    psql(`UPDATE roles SET permissions = '["pos.access","pos.mesas","pos.mostrador","pos.create_order","pos.cobrar","tables.view","menu.view","cash.view","cash.open","cash.close","sales.view","sales.today"]' WHERE id = '${rol}'; DELETE FROM admin_permissions WHERE "roleId" = '${rol}' AND module = 'cash' AND action = 'view_expected'`);
    await esperarCupoGuarda('login cajero sin permiso'); await loginPanel(caj, creds().cajero);
    for (const [p, quien] of [[page, 'Administrador'], [caj, 'Cajero']] as const) {
      await test.step(`${quien}: Ventas > Arqueos y Cajas`, async () => {
        await esperarCupoGuarda(quien);
        await goto(p, '/sales'); await p.getByRole('button', { name: 'Arqueos de Caja', exact: true }).click({ timeout: 70000 }); await expect(p.getByTestId('arqueos-esperado')).toBeVisible({ timeout: 70000 });
        const z = p.locator('div.border-l').filter({ hasText: 'Segun Sistema' }).last(); await revisar(z, Object.keys(sec), `${quien} Arqueos`);
        await expect(p.getByText('Oculto', { exact: true })).toHaveCount(0); await expect(p.getByTestId('arqueos-esperado-oculto')).toHaveCount(0); await expect(z.getByText('Diferencia efectivo')).toHaveCount(0); await expect(z.getByRole('button', { name: 'Confirmar Arqueo' })).toBeEnabled({ enabled: nuevo }); await shot(p, F, `01_arqueos_sin_conteo_${quien}`);
        await z.locator('input[type=number]').first().fill(String(sec.esperado)); await expect(z.getByText('Cuadre', { exact: true })).toBeVisible();
        await goto(p, '/cash-registers'); await p.getByTitle('Cerrar sesión').first().click({ timeout: 70000 }); await expect(p.getByTestId('cajas-arqueo-esperado')).toBeVisible({ timeout: 70000 });
        const m = p.locator('div.fixed').filter({ hasText: 'Cuadre de caja' }).last(); await revisar(m, ['apertura', 'ventas_efectivo', 'esperado'], `${quien} Cajas`); await expect(m.getByRole('button', { name: 'Cerrar sesión' })).toBeEnabled({ enabled: nuevo }); await shot(p, F, `02_cajas_sin_conteo_${quien}`); await m.getByRole('button', { name: 'Cancelar' }).click();
      });
    }
    await test.step('Cajero: POS muestra todo y cierra sin conteo', async () => {
      await esperarCupoGuarda('pos'); await goto(caj, '/restaurant'); await caj.getByRole('button', { name: 'Mostrador' }).click({ timeout: 70000 }); await caj.getByRole('button', { name: 'Cerrar turno' }).first().click({ timeout: 70000 });
      const m = caj.locator('div.fixed').filter({ hasText: 'Cierre de turno' }).last(); await expect(caj.getByTestId('arqueo-esperado')).toBeVisible({ timeout: 70000 }); await expect(caj.getByTestId('arqueo-kpis')).toBeVisible(); await revisar(m, Object.keys(sec), 'Cajero POS'); await shot(caj, F, '03_pos_sin_conteo');
      const ses = psql(`SELECT id FROM cash_sessions WHERE "tenantId" = '${TA}' AND status = 'OPEN' AND "deletedAt" IS NULL ORDER BY "openedAt" DESC LIMIT 1`);
      const b = caj.locator('button[form="close-shift-form"]'); if (!nuevo) { await expect(b).toBeDisabled(); await caj.getByPlaceholder('0', { exact: true }).last().fill(String(sec.esperado)); } // parte A: el conteo solo se pide para cerrar
      await expect(b).toBeEnabled(); await b.click(); await expect(caj.getByText('Turno cerrado', { exact: true })).toBeVisible({ timeout: 70000 }); await expect(caj.getByText('Sin conteo', { exact: true })).toHaveCount(nuevo ? 1 : 0); await shot(caj, F, '04_cerrado_sin_conteo');
      expect(psql(`SELECT status || '|' || ("closingCash" IS NULL) || '|' || (difference IS NULL) || '|' || "snapshotExpectedCash"::int FROM cash_sessions WHERE id = '${ses}'`)).toBe(`CLOSED|${nuevo}|${nuevo}|${sec.esperado}`);
    });
  } finally { psql(`UPDATE roles r SET permissions = b.permissions FROM _bkf26_off b WHERE b.id = r.id; DROP TABLE _bkf26_off`); await ctx.close(); }
});

test('F26 ajuste Arqueo a ciegas en Config > Local y categoria Caja en el editor de roles', async ({ page }) => {
  psql(`UPDATE tenants SET settings = settings - 'arqueoACiegas' WHERE id = '${TA}'`);
  await page.setViewportSize({ width: 1366, height: 768 }); const token = await loginPanel(page, creds().admin); const nuevo = await conAjuste(page, token);
  try {
    if (nuevo) { await goto(page, '/settings/local'); const sw = page.getByTestId('local-arqueo-ciegas'); await expect(sw).toBeEnabled({ timeout: 30000 }); await expect(sw).toHaveAttribute('aria-checked', 'false');
    await sw.click(); await expect(sw).toHaveAttribute('aria-checked', 'true'); await expect.poll(() => psql(`SELECT settings->>'arqueoACiegas' FROM tenants WHERE id = '${TA}'`)).toBe('true'); await expect(sw).toBeEnabled(); await shot(page, F, '05_ajuste_local');
    await sw.click(); await expect(sw).toHaveAttribute('aria-checked', 'false'); await expect.poll(() => psql(`SELECT settings->>'arqueoACiegas' FROM tenants WHERE id = '${TA}'`)).toBe('false'); } else { await goto(page, '/settings/local'); await expect(page.getByTestId('local-google-review-url')).toBeEnabled({ timeout: 30000 }); await expect(page.getByTestId('local-arqueo-ciegas')).toHaveCount(0); }
    await goto(page, '/admin/roles'); await page.locator('div.rounded-xl').filter({ has: page.getByRole('heading', { name: 'Cajero', exact: true }) }).last().getByRole('button', { name: 'Editar permisos' }).click({ timeout: 30000 }); await expect(page.getByText('💰 Caja', { exact: true })).toBeVisible({ timeout: 30000 });
    const perm = page.getByText('Ver efectivo esperado antes del conteo').first(); await perm.scrollIntoViewIfNeeded(); await expect(perm).toBeVisible(); await shot(page, F, '06_roles_categoria_caja');
  } finally { psql(`UPDATE tenants SET settings = settings - 'arqueoACiegas' WHERE id = '${TA}'`); }
});

test('F26 impresion vencida: aviso en el POS, Vencida en Impresoras, Reintentar y plazo configurable', async ({ page }) => {
  test.setTimeout(240_000);
  const [AG, PR, J1, J2, J3] = ['a1', 'a2', 'a3', 'a4', 'a5'].map((x) => `9057ca26-0000-4000-8000-0000000000${x}`);
  const limpiar = () => psql(`DELETE FROM print_jobs WHERE printer_id = '${PR}'; DELETE FROM printers WHERE id = '${PR}'; DELETE FROM print_agents WHERE id = '${AG}'`);
  const filaAjustes = psql(`SELECT count(*) FROM print_settings WHERE "tenantId" = '${TA}'`);
  let unido = false;
  page.on('websocket', (ws) => ws.on('framesent', (f) => { if (String(f.payload).includes('joinTenantRoom')) unido = true; }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await loginPanel(page, creds().admin);
  try {
    limpiar();
    await goto(page, '/restaurant'); await expect.poll(() => unido, { timeout: 30000 }).toBe(true); await page.waitForTimeout(1000);
    psql(`INSERT INTO print_agents (id, name, api_key, "tenantId") VALUES ('${AG}', 'F26 agente', 'f26-agente-local', '${TA}'); INSERT INTO printers (id, name, type, agent_id, "tenantId") VALUES ('${PR}', 'F26 Cocina', 'kitchen', '${AG}', '${TA}');
      INSERT INTO print_jobs (id, printer_id, agent_id, "tenantId", payload, created_at) VALUES ('${J1}', '${PR}', '${AG}', '${TA}', '{"trigger": "kitchen", "order_number": "F26-VIEJA"}', now() - interval '45 minutes'),
      ('${J2}', '${PR}', '${AG}', '${TA}', '{"trigger": "precuenta", "order_number": "F26-PRECUENTA"}', now() - interval '45 minutes'), ('${J3}', '${PR}', '${AG}', '${TA}', '{"trigger": "receipt", "order_number": "F26-RECIBO"}', now() - interval '45 minutes')`);
    await pausaApi();
    const r = await page.request.get('/api/admin/agents/pending-ext', { headers: { 'x-api-key': 'f26-agente-local' } });
    expect(((await r.json()).data ?? []).map((x: any) => x.id), 'solo sale el recibo').toEqual([J3]);
    await expect(page.getByText(/2 impresion\(es\) vencieron sin salir/)).toBeVisible({ timeout: 15000 }); await shot(page, F, '07_pos_aviso_vencidas');

    await goto(page, '/admin/printers');
    const fila = page.locator('tr, li, div.bg-white').filter({ hasText: 'F26 Cocina' }).filter({ has: page.getByTitle('Ver historial de trabajos') }).last();
    await fila.getByTitle('Ver historial de trabajos').click();
    const cola = page.locator('div.fixed').filter({ hasText: 'Cola — F26 Cocina' }).last();
    await expect(cola.getByText('Vencida', { exact: true })).toHaveCount(2, { timeout: 30000 }); await shot(page, F, '08_impresoras_vencida');
    await cola.locator('div.rounded-xl').filter({ hasText: '#F26-VIEJA' }).getByTitle('Reintentar').click();
    await expect.poll(() => psql(`SELECT status FROM print_jobs WHERE id = '${J1}'`)).toBe('pending');
    await expect(cola.getByText('Vencida', { exact: true })).toHaveCount(1, { timeout: 15000 });

    // La pagina parte con los valores de fabrica hasta que responde el servidor: se espera (y se mira) esa respuesta
    const leido = async (abrir: () => Promise<unknown>) => {
      await esperarCupoGuarda('ajustes');
      const resp = page.waitForResponse((x) => x.url().endsWith('/api/settings/print') && x.request().method() === 'GET', { timeout: 90000 });
      await abrir(); const x = await resp; expect(x.status(), 'GET ajustes').toBe(200); const m = (await x.json()).data.kdExpireMinutes;
      await page.getByRole('button', { name: /B\. Comandas/ }).click(); return m;
    };
    expect(await leido(() => goto(page, '/settings/print')), 'servidor').toBe(30);
    const plazo = page.getByTestId('print-vencimiento'); await expect(plazo).toHaveValue('30');
    expect((await plazo.boundingBox())!.height, 'alto minimo 44').toBeGreaterThanOrEqual(44);
    // La guarda de la suite puede retener el PATCH hasta 61 s (tope de 120 /api por minuto): se espera la respuesta, no un plazo fijo
    const guardado = page.waitForResponse((x) => x.url().endsWith('/api/settings/print') && x.request().method() === 'PATCH', { timeout: 90000 });
    const t0 = Date.now(); await plazo.selectOption('60'); const g = await guardado;
    console.log(`[F26] PATCH ajustes ${g.status()} en ${Date.now() - t0} ms, enviado ${g.request().postDataJSON().kdExpireMinutes}`);
    expect(g.status(), 'PATCH ajustes').toBe(200); expect((await g.json()).data.kdExpireMinutes, 'devuelto').toBe(60);
    expect(psql(`SELECT "kdExpireMinutes" FROM print_settings WHERE "tenantId" = '${TA}'`), 'en la BD').toBe('60');
    await page.waitForTimeout(1500); expect(await leido(() => page.reload()), 'servidor tras recargar').toBe(60); await expect(plazo).toHaveValue('60'); await plazo.scrollIntoViewIfNeeded(); await shot(page, F, '09_ajuste_plazo');
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(600); // al achicar la ventana el menu lateral queda abierto encima
    if (await page.locator('div.fixed.inset-0').first().isVisible().catch(() => false)) { await page.mouse.click(360, 500); await page.waitForTimeout(600); }
    await plazo.scrollIntoViewIfNeeded(); await shot(page, F, '10_ajuste_plazo_390');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'sin desborde a 390').toBe(true);
  } finally {
    limpiar();
    if (filaAjustes === '0') psql(`DELETE FROM print_settings WHERE "tenantId" = '${TA}'`); else psql(`UPDATE print_settings SET "kdExpireMinutes" = 30 WHERE "tenantId" = '${TA}'`);
  }
});

test('F26 Cajero: efectivo oculto en arqueo parcial, Exportar, /caja, Movimientos y Cajas; Administrador ve todo', async ({ page, browser, violations }) => {
  test.setTimeout(400_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const token = await loginPanel(page, creds().admin); test.skip(!(await conAjuste(page, token)), SALTO);
  await turnoAbierto(page);
  const { sec, debito } = await ventaMixta(page, token);
  test.info().annotations.push({ type: 'observacion', description: JSON.stringify(sec) });
  const [AG, PR] = ['b1', 'b2'].map((x) => `9057ca26-0000-4000-8000-0000000000${x}`);
  const activas = psql(`SELECT string_agg(quote_literal(id::text), ',') FROM printers WHERE "tenantId" = '${TA}' AND type = 'receipt' AND is_active`);
  const limpiar = () => psql(`DELETE FROM print_jobs WHERE printer_id = '${PR}'; DELETE FROM printers WHERE id = '${PR}'; DELETE FROM print_agents WHERE id = '${AG}'${activas ? `; UPDATE printers SET is_active = true WHERE id::text IN (${activas})` : ''}`);
  const abrir = async () => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true }); await guardContext(c, violations); return c; };
  // El Cajero de plantilla solo tiene "Ventas de hoy"; las pestanas de caja aparecen si el local le da sales.view: se le da durante la prueba y se repone
  const rol = psql(`SELECT "roleId" FROM users WHERE "tenantId"::text = '${TA}' AND lower(email) = lower('${creds().cajero.email}') LIMIT 1`);
  expect(psql(`SELECT name FROM roles WHERE id = '${rol}'`), 'rol del usuario de prueba').toBe('Cajero');
  psql(`DROP TABLE IF EXISTS _bkf26_rol; CREATE TABLE _bkf26_rol AS SELECT id, permissions FROM roles WHERE id = '${rol}'`);
  const dar = (perm: string) => psql(`UPDATE roles SET permissions = permissions::jsonb || '["${perm}"]'::jsonb WHERE id = '${rol}'`);
  let ctx = await abrir(); let caj = await ctx.newPage();
  const excel = async (p: Page, boton: RegExp) => { const d = p.waitForEvent('download', { timeout: 60000 }); await p.getByRole('button', { name: boton }).click(); const wb = XLSX.read(readFileSync((await (await d).path())!)); return Object.values(wb.Sheets).flatMap((h) => (XLSX.utils.sheet_to_json(h, { header: 1 }) as unknown[][])); };
  const enExcel = (filas: unknown[][], n: number) => filas.some((f) => f.some((c) => c === n || c === -n));
  const ticket = async (p: Page) => { psql(`DELETE FROM print_jobs WHERE printer_id = '${PR}'`); await p.getByRole('button', { name: 'Imprimir arqueo parcial' }).click(); await expect.poll(() => psql(`SELECT count(*) FROM print_jobs WHERE printer_id = '${PR}'`), { timeout: 70000 }).toBe('1'); return Buffer.from(JSON.parse(psql(`SELECT payload FROM print_jobs WHERE printer_id = '${PR}'`)).rendered.b64, 'base64').toString('utf8'); };
  const enTicket = (t: string, n: number) => (t.match(/\d[\d.]*/g) ?? []).some((x) => Number(x.replace(/\./g, '')) === n);
  const revisar = async (z: Locator, claves: string[], debe: boolean, donde: string) => { for (const k of claves) if (sec[k]) expect(await visto(z, sec[k]), `${donde}: ${k} ${sec[k]} ${debe ? 'visible' : 'oculto'}`).toBe(debe); };
  const todas = Object.keys(sec);
  try {
    psql(`UPDATE tenants SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{arqueoACiegas}', 'true'::jsonb) WHERE id = '${TA}'`); // HOTFIX-ARQUEO: esta prueba es del modo a ciegas encendido
    if (activas) psql(`UPDATE printers SET is_active = false WHERE id::text IN (${activas})`);
    psql(`INSERT INTO print_agents (id, name, api_key, "tenantId") VALUES ('${AG}', 'F26 caja', 'f26-agente-caja', '${TA}'); INSERT INTO printers (id, name, type, agent_id, "tenantId") VALUES ('${PR}', 'F26 Caja', 'receipt', '${AG}', '${TA}')`);
    dar('sales.today'); // la plantilla actual lo trae; la copia local del rol es anterior
    await esperarCupoGuarda('login cajero'); await loginPanel(caj, creds().cajero);
    await goto(caj, '/sales'); await expect(caj.getByText('Ventas de hoy. Selecciona una venta para reimprimir.')).toBeVisible({ timeout: 70000 });
    for (const t of ['Movimientos de caja', 'Arqueos de Caja']) await expect(caj.getByRole('button', { name: t, exact: true })).toHaveCount(0);
    await ctx.close(); dar('sales.view');
    ctx = await abrir(); caj = await ctx.newPage(); await esperarCupoGuarda('login cajero 2'); await loginPanel(caj, creds().cajero);
    for (const [p, debe, quien] of [[caj, false, 'Cajero'], [page, true, 'Administrador']] as const) {
      await test.step(quien, async () => {
        await esperarCupoGuarda(quien);
        await goto(p, '/caja'); const ap = p.getByTestId('caja-apertura'); await expect(ap).toBeVisible({ timeout: 70000 }); await expect(p.getByText('En curso').first()).toBeVisible({ timeout: 70000 });
        if (sec.apertura) expect(await visto(ap, sec.apertura), `${quien} /caja encabezado`).toBe(debe);
        await revisar(p.locator('div.divide-y > div').filter({ hasText: 'En curso' }).first(), debe ? ['apertura'] : todas, debe, `${quien} /caja`); await shot(p, F, `11_caja_${quien}`);
        await goto(p, '/sales'); await p.getByRole('button', { name: 'Movimientos de caja', exact: true }).click({ timeout: 70000 });
        const fila = p.locator('tbody tr').filter({ hasText: 'Abierto' }).first(); await expect(fila).toBeVisible({ timeout: 70000 }); await fila.click(); await expect(p.getByText('Apertura de caja').first()).toBeVisible({ timeout: 70000 });
        for (const z of [fila, p.locator('tbody tr').filter({ hasText: 'Apertura de caja' }).first()]) await revisar(z, debe ? ['apertura'] : todas, debe, `${quien} Movimientos`); await expect(p.getByText('No incluye el turno abierto')).toHaveCount(debe ? 0 : 1); await shot(p, F, `12_movimientos_${quien}`);
        const mov = await excel(p, /Exportar Excel/); if (sec.apertura) expect(enExcel(mov, sec.apertura), `${quien} Excel de Movimientos`).toBe(debe);
        await p.getByRole('button', { name: 'Arqueos de Caja', exact: true }).click(); await expect(p.getByTestId(debe ? 'arqueos-esperado' : 'arqueos-esperado-oculto')).toBeVisible({ timeout: 70000 });
        const x = await excel(p, /^Exportar$/); for (const k of ['ventas_efectivo', 'propinas_efectivo', 'esperado']) expect(enExcel(x, sec[k]), `${quien} Excel de Arqueos: ${k}`).toBe(debe); expect(enExcel(x, debito), `${quien} Excel: debito`).toBe(true);
        const t = await ticket(p); for (const k of todas) expect(enTicket(t, sec[k]), `${quien} ticket: ${k}`).toBe(debe); expect(enTicket(t, debito), `${quien} ticket: debito`).toBe(true); expect(/Oculto/.test(t)).toBe(!debe);
        if (!debe) { // con el conteo escrito el Cajero ve lo mismo que el Administrador
          await p.locator('div.border-l').filter({ hasText: 'Segun Sistema' }).last().locator('input[type=number]').first().fill('12345'); await expect(p.getByTestId('arqueos-esperado')).toBeVisible({ timeout: 70000 }); // LOTE-CAJERO-PERM: el efectivo se pide al servidor con el conteo
          await revisar(p.locator('div.border-l').filter({ hasText: 'Segun Sistema' }).last(), todas, true, 'Cajero con conteo, Arqueos');
          const x2 = await excel(p, /^Exportar$/); expect(enExcel(x2, sec.esperado), 'Cajero con conteo: Excel').toBe(true);
          const t2 = await ticket(p); for (const k of todas) expect(enTicket(t2, sec[k]), `Cajero con conteo, ticket: ${k}`).toBe(true);
        }
        await goto(p, '/cash-registers'); await p.getByRole('button', { name: /Sesiones/ }).first().click(); const fc = p.locator('tbody tr').filter({ hasText: /Abiert/ }).first(); await expect(fc).toBeVisible({ timeout: 70000 });
        if (sec.apertura) expect(await visto(fc, sec.apertura), `${quien} lista de Cajas`).toBe(debe); await shot(p, F, `13_cajas_${quien}`);
        const cx = await excel(p, /Exportar|Excel/); if (sec.apertura) expect(enExcel(cx, sec.apertura), `${quien} Excel de Cajas`).toBe(debe);
      });
    }
  } finally { psql(`UPDATE tenants SET settings = settings - 'arqueoACiegas' WHERE id = '${TA}'`); limpiar(); psql(`UPDATE roles r SET permissions = b.permissions FROM _bkf26_rol b WHERE b.id = r.id; DROP TABLE _bkf26_rol`); await ctx.close(); }
});

// LOTE-CAJERO-PERM: la regla es el permiso cash.view_expected, no el nombre del rol, y el servidor no envia los campos.
test('F26 permiso cash.view_expected: un rol sin el permiso no recibe el efectivo; con conteo o con permiso, si', async ({ page, browser, violations }) => {
  test.setTimeout(400_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const token = await loginPanel(page, creds().admin); test.skip(!(await conAjuste(page, token)), SALTO);
  await turnoAbierto(page);
  const { sec } = await ventaMixta(page, token);
  const rol = psql(`SELECT "roleId" FROM users WHERE "tenantId"::text = '${TA}' AND lower(email) = lower('${creds().cajero.email}') LIMIT 1`);
  psql(`DROP TABLE IF EXISTS _bkf26_perm; CREATE TABLE _bkf26_perm AS SELECT id, name, permissions FROM roles WHERE id = '${rol}'`);
  const CAMPOS = ['openingCash', 'cashSales', 'expectedCash', 'totalSales', 'sistemaTotal', 'snapshotExpectedCash', 'snapshotCashSales', 'snapshotTotalSales'];
  const abiertos = (d: any): any[] => (Array.isArray(d) ? d.flatMap(abiertos) : d && typeof d === 'object' ? [...(d.status === 'OPEN' || d.sessionStatus === 'OPEN' || d.cashHidden ? [d] : []), ...Object.values(d).flatMap(abiertos)] : []);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); await guardContext(ctx, violations); const p = await ctx.newPage();
  const recibidos: { url: string; d: any }[] = [];
  p.on('response', async (r) => { if (/\/api\/cash-registers/.test(r.url()) && r.request().method() === 'GET' && r.ok()) { const j = await r.json().catch(() => null); if (j) recibidos.push({ url: r.url(), d: j.data ?? j }); } });
  const modal = () => p.locator('div.fixed').filter({ hasText: 'Cierre de turno' }).last();
  const revisar = async (z: Locator, debe: boolean, donde: string) => { for (const [k, n] of Object.entries(sec)) expect(await visto(z, n), `${donde}: ${k} ${n} ${debe ? 'visible' : 'oculto'}`).toBe(debe); };
  try {
    psql(`UPDATE tenants SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{arqueoACiegas}', 'true'::jsonb) WHERE id = '${TA}'`);
    psql(`UPDATE roles SET name = 'Caja 1', permissions = '["pos.access","pos.mesas","pos.mostrador","pos.create_order","pos.cobrar","tables.view","menu.view","cash.view","cash.open","cash.close","sales.view","sales.today"]' WHERE id = '${rol}'`);
    psql(`DELETE FROM admin_permissions WHERE "roleId" = '${rol}' AND module = 'cash' AND action = 'view_expected'`);
    await esperarCupoGuarda('login Caja 1'); await loginPanel(p, creds().cajero);
    await test.step('Caja 1 sin permiso: POS a ciegas, y el cierre pide el efectivo recien con el conteo', async () => {
      await goto(p, '/restaurant'); await p.getByRole('button', { name: 'Mostrador' }).click({ timeout: 70000 }); await p.getByRole('button', { name: 'Cerrar turno' }).first().click({ timeout: 70000 });
      await expect(p.getByTestId('arqueo-esperado-oculto')).toBeVisible({ timeout: 70000 }); await revisar(modal(), false, 'Caja 1 POS'); await shot(p, F, '14_caja1_a_ciegas');
      for (const x of recibidos) for (const a of abiertos(x.d)) for (const k of CAMPOS) expect(k in a, `${x.url} no trae ${k}`).toBe(false);
      expect(recibidos.some((x) => x.d?.cashHidden === true), 'el cuadre llego marcado').toBe(true);
      const boton = p.locator('button[form="close-shift-form"]'); await expect(boton).toBeDisabled();
      const conConteo = p.waitForResponse((r) => /\/cuadre\?countedCash=/.test(r.url()), { timeout: 70000 });
      await p.getByPlaceholder('0', { exact: true }).last().fill(String(sec.esperado)); expect((await conConteo).status()).toBe(200);
      await expect(p.getByTestId('arqueo-esperado')).toBeVisible({ timeout: 15000 }); await revisar(modal(), true, 'Caja 1 POS con conteo'); await expect(modal().getByText('Cuadre', { exact: true })).toBeVisible(); await expect(boton).toBeEnabled(); await shot(p, F, '15_caja1_con_conteo');
      await p.getByPlaceholder('0', { exact: true }).last().fill(''); await expect(p.getByTestId('arqueo-esperado-oculto')).toBeVisible(); await revisar(modal(), false, 'Caja 1 POS conteo borrado');
      await modal().getByRole('button', { name: 'Cancelar' }).click();
    });
    await test.step('Caja 1 sin permiso: Cajas pide el efectivo con el conteo', async () => {
      await esperarCupoGuarda('cajas'); await goto(p, '/cash-registers'); await p.getByTitle('Cerrar sesión').first().click({ timeout: 70000 }); await expect(p.getByTestId('cajas-arqueo-oculto')).toBeVisible({ timeout: 70000 });
      const m = p.locator('div.fixed').filter({ hasText: 'Cuadre de caja' }).last(); await revisar(m, false, 'Caja 1 Cajas'); await expect(m.getByRole('button', { name: 'Cerrar sesión' })).toBeDisabled();
      await m.locator('input[type=number]').fill(String(sec.esperado)); await expect(p.getByTestId('cajas-arqueo-esperado')).toBeVisible({ timeout: 70000 }); expect(await visto(m, sec.esperado), 'esperado visible').toBe(true); await expect(m.getByRole('button', { name: 'Cerrar sesión' })).toBeEnabled(); await m.getByRole('button', { name: 'Cancelar' }).click();
    });
    await test.step('mismo rol con el permiso: recibe el efectivo', async () => {
      psql(`UPDATE roles SET name = 'Cajero', permissions = permissions || '["cash.view_expected"]' WHERE id = '${rol}'`); await esperarCupoGuarda('con permiso');
      await goto(p, '/caja'); const ap = p.getByTestId('caja-apertura'); await expect(ap).toBeVisible({ timeout: 70000 }); await expect(ap).not.toHaveText(/oculta/); if (sec.apertura) expect(await visto(ap, sec.apertura)).toBe(true); await shot(p, F, '16_con_permiso');
    });
  } finally { psql(`UPDATE tenants SET settings = settings - 'arqueoACiegas' WHERE id = '${TA}'`); psql(`UPDATE roles r SET name = b.name, permissions = b.permissions FROM _bkf26_perm b WHERE b.id = r.id; DROP TABLE _bkf26_perm`); await ctx.close(); }
});

test('F26 Ver doc: el justificativo abre su documento con la sesion, sin 401', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const token = await loginPanel(page, creds().admin);
  const J = '9057ca26-0000-4000-8000-0000000000d1';
  const emp = psql(`SELECT id FROM users WHERE "tenantId" = '${TA}' AND "deletedAt" IS NULL ORDER BY id LIMIT 1`);
  const borrar = () => psql(`DELETE FROM attendance_justificativos WHERE id = '${J}'`);
  try {
    borrar(); psql(`INSERT INTO attendance_justificativos (id, "employeeId", fecha, tipo, estado, "tenantId") VALUES ('${J}', '${emp}', current_date, 'medico', 'pendiente', '${TA}')`);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const sube = await page.request.post(`/api/attendance/justificativo/${J}/documento`, { headers: { Authorization: `Bearer ${token}` }, multipart: { documento: { name: 'certificado.png', mimeType: 'image/png', buffer: png } } }); expect(sube.status(), 'subida').toBeLessThan(300);
    await goto(page, '/employees'); await page.getByRole('button', { name: /Justificativos/ }).first().click({ timeout: 70000 });
    const ver = page.getByRole('button', { name: 'Ver doc' }).first(); await expect(ver).toBeVisible({ timeout: 70000 }); expect((await ver.boundingBox())!.height, 'alto minimo 44').toBeGreaterThanOrEqual(44); await shot(page, F, '17_justificativos');
    const resp = page.waitForResponse((r) => r.url().includes('/attendance/uploads/justificativos/'), { timeout: 70000 }); const nueva = page.waitForEvent('popup', { timeout: 70000 });
    await ver.click(); expect((await resp).status(), 'documento con sesion').toBe(200); const doc = await nueva; await expect.poll(() => doc.url(), { timeout: 15000 }).toMatch(/^blob:/); await doc.close();
    const archivo = psql(`SELECT documento_url FROM attendance_justificativos WHERE id = '${J}'`).split('/').pop();
    expect((await page.request.get(`/api/attendance/uploads/justificativos/${archivo}`)).status(), 'sin sesion').toBe(401);
  } finally { borrar(); }
});

// LOTE-JUST-DOC: todo por pantalla, como lo hace el local: crear el justificativo, cancelar el selector, subir y abrir.
test('F26 subir documento: crear justificativo, subir el PDF desde el panel y abrirlo; el archivo queda en la carpeta privada del local', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await loginPanel(page, creds().admin);
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const nota = 'E2E-PW-JUST ' + Date.now().toString(36);
  const fila = () => page.locator('tbody tr').filter({ hasText: nota });
  try {
    await goto(page, '/employees'); await page.getByRole('button', { name: /Justificativos/ }).first().click({ timeout: 70000 });
    await page.getByRole('button', { name: 'Nuevo Justificativo' }).click({ timeout: 70000 });
    const form = page.locator('div.bg-slate-50').filter({ has: page.getByRole('heading', { name: 'Nuevo Justificativo' }) });
    await form.locator('select').first().selectOption({ index: 1 }); await form.getByPlaceholder('Opcional…').fill(nota);
    const crea = page.waitForResponse((r) => r.url().endsWith('/api/attendance/justificativo') && r.request().method() === 'POST', { timeout: 70000 });
    await form.getByRole('button', { name: 'Crear' }).click(); expect((await crea).status(), 'crear desde el panel').toBe(201);
    await expect(fila()).toBeVisible({ timeout: 70000 });
    const subir = fila().getByRole('button', { name: 'Subir' });
    await test.step('abrir el selector y no elegir nada no deja la fila pegada', async () => {
      const sel = page.waitForEvent('filechooser'); await subir.click(); await sel; await expect(subir).toBeVisible();
    });
    await test.step('un tipo no permitido avisa el motivo', async () => {
      const sel = page.waitForEvent('filechooser'); await subir.click(); await (await sel).setFiles({ name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') });
      await expect(page.getByText('Solo se permiten archivos PDF, JPG y PNG')).toBeVisible({ timeout: 70000 }); await expect(subir).toBeVisible();
    });
    const sube = page.waitForResponse((r) => /\/api\/attendance\/justificativo\/[^/]+\/documento$/.test(r.url()) && r.status() !== 400, { timeout: 70000 });
    const sel = page.waitForEvent('filechooser'); await subir.click(); await (await sel).setFiles({ name: '../../certificado.pdf', mimeType: 'application/pdf', buffer: pdf });
    expect((await sube).status(), 'subida desde el panel').toBe(200); await expect(page.getByText('Documento subido')).toBeVisible();
    const ver = fila().getByRole('button', { name: 'Ver doc' }); await expect(ver).toBeVisible({ timeout: 70000 }); await shot(page, F, '18_documento_subido');
    expect(psql(`SELECT documento_url FROM attendance_justificativos WHERE descripcion = '${nota}'`)).toMatch(new RegExp(`^justificativos/${TA}/[0-9a-f-]{36}[.]pdf$`));
    const resp = page.waitForResponse((r) => r.url().includes('/attendance/uploads/justificativos/'), { timeout: 70000 }); const nueva = page.waitForEvent('popup', { timeout: 70000 });
    // Chrome muestra el PDF en la pestana; el Chromium sin ventana no trae visor y lo descarga desde el mismo blob
    let destino = ''; page.context().on('page', (p) => p.on('download', (d) => { destino = d.url(); }));
    await ver.click(); const abierto = await resp; expect(abierto.status(), 'abrir lo subido').toBe(200);
    const doc = await nueva; const blob = () => destino || (doc.isClosed() ? '' : doc.url()); await expect.poll(blob, { timeout: 15000 }).toMatch(/^blob:/);
    expect(await page.evaluate(async (u) => (await fetch(u)).text(), blob()), 'el panel abre el archivo subido').toBe(pdf.toString()); if (!doc.isClosed()) await doc.close();
    // LOTE-RESEND-DOC: reemplazar el documento desde el panel
    const refDoc = () => psql(`SELECT documento_url FROM attendance_justificativos WHERE descripcion = '${nota}'`); const antes = refDoc();
    const cambiar = fila().getByRole('button', { name: 'Reemplazar' }); await expect(cambiar).toBeVisible(); expect((await cambiar.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await test.step('reemplazar: cancelar o elegir un tipo no permitido conserva el documento', async () => {
      let s2 = page.waitForEvent('filechooser'); await cambiar.click(); await s2; await expect(cambiar).toBeVisible();
      s2 = page.waitForEvent('filechooser'); await cambiar.click(); await (await s2).setFiles({ name: 'nota2.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') });
      await expect(page.getByText('Solo se permiten archivos PDF, JPG y PNG').first()).toBeVisible({ timeout: 70000 }); await expect(cambiar).toBeVisible(); expect(refDoc()).toBe(antes);
    });
    await test.step('reemplazar: queda el nuevo y el anterior ya no abre', async () => {
      const s3 = page.waitForEvent('filechooser'); await cambiar.click(); await (await s3).setFiles({ name: 'nuevo.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
      await expect(page.getByText('Documento reemplazado')).toBeVisible({ timeout: 70000 }); const nuevo = refDoc();
      expect(nuevo).toMatch(new RegExp(`^justificativos/${TA}/[0-9a-f-]{36}[.]png$`)); await expect(fila().getByRole('button', { name: 'Ver doc' })).toBeVisible(); await shot(page, F, '19_documento_reemplazado');
      const t = await page.evaluate(() => { const s = JSON.stringify({ ...localStorage }); return (s.match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/) ?? [''])[0]; });
      const abre = async (r: string) => (await page.request.get(`/api/attendance/uploads/justificativos/${r.split('/').pop()}`, { headers: { Authorization: `Bearer ${t}` } })).status();
      expect(await abre(nuevo), 'el nuevo abre').toBe(200); expect(await abre(antes), 'el anterior se borro').toBe(404);
    });
  } finally { psql(`DELETE FROM attendance_justificativos WHERE descripcion = '${nota}'`); }
});

// LOTE-RESEND-DOC: pagina Correos del superadmin. Los datos del servidor los cubre la bateria (_rsd_test_local.js); aqui, que la pantalla los muestre.
test('F26 superadmin Correos: contadores por tipo, rebotes y aviso cuando falta el webhook', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);
  const fila = { total: 0, delivered: 0, bounced: 0, complained: 0, suppressed: 0, failed: 0, pending: 0 };
  let data: any = { ready: true, webhook: true, lastEventAt: new Date().toISOString(), kinds: [{ ...fila, kind: 'cobranza', total: 43, delivered: 40, bounced: 2, suppressed: 1 }, { ...fila, kind: 'campana', total: 17, delivered: 11, pending: 6 }],
    problems: [{ id: 'a', kind: 'cobranza', toEmail: 'casilla@prueba.test', subject: 'Tu plan vence', status: 'bounced', detail: 'Permanent - casilla no existe', statusAt: new Date().toISOString(), createdAt: new Date().toISOString(), tenantName: 'Local de prueba' }] };
  await page.route('**/api/superadmin/**', (r) => r.fulfill({ json: { success: true, data: r.request().url().includes('/email-status') ? data : {} } }));
  await page.goto('/superadmin/correos'); await expect(page.getByRole('heading', { name: 'Correos', exact: true })).toBeVisible({ timeout: 70000 });
  await expect(page.getByRole('row').filter({ hasText: 'Cobranza' }).first()).toContainText(/43\s*40\s*0\s*2\s*1/); await expect(page.getByRole('row').filter({ hasText: 'casilla@prueba.test' })).toContainText('Rebotado');
  await expect(page.getByText('Los avisos de Resend no están configurados')).toHaveCount(0); await shot(page, F, '20_superadmin_correos');
  data = { ready: false, webhook: false, lastEventAt: null, kinds: [], problems: [] }; await page.reload();
  await expect(page.getByText('Los avisos de Resend no están configurados')).toBeVisible({ timeout: 70000 }); await expect(page.getByText('Sin rebotes en 30 días')).toBeVisible();
});

// LOTE-GEMINI-USO: pagina Gasto Gemini del superadmin. Los datos del servidor los cubre la bateria (_guso_test_local.js); aqui, que la pantalla sume y agrupe.
test('F26 superadmin Gasto Gemini: por credencial, funcion y local, y vacio', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript((t) => localStorage.setItem('superadmin_token', t), `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);
  const f = (credential: string, feature: string, tenantId: string | null, tenantName: string | null, calls: number, failed: number, images: number, costUsd: number) => ({ credential, feature, tenantId, tenantName, calls, failed, promptTokens: calls * 1000, outputTokens: calls * 100, images, costUsd });
  let data: any = { ready: true, since: '2026-12-25T03:00:00.000Z', usdClp: 950, rows: [f('GEMINI_API_KEY #a1b2c3', 'fotos', 't1', 'Local Uno', 30, 0, 30, 2), f('GEMINI_API_KEY #a1b2c3', 'copiloto', 't2', 'Local Dos', 1200, 3, 0, 1.5), f('GEMINI_API_KEY #d4e5f6', 'importar_carta', null, null, 2, 1, 0, 0.5)] };
  await page.route('**/api/superadmin/**', (r) => r.fulfill({ json: { success: true, data: r.request().url().includes('/gemini-usage') ? data : {} } }));
  await page.goto('/superadmin/gemini'); await expect(page.getByRole('heading', { name: 'Gasto Gemini', exact: true })).toBeVisible({ timeout: 70000 });
  await expect(page.getByText('US$ 4,00', { exact: true })).toBeVisible(); await expect(page.getByText('Aprox. $3.800 CLP')).toBeVisible(); await expect(page.getByText(/Registro desde el/)).toBeVisible();
  const fila = (t: string, x: string) => page.getByTestId(t).locator('tbody tr').filter({ hasText: x });
  await expect(fila('gemini-credencial', '#a1b2c3')).toContainText(/US\$ 3,50\s*88 %\s*1\.230\s*3\s*1\.353\.000\s*30/); await expect(fila('gemini-credencial', '#d4e5f6')).toContainText('US$ 0,50');
  await expect(fila('gemini-funcion', 'Fotos')).toContainText('US$ 2,00'); await expect(fila('gemini-funcion', 'Copiloto')).toContainText('US$ 1,50'); await expect(fila('gemini-funcion', 'Importar carta')).toContainText('US$ 0,50');
  await expect(fila('gemini-local', 'Local Uno')).toContainText('US$ 2,00'); await expect(fila('gemini-local', 'Sin local (Superadmin)')).toContainText('US$ 0,50'); await shot(page, F, '21_superadmin_gemini');
  data = { ready: true, since: null, usdClp: 950, rows: [] }; await page.reload(); await expect(page.getByText('Aún no hay llamadas registradas')).toBeVisible({ timeout: 70000 });
});
