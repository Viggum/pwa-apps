import { describe, expect, it } from 'vitest';
import type { LabRun } from './results-export.ts';
import { RUNS_KEY, clearRuns, freshRuns, loadRuns, saveRuns } from './run-store.ts';

function memoryStore(failWrites = false) {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failWrites) throw new DOMException('full', 'QuotaExceededError');
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
}

const t0 = new Date('2026-12-03T10:00:00Z');
const hours = (h: number) => new Date(t0.getTime() + h * 3600_000);
const run = (startedAt: Date, receiptId = 'r05'): LabRun => ({
  receiptId,
  attempt: 1,
  startedAt: startedAt.toISOString(),
  outcome: 'cancelled',
  timings: {},
  modelsDownloaded: false,
  warnings: [],
});

describe('run store', () => {
  it('keeps runs across a reload for 24 hours from their start', () => {
    const store = memoryStore();
    expect(saveRuns(store, [run(t0)], t0)).toBe(true);
    expect(loadRuns(store, hours(23.9))).toEqual([run(t0)]);
  });

  it('drops each run 24 hours after it started, even if newer runs were saved later', () => {
    const store = memoryStore();
    const old = run(t0, 'r04');
    const recent = run(hours(20), 'r05');
    saveRuns(store, [old, recent], hours(20));
    expect(loadRuns(store, hours(24.1))).toEqual([recent]);
    expect(JSON.parse(store.data.get(RUNS_KEY)!)).toEqual([recent]); // removed from storage too
    expect(loadRuns(store, hours(44.1))).toEqual([]);
    expect(store.data.has(RUNS_KEY)).toBe(false);
  });

  it('never saves or exports expired runs', () => {
    const store = memoryStore();
    saveRuns(store, [run(t0)], hours(25));
    expect(store.data.has(RUNS_KEY)).toBe(false);
    expect(freshRuns([run(t0), run(hours(2))], hours(25))).toEqual([run(hours(2))]);
  });

  it('removes unreadable values and future-dated runs', () => {
    const store = memoryStore();
    store.setItem(RUNS_KEY, '{');
    expect(loadRuns(store, t0)).toEqual([]);
    expect(store.data.has(RUNS_KEY)).toBe(false);
    store.setItem(RUNS_KEY, JSON.stringify({ runs: [] }));
    expect(loadRuns(store, t0)).toEqual([]);
    expect(store.data.has(RUNS_KEY)).toBe(false);
    expect(freshRuns([run(hours(5)), { ...run(t0), startedAt: 'x' }], t0)).toEqual([]);
  });

  it('reports a refused write and removes the key when empty', () => {
    expect(saveRuns(memoryStore(true), [run(t0)], t0)).toBe(false);
    const store = memoryStore();
    saveRuns(store, [run(t0)], t0);
    saveRuns(store, [], t0);
    expect(store.data.has(RUNS_KEY)).toBe(false);
    saveRuns(store, [run(t0)], t0);
    clearRuns(store);
    expect(loadRuns(store, t0)).toEqual([]);
  });
});
