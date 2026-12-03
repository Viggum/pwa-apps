import { describe, expect, it } from 'vitest';
import type { EngineCallOptions, OcrEngine } from '../../../shared/receipt-core/engines/engine.ts';
import { DEFAULT_PADDLE_OPTIONS } from '../../../shared/receipt-core/engines/paddle-ocr.ts';
import { createRaster, type RasterImage } from '../../../shared/receipt-core/preprocess/image.ts';
import { DEFAULT_PREPARE_OPTIONS } from '../../../shared/receipt-core/preprocess/prepare.ts';
import type { Quad, TextBox } from '../../../shared/receipt-core/types.ts';
import { recognizeRaster, resolveSettings, StageClock } from './pipeline.ts';
import type { Stage } from './protocol.ts';

/** Clock that advances by the given steps (ms) on each reading. */
function steppingClock(steps: number[]): () => number {
  let t = 0;
  let i = 0;
  return () => {
    const now = t;
    t += steps[i++] ?? 0;
    return now;
  };
}

const quad = (x: number, y: number, w: number): Quad => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + 20 },
  { x, y: y + 20 },
];
const box = (text: string, x: number, y: number, w: number): TextBox => ({ text, quad: quad(x, y, w), confidence: 0.99, source: 'M1' });

/** Invented receipt: one item and its total. */
const BOXES: TextBox[] = [
  box('KUVITELTU TUOTE', 10, 10, 200),
  box('7,13', 400, 10, 60),
  box('YHTEENSÄ', 10, 60, 120),
  box('7,13', 400, 60, 60),
];

function fakeEngine(options: { fail?: boolean; seen?: RasterImage[] } = {}): OcrEngine & { released: number } {
  const engine = {
    method: 'M1' as const,
    released: 0,
    async load(call?: EngineCallOptions) {
      call?.onProgress?.({ stage: 'load', fraction: 1 });
    },
    async recognize(image: RasterImage, call?: EngineCallOptions) {
      options.seen?.push(image);
      if (options.fail) throw new Error('engine failed');
      call?.onProgress?.({ stage: 'detect', fraction: 0.5 });
      call?.onProgress?.({ stage: 'detect', fraction: 1 });
      call?.onProgress?.({ stage: 'recognize', fraction: 1 });
      return { boxes: BOXES, warnings: ['too-many-text-regions'] };
    },
    async release() {
      engine.released++;
    },
  };
  return engine;
}

const noHooks = { onProgress: () => {}, wasmMemoryBytes: () => null };

describe('resolveSettings', () => {
  it('returns the decision 0007 defaults without overrides', () => {
    const s = resolveSettings();
    expect(s.prepare).toEqual(DEFAULT_PREPARE_OPTIONS);
    expect(s.paddle).toEqual(DEFAULT_PADDLE_OPTIONS);
    expect(s.prepare.maxSide).toBe(2400);
    expect(s.paddle.detMaxWidth).toBe(768);
    expect(s.paddle.boxConfidence).toBe('min');
    expect(s.paddle.numThreads).toBe(1);
  });

  it('merges overrides, including the nested DB options, without changing the defaults', () => {
    const s = resolveSettings({ prepare: { maxSide: 1800 }, paddle: { detStripHeight: 512, db: { thresh: 0.25 } } });
    expect(s.prepare.maxSide).toBe(1800);
    expect(s.prepare.stretchContrast).toBe(DEFAULT_PREPARE_OPTIONS.stretchContrast);
    expect(s.paddle.detStripHeight).toBe(512);
    expect(s.paddle.db).toEqual({ ...DEFAULT_PADDLE_OPTIONS.db, thresh: 0.25 });
    expect(DEFAULT_PADDLE_OPTIONS.db.thresh).toBe(0.3);
    expect(DEFAULT_PREPARE_OPTIONS.maxSide).toBe(2400);
  });
});

describe('StageClock', () => {
  it('times each stage from the previous end and sums repeated stages', () => {
    const clock = new StageClock(steppingClock([5, 7, 11, 13]));
    clock.end('decode'); // 5
    clock.end('prepare'); // 7
    clock.end('prepare'); // 11
    clock.end('parse'); // 13
    expect(clock.timings()).toEqual({ decodeMs: 5, prepareMs: 18, loadMs: 0, detectMs: 0, recognizeMs: 0, parseMs: 13, totalMs: 36 });
  });
});

describe('recognizeRaster', () => {
  it('prepares, recognises and parses, reporting stages and timings', async () => {
    const seen: RasterImage[] = [];
    const engine = fakeEngine({ seen });
    const progress: Stage[] = [];
    const clock = new StageClock(steppingClock([1, 2, 3, 4, 5, 6, 7, 8]));
    clock.end('decode');
    const result = await recognizeRaster(createRaster(40, 30), 1, engine, resolveSettings({ prepare: { minShortSide: 0 } }), clock, {
      onProgress: (stage) => progress.push(stage),
      wasmMemoryBytes: () => 2048,
    });

    expect(result.draft.rows.map((r) => r.totalCents)).toEqual([713]);
    expect(result.draft.printedTotalCents).toBe(713);
    expect(result.draft.warnings).toContain('too-many-text-regions');
    expect(result.warnings).toEqual(['too-many-text-regions']);
    expect(result.boxes).toEqual(BOXES);
    expect(result.imageSize).toEqual({ width: 40, height: 30 });
    expect(seen[0]?.width).toBe(40);
    expect(result.wasmMemoryBytes).toBe(2048);
    expect(new Set(progress)).toEqual(new Set(['prepare', 'load', 'detect', 'recognize', 'parse']));
    const t = result.timings;
    expect(t.decodeMs + t.prepareMs + t.loadMs + t.detectMs + t.recognizeMs + t.parseMs).toBe(t.totalMs);
    expect(t.detectMs).toBeGreaterThan(0);
    expect(t.recognizeMs).toBeGreaterThan(0);
    expect(engine.released).toBe(1);
  });

  it('applies the orientation still to apply before recognition', async () => {
    const seen: RasterImage[] = [];
    await recognizeRaster(createRaster(40, 30), 6, fakeEngine({ seen }), resolveSettings({ prepare: { minShortSide: 0 } }), new StageClock(() => 0), noHooks);
    expect(seen[0]).toMatchObject({ width: 30, height: 40 });
  });

  it('releases the engine when recognition fails', async () => {
    const engine = fakeEngine({ fail: true });
    await expect(recognizeRaster(createRaster(8, 8), 1, engine, resolveSettings(), new StageClock(() => 0), noHooks)).rejects.toThrow('engine failed');
    expect(engine.released).toBe(1);
  });
});
