// F21 (LOTE 346-B): pestaña con un bundle viejo (anterior al 345, como el de La Cueva el 07-12). Solo LOCAL.
// run.mjs compila el bundle viejo con --ref (p. ej. 05bf651) y la precondicion del F15 (Full vencido ayer, flag encendido).
// E2E_DIST_NUEVO = build del lote 346-B (mismo vite.e2e.config). El "deploy local" copia ese build sobre e2e/.dist conservando
// los assets viejos (igual que frontend_instalar.sh). Se espera: la pestaña vieja se recarga UNA vez sola (service worker nuevo),
// carga la version nueva y el aviso de gracia abre el selector Basico/Full. Despues, el control de version propio del 346-B:
// con la app en uso no recarga a mitad de pantalla; recarga una vez en el siguiente cambio de pantalla y no insiste (sin bucle).
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, shot, goto, loginPanel, creds } from '../lib/base';
import { assertFlow, FRONTEND_DIR } from '../lib/guard';

test.use({ serviceWorkers: 'allow' });

test('F21 bundle viejo: el deploy recarga la pestaña una vez y muestra el selector; el control de version no hace bucle', async ({ page, context }) => {
  assertFlow('F21');
  test.setTimeout(180_000);
  const NUEVO = process.env.E2E_DIST_NUEVO ?? '';
  const DIST = resolve(FRONTEND_DIR, 'e2e', '.dist');
  expect(existsSync(resolve(NUEVO, 'index.html')), `E2E_DIST_NUEVO=${NUEVO}`).toBe(true);
  const vNueva = JSON.parse(readFileSync(resolve(NUEVO, 'version.json'), 'utf8')).version as string;
  expect(existsSync(resolve(DIST, 'version.json')), 'el bundle viejo no publica version.json').toBe(false);

  const consola: string[] = [];
  page.on('console', (m) => consola.push(m.text()));
  let cargas = 0;
  page.on('load', () => { cargas++; });
  let planOptions = 0;
  page.on('request', (r) => { if (r.url().includes('/billing/plan-options')) planOptions++; });

  const c = creds();
  await loginPanel(page, c.admin);
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 30000 });
  await goto(page, '/restaurant');
  await expect(page.getByTestId('grace-banner')).toBeVisible({ timeout: 20000 });
  expect(consola.includes(vNueva), 'la pestaña corre el bundle viejo').toBe(false);
  expect(planOptions, 'el bundle viejo no conoce el selector').toBe(0);
  await shot(page, 'F21', '01_bundle_viejo');

  // Deploy local: build nuevo encima, assets viejos conservados.
  cpSync(NUEVO, DIST, { recursive: true, force: true });
  const cargasAntes = cargas;
  // Otra pestaña abre la app (como quien entra al sistema): el navegador revisa el service worker y toma el nuevo.
  const p2 = await context.newPage();
  const recargada = page.waitForEvent('console', { predicate: (m) => m.text() === vNueva, timeout: 60000 });
  await goto(p2, '/login');
  await recargada;
  await page.waitForTimeout(8000);
  expect(cargas - cargasAntes, 'la pestaña vieja se recargo una sola vez').toBe(1);
  expect(new URL(page.url()).pathname, 'vuelve a la misma pantalla').toBe('/restaurant');
  await p2.close();

  await expect(page.getByTestId('grace-banner')).toBeVisible({ timeout: 20000 });
  await page.getByTestId('grace-pagar').click();
  await expect(page.getByTestId('plan-choice-modal')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('plan-card-BASICO')).toBeVisible();
  await expect(page.getByTestId('plan-card-TODO')).toBeVisible();
  expect(planOptions, 'el bundle nuevo pide plan-options').toBeGreaterThan(0);
  await shot(page, 'F21', '02_recargada_con_selector');
  await page.keyboard.press('Escape');

  // Control de version del 346-B: version servida distinta con la app en uso.
  const vJson = resolve(DIST, 'version.json');
  const real = readFileSync(vJson, 'utf8');
  writeFileSync(vJson, JSON.stringify({ version: 'f21f21f' }));
  try {
    const c0 = cargas;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(3000);
    expect(cargas - c0, 'con la app en uso no recarga a mitad de pantalla').toBe(0);
    await page.evaluate(() => history.pushState({}, '', '/tables'));
    await page.waitForEvent('load', { timeout: 20000 });
    await page.waitForTimeout(8000);
    expect(cargas - c0, 'una sola recarga en el cambio de pantalla, sin bucle aunque siga distinta').toBe(1);
    expect(new URL(page.url()).pathname, 'la recarga va a la pantalla pedida').toBe('/tables');
    expect(consola.some((l) => l.includes('servida f21f21f: recarga')), 'registro de la recarga').toBe(true);
    await shot(page, 'F21', '03_control_version_una_recarga');
  } finally {
    writeFileSync(vJson, real);
  }
});
