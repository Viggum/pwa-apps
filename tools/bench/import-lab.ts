/**
 * Turns a receipt-lab export (iPhone results, V6) into benchmark runs: one run per
 * attempt, so `npm run bench -- --run <name>-1` measures the first iPhone run of each
 * receipt exactly like a computer run. Pure functions; import-lab-cli.ts does the I/O.
 */
import { EXPORT_FORMAT, EXPORT_VERSION, type LabExport, type LabRun } from '../../receipt-lab/src/diagnostics/results-export.ts';
import { BenchError, validatePrediction } from './validate.ts';
import type { Prediction } from './metrics.ts';

const RECEIPT_ID = /^[A-Za-z0-9_-]{1,40}$/;

export function parseLabExport(value: unknown, file: string): LabExport {
  if (typeof value !== 'object' || value === null) throw new BenchError(`${file}: ei ole JSON-olio.`);
  const v = value as Partial<LabExport>;
  if (v.format !== EXPORT_FORMAT || v.version !== EXPORT_VERSION)
    throw new BenchError(`${file}: tuntematon muoto (odotettu ${EXPORT_FORMAT} versio ${EXPORT_VERSION}).`);
  if (!Array.isArray(v.runs)) throw new BenchError(`${file}: runs puuttuu.`);
  return value as LabExport;
}

export interface ImportedRuns {
  /** attempt number → receipt id → prediction */
  predictions: Map<number, Map<string, Prediction>>;
  /** Runs without a usable result (no id, failed, cancelled). */
  skipped: { receiptId: string; attempt: number; reason: string }[];
}

export function importLabRuns(data: LabExport): ImportedRuns {
  const predictions = new Map<number, Map<string, Prediction>>();
  const skipped: ImportedRuns['skipped'] = [];
  for (const run of data.runs as LabRun[]) {
    const id = String(run.receiptId ?? '');
    if (!RECEIPT_ID.test(id)) {
      skipped.push({ receiptId: id, attempt: run.attempt, reason: 'tunniste puuttuu tai on virheellinen' });
      continue;
    }
    if (run.outcome !== 'ok' || run.draft === undefined) {
      skipped.push({ receiptId: id, attempt: run.attempt, reason: run.outcome === 'ok' ? 'tulos puuttuu' : run.outcome });
      continue;
    }
    const attempt = Number.isSafeInteger(run.attempt) && run.attempt > 0 ? run.attempt : 1;
    const prediction = validatePrediction(run.draft, `${id} (ajo ${attempt})`);
    if (!predictions.has(attempt)) predictions.set(attempt, new Map());
    predictions.get(attempt)!.set(id, prediction);
  }
  return { predictions, skipped };
}

export interface TimingSummary {
  runs: number;
  failed: number;
  medianMs: Record<string, number>;
  maxMs: Record<string, number>;
  maxWasmMemoryMb: number | null;
}

/** Medians and maxima of the stage timings of successful runs (no receipt content). */
export function summariseTimings(data: LabExport): TimingSummary {
  const ok = (data.runs as LabRun[]).filter((r) => r.outcome === 'ok');
  const stages = new Set(ok.flatMap((r) => Object.keys(r.timings ?? {})));
  const medianMs: Record<string, number> = {};
  const maxMs: Record<string, number> = {};
  for (const stage of [...stages].sort()) {
    const values = ok.map((r) => r.timings[stage]).filter((x): x is number => typeof x === 'number').sort((a, b) => a - b);
    if (values.length === 0) continue;
    const mid = Math.floor(values.length / 2);
    medianMs[stage] = Math.round(values.length % 2 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2);
    maxMs[stage] = Math.round(values.at(-1)!);
  }
  const memory = ok.map((r) => r.wasmMemoryMb).filter((x): x is number => typeof x === 'number');
  return {
    runs: data.runs.length,
    failed: data.runs.filter((r) => r.outcome === 'error').length,
    medianMs,
    maxMs,
    maxWasmMemoryMb: memory.length ? Math.max(...memory) : null,
  };
}
