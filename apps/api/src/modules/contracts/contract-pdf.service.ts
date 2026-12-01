import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { type ContractBlock, parseContractBody } from './contract-document.js';
import type { SheetBlock, SheetParams, SheetTableColumn } from './printable-sheet.js';

const FONT_REGULAR = join(process.cwd(), 'assets/fonts/PTSans-Regular.ttf');
const FONT_BOLD = join(process.cwd(), 'assets/fonts/PTSans-Bold.ttf');
const LOGO = join(process.cwd(), 'assets/brand/gks-logo.png');

/**
 * Page geometry lifted from the office's Word contract: A4, a 3 cm binding margin on the
 * left and 1.5 cm on the right, 10 pt Arial-sized type, single-spaced clauses
 * with a 0.25" first-line indent. Word puts the logo in the running header and
 * the page number in the running footer; the numbers below are those twips
 * converted to points (1 cm = 28.3465 pt).
 */
const CM = 28.3465;
const MARGIN = { top: 75, bottom: 65, left: 3 * CM, right: 1.5 * CM };
const PAGE = { width: 595.28, height: 841.89 };
const CONTENT_WIDTH = PAGE.width - MARGIN.left - MARGIN.right;
/** Word draws the letterhead 1.26" wide; the height follows the image itself. */
const LOGO_WIDTH = 90.75;
const HEADER_TOP = CM;
const FOOTER_BASELINE = PAGE.height - CM - 10;
/** The running head sits in the band the letterhead occupies on page one. */
const CONTINUATION_BASELINE = HEADER_TOP + 6;
const CONTINUATION_RULE = HEADER_TOP + 22;

const FONT_SIZE = 10;
const LINE_GAP = 1.5;
/** Word's `w:ind w:firstLine="360"` — a quarter inch. */
const FIRST_LINE_INDENT = 18;
const CELL_PADDING = 6;
const BORDER = 0.5;
/**
 * Word's "keep with next": a heading travels with the block under it rather
 * than being left alone at the foot of a page. A paragraph only has to bring
 * its first few lines along; a signature table never splits, so it counts
 * whole.
 */
const KEEP_WITH_NEXT_LINES = 3;

function withoutTugrikSign(text: string): string {
  return text.replace(/₮/g, ' төгрөг');
}

/** `1.1 `, `2.6 ` — the clause number is the only bold run inside a clause. */
const CLAUSE_NUMBER = /^(\d+(?:\.\d+)*\s)(.*)$/s;
/**
 * `ЗУУЧЛАГЧ:` — the heading of a signature column, set bold like the rest of
 * the caps. The appendix and the collateral form write theirs without the
 * colon (`БАРЬЦААЛАГЧ`), so it is optional.
 */
const PARTY_LABEL = /^\p{Lu}[\p{Lu}\s]*:?$/u;
/** The property table of the collateral contract is set a size smaller, as in the Word. */
const TABLE_FONT_SIZE = 8.5;
const TABLE_PADDING = 3;
const BULLET_INDENT = 18;
const CHECK_BOX = 8;

export interface ContractPdfParams {
  title: string;
  /** The English line under the title, as the Word file carries it. */
  subtitle?: string;
  number: string;
  contractDate: Date;
  city?: string;
  bodyMn: string;
  signedAt?: Date | null;
  signedIp?: string | null;
}

/**
 * Server-side contract PDF (1C-07) — the Word file the office signs, rendered
 * with PT Sans (full Cyrillic coverage) embedded directly, no headless browser.
 */
@Injectable()
export class ContractPdfService {
  async render(params: ContractPdfParams): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margins: MARGIN, bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.registerFont('body', FONT_REGULAR);
      doc.registerFont('bold', FONT_BOLD);

      // The letterhead brands the sheet the contract opens on, and only that
      // one — repeated on every page it reads as stationery rather than as a
      // document. What the following sheets carry instead is `drawRunningMarks`.
      drawLetterhead(doc);

      this.drawTitleBlock(doc, params);
      // Each block is drawn knowing the one after it, so a heading can refuse
      // to be the last thing on a page.
      const blocks = parseContractBody(withoutTugrikSign(params.bodyMn));
      blocks.forEach((block, index) => this.drawBlock(doc, block, blocks[index + 1]));
      this.drawSignatureStamp(doc, params);
      drawRunningMarks(doc, `${params.title} №: ${params.number}`);

      doc.end();
    });
  }

  /**
   * One of the office's fixed forms — the contract appendix (1C-45) or the
   * collateral contract (1C-46) — on the contract's own page: the same A4
   * margins, letterhead, clause style, signature table and page marks, so the
   * three sheets a client signs read as one set.
   */
  async renderSheet(params: SheetParams): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margins: MARGIN, bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.registerFont('body', FONT_REGULAR);
      doc.registerFont('bold', FONT_BOLD);
      drawLetterhead(doc);

      doc.fillColor('#000000').font('bold').fontSize(FONT_SIZE);
      for (const line of params.titleLines) {
        doc.text(withoutTugrikSign(line), MARGIN.left, doc.y, { width: CONTENT_WIDTH, align: 'center', lineGap: LINE_GAP });
      }
      if (params.meta.length) doc.moveDown(1);
      for (const row of params.meta) {
        const top = doc.y;
        doc.font(row.bold ? 'bold' : 'body').text(row.left, MARGIN.left, top, { width: CONTENT_WIDTH / 2, lineGap: LINE_GAP });
        if (row.right) {
          doc.font('body').text(row.right, MARGIN.left + CONTENT_WIDTH / 2, top, {
            width: CONTENT_WIDTH / 2,
            align: 'right',
            lineGap: LINE_GAP,
          });
        }
      }
      doc.x = MARGIN.left;
      doc.moveDown(1);

      for (const block of params.blocks) this.drawSheetBlock(doc, block);
      drawRunningMarks(doc, params.runningHead);

      doc.end();
    });
  }

  private drawSheetBlock(doc: PDFKit.PDFDocument, block: SheetBlock): void {
    doc.fillColor('#000000').fontSize(FONT_SIZE);
    switch (block.kind) {
      case 'heading':
        doc.moveDown(0.8);
        // A heading keeps at least three lines of what it introduces.
        ensureRoom(doc, doc.currentLineHeight(true) * (1 + KEEP_WITH_NEXT_LINES));
        doc.font('bold').text(withoutTugrikSign(block.text), MARGIN.left, doc.y, {
          width: CONTENT_WIDTH,
          align: 'center',
          lineGap: LINE_GAP,
        });
        doc.moveDown(0.4);
        return;

      case 'paragraph':
        this.drawParagraph(doc, withoutTugrikSign(block.text));
        return;

      case 'bullets':
        for (const item of block.items) {
          const text = withoutTugrikSign(item);
          const options = { width: CONTENT_WIDTH - BULLET_INDENT, align: 'justify' as const, lineGap: LINE_GAP };
          doc.font('body');
          ensureRoom(doc, doc.heightOfString(text, options));
          const top = doc.y;
          doc.text('•', MARGIN.left + 6, top, { lineBreak: false });
          doc.text(text, MARGIN.left + BULLET_INDENT, top, options);
        }
        return;

      case 'check': {
        doc.moveDown(0.3);
        doc.font('body');
        ensureRoom(doc, doc.currentLineHeight(true));
        const top = doc.y;
        doc.lineWidth(0.8).strokeColor('#000000').rect(MARGIN.left + BULLET_INDENT, top + 1.5, CHECK_BOX, CHECK_BOX).stroke();
        doc.text(block.label, MARGIN.left + BULLET_INDENT + CHECK_BOX + 6, top, { width: CONTENT_WIDTH, lineGap: LINE_GAP });
        doc.x = MARGIN.left;
        doc.moveDown(0.3);
        return;
      }

      case 'table':
        this.drawTable(doc, block.columns, block.rows);
        return;

      case 'parties':
        this.drawParties(doc, block.columns);
    }
  }

  /** A bordered grid, header row bold; a row that would not fit opens a new page whole. */
  private drawTable(doc: PDFKit.PDFDocument, columns: SheetTableColumn[], rows: string[][]): void {
    const widths = columns.map((column) => column.width * CONTENT_WIDTH);
    const cellOptions = (index: number) => ({ width: widths[index]! - TABLE_PADDING * 2, lineGap: 0.5 });

    const drawRow = (cells: string[], bold: boolean): void => {
      doc.font(bold ? 'bold' : 'body').fontSize(TABLE_FONT_SIZE);
      const height =
        Math.max(...cells.map((cell, i) => doc.heightOfString(withoutTugrikSign(cell) || ' ', cellOptions(i))))
        + TABLE_PADDING * 2;
      ensureRoom(doc, height);

      const top = doc.y;
      let x = MARGIN.left;
      doc.lineWidth(BORDER).strokeColor('#000000');
      cells.forEach((cell, i) => {
        doc.rect(x, top, widths[i]!, height).stroke();
        doc.text(withoutTugrikSign(cell), x + TABLE_PADDING, top + TABLE_PADDING, {
          ...cellOptions(i),
          align: bold ? 'center' : 'left',
        });
        x += widths[i]!;
      });
      doc.x = MARGIN.left;
      doc.y = top + height;
    };

    doc.moveDown(0.4);
    drawRow(columns.map((column) => column.header), true);
    for (const row of rows) drawRow(row, false);
    doc.fontSize(FONT_SIZE);
    doc.moveDown(0.6);
  }

  // ─── Blocks ───────────────────────────────────────────────────────────────

  /** Title, English subtitle, contract number, date and city — the Word's first four rows. */
  private drawTitleBlock(doc: PDFKit.PDFDocument, params: ContractPdfParams): void {
    doc.fillColor('#000000').font('bold').fontSize(FONT_SIZE).text(params.title, { align: 'center' });
    if (params.subtitle) {
      // The subtitle is pure Latin, so the built-in oblique face stands in for
      // the italic PT Sans we do not ship.
      doc.font('Helvetica-Oblique').fontSize(FONT_SIZE).text(params.subtitle, { align: 'center' });
    }

    doc.moveDown(1);
    doc.font('bold').fontSize(FONT_SIZE).text(`№: ${params.number}`, { align: 'left' });

    const dateLine = formatContractDateMn(params.contractDate);
    const top = doc.y;
    doc.font('body').text(dateLine, MARGIN.left, top, { width: CONTENT_WIDTH / 2, lineGap: LINE_GAP });
    doc.text(params.city ?? 'Улаанбаатар хот', MARGIN.left + CONTENT_WIDTH * 0.516, top, {
      width: CONTENT_WIDTH / 2,
      lineGap: LINE_GAP,
    });
    doc.x = MARGIN.left;
    doc.moveDown(2);
  }

  private drawBlock(doc: PDFKit.PDFDocument, block: ContractBlock, next?: ContractBlock): void {
    switch (block.kind) {
      case 'heading':
        doc.moveDown(1);
        this.breakBeforeStrandedHeading(doc, block, next);
        doc.font('bold').fontSize(FONT_SIZE).fillColor('#000000').text(block.text, MARGIN.left, doc.y, {
          width: CONTENT_WIDTH,
          align: 'center',
          lineGap: LINE_GAP,
        });
        doc.moveDown(0.6);
        return;

      case 'paragraph':
        this.drawParagraph(doc, block.lines.join(' '));
        return;

      case 'parties':
        this.drawParties(doc, block.columns);
    }
  }

  /**
   * §10 is a heading followed by a signature table that never splits, so
   * without this the heading closes one page and the table opens the next on
   * its own. Moving both to a fresh page keeps the signatures under the clause
   * that introduces them.
   */
  private breakBeforeStrandedHeading(doc: PDFKit.PDFDocument, heading: { text: string }, next?: ContractBlock): void {
    if (!next) return;

    doc.font('bold').fontSize(FONT_SIZE);
    const headingHeight =
      doc.heightOfString(heading.text, { width: CONTENT_WIDTH, align: 'center', lineGap: LINE_GAP })
      + doc.currentLineHeight() * 0.6;

    const following =
      next.kind === 'parties'
        ? partiesHeight(doc, next.columns) + doc.currentLineHeight()
        : Math.min(this.measureBlock(doc, next), doc.currentLineHeight() * KEEP_WITH_NEXT_LINES);

    if (strandsHeading(doc.y, headingHeight, following)) doc.addPage();
  }

  /** How tall a block would be if it were drawn at the current position. */
  private measureBlock(doc: PDFKit.PDFDocument, block: ContractBlock): number {
    switch (block.kind) {
      case 'heading':
        doc.font('bold').fontSize(FONT_SIZE);
        return doc.heightOfString(block.text, { width: CONTENT_WIDTH, align: 'center', lineGap: LINE_GAP });

      case 'paragraph':
        doc.font('body').fontSize(FONT_SIZE);
        return doc.heightOfString(block.lines.join(' '), {
          width: CONTENT_WIDTH,
          align: 'justify',
          indent: FIRST_LINE_INDENT,
          lineGap: LINE_GAP,
        });

      case 'parties':
        return partiesHeight(doc, block.columns);
    }
  }

  /** A justified clause whose leading number, and only that, is bold. */
  private drawParagraph(doc: PDFKit.PDFDocument, text: string): void {
    const options = {
      width: CONTENT_WIDTH,
      align: 'justify' as const,
      indent: FIRST_LINE_INDENT,
      lineGap: LINE_GAP,
    };
    doc.fontSize(FONT_SIZE).fillColor('#000000');

    const numbered = CLAUSE_NUMBER.exec(text);
    if (numbered) {
      doc.font('bold').text(numbered[1]!, MARGIN.left, doc.y, { ...options, continued: true });
      doc.font('body').text(numbered[2]!, { ...options, indent: 0 });
    } else {
      doc.font('body').text(text, MARGIN.left, doc.y, options);
    }
  }

  /** The bordered two-column signature table that closes the contract. */
  private drawParties(doc: PDFKit.PDFDocument, columns: [string[], string[]]): void {
    const columnWidth = CONTENT_WIDTH / 2;
    const textWidth = columnWidth - CELL_PADDING * 2;

    const tableHeight = partiesHeight(doc, columns);

    doc.moveDown(1);
    if (doc.y + tableHeight > PAGE.height - MARGIN.bottom) doc.addPage();

    const top = doc.y;
    doc.font('body').fontSize(FONT_SIZE);
    doc.lineWidth(BORDER).strokeColor('#000000');
    doc.rect(MARGIN.left, top, CONTENT_WIDTH, tableHeight).stroke();
    doc
      .moveTo(MARGIN.left + columnWidth, top)
      .lineTo(MARGIN.left + columnWidth, top + tableHeight)
      .stroke();

    columns.forEach((lines, index) => {
      let y = top + CELL_PADDING;
      const x = MARGIN.left + index * columnWidth + CELL_PADDING;
      for (const line of lines) {
        const isLabel = PARTY_LABEL.test(line);
        doc.font(isLabel ? 'bold' : 'body').text(line || ' ', x, y, { width: textWidth, lineGap: LINE_GAP });
        y += doc.heightOfString(line || ' ', { width: textWidth, lineGap: LINE_GAP });
      }
    });

    doc.x = MARGIN.left;
    doc.y = top + tableHeight;
  }

  /** The e-signature audit line, below the paper signature block. */
  private drawSignatureStamp(doc: PDFKit.PDFDocument, params: ContractPdfParams): void {
    if (!params.signedAt) return;
    doc.moveDown(1.5);
    doc
      .font('body')
      .fontSize(8.5)
      .fillColor('#555555')
      .text(
        `Цахимаар баталгаажсан: ${params.signedAt.toISOString().replace('T', ' ').slice(0, 19)} UTC${
          params.signedIp ? ` · IP: ${params.signedIp}` : ''
        }`,
        MARGIN.left,
        doc.y,
        { width: CONTENT_WIDTH },
      );
  }
}

// ─── Running header and footer ──────────────────────────────────────────────

function drawLetterhead(doc: PDFKit.PDFDocument): void {
  doc.image(LOGO, MARGIN.left, HEADER_TOP, { width: LOGO_WIDTH });
}

/**
 * Whether a heading drawn at `y` would be cut off from the block beneath it.
 * A heading already at the top of its page is never moved — there is nothing
 * above it to escape, and breaking again would only emit a blank sheet.
 */
export function strandsHeading(y: number, headingHeight: number, followingHeight: number): boolean {
  if (y <= MARGIN.top) return false;
  return y + headingHeight + followingHeight > PAGE.height - MARGIN.bottom;
}

/** Starts a new page when `height` would not fit above the bottom margin. */
function ensureRoom(doc: PDFKit.PDFDocument, height: number): void {
  if (doc.y > MARGIN.top && doc.y + height > PAGE.height - MARGIN.bottom) doc.addPage();
}

/** The two columns of the signature table are the same height; the taller one sets it. */
function partiesHeight(doc: PDFKit.PDFDocument, columns: [string[], string[]]): number {
  const textWidth = CONTENT_WIDTH / 2 - CELL_PADDING * 2;
  doc.font('body').fontSize(FONT_SIZE);
  const heights = columns.map((lines) =>
    lines.reduce((sum, line) => sum + doc.heightOfString(line || ' ', { width: textWidth, lineGap: LINE_GAP }), 0),
  );
  return Math.max(...heights) + CELL_PADDING * 2;
}

/**
 * What every sheet after the first carries in place of the letterhead: the
 * contract it continues, and where it sits in the whole. A signature page can
 * legitimately hold little more than the signature table, so on its own it
 * proves nothing — `Хуудас 5 / 5` beside the contract number is what makes a
 * page pulled out, swapped or appended visible on the paper itself.
 *
 * `bufferPages` is what lets this run last, once the total is known.
 */
function drawRunningMarks(doc: PDFKit.PDFDocument, head: string): void {
  const { start, count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i += 1) {
    doc.switchToPage(start + i);
    // The footer sits below the text column, and pdfkit would answer that by
    // starting yet another page — so the bottom margin is lifted for the write.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    if (i > 0) {
      doc
        .font('body')
        .fontSize(8.5)
        .fillColor('#555555')
        .text(`${head} — үргэлжлэл`, MARGIN.left, CONTINUATION_BASELINE, {
          width: CONTENT_WIDTH,
          lineBreak: false,
        });
      doc
        .lineWidth(BORDER)
        .strokeColor('#bbbbbb')
        .moveTo(MARGIN.left, CONTINUATION_RULE)
        .lineTo(MARGIN.left + CONTENT_WIDTH, CONTINUATION_RULE)
        .stroke();
    }

    doc
      .font('body')
      .fontSize(9)
      .fillColor('#000000')
      .text(`Хуудас ${i + 1} / ${count}`, MARGIN.left, FOOTER_BASELINE, { width: CONTENT_WIDTH, align: 'center' });

    doc.page.margins.bottom = bottom;
  }
}

/** `2026 оны 09-р сарын 02-ны өдөр`, the way the Word file dates a contract. */
export function formatContractDateMn(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()} оны ${month}-р сарын ${day}-ны өдөр`;
}
