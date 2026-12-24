// F28 (LOTE-ORIGEN, solo bullweb_test): origen del pedido. Dos repartos y un retiro de la carta QR (uno ya pagado en linea), uno manual y uno de Rappi:
// etiqueta morada con su codigo, PAGADO o COBRAR con el medio, filtro por origen, KDS, detalle con los datos del cliente, /orders, /delivery,
// mesa y app mesero. A 390 px nada se desborda. LOTE-ORIGEN-B: transferencia sin pago = VERIFICAR TRANSFERENCIA y la parte nueva de un pedido dividido.
import { test, expect, shot, goto, loginPanel, api, creds, esperarCupoGuarda, pausaApi } from '../lib/base';
import type { Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { assertFlow, loadEnvFile, MARK, puerto, SANDBOX_SLUG, SANDBOX_TENANT_ID as TA } from '../lib/guard';

const F = 'F28'; const MORADO = 'rgb(124, 58, 237)';
test.beforeAll(() => assertFlow(F));
function psql(sql: string): string {
  const r = spawnSync(`${loadEnvFile().E2E_PG_BIN}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { input: sql, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}
const clp = (n: number) => Math.round(n).toLocaleString('es-CL');
/** Lo visible que termina fuera de la pantalla, sin contar lo que vive dentro de un contenedor con scroll horizontal propio. */
const desborde = (page: Page) => page.evaluate(() => {
  const w = window.innerWidth; const dentro = (e: Element) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true; return false; };
  const malos = [...document.querySelectorAll('[data-testid="origen-badge"],[data-testid="cobro-badge"],[data-testid="filtro-origen"] button,[data-testid="detalle-cliente"] *')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !dentro(e) && (r.right > w + 1 || r.left < -1); }).map((e) => (e.textContent ?? '').slice(0, 40));
  return { doc: document.documentElement.scrollWidth - w, malos };
});

test('F28 origen: etiqueta, cobro, filtro, detalle, KDS, mesa y mesero', async ({ page }) => {
  test.setTimeout(540_000);
  const s = Date.now().toString(36); const n = (x: string) => `${MARK}F28${x}-${s}`;
  const antes = psql(`SELECT encode(convert_to(COALESCE("cartaBusinessHours"::text, ''), 'UTF8'), 'hex') || '|' || "cartaPayDelivery"::text || '|' || "cartaPayRetiro"::text FROM tenants WHERE id = '${TA}'`).split('|');
  psql(`UPDATE tenants SET "cartaPayDelivery" = '{}', "cartaPayRetiro" = '{}', "cartaBusinessHours" = (SELECT jsonb_object_agg(d, '{"open": "00:00", "close": "23:59", "enabled": true}'::jsonb) FROM unnest(ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday']) d) WHERE id = '${TA}'`);
  let mesaId = '';
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    const token = await loginPanel(page, creds().admin);
    await pausaApi();
    const menu = await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json();
    const prod = menu.data.categories.flatMap((x: any) => x.products ?? []).find((p: any) => p.available && p.showInQr !== false && Number(p.price) > 1500 && !(p.trackStock && Number(p.stock) <= 5) && !(p.modifierGroups ?? []).some((g: any) => g.required || Number(g.minSelect ?? 0) > 0));
    let nt = 10; const tel = () => `+56 9 9028 00${nt++}`; // un telefono por pedido: /orders titula con el cliente de ese telefono
    const carta = async (nom: string, orderType: string, pago = 'efectivo', quantity = 1) => {
      await pausaApi();
      const r = await page.request.post('/api/public/orders', { data: { tenantSlug: SANDBOX_SLUG, orderType, customerName: nom, customerPhone: tel(), customerAddress: orderType === 'delivery' ? 'Avenida Libertador Bernardo O Higgins 1234, departamento 1203' : undefined, paymentMethod: pago, items: [{ productId: prod.id, name: prod.name, price: Number(prod.price), quantity }] } });
      expect(r.status(), (await r.text()).slice(0, 200)).toBeLessThan(300);
      const qr = psql(`SELECT id FROM qr_pending_orders WHERE "tenantId" = '${TA}' AND customer_name = '${nom}'`);
      const a = await api(page, 'POST', `/qr-orders/${qr}/accept`, token, { estimatedMinutes: 20 }); expect(a.status, a.text.slice(0, 200)).toBeLessThan(300);
      const id = psql(`SELECT "orderId" FROM qr_pending_orders WHERE id = '${qr}'`); return { id, cod: `QR-${qr.split('-')[0].toUpperCase()}`, total: Number(psql(`SELECT round(total) FROM orders WHERE id = '${id}'`)) };
    };
    const manual = async (body: any) => { const r = await api(page, 'POST', '/pos/orders', token, { customerPhone: tel(), items: [{ productId: prod.id, quantity: 1 }], ...body }); expect(r.status, r.text.slice(0, 200)).toBeLessThan(300); return r.data.id as string; };
    const A = await carta(n('A'), 'delivery'), B = await carta(n('B'), 'delivery'), C = await carta(n('C'), 'mostrador', 'efectivo', 2), D = await carta(n('D'), 'delivery', 'transferencia');
    const div = await api(page, 'POST', `/pos/orders/${C.id}/split`, token, { items: [{ itemId: psql(`SELECT id FROM order_items WHERE "orderId" = '${C.id}' LIMIT 1`), quantity: 1 }] }); expect(div.status, div.text.slice(0, 200)).toBeLessThan(300); const C2 = div.data.newOrder.id as string;
    psql(`UPDATE orders SET "customerName" = '${n('P')}' WHERE id = '${C2}'`); // nombre propio para ubicar la tarjeta de la parte nueva
    // B pagado en linea: igual que Mercado Pago, el pago queda asentado y el pedido sigue abierto
    psql(`INSERT INTO payments (id, "orderId", amount, "paymentMethodId", status, "isTip", "createdAt", "updatedAt") SELECT gen_random_uuid()::text, '${B.id}', ${B.total}, id, 'COMPLETED', false, now(), now() FROM payment_methods WHERE "tenantId" = '${TA}' AND name = 'Mercado Pago' LIMIT 1; UPDATE orders SET "paymentMethodId" = (SELECT id::uuid FROM payment_methods WHERE "tenantId" = '${TA}' AND name = 'Mercado Pago' LIMIT 1) WHERE id = '${B.id}'`);
    await manual({ type: 'DELIVERY', customerName: n('M'), deliveryAddress: 'Calle Manual 12' });
    const R = await manual({ type: 'DELIVERY', customerName: n('R'), deliveryAddress: 'Calle Rappi 7' }); psql(`UPDATE orders SET source = 'rappi', platform = 'rappi' WHERE id = '${R}'`);
    const mesa = psql(`SELECT id || '|' || number || '|' || COALESCE((SELECT s.name FROM sections s WHERE s.id = t."sectionId"), '') FROM tables t WHERE "tenantId" = '${TA}' AND status = 'AVAILABLE' AND active AND "deletedAt" IS NULL AND "currentOrderId" IS NULL AND NOT EXISTS (SELECT 1 FROM orders o WHERE o."tableId" = t.id AND o.status::text IN ('PENDING', 'PREPARING', 'READY', 'DELIVERED', 'IN_PROGRESS')) AND (SELECT count(*) FROM tables t2 WHERE t2."tenantId" = t."tenantId" AND t2.number = t.number AND t2."deletedAt" IS NULL) = 1 ORDER BY number LIMIT 1`).split('|');
    mesaId = mesa[0]; const T = await manual({ type: 'DINE_IN', tableId: mesaId, customerName: n('T') }); psql(`UPDATE orders SET source = 'QR_CARTA' WHERE id = '${T}'`);

    const tarjeta = (x: string) => page.locator('div.border-l-4').filter({ hasText: new RegExp(n(x), 'i') }).last();
    const filtro = page.getByTestId('filtro-origen'); const boton = (t: string) => filtro.getByRole('button', { name: new RegExp(`^${t}`) });
    // clic con 75 s: al llegar a su tope por minuto, la guarda de la suite retiene /api hasta 61 s y la pantalla no termina de cargar
    const abrirTab = async (t: string) => { await goto(page, '/restaurant'); await page.getByRole('button', { name: t }).first().click({ timeout: 75000 }); await expect(filtro).toBeVisible({ timeout: 75000 }); };
    const revisarDelivery = async () => {
      await expect(tarjeta('A').getByTestId('origen-badge')).toHaveText(`📱 Carta QR· ${A.cod}`, { timeout: 75000 });
      await expect(tarjeta('A').getByTestId('origen-badge')).toHaveCSS('background-color', MORADO);
      await expect(tarjeta('A').getByTestId('cobro-badge')).toHaveAttribute('data-pagado', '0');
      await expect(tarjeta('A').getByTestId('cobro-badge')).toContainText(new RegExp(`COBRAR \\$\\s?${clp(A.total).replace('.', '\\.')}.*Efectivo`));
      expect(Number(await tarjeta('A').getByTestId('cobro-badge').locator('strong').evaluate((e) => getComputedStyle(e).fontWeight))).toBeGreaterThanOrEqual(700);
      await expect(tarjeta('B').getByTestId('cobro-badge')).toHaveText(/PAGADO.*Mercado Pago/);
      await expect(tarjeta('B').getByTestId('cobro-badge')).not.toContainText('COBRAR');
      const vt = tarjeta('D').getByTestId('cobro-badge'); await expect(vt).toHaveText(new RegExp(`^VERIFICAR TRANSFERENCIA \\$\\s?${clp(D.total).replace('.', '\\.')}$`)); await expect(vt).not.toContainText('COBRAR'); await expect(tarjeta('D').getByTestId('origen-badge')).toContainText(D.cod);
      await expect(tarjeta('M')).toBeVisible(); await expect(tarjeta('M').getByTestId('origen-badge')).toHaveCount(0); await expect(tarjeta('M').getByTestId('cobro-badge')).toContainText('COBRAR');
      await expect(tarjeta('R').getByTestId('origen-badge')).toHaveText('Rappi'); await expect(tarjeta('R').getByTestId('cobro-badge')).toHaveCount(0);
    };

    await test.step('POS Delivery: etiqueta, cobro y filtro', async () => {
      await abrirTab('Delivery'); await revisarDelivery();
      await tarjeta('A').scrollIntoViewIfNeeded(); await shot(page, F, '01_delivery_pc');
      const debe: Record<string, string> = { 'Carta QR': 'ABD', Manuales: 'M', Apps: 'R', Todos: 'ABDMR' };
      for (const [b, v] of Object.entries(debe)) {
        await boton(b).click(); await expect(boton(b)).toHaveAttribute('aria-pressed', 'true');
        for (const x of 'ABDMR') await expect(tarjeta(x), `${b}: ${x}`).toHaveCount(v.includes(x) ? 1 : 0);
        if (b === 'Carta QR') await shot(page, F, '02_filtro_carta_qr');
      }
      for (const b of await filtro.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    });
    await test.step('detalle del reparto: nombre, telefono y direccion', async () => {
      await tarjeta('A').getByText(new RegExp(n('A'), 'i')).first().click();
      const d = page.getByTestId('detalle-cliente'); await expect(d).toBeVisible({ timeout: 30000 });
      await expect(d).toContainText(new RegExp(n('A'), 'i')); await expect(d).toContainText('9028'); await expect(d).toContainText('departamento 1203'); await expect(d.getByTestId('origen-badge')).toContainText(A.cod); await expect(d.getByTestId('cobro-badge')).toContainText('COBRAR');
      for (const p of await d.locator('p').all()) expect(parseFloat(await p.evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
      await shot(page, F, '03_detalle_pc');
    });
    await test.step('detalle con transferencia: verificar, no cobrar', async () => {
      await esperarCupoGuarda('detalle transferencia'); await abrirTab('Delivery'); await tarjeta('D').getByText(new RegExp(n('D'), 'i')).first().click(); const c = page.getByTestId('detalle-cliente').getByTestId('cobro-badge');
      await expect(c).toContainText('VERIFICAR TRANSFERENCIA', { timeout: 30000 }); await expect(c).not.toContainText('COBRAR'); await shot(page, F, '15_detalle_transferencia');
    });
    await test.step('POS Mostrador: retiro de la carta con etiqueta y sin cobro de reparto', async () => {
      await esperarCupoGuarda('mostrador'); await abrirTab('Mostrador'); await expect(tarjeta('C').getByTestId('origen-badge')).toContainText(C.cod, { timeout: 75000 }); await expect(tarjeta('C').getByTestId('cobro-badge')).toHaveCount(0); await expect(tarjeta('P').getByTestId('origen-badge')).toHaveText(`📱 Carta QR· ${C.cod}`); await tarjeta('P').scrollIntoViewIfNeeded(); await shot(page, F, '04_mostrador_pc');
    });
    await test.step('mesa con pedido de la carta', async () => {
      await esperarCupoGuarda('mesa'); await goto(page, '/restaurant'); await page.getByRole('button', { name: 'Mesas' }).first().click({ timeout: 75000 });
      const sec = page.getByRole('button', { name: mesa[2], exact: true }); await page.getByPlaceholder('Buscar mesa por número...').waitFor({ timeout: 75000 }); if (mesa[2] && await sec.isVisible().catch(() => false)) await sec.click();
      await page.getByPlaceholder('Buscar mesa por número...').fill(mesa[1]);
      const m = page.getByRole('button').filter({ has: page.getByTestId('origen-badge') }).filter({ hasText: new RegExp(`^\\s*${mesa[1]}(?!\\d)`) }).first(); await expect(m).toBeVisible({ timeout: 60000 }); await shot(page, F, '05_mesa_pc');
      await m.click(); await expect(page.getByTestId('mesa-origen')).toContainText('Carta QR', { timeout: 30000 }); await expect(page.getByTestId('mesa-origen')).toContainText(new RegExp(n('T'), 'i')); await shot(page, F, '06_mesa_detalle');
    });
    await test.step('Pedidos y Delivery (pantallas aparte)', async () => {
      await esperarCupoGuarda('orders'); await goto(page, '/orders'); const o = (x: string) => page.getByTestId('orden-activa').filter({ hasText: new RegExp(n(x), 'i') });
      await expect(o('A').getByTestId('origen-badge')).toContainText(A.cod, { timeout: 75000 }); await expect(o('B').getByTestId('cobro-badge')).toContainText('PAGADO'); await expect(o('M').getByTestId('origen-badge')).toHaveCount(0);
      await boton('Apps').click(); await expect(o('R')).toHaveCount(1); await expect(o('A')).toHaveCount(0); await boton('Carta QR').click(); await expect(o('A')).toHaveCount(1); await expect(o('M')).toHaveCount(0); await o('A').scrollIntoViewIfNeeded(); await shot(page, F, '07_orders_pc');
      await esperarCupoGuarda('delivery'); await goto(page, '/delivery'); const f = (c: string) => page.getByRole('row').filter({ hasText: c });
      await expect(f(A.cod).getByTestId('cobro-badge')).toContainText('COBRAR', { timeout: 75000 }); await expect(f(B.cod).getByTestId('cobro-badge')).toContainText('PAGADO'); await boton('Manuales').click(); await expect(page.getByRole('row').filter({ hasText: 'Calle Manual 12' }).first()).toBeVisible(); await expect(f(A.cod)).toHaveCount(0); await boton('Todos').click(); await shot(page, F, '08_delivery_pagina');
    });
    await test.step('KDS: codigo y canal en el encabezado', async () => {
      await page.setViewportSize({ width: 1920, height: 1080 }); await goto(page, '/kds'); const k = (id: string) => page.locator(`[data-testid="kds-ticket"][data-order-id="${id}"]`);
      await expect(k(A.id).getByTestId('kds-canal')).toHaveText(`${A.cod} · Carta QR`, { timeout: 75000 }); await expect(k(C.id).getByTestId('kds-canal')).toHaveText(`${C.cod} · Carta QR`); await expect(k(C2).getByTestId('kds-canal')).toHaveText(`${C.cod} · Carta QR`); await expect(k(R).getByTestId('kds-canal')).not.toContainText('QR');
      const caja = (await k(A.id).boundingBox())!, chip = (await k(A.id).getByTestId('kds-canal').boundingBox())!; expect(chip.x + chip.width).toBeLessThanOrEqual(caja.x + caja.width + 1); await k(A.id).scrollIntoViewIfNeeded(); await shot(page, F, '09_kds_1920');
    });
    await test.step('390 px: lista, filtro y detalle sin desborde', async () => {
      await esperarCupoGuarda('390'); await page.setViewportSize({ width: 390, height: 844 }); await abrirTab('Delivery'); await revisarDelivery();
      let d = await desborde(page); expect(d, 'lista a 390 px').toEqual({ doc: Math.min(d.doc, 0), malos: [] }); await tarjeta('A').scrollIntoViewIfNeeded(); await shot(page, F, '10_delivery_390'); await tarjeta('D').scrollIntoViewIfNeeded(); await shot(page, F, '16_transferencia_390');
      await tarjeta('A').getByText(new RegExp(n('A'), 'i')).first().click(); await expect(page.getByTestId('detalle-cliente')).toContainText('departamento 1203', { timeout: 30000 }); d = await desborde(page); expect(d, 'detalle a 390 px').toEqual({ doc: Math.min(d.doc, 0), malos: [] }); await shot(page, F, '11_detalle_390');
      await esperarCupoGuarda('orders 390'); await goto(page, '/orders'); await expect(filtro).toBeVisible({ timeout: 75000 }); await expect(page.getByTestId('origen-badge').first()).toBeVisible(); d = await desborde(page); expect(d, '/orders a 390 px').toEqual({ doc: Math.min(d.doc, 0), malos: [] }); await shot(page, F, '12_orders_390');
    });
    await test.step('app mesero: mesa con la etiqueta', async () => {
      const c: any = creds(); await esperarCupoGuarda('mesero'); await goto(page, `/mesero/login?tenant=${SANDBOX_SLUG}`); await page.getByRole('button', { name: c.mesero.name }).click(); await expect(page.getByText('Ingresa tu PIN')).toBeVisible();
      for (const x of c.mesero.pin) await page.getByRole('button', { name: x, exact: true }).click();
      await page.waitForURL((u) => u.pathname === '/mesero', { timeout: 20000 });
      const sec = page.getByRole('button', { name: mesa[2], exact: true }); await expect(page.getByText('Libres').first()).toBeVisible({ timeout: 20000 }); if (mesa[2] && await sec.isVisible().catch(() => false)) await sec.click();
      const m = page.getByRole('button').filter({ has: page.getByTestId('origen-badge') }).first(); await expect(m).toBeVisible({ timeout: 75000 }); await m.scrollIntoViewIfNeeded(); await shot(page, F, '13_mesero_mesas_390');
      await m.click(); await expect(page.locator('div.fixed.inset-0.z-50').getByTestId('origen-badge')).toBeVisible({ timeout: 30000 }); const d = await desborde(page); expect(d.malos).toEqual([]); await shot(page, F, '14_mesero_pedido_390');
    });
  } finally {
    psql(`UPDATE tenants SET "cartaBusinessHours" = NULLIF(convert_from(decode('${antes[0]}', 'hex'), 'UTF8'), '')::jsonb, "cartaPayDelivery" = '${antes[1]}', "cartaPayRetiro" = '${antes[2]}' WHERE id = '${TA}'`);
    if (mesaId) psql(`UPDATE tables SET status = 'AVAILABLE', "currentOrderId" = NULL WHERE id = '${mesaId}' AND "currentOrderId" IN (SELECT id FROM orders WHERE "customerName" ILIKE '${MARK}F28%')`);
  }
});
