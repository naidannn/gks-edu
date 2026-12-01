-- 1G-31/1G-32 — a refused scholarship gets a stage of its own, and the extra
-- school a GKS contract covers (§3.11) runs as a linked case.
--
-- The enum value is added in a migration of its own: PostgreSQL refuses to use
-- a value added by `ALTER TYPE … ADD VALUE` inside the transaction that added
-- it, and the flow rows in the next migration use it.
ALTER TYPE "CaseStage" ADD VALUE IF NOT EXISTS 'GKS_NOT_SELECTED' AFTER 'GKS_ROUND2_PASSED';

ALTER TABLE "cases" ADD COLUMN "parentCaseId" UUID;

ALTER TABLE "cases"
  ADD CONSTRAINT "cases_parentCaseId_fkey" FOREIGN KEY ("parentCaseId") REFERENCES "cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "cases_parentCaseId_idx" ON "cases"("parentCaseId");
