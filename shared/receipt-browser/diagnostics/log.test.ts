import { describe, expect, it } from 'vitest';
import {
  appendLog, appStorage, clearLog, LOG_KEY, markRunEnded, markRunHidden, markRunStarted, MAX_LOG_ENTRIES, readLog, RUN_MARKER_KEY,
  takeInterruptedRun, type KeyValueStore,
} from './log.ts';

function rawStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

/** An app store over a raw store; data shows the prefixed keys. */
function memoryStore() {
  const raw = rawStore();
  return Object.assign(appStorage(raw, 'test'), { data: raw.data });
}

describe('log', () => {
  it("keeps each app's entries under the app's own key prefix (TS-04)", () => {
    const store = rawStore();
    appendLog(appStorage(store, 'receipt-lab'), 'info', 'lab', new Date(0));
    markRunStarted(appStorage(store, 'receipt-calculator'), 'x', new Date(0));
    expect([...store.data.keys()].sort()).toEqual(['receipt-calculator:active-run', 'receipt-lab:log']);
    expect(readLog(appStorage(store, 'receipt-calculator'))).toEqual([]);
    expect(takeInterruptedRun(appStorage(store, 'receipt-lab'))).toBeNull();
  });

  it('appends, keeps the newest entries and clears', () => {
    const store = memoryStore();
    for (let i = 0; i < MAX_LOG_ENTRIES + 5; i++) appendLog(store, 'info', `entry ${i}`, new Date(0));
    const entries = readLog(store);
    expect(entries).toHaveLength(MAX_LOG_ENTRIES);
    expect(entries[0]!.message).toBe('entry 5');
    clearLog(store);
    expect(readLog(store)).toEqual([]);
  });

  it('survives broken stored data and a full storage', () => {
    const store = memoryStore();
    store.setItem(LOG_KEY, '{not json');
    expect(readLog(store)).toEqual([]);
    store.setItem(LOG_KEY, JSON.stringify([{ at: 't', level: 'info', message: 'ok' }, { bogus: 1 }]));
    expect(readLog(store)).toHaveLength(1);
    const full = appStorage({ ...rawStore(), setItem: () => { throw new Error('QuotaExceededError'); } }, 'test');
    expect(() => appendLog(full, 'error', 'x')).not.toThrow();
  });

  it('limits the message length', () => {
    const store = memoryStore();
    appendLog(store, 'info', 'x'.repeat(2000));
    expect(readLog(store)[0]!.message).toHaveLength(500);
  });
});

describe('crash detection', () => {
  it('reports a run that never ended, once', () => {
    const store = memoryStore();
    markRunStarted(store, 'r05', new Date('2026-12-03T10:00:00Z'));
    expect(takeInterruptedRun(store)).toEqual({ receiptId: 'r05', startedAt: '2026-12-03T10:00:00.000Z', hidden: false });
    expect(takeInterruptedRun(store)).toBeNull();
  });

  it('tells whether the page went to the background during the run', () => {
    const store = memoryStore();
    markRunHidden(store); // no active run: nothing written
    expect(store.data.has(`test:${RUN_MARKER_KEY}`)).toBe(false);
    markRunStarted(store, 'r05', new Date('2026-12-03T10:00:00Z'));
    markRunHidden(store);
    expect(takeInterruptedRun(store)).toMatchObject({ receiptId: 'r05', hidden: true });
  });

  it('reports nothing after a normal end', () => {
    const store = memoryStore();
    markRunStarted(store, 'r05');
    markRunEnded(store);
    expect(takeInterruptedRun(store)).toBeNull();
  });
});
