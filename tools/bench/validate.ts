/** Validation of answer and prediction files. Errors always name the file. */
import { ANSWER_SCHEMA_VERSION, RECEIPT_TAGS, type Answer } from './answer.ts';
import type { RowType } from '../../shared/receipt-core/types.ts';
import type { Prediction } from './metrics.ts';
import { splitReceipt } from '../../shared/receipt-core/calc/split.ts';

export class BenchError extends Error {}

const SETS = ['dev', 'test'];
const TAGS: readonly string[] = RECEIPT_TAGS;
const ROW_TYPES: RowType[] = ['item', 'bottle-return'];

type Obj = Record<string, unknown>;

function isObj(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
function isInt(x: unknown): x is number {
  return Number.isSafeInteger(x);
}

/** Row errors (without the file name); `at` is e.g. "rows[3]". */
function rowErrors(row: unknown, at: string): string[] {
  if (!isObj(row)) return [`${at}: ei ole olio`];
  const e: string[] = [];
  if (!ROW_TYPES.includes(row.type as RowType)) e.push(`${at}.type: odotettu item tai bottle-return`);
  if (typeof row.name !== 'string') e.push(`${at}.name: odotettu merkkijono`);
  if (row.quantity !== null && !(typeof row.quantity === 'number' && Number.isFinite(row.quantity)))
    e.push(`${at}.quantity: odotettu luku tai null`);
  if (row.unit !== null && row.unit !== 'pcs' && row.unit !== 'kg') e.push(`${at}.unit: odotettu pcs, kg tai null`);
  if (row.unitPriceCents !== null && !isInt(row.unitPriceCents))
    e.push(`${at}.unitPriceCents: odotettu kokonaisluku tai null`);
  if (!isInt(row.discountCents) || row.discountCents > 0) e.push(`${at}.discountCents: odotettu kokonaisluku <= 0`);
  if (!isInt(row.depositCents) || row.depositCents < 0) e.push(`${at}.depositCents: odotettu kokonaisluku >= 0`);
  if (!isInt(row.totalCents)) e.push(`${at}.totalCents: odotettu kokonaisluku`);
  return e;
}

function groupErrors(groups: unknown, rows: unknown[]): string[] {
  if (!Array.isArray(groups)) return ['groupDiscounts: odotettu taulukko (pakollinen, tyhjä jos ryhmäalennuksia ei ole)'];
  const e: string[] = [];
  const used = new Set<number>();
  groups.forEach((g, gi) => {
    const at = `groupDiscounts[${gi}]`;
    if (!isObj(g)) return void e.push(`${at}: ei ole olio`);
    if (!Number.isSafeInteger(g.discountCents) || (g.discountCents as number) > 0)
      e.push(`${at}.discountCents: odotettu turvallinen kokonaisluku <= 0`);
    if (!Array.isArray(g.rowIndexes) || g.rowIndexes.length === 0) {
      e.push(`${at}.rowIndexes: odotettu ei-tyhjä taulukko`);
      return;
    }
    for (const idx of g.rowIndexes) {
      const row = Number.isInteger(idx) ? rows[idx as number] : undefined;
      if (!isObj(row)) e.push(`${at}.rowIndexes: indeksi ${String(idx)} ei viittaa riviin`);
      else if (row.type !== 'item') e.push(`${at}.rowIndexes: rivi ${String(idx)} ei ole item-rivi`);
      else if (used.has(idx as number)) e.push(`${at}.rowIndexes: rivi ${String(idx)} on useammassa ryhmässä`);
      else used.add(idx as number);
    }
  });
  return e;
}

function contentErrors(o: Obj): string[] {
  const e: string[] = [];
  if (o.chain !== null && typeof o.chain !== 'string') e.push('chain: odotettu merkkijono tai null');
  if (!isInt(o.purchaseDiscountCents) || o.purchaseDiscountCents > 0)
    e.push('purchaseDiscountCents: odotettu kokonaisluku <= 0');
  if (o.printedTotalCents !== null && !isInt(o.printedTotalCents))
    e.push('printedTotalCents: odotettu kokonaisluku tai null');
  if (!Array.isArray(o.rows)) e.push('rows: odotettu taulukko');
  else o.rows.forEach((r, i) => e.push(...rowErrors(r, `rows[${i}]`)));
  e.push(...groupErrors(o.groupDiscounts, Array.isArray(o.rows) ? o.rows : []));
  return e;
}

function fail(file: string, errors: string[]): never {
  throw new BenchError(`Virheellinen tiedosto ${file}:\n  - ${errors.join('\n  - ')}`);
}

export function parseJson(text: string, file: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new BenchError(`Virheellinen tiedosto ${file}: ei kelvollista JSONia (${(err as Error).message})`);
  }
}

/** Validates an answer. `file` is the file name used in messages; it must end with `<id>.json`. */
export function validateAnswer(value: unknown, file: string): Answer {
  if (!isObj(value)) return fail(file, ['juuri: odotettu olio']);
  const e: string[] = [];
  if (value.schemaVersion !== ANSWER_SCHEMA_VERSION) e.push(`schemaVersion: odotettu ${ANSWER_SCHEMA_VERSION}`);
  if (typeof value.id !== 'string' || value.id === '') e.push('id: odotettu ei-tyhjä merkkijono');
  else if (file !== '' && !file.endsWith(`${value.id}.json`)) e.push(`id: "${value.id}" ei vastaa tiedostonimeä`);
  if (typeof value.file !== 'string') e.push('file: odotettu merkkijono');
  if (!SETS.includes(value.set as string)) e.push('set: odotettu dev tai test');
  if (!Array.isArray(value.tags) || value.tags.some((t) => !TAGS.includes(t as string)))
    e.push('tags: odotettu taulukko tunnetuista merkinnöistä');
  if (typeof value.verified !== 'boolean') e.push('verified: odotettu tosi/epätosi');
  if (!Array.isArray(value.notes) || value.notes.some((t) => typeof t !== 'string'))
    e.push('notes: odotettu merkkijonotaulukko');
  e.push(...contentErrors(value));
  if (e.length > 0) return fail(file, e);
  const answer = value as unknown as Answer;
  // Same rules as the calculation: A > 0, |G| <= A, |D| <= B, bottle returns <= 0.
  try {
    splitReceipt({
      rows: answer.rows.map((r) => ({ kind: r.type, amountCents: r.totalCents, share: 'full' as const })),
      groupDiscounts: answer.groupDiscounts,
      purchaseDiscountCents: answer.purchaseDiscountCents,
    });
  } catch (err) {
    if (err instanceof RangeError) return fail(file, [`laskenta hylkää vastauksen: ${err.message}`]);
    throw err;
  }
  return answer;
}

/** Validates a prediction; `flags` is optional on rows and defaults to none. */
export function validatePrediction(value: unknown, file: string): Prediction {
  if (!isObj(value)) return fail(file, ['juuri: odotettu olio']);
  const e = contentErrors(value);
  if (Array.isArray(value.rows)) {
    value.rows.forEach((r, i) => {
      if (isObj(r) && r.flags !== undefined && (!Array.isArray(r.flags) || r.flags.some((f) => typeof f !== 'string')))
        e.push(`rows[${i}].flags: odotettu merkkijonotaulukko`);
    });
  }
  if (e.length > 0) return fail(file, e);
  return value as unknown as Prediction;
}
