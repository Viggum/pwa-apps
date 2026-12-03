/**
 * Minimal PNG decoder for the Node bench (the browser decodes with createImageBitmap).
 * The zlib inflate function is passed in (Node: zlib.inflateSync), so this file has no
 * environment-specific code. The inflate function gets the exact expected output length
 * and must refuse to produce more (Node: maxOutputLength), which stops decompression
 * bombs; a longer result is also rejected here. Supports non-interlaced 8- and 16-bit greyscale, RGB,
 * palette (8-bit), grey+alpha and RGBA, which covers screenshots and phone exports.
 * The file is untrusted input: sizes are checked before allocation.
 */
import { createRaster, type RasterImage } from './image.ts';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPng(bytes: Uint8Array): boolean {
  return SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Channels per color type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Inflates zlib data, failing when the output would be longer than `maxLength` bytes. */
export type Inflate = (data: Uint8Array, maxLength: number) => Uint8Array;

export function decodePng(bytes: Uint8Array, inflate: Inflate): RasterImage {
  if (!isPng(bytes)) throw new Error('Not a PNG file.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = -1;
  let palette: Uint8Array | null = null;
  let paletteAlpha: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (pos + 8 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const start = pos + 8;
    if (start + length > bytes.length) throw new Error('Truncated PNG chunk.');
    const chunk = bytes.subarray(start, start + length);
    if (type === 'IHDR') {
      if (length < 13) throw new Error('Invalid PNG header.');
      width = view.getUint32(start);
      height = view.getUint32(start + 4);
      depth = chunk[8]!;
      colorType = chunk[9]!;
      if (chunk[12] !== 0) throw new Error('Interlaced PNG is not supported.');
    } else if (type === 'PLTE') palette = chunk;
    else if (type === 'tRNS') paletteAlpha = chunk;
    else if (type === 'IDAT') idat.push(chunk);
    else if (type === 'IEND') break;
    pos = start + length + 4; // skip CRC
  }
  const channels = CHANNELS[colorType];
  if (channels === undefined) throw new Error(`Unsupported PNG color type ${colorType}.`);
  if (!(depth === 8 || (depth === 16 && colorType !== 3))) throw new Error(`Unsupported PNG bit depth ${depth}.`);
  if (colorType === 3 && palette === null) throw new Error('PNG palette missing.');
  // Checks the pixel count (MAX_IMAGE_PIXELS) before anything is inflated.
  const out = createRaster(width, height);
  const compressed = new Uint8Array(idat.reduce((s, c) => s + c.length, 0));
  let offset = 0;
  for (const c of idat) {
    compressed.set(c, offset);
    offset += c.length;
  }
  const bpp = channels * (depth / 8);
  const stride = width * bpp;
  const expected = height * (stride + 1);
  const raw = inflate(compressed, expected);
  if (raw.length > expected) throw new Error('PNG image data is too long.');
  if (raw.length < expected) throw new Error('PNG image data is too short.');
  unfilter(raw, height, stride, bpp);
  const sample = depth === 16 ? (row: number, i: number) => raw[row + i * 2]! : (row: number, i: number) => raw[row + i]!;
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1) + 1;
    for (let x = 0; x < width; x++) {
      const t = (y * width + x) * 4;
      const s = x * channels;
      let r: number;
      let g: number;
      let b: number;
      let a = 255;
      if (colorType === 3) {
        const index = sample(row, s);
        r = palette![index * 3] ?? 0;
        g = palette![index * 3 + 1] ?? 0;
        b = palette![index * 3 + 2] ?? 0;
        a = paletteAlpha?.[index] ?? 255;
      } else if (channels <= 2) {
        r = g = b = sample(row, s);
        if (channels === 2) a = sample(row, s + 1);
      } else {
        r = sample(row, s);
        g = sample(row, s + 1);
        b = sample(row, s + 2);
        if (channels === 4) a = sample(row, s + 3);
      }
      out.data[t] = r;
      out.data[t + 1] = g;
      out.data[t + 2] = b;
      out.data[t + 3] = a;
    }
  }
  return out;
}

/** Reverses the per-row PNG filters in place (each row starts with its filter byte). */
function unfilter(raw: Uint8Array, height: number, stride: number, bpp: number): void {
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row]!;
    const prev = row - (stride + 1);
    for (let i = 0; i < stride; i++) {
      const at = row + 1 + i;
      const left = i >= bpp ? raw[at - bpp]! : 0;
      const up = y > 0 ? raw[prev + 1 + i]! : 0;
      const upLeft = y > 0 && i >= bpp ? raw[prev + 1 + i - bpp]! : 0;
      let add: number;
      switch (filter) {
        case 0: add = 0; break;
        case 1: add = left; break;
        case 2: add = up; break;
        case 3: add = (left + up) >> 1; break;
        case 4: add = paeth(left, up, upLeft); break;
        default: throw new Error(`Invalid PNG filter ${filter}.`);
      }
      raw[at] = (raw[at]! + add) & 0xff;
    }
  }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
