import { CaseStage, ServiceType } from '../../prisma/client.js';
import { GKS_DECISION_STAGES, PRE_PREPAYMENT_STAGES, SYSTEM_ONLY_TARGETS, caseLine } from './case-flow.js';
import { CASE_STAGE_LABELS } from './case-stage-labels.js';
import type { CaseTab } from './next-action.js';

/**
 * "Дараа нь юу хийх вэ?" for staff — every move a case can make from where it
 * stands, already sorted into the buttons the process screen draws (1G-31).
 *
 * Staff used to pick the next stage from a select of all 21 stages, most of
 * which the server then refused. The graph already knows the answer: one step
 * forward, a decision's two outcomes, the step back, and the few exits. This
 * file turns the graph into that answer, and `CasesService.transition`
 * validates against the very same lists, so a button can never offer a move
 * the server would refuse.
 */

export type StageActionKind = 'FORWARD' | 'PASS' | 'FAIL' | 'SKIP' | 'RESUME' | 'HOLD' | 'CANCEL' | 'CLOSE';

export interface StageAction {
  kind: StageActionKind;
  toStage: CaseStage;
  /** Button text — what happened, in the office's words. */
  label: string;
  /** A move that loses something (a cancel, a refusal) needs a reason typed. */
  reasonRequired: boolean;
}

/** The next step exists but only money or a signature can take it. */
export interface SystemStep {
  toStage: CaseStage;
  label: string;
  description: string;
  tab: CaseTab;
}

export interface StagePlan {
  /** The stages this case walks, in order (its stepper). */
  line: CaseStage[];
  /** What to do while the case stands here — one sentence for staff. */
  guide: string;
  /** Where that work is done. */
  guideTab: CaseTab;
  /** The big buttons: the step forward, or a decision's outcomes. */
  primary: StageAction[];
  /** Further stages on the line a recorded step may jump to. */
  skip: StageAction[];
  /** When the next step is a payment or a signature rather than a click. */
  systemStep: SystemStep | null;
  /** Undo the last move, back to where the case came from. */
  back: { toStage: CaseStage; label: string } | null;
  /** Pause, cancel, close — kept apart from the forward buttons. */
  exits: StageAction[];
  /** GKS only: whether an extra school can be opened beside it now. */
  canOpenExtraSchool: boolean;
}

export interface StagePlanInput {
  serviceType: ServiceType;
  stage: CaseStage;
  /** Extra school under a GKS contract (`parentCaseId` set). */
  covered: boolean;
  /** Newest first — the case's own trail. */
  transitions: { fromStage: CaseStage; toStage: CaseStage }[];
  /** GKS only: the extra-school cases already opened (not cancelled). */
  liveExtraCases?: number;
}

/** How many further stages the "Алхам алгасах" list offers. */
const MAX_SKIP = 4;
const NEVER_SKIPPED_TO = new Set<CaseStage>([CaseStage.DEPARTED, CaseStage.COMPLETED]);

/** Stages a case never leaves by a click: the end of the road. */
const FINAL_STAGES = new Set<CaseStage>([CaseStage.CANCELLED, CaseStage.REJECTED, CaseStage.COMPLETED]);

/** Button text for the step *into* a stage, where it reads better than the stage name. */
const FORWARD_LABELS: Partial<Record<CaseStage, string>> = {
  [CaseStage.DOCUMENTS]: 'Материал бүрдүүлэлт эхэлсэн',
  [CaseStage.APPLICATION_SUBMITTED]: 'Мэдүүлэг илгээсэн',
  [CaseStage.ADMITTED]: 'Тэнцсэн — элсэлт авсан',
  [CaseStage.TUITION_INVOICED]: 'Сургалтын төлбөрийн нэхэмжлэх ирсэн',
  [CaseStage.INVITATION_RECEIVED]: 'Урилга ирсэн',
  [CaseStage.GKS_ROUND1_PASSED]: '1-р шатанд тэнцсэн',
  [CaseStage.GKS_ROUND2_PASSED]: '2-р шатанд (NIIED) тэнцсэн',
  [CaseStage.VISA]: 'Виз мэдүүлэлт эхэлсэн',
  [CaseStage.VISA_APPROVED]: 'Виз гарсан',
  [CaseStage.COLLATERAL_CONTRACT]: 'Барьцааны гэрээ байгуулсан',
  [CaseStage.PRE_DEPARTURE]: 'Явахын өмнөх бэлтгэл эхэлсэн',
  [CaseStage.DEPARTED]: 'Солонгос руу явсан',
  [CaseStage.COMPLETED]: 'Гэрээ дуусгавар болсон',
};

/** Where a decision is pending, the forward step is one of two outcomes. */
const PASS_STAGES = new Set<CaseStage>([
  CaseStage.ADMITTED,
  CaseStage.GKS_ROUND1_PASSED,
  CaseStage.GKS_ROUND2_PASSED,
  CaseStage.VISA_APPROVED,
]);

const GUIDES: Partial<Record<CaseStage, { text: string; tab: CaseTab }>> = {
  [CaseStage.CONTRACT_DRAFT]: { text: 'Гэрээг бэлтгэж, гарын үсэг зуруулна.', tab: 'payment' },
  [CaseStage.CONTRACT_SIGNED]: { text: 'Урьдчилгаа төлбөрийн нэхэмжлэх үүсгэж, төлбөрийг хүлээнэ.', tab: 'payment' },
  [CaseStage.PREPAYMENT_PAID]: { text: 'Материалын жагсаалтыг үүсгэж, бүрдүүлэлтийг эхлүүлнэ.', tab: 'documents' },
  [CaseStage.DOCUMENTS]: { text: 'Материалаа бүрдүүлж, шалгаад сургуульд мэдүүлэг илгээнэ.', tab: 'documents' },
  [CaseStage.APPLICATION_SUBMITTED]: { text: 'Сургуулийн хариуг хүлээж, ирмэгц бүртгэнэ.', tab: 'application' },
  [CaseStage.ADMITTED]: { text: 'Сургалтын төлбөрийн нэхэмжлэх, урилгыг хүлээнэ.', tab: 'application' },
  [CaseStage.TUITION_INVOICED]: { text: 'Хэрэглэгч сургалтын төлбөрөө сургуульд шууд төлнө; урилгыг хүлээнэ.', tab: 'application' },
  [CaseStage.INVITATION_RECEIVED]: { text: 'Визний материалыг бүрдүүлж, виз мэдүүлнэ.', tab: 'visa' },
  [CaseStage.GKS_ROUND1_PASSED]: { text: 'NIIED-ийн 2-р шатны хариуг хүлээнэ.', tab: 'application' },
  [CaseStage.GKS_ROUND2_PASSED]: { text: 'Тэтгэлэгт тэнцлээ — үлдэгдэл төлбөрийн нэхэмжлэх үүсгэнэ.', tab: 'payment' },
  [CaseStage.GKS_NOT_SELECTED]: {
    text: 'Тэтгэлэгт тэнцээгүй. Нэмэлт сургууль руу зуучлах эсвэл хэргийг хаана.',
    tab: 'overview',
  },
  [CaseStage.VISA]: { text: 'Визний хариуг хүлээж, гармагц бүртгэнэ.', tab: 'visa' },
  [CaseStage.VISA_APPROVED]: { text: 'Виз гарлаа — дараагийн алхмыг хийнэ.', tab: 'payment' },
  [CaseStage.BALANCE_PAID]: { text: 'Явахын өмнөх бэлтгэлийг эхлүүлнэ.', tab: 'departure' },
  [CaseStage.COLLATERAL_CONTRACT]: { text: 'Барьцааны гэрээ байгуулагдсан — явахын өмнөх бэлтгэлийг эхлүүлнэ.', tab: 'departure' },
  [CaseStage.PRE_DEPARTURE]: { text: 'Билет, даатгал, байрны бэлтгэлийг хэрэглэгчтэй хамт хийнэ.', tab: 'departure' },
  [CaseStage.DEPARTED]: { text: 'Хэрэглэгч Солонгост очсон — гэрээг дуусгавар болгоно.', tab: 'overview' },
  [CaseStage.COMPLETED]: { text: 'Үйлчилгээ дууссан.', tab: 'overview' },
  [CaseStage.ON_HOLD]: { text: 'Хэрэг түр зогссон — хаанаас үргэлжлүүлэхийг сонгоно.', tab: 'overview' },
  [CaseStage.CANCELLED]: { text: 'Хэрэг цуцлагдсан.', tab: 'overview' },
  [CaseStage.REJECTED]: { text: 'Хэрэг хаагдсан.', tab: 'overview' },
};

const SYSTEM_STEPS: Partial<Record<CaseStage, Omit<SystemStep, 'toStage'>>> = {
  [CaseStage.CONTRACT_SIGNED]: {
    label: 'Гэрээ баталгаажихыг хүлээж байна',
    description: 'Цахим гэрээг хэрэглэгч OTP-оор, биет гэрээг ажилтан «Төлбөр» хэсгээс бүртгэснээр шилжинэ.',
    tab: 'payment',
  },
  [CaseStage.PREPAYMENT_PAID]: {
    label: 'Урьдчилгаа төлөгдөхийг хүлээж байна',
    description: 'Урьдчилгаа QPay-ээр орох эсвэл «Төлбөр» хэсэгт гараар бүртгэгдэхэд автоматаар шилжинэ.',
    tab: 'payment',
  },
  [CaseStage.BALANCE_PAID]: {
    label: 'Үлдэгдэл төлбөр төлөгдөхийг хүлээж байна',
    description: '«Төлбөр» хэсэгт үлдэгдлийн нэхэмжлэх үүсгэнэ — төлөгдөхөд автоматаар шилжинэ.',
    tab: 'payment',
  },
};

function forwardLabel(stage: CaseStage): string {
  return FORWARD_LABELS[stage] ?? CASE_STAGE_LABELS[stage];
}

/** Where a decision was pending and the answer was no — the "fail" button. */
function failAction(input: StagePlanInput): StageAction | null {
  const { stage, serviceType } = input;
  if (serviceType === ServiceType.GKS_SCHOLARSHIP && !input.covered && GKS_DECISION_STAGES.includes(stage)) {
    return { kind: 'FAIL', toStage: CaseStage.GKS_NOT_SELECTED, label: 'Тэтгэлэгт тэнцээгүй', reasonRequired: false };
  }
  // A regular school's refusal or a refused visa pauses the case: the contract
  // promises another school (once) or a reapplication after three months, and
  // which one is the office's call (gksedu.md §9, ARCHITECTURE §18-35/36).
  if (stage === CaseStage.APPLICATION_SUBMITTED) {
    return { kind: 'FAIL', toStage: CaseStage.ON_HOLD, label: 'Сургуульд тэнцээгүй', reasonRequired: true };
  }
  if (stage === CaseStage.VISA) {
    return { kind: 'FAIL', toStage: CaseStage.ON_HOLD, label: 'Виз татгалзсан', reasonRequired: true };
  }
  return null;
}

/**
 * The stage the case came from, when stepping back to it is safe.
 *
 * Never out of a stage only money or a signature reaches — undoing a payment
 * is the payments screen's job, through a refund — and never out of a
 * cancellation, which is one-way by decision (1C-43).
 */
export function backTarget(input: StagePlanInput): CaseStage | null {
  if (input.stage === CaseStage.CANCELLED || SYSTEM_ONLY_TARGETS.has(input.stage)) return null;
  const last = input.transitions.find((entry) => entry.toStage === input.stage);
  if (!last || last.fromStage === input.stage) return null;
  // Walking back into a stage only a payment reaches is fine — the payment is
  // still there — but never to before the contract was signed or paid.
  if (last.fromStage === CaseStage.CONTRACT_DRAFT || last.fromStage === CaseStage.CONTRACT_SIGNED) return null;
  return last.fromStage;
}

/** Stages a paused case may resume to: ones it has actually been at (1N-06). */
function resumeTargets(input: StagePlanInput, line: CaseStage[]): CaseStage[] {
  const been = new Set(input.transitions.map((entry) => entry.toStage));
  const candidates = [...line];
  if (input.serviceType === ServiceType.GKS_SCHOLARSHIP && !input.covered) candidates.push(CaseStage.GKS_NOT_SELECTED);
  return candidates.filter(
    (stage) =>
      !SYSTEM_ONLY_TARGETS.has(stage) &&
      stage !== CaseStage.COMPLETED &&
      (been.has(stage) || stage === line[0]),
  );
}

export function stagePlan(input: StagePlanInput): StagePlan {
  const line = caseLine(input.serviceType, input.covered);
  const index = line.indexOf(input.stage);
  const guide = GUIDES[input.stage] ?? { text: '', tab: 'overview' as CaseTab };

  const primary: StageAction[] = [];
  const skip: StageAction[] = [];
  let systemStep: SystemStep | null = null;

  if (index >= 0) {
    const next = line[index + 1];
    if (next && SYSTEM_ONLY_TARGETS.has(next)) {
      systemStep = { toStage: next, ...SYSTEM_STEPS[next]! };
    } else if (next) {
      primary.push({ kind: PASS_STAGES.has(next) ? 'PASS' : 'FORWARD', toStage: next, label: forwardLabel(next), reasonRequired: false });
      // Steps nobody recorded (no school invoice before the invitation) are
      // common; a jump may cross them but never a stage only money reaches.
      // A short list: a jump is for catching up, not for finishing a case —
      // leaving for Korea and closing the contract are always deliberate steps.
      for (const later of line.slice(index + 2, index + 2 + MAX_SKIP)) {
        if (SYSTEM_ONLY_TARGETS.has(later) || NEVER_SKIPPED_TO.has(later)) break;
        skip.push({ kind: 'SKIP', toStage: later, label: forwardLabel(later), reasonRequired: false });
      }
    }
    const fail = failAction(input);
    if (fail) primary.push(fail);
  }

  const exits: StageAction[] = [];
  if (input.stage === CaseStage.ON_HOLD) {
    for (const stage of resumeTargets(input, line)) {
      primary.push({ kind: 'RESUME', toStage: stage, label: `«${CASE_STAGE_LABELS[stage]}» шатнаас үргэлжлүүлэх`, reasonRequired: false });
    }
  }
  if (!FINAL_STAGES.has(input.stage)) {
    if (input.stage !== CaseStage.ON_HOLD) {
      exits.push({ kind: 'HOLD', toStage: CaseStage.ON_HOLD, label: 'Түр зогсоох', reasonRequired: true });
    }
    exits.push({
      kind: 'CLOSE',
      toStage: CaseStage.REJECTED,
      label: input.stage === CaseStage.GKS_NOT_SELECTED ? 'Хэргийг хаах (нэмэлт үйлчилгээгүй)' : 'Хэргийг хаах',
      reasonRequired: true,
    });
    exits.push({ kind: 'CANCEL', toStage: CaseStage.CANCELLED, label: 'Гэрээ цуцлах', reasonRequired: true });
  }

  const back = backTarget(input);

  return {
    line,
    guide: guide.text,
    guideTab: guide.tab,
    primary,
    skip,
    systemStep,
    back: back ? { toStage: back, label: `«${CASE_STAGE_LABELS[back]}» руу буцаах` } : null,
    exits,
    canOpenExtraSchool:
      input.serviceType === ServiceType.GKS_SCHOLARSHIP &&
      !input.covered &&
      !FINAL_STAGES.has(input.stage) &&
      !PRE_PREPAYMENT_STAGES.has(input.stage) &&
      (input.liveExtraCases ?? 0) === 0,
  };
}

/** Every stage a staff click may move this case to — what `transition` checks. */
export function allowedStaffTargets(input: StagePlanInput): Set<CaseStage> {
  const plan = stagePlan(input);
  return new Set([...plan.primary, ...plan.skip, ...plan.exits].map((action) => action.toStage));
}
