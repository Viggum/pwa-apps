import { describe, expect, it } from 'vitest';
import { addRow, calculationFromDraft, emptyCalculation, markRowChecked, setPurchaseDiscount, setShare, type Calculation, type Share } from '../state/calculation.ts';
import { summarize } from '../state/summary.ts';
import { draft, draftRow } from '../state/test-helpers.ts';
import { groupLine, issueCountText, issueText, resultView, resumeText, rowDetail, rowName, summaryView } from './result-texts.ts';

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
  it('describes each row briefly, without what to check (that is the mark and the editor)', () => {
    const calc = sample(400);
    expect(calc.rows.map(rowDetail)).toEqual(['0,456 kg × 1,99 €', 'alennus -0,50 € · pantti 0,10 €', 'pullonpalautus', '']);
    expect(rowName(calc.rows[3]!)).toBe('(nimetön rivi)');
  });

  it('counts the rows to check next to the heading (VR-08)', () => {
    const calc = sample(400);
    expect(issueCountText(summarize(calc).rowsWithIssues)).toBe('2 tarkistettavaa');
    expect(issueCountText(summarize(markRowChecked(calc, 'r1')).rowsWithIssues)).toBe('1 tarkistettava');
    expect(issueCountText(0)).toBe('');
  });

  it('shows the difference to the printed total without changing anything (A5, VR-08)', () => {
    // Rows 91 + 249 − 15 + 100 = 425, group −20, purchase −5 → 400.
    expect(summaryView(summarize(sample(400)))).toMatchObject({ rows: '4,00 €', printed: '4,00 €', difference: '0,00 €', state: 'ok', note: '' });
    expect(summaryView(summarize(sample(450)))).toMatchObject({ difference: '-0,50 €', state: 'off', note: expect.stringContaining('puuttuu') });
    expect(summaryView(summarize(sample(390)))).toMatchObject({ difference: '+0,10 €', state: 'off', note: expect.stringContaining('liikaa') });
    expect(summaryView(summarize(sample(null)))).toMatchObject({ printed: 'ei tiedossa', state: 'unknown' });
    expect(sample(450).rows.map((r) => r.totalCents)).toEqual([91, 249, -15, 100]);
  });

  it('tells in the editor why a row is marked', () => {
    const calc = sample(400);
    expect(issueText(calc.rows[0]!)).toBe('Tarkista: tunnistus epävarma.');
    expect(issueText(calc.rows[3]!)).toBe('Tarkista: nimi puuttuu.');
    expect(issueText(calc.rows[1]!)).toBe('');
  });

  it('names the rows of a group discount', () => {
    const calc = sample(400);
    expect(groupLine(calc, calc.groupDiscounts[0]!.rowIds)).toBe('koskee rivejä: OMENA, MEHU');
  });

  it('offers to continue with the time it was read', () => {
    const calc = sample(400);
    expect(resumeText(calc, summarize(calc))).toMatch(/^Edellinen kuitti luettu .+: 4 riviä, yhteensä 4,00 €\. Se säilyy 24 tuntia lukemisesta\.$/);
  });
});

/** Rows entered by hand: [cents, share, type]. */
function manual(rows: [number, Share, ('item' | 'bottle-return')?][], purchaseDiscountCents = 0): Calculation {
  let calc = emptyCalculation();
  for (const [cents, share, type] of rows) {
    const added = addRow(calc, { name: 'RIVI', totalCents: cents, type });
    calc = setShare(added.calc, added.id, share);
  }
  return setPurchaseDiscount(calc, purchaseDiscountCents);
}

describe('result bar (VR-13, VR-14)', () => {
  it.each<[string, Calculation, string, string]>([
    ['3,49 Kokonaan + 1,99 Puoliksi', manual([[349, 'full'], [199, 'half']]), 'Kaveri maksaa 4,48 €', 'Kuitti 5,48 € · Oma osuus 1,00 €'],
    ['1,99 + 2,00 Puoliksi', manual([[199, 'half'], [200, 'half']]), 'Kaveri maksaa 1,99 €', 'Kuitti 3,99 € · Oma osuus 2,00 €'],
    ['pullonpalautus −0,15 Puoliksi', manual([[-15, 'half', 'bottle-return']]), 'Maksat kaverille 0,08 €', 'Kuitti -0,15 € · Oma osuus -0,07 €'],
    ['5,00 Kokonaan + pullonpalautus −1,20 Kokonaan', manual([[500, 'full'], [-120, 'full', 'bottle-return']]), 'Kaveri maksaa 3,80 €', 'Kuitti 3,80 € · Oma osuus 0,00 €'],
    ['3,33 + 6,67 Poista, alennus −1,00', manual([[333, 'full'], [667, 'none']], -100), 'Kaveri maksaa 2,99 €', 'Kuitti 9,00 € · Oma osuus 6,01 €'],
  ])('%s (A5)', (_label, calc, headline, detail) => {
    expect(resultView(summarize(calc))).toEqual({ headline, detail });
  });

  it('explains instead of showing a wrong amount when the split is impossible', () => {
    expect(resultView(summarize(manual([[100, 'full']], -200)))).toEqual({
      headline: 'Jakoa ei voi laskea',
      detail: 'Koko ostoksen alennus on suurempi kuin tuoterivit. Tarkista alennus.',
    });
  });
});
