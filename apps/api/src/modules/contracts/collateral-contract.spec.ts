import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  type CollateralInput,
  buildCollateralContract,
  nextCollateralNumber,
  parseCollateralAssets,
  termMonths,
} from './collateral-contract.document.js';
import { ContractPdfService } from './contract-pdf.service.js';
import { collateralWriteData } from './contracts.service.js';
import type { UpsertCollateralContractDto } from './dto/upsert-collateral-contract.dto.js';
import type { SheetBlock } from './printable-sheet.js';

const APARTMENT = {
  name: '2 өрөө орон сууц, амины',
  owner: 'Дорж Амгалан, УБ75010101',
  address: 'УБ, БЗД, 26-р хороо, 15-р байр, 42 тоот',
  certificate: 'Ү-2204012345',
  registeredBy: 'ЭБЕГ',
  valuation: 180_000_000,
};

function input(overrides: Partial<CollateralInput['collateral']> = {}): CollateralInput {
  return {
    collateral: {
      number: 'БГ/26/001',
      startDate: new Date('2027-01-05T00:00:00Z'),
      endDate: new Date('2028-01-05T00:00:00Z'),
      pledgorLastName: 'Дорж',
      pledgorFirstName: 'Амгалан',
      pledgorRegister: 'УБ75010101',
      pledgorAddress: 'УБ, БЗД, 26-р хороо',
      pledgorPhone: '99112233',
      pledgorEmail: null,
      securedAmount: '10000',
      securedCurrency: 'USD',
      assets: [APARTMENT],
      pledgeCertificate: null,
      copies: 2,
      ...overrides,
    },
    mainContract: { number: 'СГ/26/001', date: new Date('2026-11-22T17:00:00Z') },
  };
}

function clause(blocks: SheetBlock[], number: string): string {
  const block = blocks.find((b) => b.kind === 'paragraph' && b.text.startsWith(`${number} `));
  if (block?.kind !== 'paragraph') throw new Error(`no clause ${number}`);
  return block.text;
}

describe('the printed collateral contract (1C-46)', () => {
  it('fills the parties, the main contract and the secured amount from the record', () => {
    const { blocks, meta } = buildCollateralContract(input());
    expect(meta[0]?.left).toBe('№ БГ/26/001');
    expect(meta[1]).toEqual({ left: '2027 оны 01 сарын 05 өдөр', right: 'Улаанбаатар хот' });

    expect(clause(blocks, '1.1')).toContain('нэг талаас Дорж овогтой Амгалан РД: УБ75010101');
    const securing = clause(blocks, '1.2');
    expect(securing).toContain('2026 оны 11 сарын 23-ны өдөр байгуулсан СГ/26/001 тоот');
    expect(securing).toContain('10,000 /үсгээр: арван мянган/ ам.долларын баталгаанд');
    expect(securing).toContain('180,000,000 /үсгээр: нэг зуун наян сая/ төгрөгийн үнэ бүхий');
    expect(securing).toContain(`${APARTMENT.address} хаягт байрлах`);
    expect(clause(blocks, '1.4')).toContain('хүчинтэй хугацаа: 12 сар');
    expect(clause(blocks, '6.3')).toContain('2 (хоёр) эх хувь');
  });

  it('leaves what nobody recorded as lines to fill in by pen', () => {
    const { blocks, meta } = buildCollateralContract(
      input({ number: null, startDate: null, endDate: null, securedAmount: null, assets: [], pledgorRegister: null }),
    );
    expect(meta[0]?.left).toBe('№ ______________');
    expect(meta[1]?.left).toBe('20__ оны __ сарын __ өдөр');
    expect(clause(blocks, '1.1')).toContain('РД: ______________ (цаашид “Барьцаалуулагч” гэх)');
    expect(clause(blocks, '1.4')).toContain('______________ сар');
    expect(clause(blocks, '2.2')).toContain('Тийм / Үгүй (зурах)');
  });

  it('keeps the Word table’s three rows, and lists every pledged asset', () => {
    const table = (assets: unknown[]) => {
      const block = buildCollateralContract(input({ assets })).blocks.find((b) => b.kind === 'table');
      if (block?.kind !== 'table') throw new Error('no table');
      return block;
    };
    expect(table([]).rows).toHaveLength(3);
    const one = table([APARTMENT]);
    expect(one.rows[0]).toEqual(['1', APARTMENT.name, APARTMENT.owner, APARTMENT.address, APARTMENT.certificate, 'ЭБЕГ', '180,000,000']);
    expect(table(Array.from({ length: 4 }, () => APARTMENT)).rows).toHaveLength(4);
    expect(one.columns.reduce((sum, column) => sum + column.width, 0)).toBeCloseTo(1);
  });

  it('answers §2.2 when the office has', () => {
    expect(clause(buildCollateralContract(input({ pledgeCertificate: true })).blocks, '2.2')).toMatch(/: Тийм$/);
    expect(clause(buildCollateralContract(input({ pledgeCertificate: false })).blocks, '2.2')).toMatch(/: Үгүй$/);
  });

  it('renders to a PDF, filled or blank', async () => {
    const service = new ContractPdfService();
    for (const sheet of [input(), input({ assets: [], number: null, startDate: null })]) {
      const pdf = await service.renderSheet(buildCollateralContract(sheet));
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    }
  });
});

describe('the collateral form', () => {
  it('drops rows nobody filled and rejects a negative valuation', () => {
    expect(parseCollateralAssets(JSON.stringify([APARTMENT, { name: ' ', valuation: '' }]))).toHaveLength(1);
    expect(() => parseCollateralAssets(JSON.stringify([{ name: 'x', valuation: -1 }]))).toThrow(BadRequestException);
    expect(() => parseCollateralAssets('not json')).toThrow(BadRequestException);
  });

  it('writes what was sent, clears what was emptied, and leaves the rest', () => {
    const data = collateralWriteData({
      startDate: '2027-01-05T00:00:00.000Z',
      endDate: null,
      assets: JSON.stringify([APARTMENT]),
    } as UpsertCollateralContractDto);
    expect(data).toEqual({
      startDate: new Date('2027-01-05T00:00:00.000Z'),
      endDate: null,
      assets: [APARTMENT],
    });
  });

  it('refuses an end before the start', () => {
    expect(() =>
      collateralWriteData({ startDate: '2027-01-05', endDate: '2026-01-05' } as UpsertCollateralContractDto),
    ).toThrow(BadRequestException);
  });

  it('numbers pledges per office year, one past the highest issued', () => {
    expect(nextCollateralNumber(2026, [])).toBe('БГ/26/001');
    expect(nextCollateralNumber(2026, ['БГ/26/001', 'БГ/26/007', null, 'БГ/25/040'])).toBe('БГ/26/008');
    expect(nextCollateralNumber(2027, ['БГ/26/008'])).toBe('БГ/27/001');
    expect(nextCollateralNumber(2026, ['БГ/26/002'], 2)).toBe('БГ/26/005');
  });

  it('counts the term in whole months', () => {
    expect(termMonths(new Date('2027-01-05'), new Date('2028-01-05'))).toBe(12);
    expect(termMonths(new Date('2027-01-05'), new Date('2027-07-05'))).toBe(6);
    expect(termMonths(null, new Date('2027-07-05'))).toBeNull();
  });
});
