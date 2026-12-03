/**
 * Checks and confidence (IMPLEMENTATION_PLAN B4 "Tarkistukset ja varmuus", TV-08, TV-09).
 * Adds uncertainty flags to rows and receipt-level warnings. Never changes amounts:
 * a difference between the rows and the printed total is reported, not fixed.
 * Pure: returns a new draft.
 */
import type { DraftRow, ReceiptDraft, ReceiptRow } from '../types.ts';
import { totalDifferenceWarning, type RowFlag } from './flags.ts';

export interface ValidationOptions {
  /**
   * Rows built from boxes below this confidence are flagged. Calibrated in V5 on the dev
   * set for M1, whose box confidence is its least certain character: with 0.7 (and the
   * unsigned-discount flag) 31 of 33 wrong photo rows were flagged over three image
   * sizes, about half of the flagged rows being correct; the earlier mean-based 0.8
   * flagged half of the wrong rows. M4 and M5 report 1; M2 is only a comparison.
   */
  minConfidence: number;
  /** Allowed difference of quantity × unit price from the printed price for weighed items. */
  weightToleranceCents: number;
}

export const DEFAULT_VALIDATION_OPTIONS: ValidationOptions = { minConfidence: 0.7, weightToleranceCents: 1 };

/** Quantity × unit price in cents (half up), integers only; null when not printed. */
export function extendedCents(row: ReceiptRow): number | null {
  if (row.quantity === null || row.unitPriceCents === null) return null;
  const milli = Math.round(row.quantity * 1000);
  return Math.floor((milli * row.unitPriceCents + 500) / 1000);
}

/**
 * True when quantity × unit price does not match the row's price before discount and
 * deposit (TV-09). Also used by the app after the user edits a row: amounts are never
 * recomputed, a mismatch is shown instead.
 */
export function hasQuantityMismatch(row: ReceiptRow, weightToleranceCents = DEFAULT_VALIDATION_OPTIONS.weightToleranceCents): boolean {
  const extended = extendedCents(row);
  if (extended === null) return false;
  const printed = row.totalCents - row.discountCents - row.depositCents;
  const tolerance = row.unit === 'kg' ? weightToleranceCents : 0;
  return Math.abs(extended - printed) > tolerance;
}

function rowFlags(row: DraftRow, options: ValidationOptions): RowFlag[] {
  const flags: RowFlag[] = [];
  if (row.confidence < options.minConfidence) flags.push('low-confidence');
  if (!/\p{L}/u.test(row.name)) flags.push('missing-name');
  if (hasQuantityMismatch(row, options.weightToleranceCents)) flags.push('quantity-mismatch');
  if (row.type === 'item' && row.totalCents <= 0 && !row.flags.includes('missing-price')) flags.push('non-positive-item');
  return flags;
}

/** Σ row totals + Σ group discounts + purchase discount (the receipt total T of A5). */
export function computedTotalCents(draft: ReceiptDraft): number {
  let sum = draft.purchaseDiscountCents;
  for (const g of draft.groupDiscounts) sum += g.discountCents;
  for (const r of draft.rows) sum += r.totalCents;
  return sum;
}

export function validateDraft(draft: ReceiptDraft, options: ValidationOptions = DEFAULT_VALIDATION_OPTIONS): ReceiptDraft {
  const rows = draft.rows.map((row) => {
    const flags = [...row.flags];
    for (const f of rowFlags(row, options)) if (!flags.includes(f)) flags.push(f);
    return { ...row, flags };
  });
  const warnings = [...draft.warnings];
  if (rows.length === 0) warnings.push('no-rows');
  if (draft.printedTotalCents === null) warnings.push('total-not-found');
  else {
    const difference = computedTotalCents({ ...draft, rows }) - draft.printedTotalCents;
    if (difference !== 0) warnings.push(totalDifferenceWarning(difference));
  }
  return { ...draft, rows, warnings };
}
