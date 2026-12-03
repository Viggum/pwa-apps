/**
 * Geometry from text boxes for preprocessing (IMPLEMENTATION_PLAN B4 "Esikäsittely" 3–4):
 * the skew angle of the text lines and the area the text covers. The text itself shows
 * where the receipt is, so paper edges are not searched. Pure functions.
 */
import type { Point, Quad } from '../types.ts';
import type { PixelRect } from './image.ts';

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 === 1 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
}

/**
 * Skew of the text lines in degrees (positive = lines fall to the right, i.e. the image is
 * turned clockwise; y grows downwards). Median angle of the long sides of boxes at least
 * three times wider than tall and within ±20° of horizontal; 0 with fewer than three.
 */
export function estimateSkewDegrees(quads: readonly Quad[]): number {
  const angles: number[] = [];
  for (const [p0, p1, , p3] of quads) {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const length = Math.hypot(dx, dy);
    if (length < 3 * Math.hypot(p3.x - p0.x, p3.y - p0.y)) continue;
    // Corner order may start at either end of the line; fold to (-90°, 90°].
    let a = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (a > 90) a -= 180;
    else if (a <= -90) a += 180;
    if (Math.abs(a) <= 20) angles.push(a);
  }
  return angles.length < 3 ? 0 : median(angles);
}

/**
 * Maps a point of a width × height image into the canvas of rotateImage(image, degrees)
 * (same centre-based rotation and canvas growth).
 */
export function rotatePoint(p: Point, degrees: number, width: number, height: number): Point {
  const r = (degrees * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const ow = Math.ceil(Math.abs(width * cos) + Math.abs(height * sin) - 1e-9);
  const oh = Math.ceil(Math.abs(width * sin) + Math.abs(height * cos) - 1e-9);
  const dx = p.x - width / 2;
  const dy = p.y - height / 2;
  return { x: dx * cos - dy * sin + ow / 2, y: dx * sin + dy * cos + oh / 2 };
}

export function rotateQuad(q: Quad, degrees: number, width: number, height: number): Quad {
  const f = (p: Point): Point => rotatePoint(p, degrees, width, height);
  return [f(q[0]), f(q[1]), f(q[2]), f(q[3])];
}

/**
 * Bounding rectangle of all boxes, grown by `marginFactor` × the median box height on
 * every side and clipped to the image; null without boxes.
 */
export function textArea(quads: readonly Quad[], width: number, height: number, marginFactor: number): PixelRect | null {
  if (quads.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const heights: number[] = [];
  for (const q of quads) {
    let qt = Infinity;
    let qb = -Infinity;
    for (const p of q) {
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      qt = Math.min(qt, p.y);
      qb = Math.max(qb, p.y);
    }
    top = Math.min(top, qt);
    bottom = Math.max(bottom, qb);
    heights.push(qb - qt);
  }
  const margin = median(heights) * marginFactor;
  const x = Math.max(0, Math.floor(left - margin));
  const y = Math.max(0, Math.floor(top - margin));
  const x1 = Math.min(width, Math.ceil(right + margin));
  const y1 = Math.min(height, Math.ceil(bottom + margin));
  if (x1 <= x || y1 <= y) return null;
  return { x, y, width: x1 - x, height: y1 - y };
}
