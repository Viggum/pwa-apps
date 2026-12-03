/**
 * Diagnostics for testing on the iPhone without a Mac (IMPLEMENTATION_PLAN B3):
 * a small persistent log and crash detection. Stored in localStorage under this
 * app's prefix (TS-04). Never store receipt content here (product names, prices,
 * images): only receipt ids, timings, memory, counts and error codes.
 */

export const LOG_KEY = 'receipt-lab:log';
export const RUN_MARKER_KEY = 'receipt-lab:active-run';
/** Run marker of the V7 experiment page, so the two pages never report each other's runs. */
export const VLM_RUN_MARKER_KEY = 'receipt-lab:vlm-active-run';
export const MAX_LOG_ENTRIES = 300;

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  /** ISO time. */
  at: string;
  level: LogLevel;
  message: string;
}

/** The subset of Storage used, so tests can pass a fake. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function isEntry(x: unknown): x is LogEntry {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  return typeof e.at === 'string' && typeof e.message === 'string' && (e.level === 'info' || e.level === 'warn' || e.level === 'error');
}

export function readLog(store: KeyValueStore): LogEntry[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(LOG_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

/** Appends an entry, keeping the newest MAX_LOG_ENTRIES. Storage errors are ignored (logging must never break a run). */
export function appendLog(store: KeyValueStore, level: LogLevel, message: string, now: Date = new Date()): LogEntry {
  const entry: LogEntry = { at: now.toISOString(), level, message: message.slice(0, 500) };
  try {
    const entries = [...readLog(store), entry].slice(-MAX_LOG_ENTRIES);
    store.setItem(LOG_KEY, JSON.stringify(entries));
  } catch {
    // Quota exceeded or storage unavailable: keep running.
  }
  return entry;
}

export function clearLog(store: KeyValueStore): void {
  store.removeItem(LOG_KEY);
}

export interface RunMarker {
  receiptId: string;
  startedAt: string;
  /** True when the page went to the background during the run (iOS may then close it without a crash). */
  hidden?: boolean;
}

/**
 * Written just before a recognition run and removed when it ends (also on error and
 * cancel). If the page starts while a marker exists, the previous run never ended:
 * the page crashed or iOS reloaded it (e.g. out of memory).
 */
export function markRunStarted(store: KeyValueStore, receiptId: string, now: Date = new Date(), key: string = RUN_MARKER_KEY): void {
  try {
    store.setItem(key, JSON.stringify({ receiptId, startedAt: now.toISOString() } satisfies RunMarker));
  } catch {
    // Without storage, crash detection is not available.
  }
}

/** Notes on the active run's marker that the page went to the background. */
export function markRunHidden(store: KeyValueStore, key: string = RUN_MARKER_KEY): void {
  try {
    const raw = store.getItem(key);
    if (raw === null) return;
    store.setItem(key, JSON.stringify({ ...(JSON.parse(raw) as RunMarker), hidden: true }));
  } catch {
    // Ignore.
  }
}

export function markRunEnded(store: KeyValueStore, key: string = RUN_MARKER_KEY): void {
  try {
    store.removeItem(key);
  } catch {
    // Ignore.
  }
}

/** Returns the interrupted run (and clears the marker), or null if the last run ended normally. */
export function takeInterruptedRun(store: KeyValueStore, key: string = RUN_MARKER_KEY): RunMarker | null {
  const raw = store.getItem(key);
  if (raw === null) return null;
  markRunEnded(store, key);
  try {
    const parsed = JSON.parse(raw) as Partial<RunMarker>;
    return { receiptId: String(parsed.receiptId ?? '?'), startedAt: String(parsed.startedAt ?? '?'), hidden: parsed.hidden === true };
  } catch {
    return { receiptId: '?', startedAt: '?' };
  }
}
