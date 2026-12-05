-- LOTE 345: revierte f15_preparar.sql desde _e2e_f15_bk: STARTER 29.000, vencimiento, estados y settings originales; borra el respaldo.
UPDATE subscriptions s SET plan = 'STARTER', "priceCLP" = 29000, "currentPeriodEnd" = b.cpe, status = b.sub_status
  FROM _e2e_f15_bk b WHERE s."tenantId" = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
UPDATE tenants t SET settings = b.settings, status = b.t_status::"TenantStatus"
  FROM _e2e_f15_bk b WHERE t.id = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
DROP TABLE _e2e_f15_bk;
SELECT 'revertido plan_precio=' || s.plan || '|' || s."priceCLP" || ' flag=' || COALESCE(t.settings->>'elegir_plan', 'ninguno') || ' respaldo=' || COALESCE(to_regclass('public._e2e_f15_bk')::text, 'borrado')
  FROM subscriptions s JOIN tenants t ON t.id = s."tenantId" WHERE s."tenantId" = '6c9d34d2-29d0-4094-93a8-9abd1f5c9568';
