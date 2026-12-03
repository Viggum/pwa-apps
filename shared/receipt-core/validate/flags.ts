/**
 * Row uncertainty flags (IMPLEMENTATION_PLAN B4 "Tarkistukset ja varmuus", TV-09) and
 * receipt-level warning codes (TV-08). Codes are stable identifiers; the UI maps them to
 * Finnish texts. Warnings never contain product names.
 */
export const ROW_FLAGS = [
  /** Recognition confidence below the threshold. */
  'low-confidence',
  /** Quantity × unit price does not match the printed price. */
  'quantity-mismatch',
  /** A name without a price. */
  'missing-price',
  /** A price without a name. */
  'missing-name',
  /** A discount line with no item before it. */
  'orphan-discount',
  /** A deposit line with no item before it. */
  'orphan-deposit',
  /** The deposit was attached to an earlier item than the one directly above it. */
  'deposit-not-adjacent',
  /** Letters in the price were read as digits (e.g. O -> 0). */
  'digit-correction',
  /** Name and price were paired across lines (pasted text in a different order). */
  'reordered',
  /** A group discount does not match the price printed in the group header. */
  'group-mismatch',
  /** An item whose final total is zero or negative. */
  'non-positive-item',
  /** A group discount whose header gives no count and price to check it against. */
  'group-unverified',
  /** The price may have a thousands part ("1 234,56" or a leading zero). */
  'thousands-separator',
  /** A row starting with a payment word before any total line (e.g. a gift card bought, or a payment). */
  'possible-payment',
  /**
   * A line worded like a discount has a positive amount: its minus sign may be lost in
   * recognition. Set on that row and on the item above it, which the discount belongs to.
   */
  'unsigned-discount',
  /** The price is beside the column of the other prices (a few characters off); check it. */
  'price-off-column',
  /**
   * The name came from the line above the first item, before the item region began
   * (a name printed without a price, its quantity and total on the next line). That
   * line may be header text instead, e.g. the seller's name.
   */
  'name-from-header',
] as const;
export type RowFlag = (typeof ROW_FLAGS)[number];

/** Receipt-level warnings. `total-difference:<cents>` carries computed − printed total. */
export const WARNING_CODES = [
  'no-text-layer',
  'no-rows',
  'total-not-found',
  'total-difference',
  'unattached-quantity',
  /** Recognition failed for this receipt (broken or protected file, input limits). */
  'recognition-error',
  /** The text detector hit its box limit; text further down may be missing. */
  'too-many-text-regions',
] as const;
export type WarningCode = (typeof WARNING_CODES)[number];

export function totalDifferenceWarning(differenceCents: number): string {
  return `total-difference:${differenceCents}`;
}
