import { describe, expect, it, vi } from 'vitest';
import type * as Ort from 'onnxruntime-web';
import type { Quad } from '../types.ts';
import { createRaster, type RasterImage } from '../preprocess/image.ts';
import { createPaddleEngine, DEFAULT_PADDLE_OPTIONS } from './paddle-ocr.ts';

/**
 * Fake onnxruntime-web: the detection "model" returns a probability map with one text
 * region (or, with `darkText`, marks every dark input pixel as text), the recognition
 * "model" spells "ab" for every strip. Only the members used by the engine are implemented.
 */
function fakeOrt(classes = 4, darkText = false) {
  const released: string[] = [];
  const disposed: number[] = [];
  const detInputs: string[] = [];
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
        detInputs.push(`${w}x${h}`);
        const m = new Float32Array(h * w);
        // Channel 0 of a dark pixel is about -2 after normalisation, of white paper about +2.
        if (darkText) for (let i = 0; i < h * w; i++) m[i] = feeds.x!.data[i]! < 0 ? 0.9 : 0;
        else for (let y = 8; y <= 16; y++) for (let x = 8; x <= 40; x++) m[y * w + x] = 0.9;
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
  return { ort: ort as unknown as typeof Ort, released, disposed, detInputs, env: ort.env };
}

/** White image with dark bars [x0, y0, x1, y1] (inclusive), each optionally sloped by `degrees`. */
function page(width: number, height: number, bars: [number, number, number, number][], degrees = 0): RasterImage {
  const img = createRaster(width, height);
  img.data.fill(255);
  const slope = Math.tan((degrees * Math.PI) / 180);
  for (const [x0, y0, x1, y1] of bars) {
    for (let x = x0; x <= x1; x++) {
      const dy = Math.round((x - x0) * slope);
      for (let y = y0 + dy; y <= y1 + dy; y++) img.data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return img;
}

const centreY = (q: Quad): number => (q[0].y + q[1].y + q[2].y + q[3].y) / 4;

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

  it('detects in overlapping strips without duplicates', async () => {
    const image = page(64, 160, [[8, 40, 56, 51], [8, 100, 56, 111]]);
    const whole = createPaddleEngine(fakeOrt(4, true).ort, models);
    await whole.load();
    const expected = (await whole.recognize(image)).boxes.map((b) => Math.round(centreY(b.quad!)));
    expect(expected).toHaveLength(2);

    const f = fakeOrt(4, true);
    const striped = createPaddleEngine(f.ort, models, { ...DEFAULT_PADDLE_OPTIONS, detStripHeight: 64, detStripOverlap: 32 });
    await striped.load();
    const progress: number[] = [];
    const { boxes } = await striped.recognize(image, { onProgress: (p) => p.stage === 'detect' && progress.push(p.fraction) });
    expect(f.detInputs).toEqual(['64x64', '64x64', '64x64', '64x64']);
    expect(progress).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(boxes.map((b) => Math.round(centreY(b.quad!)))).toEqual(expected);
  });

  it('limits the detection input to detMaxPixels', async () => {
    const f = fakeOrt(4, true);
    const engine = createPaddleEngine(f.ort, models, { ...DEFAULT_PADDLE_OPTIONS, detMaxPixels: 64 * 64 });
    await engine.load();
    const { boxes } = await engine.recognize(page(128, 128, [[16, 40, 112, 60]]));
    expect(f.detInputs).toEqual(['64x64']);
    expect(Math.abs(centreY(boxes[0]!.quad!) - 50)).toBeLessThan(2);
  });

  it('deskews the boxes or the image', async () => {
    const bars: [number, number, number, number][] = [[20, 30, 220, 39], [20, 80, 220, 89], [20, 130, 220, 139]];
    const image = page(256, 224, bars, 4);
    const slope = (q: Quad): number => (Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x) * 180) / Math.PI;

    const plain = createPaddleEngine(fakeOrt(4, true).ort, models);
    await plain.load();
    const tilted = (await plain.recognize(image)).boxes;
    expect(tilted).toHaveLength(3);
    for (const b of tilted) expect(slope(b.quad!)).toBeGreaterThan(3);

    for (const deskew of ['boxes', 'image'] as const) {
      const f = fakeOrt(4, true);
      const engine = createPaddleEngine(f.ort, models, { ...DEFAULT_PADDLE_OPTIONS, deskew });
      await engine.load();
      const { boxes } = await engine.recognize(image);
      expect(boxes).toHaveLength(3);
      for (const b of boxes) expect(Math.abs(slope(b.quad!))).toBeLessThan(1);
      // `image` runs a quick pass and then detects again on the turned image.
      expect(f.detInputs).toHaveLength(deskew === 'image' ? 2 : 1);
    }
  });

  it('crops to the text area and reports boxes in input coordinates', async () => {
    const image = page(512, 512, [[200, 200, 300, 215], [200, 260, 300, 275]]);
    const plain = createPaddleEngine(fakeOrt(4, true).ort, models);
    await plain.load();
    const expected = (await plain.recognize(image)).boxes.map((b) => [b.quad![0].x, centreY(b.quad!)]);

    const f = fakeOrt(4, true);
    const engine = createPaddleEngine(f.ort, models, { ...DEFAULT_PADDLE_OPTIONS, autoCrop: true });
    await engine.load();
    const { boxes } = await engine.recognize(image);
    expect(f.detInputs[0]).toBe('512x512');
    expect(f.detInputs[1]).not.toBe('512x512');
    expect(boxes).toHaveLength(expected.length);
    boxes.forEach((b, i) => {
      expect(Math.abs(b.quad![0].x - expected[i]![0]!)).toBeLessThan(1.5);
      expect(Math.abs(centreY(b.quad!) - expected[i]![1]!)).toBeLessThan(1.5);
    });
  });

  it('default route (narrower detection input, strips): a line on a strip seam is found exactly once', async () => {
    // 1536 px wide → detection 768 × 1024 → strips 0–640 and 384–1024 (rows of the detection input).
    // Lines: near the top, at the middle of the overlap (input row 512) and across the first
    // strip's lower edge (input row 640).
    const bars: [number, number, number, number][] = [[100, 190, 1400, 213], [100, 1012, 1400, 1035], [100, 1268, 1400, 1291]];
    const image = page(1536, 2048, bars);
    const f = fakeOrt(4, true);
    const engine = createPaddleEngine(f.ort, models);
    await engine.load();
    const { boxes } = await engine.recognize(image);
    expect(f.detInputs).toEqual(['768x640', '768x640']);
    expect(boxes.map((b) => Math.round(centreY(b.quad!) / 10))).toEqual([20, 102, 128]);

    const whole = createPaddleEngine(fakeOrt(4, true).ort, models, { ...DEFAULT_PADDLE_OPTIONS, detStripHeight: 0 });
    await whole.load();
    const expected = (await whole.recognize(image)).boxes;
    boxes.forEach((b, i) => {
      for (let k = 0; k < 4; k++) expect(Math.abs(b.quad![k]!.y - expected[i]!.quad![k]!.y)).toBeLessThan(2);
    });
  });

  it('handles a 1 px tall image', async () => {
    const engine = createPaddleEngine(fakeOrt(4, true).ort, models);
    await engine.load();
    await expect(engine.recognize(page(2000, 1, []))).resolves.toEqual({ boxes: [], warnings: [] });
  });
});
