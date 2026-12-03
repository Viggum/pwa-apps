import { describe, expect, it } from 'vitest';
import {
  appendLog, clearLog, LOG_KEY, markRunEnded, markRunHidden, markRunStarted, VLM_RUN_MARKER_KEY, MAX_LOG_ENTRIES, readLog, RUN_MARKER_KEY,
  takeInterruptedRun, type KeyValueStore,
} from './log.ts';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe('log', () => {
  it("uses this app's key prefix", () => {
    expect(LOG_KEY.startsWith('receipt-lab:')).toBe(true);
    expect(RUN_MARKER_KEY.startsWith('receipt-lab:')).toBe(true);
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
    const full: KeyValueStore = { ...store, setItem: () => { throw new Error('QuotaExceededError'); } };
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
    expect(store.data.has(RUN_MARKER_KEY)).toBe(false);
    markRunStarted(store, 'r05', new Date('2026-12-03T10:00:00Z'));
    markRunHidden(store);
    expect(takeInterruptedRun(store)).toMatchObject({ receiptId: 'r05', hidden: true });
  });

  it("keeps the experiment page's runs apart from the main page's runs", () => {
    const store = memoryStore();
    markRunStarted(store, 'vlm-1', new Date('2026-12-03T10:00:00Z'), VLM_RUN_MARKER_KEY);
    expect(takeInterruptedRun(store)).toBeNull();
    markRunHidden(store, VLM_RUN_MARKER_KEY);
    expect(takeInterruptedRun(store, VLM_RUN_MARKER_KEY)).toMatchObject({ receiptId: 'vlm-1', hidden: true });
  });

  it('reports nothing after a normal end', () => {
    const store = memoryStore();
    markRunStarted(store, 'r05');
    markRunEnded(store);
    expect(takeInterruptedRun(store)).toBeNull();
  });
});
