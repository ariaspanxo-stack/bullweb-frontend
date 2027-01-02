// E2E-1: script unico. npm run e2e:local (F1 F2 F5 F8 contra bullweb_test) y npm run e2e:sandbox (F1 F5 F8 contra el sandbox, con limpieza).
// local: montaje -> usuarios -> build -> preview -> playwright -> limpieza -> baja con huella. sandbox: playwright -> limpieza por SSH con conteos.
// Banderas: --ref lote-307 (solo local: backend y frontend de esa rama por git archive, sin cambiar el arbol), --sin-montaje (el montaje ya esta arriba y no se baja), --flujo F1 (solo ese flujo).
// LOTE 342: en local lo normal es git archive (sin --ref: frontend master y backend main) y un montaje limpio por flujo;
// --arbol compila el frontend desde el arbol de trabajo y --sin-montaje reutiliza un montaje: los dos muestran un aviso.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FE = resolve(here, '..');
const WS = resolve(FE, '..');
const RUN = resolve(here, '.run');
// LOTE-UX1-CARTA: montaje propio en otros puertos con E2E_OFFSET (pg 5433, backend 4299, preview 5175, google 4397, modelo 4398, MP 4399 + offset)
// y cluster propio con E2E_PG_DATA en el entorno (gana sobre .env.e2e). Sin offset: los puertos de siempre.
const OFF = Number(process.env.E2E_OFFSET || 0);
if (![0, 60].includes(OFF)) { console.error('E2E_OFFSET fuera de la lista blanca (0 o 60, igual que lib/guard.ts)'); process.exit(2); }
// Con desplazamiento, los procesos se lanzan con otra linea de comando: el detener() de las copias viejas de montaje.sh
// (montaje compartido) mata por patron todo dist/server.js, _*_simulado y vite.e2e.config, aunque escuche en otro puerto.
// INTEGRACION-1218: los puertos por variable de UX2-COBRO (E2E_PG_PORT, E2E_BACKEND_PORT, E2E_FRONT_PORT, E2E_GSIM_PORT, E2E_COP_PORT, E2E_MP_PORT)
// ganan sobre el desplazamiento; con ellos el montaje tambien es propio y DESP (preview - 5175) nombra los procesos lanzados.
const pv = (v, base) => Number(process.env[v] ?? base + OFF);
const P = { pg: pv('E2E_PG_PORT', 5433), be: pv('E2E_BACKEND_PORT', 4299), pv: pv('E2E_FRONT_PORT', 5175), g: pv('E2E_GSIM_PORT', 4397), m: pv('E2E_COP_PORT', 4398), mp: pv('E2E_MP_PORT', 4399) };
const DESP = P.pv - 5175;
const sim = (nombre, propio) => { if (!DESP) return resolve(WS, '_deploy', nombre); const d = resolve(RUN, propio.replace('.js', `_off${DESP}.cjs`)); writeFileSync(d, readFileSync(resolve(WS, '_deploy', nombre))); return d; };
mkdirSync(RUN, { recursive: true });
// HOTFIX-UX1-2: registro de PID por ventana (esta copia del frontend). montaje.sh anota dueno, postgres y T0; aqui se anotan los PID lanzados.
// --bajar y el cierre solo detienen lo anotado aqui; limpieza.sql borra escaneos y llamados desde el T0 de este montaje.
const REGISTRO = resolve(RUN, 'montaje_registro.txt');
process.env.E2E_REGISTRO = REGISTRO;
process.env.E2E_VENTANA = FE;
const registrar = (pid, tipo) => { if (pid) writeFileSync(REGISTRO, `pid=${pid} ${tipo}\n`, { flag: 'a' }); };
const t0Montaje = () => (existsSync(REGISTRO) ? readFileSync(REGISTRO, 'utf8').split(/\r?\n/).find((l) => l.startsWith('t0=')) : null)?.slice(3).trim() || 'infinity';

const [, , env, ...flags] = process.argv;
if (env !== 'local' && env !== 'sandbox') { console.error('uso: run.mjs <local|sandbox> [--ref rama] [--flujo F1] [--arbol] [--sin-montaje] [--mantener] [--bajar]'); process.exit(2); }
const sinMontaje = flags.includes('--sin-montaje');
const mantener = flags.includes('--mantener'); // LOTE 309: deja el montaje arriba para iterar
const bajar = flags.includes('--bajar'); // LOTE 309: solo limpia y baja un montaje dejado con --mantener
const flujo = flags.includes('--flujo') ? flags[flags.indexOf('--flujo') + 1] : null;
const refPedida = flags.includes('--ref') ? flags[flags.indexOf('--ref') + 1] : null;
// LOTE 342: lo normal en local es compilar desde git (frontend master y backend main, o la rama de --ref en los dos repos).
// Compilar el frontend desde el arbol de trabajo solo con --arbol: el 26-11 eso dejo a F1 colgado en el PIN del mesero.
const arbol = flags.includes('--arbol');
if (refPedida && env !== 'local') { console.error('--ref solo aplica a local'); process.exit(2); }
if (refPedida && arbol) { console.error('--ref y --arbol se excluyen'); process.exit(2); }
if (refPedida && !/^[\w./-]+$/.test(refPedida)) { console.error('ref invalida'); process.exit(2); }
const ref = env === 'local' && !arbol ? (refPedida ?? 'master') : null; // frontend a probar (git archive)
if (refPedida) process.env.E2E_BACKEND_REF = process.env.E2E_BACKEND_REF ?? refPedida; // sin --ref el montaje usa backend main
if (env === 'local' && arbol) console.log('AVISO --arbol: el frontend se compila desde el arbol de trabajo (archivos sin commit y .env locales incluidos). No sirve como prueba de un commit; lo normal es --ref.');
if (env === 'local' && sinMontaje) console.log('AVISO --sin-montaje: se reutiliza un montaje que ya corrio otros flujos. El estado que dejaron (stock, turnos, pedidos) se arrastra; el 26-11 F2 y F9 fallaron asi y pasaron con montaje limpio.');
// LOTE 342: lo normal en local es un montaje limpio por flujo. Con mas de un flujo (o sin --flujo) este mismo script se llama una vez por flujo.
const FLUJOS_LOCAL = ['F1', 'F2', 'F5', 'F8', 'F9', 'F10', 'F11', 'F12', 'F13', 'F15', 'F17', 'F18', 'F22', 'F23', 'F24', 'F25', 'F26', 'F27', 'F28', 'F29', 'F30', 'F31', 'F32', 'F33', 'F34', 'F35']; // HOTFIX-CARTA-VENTANA: F34 ventana del producto. // LOTE-SA-TRANSFERENCIA: F32 registrar transferencia en Superadmin. // LOTE-REGISTRO-FULL: F31 registro sin eleccion de plan. // LOTE-PLAN-UNICO: F15 gracia, F17 suscripcion y bloqueo y F18 /renovar con el plan unico; F16, F19, F20 y F21 (elegir plan) retirados. // LOTE-ALERTA-IMPRESORA: F29 impresora caida. // LOTE-ORIGEN: F28 origen del pedido, cobro y filtro. // INTEGRACION-1218: F25 carta (antes F23 de LOTE-UX1-CARTA). LOTE UX2-QR: F24. LOTE UX2-POS: F23. LOTE 345-B: F17 Suscripcion y F18 /renovar. LOTE 345: F15 y F16 elegir plan (precondicion SQL, solo local)
const listaFlujos = (flujo ?? (env === 'local' ? FLUJOS_LOCAL.join('|') : 'F1|F5|F8|F9')).split('|').filter(Boolean);
if (env === 'local' && !sinMontaje && !mantener && !bajar && listaFlujos.length > 1) {
  const resumenFlujos = [];
  const puertosLibres = () => {
    for (let i = 0; i < 30; i++) {
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-NetTCPConnection -State Listen -LocalPort ${P.be},${P.pv} -ErrorAction SilentlyContinue | Measure-Object).Count`], { encoding: 'utf8' });
      if (String(r.stdout).trim() === '0') return true;
      spawnSync('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep -Seconds 1']);
    }
    return false;
  };
  for (const f of listaFlujos) {
    const args = [fileURLToPath(import.meta.url), 'local', '--flujo', f, ...(refPedida ? ['--ref', refPedida] : []), ...(arbol ? ['--arbol'] : [])];
    const t = Date.now();
    let r = null; let nota = '';
    // Un reintento solo si el flujo cayo por el preview antes de correr pruebas (falla de montaje, no del flujo).
    for (let intento = 1; intento <= 2; intento++) {
      if (!puertosLibres()) console.log(`AVISO: ${P.be} o ${P.pv} siguen ocupados tras 30 s`);
      console.log(`\n######## FLUJO ${f}: montaje limpio${intento > 1 ? ' (REINTENTO por preview)' : ''}`);
      r = spawnSync(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env: process.env, maxBuffer: 1 << 26 });
      process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
      const salida = `${r.stdout ?? ''}${r.stderr ?? ''}`;
      if (r.status === 0 || !/preview \d+ no respondio/.test(salida) || /== RESULTADO/.test(salida)) break;
      nota = ' (1 reintento por preview)';
    }
    resumenFlujos.push(`${r.status === 0 ? 'OK   ' : 'FALLA'} ${f} rc=${r.status} ${Math.round((Date.now() - t) / 1000)} s${nota}`);
  }
  console.log(`\n== RESUMEN POR FLUJO (montaje limpio cada uno)\n${resumenFlujos.join('\n')}`);
  process.exit(resumenFlujos.every((l) => l.startsWith('OK')) ? 0 : 1);
}

const dotenv = () => Object.fromEntries(readFileSync(resolve(FE, '.env.e2e'), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const GIT_BASH = 'C:/Program Files/Git/bin/bash.exe';
const pgBin = () => dotenv().E2E_PG_BIN ?? 'C:/Users/Francisco/bullweb_pgtest/pgsql/bin';
const pgData = () => process.env.E2E_PG_DATA ?? dotenv().E2E_PG_DATA ?? 'C:/Users/Francisco/bullweb_pgtest/data';

function bash(args, opts = {}) {
  const r = spawnSync(GIT_BASH, args, { cwd: WS, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26, ...opts });
  return { rc: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
function psqlFile(file, vars = []) {
  // LOTE 345: vars = ['flag=true'] se pasan como -v (variables de psql del archivo)
  const r = spawnSync(`${pgBin()}/psql.exe`, ['-h', '127.0.0.1', '-p', String(P.pg), '-U', 'postgres', '-d', 'bullweb_test', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', ...vars.flatMap((v) => ['-v', v]), '-f', file], { encoding: 'utf8' });
  return { rc: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
function npx(args, extraEnv = {}) {
  return spawnSync('npx', args, { cwd: FE, stdio: 'inherit', shell: true, env: { ...process.env, ...extraEnv } }).status;
}
const duenoMontaje = () => { const f = resolve(pgData(), '..', 'run', '.e2e_dueno'); return existsSync(f) ? readFileSync(f, 'utf8').trim() : null; };
function pidEscucha(puerto) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-NetTCPConnection -State Listen -LocalPort ${puerto} -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1`], { encoding: 'utf8' });
  return (r.stdout ?? '').trim() || null;
}
const limpiar = () => psqlFile(resolve(here, 'sql/limpieza.sql'), [`t0=${t0Montaje()}`]);
const montaje = (mode) => bash([resolve(here, 'local/montaje.sh'), pgBin(), pgData(), WS, mode]);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function prepararLocal() {
  const m = montaje('up');
  console.log(m.out.trim());
  if (m.rc !== 0) throw new Error('montaje local fallo');
  const st = psqlFile(resolve(here, 'sql/stock_local_guardar.sql'));
  if (st.rc !== 0) throw new Error(`respaldo de stock fallo: ${st.out}`);
  const sql = resolve(RUN, 'usuarios_local.sql');
  spawnSync('node', [resolve(here, 'local/usuarios.mjs'), 'local', sql], { stdio: 'inherit' });
  const u = psqlFile(sql);
  rmSync(sql, { force: true });
  console.log(u.out.trim());
  if (u.rc !== 0) throw new Error('alta de usuarios locales fallo');
  const a = psqlFile(resolve(here, 'sql/ajenos.sql'));
  if (a.rc !== 0) throw new Error('lectura de ids ajenos fallo');
  const w = spawnSync('node', [resolve(here, 'local/ajenos.mjs'), 'local'], { input: a.out, encoding: 'utf8' });
  console.log(w.stdout.trim());
  if (w.status !== 0) throw new Error('escritura de ids ajenos fallo');
}

let backendVivo = false;
async function subirBackend() {
  const work = resolve(pgData(), '..', 'run', '_e2e_backend');
  const log = openSync(resolve(pgData(), '..', 'run', 'backend_e2e.log'), 'a');
  const vars = Object.fromEntries(readFileSync(resolve(work, '.env.test'), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  // LOTE 314: rama con envio por tramos -> Google simulado local (nada sale a internet); el montaje lo detiene al bajar
  if (vars.GOOGLE_MAPS_API_BASE && existsSync(resolve(WS, '_deploy', '_314_google_simulado.js'))) {
    const g = spawn(process.execPath, [sim('_314_google_simulado.js', 'sim_google.js')], { env: { ...process.env, GSIM_PORT: String(P.g) }, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    g.unref(); registrar(g.pid, `google ${P.g}`);
    console.log(`google simulado ${P.g} arriba`);
  }
  // LOTE 321: rama con chat del dueno -> modelo simulado local 4398 (nada sale a internet); el montaje lo detiene al bajar
  if (vars.GEMINI_API_BASE === `http://127.0.0.1:${P.m}` && existsSync(resolve(WS, '_deploy', '_copiloto_simulado.js'))) {
    const s = spawn(process.execPath, [sim('_copiloto_simulado.js', 'sim_modelo.js')], { env: { ...process.env, COP_SIM_PORT: String(P.m) }, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    s.unref(); registrar(s.pid, `modelo ${P.m}`);
    console.log(`modelo simulado ${P.m} arriba`);
  }
  // LOTE 329 (traido de e2e-mp-a): MP simulado 4399 para el F5-MP solo con E2E_MP=1 (nada sale a internet); el montaje lo detiene al bajar
  if (process.env.E2E_MP === '1' && vars.MP_API_URL === `http://127.0.0.1:${P.mp}` && existsSync(resolve(WS, '_deploy', '_mpa_mp_simulado.js'))) {
    const m = spawn(process.execPath, [sim('_mpa_mp_simulado.js', 'sim_mp.js')], { env: { ...process.env, ...vars, MP_SIM_PORT: String(P.mp) }, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    m.unref(); registrar(m.pid, `mp ${P.mp}`);
    console.log(`MP simulado ${P.mp} arriba`);
  }
  // con desplazamiento, lanzador de una linea con nombre propio (una copia de server.js no sirve: hay require circulares a ./server)
  if (DESP) writeFileSync(resolve(work, 'dist', `server_off${DESP}.js`), "require('./server.js');\n");
  const child = spawn(process.execPath, [DESP ? `dist\\server_off${DESP}.js` : 'dist/server.js'], { cwd: work, env: { ...process.env, ...vars }, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
  backendVivo = true;
  registrar(child.pid, `backend ${P.be}`);
  child.on('exit', (code, signal) => { backendVivo = false; console.log(`BACKEND LOCAL TERMINO code=${code} signal=${signal}`); });
  child.unref();
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://127.0.0.1:${P.be}/health`)).ok) { console.log(`backend ${P.be} responde`); return; } } catch { /* aun no */ }
    await espera(2000);
  }
  throw new Error(`backend ${P.be} no respondio`);
}

async function subirPreview() {
  const viteEnv = { VITE_API_URL: '/api', VITE_WS_URL: `http://127.0.0.1:${P.pv}`, VITE_ENV: 'e2e' };
  let rc;
  if (ref) {
    // El arbol queda en la rama de la suite: el frontend a probar sale de git archive a e2e/.ref y compila con su propia configuracion.
    const dir = resolve(here, '.ref');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const a = bash(['-c', `git -C frontend archive '${ref}' | tar -x -C frontend/e2e/.ref`]);
    if (a.rc !== 0) throw new Error(`git archive frontend ${ref} fallo: ${a.out}`);
    console.log(`frontend archivado: ${ref} ${bash(['-c', `git -C frontend rev-parse --short '${ref}'`]).out.trim()}`);
    rc = spawnSync('npx', ['vite', 'build', '--outDir', '../.dist', '--emptyOutDir', '--mode', 'e2e', '--logLevel', 'error'], { cwd: dir, stdio: 'inherit', shell: true, env: { ...process.env, ...viteEnv } }).status;
    rmSync(dir, { recursive: true, force: true });
  } else {
    rc = npx(['vite', 'build', '--config', 'e2e/vite.e2e.config.ts', '--mode', 'e2e', '--logLevel', 'error'], viteEnv);
  }
  if (rc !== 0) throw new Error('build local fallo');
  const pvLog = openSync(resolve(RUN, 'preview.log'), 'w');
  const child = spawn('npx', ['vite', 'preview', '--config', DESP ? 'e2e/vite.e2e-propio.config.ts' : 'e2e/vite.e2e.config.ts', '--mode', 'e2e'], { cwd: FE, shell: true, detached: true, stdio: ['ignore', pvLog, pvLog] });
  child.unref();
  registrar(child.pid, `preview ${P.pv}`);
  // LOTE 342: con un montaje por flujo el preview a veces tarda mas de 30 s en responder; se espera hasta 90 s y se muestra su log si no llega.
  for (let i = 0; i < 90; i++) {
    try { if ((await fetch(`http://127.0.0.1:${P.pv}/login`)).ok) { registrar(pidEscucha(P.pv), `preview-escucha ${P.pv}`); if (i > 30) console.log(`preview ${P.pv} respondio a los ${i} s`); return; } } catch { /* aun no */ }
    await espera(1000);
  }
  console.log(`preview.log (final): ${readFileSync(resolve(RUN, 'preview.log'), 'utf8').slice(-600)}`);
  throw new Error(`preview ${P.pv} no respondio`);
}

function correrPlaywright() {
  // LOTE 321: cada flujo con limite de palabra (F1 no debe tomar F10)
  const grep = listaFlujos.map((x) => `${x}(?![0-9])`).join('|');
  return npx(['playwright', 'test', '--config', 'e2e/playwright.config.ts', '--grep', `"${grep}"`], { E2E_ENV: env, E2E_FECHA: process.env.E2E_FECHA ?? fechaLocal() });
}
function fechaLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function resumen() {
  const f = resolve(RUN, 'resultado.json');
  if (!existsSync(f)) return [];
  const j = JSON.parse(readFileSync(f, 'utf8'));
  const out = [];
  const walk = (s) => {
    for (const c of s.suites ?? []) walk(c);
    for (const sp of s.specs ?? []) for (const t of sp.tests ?? []) for (const r of t.results ?? []) out.push({ titulo: sp.title, estado: r.status, seg: Math.round(r.duration / 1000), obs: (r.annotations ?? t.annotations ?? []).map((a) => a.description) });
  };
  walk(j);
  return out;
}

const conteo = () => {
  const r = env === 'local' ? psqlFile(resolve(here, 'sql/conteo.sql')) : bash(['_deploy/_aud/run.sh', '_deploy/_aud/_e2e_sandbox_conteo.sh']);
  return r.out.split(/\r?\n/).filter((l) => l.startsWith('CONTEO ')).map((l) => l.trim());
};

// HOTFIX-UX1-2: un montaje de otra ventana no se limpia ni se baja desde aqui.
if (env === 'local' && (bajar || sinMontaje) && duenoMontaje() !== FE) {
  console.log(`montaje de otra ventana o sin dueno anotado (dueno=${duenoMontaje() ?? 'ninguno'}): ABORTADO SIN TOCAR NADA`);
  process.exit(1);
}
if (bajar) {
  const l = limpiar(); console.log(`limpieza local rc=${l.rc}: ${l.out.trim()}`);
  const st = psqlFile(resolve(here, 'sql/stock_local_restaurar.sql')); console.log(`stock local repuesto rc=${st.rc} ${st.out.trim()}`);
  const u = psqlFile(resolve(here, 'sql/usuarios_borrar.sql')); console.log(`usuarios locales fuera rc=${u.rc}: ${u.out.trim()}`);
  const md = montaje('down'); console.log(md.out.trim());
  if (/identicas=NO/.test(md.out)) console.log('MESAS DEL SANDBOX CAMBIARON DE ESTADO: revisar antes del proximo montaje'); // INTEGRACION-1218
  process.exit(/identicas=NO/.test(md.out) ? 1 : 0);
}
let rc = 1;
let antes = [];
// LOTE 342: F12 necesita el sandbox local en plan FULL 19.900 con Fidelizacion apagada; se prepara aqui y se revierte en el finally.
const conF12 = env === 'local' && listaFlujos.includes('F12');
let f12Preparado = false;
// LOTE-PLAN-UNICO: F15, F17 y F18 necesitan el sandbox local en Full 29.000 vencido ayer (gracia), con el flag elegir_plan encendido a proposito.
const f15Flag = env === 'local' && ['F15', 'F17', 'F18'].some((f) => listaFlujos.includes(f)) ? 'true' : null;
let f15Preparado = false;
try {
  if (env === 'local') {
    if (!sinMontaje) { prepararLocal(); await subirBackend(); }
    if (!sinMontaje || !existsSync(resolve(here, '.dist/index.html'))) await subirPreview();
  }
  if (conF12) {
    const p = psqlFile(resolve(here, 'sql/f12_preparar.sql'));
    console.log(`F12 precondicion rc=${p.rc}: ${p.out.trim()}`);
    if (p.rc !== 0) throw new Error('precondicion de F12 fallo');
    f12Preparado = true;
  }
  if (f15Flag) {
    if (conF12) throw new Error('F12 y F15/F16 no corren en el mismo montaje');
    const p = psqlFile(resolve(here, 'sql/f15_preparar.sql'), [`flag=${f15Flag}`]);
    console.log(`F15/F16 precondicion rc=${p.rc}: ${p.out.trim()}`);
    if (p.rc !== 0) throw new Error('precondicion de F15/F16 fallo');
    f15Preparado = true;
  }
  antes = conteo();
  if (antes.length !== 13) throw new Error(`conteo inicial incompleto (${antes.length} de 13)`); // LOTE 310: + compras
  console.log(`conteo antes:\n${antes.join('\n')}`);
  const t0 = Date.now();
  rc = correrPlaywright();
  if (env === 'local') {
    const sonda = async (u) => { try { return (await fetch(u)).status; } catch (e) { return `ERROR ${e.cause?.code ?? e.message}`; } };
    console.log(`tras la suite: backend=${await sonda(`http://127.0.0.1:${P.be}/health`)} preview=${await sonda(`http://127.0.0.1:${P.pv}/login`)} proxy=${await sonda(`http://127.0.0.1:${P.pv}/api/public/hours?slug=tu-mejor-sabor-216e63`)}`);
  }
  const filas = resumen();
  console.log(`\n== RESULTADO ${env} (${Math.round((Date.now() - t0) / 1000)} s)`);
  for (const r of filas) {
    console.log(`${r.estado.toUpperCase().padEnd(8)} ${String(r.seg).padStart(4)} s  ${r.titulo}`);
    for (const o of r.obs) console.log(`         obs: ${o}`);
  }
  writeFileSync(resolve(RUN, `resultado_${env}.txt`), filas.map((r) => `${r.estado}\t${r.seg}\t${r.titulo}\t${r.obs.join(' ; ')}`).join('\n'));
} finally {
  const verificar = () => {
    const despues = conteo();
    const distintos = antes.filter((l, i) => l !== despues[i]);
    console.log(`conteo despues:\n${despues.join('\n')}\nconteos_identicos=${antes.length > 0 && distintos.length === 0 ? 'si' : 'NO'}`);
    if (distintos.length > 0 || antes.length === 0) { console.log(`DISTINTOS: ${distintos.join(' ; ')}`); rc = rc || 1; }
  };
  if (f12Preparado) {
    const r = psqlFile(resolve(here, 'sql/f12_revertir.sql'));
    console.log(`F12 precondicion revertida rc=${r.rc}: ${r.out.trim()}`);
    if (r.rc !== 0 || !/plan_precio=FULL\|29000 filas_modulo=0/.test(r.out)) { console.log('F12 REVERSION NO VERIFICADA'); rc = rc || 1; }
  }
  if (f15Preparado) {
    const r = psqlFile(resolve(here, 'sql/f15_revertir.sql'));
    console.log(`F15/F16 precondicion revertida rc=${r.rc}: ${r.out.trim()}`);
    if (r.rc !== 0 || !r.out.includes('revertido plan_precio=FULL|29000 flag=ninguno respaldo=borrado')) { console.log('F15/F16 REVERSION NO VERIFICADA'); rc = rc || 1; }
  }
  if (env === 'local' && duenoMontaje() !== FE) {
    // HOTFIX-UX1-2: el montaje no llego a ser de esta ventana (p. ej. up aborto por puertos o postgres ajenos): no se limpia, no se cuenta y no se baja nada.
    console.log(`cierre sin tocar la BD ni procesos: el montaje no es de esta ventana (dueno=${duenoMontaje() ?? 'ninguno'})`);
    rc = rc || 1;
  } else if (env === 'local') {
    const l = limpiar();
    console.log(`limpieza local rc=${l.rc}: ${l.out.trim()}`);
    if (!sinMontaje && !mantener) {
      const st = psqlFile(resolve(here, 'sql/stock_local_restaurar.sql'));
      console.log(`stock local repuesto rc=${st.rc} ${st.out.trim()}`);
    }
    verificar();
    if (!sinMontaje && !mantener) {
      const u = psqlFile(resolve(here, 'sql/usuarios_borrar.sql'));
      console.log(`usuarios locales fuera rc=${u.rc}: ${u.out.trim()}`);
      const md = montaje('down'); console.log(md.out.trim());
      if (/identicas=NO/.test(md.out)) { console.log('MESAS DEL SANDBOX CAMBIARON DE ESTADO: revisar antes del proximo montaje'); rc = rc || 1; } // INTEGRACION-1218
    }
  } else {
    const s = bash(['_deploy/_aud/run.sh', '_deploy/_aud/_e2e_sandbox_limpieza.sh']);
    console.log(s.out.trim());
    writeFileSync(resolve(RUN, 'limpieza_sandbox.txt'), s.out);
    if (s.rc !== 0 || !/restos pedidos=0 qr=0 clientes=0/.test(s.out)) { console.log('LIMPIEZA SANDBOX NO VERIFICADA'); rc = rc || 1; }
    verificar();
  }
}
process.exit(rc ?? 1);
