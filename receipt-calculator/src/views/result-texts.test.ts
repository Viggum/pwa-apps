import { describe, expect, it } from 'vitest';
import { calculationFromDraft, markRowChecked } from '../state/calculation.ts';
import { summarize } from '../state/summary.ts';
import { draft, draftRow } from '../state/test-helpers.ts';
import { groupLine, issueText, nextIssueRow, resumeText, rowDetail, rowName, summaryView } from './result-texts.ts';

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

  it('shows the difference to the printed total without changing anything (A5, VR-08)', () => {
    // Rows 91 + 249 − 15 + 100 = 425, group −20, purchase −5 → 400.
    expect(summaryView(summarize(sample(400)))).toMatchObject({ rows: '4,00 €', printed: '4,00 €', difference: '0,00 €', state: 'ok' });
    expect(summaryView(summarize(sample(450)))).toMatchObject({ difference: '-0,50 €', state: 'off', note: expect.stringContaining('puuttuu') });
    expect(summaryView(summarize(sample(390)))).toMatchObject({ difference: '+0,10 €', state: 'off', note: expect.stringContaining('liikaa') });
    expect(summaryView(summarize(sample(null)))).toMatchObject({ printed: 'ei tiedossa', state: 'unknown' });
    expect(sample(450).rows.map((r) => r.totalCents)).toEqual([91, 249, -15, 100]);
  });

  it('goes through the rows to check once each, in receipt order', () => {
    const calc = sample(400);
    const seen = new Set<string>();
    const order: string[] = [];
    for (let row = nextIssueRow(calc, seen); row !== null; row = nextIssueRow(calc, seen)) {
      order.push(row.id);
      seen.add(row.id);
    }
    expect(order).toEqual(['r1', 'r4']);
    expect(issueText(calc.rows[0]!)).toBe('Tarkista: tunnistus epävarma.');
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
