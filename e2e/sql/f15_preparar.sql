-- LOTE 345 / LOTE-PLAN-UNICO: precondicion de F15, F17 y F18 en bullweb_test (sandbox 6c9d34d2): plan Full 29.000 vencido ayer (dentro de la gracia de 3 dias).
-- Variable psql "flag": true a proposito (el flag elegir_plan ya no hace nada). Guarda los valores originales en
-- _e2e_f15_bk y solo parte del estado base de la copia (FULL 29.000, sin flag, sin respaldo previo); si no, aborta sin tocar nada.
DO $$
BEGIN
  IF (SELECT plan || '|' || "priceCLP" FROM subscriptions WHERE "tenantId" = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568') IS DISTINCT FROM 'FULL|29000'
     OR (SELECT COALESCE(settings->>'elegir_plan', '') FROM tenants WHERE id = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568') <> ''
     OR to_regclass('public._e2e_f15_bk') IS NOT NULL THEN
    RAISE EXCEPTION 'F15: el sandbox no esta en su estado base (FULL|29000, sin flag, sin respaldo); no se toca nada';
  END IF;
END $$;
CREATE TABLE _e2e_f15_bk AS
  SELECT s."currentPeriodEnd" AS cpe, s.status AS sub_status, t.settings AS settings, t.status::text AS t_status
    FROM subscriptions s JOIN tenants t ON t.id = s."tenantId" WHERE s."tenantId" = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
UPDATE subscriptions SET plan = 'FULL', "priceCLP" = 29000, "currentPeriodEnd" = now() - interval '1 day', status = 'ACTIVE'
 WHERE "tenantId" = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
UPDATE tenants SET status = 'ACTIVE', settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object('elegir_plan', :flag)
 WHERE id = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
SELECT 'plan_precio=' || s.plan || '|' || s."priceCLP" || ' vencido_horas=' || round(extract(epoch FROM now() - s."currentPeriodEnd") / 3600) || ' flag=' || (t.settings->>'elegir_plan')
  FROM subscriptions s JOIN tenants t ON t.id = s."tenantId" WHERE s."tenantId" = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
