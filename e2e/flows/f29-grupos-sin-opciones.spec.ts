// F29 (LOTE-GRUPOS, solo bullweb_test): grupo obligatorio sin opciones. Aviso al guardarlo en el panel, lista "Productos con problemas",
// venta sin bloqueo en la carta (tambien si llegara un grupo vacio en la respuesta) y la lista desaparece al agregar una opcion.
import { test, expect, shot, goto, loginPanel, api, creds, pausaApi } from '../lib/base';
import { assertFlow, MARK, SANDBOX_SLUG } from '../lib/guard';

const F = 'F29'; const AVISO = 'Este grupo no tiene opciones: tus clientes no podrán elegir nada';
test.beforeAll(() => assertFlow(F));

test('F29 grupo obligatorio sin opciones: aviso, lista y venta sin bloqueo', async ({ page }) => {
  test.setTimeout(300_000); page.setDefaultTimeout(75_000);
  const grupo = `${MARK}F29-${Date.now().toString(36)}`;
  await page.setViewportSize({ width: 1366, height: 768 });
  const token = await loginPanel(page, creds().admin);
  const menu = async () => { await pausaApi(); return (await (await page.request.get(`/api/public/menu?slug=${SANDBOX_SLUG}`)).json()).data.categories.flatMap((x: any) => x.products ?? []); };
  const nombres = (await menu()) as any[];
  const prod = nombres.find((p) => p.available && Number(p.price) > 1000 && !(p.modifierGroups ?? []).length && nombres.filter((q) => q.name === p.name).length === 1);
  expect(prod, 'producto sin grupos en la carta').toBeTruthy();
  const lista = page.getByTestId('productos-con-problemas'); const toast = page.locator('p.text-sm.font-medium').filter({ hasText: `Grupo guardado. ${AVISO}` });
  try {
    await test.step('crear el grupo: aviso en la ventana y al guardar', async () => {
      await goto(page, '/products'); await page.getByRole('button', { name: /^Modificadores/ }).click();
      await page.getByRole('button', { name: /Nuevo grupo|Crear grupo/ }).first().click();
      const m = page.locator('div.fixed').filter({ hasText: 'Nuevo Grupo de Modificadores' }).last();
      await m.locator('input[type=text]').first().fill(grupo);
      await m.getByText('Múltiples', { exact: true }).click(); await expect(m.getByTestId('aviso-grupo-sin-opciones')).toHaveCount(0);
      await m.getByLabel('Es obligatorio seleccionar una opción').check();
      await expect(m.getByTestId('aviso-grupo-sin-opciones')).toContainText(AVISO);
      await m.locator('label').filter({ has: page.getByText(prod.name, { exact: true }) }).locator('input').check();
      await m.getByTestId('aviso-grupo-sin-opciones').scrollIntoViewIfNeeded(); await shot(page, F, '01_aviso_en_la_ventana');
      await m.getByRole('button', { name: 'Crear Grupo' }).click();
      await expect(toast).toBeVisible(); await shot(page, F, '02_aviso_al_guardar');
    });
    await test.step('lista Productos con problemas, tambien al entrar de nuevo', async () => {
      await goto(page, '/products'); await expect(lista).toContainText('Productos con problemas'); 
      const fila = lista.locator('li').filter({ hasText: grupo }); const ver = lista.getByRole('button', { name: /^Ver los/ }); if (!(await fila.count()) && await ver.isVisible()) await ver.click();
      await expect(fila).toContainText(prod.name); await shot(page, F, '03_lista_1366');
      for (const b of await lista.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.setViewportSize({ width: 360, height: 740 }); await lista.scrollIntoViewIfNeeded(); await shot(page, F, '04_lista_360');
      const caja = (await lista.boundingBox())!; expect(caja.x + caja.width, 'la lista cabe a 360 px').toBeLessThanOrEqual(360);
      await page.setViewportSize({ width: 1366, height: 768 });
    });
    await test.step('carta: el producto se agrega sin elegir, aunque llegara el grupo vacio', async () => {
      expect((await menu()).find((p: any) => p.id === prod.id).modifierGroups ?? [], 'el servidor no entrega el grupo vacio').toEqual([]);
      const cli = await page.context().newPage(); await cli.setViewportSize({ width: 360, height: 740 });
      await cli.route('**/api/public/menu**', async (route) => {
        await pausaApi(); const r = await route.fetch(); const j = await r.json();
        for (const c of j.data.categories) for (const p of c.products ?? []) if (p.id === prod.id) p.modifierGroups = [{ id: 'vacio', name: 'Vacio', required: true, minSelect: 1, maxSelect: 5, options: [] }];
        await route.fulfill({ response: r, json: j });
      });
      await goto(cli, `/carta/${SANDBOX_SLUG}`); await cli.getByPlaceholder('Buscar en el menú...').fill(prod.name);
      await cli.getByRole('button', { name: `Agregar ${prod.name}`, exact: false }).first().click();
      await expect(cli.getByRole('button', { name: 'Ver pedido' })).toBeVisible(); await expect(cli.getByText(/Elige una opción/)).toHaveCount(0); await shot(cli, F, '05_carta_360'); await cli.close();
    });
    await test.step('agregar una opcion desde la lista la limpia', async () => {
      await lista.getByRole('button', { name: `Agregar opciones a "${grupo}"` }).click();
      const m = page.locator('div.fixed').filter({ hasText: grupo }).last(); await m.locator('input[type=text]').first().fill('Napolitana');
      await m.locator('button[type=submit]').click();
      await expect(lista.locator('li').filter({ hasText: grupo })).toHaveCount(0); await expect(page.getByText('Opción creada exitosamente')).toBeVisible(); await shot(page, F, '06_sin_problemas');
      expect(((await menu()).find((p: any) => p.id === prod.id).modifierGroups ?? []).map((g: any) => g.name), 'con opcion vuelve a la carta').toEqual([grupo]);
    });
  } finally {
    const gs = (await api(page, 'GET', '/menu/modifier-groups', token)).data ?? [];
    for (const g of gs.filter((x: any) => x.name === grupo)) expect((await api(page, 'DELETE', `/menu/modifier-groups/${g.id}`, token)).status).toBeLessThan(300);
  }
});
