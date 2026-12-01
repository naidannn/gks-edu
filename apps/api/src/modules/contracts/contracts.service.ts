import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { assertOwnerOrCrm } from '../../common/auth/assert-owner.js';
import { paginate } from '../../common/dto/pagination.dto.js';
import { OTP_TTL_MINUTES, OtpService } from '../../otp/otp.service.js';
import { StorageService } from '../../storage/storage.service.js';
import { isCrmStaff } from '../../common/constants/roles.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import type { DecimalLike } from '../../common/utils/decimal.js';
import {
  BalanceTrigger,
  CaseStage,
  ContractStatus,
  ContractType,
  NotificationEvent,
  type PrepaymentMode,
  type Prisma,
  type ServiceType,
} from '../../prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CasesService } from '../cases/cases.service.js';
import { EmailService } from '../notifications/email.service.js';
import { contractSignOtpEmail } from '../notifications/email/transactional.js';
import { SERVICE_TYPE_LABELS } from '../notifications/notification-labels.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SlackService } from '../notifications/slack.service.js';
import { PricingService } from '../pricing/pricing.service.js';
import { amountInWordsMnCapitalized } from './amount-words.util.js';
import { CLIENT_CONTRACT_SELECT, toClientContract } from './client-contract.select.js';
import { ContractPdfService } from './contract-pdf.service.js';
import { buildContractAppendix } from './contract-appendix.js';
import {
  buildCollateralContract,
  collateralNumberPrefix,
  nextCollateralNumber,
  parseCollateralAssets,
} from './collateral-contract.document.js';
import { formatOfficeDateIso, formatOfficeDateSlash, officeDateParts, officeYearBounds } from './office-date.js';
import { ADULT_AGE, ageOn } from '../clients/dto/client-fields.js';
import {
  type ContractUniversityChoice,
  formatAmount,
  formatAmountExact,
  renderContractBody,
  universityNames,
} from './contract-template.util.js';
import type { CreateContractDto } from './dto/create-contract.dto.js';
import type { CreateContractTemplateDto } from './dto/create-contract-template.dto.js';
import type { QueryContractsDto } from './dto/query-contracts.dto.js';
import type { RegisterPhysicalContractDto } from './dto/register-physical-contract.dto.js';
import type { UpsertCollateralContractDto } from './dto/upsert-collateral-contract.dto.js';


/**
 * One title for every service, the way the office's signed Word contract
 * (`geree.docx`) heads the page — §1.1 of
 * the body already names the programmes the contract covers.
 */
export const CONTRACT_TITLE = 'СУРГАЛТ ЗУУЧЛАЛЫН ГЭРЭЭ';
export const CONTRACT_SUBTITLE = 'EDUCATIONAL MEDIATION AGREEMENT';
/** `СГ` = "сургалт, зуучлал"; the sequence restarts every calendar year. */
const CONTRACT_NUMBER_PREFIX = 'СГ';

/**
 * §2.2 names the moment the balance falls due, and that moment is service
 * configuration (`ServicePricing.balanceTrigger`), never a constant — regular
 * brokerage bills after the visa, a GKS case after the scholarship result
 * (`gksedu.md` §9).
 */
export const BALANCE_CONDITION: Record<BalanceTrigger, string> = {
  [BalanceTrigger.AFTER_VISA_APPROVED]:
    'Зуучлуулагчид БНСУ-ын зохих төрлийн виз олгогдсоны дараа Зуучлагч тал энэ талаар Зуучлуулагчид боломжит богино хугацаанд мэдэгдэх бөгөөд үүний үндсэн дээр Зуучлуулагч нь үлдэгдэл төлбөрийг төлнө',
  [BalanceTrigger.AFTER_SCHOLARSHIP_RESULT]:
    'БНСУ-ын Засгийн газрын тэтгэлэгт хөтөлбөрийн албан ёсны үр дүн зарлагдаж, Зуучлуулагч тэтгэлэгт тэнцсэн тухай мэдэгдэл ирмэгц Зуучлагч тал энэ талаар Зуучлуулагчид боломжит богино хугацаанд мэдэгдэх бөгөөд үүний үндсэн дээр Зуучлуулагч нь үлдэгдэл төлбөрийг төлнө',
};

/**
 * The statuses whose body is still only a draft on our side — nobody has put a
 * name to it, so correcting the client record may still correct it (1C-30).
 * From `SIGNED` on, the text is what two people agreed to.
 */
const REWRITABLE_STATUSES: ContractStatus[] = [ContractStatus.DRAFT, ContractStatus.SENT];

/**
 * The states a signature can still be added from (1N-12).
 *
 * The guards used to reject only `SIGNED`, which let `ACTIVE`, `COMPLETED` and
 * `TERMINATED` through: re-posting a paper contract overwrote the scan and
 * uploaded a fresh PDF before the stage move failed, and pressing "I agree" on
 * a live contract mailed a new OTP for something already signed.
 */
const PRE_SIGNATURE_STATUSES: ContractStatus[] = [ContractStatus.DRAFT, ContractStatus.SENT];

/** How many times a contract number collision is worth retrying before giving up. */
const NUMBER_ATTEMPTS = 5;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';
}

/**
 * The electronic route is only walkable by an account with an address (1C-41).
 *
 * A client the office registered without an email has no `User.email`, so the
 * signing code has nowhere to go and the "Зөвшөөрч байна" button on their side
 * would answer with an error — if they could reach it at all. Refusing at issue
 * time says so while the office is still standing in front of the choice.
 */
function assertSignableElectronically(email: string | null | undefined): void {
  if (email) return;
  throw new BadRequestException(
    'Энэ бүртгэлд имэйл хаяг алга — цахим гэрээг баталгаажуулах код илгээх газаргүй тул биет гэрээ үүсгэнэ үү',
  );
}

/** What a client edit did to that client's contracts (1C-30). */
export interface ContractSyncResult {
  /** Unsigned contracts re-rendered with the corrected details. */
  refreshed: number;
  /** Signed contracts left untouched — they are reissued by hand, if at all. */
  locked: number;
}

@Injectable()
export class ContractsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cases: CasesService,
    private readonly pricing: PricingService,
    private readonly pdf: ContractPdfService,
    private readonly storage: StorageService,
    private readonly otp: OtpService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
    private readonly slack: SlackService,
  ) {}

  // ─── Templates (1C-06) ────────────────────────────────────────────────────

  async listTemplates(serviceType?: ServiceType) {
    return this.prisma.contractTemplate.findMany({
      where: serviceType ? { serviceType } : undefined,
      orderBy: [{ serviceType: 'asc' }, { version: 'desc' }],
    });
  }

  async createTemplate(dto: CreateContractTemplateDto) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.contractTemplate.findFirst({
        where: { serviceType: dto.serviceType, isActive: true },
      });
      if (current) {
        await tx.contractTemplate.update({ where: { id: current.id }, data: { isActive: false } });
      }
      return tx.contractTemplate.create({
        data: { serviceType: dto.serviceType, bodyMn: dto.bodyMn, version: (current?.version ?? 0) + 1, isActive: true },
      });
    });
  }

  // ─── Issuing a contract (1C-05, 1C-06) ────────────────────────────────────

  async createForCase(dto: CreateContractDto) {
    const gksCase = await this.prisma.case.findUnique({
      where: { id: dto.caseId },
      include: {
        user: { include: { client: true } },
        university: true,
        contract: true,
        universityChoices: {
          orderBy: { sortOrder: 'asc' },
          select: { track: true, university: { select: { nameMn: true } } },
        },
      },
    });
    if (!gksCase) throw new NotFoundException(`Үйлчилгээ ${dto.caseId} олдсонгүй`);
    if (gksCase.contract) throw new BadRequestException('Энэ үйлчилгээнд аль хэдийн гэрээ үүссэн байна');
    if (gksCase.stage !== CaseStage.CONTRACT_DRAFT) {
      throw new BadRequestException('Гэрээг зөвхөн CONTRACT_DRAFT шатанд үүсгэнэ');
    }

    const [pricing, template] = await Promise.all([
      this.pricing.getActive(gksCase.serviceType),
      this.activeTemplate(gksCase.serviceType),
    ]);
    if (!template) throw new NotFoundException(`${gksCase.serviceType} үйлчилгээнд идэвхтэй гэрээний загвар алга байна`);

    // Nothing signs an electronic contract but a code mailed to the account
    // (1C-33), so issuing one to an address-less account is a dead end the
    // office only discovers days later (1C-41).
    if (dto.type === ContractType.ELECTRONIC) assertSignableElectronically(gksCase.user.email);

    // The client record is where the contract's legal identity lives (1B-14):
    // full name, register number, and the guardian who signs for a minor.
    const client = gksCase.user.client;
    const signedForByGuardian = Boolean(client && ageOn(client.birthDate) < ADULT_AGE);

    const contractDate = new Date();
    const bodyMn = renderContractBody(
      template.bodyMn,
      contractTokens({
        user: gksCase.user,
        client,
        signedForByGuardian,
        contractDate,
        universityChoices: gksCase.universityChoices,
        universityFallback: gksCase.university?.nameMn ?? null,
        money: pricing,
      }),
    );

    const contract = await this.createNumbered(contractDate, {
      caseId: gksCase.id,
      userId: gksCase.userId,
      type: dto.type,
      status: dto.type === ContractType.ELECTRONIC ? ContractStatus.SENT : ContractStatus.DRAFT,
      // An electronic contract is issued already sent — it is waiting for the
      // client, not for us — so the timestamp is written with the status
      // rather than left null under it.
      sentAt: dto.type === ContractType.ELECTRONIC ? contractDate : null,
      templateId: template.id,
      totalAmountSnapshot: pricing.totalAmount,
      prepaymentModeSnapshot: pricing.prepaymentMode,
      prepaymentValueSnapshot: pricing.prepaymentValue,
      balanceTriggerSnapshot: pricing.balanceTrigger,
      refundPolicy: {},
      bodyMn,
    });

    // The electronic route runs on the client, so the client has to be told it
    // has started — until 1C-41 the office pressed the button and nobody
    // anywhere heard about it. A paper contract is signed at the desk, so it
    // announces itself.
    if (contract.type === ContractType.ELECTRONIC) {
      await this.announceReady(contract, gksCase.serviceType, gksCase.code);
    }

    return contract;
  }

  /**
   * "Гэрээ тань бэлэн боллоо" — §16 `CONTRACT_READY` (1C-41).
   *
   * Sent when an electronic contract starts waiting for its signature: at
   * issue, when a paper contract is moved onto the electronic route, and when
   * staff press "Сануулга илгээх" on one nobody has signed.
   */
  private async announceReady(
    contract: { id: string; userId: string; caseId: string; number: string; totalAmountSnapshot: DecimalLike },
    serviceType: ServiceType,
    caseCode: string,
  ): Promise<void> {
    await this.notifications.dispatch({
      event: NotificationEvent.CONTRACT_READY,
      userIds: [contract.userId],
      caseId: contract.caseId,
      context: {
        caseId: contract.caseId,
        caseCode,
        contractNumber: contract.number,
        serviceName: SERVICE_TYPE_LABELS[serviceType],
        totalAmount: formatAmount(contract.totalAmountSnapshot),
      },
    });
  }

  /**
   * Nudge a client whose electronic contract is still unsigned (1C-41).
   *
   * The same notification the issue sends, on demand: before this the office
   * could see the ball was with the client and had no way to pass it back.
   */
  async remind(id: string) {
    const contract = await this.getOrThrow(id);
    this.assertElectronicSendable(contract);

    const kase = await this.prisma.case.findUniqueOrThrow({
      where: { id: contract.caseId },
      select: { code: true, serviceType: true, user: { select: { email: true } } },
    });
    assertSignableElectronically(kase.user.email);

    await this.announceReady(contract, kase.serviceType, kase.code);
    return { sent: true, email: kase.user.email };
  }

  /** The template a new contract of this service is issued from — the one lookup `MeService` also asks before it opens a case. */
  activeTemplate(serviceType: ServiceType) {
    return this.prisma.contractTemplate.findFirst({
      where: { serviceType, isActive: true },
      orderBy: { version: 'desc' },
    });
  }

  /**
   * Issues the contract, retrying its number on a collision.
   *
   * Two consultants pressing "Гэрээ үүсгэх" in the same second both read the
   * same count, so the number is settled by the unique index rather than by the
   * read in front of it: the loser simply takes the next one (1N-11).
   */
  private async createNumbered(on: Date, data: Omit<Prisma.ContractUncheckedCreateInput, 'number'>) {
    for (let attempt = 0; attempt < NUMBER_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.contract.create({ data: { ...data, number: await this.nextContractNumber(on, attempt) } });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new ConflictException('Гэрээний дугаар олгох гэж байгаад зөрчилдлөө — дахин оролдоно уу');
  }

  /**
   * Re-renders every contract of a user that nobody has signed yet (1C-30).
   *
   * The body is a snapshot taken when the contract was issued, so a register
   * number typed wrong at registration stays wrong on the draft long after the
   * client record is corrected — which is exactly the paper the office then
   * prints. Correcting the client corrects the drafts with it.
   *
   * What it deliberately does not touch: the money, the contract number and the
   * issue date, all read back from the contract's own snapshot; and any
   * contract already signed — that one is a legal record of what two people
   * agreed to, and it is reissued by hand, not rewritten behind their backs.
   */
  async refreshUnsignedForUser(userId: string): Promise<ContractSyncResult> {
    const contracts = await this.prisma.contract.findMany({
      where: { userId },
      include: {
        template: true,
        case: {
          include: {
            user: { include: { client: true } },
            university: true,
            universityChoices: {
              orderBy: { sortOrder: 'asc' },
              select: { track: true, university: { select: { nameMn: true } } },
            },
          },
        },
      },
    });

    const result: ContractSyncResult = { refreshed: 0, locked: 0 };

    for (const contract of contracts) {
      // A contract issued before `templateId` was recorded falls back to the
      // service's active template — the same text it would be reissued from.
      const template = contract.template ?? (await this.activeTemplate(contract.case.serviceType));
      if (!template) continue;

      const client = contract.case.user.client;
      const bodyMn = renderContractBody(
        template.bodyMn,
        contractTokens({
          user: contract.case.user,
          client,
          signedForByGuardian: Boolean(client && ageOn(client.birthDate) < ADULT_AGE),
          contractDate: contract.createdAt,
          universityChoices: contract.case.universityChoices,
          universityFallback: contract.case.university?.nameMn ?? null,
          money: {
            totalAmount: contract.totalAmountSnapshot,
            prepaymentMode: contract.prepaymentModeSnapshot,
            prepaymentValue: contract.prepaymentValueSnapshot,
            balanceTrigger: contract.balanceTriggerSnapshot,
          },
        }),
      );

      // Nothing the contract says changed — a signed contract is only worth
      // warning about when the correction would actually have reached it.
      if (bodyMn === contract.bodyMn) continue;

      if (!REWRITABLE_STATUSES.includes(contract.status)) {
        result.locked += 1;
        continue;
      }

      await this.prisma.contract.update({ where: { id: contract.id }, data: { bodyMn } });
      result.refreshed += 1;
    }

    return result;
  }

  // ─── Reading ───────────────────────────────────────────────────────────────

  async findAllStaff(query: QueryContractsDto) {
    const where: Prisma.ContractWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.type) where.type = query.type;
    if (query.q) {
      where.OR = [
        { case: { code: { contains: query.q, mode: 'insensitive' } } },
        { user: { OR: [{ name: { contains: query.q, mode: 'insensitive' } }, { email: { contains: query.q, mode: 'insensitive' } }] } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.contract.findMany({
        where,
        include: { user: { select: { id: true, name: true, email: true } }, case: { select: { id: true, code: true, serviceType: true } } },
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.contract.count({ where }),
    ]);
    return paginate(items, total, query.page, query.limit);
  }

  async stats() {
    const [total, groups] = await Promise.all([
      this.prisma.contract.count(),
      this.prisma.contract.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      total,
      byStatus: Object.fromEntries(groups.map((group) => [group.status, group._count._all])),
    };
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const contract = await this.getOrThrow(id);
    this.assertAccess(contract, user);
    if (isCrmStaff(user.role)) return contract;

    // The client's own copy: the text and the money, without the office's audit
    // trail (`signedIp`) or its storage paths (1N-04).
    const own = await this.prisma.contract.findUniqueOrThrow({ where: { id }, select: CLIENT_CONTRACT_SELECT });
    return toClientContract(own);
  }

  async downloadUrl(id: string, user: AuthenticatedUser) {
    const contract = await this.getOrThrow(id);
    this.assertAccess(contract, user);
    if (!contract.pdfPath) throw new BadRequestException('Гэрээний PDF хараахан үүсээгүй байна');
    const { token } = this.storage.sign(contract.pdfPath);
    return { downloadUrl: `/api/v1/files/${token}` };
  }

  /**
   * The scan of the signed paper contract (1C-36) — staff only.
   *
   * It was write-only until now: `registerPhysical` filed it and no route ever
   * handed it back, so the one piece of evidence the physical route produces
   * could not be looked at again. It stays off the client's payload, which
   * carries the rendered PDF and none of the office's storage paths (1N-04).
   */
  async scanUrl(id: string) {
    const contract = await this.getOrThrow(id);
    if (!contract.physicalScanPath) {
      throw new BadRequestException('Энэ гэрээнд гарын үсэгтэй скан хавсрагдаагүй байна');
    }
    const { token } = this.storage.sign(contract.physicalScanPath);
    return { downloadUrl: `/api/v1/files/${token}` };
  }

  /**
   * The paper copy (1C-25). A physical contract is signed with a pen, so the
   * office needs the sheet *before* there is anything to scan back in, and
   * `pdfPath` is only written once a contract is signed. This renders the body
   * frozen at issue through the same `ContractPdfService` the archived copy
   * goes through, and stores nothing — the file worth keeping is the scan.
   *
   * The e-signature audit line is carried only by a signed electronic
   * contract: an unsigned one prints blank signature lines to sign on, and a
   * physical one was signed by hand, so stamping it "цахимаар баталгаажсан"
   * would be a lie on paper.
   */
  async renderPrintable(id: string): Promise<{ buffer: Buffer; filename: string }> {
    const contract = await this.getOrThrow(id);
    const isESigned = contract.type === ContractType.ELECTRONIC && Boolean(contract.signedAt);

    const buffer = await this.pdf.render({
      title: CONTRACT_TITLE,
      subtitle: CONTRACT_SUBTITLE,
      number: contract.number,
      contractDate: contract.createdAt,
      bodyMn: contract.bodyMn,
      signedAt: isESigned ? contract.signedAt : null,
      signedIp: isESigned ? contract.signedIp : null,
    });

    return { buffer, filename: `Гэрээ-${contract.number.replace(/\//g, '-')}.pdf` };
  }

  /**
   * Хавсралт №1 — the key-terms memo the client ticks and signs beside the
   * contract (1C-45). The money is the contract's snapshot and the people
   * are today's client record, the same split the contract body uses.
   */
  async renderAppendix(id: string): Promise<{ buffer: Buffer; filename: string }> {
    const contract = await this.prisma.contract.findUnique({
      where: { id },
      include: { user: { select: { name: true, client: true } } },
    });
    if (!contract) throw new NotFoundException(`Гэрээ ${id} олдсонгүй`);

    const client = contract.user.client;
    const buffer = await this.pdf.renderSheet(
      buildContractAppendix({
        contractNumber: contract.number,
        contractDate: contract.createdAt,
        money: {
          totalAmount: contract.totalAmountSnapshot,
          prepaymentMode: contract.prepaymentModeSnapshot,
          prepaymentValue: contract.prepaymentValueSnapshot,
        },
        client,
        fallbackName: contract.user.name,
        signedForByGuardian: Boolean(client && ageOn(client.birthDate) < ADULT_AGE),
      }),
    );
    return { buffer, filename: `Гэрээ-${contract.number.replace(/\//g, '-')}-хавсралт-1.pdf` };
  }

  // ─── Electronic e-sign flow (1C-08) ────────────────────────────────────────

  /**
   * "I agree" — which sends the code that will sign the contract (1C-33).
   *
   * The code goes to the address on the account, never to one supplied with
   * the request: an address the signer types at signing time proves nothing
   * about who they are. The phone is not asked for either — it is already a
   * required field of the client record the contract is printed from.
   *
   * Order matters. The mail is sent before `acceptedAt` is written, so a
   * Resend outage leaves the client on the "agree" step with a readable error
   * rather than on the "enter the code" step with no code coming. And
   * `acceptedAt` records the *first* agreement: resending a code is not
   * agreeing again.
   */
  async accept(id: string, user: AuthenticatedUser) {
    const contract = await this.getOrThrow(id);
    this.assertOwner(contract, user);
    this.assertElectronicSendable(contract);

    const [account, kase] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: user.id }, select: { email: true, name: true } }),
      this.prisma.case.findUnique({ where: { id: contract.caseId }, select: { serviceType: true } }),
    ]);

    // A staff-registered client who never claimed a login has no address of
    // their own (1B-14), so there is nowhere to send a signature to.
    if (!account?.email) {
      throw new BadRequestException(
        'Таны бүртгэлд имэйл хаяг алга байна — код илгээх боломжгүй тул хариуцсан зөвлөхтэйгээ холбогдоно уу',
      );
    }

    const code = await this.otp.issue(id);
    await this.email.send(
      account.email,
      contractSignOtpEmail({
        name: account.name,
        code,
        contractNumber: contract.number,
        totalAmount: formatAmount(contract.totalAmountSnapshot),
        serviceName: kase ? SERVICE_TYPE_LABELS[kase.serviceType] : '—',
        minutes: OTP_TTL_MINUTES,
      }),
      'contract_sign_otp',
    );

    if (!contract.acceptedAt) {
      await this.prisma.contract.update({ where: { id }, data: { acceptedAt: new Date() } });
    }

    return { sent: true, email: account.email };
  }

  async verifyOtp(id: string, code: string, user: AuthenticatedUser, ip: string | undefined) {
    const contract = await this.getOrThrow(id);
    this.assertOwner(contract, user);
    this.assertElectronicSendable(contract);
    if (!contract.acceptedAt) throw new BadRequestException('Эхлээд гэрээний нөхцөлийг зөвшөөрч OTP код авна уу');

    const valid = await this.otp.verify(id, code);
    if (!valid) throw new BadRequestException('OTP код буруу эсвэл хугацаа дууссан байна');

    return this.finalizeSigning(contract, { signedAt: new Date(), signedIp: ip ?? null });
  }

  // ─── Correcting the route a contract is signed by (1C-39) ──────────────────

  /**
   * Switch an unsigned contract between "цахим" and "биет".
   *
   * The type is not a label on the contract, it is which of two flows finishes
   * it: an electronic one is signed by the client in their cabinet with an
   * emailed OTP, a paper one is printed, signed at the desk and registered by
   * staff with the scan. Picking the wrong button at issue time used to be
   * final — the office could not sign an electronic contract for a client who
   * had never claimed their login, and the scan form is only offered on a
   * physical one, so the case simply stopped at `CONTRACT_DRAFT`.
   *
   * Only before a signature: from `SIGNED` on, the route taken is a fact about
   * a document two people put their names to.
   */
  async changeType(id: string, type: ContractType) {
    const contract = await this.getOrThrow(id);
    if (!PRE_SIGNATURE_STATUSES.includes(contract.status)) {
      throw new BadRequestException('Гарын үсэг зурсан гэрээний төрлийг өөрчлөх боломжгүй');
    }
    if (contract.type === type) return contract;

    const kase = await this.prisma.case.findUniqueOrThrow({
      where: { id: contract.caseId },
      select: { code: true, serviceType: true, user: { select: { email: true } } },
    });
    if (type === ContractType.ELECTRONIC) assertSignableElectronically(kase.user.email);

    const now = new Date();
    // Acceptance belongs to the electronic route: leaving it behind would let
    // a client who pressed "Зөвшөөрч байна" walk straight into the OTP step of
    // a contract that is now signed on paper.
    const moved = await this.prisma.contract.update({
      where: { id },
      data: {
        type,
        status: type === ContractType.ELECTRONIC ? ContractStatus.SENT : ContractStatus.DRAFT,
        sentAt: type === ContractType.ELECTRONIC ? now : null,
        acceptedAt: null,
        otpVerifiedAt: null,
      },
    });

    // Moving onto the electronic route starts the same wait an issue does, so
    // it is announced the same way (1C-41).
    if (type === ContractType.ELECTRONIC) await this.announceReady(moved, kase.serviceType, kase.code);

    return moved;
  }

  // ─── Physical contract registration (1C-09) ────────────────────────────────

  async registerPhysical(id: string, dto: RegisterPhysicalContractDto, scanBuffer: Buffer) {
    const contract = await this.getOrThrow(id);
    if (contract.type !== ContractType.PHYSICAL) {
      throw new BadRequestException('Энэ endpoint зөвхөн PHYSICAL гэрээнд зориулагдсан');
    }
    // A paper contract is registered exactly once, out of DRAFT. Rejecting only
    // SIGNED let a second post overwrite the scan on a contract that was
    // already active, cancelled or finished (1N-12).
    if (contract.status !== ContractStatus.DRAFT) {
      throw new BadRequestException('Гэрээ аль хэдийн бүртгэгдсэн байна');
    }

    const { path } = await this.storage.upload({ caseId: contract.caseId, docCode: 'CONTRACT_SCAN', buffer: scanBuffer });

    // The scan is written with the signature, not before it: a stage move that
    // fails must not leave a scan on a contract nobody registered.
    return this.finalizeSigning(contract, { signedAt: new Date(dto.signedAt), signedIp: null }, { physicalScanPath: path });
  }

  // ─── Collateral contract (1C-10) ───────────────────────────────────────────

  async upsertCollateral(contractId: string, dto: UpsertCollateralContractDto, fileBuffer?: Buffer) {
    const contract = await this.getOrThrow(contractId);
    // Parsed before the upload, so a malformed table does not leave a stray file in storage.
    const data = collateralWriteData(dto);

    let filePath: string | undefined;
    if (fileBuffer) {
      const { path } = await this.storage.upload({ caseId: contract.caseId, docCode: 'COLLATERAL_CONTRACT', buffer: fileBuffer });
      filePath = path;
    }

    // The number is issued once, on the first save — a record from before
    // 1C-46 that has none gets one the next time it is saved — and never
    // changes after. The unique index settles a race: the loser takes the next.
    const kept = contract.collateralContract?.number ?? null;
    for (let attempt = 0; attempt < NUMBER_ATTEMPTS; attempt += 1) {
      const number = kept ?? (await this.nextCollateralNumber(new Date(), attempt));
      const write = { ...data, number, ...(filePath ? { filePath } : {}) };
      try {
        return await this.prisma.collateralContract.upsert({
          where: { contractId },
          create: { contractId, isSigned: false, ...write },
          update: write,
        });
      } catch (error) {
        if (kept || !isUniqueViolation(error)) throw error;
      }
    }
    throw new ConflictException('Барьцааны гэрээний дугаар олгох гэж байгаад зөрчилдлөө — дахин оролдоно уу');
  }

  /** `БГ/26/001` — the next pledge number in the office's current year. */
  private async nextCollateralNumber(on: Date, attempt: number): Promise<string> {
    const { year } = officeDateParts(on);
    const rows = await this.prisma.collateralContract.findMany({
      where: { number: { startsWith: collateralNumberPrefix(year) } },
      select: { number: true },
    });
    return nextCollateralNumber(year, rows.map((row) => row.number), attempt);
  }

  /** Signed link for the scan of the signed pledge contract (1C-46). */
  async collateralScanUrl(contractId: string) {
    const contract = await this.getOrThrow(contractId);
    const path = contract.collateralContract?.filePath;
    if (!path) throw new BadRequestException('Барьцааны гэрээний скан хавсрагдаагүй байна');
    const { token } = this.storage.sign(path);
    return { downloadUrl: `/api/v1/files/${token}` };
  }

  /**
   * The collateral contract as the office's Word form, filled from the record
   * (1C-46). Rendered on demand and never stored, like the paper contract
   * (1C-25): the copy worth keeping is the signed scan.
   */
  async renderCollateral(contractId: string): Promise<{ buffer: Buffer; filename: string }> {
    const contract = await this.getOrThrow(contractId);
    const collateral = contract.collateralContract;
    if (!collateral) throw new BadRequestException('Барьцааны гэрээний мэдээллийг эхлээд хадгална уу');

    const buffer = await this.pdf.renderSheet(
      buildCollateralContract({
        collateral,
        mainContract: { number: contract.number, date: contract.signedAt ?? contract.createdAt },
      }),
    );
    const name = collateral.number ? collateral.number.replace(/[\\/]/g, '-') : contract.number.replace(/\//g, '-');
    return { buffer, filename: `Барьцааны-гэрээ-${name}.pdf` };
  }

  // ─── Shared internals ───────────────────────────────────────────────────────

  /** Renders + stores the final PDF, marks the contract SIGNED, and advances the case (1C-15 groundwork). */
  private async finalizeSigning(
    contract: { id: string; caseId: string; bodyMn: string },
    signature: { signedAt: Date; signedIp: string | null },
    extra: Prisma.ContractUpdateInput = {},
  ) {
    const full = await this.prisma.contract.findUniqueOrThrow({ where: { id: contract.id }, include: { case: true } });
    const isESigned = full.type === ContractType.ELECTRONIC;

    const pdfBuffer = await this.pdf.render({
      title: CONTRACT_TITLE,
      subtitle: CONTRACT_SUBTITLE,
      number: full.number,
      contractDate: full.createdAt,
      bodyMn: full.bodyMn,
      // "Цахимаар баталгаажсан" is a statement about how this document was
      // signed, and the archived copy of a paper contract used to carry it
      // anyway — the office scanned a pen signature and filed a PDF claiming an
      // electronic one. `renderPrintable` already knew better (1C-36).
      signedAt: isESigned ? signature.signedAt : null,
      signedIp: isESigned ? signature.signedIp : null,
    });
    const { path: pdfPath } = await this.storage.upload({ caseId: contract.caseId, docCode: 'CONTRACT_PDF', buffer: pdfBuffer });

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.contract.update({
        where: { id: contract.id },
        data: {
          status: ContractStatus.SIGNED,
          signedAt: signature.signedAt,
          signedIp: signature.signedIp,
          otpVerifiedAt: isESigned ? signature.signedAt : null,
          pdfPath,
          ...extra,
        },
      });
      await this.cases.applySystemTransition(tx, contract.caseId, CaseStage.CONTRACT_SIGNED);
      return row;
    });

    // §16 "Гэрээ баталгаажсан" — outside the transaction so a queue hiccup
    // cannot roll back a signed contract (1G-02).
    await this.notifications.dispatch({
      event: NotificationEvent.CONTRACT_CONFIRMED,
      userIds: [full.case.userId],
      caseId: full.caseId,
      context: {
        caseId: full.caseId,
        caseCode: full.case.code,
        contractNumber: full.number,
        serviceName: SERVICE_TYPE_LABELS[full.case.serviceType],
      },
    });

    await this.slack.notify({
      topic: 'contracts',
      emoji: '✍️',
      title: 'Гэрээнд гарын үсэг зурагдлаа',
      fields: [
        { label: 'Гэрээний дугаар', value: full.number },
        { label: 'Үйлчилгээ', value: full.case.code },
        { label: 'Үйлчилгээ', value: SERVICE_TYPE_LABELS[full.case.serviceType] },
        { label: 'Хэлбэр', value: full.type === ContractType.ELECTRONIC ? 'Цахим' : 'Цаасан' },
      ],
      // The contract admin screen is a list, not a detail page — the case is
      // where the signed PDF is actually opened.
      link: { label: 'Үйлчилгээг нээх', path: `/admin/cases/${full.caseId}` },
    });

    return updated;
  }

  private assertElectronicSendable(contract: { type: ContractType; status: ContractStatus }): void {
    if (contract.type !== ContractType.ELECTRONIC) {
      throw new BadRequestException('Энэ endpoint зөвхөн ELECTRONIC гэрээнд зориулагдсан');
    }
    // Only a contract still waiting for its signature can take one. `ACTIVE`,
    // `COMPLETED` and `TERMINATED` used to fall through the `SIGNED` check, so
    // "I agree" on a live contract mailed a fresh OTP (1N-12).
    if (!PRE_SIGNATURE_STATUSES.includes(contract.status)) {
      throw new BadRequestException('Гэрээ аль хэдийн гарын үсэг зурагдсан байна');
    }
  }

  private assertOwner(contract: { userId: string }, user: AuthenticatedUser): void {
    if (contract.userId !== user.id) throw new ForbiddenException('Энэ гэрээ танд харьяалагдахгүй байна');
  }

  private assertAccess(contract: { userId: string }, user: AuthenticatedUser): void {
    assertOwnerOrCrm(contract.userId, user, 'Энэ гэрээнд хандах эрхгүй байна');
  }

  /**
   * `СГ/26/001` — the next free number in the current calendar year. The unique
   * index is the real guard: two consultants issuing a contract in the same
   * second both read the same count, and the loser simply takes the next one.
   */
  private async nextContractNumber(on: Date, attempt = 0): Promise<string> {
    // The office's year, not the server's: production runs UTC, so a contract
    // issued on the evening of 31 December was numbered into the year that had
    // just ended (1N-11).
    const { year } = officeDateParts(on);
    const { start, end } = officeYearBounds(year);
    const issued = await this.prisma.contract.count({ where: { createdAt: { gte: start, lt: end } } });
    const sequence = String(issued + 1 + attempt).padStart(3, '0');
    const candidate = `${CONTRACT_NUMBER_PREFIX}/${String(year).slice(-2)}/${sequence}`;

    const taken = await this.prisma.contract.findUnique({ where: { number: candidate }, select: { id: true } });
    return taken ? this.nextContractNumber(on, attempt + 1) : candidate;
  }

  private async getOrThrow(id: string) {
    const contract = await this.prisma.contract.findUnique({ where: { id }, include: { collateralContract: true } });
    if (!contract) throw new NotFoundException(`Гэрээ ${id} олдсонгүй`);
    return contract;
  }
}

// ─── Collateral record ──────────────────────────────────────────────────────

/**
 * What one save of the collateral form writes (1C-46). A field missing from
 * the body is left alone; a null clears it — the form sends every field, so a
 * value wiped on screen is wiped in the record too.
 */
type CollateralWrite = Omit<Prisma.CollateralContractUncheckedCreateInput, 'id' | 'contractId' | 'createdAt' | 'updatedAt'>;

export function collateralWriteData(dto: UpsertCollateralContractDto): CollateralWrite {
  const date = (value: string | null | undefined) => (value === undefined ? undefined : value === null ? null : new Date(value));
  const data: CollateralWrite = {
    isSigned: dto.isSigned,
    startDate: date(dto.startDate),
    endDate: date(dto.endDate),
    releasedAt: date(dto.releasedAt),
    pledgorLastName: dto.pledgorLastName,
    pledgorFirstName: dto.pledgorFirstName,
    pledgorRegister: dto.pledgorRegister,
    pledgorAddress: dto.pledgorAddress,
    pledgorPhone: dto.pledgorPhone,
    pledgorEmail: dto.pledgorEmail,
    securedAmount: dto.securedAmount,
    securedCurrency: dto.securedCurrency,
    pledgeCertificate: dto.pledgeCertificate,
    copies: dto.copies,
    assets: dto.assets === undefined ? undefined : (parseCollateralAssets(dto.assets) as unknown as Prisma.InputJsonValue),
  };
  if (data.endDate instanceof Date && data.startDate instanceof Date && data.endDate <= data.startDate) {
    throw new BadRequestException('Дуусах огноо эхлэх огнооноос хойш байх ёстой');
  }
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
}

// ─── Template data ──────────────────────────────────────────────────────────

type ContractClient = {
  lastName: string;
  firstName: string;
  registerNumber: string;
  birthDate: Date;
  phone: string;
  email: string | null;
  address: string | null;
  guardianLastName: string | null;
  guardianFirstName: string | null;
  guardianRegisterNumber: string | null;
  guardianRelation: string | null;
};

type ContractUser = { name: string | null; email: string | null; phone: string | null };

/**
 * Everything the contract says about the two people signing it. The client
 * record is where that legal identity lives (1B-14) — full name, register
 * number, and the guardian who signs for a minor. The `userName`/`guardian*`
 * tokens are kept for contract templates written before that Word file.
 */
export function partyTokens(user: ContractUser, client: ContractClient | null, byGuardian: boolean): Record<string, string> {
  const guardianName =
    byGuardian && client?.guardianLastName
      ? `${client.guardianLastName} ${client.guardianFirstName ?? ''}`.trim()
      : '—';

  return {
    userLastName: client?.lastName ?? '—',
    userFirstName: client?.firstName ?? (user.name ?? '—'),
    userShortName: client ? `${client.lastName.charAt(0)}.${client.firstName}` : (user.name ?? '—'),
    userRegister: client?.registerNumber ?? '—',
    userPhone: client?.phone ?? user.phone ?? '—',
    userEmail: client?.email ?? user.email ?? '—',
    userAddress: client?.address ?? '—',
    // A minor is represented by the guardian, so the opening paragraph names
    // them beside the client; an adult leaves no trace of the clause at all.
    guardianNote:
      byGuardian && guardianName !== '—'
        ? `, түүний өмнөөс хууль ёсны төлөөлөгч ${guardianName} /РД: ${client?.guardianRegisterNumber ?? '—'}, ${client?.guardianRelation ?? 'асран хамгаалагч'}/`
        : '',

    userName: client ? `${client.lastName} ${client.firstName}` : (user.name ?? user.email ?? '—'),
    userBirthDate: client ? formatOfficeDateIso(client.birthDate) : '—',
    guardianName,
    guardianRegister: byGuardian ? (client?.guardianRegisterNumber ?? '—') : '—',
    guardianRelation: byGuardian ? (client?.guardianRelation ?? '—') : '—',
  };
}

/**
 * Every `{{token}}` the contract body can use, for one case at one moment.
 *
 * Issuing a contract and re-rendering an unsigned one build the same map: the
 * only difference is where the money and the date come from — the live price
 * list on the first pass, the contract's own snapshot on every later one.
 */
export function contractTokens(input: {
  user: ContractUser;
  client: ContractClient | null;
  signedForByGuardian: boolean;
  contractDate: Date;
  universityChoices: readonly ContractUniversityChoice[];
  universityFallback: string | null;
  money: {
    totalAmount: DecimalLike;
    prepaymentMode: PrepaymentMode;
    prepaymentValue: DecimalLike;
    balanceTrigger: BalanceTrigger;
  };
}): Record<string, string> {
  const { prepayment, balance } = PricingService.amounts(input.money);
  const total = input.money.totalAmount;

  return {
    ...partyTokens(input.user, input.client, input.signedForByGuardian),
    contractDate: formatOfficeDateIso(input.contractDate),
    signatureDate: formatSignatureDate(input.contractDate),
    universityName: universityNames(input.universityChoices, input.universityFallback),
    totalAmount: formatAmountExact(total),
    totalAmountWords: amountInWordsMnCapitalized(total),
    prepaymentAmount: formatAmountExact(prepayment),
    prepaymentAmountWords: amountInWordsMnCapitalized(prepayment),
    balanceAmount: formatAmountExact(balance),
    balanceAmountWords: amountInWordsMnCapitalized(balance),
    balanceCondition: BALANCE_CONDITION[input.money.balanceTrigger],
    paymentSchedule: `Гэрээ байгуулах үед ${formatAmount(prepayment)}₮, ${
      input.money.balanceTrigger === BalanceTrigger.AFTER_SCHOLARSHIP_RESULT ? 'тэтгэлэгт тэнцсэний дараа' : 'виз гарсны дараа'
    } үлдэгдэл ${formatAmount(balance)}₮`,
  };
}

/** `2026/09/02` — the date beside the client's signature in the Word file, read off the office's clock (1N-11). */
export function formatSignatureDate(date: Date): string {
  return formatOfficeDateSlash(date);
}
