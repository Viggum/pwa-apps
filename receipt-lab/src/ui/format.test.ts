import { describe, expect, it } from 'vitest';
import swSource from '../../../public/receipt-lab/sw.js?raw';
import { APP_VERSION } from '../app-version.ts';
import type { ReceiptDraft } from '../../../shared/receipt-core/types.ts';
import type { RecognitionResult } from '../../../shared/receipt-browser/recognition/protocol.ts';
import {
  RECEIPT_ID_PATTERN,
  formatBytes,
  formatCents,
  formatMs,
  formatQuantity,
  labRunFromResult,
  runLogMessage,
  summarizeDraft,
} from './format.ts';

const draft: ReceiptDraft = {
  chain: null,
  rows: [
    { type: 'item', name: 'TUOTE A', quantity: null, unit: null, unitPriceCents: null, discountCents: 0, depositCents: 0, totalCents: 250, confidence: 0.9, flags: [], sourceBoxes: [0] },
    { type: 'item', name: 'TUOTE B', quantity: 0.5, unit: 'kg', unitPriceCents: 300, discountCents: 0, depositCents: 0, totalCents: 150, confidence: 0.5, flags: ['low-confidence'], sourceBoxes: [1] },
  ],
  groupDiscounts: [],
  purchaseDiscountCents: -10,
  printedTotalCents: 400,
  warnings: [],
};

const result: RecognitionResult = {
  draft,
  boxes: [],
  timings: { decodeMs: 1, prepareMs: 2, loadMs: 3, detectMs: 4, recognizeMs: 5, parseMs: 6, totalMs: 2345 },
  imageSize: { width: 1080, height: 2400 },
  wasmMemoryBytes: 132 * 1024 * 1024,
  warnings: ['w'],
};

describe('receipt-lab formatting', () => {
  it('keeps the app version in step with the service worker', () => {
    expect(swSource).toContain(`const VERSION = '${APP_VERSION}';`);
  });

  it('formats cents with integers only', () => {
    expect(formatCents(123)).toBe('1,23');
    expect(formatCents(5)).toBe('0,05');
    expect(formatCents(-5)).toBe('-0,05');
    expect(formatCents(-1200)).toBe('-12,00');
    expect(formatCents(0)).toBe('0,00');
  });

  it('formats sizes, times and quantities', () => {
    expect(formatBytes(6_817)).toBe('7 kt');
    expect(formatBytes(12_875_358)).toBe('12,3 Mt');
    expect(formatMs(840)).toBe('840 ms');
    expect(formatMs(2345)).toBe('2,3 s');
    expect(formatQuantity(0.456, 'kg')).toBe('0,456 kg');
    expect(formatQuantity(2, 'pcs')).toBe('2 kpl');
    expect(formatQuantity(null, null)).toBe('');
  });

  it('accepts only receipt ids the import tool accepts', () => {
    expect(RECEIPT_ID_PATTERN.test('r05')).toBe(true);
    expect(RECEIPT_ID_PATTERN.test('')).toBe(false);
    expect(RECEIPT_ID_PATTERN.test('../x')).toBe(false);
  });

  it('shows the difference to the printed total without correcting it', () => {
    expect(summarizeDraft(draft)).toEqual({ rows: 2, flaggedRows: 1, computedCents: 390, printedCents: 400, differenceCents: 10 });
    expect(summarizeDraft({ ...draft, printedTotalCents: null }).differenceCents).toBeNull();
    expect(draft.rows.map((r) => r.totalCents)).toEqual([250, 150]);
  });

  it('records a run and logs it without receipt text', () => {
    const run = labRunFromResult({ receiptId: 'r05', attempt: 2, startedAt: 't', modelsDownloaded: true }, result, { modelReadMs: 7 });
    expect(run).toMatchObject({ outcome: 'ok', wasmMemoryMb: 132, warnings: ['w'] });
    expect(run.timings).toMatchObject({ totalMs: 2345, modelReadMs: 7 });
    const message = runLogMessage(run);
    expect(message).toBe('r05 #2: 2 riviä, 2,3 s, WASM 132 Mt, mallit ladattiin');
    expect(message).not.toContain('TUOTE');
    expect(runLogMessage({ ...run, outcome: 'cancelled' })).toBe('r05 #2: peruttu');
  });
});
