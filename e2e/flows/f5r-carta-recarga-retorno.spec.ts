// F5 + LOTE 349-A (solo local, MP simulado, carta servida por el backend con E2E_CARTA_SHARE=1): el carrito sobrevive a recargar, pedido completo
// y retorno de Mercado Pago a la direccion que el backend le entrego; canonical y noindex del sandbox, 404 real con el aviso de siempre y robots.txt.
import { test, expect, shot, goto, loginPanel, api, creds, guardContext, pausaApi } from '../lib/base';
import { assertFlow, baseURL, currentEnv, MARK, puerto, SANDBOX_SLUG } from '../lib/guard';

const F = 'F5';
test.beforeAll(() => assertFlow(F));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('F5 carta: carrito tras recargar, pedido completo y retorno de Mercado Pago simulado', async ({ page, browser, violations }) => {
  test.skip(currentEnv() !== 'local' || process.env.E2E_MP !== '1' || process.env.E2E_CARTA_SHARE !== '1', 'solo local, con MP simulado y la carta por el backend');
  const c = creds();
  const cliente = `${MARK}F5R-${Date.now().toString(36)}`;
  const movil = await browser.newContext({
    viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block',
  });
  await guardContext(movil, violations);
  const cli = await movil.newPage();
  let token = '';
  let conectado = false;
  try {
    await test.step('robots.txt, etiquetas del sandbox y 404 real', async () => {
      const rb = await page.request.get(`${baseURL()}/robots.txt`);
      expect(rb.status()).toBe(200);
      expect(await rb.text()).toMatch(/^User-agent: \*\r?\nAllow: \/\r?$/m);
      const html = await (await page.request.get(`${baseURL()}/carta/${SANDBOX_SLUG}`)).text();
      expect(html).toContain('<meta name="robots" content="noindex" />');
      expect(html).toMatch(/<link rel="canonical" href="[^"]+\/carta\/tu-mejor-sabor" \/>/);
      // LOTE 349-B: E2E_CARTA_SEO=1 corre todo F5 con el interruptor del sandbox encendido (se deja puesto en la BD del carril antes de partir)
      const encendido = process.env.E2E_CARTA_SEO === '1';
      expect(html.includes('id="carta-html"'), 'carta escrita en el HTML').toBe(encendido);
      expect(html.includes('application/ld+json'), 'datos estructurados').toBe(encendido);
      const mapa = await page.request.get(`${baseURL()}/carta/sitemap.xml`);
      expect(mapa.headers()['content-type']).toContain('application/xml');
      expect(await mapa.text(), 'el sandbox nunca entra al sitemap').not.toContain('<loc>');
      const r = await cli.goto(`${baseURL()}/carta/no-existe-zzz`);
      expect(r?.status(), 'slug inexistente').toBe(404);
      await expect(cli.getByText(/no encontrad|no existe|no disponible|no encontramos/i).first()).toBeVisible({ timeout: 20000 });
      await shot(cli, F, 'rr_00_inexistente');
    });

    await test.step('conectar Mercado Pago simulado', async () => {
      token = await loginPanel(page, c.admin);
      await goto(page, '/settings/pagos');
      await page.getByRole('button', { name: 'Conectar Mercado Pago' }).click();
      await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30000 });
      conectado = true;
    });

    let producto = '';
    await test.step('agregar, recargar y el carrito sigue', async () => {
      await pausaApi();
      const menu = await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json();
      const prod = menu.data.categories.flatMap((x: any) => x.products ?? []).find((p: any) => p.available && (p.modifierGroups ?? []).some((g: any) => g.required || g.minSelect > 0));
      producto = prod.name;
      await goto(cli, `/carta/${SANDBOX_SLUG}`);
      await cli.getByPlaceholder('Buscar en el menú...').fill(prod.name);
      await cli.getByRole('button', { name: new RegExp(`^Agregar ${esc(prod.name)}$`, 'i') }).first().click();
      const grupo = prod.modifierGroups.find((g: any) => g.required || g.minSelect > 0);
      await cli.getByRole('button', { name: new RegExp(esc(grupo.options[0].name), 'i') }).first().click();
      await cli.getByRole('button', { name: /^Agregar \$/ }).click();
      await expect(cli.getByRole('button', { name: 'Ver pedido' })).toBeVisible();
      const carro = () => cli.evaluate((s) => Object.entries(localStorage).filter(([k]) => k.startsWith(`bullweb:cart:${s}:`)).map(([, v]) => v).join(), SANDBOX_SLUG);
      await expect.poll(carro).toContain(prod.name);
      const antes = await carro();
      await cli.reload({ waitUntil: 'domcontentloaded' });
      await expect(cli.getByRole('button', { name: 'Ver pedido' })).toBeVisible({ timeout: 20000 });
      expect(JSON.parse(await carro()), 'el carrito guardado no cambia al recargar').toEqual(JSON.parse(antes));
      await shot(cli, F, 'rr_01_carrito_tras_recargar');
      await cli.getByRole('button', { name: 'Ver pedido' }).click();
      await expect(cli.getByText(new RegExp(esc(producto), 'i')).first()).toBeVisible();
    });

    await test.step('pedido completo, pago y retorno a la direccion que entrego el backend', async () => {
      await cli.getByRole('button', { name: /Elegir forma de entrega/ }).click();
      await cli.getByRole('button', { name: /Retiro en mostrador/ }).click();
      await cli.getByPlaceholder('¿Cómo te llamamos?').fill(cliente);
      await cli.getByPlaceholder('+56 9 1234 5678').fill(`+56 9 0002 ${String(Date.now()).slice(-4)}`);
      await cli.getByRole('button', { name: /Ir a pagar/ }).click();
      await cli.getByRole('button', { name: /Pagar con Mercado Pago/ }).click();
      await cli.getByRole('button', { name: /Confirmar pedido/ }).click();
      await expect(cli.getByText(/Total a pagar/)).toBeVisible();
      const [pop] = await Promise.all([movil.waitForEvent('page'), cli.getByRole('button', { name: /^Pagar con Mercado Pago$/ }).click()]);
      const aprobar = pop.getByRole('button', { name: 'Aprobar pago' });
      await expect(aprobar).toBeVisible({ timeout: 30000 });
      const id = new URL(pop.url()).pathname.split('/').pop();
      const orden = await (await page.request.get(`http://127.0.0.1:${puerto(4399)}/_sim/orders/${id}`)).json();
      const vuelta = String(orden.config.online.success_url);
      expect(vuelta).toMatch(new RegExp(`^${esc(baseURL())}/carta/tu-mejor-sabor/pedido/[0-9a-f-]{36}$`));
      await aprobar.click();
      await expect(pop.locator('#resultado')).toBeVisible();
      const r = await pop.goto(vuelta, { waitUntil: 'domcontentloaded' });
      expect(r?.status(), 'la direccion de retorno abre').toBe(200);
      await expect(pop.getByText(/Pago recibido con Mercado Pago/)).toBeVisible({ timeout: 45000 });
      await shot(pop, F, 'rr_02_retorno_mp');
      const otra = pop.waitForResponse((x) => x.url().includes('/api/public/menu') && x.status() === 200);
      await pop.getByRole('link', { name: 'Hacer otro pedido' }).click();
      await otra;
      expect(new URL(pop.url()).pathname, 'vuelve a la carta corta').toBe('/carta/tu-mejor-sabor');
      await expect(pop.getByPlaceholder('Buscar en el menú...')).toBeVisible();
      await expect.poll(async () => {
        const l = await api(page, 'GET', '/pos/orders?limit=200', token);
        const lista = Array.isArray(l.data) ? l.data : l.data?.orders ?? l.data?.data ?? [];
        return lista.filter((o: any) => String(o.customerName).toLowerCase() === cliente.toLowerCase()).length;
      }, { message: 'un solo pedido en el POS', timeout: 30000 }).toBe(1);
      await pop.close();
    });
  } finally {
    if (token && conectado) await api(page, 'POST', '/payments/mp/disconnect', token, {}).catch(() => null);
    await movil.close();
  }
});
