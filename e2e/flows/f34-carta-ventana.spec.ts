// F34 (HOTFIX-CARTA-VENTANA): la ventana del producto de la carta se abre siempre dentro de la pantalla, en 390 y 1536 px, al inicio, a la mitad
// y al final; el fondo no se mueve; cierra con la X, tocando afuera y con Escape. Nada se envia: el menu es el real del montaje, con fotos puestas
// y un producto de muchas opciones para probar tambien la ventana mas alta que la pantalla.
import { test, expect, shot, guardContext } from '../lib/base';
import { assertFlow, SANDBOX_SLUG } from '../lib/guard';
import type { Page } from '@playwright/test';

const F = 'F34';
test.beforeAll(() => assertFlow(F));
const LARGO = 'F34 Armalo a tu gusto';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#c2410c"/></svg>';
const scrollY = (p: Page) => p.evaluate(() => Math.round(window.scrollY));

async function preparar(p: Page) {
  await p.route('**/f34-foto.svg', (r) => r.fulfill({ contentType: 'image/svg+xml', body: SVG }));
  await p.route('**/api/public/menu?**', async (r) => {
    const res = await r.fetch(); const j = await res.json();
    const cats = j.data.categories.filter((c: any) => c.products.some((x: any) => x.available !== false));
    for (const c of cats) for (const x of c.products) { x.image = '/f34-foto.svg'; x.imageVariants = null; }
    const base = cats[0].products.find((x: any) => x.available !== false);
    const grupo = (n: number) => ({ id: `f34-g${n}`, name: `Grupo ${n}`, required: true, minSelect: 1, maxSelect: 1, options: Array.from({ length: 12 }, (_, i) => ({ id: `f34-g${n}-${i}`, name: `Opcion ${n}.${i + 1}`, priceAdjustment: 0 })) });
    cats.at(-1).products.push({ ...base, id: 'f34-largo', name: LARGO, description: 'Muchas opciones', modifierGroups: [grupo(1), grupo(2)] });
    await r.fulfill({ response: res, json: j });
  });
  await p.goto(`/carta/${SANDBOX_SLUG}`);
  await p.getByPlaceholder('Buscar en el menú...').waitFor({ timeout: 70_000 });
  await p.waitForTimeout(1800); // termina la animacion y el barrido de 1500 ms
}

/** Centro de una foto de producto que ya esta en pantalla y libre, sin que Playwright mueva la pagina. */
const fotoALaVista = (p: Page) => p.evaluate(() => {
  for (const i of document.querySelectorAll<HTMLImageElement>('#root img[src*="f34-foto"]')) {
    const r = i.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    if (r.width > 60 && y > 0 && y < innerHeight && x > 0 && x < innerWidth && document.elementFromPoint(x, y) === i && i.closest('.cursor-pointer')) return { x, y };
  }
  return null;
});

const medir = (p: Page) => p.evaluate(() => {
  const v = document.querySelector('[data-testid="carta-ventana"]') as HTMLElement; const r = v.getBoundingClientRect();
  const libre = (e: Element) => { const q = e.getBoundingClientRect(); const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return q.top >= 0 && q.bottom <= innerHeight && !!t && e.contains(t); };
  const equis = v.querySelector('[aria-label="Cerrar"]')!; const agregar = [...v.querySelectorAll('button')].find((b) => /^Agregar/.test(b.textContent ?? ''));
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth, vh: innerHeight, equis: libre(equis), agregar: agregar ? libre(agregar) : null, enBody: v.parentElement!.parentElement === document.body, transformRaiz: getComputedStyle(document.querySelector('.bw-reveal, [data-testid^="carta-diseno-"]')!).transform };
});

async function revisar(p: Page, caso: string) {
  await expect(p.getByTestId('carta-ventana')).toBeVisible();
  const m = await medir(p); const d = `${caso}: ${JSON.stringify(m)}`; console.log(d);
  expect(m.top >= 0 && m.bottom <= m.vh && m.left >= 0 && m.right <= m.vw, `ventana entera en pantalla ${d}`).toBe(true);
  expect(m.equis, `X a la vista ${d}`).toBe(true);
  expect(m.agregar, `Agregar a la vista ${d}`).not.toBe(false);
  expect(m.enBody, `por portal ${d}`).toBe(true);
  expect(m.transformRaiz, `raiz sin transform ${d}`).toBe('none');
}

for (const [w, h] of [[390, 844], [1536, 730]] as const) {
  test(`F34 ventana del producto siempre en pantalla a ${w} px`, async ({ browser, violations }) => {
    test.setTimeout(180_000);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500, locale: 'es-CL', timezoneId: 'America/Santiago', serviceWorkers: 'block', reducedMotion: 'no-preference' });
    await guardContext(ctx, violations);
    const p = await ctx.newPage(); const errores: string[] = []; p.on('pageerror', (e) => errores.push(e.message));
    await preparar(p);
    const cierres = ['X', 'afuera', 'Escape'] as const;
    for (const [i, [lugar, parte]] of ([['inicio', 0], ['mitad', 0.5], ['final', 1]] as const).entries()) {
      // posicion pedida y, si ahi no hay una foto a la vista (portada, pie), la mas cercana hacia el centro
      const total = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(total, 'la carta es mas larga que la pantalla').toBeGreaterThan(h);
      let y = Math.round(total * parte); let foto = null;
      for (let k = 0; k < 40 && !foto; k++) { await p.evaluate((t) => window.scrollTo({ top: t, behavior: 'instant' as ScrollBehavior }), y); await p.waitForTimeout(120); foto = await fotoALaVista(p); if (!foto) y += parte === 1 ? -80 : 80; }
      expect(foto, `hay una foto a la vista al ${lugar}`).toBeTruthy();
      for (const cierre of [cierres[i], ...cierres.filter((c) => c !== cierres[i])]) {
        const antes = await scrollY(p); const ancho = await p.evaluate(() => document.querySelector('.bw-reveal, [data-testid^="carta-diseno-"]')!.getBoundingClientRect().width);
        if (w < 500) await p.touchscreen.tap(foto!.x, foto!.y); else await p.mouse.click(foto!.x, foto!.y);
        await revisar(p, `${w} ${lugar} ${cierre}`);
        if (cierre === cierres[i]) await shot(p, F, `${w}_${lugar}`);
        // el fondo no se mueve ni salta
        await p.mouse.move(w / 2, 10); await p.mouse.wheel(0, 700); await p.mouse.move(w / 2, h / 2); await p.mouse.wheel(0, 900); await p.keyboard.press('PageDown'); await p.waitForTimeout(250);
        expect(await scrollY(p), `${w} ${lugar}: fondo quieto`).toBe(antes);
        expect(await p.evaluate(() => document.querySelector('.bw-reveal, [data-testid^="carta-diseno-"]')!.getBoundingClientRect().width), 'la carta no salta de ancho').toBe(ancho);
        if (cierre === 'X') await p.getByTestId('carta-ventana').getByRole('button', { name: 'Cerrar' }).click();
        else if (cierre === 'afuera') await p.mouse.click(w / 2, 12);
        else await p.keyboard.press('Escape');
        await expect(p.getByTestId('carta-ventana'), `${w} ${lugar}: cierra con ${cierre}`).toHaveCount(0);
        expect(await scrollY(p), `${w} ${lugar}: la carta queda donde estaba`).toBe(antes);
      }
      await p.mouse.move(w / 2, h / 2); await p.mouse.wheel(0, parte === 1 ? -300 : 300); await p.waitForTimeout(250);
      expect(await scrollY(p), 'al cerrar, la carta vuelve a moverse').not.toBe(Math.round(y));
    }
    // mas opciones que pantalla: se recorre por dentro, la X y Agregar siguen a la vista y el aviso lleva al grupo que falta
    await p.getByRole('button', { name: `Agregar ${LARGO}`, exact: false }).first().click();
    await revisar(p, `${w} largo arriba`);
    const v = p.getByTestId('carta-ventana'); const agregar = v.getByRole('button', { name: /^Agregar \$/ });
    await agregar.click(); await expect(p.getByTestId('modal-aviso-obligatorio')).toBeVisible();
    await v.getByRole('button', { name: 'Opcion 1.12', exact: false }).click(); await v.getByRole('button', { name: 'Opcion 2.12', exact: false }).click();
    await revisar(p, `${w} largo abajo`); await shot(p, F, `${w}_largo`);
    await agregar.click(); await expect(v).toHaveCount(0);
    await expect(p.getByRole('button', { name: /(Ver (mi )?|Continuar )pedido/ }).first(), 'quedo en el pedido').toBeEnabled();
    expect(errores).toEqual([]);
    await ctx.close();
  });
}
