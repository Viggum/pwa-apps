/**
 * M4: text pasted from Apple Live Text -> TextBox[] (IMPLEMENTATION_PLAN B2). One box per
 * non-empty line, in the pasted order, without positions. The text is untrusted input
 * (TS-02): it is only ever handled as data.
 */
import type { TextBox } from '../types.ts';

/** Longer input is rejected; a receipt is a few kilobytes of text. */
export const MAX_PASTED_TEXT_LENGTH = 100_000;

/** Live Text gives no confidence values; pasted lines count as read correctly. */
export const PASTED_TEXT_CONFIDENCE = 1;

/** Zero-width characters and the byte order mark. */
const INVISIBLE = new RegExp(`[${String.fromCodePoint(0x200b)}-${String.fromCodePoint(0x200d)}${String.fromCodePoint(0xfeff)}]`, 'gu');
/** CRLF, CR, LF, line separator, paragraph separator. */
const LINE_BREAK = new RegExp(`\r\n|[\r\n${String.fromCodePoint(0x2028)}${String.fromCodePoint(0x2029)}]`, 'u');

export function pastedTextToBoxes(text: string): TextBox[] {
  if (text.length > MAX_PASTED_TEXT_LENGTH) {
    throw new RangeError(`Pasted text is longer than ${MAX_PASTED_TEXT_LENGTH} characters.`);
  }
  return text
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .split(LINE_BREAK)
    .map((line) => line.replace(/\s+/gu, ' ').trim())
    .filter((line) => line !== '')
    .map((line) => ({ text: line, quad: null, confidence: PASTED_TEXT_CONFIDENCE, source: 'M4' as const }));
}
