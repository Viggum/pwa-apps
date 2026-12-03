/** Group discount tests (REQUIREMENTS A5 "Usean rivin yhteinen alennus"), written from the requirements. */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  splitReceipt,
  type Fraction,
  type Share,
  type SplitGroupDiscount,
  type SplitInput,
  type SplitRow,
} from './split.ts';

const item = (amountCents: number, share: Share): SplitRow => ({ kind: 'item', amountCents, share });
const bottle = (amountCents: number, share: Share): SplitRow => ({ kind: 'bottle-return', amountCents, share });

function expectFraction(actual: Fraction, num: bigint, den: bigint): void {
  expect(actual.denominator > 0n).toBe(true);
  expect(actual.numerator * den).toBe(num * actual.denominator);
}

describe('group discount: hand-calculated examples', () => {
  it('300 full + 200 half, group [0, 1] G = -100', () => {
    // A = 500; g0 = -100*300/500 = -60, g1 = -40; e0 = 240, e1 = 160.
    // T = 300 + 200 - 100 = 400. F = 240 + 160/2 = 320.
    const r = splitReceipt({
      rows: [item(300, 'full'), item(200, 'half')],
      groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -100 }],
      purchaseDiscountCents: 0,
    });
    expect(r.totalCents).toBe(400);
    expectFraction(r.friendExactCents, 320n, 1n);
    expect(r.friendCents).toBe(320);
    expect(r.myCents).toBe(80);
  });

  it('same with whole-purchase discount D = -50 (basis b_i = e_i)', () => {
    // B = e0 + e1 = 240 + 160 = 400. d0 = -50*240/400 = -30, d1 = -50*160/400 = -20.
    // T = 500 - 100 - 50 = 350. F = (240 - 30) + (160 - 20)/2 = 210 + 70 = 280.
    const r = splitReceipt({
      rows: [item(300, 'full'), item(200, 'half')],
      groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -100 }],
      purchaseDiscountCents: -50,
    });
    expect(r.totalCents).toBe(350);
    expectFraction(r.friendExactCents, 280n, 1n);
    expect(r.friendCents).toBe(280);
    expect(r.myCents).toBe(70);
  });

  it('100 full + 200 none, group G = -100: F = 200/3, friend 66', () => {
    // A = 300; g0 = -100*100/300 = -100/3; e0 = 200/3. F = 200/3 = 66,67 -> floor 66.
    // T = 300 - 100 = 200; me = 200 - 66 = 134.
    const r = splitReceipt({
      rows: [item(100, 'full'), item(200, 'none')],
      groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -100 }],
      purchaseDiscountCents: 0,
    });
    expect(r.totalCents).toBe(200);
    expectFraction(r.friendExactCents, 200n, 3n);
    expect(r.friendCents).toBe(66);
    expect(r.myCents).toBe(134);
  });

  it('only some rows in the group; the others and a bottle return are unaffected', () => {
    // Group [0, 2]: A = 100 + 300 = 400, G = -40; e0 = 90, e2 = 270. Row 1 (200, full) outside.
    // Bottle return -30 half. F = 90 + 200 + (-30)/2 = 275; T = 100 + 200 + 300 - 30 - 40 = 530.
    const r = splitReceipt({
      rows: [item(100, 'full'), item(200, 'full'), item(300, 'none'), bottle(-30, 'half')],
      groupDiscounts: [{ rowIndexes: [0, 2], discountCents: -40 }],
      purchaseDiscountCents: 0,
    });
    expect(r.totalCents).toBe(530);
    expectFraction(r.friendExactCents, 275n, 1n);
  });

  it('two groups are independent', () => {
    // Group 1 [0,1]: 200 + 200, G = -40 -> e = 180 each. Group 2 [2]: 100, G = -10 -> e = 90.
    // All full: F = 180 + 180 + 90 = 450 = T = 500 - 50.
    const r = splitReceipt({
      rows: [item(200, 'full'), item(200, 'full'), item(100, 'full')],
      groupDiscounts: [
        { rowIndexes: [0, 1], discountCents: -40 },
        { rowIndexes: [2], discountCents: -10 },
      ],
      purchaseDiscountCents: 0,
    });
    expect(r.totalCents).toBe(450);
    expect(r.friendCents).toBe(450);
  });

  it('empty or omitted groupDiscounts equals no group discount', () => {
    const rows = [item(349, 'full'), item(199, 'half')];
    const a = splitReceipt({ rows, purchaseDiscountCents: 0 });
    const b = splitReceipt({ rows, groupDiscounts: [], purchaseDiscountCents: 0 });
    expect(b.friendCents).toBe(a.friendCents);
    expect(b.totalCents).toBe(a.totalCents);
  });
});

describe('group discount: RangeError cases', () => {
  const rows = [item(300, 'full'), item(200, 'half'), bottle(-10, 'full')];
  const run = (groupDiscounts: SplitGroupDiscount[], purchaseDiscountCents = 0) =>
    () => splitReceipt({ rows, groupDiscounts, purchaseDiscountCents });

  it('rejects an empty group', () => {
    expect(run([{ rowIndexes: [], discountCents: -10 }])).toThrow(RangeError);
  });
  it('rejects an index out of range', () => {
    expect(run([{ rowIndexes: [0, 3], discountCents: -10 }])).toThrow(RangeError);
    expect(run([{ rowIndexes: [-1], discountCents: -10 }])).toThrow(RangeError);
  });
  it('rejects a non-integer index', () => {
    expect(run([{ rowIndexes: [0.5], discountCents: -10 }])).toThrow(RangeError);
    expect(run([{ rowIndexes: [Number.NaN], discountCents: -10 }])).toThrow(RangeError);
  });
  it('rejects a bottle return row in a group', () => {
    expect(run([{ rowIndexes: [0, 2], discountCents: -10 }])).toThrow(RangeError);
  });
  it('rejects the same row in two groups (and twice in one group)', () => {
    expect(
      run([
        { rowIndexes: [0], discountCents: -10 },
        { rowIndexes: [0, 1], discountCents: -10 },
      ]),
    ).toThrow(RangeError);
    expect(run([{ rowIndexes: [1, 1], discountCents: -10 }])).toThrow(RangeError);
  });
  it('rejects a positive G', () => {
    expect(run([{ rowIndexes: [0, 1], discountCents: 10 }])).toThrow(RangeError);
  });
  it('rejects a non-integer or unsafe G', () => {
    expect(run([{ rowIndexes: [0, 1], discountCents: -0.5 }])).toThrow(RangeError);
    expect(run([{ rowIndexes: [0, 1], discountCents: Number.NaN }])).toThrow(RangeError);
  });
  it('rejects a group whose sum is <= 0', () => {
    const r2 = [item(0, 'full'), item(-50, 'full'), item(50, 'full')];
    expect(() => splitReceipt({ rows: r2, groupDiscounts: [{ rowIndexes: [0], discountCents: 0 }], purchaseDiscountCents: 0 })).toThrow(RangeError);
    expect(() => splitReceipt({ rows: r2, groupDiscounts: [{ rowIndexes: [0, 1], discountCents: 0 }], purchaseDiscountCents: 0 })).toThrow(RangeError);
    expect(() => splitReceipt({ rows: r2, groupDiscounts: [{ rowIndexes: [1], discountCents: -1 }], purchaseDiscountCents: 0 })).toThrow(RangeError);
  });
  it('rejects |G| > A but accepts |G| = A', () => {
    expect(run([{ rowIndexes: [0, 1], discountCents: -501 }])).toThrow(RangeError);
    const r = run([{ rowIndexes: [0, 1], discountCents: -500 }])();
    expect(r.friendCents).toBe(-10); // only the bottle return remains
  });
  it('rejects D when the discounted basis is not positive', () => {
    // Group wipes out all items: B = 0, so D != 0 has nothing to allocate to.
    expect(run([{ rowIndexes: [0, 1], discountCents: -500 }], -1)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

const SEED = 20261204;
const params = { seed: SEED, numRuns: 500 };
const MAX_ROW = 160_000;

const shareArb: fc.Arbitrary<Share> = fc.constantFrom('full', 'half', 'none');

const itemRow: fc.Arbitrary<SplitRow> = fc.record({
  kind: fc.constant('item' as const),
  amountCents: fc.oneof(
    { weight: 8, arbitrary: fc.integer({ min: 0, max: MAX_ROW }) },
    { weight: 1, arbitrary: fc.integer({ min: -MAX_ROW, max: 0 }) },
    { weight: 1, arbitrary: fc.integer({ min: 0, max: 5 }) },
  ),
  share: shareArb,
});
const bottleRow: fc.Arbitrary<SplitRow> = fc.record({
  kind: fc.constant('bottle-return' as const),
  amountCents: fc.integer({ min: -MAX_ROW, max: 0 }),
  share: shareArb,
});

/** Valid input with random groups: rows get a group label 0..3 (0 = none); invalid groups are dropped. */
const inputArb: fc.Arbitrary<SplitInput> = fc
  .array(
    fc.tuple(fc.oneof({ weight: 3, arbitrary: itemRow }, { weight: 1, arbitrary: bottleRow }), fc.integer({ min: 0, max: 3 })),
    { minLength: 0, maxLength: 40 },
  )
  .chain((pairs) => {
    const rows = pairs.map(([r]) => r);
    const members = new Map<number, number[]>();
    pairs.forEach(([r, label], i) => {
      if (r.kind === 'item' && label > 0) members.set(label, [...(members.get(label) ?? []), i]);
    });
    const groups = [...members.values()]
      .map((idx) => ({ idx, sum: idx.reduce((s, i) => s + rows[i]!.amountCents, 0) }))
      .filter((g) => g.sum > 0);
    return fc
      .tuple(...groups.map((g) => fc.integer({ min: -g.sum, max: 0 })), fc.nat())
      .chain((rest) => {
        const gs = rest.slice(0, groups.length) as number[];
        const groupDiscounts: SplitGroupDiscount[] = groups.map((g, k) => ({ rowIndexes: g.idx, discountCents: gs[k]! }));
        const itemSum = rows.reduce((s, r) => (r.kind === 'item' ? s + r.amountCents : s), 0);
        const B = itemSum + gs.reduce((s, g) => s + g, 0);
        const discount =
          B > 0
            ? fc.oneof({ weight: 1, arbitrary: fc.constant(0) }, { weight: 2, arbitrary: fc.integer({ min: -B, max: 0 }) })
            : fc.constant(0);
        return discount.map((purchaseDiscountCents): SplitInput => ({ rows, groupDiscounts, purchaseDiscountCents }));
      });
  });

/** Exact rationals on bigint (normalised, denominator > 0). */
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

/** Oracle per row: e_i = a_i + G*a_i/A, d_i = D*e_i/B, contribution w_i*(e_i + d_i). */
function oracle(input: SplitInput): { total: bigint; f: Q } {
  const rows = input.rows;
  const D = BigInt(input.purchaseDiscountCents);
  const e: Q[] = rows.map((r) => q(BigInt(r.amountCents)));
  let total = D;
  for (const r of rows) total += BigInt(r.amountCents);
  for (const g of input.groupDiscounts ?? []) {
    const G = BigInt(g.discountCents);
    const A = g.rowIndexes.reduce((s, i) => s + BigInt(rows[i]!.amountCents), 0n);
    total += G;
    for (const i of g.rowIndexes) e[i] = qAdd(e[i]!, q(G * BigInt(rows[i]!.amountCents), A));
  }
  let B = q(0n);
  rows.forEach((r, i) => {
    if (r.kind === 'item') B = qAdd(B, e[i]!);
  });
  let f = q(0n);
  rows.forEach((r, i) => {
    let v = e[i]!;
    if (r.kind === 'item' && D !== 0n) v = qAdd(v, qMul(q(D), q(v.n * B.d, v.d * B.n)));
    f = qAdd(f, qMul(WEIGHT[r.share], v));
  });
  return { total, f };
}

const withShares = (input: SplitInput, f: (s: Share) => Share): SplitInput => ({
  ...input,
  rows: input.rows.map((r) => ({ ...r, share: f(r.share) })),
});

describe(`group discount properties (seed ${SEED})`, () => {
  it('generator produces some groups', () => {
    const samples = fc.sample(inputArb, { seed: SEED, numRuns: 200 });
    expect(samples.some((s) => (s.groupDiscounts?.length ?? 0) > 0)).toBe(true);
  });

  it('exact share and T equal the independent per-row oracle', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = splitReceipt(input);
        const o = oracle(input);
        const f = r.friendExactCents;
        return BigInt(r.totalCents) === o.total && f.denominator > 0n && f.numerator * o.f.d === o.f.n * f.denominator;
      }),
      params,
    );
  });

  it('F - 1 < friend <= F and friend + me = T', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = splitReceipt(input);
        const { numerator: n, denominator: d } = r.friendExactCents;
        const f = BigInt(r.friendCents);
        return f * d <= n && n < (f + 1n) * d && r.friendCents + r.myCents === r.totalCents;
      }),
      params,
    );
  });

  it('all Kokonaan: F = T', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = splitReceipt(withShares(input, () => 'full'));
        const { numerator: n, denominator: d } = r.friendExactCents;
        return n === BigInt(r.totalCents) * d && r.friendCents === r.totalCents;
      }),
      params,
    );
  });

  it('all Poista: F = 0', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = splitReceipt(withShares(input, () => 'none'));
        return r.friendExactCents.numerator === 0n && r.friendCents === 0 && r.myCents === r.totalCents;
      }),
      params,
    );
  });

  it('complement: swapping Kokonaan and Poista gives F + F\' = T', () => {
    const swap = { full: 'none', none: 'full', half: 'half' } as const;
    fc.assert(
      fc.property(inputArb, (input) => {
        const x = splitReceipt(input);
        const y = splitReceipt(withShares(input, (s) => swap[s]));
        const a = x.friendExactCents;
        const b = y.friendExactCents;
        return a.numerator * b.denominator + b.numerator * a.denominator === BigInt(x.totalCents) * a.denominator * b.denominator;
      }),
      params,
    );
  });
});
