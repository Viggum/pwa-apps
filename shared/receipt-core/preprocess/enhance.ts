/**
 * Pixel-level preprocessing variants (IMPLEMENTATION_PLAN B4 "Esikäsittely" 2):
 * grayscale, contrast stretch, sharpening and, only as a comparison variant, adaptive
 * thresholding. Every function returns a new RGBA image of the same size (the engines
 * expect RGB input; gray images have R = G = B). Pure TypeScript, no environment APIs.
 */
import { createRaster, type RasterImage } from './image.ts';

const luma = (d: Uint8ClampedArray, i: number): number => 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;

/** R = G = B = luma (BT.601); alpha is kept. */
export function grayscale(image: RasterImage): RasterImage {
  const out = createRaster(image.width, image.height);
  const s = image.data;
  const d = out.data;
  for (let i = 0; i < s.length; i += 4) {
    const v = luma(s, i);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = s[i + 3]!;
  }
  return out;
}

/**
 * Linear contrast stretch: the luma percentiles `low` and `high` (0–1) become black and
 * white; the same mapping is applied to every channel. An image that already uses nearly
 * the full range (gain below `minGain`, e.g. a screenshot) or is flat is returned
 * unchanged: a small stretch only darkens anti-aliasing and lowers recognition confidence.
 */
export function stretchContrast(image: RasterImage, low = 0.01, high = 0.99, minGain = 1.25): RasterImage {
  const s = image.data;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < s.length; i += 4) histogram[Math.round(luma(s, i))]!++;
  const n = image.width * image.height;
  const percentile = (p: number): number => {
    const target = p * (n - 1);
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += histogram[v]!;
      if (seen > target) return v;
    }
    return 255;
  };
  const lo = percentile(low);
  const hi = percentile(high);
  if (hi <= lo) return image;
  const scale = 255 / (hi - lo);
  if (scale < minGain) return image;
  const out = createRaster(image.width, image.height);
  const d = out.data;
  for (let i = 0; i < s.length; i += 4) {
    d[i] = (s[i]! - lo) * scale;
    d[i + 1] = (s[i + 1]! - lo) * scale;
    d[i + 2] = (s[i + 2]! - lo) * scale;
    d[i + 3] = s[i + 3]!;
  }
  return out;
}

/**
 * Unsharp mask with a 3 × 3 binomial blur: v + amount × (v − blur). Light sharpening
 * (amount 0.5–1) restores some edge contrast lost in downscaling.
 */
export function sharpen(image: RasterImage, amount: number): RasterImage {
  if (amount === 0) return image;
  const { width: w, height: h, data: s } = image;
  const out = createRaster(w, h);
  const d = out.data;
  const weights = [1, 2, 1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        let blur = 0;
        for (let j = -1; j <= 1; j++) {
          const yy = Math.min(h - 1, Math.max(0, y + j));
          for (let i = -1; i <= 1; i++) {
            const xx = Math.min(w - 1, Math.max(0, x + i));
            blur += s[(yy * w + xx) * 4 + k]! * weights[j + 1]! * weights[i + 1]!;
          }
        }
        const v = s[t + k]!;
        d[t + k] = v + amount * (v - blur / 16);
      }
      d[t + 3] = s[t + 3]!;
    }
  }
  return out;
}

/**
 * Adaptive mean thresholding (Bradley & Roth): a pixel is black when its luma is more than
 * `t` below the mean of the surrounding window. Only a comparison variant (B4): it also
 * removes the anti-aliasing the recognition model was trained with.
 */
export function binarize(image: RasterImage, windowSize = Math.max(15, Math.round(Math.min(image.width, image.height) / 16)), t = 0.15): RasterImage {
  const { width: w, height: h, data: s } = image;
  // Integral image of luma (8 bytes per pixel; run after downscaling).
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += luma(s, (y * w + x) * 4);
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1]! + row;
    }
  }
  const half = Math.floor(windowSize / 2);
  const out = createRaster(w, h);
  const d = out.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(w, x + half + 1);
      const sum = integral[y1 * (w + 1) + x1]! - integral[y0 * (w + 1) + x1]! - integral[y1 * (w + 1) + x0]! + integral[y0 * (w + 1) + x0]!;
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const i = (y * w + x) * 4;
      const v = luma(s, i) < mean * (1 - t) ? 0 : 255;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = s[i + 3]!;
    }
  }
  return out;
}
