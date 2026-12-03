import { describe, expect, it } from 'vitest';
import { orientationStillToApply, readJpegOrientation, readJpegSize } from './exif.ts';

/** A JPEG header with an APP1 EXIF segment holding only the orientation tag. */
function jpegWithOrientation(value: number, little: boolean, extraBefore: number[] = []): Uint8Array {
  const u16 = (v: number): number[] => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number): number[] => (little ? [...u16(v & 0xffff), ...u16(v >>> 16)] : [...u16(v >>> 16), ...u16(v & 0xffff)]);
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8), // IFD0 offset
    ...u16(1), // one entry
    ...u16(0x0112),
    ...u16(3), // SHORT
    ...u32(1),
    ...u16(value),
    0,
    0,
    ...u32(0), // no next IFD
  ];
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = payload.length + 2;
  return Uint8Array.from([0xff, 0xd8, ...extraBefore, 0xff, 0xe1, length >> 8, length & 0xff, ...payload, 0xff, 0xda, 0, 2]);
}

describe('readJpegOrientation', () => {
  it('reads little- and big-endian EXIF', () => {
    expect(readJpegOrientation(jpegWithOrientation(6, true))).toBe(6);
    expect(readJpegOrientation(jpegWithOrientation(8, false))).toBe(8);
  });

  it('skips other segments before EXIF', () => {
    const app0 = [0xff, 0xe0, 0, 4, 0x4a, 0x46];
    expect(readJpegOrientation(jpegWithOrientation(3, true, app0))).toBe(3);
  });

  it('returns 1 without EXIF, for invalid values and for broken input', () => {
    expect(readJpegOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
    expect(readJpegOrientation(jpegWithOrientation(9, true))).toBe(1);
    expect(readJpegOrientation(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
    const truncated = jpegWithOrientation(6, true).subarray(0, 20);
    expect(readJpegOrientation(truncated)).toBe(1);
    expect(readJpegOrientation(new Uint8Array(0))).toBe(1);
  });
});

describe('readJpegSize and orientationStillToApply', () => {
  const sof0 = (width: number, height: number): number[] => [0xff, 0xc0, 0, 11, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 0, 0, 0];

  it('reads the stored size from the frame header after other segments', () => {
    const app0 = [0xff, 0xe0, 0, 4, 0x4a, 0x46];
    const dht = [0xff, 0xc4, 0, 3, 0];
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8, ...app0, ...dht, ...sof0(640, 480), 0xff, 0xda, 0, 2]))).toEqual({ width: 640, height: 480 });
  });

  it('returns null without a frame header or for broken input', () => {
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8, ...sof0(640, 480)]).subarray(0, 8))).toBeNull();
    expect(readJpegSize(Uint8Array.from([0x89, 0x50]))).toBeNull();
  });

  it('applies a quarter turn only when the browser left the image as stored', () => {
    const stored = { width: 400, height: 300 };
    expect(orientationStillToApply(6, stored, { width: 300, height: 400 })).toBe(1);
    expect(orientationStillToApply(6, stored, { width: 400, height: 300 })).toBe(6);
    expect(orientationStillToApply(3, stored, { width: 400, height: 300 })).toBe(1);
    expect(orientationStillToApply(8, { width: 300, height: 300 }, { width: 300, height: 300 })).toBe(1);
    expect(orientationStillToApply(8, null, { width: 400, height: 300 })).toBe(1);
  });
});
