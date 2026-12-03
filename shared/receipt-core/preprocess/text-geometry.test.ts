import { describe, expect, it } from 'vitest';
import type { Quad } from '../types.ts';
import { estimateSkewDegrees, rotatePoint, rotateQuad, textArea } from './text-geometry.ts';

/** A line box from (x, y), `length` long and `height` tall, turned by `degrees`. */
function line(x: number, y: number, length: number, height: number, degrees: number): Quad {
  const r = (degrees * Math.PI) / 180;
  const u = { x: Math.cos(r), y: Math.sin(r) };
  const v = { x: -u.y, y: u.x };
  const at = (s: number, t: number) => ({ x: x + s * u.x + t * v.x, y: y + s * u.y + t * v.y });
  return [at(0, 0), at(length, 0), at(length, height), at(0, height)];
}

describe('estimateSkewDegrees', () => {
  it('takes the median angle of long boxes', () => {
    const quads = [line(0, 0, 100, 10, 2), line(0, 20, 100, 10, 2.5), line(0, 40, 100, 10, 1.5), line(0, 60, 10, 10, 30)];
    expect(estimateSkewDegrees(quads)).toBeCloseTo(2, 6);
  });

  it('ignores the corner order and steep boxes; 0 with too few boxes', () => {
    const reversed = (q: Quad): Quad => [q[2], q[3], q[0], q[1]];
    const quads = [reversed(line(0, 0, 100, 10, -1)), line(0, 20, 100, 10, -1), line(0, 40, 100, 10, -1), line(0, 60, 100, 10, 45)];
    expect(estimateSkewDegrees(quads)).toBeCloseTo(-1, 6);
    expect(estimateSkewDegrees(quads.slice(0, 2))).toBe(0);
  });
});

describe('rotation of coordinates', () => {
  it('rotatePoint by 90° matches the rotated canvas', () => {
    // 4 × 2 image turned clockwise becomes 2 × 4; its top-left corner goes to the top-right.
    const p = rotatePoint({ x: 0, y: 0 }, 90, 4, 2);
    expect(p.x).toBeCloseTo(2, 9);
    expect(p.y).toBeCloseTo(0, 9);
  });

  it('turning a skewed line by minus its angle makes it level', () => {
    const q = rotateQuad(line(10, 50, 100, 10, 3), -3, 200, 200);
    expect(q[1].y - q[0].y).toBeCloseTo(0, 9);
  });
});

describe('textArea', () => {
  it('grows the bounds by the margin and clips to the image', () => {
    const quads = [line(50, 40, 100, 10, 0), line(60, 60, 50, 10, 0)];
    expect(textArea(quads, 300, 200, 2)).toEqual({ x: 30, y: 20, width: 140, height: 70 });
    expect(textArea([line(0, 0, 100, 10, 0)], 100, 100, 2)).toEqual({ x: 0, y: 0, width: 100, height: 30 });
    expect(textArea([], 100, 100, 2)).toBeNull();
  });
});
