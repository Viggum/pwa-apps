/**
 * The calculation being worked on (APP_IMPLEMENTATION_PLAN C3): the recognised receipt
 * as a draft the user checks and corrects, plus each row's split choice. Plain data,
 * changed only by the pure functions below; each returns a new calculation and leaves
 * the old one untouched (so undo can keep it).
 *
 * Amounts are integer cents and are never recomputed: when the user changes a quantity
 * or unit price, the row total stays as it is and the mismatch is shown (A5, "Hintoja ei
 * koskaan muuteta automaattisesti"). Invalid input throws RangeError; the UI validates
 * fields before calling.
 */
import type { Share } from '../../../shared/receipt-core/calc/split.ts';
import type { QuantityUnit, ReceiptDraft, RowType } from '../../../shared/receipt-core/types.ts';

export type { Share } from '../../../shared/receipt-core/calc/split.ts';

/** Where the rows came from. */
export type CalculationSource = 'image' | 'pdf' | 'manual';

export interface CalcRow {
  /** Stable id within the calculation (undo, list keys). */
  id: string;
  type: RowType;
  name: string;
  quantity: number | null;
  unit: QuantityUnit | null;
  unitPriceCents: number | null;
  /** Item-specific discount, ≤ 0, included in totalCents. */
  discountCents: number;
  /** Deposit, ≥ 0, included in totalCents. */
  depositCents: number;
  /** aᵢ: the row total incl. discount and deposit; ≤ 0 for bottle returns. */
  totalCents: number;
  /** Uncertainty flags from recognition (validate/flags.ts); cleared when the user edits or checks the row. */
  recognitionFlags: string[];
  /** The user has edited, added or checked the row. */
  checked: boolean;
  /** Added by the user, not recognised. */
  added: boolean;
  share: Share;
}

export interface CalcGroupDiscount {
  id: string;
  /** Item rows sharing the discount. */
  rowIds: string[];
  /** G, ≤ 0. */
  discountCents: number;
}

export interface Calculation {
  /** ISO time the receipt was read; the calculation is kept at most 24 hours from this (VR-15, VR-18). */
  createdAt: string;
  source: CalculationSource;
  chain: string | null;
  rows: CalcRow[];
  groupDiscounts: CalcGroupDiscount[];
  /** D, ≤ 0. */
  purchaseDiscountCents: number;
  /** The total printed on the receipt; null when not found. */
  printedTotalCents: number | null;
  /** Receipt-level warning codes from recognition (validate/flags.ts). */
  warnings: string[];
  /** Next number for row and group ids. */
  nextId: number;
}

/** Fields of a row the user can change (VR-06). */
export type RowPatch = Partial<
  Pick<CalcRow, 'type' | 'name' | 'quantity' | 'unit' | 'unitPriceCents' | 'discountCents' | 'depositCents' | 'totalCents'>
>;

export const MAX_NAME_LENGTH = 200;
/** 1 000 000 € in cents: far above any receipt, keeps every sum a safe integer. */
export const MAX_ABS_CENTS = 100_000_000;
/** Keeps quantity × unit price (in thousandths) within safe integers. */
export const MAX_QUANTITY = 10_000;

const SHARES: readonly Share[] = ['full', 'half', 'none'];

function checkCents(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_ABS_CENTS) throw new RangeError(`${field} must be whole cents within ±${MAX_ABS_CENTS}`);
}

/** Checks a row's invariants; throws RangeError. */
export function checkRow(row: Omit<CalcRow, 'id' | 'recognitionFlags' | 'checked' | 'added' | 'share'>): void {
  if (row.type !== 'item' && row.type !== 'bottle-return') throw new RangeError('type is invalid');
  if (typeof row.name !== 'string' || row.name.length > MAX_NAME_LENGTH) throw new RangeError('name is invalid');
  if (row.quantity !== null && !(Number.isFinite(row.quantity) && row.quantity > 0 && row.quantity <= MAX_QUANTITY)) {
    throw new RangeError('quantity must be positive');
  }
  if (row.unit !== null && row.unit !== 'pcs' && row.unit !== 'kg') throw new RangeError('unit is invalid');
  if (row.unitPriceCents !== null) {
    checkCents(row.unitPriceCents, 'unitPriceCents');
    if (row.unitPriceCents < 0) throw new RangeError('unitPriceCents must be ≥ 0');
  }
  checkCents(row.discountCents, 'discountCents');
  if (row.discountCents > 0) throw new RangeError('discountCents must be ≤ 0');
  checkCents(row.depositCents, 'depositCents');
  if (row.depositCents < 0) throw new RangeError('depositCents must be ≥ 0');
  checkCents(row.totalCents, 'totalCents');
  if (row.type === 'bottle-return' && row.totalCents > 0) throw new RangeError('a bottle return must be ≤ 0');
}

function checkDiscount(cents: number, field: string): void {
  checkCents(cents, field);
  if (cents > 0) throw new RangeError(`${field} must be ≤ 0`);
}

function rowById(calc: Calculation, id: string): CalcRow {
  const row = calc.rows.find((r) => r.id === id);
  if (!row) throw new RangeError(`no row ${id}`);
  return row;
}

/** Group discounts may only hold item rows that still exist; empty groups are dropped. */
function cleanGroups(rows: readonly CalcRow[], groups: readonly CalcGroupDiscount[]): CalcGroupDiscount[] {
  const items = new Set(rows.filter((r) => r.type === 'item').map((r) => r.id));
  return groups
    .map((g) => ({ ...g, rowIds: g.rowIds.filter((id) => items.has(id)) }))
    .filter((g) => g.rowIds.length > 0);
}

/** A new calculation from the recognised draft (all rows Kokonaan, VR-09). */
export function calculationFromDraft(draft: ReceiptDraft, source: CalculationSource, now: Date = new Date()): Calculation {
  let nextId = 1;
  const rows: CalcRow[] = draft.rows.map((r) => {
    const row: CalcRow = {
      id: `r${nextId++}`,
      type: r.type,
      name: r.name.slice(0, MAX_NAME_LENGTH),
      quantity: r.quantity,
      unit: r.unit,
      unitPriceCents: r.unitPriceCents,
      discountCents: r.discountCents,
      depositCents: r.depositCents,
      totalCents: r.totalCents,
      recognitionFlags: [...r.flags],
      checked: false,
      added: false,
      share: 'full',
    };
    checkRow(row);
    return row;
  });
  const groupDiscounts: CalcGroupDiscount[] = draft.groupDiscounts.map((g) => {
    checkDiscount(g.discountCents, 'group discountCents');
    return { id: `g${nextId++}`, rowIds: g.rowIndexes.flatMap((i) => (rows[i] ? [rows[i].id] : [])), discountCents: g.discountCents };
  });
  checkDiscount(draft.purchaseDiscountCents, 'purchaseDiscountCents');
  if (draft.printedTotalCents !== null) checkCents(draft.printedTotalCents, 'printedTotalCents');
  return {
    createdAt: now.toISOString(),
    source,
    chain: draft.chain,
    rows,
    groupDiscounts: cleanGroups(rows, groupDiscounts),
    purchaseDiscountCents: draft.purchaseDiscountCents,
    printedTotalCents: draft.printedTotalCents,
    // The recognised total difference goes stale as soon as rows are corrected; the views use summarize().
    warnings: draft.warnings.filter((w) => !w.startsWith('total-difference')),
    nextId,
  };
}

/** An empty calculation for entering rows by hand. */
export function emptyCalculation(now: Date = new Date()): Calculation {
  return {
    createdAt: now.toISOString(),
    source: 'manual',
    chain: null,
    rows: [],
    groupDiscounts: [],
    purchaseDiscountCents: 0,
    printedTotalCents: null,
    warnings: [],
    nextId: 1,
  };
}

/** Changes row fields (VR-06). The row counts as checked; recognition flags are cleared. Amounts are taken as given. */
export function updateRow(calc: Calculation, id: string, patch: RowPatch): Calculation {
  const old = rowById(calc, id);
  const next: CalcRow = { ...old, ...patch, recognitionFlags: [], checked: true };
  checkRow(next);
  const rows = calc.rows.map((r) => (r.id === id ? next : r));
  return { ...calc, rows, groupDiscounts: cleanGroups(rows, calc.groupDiscounts) };
}

/** Marks a row as checked without changes: its recognition flags are cleared. */
export function markRowChecked(calc: Calculation, id: string): Calculation {
  rowById(calc, id);
  return { ...calc, rows: calc.rows.map((r) => (r.id === id ? { ...r, recognitionFlags: [], checked: true } : r)) };
}

/** Removes a row (VR-07); it also leaves its group discount. */
export function deleteRow(calc: Calculation, id: string): Calculation {
  rowById(calc, id);
  const rows = calc.rows.filter((r) => r.id !== id);
  return { ...calc, rows, groupDiscounts: cleanGroups(rows, calc.groupDiscounts) };
}

export interface NewRow {
  type?: RowType;
  name: string;
  totalCents: number;
  quantity?: number | null;
  unit?: QuantityUnit | null;
  unitPriceCents?: number | null;
  discountCents?: number;
  depositCents?: number;
}

/** Adds a row by hand (VR-07), after the row `afterId` or at the end. Returns the calculation and the new row's id. */
export function addRow(calc: Calculation, fields: NewRow, afterId?: string): { calc: Calculation; id: string } {
  const row: CalcRow = {
    id: `r${calc.nextId}`,
    type: fields.type ?? 'item',
    name: fields.name,
    quantity: fields.quantity ?? null,
    unit: fields.unit ?? null,
    unitPriceCents: fields.unitPriceCents ?? null,
    discountCents: fields.discountCents ?? 0,
    depositCents: fields.depositCents ?? 0,
    totalCents: fields.totalCents,
    recognitionFlags: [],
    checked: true,
    added: true,
    share: 'full',
  };
  checkRow(row);
  const rows = [...calc.rows];
  let at = rows.length;
  if (afterId !== undefined) {
    const index = rows.findIndex((r) => r.id === afterId);
    if (index < 0) throw new RangeError(`no row ${afterId}`);
    at = index + 1;
  }
  rows.splice(at, 0, row);
  return { calc: { ...calc, rows, nextId: calc.nextId + 1 }, id: row.id };
}

/** Sets the whole-purchase discount D (VR-06). */
export function setPurchaseDiscount(calc: Calculation, cents: number): Calculation {
  checkDiscount(cents, 'purchaseDiscountCents');
  return { ...calc, purchaseDiscountCents: cents };
}

/** Changes a group discount G (VR-06). */
export function setGroupDiscount(calc: Calculation, id: string, cents: number): Calculation {
  checkDiscount(cents, 'group discountCents');
  if (!calc.groupDiscounts.some((g) => g.id === id)) throw new RangeError(`no group discount ${id}`);
  return { ...calc, groupDiscounts: calc.groupDiscounts.map((g) => (g.id === id ? { ...g, discountCents: cents } : g)) };
}

export function deleteGroupDiscount(calc: Calculation, id: string): Calculation {
  if (!calc.groupDiscounts.some((g) => g.id === id)) throw new RangeError(`no group discount ${id}`);
  return { ...calc, groupDiscounts: calc.groupDiscounts.filter((g) => g.id !== id) };
}

/** Corrects the printed total, e.g. when it was misread; null = not known. */
export function setPrintedTotal(calc: Calculation, cents: number | null): Calculation {
  if (cents !== null) checkCents(cents, 'printedTotalCents');
  return { ...calc, printedTotalCents: cents };
}

/** Split choice of one row (VR-09). */
export function setShare(calc: Calculation, id: string, share: Share): Calculation {
  if (!SHARES.includes(share)) throw new RangeError('share is invalid');
  rowById(calc, id);
  return { ...calc, rows: calc.rows.map((r) => (r.id === id ? { ...r, share } : r)) };
}

/** Kaikki kokonaan / Kaikki puoliksi (VR-10). */
export function setAllShares(calc: Calculation, share: Share): Calculation {
  if (!SHARES.includes(share)) throw new RangeError('share is invalid');
  // Nothing to change gives the same object, so it is no undo step and no save (S4 review).
  if (calc.rows.every((r) => r.share === share)) return calc;
  return { ...calc, rows: calc.rows.map((r) => ({ ...r, share })) };
}

/** Palauta valinnat: only the split choices go back to Kokonaan; corrections and added rows stay (VR-11). */
export function resetShares(calc: Calculation): Calculation {
  return setAllShares(calc, 'full');
}
