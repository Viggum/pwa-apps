import { describe, expect, it } from 'vitest';
import {
  addRow,
  calculationFromDraft,
  deleteGroupDiscount,
  deleteRow,
  emptyCalculation,
  markRowChecked,
  resetShares,
  setAllShares,
  setGroupDiscount,
  setPrintedTotal,
  setPurchaseDiscount,
  setShare,
  updateRow,
} from './calculation.ts';
import { draft, draftRow } from './test-helpers.ts';

const NOW = new Date('2026-12-03T12:00:00Z');

function sample() {
  return calculationFromDraft(
    draft(
      [
        draftRow({ name: 'OMENAMEHU', totalCents: 249, flags: ['low-confidence'], confidence: 0.5 }),
        draftRow({ name: 'KAURAKEKSI', totalCents: 180 }),
        draftRow({ name: 'NAPPULA', quantity: 2, unit: 'pcs', unitPriceCents: 75, totalCents: 150 }),
        draftRow({ type: 'bottle-return', name: 'PULLOPALAUTUS', totalCents: -40 }),
      ],
      { groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -29 }], purchaseDiscountCents: -10, printedTotalCents: 500, chain: 'Testikauppa' },
    ),
    'image',
    NOW,
  );
}

describe('calculationFromDraft', () => {
  it('takes the rows as recognised, all Kokonaan, with stable ids and the recognition flags', () => {
    const calc = sample();
    expect(calc.createdAt).toBe(NOW.toISOString());
    expect(calc.rows.map((r) => [r.id, r.name, r.totalCents, r.share, r.checked])).toEqual([
      ['r1', 'OMENAMEHU', 249, 'full', false],
      ['r2', 'KAURAKEKSI', 180, 'full', false],
      ['r3', 'NAPPULA', 150, 'full', false],
      ['r4', 'PULLOPALAUTUS', -40, 'full', false],
    ]);
    expect(calc.rows[0]!.recognitionFlags).toEqual(['low-confidence']);
    expect(calc.groupDiscounts).toEqual([{ id: 'g5', rowIds: ['r1', 'r2'], discountCents: -29 }]);
    expect(calc.purchaseDiscountCents).toBe(-10);
    expect(calc.nextId).toBe(6);
  });

  it('keeps no recognition internals (boxes, confidence)', () => {
    const row = sample().rows[0]!;
    expect(row).not.toHaveProperty('sourceBoxes');
    expect(row).not.toHaveProperty('confidence');
  });

  it('drops the recognised total difference, which goes stale once rows are corrected', () => {
    const calc = calculationFromDraft(draft([draftRow({ name: 'A', totalCents: 1 })], { warnings: ['total-difference:-5', 'total-not-found'] }), 'image');
    expect(calc.warnings).toEqual(['total-not-found']);
  });

  it('rejects impossible input from recognition', () => {
    expect(() => calculationFromDraft(draft([draftRow({ name: 'X', totalCents: 1.5 })]), 'image')).toThrow(RangeError);
    expect(() => calculationFromDraft(draft([], { purchaseDiscountCents: 5 }), 'image')).toThrow(RangeError);
  });
});

describe('editing (VR-06, VR-07)', () => {
  it('updates a row, never recomputing its total, and marks it checked', () => {
    const before = sample();
    const after = updateRow(before, 'r3', { quantity: 3 });
    const row = after.rows[2]!;
    expect(row.quantity).toBe(3);
    expect(row.totalCents).toBe(150); // not changed to 3 × 75
    expect(row.checked).toBe(true);
    expect(before.rows[2]!.quantity).toBe(2); // the old state is untouched
  });

  it('clears recognition flags when the row is edited or checked', () => {
    expect(updateRow(sample(), 'r1', { name: 'OMENAMEHU 1L' }).rows[0]!.recognitionFlags).toEqual([]);
    expect(markRowChecked(sample(), 'r1').rows[0]).toMatchObject({ recognitionFlags: [], checked: true, totalCents: 249 });
  });

  it('rejects invalid values', () => {
    const calc = sample();
    expect(() => updateRow(calc, 'r1', { totalCents: 2.5 })).toThrow(RangeError);
    expect(() => updateRow(calc, 'r1', { discountCents: 10 })).toThrow(RangeError);
    expect(() => updateRow(calc, 'r1', { depositCents: -10 })).toThrow(RangeError);
    expect(() => updateRow(calc, 'r1', { quantity: 0 })).toThrow(RangeError);
    expect(() => updateRow(calc, 'r4', { totalCents: 40 })).toThrow(RangeError); // bottle return must be ≤ 0
    expect(() => updateRow(calc, 'r9', { name: 'x' })).toThrow(RangeError);
  });

  it('deletes a row and removes it from its group discount; an empty group is dropped', () => {
    const one = deleteRow(sample(), 'r1');
    expect(one.rows.map((r) => r.id)).toEqual(['r2', 'r3', 'r4']);
    expect(one.groupDiscounts).toEqual([{ id: 'g5', rowIds: ['r2'], discountCents: -29 }]);
    expect(deleteRow(one, 'r2').groupDiscounts).toEqual([]);
  });

  it('drops a row from its group when it becomes a bottle return', () => {
    expect(updateRow(sample(), 'r1', { type: 'bottle-return', totalCents: -10 }).groupDiscounts[0]!.rowIds).toEqual(['r2']);
  });

  it('adds a row at the end or after a given row, with a new id', () => {
    const { calc, id } = addRow(sample(), { name: 'LISÄTTY', totalCents: 99 });
    expect(id).toBe('r6');
    expect(calc.rows.at(-1)).toMatchObject({ id: 'r6', name: 'LISÄTTY', totalCents: 99, added: true, checked: true, share: 'full' });
    const second = addRow(calc, { name: 'TOINEN', totalCents: 10 }, 'r1');
    expect(second.calc.rows.map((r) => r.id)).toEqual(['r1', 'r7', 'r2', 'r3', 'r4', 'r6']);
    expect(() => addRow(calc, { name: 'X', totalCents: 1 }, 'r99')).toThrow(RangeError);
  });

  it('edits the purchase discount, group discounts and printed total', () => {
    let calc = setPurchaseDiscount(sample(), -50);
    expect(calc.purchaseDiscountCents).toBe(-50);
    expect(() => setPurchaseDiscount(calc, 1)).toThrow(RangeError);
    calc = setGroupDiscount(calc, 'g5', -30);
    expect(calc.groupDiscounts[0]!.discountCents).toBe(-30);
    expect(() => setGroupDiscount(calc, 'g5', 30)).toThrow(RangeError);
    expect(deleteGroupDiscount(calc, 'g5').groupDiscounts).toEqual([]);
    expect(setPrintedTotal(calc, null).printedTotalCents).toBeNull();
    expect(setPrintedTotal(calc, 777).printedTotalCents).toBe(777);
  });
});

describe('split choices (VR-09–VR-11)', () => {
  it('sets one, all, and resets only the choices, keeping corrections and added rows', () => {
    let calc = updateRow(sample(), 'r2', { name: 'KORJATTU' });
    calc = addRow(calc, { name: 'LISÄTTY', totalCents: 99 }).calc;
    calc = setShare(calc, 'r1', 'half');
    expect(calc.rows.map((r) => r.share)).toEqual(['half', 'full', 'full', 'full', 'full']);
    calc = setAllShares(calc, 'none');
    expect(calc.rows.every((r) => r.share === 'none')).toBe(true);
    const reset = resetShares(calc);
    expect(reset.rows.every((r) => r.share === 'full')).toBe(true);
    expect(reset.rows[1]!.name).toBe('KORJATTU');
    expect(reset.rows.at(-1)!.name).toBe('LISÄTTY');
    expect(() => setShare(calc, 'r1', 'third' as never)).toThrow(RangeError);
    // No change: the same object, so history and storage see nothing.
    expect(setAllShares(reset, 'full')).toBe(reset);
    const empty = emptyCalculation();
    expect(resetShares(empty)).toBe(empty);
  });
});

it('starts an empty calculation for manual entry', () => {
  expect(emptyCalculation(NOW)).toMatchObject({ source: 'manual', rows: [], nextId: 1, createdAt: NOW.toISOString() });
});
