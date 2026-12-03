import { describe, expect, it } from 'vitest';
import { MAX_PASTED_TEXT_LENGTH, pastedTextToBoxes } from './pasted-text.ts';

describe('pastedTextToBoxes', () => {
  it('makes one position-less box per non-empty line', () => {
    const boxes = pastedTextToBoxes('Maito  1,37\r\n\r\n  Leipä\t2,77 \rYHTEENSÄ 4,14\n');
    expect(boxes).toEqual([
      { text: 'Maito 1,37', quad: null, confidence: 1, source: 'M4' },
      { text: 'Leipä 2,77', quad: null, confidence: 1, source: 'M4' },
      { text: 'YHTEENSÄ 4,14', quad: null, confidence: 1, source: 'M4' },
    ]);
  });

  it('normalises Unicode, drops invisible characters and splits on line separators', () => {
    const zeroWidth = String.fromCodePoint(0x200b);
    const bom = String.fromCodePoint(0xfeff);
    const lineSeparator = String.fromCodePoint(0x2028);
    const decomposedA = `A${String.fromCodePoint(0x308)}`; // A + combining diaeresis
    const boxes = pastedTextToBoxes(`${bom}YHTEENS${decomposedA}${zeroWidth}${lineSeparator}Leip${String.fromCodePoint(0xe4)} 1,30`);
    expect(boxes.map((b) => b.text)).toEqual([`YHTEENS${String.fromCodePoint(0xc4)}`, `Leip${String.fromCodePoint(0xe4)} 1,30`]);
  });

  it('keeps markup as plain text (TS-02)', () => {
    expect(pastedTextToBoxes('<img src=x onerror=alert(1)> 1,30')[0]!.text).toBe('<img src=x onerror=alert(1)> 1,30');
  });

  it('rejects overly long input', () => {
    expect(() => pastedTextToBoxes('a'.repeat(MAX_PASTED_TEXT_LENGTH + 1))).toThrow(RangeError);
  });
});
