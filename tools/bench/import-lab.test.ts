import { describe, expect, it } from 'vitest';
import { buildExport, exportFileName, nextAttempt, type LabRun } from '../../receipt-lab/src/diagnostics/results-export.ts';
import type { ReceiptDraft } from '../../shared/receipt-core/types.ts';
import { importLabRuns, parseLabExport, summariseTimings } from './import-lab.ts';
import { BenchError } from './validate.ts';

const draft: ReceiptDraft = {
  chain: null,
  rows: [{ type: 'item', name: 'TUOTE A', quantity: null, unit: null, unitPriceCents: null, discountCents: 0, depositCents: 0, totalCents: 123, confidence: 0.9, flags: [], sourceBoxes: [0] }],
  groupDiscounts: [],
  purchaseDiscountCents: 0,
  printedTotalCents: 123,
  warnings: [],
};

function run(receiptId: string, attempt: number, extra: Partial<LabRun> = {}): LabRun {
  return { receiptId, attempt, startedAt: 't', outcome: 'ok', timings: { totalMs: 1000 * attempt }, modelsDownloaded: false, warnings: [], draft, ...extra };
}

const device = { userAgent: 'test', standalone: true };

describe('lab export', () => {
  it('numbers attempts per receipt id', () => {
    const runs = [run('r05', 1), run('r12', 1)];
    expect(nextAttempt(runs, 'r05')).toBe(2);
    expect(nextAttempt(runs, 'r04')).toBe(1);
    const withFailures = [...runs, run('r05', 2, { outcome: 'error', draft: undefined }), run('r05', 2, { outcome: 'cancelled', draft: undefined })];
    expect(nextAttempt(withFailures, 'r05')).toBe(2);
  });

  it('builds a versioned export with a safe file name', () => {
    const data = buildExport([run('r05', 1)], '0.2.0', device, new Date('2026-12-03T10:11:12.345Z'));
    expect(data.format).toBe('receipt-lab-results');
    expect(exportFileName(new Date('2026-12-03T10:11:12.345Z'))).toBe('receipt-lab-20261203T101112Z.json');
  });
});

describe('import into benchmark runs', () => {
  it('groups runs by attempt and skips unusable ones', () => {
    const data = buildExport(
      [run('r05', 1), run('r05', 2), run('r12', 1), run('', 1), run('r08', 1, { outcome: 'error', draft: undefined, error: 'x' }), run('../x', 1)],
      '0.2.0',
      device,
    );
    const { predictions, skipped } = importLabRuns(parseLabExport(JSON.parse(JSON.stringify(data)), 'f'));
    expect([...predictions.keys()].sort()).toEqual([1, 2]);
    expect([...predictions.get(1)!.keys()].sort()).toEqual(['r05', 'r12']);
    expect([...predictions.get(2)!.keys()]).toEqual(['r05']);
    expect(skipped.map((s) => s.reason)).toEqual(['tunniste puuttuu tai on virheellinen', 'error', 'tunniste puuttuu tai on virheellinen']);
  });

  it('rejects other files', () => {
    expect(() => parseLabExport({ format: 'x' }, 'f')).toThrow(BenchError);
    expect(() => parseLabExport(null, 'f')).toThrow(BenchError);
  });

  it('summarises timings without receipt content', () => {
    const data = buildExport([run('r05', 1, { wasmMemoryMb: 130 }), run('r05', 2, { wasmMemoryMb: 140 }), run('r12', 3)], '0.2.0', device);
    const summary = summariseTimings(data);
    expect(summary.medianMs.totalMs).toBe(2000);
    expect(summary.maxMs.totalMs).toBe(3000);
    expect(summary.maxWasmMemoryMb).toBe(140);
    expect(JSON.stringify(summary)).not.toContain('TUOTE');
  });
});
