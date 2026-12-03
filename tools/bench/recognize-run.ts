/**
 * Run logic of recognize-cli.ts, separate from file access so it can be tested.
 * A failing receipt (broken or password-protected PDF, input limit) does not stop the
 * run: it gets an empty draft with the warning recognition-error.
 *
 * Test set protection (decision 0004): console lines for test-set receipts are never
 * printed one by one; only aggregate counts are.
 */
import type { ReceiptDraft } from '../../shared/receipt-core/types.ts';
import type { ReceiptSet } from './answer.ts';

export interface RunItem {
  id: string;
  set: ReceiptSet;
}

export interface RunOutcome extends RunItem {
  draft: ReceiptDraft;
  /** Short error description; null on success. */
  error: string | null;
  ms: number;
}

export function errorDraft(): ReceiptDraft {
  return { chain: null, rows: [], groupDiscounts: [], purchaseDiscountCents: 0, printedTotalCents: null, warnings: ['recognition-error'] };
}

/** First line of the error message, shortened; pdf.js messages carry no receipt content. */
export function describeError(err: unknown): string {
  const text = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const line = text.split('\n')[0] ?? '';
  return line.length > 120 ? `${line.slice(0, 117)}...` : line;
}

/** Recognises each item in turn; errors are caught per item. */
export async function recognizeEach<T extends RunItem>(
  items: readonly T[],
  recognize: (item: T) => Promise<ReceiptDraft>,
  now: () => number = () => performance.now(),
): Promise<RunOutcome[]> {
  const out: RunOutcome[] = [];
  for (const item of items) {
    const started = now();
    let draft: ReceiptDraft;
    let error: string | null = null;
    try {
      draft = await recognize(item);
    } catch (err) {
      draft = errorDraft();
      error = describeError(err);
    }
    out.push({ id: item.id, set: item.set, draft, error, ms: Math.round(now() - started) });
  }
  return out;
}

const flaggedRows = (d: ReceiptDraft): number => d.rows.filter((r) => r.flags.length > 0).length;

/** Console lines: one per dev receipt; test receipts only as aggregate counts. */
export function summaryLines(outcomes: readonly RunOutcome[]): string[] {
  const lines: string[] = [];
  for (const o of outcomes) {
    if (o.set !== 'dev') continue;
    if (o.error !== null) lines.push(`${o.id}: virhe (${o.error})`);
    else {
      const w = o.draft.warnings.length > 0 ? `, varoitukset: ${o.draft.warnings.join(', ')}` : '';
      lines.push(`${o.id}: ${o.draft.rows.length} riviä, ${flaggedRows(o.draft)} merkitty, ${o.ms} ms${w}`);
    }
  }
  const test = outcomes.filter((o) => o.set === 'test');
  if (test.length > 0) {
    const rows = test.reduce((s, o) => s + o.draft.rows.length, 0);
    const flagged = test.reduce((s, o) => s + flaggedRows(o.draft), 0);
    const errors = test.filter((o) => o.error !== null).length;
    lines.push(`Testijoukko (vain koostetut luvut): ${test.length} kuittia, ${rows} riviä, ${flagged} merkitty, ${errors} virhettä`);
  }
  const errors = outcomes.filter((o) => o.error !== null);
  if (errors.length > 0) {
    const devIds = errors.filter((o) => o.set === 'dev').map((o) => o.id);
    lines.push(`Virheitä: ${errors.length}${devIds.length > 0 ? ` (kehitysjoukosta: ${devIds.join(', ')})` : ''}`);
  }
  return lines;
}
