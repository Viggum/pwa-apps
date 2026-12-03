/**
 * Finnish texts of the read result and the "continue" offer. No DOM, so they can be
 * tested in Node. Amounts come from the state and are only formatted here (A5).
 */
import { formatCents, formatQuantity } from '../../../shared/ui/format.ts';
import type { Calculation, CalcRow } from '../state/calculation.ts';
import { rowIssues, type CalculationSummary, type RowIssue } from '../state/summary.ts';

const ISSUE_TEXTS: Record<RowIssue, string> = {
  unchecked: 'tunnistus epävarma',
  'quantity-mismatch': 'määrä × hinta ei täsmää',
  'no-name': 'nimi puuttuu',
};

export const rowName = (row: CalcRow): string => (row.name.trim() === '' ? '(nimetön rivi)' : row.name);

/** The line under a row: quantity, discount, deposit, bottle return and what to check. */
export function rowDetail(row: CalcRow): string {
  const parts: string[] = [];
  if (row.type === 'bottle-return') parts.push('pullonpalautus');
  const quantity = formatQuantity(row.quantity, row.unit);
  if (quantity !== '') parts.push(row.unitPriceCents === null ? quantity : `${quantity} × ${formatCents(row.unitPriceCents)} €`);
  if (row.discountCents !== 0) parts.push(`alennus ${formatCents(row.discountCents)} €`);
  if (row.depositCents !== 0) parts.push(`pantti ${formatCents(row.depositCents)} €`);
  const issues = rowIssues(row);
  if (issues.length > 0) parts.push(`Tarkista: ${issues.map((i) => ISSUE_TEXTS[i]).join(', ')}`);
  return parts.join(' · ');
}

export function rowsText(calc: Calculation, summary: CalculationSummary): string {
  const rows = calc.rows.length === 1 ? '1 ostosrivi' : `${calc.rows.length} ostosriviä`;
  const check =
    summary.rowsWithIssues === 0
      ? 'Tunnistus ei merkinnyt tarkistettavaa, mutta vertaa silti kuittiin.'
      : summary.rowsWithIssues === 1
        ? '1 rivi kannattaa tarkistaa.'
        : `${summary.rowsWithIssues} riviä kannattaa tarkistaa.`;
  return `${calc.chain === null ? '' : `${calc.chain}: `}${rows}. ${check}`;
}

/** The total and its difference to the printed total; amounts are never adjusted to match (A5). */
export function totalText(summary: CalculationSummary): string {
  const total = formatCents(summary.totalCents);
  if (summary.printedTotalCents === null) return `Rivit yhteensä ${total} €. Kuitin loppusummaa ei löytynyt.`;
  if (summary.differenceCents === 0) return `Yhteensä ${total} € – täsmää kuitin loppusummaan.`;
  const difference = summary.differenceCents!;
  return `Rivit yhteensä ${total} €, kuitin loppusumma ${formatCents(summary.printedTotalCents)} €. Erotus ${difference > 0 ? '+' : ''}${formatCents(difference)} €: jokin rivi puuttuu tai on luettu väärin.`;
}

export function extraLines(calc: Calculation): string[] {
  const lines = calc.groupDiscounts.map((g) => `Ryhmäalennus ${formatCents(g.discountCents)} € (${g.rowIds.length} riviä)`);
  if (calc.purchaseDiscountCents !== 0) lines.push(`Koko ostoksen alennus ${formatCents(calc.purchaseDiscountCents)} €`);
  return lines;
}

/** "ke 12.34": the calculation is at most 24 h old, so the weekday is enough. */
export function readTime(createdAt: string): string {
  return new Date(createdAt).toLocaleString('fi-FI', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

export function resumeText(calc: Calculation, summary: CalculationSummary): string {
  return `Edellinen kuitti luettu ${readTime(calc.createdAt)}: ${calc.rows.length} riviä, yhteensä ${formatCents(summary.totalCents)} €. Se säilyy 24 tuntia lukemisesta.`;
}
