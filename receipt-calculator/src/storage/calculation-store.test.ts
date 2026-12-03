import { describe, expect, it } from 'vitest';
import { appStorage, type KeyValueStore } from '../../../shared/pwa/app-storage.ts';
import { addRow, calculationFromDraft, setShare, updateRow } from '../state/calculation.ts';
import { draft, draftRow } from '../state/test-helpers.ts';
import { CALCULATION_KEY, CLOCK_TOLERANCE_MS, clearCalculation, loadCalculation, MAX_AGE_MS, saveCalculation } from './calculation-store.ts';

const CREATED = new Date('2026-12-03T12:00:00Z');
const later = (ms: number) => new Date(CREATED.getTime() + ms);

function memory() {
  const data = new Map<string, string>();
  const raw: KeyValueStore = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
  return { data, store: appStorage(raw, 'receipt-calculator') };
}

function sample() {
  let calc = calculationFromDraft(
    draft([draftRow({ name: 'TUOTE', totalCents: 250, flags: ['low-confidence'] }), draftRow({ name: 'TOINEN', totalCents: 120 })], {
      groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -20 }],
      printedTotalCents: 350,
    }),
    'image',
    CREATED,
  );
  calc = updateRow(calc, 'r2', { name: 'KORJATTU' });
  calc = setShare(calc, 'r1', 'half');
  return addRow(calc, { name: 'LISÄTTY', totalCents: 10 }).calc;
}

describe('calculation store (VR-15–VR-18)', () => {
  it('saves under the app prefix and restores the data, corrections and choices', () => {
    const { data, store } = memory();
    const calc = sample();
    expect(saveCalculation(store, calc)).toBe(true);
    expect([...data.keys()]).toEqual([`receipt-calculator:${CALCULATION_KEY}`]);
    expect(loadCalculation(store, later(60_000))).toEqual(calc);
  });

  it('stores no image, PDF or recognition internals (VR-16)', () => {
    const { data, store } = memory();
    saveCalculation(store, sample());
    const raw = [...data.values()][0]!;
    expect(raw).not.toMatch(/"sourceBoxes"|"confidence"|data:|blob:|base64/);
  });

  it('restores up to 24 hours from reading the receipt, then deletes it', () => {
    const { data, store } = memory();
    saveCalculation(store, sample());
    expect(loadCalculation(store, later(MAX_AGE_MS))).not.toBeNull();
    expect(loadCalculation(store, later(MAX_AGE_MS + 1))).toBeNull();
    expect(data.size).toBe(0);
  });

  it('deletes a calculation from the future or an unreadable one', () => {
    const { data, store } = memory();
    saveCalculation(store, sample());
    expect(loadCalculation(store, later(-60_000))).not.toBeNull(); // clock moved back a little
    expect(loadCalculation(store, later(-CLOCK_TOLERANCE_MS - 1))).toBeNull();
    expect(data.size).toBe(0);
    for (const bad of ['{not json', '{}', JSON.stringify({ format: 'receipt-calculator-calculation', version: 2, calculation: {} })]) {
      store.setItem(CALCULATION_KEY, bad);
      expect(loadCalculation(store, CREATED)).toBeNull();
      expect(data.size).toBe(0);
    }
  });

  it.each([
    ['a fractional amount', (c: any) => (c.rows[0].totalCents = 1.5)],
    ['a positive discount', (c: any) => (c.purchaseDiscountCents = 5)],
    ['an unknown share', (c: any) => (c.rows[0].share = 'third')],
    ['a group with an unknown row', (c: any) => (c.groupDiscounts[0].rowIds = ['r99'])],
    ['duplicate row ids', (c: any) => (c.rows[1].id = c.rows[0].id)],
    ['a missing field', (c: any) => delete c.rows[0].checked],
    ['an id not below nextId', (c: any) => (c.nextId = 2)],
    ['a group id equal to a row id', (c: any) => (c.groupDiscounts[0].id = 'r1')],
    ['a row in two groups', (c: any) => c.groupDiscounts.push({ id: 'g1', rowIds: ['r1'], discountCents: -1 })],
    ['an id of another form', (c: any) => (c.rows[0].id = 'x1')],
  ])('rejects a stored calculation with %s', (_label, corrupt) => {
    const { store } = memory();
    const stored = { format: 'receipt-calculator-calculation', version: 1, calculation: JSON.parse(JSON.stringify(sample())) };
    corrupt(stored.calculation);
    store.setItem(CALCULATION_KEY, JSON.stringify(stored));
    expect(loadCalculation(store, CREATED)).toBeNull();
  });

  it('a new receipt replaces the old one, and clearing removes it (VR-17)', () => {
    const { data, store } = memory();
    saveCalculation(store, sample());
    const next = calculationFromDraft(draft([draftRow({ name: 'UUSI', totalCents: 5 })]), 'pdf', later(1000));
    saveCalculation(store, next);
    expect(loadCalculation(store, later(2000))!.rows.map((r) => r.name)).toEqual(['UUSI']);
    clearCalculation(store);
    expect(data.size).toBe(0);
    expect(loadCalculation(store, later(2000))).toBeNull();
  });

  it('reports a full storage instead of throwing', () => {
    const raw: KeyValueStore = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => undefined };
    expect(saveCalculation(appStorage(raw, 'receipt-calculator'), sample())).toBe(false);
  });
});
