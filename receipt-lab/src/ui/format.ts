/**
 * Pure helpers of the receipt-lab page: formatting, the result summary and the run
 * record. No DOM here, so they can be tested in Node. Money stays in integer cents.
 */
import { computedTotalCents } from '../../../shared/receipt-core/validate/validate-draft.ts';
import type { ReceiptDraft } from '../../../shared/receipt-core/types.ts';
import type { RecognitionResult } from '../../../shared/receipt-browser/recognition/protocol.ts';
import type { LabRun } from '../diagnostics/results-export.ts';

/** Receipt ids accepted by the import tool (tools/bench/import-lab.ts). */
export const RECEIPT_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

/** 123 → "1,23", -5 → "-0,05" (integer arithmetic only). */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kt`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mt`;
}

export function formatMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
}

export interface DraftSummary {
  rows: number;
  flaggedRows: number;
  computedCents: number;
  printedCents: number | null;
  /** printed − computed; null without a printed total. Shown, never corrected (A5). */
  differenceCents: number | null;
}

export function summarizeDraft(draft: ReceiptDraft): DraftSummary {
  const computedCents = computedTotalCents(draft);
  return {
    rows: draft.rows.length,
    flaggedRows: draft.rows.filter((row) => row.flags.length > 0).length,
    computedCents,
    printedCents: draft.printedTotalCents,
    differenceCents: draft.printedTotalCents === null ? null : draft.printedTotalCents - computedCents,
  };
}

/** Quantity column text: "0,456 kg", "2 kpl" or "". */
export function formatQuantity(quantity: number | null, unit: 'pcs' | 'kg' | null): string {
  if (quantity === null) return '';
  return `${String(quantity).replace('.', ',')} ${unit === 'kg' ? 'kg' : 'kpl'}`;
}

/** The run record kept in memory and exported (no image, TS-03). */
export function labRunFromResult(
  base: Pick<LabRun, 'receiptId' | 'attempt' | 'startedAt' | 'modelsDownloaded'>,
  result: RecognitionResult,
  extraTimings: Record<string, number> = {},
): LabRun {
  return {
    ...base,
    outcome: 'ok',
    timings: { ...result.timings, ...extraTimings },
    wasmMemoryMb: result.wasmMemoryBytes === null ? undefined : Math.round(result.wasmMemoryBytes / (1024 * 1024)),
    warnings: [...result.warnings],
    draft: result.draft,
  };
}

/** Log line of a finished run: counts and timings only, never receipt text. */
export function runLogMessage(run: LabRun): string {
  const head = `${run.receiptId} #${run.attempt}`;
  if (run.outcome === 'cancelled') return `${head}: peruttu`;
  if (run.outcome === 'error') return `${head}: virhe: ${run.error ?? '?'}`;
  const rows = run.draft?.rows.length ?? 0;
  const total = run.timings.totalMs;
  const memory = run.wasmMemoryMb === undefined ? '' : `, WASM ${run.wasmMemoryMb} Mt`;
  return `${head}: ${rows} riviä, ${total === undefined ? '?' : formatMs(total)}${memory}${run.modelsDownloaded ? ', mallit ladattiin' : ''}`;
}
