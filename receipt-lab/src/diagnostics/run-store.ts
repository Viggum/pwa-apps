/**
 * Keeps the session's recognition runs across a page reload, so a crash or an iOS
 * reload (e.g. out of memory) does not lose the earlier results of a test series.
 * Data only, never images (TS-03). Each run is kept at most 24 hours from its start,
 * like an unfinished calculation (VR-15, VR-18); older runs are dropped on load, on
 * save and before export.
 */
import type { LabRun } from './results-export.ts';
import type { KeyValueStore } from '../../../shared/receipt-browser/diagnostics/log.ts';

export const RUNS_KEY = 'receipt-lab:runs';
export const RUNS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Runs started within the last 24 hours (a run with an unreadable or future start time is dropped). */
export function freshRuns(runs: readonly LabRun[], now: Date = new Date()): LabRun[] {
  return runs.filter((run) => {
    const started = Date.parse(String(run?.startedAt));
    return Number.isFinite(started) && started <= now.getTime() && now.getTime() - started <= RUNS_MAX_AGE_MS;
  });
}

/** Saves the runs still within 24 hours; returns false if storage refused (e.g. full), the runs then stay in memory only. */
export function saveRuns(store: KeyValueStore, runs: readonly LabRun[], now: Date = new Date()): boolean {
  const kept = freshRuns(runs, now);
  try {
    if (kept.length === 0) store.removeItem(RUNS_KEY);
    else store.setItem(RUNS_KEY, JSON.stringify(kept));
    return true;
  } catch {
    return false;
  }
}

/** Reads saved runs; runs older than 24 h are dropped and an unreadable value is removed. */
export function loadRuns(store: KeyValueStore, now: Date = new Date()): LabRun[] {
  const raw = store.getItem(RUNS_KEY);
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const runs = Array.isArray(parsed) ? freshRuns(parsed as LabRun[], now) : [];
  if (!Array.isArray(parsed) || runs.length !== parsed.length) saveRuns(store, runs, now);
  return runs;
}

export function clearRuns(store: KeyValueStore): void {
  try {
    store.removeItem(RUNS_KEY);
  } catch {
    // Ignore.
  }
}
