import { describe, expect, it } from 'vitest';
import { applyOrientation, createRaster, MAX_IMAGE_PIXELS, prepareImage, resizeToMaxSide, toGray, type RasterImage } from './image.ts';

/** 3 × 2 image whose red channel holds the pixel number 1–6 (row by row). */
function numbered(): RasterImage {
  const img = createRaster(3, 2);
  for (let i = 0; i < 6; i++) {
    img.data[i * 4] = i + 1;
    img.data[i * 4 + 3] = 255;
  }
  return img;
}

const rows = (img: RasterImage): number[][] =>
  Array.from({ length: img.height }, (_, y) => Array.from({ length: img.width }, (_, x) => img.data[(y * img.width + x) * 4]!));

describe('applyOrientation', () => {
  // Source:  1 2 3
  //          4 5 6
  it.each([
    [1, [[1, 2, 3], [4, 5, 6]]],
    [2, [[3, 2, 1], [6, 5, 4]]],
    [3, [[6, 5, 4], [3, 2, 1]]],
    [4, [[4, 5, 6], [1, 2, 3]]],
    [5, [[1, 4], [2, 5], [3, 6]]],
    [6, [[4, 1], [5, 2], [6, 3]]],
    [7, [[6, 3], [5, 2], [4, 1]]],
    [8, [[3, 6], [2, 5], [1, 4]]],
  ])('orientation %i makes the image upright', (orientation, expected) => {
    expect(rows(applyOrientation(numbered(), orientation))).toEqual(expected);
  });

  it('ignores unknown values and does not modify the input', () => {
    const img = numbered();
    expect(applyOrientation(img, 0)).toBe(img);
    expect(applyOrientation(img, 9)).toBe(img);
    applyOrientation(img, 6);
    expect(rows(img)).toEqual([[1, 2, 3], [4, 5, 6]]);
  });
});

describe('resizeToMaxSide', () => {
  it('never enlarges', () => {
    const img = numbered();
    expect(resizeToMaxSide(img, 10)).toBe(img);
  });

  it('averages the covered area when shrinking', () => {
    const img = createRaster(4, 2);
    // Left half black, right half white.
    for (let y = 0; y < 2; y++) for (let x = 2; x < 4; x++) img.data.fill(255, (y * 4 + x) * 4, (y * 4 + x) * 4 + 4);
    const small = resizeToMaxSide(img, 2);
    expect([small.width, small.height]).toEqual([2, 1]);
    expect(small.data[0]).toBe(0);
    expect(small.data[4]).toBe(255);
  });

  it('keeps the aspect ratio', () => {
    const out = resizeToMaxSide(createRaster(100, 400), 200);
    expect([out.width, out.height]).toEqual([50, 200]);
  });
});

describe('createRaster and toGray', () => {
  it('rejects invalid and too large sizes', () => {
    expect(() => createRaster(0, 10)).toThrow(RangeError);
    expect(() => createRaster(1.5, 10)).toThrow(RangeError);
    expect(() => createRaster(MAX_IMAGE_PIXELS, 2)).toThrow(RangeError);
  });

  it('computes luma', () => {
    const img = createRaster(2, 1);
    img.data.set([255, 255, 255, 255, 255, 0, 0, 255]);
    expect([...toGray(img)]).toEqual([255, 76]);
  });

  it('prepareImage rotates first, then scales the longer side', () => {
    const out = prepareImage(createRaster(400, 100), 6, { maxSide: 200 });
    expect([out.width, out.height]).toEqual([50, 200]);
  });
});
