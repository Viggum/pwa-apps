import { describe, expect, it } from 'vitest';
import { decodePng, isPng } from './png.ts';

/** Builds a PNG whose IDAT holds the filtered scanlines uncompressed (decoded with an identity "inflate"). */
function png(width: number, height: number, depth: number, colorType: number, scanlines: number[], extra: [string, number[]][] = [], interlace = 0): Uint8Array {
  const chunk = (type: string, data: number[]): number[] => {
    const n = data.length;
    return [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  };
  const be32 = (v: number): number[] => [v >>> 24, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...be32(width), ...be32(height), depth, colorType, 0, 0, interlace]),
    ...extra.flatMap(([t, d]) => chunk(t, d)),
    ...chunk('IDAT', scanlines),
    ...chunk('IEND', []),
  ]);
}

const identity = (d: Uint8Array): Uint8Array => d;
/** Like zlib with maxOutputLength: refuses to produce more than the limit. */
const limited = (d: Uint8Array, max: number): Uint8Array => {
  if (d.length > max) throw new RangeError('output limit exceeded');
  return d;
};
const pixels = (data: Uint8ClampedArray): number[][] => Array.from({ length: data.length / 4 }, (_, i) => [...data.subarray(i * 4, i * 4 + 4)]);

describe('decodePng', () => {
  it('recognises the signature', () => {
    expect(isPng(png(1, 1, 8, 0, [0, 0]))).toBe(true);
    expect(isPng(Uint8Array.from([0xff, 0xd8]))).toBe(false);
  });

  it('decodes RGB with Sub, Up and Paeth filters', () => {
    // Row 0 (Sub): (10,20,30) (15,25,35). Row 1 (Up): +1 each. Row 2 (Paeth): same as row 1.
    const data = png(2, 3, 8, 2, [
      1, 10, 20, 30, 5, 5, 5,
      2, 1, 1, 1, 1, 1, 1,
      4, 0, 0, 0, 0, 0, 0,
    ]);
    expect(pixels(decodePng(data, identity).data)).toEqual([
      [10, 20, 30, 255], [15, 25, 35, 255],
      [11, 21, 31, 255], [16, 26, 36, 255],
      [11, 21, 31, 255], [16, 26, 36, 255],
    ]);
  });

  it('decodes greyscale with alpha, palette with transparency and 16-bit samples', () => {
    expect(pixels(decodePng(png(1, 1, 8, 4, [0, 200, 128]), identity).data)).toEqual([[200, 200, 200, 128]]);
    const palette: [string, number[]][] = [['PLTE', [1, 2, 3, 4, 5, 6]], ['tRNS', [255, 0]]];
    expect(pixels(decodePng(png(2, 1, 8, 3, [0, 1, 0], palette), identity).data)).toEqual([[4, 5, 6, 0], [1, 2, 3, 255]]);
    expect(pixels(decodePng(png(1, 1, 16, 0, [0, 0xab, 0xcd]), identity).data)).toEqual([[0xab, 0xab, 0xab, 255]]);
  });

  it('decodes the average filter', () => {
    // Row 1 (Average): left 0 → floor((0 + 100) / 2) = 50 + 10 = 60.
    const data = png(1, 2, 8, 0, [0, 100, 3, 10]);
    expect(pixels(decodePng(data, identity).data).map((p) => p[0])).toEqual([100, 60]);
  });

  it('passes the exact expected length to inflate and rejects longer output (decompression bomb)', () => {
    const lengths: number[] = [];
    decodePng(png(2, 3, 8, 2, new Array(21).fill(0)), (d, max) => {
      lengths.push(max);
      return d;
    });
    expect(lengths).toEqual([3 * (2 * 3 + 1)]);
    expect(() => decodePng(png(1, 1, 8, 0, [0, 0, 0, 0]), limited)).toThrow(RangeError);
    expect(() => decodePng(png(1, 1, 8, 0, [0, 0, 0, 0]), identity)).toThrow(/too long/);
  });

  it('rejects unsupported or broken files', () => {
    expect(() => decodePng(png(1, 1, 8, 0, [0, 0], [], 1), identity)).toThrow(/Interlaced/);
    expect(() => decodePng(png(1, 1, 4, 0, [0, 0]), identity)).toThrow(/bit depth/);
    expect(() => decodePng(png(1, 1, 8, 3, [0, 0]), identity)).toThrow(/palette/);
    expect(() => decodePng(png(2, 2, 8, 0, [0, 0]), identity)).toThrow(/too short/);
    expect(() => decodePng(png(1, 1, 8, 0, [7, 0]), identity)).toThrow(/filter/);
    expect(() => decodePng(Uint8Array.from([1, 2, 3]), identity)).toThrow(/Not a PNG/);
  });
});
