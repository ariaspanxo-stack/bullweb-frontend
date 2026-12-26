#!/bin/bash
# E2E-1 - montaje TEMPORAL de la suite local: bullweb_test 5433, backend 4299 con el codigo DESPLEGADO (git archive de main, el repo backend no se toca), preview 5175 lo levanta run.mjs.
# up: postgres -> guarda sin 288b -> huella -> migraciones 288b, 304, 306 -> archivo de main en carpeta temporal -> build -> .env.test (el backend lo arranca run.mjs).
# down: backend detenido -> rollback 306, 304, 288b -> huella identica -> carpeta temporal fuera -> postgres detenido.
# Uso: bash montaje.sh <pgsql_bin_dir> <pg_data_dir> <workspace_dir> <up|down>
set -uo pipefail
PGB="$1"; PGD="$2"; WS="$3"; MODE="$4"
D="$WS/_deploy"; BE="$WS/bullweb-backend"
RUN="$PGD/../run"; WORK="$RUN/_e2e_backend"; H0F="$RUN/.e2e_huella"; LOG="$RUN/backend_e2e.log"
# LOTE-UX1-CARTA: puertos por E2E_OFFSET (0 = 5433/4299/5175/4397/4398/4399)
# INTEGRACION-1218: los puertos por variable de UX2-COBRO (E2E_PG_PORT, E2E_BACKEND_PORT, E2E_FRONT_PORT, E2E_GSIM_PORT, E2E_COP_PORT, E2E_MP_PORT) ganan sobre el desplazamiento
OFF="${E2E_OFFSET:-0}"; PPG="${E2E_PG_PORT:-$((5433 + OFF))}"; PBE="${E2E_BACKEND_PORT:-$((4299 + OFF))}"; PPV="${E2E_FRONT_PORT:-$((5175 + OFF))}"; PG_="${E2E_GSIM_PORT:-$((4397 + OFF))}"; PM_="${E2E_COP_PORT:-$((4398 + OFF))}"; PMP="${E2E_MP_PORT:-$((4399 + OFF))}"
q() { "$PGB/psql.exe" -h 127.0.0.1 -p $PPG -U postgres -d bullweb_test -X -A -t -q -v ON_ERROR_STOP=1 "$@"; }
HQ=$(sed -n '/^HQ="/,/subscriptions s))"$/p' "$D/_288b_bateria_local.sh" | sed -e '1s/^HQ="//' -e '$s/"$//' -e 's/[\]"/"/g')
# INTEGRACION-1218: chequeo APARTE de la huella (8bfa87ed no cambia): estado ocupada/libre de cada mesa del sandbox al subir y al bajar.
# La base trae 17 mesas ocupadas viejas; falla si alguna mesa cambia de estado (p. ej. una queda ocupada sin pedido tras un spec cortado).
MQ="SELECT id || ':' || status FROM tables WHERE \"tenantId\"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' ORDER BY id"
M0F="$RUN/.e2e_mesas"
# netstat desde Git Bash no siempre lista 4299: se pregunta por PowerShell. Los procesos se detienen por linea de comando (ver memoria del montaje).
listeners() { powershell.exe -NoProfile -Command "(Get-NetTCPConnection -State Listen -LocalPort $1 -ErrorAction SilentlyContinue).OwningProcess" | tr -d '\r' | sort -u | grep -v '^0$'; }
# HOTFIX-UX1-2: registro de PID por ventana. run.mjs pasa E2E_VENTANA (su carpeta frontend) y E2E_REGISTRO (archivo en su e2e/.run).
# up anota el dueno en $RUN/.e2e_dueno, el PID de postgres y el T0; run.mjs anota los PID que lanza. down solo actua si el dueno es esta ventana,
# detiene solo los PID anotados (con su arbol, y solo si la linea de comando sigue siendo la del montaje) y solo detiene el postgres que esta ventana arranco.
VENTANA="${E2E_VENTANA:-}"; REG="${E2E_REGISTRO:-}"; DUENO="$RUN/.e2e_dueno"
# LOTE-UX1-CARTA: con E2E_OFFSET los procesos se lanzan como dist\server.js, .run/sim_*.js y vite.e2e-propio.config (ver run.mjs)
PATRON='dist[/\\]server(_off[0-9]+)?\.js|_mpa_mp_simulado|_314_google_simulado|_copiloto_simulado|sim_(google|modelo|mp)(_off[0-9]+)?\.c?js|vite.*preview.*vite\.e2e(-propio)?\.config'
pids_propios() { grep -E '^pid=[0-9]+' "$REG" 2>/dev/null | sed -E 's/^pid=([0-9]+).*/\1/' | sort -u | tr '\n' ',' | sed 's/,$//'; }
detener() {
  local P; P=$(pids_propios)
  powershell.exe -NoProfile -Command "\$n = 0; foreach (\$p in @($P)) { \$x = Get-CimInstance Win32_Process -Filter ('ProcessId=' + \$p) -ErrorAction SilentlyContinue; if (\$x -and \$x.Name -in 'node.exe','cmd.exe' -and \$x.CommandLine -match '$PATRON') { taskkill /PID \$p /T /F 2>&1 | Out-Null; \$n++ } }; 'pids_propios_detenidos=' + \$n + ' de ' + @($P).Count; 'procesos_ajenos_intactos=' + @(Get-CimInstance Win32_Process | Where-Object { \$_.Name -in 'node.exe','cmd.exe' -and \$_.CommandLine -match '$PATRON' }).Count" | tr -d '\r'
}
if [ "$MODE" = "up" ]; then
  if [ -z "$VENTANA" ] || [ -z "$REG" ]; then echo "== falta E2E_VENTANA o E2E_REGISTRO (montaje.sh se llama desde run.mjs): ABORTADO"; exit 1; fi
  if [ -n "$(listeners $PBE)" ] || [ -n "$(listeners $PPV)" ]; then echo "== puertos $PBE/$PPV ocupados: ABORTADO"; exit 1; fi
  if [ -n "$(listeners $PPG)" ]; then echo "== postgres $PPG ya esta arriba (otra ventana o montaje previo): ABORTADO SIN TOCARLO"; exit 1; fi
  if [ -f "$DUENO" ]; then echo "== montaje anotado a otra ventana ($(cat "$DUENO")): ABORTADO"; exit 1; fi
  : > "$REG"; echo "ventana=$VENTANA" >> "$REG"; echo "$VENTANA" > "$DUENO"
  "$PGB/pg_ctl.exe" -D "$PGD" -l "$PGD/../pg.log" -o "-p $PPG" start -w > /dev/null 2>&1 < /dev/null; echo "== postgres rc=$?"
  echo "pg_pid=$(head -1 "$PGD/postmaster.pid" | tr -d '\r')" >> "$REG"
  if [ "$(q -c "SELECT current_database()")" != "bullweb_test" ]; then echo "== BD inesperada: ABORTADO"; exit 1; fi
  echo "t0=$(q -c "SELECT now()")" >> "$REG"
  if [ "$(q -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'products' AND column_name = 'trackStock'")" != "0" ]; then echo "== bullweb_test YA TIENE la migracion 288b: ABORTADO SIN TOCAR NADA"; exit 1; fi
  q -c "$HQ" > "$H0F"; echo "HUELLA ANTES E2E: $(cat "$H0F")"
  q -c "$MQ" > "$M0F"; echo "MESAS ANTES: total=$(wc -l < "$M0F") ocupadas=$(grep -c -v ':AVAILABLE$' "$M0F")"
  q -c "ALTER DATABASE bullweb_test SET timezone TO 'UTC'"
  q -f "$D/_288b_migracion.sql" 2>&1 | grep -v NOTICE; echo "rc_migracion=${PIPESTATUS[0]}"
  q -f "$D/_304_migracion.sql"; echo "rc_migracion_304=$?"
  q -f "$D/_306_migracion.sql" > /dev/null; echo "rc_migracion_306=$?"
  rm -rf "$WORK"; mkdir -p "$WORK"
  REF="${E2E_BACKEND_REF:-main}"; git -C "$BE" archive "$REF" | tar -x -C "$WORK"; echo "backend archivado: $REF $(git -C "$BE" rev-parse --short "$REF")"
  WIN_WORK=$(cygpath -w "$WORK/node_modules"); WIN_NM=$(cygpath -w "$BE/node_modules")
  MSYS_NO_PATHCONV=1 cmd /c mklink /J "$WIN_WORK" "$WIN_NM" > /dev/null
  cd "$WORK"
  npm run build > "$RUN/backend_e2e_build.log" 2>&1; echo "build_rc=$?"
  S1=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"); S2=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
  printf 'NODE_ENV=development\nPORT=%s\nDATABASE_URL=postgresql://postgres@127.0.0.1:%s/bullweb_test\nJWT_SECRET=%s\nJWT_EXPIRES_IN=1h\nSTOCK_ALERT_DRY_RUN=true\nATTENDANCE_SECRET=%s\nCORS_ORIGINS=http://127.0.0.1:%s,http://localhost:%s\nFLOW_API_URL=http://127.0.0.1:9\n' "$PBE" "$PPG" "$S1" "$S2" "$PPV" "$PPV" > .env.test
  # LOTE-VUELVE: el backend local nunca manda correo de verdad (Prisma carga el .env del repo principal): sin Resend y SMTP a este equipo (lo escucha F27)
  printf 'RESEND_API_KEY=\nSMTP_HOST=127.0.0.1\nSMTP_PORT=%s\nSMTP_SECURE=false\nSMTP_USER=prueba\nSMTP_PASS=prueba\nEMAIL_FROM=BullWeb <pruebas@local.test>\n' "$((PBE + 1000))" >> .env.test
  # LOTE MP-A: solo si la rama trae el modulo: migracion y variables del MP simulado (redirect por el proxy de la lista blanca)
  if [ -d src/modules/mercadopago ]; then
    q -f "$D/_mpa_migracion.sql" > /dev/null; echo "rc_migracion_mpa=$?"
    q -c "SELECT COALESCE(\"cartaBusinessHours\"::text, 'NULL') FROM tenants WHERE id = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568'" > "$RUN/.e2e_horas"
    q -c "UPDATE tenants SET \"cartaBusinessHours\" = (SELECT jsonb_object_agg(d, '{\"open\": \"00:00\", \"close\": \"23:59\", \"enabled\": true}'::jsonb) FROM unnest(ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday']) d) WHERE id = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568'"
    SUPER=$(q -c "SELECT u.id FROM users u JOIN roles r ON r.id = u.\"roleId\" WHERE r.name ILIKE 'super%' AND u.\"tenantId\" IS NULL AND u.\"deletedAt\" IS NULL ORDER BY u.\"createdAt\" LIMIT 1")
    rnd() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }
    printf 'ENCRYPTION_KEY=%s\nSUPERADMIN_USER_IDS=%s\nMP_CLIENT_ID=sim-client\nMP_CLIENT_SECRET=%s\nMP_WEBHOOK_SECRET=%s\nMP_REDIRECT_URI=http://127.0.0.1:%s/api/payments/mp/oauth/callback\nMP_API_URL=http://127.0.0.1:%s\nMP_AUTH_URL=http://127.0.0.1:%s\nMP_TEST_TOKEN=true\nMP_ENABLED_TENANTS=6c9d34d2-29d0-4094-93a8-9abd1f5c9568\nAPP_URL=http://127.0.0.1:%s\nMP_SIM_WEBHOOK_URL=http://127.0.0.1:%s/api/payments/mp/webhook\n' "$(rnd 32)" "$SUPER" "$(rnd 16)" "$(rnd 24)" "$PPV" "$PMP" "$PMP" "$PPV" "$PBE" >> .env.test
  fi
  # LOTE 308b: solo si la rama trae el lote: columnas del cupon en la carta, historial de marcas y opciones de impresion
  if [ -f src/modules/attendance/pin-lock.ts ]; then q -f "$D/_308b_migracion.sql" > /dev/null; echo "rc_migracion_308b=$?"; fi
  # LOTE 309: solo si la rama trae el lote (el servicio de proveedores ya escribe contactname)
  if grep -q contactname src/modules/suppliers/suppliers.service.ts; then q -f "$D/_309_migracion.sql" > /dev/null; echo "rc_migracion_309=$?"; fi
  # LOTE 310: solo si la rama trae el lote (compras con estado de pago)
  if grep -q paymentStatus src/modules/inventory/inventory.service.ts; then q -f "$D/_310_migracion.sql" > /dev/null; echo "rc_migracion_310=$?"; fi
  # LOTE 312: solo si la rama trae el Copiloto (tablas copilot_* nuevas)
  if [ -d src/modules/copilot ]; then q -f "$D/_copiloto_migracion.sql" > /dev/null; echo "rc_migracion_copiloto=$?"; fi
  # LOTE 321: solo si la rama trae el chat del dueno (tabla copilot_chat y modelo simulado 4398, que arranca run.mjs)
  if [ -f src/modules/copilot/copilot.chat.ts ]; then
    q -f "$D/_321_migracion.sql" > /dev/null; echo "rc_migracion_321=$?"
    CK=$(node -e "console.log(require('crypto').randomBytes(16).toString('hex'))")
    printf 'GEMINI_API_KEY=sim-%s\nGEMINI_API_BASE=http://127.0.0.1:%s\nCOPILOT_GEMINI_TIMEOUT_MS=5000\nGEMINI_MODEL_FALLBACK=gemini-sim-respaldo\n' "$CK" "$PM_" >> .env.test
  fi
  # LOTE 322: solo si la rama trae las fichas genericas (columna customers.is_generic)
  if [ -f src/modules/customers/generic.ts ]; then q -f "$D/_322_migracion.sql" > /dev/null; echo "rc_migracion_322=$?"; fi
  # TAREA 335: solo si la rama trae el KDS para TV (columna order_items.kds_archived_at); el cron de las 03:00 queda apagado en el montaje
  if [ -f src/modules/kds/kds-archive.ts ]; then q -f "$D/_335_migracion.sql" > /dev/null; echo "rc_migracion_335=$?"; echo 'KDS_ARCHIVE_CRON=off' >> .env.test; fi
  # LOTE 338: solo si la rama trae la biblioteca de imagenes (tabla image_library y products.is_placeholder)
  if [ -f src/modules/image-library/image-library.service.ts ]; then q -f "$D/_338_migracion.sql" > /dev/null; echo "rc_migracion_338=$?"; fi
  # LOTE 324: solo si la rama trae pagos en linea por local y pantalla de pedidos (columnas aditivas de tenants)
  if [ -f src/modules/mercadopago/mp-settings.ts ]; then q -f "$D/_324_migracion.sql" > /dev/null; echo "rc_migracion_324=$?"; fi
  # LOTE 314: solo si la rama trae el envio por tramos (tablas nuevas; el Google simulado 4397 lo arranca run.mjs)
  if [ -d src/modules/delivery-zones ]; then
    q -f "$D/_314_migracion.sql" > /dev/null; echo "rc_migracion_314=$?"
    GK=$(node -e "console.log(require('crypto').randomBytes(16).toString('hex'))")
    printf 'GOOGLE_MAPS_SERVER_KEY=sim-%s\nGOOGLE_MAPS_API_BASE=http://127.0.0.1:%s\nGOOGLE_ROUTES_API_BASE=http://127.0.0.1:%s\n' "$GK" "$PG_" "$PG_" >> .env.test # LOTE 321: la Routes API del 320 tambien va al simulado
  fi
  # LOTE UX2-COBRO: solo si la rama trae el cobro idempotente (columna aditiva payments."idempotencyKey")
  if grep -q idempotencyKey src/modules/pos/pos.validation.ts; then q -f "$D/_ux2c_migracion.sql" > /dev/null; echo "rc_migracion_ux2c=$?"; fi
  # LOTE-POST-CADENA: solo si la rama trae el vencimiento de impresion (dos columnas aditivas). Los pendientes viejos de la copia vencen al
  # arrancar el backend: se guardan aqui y down los devuelve tal cual.
  if [ -f src/modules/print/print-expiry.ts ]; then
    q -c "DROP TABLE IF EXISTS _bkpost_print_jobs; CREATE TABLE _bkpost_print_jobs AS SELECT id, status, error_msg, sent_at, updated_at FROM print_jobs WHERE status = 'pending'"
    q -f "$D/_post_migracion.sql" > /dev/null; echo "rc_migracion_post=$?"
  fi
  # LOTE-CAJERO-PERM: solo si la rama trae la regla por permiso (filas de cash.view_expected; down las quita)
  if [ -f src/modules/cash-registers/cash-visibility.ts ]; then q -f "$D/_cajp_migracion.sql"; echo "rc_migracion_cajp=$?"; fi
  # LOTE-RESEND-DOC: tabla nueva email_sends (down la borra)
  if [ -f src/modules/email-status/email-status.ts ]; then q -f "$D/_rsd_migracion.sql" > /dev/null; echo "rc_migracion_rsd=$?"; fi
  # LOTE-PLANES: STARTER y TODO pasan a FULL (down los devuelve a su nombre exacto)
  if [ -f src/shared/plans/plan-code.ts ]; then q -f "$D/_planes_enum.sql" 2>/dev/null; q -f "$D/_planes_migracion.sql"; echo "rc_migracion_planes=$?"; fi
  # LOTE-GEMINI-USO: tabla nueva gemini_usage (down la borra)
  if [ -f src/lib/gemini-usage.ts ]; then q -f "$D/_guso_migracion.sql" > /dev/null; echo "rc_migracion_guso=$?"; fi
  # LOTE-ALERTA-IMPRESORA: tabla nueva printer_alerts (down la borra)
  if [ -f src/modules/print/printer-alerts.ts ]; then q -f "$D/_impr_migracion.sql" > /dev/null; echo "rc_migracion_impr=$?"; fi
  # LOTE-PLAN-UNICO: tabla nueva plan_changes (down la borra)
  if [ -f src/modules/billing/plan-change.ts ]; then q -f "$D/_punico_migracion.sql" > /dev/null; echo "rc_migracion_punico=$?"; fi
  : > "$LOG"
  # El backend lo arranca run.mjs: lanzado desde este bash moria sin traza a mitad de la corrida.
  exit 0
fi
if [ "$MODE" = "down" ]; then
  if [ -z "$VENTANA" ] || [ ! -f "$DUENO" ] || [ "$(cat "$DUENO")" != "$VENTANA" ]; then echo "== el montaje no es de esta ventana (dueno: $(cat "$DUENO" 2>/dev/null || echo sin_anotar)): ABORTADO SIN TOCAR NADA"; exit 1; fi
  detener; sleep 3
  echo "listeners_$PBE=$(listeners $PBE | wc -l) listeners_$PPV=$(listeners $PPV | wc -l)"
  for PT in $PBE $PPV $PG_ $PM_ $PMP; do for L in $(listeners $PT); do echo "AVISO puerto $PT sigue con PID $L, no anotado por esta ventana: no se toca"; done; done
  if [ -f "$RUN/.e2e_horas" ]; then H=$(cat "$RUN/.e2e_horas"); if [ "$H" = "NULL" ]; then q -c "UPDATE tenants SET \"cartaBusinessHours\" = NULL WHERE id = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568'"; else q -c "UPDATE tenants SET \"cartaBusinessHours\" = '$H'::jsonb WHERE id = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568'"; fi; rm -f "$RUN/.e2e_horas"; echo "horas devueltas"; fi
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = '_bkplanes'")" != "0" ]; then q -f "$D/_planes_rollback.sql"; echo "rc_rollback_planes=$?"; fi # LOTE-PLANES
  if [ "$(q -c "SELECT count(*) FROM admin_permissions WHERE module = 'cash' AND action = 'view_expected'")" != "0" ]; then q -f "$D/_cajp_rollback.sql"; echo "rc_rollback_cajp=$?"; fi # LOTE-CAJERO-PERM
  q -f "$D/_rsd_rollback.sql" > /dev/null 2>&1; echo "rc_rollback_rsd=$?" # LOTE-RESEND-DOC: idempotente
  q -f "$D/_guso_rollback.sql" > /dev/null 2>&1; echo "rc_rollback_guso=$?" # LOTE-GEMINI-USO: idempotente
  q -f "$D/_impr_rollback.sql" > /dev/null 2>&1; echo "rc_rollback_impr=$?" # LOTE-ALERTA-IMPRESORA: idempotente
  q -f "$D/_punico_rollback.sql" > /dev/null 2>&1; echo "rc_rollback_punico=$?" # LOTE-PLAN-UNICO: idempotente
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = '_bkpost_print_jobs'")" != "0" ]; then # LOTE-POST-CADENA
    q -c "BEGIN; SET LOCAL session_replication_role = replica; UPDATE print_jobs j SET status = b.status, error_msg = b.error_msg, sent_at = b.sent_at, updated_at = b.updated_at FROM _bkpost_print_jobs b WHERE b.id = j.id AND j.status = 'expired'; COMMIT; DROP TABLE _bkpost_print_jobs"
    q -f "$D/_post_rollback.sql" > /dev/null; echo "rc_rollback_post=$?"
  fi
  if [ "$(q -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'idempotencyKey'")" != "0" ]; then q -f "$D/_ux2c_rollback.sql" > /dev/null; echo "rc_rollback_ux2c=$?"; fi # LOTE UX2-COBRO
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = 'image_library'")" != "0" ]; then q -f "$D/_338_rollback.sql" > /dev/null; echo "rc_rollback_338=$?"; fi # LOTE 338
  if [ "$(q -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'tenants' AND column_name = 'online_payments_enabled'")" != "0" ]; then q -f "$D/_324_rollback.sql" > /dev/null; echo "rc_rollback_324=$?"; fi # LOTE 324
  if [ "$(q -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'order_items' AND column_name = 'kds_archived_at'")" != "0" ]; then q -f "$D/_335_rollback.sql" > /dev/null; echo "rc_rollback_335=$?"; fi # TAREA 335
  if [ "$(q -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'is_generic'")" != "0" ]; then q -f "$D/_322_rollback.sql" > /dev/null; echo "rc_rollback_322=$?"; fi # LOTE 322
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = 'delivery_zones'")" != "0" ]; then q -f "$D/_314_rollback.sql" > /dev/null; echo "rc_rollback_314=$?"; fi # LOTE 314
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = 'copilot_chat'")" != "0" ]; then q -f "$D/_321_rollback.sql" > /dev/null; echo "rc_rollback_321=$?"; fi # LOTE 321
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = 'copilot_settings'")" != "0" ]; then q -f "$D/_copiloto_rollback.sql" > /dev/null; echo "rc_rollback_copiloto=$?"; fi # LOTE 312
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = '_bk308b_print_settings'")" != "0" ]; then q -f "$D/_308b_rollback.sql" > /dev/null; echo "rc_rollback_308b=$?"; fi # LOTE 308b
  if [ "$(q -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'purchases' AND column_name = 'paymentStatus'")" != "0" ]; then q -f "$D/_310_rollback.sql" > /dev/null; echo "rc_rollback_310=$?"; q -c "DROP TABLE IF EXISTS _bk310_purchases"; fi # LOTE 310
  if [ "$(q -c "SELECT count(*) FROM information_schema.tables WHERE table_name = '_bk309_suppliers_idx'")" != "0" ]; then q -f "$D/_309_rollback.sql" > /dev/null; echo "rc_rollback_309=$?"; fi # LOTE 309
  q -f "$D/_mpa_rollback.sql" > /dev/null; echo "rc_rollback_mpa=$?" # LOTE MP-A: idempotente si la rama no lo trae
  q -f "$D/_306_rollback.sql" > /dev/null; echo "rc_rollback_306=$?"
  q -f "$D/_304_rollback.sql"; echo "rc_rollback_304=$?"
  q -f "$D/_288b_rollback.sql"; echo "rc_rollback=$?"
  q -c "DROP TABLE _bk288b_products_stock, _bk288b_product_movements"
  q -c "ALTER DATABASE bullweb_test RESET timezone"
  H0=$(cat "$H0F"); H1=$(q -c "$HQ"); echo "HUELLA DESPUES: $H1 ; identica=$([ "$H0" = "$H1" ] && echo si || echo NO)"
  RCM=0
  if [ -f "$M0F" ]; then
    M1=$(q -c "$MQ")
    if [ "$(cat "$M0F")" = "$M1" ]; then echo "MESAS DESPUES: ocupadas=$(echo "$M1" | grep -c -v ':AVAILABLE$') ; identicas=si"
    else
      RCM=3; echo "MESAS DESPUES: ocupadas=$(echo "$M1" | grep -c -v ':AVAILABLE$') ; identicas=NO"
      diff <(echo "$(cat "$M0F")") <(echo "$M1") | grep '^[<>]' | sed -e 's/^</MESA ANTES/' -e 's/^>/MESA DESPUES/'
    fi
    rm -f "$M0F"
  else echo "MESAS: sin foto de subida (montaje anterior a INTEGRACION-1218)"; fi
  # La junction se quita primero: borrar a traves de ella vaciaria node_modules del backend.
  [ -e "$WORK/node_modules" ] && MSYS_NO_PATHCONV=1 cmd /c rmdir "$(cygpath -w "$WORK/node_modules")"
  if [ -e "$WORK/node_modules" ]; then echo "junction sigue: carpeta temporal NO borrada"; else rm -rf "$WORK"; fi
  rm -f "$H0F"
  PGPID=$(grep -E '^pg_pid=' "$REG" 2>/dev/null | cut -d= -f2); PGA=$(head -1 "$PGD/postmaster.pid" 2>/dev/null | tr -d '\r')
  if [ -n "$PGPID" ] && [ "$PGPID" = "$PGA" ]; then "$PGB/pg_ctl.exe" -D "$PGD" stop -m fast > /dev/null; echo "postgres detenido rc=$?"; else echo "postgres NO detenido: PID $PGA no es el que arranco esta ventana ($PGPID)"; fi
  rm -f "$DUENO" "$REG"
  echo "listeners_$PPG=$(listeners $PPG | wc -l) backend_node_modules=$(ls "$BE/node_modules" | wc -l)"
  exit $RCM # INTEGRACION-1218: 3 = alguna mesa del sandbox cambio de estado (todo lo demas ya se bajo)
fi
echo "modo invalido: $MODE"; exit 2
