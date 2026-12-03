import { describe, expect, it } from 'vitest';
import type { DraftRow, ReceiptDraft } from '../types.ts';
import { computedTotalCents, validateDraft } from './validate-draft.ts';

const row = (over: Partial<DraftRow> = {}): DraftRow => ({
  type: 'item',
  name: 'TUOTE',
  quantity: null,
  unit: null,
  unitPriceCents: null,
  discountCents: 0,
  depositCents: 0,
  totalCents: 100,
  confidence: 1,
  flags: [],
  sourceBoxes: [0],
  ...over,
});

const draft = (rows: DraftRow[], over: Partial<ReceiptDraft> = {}): ReceiptDraft => ({
  chain: null,
  rows,
  groupDiscounts: [],
  purchaseDiscountCents: 0,
  printedTotalCents: rows.reduce((s, r) => s + r.totalCents, 0),
  warnings: [],
  ...over,
});

describe('validateDraft', () => {
  it('leaves a consistent receipt unflagged', () => {
    const d = validateDraft(draft([row(), row({ quantity: 0.612, unit: 'kg', unitPriceCents: 258, totalCents: 158 })]));
    expect(d.rows.map((r) => r.flags)).toEqual([[], []]);
    expect(d.warnings).toEqual([]);
  });

  it('checks quantity × unit price against the price before discount and deposit', () => {
    const ok = row({ quantity: 4, unit: 'pcs', unitPriceCents: 102, discountCents: -58, depositCents: 20, totalCents: 370 });
    expect(validateDraft(draft([ok])).rows[0]!.flags).toEqual([]);
    const bad = row({ quantity: 2, unit: 'pcs', unitPriceCents: 157, totalCents: 315 });
    expect(validateDraft(draft([bad])).rows[0]!.flags).toEqual(['quantity-mismatch']);
    const weighedOff = row({ quantity: 0.25, unit: 'kg', unitPriceCents: 652, totalCents: 165 });
    expect(validateDraft(draft([weighedOff])).rows[0]!.flags).toEqual(['quantity-mismatch']);
    const weighedRounded = row({ quantity: 0.25, unit: 'kg', unitPriceCents: 652, totalCents: 164 });
    expect(validateDraft(draft([weighedRounded])).rows[0]!.flags).toEqual([]);
  });

  it('flags low confidence, missing names and non-positive items, keeping parser flags', () => {
    const d = validateDraft(draft([row({ confidence: 0.6, name: '12,34', totalCents: -5, flags: ['reordered'] })]));
    expect(d.rows[0]!.flags).toEqual(['reordered', 'low-confidence', 'missing-name', 'non-positive-item']);
  });

  it('reports the difference to the printed total without changing any amount (TV-08)', () => {
    const input = draft([row({ totalCents: 263 }), row({ totalCents: 146 })], { printedTotalCents: 410 });
    const d = validateDraft(input);
    expect(d.rows.map((r) => r.totalCents)).toEqual([263, 146]);
    expect(d.printedTotalCents).toBe(410);
    expect(d.warnings).toEqual(['total-difference:-1']);
    expect(input.warnings).toEqual([]);
  });

  it('includes group and whole-purchase discounts in the computed total', () => {
    const d = draft([row({ totalCents: 260 }), row({ totalCents: 260 })], {
      groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -70 }],
      purchaseDiscountCents: -30,
      printedTotalCents: 420,
    });
    expect(computedTotalCents(d)).toBe(420);
    expect(validateDraft(d).warnings).toEqual([]);
  });

  it('warns about a missing total and an empty receipt', () => {
    expect(validateDraft(draft([], { printedTotalCents: null })).warnings).toEqual(['no-rows', 'total-not-found']);
  });
});
