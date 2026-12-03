import { describe, expect, it } from 'vitest';
import type { TextBox } from '../types.ts';
import { buildLines, findPriceColumn, MAX_TEXT_BOXES } from './lines.ts';

function box(text: string, left: number, top: number, width: number, height = 10, confidence = 1): TextBox {
  return {
    text,
    quad: [
      { x: left, y: top },
      { x: left + width, y: top },
      { x: left + width, y: top + height },
      { x: left, y: top + height },
    ],
    confidence,
    source: 'M1',
  };
}

describe('buildLines', () => {
  it('groups boxes by vertical position and orders them left to right', () => {
    const boxes = [
      box('2,77', 150, 21, 20),
      box('LEIPÄ', 10, 20, 30),
      box('MAITO', 10, 5, 30),
      box('1,37', 150, 4, 20, 10, 0.7),
    ];
    const lines = buildLines(boxes);
    expect(lines.map((l) => l.text)).toEqual(['MAITO 1,37', 'LEIPÄ 2,77']);
    expect(lines[0]!.boxIndexes).toEqual([2, 3]);
    expect(lines[0]!.confidence).toBe(0.7);
    expect(lines[1]!.tokens.map((t) => t.box)).toEqual([1, 0]);
  });

  it('keeps lines apart when they are more than half a median height apart', () => {
    const lines = buildLines([box('A', 0, 0, 10), box('B', 50, 6, 10), box('C', 0, 12, 10)]);
    expect(lines.map((l) => l.text)).toEqual(['A', 'B', 'C']);
  });

  it('spreads token positions over a multi-word box', () => {
    const [line] = buildLines([box('AB CD', 0, 0, 50)]);
    expect(line!.tokens).toEqual([
      { text: 'AB', left: 0, right: 20, box: 0 },
      { text: 'CD', left: 30, right: 50, box: 0 },
    ]);
  });

  it('rejects more boxes than the input limit', () => {
    const many: TextBox[] = Array.from({ length: MAX_TEXT_BOXES + 1 }, () => ({ text: 'A', quad: null, confidence: 1, source: 'M4' }));
    expect(() => buildLines(many)).toThrow(RangeError);
  });

  it('keeps pasted lines in order without positions', () => {
    const boxes: TextBox[] = ['B 1,30', '', 'A 2,30'].map((text) => ({ text, quad: null, confidence: 1, source: 'M4' }));
    const lines = buildLines(boxes);
    expect(lines.map((l) => [l.text, l.top, l.boxIndexes])).toEqual([
      ['B 1,30', null, [0]],
      ['A 2,30', null, [2]],
    ]);
  });
});

describe('findPriceColumn', () => {
  const priceAtEnd = (line: { tokens: { text: string }[] }): number =>
    /\d,\d\d$/.test(line.tokens.at(-1)?.text ?? '') ? line.tokens.length - 1 : -1;

  it('finds the right edge most prices share', () => {
    const lines = buildLines([
      box('A', 0, 0, 10), box('1,30', 100, 0, 40),
      box('B', 0, 20, 10), box('12,40', 90, 20, 50),
      box('C 3,60', 0, 40, 60),
    ]);
    expect(findPriceColumn(lines, priceAtEnd)).toEqual({ right: 140, tolerance: 10 });
  });

  it('prefers the larger cluster, then the rightmost one, on many lines', () => {
    const boxes: TextBox[] = [];
    for (let i = 0; i < 3000; i++) boxes.push(box('X', 0, i * 20, 10), box('1,30', i % 3 === 0 ? 60 : 100, i * 20, 40));
    expect(findPriceColumn(buildLines(boxes), priceAtEnd)).toEqual({ right: 140, tolerance: 10 });
    const tie = buildLines([box('A 1,30', 0, 0, 60), box('B 1,30', 0, 20, 60), box('C 1,30', 40, 40, 60), box('D 1,30', 40, 60, 60)]);
    expect(findPriceColumn(tie, priceAtEnd)?.right).toBe(100);
  });

  it('needs two prices and positions', () => {
    expect(findPriceColumn(buildLines([box('A 1,30', 0, 0, 60)]), priceAtEnd)).toBeNull();
    const pasted: TextBox[] = [{ text: 'A 1,30', quad: null, confidence: 1, source: 'M4' }];
    expect(findPriceColumn(buildLines(pasted), priceAtEnd)).toBeNull();
  });
});
