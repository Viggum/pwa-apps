/**
 * Environment-independent image format and its geometry: EXIF orientation, resizing,
 * cropping and rotation (IMPLEMENTATION_PLAN B4 "Esikäsittely" 1, 3, 4).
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
 * Area-averaging resize to an exact size (for downscaling): every target pixel averages
 * the source area it covers (box filter), which keeps thin strokes of small receipt text
 * better than point sampling.
 */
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

/**
 * Bilinear resize (point sampling between the four nearest pixels). Cheaper than
 * resizeArea; when shrinking by more than 2× thin strokes can disappear (aliasing).
 */
export function resizeBilinear(image: RasterImage, width: number, height: number): RasterImage {
  const out = createRaster(width, height);
  const sx = image.width / width;
  const sy = image.height / height;
  const src = image.data;
  const w = image.width;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(Math.max((y + 0.5) * sy - 0.5, 0), image.height - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(y0 + 1, image.height - 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(Math.max((x + 0.5) * sx - 0.5, 0), w - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(x0 + 1, w - 1);
      const wx = fx - x0;
      const a = (y0 * w + x0) * 4;
      const b = (y0 * w + x1) * 4;
      const c = (y1 * w + x0) * 4;
      const d = (y1 * w + x1) * 4;
      const t = (y * width + x) * 4;
      for (let k = 0; k < 4; k++) {
        out.data[t + k] = (src[a + k]! * (1 - wx) + src[b + k]! * wx) * (1 - wy) + (src[c + k]! * (1 - wx) + src[d + k]! * wx) * wy;
      }
    }
  }
  return out;
}

/** Integer pixel rectangle. */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Copies a rectangle of the image; the rectangle is clipped to the image first. */
export function cropImage(image: RasterImage, rect: PixelRect): RasterImage {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(image.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(image.height, Math.ceil(rect.y + rect.height));
  if (x1 <= x0 || y1 <= y0) throw new RangeError('Crop rectangle is outside the image.');
  const out = createRaster(x1 - x0, y1 - y0);
  for (let y = y0; y < y1; y++) {
    out.data.set(image.data.subarray((y * image.width + x0) * 4, (y * image.width + x1) * 4), (y - y0) * out.width * 4);
  }
  return out;
}

/**
 * Rotates the image by `degrees` (positive = clockwise on screen, y down) about its centre.
 * The canvas grows to hold the whole rotated image; uncovered corners are white, like
 * receipt paper. Bilinear sampling.
 */
export function rotateImage(image: RasterImage, degrees: number): RasterImage {
  if (degrees === 0) return image;
  const r = (degrees * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const { width: w, height: h, data: src } = image;
  const ow = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin) - 1e-9);
  const oh = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos) - 1e-9);
  const out = createRaster(ow, oh);
  out.data.fill(255);
  const cx = w / 2;
  const cy = h / 2;
  const ocx = ow / 2;
  const ocy = oh / 2;
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      // Inverse mapping: target pixel centre back into the source.
      const dx = x + 0.5 - ocx;
      const dy = y + 0.5 - ocy;
      const fx = dx * cos + dy * sin + cx - 0.5;
      const fy = -dx * sin + dy * cos + cy - 0.5;
      if (fx < -0.5 || fy < -0.5 || fx > w - 0.5 || fy > h - 0.5) continue;
      const cfx = Math.min(Math.max(fx, 0), w - 1);
      const cfy = Math.min(Math.max(fy, 0), h - 1);
      const x0 = Math.floor(cfx);
      const y0 = Math.floor(cfy);
      const x1 = Math.min(x0 + 1, w - 1);
      const y1 = Math.min(y0 + 1, h - 1);
      const wx = cfx - x0;
      const wy = cfy - y0;
      const a = (y0 * w + x0) * 4;
      const b = (y0 * w + x1) * 4;
      const c = (y1 * w + x0) * 4;
      const d = (y1 * w + x1) * 4;
      const t = (y * ow + x) * 4;
      for (let k = 0; k < 4; k++) {
        out.data[t + k] = (src[a + k]! * (1 - wx) + src[b + k]! * wx) * (1 - wy) + (src[c + k]! * (1 - wx) + src[d + k]! * wx) * wy;
      }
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
