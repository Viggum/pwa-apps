/**
 * From CTC decoding to the parser: the charset restriction must keep the characters the
 * parser needs, e.g. "à" in a quantity line (invented values and logits).
 */
import { describe, expect, it } from 'vitest';
import type { TextBox } from '../types.ts';
import { draftFromBoxes } from '../parser/recognize.ts';
import { classFilter, ctcClasses, ctcDecode, RECEIPT_CHARSET } from './paddle-rec.ts';

const DICTIONARY = [...new Set('KUVITELTU MEHU YHTEENSÄ 0123456789,KPLàäåãÅÃÀ'.replace(/ /g, ''))];
const CLASSES = ctcClasses(DICTIONARY);

/**
 * Logits of one text: each character on its own step with probability 0.9, a blank step
 * after it. `doubts` replaces a character's step by the given [class, probability] pairs.
 */
function logits(text: string, doubts: Record<string, [string, number][]> = {}): Float32Array {
  const n = CLASSES.length;
  const probs = new Float32Array(text.length * 2 * n);
  [...text].forEach((ch, i) => {
    const row = 2 * i * n;
    for (const [c, p] of doubts[ch] ?? [[ch, 0.9]]) probs[row + CLASSES.indexOf(c)] = p;
    probs[row + n] = 0.9; // blank
  });
  return probs;
}

const filter = classFilter(CLASSES, RECEIPT_CHARSET);
const read = (text: string, doubts: Record<string, [string, number][]> = {}): string =>
  ctcDecode(logits(text, doubts), 0, text.length * 2, CLASSES, filter).text;

function box(text: string, left: number, row: number): TextBox {
  const right = left + text.length * 6;
  const top = row * 12;
  return {
    text,
    quad: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: top + 10 }, { x: left, y: top + 10 }],
    confidence: 0.95,
    source: 'M1',
  };
}

describe('charset restriction to parser', () => {
  it('keeps "à" of a quantity line, so the quantity is read and no extra row appears', () => {
    // The model is unsure between à and ä; à wins and is allowed.
    const quantity = read('2 KPL à 1,04', { à: [['à', 0.6], ['ä', 0.3]] });
    expect(quantity).toBe('2 KPL à 1,04');
    const d = draftFromBoxes([
      box(read('KUVITELTU MEHU'), 0, 0),
      box(read('2,08'), 156, 0),
      box(quantity, 0, 1),
      box(read('YHTEENSÄ'), 0, 2),
      box(read('2,08'), 156, 2),
    ]);
    expect(d.rows.map((r) => [r.name, r.quantity, r.unit, r.unitPriceCents, r.totalCents])).toEqual([['KUVITELTU MEHU', 2, 'pcs', 104, 208]]);
  });

  it('still reads a foreign look-alike of Ä as Ä, not as À', () => {
    // Ã wins; of the allowed letters À is more probable than Ä, but À is no substitute.
    expect(read('YHTEENSÃ', { Ã: [['Ã', 0.6], ['À', 0.2], ['Ä', 0.08], ['Å', 0.02]] })).toBe('YHTEENSÄ');
  });
});
