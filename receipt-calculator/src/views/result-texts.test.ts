import { describe, expect, it } from 'vitest';
import { calculationFromDraft, markRowChecked } from '../state/calculation.ts';
import { summarize } from '../state/summary.ts';
import { draft, draftRow } from '../state/test-helpers.ts';
import { extraLines, resumeText, rowDetail, rowName, rowsText, totalText } from './result-texts.ts';

function sample(printedTotalCents: number | null) {
  return calculationFromDraft(
    draft(
      [
        draftRow({ name: 'OMENA', quantity: 0.456, unit: 'kg', unitPriceCents: 199, totalCents: 91, flags: ['low-confidence'] }),
        draftRow({ name: 'MEHU', totalCents: 249, depositCents: 10, discountCents: -50 }),
        draftRow({ type: 'bottle-return', name: 'PALAUTUS', totalCents: -15 }),
        draftRow({ name: '', totalCents: 100 }),
      ],
      { groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -20 }], purchaseDiscountCents: -5, printedTotalCents, chain: 'Testikauppa' },
    ),
    'image',
    new Date('2026-12-02T10:05:00Z'),
  );
}

describe('result texts', () => {
  it('describes each row with what to check', () => {
    const calc = sample(400);
    expect(calc.rows.map(rowDetail)).toEqual([
      '0,456 kg × 1,99 € · Tarkista: tunnistus epävarma',
      'alennus -0,50 € · pantti 0,10 €',
      'pullonpalautus',
      'Tarkista: nimi puuttuu',
    ]);
    expect(rowName(calc.rows[3]!)).toBe('(nimetön rivi)');
    expect(rowDetail(markRowChecked(calc, 'r1').rows[0]!)).toBe('0,456 kg × 1,99 €');
  });

  it('counts rows and rows to check', () => {
    const calc = sample(400);
    expect(rowsText(calc, summarize(calc))).toBe('Testikauppa: 4 ostosriviä. 2 riviä kannattaa tarkistaa.');
  });

  it('shows the difference to the printed total without changing anything (A5)', () => {
    // Rows 91 + 249 − 15 + 100 = 425, group −20, purchase −5 → 400.
    expect(totalText(summarize(sample(400)))).toBe('Yhteensä 4,00 € – täsmää kuitin loppusummaan.');
    expect(totalText(summarize(sample(450)))).toBe('Rivit yhteensä 4,00 €, kuitin loppusumma 4,50 €. Erotus -0,50 €: jokin rivi puuttuu tai on luettu väärin.');
    expect(totalText(summarize(sample(390)))).toContain('Erotus +0,10 €');
    expect(totalText(summarize(sample(null)))).toBe('Rivit yhteensä 4,00 €. Kuitin loppusummaa ei löytynyt.');
  });

  it('lists the discounts that are not on a row', () => {
    expect(extraLines(sample(400))).toEqual(['Ryhmäalennus -0,20 € (2 riviä)', 'Koko ostoksen alennus -0,05 €']);
  });

  it('offers to continue with the time it was read', () => {
    const calc = sample(400);
    expect(resumeText(calc, summarize(calc))).toMatch(/^Edellinen kuitti luettu .+: 4 riviä, yhteensä 4,00 €\. Se säilyy 24 tuntia lukemisesta\.$/);
  });
});
