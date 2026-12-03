import { describe, expect, it } from 'vitest';
import { createRaster } from '../preprocess/image.ts';
import { convexHull, dbPostprocess, DEFAULT_DB_OPTIONS, detInputSize, detTensorData, minAreaRect, rectCorners, scaleBoxes } from './paddle-det.ts';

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
    expect(detInputSize(1000, 1500, 2400)).toEqual({ width: 992, height: 1504 });
    expect(detInputSize(1200, 4800, 2400)).toEqual({ width: 608, height: 2400 });
    expect(detInputSize(10, 10, 2400)).toEqual({ width: 32, height: 32 });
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
