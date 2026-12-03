/**
 * Browser decoding of a receipt image into the core RasterImage (V6). Runs in the worker:
 * createImageBitmap → OffscreenCanvas → ImageData. Nothing is stored (TS-03); the bitmap
 * and the canvas are released as soon as the pixels are copied out.
 *
 * Orientation: createImageBitmap applies the EXIF orientation itself (its default
 * imageOrientation 'from-image'; Safari does so too), so the core must not rotate again.
 * The decoded size is compared with the size stored in the JPEG as a safety net
 * (orientationStillToApply); only then is the orientation passed on to prepareImage.
 *
 * Size: iOS limits a canvas to about 16.7 Mpx, so a larger image is scaled down while
 * drawing (canvasDrawSize). Anything smaller is drawn 1:1 and prepareImage does the same
 * area-averaged downscale as the Node bench, keeping the two comparable.
 */
import { orientationStillToApply, readJpegOrientation, readJpegSize } from '../../../shared/receipt-core/preprocess/exif.ts';
import type { RasterImage } from '../../../shared/receipt-core/preprocess/image.ts';

/** Below the iOS canvas area limit (16 777 216 px). */
export const MAX_CANVAS_PIXELS = 16_000_000;
/** Below the largest canvas side browsers accept. */
export const MAX_CANVAS_SIDE = 16_384;
/** Leading bytes read for the EXIF orientation and the stored size (APP segments come first). */
const HEADER_BYTES = 512 * 1024;

/** Canvas size for drawing a decoded image: unchanged when within the limits, else scaled down. */
export function canvasDrawSize(
  width: number,
  height: number,
  maxPixels: number = MAX_CANVAS_PIXELS,
  maxSide: number = MAX_CANVAS_SIDE,
): { width: number; height: number } {
  if (!(width >= 1 && height >= 1)) throw new RangeError(`Invalid image size ${width} × ${height}.`);
  const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)), maxSide / Math.max(width, height));
  if (scale >= 1) return { width, height };
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export interface DecodedImage {
  image: RasterImage;
  /** EXIF orientation still to apply (1 when the browser already did). */
  orientation: number;
  warnings: string[];
}

/** Decodes an image file (JPEG, PNG, or anything else the browser can decode). */
export async function decodeImage(file: Blob): Promise<DecodedImage> {
  const header = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const exifOrientation = readJpegOrientation(header);
  const stored = readJpegSize(header);

  const bitmap = await createImageBitmap(file);
  try {
    const warnings: string[] = [];
    const size = canvasDrawSize(bitmap.width, bitmap.height);
    if (size.width !== bitmap.width) warnings.push(`image-scaled-for-canvas:${bitmap.width}x${bitmap.height}`);
    const orientation = orientationStillToApply(exifOrientation, stored, { width: bitmap.width, height: bitmap.height });
    if (orientation !== 1) warnings.push(`exif-orientation-applied-by-app:${orientation}`);

    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) throw new Error('Canvas 2D context is not available.');
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const pixels = context.getImageData(0, 0, size.width, size.height);
    canvas.width = 0; // frees the canvas backing store now rather than at collection
    canvas.height = 0;
    return { image: { width: pixels.width, height: pixels.height, data: pixels.data }, orientation, warnings };
  } finally {
    bitmap.close();
  }
}
