/**
 * The block model of the office's shorter printed documents — the contract
 * appendix (1C-45) and the collateral contract (1C-46).
 *
 * The main contract is admin-edited text with a few markers
 * (`contract-document.ts`), because staff rewrite it. These two are fixed
 * Word forms with bullet lists, tick boxes and a property table, so their
 * builders produce the blocks directly and `ContractPdfService.renderSheet`
 * draws them with the contract's own page, letterhead and signature table.
 */
export type SheetBlock =
  | { kind: 'heading'; text: string }
  /** A justified clause; a leading `1.2 ` number is set bold. */
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullets'; items: string[] }
  /** An empty box the signer ticks by hand, with its label. */
  | { kind: 'check'; label: string }
  | { kind: 'table'; columns: SheetTableColumn[]; rows: string[][] }
  /** The bordered two-column signature table; an all-caps line is its bold label. */
  | { kind: 'parties'; columns: [string[], string[]] };

export interface SheetTableColumn {
  header: string;
  /** Share of the text column, 0–1; the shares of one table add up to 1. */
  width: number;
}

export interface SheetMetaRow {
  left: string;
  /** Set at the right half of the line — the city beside the date. */
  right?: string;
  bold?: boolean;
}

export interface SheetParams {
  /** Bold, centred, one line each. */
  titleLines: string[];
  meta: SheetMetaRow[];
  blocks: SheetBlock[];
  /** What every sheet after the first names at its head: `Барьцааны гэрээ №: …`. */
  runningHead: string;
}

/** A blank to fill in by pen, the length the office's Word forms use. */
export const BLANK = '______________';

export function orBlank(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : BLANK;
}
