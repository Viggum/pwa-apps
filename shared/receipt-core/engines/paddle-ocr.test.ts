import { describe, expect, it, vi } from 'vitest';
import type * as Ort from 'onnxruntime-web';
import { createRaster } from '../preprocess/image.ts';
import { createPaddleEngine, DEFAULT_PADDLE_OPTIONS } from './paddle-ocr.ts';

/**
 * Fake onnxruntime-web: the detection "model" returns a probability map with one text
 * region, the recognition "model" spells "ab" for every strip. Only the members used by
 * the engine are implemented.
 */
function fakeOrt(classes = 4) {
  const released: string[] = [];
  const disposed: number[] = [];
  class Tensor {
    readonly type: string;
    readonly data: Float32Array;
    readonly dims: readonly number[];
    constructor(type: string, data: Float32Array, dims: readonly number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
    dispose(): void {
      disposed.push(this.data.length);
    }
  }
  const session = (name: string) => ({
    inputNames: ['x'],
    outputNames: ['y'],
    async run(feeds: Record<string, Tensor>) {
      const [n = 1, , h = 0, w = 0] = feeds.x!.dims;
      if (name === 'det') {
        const m = new Float32Array(h * w);
        for (let y = 8; y <= 16; y++) for (let x = 8; x <= 40; x++) m[y * w + x] = 0.9;
        return { y: new Tensor('float32', m, [1, 1, h, w]) };
      }
      const steps = 4;
      const out = new Float32Array(n * steps * classes);
      // classes: blank, 'a', 'b', ' '  → a, a, blank, b
      [1, 1, 0, 2].forEach((c, t) => {
        for (let b = 0; b < n; b++) out[(b * steps + t) * classes + c] = 0.9;
      });
      return { y: new Tensor('float32', out, [n, steps, classes]) };
    },
    async release() {
      released.push(name);
    },
  });
  let created = 0;
  const ort = {
    env: { wasm: { numThreads: 0 }, logLevel: 'warning' },
    Tensor,
    InferenceSession: { create: vi.fn(async () => session(created++ === 0 ? 'det' : 'rec')) },
  };
  // The fake implements only what the engine uses; the cast is limited to this test.
  return { ort: ort as unknown as typeof Ort, released, disposed, env: ort.env };
}

const models = async () => ({ det: new Uint8Array(1), rec: new Uint8Array(1), dictionary: ['a', 'b'] });

describe('createPaddleEngine', () => {
  it('detects, recognises and returns M1 boxes; frees tensors and sessions', async () => {
    const f = fakeOrt();
    const engine = createPaddleEngine(f.ort, models);
    const progress: string[] = [];
    await engine.load({ onProgress: (p) => progress.push(`${p.stage}:${p.fraction}`) });
    expect(f.env.wasm.numThreads).toBe(1);
    const { boxes, warnings } = await engine.recognize(createRaster(64, 32), { onProgress: (p) => progress.push(`${p.stage}:${p.fraction}`) });
    expect(warnings).toEqual([]);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ text: 'ab', source: 'M1' });
    expect(boxes[0]!.confidence).toBeCloseTo(0.9, 5);
    expect(boxes[0]!.quad![0].x).toBeLessThan(8);
    expect(progress).toEqual(['load:0', 'load:0.5', 'load:1', 'detect:0', 'detect:1', 'recognize:1']);
    expect(f.disposed.length).toBe(4); // det input + output, rec input + output
    await engine.release();
    expect(f.released).toEqual(['det', 'rec']);
    await expect(engine.recognize(createRaster(64, 32))).rejects.toThrow(/not loaded/);
  });

  it('drops texts below the confidence limit', async () => {
    const f = fakeOrt();
    const engine = createPaddleEngine(f.ort, models, { ...DEFAULT_PADDLE_OPTIONS, minTextConfidence: 0.95 });
    await engine.load();
    expect(await engine.recognize(createRaster(64, 32))).toEqual({ boxes: [], warnings: [] });
  });

  it('warns when the detector reaches its box limit', async () => {
    const f = fakeOrt();
    const engine = createPaddleEngine(f.ort, models, { ...DEFAULT_PADDLE_OPTIONS, db: { ...DEFAULT_PADDLE_OPTIONS.db, maxCandidates: 0 } });
    await engine.load();
    expect(await engine.recognize(createRaster(64, 32))).toEqual({ boxes: [], warnings: ['too-many-text-regions'] });
  });

  it('stops on abort and rejects a dictionary that does not match the model', async () => {
    const f = fakeOrt();
    const engine = createPaddleEngine(f.ort, models);
    await engine.load();
    const controller = new AbortController();
    controller.abort(new Error('stopped'));
    await expect(engine.recognize(createRaster(64, 32), { signal: controller.signal })).rejects.toThrow('stopped');

    const g = fakeOrt(5);
    const wrong = createPaddleEngine(g.ort, models);
    await wrong.load();
    await expect(wrong.recognize(createRaster(64, 32))).rejects.toThrow(/classes/);
  });
});
