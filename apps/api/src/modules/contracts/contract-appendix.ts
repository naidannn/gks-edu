import type { DecimalLike } from '../../common/utils/decimal.js';
import type { PrepaymentMode } from '../../prisma/client.js';
import { PricingService } from '../pricing/pricing.service.js';
import { amountInWordsMnAttributive } from './amount-words.util.js';
import { COMPANY } from './company.js';
import { formatAmount } from './contract-template.util.js';
import { officeDateParts } from './office-date.js';
import { type SheetBlock, type SheetParams, orBlank } from './printable-sheet.js';

/**
 * Хавсралт №1 — "the key terms of the contract, read and accepted" (1C-45).
 *
 * The office prints it beside the contract and has the client tick every
 * section and sign it: the fee, what it buys, what it does not, that a visa is
 * never promised, that the papers are the client's responsibility. The text is
 * the office's reviewed Word file (`СГ26-001-1-р-хавсралт-REVIEW.docx`); only
 * the money and the people are filled in, and the money is the contract's own
 * snapshot — the appendix must quote the figures the client signed, not
 * today's price list.
 */
export interface AppendixInput {
  contractNumber: string;
  /** The contract's date — the appendix is signed with it. */
  contractDate: Date;
  money: { totalAmount: DecimalLike; prepaymentMode: PrepaymentMode; prepaymentValue: DecimalLike };
  client: {
    lastName: string;
    firstName: string;
    registerNumber: string;
    phone: string;
    phoneAlt: string | null;
    guardianLastName: string | null;
    guardianFirstName: string | null;
    guardianRegisterNumber: string | null;
    guardianRelation: string | null;
  } | null;
  /** The account's name, for a contract whose user has no client record. */
  fallbackName: string | null;
  /** A minor's appendix is signed by the guardian who signed the contract. */
  signedForByGuardian: boolean;
}

export const APPENDIX_TITLE = 'ГЭРЭЭНИЙ ХАВСРАЛТ №1';
const CONTRACT_NAME = '“Сургалт зуучлалын гэрээ”';
const ACCEPTED = 'Танилцаж зөвшөөрсөн';

/** `1,500,000 (нэг сая таван зуун мянган) төгрөг`. */
function money(value: DecimalLike): string {
  return `${formatAmount(value)} (${amountInWordsMnAttributive(value)}) төгрөг`;
}

/** `2026 оны 11 сарын 23 өдөр`, as the appendix dates its signatures. */
export function formatAppendixDate(date: Date): string {
  const { year, month, day } = officeDateParts(date);
  return `${year} оны ${month} сарын ${day} өдөр`;
}

function section(title: string, items: string[]): SheetBlock[] {
  return [{ kind: 'heading', text: title }, { kind: 'bullets', items }, { kind: 'check', label: ACCEPTED }];
}

export function buildContractAppendix(input: AppendixInput): SheetParams {
  const { prepayment, balance } = PricingService.amounts(input.money);
  const client = input.client;
  const date = formatAppendixDate(input.contractDate);

  const clientName = client ? `${client.lastName} ${client.firstName}` : orBlank(input.fallbackName);
  const phones = client ? [client.phone, client.phoneAlt].filter(Boolean).join(', ') : '';
  const guardian =
    input.signedForByGuardian && client?.guardianLastName
      ? `${client.guardianLastName} ${client.guardianFirstName ?? ''}`.trim()
      : null;

  // The Word table pairs the rows across the two columns, so the blank lines
  // here keep "Гарын үсэг" and "Огноо" level with each other.
  const office = [
    'ЗУУЧЛАГЧ',
    `Байгууллага: ${COMPANY.legalName}`,
    `Төлөөлөгч: ${COMPANY.representative.shortName}`,
    '',
    ...(guardian ? ['', ''] : []),
    'Гарын үсэг: ____________________',
    '',
    'Тамга:',
    '',
    `Огноо: ${date}`,
  ];
  const signer = [
    'ЗУУЧЛУУЛАГЧ',
    `Овог, нэр: ${clientName}`,
    `Регистрийн дугаар: ${orBlank(client?.registerNumber)}`,
    `Утас: ${orBlank(phones)}`,
    ...(guardian
      ? [
          `Хууль ёсны төлөөлөгч: ${guardian}${client?.guardianRelation ? ` (${client.guardianRelation})` : ''}`,
          `Төлөөлөгчийн РД: ${orBlank(client?.guardianRegisterNumber)}`,
        ]
      : []),
    '',
    'Гарын үсэг: ____________________',
    '',
    '',
    `Огноо: ${date}`,
  ];

  return {
    titleLines: [APPENDIX_TITLE, `${CONTRACT_NAME.toUpperCase()}-НИЙ ГОЛ НӨХЦӨЛТЭЙ ТАНИЛЦСАН ТУХАЙ САНАМЖ БИЧИГ`],
    meta: [{ left: `Гэрээний №: ${input.contractNumber}`, bold: true }],
    runningHead: `${APPENDIX_TITLE} · Гэрээ №: ${input.contractNumber}`,
    blocks: [
      {
        kind: 'paragraph',
        text: `Энэхүү санамж бичиг нь ${CONTRACT_NAME}-ний салшгүй хэсэг бөгөөд Зуучлуулагч гэрээний гол нөхцөл, төлбөр, үйлчилгээний хүрээ болон өөрийн хүлээх үүрэг, хариуцлагатай танилцаж, ойлгосныг баталгаажуулах зорилготой.`,
      },
      ...section('1. ЗУУЧЛАЛЫН ҮЙЛЧИЛГЭЭНИЙ ХӨЛС', [
        `Зуучлалын үйлчилгээний нийт хөлс ${money(input.money.totalAmount)} байна.`,
        `Гэрээ байгуулах үед ${money(prepayment)}ийн урьдчилгаа төлбөр төлнө.`,
        `Үлдэгдэл ${money(balance)}ийг үндсэн гэрээнд заасан нөхцөл, хугацааны дагуу төлнө.`,
        'Үйлчилгээ эхэлсэнтэй холбоотойгоор урьдчилгаа төлбөр зарцуулагдах тул урьдчилгаа төлбөр буцаан олгогдохгүй.',
      ]),
      ...section('2. ЗУУЧЛАЛЫН ХӨЛСӨНД БАГТАХ ҮЙЛЧИЛГЭЭ', [
        'Сургууль, хөтөлбөрийн судалгаа болон зөвлөгөө;',
        'Сургуулийн материал бүрдүүлэлт;',
        'Сургуульд хүргүүлэх баримт бичгийн орчуулга;',
        'Визний материалын орчуулга, бүрдүүлэлтийн туслалцаа;',
        'Өөрийн танилцуулга, суралцах төлөвлөгөө, эссэ боловсруулах болон засварлах;',
        'Шаардлагатай бусад материал бэлтгэхэд зөвлөгөө, дэмжлэг үзүүлэх.',
      ]),
      ...section('3. ЗУУЧЛАЛЫН ХӨЛСӨНД БАГТАХГҮЙ ЗАРДАЛ', [
        'Апостиль гэрчилгээний төлбөр;',
        'Нотариат болон төрийн байгууллагын хураамж;',
        'Олон улсын болон дотоодын шуудан, буухиа шуудангийн төлбөр;',
        'Сургуулийн бүртгэлийн хураамж, сургалтын төлбөр болон сургуулиас нэхэмжилсэн бусад төлбөр;',
        'Визний хураамж болон гуравдагч байгууллагад төлөх бусад бодит зардал.',
      ]),
      ...section('4. ВИЗНИЙ ШИЙДВЭР', [
        'Зуучлагч нь сургуулийн элсэлт, материал бүрдүүлэлт болон виз мэдүүлэх ажиллагаанд зөвлөгөө, дэмжлэг үзүүлэх боловч БНСУ-ын виз заавал олгогдоно гэсэн баталгаа гаргахгүй.',
        'Виз олгох эсэх эцсийн шийдвэрийг БНСУ-ын холбогдох эрх бүхий байгууллага гаргана.',
      ]),
      ...section('5. БАРИМТ БИЧГИЙН ҮНЭН ЗӨВ БАЙДАЛ', [
        'Зуучлуулагч нь өөрийн өгсөн бүх мэдээлэл, баримт бичгийг үнэн зөв, хууль ёсны байлгах үүрэгтэй.',
        'Хуурамч, зөрүүтэй, дутуу мэдээлэл болон баримт бичгээс шалтгаалан сургуульд тэнцээгүй, виз татгалзсан болон бусад сөрөг үр дагавар гарсан тохиолдолд Зуучлуулагч өөрөө хариуцна.',
      ]),
      ...section('6. БНСУ-Д СУРАЛЦАХ ҮЕИЙН ҮҮРЭГ', [
        'Виз болон оршин суух хугацааг зөрчихгүй байх;',
        'Хууль бусаар оршин суухгүй, хууль бус хөдөлмөр эрхлэхгүй байх;',
        'Сургуулийн дотоод журам, БНСУ-ын холбогдох хууль тогтоомжийг мөрдөх;',
        'Сургалтын төлбөр болон бусад төлбөрийг хугацаанд нь төлөх.',
        'Зөрчил гаргаснаас үүсэх хариуцлага, хохирлыг үндсэн гэрээ болон холбогдох батлан даалтын гэрээний дагуу шийдвэрлэнэ.',
      ]),
      ...section('7. ВИЗ ГАРСНЫ ДАРААХ ДЭМЖЛЭГ', [
        'Онгоцны тийз захиалахад туслах;',
        'БНСУ-д ашиглах SIM карттай холбоотой мэдээлэл, туслалцаа үзүүлэх;',
        'БНСУ-д банкны данс, банкны карт нээлгэхтэй холбоотой мэдээлэл, дэмжлэг үзүүлэх.',
        'Онгоцны тийз, SIM карт, үүрэн холбоо, банк болон гуравдагч байгууллагын бодит төлбөр нь зуучлалын хөлсөнд багтахгүй.',
      ]),
      { kind: 'heading', text: 'БАТАЛГАА' },
      {
        kind: 'paragraph',
        text: `Би энэхүү “Гол нөхцөлтэй танилцсан тухай санамж бичиг” болон түүнтэй холбоотой ${CONTRACT_NAME}-ний нөхцөлүүдийг уншиж танилцсан бөгөөд дээр дурдсан төлбөр, үйлчилгээний хүрээ, нэмэлт зардал, визний шийдвэр, өөрийн хүлээх үүрэг, хариуцлагыг ойлгож, хүлээн зөвшөөрч байна. Энэхүү санамж бичиг нь үндсэн Сургалт зуучлалын гэрээний салшгүй хэсэг болохыг хүлээн зөвшөөрөв.`,
      },
      { kind: 'parties', columns: [office, signer] },
    ],
  };
}
