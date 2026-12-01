-- 1G-31 — the GKS edges into and out of `GKS_NOT_SELECTED`, as
-- `buildCaseFlowDefinitions` now emits them. `ApplicationsService.recordResult`
-- moves a refused scholarship here through `applyDomainTransition`, which reads
-- this table, so the rows travel with the deploy rather than waiting for a
-- seed nobody runs against production.
INSERT INTO "case_flow_definitions" ("id", "serviceType", "fromStage", "toStage", "allowedRoles", "isSystemOnly", "sortOrder")
SELECT gen_random_uuid(), 'GKS_SCHOLARSHIP', e.from_stage::"CaseStage", e.to_stage::"CaseStage", ARRAY['ADMIN', 'CONSULTANT']::"Role"[], false, e.sort_order
FROM (VALUES
  ('APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED', 902),
  ('GKS_ROUND1_PASSED',     'GKS_NOT_SELECTED', 902),
  ('GKS_ROUND2_PASSED',     'GKS_NOT_SELECTED', 902),
  ('GKS_NOT_SELECTED',      'ON_HOLD',          900),
  ('GKS_NOT_SELECTED',      'CANCELLED',        900),
  ('GKS_NOT_SELECTED',      'REJECTED',         900),
  ('ON_HOLD',               'GKS_NOT_SELECTED', 901)
) AS e(from_stage, to_stage, sort_order)
ON CONFLICT ("serviceType", "fromStage", "toStage") DO NOTHING;
