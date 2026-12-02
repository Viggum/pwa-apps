/**
 * Receipt split calculation (REQUIREMENTS A5).
 *
 * All money is in integer cents. The friend's share F is computed as an exact
 * fraction and rounded once, at the end, towards −∞: friend = ⌊F⌋, me = T − ⌊F⌋.
 * No floating point is used for money.
 */

/** Split choice of a row (VR-09): Kokonaan = 'full', Puoliksi = 'half', Poista = 'none'. */
export type Share = 'full' | 'half' | 'none';

/** 'item' rows are eligible for the whole-purchase discount; 'bottle-return' rows are not. */
export type RowKind = 'item' | 'bottle-return';

export interface SplitRow {
  kind: RowKind;
  /**
   * aᵢ: the row total in cents, including item-specific discounts and the
   * item's deposit (e.g. 0,95 € + 0,15 € deposit = 110). Bottle returns are negative.
   * For 'item' rows this is also the discount basis bᵢ.
   */
  amountCents: number;
  share: Share;
}

export interface SplitInput {
  rows: readonly SplitRow[];
  /** D: the whole-purchase discount in cents, ≤ 0 (0 = no discount). */
  purchaseDiscountCents: number;
}

/** An exact rational number; denominator > 0, not necessarily in lowest terms. */
export interface Fraction {
  numerator: bigint;
  denominator: bigint;
}

export interface SplitResult {
  /** T: sum of all row amounts plus D. */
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
 * - a positive purchase discount
 * - a non-zero purchase discount when the sum B of the eligible ('item') rows
 *   is not positive (nothing to allocate it to)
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

  // B: the discount basis, the sum of the eligible rows (bᵢ = aᵢ for items).
  const basis = rows.reduce((sum, row) => (row.kind === 'item' ? sum + row.amount : sum), 0n);
  if (discount !== 0n && basis <= 0n) {
    throw new RangeError('A purchase discount needs eligible item rows with a positive sum');
  }
  if (discount !== 0n && -discount > basis) {
    throw new RangeError('The purchase discount cannot exceed the sum of the eligible rows');
  }

  // With dᵢ = D·bᵢ/B, every (aᵢ + dᵢ) is an integer over B. Scaling by S = B
  // (or 1 without a discount) and the half weight by 2 keeps F exact:
  // F = Σ wᵢ·(aᵢ·S + D·bᵢ) / (2·S), where wᵢ = 2 (full), 1 (half), 0 (none).
  const scale = discount === 0n ? 1n : basis;
  let numerator = 0n;
  for (const row of rows) {
    const allocatedDiscount = row.kind === 'item' ? discount * row.amount : 0n;
    numerator += SHARE_WEIGHT[row.share] * (row.amount * scale + allocatedDiscount);
  }
  const denominator = 2n * scale;

  const total = rows.reduce((sum, row) => sum + row.amount, 0n) + discount;
  const friend = floorDiv(numerator, denominator);
  return {
    totalCents: toSafeNumber(total),
    friendCents: toSafeNumber(friend),
    myCents: toSafeNumber(total - friend),
    friendExactCents: { numerator, denominator },
  };
}

const SHARE_WEIGHT: Record<Share, bigint> = { full: 2n, half: 1n, none: 0n };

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

/** ⌊n / d⌋ for d > 0, rounding towards −∞ (BigInt division truncates towards 0). */
function floorDiv(n: bigint, d: bigint): bigint {
  const quotient = n / d;
  return n % d !== 0n && n < 0n ? quotient - 1n : quotient;
}
