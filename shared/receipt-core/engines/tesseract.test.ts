import { describe, expect, it } from 'vitest';
import { createRaster } from '../preprocess/image.ts';
import { createTesseractEngine, encodePgm, wordsToBoxes, type TesseractLike, type TesseractWorkerOptions } from './tesseract.ts';

const page = {
  blocks: [
    {
      paragraphs: [
        {
          lines: [
            {
              words: [
                { text: 'TUOTE', confidence: 91, bbox: { x0: 1, y0: 2, x1: 30, y1: 12 } },
                { text: ' ', confidence: 50, bbox: { x0: 31, y0: 2, x1: 32, y1: 12 } },
                { text: '1,23', confidence: 120, bbox: { x0: 60, y0: 2, x1: 80, y1: 12 } },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/**
 * Fake tesseract.js. Like the real one, a running job never settles when the worker is
 * terminated (`hang`: the job waits until terminated and then stays pending).
 */
function fakeTesseract(hang = false) {
  const calls: { langs: string[]; oem: number; options: TesseractWorkerOptions }[] = [];
  const params: Record<string, string>[] = [];
  let terminated = 0;
  const images: Uint8Array[] = [];
  const tesseract: TesseractLike = {
    async createWorker(langs, oem, options) {
      calls.push({ langs, oem, options });
      return {
        async recognize(image) {
          images.push(image);
          if (hang) return new Promise(() => {});
          return { data: page };
        },
        async setParameters(p) {
          params.push(p);
        },
        async terminate() {
          terminated++;
        },
      };
    },
  };
  return { tesseract, calls, params, images: () => images, terminated: () => terminated };
}

describe('wordsToBoxes and encodePgm', () => {
  it('maps words to M2 boxes with confidence 0–1 and skips empty words', () => {
    const boxes = wordsToBoxes(page);
    expect(boxes.map((b) => [b.text, b.confidence, b.source])).toEqual([
      ['TUOTE', 0.91, 'M2'],
      ['1,23', 1, 'M2'],
    ]);
    expect(boxes[0]!.quad).toEqual([{ x: 1, y: 2 }, { x: 30, y: 2 }, { x: 30, y: 12 }, { x: 1, y: 12 }]);
    expect(wordsToBoxes({ blocks: null })).toEqual([]);
  });

  it('encodes greyscale PGM', () => {
    const img = createRaster(2, 1);
    img.data.set([255, 255, 255, 255, 0, 0, 0, 255]);
    const pgm = encodePgm(img);
    const header = 'P5\n2 1\n255\n';
    expect(new TextDecoder().decode(pgm.subarray(0, header.length))).toBe(header);
    expect([...pgm.subarray(header.length)]).toEqual([255, 0]);
  });
});

describe('createTesseractEngine', () => {
  it('uses only the given local paths, never caches, and frees the worker', async () => {
    const f = fakeTesseract();
    const engine = createTesseractEngine(f.tesseract, { langPath: '/local/tessdata', corePath: '/local/core', workerPath: '/local/worker.js' });
    await engine.load();
    expect(f.calls).toHaveLength(1);
    const { langs, oem, options } = f.calls[0]!;
    expect(langs).toEqual(['fin', 'eng']);
    expect(oem).toBe(1);
    expect(options).toMatchObject({
      langPath: '/local/tessdata',
      corePath: '/local/core',
      workerPath: '/local/worker.js',
      cacheMethod: 'none',
      gzip: false,
    });
    expect(f.params[0]).toMatchObject({ tessedit_pageseg_mode: '4', user_defined_dpi: '300' });
    const { boxes, warnings } = await engine.recognize(createRaster(4, 3));
    expect(boxes).toHaveLength(2);
    expect(warnings).toEqual([]);
    expect(f.images()[0]![0]).toBe(0x50); // "P"
    await engine.release();
    expect(f.terminated()).toBe(1);
    await expect(engine.recognize(createRaster(4, 3))).rejects.toThrow(/not loaded/);
  });

  it('rejects with the abort reason and terminates the worker although the job never settles', async () => {
    const f = fakeTesseract(true);
    const engine = createTesseractEngine(f.tesseract, { langPath: 'x', corePath: 'c', workerPath: 'w' });
    await engine.load();
    const controller = new AbortController();
    const pending = engine.recognize(createRaster(4, 3), { signal: controller.signal });
    controller.abort(new Error('stopped'));
    await expect(pending).rejects.toThrow('stopped');
    expect(f.terminated()).toBe(1);
    await expect(engine.recognize(createRaster(4, 3))).rejects.toThrow(/not loaded/);
  });

  it('does not start a job when already aborted', async () => {
    const f = fakeTesseract(true);
    const engine = createTesseractEngine(f.tesseract, { langPath: 'x', corePath: 'c', workerPath: 'w' });
    await engine.load();
    await expect(engine.recognize(createRaster(4, 3), { signal: AbortSignal.abort(new Error('early')) })).rejects.toThrow('early');
    expect(f.images()).toHaveLength(0);
  });
});
