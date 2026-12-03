/**
 * M1 text detection, pre- and post-processing for the PP-OCRv5 mobile detection model
 * (DB, "Differentiable Binarization"). Own lightweight port of PaddleOCR's
 * DetResizeForTest / NormalizeImage and DBPostProcess (B4: no OpenCV): the probability
 * map is thresholded, connected regions become minimum-area rectangles, low-scoring
 * regions are dropped and the rest are expanded ("unclip") to cover the whole text.
 * Pure functions; coordinates are in pixels of the given map / image.
 */
import type { Point, Quad } from '../types.ts';
import type { RasterImage } from '../preprocess/image.ts';

/** Values from the model's inference.yml (PostProcess: DBPostProcess). */
export interface DbOptions {
  /** Probability threshold of the binary text mask. */
  thresh: number;
  /** Minimum mean probability inside a box. */
  boxThresh: number;
  /** Box expansion: distance = area × ratio / perimeter. */
  unclipRatio: number;
  /** Most boxes kept; when reached, the rest of the image is not searched (reported as truncated). */
  maxCandidates: number;
  /** Boxes with a shorter side below this (pixels of the map) are dropped. */
  minSize: number;
}

export const DEFAULT_DB_OPTIONS: DbOptions = { thresh: 0.3, boxThresh: 0.6, unclipRatio: 1.5, maxCandidates: 1000, minSize: 3 };

/** ImageNet normalisation used in training, applied in BGR channel order like PaddleOCR (cv2). */
const DET_MEAN = [0.485, 0.456, 0.406] as const;
const DET_STD = [0.229, 0.224, 0.225] as const;

/** Limits of the detection input; 0 = no limit. */
export interface DetSizeLimits {
  /** Longer side. */
  maxSide: number;
  /** Width × height. */
  maxPixels: number;
  /** Width: receipts are tall and about equally wide, so the width sets the text size. */
  maxWidth: number;
}

/** Downscale factor (≤ 1) that meets every limit. */
export function detScale(width: number, height: number, limits: DetSizeLimits): number {
  let scale = 1;
  if (limits.maxSide > 0) scale = Math.min(scale, limits.maxSide / Math.max(width, height));
  if (limits.maxPixels > 0) scale = Math.min(scale, Math.sqrt(limits.maxPixels / (width * height)));
  if (limits.maxWidth > 0) scale = Math.min(scale, limits.maxWidth / width);
  return scale;
}

/**
 * Detection strips: windows of `stripHeight` rows that cover `height` rows with at least
 * `overlap` rows shared by neighbours (the last one aligned to the bottom edge). One strip
 * when it all fits. `cutTop` / `cutBottom` tell whether an edge is a cut inside the image.
 */
export function detStrips(height: number, stripHeight: number, overlap: number): DetStrip[] {
  if (stripHeight <= 0 || height <= stripHeight) return [{ start: 0, end: height, cutTop: false, cutBottom: false }];
  if (overlap < 0 || overlap >= stripHeight) throw new RangeError('Strip overlap must be smaller than the strip.');
  const starts: number[] = [];
  for (let y = 0; ; y += stripHeight - overlap) {
    if (y + stripHeight >= height) {
      starts.push(height - stripHeight);
      break;
    }
    starts.push(y);
  }
  return starts.map((start, i) => ({ start, end: start + stripHeight, cutTop: i > 0, cutBottom: i < starts.length - 1 }));
}

export interface DetStrip {
  start: number;
  end: number;
  cutTop: boolean;
  cutBottom: boolean;
}

/** A box found in a strip, with its distance from the nearest cut edge of that strip. */
export interface StripBox {
  box: DetBox;
  /** Rows from the box to the nearest cut strip edge; Infinity when no edge is a cut. */
  edgeDistance: number;
}

/** Box distance from the cut edges of its strip (coordinates of the whole image). */
export function stripEdgeDistance(quad: Quad, strip: DetStrip): number {
  const top = Math.min(quad[0].y, quad[1].y, quad[2].y, quad[3].y);
  const bottom = Math.max(quad[0].y, quad[1].y, quad[2].y, quad[3].y);
  return Math.min(strip.cutTop ? top - strip.start : Infinity, strip.cutBottom ? strip.end - bottom : Infinity);
}

/**
 * Merges the boxes of overlapping strips. Neighbouring strips both see the lines in their
 * overlap, and a line on a strip edge is cut in one of them, so boxes that overlap at
 * least half of the smaller one both vertically and horizontally are the same text: the
 * one farthest from a cut edge is kept (it saw the line whole). Boxes of one strip never
 * overlap each other, so nothing else is dropped.
 */
export function mergeStripBoxes(candidates: readonly StripBox[]): DetBox[] {
  const bounds = (q: Quad) => ({
    left: Math.min(q[0].x, q[1].x, q[2].x, q[3].x),
    right: Math.max(q[0].x, q[1].x, q[2].x, q[3].x),
    top: Math.min(q[0].y, q[1].y, q[2].y, q[3].y),
    bottom: Math.max(q[0].y, q[1].y, q[2].y, q[3].y),
  });
  const order = candidates
    .map((c, i) => ({ ...c, i, b: bounds(c.box.quad) }))
    .sort((x, y) => y.edgeDistance - x.edgeDistance || x.i - y.i);
  const kept: typeof order = [];
  for (const c of order) {
    const duplicate = kept.some(({ b }) => {
      const dy = Math.min(b.bottom, c.b.bottom) - Math.max(b.top, c.b.top);
      const dx = Math.min(b.right, c.b.right) - Math.max(b.left, c.b.left);
      const minH = Math.min(b.bottom - b.top, c.b.bottom - c.b.top);
      const minW = Math.min(b.right - b.left, c.b.right - c.b.left);
      return dy >= 0.5 * minH && dx >= 0.5 * minW;
    });
    if (!duplicate) kept.push(c);
  }
  return kept.map((c) => c.box).sort((a, b) => a.quad[0].y - b.quad[0].y || a.quad[0].x - b.quad[0].x);
}

/**
 * Model input size within the limits, both sides rounded to a multiple of 32 (the
 * network downsamples by 32). Never enlarges beyond rounding.
 */
export function detInputSize(width: number, height: number, limits: DetSizeLimits): { width: number; height: number } {
  const scale = detScale(width, height, limits);
  const round32 = (v: number): number => Math.max(32, Math.round((v * scale) / 32) * 32);
  return { width: round32(width), height: round32(height) };
}

/**
 * Bilinear resize to (width, height) and normalisation into a 1×3×H×W BGR tensor. With
 * `rowStart` / `rows`, only that horizontal strip of the resized image is produced
 * (a 1×3×rows×W tensor), for detection in strips.
 */
export function detTensorData(image: RasterImage, width: number, height: number, rowStart = 0, rows = height - rowStart): Float32Array {
  if (rowStart < 0 || rows < 1 || rowStart + rows > height) throw new RangeError('Strip is outside the image.');
  const out = new Float32Array(3 * width * rows);
  const plane = width * rows;
  const sx = image.width / width;
  const sy = image.height / height;
  const src = image.data;
  for (let y = rowStart; y < rowStart + rows; y++) {
    const fy = Math.min(Math.max((y + 0.5) * sy - 0.5, 0), image.height - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(y0 + 1, image.height - 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(Math.max((x + 0.5) * sx - 0.5, 0), image.width - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(x0 + 1, image.width - 1);
      const wx = fx - x0;
      const a = (y0 * image.width + x0) * 4;
      const b = (y0 * image.width + x1) * 4;
      const c = (y1 * image.width + x0) * 4;
      const d = (y1 * image.width + x1) * 4;
      const at = (y - rowStart) * width + x;
      for (let ch = 0; ch < 3; ch++) {
        // ch 0 = B, 1 = G, 2 = R
        const k = 2 - ch;
        const top = src[a + k]! * (1 - wx) + src[b + k]! * wx;
        const bottom = src[c + k]! * (1 - wx) + src[d + k]! * wx;
        const v = (top * (1 - wy) + bottom * wy) / 255;
        out[ch * plane + at] = (v - DET_MEAN[ch]!) / DET_STD[ch]!;
      }
    }
  }
  return out;
}

/** A rotated rectangle: centre, unit axes and half extents along them. */
export interface RotatedRect {
  center: Point;
  /** Unit vector along the first side. */
  u: Point;
  /** Unit vector perpendicular to u. */
  v: Point;
  halfU: number;
  halfV: number;
}

export interface DetBox {
  /** Clockwise from top-left. */
  quad: Quad;
  /** Mean text probability inside the box before expansion. */
  score: number;
}

/** Four points as a Quad (callers pass exactly four). */
export function quadOf(p: readonly Point[]): Quad {
  return [p[0]!, p[1]!, p[2]!, p[3]!];
}

/** Convex hull (monotone chain), counter-clockwise; input need not be sorted. */
export function convexHull(points: readonly Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length <= 2) return p;
  const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** Minimum-area enclosing rectangle of a point set (rotating calipers over the hull). */
export function minAreaRect(points: readonly Point[]): RotatedRect {
  const hull = convexHull(points);
  if (hull.length === 0) return { center: { x: 0, y: 0 }, u: { x: 1, y: 0 }, v: { x: 0, y: 1 }, halfU: 0, halfV: 0 };
  let best: RotatedRect | null = null;
  let bestArea = Infinity;
  const edges = hull.length === 1 ? 1 : hull.length;
  for (let i = 0; i < edges; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const u = len > 0 ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 };
    const v = { x: -u.y, y: u.x };
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of hull) {
      const pu = p.x * u.x + p.y * u.y;
      const pv = p.x * v.x + p.y * v.y;
      minU = Math.min(minU, pu);
      maxU = Math.max(maxU, pu);
      minV = Math.min(minV, pv);
      maxV = Math.max(maxV, pv);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea - 1e-9) {
      bestArea = area;
      const cu = (minU + maxU) / 2;
      const cv = (minV + maxV) / 2;
      best = {
        center: { x: cu * u.x + cv * v.x, y: cu * u.y + cv * v.y },
        u,
        v,
        halfU: (maxU - minU) / 2,
        halfV: (maxV - minV) / 2,
      };
    }
  }
  return best!;
}

/** Corners of a rectangle ordered like PaddleOCR's get_mini_boxes: TL, TR, BR, BL. */
export function rectCorners(r: RotatedRect): Quad {
  const corner = (su: number, sv: number): Point => ({
    x: r.center.x + su * r.halfU * r.u.x + sv * r.halfV * r.v.x,
    y: r.center.y + su * r.halfU * r.u.y + sv * r.halfV * r.v.y,
  });
  const pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].sort((a, b) => a.x - b.x || a.y - b.y);
  const [l1, l2, r1, r2] = pts as [Point, Point, Point, Point];
  const [tl, bl] = l1.y <= l2.y ? [l1, l2] : [l2, l1];
  const [tr, br] = r1.y <= r2.y ? [r1, r2] : [r2, r1];
  return [tl, tr, br, bl];
}

/** Mean probability of the map inside the rectangle (pixel centres within ±0.5 px). */
function rectScore(prob: Float32Array, width: number, height: number, r: RotatedRect): number {
  const corners = rectCorners(r);
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(...ys)));
  let sum = 0;
  let n = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - r.center.x;
      const dy = y - r.center.y;
      if (Math.abs(dx * r.u.x + dy * r.u.y) > r.halfU + 0.5 || Math.abs(dx * r.v.x + dy * r.v.y) > r.halfV + 0.5) continue;
      sum += prob[y * width + x]!;
      n++;
    }
  }
  return n === 0 ? 0 : sum / n;
}

export interface DbResult {
  /** Boxes in map coordinates, sorted top to bottom, then left to right. */
  boxes: DetBox[];
  /** True when maxCandidates boxes were found and the rest of the map was not searched. */
  truncated: boolean;
}

/** DB post-processing on a probability map of size width × height. */
export function dbPostprocess(prob: Float32Array, width: number, height: number, options: DbOptions = DEFAULT_DB_OPTIONS): DbResult {
  const n = width * height;
  if (prob.length < n) throw new RangeError('Probability map is smaller than its size.');
  // 0 = background, -1 = text not yet visited, > 0 = component label.
  const labels = new Int32Array(n);
  for (let i = 0; i < n; i++) if (prob[i]! > options.thresh) labels[i] = -1;
  const stack = new Int32Array(n);
  const boxes: DetBox[] = [];
  let label = 0;
  let truncated = false;
  for (let start = 0; start < n; start++) {
    if (labels[start] !== -1) continue;
    if (boxes.length >= options.maxCandidates) {
      truncated = true;
      break;
    }
    label++;
    // Flood fill (8-connected), tracking the leftmost and rightmost pixel of each row.
    const rowMin = new Map<number, number>();
    const rowMax = new Map<number, number>();
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    while (top > 0) {
      const i = stack[--top]!;
      const x = i % width;
      const y = (i - x) / width;
      const lo = rowMin.get(y);
      if (lo === undefined || x < lo) rowMin.set(y, x);
      const hi = rowMax.get(y);
      if (hi === undefined || x > hi) rowMax.set(y, x);
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width || (dx === 0 && dy === 0)) continue;
          const j = ny * width + nx;
          if (labels[j] === -1) {
            labels[j] = label;
            stack[top++] = j;
          }
        }
      }
    }
    const extremes: Point[] = [];
    for (const [y, x] of rowMin) extremes.push({ x, y }, { x: rowMax.get(y)!, y });
    const rect = minAreaRect(extremes);
    if (Math.min(rect.halfU, rect.halfV) * 2 < options.minSize) continue;
    const score = rectScore(prob, width, height, rect);
    if (score < options.boxThresh) continue;
    const w = rect.halfU * 2;
    const h = rect.halfV * 2;
    const distance = (w * h * options.unclipRatio) / (2 * (w + h));
    const expanded: RotatedRect = { ...rect, halfU: rect.halfU + distance, halfV: rect.halfV + distance };
    if (Math.min(expanded.halfU, expanded.halfV) * 2 < options.minSize + 2) continue;
    const quad = quadOf(rectCorners(expanded).map((p) => ({
      x: Math.min(Math.max(p.x, 0), width),
      y: Math.min(Math.max(p.y, 0), height),
    })));
    boxes.push({ quad, score });
  }
  boxes.sort((a, b) => a.quad[0].y - b.quad[0].y || a.quad[0].x - b.quad[0].x);
  return { boxes, truncated };
}

/** Scales boxes from map coordinates to image coordinates. */
export function scaleBoxes(boxes: readonly DetBox[], sx: number, sy: number): DetBox[] {
  return boxes.map((b) => ({ score: b.score, quad: quadOf(b.quad.map((p) => ({ x: p.x * sx, y: p.y * sy }))) }));
}
