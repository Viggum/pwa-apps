/**
 * Diagnostics for testing on the iPhone without a Mac (IMPLEMENTATION_PLAN B3):
 * a small persistent log and crash detection. Each app passes its own store from
 * appStorage(), so the keys start with the app id (TS-04), e.g. "receipt-lab:log".
 * Never store receipt content here (product names, prices, images): only receipt
 * ids, timings, memory, counts and error codes.
 */

/** Key names inside the app's store (appStorage adds the "<appId>:" prefix). */
export const LOG_KEY = 'log';
export const RUN_MARKER_KEY = 'active-run';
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

declare const appStoreBrand: unique symbol;
/** A store whose keys carry the app's prefix; only appStorage() makes one, so a raw localStorage cannot be passed by mistake (TS-04). */
export type AppStore = KeyValueStore & { readonly [appStoreBrand]: true };

/** A view of a store in which every key gets the app's prefix "<appId>:" (TS-04). */
export function appStorage(store: KeyValueStore, appId: string): AppStore {
  const key = (name: string): string => `${appId}:${name}`;
  return {
    getItem: (name: string) => store.getItem(key(name)),
    setItem: (name: string, value: string) => store.setItem(key(name), value),
    removeItem: (name: string) => store.removeItem(key(name)),
  } as AppStore;
}

function isEntry(x: unknown): x is LogEntry {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  return typeof e.at === 'string' && typeof e.message === 'string' && (e.level === 'info' || e.level === 'warn' || e.level === 'error');
}

export function readLog(store: AppStore): LogEntry[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(LOG_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

/** Appends an entry, keeping the newest MAX_LOG_ENTRIES. Storage errors are ignored (logging must never break a run). */
export function appendLog(store: AppStore, level: LogLevel, message: string, now: Date = new Date()): LogEntry {
  const entry: LogEntry = { at: now.toISOString(), level, message: message.slice(0, 500) };
  try {
    const entries = [...readLog(store), entry].slice(-MAX_LOG_ENTRIES);
    store.setItem(LOG_KEY, JSON.stringify(entries));
  } catch {
    // Quota exceeded or storage unavailable: keep running.
  }
  return entry;
}

export function clearLog(store: AppStore): void {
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
export function markRunStarted(store: AppStore, receiptId: string, now: Date = new Date()): void {
  try {
    store.setItem(RUN_MARKER_KEY, JSON.stringify({ receiptId, startedAt: now.toISOString() } satisfies RunMarker));
  } catch {
    // Without storage, crash detection is not available.
  }
}

/** Notes on the active run's marker that the page went to the background. */
export function markRunHidden(store: AppStore): void {
  try {
    const raw = store.getItem(RUN_MARKER_KEY);
    if (raw === null) return;
    store.setItem(RUN_MARKER_KEY, JSON.stringify({ ...(JSON.parse(raw) as RunMarker), hidden: true }));
  } catch {
    // Ignore.
  }
}

export function markRunEnded(store: AppStore): void {
  try {
    store.removeItem(RUN_MARKER_KEY);
  } catch {
    // Ignore.
  }
}

/** Returns the interrupted run (and clears the marker), or null if the last run ended normally. */
export function takeInterruptedRun(store: AppStore): RunMarker | null {
  const raw = store.getItem(RUN_MARKER_KEY);
  if (raw === null) return null;
  markRunEnded(store);
  try {
    const parsed = JSON.parse(raw) as Partial<RunMarker>;
    return { receiptId: String(parsed.receiptId ?? '?'), startedAt: String(parsed.startedAt ?? '?'), hidden: parsed.hidden === true };
  } catch {
    return { receiptId: '?', startedAt: '?' };
  }
}
