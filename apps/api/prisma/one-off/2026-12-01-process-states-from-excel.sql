-- 1G-33 — move production's active cases to where they really stand, from the
-- office's notes in "GKSedu-idevhtei-hereglegchid-2026-11-27.xlsx" (column
-- «Тэмдэглэл») plus the business's answers of 2026-12-01.
--
-- Run ONCE, after 1G-31/1G-32 are deployed (needs `GKS_NOT_SELECTED` and
-- `cases.parentCaseId`). Every move writes a `case_transitions` row, exactly as
-- a click would, so the trail says what happened and that it came from here.
-- The whole file is one transaction and checks each case is still where the
-- export saw it — a case staff moved since then aborts the run.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f 2026-12-01-process-states-from-excel.sql
BEGIN;

-- Who the trail names. The office's admin account (Найдан) made the decisions.
CREATE TEMP TABLE fix_actor AS
SELECT id FROM users WHERE role = 'ADMIN' AND name = 'Найдан' ORDER BY "createdAt" LIMIT 1;

CREATE OR REPLACE FUNCTION pg_temp.case_id(p_code text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM cases WHERE code = p_code
$$;

-- One move, guarded on the stage the case stands at.
CREATE OR REPLACE FUNCTION pg_temp.move(p_case uuid, p_from "CaseStage", p_to "CaseStage", p_reason text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE cases SET stage = p_to, "updatedAt" = now() WHERE id = p_case AND stage = p_from;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'case % is not at % (moved since the export?)', (SELECT code FROM cases WHERE id = p_case), p_from;
  END IF;
  INSERT INTO case_transitions (id, "caseId", "fromStage", "toStage", reason, "actorId")
  VALUES (gen_random_uuid(), p_case, p_from, p_to, p_reason, (SELECT id FROM fix_actor));
END $$;

-- A walk along a line, one row per hop; all but the last are marked skipped.
CREATE OR REPLACE FUNCTION pg_temp.walk(p_case uuid, p_stages "CaseStage"[], p_reason text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE i int;
BEGIN
  FOR i IN 1 .. array_length(p_stages, 1) - 1 LOOP
    PERFORM pg_temp.move(
      p_case, p_stages[i], p_stages[i + 1],
      CASE WHEN i + 1 = array_length(p_stages, 1) THEN p_reason ELSE p_reason || ' (алгассан шат)' END
    );
  END LOOP;
END $$;

-- The extra school a GKS contract covers (§3.11), as its own linked case
-- (1G-32): same person and staff, no contract, starting at DOCUMENTS. Takes
-- the GKS case's REGULAR-track school, and the application already opened for
-- that school on the GKS case moves over as this case's primary one.
CREATE OR REPLACE FUNCTION pg_temp.open_extra(p_parent text, p_service "ServiceType", p_note text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  parent cases%ROWTYPE;
  choice case_university_choices%ROWTYPE;
  new_id uuid := gen_random_uuid();
  new_code text;
BEGIN
  SELECT * INTO parent FROM cases WHERE code = p_parent;
  SELECT * INTO choice FROM case_university_choices
    WHERE "caseId" = parent.id AND track = 'REGULAR' ORDER BY "sortOrder" LIMIT 1;
  SELECT 'GKS-2026-' || lpad((max(substring(code FROM 10)::int) + 1)::text, 4, '0') INTO new_code
    FROM cases WHERE code LIKE 'GKS-2026-%';

  INSERT INTO cases (id, code, "userId", "serviceType", "universityId", "programId", stage,
                     "assignedConsultantId", "assignedDocOfficerId", "parentCaseId", "updatedAt")
  VALUES (new_id, new_code, parent."userId", p_service, choice."universityId", choice."programId", 'DOCUMENTS',
          parent."assignedConsultantId", parent."assignedDocOfficerId", parent.id, now());

  IF choice.id IS NOT NULL THEN
    INSERT INTO case_university_choices (id, "caseId", "universityId", "programId", track, "sortOrder", major, "updatedAt")
    VALUES (gen_random_uuid(), new_id, choice."universityId", choice."programId", 'REGULAR', 0, choice.major, now());
    UPDATE applications SET "caseId" = new_id, "isPrimary" = true
      WHERE "caseId" = parent.id AND "universityId" = choice."universityId";
  END IF;

  INSERT INTO case_transitions (id, "caseId", "fromStage", "toStage", reason, "actorId")
  VALUES (gen_random_uuid(), new_id, 'CONTRACT_DRAFT', 'DOCUMENTS',
          p_parent || ' GKS гэрээнд хамаарах нэмэлт сургууль. ' || p_note, (SELECT id FROM fix_actor));
  RAISE NOTICE '% → нэмэлт сургууль %', p_parent, new_code;
  RETURN new_id;
END $$;

-- ── GKS: still waiting for the scholarship's answer ─────────────────────────
-- KH-2026-0048 «GKS-н хариу хүлээж байна»
SELECT pg_temp.move(pg_temp.case_id('GKS-2026-0039'), 'DOCUMENTS', 'APPLICATION_SUBMITTED',
  'Excel 11.27: GKS-н хариу хүлээж байна');

-- ── GKS: refused, extra school not started ─────────────────────────────────
-- «GKS тэтгэлэгийн явц дууссан нэмэлт үйлчилгээ эхлээгүй байгаа»
SELECT pg_temp.walk(pg_temp.case_id(code), ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED']::"CaseStage"[],
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан, нэмэлт үйлчилгээ эхлээгүй')
FROM (VALUES
  ('GKS-2026-0030'), -- KH-2026-0031
  ('GKS-2026-0016'), -- KH-2026-0012
  ('GKS-2026-0025'), -- KH-2026-0022
  ('GKS-2026-0035'), -- KH-2026-0042
  ('GKS-2026-0052'), -- KH-2026-0081
  ('GKS-2026-0031'), -- KH-2026-0033
  ('GKS-2026-0020'), -- KH-2026-0017
  ('GKS-2026-0056'), -- KH-2026-0086
  ('GKS-2026-0015'), -- KH-2026-0011
  ('GKS-2026-0037')  -- KH-2026-0046
) AS t(code);

-- ── GKS: refused, extra school under way ───────────────────────────────────
-- KH-2026-0063 «нэмэлт үйлчилгээ эхэлж байгаа» (Сукмён)
SELECT pg_temp.walk(pg_temp.case_id('GKS-2026-0051'), ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED']::"CaseStage"[],
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан');
SELECT pg_temp.open_extra('GKS-2026-0051', 'BACHELOR', 'Excel 11.27: нэмэлт үйлчилгээ эхэлж байгаа');

-- KH-2026-0083 «нэмэлт үйлчилгээ эхэлж байгаа» (сургууль сонгоогүй)
SELECT pg_temp.move(pg_temp.case_id('GKS-2026-0053'), 'APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED',
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан');
SELECT pg_temp.open_extra('GKS-2026-0053', 'BACHELOR', 'Excel 11.27: нэмэлт үйлчилгээ эхэлж байгаа');

-- KH-2026-0091 «нэмэлт үйлчилгээний материал бүрдүүлэлт дууссан» (Сукмён)
SELECT pg_temp.walk(pg_temp.case_id('GKS-2026-0059'), ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED']::"CaseStage"[],
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан');
SELECT pg_temp.open_extra('GKS-2026-0059', 'BACHELOR', 'Excel 11.27: нэмэлт үйлчилгээний материал бүрдүүлэлт дууссан');

-- KH-2026-0010 «нэмэлт сургуулийн хариу хүлээж байгаа» (Ханян ERICA)
SELECT pg_temp.walk(pg_temp.case_id('GKS-2026-0014'), ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED']::"CaseStage"[],
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан');
SELECT pg_temp.move(pg_temp.open_extra('GKS-2026-0014', 'BACHELOR', 'Excel 11.27'), 'DOCUMENTS', 'APPLICATION_SUBMITTED',
  'Excel 11.27: нэмэлт сургуулийн хариу хүлээж байгаа');

-- ── GKS: refused, left for Korea through the extra school ──────────────────
-- KH-2026-0005 «Бүх үйлчилгээ дууссан» (Сукмён) — answer 2026-12-01: явсан
SELECT pg_temp.walk(pg_temp.case_id('GKS-2026-0009'), ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED']::"CaseStage"[],
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан');
SELECT pg_temp.walk(pg_temp.open_extra('GKS-2026-0009', 'BACHELOR', 'Excel 11.27'),
  ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'ADMITTED', 'TUITION_INVOICED', 'INVITATION_RECEIVED', 'VISA', 'VISA_APPROVED', 'PRE_DEPARTURE', 'DEPARTED']::"CaseStage"[],
  'Excel 11.27: бүх үйлчилгээ дууссан — нэмэлт сургуулиар Солонгос явсан');

-- KH-2026-0008 «Бүх үйлчилгээ дууссан» (Ханян). Staff moved it to round 1 on
-- 11.30 for want of a better stage; the scholarship was in fact refused.
SELECT pg_temp.move(pg_temp.case_id('GKS-2026-0012'), 'GKS_ROUND1_PASSED', 'GKS_NOT_SELECTED',
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан (11.30-ны «1-р шат тэнцсэн»-ийг залруулав)');
SELECT pg_temp.walk(pg_temp.open_extra('GKS-2026-0012', 'BACHELOR', 'Excel 11.27'),
  ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'ADMITTED', 'TUITION_INVOICED', 'INVITATION_RECEIVED', 'VISA', 'VISA_APPROVED', 'PRE_DEPARTURE', 'DEPARTED']::"CaseStage"[],
  'Excel 11.27: бүх үйлчилгээ дууссан — нэмэлт сургуулиар Солонгос явсан');

-- ── GKS: graduate round still being prepared, extra school admitted ────────
-- KH-2026-0007 «GKS дээр материал бүрдүүлэлт явагдаж байгаа нэмэлт сургуулийн
-- үйлчилгээ дууссан» — answer 2026-12-01: GKS back to materials, extra admitted.
SELECT pg_temp.move(pg_temp.case_id('GKS-2026-0011'), 'APPLICATION_SUBMITTED', 'DOCUMENTS',
  'Буцаасан: Excel 11.27 — GKS дээр материал бүрдүүлэлт явагдаж байгаа');
SELECT pg_temp.walk(pg_temp.open_extra('GKS-2026-0011', 'BACHELOR', 'Excel 11.27'),
  ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'ADMITTED']::"CaseStage"[],
  'Excel 11.27: нэмэлт сургуулийн үйлчилгээ дууссан — элсэлт авсан');

-- ── GKS: refused, client declined the extra school ─────────────────────────
-- KH-2026-0019 «нэмэлт үйлчилгээнээс татгалзсан»
SELECT pg_temp.walk(pg_temp.case_id('GKS-2026-0023'), ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'GKS_NOT_SELECTED']::"CaseStage"[],
  'Excel 11.27: GKS тэтгэлэгийн явц дууссан');
SELECT pg_temp.move(pg_temp.case_id('GKS-2026-0023'), 'GKS_NOT_SELECTED', 'REJECTED',
  'Excel 11.27: нэмэлт үйлчилгээнээс татгалзсан — хэрэг хаагдав');

-- ── Language prep ──────────────────────────────────────────────────────────
-- KH-2026-0095 «Виз мэдүүлэх»
SELECT pg_temp.walk(pg_temp.case_id('GKS-2026-0062'),
  ARRAY['DOCUMENTS', 'APPLICATION_SUBMITTED', 'ADMITTED', 'TUITION_INVOICED', 'INVITATION_RECEIVED', 'VISA']::"CaseStage"[],
  'Excel 11.27: виз мэдүүлэх шатанд');

-- KH-2026-0101, KH-2026-0102 «Сургуулийн хариу хүлээж байгаа»
SELECT pg_temp.move(pg_temp.case_id(code), 'DOCUMENTS', 'APPLICATION_SUBMITTED', 'Excel 11.27: сургуулийн хариу хүлээж байгаа')
FROM (VALUES ('GKS-2026-0065'), ('GKS-2026-0066')) AS t(code);

-- Unchanged on purpose: GKS materials in progress (0085, 0009, 0060, 0016,
-- 0055, 0047, 0021), not started (0089, 0088), KH-2026-0092 (note did not
-- match its service — left as is, 2026-12-01), 0106, 0018; 0084 and 0056 were
-- cancelled by staff on 11.30.

SELECT c.code, cl.code AS client, c."serviceType", c.stage, p.code AS gks_case
FROM cases c
JOIN users u ON u.id = c."userId"
LEFT JOIN clients cl ON cl."userId" = u.id
LEFT JOIN cases p ON p.id = c."parentCaseId"
WHERE c."updatedAt" > now() - interval '5 minutes'
ORDER BY cl.code, c.code;

COMMIT;
