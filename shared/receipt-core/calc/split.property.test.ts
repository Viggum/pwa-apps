import fc from 'fast-check';
import { describe, it } from 'vitest';
import { splitReceipt, type Fraction, type Share, type SplitInput, type SplitRow } from './split.ts';

/** Fixed seed for reproducibility; fast-check also prints the seed and path on failure. */
const SEED = 20261203;
const RUNS = 500;
const params = { seed: SEED, numRuns: RUNS };

const MAX_ROW = 160_000; // 60 rows * 160 000 = 9,6 M cents

const shareArb: fc.Arbitrary<Share> = fc.constantFrom('full', 'half', 'none');

const itemRow: fc.Arbitrary<SplitRow> = fc.record({
  kind: fc.constant('item' as const),
  // Mostly positive prices, sometimes negative (item-specific discount lines).
  amountCents: fc.oneof(
    { weight: 8, arbitrary: fc.integer({ min: 0, max: MAX_ROW }) },
    { weight: 1, arbitrary: fc.integer({ min: -MAX_ROW, max: 0 }) },
    { weight: 1, arbitrary: fc.integer({ min: 0, max: 5 }) },
  ),
  share: shareArb,
});

const bottleRow: fc.Arbitrary<SplitRow> = fc.record({
  kind: fc.constant('bottle-return' as const),
  amountCents: fc.oneof(
    { weight: 4, arbitrary: fc.integer({ min: -50, max: 0 }) },
    { weight: 1, arbitrary: fc.integer({ min: -MAX_ROW, max: 0 }) },
  ),
  share: shareArb,
});

const rowsArb = fc.array(fc.oneof({ weight: 3, arbitrary: itemRow }, { weight: 1, arbitrary: bottleRow }), {
  minLength: 0,
  maxLength: 60,
});

/** A valid input: D is non-zero only when B > 0 (and then within [-B, 0]). */
const inputArb: fc.Arbitrary<SplitInput> = rowsArb.chain((rows) => {
  const B = rows.filter((r) => r.kind === 'item').reduce((s, r) => s + r.amountCents, 0);
  const discount =
    B > 0
      ? fc.oneof({ weight: 1, arbitrary: fc.constant(0) }, { weight: 2, arbitrary: fc.integer({ min: -B, max: 0 }) })
      : fc.constant(0);
  return discount.map((purchaseDiscountCents) => ({ rows, purchaseDiscountCents }));
});

/** Minimal exact rational arithmetic on bigint (always normalised, denominator > 0). */
type Q = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const q = (n: bigint, d: bigint = 1n): Q => {
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
};
const qAdd = (x: Q, y: Q): Q => q(x.n * y.d + y.n * x.d, x.d * y.d);
const qMul = (x: Q, y: Q): Q => q(x.n * y.n, x.d * y.d);

const WEIGHT: Record<Share, Q> = { full: q(1n), half: q(1n, 2n), none: q(0n) };

/**
 * Independent oracle written straight from A5: every row's share is computed as its own
 * fraction (d_i = D * a_i / B for items, 0 for bottle returns), multiplied by c_i and summed.
 */
function oracle(input: SplitInput): { total: bigint; f: Q } {
  const D = BigInt(input.purchaseDiscountCents);
  const B = input.rows.filter((r) => r.kind === 'item').reduce((s, r) => s + BigInt(r.amountCents), 0n);
  let total = D;
  let f = q(0n);
  for (const r of input.rows) {
    const a = BigInt(r.amountCents);
    total += a;
    const di = r.kind === 'item' && D !== 0n ? q(D * a, B) : q(0n);
    f = qAdd(f, qMul(WEIGHT[r.share], qAdd(q(a), di)));
  }
  return { total, f };
}

const sameFraction = (f: Fraction, num: bigint, den: bigint) =>
  f.denominator > 0n && f.numerator * den === num * f.denominator;

describe('split properties (seed 20261203)', () => {
  it('friend + me = T, and T equals the sum of rows plus D', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = splitReceipt(input);
        const o = oracle(input);
        return r.friendCents + r.myCents === r.totalCents && BigInt(r.totalCents) === o.total;
      }),
      params,
    );
  });

  it('exact share equals the independent rational oracle', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const o = oracle(input);
        return sameFraction(splitReceipt(input).friendExactCents, o.f.n, o.f.d);
      }),
      params,
    );
  });

  it('F - 1 < friend <= F (exact rational comparison)', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = splitReceipt(input);
        const { numerator: n, denominator: d } = r.friendExactCents;
        const f = BigInt(r.friendCents);
        return f * d <= n && n < (f + 1n) * d;
      }),
      params,
    );
  });

  it('all Poista: friend = 0 and F = 0', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const rows = input.rows.map((r) => ({ ...r, share: 'none' as const }));
        const r = splitReceipt({ ...input, rows });
        return r.friendCents === 0 && r.friendExactCents.numerator === 0n && r.myCents === r.totalCents;
      }),
      params,
    );
  });

  it('all Kokonaan: friend = T and F = T (also with discount)', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const rows = input.rows.map((r) => ({ ...r, share: 'full' as const }));
        const r = splitReceipt({ ...input, rows });
        const { numerator: n, denominator: d } = r.friendExactCents;
        return r.friendCents === r.totalCents && r.myCents === 0 && n === BigInt(r.totalCents) * d;
      }),
      params,
    );
  });

  it('all Puoliksi: F = T / 2 and friend = floor(T / 2)', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const rows = input.rows.map((r) => ({ ...r, share: 'half' as const }));
        const r = splitReceipt({ ...input, rows });
        const { numerator: n, denominator: d } = r.friendExactCents;
        const t = BigInt(r.totalCents);
        return 2n * n === t * d && r.friendCents === Math.floor(r.totalCents / 2);
      }),
      params,
    );
  });

  it('row order does not change the result', () => {
    fc.assert(
      fc.property(inputArb, fc.infiniteStream(fc.nat()), (input, stream) => {
        const rows = [...input.rows];
        const next = stream[Symbol.iterator]();
        for (let i = rows.length - 1; i > 0; i--) {
          const j = next.next().value! % (i + 1);
          [rows[i], rows[j]] = [rows[j]!, rows[i]!];
        }
        const a = splitReceipt(input);
        const b = splitReceipt({ ...input, rows });
        return (
          a.totalCents === b.totalCents &&
          a.friendCents === b.friendCents &&
          a.myCents === b.myCents &&
          a.friendExactCents.numerator * b.friendExactCents.denominator ===
            b.friendExactCents.numerator * a.friendExactCents.denominator
        );
      }),
      params,
    );
  });

  it('discount shares sum to D: all Kokonaan items, F = T for any D', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: MAX_ROW }), { minLength: 1, maxLength: 60 }),
        fc.nat(),
        (amounts, k) => {
          const B = amounts.reduce((s, a) => s + a, 0);
          const D = -(k % (B + 1));
          const rows = amounts.map((a): SplitRow => ({ kind: 'item', amountCents: a, share: 'full' }));
          const r = splitReceipt({ rows, purchaseDiscountCents: D });
          return r.totalCents === B + D && r.friendCents === B + D;
        },
      ),
      params,
    );
  });

  it('bottle-return-only share is unaffected by the discount', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: MAX_ROW }),
        fc.integer({ min: -MAX_ROW, max: 0 }),
        fc.nat(),
        (price, a, k) => {
          const D = -(k % (price + 1));
          const rows: SplitRow[] = [
            { kind: 'item', amountCents: price, share: 'none' },
            { kind: 'bottle-return', amountCents: a, share: 'full' },
          ];
          const r = splitReceipt({ rows, purchaseDiscountCents: D });
          return r.friendCents === a && r.friendExactCents.numerator === BigInt(a) * r.friendExactCents.denominator;
        },
      ),
      params,
    );
  });

  it('complement: swapping Kokonaan and Poista (Puoliksi unchanged) gives F + F\' = T', () => {
    const swap = { full: 'none', none: 'full', half: 'half' } as const;
    fc.assert(
      fc.property(inputArb, (input) => {
        const rows = input.rows.map((r) => ({ ...r, share: swap[r.share] }));
        const x = splitReceipt(input);
        const y = splitReceipt({ ...input, rows });
        const a = x.friendExactCents;
        const b = y.friendExactCents;
        return (
          x.totalCents === y.totalCents &&
          a.numerator * b.denominator + b.numerator * a.denominator ===
            BigInt(x.totalCents) * a.denominator * b.denominator
        );
      }),
      params,
    );
  });

  it('half rows are summed first: friend = floor(sum / 2)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -MAX_ROW, max: MAX_ROW }), { minLength: 1, maxLength: 60 }), (amounts) => {
        const rows = amounts.map((a): SplitRow => ({ kind: 'item', amountCents: a, share: 'half' }));
        const sum = amounts.reduce((s, a) => s + a, 0);
        return splitReceipt({ rows, purchaseDiscountCents: 0 }).friendCents === Math.floor(sum / 2);
      }),
      params,
    );
  });

  it('large totals up to +-10 000 000 cents stay exact', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -10_000_000, max: 10_000_000 }),
        shareArb,
        (a, share) => {
          const r = splitReceipt({ rows: [{ kind: 'item', amountCents: a, share }], purchaseDiscountCents: 0 });
          const expected = share === 'full' ? a : share === 'half' ? Math.floor(a / 2) : 0;
          return r.friendCents === expected && r.friendCents + r.myCents === a;
        },
      ),
      params,
    );
  });
});
