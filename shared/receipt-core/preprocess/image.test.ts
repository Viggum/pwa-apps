import { describe, expect, it } from 'vitest';
import { applyOrientation, createRaster, cropImage, MAX_IMAGE_PIXELS, resizeArea, resizeBilinear, rotateImage, toGray, type RasterImage } from './image.ts';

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
});

describe('resizing, cropping and rotation', () => {
  /** 4 × 2: left half black, right half white. */
  function halves(): RasterImage {
    const img = createRaster(4, 2);
    for (let y = 0; y < 2; y++) for (let x = 2; x < 4; x++) img.data.fill(255, (y * 4 + x) * 4, (y * 4 + x) * 4 + 4);
    return img;
  }

  it('resizeArea averages the covered area when shrinking', () => {
    const small = resizeArea(halves(), 2, 1);
    expect([small.data[0], small.data[4]]).toEqual([0, 255]);
  });

  it('resizeBilinear samples between the nearest pixels', () => {
    const small = resizeBilinear(halves(), 2, 1);
    expect([small.width, small.height]).toEqual([2, 1]);
    // Centre of target pixel 0 falls on source x = 0.5 (both black); pixel 1 on x = 2.5 (white).
    expect([small.data[0], small.data[4]]).toEqual([0, 255]);
    const one = resizeBilinear(halves(), 1, 1);
    expect(one.data[0]).toBe(128);
  });

  it('cropImage copies a clipped rectangle', () => {
    const out = cropImage(numbered(), { x: 1, y: -5, width: 10, height: 6 });
    expect(rows(out)).toEqual([[2, 3]]);
    expect(() => cropImage(numbered(), { x: 5, y: 0, width: 2, height: 2 })).toThrow(RangeError);
  });

  it('rotateImage by 0 returns the input, by 90 turns clockwise', () => {
    const img = numbered();
    expect(rotateImage(img, 0)).toBe(img);
    const out = rotateImage(img, 90);
    expect([out.width, out.height]).toEqual([2, 3]);
    expect(rows(out)).toEqual([[4, 1], [5, 2], [6, 3]]);
  });

  it('rotateImage fills uncovered corners with white', () => {
    const img = createRaster(20, 4);
    const out = rotateImage(img, 10);
    expect(out.width).toBeGreaterThan(20);
    expect(out.height).toBeGreaterThan(4);
    expect(out.data[0]).toBe(255);
    const centre = (Math.floor(out.height / 2) * out.width + Math.floor(out.width / 2)) * 4;
    expect(out.data[centre]).toBe(0);
  });
});
