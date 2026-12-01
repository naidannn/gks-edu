/**
 * The office as it signs a document — the party block the main contract's
 * §10 prints (`contract-body.template.ts`), repeated on the appendix (1C-45)
 * and the collateral contract (1C-46). One place, so a new phone number or the
 * `info@gksedu.mn` switch of 1C-34 is one edit for the printed sheets.
 *
 * The contract template itself is stored per version in the database and is
 * not read from here.
 */
export const COMPANY = {
  legalName: '“Жи Кэй Эс Эдү Групп” ХХК',
  address: 'УБ, СБД 1-р хороо, 5-р хороолол, Эко тауэр 1707 тоот',
  phones: '77109000, 90007735',
  email: 'gksedugroup@gmail.com',
  /**
   * Who signs for the company. The office writes the director as
   * `Б. Нандин-Эрдэнэ`; the full surname (овог) is not known yet, so it prints
   * a blank line to fill in by pen.
   *
   * The register number is a person's national ID, so it is kept out of git
   * and read from `COMPANY_DIRECTOR_REGISTER` when a sheet is drawn; unset, it
   * prints a blank line too.
   */
  representative: {
    position: 'Гүйцэтгэх захирал',
    shortName: 'Б. Нандин-Эрдэнэ',
    lastName: null as string | null,
    firstName: 'Нандин-Эрдэнэ',
    get registerNumber(): string | null {
      return process.env.COMPANY_DIRECTOR_REGISTER?.trim() || null;
    },
  },
} as const;
