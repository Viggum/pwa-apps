/**
 * Parsing what the user types into amounts (VR-06). Euros become integer cents with
 * string arithmetic only, never through a float (A5). No DOM, so it can be tested in Node.
 */
import { MAX_ABS_CENTS, MAX_QUANTITY } from '../state/calculation.ts';

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** Removes spaces (also no-break and thin spaces), a euro sign and turns the minus sign into "-". */
function clean(text: string): string {
  return text.replace(/[\s  €]/g, '').replace(/[−–]/g, '-');
}

/**
 * "1,99" → 199, "-0,5" → -50, "2" → 200, "1.99" → 199. At most two decimals.
 * Empty text gives null (the caller decides whether that is allowed).
 */
export function parseEuroCents(text: string): Parsed<number | null> {
  const value = clean(text);
  if (value === '') return { ok: true, value: null };
  const match = /^([+-]?)(\d{1,7})(?:[.,](\d{0,2}))?$/.exec(value);
  if (!match) return { ok: false, error: 'Anna summa euroina, esim. 1,99.' };
  const [, sign, whole, fraction = ''] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (cents > MAX_ABS_CENTS) return { ok: false, error: 'Summa on liian suuri.' };
  return { ok: true, value: sign === '-' && cents !== 0 ? -cents : cents };
}

/** "2" → 2, "0,456" → 0.456. Positive, at most three decimals (grams). Empty gives null. */
export function parseQuantity(text: string): Parsed<number | null> {
  const value = clean(text);
  if (value === '') return { ok: true, value: null };
  const match = /^(\d{1,5})(?:[.,](\d{0,3}))?$/.exec(value);
  if (!match) return { ok: false, error: 'Anna määrä numerona, esim. 2 tai 0,456.' };
  const quantity = Number(`${match[1]}.${match[2] || '0'}`);
  if (quantity <= 0) return { ok: false, error: 'Määrän on oltava suurempi kuin nolla.' };
  if (quantity > MAX_QUANTITY) return { ok: false, error: 'Määrä on liian suuri.' };
  return { ok: true, value: quantity };
}

/** Cents as the user would type them: 199 → "1,99", -50 → "-0,50", null → "". */
export function centsInput(cents: number | null): string {
  if (cents === null) return '';
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function quantityInput(quantity: number | null): string {
  return quantity === null ? '' : String(quantity).replace('.', ',');
}
