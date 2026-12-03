/**
 * Image preprocessing before recognition (IMPLEMENTATION_PLAN B4 "Esikäsittely" 1–2).
 * Every step can be switched on and off for the V5 comparisons; the defaults are the
 * combination chosen in V5. Steps 3–5 (deskew, crop, strips) need text boxes and run
 * inside the engine (engines/paddle-ocr.ts). Pure: the input image is never modified.
 */
import { binarize, grayscale, sharpen, stretchContrast } from './enhance.ts';
import { applyOrientation, resizeArea, resizeBilinear, type RasterImage } from './image.ts';

export type Resample = 'area' | 'bilinear';

export interface PrepareOptions {
  /** Longer side after downscaling in pixels; the image is never enlarged. */
  maxSide: number;
  /**
   * The shorter side is not shrunk below this by maxSide (long scrolling screenshots and
   * long receipts keep their text size), as long as the image stays within maxPixels.
   */
  minShortSide: number;
  /** Most pixels of an image kept wider by minShortSide. */
  maxPixels: number;
  /** Downscaling filter: area average (keeps thin strokes) or bilinear point sampling. */
  resample: Resample;
  /** Unsharp-mask amount after downscaling; 0 = off. */
  sharpen: number;
  /** R = G = B = luma. */
  grayscale: boolean;
  /** Stretch the luma range to black–white (see contrastClip). */
  stretchContrast: boolean;
  /** Share of pixels clipped at each end of the stretch (0.01 = 1st–99th percentile). */
  contrastClip: number;
  /** Adaptive thresholding to black and white (comparison variant only). */
  binarize: boolean;
}

/**
 * Chosen in V5 on the dev set: 2400 px with area averaging (1600 px lost screenshot rows;
 * bilinear and sharpening changed nothing at 2400) and contrast stretch (fewer
 * corrections, more discount minus signs found on photos; screenshots are skipped by
 * its minimum gain). Grayscale and thresholding did not help.
 */
export const DEFAULT_PREPARE_OPTIONS: PrepareOptions = {
  maxSide: 2400,
  // 1080: the narrowest dev image after maxSide is 1109 px (a screenshot), so the dev
  // results stay the same; at 1600 px (740 px wide) screenshot rows were lost.
  // 10 Mpx: 40 MB of RGBA per copy (prepared + contrast copy 80 MB); detection memory does
  // not grow with it (strips), only the time. A 1170 × 8000 screenshot becomes 1080 × 7385.
  minShortSide: 1080,
  maxPixels: 10_000_000,
  resample: 'area',
  sharpen: 0,
  grayscale: false,
  stretchContrast: true,
  contrastClip: 0.01,
  binarize: false,
};

/**
 * Downscaled size (never larger than the input): the longer side at most `maxSide`, but the
 * shorter side not below `minShortSide` while the image has at most `maxPixels` pixels.
 */
export function fitSize(
  width: number,
  height: number,
  limits: Pick<PrepareOptions, 'maxSide' | 'minShortSide' | 'maxPixels'>,
): { width: number; height: number } {
  const shorter = Math.min(width, height);
  let scale = limits.maxSide > 0 ? limits.maxSide / Math.max(width, height) : 1;
  if (shorter * scale < limits.minShortSide) {
    const keepShort = limits.minShortSide / shorter;
    const pixelCap = limits.maxPixels > 0 ? Math.sqrt(limits.maxPixels / (width * height)) : Infinity;
    scale = Math.max(scale, Math.min(keepShort, pixelCap));
  }
  if (scale >= 1) return { width, height };
  const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  if (limits.maxPixels > 0 && size.width * size.height > limits.maxPixels && scale > limits.maxSide / Math.max(width, height)) {
    // Rounding up must not break the pixel limit.
    return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
  }
  return size;
}

/** Upright by EXIF orientation, downscale, then the enabled pixel steps. */
export function prepareImage(image: RasterImage, orientation: number, options: Partial<PrepareOptions> = {}): RasterImage {
  const o = { ...DEFAULT_PREPARE_OPTIONS, ...options };
  let out = applyOrientation(image, orientation);
  const size = fitSize(out.width, out.height, o);
  if (size.width !== out.width || size.height !== out.height) {
    out = o.resample === 'area' ? resizeArea(out, size.width, size.height) : resizeBilinear(out, size.width, size.height);
  }
  if (o.grayscale) out = grayscale(out);
  if (o.stretchContrast) out = stretchContrast(out, o.contrastClip, 1 - o.contrastClip);
  if (o.sharpen !== 0) out = sharpen(out, o.sharpen);
  if (o.binarize) out = binarize(out);
  return out;
}
