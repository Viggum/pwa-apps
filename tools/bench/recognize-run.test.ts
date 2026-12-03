import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ReceiptDraft } from '../../shared/receipt-core/types.ts';
import { extractPdfText } from '../../shared/receipt-core/engines/pdf-text.ts';
import { draftFromPdfText } from '../../shared/receipt-core/parser/recognize.ts';
import { errorDraft, recognizeEach, summaryLines, timingLine, timingReport, type RunItem } from './recognize-run.ts';

const draft = (rows: number, flagged: number, warnings: string[] = []): ReceiptDraft => ({
  ...errorDraft(),
  warnings,
  rows: Array.from({ length: rows }, (_, i) => ({
    type: 'item' as const,
    name: `TUOTE ${i}`,
    quantity: null,
    unit: null,
    unitPriceCents: null,
    discountCents: 0,
    depositCents: 0,
    totalCents: 100,
    confidence: 1,
    flags: i < flagged ? ['missing-price'] : [],
    sourceBoxes: [],
  })),
});

describe('recognizeEach', () => {
  it('continues after a failing receipt and records the error', async () => {
    const items: RunItem[] = [{ id: 'x1', set: 'dev' }, { id: 'x2', set: 'dev' }, { id: 'x3', set: 'dev' }];
    const out = await recognizeEach(items, async (item) => {
      if (item.id === 'x2') throw new Error('broken file');
      return draft(1, 0);
    }, () => 0);
    expect(out.map((o) => [o.id, o.error, o.draft.warnings])).toEqual([
      ['x1', null, []],
      ['x2', 'Error: broken file', ['recognition-error']],
      ['x3', null, []],
    ]);
  });

  it('catches a broken PDF from pdf.js without a stack trace', async () => {
    const garbage = Uint8Array.from('%PDF-1.4\nnot really a pdf\n', (c) => c.charCodeAt(0));
    const [outcome] = await recognizeEach([{ id: 'x1', set: 'dev' }], async () =>
      draftFromPdfText(await extractPdfText(pdfjs, garbage)),
    );
    expect(outcome!.error).not.toBeNull();
    expect(outcome!.error).not.toContain('\n');
    expect(outcome!.draft).toEqual(errorDraft());
  });
});

describe('summaryLines', () => {
  it('prints dev receipts one by one and the test set only as aggregates (decision 0004)', async () => {
    const drafts: Record<string, ReceiptDraft> = {
      d1: draft(3, 1, ['total-difference:-2']),
      t1: draft(4, 2, ['total-difference:-7']),
      t2: draft(5, 0),
    };
    const items: RunItem[] = [{ id: 'd1', set: 'dev' }, { id: 't1', set: 'test' }, { id: 't2', set: 'test' }, { id: 't3', set: 'test' }];
    const out = await recognizeEach(items, async (item) => {
      const d = drafts[item.id];
      if (!d) throw new Error('unreadable');
      return d;
    }, () => 0);
    const lines = summaryLines(out);
    expect(lines).toEqual([
      'd1: 3 riviä, 1 merkitty, 0 ms, varoitukset: total-difference:-2',
      'Testijoukko (vain koostetut luvut): 3 kuittia, 9 riviä, 2 merkitty, 1 virhettä',
      'Virheitä: 1',
    ]);
    const text = lines.join('\n');
    for (const leak of ['t1', 't2', 't3', '-7', 'unreadable']) expect(text).not.toContain(leak);
  });
});

describe('timingReport', () => {
  it('lists dev receipts and only aggregates the test set (decision 0004)', async () => {
    const items: RunItem[] = [{ id: 'd1', set: 'dev' }, { id: 't1', set: 'test' }, { id: 't2', set: 'test' }, { id: 't3', set: 'test' }];
    const out = await recognizeEach(items, async () => draft(1, 0), () => 0);
    const times = new Map([
      ['d1', { prepareMs: 5, recognizeMs: 100, parseMs: 1, boxes: 7 }],
      ['t1', { prepareMs: 5, recognizeMs: 300, parseMs: 1, boxes: 9 }],
      ['t2', { prepareMs: 5, recognizeMs: 500, parseMs: 1, boxes: 9 }],
      ['t3', { prepareMs: 5, recognizeMs: 400, parseMs: 1, boxes: 9 }],
    ]);
    const run = { method: 'M1', loadMs: 1234.4, peakRssBytes: 512e6, wasmMemoryBytes: 300.2e6, settings: { maxSide: 2400 } };
    const report = timingReport(run, out, times);
    expect(report).toEqual({
      method: 'M1',
      settings: { maxSide: 2400 },
      loadMs: 1234,
      peakRssMb: 512,
      wasmMemoryMb: 300,
      dev: [{ id: 'd1', prepareMs: 5, recognizeMs: 100, parseMs: 1, boxes: 7 }],
      test: { receipts: 3, medianRecognizeMs: 400, maxRecognizeMs: 500 },
    });
    expect(JSON.stringify(report)).not.toMatch(/t[123]/);
    expect(timingLine(report)).toBe('Mallin lataus 1234 ms; tunnistus (kehitysjoukko) mediaani 100 ms, suurin 100 ms; muistin huippu 512 Mt, WebAssembly-muisti 300 Mt');
    expect(timingLine({ ...report, wasmMemoryMb: null })).toMatch(/512 Mt$/);
  });
});
