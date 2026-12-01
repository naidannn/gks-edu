/**
 * Mongolian labels for database enums, and the house rules for formatting
 * numbers the dataset may not know.
 *
 * Enum values stay English SCREAMING_SNAKE in the database; every screen reads
 * its label from here so a wording change lands in one place (CLAUDE.md).
 */
import type {
  AccessLevel,
  AiChatOutcome,
  AiSessionChannel,
  AiSessionStatus,
  AccreditationGrade,
  AgentContractStatus,
  AiFeedbackReason,
  BannerPlacement,
  ApplicationDecision,
  ApplicationStatus,
  AppointmentStatus,
  BalanceTrigger,
  ConsultationMode,
  CaseStage,
  CatalogueCheck,
  CatalogueGapState,
  CatalogueProgressStatus,
  ClientPhase,
  ClientStatus,
  EssayDocumentKind,
  EssayDocumentStatus,
  EssayLevel,
  EssayTrack,
  QuestionnaireStatus,
  RecommendationStatus,
  ContractStatus,
  ContractType,
  DocStage,
  DocumentStatus,
  EducationLevel,
  FaqCategory,
  KnowledgeCategory,
  KnowledgeKind,
  KnowledgeStatus,
  Gender,
  GuarantorRelation,
  GuarantorType,
  InvoiceItemKind,
  IntakeCandidateConfidence,
  IntakePhase,
  IntakeResearchStatus,
  InstructionLanguage,
  IntakeSource,
  IntakeStatus,
  LeadActivityType,
  LeadSource,
  LeadStage,
  Necessity,
  NextActionActor,
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
  PostStatus,
  PrepaymentMode,
  ProgramCandidateConfidence,
  ProgramLevel,
  ProgramSource,
  SchoolInvoiceStatus,
  ServiceType,
  UniversityType,
  UserRole,
  VisaStatus,
  VisaType,
  WorkTaskStatus,
  WorkTaskType,
} from '@gks/shared';
import {
  TERMS_PER_YEAR,
  annualTuitionKrw as sharedAnnualTuitionKrw,
  enrollmentPeriodLabel,
  languagePrepEnrollment,
} from '@gks/shared';

/**
 * What we show instead of a missing value. Never render an unknown number as 0 —
 * dormitory prices and international-student counts are unfilled by design.
 */
export const UNKNOWN_LABEL = 'Мэдээлэл шинэчлэгдэж байна';

/** `DsBadge`'s `tone` prop — status maps below stay in step with the component. */
export type BadgeTone = 'neutral' | 'ink' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

export const UNIVERSITY_TYPE_LABELS: Record<UniversityType, string> = {
  NATIONAL: 'Үндэсний',
  PUBLIC: 'Улсын',
  PRIVATE: 'Хувийн',
};

/**
 * 교육국제화역량 인증제 — the Ministry of Education's certification tier. It is a
 * visa signal, not a quality ranking: an `EXCELLENT` school's students get
 * simplified D-2/D-4 screening, and Seoul National University is `CERTIFIED`.
 */
export const ACCREDITATION_LABELS: Record<AccreditationGrade, string> = {
  EXCELLENT: 'Шилдэг магадлан итгэмжлэгдсэн',
  CERTIFIED: 'Магадлан итгэмжлэгдсэн',
  NONE: 'Магадлан итгэмжлэгдээгүй',
};

/** The short form the catalogue card has room for. */
export const ACCREDITATION_SHORT_LABELS: Record<AccreditationGrade, string> = {
  EXCELLENT: 'Шилдэг итгэмжлэл',
  CERTIFIED: 'Итгэмжлэгдсэн',
  NONE: 'Итгэмжлэлгүй',
};

export const ACCREDITATION_TONES: Record<AccreditationGrade, BadgeTone> = {
  EXCELLENT: 'success',
  CERTIFIED: 'neutral',
  NONE: 'neutral',
};

/** What the tier actually buys a student, for the detail page's one-liner. */
export const ACCREDITATION_NOTES: Record<AccreditationGrade, string> = {
  EXCELLENT: 'Боловсролын яамны шилдэг итгэмжлэлтэй — оюутны визийн шалгалт хялбаршуулсан журмаар явна.',
  CERTIFIED: 'Боловсролын яамны итгэмжлэлтэй — гадаад оюутан хүлээн авах эрхтэй.',
  NONE: 'Боловсролын яамны итгэмжлэлийн жагсаалтад ороогүй.',
};

/** Whether GKS holds an agency agreement with the school (staff-only field). */
export const AGENT_CONTRACT_STATUS_LABELS: Record<AgentContractStatus, string> = {
  NONE: 'Гэрээгүй',
  IN_TALKS: 'Яриа хэлцэлд',
  SIGNED: 'Гэрээтэй',
  EXPIRED: 'Хугацаа дууссан',
};

export const AGENT_CONTRACT_STATUS_TONES: Record<AgentContractStatus, BadgeTone> = {
  NONE: 'neutral',
  IN_TALKS: 'info',
  SIGNED: 'success',
  EXPIRED: 'warning',
};

export const PROGRAM_LEVEL_LABELS: Record<ProgramLevel, string> = {
  LANGUAGE_PREP: 'Хэлний бэлтгэл',
  BACHELOR: 'Бакалавр',
  MASTER: 'Магистр',
  PHD: 'Доктор',
};

/**
 * The language a programme is taught in — the filter a Mongolian applicant with
 * no TOPIK asks about first.
 */
export const INSTRUCTION_LANGUAGE_LABELS: Record<InstructionLanguage, string> = {
  KOREAN: 'Солонгос хэл',
  ENGLISH: 'Англи хэл',
  KOREAN_ENGLISH: 'Солонгос / англи',
};

export const INSTRUCTION_LANGUAGE_TONE: Record<InstructionLanguage, BadgeTone> = {
  KOREAN: 'neutral',
  ENGLISH: 'info',
  KOREAN_ENGLISH: 'accent',
};

/** The level as a table column header — four of them side by side on 1A-43. */
export const PROGRAM_LEVEL_SHORT_LABELS: Record<ProgramLevel, string> = {
  LANGUAGE_PREP: 'Хэл',
  BACHELOR: 'Бак',
  MASTER: 'Маг',
  PHD: 'Док',
};

/** 1A-43 — the five things a school needs before a consultant can quote it. */
export const CATALOGUE_CHECK_LABELS: Record<CatalogueCheck, string> = {
  intakes: 'Элсэлт',
  programs: 'Анги',
  faculties: 'Танхим',
  tuition: 'Төлбөр',
  scholarship: 'Тэтгэлэг',
};

/**
 * 1A-43 — what each bucket is called on each tab of the progress page. The same
 * state reads differently per check: "missing" intakes means nobody has looked
 * yet, missing tuition means the programmes are there without a price.
 */
export const CATALOGUE_GAP_LABELS: Record<CatalogueCheck, Partial<Record<CatalogueGapState, string>>> = {
  intakes: {
    COMPLETE: 'Бүрэн',
    PARTIAL: 'Зарим түвшин дутуу',
    NOT_FOUND: 'Судалсан, элсэлт олдоогүй',
    MISSING: 'Судлаагүй — нэмэх',
  },
  programs: { COMPLETE: 'Бүрэн', PARTIAL: 'Зарим түвшин дутуу', MISSING: 'Анги ороогүй' },
  faculties: {
    COMPLETE: 'Бүрэн',
    PARTIAL: 'Зарим анги танхимгүй',
    MISSING: 'Танхим ороогүй',
    NO_BASE: 'Бакалаврын анги алга',
  },
  tuition: { COMPLETE: 'Бүрэн', PARTIAL: 'Зарим анги төлбөргүй', MISSING: 'Төлбөр ороогүй', NO_BASE: 'Анги алга' },
  scholarship: {
    COMPLETE: 'Бүрэн',
    PARTIAL: 'Зарим анги тэтгэлэггүй',
    MISSING: 'Тэтгэлэг ороогүй',
    NO_BASE: 'Бак/маг/док анги алга',
  },
};

export const CATALOGUE_GAP_TONES: Record<CatalogueGapState, BadgeTone> = {
  COMPLETE: 'success',
  PARTIAL: 'warning',
  NOT_FOUND: 'info',
  MISSING: 'danger',
  NO_BASE: 'neutral',
};

export const CATALOGUE_PROGRESS_STATUS_LABELS: Record<CatalogueProgressStatus, string> = {
  NOT_STARTED: 'Эхлээгүй',
  IN_PROGRESS: 'Хийгдэж байна',
  DONE: 'Бүрэн',
};

export const CATALOGUE_PROGRESS_STATUS_TONES: Record<CatalogueProgressStatus, BadgeTone> = {
  NOT_STARTED: 'danger',
  IN_PROGRESS: 'warning',
  DONE: 'success',
};

/** Audit actions the catalogue-progress feed shows, as a sentence fragment. */
export const CATALOGUE_ACTION_LABELS: Record<string, string> = {
  'university.update': 'сургуулийн мэдээлэл зассан',
  'program.create': 'анги нэмсэн',
  'program.bulk-create': 'анги нэмсэн',
  'program.update': 'анги зассан',
  'program.delete': 'анги устгасан',
  'faculty.create': 'танхим нэмсэн',
  'faculty.update': 'танхим зассан',
  'faculty.delete': 'танхим устгасан',
  'admission.intake.create': 'элсэлт нэмсэн',
  'admission.intake.bulk-create': 'элсэлт нэмсэн',
  'admission.intake.update': 'элсэлт зассан',
  'admission.intake.delete': 'элсэлт устгасан',
  'admission.intake.override': 'ангийн тусгай хугацаа тавьсан',
  'admission.intake.override.delete': 'ангийн тусгай хугацаа устгасан',
};

export const PROGRAM_SOURCE_LABELS: Record<ProgramSource, string> = {
  MANUAL: 'Гараар',
  AI_ASSISTED: 'LLM-ээс хянагдсан',
  IMPORTED: 'Импортлосон',
};

/** How far the model would stand behind a researched programme and its price. */
export const PROGRAM_CONFIDENCE_LABELS: Record<ProgramCandidateConfidence, string> = {
  HIGH: 'Өндөр',
  MEDIUM: 'Дунд',
  LOW: 'Бага',
};

export const PROGRAM_CONFIDENCE_TONE: Record<ProgramCandidateConfidence, BadgeTone> = {
  HIGH: 'success',
  MEDIUM: 'warning',
  LOW: 'danger',
};

export const SERVICE_LABELS: Record<ServiceType, string> = {
  LANGUAGE_PREP: 'Хэлний бэлтгэл',
  BACHELOR: 'Бакалавр',
  MASTER: 'Магистр',
  PHD: 'Доктор',
  GKS_SCHOLARSHIP: 'GKS тэтгэлэг',
};

export const FAQ_CATEGORY_LABELS: Record<FaqCategory, string> = {
  GENERAL: 'Ерөнхий',
  SERVICES: 'Үйлчилгээ',
  PRICING: 'Үнэ, төлбөр',
  DOCUMENTS: 'Материал, бичиг баримт',
  VISA: 'Виз',
  LANGUAGE_CENTER: 'Хэлний сургалтын төв',
};

/** The order the FAQ page and its admin screen list categories in. */
export const FAQ_CATEGORY_ORDER: FaqCategory[] = [
  'GENERAL',
  'SERVICES',
  'PRICING',
  'DOCUMENTS',
  'VISA',
  'LANGUAGE_CENTER',
];

export const POST_STATUS_LABELS: Record<PostStatus, string> = {
  DRAFT: 'Ноорог',
  PUBLISHED: 'Нийтлэгдсэн',
};

export const BANNER_PLACEMENT_LABELS: Record<BannerPlacement, string> = {
  SITE_TOP: 'Сайтын дээд туузан зурвас',
  HOME_HERO: 'Нүүр хуудасны карт',
};

/** Staff-facing role names (1G-12); shared by the admin shell and the reports. */
export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Админ',
  CONSULTANT: 'Зөвлөх',
  DOC_OFFICER: 'Баримт хариуцагч',
  USER: 'Хэрэглэгч',
};

export const EDUCATION_LEVEL_LABELS: Record<EducationLevel, string> = {
  SECONDARY_SCHOOL: 'Бүрэн дунд (ЕБС)',
  VOCATIONAL: 'Мэргэжлийн боловсрол',
  BACHELOR: 'Бакалавр',
  MASTER: 'Магистр',
  PHD: 'Доктор',
};

export const INTAKE_STATUS_LABELS: Record<IntakeStatus, string> = {
  PLANNED: 'Ноорог',
  OPEN: 'Нээлттэй',
  CLOSED: 'Хаагдсан',
  CANCELLED: 'Цуцлагдсан',
};

export const INTAKE_STATUS_TONE: Record<IntakeStatus, BadgeTone> = {
  PLANNED: 'neutral',
  OPEN: 'success',
  CLOSED: 'ink',
  CANCELLED: 'danger',
};

/**
 * Where an intake sits right now — derived from its dates by the API, never
 * stored. There is no "not open yet": we register a client for a published
 * round at any point before our own deadline.
 *
 * `FINAL_CALL` is the one worth reading twice: our deadline has passed but the
 * school still accepts documents, so it is a staff decision rather than a
 * closed door. It never appears on a public list.
 */
export const INTAKE_PHASE_LABELS: Record<IntakePhase, string> = {
  OPEN: 'Нээлттэй',
  FINAL_CALL: 'Сүүлийн боломж',
  CLOSED: 'Хаагдсан',
};

export const INTAKE_PHASE_TONE: Record<IntakePhase, BadgeTone> = {
  OPEN: 'success',
  FINAL_CALL: 'warning',
  CLOSED: 'neutral',
};

/** Staff-only: `sourceType` never reaches a public payload. */
export const INTAKE_SOURCE_LABELS: Record<IntakeSource, string> = {
  MANUAL: 'Гараар',
  AI_ASSISTED: 'AI судалсан',
  IMPORTED: 'Импортлосон',
};

export const RESEARCH_STATUS_LABELS: Record<IntakeResearchStatus, string> = {
  QUEUED: 'Дараалалд',
  RUNNING: 'Судалж байна',
  SUCCEEDED: 'Дууссан',
  FAILED: 'Амжилтгүй',
};

export const RESEARCH_STATUS_TONE: Record<IntakeResearchStatus, BadgeTone> = {
  QUEUED: 'neutral',
  RUNNING: 'info',
  SUCCEEDED: 'success',
  FAILED: 'danger',
};

/** How far the model would stand behind a researched date. */
export const RESEARCH_CONFIDENCE_LABELS: Record<IntakeCandidateConfidence, string> = {
  HIGH: 'Өндөр',
  MEDIUM: 'Дунд',
  LOW: 'Бага',
};

export const RESEARCH_CONFIDENCE_TONE: Record<IntakeCandidateConfidence, BadgeTone> = {
  HIGH: 'success',
  MEDIUM: 'warning',
  LOW: 'danger',
};

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  NEW: 'Шинэ',
  CONTACTED: 'Холбогдсон',
  CONSULTED: 'Зөвлөгөө өгсөн',
  PROPOSAL_SENT: 'Санал илгээсэн',
  CONTRACT_PENDING: 'Гэрээ хүлээгдэж буй',
  WON: 'Гэрээ болсон',
  LOST: 'Алдсан',
};

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  WEBSITE: 'Вебсайт',
  AI_CHAT: 'AI чат',
  PHONE: 'Утас',
  SOCIAL: 'Сошиал медиа',
  OFFICE: 'Оффис',
  LANGUAGE_CENTER: 'Хэлний сургалтын төв',
  REFERRAL: 'Танилын зөвлөмж',
  OTHER: 'Бусад',
};

/**
 * Dashboard funnel-bar fill per stage (1B-08). The five active stages read as a
 * sequential brand ramp (deeper into the pipeline = darker); the two outcomes
 * get the app's status colors since they're a result, not a depth.
 */
export const LEAD_STAGE_BAR_COLOR: Record<LeadStage, string> = {
  NEW: 'var(--brand-200)',
  CONTACTED: 'var(--brand-300)',
  CONSULTED: 'var(--brand-400)',
  PROPOSAL_SENT: 'var(--brand-500)',
  CONTRACT_PENDING: 'var(--brand-600)',
  WON: 'var(--green-600)',
  LOST: 'var(--red-700)',
};

export const LEAD_ACTIVITY_TYPE_LABELS: Record<LeadActivityType, string> = {
  NOTE: 'Тэмдэглэл',
  CALL: 'Дуудлага',
  MEETING: 'Уулзалт',
  MESSAGE: 'Мессеж',
  EMAIL: 'И-мэйл',
  CHAT: 'Чат',
  STAGE_CHANGE: 'Үе шат өөрчлөгдсөн',
};

export const CASE_STAGE_LABELS: Record<CaseStage, string> = {
  CONTRACT_DRAFT: 'Гэрээ бэлтгэж буй',
  CONTRACT_SIGNED: 'Гэрээ байгуулсан',
  PREPAYMENT_PAID: 'Урьдчилгаа төлсөн',
  DOCUMENTS: 'Материал бүрдүүлж буй',
  APPLICATION_SUBMITTED: 'Мэдүүлэг илгээсэн',
  ADMITTED: 'Элсэлт авсан',
  TUITION_INVOICED: 'Сургалтын төлбөр нэхэмжилсэн',
  INVITATION_RECEIVED: 'Урилга хүлээн авсан',
  GKS_ROUND1_PASSED: 'Тэтгэлэг 1-р шат нэвтэрсэн',
  GKS_ROUND2_PASSED: 'Тэтгэлэг 2-р шат нэвтэрсэн',
  GKS_NOT_SELECTED: 'Тэтгэлэгт тэнцээгүй',
  VISA: 'Виз хүсэлт гаргасан',
  VISA_APPROVED: 'Виз гарсан',
  BALANCE_PAID: 'Үлдэгдэл төлсөн',
  COLLATERAL_CONTRACT: 'Барьцааны гэрээ',
  PRE_DEPARTURE: 'Явахын өмнөх бэлтгэл',
  DEPARTED: 'Явсан',
  COMPLETED: 'Дууссан',
  ON_HOLD: 'Түр зогссон',
  CANCELLED: 'Цуцлагдсан',
  REJECTED: 'Хаагдсан',
};

/**
 * The stages a case sits in before its prepayment is confirmed. The material
 * checklist is what that payment buys, so the screens grey out "build the list"
 * until then — the API refuses it either way (gksedu.md §9).
 */
export const PRE_PREPAYMENT_STAGES: CaseStage[] = ['CONTRACT_DRAFT', 'CONTRACT_SIGNED'];

/**
 * Badge tone per case stage. Every screen that shows a stage reads this map —
 * the same colour must mean the same thing on the list, the workspace and the
 * dashboard (UX: consistent status badges).
 */
export const CASE_STAGE_TONE: Record<CaseStage, BadgeTone> = {
  CONTRACT_DRAFT: 'neutral',
  CONTRACT_SIGNED: 'info',
  PREPAYMENT_PAID: 'info',
  DOCUMENTS: 'info',
  APPLICATION_SUBMITTED: 'info',
  ADMITTED: 'info',
  TUITION_INVOICED: 'info',
  INVITATION_RECEIVED: 'info',
  GKS_ROUND1_PASSED: 'info',
  GKS_ROUND2_PASSED: 'info',
  GKS_NOT_SELECTED: 'warning',
  VISA: 'info',
  VISA_APPROVED: 'info',
  BALANCE_PAID: 'info',
  COLLATERAL_CONTRACT: 'info',
  PRE_DEPARTURE: 'info',
  DEPARTED: 'success',
  COMPLETED: 'success',
  ON_HOLD: 'warning',
  CANCELLED: 'danger',
  REJECTED: 'danger',
};

export const LEAD_STAGE_TONE: Record<LeadStage, BadgeTone> = {
  NEW: 'neutral',
  CONTACTED: 'info',
  CONSULTED: 'info',
  PROPOSAL_SENT: 'info',
  CONTRACT_PENDING: 'info',
  WON: 'success',
  LOST: 'danger',
};

export const CONTRACT_STATUS_TONE: Record<ContractStatus, BadgeTone> = {
  DRAFT: 'neutral',
  SENT: 'info',
  SIGNED: 'info',
  ACTIVE: 'success',
  COMPLETED: 'success',
  TERMINATED: 'danger',
};

export const PAYMENT_STATUS_TONE: Record<PaymentStatus, BadgeTone> = {
  PENDING: 'warning',
  PAID: 'success',
  FAILED: 'danger',
  EXPIRED: 'danger',
  REFUNDED: 'success',
};

export const CLIENT_STATUS_TONE: Record<ClientStatus, BadgeTone> = {
  ACTIVE: 'success',
  INACTIVE: 'neutral',
  ARCHIVED: 'neutral',
};

export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  ACTIVE: 'Идэвхтэй',
  INACTIVE: 'Идэвхгүй',
  ARCHIVED: 'Архивласан',
};

/** The business phase (1B-22) — derived from cases, unlike the manual status above. */
export const CLIENT_PHASE_LABELS: Record<ClientPhase, string> = {
  ACTIVE: 'Идэвхтэй',
  PREPARING: 'Гэрээ бэлтгэж буй',
  ON_HOLD: 'Түр зогссон',
  COMPLETED: 'Үйлчилгээ дууссан',
  CANCELLED: 'Цуцлагдсан',
};

/** One line on what each phase counts, for the tile's tooltip and the dashboard hint. */
export const CLIENT_PHASE_HINTS: Record<ClientPhase, string> = {
  ACTIVE: 'Урьдчилгаа төлсөн, явахаас өмнө',
  PREPARING: 'Гэрээ үүссэн, урьдчилгаа төлөөгүй',
  ON_HOLD: 'Ажилтан түр зогсоосон',
  COMPLETED: 'Солонгос руу явсан',
  CANCELLED: 'Цуцалсан эсвэл татгалзсан',
};

export const CLIENT_PHASE_TONE: Record<ClientPhase, BadgeTone> = {
  ACTIVE: 'success',
  PREPARING: 'warning',
  ON_HOLD: 'neutral',
  COMPLETED: 'info',
  CANCELLED: 'danger',
};

/**
 * Who is writing in the messenger (1K): the client phase, or `NONE` for an
 * account that never became a client. Says "service" rather than "contract"
 * because that is the question the person answering actually has.
 */
export const CHAT_STANDING_LABELS: Record<ClientPhase | 'NONE', string> = {
  NONE: 'Үйлчилгээ аваагүй',
  PREPARING: 'Төлбөр төлөөгүй',
  ACTIVE: 'Үйлчилгээ авч буй',
  ON_HOLD: 'Түр зогссон',
  COMPLETED: 'Үйлчилгээ авсан',
  CANCELLED: 'Цуцлагдсан',
};

export const CHAT_STANDING_TONE: Record<ClientPhase | 'NONE', BadgeTone> = {
  NONE: 'neutral',
  ...CLIENT_PHASE_TONE,
};

export const GENDER_LABELS: Record<Gender, string> = {
  MALE: 'Эрэгтэй',
  FEMALE: 'Эмэгтэй',
  OTHER: 'Бусад',
};

export const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  ELECTRONIC: 'Цахим гэрээ',
  PHYSICAL: 'Биет гэрээ',
};

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  DRAFT: 'Ноорог',
  SENT: 'Илгээсэн',
  SIGNED: 'Гарын үсэг зурсан',
  ACTIVE: 'Хүчин төгөлдөр',
  COMPLETED: 'Дууссан',
  TERMINATED: 'Цуцлагдсан',
};

export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  PREPAYMENT: 'Урьдчилгаа',
  BALANCE: 'Үлдэгдэл',
  SCHOOL_TUITION: 'Сургалтын төлбөр',
  TRANSFER_FEE: 'Шилжүүлгийн хураамж',
  EXTRA_SERVICE: 'Нэмэлт үйлчилгээ',
  REFUND: 'Буцаалт',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: 'Хүлээгдэж буй',
  PAID: 'Төлөгдсөн',
  FAILED: 'Амжилтгүй',
  EXPIRED: 'Хугацаа дууссан',
  REFUNDED: 'Буцаагдсан',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  QPAY: 'QPay',
  BANK_TRANSFER: 'Дансаар',
  CARD: 'Картаар',
  CASH: 'Бэлэн мөнгө',
};

export const PREPAYMENT_MODE_LABELS: Record<PrepaymentMode, string> = {
  PERCENT: 'Хувиар',
  FIXED: 'Тогтмол дүнгээр',
};

export const BALANCE_TRIGGER_LABELS: Record<BalanceTrigger, string> = {
  AFTER_VISA_APPROVED: 'Виз гарсны дараа',
  AFTER_SCHOLARSHIP_RESULT: 'Тэтгэлэгт тэнцсэний дараа',
};

/* -------------------------------------------------------------------------- *
 * The deadline countdown
 *
 * Six screens each wrote their own — the public school page, the public
 * admissions list, the portal case overview, the admin board, the admin
 * admissions list and the intake-risk report — with six wordings and three
 * different sets of thresholds. The same number of days therefore read as
 * "хугацаа дууссан" to a visitor, "12 хоног хэтэрсэн" to the office and an
 * amber badge on one screen against a red one on the next. A countdown is a
 * label like any other, so it lives here, once.
 *
 * Days are `daysUntilInternalDeadline` — *our* deadline, never the school's
 * (CLAUDE.md). Negative is past it.
 * -------------------------------------------------------------------------- */

/** Inside this many days the badge is red: the office has to act now. */
export const DEADLINE_URGENT_DAYS = 7;

/** Inside this many days it is amber: still time, but it is being spent. */
export const DEADLINE_SOON_DAYS = 21;

export function deadlineCountdownLabel(days: number | null | undefined): string {
  if (days === null || days === undefined) return 'Хугацаа тодорхойгүй';
  if (days < 0) return `${Math.abs(days)} хоногоор хэтэрсэн`;
  if (days === 0) return 'Өнөөдөр хаагдана';
  return `${days} хоног үлдлээ`;
}

/** The same countdown without the sentence, for a narrow table column. */
export function deadlineCountdownShort(days: number | null | undefined): string {
  if (days === null || days === undefined) return '—';
  return days < 0 ? `${Math.abs(days)} хоног хэтэрсэн` : `${days} хоног`;
}

export function deadlineCountdownTone(days: number | null | undefined): BadgeTone {
  if (days === null || days === undefined) return 'neutral';
  if (days < 0) return 'danger';
  if (days <= DEADLINE_URGENT_DAYS) return 'danger';
  if (days <= DEADLINE_SOON_DAYS) return 'warning';
  return 'success';
}

/** Korean academic intakes: March, June, September, December. */
export const INTAKE_MONTH_LABELS: Record<number, string> = {
  3: '3-р сар (хавар)',
  6: '6-р сар (зун)',
  9: '9-р сар (намар)',
  12: '12-р сар (өвөл)',
};

/**
 * A `<select>`'s options, in the order the label map declares them.
 *
 * `Object.entries` widens its keys back to `string`, so every screen that built
 * a dropdown from a label map wrote the same cast to the enum before mapping —
 * twenty-odd copies of a claim that is really about `Record<K, string>` itself.
 * Made once here, it is also the only place that can get it wrong.
 *
 * `allLabel` prepends the blank row a filter needs ("Бүх төлөв"); a form that
 * must land on one of the values omits it and gets no blank option at all.
 */
export function selectOptions<K extends string>(labels: Record<K, string>): { value: K; label: string }[];
export function selectOptions<K extends string>(
  labels: Record<K, string>,
  allLabel: string,
): { value: K | ''; label: string }[];
export function selectOptions<K extends string>(
  labels: Record<K, string>,
  allLabel?: string,
): { value: K | ''; label: string }[] {
  const options = (Object.entries(labels) as [K, string][]).map(([value, label]) => ({ value, label }));
  return allLabel === undefined ? options : [{ value: '', label: allLabel }, ...options];
}

const numberFormat = new Intl.NumberFormat('mn-MN');

/** Groups digits; returns null so callers can decide how to show "unknown". */
export function formatNumber(value: number | null | undefined): string | null {
  return typeof value === 'number' && Number.isFinite(value) ? numberFormat.format(value) : null;
}

export function formatKrw(value: number | null | undefined): string | null {
  const formatted = formatNumber(value);
  return formatted === null ? null : `₩${formatted}`;
}

/**
 * A term price as a year's, when the school only published the former.
 *
 * The arithmetic lives in `@gks/shared` because the API annualises the same
 * figures for the budget filter, and the two must agree. It is stated there
 * rather than in the database on purpose: the columns store what the school
 * published, and a derived figure that got written down is a figure nobody can
 * later question. The level is not optional — a language institute's year is
 * four 10-week terms, so the degree programmes' ×2 understates it by half.
 */
export const annualTuitionKrw = sharedAnnualTuitionKrw;

/**
 * "жилд 4 улирал" — why the annual figure is what it is.
 *
 * Shown beside a per-term price, because ×2 is the reader's default and it is
 * wrong for a language institute: its year is four 10-week terms, so the same
 * ₩1.5m a semester is ₩6m a year rather than ₩3m.
 */
export function tuitionTermsNote(level: ProgramLevel): string {
  return `жилд ${TERMS_PER_YEAR[level]} улирал`;
}

/**
 * A language institute's first bill, as one line: "Элсэхдээ 6 сар (2 улирал)
 * · ₩3,600,000". Schools take either six months or a full year up front, and
 * that — not the per-term price — is what a family has to find before the
 * visa. `null` for a degree programme, or while the school's minimum is unknown.
 */
export function enrollmentLine(program: {
  level: ProgramLevel;
  minEnrollmentTerms?: number | null;
  tuitionPerTermKrw: number | null;
}): string | null {
  const enrollment = languagePrepEnrollment(program);
  if (!enrollment) return null;
  const period = `Элсэхдээ хамгийн багадаа ${enrollmentPeriodLabel(enrollment.terms)}`;
  const total = formatKrw(enrollment.totalKrw);
  return total ? `${period} · ${total}` : period;
}

/**
 * The house rule for a price with no year on it.
 *
 * Korean schools republish their fee table every year, so a figure whose
 * `tuitionYear` we do not know is not "current" — it is unknown provenance, and
 * saying so is what stops it being quoted to a family as this year's number.
 */
export function tuitionYearLabel(tuitionYear: number | null | undefined): string {
  return tuitionYear ? `${tuitionYear} оны үнэ` : 'Он тодорхойгүй';
}

/**
 * "₩810,000 – ₩1,270,000"; falls back to whichever end is known.
 *
 * A range whose ends are equal collapses to one figure: "₩3,400,000 – ₩3,400,000"
 * reads as two prices that happen to match rather than as the one price it is.
 */
export function formatKrwRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  const from = formatKrw(min);
  const to = formatKrw(max);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  return from ?? to;
}

export function formatMnt(value: number | null | undefined): string | null {
  const formatted = formatNumber(value);
  return formatted === null ? null : `${formatted}₮`;
}

export function formatMntRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  const from = formatMnt(min);
  const to = formatMnt(max);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  return from ?? to;
}

/**
 * "32 – 45 сая₮" — a first-year budget at the size a family discusses it.
 *
 * Full digits are right in a table of line items and wrong in a headline: eight
 * of them read as a precision this figure does not have, and the range is the
 * honest part of the answer.
 */
export function formatMntMillions(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  const round = (value: number) => (value >= 10_000_000 ? Math.round(value / 1e6) : Math.round(value / 1e5) / 10);
  const from = typeof min === 'number' && Number.isFinite(min) ? round(min) : null;
  const to = typeof max === 'number' && Number.isFinite(max) ? round(max) : null;
  if (from !== null && to !== null) return from === to ? `${from} сая ₮` : `${from} – ${to} сая ₮`;
  const only = from ?? to;
  return only === null ? null : `${only} сая ₮`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1D — Материал бүрдүүлэлт
// ─────────────────────────────────────────────────────────────────────────────

export const DOC_STAGE_LABELS: Record<DocStage, string> = {
  ADMISSION: 'Элсэлтийн материал',
  VISA: 'Визний материал',
};

/** gksedu.md §6.2 — the 12 states, in flow order. */
export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  NOT_STARTED: 'Бүрдүүлээгүй',
  IN_PROGRESS: 'Бүрдүүлж байгаа',
  SUBMITTED: 'Илгээсэн',
  UNDER_REVIEW: 'Шалгаж байна',
  NEEDS_FIX: 'Засвар шаардлагатай',
  RESUBMIT_REQUIRED: 'Дахин илгээх',
  ACCEPTED: 'Хүлээн авсан',
  IN_TRANSLATION: 'Орчуулгад орсон',
  TRANSLATED: 'Орчуулсан',
  CERTIFIED: 'Баталгаажуулсан',
  READY: 'Бэлэн болсон',
  SENT_TO_UNIVERSITY: 'Сургуульд илгээсэн',
};

export const DOCUMENT_STATUS_TONE: Record<DocumentStatus, BadgeTone> = {
  NOT_STARTED: 'neutral',
  IN_PROGRESS: 'neutral',
  SUBMITTED: 'info',
  UNDER_REVIEW: 'info',
  NEEDS_FIX: 'warning',
  RESUBMIT_REQUIRED: 'danger',
  ACCEPTED: 'success',
  IN_TRANSLATION: 'info',
  TRANSLATED: 'info',
  CERTIFIED: 'info',
  READY: 'success',
  SENT_TO_UNIVERSITY: 'success',
};

/**
 * Statuses from which the next thing that happens is a submission — the same
 * list the API keeps in `document-status.ts`. It decides whether staff are
 * offered "Оффист хүлээн авсан" on a document (1D-24).
 */
export const AWAITING_SUBMISSION: DocumentStatus[] = ['NOT_STARTED', 'IN_PROGRESS', 'NEEDS_FIX', 'RESUBMIT_REQUIRED'];

export const NECESSITY_LABELS: Record<Necessity, string> = {
  REQUIRED: 'Заавал',
  CONDITIONAL: 'Нөхцөлт',
  OPTIONAL: 'Сонголтоор',
};

export const GUARANTOR_TYPE_LABELS: Record<GuarantorType, string> = {
  NONE: 'Батлан даагчгүй',
  EMPLOYEE: 'Ажилтан',
  COMPANY_DIRECTOR: 'Компанийн захирал',
  SELF_EMPLOYED: 'Хувиараа бизнес эрхлэгч',
  NO_SOCIAL_INSURANCE: 'Нийгмийн даатгал төлдөггүй',
};

export const GUARANTOR_RELATION_LABELS: Record<GuarantorRelation, string> = {
  PARENT: 'Эцэг / эх',
  SIBLING: 'Ах / эгч',
  UNCLE_AUNT: 'Авга / нагац',
  OTHER: 'Бусад',
};

export const WORK_TASK_TYPE_LABELS: Record<WorkTaskType, string> = {
  TRANSLATION: 'Орчуулга',
  NOTARISATION: 'Нотариат',
  FORM_FILLING: 'Анкет бөглөх',
  STUDY_PLAN: 'Сургалтын төлөвлөгөө',
  SELF_INTRODUCTION: 'Хувийн танилцуулга',
  SCHOLARSHIP_ESSAY: 'Тэтгэлгийн эсээ',
  COMPLETENESS_CHECK: 'Бүрэн бүтэн байдлын шалгалт',
  FILE_MERGE: 'Файл нэгтгэх',
  FINAL_REVIEW: 'Эцсийн шалгалт',
  OTHER: 'Бусад',
};

export const WORK_TASK_STATUS_LABELS: Record<WorkTaskStatus, string> = {
  TODO: 'Хүлээгдэж буй',
  IN_PROGRESS: 'Хийгдэж байна',
  DONE: 'Дууссан',
  CANCELLED: 'Цуцалсан',
};

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  SCHEDULED: 'Товлосон',
  COMPLETED: 'Ирсэн',
  CANCELLED: 'Цуцалсан',
  NO_SHOW: 'Ирээгүй',
};

export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, 'neutral' | 'info' | 'success' | 'danger' | 'warning'> = {
  SCHEDULED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  NO_SHOW: 'danger',
};

/** 1B-30 — how a consultation happens. */
export const CONSULTATION_MODE_LABELS: Record<ConsultationMode, string> = {
  OFFICE: 'Оффис дээр',
  PHONE: 'Утсаар',
  ONLINE: 'Онлайн',
};

// ─────────────────────────────────────────────────────────────────────────────
// 1E — Мэдүүлэг, сургалтын төлбөр, урилга
// ─────────────────────────────────────────────────────────────────────────────

/** gksedu.md §7 — the 9 application states. */
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  PREPARING: 'Материал бэлтгэж байгаа',
  READY: 'Мэдүүлэхэд бэлэн',
  SUBMITTED: 'Сургуульд илгээсэн',
  UNDER_REVIEW: 'Сургууль хянаж байгаа',
  ADDITIONAL_DOCS_REQUESTED: 'Нэмэлт материал шаардсан',
  INTERVIEW_SCHEDULED: 'Ярилцлага товлосон',
  ACCEPTED: 'Тэнцсэн',
  REJECTED: 'Татгалзсан',
  DEFERRED: 'Хойшлогдсон',
};

export const APPLICATION_STATUS_TONE: Record<ApplicationStatus, BadgeTone> = {
  PREPARING: 'neutral',
  READY: 'info',
  SUBMITTED: 'info',
  UNDER_REVIEW: 'info',
  ADDITIONAL_DOCS_REQUESTED: 'warning',
  INTERVIEW_SCHEDULED: 'warning',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  DEFERRED: 'warning',
};

export const APPLICATION_DECISION_LABELS: Record<ApplicationDecision, string> = {
  PASSED: 'Тэнцсэн',
  FAILED: 'Татгалзсан',
  WAITLISTED: 'Нөөцөд орсон',
  DEFERRED: 'Хойшлогдсон',
};

export const SCHOOL_INVOICE_STATUS_LABELS: Record<SchoolInvoiceStatus, string> = {
  DRAFT: 'Ноорог',
  ISSUED: 'Нэхэмжилсэн',
  PAID: 'Төлсөн',
  CONFIRMED_BY_SCHOOL: 'Сургууль хүлээн авсан',
  CANCELLED: 'Цуцалсан',
};

export const INVOICE_ITEM_KIND_LABELS: Record<InvoiceItemKind, string> = {
  TUITION: 'Сургалтын төлбөр',
  DORMITORY: 'Дотуур байр',
  INSURANCE: 'Даатгал',
  ADMISSION_FEE: 'Элсэлтийн хураамж',
  OTHER: 'Бусад',
};

// ─────────────────────────────────────────────────────────────────────────────
// 1F — Виз ба явахын өмнөх бэлтгэл
// ─────────────────────────────────────────────────────────────────────────────

/** gksedu.md §10 — the 8 visa states. */
export const VISA_STATUS_LABELS: Record<VisaStatus, string> = {
  COLLECTING: 'Материал бүрдүүлж байгаа',
  REVIEWING: 'Материал шалгаж байгаа',
  READY: 'Мэдүүлэхэд бэлэн',
  SUBMITTED: 'Виз мэдүүлсэн',
  ADDITIONAL_DOCS_REQUESTED: 'Нэмэлт материал шаардсан',
  APPROVED: 'Виз гарсан',
  REJECTED: 'Виз татгалзсан',
  REAPPLY: 'Дахин мэдүүлэхээр болсон',
};

export const VISA_STATUS_TONE: Record<VisaStatus, BadgeTone> = {
  COLLECTING: 'neutral',
  REVIEWING: 'info',
  READY: 'info',
  SUBMITTED: 'info',
  ADDITIONAL_DOCS_REQUESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  REAPPLY: 'warning',
};

export const VISA_TYPE_LABELS: Record<VisaType, string> = {
  D2: 'D-2 (үндсэн анги)',
  D4: 'D-4 (хэлний бэлтгэл)',
  OTHER: 'Бусад',
};

/** "₩1,270,000" formatted from the API's decimal-as-string payloads. */
export function formatKrwAmount(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return formatKrw(Number(value));
}

export function formatMntAmount(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return formatMnt(Number(value));
}

/**
 * The same figure, already given up on: `'—'` where there is no amount.
 *
 * The `format*` family returns `null` so a caller can decide how to say
 * "unknown" — a card shows {@link UNKNOWN_LABEL}, a table shows a dash. Six
 * screens had each written that dash out as their own one-line `mnt()`, which
 * is the decision being made six times rather than a decision at all.
 */
export function formatMntOrDash(value: string | number | null | undefined): string {
  return formatMntAmount(value) ?? '—';
}

/**
 * Who the ball is with, on the two "next step" cards.
 *
 * The wordings differ on purpose and are not interchangeable: the client's card
 * addresses the client ("Таны хийх алхам"), the office's card describes the
 * same actor in the third person ("Үйлчлүүлэгчийн талд"). Keeping both here is
 * what makes that a deliberate pair rather than two copies that drifted.
 */
export const NEXT_ACTION_ACTOR_LABELS_CLIENT: Record<NextActionActor, string> = {
  CLIENT: 'Таны хийх алхам',
  STAFF: 'Ажилтны талд',
  SCHOOL: 'Сургуулийн талд',
  NONE: 'Мэдээлэл',
};

export const NEXT_ACTION_ACTOR_ICONS_CLIENT: Record<NextActionActor, string> = {
  CLIENT: 'circle-arrow-right',
  STAFF: 'clock',
  SCHOOL: 'graduation-cap',
  NONE: 'circle-check',
};

export const NEXT_ACTION_ACTOR_LABELS_STAFF: Record<NextActionActor, string> = {
  CLIENT: 'Үйлчлүүлэгчийн талд',
  STAFF: 'Бидний талд',
  SCHOOL: 'Сургуулийн талд',
  NONE: 'Мэдээлэл',
};

/** The arrow points at whoever has to move, so it is not the client's icon. */
export const NEXT_ACTION_ACTOR_ICONS_STAFF: Record<NextActionActor, string> = {
  CLIENT: 'user',
  STAFF: 'circle-arrow-right',
  SCHOOL: 'graduation-cap',
  NONE: 'circle-check',
};

// ── AI assistant: the knowledge base (2A, 2E-01) ───────────────────────────

/**
 * Who may read a document. Shown as a column rather than a setting buried in a
 * form, because it is the question staff check first — the assistant hands out
 * whatever sits at or below the asker's level.
 */
export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  PUBLIC: 'Нийтэд',
  REGISTERED: 'Бүртгэлтэй',
  CONTRACTED: 'Гэрээтэй',
  INTERNAL: 'Дотоод',
};

// ── AI assistant: conversations (2E-04) ────────────────────────────────────

export const AI_SESSION_CHANNEL_LABELS: Record<AiSessionChannel, string> = {
  WEB_WIDGET: 'Вебсайт',
  PORTAL: 'Миний булан',
  ADMIN_COPILOT: 'Ажилтны туслах',
  FACEBOOK: 'Facebook',
};

export const AI_SESSION_STATUS_LABELS: Record<AiSessionStatus, string> = {
  ACTIVE: 'Идэвхтэй',
  HANDED_OFF: 'Зөвлөхөд шилжсэн',
  CLOSED: 'Хаагдсан',
};

export const AI_CHAT_OUTCOME_LABELS: Record<AiChatOutcome, string> = {
  NONE: '—',
  LEAD_CREATED: 'Сэжим үүссэн',
  HANDOFF: 'Зөвлөхөд шилжсэн',
  CONTRACT_STARTED: 'Гэрээ эхэлсэн',
};

export const KNOWLEDGE_KIND_LABELS: Record<KnowledgeKind, string> = {
  FILE: 'Файл',
  FAQ: 'Түгээмэл асуулт',
  POST: 'Нийтлэл',
  ENTRY: 'Хариултын карт',
  PLAYBOOK: 'Борлуулалтын заавар',
};

export const KNOWLEDGE_CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  SCHOOL: 'Сургууль',
  SERVICE: 'Үйлчилгээ',
  PRICING: 'Үнэ, төлбөр',
  SCHOLARSHIP: 'Тэтгэлэг',
  DOCUMENTS: 'Материал',
  VISA: 'Виз',
  LIVING: 'Амьдрал',
  POLICY: 'Журам',
  SALES: 'Борлуулалт',
  FAQ: 'Түгээмэл асуулт',
};

export const KNOWLEDGE_STATUS_LABELS: Record<KnowledgeStatus, string> = {
  DRAFT: 'Ноорог',
  PUBLISHED: 'Нийтлэгдсэн',
  ARCHIVED: 'Архивласан',
};

/**
 * Which leg of the hybrid search matched (2A-06). Worth naming in the UI: a hit
 * found by meaning alone and one found because the words are literally there are
 * different kinds of evidence, and the search test is where staff learn that.
 */
export const SEARCH_LEG_LABELS: Record<'semantic' | 'lexical' | 'trigram', string> = {
  semantic: 'Утга',
  lexical: 'Үг',
  trigram: 'Бичлэг',
};

/**
 * Why an answer earned a 👎 (2C-11).
 *
 * The order is the order the buttons appear in, and it is deliberate: the two
 * that name a fixable defect come first, because a visitor picks the first
 * plausible option and the ones worth acting on should be the plausible ones.
 */
export const AI_FEEDBACK_REASON_LABELS: Record<AiFeedbackReason, string> = {
  WRONG: 'Буруу мэдээлэл',
  INCOMPLETE: 'Дутуу хариулсан',
  IRRELEVANT: 'Асуултад хамаагүй',
  OTHER: 'Бусад',
};

// ── 1D-27 — GKS essay and recommendation questionnaires ─────────────────────

export const QUESTIONNAIRE_LEVEL_LABELS: Record<EssayLevel, string> = {
  BACHELOR: 'Бакалавр',
  MASTER: 'Магистр',
  PHD: 'Доктор',
  LANGUAGE_PREP: 'Хэлний бэлтгэл',
};

/** The eyebrow over an essay questionnaire — which kind of application it feeds. */
export const ESSAY_TRACK_LABELS: Record<EssayTrack, string> = {
  GKS: 'GKS тэтгэлэг',
  REGULAR: 'Элсэлт',
};

export const ESSAY_STATUS_LABELS: Record<QuestionnaireStatus, string> = {
  DRAFT: 'Бөглөж байна',
  SUBMITTED: 'Мэргэжилтэнд илгээсэн',
};

// 1D-28 — the essays written from the questionnaire.
export const ESSAY_DOCUMENT_KIND_LABELS: Record<EssayDocumentKind, string> = {
  PERSONAL_STATEMENT: 'Өөрийн танилцуулга',
  STUDY_PLAN: 'Суралцах төлөвлөгөө',
};

/** The name the school's form uses — the heading of the exported file. */
export const ESSAY_DOCUMENT_KIND_TITLES: Record<EssayDocumentKind, string> = {
  PERSONAL_STATEMENT: 'Personal Statement',
  STUDY_PLAN: 'Study Plan',
};

export const ESSAY_DOCUMENT_STATUS_STAFF_LABELS: Record<EssayDocumentStatus, string> = {
  DRAFT: 'Ноорог — үйлчлүүлэгчид харагдахгүй',
  SHARED: 'Үйлчлүүлэгч хянаж байна',
  APPROVED: 'Үйлчлүүлэгч баталгаажуулсан',
};

export const ESSAY_DOCUMENT_STATUS_LABELS: Record<EssayDocumentStatus, string> = {
  DRAFT: 'Мэргэжилтэн бичиж байна',
  SHARED: 'Уншиж, санал өгөхөд бэлэн',
  APPROVED: 'Та баталгаажуулсан',
};

export const ESSAY_DOCUMENT_STATUS_TONES: Record<EssayDocumentStatus, BadgeTone> = {
  DRAFT: 'neutral',
  SHARED: 'warning',
  APPROVED: 'success',
};

/** Worded for the client: what is happening, not which column changed. */
export const RECOMMENDATION_STATUS_LABELS: Record<RecommendationStatus, string> = {
  INVITED: 'Багшийн хариултыг хүлээж байна',
  ANSWERED: 'Англи хувилбарыг бэлтгэж байна',
  LETTER_READY: 'Гарын үсэг зуруулахад бэлэн',
  RECEIVED: 'Оффист хүлээн авсан',
};

/** The staff wording of the same four steps — shorter, for a list. */
export const RECOMMENDATION_STATUS_STAFF_LABELS: Record<RecommendationStatus, string> = {
  INVITED: 'Хариулт хүлээж буй',
  ANSWERED: 'Хариулт ирсэн',
  LETTER_READY: 'Англи хувилбар илгээсэн',
  RECEIVED: 'Эх хувь ирсэн',
};

export const RECOMMENDATION_STATUS_TONES: Record<RecommendationStatus, BadgeTone> = {
  INVITED: 'neutral',
  ANSWERED: 'info',
  LETTER_READY: 'warning',
  RECEIVED: 'success',
};
