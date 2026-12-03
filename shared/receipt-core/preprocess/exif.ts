/**
 * Reads the EXIF orientation tag (0x0112) and the stored size of a JPEG (B4 "Esikäsittely"
 * 1). Nothing else is read; no metadata is kept. Node applies the orientation itself; the
 * browser's createImageBitmap normally does it already (see orientationStillToApply).
 * Bounds-checked throughout: the file is untrusted input.
 */

/** Returns the orientation 1–8, or 1 when the file has none or it cannot be read. */
export function readJpegOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let pos = 2;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) return 1;
    const marker = bytes[pos + 1]!;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      pos += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return 1; // start of scan / end: no EXIF before the image data
    const length = (bytes[pos + 2]! << 8) | bytes[pos + 3]!;
    if (length < 2) return 1;
    const start = pos + 4;
    const end = Math.min(bytes.length, pos + 2 + length);
    if (marker === 0xe1 && isExifHeader(bytes, start)) {
      const value = orientationFromTiff(bytes.subarray(start + 6, end));
      if (value !== null) return value;
    }
    pos += 2 + length;
  }
  return 1;
}

function isExifHeader(bytes: Uint8Array, at: number): boolean {
  // "Exif\0\0"
  return [0x45, 0x78, 0x69, 0x66, 0x00, 0x00].every((b, i) => bytes[at + i] === b);
}

function orientationFromTiff(tiff: Uint8Array): number | null {
  if (tiff.length < 8) return null;
  const little = tiff[0] === 0x49 && tiff[1] === 0x49;
  const big = tiff[0] === 0x4d && tiff[1] === 0x4d;
  if (!little && !big) return null;
  const u16 = (at: number): number | null => {
    if (at < 0 || at + 2 > tiff.length) return null;
    return little ? tiff[at]! | (tiff[at + 1]! << 8) : (tiff[at]! << 8) | tiff[at + 1]!;
  };
  const u32 = (at: number): number | null => {
    const hi = little ? u16(at + 2) : u16(at);
    const lo = little ? u16(at) : u16(at + 2);
    return hi === null || lo === null ? null : hi * 0x10000 + lo;
  };
  if (u16(2) !== 42) return null;
  const ifd = u32(4);
  if (ifd === null) return null;
  const count = u16(ifd);
  if (count === null) return null;
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    const tag = u16(entry);
    if (tag === null) return null;
    if (tag !== 0x0112) continue;
    const type = u16(entry + 2);
    const value = u16(entry + 8);
    if (type !== 3 || value === null) return null; // SHORT expected
    return value >= 1 && value <= 8 ? value : null;
  }
  return null;
}

/** Stored (unrotated) size from the JPEG frame header, or null when it cannot be read. */
export function readJpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let pos = 2;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) return null;
    const marker = bytes[pos + 1]!;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) {
      pos += marker === 0xff ? 1 : 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    const length = (bytes[pos + 2]! << 8) | bytes[pos + 3]!;
    if (length < 2) return null;
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (pos + 9 > bytes.length) return null;
      const height = (bytes[pos + 5]! << 8) | bytes[pos + 6]!;
      const width = (bytes[pos + 7]! << 8) | bytes[pos + 8]!;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    pos += 2 + length;
  }
  return null;
}

/**
 * The EXIF orientation that is still to be applied after a browser decoded the image.
 * Browsers apply it in createImageBitmap (imageOrientation 'from-image', the default), so
 * normally nothing is left (1). Safety net for a browser that did not: a quarter turn
 * (orientation 5–8) shows as a decoded size equal to the stored size of a non-square
 * image, and then the orientation is returned to be applied once. A half turn or a
 * mirror (2–4) cannot be told apart this way and is left as decoded.
 */
export function orientationStillToApply(
  exifOrientation: number,
  stored: { width: number; height: number } | null,
  decoded: { width: number; height: number },
): number {
  if (exifOrientation < 5 || exifOrientation > 8 || stored === null || stored.width === stored.height) return 1;
  return decoded.width === stored.width && decoded.height === stored.height ? exifOrientation : 1;
}
