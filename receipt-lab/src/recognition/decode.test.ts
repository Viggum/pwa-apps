import { describe, expect, it } from 'vitest';
import { canvasDrawSize, MAX_CANVAS_PIXELS, MAX_CANVAS_SIDE } from './decode.ts';

describe('canvasDrawSize', () => {
  it('keeps images within the canvas limits unchanged', () => {
    expect(canvasDrawSize(4000, 3000)).toEqual({ width: 4000, height: 3000 });
    expect(canvasDrawSize(1, 1)).toEqual({ width: 1, height: 1 });
  });

  it('scales a too large area down within the pixel limit, keeping the aspect ratio', () => {
    const size = canvasDrawSize(6000, 4000);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(size.width / size.height).toBeCloseTo(1.5, 2);
  });

  it('scales a very long image down within the side limit', () => {
    const size = canvasDrawSize(500, 30000);
    expect(size.height).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(size.width).toBe(273);
  });

  it('never returns an empty canvas and rejects invalid sizes', () => {
    expect(canvasDrawSize(1, 100000, 100, 100000).width).toBe(1);
    expect(() => canvasDrawSize(0, 10)).toThrow(RangeError);
    expect(() => canvasDrawSize(Number.NaN, 10)).toThrow(RangeError);
  });
});
