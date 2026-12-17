-- E2E-1: borra lo creado por la suite en el tenant sandbox, solo marca E2E-PW- (los E2E-158 etc. previos no se tocan). Idempotente.
-- HOTFIX-UX1-2: tambien escaneos de mesa (carta_analytics scan, qr_scans) y avisos de llamado (admin_notifications table_request)
-- creados desde el T0 del montaje. run.mjs pasa -v t0=<timestamptz>; sin T0 pasa 'infinity' y esas tres tablas no se tocan. Solo bullweb_test.
DO $$ BEGIN IF current_database() <> 'bullweb_test' THEN RAISE EXCEPTION 'limpieza.sql solo corre en bullweb_test (BD actual: %)', current_database(); END IF; END $$;
BEGIN;
CREATE TEMP TABLE _e2e_o AS SELECT id FROM orders WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND "customerName" ILIKE 'E2E-PW-%';
CREATE TEMP TABLE _e2e_c AS SELECT id FROM customers WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name ILIKE 'E2E-PW-%';
DELETE FROM print_jobs WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND EXISTS (SELECT 1 FROM _e2e_o o WHERE print_jobs.payload LIKE '%' || o.id || '%');
DELETE FROM payments WHERE "orderId" IN (SELECT id FROM _e2e_o);
DELETE FROM carta_analytics a WHERE a."tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND a.event = 'order_placed' AND EXISTS (SELECT 1 FROM qr_pending_orders q WHERE q."tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND q.customer_name ILIKE 'E2E-PW-%' AND abs(extract(epoch FROM a.created_at - q.created_at)) < 5);
DELETE FROM qr_pending_orders WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND customer_name ILIKE 'E2E-PW-%';
DELETE FROM stock_movements WHERE reference IN (SELECT id FROM _e2e_o);
DELETE FROM order_items WHERE "orderId" IN (SELECT id FROM _e2e_o);
DELETE FROM delivery_orders WHERE "orderId" IN (SELECT id FROM _e2e_o);
UPDATE tables SET "currentOrderId" = NULL WHERE "currentOrderId" IN (SELECT id FROM _e2e_o);
DELETE FROM orders WHERE id IN (SELECT id FROM _e2e_o);
DELETE FROM points_history WHERE "customerId" IN (SELECT id FROM _e2e_c);
DELETE FROM loyalty_points WHERE "customerId" IN (SELECT id FROM _e2e_c);
DELETE FROM customers WHERE id IN (SELECT id FROM _e2e_c);
DELETE FROM coupons WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND code LIKE 'E2EPW%';
-- LOTE 309: datos de F9 con la marca (fichas, movimientos, ingredientes, proveedores y productos). Va despues de los pedidos.
-- LOTE 310: compras de F9 (proveedor o notas con la marca, o enlazadas a movimientos de ingredientes con la marca). Se anotan antes de borrar movimientos.
CREATE TEMP TABLE _e2e_pu AS SELECT id FROM purchases WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND (supplier LIKE 'E2E-PW-%' OR notes LIKE 'E2E-PW-%' OR id IN (SELECT "purchaseId" FROM stock_movements WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND "purchaseId" IS NOT NULL AND "ingredientId" IN (SELECT id FROM ingredients WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%')));
DELETE FROM recipes WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND "productId" IN (SELECT id FROM products WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%');
DELETE FROM stock_movements WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND (("ingredientId" IN (SELECT id FROM ingredients WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%')) OR ("productId" IN (SELECT id FROM products WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%')));
DELETE FROM ingredients WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%';
DELETE FROM purchases WHERE id IN (SELECT id FROM _e2e_pu);
DELETE FROM suppliers WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%';
DELETE FROM products WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%';
-- HOTFIX-UX1-2: created_at de carta_analytics y scannedAt de qr_scans son timestamp sin zona en UTC; admin_notifications es timestamptz.
-- qr_scans no tiene tenantId: se filtra por T0 y por los numeros de mesa del sandbox.
DELETE FROM carta_analytics WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND event = 'scan' AND created_at >= (:'t0'::timestamptz AT TIME ZONE 'UTC');
DELETE FROM qr_scans WHERE "scannedAt" >= (:'t0'::timestamptz AT TIME ZONE 'UTC') AND "tableNumber" IN (SELECT number FROM tables WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568');
DELETE FROM admin_notifications WHERE type = 'table_request' AND metadata->>'tenantId' = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND created_at >= :'t0'::timestamptz;
COMMIT;
SELECT 'restos pedidos=' || (SELECT count(*) FROM orders WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND "customerName" ILIKE 'E2E-PW-%')
  || ' qr=' || (SELECT count(*) FROM qr_pending_orders WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND customer_name ILIKE 'E2E-PW-%')
  || ' clientes=' || (SELECT count(*) FROM customers WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name ILIKE 'E2E-PW-%')
  || ' previos_E2E_no_tocados=' || (SELECT count(*) FROM orders WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND "customerName" LIKE 'E2E-%' AND "customerName" NOT ILIKE 'E2E-PW-%')
  || ' f9_ingredientes=' || (SELECT count(*) FROM ingredients WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%') || ' f9_proveedores=' || (SELECT count(*) FROM suppliers WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%') || ' f9_compras=' || (SELECT count(*) FROM purchases WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND (supplier LIKE 'E2E-PW-%' OR notes LIKE 'E2E-PW-%')) || ' f9_productos=' || (SELECT count(*) FROM products WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND name LIKE 'E2E-PW-%')
  || ' t0=' || :'t0'
  || ' escaneos=' || (SELECT count(*) FROM carta_analytics WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND event = 'scan' AND created_at >= (:'t0'::timestamptz AT TIME ZONE 'UTC'))
  || ' qr_scans=' || (SELECT count(*) FROM qr_scans WHERE "scannedAt" >= (:'t0'::timestamptz AT TIME ZONE 'UTC') AND "tableNumber" IN (SELECT number FROM tables WHERE "tenantId"::text = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568'))
  || ' llamados=' || (SELECT count(*) FROM admin_notifications WHERE type = 'table_request' AND metadata->>'tenantId' = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568' AND created_at >= :'t0'::timestamptz);
