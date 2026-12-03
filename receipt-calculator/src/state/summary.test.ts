import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addRow, deleteRow, emptyCalculation, resetShares, setAllShares, setGroupDiscount, setPurchaseDiscount, setShare, updateRow, type Calculation, type Share,
} from './calculation.ts';
import { rowIssues, summarize } from './summary.ts';
import { calculationFromDraft } from './calculation.ts';
import { draft, draftRow } from './test-helpers.ts';

/** Reorders rows (as a later UI might) to check that groups follow ids, not positions. */
const moveFirstToEnd = (calc: Calculation): Calculation => ({ ...calc, rows: [...calc.rows.slice(1), calc.rows[0]!] });

/** A calculation entered by hand: [cents, share, type] per row. */
function manual(rows: [number, Share, ('item' | 'bottle-return')?][], purchaseDiscountCents = 0): Calculation {
  let calc = emptyCalculation();
  for (const [cents, share, type] of rows) {
    const added = addRow(calc, { name: 'RIVI', totalCents: cents, type });
    calc = setShare(added.calc, added.id, share);
  }
  return setPurchaseDiscount(calc, purchaseDiscountCents);
}

describe('A5 examples through the state (REQUIREMENTS A5)', () => {
  it.each<[string, Calculation, number]>([
    ['3,49 Kokonaan + 1,99 Puoliksi', manual([[349, 'full'], [199, 'half']]), 448],
    ['1,99 Puoliksi + 2,00 Puoliksi', manual([[199, 'half'], [200, 'half']]), 199],
    ['pullonpalautus −0,15 Puoliksi', manual([[-15, 'half', 'bottle-return']]), -8],
    ['5,00 Kokonaan + palautus −1,20 Kokonaan', manual([[500, 'full'], [-120, 'full', 'bottle-return']]), 380],
    ['3,33 Kokonaan + 6,67 Poista, alennus −1,00', manual([[333, 'full'], [667, 'none']], -100), 299],
  ])('%s', (_label, calc, friend) => {
    const summary = summarize(calc);
    expect(summary.splitProblem).toBeNull();
    expect(summary.split!.friendCents).toBe(friend);
    expect(summary.split!.friendCents + summary.split!.myCents).toBe(summary.totalCents);
  });
});

describe('summary', () => {
  it('shows the difference to the printed total and never changes amounts to match it', () => {
    const calc = calculationFromDraft(draft([draftRow({ name: 'A', totalCents: 300 }), draftRow({ name: 'B', totalCents: 150 })], { printedTotalCents: 500 }), 'image');
    const summary = summarize(calc);
    expect(summary.totalCents).toBe(450);
    expect(summary.differenceCents).toBe(-50);
    expect(calc.rows.map((r) => r.totalCents)).toEqual([300, 150]);
    expect(summarize({ ...calc, printedTotalCents: null }).differenceCents).toBeNull();
  });

  it('includes group discounts in T and allocates them to their rows (A5)', () => {
    const calc = calculationFromDraft(
      draft([draftRow({ name: 'A', totalCents: 300 }), draftRow({ name: 'B', totalCents: 100 })], { groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -40 }] }),
      'image',
    );
    const half = setShare(calc, 'r2', 'none');
    expect(summarize(half).totalCents).toBe(360);
    expect(summarize(half).split!.friendCents).toBe(270); // 300 − 40 × 300/400
  });

  it('reports instead of throwing when the rows cannot be split', () => {
    const calc = manual([[100, 'full']], -200); // discount larger than the rows
    const summary = summarize(calc);
    expect(summary.split).toBeNull();
    expect(summary.splitProblem).toBe('purchase-discount');
    expect(summary.totalCents).toBe(-100);
  });

  it('names a group discount larger than its rows as the problem', () => {
    const calc = calculationFromDraft(
      draft([draftRow({ name: 'A', totalCents: 100 }), draftRow({ name: 'B', totalCents: 50 })], { groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -40 }] }),
      'image',
    );
    expect(summarize(setGroupDiscount(calc, 'g3', -200)).splitProblem).toBe('group-discount');
  });

  it('keeps a group discount on the right rows after rows before them are deleted or added', () => {
    let calc = calculationFromDraft(
      draft([draftRow({ name: 'A', totalCents: 500 }), draftRow({ name: 'B', totalCents: 300 }), draftRow({ name: 'C', totalCents: 100 })], {
        groupDiscounts: [{ rowIndexes: [1, 2], discountCents: -40 }],
      }),
      'image',
    );
    calc = setShare(calc, 'r3', 'none');
    calc = deleteRow(calc, 'r1');
    calc = addRow(calc, { name: 'D', totalCents: 70 }).calc;
    calc = setShare(calc, calc.rows.at(-1)!.id, 'none');
    calc = moveFirstToEnd(calc);
    // Only B is the friend's: 300 − 40 × 300/400 = 270.
    expect(summarize(calc).split!.friendCents).toBe(270);
    expect(summarize(calc).totalCents).toBe(430);
  });

  it('lists rows to check (VR-08)', () => {
    const calc = calculationFromDraft(
      draft([
        draftRow({ name: 'EPÄVARMA', totalCents: 100, flags: ['low-confidence'] }),
        draftRow({ name: 'RISTIRIITA', quantity: 3, unit: 'pcs', unitPriceCents: 50, totalCents: 100 }),
        draftRow({ name: '', totalCents: 100 }),
        draftRow({ name: 'KUNNOSSA', totalCents: 100 }),
      ]),
      'image',
    );
    expect(calc.rows.map(rowIssues)).toEqual([['unchecked'], ['quantity-mismatch'], ['no-name'], []]);
    expect(summarize(calc).rowsWithIssues).toBe(3);
    // Editing does not hide a mismatch the user introduces.
    expect(rowIssues(updateRow(calc, 'r4', { quantity: 2, unitPriceCents: 60 }).rows[3]!)).toEqual(['quantity-mismatch']);
  });
});

describe('A5 properties through the state', () => {
  const rowArb = fc.tuple(fc.integer({ min: 1, max: 20_000 }), fc.constantFrom<Share>('full', 'half', 'none'));
  const calcArb = fc
    .record({
      rows: fc.array(rowArb, { minLength: 1, maxLength: 15 }),
      returns: fc.array(fc.tuple(fc.integer({ min: -500, max: 0 }), fc.constantFrom<Share>('full', 'half', 'none')), { maxLength: 3 }),
      discountShare: fc.integer({ min: 0, max: 50 }),
      groupSize: fc.integer({ min: 0, max: 4 }),
      groupShare: fc.integer({ min: 0, max: 50 }),
    })
    .map(({ rows, returns, discountShare, groupSize, groupShare }) => {
      const items = rows.reduce((sum, [cents]) => sum + cents, 0);
      const calc = manual(
        [...rows.map(([c, s]): [number, Share] => [c, s]), ...returns.map(([c, s]): [number, Share, 'bottle-return'] => [c, s, 'bottle-return'])],
        -Math.floor((items * discountShare) / 100),
      );
      // A group discount over the first rows, at most half of their sum (so D still fits).
      const members = calc.rows.slice(0, Math.min(groupSize, rows.length));
      if (members.length === 0) return calc;
      const memberSum = members.reduce((sum, r) => sum + r.totalCents, 0);
      const groupCents = -Math.floor((memberSum * groupShare) / 100);
      return { ...calc, groupDiscounts: [{ id: 'g999', rowIds: members.map((r) => r.id), discountCents: groupCents }], nextId: 1000 };
    });

  it('friend + me = T, and F − 1 < friend ≤ F', () => {
    fc.assert(
      fc.property(calcArb, (calc) => {
        const { split, totalCents } = summarize(calc);
        expect(split).not.toBeNull();
        expect(split!.friendCents + split!.myCents).toBe(totalCents);
        const { numerator, denominator } = split!.friendExactCents; // denominator > 0
        const friend = BigInt(split!.friendCents);
        expect(friend * denominator <= numerator).toBe(true);
        expect((friend + 1n) * denominator > numerator).toBe(true);
      }),
    );
  });

  it('Kaikki kokonaan gives T, Poista everywhere gives 0, Palauta valinnat equals Kaikki kokonaan', () => {
    fc.assert(
      fc.property(calcArb, (calc) => {
        const full = summarize(setAllShares(calc, 'full'));
        expect(full.split!.friendCents).toBe(full.totalCents);
        expect(summarize(setAllShares(calc, 'none')).split!.friendCents).toBe(0);
        expect(summarize(resetShares(calc)).split).toEqual(full.split);
      }),
    );
  });
});
