import { describe, expect, it } from 'vitest';
import type { Quad } from '../types.ts';
import { createRaster } from '../preprocess/image.ts';
import { classFilter, cropGeometry, ctcClasses, ctcDecode, RECEIPT_CHARSET, fillRecTensor, parseCharacterDict, recContentWidth, REC_HEIGHT } from './paddle-rec.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Quad => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe('parseCharacterDict', () => {
  it('reads plain and quoted list items of character_dict only', () => {
    const yaml = [
      'PostProcess:',
      '  name: CTCLabelDecode',
      '  character_dict:',
      "  - '0'",
      '  - A',
      "  - ''''",
      '  - "#"',
      '  - ä',
      'Other:',
      '  - x',
    ].join('\n');
    expect(parseCharacterDict(yaml)).toEqual(['0', 'A', "'", '#', 'ä']);
  });

  it('throws when the list is missing or empty', () => {
    expect(() => parseCharacterDict('a: 1')).toThrow(/not found/);
    expect(() => parseCharacterDict('character_dict:\nnext: 1')).toThrow(/empty/);
  });
});

describe('ctcDecode', () => {
  it('merges repeats, drops blanks and averages the kept probabilities', () => {
    const classes = ctcClasses(['a', 'b']); // ['', 'a', 'b', ' ']
    // Steps: a a blank a b space b
    const best = [1, 1, 0, 1, 2, 3, 2];
    const probs = new Float32Array(best.length * classes.length);
    best.forEach((c, t) => {
      probs[t * classes.length + c] = 0.8;
    });
    probs[0 * classes.length + 1] = 0.6;
    const out = ctcDecode(probs, 0, best.length, classes);
    expect(out.text).toBe('aab b');
    expect(out.confidence).toBeCloseTo((0.6 + 0.8 + 0.8 + 0.8 + 0.8) / 5, 5);
    expect(out.minCharConfidence).toBeCloseTo(0.6, 5);
  });

  it('gives empty text with confidence 0 for all blanks and honours the offset', () => {
    const classes = ctcClasses(['a']);
    const probs = new Float32Array([0, 0, 0, 0, 0.9, 0.1, 0, 0]);
    expect(ctcDecode(probs, 4, 1, classes)).toEqual({ text: '', confidence: 0, minCharConfidence: 0 });
    expect(ctcDecode(probs, 0, 1, classes)).toEqual({ text: '', confidence: 0, minCharConfidence: 0 });
  });
});

describe('cropGeometry and recContentWidth', () => {

  it('keeps horizontal boxes and scales the width to 48 px height', () => {
    const g = cropGeometry(rect(10, 20, 110, 44), true);
    expect([g.width, g.height, g.origin]).toEqual([100, 24, { x: 10, y: 20 }]);
    expect(recContentWidth(g)).toBe(200);
  });

  it('keeps tall boxes upright unless the vertical-text rule is on', () => {
    expect(cropGeometry(rect(0, 0, 10, 40), false)).toMatchObject({ width: 10, height: 40, origin: { x: 0, y: 0 } });
  });

  it('turns tall boxes 90° with the vertical-text rule', () => {
    const g = cropGeometry(rect(0, 0, 10, 40), true);
    expect([g.width, g.height]).toEqual([40, 10]);
    expect(g.origin).toEqual({ x: 10, y: 0 });
    expect(g.along).toEqual({ x: 0, y: 40 });
    expect(g.across).toEqual({ x: -10, y: 0 });
  });
});

describe('fillRecTensor', () => {
  it('writes normalised BGR into its batch slot and leaves the padding zero', () => {
    const img = createRaster(20, 10);
    for (let i = 0; i < 200; i++) img.data.set([255, 0, 0, 255], i * 4); // red
    const g = cropGeometry(rect(0, 0, 20, 10), true); // content width 96
    const width = 120;
    const plane = REC_HEIGHT * width;
    const t = new Float32Array(2 * 3 * plane);
    fillRecTensor(img, g, t, 1, width);
    const base = 3 * plane;
    expect(t[base + 0]).toBeCloseTo(-1); // B
    expect(t[base + plane]).toBeCloseTo(-1); // G
    expect(t[base + 2 * plane]).toBeCloseTo(1); // R
    expect(t[base + 95]).toBeCloseTo(-1);
    expect(t[base + 96]).toBe(0); // padding
    expect(t.subarray(0, base).every((v) => v === 0)).toBe(true); // slot 0 untouched
  });
});

describe('charset restriction', () => {
  /** One step per entry: class probabilities given as [class index, probability] pairs. */
  function decode(classes: string[], steps: [number, number][][], charset: string | null) {
    const probs = new Float32Array(steps.length * classes.length);
    steps.forEach((step, t) => step.forEach(([c, p]) => (probs[t * classes.length + c] = p)));
    return ctcDecode(probs, 0, steps.length, classes, charset === null ? null : classFilter(classes, charset));
  }

  it('reads a foreign accented letter as the allowed letter with a mark on the same base', () => {
    const classes = ctcClasses(['a', 'ã', 'ä', 'å', 'x']); // ['', a, ã, ä, å, x, ' ']
    // ã wins, then plain a, then ä: the mark was seen, so ä (not a) is read.
    const step: [number, number][] = [[2, 0.5], [1, 0.3], [3, 0.15], [4, 0.05]];
    expect(decode(classes, [step], null).text).toBe('ã');
    const out = decode(classes, [step], 'aäåx');
    expect(out.text).toBe('ä');
    expect(out.confidence).toBeCloseTo(0.15, 5);
  });

  it('falls back to the best allowed character otherwise, never to the blank', () => {
    const classes = ctcClasses(['o', 'ø', '•', 'x']); // ['', o, ø, •, x, ' ']
    expect(decode(classes, [[[3, 0.6], [0, 0.3], [4, 0.1]]], 'ox').text).toBe('x');
    expect(decode(classes, [[[2, 0.7], [1, 0.2], [0, 0.1]]], 'ox').text).toBe('o'); // ø has no mark in NFD
  });

  it('keeps allowed text unchanged and merges substituted repeats', () => {
    const classes = ctcClasses(['a', 'ã', 'ä']);
    expect(decode(classes, [[[1, 0.9]], [[2, 0.6], [3, 0.3]], [[2, 0.6], [3, 0.3]], [[1, 0.9]]], 'aä').text).toBe('aäa');
  });

  it('reads nothing when no character is allowed', () => {
    const classes = ctcClasses(['ã']);
    expect(decode(classes, [[[1, 0.9]]], '').text).toBe('');
  });

  it('allows Finnish, Swedish and English receipt characters only', () => {
    for (const c of 'AZaz09ÅÄÖåäöŠšŽžÉéÜüàÀ€−×%,.-*/’®') expect(RECEIPT_CHARSET).toContain(c);
    for (const c of 'ãâáõôñçøß•·—²µ') expect(RECEIPT_CHARSET).not.toContain(c);
  });
});
