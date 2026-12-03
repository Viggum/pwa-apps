import { describe, expect, it } from 'vitest';
import { createRaster } from '../preprocess/image.ts';
import { convexHull, dbPostprocess, DEFAULT_DB_OPTIONS, detInputSize, detScale, detStrips, detTensorData, mergeStripBoxes, minAreaRect, rectCorners, scaleBoxes, stripEdgeDistance } from './paddle-det.ts';

/** Probability map with filled rectangles [x0, y0, x1, y1, p] (inclusive). */
function map(width: number, height: number, rects: [number, number, number, number, number][]): Float32Array {
  const m = new Float32Array(width * height);
  for (const [x0, y0, x1, y1, p] of rects) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) m[y * width + x] = p;
  return m;
}

const round = (v: number): number => Math.round(v * 100) / 100;

describe('geometry', () => {
  it('convexHull drops interior points', () => {
    const hull = convexHull([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 0, y: 2 }]);
    expect(hull).toHaveLength(4);
    expect(hull).not.toContainEqual({ x: 1, y: 1 });
  });

  it('minAreaRect finds a rotated rectangle', () => {
    // Rectangle 10 × 2 rotated by 30°.
    const a = Math.PI / 6;
    const u = { x: Math.cos(a), y: Math.sin(a) };
    const v = { x: -u.y, y: u.x };
    const pts = [[0, 0], [10, 0], [10, 2], [0, 2], [5, 1]].map(([s, t]) => ({ x: s! * u.x + t! * v.x, y: s! * u.y + t! * v.y }));
    const r = minAreaRect(pts);
    expect([round(Math.max(r.halfU, r.halfV) * 2), round(Math.min(r.halfU, r.halfV) * 2)]).toEqual([10, 2]);
  });

  it('rectCorners orders top-left, top-right, bottom-right, bottom-left', () => {
    const r = minAreaRect([{ x: 1, y: 5 }, { x: 9, y: 5 }, { x: 9, y: 7 }, { x: 1, y: 7 }]);
    expect(rectCorners(r).map((p) => [round(p.x), round(p.y)])).toEqual([[1, 5], [9, 5], [9, 7], [1, 7]]);
  });
});

describe('detInputSize and detTensorData', () => {
  it('rounds to multiples of 32 and limits the longer side', () => {
    const side = (maxSide: number) => ({ maxSide, maxPixels: 0, maxWidth: 0 });
    expect(detInputSize(1000, 1500, side(2400))).toEqual({ width: 992, height: 1504 });
    expect(detInputSize(1200, 4800, side(2400))).toEqual({ width: 608, height: 2400 });
    expect(detInputSize(10, 10, side(2400))).toEqual({ width: 32, height: 32 });
  });

  it('normalises in BGR order', () => {
    const img = createRaster(1, 1);
    img.data.set([255, 0, 0, 255]); // pure red
    const t = detTensorData(img, 1, 1);
    expect(t[0]).toBeCloseTo((0 - 0.485) / 0.229, 5); // B
    expect(t[1]).toBeCloseTo((0 - 0.456) / 0.224, 5); // G
    expect(t[2]).toBeCloseTo((1 - 0.406) / 0.225, 5); // R
  });
});

describe('dbPostprocess', () => {
  it('turns a text region into an expanded box with its score', () => {
    // Region 41 × 9 pixels (centres 10..50, 20..28) with probability 0.9.
    const { boxes, truncated } = dbPostprocess(map(80, 50, [[10, 20, 50, 28, 0.9]]), 80, 50);
    expect(truncated).toBe(false);
    expect(boxes).toHaveLength(1);
    const [tl, tr, br, bl] = boxes[0]!.quad;
    // Unclip distance = 40 × 8 × 1.5 / (2 × 48) = 5.
    expect([round(tl.x), round(tl.y), round(br.x), round(br.y)]).toEqual([5, 15, 55, 33]);
    expect(tr.y).toBeCloseTo(tl.y);
    expect(bl.x).toBeCloseTo(tl.x);
    expect(boxes[0]!.score).toBeCloseTo(0.9, 1);
  });

  it('drops weak, tiny and below-threshold regions and sorts top to bottom', () => {
    const m = map(100, 80, [
      [10, 50, 60, 58, 0.95], // kept (lower)
      [10, 10, 60, 18, 0.95], // kept (upper)
      [70, 30, 90, 38, 0.5], // mean probability below boxThresh
      [5, 70, 6, 71, 0.95], // too small
      [70, 60, 90, 70, 0.2], // below the mask threshold
    ]);
    const { boxes } = dbPostprocess(m, 100, 80);
    expect(boxes.map((b) => Math.round(b.quad[0].y))).toEqual([5, 45]);
  });

  it('counts only accepted boxes towards maxCandidates and reports truncation', () => {
    // A weak region first (dropped, not counted), then two text regions.
    const m = map(100, 60, [[5, 2, 90, 8, 0.5], [5, 20, 40, 27, 0.9], [5, 40, 40, 47, 0.9]]);
    expect(dbPostprocess(m, 100, 60, { ...DEFAULT_DB_OPTIONS, maxCandidates: 2 })).toMatchObject({ truncated: false });
    const limited = dbPostprocess(m, 100, 60, { ...DEFAULT_DB_OPTIONS, maxCandidates: 1 });
    expect(limited.boxes).toHaveLength(1);
    expect(limited.truncated).toBe(true);
  });

  it('scales boxes to the image', () => {
    const m = map(100, 40, [[5, 5, 40, 12, 0.9], [50, 5, 90, 12, 0.9]]);
    const scaled = scaleBoxes(dbPostprocess(m, 100, 40).boxes, 2, 3).find((b) => b.quad[0].x < 20);
    // 36 × 8 px region: unclip distance 35 × 7 × 1.5 / 84 = 4.375; x scaled by 2.
    expect(scaled!.quad[0].x).toBeCloseTo(2 * (5 - 4.375), 5);
    expect(scaled!.quad[0].y).toBeCloseTo(3 * (5 - 4.375), 5);
    expect(() => dbPostprocess(new Float32Array(3), 2, 2)).toThrow(RangeError);
  });
});

describe('detection size limits and strips', () => {
  it('detScale applies the longer-side, pixel and width limits', () => {
    expect(detScale(1000, 2000, { maxSide: 4000, maxPixels: 0, maxWidth: 0 })).toBe(1);
    expect(detScale(1000, 2000, { maxSide: 1000, maxPixels: 0, maxWidth: 0 })).toBe(0.5);
    expect(detScale(1000, 2000, { maxSide: 4000, maxPixels: 500_000, maxWidth: 0 })).toBeCloseTo(0.5, 10);
    expect(detScale(1000, 2000, { maxSide: 4000, maxPixels: 0, maxWidth: 250 })).toBe(0.25);
    expect(detScale(1000, 2000, { maxSide: 0, maxPixels: 0, maxWidth: 0 })).toBe(1);
    expect(detInputSize(1000, 2000, { maxSide: 4000, maxPixels: 500_000, maxWidth: 0 })).toEqual({ width: 512, height: 992 });
  });

  it('detStrips covers the image with overlapping strips', () => {
    expect(detStrips(500, 0, 64)).toEqual([{ start: 0, end: 500, cutTop: false, cutBottom: false }]);
    expect(detStrips(500, 640, 64)).toHaveLength(1);
    expect(detStrips(320, 128, 32)).toEqual([
      { start: 0, end: 128, cutTop: false, cutBottom: true },
      { start: 96, end: 224, cutTop: true, cutBottom: true },
      { start: 192, end: 320, cutTop: true, cutBottom: false },
    ]);
    // The last strip is aligned to the bottom edge.
    expect(detStrips(300, 128, 32).map((s) => s.start)).toEqual([0, 96, 172]);
    expect(() => detStrips(300, 128, 128)).toThrow(RangeError);
  });

  it('mergeStripBoxes keeps one box per text, the one seen farthest from a cut edge', () => {
    const box = (x0: number, y0: number, x1: number, y1: number) => ({
      score: 1,
      quad: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] as const,
    });
    const [top, bottom] = detStrips(200, 128, 56);
    const whole = box(10, 120, 90, 136); // inside the lower strip, crosses the upper strip's cut edge
    const cut = box(10, 120, 90, 128); // the same line as the upper strip sees it
    const seam = box(100, 98, 180, 110); // seen whole by both strips (strips 0–128 and 72–200)
    const seamAgain = box(101, 98, 181, 111);
    const other = box(10, 20, 90, 34);
    const merged = mergeStripBoxes([
      { box: cut, edgeDistance: stripEdgeDistance(cut.quad, top!) },
      { box: seam, edgeDistance: stripEdgeDistance(seam.quad, top!) },
      { box: other, edgeDistance: stripEdgeDistance(other.quad, top!) },
      { box: whole, edgeDistance: stripEdgeDistance(whole.quad, bottom!) },
      { box: seamAgain, edgeDistance: stripEdgeDistance(seamAgain.quad, bottom!) },
    ]);
    // The lower strip sees the seam line farther from its edge (26 vs 18 rows).
    expect(merged).toEqual([other, seamAgain, whole]);
  });

  it('detTensorData of a strip equals the same rows of the whole tensor', () => {
    const img = createRaster(8, 8);
    for (let i = 0; i < 64; i++) img.data.set([i * 3, i * 2, i, 255], i * 4);
    const whole = detTensorData(img, 8, 8);
    const strip = detTensorData(img, 8, 8, 2, 4);
    for (let ch = 0; ch < 3; ch++) {
      expect([...strip.subarray(ch * 32, ch * 32 + 32)]).toEqual([...whole.subarray(ch * 64 + 16, ch * 64 + 48)]);
    }
    expect(() => detTensorData(img, 8, 8, 6, 4)).toThrow(RangeError);
  });
});
