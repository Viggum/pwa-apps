/**
 * Keeps the one unfinished calculation on the device (VR-15–VR-18): only the recognised
 * and corrected data and the split choices, never the image or PDF (VR-16, TS-03).
 * Kept at most 24 hours from when the receipt was read; an older, unreadable or
 * future-dated calculation is deleted on load. A new receipt replaces the old one, and
 * clearing removes it (VR-17). The key is "receipt-calculator:calculation" (TS-04).
 */
import type { AppStore } from '../../../shared/pwa/app-storage.ts';
import { checkRow, MAX_ABS_CENTS, type CalcGroupDiscount, type CalcRow, type Calculation } from '../state/calculation.ts';

export const CALCULATION_KEY = 'calculation';
export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A calculation stamped a little in the future (the clock was adjusted) is still restored. */
export const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;
const FORMAT = 'receipt-calculator-calculation';
const VERSION = 1;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isCents = (x: unknown): x is number => Number.isSafeInteger(x) && Math.abs(x as number) <= MAX_ABS_CENTS;
const isStringArray = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');

function parseRow(x: unknown): CalcRow | null {
  if (!isObject(x)) return null;
  const { id, type, name, quantity, unit, unitPriceCents, discountCents, depositCents, totalCents, recognitionFlags, checked, added, share } = x;
  if (typeof id !== 'string' || typeof checked !== 'boolean' || typeof added !== 'boolean' || !isStringArray(recognitionFlags)) return null;
  if (share !== 'full' && share !== 'half' && share !== 'none') return null;
  const row = { id, type, name, quantity, unit, unitPriceCents, discountCents, depositCents, totalCents, recognitionFlags, checked, added, share } as CalcRow;
  try {
    checkRow(row);
  } catch {
    return null;
  }
  return row;
}

function parseGroup(x: unknown, rowIds: Set<string>): CalcGroupDiscount | null {
  if (!isObject(x) || typeof x.id !== 'string' || !isStringArray(x.rowIds) || !isCents(x.discountCents) || x.discountCents > 0) return null;
  if (x.rowIds.length === 0 || !x.rowIds.every((id) => rowIds.has(id))) return null;
  return { id: x.id, rowIds: [...x.rowIds], discountCents: x.discountCents };
}

/** The stored calculation, or null when it is missing, unreadable, from the future or older than 24 hours. */
export function parseStoredCalculation(raw: string, now: Date): Calculation | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(data) || data.format !== FORMAT || data.version !== VERSION || !isObject(data.calculation)) return null;
  const c = data.calculation;
  const created = typeof c.createdAt === 'string' ? Date.parse(c.createdAt) : NaN;
  if (!Number.isFinite(created) || created > now.getTime() + CLOCK_TOLERANCE_MS || now.getTime() - created > MAX_AGE_MS) return null;
  if (c.source !== 'image' && c.source !== 'pdf' && c.source !== 'manual') return null;
  if (!(c.chain === null || typeof c.chain === 'string') || !isStringArray(c.warnings)) return null;
  if (!isCents(c.purchaseDiscountCents) || c.purchaseDiscountCents > 0) return null;
  if (!(c.printedTotalCents === null || isCents(c.printedTotalCents))) return null;
  if (!Number.isSafeInteger(c.nextId) || (c.nextId as number) < 1) return null;
  if (!Array.isArray(c.rows) || !Array.isArray(c.groupDiscounts)) return null;
  const rows: CalcRow[] = [];
  for (const x of c.rows) {
    const row = parseRow(x);
    if (!row) return null;
    rows.push(row);
  }
  const ids = new Set(rows.map((r) => r.id));
  if (ids.size !== rows.length) return null;
  const itemIds = new Set(rows.filter((r) => r.type === 'item').map((r) => r.id));
  const groupDiscounts: CalcGroupDiscount[] = [];
  const grouped = new Set<string>();
  for (const x of c.groupDiscounts) {
    const group = parseGroup(x, itemIds);
    if (!group || ids.has(group.id)) return null;
    ids.add(group.id);
    for (const id of group.rowIds) {
      if (grouped.has(id)) return null; // a row is in at most one group (A5)
      grouped.add(id);
    }
    groupDiscounts.push(group);
  }
  // New ids are made from nextId, so every stored id must be below it (no duplicates later).
  for (const id of ids) {
    const n = /^[rg](\d+)$/.exec(id);
    if (!n || Number(n[1]) >= (c.nextId as number)) return null;
  }
  return {
    createdAt: c.createdAt as string,
    source: c.source,
    chain: c.chain as string | null,
    rows,
    groupDiscounts,
    purchaseDiscountCents: c.purchaseDiscountCents,
    printedTotalCents: c.printedTotalCents as number | null,
    warnings: [...c.warnings],
    nextId: c.nextId as number,
  };
}

/** Saves the calculation; returns false when storage refused (e.g. full). */
export function saveCalculation(store: AppStore, calc: Calculation): boolean {
  try {
    store.setItem(CALCULATION_KEY, JSON.stringify({ format: FORMAT, version: VERSION, calculation: calc }));
    return true;
  } catch {
    return false;
  }
}

/** Loads the unfinished calculation; anything not restorable is deleted (VR-18). */
export function loadCalculation(store: AppStore, now: Date = new Date()): Calculation | null {
  let raw: string | null;
  try {
    raw = store.getItem(CALCULATION_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  const calc = parseStoredCalculation(raw, now);
  if (calc === null) clearCalculation(store);
  return calc;
}

/** Tyhjennä laskelma: removes the calculation and its stored data (VR-17). */
export function clearCalculation(store: AppStore): void {
  try {
    store.removeItem(CALCULATION_KEY);
  } catch {
    // Nothing stored or storage unavailable.
  }
}
