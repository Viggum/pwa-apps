/**
 * Export of the session's recognition runs as JSON, for comparing iPhone results
 * with the computer (V6). The runs are kept on the device at most 24 hours
 * (run-store.ts). The export holds recognised receipt text, so it is written only
 * when the user chooses to share or save it. Images are never included (TS-03).
 */
import type { ReceiptDraft } from '../../../shared/receipt-core/types.ts';

export const EXPORT_FORMAT = 'receipt-lab-results';
export const EXPORT_VERSION = 1;

export type RunOutcome = 'ok' | 'error' | 'cancelled';

export interface LabRun {
  /** Receipt id typed by the user (e.g. "r05"), or "" when not given. */
  receiptId: string;
  /**
   * 1 for the first successful run of this receipt id, 2 for the second… A failed or
   * cancelled run carries the number its retry will get, so `<run>-1`…`-3` of the
   * import stay complete.
   */
  attempt: number;
  startedAt: string;
  outcome: RunOutcome;
  error?: string;
  /** Milliseconds per stage, as reported by the recognition worker. */
  timings: Record<string, number>;
  /** True when the models were downloaded during this run (cold start). */
  modelsDownloaded: boolean;
  wasmMemoryMb?: number;
  warnings: string[];
  draft?: ReceiptDraft;
}

export interface LabExport {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  appVersion: string;
  exportedAt: string;
  device: { userAgent: string; standalone: boolean; hardwareConcurrency?: number };
  runs: LabRun[];
}

/** Attempt number for a new run of `receiptId`: one more than its successful runs so far. */
export function nextAttempt(runs: readonly LabRun[], receiptId: string): number {
  return runs.filter((r) => r.receiptId === receiptId && r.outcome === 'ok').length + 1;
}

export function buildExport(runs: readonly LabRun[], appVersion: string, device: LabExport['device'], now: Date = new Date()): LabExport {
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, appVersion, exportedAt: now.toISOString(), device, runs: [...runs] };
}

export function exportFileName(now: Date = new Date()): string {
  return `receipt-lab-${now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}.json`;
}

/**
 * Shares the file with the iOS share sheet when possible (works in a home-screen app),
 * otherwise downloads it. Returns how it was handed over.
 */
export async function shareOrDownload(json: string, fileName: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([json], fileName, { type: 'application/json' });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return 'downloaded';
}
