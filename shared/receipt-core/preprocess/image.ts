/**
 * Environment-independent image format and the first preprocessing step
 * (IMPLEMENTATION_PLAN B4 "Esikäsittely" 1: orientation from EXIF and downscaling).
 * Node decodes files with jpeg-js / the PNG decoder; the browser (V6) will fill the same
 * structure from createImageBitmap + OffscreenCanvas (ImageData has the same shape).
 * Images stay in memory only (TS-03). Pure functions: inputs are never modified.
 */

/** 8-bit RGBA pixels, row by row, like ImageData. */
export interface RasterImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Input limit: a phone photo is at most ~50 Mpx; larger input is rejected. */
export const MAX_IMAGE_PIXELS = 50_000_000;

export function createRaster(width: number, height: number): RasterImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`Invalid image size ${width} × ${height}.`);
  }
  if (width * height > MAX_IMAGE_PIXELS) throw new RangeError(`Image is larger than ${MAX_IMAGE_PIXELS} pixels.`);
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/**
 * Applies an EXIF orientation (1–8) so that the image is upright. Unknown values are
 * treated as 1 (no change).
 */
export function applyOrientation(image: RasterImage, orientation: number): RasterImage {
  if (!Number.isInteger(orientation) || orientation < 2 || orientation > 8) return image;
  const { width: w, height: h, data } = image;
  const swap = orientation >= 5;
  const out = createRaster(swap ? h : w, swap ? w : h);
  const ow = out.width;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Target position of source pixel (x, y) for each EXIF orientation.
      let tx: number;
      let ty: number;
      switch (orientation) {
        case 2: tx = w - 1 - x; ty = y; break;
        case 3: tx = w - 1 - x; ty = h - 1 - y; break;
        case 4: tx = x; ty = h - 1 - y; break;
        case 5: tx = y; ty = x; break;
        case 6: tx = h - 1 - y; ty = x; break;
        case 7: tx = h - 1 - y; ty = w - 1 - x; break;
        default: tx = y; ty = w - 1 - x; break; // 8
      }
      const s = (y * w + x) * 4;
      const t = (ty * ow + tx) * 4;
      out.data[t] = data[s]!;
      out.data[t + 1] = data[s + 1]!;
      out.data[t + 2] = data[s + 2]!;
      out.data[t + 3] = data[s + 3]!;
    }
  }
  return out;
}

/**
 * Scales the image so that its longer side is at most `maxSide` (never enlarges).
 * Downscaling averages the covered source area (box filter), which keeps thin strokes
 * of small receipt text better than point sampling.
 */
export function resizeToMaxSide(image: RasterImage, maxSide: number): RasterImage {
  const longer = Math.max(image.width, image.height);
  if (!(maxSide > 0) || longer <= maxSide) return image;
  const scale = maxSide / longer;
  return resizeArea(image, Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
}

/** Area-averaging resize to an exact size (for downscaling). */
export function resizeArea(image: RasterImage, width: number, height: number): RasterImage {
  const out = createRaster(width, height);
  const sx = image.width / width;
  const sy = image.height / height;
  const src = image.data;
  const acc = new Float64Array(4);
  for (let y = 0; y < height; y++) {
    const y0 = y * sy;
    const y1 = y0 + sy;
    for (let x = 0; x < width; x++) {
      const x0 = x * sx;
      const x1 = x0 + sx;
      acc.fill(0);
      let total = 0;
      for (let yy = Math.floor(y0); yy < Math.min(image.height, Math.ceil(y1)); yy++) {
        const wy = Math.min(yy + 1, y1) - Math.max(yy, y0);
        for (let xx = Math.floor(x0); xx < Math.min(image.width, Math.ceil(x1)); xx++) {
          const wgt = wy * (Math.min(xx + 1, x1) - Math.max(xx, x0));
          const s = (yy * image.width + xx) * 4;
          acc[0]! += src[s]! * wgt;
          acc[1]! += src[s + 1]! * wgt;
          acc[2]! += src[s + 2]! * wgt;
          acc[3]! += src[s + 3]! * wgt;
          total += wgt;
        }
      }
      const t = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) out.data[t + c] = acc[c]! / total;
    }
  }
  return out;
}

/** Luma (BT.601) of every pixel; alpha is ignored. */
export function toGray(image: RasterImage): Uint8Array {
  const n = image.width * image.height;
  const out = new Uint8Array(n);
  const d = image.data;
  for (let i = 0; i < n; i++) {
    out[i] = Math.round(0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!);
  }
  return out;
}

export interface PrepareOptions {
  /** Longer side after downscaling in pixels (B4: 1600 / 2400 / 3200 compared in V5). */
  maxSide: number;
}

export const DEFAULT_PREPARE_OPTIONS: PrepareOptions = { maxSide: 2400 };

/** B4 step 1: upright by EXIF orientation, then downscale. */
export function prepareImage(image: RasterImage, orientation: number, options: PrepareOptions = DEFAULT_PREPARE_OPTIONS): RasterImage {
  return resizeToMaxSide(applyOrientation(image, orientation), options.maxSide);
}
