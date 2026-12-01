import { describe, expect, it } from 'vitest';
import { PrepaymentMode } from '../../prisma/client.js';
import { type AppendixInput, buildContractAppendix } from './contract-appendix.js';
import { ContractPdfService } from './contract-pdf.service.js';
import type { SheetBlock } from './printable-sheet.js';

const CLIENT: NonNullable<AppendixInput['client']> = {
  lastName: 'Амгалан',
  firstName: 'Баясгалан',
  registerNumber: 'ЖЗ06300802',
  phone: '86751170',
  phoneAlt: '88127474',
  guardianLastName: null,
  guardianFirstName: null,
  guardianRegisterNumber: null,
  guardianRelation: null,
};

function input(overrides: Partial<AppendixInput> = {}): AppendixInput {
  return {
    contractNumber: 'СГ/26/001',
    // 23 Nov in Ulaanbaatar, though still the 22nd in UTC.
    contractDate: new Date('2026-11-22T17:00:00Z'),
    money: { totalAmount: '1500000', prepaymentMode: PrepaymentMode.FIXED, prepaymentValue: '500000' },
    client: CLIENT,
    fallbackName: null,
    signedForByGuardian: false,
    ...overrides,
  };
}

function bullets(blocks: SheetBlock[]): string[] {
  return blocks.flatMap((block) => (block.kind === 'bullets' ? block.items : []));
}

function parties(blocks: SheetBlock[]): [string[], string[]] {
  const block = blocks.find((b) => b.kind === 'parties');
  if (block?.kind !== 'parties') throw new Error('no signature table');
  return block.columns;
}

describe('contract appendix No.1 (1C-45)', () => {
  it('quotes the money from the contract, spelled out the way the office writes it', () => {
    const items = bullets(buildContractAppendix(input()).blocks);
    expect(items).toContain('Зуучлалын үйлчилгээний нийт хөлс 1,500,000 (нэг сая таван зуун мянган) төгрөг байна.');
    expect(items).toContain('Гэрээ байгуулах үед 500,000 (таван зуун мянган) төгрөгийн урьдчилгаа төлбөр төлнө.');
    expect(items).toContain('Үлдэгдэл 1,000,000 (нэг сая) төгрөгийг үндсэн гэрээнд заасан нөхцөл, хугацааны дагуу төлнө.');
  });

  it('works a percentage prepayment out of the total', () => {
    const items = bullets(
      buildContractAppendix(
        input({ money: { totalAmount: '5000000', prepaymentMode: PrepaymentMode.PERCENT, prepaymentValue: '30' } }),
      ).blocks,
    );
    expect(items).toContain('Гэрээ байгуулах үед 1,500,000 (нэг сая таван зуун мянган) төгрөгийн урьдчилгаа төлбөр төлнө.');
    expect(items).toContain('Үлдэгдэл 3,500,000 (гурван сая таван зуун мянган) төгрөгийг үндсэн гэрээнд заасан нөхцөл, хугацааны дагуу төлнө.');
  });

  it('asks for a tick under each of the seven sections', () => {
    const sheet = buildContractAppendix(input());
    expect(sheet.blocks.filter((block) => block.kind === 'check')).toHaveLength(7);
    expect(sheet.meta[0]?.left).toBe('Гэрээний №: СГ/26/001');
  });

  it('names the client and dates both signatures on the office calendar', () => {
    const [office, signer] = parties(buildContractAppendix(input()).blocks);
    expect(signer).toContain('Овог, нэр: Амгалан Баясгалан');
    expect(signer).toContain('Регистрийн дугаар: ЖЗ06300802');
    expect(signer).toContain('Утас: 86751170, 88127474');
    expect(signer.at(-1)).toBe('Огноо: 2026 оны 11 сарын 23 өдөр');
    expect(office.at(-1)).toBe('Огноо: 2026 оны 11 сарын 23 өдөр');
    // The two columns pair up row by row, as the Word table does.
    expect(office).toHaveLength(signer.length);
  });

  it('has a minor’s guardian sign beside the client', () => {
    const [office, signer] = parties(
      buildContractAppendix(
        input({
          signedForByGuardian: true,
          client: {
            ...CLIENT,
            guardianLastName: 'Дорж',
            guardianFirstName: 'Амгалан',
            guardianRegisterNumber: 'УБ75010101',
            guardianRelation: 'эцэг',
          },
        }),
      ).blocks,
    );
    expect(signer).toContain('Хууль ёсны төлөөлөгч: Дорж Амгалан (эцэг)');
    expect(signer).toContain('Төлөөлөгчийн РД: УБ75010101');
    expect(office).toHaveLength(signer.length);
  });

  it('prints blanks rather than inventing a person when there is no client record', () => {
    const [, signer] = parties(buildContractAppendix(input({ client: null, fallbackName: null })).blocks);
    expect(signer).toContain('Овог, нэр: ______________');
    expect(signer).toContain('Регистрийн дугаар: ______________');
  });

  it('renders to a PDF', async () => {
    const pdf = await new ContractPdfService().renderSheet(buildContractAppendix(input()));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
