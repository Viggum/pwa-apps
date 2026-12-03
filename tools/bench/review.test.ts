import { describe, expect, it } from 'vitest';
import type { Answer } from './answer.ts';
import { escapeCell, formatCents, groupShareTexts, renderReviewPage } from './review.ts';

const answer: Answer = {
  schemaVersion: 1,
  id: 'r99',
  file: 'receipts/sample photo.jpeg',
  set: 'dev',
  tags: ['photo'],
  verified: false,
  notes: ['TARKISTA: rivin 1 hinta haalistunut', 'tiedoksi'],
  chain: 'Kauppa',
  rows: [
    { type: 'item', name: 'Tuote A', quantity: null, unit: null, unitPriceCents: null, discountCents: 0, depositCents: 0, totalCents: 349 },
    { type: 'item', name: 'Juoma | <b>x</b>', quantity: 2, unit: 'pcs', unitPriceCents: 95, discountCents: 0, depositCents: 30, totalCents: 220 },
    { type: 'bottle-return', name: 'Palautus', quantity: null, unit: null, unitPriceCents: null, discountCents: 0, depositCents: 0, totalCents: -15 },
  ],
  groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -50 }],
  purchaseDiscountCents: -4,
  printedTotalCents: 499,
};

describe('groupShareTexts', () => {
  it('shows each group row share, exact or rounded with ≈', () => {
    // −50 over 349 and 220 (A = 569): −30,66… and −19,33…
    const shares = groupShareTexts(answer);
    expect(shares.get(0)).toBe('≈ −0,31');
    expect(shares.get(1)).toBe('≈ −0,19');
    expect(shares.has(2)).toBe(false);
  });

  it('shows an exact share without ≈', () => {
    const even = { ...answer, rows: [answer.rows[1]!, answer.rows[1]!], groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -100 }] };
    expect(groupShareTexts(even).get(0)).toBe('−0,50');
  });
});

describe('formatCents', () => {
  it.each([
    [349, '3,49'],
    [5, '0,05'],
    [-15, '−0,15'],
    [0, '0,00'],
    [-100, '−1,00'],
    [null, '–'],
  ])('%s → %s', (cents, text) => expect(formatCents(cents)).toBe(text));
});

describe('renderReviewPage', () => {
  const page = renderReviewPage(answer);

  it('shows rows, sums and the check result', () => {
    expect(page).toContain('| 1 | tuote | Juoma \\| &lt;b&gt;x&lt;/b&gt; | 2 kpl | 0,95 |  | 0,30 | 2,20 | ≈ −0,19 |');
    expect(page).toContain('| Rivit yhteensä | 5,54 |');
    expect(page).toContain('| Ryhmäalennus riveille 0, 1 | −0,50 |');
    expect(page).toContain('| **Laskettu loppusumma** | **5,00** |');
    expect(page).toContain('| ⚠️ Erotus | 0,01 |');
  });

  it('marks notes to check and links the receipt and the answer file', () => {
    expect(page).toContain('- ⚠️ TARKISTA: rivin 1 hinta haalistunut');
    expect(page).toContain('![Kuitti](<../receipts/sample photo.jpeg>)');
    expect(page).toContain('[answers/r99.json](../answers/r99.json)');
  });

  it('links a PDF instead of embedding it and has no difference row when the sums match', () => {
    const pdfPage = renderReviewPage({ ...answer, file: 'receipts/k.pdf', printedTotalCents: 500 });
    expect(pdfPage).toContain('[Avaa PDF](<../receipts/k.pdf>)');
    expect(pdfPage).not.toContain('Erotus');
  });

  it('escapes receipt text so it cannot become HTML or break the table', () => {
    expect(escapeCell('a|b<script>')).toBe('a\\|b&lt;script&gt;');
  });

  it('turns line breaks into spaces', () => {
    expect(escapeCell('rivi 1\r\nrivi 2\nrivi 3')).toBe('rivi 1 rivi 2 rivi 3');
  });

  it.each([
    ['![x](https://example.com/a.png)', '\\!\\[x\\]\\(https://example\\.com/a\\.png\\)'],
    ['[linkki](http://x)', '\\[linkki\\]\\(http://x\\)'],
    ['*lihava* _kursiivi_ `koodi`', '\\*lihava\\* \\_kursiivi\\_ \\`koodi\\`'],
    ['# otsikko', '\\# otsikko'],
    ['&lt;b&gt;', '\\&lt;b\\&gt;'],
  ])('neutralises Markdown in %s', (input, output) => {
    expect(escapeCell(input)).toBe(output);
  });
});
