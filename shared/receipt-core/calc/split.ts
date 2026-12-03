/**
 * Receipt split calculation (REQUIREMENTS A5).
 *
 * All money is in integer cents. The friend's share F is computed as an exact
 * fraction and rounded once, at the end, towards −∞: friend = ⌊F⌋, me = T − ⌊F⌋.
 * No floating point is used for money.
 */
import type { GroupDiscount, RowType } from '../types.ts';
import { add, compare, divide, floor, fromInteger, multiply, ZERO, type Fraction } from './rational.ts';

export type { Fraction } from './rational.ts';

/** Split choice of a row (VR-09): Kokonaan = 'full', Puoliksi = 'half', Poista = 'none'. */
export type Share = 'full' | 'half' | 'none';

/** 'item' rows are eligible for discounts; 'bottle-return' rows are not (same as RowType). */
export type RowKind = RowType;

export interface SplitRow {
  kind: RowKind;
  /**
   * aᵢ: the row total in cents, including item-specific discounts and the
   * item's deposit (e.g. 0,95 € + 0,15 € deposit = 110), but not its share of a
   * group discount. Bottle returns are negative.
   */
  amountCents: number;
  share: Share;
}

/** A discount shared by several item rows, allocated in proportion to their amounts (A5). */
export type SplitGroupDiscount = Readonly<GroupDiscount>;

export interface SplitInput {
  rows: readonly SplitRow[];
  /** Group discounts; omitted or empty when none. */
  groupDiscounts?: readonly SplitGroupDiscount[];
  /** D: the whole-purchase discount in cents, ≤ 0 (0 = no discount). */
  purchaseDiscountCents: number;
}

export interface SplitResult {
  /** T: sum of all row amounts plus the group discounts and D. */
  totalCents: number;
  /** ⌊F⌋: what the friend pays; negative means "Maksat kaverille". */
  friendCents: number;
  /** T − ⌊F⌋. */
  myCents: number;
  /** F: the friend's exact share in cents. */
  friendExactCents: Fraction;
}

/**
 * Splits a receipt between me and the friend (A5).
 *
 * Throws RangeError for invalid input:
 * - an amount that is not a safe integer
 * - an unknown share or row kind
 * - a positive bottle return (returns are always ≤ 0)
 * - an invalid group discount: positive, empty, a row index out of range, not an
 *   item row or already in another group, rows whose sum A is not positive, or
 *   a discount larger than A
 * - a positive purchase discount
 * - a non-zero purchase discount when the sum B of the eligible ('item') rows,
 *   including their group discount shares, is not positive (nothing to allocate it to)
 * - a purchase discount larger than B (|D| > B: an impossible receipt, most
 *   likely a recognition error)
 * - a result outside the safe integer range.
 */
export function splitReceipt(input: SplitInput): SplitResult {
  const discount = toBigCents(input.purchaseDiscountCents, 'purchaseDiscountCents');
  if (discount > 0n) throw new RangeError('purchaseDiscountCents must be ≤ 0');

  const rows = input.rows.map((row, index) => {
    if (!Object.hasOwn(SHARE_WEIGHT, row.share)) throw new RangeError(`rows[${index}].share is invalid`);
    if (row.kind !== 'item' && row.kind !== 'bottle-return') throw new RangeError(`rows[${index}].kind is invalid`);
    const amount = toBigCents(row.amountCents, `rows[${index}].amountCents`);
    if (row.kind === 'bottle-return' && amount > 0n) throw new RangeError(`rows[${index}] bottle return must be ≤ 0`);
    return { ...row, amount };
  });

  // eᵢ = aᵢ + gᵢ: each row with its exact share of a group discount (gᵢ = G·aᵢ/A).
  const effective = rows.map((row) => fromInteger(row.amount));
  let groupTotal = 0n;
  const grouped = new Set<number>();
  (input.groupDiscounts ?? []).forEach((group, groupIndex) => {
    const name = `groupDiscounts[${groupIndex}]`;
    const groupDiscount = toBigCents(group.discountCents, `${name}.discountCents`);
    if (groupDiscount > 0n) throw new RangeError(`${name}.discountCents must be ≤ 0`);
    if (group.rowIndexes.length === 0) throw new RangeError(`${name} has no rows`);
    let groupSum = 0n;
    for (const index of group.rowIndexes) {
      const row = Number.isInteger(index) ? rows[index] : undefined;
      if (!row || row.kind !== 'item') throw new RangeError(`${name}: row ${index} is not an item row`);
      if (grouped.has(index)) throw new RangeError(`${name}: row ${index} is already in a group`);
      grouped.add(index);
      groupSum += row.amount;
    }
    if (groupSum <= 0n) throw new RangeError(`${name}: the rows must have a positive sum`);
    if (-groupDiscount > groupSum) throw new RangeError(`${name}: the discount cannot exceed the rows' sum`);
    for (const index of group.rowIndexes) {
      const share = divide(fromInteger(groupDiscount * rows[index]!.amount), fromInteger(groupSum));
      effective[index] = add(effective[index]!, share);
    }
    groupTotal += groupDiscount;
  });

  // B: the purchase discount basis, Σ eᵢ over the eligible (item) rows (bᵢ = eᵢ).
  const basis = rows.reduce((sum, row, index) => (row.kind === 'item' ? add(sum, effective[index]!) : sum), ZERO);
  const purchaseDiscount = fromInteger(discount);
  if (discount !== 0n && compare(basis, ZERO) <= 0) {
    throw new RangeError('A purchase discount needs eligible item rows with a positive sum');
  }
  if (discount !== 0n && compare(fromInteger(-discount), basis) > 0) {
    throw new RangeError('The purchase discount cannot exceed the sum of the eligible rows');
  }

  // Item rows: eᵢ + dᵢ = eᵢ·(B + D)/B; bottle returns take no discount.
  const itemFactor = discount === 0n ? fromInteger(1n) : divide(add(basis, purchaseDiscount), basis);
  // F = Σ wᵢ·(eᵢ + dᵢ), with wᵢ = 1 (full), ½ (half), 0 (none).
  let friendExact = ZERO;
  rows.forEach((row, index) => {
    const value = row.kind === 'item' ? multiply(effective[index]!, itemFactor) : effective[index]!;
    friendExact = add(friendExact, multiply(SHARE_WEIGHT[row.share], value));
  });

  const total = rows.reduce((sum, row) => sum + row.amount, 0n) + groupTotal + discount;
  const friend = floor(friendExact);
  return {
    totalCents: toSafeNumber(total),
    friendCents: toSafeNumber(friend),
    myCents: toSafeNumber(total - friend),
    friendExactCents: friendExact,
  };
}

const SHARE_WEIGHT: Record<Share, Fraction> = {
  full: { numerator: 1n, denominator: 1n },
  half: { numerator: 1n, denominator: 2n },
  none: ZERO,
};

function toBigCents(value: number, name: string): bigint {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${name} must be a safe integer number of cents`);
  return BigInt(value);
}

function toSafeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Result is outside the safe integer range');
  }
  return Number(value);
}

