import { describe, expect, it } from 'vitest';
import { CaseStage, ServiceType } from '../../prisma/client.js';
import { caseLine } from './case-flow.js';
import { type StagePlanInput, allowedStaffTargets, stagePlan } from './stage-plan.js';

function input(overrides: Partial<StagePlanInput>): StagePlanInput {
  return {
    serviceType: ServiceType.BACHELOR,
    stage: CaseStage.DOCUMENTS,
    covered: false,
    transitions: [{ fromStage: CaseStage.PREPAYMENT_PAID, toStage: CaseStage.DOCUMENTS }],
    ...overrides,
  };
}

describe('stagePlan — the process tab`s buttons (1G-31)', () => {
  it('offers one step forward, not every stage there is', () => {
    const plan = stagePlan(input({}));
    expect(plan.primary.map((action) => action.toStage)).toEqual([CaseStage.APPLICATION_SUBMITTED]);
    expect(plan.primary[0]!.label).toBe('Мэдүүлэг илгээсэн');
  });

  it('turns a pending decision into its two outcomes', () => {
    const plan = stagePlan(input({ stage: CaseStage.APPLICATION_SUBMITTED }));
    expect(plan.primary.map((action) => [action.kind, action.toStage])).toEqual([
      ['PASS', CaseStage.ADMITTED],
      ['FAIL', CaseStage.ON_HOLD],
    ]);
    expect(plan.primary[1]!.reasonRequired).toBe(true);
  });

  it('ends a refused scholarship at GKS_NOT_SELECTED, after any round', () => {
    for (const stage of [CaseStage.APPLICATION_SUBMITTED, CaseStage.GKS_ROUND1_PASSED, CaseStage.GKS_ROUND2_PASSED]) {
      const plan = stagePlan(input({ serviceType: ServiceType.GKS_SCHOLARSHIP, stage }));
      expect(plan.primary.find((action) => action.kind === 'FAIL')?.toStage).toBe(CaseStage.GKS_NOT_SELECTED);
    }
  });

  it('never offers a payment as a click — it points at the payments tab instead', () => {
    const plan = stagePlan(input({ serviceType: ServiceType.GKS_SCHOLARSHIP, stage: CaseStage.GKS_ROUND2_PASSED }));
    expect(plan.systemStep?.toStage).toBe(CaseStage.BALANCE_PAID);
    expect(plan.systemStep?.tab).toBe('payment');
    expect(allowedStaffTargets(input({ serviceType: ServiceType.GKS_SCHOLARSHIP, stage: CaseStage.GKS_ROUND2_PASSED })).has(CaseStage.BALANCE_PAID)).toBe(false);
  });

  it('lets a jump cross steps nobody recorded, but stops before the balance payment', () => {
    const plan = stagePlan(input({ stage: CaseStage.ADMITTED }));
    expect(plan.skip.map((action) => action.toStage)).toEqual([
      CaseStage.INVITATION_RECEIVED,
      CaseStage.VISA,
      CaseStage.VISA_APPROVED,
    ]);
  });

  it('steps back to where the case came from, never out of a payment or before the contract', () => {
    expect(stagePlan(input({ stage: CaseStage.DOCUMENTS })).back?.toStage).toBe(CaseStage.PREPAYMENT_PAID);
    expect(
      stagePlan(
        input({
          stage: CaseStage.PREPAYMENT_PAID,
          transitions: [{ fromStage: CaseStage.CONTRACT_SIGNED, toStage: CaseStage.PREPAYMENT_PAID }],
        }),
      ).back,
    ).toBeNull();
    expect(
      stagePlan(
        input({ stage: CaseStage.CANCELLED, transitions: [{ fromStage: CaseStage.DOCUMENTS, toStage: CaseStage.CANCELLED }] }),
      ).back,
    ).toBeNull();
  });

  it('resumes a paused case only onto stages it has been at', () => {
    const plan = stagePlan(
      input({
        stage: CaseStage.ON_HOLD,
        transitions: [
          { fromStage: CaseStage.APPLICATION_SUBMITTED, toStage: CaseStage.ON_HOLD },
          { fromStage: CaseStage.DOCUMENTS, toStage: CaseStage.APPLICATION_SUBMITTED },
          { fromStage: CaseStage.PREPAYMENT_PAID, toStage: CaseStage.DOCUMENTS },
          { fromStage: CaseStage.CONTRACT_SIGNED, toStage: CaseStage.PREPAYMENT_PAID },
        ],
      }),
    );
    expect(plan.primary.filter((action) => action.kind === 'RESUME').map((action) => action.toStage)).toEqual([
      CaseStage.CONTRACT_DRAFT,
      CaseStage.DOCUMENTS,
      CaseStage.APPLICATION_SUBMITTED,
    ]);
  });

  it('keeps cancel and close apart from the forward buttons, each needing a reason', () => {
    const plan = stagePlan(input({}));
    expect(plan.exits.map((action) => action.kind)).toEqual(['HOLD', 'CLOSE', 'CANCEL']);
    expect(plan.exits.every((action) => action.reasonRequired)).toBe(true);
    expect(stagePlan(input({ stage: CaseStage.COMPLETED })).exits).toEqual([]);
  });
});

describe('extra school under a GKS contract (1G-32)', () => {
  it('walks its service`s line without the money stages its GKS case carries', () => {
    expect(caseLine(ServiceType.BACHELOR, true)).toEqual([
      CaseStage.DOCUMENTS,
      CaseStage.APPLICATION_SUBMITTED,
      CaseStage.ADMITTED,
      CaseStage.TUITION_INVOICED,
      CaseStage.INVITATION_RECEIVED,
      CaseStage.VISA,
      CaseStage.VISA_APPROVED,
      CaseStage.PRE_DEPARTURE,
      CaseStage.DEPARTED,
      CaseStage.COMPLETED,
    ]);
    expect(caseLine(ServiceType.LANGUAGE_PREP, true)).toContain(CaseStage.COLLATERAL_CONTRACT);
  });

  it('goes from an approved visa straight to departure preparation', () => {
    const plan = stagePlan(input({ covered: true, stage: CaseStage.VISA_APPROVED }));
    expect(plan.systemStep).toBeNull();
    expect(plan.primary[0]!.toStage).toBe(CaseStage.PRE_DEPARTURE);
  });

  it('can be opened once a GKS case is paid, and only once', () => {
    const gks = { serviceType: ServiceType.GKS_SCHOLARSHIP, stage: CaseStage.GKS_NOT_SELECTED };
    expect(stagePlan(input(gks)).canOpenExtraSchool).toBe(true);
    expect(stagePlan(input({ ...gks, stage: CaseStage.DOCUMENTS })).canOpenExtraSchool).toBe(true);
    expect(stagePlan(input({ ...gks, stage: CaseStage.CONTRACT_SIGNED })).canOpenExtraSchool).toBe(false);
    expect(stagePlan(input({ ...gks, liveExtraCases: 1 })).canOpenExtraSchool).toBe(false);
    expect(stagePlan(input({ stage: CaseStage.DOCUMENTS })).canOpenExtraSchool).toBe(false);
  });
});
