import { describe, expect, it } from 'vitest';
import { binarize, grayscale, sharpen, stretchContrast } from './enhance.ts';
import { createRaster, type RasterImage } from './image.ts';

/** Gray image from a row-major list of values. */
function gray(width: number, values: number[]): RasterImage {
  const img = createRaster(width, values.length / width);
  values.forEach((v, i) => img.data.set([v, v, v, 255], i * 4));
  return img;
}
const reds = (img: RasterImage): number[] => Array.from({ length: img.width * img.height }, (_, i) => img.data[i * 4]!);

describe('pixel steps', () => {
  it('grayscale sets R = G = B = luma and keeps alpha', () => {
    const img = createRaster(1, 1);
    img.data.set([255, 0, 0, 7]);
    expect([...grayscale(img).data]).toEqual([76, 76, 76, 7]);
  });

  it('stretchContrast maps the percentiles to black and white', () => {
    const out = stretchContrast(gray(4, [100, 120, 140, 150]), 0, 1);
    expect(reds(out)).toEqual([0, 102, 204, 255]);
  });

  it('stretchContrast leaves a flat or already full-range image unchanged', () => {
    const img = gray(2, [90, 90]);
    expect(stretchContrast(img)).toBe(img);
    const full = gray(4, [10, 120, 200, 240]);
    expect(stretchContrast(full, 0, 1)).toBe(full);
    expect(stretchContrast(full, 0, 1, 1)).not.toBe(full);
  });

  it('sharpen raises edge contrast and keeps flat areas', () => {
    const img = gray(4, [100, 100, 200, 200, 100, 100, 200, 200]);
    const out = reds(sharpen(img, 1));
    expect(out[1]!).toBeLessThan(100);
    expect(out[2]!).toBeGreaterThan(200);
    expect(sharpen(gray(2, [80, 80]), 1).data[0]).toBe(80);
    const same = gray(1, [5]);
    expect(sharpen(same, 0)).toBe(same);
  });

  it('binarize turns dark text on light paper black and the paper white', () => {
    const values = new Array(15 * 15).fill(220);
    values[7 * 15 + 7] = 60;
    const out = reds(binarize(gray(15, values), 15));
    expect(out[7 * 15 + 7]).toBe(0);
    expect(out.filter((v) => v === 0)).toHaveLength(1);
  });
});
