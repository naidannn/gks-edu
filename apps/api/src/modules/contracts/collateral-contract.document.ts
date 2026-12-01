import { BadRequestException } from '@nestjs/common';
import { type DecimalLike, toNumber } from '../../common/utils/decimal.js';
import { amountInWordsMn, amountInWordsMnAttributive } from './amount-words.util.js';
import { COMPANY } from './company.js';
import { formatAmount } from './contract-template.util.js';
import { officeDateParts } from './office-date.js';
import { BLANK, type SheetParams, orBlank } from './printable-sheet.js';

/**
 * Барьцааны гэрээ (1C-46) — the pledge a language-prep student signs after the
 * visa is issued and the balance is paid, and before departure (`gksedu.md`
 * §5.4, process step 10). It stands behind the main contract until the visa
 * category changes; then it is released (step 13).
 *
 * The text is the office's Word form (`Барьцааны_гэрээ_загвар.docx`). The
 * system fills in what it knows and prints `______________` for the rest, so a
 * half-registered pledge still prints a sheet the office can finish by pen.
 */

/** One row of the §2.1 property table. */
export interface CollateralAsset {
  /** Барьцаа хөрөнгийн нэр, зориулалт — `2 өрөө орон сууц, амины`. */
  name: string;
  /** Өмчлөгчийн овог, нэр, РД. */
  owner: string;
  address: string;
  /** Гэрчилгээний дугаар, бүртгэлийн дугаар. */
  certificate: string;
  /** Өмчлөх эрхийг бүртгэсэн байгууллага. */
  registeredBy: string;
  /** Талуудын тохиролцсон үнэлгээ, ₮. */
  valuation: number | null;
}

const ASSET_TEXT_FIELDS = ['name', 'owner', 'address', 'certificate', 'registeredBy'] as const;
/** The Word table has three rows; a pledge of more property simply grows it. */
const MIN_TABLE_ROWS = 3;
export const MAX_COLLATERAL_ASSETS = 10;

/** `БГ` = "барьцааны гэрээ"; numbered like the main contract's `СГ/26/001`. */
export const COLLATERAL_NUMBER_PREFIX = 'БГ';

/**
 * The next pledge number for an office year: one past the highest already
 * issued that year, plus `attempt` when a concurrent save took it first.
 * Highest rather than a row count, so a deleted contract never makes two
 * pledges share a number.
 */
export function nextCollateralNumber(year: number, taken: readonly (string | null)[], attempt = 0): string {
  const prefix = collateralNumberPrefix(year);
  const highest = taken.reduce((max, number) => {
    if (!number?.startsWith(prefix)) return max;
    const sequence = Number(number.slice(prefix.length));
    return Number.isInteger(sequence) && sequence > max ? sequence : max;
  }, 0);
  return `${prefix}${String(highest + 1 + attempt).padStart(3, '0')}`;
}

export function collateralNumberPrefix(year: number): string {
  return `${COLLATERAL_NUMBER_PREFIX}/${String(year).slice(-2)}/`;
}

/**
 * The `assets` form field, checked by hand — it arrives as one JSON string
 * inside a multipart body (the scan rides along), where class-validator's
 * nested validation does not reach.
 */
export function parseCollateralAssets(raw: string): CollateralAsset[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestException('Барьцаа хөрөнгийн жагсаалт буруу хэлбэртэй байна');
  }
  if (!Array.isArray(parsed)) throw new BadRequestException('Барьцаа хөрөнгийн жагсаалт буруу хэлбэртэй байна');
  if (parsed.length > MAX_COLLATERAL_ASSETS) {
    throw new BadRequestException(`Барьцаа хөрөнгө ${MAX_COLLATERAL_ASSETS}-аас олон байж болохгүй`);
  }

  return parsed
    .map((item: unknown): CollateralAsset => {
      const row = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      const text = Object.fromEntries(
        ASSET_TEXT_FIELDS.map((key) => [key, typeof row[key] === 'string' ? (row[key] as string).trim().slice(0, 500) : '']),
      ) as Record<(typeof ASSET_TEXT_FIELDS)[number], string>;

      const rawValuation = row.valuation;
      const valuation =
        rawValuation === null || rawValuation === undefined || rawValuation === '' ? null : Number(rawValuation);
      if (valuation !== null && (!Number.isFinite(valuation) || valuation < 0)) {
        throw new BadRequestException('Хөрөнгийн үнэлгээ эерэг тоо байх ёстой');
      }
      return { ...text, valuation };
    })
    // A row the form added and nobody filled is not a pledged asset.
    .filter((asset) => ASSET_TEXT_FIELDS.some((key) => asset[key]) || asset.valuation !== null);
}

/** Reads the stored JSON column back, tolerating rows written before a field existed. */
export function storedCollateralAssets(value: unknown): CollateralAsset[] {
  return Array.isArray(value) ? parseCollateralAssets(JSON.stringify(value)) : [];
}

/** The currency of §1.2, in the genitive the clause needs: `ам.долларын баталгаанд`. */
const CURRENCY_GENITIVE: Record<string, string> = {
  USD: 'ам.долларын',
  KRW: 'вонын',
  MNT: 'төгрөгийн',
  EUR: 'еврогийн',
  CNY: 'юанийн',
};

/** Whole months from start to end — 2027-01-05 → 2028-01-05 is 12. */
export function termMonths(start: Date | null, end: Date | null): number | null {
  if (!start || !end || end <= start) return null;
  return Math.round((end.getTime() - start.getTime()) / (30.4375 * 24 * 60 * 60 * 1000));
}

/** `2026 оны 12 сарын 05 өдөр`, or the form's blank date when there is none. */
function headerDate(date: Date | null): string {
  if (!date) return '20__ оны __ сарын __ өдөр';
  const { year, month, day } = officeDateParts(date);
  return `${year} оны ${String(month).padStart(2, '0')} сарын ${String(day).padStart(2, '0')} өдөр`;
}

function clauseDate(date: Date): string {
  const { year, month, day } = officeDateParts(date);
  return `${year} оны ${String(month).padStart(2, '0')} сарын ${String(day).padStart(2, '0')}-ны өдөр`;
}

export interface CollateralInput {
  collateral: {
    number: string | null;
    startDate: Date | null;
    endDate: Date | null;
    pledgorLastName: string | null;
    pledgorFirstName: string | null;
    pledgorRegister: string | null;
    pledgorAddress: string | null;
    pledgorPhone: string | null;
    pledgorEmail: string | null;
    securedAmount: DecimalLike | null;
    securedCurrency: string;
    assets: unknown;
    pledgeCertificate: boolean | null;
    copies: number;
  };
  /** The main contract the pledge secures (`Үндсэн гэрээ`). */
  mainContract: { number: string; date: Date };
}

export const COLLATERAL_TITLE = 'БАРЬЦААНЫ ГЭРЭЭ';

export function buildCollateralContract(input: CollateralInput): SheetParams {
  const c = input.collateral;
  const assets = storedCollateralAssets(c.assets);
  const rep = COMPANY.representative;

  const valuations = assets.map((asset) => asset.valuation).filter((v): v is number => v !== null);
  const valuationTotal = valuations.length ? valuations.reduce((sum, v) => sum + v, 0) : null;
  const addresses = [...new Set(assets.map((asset) => asset.address).filter(Boolean))].join('; ');
  const secured = c.securedAmount !== null && c.securedAmount !== undefined ? toNumber(c.securedAmount) : null;
  const months = termMonths(c.startDate, c.endDate);
  const copies = Math.max(1, c.copies);

  const securedText =
    secured !== null
      ? `${formatAmount(secured)} /үсгээр: ${amountInWordsMnAttributive(secured)}/ ${CURRENCY_GENITIVE[c.securedCurrency] ?? `${c.securedCurrency} (валют)-ийн`}`
      : `${BLANK} /үсгээр: ${BLANK}/ ${BLANK} (валют)-ийн`;
  const valuationText =
    valuationTotal !== null
      ? `${formatAmount(valuationTotal)} /үсгээр: ${amountInWordsMnAttributive(valuationTotal)}/`
      : `${BLANK} /үсгээр: ${BLANK}/`;
  const certificateAnswer = c.pledgeCertificate === null ? 'Тийм / Үгүй (зурах)' : c.pledgeCertificate ? 'Тийм' : 'Үгүй';

  const tableRows = assets.map((asset, i) => [
    String(i + 1),
    asset.name,
    asset.owner,
    asset.address,
    asset.certificate,
    asset.registeredBy,
    asset.valuation !== null ? formatAmount(asset.valuation) : '',
  ]);
  for (let i = tableRows.length; i < MIN_TABLE_ROWS; i += 1) tableRows.push([String(i + 1), '', '', '', '', '', '']);

  const pledgorName = [c.pledgorLastName, c.pledgorFirstName].filter(Boolean).join(' ');

  return {
    titleLines: [COLLATERAL_TITLE],
    meta: [
      { left: `№ ${orBlank(c.number)}`, bold: true },
      { left: headerDate(c.startDate), right: 'Улаанбаатар хот' },
    ],
    runningHead: `${COLLATERAL_TITLE} №: ${orBlank(c.number)}`,
    blocks: [
      { kind: 'heading', text: 'НЭГ. НИЙТЛЭГ ҮНДЭСЛЭЛ' },
      {
        kind: 'paragraph',
        text: `1.1 Энэхүү БАРЬЦААНЫ ГЭРЭЭ (цаашид “Гэрээ” гэх)-г нэг талаас ${orBlank(c.pledgorLastName)} овогтой ${orBlank(c.pledgorFirstName)} РД: ${orBlank(c.pledgorRegister)} (цаашид “Барьцаалуулагч” гэх), нөгөө талаас ${COMPANY.legalName} (цаашид “Барьцаалагч” гэх)-г төлөөлж ${rep.position} албан тушаалтай ${orBlank(rep.lastName)} овогтой ${orBlank(rep.firstName)} РД: ${orBlank(rep.registerNumber)} нар (хамтад нь “Талууд” гэх) Иргэний хууль болон “Үл хөдлөх эд хөрөнгийн барьцааны тухай” хуулийг үндэслэн харилцан тохиролцож доорх нөхцөлтэйгээр байгуулав.`,
      },
      {
        kind: 'paragraph',
        text: `1.2 Барьцаалуулагч нь ${clauseDate(input.mainContract.date)} байгуулсан ${input.mainContract.number} тоот “Сургалт зуучлалын гэрээ”-ний (цаашид “Үндсэн гэрээ” гэх) баталгаа болох ${securedText} баталгаанд ${valuationText} төгрөгийн үнэ бүхий ${orBlank(addresses)} хаягт байрлах үл хөдлөх эд хөрөнгийг барьцаалж байна. /Валютын ханшийг тухайн өдрийн Монголбанкны ханшаар хөрвүүлэн тооцно./`,
      },
      {
        kind: 'paragraph',
        text: '1.3 Барьцаалуулагч нь Үндсэн гэрээний үүргийг хангах зорилгоор энэхүү гэрээнд заасан барьцаа хөрөнгийг барьцаалуулахыг хүссэн бөгөөд Үндсэн гэрээний үүргээ биелүүлээгүй тохиолдолд барьцааны зүйлийг шүүхээр шийдвэрлүүлэх замаар Үндсэн гэрээний үүргийн гүйцэтгэлийг хангуулахыг хүлээн зөвшөөрч уг гэрээг байгуулсан болно.',
      },
      {
        kind: 'paragraph',
        text: `1.4 Барьцааны гэрээний дуусгавар болох буюу хүчинтэй хугацаа: ${months !== null ? String(months) : BLANK} сар байна.`,
      },
      {
        kind: 'paragraph',
        text: '1.5 Тус барьцааны гэрээнд Үл хөдлөх эд хөрөнгийн барьцааны тухай хуулийн 11.1 дэх заалт болох “Хөдлөх эд хөрөнгө болон эдийн бус хөрөнгийн барьцааны тухай хууль”-ийн 6 дугаар зүйлийн 6.4, 7 дугаар зүйлийн 7.1 дэх заалтыг үндэслэсэн болно.',
      },

      { kind: 'heading', text: 'ХОЁР. БАРЬЦААНЫ НӨХЦӨЛ' },
      {
        kind: 'paragraph',
        text: '2.1 Барьцааны зүйл: Барьцаалуулагч нь Үндсэн гэрээний үүргийн гүйцэтгэлийг хангуулахаар дараах үл хөдлөх хөрөнгө, түүнийг засан сайжруулах зорилгоор (засвар, нэмэлт оруулга) оруулсан нэмэлт өөрчлөлт, түүнтэй холбоотой эрхийг хамтад нь /цаашид “Барьцааны зүйл” гэх/ барьцаалуулж байна. Үүнд:',
      },
      {
        kind: 'table',
        columns: [
          { header: '№', width: 0.05 },
          { header: 'Барьцаа хөрөнгийн нэр, зориулалт', width: 0.16 },
          { header: 'Өмчлөгчийн овог, нэр, РД', width: 0.15 },
          { header: 'Үл хөдлөх хөрөнгийн хаяг', width: 0.18 },
          { header: 'Гэрчилгээний дугаар, бүртгэлийн дугаар', width: 0.15 },
          { header: 'Өмчлөх эрхийг бүртгэсэн байгууллага', width: 0.15 },
          { header: 'Талуудын тохиролцсон үнэлгээ, төгрөг', width: 0.16 },
        ],
        rows: tableRows,
      },
      { kind: 'paragraph', text: `2.2 Барьцаалагчийн эрх нь барьцаалбараар гэрчлэгдэх эсэх: ${certificateAnswer}` },
      {
        kind: 'paragraph',
        text: '2.3 Барьцааны үл хөдлөх хөрөнгө өөрчлөгдөх нь барьцааны гэрээг өөрчлөх, цуцлах, хүчингүй болгох, дуусгавар болгох үндэслэл болохгүй.',
      },
      {
        kind: 'paragraph',
        text: '2.4 Барьцааны үл хөдлөх хөрөнгө нь Барьцаалуулагчийн эсхүл итгэмжлэгдсэн төлөөлөгчийн хууль ёсны өмчлөл мөн бөгөөд энэхүү барьцааны үл хөдлөх хөрөнгөнд нэхэмжлэл үүсээгүй, хуулийн шаардлага хангасан байна.',
      },
      { kind: 'paragraph', text: '2.5 Барьцааны зүйл нь Барьцаалуулагчийн эзэмшилд байна.' },
      {
        kind: 'paragraph',
        text: '2.6 Барьцаалуулагч эсхүл өмчлөгч нь барьцааны зүйлийг бусдад давхар барьцаалуулах, түрээслүүлэх зэрэг аливаа хэлбэрээр барьцааны зүйлд үүрэг ноогдуулах бол Барьцаалагч талд бичгээр мэдэгдэнэ.',
      },
      {
        kind: 'paragraph',
        text: '2.7 Барьцаалуулагч эсхүл өмчлөгч нь барьцааны зүйл болох үл хөдлөх эд хөрөнгийн өмчлөх эрхээ бүхэлд нь буюу хэсэгчлэн бусдад шилжүүлэхээр холбогдох гэрээ хэлцэл хийхээс өмнө Барьцаалагчаас бичгээр зөвшөөрөл авах үүрэгтэй.',
      },

      { kind: 'heading', text: 'ГУРАВ. БАРЬЦААЛУУЛАГЧИЙН ЭРХ, ҮҮРЭГ' },
      {
        kind: 'paragraph',
        text: '3.1 Барьцаагаар хангагдах үүрэг бүрэн биелэгдсэн тохиолдолд барьцааны зүйлийг барьцаанаас суллахыг шаардах эрхтэй.',
      },
      {
        kind: 'paragraph',
        text: '3.2 Барьцаагаар хангагдах шаардлагыг бүрэн биелүүлэх замаар Барьцаалагчийн шүүхээр шийдвэрлүүлэх ажиллагааг түүнээс өмнө зогсоох эрхтэй.',
      },
      {
        kind: 'paragraph',
        text: '3.3 Барьцааны үл хөдлөх хөрөнгийг талуудын хооронд байгуулсан гэрээ, хэлцэл болон хууль тогтоомжийг зөрчин гуравдагч этгээдэд барьцаалах, үрэх, устгах, гэмтээх, чанараа алдсанаас үнэлгээ буурах, үүний улмаас энэ гэрээний үүргийн гүйцэтгэлийг хангахгүй болох тохиолдолд Барьцаалуулагч бусад эд хөрөнгөөрөө хохирлыг бүрэн хариуцна.',
      },
      {
        kind: 'paragraph',
        text: '3.4 Бусдын хөрөнгийг зөвшөөрөлгүйгээр хууль бусаар барьцаалуулсан, барьцаа хөрөнгийн бичиг баримтыг хуурамчаар бүрдүүлснээс үүсэх хариуцлагыг Монгол Улсын хууль тогтоомжийн дагуу хүлээж, Барьцаалагчид учирсан хохирлыг бүрэн хариуцна.',
      },
      {
        kind: 'paragraph',
        text: '3.5 Барьцааны зүйлийн өмчлөх болон бусад эрхийн талаар шүүхээс хэрэг үүсгэн Барьцаалуулагчийг хариуцагчаар татсан бол Барьцаалуулагч энэ тухай Барьцаалагчид нэн даруй мэдэгдэх үүрэгтэй.',
      },

      { kind: 'heading', text: 'ДӨРӨВ. БАРЬЦААЛАГЧИЙН ЭРХ, ҮҮРЭГ' },
      {
        kind: 'paragraph',
        text: '4.1 Барьцаалуулагч Үндсэн гэрээний үүргээ хугацаандаа биелүүлээгүй бол барьцааны зүйлийг энэ гэрээнд заасан журмаар захиран зарцуулна.',
      },
      {
        kind: 'paragraph',
        text: '4.2 Барьцаагаар хангагдах шаардлага үүссэн бөгөөд барьцааны зүйл нь Үндсэн гэрээний үүргийг хангахад хүрэлцэхгүй бол Барьцаалуулагчийн бусад хөрөнгөөр хохирлыг барагдуулна.',
      },

      { kind: 'heading', text: 'ТАВ. БАРЬЦААНЫ ЗҮЙЛЭЭР ҮҮРГИЙН ГҮЙЦЭТГЭЛИЙГ ХАНГУУЛАХ ЖУРАМ' },
      {
        kind: 'paragraph',
        text: '5.1 Барьцаагаар хангагдах шаардлага үүсэх: Барьцаалуулагч Үндсэн гэрээний үүргээ зөрчсөн бол барьцааны зүйлээр Үндсэн гэрээний үүргийн гүйцэтгэлийг хангуулах эрх Барьцаалагчид үүснэ.',
      },
      { kind: 'paragraph', text: '5.2 Газар болон түүнтэй холбоотой эрхийг шүүхийн журмаар худалдан борлуулна.' },
      {
        kind: 'paragraph',
        text: '5.3 Үл хөдлөх эд хөрөнгийн барьцааны тухай хуулийн 46 дугаар зүйлд заасны дагуу үл хөдлөх эд хөрөнгийг шүүхээс гадуур дуудлага худалдаагаар худалдан борлуулж болно.',
      },
      {
        kind: 'paragraph',
        text: '5.4 Гэрээний 5.1-д заасан эрх үүссэн тохиолдолд Барьцаалагч барьцааны зүйлийг шүүхээс гадуур дуудлага худалдаагаар худалдан борлуулах ажиллагааг хуульд заасан журмын дагуу эхлүүлнэ.',
      },
      {
        kind: 'paragraph',
        text: '5.5 Гэрээнд барьцааны зүйлээс үүргийн гүйцэтгэлийг шүүхээс гадуур хангуулах журмыг хэрэглэхээр заасан эсэхээс үл хамааран Барьцаалагч шүүхийн журмаар хангуулах аргыг хэдийд ч хэрэглэхээр шаардлага гаргаж болно.',
      },

      { kind: 'heading', text: 'ЗУРГАА. БУСАД ЗҮЙЛ' },
      {
        kind: 'paragraph',
        text: '6.1 Энэхүү гэрээнд талуудын эрх бүхий төлөөлөгчид гарын үсэг зурснаар хууль зүйн хүчин төгөлдөр болно.',
      },
      {
        kind: 'paragraph',
        text: '6.2 Энэхүү гэрээг талууд харилцан тохиролцож үйлдсэн бөгөөд эрх шилжүүлэн авагч, итгэмжлэгдсэн төлөөлөгч, хүлээн авагч болон зөвшөөрөгдөн томилогдсон этгээдүүдийн хувьд зайлшгүй дагаж мөрдөх зүйл болно.',
      },
      {
        kind: 'paragraph',
        text: `6.3 Энэхүү гэрээ нь монгол хэл дээр ${copies} (${amountInWordsMn(copies)}) эх хувь үйлдэгдэх бөгөөд эх хувиуд адил хүчинтэй байна.`,
      },
      {
        kind: 'parties',
        columns: [
          [
            'БАРЬЦААЛАГЧ',
            `Байгууллагын нэр: ${COMPANY.legalName}`,
            `Хаяг: ${COMPANY.address}`,
            `Утас: ${COMPANY.phones}`,
            `И-мэйл: ${COMPANY.email}`,
            '',
            'Төлөөлж гарын үсэг зурсан:',
            `Албан тушаал: ${rep.position}`,
            `Овог, нэр: ${rep.lastName ? `${rep.lastName} ${rep.firstName}` : rep.shortName}`,
            `Регистрийн дугаар: ${orBlank(rep.registerNumber)}`,
            'Гарын үсэг: ____________________',
            '',
            'Тамга',
          ],
          [
            'БАРЬЦААЛУУЛАГЧ',
            `Овог, нэр: ${orBlank(pledgorName)}`,
            `Регистрийн дугаар: ${orBlank(c.pledgorRegister)}`,
            `Хаяг: ${orBlank(c.pledgorAddress)}`,
            `Утасны дугаар: ${orBlank(c.pledgorPhone)}`,
            `И-мэйл: ${orBlank(c.pledgorEmail)}`,
            '',
            '',
            '',
            '',
            'Гарын үсэг: ____________________',
          ],
        ],
      },
    ],
  };
}
