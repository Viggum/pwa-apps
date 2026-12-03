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

/** "ke 12.34": the calculation is at most 24 h old, so the weekday is enough. */
export function readTime(createdAt: string): string {
  return new Date(createdAt).toLocaleString('fi-FI', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

export function resumeText(calc: Calculation, summary: CalculationSummary): string {
  return `Edellinen kuitti luettu ${readTime(calc.createdAt)}: ${calc.rows.length} riviä, yhteensä ${formatCents(summary.totalCents)} €. Se säilyy 24 tuntia lukemisesta.`;
}

/** The summary at the top of the review (VR-08): rows, printed total and their difference. */
export interface SummaryView {
  rows: string;
  printed: string;
  difference: string;
  /** ok: matches; off: differs; unknown: no printed total. */
  state: 'ok' | 'off' | 'unknown';
  note: string;
}

export function summaryView(summary: CalculationSummary): SummaryView {
  const rows = `${formatCents(summary.totalCents)} €`;
  if (summary.printedTotalCents === null || summary.differenceCents === null) {
    return { rows, printed: 'ei tiedossa', difference: '–', state: 'unknown', note: 'Loppusumma ei ole tiedossa. Lisää se kuitilta, niin näet, täsmäävätkö rivit.' };
  }
  const printed = `${formatCents(summary.printedTotalCents)} €`;
  const d = summary.differenceCents;
  if (d === 0) return { rows, printed, difference: '0,00 €', state: 'ok', note: 'Rivit täsmäävät kuitin loppusummaan.' };
  return {
    rows,
    printed,
    difference: `${d > 0 ? '+' : ''}${formatCents(d)} €`,
    state: 'off',
    note: d < 0 ? 'Riveiltä puuttuu rahaa: jokin rivi puuttuu tai on luettu liian pieneksi.' : 'Riveillä on liikaa rahaa: jokin rivi on ylimääräinen tai luettu liian suureksi.',
  };
}

/** Why the row should be checked, for the editor's heading; '' when nothing. */
export function issueText(row: CalcRow): string {
  const issues = rowIssues(row);
  return issues.length === 0 ? '' : `Tarkista: ${issues.map((i) => ISSUE_TEXTS[i]).join(', ')}.`;
}

/** The first row with an issue that has not been looked at in this pass. */
export function nextIssueRow(calc: Calculation, seen: ReadonlySet<string>): CalcRow | null {
  return calc.rows.find((row) => !seen.has(row.id) && rowIssues(row).length > 0) ?? null;
}

export function groupLine(calc: Calculation, rowIds: readonly string[]): string {
  const names = rowIds.map((id) => calc.rows.find((r) => r.id === id)).filter((r) => r !== undefined).map(rowName);
  return `koskee rivejä: ${names.join(', ')}`;
}

/** The result bar (VR-13, VR-14): what the friend pays is the largest text. */
export interface ResultView {
  headline: string;
  detail: string;
}

const SPLIT_PROBLEM_TEXTS: Record<NonNullable<CalculationSummary['splitProblem']>, string> = {
  'purchase-discount': 'Koko ostoksen alennus on suurempi kuin tuoterivit. Tarkista alennus.',
  'group-discount': 'Ryhmäalennus on suurempi kuin sen rivit. Tarkista alennus.',
  rows: 'Rivien summia ei voi jakaa. Tarkista rivit.',
};

export function resultView(summary: CalculationSummary): ResultView {
  if (summary.split === null) return { headline: 'Jakoa ei voi laskea', detail: SPLIT_PROBLEM_TEXTS[summary.splitProblem ?? 'rows'] };
  const { friendCents, myCents, totalCents } = summary.split;
  // A negative share means I owe the friend (A5), e.g. when only a bottle return is theirs.
  const headline = friendCents >= 0 ? `Kaveri maksaa ${formatCents(friendCents)} €` : `Maksat kaverille ${formatCents(-friendCents)} €`;
  return { headline, detail: `Kuitti ${formatCents(totalCents)} € · Oma osuus ${formatCents(myCents)} €` };
}
