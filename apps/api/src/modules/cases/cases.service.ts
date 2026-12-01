import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { assertOwnerOrCrm } from '../../common/auth/assert-owner.js';
import { paginate } from '../../common/dto/pagination.dto.js';
import { isCrmStaff } from '../../common/constants/roles.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { nextYearlyCode } from '../../common/utils/yearly-code.js';
import { CaseChoiceTrack, CaseStage, Prisma, Role, ServiceType } from '../../prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AdmissionsService } from '../admissions/admissions.service.js';
import { CLIENT_CONTRACT_SELECT, toClientContract } from '../contracts/client-contract.select.js';
import { CLIENT_PAYMENT_SELECT, toClientPayment } from '../payments/client-payment.select.js';
import { caseLine, mainLineForward } from './case-flow.js';
import { CASE_STAGE_LABELS } from './case-stage-labels.js';
import type { AssignCaseDto } from './dto/assign-case.dto.js';
import type { CreateCaseDto } from './dto/create-case.dto.js';
import type { OpenExtraSchoolDto } from './dto/open-extra-school.dto.js';
import type { StepBackCaseDto } from './dto/step-back-case.dto.js';
import type { QueryCasesDto } from './dto/query-cases.dto.js';
import type { TransitionCaseDto } from './dto/transition-case.dto.js';
import { type StagePlanInput, allowedStaffTargets, backTarget, stagePlan } from './stage-plan.js';
import {
  type NormalisedChoice,
  type UniversityChoiceInput,
  normaliseChoices,
  primaryChoice,
} from './university-choice.rules.js';

/** Either the app-wide `PrismaService` or an interactive `$transaction` callback client. */
type Db = PrismaService | Prisma.TransactionClient;

/**
 * What `create`/`createWithin` actually need. Same shape as `CreateCaseDto`,
 * with the school list widened so in-process callers (`ClientsService`) can
 * hand over rows they have already normalised.
 */
export type CreateCaseInput = Omit<CreateCaseDto, 'universityChoices'> & {
  universityChoices?: readonly UniversityChoiceInput[];
};

/** Same widening for the replace endpoint's body. */
export type ReplaceUniversityChoicesInput = {
  universityChoices: readonly UniversityChoiceInput[];
};


/** Everything a screen needs to name a chosen school, in preference order. */
const CHOICE_INCLUDE = {
  orderBy: { sortOrder: 'asc' },
  include: {
    university: { select: { id: true, nameMn: true, nameEn: true, slug: true } },
    program: { select: { id: true, nameMn: true, nameKo: true, level: true } },
  },
} satisfies Prisma.Case$universityChoicesArgs;

/**
 * `universityId` is the one-school shorthand every existing caller sends; a
 * `universityChoices` list, when given, is the whole answer and replaces it.
 */
function choiceInputs(dto: CreateCaseInput): readonly UniversityChoiceInput[] {
  if (dto.universityChoices && dto.universityChoices.length > 0) return dto.universityChoices;
  return dto.universityId ? [{ universityId: dto.universityId, programId: dto.programId ?? null }] : [];
}

@Injectable()
export class CasesService {
  private readonly logger = new Logger(CasesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly admissions: AdmissionsService,
  ) {}

  async create(dto: CreateCaseInput) {
    const created = await this.createWithin(this.prisma, dto);
    // Outside `createWithin` so it also runs for the transactional callers,
    // after their transaction has committed.
    if (created.intakeId) await this.admissions.applyDeadlineToCase(created.id);
    return created;
  }

  /**
   * Same as `create`, but inside a caller's transaction — registering a client
   * opens their first case in one atomic step (1B-14).
   *
   * The intake is validated before anything is written: until 1H, `intakeId`
   * went into the row unchecked, so a case could point at another school's
   * round, at the wrong level, or at one that closed months ago.
   */
  async createWithin(db: Db, dto: CreateCaseInput) {
    const choices = normaliseChoices(dto.serviceType, choiceInputs(dto));
    await this.assertChoicesExist(db, choices);
    const primary = primaryChoice(choices);

    if (dto.intakeId) {
      // The programme goes in too: one on its own calendar is judged against
      // its override, not against the round everybody else runs to (§3.2).
      await this.admissions.assertSelectable(
        dto.intakeId,
        primary?.universityId,
        dto.serviceType,
        undefined,
        primary?.programId,
      );
    }

    return db.case.create({
      data: {
        code: await this.generateCode(db),
        userId: dto.userId,
        serviceType: dto.serviceType,
        // The first preference is mirrored onto the case so every screen and
        // query that only ever needs "the school" keeps working unchanged.
        universityId: primary?.universityId,
        programId: primary?.programId ?? undefined,
        intakeId: dto.intakeId,
        universityChoices: choices.length > 0 ? { create: choices } : undefined,
      },
    });
  }

  /**
   * Replaces a case's school list (§5.1). Staff change their minds after the
   * contract is drafted — a school stops taking Mongolian students, a second
   * choice becomes the first — and the list is the one part of a case that is
   * meant to move, so it is a whole-list write rather than per-row edits.
   */
  async replaceUniversityChoices(id: string, dto: ReplaceUniversityChoicesInput) {
    const found = await this.getOrThrow(id);
    const choices = normaliseChoices(found.serviceType, dto.universityChoices);
    await this.assertChoicesExist(this.prisma, choices);
    const primary = primaryChoice(choices);

    // A case whose first choice moved has nothing to say about the old school's
    // round, so the intake is dropped and re-picked on the admissions screen.
    const universityChanged = (primary?.universityId ?? null) !== found.universityId;

    // Asked only while the school stayed put. Asking it first was the bug
    // (1N-13): `assertSelectable` throws on an intake belonging to another
    // school, which is precisely the case the line above exists to handle — so
    // moving the first choice always 400'd instead of dropping the intake.
    if (found.intakeId && primary && !universityChanged) {
      await this.admissions.assertSelectable(
        found.intakeId,
        primary.universityId,
        found.serviceType,
        undefined,
        primary.programId,
      );
    }

    await this.prisma.$transaction([
      this.prisma.caseUniversityChoice.deleteMany({ where: { caseId: id } }),
      ...(choices.length > 0
        ? [this.prisma.caseUniversityChoice.createMany({ data: choices.map((choice) => ({ ...choice, caseId: id })) })]
        : []),
      this.prisma.case.update({
        where: { id },
        data: {
          universityId: primary?.universityId ?? null,
          programId: primary?.programId ?? null,
          ...(universityChanged ? { intakeId: null } : {}),
        },
      }),
    ]);

    return this.prisma.case.findUnique({
      where: { id },
      include: {
        university: { select: { id: true, nameMn: true, nameEn: true } },
        universityChoices: CHOICE_INCLUDE,
      },
    });
  }

  /**
   * The FKs are `Restrict`/`SetNull`, so an unknown id would surface as a
   * Prisma error rather than a sentence staff can act on.
   */
  private async assertChoicesExist(db: Db, choices: readonly NormalisedChoice[]): Promise<void> {
    if (choices.length === 0) return;

    const [universities, programs] = await Promise.all([
      db.university.findMany({
        where: { id: { in: choices.map((choice) => choice.universityId) } },
        select: { id: true },
      }),
      db.universityProgram.findMany({
        where: { id: { in: choices.map((choice) => choice.programId).filter((id) => id !== null) } },
        select: { id: true, universityId: true },
      }),
    ]);

    if (universities.length !== choices.length) throw new BadRequestException('Сонгосон сургууль олдсонгүй');

    const programUniversity = new Map(programs.map((program) => [program.id, program.universityId]));
    for (const choice of choices) {
      if (!choice.programId) continue;
      const owner = programUniversity.get(choice.programId);
      if (owner !== choice.universityId) {
        throw new BadRequestException('Сонгосон хөтөлбөр тухайн сургуулийнх биш байна');
      }
    }
  }

  /** A logged-in user's own cases (1C-17) — there's no lead-conversion UI yet to link from, so this is the entry point. */
  async findMine(userId: string) {
    return this.prisma.case.findMany({
      where: { userId },
      include: {
        university: { select: { id: true, nameMn: true, nameEn: true } },
        universityChoices: CHOICE_INCLUDE,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findAllStaff(query: QueryCasesDto) {
    const where = this.buildWhere(query);
    const [items, total] = await Promise.all([
      this.prisma.case.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true } },
          university: { select: { id: true, nameMn: true, nameEn: true } },
          universityChoices: CHOICE_INCLUDE,
        },
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.case.count({ where }),
    ]);
    return paginate(items, total, query.page, query.limit);
  }

  /**
   * The stages one case walks (§5). A GKS case's extra school is covered by the
   * GKS contract, so its line skips the money stages (`caseLine`).
   *
   * The client portal and the CRM client workspace both draw their stepper
   * from this, so "where is this person" reads the same on both sides.
   */
  journey(serviceType: ServiceType, covered = false): CaseStage[] {
    return caseLine(serviceType, covered);
  }

  /**
   * One case, for staff or for the client it belongs to. The client's copy is
   * narrowed: a case-scoped URL is reachable by its owner, so the same include
   * that gives staff `receiptPath` and `signedIp` would have handed them over
   * (1N-04).
   */
  async findOne(id: string, user: AuthenticatedUser) {
    const staff = isCrmStaff(user.role);
    const found = await this.getOrThrow(id, {
      // `client` lets a case-scoped URL resolve to the client workspace that
      // now owns these screens.
      user: { select: { id: true, name: true, email: true, client: { select: { id: true, code: true } } } },
      university: { select: { id: true, nameMn: true, nameEn: true } },
      universityChoices: CHOICE_INCLUDE,
      assignedConsultant: { select: { id: true, name: true } },
      assignedDocOfficer: { select: { id: true, name: true } },
      contract: staff ? true : { select: CLIENT_CONTRACT_SELECT },
      payments: { ...(staff ? {} : { select: CLIENT_PAYMENT_SELECT }), orderBy: { createdAt: 'desc' } },
      transitions: { orderBy: { createdAt: 'desc' }, take: 20, include: { actor: { select: { id: true, name: true } } } },
    });
    this.assertReadAccess(found, user);

    if (staff) return found;
    // `getOrThrow` takes a runtime include, so what came back is typed as the
    // bare row; the two relations the client's copy rewrites are read off it.
    const narrowed = found as {
      contract?: { pdfPath: string | null } | null;
      payments?: Parameters<typeof toClientPayment>[0][];
    };
    return {
      ...found,
      contract: narrowed.contract ? toClientContract(narrowed.contract) : null,
      // Already narrowed by the select; this is what adds the QR's own deadline
      // to it, so the client is never left guessing how long the code lives.
      payments: (narrowed.payments ?? []).map(toClientPayment),
    };
  }

  async assign(id: string, dto: AssignCaseDto) {
    await this.getOrThrow(id);

    if (dto.assignedConsultantId) {
      await this.assertActiveStaff(dto.assignedConsultantId, [Role.ADMIN, Role.CONSULTANT]);
    }
    if (dto.assignedDocOfficerId) {
      await this.assertActiveStaff(dto.assignedDocOfficerId, [Role.ADMIN, Role.DOC_OFFICER]);
    }

    return this.prisma.case.update({
      where: { id },
      data: {
        assignedConsultantId: dto.assignedConsultantId ?? null,
        assignedDocOfficerId: dto.assignedDocOfficerId ?? null,
      },
    });
  }

  private async assertActiveStaff(userId: string, allowedRoles: Role[]): Promise<void> {
    const user = await this.prisma.user.findFirst({ where: { id: userId, role: { in: allowedRoles }, isActive: true } });
    if (!user) throw new BadRequestException('Идэвхтэй, тохирох эрхтэй ажилтан олдсонгүй');
  }

  /**
   * Staff-triggered move (1C-03, 1G-31) — never a free-form `PATCH`.
   *
   * The allowed targets are exactly the buttons the process screen draws
   * ({@link stagePlan}): one step forward, a decision's outcomes, a jump over
   * steps nobody recorded (never over a payment), resume from a pause onto a
   * stage the case has been at (1N-06), and the exits. A jump writes one
   * `CaseTransition` per hop so the trail still says which steps were skipped.
   */
  async transition(id: string, dto: TransitionCaseDto, actor: AuthenticatedUser) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.CONSULTANT) {
      throw new ForbiddenException('Танд энэ шилжилтийг хийх эрх байхгүй');
    }
    const { found, input } = await this.planInput(id);
    const plan = stagePlan(input);
    const action = [...plan.primary, ...plan.skip, ...plan.exits].find((entry) => entry.toStage === dto.toStage);

    if (!action || !allowedStaffTargets(input).has(dto.toStage)) {
      if (plan.systemStep?.toStage === dto.toStage) {
        throw new BadRequestException('Энэ шилжилтийг зөвхөн систем автоматаар хийнэ (төлбөр/гэрээ баталгаажсанаар)');
      }
      throw new BadRequestException(
        `${CASE_STAGE_LABELS[found.stage]} төлөвөөс ${CASE_STAGE_LABELS[dto.toStage]} рүү шилжих боломжгүй`,
      );
    }
    const reason = dto.reason?.trim() || null;
    if (action.reasonRequired && !reason) {
      throw new BadRequestException(`«${action.label}» үйлдэлд шалтгаан заавал бичнэ үү`);
    }

    if (action.kind === 'SKIP') {
      const hops = mainLineForward(found.serviceType, found.stage, dto.toStage, input.covered) ?? [dto.toStage];
      await this.prisma.$transaction(async (tx) => {
        let fromStage = found.stage;
        for (const hop of hops) {
          const hopReason = hop === dto.toStage ? reason : `${reason ? `${reason} ` : ''}(алгассан шат)`;
          await this.writeTransition(tx, found.id, fromStage, hop, actor.id, hopReason);
          fromStage = hop;
        }
      });
    } else {
      await this.writeTransition(this.prisma, found.id, found.stage, dto.toStage, actor.id, reason);
    }
    return this.prisma.case.findUniqueOrThrow({ where: { id: found.id } });
  }

  /**
   * Undo the last move: back to the stage the case came from (1G-31). A wrong
   * click used to be permanent — the graph has no backward edges — so staff
   * parked cases at whatever stage was nearest. Never out of a payment or a
   * signature, nor out of a cancellation ({@link backTarget}).
   */
  async stepBack(id: string, dto: StepBackCaseDto, actor: AuthenticatedUser) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.CONSULTANT) {
      throw new ForbiddenException('Танд энэ шилжилтийг хийх эрх байхгүй');
    }
    const { found, input } = await this.planInput(id);
    const target = backTarget(input);
    if (!target) throw new BadRequestException('Энэ шатнаас буцаах боломжгүй');

    const reason = dto.reason?.trim();
    await this.writeTransition(this.prisma, found.id, found.stage, target, actor.id, `Буцаасан${reason ? `: ${reason}` : ''}`);
    return this.prisma.case.findUniqueOrThrow({ where: { id: found.id } });
  }

  /** What the process screen draws for one case. */
  async plan(id: string) {
    return stagePlan((await this.planInput(id)).input);
  }

  private async planInput(id: string): Promise<{ found: { id: string; stage: CaseStage; serviceType: ServiceType }; input: StagePlanInput }> {
    const found = await this.prisma.case.findUnique({
      where: { id },
      select: {
        id: true,
        stage: true,
        serviceType: true,
        parentCaseId: true,
        transitions: { orderBy: { createdAt: 'desc' }, select: { fromStage: true, toStage: true } },
        extraCases: { where: { stage: { not: CaseStage.CANCELLED } }, select: { id: true } },
      },
    });
    if (!found) throw new NotFoundException(`Үйлчилгээ ${id} олдсонгүй`);
    return {
      found,
      input: {
        serviceType: found.serviceType,
        stage: found.stage,
        covered: found.parentCaseId !== null,
        transitions: found.transitions,
        liveExtraCases: found.extraCases.length,
      },
    };
  }

  /**
   * Open the extra school a GKS contract covers (§3.11) as a case of its own.
   *
   * The office brokers a second school — usually a degree programme, sometimes
   * language prep — beside the scholarship, and the student may well leave for
   * it while the GKS application carries on. As a parallel `Application` on the
   * GKS case it could not reach a visa or a departure, so it is a case: same
   * person, its own stage line, no contract or payments (the GKS case carries
   * them), starting at `DOCUMENTS`. An application already opened for that
   * school on the GKS case moves over and becomes this case's primary one.
   */
  async openExtraSchool(id: string, dto: OpenExtraSchoolDto, actor: AuthenticatedUser) {
    const parent = await this.prisma.case.findUnique({
      where: { id },
      include: {
        universityChoices: { orderBy: { sortOrder: 'asc' } },
        extraCases: { where: { stage: { not: CaseStage.CANCELLED } }, select: { id: true } },
      },
    });
    if (!parent) throw new NotFoundException(`Үйлчилгээ ${id} олдсонгүй`);
    const plan = stagePlan({
      serviceType: parent.serviceType,
      stage: parent.stage,
      covered: parent.parentCaseId !== null,
      transitions: [],
      liveExtraCases: parent.extraCases.length,
    });
    if (parent.serviceType !== ServiceType.GKS_SCHOLARSHIP || parent.parentCaseId) {
      throw new BadRequestException('Нэмэлт сургуулийг зөвхөн GKS тэтгэлгийн хэрэг дээр нээнэ');
    }
    if (!plan.canOpenExtraSchool) {
      throw new BadRequestException(
        parent.extraCases.length > 0
          ? 'Энэ GKS хэрэгт нэмэлт сургуулийн хэрэг аль хэдийн нээгдсэн байна'
          : 'Урьдчилгаа төлөгдөөгүй эсвэл хаагдсан хэрэгт нэмэлт сургууль нээх боломжгүй',
      );
    }

    const regularChoice = parent.universityChoices.find((choice) => choice.track === CaseChoiceTrack.REGULAR);
    const universityId = dto.universityId ?? regularChoice?.universityId ?? null;
    const programId = dto.programId ?? (universityId === regularChoice?.universityId ? regularChoice?.programId : null) ?? null;
    const choices = universityId
      ? normaliseChoices(dto.serviceType, [
          { universityId, programId, major: dto.major ?? regularChoice?.major ?? null },
        ])
      : [];
    await this.assertChoicesExist(this.prisma, choices);

    const created = await this.prisma.$transaction(async (tx) => {
      const child = await tx.case.create({
        data: {
          code: await this.generateCode(tx),
          userId: parent.userId,
          serviceType: dto.serviceType,
          parentCaseId: parent.id,
          stage: CaseStage.DOCUMENTS,
          universityId,
          programId,
          assignedConsultantId: parent.assignedConsultantId,
          assignedDocOfficerId: parent.assignedDocOfficerId,
          universityChoices: choices.length > 0 ? { create: choices } : undefined,
        },
      });
      // The trail starts somewhere: a case that never had a contract of its
      // own is opened straight onto materials, and says whose contract it is.
      await tx.caseTransition.create({
        data: {
          caseId: child.id,
          fromStage: CaseStage.CONTRACT_DRAFT,
          toStage: CaseStage.DOCUMENTS,
          actorId: actor.id,
          reason: `${parent.code} GKS гэрээнд хамаарах нэмэлт сургууль`,
        },
      });

      // 1E-13 tracked this school as an application on the GKS case; it now
      // belongs to the case that will carry it to a visa.
      if (universityId) {
        const existing = await tx.application.findFirst({ where: { caseId: parent.id, universityId } });
        if (existing) {
          await tx.application.update({ where: { id: existing.id }, data: { caseId: child.id, isPrimary: true } });
        }
      }
      return child;
    });

    this.logger.log(`${parent.code}: нэмэлт сургуулийн хэрэг ${created.code} нээгдлээ`);
    return created;
  }

  /**
   * System-triggered move (1C-15) — `ContractsService`/`PaymentsService` call
   * this once their own condition is met; `actorId` is always null on the
   * resulting `CaseTransition`. Pass `db` as the enclosing `$transaction`
   * callback client so the case update commits atomically with the caller's.
   */
  async applySystemTransition(db: Db, caseId: string, toStage: CaseStage): Promise<void> {
    const found = await db.case.findUnique({ where: { id: caseId } });
    if (!found) throw new NotFoundException(`Үйлчилгээ ${caseId} олдсонгүй`);

    const rule = await db.caseFlowDefinition.findUnique({
      where: {
        serviceType_fromStage_toStage: { serviceType: found.serviceType, fromStage: found.stage, toStage },
      },
    });
    if (!rule?.isSystemOnly) {
      throw new BadRequestException(
        `${CASE_STAGE_LABELS[found.stage]} -> ${CASE_STAGE_LABELS[toStage]} системийн шилжилт биш эсвэл тодорхойлогдоогүй байна`,
      );
    }

    await this.writeTransition(db, caseId, found.stage, toStage, null, null);
  }

  /**
   * The system cancelling a case (1C-43) — today only a prepayment that never
   * came. `CANCELLED` is a staff edge, so neither {@link applySystemTransition}
   * (system-only targets) nor {@link transition} (an actor's role) fits; the edge
   * itself is still required. Throws a conflict when the case has moved off
   * `fromStage` since it was read — a payment landing mid-sweep wins.
   */
  async cancelBySystem(db: Db, caseId: string, fromStage: CaseStage, reason: string): Promise<void> {
    const found = await db.case.findUnique({ where: { id: caseId }, select: { serviceType: true } });
    if (!found) throw new NotFoundException(`Үйлчилгээ ${caseId} олдсонгүй`);

    const rule = await db.caseFlowDefinition.findUnique({
      where: {
        serviceType_fromStage_toStage: { serviceType: found.serviceType, fromStage, toStage: CaseStage.CANCELLED },
      },
      select: { id: true },
    });
    if (!rule) {
      throw new BadRequestException(`${CASE_STAGE_LABELS[fromStage]} төлөвөөс цуцлах шилжилт тодорхойлогдоогүй байна`);
    }

    await this.writeTransition(db, caseId, fromStage, CaseStage.CANCELLED, null, reason);
  }

  /**
   * Moves the case as a *consequence* of a downstream aggregate's own event —
   * an application submitted, an invitation received, a visa approved (1E/1F).
   *
   * The edge must exist in `CaseFlowDefinition`, but the actor's role is not
   * checked: the authority here is the event, not a staff click, and a document
   * officer recording a school's decision must not be blocked by the CRM roles
   * on that edge. Returns false (and logs) when the case is somewhere the edge
   * does not start from, so recording the fact never fails on the stage graph.
   */
  async applyDomainTransition(caseId: string, toStage: CaseStage, actorId: string | null, reason: string): Promise<boolean> {
    const found = await this.prisma.case.findUnique({ where: { id: caseId } });
    if (!found) throw new NotFoundException(`Үйлчилгээ ${caseId} олдсонгүй`);
    if (found.stage === toStage) return false;

    const rule = await this.prisma.caseFlowDefinition.findUnique({
      where: {
        serviceType_fromStage_toStage: { serviceType: found.serviceType, fromStage: found.stage, toStage },
      },
    });
    if (rule) {
      await this.writeTransition(this.prisma, caseId, found.stage, toStage, actorId, reason);
      return true;
    }

    // No single edge, but the target may still be ahead on the main line — a
    // step nobody recorded (an invitation with no school invoice in front of
    // it) is otherwise fatal: the case stops moving, and the balance invoice is
    // refused for a stage it never reached (1N-27). Walk the gap instead, one
    // `CaseTransition` per hop, so the trail says which steps were skipped.
    const hops = mainLineForward(found.serviceType, found.stage, toStage, found.parentCaseId !== null);
    if (!hops) {
      this.logger.warn(`${found.code}: ${found.stage} -> ${toStage} шилжилт урсгалд алга — үе шат хөдөлгөөгүй үлдлээ`);
      return false;
    }

    this.logger.warn(`${found.code}: ${found.stage} -> ${toStage} — ${hops.length - 1} алгассан шатыг нөхөж бичлээ`);
    await this.prisma.$transaction(async (tx) => {
      let fromStage = found.stage;
      for (const hop of hops) {
        // Only the hop the caller asked for carries their plain reason; the
        // ones in front of it are marked, so a report reading the trail can
        // tell a recorded step from one the system filled in.
        const hopReason = hop === toStage ? reason : `${reason} (алгассан шат)`;
        await this.writeTransition(tx, caseId, fromStage, hop, actorId, hopReason);
        fromStage = hop;
      }
    });
    return true;
  }

  /**
   * The stage and its trail entry are one fact, so they are one transaction —
   * under `Promise.all` a failed `caseTransition.create` left the case standing
   * somewhere with no record of how it got there (1N-14).
   *
   * The update is conditional on the stage we read, so two staff clicking the
   * same button do not both apply: the loser matches no row and is told to
   * reload rather than writing a second transition out of a stage the case has
   * already left.
   */
  private async writeTransition(
    db: Db,
    caseId: string,
    fromStage: CaseStage,
    toStage: CaseStage,
    actorId: string | null,
    reason?: string | null,
  ): Promise<void> {
    const write = async (tx: Db) => {
      const claimed = await tx.case.updateMany({ where: { id: caseId, stage: fromStage }, data: { stage: toStage } });
      if (claimed.count === 0) {
        throw new ConflictException('Үйлчилгээний төлөв энэ хооронд өөрчлөгдсөн байна — хуудсаа сэргээгээд дахин оролдоно уу');
      }
      await tx.caseTransition.create({ data: { caseId, fromStage, toStage, actorId, reason: reason ?? null } });
    };

    // A payment or a contract signing is already inside its own transaction and
    // hands it over as `db`; only a standalone move opens one.
    if (db === this.prisma) {
      await this.prisma.$transaction(write);
      return;
    }
    await write(db);
  }

  private assertReadAccess(found: { userId: string }, user: AuthenticatedUser): void {
    assertOwnerOrCrm(found.userId, user, 'Энэ үйлчилгээнд хандах эрхгүй байна');
  }

  private async getOrThrow(id: string, include?: Prisma.CaseInclude) {
    const found = await this.prisma.case.findUnique({ where: { id }, include });
    if (!found) throw new NotFoundException(`Үйлчилгээ ${id} олдсонгүй`);
    return found;
  }

  private buildWhere(query: QueryCasesDto): Prisma.CaseWhereInput {
    const where: Prisma.CaseWhereInput = {};
    if (query.q) {
      where.OR = [
        { code: { contains: query.q, mode: 'insensitive' } },
        { user: { OR: [{ name: { contains: query.q, mode: 'insensitive' } }, { email: { contains: query.q, mode: 'insensitive' } }] } },
      ];
    }
    if (query.stage) where.stage = query.stage;
    if (query.serviceType) where.serviceType = query.serviceType;
    if (query.assignedConsultantId) where.assignedConsultantId = query.assignedConsultantId;
    if (query.assignedDocOfficerId) where.assignedDocOfficerId = query.assignedDocOfficerId;
    return where;
  }

  /** `GKS-2026-0007` (§5). */
  private generateCode(db: Db): Promise<string> {
    return nextYearlyCode('GKS', async (stem) =>
      (
        await db.case.findFirst({
          where: { code: { startsWith: stem } },
          orderBy: { code: 'desc' },
          select: { code: true },
        })
      )?.code ?? null,
    );
  }
}
