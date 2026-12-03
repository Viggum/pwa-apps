/**
 * Everything the views show that is derived from the calculation: the friend's share
 * (always from the A5 calculation core, never computed here), the difference to the
 * printed total and which rows still need checking (VR-08, VR-13, VR-14).
 */
import { splitReceipt, type SplitResult } from '../../../shared/receipt-core/calc/split.ts';
import { hasQuantityMismatch } from '../../../shared/receipt-core/validate/validate-draft.ts';
import type { Calculation, CalcRow } from './calculation.ts';

/** Why a row should be looked at. */
export type RowIssue =
  /** Recognition was uncertain and the user has not checked the row yet. */
  | 'unchecked'
  /** Quantity × unit price does not match the price (also after an edit). */
  | 'quantity-mismatch'
  /** An item row with no name. */
  | 'no-name';

export function rowIssues(row: CalcRow): RowIssue[] {
  const issues: RowIssue[] = [];
  if (!row.checked && row.recognitionFlags.length > 0) issues.push('unchecked');
  if (hasQuantityMismatch(row)) issues.push('quantity-mismatch');
  if (row.type === 'item' && row.name.trim() === '') issues.push('no-name');
  return issues;
}

/**
 * Why the rows cannot be split; the UI shows a Finnish text for each.
 * - purchase-discount: the whole-purchase discount is larger than the eligible rows
 * - group-discount: a group discount is larger than its rows (or its rows are not positive)
 * - rows: something else in the rows (should not happen with checked input)
 */
export type SplitProblem = 'purchase-discount' | 'group-discount' | 'rows';

export interface CalculationSummary {
  /** T: rows + group discounts + D (A5). */
  totalCents: number;
  printedTotalCents: number | null;
  /** T − printed total; null when the printed total is not known. */
  differenceCents: number | null;
  /** The split; null when the rows cannot be split (see splitProblem). */
  split: SplitResult | null;
  splitProblem: SplitProblem | null;
  /** Rows that have at least one issue. */
  rowsWithIssues: number;
}

function trySplit(calc: Calculation, withGroups: boolean, withPurchaseDiscount: boolean): SplitResult | null {
  const index = new Map(calc.rows.map((row, i) => [row.id, i]));
  try {
    return splitReceipt({
      rows: calc.rows.map((row) => ({ kind: row.type, amountCents: row.totalCents, share: row.share })),
      groupDiscounts: withGroups
        ? calc.groupDiscounts.map((g) => ({ rowIndexes: g.rowIds.map((id) => index.get(id)!), discountCents: g.discountCents }))
        : [],
      purchaseDiscountCents: withPurchaseDiscount ? calc.purchaseDiscountCents : 0,
    });
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

export function summarize(calc: Calculation): CalculationSummary {
  const split = trySplit(calc, true, true);
  let splitProblem: SplitProblem | null = null;
  if (split === null) {
    // Find the part the calculation core refused by leaving the discounts out one at a time.
    if (trySplit(calc, true, false) !== null) splitProblem = 'purchase-discount';
    else if (trySplit(calc, false, false) !== null) splitProblem = 'group-discount';
    else splitProblem = 'rows';
  }
  // T comes from the calculation core; the plain sum is only for showing a total while the split is not possible.
  let plainTotal = calc.purchaseDiscountCents;
  for (const row of calc.rows) plainTotal += row.totalCents;
  for (const group of calc.groupDiscounts) plainTotal += group.discountCents;
  const totalCents = split?.totalCents ?? plainTotal;
  return {
    totalCents,
    printedTotalCents: calc.printedTotalCents,
    differenceCents: calc.printedTotalCents === null ? null : totalCents - calc.printedTotalCents,
    split,
    splitProblem,
    rowsWithIssues: calc.rows.filter((row) => rowIssues(row).length > 0).length,
  };
}
