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

/** Per-receipt stage times of image methods (M1, M2). */
export interface StageTimes {
  /** Decoding, orientation and downscaling. */
  prepareMs: number;
  recognizeMs: number;
  parseMs: number;
  boxes: number;
}

/** Run-level measurements of an image method. */
export interface RunMeasurements {
  method: string;
  loadMs: number;
  peakRssBytes: number;
  /** Size of the inference engine's WebAssembly memory at the end; null when not visible. */
  wasmMemoryBytes: number | null;
  /** Preprocessing and engine settings used (V5 comparisons). */
  settings: Record<string, string | number | boolean>;
}

export interface TimingReport {
  method: string;
  settings: Record<string, string | number | boolean>;
  /** Model / language data load and session creation (EV-06). */
  loadMs: number;
  /**
   * Highest resident set size of the Node process seen during the run, in MB. A lower
   * bound: sampled with setInterval and after each step, so short peaks can be missed.
   */
  peakRssMb: number;
  /**
   * WebAssembly memory of the inference engine at the end of the run, in MB. The memory
   * only grows, so this is its peak (the dominant part of the browser's memory use too).
   * null when the engine runs in another thread (M2).
   */
  wasmMemoryMb: number | null;
  /** Dev receipts one by one. */
  dev: ({ id: string } & StageTimes)[];
  /** Test receipts only as aggregates (decision 0004). */
  test: { receipts: number; medianRecognizeMs: number | null; maxRecognizeMs: number | null };
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

export function timingReport(
  run: RunMeasurements,
  outcomes: readonly RunOutcome[],
  times: ReadonlyMap<string, StageTimes>,
): TimingReport {
  const dev: TimingReport['dev'] = [];
  const testTimes: number[] = [];
  for (const o of outcomes) {
    const t = times.get(o.id);
    if (!t) continue;
    if (o.set === 'dev') dev.push({ id: o.id, ...t });
    else testTimes.push(t.recognizeMs);
  }
  return {
    method: run.method,
    settings: run.settings,
    loadMs: Math.round(run.loadMs),
    peakRssMb: Math.round(run.peakRssBytes / 1e6),
    wasmMemoryMb: run.wasmMemoryBytes === null ? null : Math.round(run.wasmMemoryBytes / 1e6),
    dev,
    test: {
      receipts: outcomes.filter((o) => o.set === 'test').length,
      medianRecognizeMs: median(testTimes),
      maxRecognizeMs: testTimes.length > 0 ? Math.max(...testTimes) : null,
    },
  };
}

/** One console line with the times of an image run (no receipt content). */
export function timingLine(report: TimingReport): string {
  const all = [...report.dev.map((d) => d.recognizeMs)];
  const med = median(all);
  const max = all.length > 0 ? Math.max(...all) : null;
  return `Mallin lataus ${report.loadMs} ms; tunnistus (kehitysjoukko) mediaani ${med ?? '–'} ms, suurin ${max ?? '–'} ms; muistin huippu ${report.peakRssMb} Mt${
    report.wasmMemoryMb === null ? '' : `, WebAssembly-muisti ${report.wasmMemoryMb} Mt`
  }`;
}
