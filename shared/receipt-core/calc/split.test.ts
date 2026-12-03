import { describe, expect, it } from 'vitest';
import {
  splitReceipt,
  type Fraction,
  type Share,
  type SplitRow,
} from './split.ts';

const item = (amountCents: number, share: Share): SplitRow => ({ kind: 'item', amountCents, share });
const bottle = (amountCents: number, share: Share): SplitRow => ({
  kind: 'bottle-return',
  amountCents,
  share,
});

/** Exact comparison of a fraction with num/den (den > 0) by cross multiplication. */
function expectFraction(actual: Fraction, num: bigint, den: bigint): void {
  expect(actual.denominator > 0n).toBe(true);
  expect(actual.numerator * den).toBe(num * actual.denominator);
}

describe('A5 examples', () => {
  const cases: {
    name: string;
    rows: SplitRow[];
    discount: number;
    exact: [bigint, bigint];
    total: number;
    friend: number;
    me: number;
  }[] = [
    {
      name: '3,49 Kokonaan + 1,99 Puoliksi',
      rows: [item(349, 'full'), item(199, 'half')],
      discount: 0,
      exact: [4485n, 10n], // 448,5 c
      total: 548,
      friend: 448,
      me: 100,
    },
    {
      name: '1,99 Puoliksi + 2,00 Puoliksi',
      rows: [item(199, 'half'), item(200, 'half')],
      discount: 0,
      exact: [399n, 2n], // 199,5 c
      total: 399,
      friend: 199,
      me: 200,
    },
    {
      name: 'pullonpalautus -0,15 Puoliksi',
      rows: [bottle(-15, 'half')],
      discount: 0,
      exact: [-15n, 2n], // -7,5 c
      total: -15,
      friend: -8,
      me: -7,
    },
    {
      name: '5,00 Kokonaan + pullonpalautus -1,20 Kokonaan',
      rows: [item(500, 'full'), bottle(-120, 'full')],
      discount: 0,
      exact: [380n, 1n],
      total: 380,
      friend: 380,
      me: 0,
    },
    {
      name: '3,33 Kokonaan + 6,67 Poista, alennus -1,00',
      rows: [item(333, 'full'), item(667, 'none')],
      discount: -100,
      exact: [2997n, 10n], // 299,7 c
      total: 900,
      friend: 299,
      me: 601,
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const r = splitReceipt({ rows: c.rows, purchaseDiscountCents: c.discount });
      expect(r.totalCents).toBe(c.total);
      expect(r.friendCents).toBe(c.friend);
      expect(r.myCents).toBe(c.me);
      expectFraction(r.friendExactCents, c.exact[0], c.exact[1]);
    });
  }
});

describe('A5 additional rules', () => {
  it('empty row list without discount gives zeros', () => {
    const r = splitReceipt({ rows: [], purchaseDiscountCents: 0 });
    expect(r.totalCents).toBe(0);
    expect(r.friendCents).toBe(0);
    expect(r.myCents).toBe(0);
    expectFraction(r.friendExactCents, 0n, 1n);
  });

  it('half rows are summed before halving (not rounded per row)', () => {
    // Summed first: (1 + 1 + 1) / 2 = 1,5 -> 1. Flooring each half row separately would give 0 + 0 + 0 = 0.
    const r = splitReceipt({
      rows: [item(1, 'half'), item(1, 'half'), item(1, 'half')],
      purchaseDiscountCents: 0,
    });
    expect(r.friendCents).toBe(1);
    expect(r.myCents).toBe(2);
    expectFraction(r.friendExactCents, 3n, 2n);
  });

  it('half rows: 1,99 + 1,99 + 1,99 halved after summing', () => {
    // sum 597 -> 298,5 -> 298; per-row floor of 99,5 would give 3 * 99 = 297
    const r = splitReceipt({
      rows: [item(199, 'half'), item(199, 'half'), item(199, 'half')],
      purchaseDiscountCents: 0,
    });
    expect(r.friendCents).toBe(298);
    expect(r.myCents).toBe(299);
  });

  it('negative F rounds towards minus infinity (-7,5 -> -8, -7,0 stays -7)', () => {
    expect(splitReceipt({ rows: [bottle(-15, 'half')], purchaseDiscountCents: 0 }).friendCents).toBe(-8);
    expect(splitReceipt({ rows: [bottle(-14, 'half')], purchaseDiscountCents: 0 }).friendCents).toBe(-7);
    expect(splitReceipt({ rows: [bottle(-1, 'half')], purchaseDiscountCents: 0 }).friendCents).toBe(-1);
  });

  it('bottle return row with only its own share is not changed by the discount', () => {
    const base = splitReceipt({
      rows: [item(1000, 'none'), bottle(-15, 'full')],
      purchaseDiscountCents: 0,
    });
    const disc = splitReceipt({
      rows: [item(1000, 'none'), bottle(-15, 'full')],
      purchaseDiscountCents: -300,
    });
    expect(base.friendCents).toBe(-15);
    expect(disc.friendCents).toBe(-15);
    expectFraction(disc.friendExactCents, -15n, 1n);
    expect(disc.totalCents).toBe(985 - 300);
  });

  it('bottle return is not part of the discount basis B', () => {
    // B = 1000 (item only). D = -100. The item is full: F = 900 + (-200) = 700.
    const r = splitReceipt({
      rows: [item(1000, 'full'), bottle(-200, 'full')],
      purchaseDiscountCents: -100,
    });
    expect(r.totalCents).toBe(700);
    expect(r.friendCents).toBe(700);
  });

  it('discount allocated by row amount incl. deposit: 1,10 and 2,20, D = -0,30', () => {
    // B = 330; d1 = -30*110/330 = -10; d2 = -20. Friend takes row 1 fully: 100.
    const r = splitReceipt({
      rows: [item(110, 'full'), item(220, 'none')],
      purchaseDiscountCents: -30,
    });
    expect(r.friendCents).toBe(100);
    expectFraction(r.friendExactCents, 100n, 1n);
    expect(r.totalCents).toBe(300);
  });

  it('removed (Poista) rows still take part in the discount basis', () => {
    // Without them as basis, the full row would get the whole discount.
    const r = splitReceipt({
      rows: [item(100, 'full'), item(300, 'none')],
      purchaseDiscountCents: -40,
    });
    // d1 = -40 * 100/400 = -10 -> F = 90
    expect(r.friendCents).toBe(90);
    expect(r.totalCents).toBe(360);
  });

  it('hand-calculated: discount with half rows and a half bottle return', () => {
    // B = 250 + 150 + 600 = 1000 (bottle return not eligible), D = -200.
    // d = D*a/B: -50, -30, -120. Full: 600-120 = 480. Half: (200 + 120)/2 = 160.
    // Bottle return -40 half: -20. F = 480 + 160 - 20 = 620. T = 1000 - 40 - 200 = 760.
    const r = splitReceipt({
      rows: [item(250, 'half'), item(150, 'half'), item(600, 'full'), bottle(-40, 'half')],
      purchaseDiscountCents: -200,
    });
    expect(r.totalCents).toBe(760);
    expect(r.friendCents).toBe(620);
    expect(r.myCents).toBe(140);
    expectFraction(r.friendExactCents, 620n, 1n);
  });

  it('hand-calculated: discount leaves a fraction and the final rounding decides', () => {
    // B = 333 + 667 = 1000, D = -100. d1 = -33,3; d2 = -66,7.
    // Full row: 333 - 33,3 = 299,7. Half row: (667 - 66,7)/2 = 600,3/2 = 300,15.
    // F = 299,7 + 300,15 = 599,85 = 11997/20 -> floor 599 (rounding each d first would differ).
    // T = 1000 - 100 = 900, me = 900 - 599 = 301.
    const r = splitReceipt({
      rows: [item(333, 'full'), item(667, 'half')],
      purchaseDiscountCents: -100,
    });
    expect(r.totalCents).toBe(900);
    expect(r.friendCents).toBe(599);
    expect(r.myCents).toBe(301);
    expectFraction(r.friendExactCents, 11997n, 20n);
  });

  it('all Kokonaan with discount: F = T', () => {
    const r = splitReceipt({
      rows: [item(333, 'full'), item(667, 'full'), bottle(-20, 'full')],
      purchaseDiscountCents: -123,
    });
    expect(r.totalCents).toBe(333 + 667 - 20 - 123);
    expect(r.friendCents).toBe(r.totalCents);
    expect(r.myCents).toBe(0);
    expectFraction(r.friendExactCents, BigInt(r.totalCents), 1n);
  });

  it('all Poista with discount: friend = 0, F = 0', () => {
    const r = splitReceipt({
      rows: [item(333, 'none'), bottle(-20, 'none')],
      purchaseDiscountCents: -50,
    });
    expect(r.friendCents).toBe(0);
    expect(r.myCents).toBe(r.totalCents);
    expectFraction(r.friendExactCents, 0n, 1n);
  });

  it('row order does not change the result', () => {
    const rows = [item(199, 'half'), bottle(-15, 'half'), item(349, 'full'), item(7, 'none'), item(1, 'half')];
    const a = splitReceipt({ rows, purchaseDiscountCents: -37 });
    const b = splitReceipt({ rows: [...rows].reverse(), purchaseDiscountCents: -37 });
    expect(b.totalCents).toBe(a.totalCents);
    expect(b.friendCents).toBe(a.friendCents);
    expect(b.myCents).toBe(a.myCents);
    expectFraction(b.friendExactCents, a.friendExactCents.numerator, a.friendExactCents.denominator);
  });

  it('does not mutate the input', () => {
    const rows = [item(199, 'half'), item(349, 'full')];
    const copy = JSON.parse(JSON.stringify(rows));
    splitReceipt({ rows, purchaseDiscountCents: -10 });
    expect(rows).toEqual(copy);
  });

  it('large amounts stay exact', () => {
    const r = splitReceipt({
      rows: [item(9_999_999, 'half'), item(1, 'half')],
      purchaseDiscountCents: 0,
    });
    expect(r.totalCents).toBe(10_000_000);
    expect(r.friendCents).toBe(5_000_000);
  });
});

describe('invalid input (RangeError)', () => {
  const run = (rows: SplitRow[], d = 0) => () => splitReceipt({ rows, purchaseDiscountCents: d });

  it('non-integer amount', () => {
    expect(run([item(1.5, 'full')])).toThrow(RangeError);
  });
  it('NaN amount', () => {
    expect(run([item(NaN, 'full')])).toThrow(RangeError);
  });
  it('infinite amount', () => {
    expect(run([item(Infinity, 'full')])).toThrow(RangeError);
  });
  it('unsafe integer amount', () => {
    expect(run([item(Number.MAX_SAFE_INTEGER + 1, 'full')])).toThrow(RangeError);
    expect(run([bottle(-(2 ** 60), 'full')])).toThrow(RangeError);
  });
  it('non-integer / NaN discount', () => {
    expect(run([item(100, 'full')], -0.5)).toThrow(RangeError);
    expect(run([item(100, 'full')], NaN)).toThrow(RangeError);
  });
  it('unknown share value', () => {
    const bad = (share: string) => ({ kind: 'item', amountCents: 100, share }) as unknown as SplitRow;
    expect(run([bad('toString')])).toThrow(RangeError);
    expect(run([bad('quarter')])).toThrow(RangeError);
  });
  it('unknown kind value', () => {
    const bad = { kind: 'gift-card', amountCents: 100, share: 'full' } as unknown as SplitRow;
    expect(run([bad])).toThrow(RangeError);
  });
  it('positive bottle return', () => {
    expect(run([bottle(1, 'full')])).toThrow(RangeError);
    expect(run([bottle(15, 'half')])).toThrow(RangeError);
  });
  it('bottle return of 0 is allowed', () => {
    expect(run([bottle(0, 'full')])()).toMatchObject({ totalCents: 0, friendCents: 0 });
  });
  it('positive discount', () => {
    expect(run([item(100, 'full')], 10)).toThrow(RangeError);
  });
  it('discount without eligible rows', () => {
    expect(run([], -10)).toThrow(RangeError);
    expect(run([bottle(-15, 'full')], -10)).toThrow(RangeError);
  });
  it('discount when B <= 0', () => {
    expect(run([item(0, 'full')], -10)).toThrow(RangeError);
    expect(run([item(100, 'full'), item(-100, 'full')], -10)).toThrow(RangeError);
    expect(run([item(100, 'full'), item(-150, 'half')], -10)).toThrow(RangeError);
  });
  it('discount larger than B (D < -B), items only', () => {
    expect(run([item(100, 'full')], -101)).toThrow(RangeError);
    expect(run([item(300, 'full'), item(200, 'half')], -501)).toThrow(RangeError);
  });
  it('discount larger than B even when a bottle return is in the rows (not part of B)', () => {
    expect(run([item(100, 'full'), bottle(-50, 'full')], -101)).toThrow(RangeError);
  });
  it('D = -B is allowed and zeroes the eligible rows', () => {
    const r = splitReceipt({
      rows: [item(300, 'full'), item(200, 'half'), bottle(-40, 'half')],
      purchaseDiscountCents: -500,
    });
    // Items net to 0; only the half bottle return remains: F = -20, T = -40.
    expect(r.totalCents).toBe(-40);
    expect(r.friendCents).toBe(-20);
    expect(r.myCents).toBe(-20);
    expectFraction(r.friendExactCents, -20n, 1n);
  });
  it('D = -B with a single item is allowed', () => {
    const r = splitReceipt({ rows: [item(100, 'full'), bottle(-50, 'full')], purchaseDiscountCents: -100 });
    expect(r.totalCents).toBe(-50);
    expect(r.friendCents).toBe(-50);
  });
  it('B <= 0 without discount is allowed', () => {
    expect(run([item(-50, 'full')])()).toMatchObject({ totalCents: -50, friendCents: -50 });
  });
});
