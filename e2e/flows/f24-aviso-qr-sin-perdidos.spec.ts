// F24 (solo bullweb_test, LOTE UX2-QR): el aviso QR del panel no pierde pedidos.
// - Un pedido QR enviado MIENTRAS el socket del panel se esta conectando suena en 5 s o menos (3 corridas).
// - Al conectar: UNA peticion de pendientes; GET /qr-orders/online/count UNA vez por carga del panel.
// - Despues la cuenta del menu la mantiene el socket (pedido nuevo +1, rechazo en otro equipo -1) sin pedir la cuenta.
// - Con 3 pendientes al abrir el panel: UN aviso "3 pedidos nuevos" y un solo sonido.
// - Sondeo de respaldo cada 120 s solo con la pestana visible; con el socket sano no duplica aviso ni sonido.
// - Al volver a primer plano: sin peticiones en vuelo repetidas (3 avisos seguidos = 1 en vuelo + 1 al terminar) y sin duplicados.
import { test, expect, shot, goto, loginPanel, api, creds, pausaApi } from '../lib/base';
import { spawnSync } from 'node:child_process';
import { assertFlow, loadEnvFile, puerto, MARK, SANDBOX_SLUG, SANDBOX_TENANT_ID } from '../lib/guard'; // INTEGRACION-1218: puerto() del montaje

const F = 'F24';
const LIMITE_MS = 5000;
const RETENCION_MS = 1500; // el socket sigue "conectando" este tiempo despues de enviar el pedido
function psql(sql: string): string {
  const bin = loadEnvFile().E2E_PG_BIN ?? 'C:/Users/Francisco/bullweb_pgtest/pgsql/bin';
  const r = spawnSync(`${bin}/psql.exe`, ['-h', '127.0.0.1', '-p', String(puerto(5433)), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql rc=${r.status}: ${(r.stderr ?? '').slice(0, 300)}`);
  return (r.stdout ?? '').trim();
}
test.beforeAll(() => assertFlow(F));

test('F24 aviso QR: pedido enviado mientras el socket conecta suena en 5 s (3 corridas), una peticion y cuenta por socket', async ({ page }) => {
  test.setTimeout(480_000);
  const c = creds();
  await page.setViewportSize({ width: 1366, height: 768 });

  // pitidos: playOrderAlert crea osciladores; se anota la hora de cada uno
  await page.addInitScript(() => {
    (window as any).__bwPitidos = [];
    const P = (window as any).AudioContext?.prototype;
    if (P) {
      const orig = P.createOscillator;
      P.createOscillator = function (...a: any[]) { (window as any).__bwPitidos.push(Date.now()); return orig.apply(this, a); };
    }
  });

  // socket "conectando": mientras retener, la conexion al servidor espera a que se suelte
  let retener = false;
  let retenidos = 0;
  let soltar: () => void = () => {};
  let liberado: Promise<void> = Promise.resolve();
  await page.routeWebSocket(/\/socket\.io\//, async (ws) => {
    if (retener) { retenidos++; await liberado; }
    ws.connectToServer();
  });

  // peticiones del panel
  const reg = { lista: 0, cuenta: 0, enVuelo: 0, maxEnVuelo: 0 };
  const esLista = (u: string) => /\/api\/qr-orders\?/.test(u) && u.includes('status=PENDING_APPROVAL');
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/api/qr-orders/online/count')) reg.cuenta++;
    if (esLista(u)) { reg.lista++; reg.enVuelo++; reg.maxEnVuelo = Math.max(reg.maxEnVuelo, reg.enVuelo); }
  });
  const fin = (r: any) => { if (esLista(r.url())) reg.enVuelo--; };
  page.on('requestfinished', fin);
  page.on('requestfailed', fin);

  const token = await loginPanel(page, c.admin);
  const badge = page.getByTestId('badge-pedidos-qr');

  const horas0 = psql(`SELECT COALESCE("cartaBusinessHours"::text, 'NULL') FROM tenants WHERE id = '${SANDBOX_TENANT_ID}'`);
  psql(`UPDATE tenants SET "cartaBusinessHours" = (SELECT jsonb_object_agg(d, '{"open": "00:00", "close": "23:59", "enabled": true}'::jsonb) FROM unnest(ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday']) d) WHERE id = '${SANDBOX_TENANT_ID}'`);
  try {
    await pausaApi();
    const menu = await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json();
    const prods = menu.data.categories.flatMap((x: any) => x.products ?? []);
    const prod = prods.find((p: any) => p.available && p.showInQr !== false && !(p.trackStock && Number(p.stock) <= 0)
      && !(p.modifierGroups ?? []).some((g: any) => g.required || Number(g.minSelect ?? 0) > 0));
    expect(prod, 'producto sin grupos obligatorios en la carta').toBeTruthy();

    const enviar = async (cliente: string) => {
      await pausaApi();
      const r = await page.request.post('/api/public/orders', { data: {
        tenantSlug: SANDBOX_SLUG, orderType: 'mostrador', customerName: cliente, customerPhone: '+56 9 9024 0024', paymentMethod: 'efectivo',
        items: [{ productId: prod.id, name: prod.name, price: Number(prod.price), quantity: 1 }],
      } });
      expect(r.status(), `POST /public/orders ${(await r.text()).slice(0, 200)}`).toBeLessThan(300);
      return psql(`SELECT id FROM qr_pending_orders WHERE "tenantId"::text = '${SANDBOX_TENANT_ID}' AND customer_name = '${cliente.replace(/'/g, "''")}' ORDER BY created_at DESC LIMIT 1`);
    };
    const rechazarPendientes = async () => {
      const l = await api(page, 'GET', '/qr-orders?status=PENDING_APPROVAL&limit=200', token);
      for (const o of (Array.isArray(l.data) ? l.data : [])) {
        const r = await api(page, 'POST', `/qr-orders/${o.id}/reject`, token, { reason: 'prueba F24' });
        expect(r.status, `rechazo ${o.id}`).toBeLessThan(300);
      }
    };
    const pendientesBd = () => Number(psql(`SELECT count(*) FROM qr_pending_orders WHERE "tenantId"::text = '${SANDBOX_TENANT_ID}' AND status = 'PENDING_APPROVAL' AND created_at > NOW() - INTERVAL '24 hours'`));

    const tiempos: number[] = [];
    for (let i = 1; i <= 3; i++) {
      await test.step(`corrida ${i}: pedido durante la conexion del socket`, async () => {
        await rechazarPendientes();
        expect(pendientesBd(), 'sin pendientes antes de la corrida').toBe(0);
        retener = true; retenidos = 0;
        liberado = new Promise<void>((res) => { soltar = res; });
        reg.lista = 0; reg.cuenta = 0;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect.poll(() => retenidos, { timeout: 30000, message: 'socket del panel retenido (conectando)' }).toBeGreaterThan(0);
        expect(reg.lista, 'sin lista antes de conectar').toBe(0);

        const cliente = `${MARK}F24-c${i}-${Date.now().toString(36)}`;
        const t0 = Date.now();
        await enviar(cliente);
        await page.waitForTimeout(RETENCION_MS);
        retener = false;
        soltar();

        await expect(page.getByText(cliente)).toBeVisible({ timeout: LIMITE_MS });
        const pitido = await page.evaluate((t) => ((window as any).__bwPitidos as number[]).find((x) => x >= t) ?? null, t0);
        expect(pitido, 'sono el aviso').not.toBeNull();
        const ms = (pitido as number) - t0;
        tiempos.push(ms);
        console.log(`[F24] corrida ${i}: pedido enviado durante la conexion, sono a los ${ms} ms (socket retenido ${RETENCION_MS} ms)`);
        expect(ms, 'sono en 5 s o menos').toBeLessThanOrEqual(LIMITE_MS);
        await expect(page.getByText(cliente)).toHaveCount(1);
        await expect(badge).toHaveText('1');
        await page.waitForTimeout(1500);
        expect(reg.lista, 'una peticion de pendientes por conexion').toBe(1);
        expect(reg.cuenta, 'online/count una vez por carga del panel').toBe(1);
        await shot(page, F, `0${i}_corrida_${i}_aviso`);
      });
    }
    console.log(`[F24] tiempos ms: ${tiempos.join(', ')}`);

    await test.step('la cuenta la mantiene el socket: +1 al llegar, -1 al rechazar en otro equipo, sin pedir la cuenta', async () => {
      reg.lista = 0; reg.cuenta = 0;
      const cliente = `${MARK}F24-sock-${Date.now().toString(36)}`;
      const id = await enviar(cliente);
      await expect(badge).toHaveText('2', { timeout: LIMITE_MS });
      const r = await api(page, 'POST', `/qr-orders/${id}/reject`, token, { reason: 'prueba F24 otro equipo' });
      expect(r.status).toBeLessThan(300);
      await expect(badge).toHaveText('1', { timeout: LIMITE_MS });
      expect(reg.cuenta, 'sin GET online/count').toBe(0);
      expect(reg.lista, 'sin GET de pendientes').toBe(0);
      expect(pendientesBd(), 'cuenta = BD').toBe(1);
      await shot(page, F, '04_cuenta_por_socket');
    });

    await test.step('primer plano: 3 avisos seguidos = 1 en vuelo + 1 al terminar, sin duplicar el pedido', async () => {
      reg.lista = 0; reg.cuenta = 0; reg.maxEnVuelo = 0;
      await page.evaluate(() => { for (let k = 0; k < 3; k++) document.dispatchEvent(new Event('visibilitychange')); });
      await expect.poll(() => reg.lista, { timeout: 10000 }).toBe(2);
      await page.waitForTimeout(1500);
      expect(reg.lista, 'peticiones de pendientes').toBe(2);
      expect(reg.maxEnVuelo, 'nunca dos en vuelo').toBe(1);
      expect(reg.cuenta, 'sin GET online/count').toBe(0);
      await expect(badge).toHaveText('1');
    });

    await test.step('sondeo de respaldo a los 120 s con la pestana visible: 1 lectura, sin aviso ni sonido duplicado', async () => {
      reg.lista = 0; reg.cuenta = 0; reg.maxEnVuelo = 0;
      const t0 = await page.evaluate(() => Date.now());
      await expect.poll(() => reg.lista, { timeout: 130_000, intervals: [2000] }).toBe(1);
      await page.waitForTimeout(1500);
      // El aviso ya repite el sonido cada 30 s con pedidos pendientes (Hotfix #168). El sondeo no debe sumar sonido:
      // cada rafaga tiene 4 tonos (sin rafagas encimadas) y las rafagas van cada 30 s (ninguna fuera de ese ritmo).
      const tonos = await page.evaluate((t) => ((window as any).__bwPitidos as number[]).filter((x) => x >= t), t0);
      const rafagas: number[][] = [];
      for (const x of tonos) { const u = rafagas[rafagas.length - 1]; if (u && x - u[u.length - 1] < 1000) u.push(x); else rafagas.push([x]); }
      console.log(`[F24] sondeo: rafagas en la ventana ${rafagas.length}, tonos ${rafagas.map((r) => r.length).join('/')}, separaciones ms ${rafagas.slice(1).map((r, i) => r[0] - rafagas[i][0]).join(', ')}`);
      for (const r of rafagas) expect(r.length, 'rafaga sin duplicar (4 tonos)').toBe(4);
      for (let k = 1; k < rafagas.length; k++) expect(Math.abs(rafagas[k][0] - rafagas[k - 1][0] - 30000), 'rafagas solo cada 30 s').toBeLessThanOrEqual(1500);
      expect(reg.cuenta, 'sin GET online/count').toBe(0);
      await expect(page.getByRole('heading', { name: 'Nuevo pedido' })).toHaveCount(1);
      await expect(page.getByTestId('qr-aviso-varios')).toHaveCount(0);
      await expect(badge).toHaveText('1');
    });

    await test.step('cambio de pagina dentro del panel: sin nueva cuenta', async () => {
      reg.cuenta = 0;
      await page.evaluate(() => { history.pushState({}, '', '/online-orders'); window.dispatchEvent(new PopStateEvent('popstate')); });
      await expect(page).toHaveURL(/online-orders/);
      await page.waitForTimeout(1500);
      expect(reg.cuenta, 'sin GET online/count al navegar').toBe(0);
      await expect(badge).toHaveText('1');
    });
    await test.step('3 pedidos pendientes al abrir el panel: UN solo aviso "3 pedidos nuevos" y un solo sonido', async () => {
      await rechazarPendientes();
      retener = true; retenidos = 0;
      liberado = new Promise<void>((res) => { soltar = res; });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect.poll(() => retenidos, { timeout: 30000 }).toBeGreaterThan(0);
      const t0 = Date.now();
      for (let k = 1; k <= 3; k++) await enviar(`${MARK}F24-n${k}-${Date.now().toString(36)}`);
      retener = false;
      soltar();
      await expect(page.getByTestId('qr-aviso-varios')).toHaveText(/^3 pedidos nuevos/, { timeout: LIMITE_MS });
      await page.waitForTimeout(3000);
      await expect(page.getByTestId('qr-aviso-varios'), 'un solo aviso').toHaveCount(1);
      await expect(page.getByRole('heading', { name: 'Nuevo pedido' }), 'un solo modal').toHaveCount(1);
      const osciladores = await page.evaluate((t) => ((window as any).__bwPitidos as number[]).filter((x) => x >= t).length, t0);
      expect(osciladores, 'un solo sonido (4 tonos)').toBe(4);
      await expect(badge).toHaveText('3');
      await shot(page, F, '05_tres_pedidos_un_aviso');
    });
    await rechazarPendientes();
  } finally {
    if (horas0 === 'NULL') psql(`UPDATE tenants SET "cartaBusinessHours" = NULL WHERE id = '${SANDBOX_TENANT_ID}'`);
    else psql(`UPDATE tenants SET "cartaBusinessHours" = '${horas0.replace(/'/g, "''")}'::jsonb WHERE id = '${SANDBOX_TENANT_ID}'`);
  }
});
