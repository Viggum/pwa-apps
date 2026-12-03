import { describe, expect, it } from 'vitest';
import { createRaster } from './image.ts';
import { DEFAULT_PREPARE_OPTIONS, fitSize, prepareImage } from './prepare.ts';

describe('fitSize', () => {
  const limits = { maxSide: 2400, minShortSide: 1080, maxPixels: 10_000_000 };

  it('keeps the aspect ratio and never enlarges', () => {
    expect(fitSize(100, 400, { maxSide: 200, minShortSide: 0, maxPixels: 0 })).toEqual({ width: 50, height: 200 });
    expect(fitSize(100, 400, limits)).toEqual({ width: 100, height: 400 });
  });

  it('limits ordinary photos and screenshots by the longer side', () => {
    expect(fitSize(3000, 4000, limits)).toEqual({ width: 1800, height: 2400 });
    expect(fitSize(1250, 2700, limits)).toEqual({ width: 1111, height: 2400 });
  });

  it('keeps a long scrolling screenshot wide, within the pixel limit', () => {
    expect(fitSize(1170, 8000, limits)).toEqual({ width: 1080, height: 7385 });
    const longer = fitSize(1170, 20000, limits);
    expect(longer.width * longer.height).toBeLessThanOrEqual(10_000_000);
    expect(longer.width).toBeGreaterThan(700);
  });
});

describe('prepareImage', () => {
  it('rotates first, then scales the longer side', () => {
    const out = prepareImage(createRaster(400, 100), 6, { maxSide: 200, minShortSide: 0 });
    expect([out.width, out.height]).toEqual([50, 200]);
  });

  it('a long screenshot keeps its width', () => {
    const out = prepareImage(createRaster(1170, 8000), 1);
    expect([out.width, out.height]).toEqual([1080, 7385]);
  });

  it('returns the input untouched when no step applies', () => {
    const img = createRaster(10, 10);
    expect(prepareImage(img, 1, { maxSide: 100 })).toBe(img);
  });

  it('applies the enabled pixel steps', () => {
    const img = createRaster(4, 4);
    for (let i = 0; i < 16; i++) img.data.set([200, 100, 50, 255], i * 4);
    const out = prepareImage(img, 1, { ...DEFAULT_PREPARE_OPTIONS, grayscale: true });
    expect([out.data[0], out.data[1], out.data[2]]).toEqual([124, 124, 124]);
  });

  it('bilinear and area resampling give the same size', () => {
    const img = createRaster(300, 600);
    const a = prepareImage(img, 1, { maxSide: 100, resample: 'area' });
    const b = prepareImage(img, 1, { maxSide: 100, resample: 'bilinear' });
    expect([a.width, a.height]).toEqual([b.width, b.height]);
  });
});
