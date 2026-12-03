/**
 * Pure benchmark logic (IMPLEMENTATION_PLAN B5): row alignment, corrections and metrics.
 * No file access here; the CLI is a thin wrapper.
 */
import type { Answer, ReceiptSet } from './answer.ts';
import type { GroupDiscount, ReceiptContent, ReceiptRow } from '../../shared/receipt-core/types.ts';
import { ratio, type Ratio } from './stats.ts';

/** A predicted row; DraftRow fields beyond flags are ignored. */
export type PredictedRow = ReceiptRow & { flags?: string[] };
export type Prediction = ReceiptContent<PredictedRow>;

export const ROW_FIELDS = [
  'type', 'name', 'quantity', 'unit', 'unitPriceCents', 'discountCents', 'depositCents', 'totalCents',
] as const;
export type RowField = (typeof ROW_FIELDS)[number];

/** Field accuracy groups (B5: nimi, määrä, hinta, alennus, pantti). */
export const FIELD_GROUPS = {
  name: ['name'],
  quantity: ['quantity', 'unit'],
  price: ['unitPriceCents', 'totalCents'],
  discount: ['discountCents'],
  deposit: ['depositCents'],
  type: ['type'],
} as const satisfies Record<string, readonly RowField[]>;
export type FieldGroup = keyof typeof FIELD_GROUPS;
export const FIELD_GROUP_NAMES = Object.keys(FIELD_GROUPS) as FieldGroup[];

/** Unicode NFC, lower case, all whitespace removed (B10: case and spaces do not matter). */
export function normalizeName(name: string): string {
  return name.normalize('NFC').toLowerCase().replace(/\s+/g, '');
}

/** Fields that differ between an answer row and a predicted row. */
export function diffFields(a: ReceiptRow, p: ReceiptRow): RowField[] {
  const out: RowField[] = [];
  for (const f of ROW_FIELDS) {
    const same = f === 'name' ? normalizeName(a.name) === normalizeName(p.name) : a[f] === p[f];
    if (!same) out.push(f);
  }
  return out;
}

export interface AlignedPair {
  answerIndex: number;
  predIndex: number;
  diff: RowField[];
}

export interface Alignment {
  /** Total cost: field differences of pairs + 1 per missing + 1 per extra row. */
  cost: number;
  pairs: AlignedPair[];
  /** Indexes of answer rows with no predicted row. */
  missing: number[];
  /** Indexes of predicted rows with no answer row. */
  extra: number[];
}

/**
 * Order-preserving minimum-cost alignment (dynamic programming). Pair cost = number of
 * differing fields; adding a missing row or removing an extra row costs 1. On ties a pair
 * is preferred, so near-identical rows are reported as field errors rather than as
 * missing + extra.
 */
export function alignRows(answer: readonly ReceiptRow[], pred: readonly ReceiptRow[]): Alignment {
  const n = answer.length;
  const m = pred.length;
  const pairDiff: RowField[][][] = answer.map((a) => pred.map((p) => diffFields(a, p)));
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const at = (i: number, j: number): number => cost[i]![j]!;
  for (let i = 1; i <= n; i++) cost[i]![0] = i;
  for (let j = 1; j <= m; j++) cost[0]![j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      cost[i]![j] = Math.min(
        at(i - 1, j - 1) + pairDiff[i - 1]![j - 1]!.length,
        at(i - 1, j) + 1,
        at(i, j - 1) + 1,
      );
    }
  }
  const pairs: AlignedPair[] = [];
  const missing: number[] = [];
  const extra: number[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && at(i, j) === at(i - 1, j - 1) + pairDiff[i - 1]![j - 1]!.length) {
      pairs.push({ answerIndex: i - 1, predIndex: j - 1, diff: pairDiff[i - 1]![j - 1]! });
      i--;
      j--;
    } else if (i > 0 && at(i, j) === at(i - 1, j) + 1) {
      missing.push(i - 1);
      i--;
    } else {
      extra.push(j - 1);
      j--;
    }
  }
  pairs.reverse();
  missing.reverse();
  extra.reverse();
  return { cost: at(n, m), pairs, missing, extra };
}

export const EMPTY_PREDICTION: Prediction = {
  chain: null,
  rows: [],
  groupDiscounts: [],
  purchaseDiscountCents: 0,
  printedTotalCents: null,
};

/**
 * Group discount corrections (B5: one field change = one correction). Answer and predicted
 * groups are paired by their row sets, mapped through the row alignment (predicted row index
 * -> answer row index). Per pair: a differing G is 1 correction. An unpaired group on either
 * side is 1 correction each: a group the parser did not find (1), an invented group (1), and
 * a group with a wrong row set (1 + 1). A predicted group with a member that has no aligned
 * answer row cannot be paired. A group found with the wrong G therefore costs less than
 * a missing group, but more than a correct one.
 */
export function groupCorrections(
  answerGroups: readonly GroupDiscount[],
  predGroups: readonly GroupDiscount[],
  pairs: readonly AlignedPair[],
): number {
  const toAnswer = new Map<number, number>(pairs.map((p) => [p.predIndex, p.answerIndex]));
  const key = (idx: readonly number[]): string => [...idx].sort((a, b) => a - b).join(',');
  const remaining = new Map<string, number>();
  for (const g of answerGroups) remaining.set(key(g.rowIndexes), g.discountCents);
  let corrections = 0;
  for (const g of predGroups) {
    const mapped = g.rowIndexes.map((i) => toAnswer.get(i));
    const k = mapped.includes(undefined) ? null : key(mapped as number[]);
    if (k !== null && remaining.has(k)) {
      if (remaining.get(k) !== g.discountCents) corrections++;
      remaining.delete(k);
    } else corrections++; // unpaired predicted group
  }
  return corrections + remaining.size; // unpaired answer groups
}

export interface ReceiptEval {
  id: string;
  set: ReceiptSet;
  predictionMissing: boolean;
  answerRows: number;
  predRows: number;
  /** Alignment cost + group corrections + 1 if the whole-purchase discount differs (chain is not a correction). */
  corrections: number;
  /** Group discount corrections included in `corrections`. */
  groupCorrections: number;
  purchaseDiscountDiffers: boolean;
  missingRows: number;
  extraRows: number;
  /** Aligned rows with no differing fields. */
  correctRows: number;
  /** Per group: answer rows whose aligned predicted row has the group right. */
  fieldCorrect: Record<FieldGroup, number>;
  /** Aligned rows with differences, by answer row number (1-based) and differing fields. */
  wrongFields: { row: number; fields: RowField[] }[];
  /** Wrong predicted rows (aligned with a difference, or extra) and how many have flags. */
  wrongPredRows: number;
  wrongPredRowsFlagged: number;
  /** Flagged predicted rows and how many of them were correct. */
  flaggedRows: number;
  flaggedCorrectRows: number;
  /** Predicted sum of totals + group discounts + purchase discount = predicted printed total. */
  totalMatches: boolean;
}

/** T: Σ totalCents + ΣG + D. */
export function computedTotalCents(c: ReceiptContent): number {
  let sum = c.purchaseDiscountCents;
  for (const g of c.groupDiscounts) sum += g.discountCents;
  for (const r of c.rows) sum += r.totalCents;
  return sum;
}

export function sumsToPrintedTotal(c: ReceiptContent): boolean {
  if (c.printedTotalCents === null) return false;
  return computedTotalCents(c) === c.printedTotalCents;
}

/** `pred` null = the prediction file is missing: the receipt has no rows at all. */
export function evaluateReceipt(answer: Answer, pred: Prediction | null): ReceiptEval {
  const p = pred ?? EMPTY_PREDICTION;
  const al = alignRows(answer.rows, p.rows);
  const groupFixes = groupCorrections(answer.groupDiscounts, p.groupDiscounts, al.pairs);
  const purchaseDiscountDiffers = answer.purchaseDiscountCents !== p.purchaseDiscountCents;
  const fieldCorrect = Object.fromEntries(FIELD_GROUP_NAMES.map((g) => [g, 0])) as Record<FieldGroup, number>;
  const flagged = (idx: number): boolean => (p.rows[idx]?.flags?.length ?? 0) > 0;
  let correctRows = 0;
  let wrongPredRows = 0;
  let wrongPredRowsFlagged = 0;
  let flaggedRows = 0;
  let flaggedCorrectRows = 0;
  const wrongFields: ReceiptEval['wrongFields'] = [];
  for (const pair of al.pairs) {
    const isFlagged = flagged(pair.predIndex);
    if (isFlagged) flaggedRows++;
    if (pair.diff.length === 0) {
      correctRows++;
      if (isFlagged) flaggedCorrectRows++;
    } else {
      wrongPredRows++;
      if (isFlagged) wrongPredRowsFlagged++;
      wrongFields.push({ row: pair.answerIndex + 1, fields: pair.diff });
    }
    for (const g of FIELD_GROUP_NAMES) {
      if (!FIELD_GROUPS[g].some((f) => (pair.diff as readonly string[]).includes(f))) fieldCorrect[g]++;
    }
  }
  for (const idx of al.extra) {
    wrongPredRows++;
    if (flagged(idx)) {
      wrongPredRowsFlagged++;
      flaggedRows++;
    }
  }
  return {
    id: answer.id,
    set: answer.set,
    predictionMissing: pred === null,
    answerRows: answer.rows.length,
    predRows: p.rows.length,
    corrections: al.cost + groupFixes + (purchaseDiscountDiffers ? 1 : 0),
    groupCorrections: groupFixes,
    purchaseDiscountDiffers,
    missingRows: al.missing.length,
    extraRows: al.extra.length,
    correctRows,
    fieldCorrect,
    wrongFields,
    wrongPredRows,
    wrongPredRowsFlagged,
    flaggedRows,
    flaggedCorrectRows,
    totalMatches: sumsToPrintedTotal(p),
  };
}

export interface AggregateMetrics {
  receipts: number;
  missingPredictions: number;
  withinOneCorrection: Ratio;
  totalCorrections: number;
  missingRows: number;
  extraRows: number;
  /** Receipts by number of corrections. */
  correctionDistribution: { zero: number; one: number; two: number; threeOrMore: number };
  rowAccuracy: Ratio;
  fieldAccuracy: Record<FieldGroup, Ratio>;
  flagCoverage: Ratio;
  falseAlarms: Ratio;
  totalMatch: Ratio;
}

export function aggregate(evals: readonly ReceiptEval[]): AggregateMetrics {
  const sum = (f: (e: ReceiptEval) => number): number => evals.reduce((s, e) => s + f(e), 0);
  const answerRows = sum((e) => e.answerRows);
  const fieldAccuracy = Object.fromEntries(
    FIELD_GROUP_NAMES.map((g) => [g, ratio(sum((e) => e.fieldCorrect[g]), answerRows)]),
  ) as Record<FieldGroup, Ratio>;
  return {
    receipts: evals.length,
    missingPredictions: evals.filter((e) => e.predictionMissing).length,
    withinOneCorrection: ratio(evals.filter((e) => e.corrections <= 1).length, evals.length),
    totalCorrections: sum((e) => e.corrections),
    missingRows: sum((e) => e.missingRows),
    extraRows: sum((e) => e.extraRows),
    correctionDistribution: {
      zero: evals.filter((e) => e.corrections === 0).length,
      one: evals.filter((e) => e.corrections === 1).length,
      two: evals.filter((e) => e.corrections === 2).length,
      threeOrMore: evals.filter((e) => e.corrections >= 3).length,
    },
    rowAccuracy: ratio(sum((e) => e.correctRows), answerRows),
    fieldAccuracy,
    flagCoverage: ratio(sum((e) => e.wrongPredRowsFlagged), sum((e) => e.wrongPredRows)),
    falseAlarms: ratio(sum((e) => e.flaggedCorrectRows), sum((e) => e.flaggedRows)),
    totalMatch: ratio(evals.filter((e) => e.totalMatches).length, evals.length),
  };
}
