/**
 * Parser tests with invented receipts: names, amounts, weights, dates and ids are made up
 * and must not be copied from real receipts (TS-06). `printed` lays out a monospace
 * receipt as positioned boxes, like a PDF text layer or OCR; `pasted` gives
 * position-less lines like Live Text.
 */
import { describe, expect, it } from 'vitest';
import type { DraftRow, ReceiptDraft, TextBox } from '../types.ts';
import { pastedTextToBoxes } from '../engines/pasted-text.ts';
import { draftFromBoxes } from './recognize.ts';

const CHAR = 6;
const LINE = 12;

/** Each text line is a receipt line; runs of 2+ spaces separate boxes. */
function printed(text: string, confidence = 1): TextBox[] {
  const boxes: TextBox[] = [];
  text.split('\n').forEach((line, row) => {
    for (const m of line.matchAll(/\S+(?: \S+)*/g)) {
      const left = m.index * CHAR;
      const right = left + m[0].length * CHAR;
      const top = row * LINE;
      boxes.push({
        text: m[0],
        quad: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: top + 10 }, { x: left, y: top + 10 }],
        confidence,
        source: 'M1',
      });
    }
  });
  return boxes;
}

const pasted = (text: string): TextBox[] => pastedTextToBoxes(text);

type RowSummary = Pick<DraftRow, 'type' | 'name' | 'quantity' | 'unit' | 'unitPriceCents' | 'discountCents' | 'depositCents' | 'totalCents'> & {
  flags?: string[];
};

function rows(draft: ReceiptDraft): RowSummary[] {
  return draft.rows.map(({ type, name, quantity, unit, unitPriceCents, discountCents, depositCents, totalCents, flags }) => ({
    type, name, quantity, unit, unitPriceCents, discountCents, depositCents, totalCents, ...(flags.length > 0 ? { flags } : {}),
  }));
}

const item = (name: string, totalCents: number, extra: Partial<RowSummary> = {}): RowSummary => ({
  type: 'item', name, quantity: null, unit: null, unitPriceCents: null, discountCents: 0, depositCents: 0, totalCents, ...extra,
});

describe('printed receipts (positions)', () => {
  it('reads items, weights, multi-piece rows and deposits; ignores header, VAT and payments', () => {
    const d = draftFromBoxes(printed(`PRISMA ESIMERKKI
Esimerkki Oy
KASSA 7 01.01.2030 10:05
------------------------------
OMENAMEHU 1L              2,36
PORKKANA                  1,58
0,612 KG 2,58 €/KG
VESI 1,5L PULLO           0,87
PANTTI 0,20 EUR PULLO     0,20
SÄMPYLÄ 8KPL              3,14
2 KPL 1,57 €/KPL
------------------------------
YHTEENSÄ                  8,15
VISA Debit:          € 8,15
ALV VEROTON VERO VEROLLINEN
A 10,00% 7,41 0,74        8,15
YHTEENSÄ 7,41 0,74        8,15`));
    expect(rows(d)).toEqual([
      item('OMENAMEHU 1L', 236),
      item('PORKKANA', 158, { quantity: 0.612, unit: 'kg', unitPriceCents: 258 }),
      item('VESI 1,5L PULLO', 107, { depositCents: 20 }),
      item('SÄMPYLÄ 8KPL', 314, { quantity: 2, unit: 'pcs', unitPriceCents: 157 }),
    ]);
    expect(d.printedTotalCents).toBe(815);
    expect(d.chain).toBe('Prisma');
    expect(d.warnings).toEqual([]);
  });

  it('keeps a quantity line under a deposit with the deposit', () => {
    const d = draftFromBoxes(printed(`*K-Market Esimerkki*
ENERGIAJUOMA 0,25L        1,63
Pullopantti 0,20          0,20
   1 KPL      0,20 €/KPL
             ----------
YHTEENSÄ                  1,83`));
    expect(rows(d)).toEqual([item('ENERGIAJUOMA 0,25L', 183, { depositCents: 20 })]);
    expect(d.chain).toBe('K-Market');
  });

  it('attaches discounts (leading or trailing minus) to the item above', () => {
    const d = draftFromBoxes(printed(`HAMMASHARJA               4,26
OMA ETU                   1,13-
KAURAPUURO                4,08 B
  4 x 1,02 EUR
4 kpl 3,50 eurolla       -0,58
YHTEENSÄ                  6,63`));
    expect(rows(d)).toEqual([
      item('HAMMASHARJA', 313, { discountCents: -113 }),
      item('KAURAPUURO', 350, { quantity: 4, unit: 'pcs', unitPriceCents: 102, discountCents: -58 }),
    ]);
    expect(d.warnings).toEqual([]);
  });

  it('records a group discount and attaches later deposits to the cans', () => {
    const d = draftFromBoxes(printed(`ERÄ 2 KPL/4,50 EUR
 JUOMA A 0,25L            2,60
 JUOMA B 0,25L            2,60
ETU                       0,70-
Tölkkipantti 0,10         0,10
   1 KPL      0,10 €/KPL
Tölkkipantti 0,10         0,10
   1 KPL      0,10 €/KPL
YHTEENSÄ                  4,70`));
    expect(rows(d)).toEqual([
      item('JUOMA A 0,25L', 270, { depositCents: 10, flags: ['deposit-not-adjacent'] }),
      item('JUOMA B 0,25L', 270, { depositCents: 10 }),
    ]);
    expect(d.groupDiscounts).toEqual([{ rowIndexes: [0, 1], discountCents: -70 }]);
    expect(d.warnings).toEqual([]);
  });

  it('flags a group discount that does not match its header', () => {
    const d = draftFromBoxes(printed(`ERÄ 2 KPL/4,50 EUR
JUOMA A                   2,60
JUOMA B                   2,60
ETU                       0,65-
YHTEENSÄ                  4,55`));
    expect(d.rows.every((r) => r.flags.includes('group-mismatch'))).toBe(true);
  });

  it('reads bottle returns as their own negative rows', () => {
    const d = draftFromBoxes(printed(`LEIPÄ                     2,77
PULLONPALAUTUS           -0,90
YHTEENSÄ                  1,87`));
    expect(rows(d)).toEqual([item('LEIPÄ', 277), { ...item('PULLONPALAUTUS', -90), type: 'bottle-return' }]);
  });

  it('uses the subtotal when a bonus payment follows it', () => {
    const d = draftFromBoxes(printed(`JOGURTTI                  4,62
Välisumma                 4,62
Bonuskuponki             -1,50
YHTEENSÄ                  3,12
Korttimaksu               3,12`));
    expect(d.purchaseDiscountCents).toBe(0);
    expect(d.printedTotalCents).toBe(462);
    expect(d.warnings).toEqual([]);
  });

  it('reads a whole-purchase discount and the total after it', () => {
    const d = draftFromBoxes(printed(`TUOTE A                  11,20
TUOTE B                   6,30
VÄLISUMMA                17,50
OSTOSALENNUS             -1,75
YHTEENSÄ                 15,75
Korttimaksu              15,75`));
    expect(d.purchaseDiscountCents).toBe(-175);
    expect(d.printedTotalCents).toBe(1575);
    expect(d.warnings).toEqual([]);
  });

  it('uses the unrounded total and reports, never fixes, a difference', () => {
    const d = draftFromBoxes(printed(`TUOTE A                   6,48
YHTEENSÄ                  6,48
PYÖRISTYS                 0,02
Käteinen                  6,50`));
    expect(d.printedTotalCents).toBe(648);
    const wrong = draftFromBoxes(printed(`TUOTE A                   6,47
YHTEENSÄ                  6,48`));
    expect(wrong.rows[0]!.totalCents).toBe(647);
    expect(wrong.warnings).toEqual(['total-difference:-1']);
  });

  it('ignores prices outside the price column', () => {
    const d = draftFromBoxes(printed(`TUOTE A                   1,40
TUOTE B                   2,30
Aukioloaika 9,15
YHTEENSÄ                  3,70`));
    expect(d.rows.map((r) => r.name)).toEqual(['TUOTE A', 'TUOTE B', 'Aukioloaika 9,15']);
    expect(d.rows[2]!.flags).toContain('missing-price');
  });

  it('flags corrected digits', () => {
    const d = draftFromBoxes(printed(`TUOTE A                   2,O4
YHTEENSÄ                  2,04`));
    expect(d.rows[0]!.flags).toEqual(['digit-correction']);
    expect(d.rows[0]!.totalCents).toBe(204);
  });

  it('keeps a discount that finds no item as its own flagged row', () => {
    const d = draftFromBoxes(printed(`ERÄ 2 KPL/4,50 EUR
ETU                       0,70-
TUOTE A                   1,35
YHTEENSÄ                  0,65`));
    expect(rows(d)[0]).toEqual(item('ETU', -70, { discountCents: -70, flags: ['orphan-discount', 'non-positive-item'] }));
    expect(rows(d)[1]).toEqual(item('TUOTE A', 135));
  });

  it('flags low confidence and quantity mismatches', () => {
    const d = draftFromBoxes(printed(`TUOTE A                   2,30
2 KPL 1,20 €/KPL
YHTEENSÄ                  2,30`, 0.45));
    expect(d.rows[0]!.flags).toEqual(expect.arrayContaining(['low-confidence', 'quantity-mismatch']));
  });

  it('warns when no total is found', () => {
    const d = draftFromBoxes(printed('TUOTE A                   2,30'));
    expect(d.warnings).toEqual(['total-not-found']);
    expect(draftFromBoxes([]).warnings).toEqual(['no-rows', 'total-not-found']);
  });
});

describe('pasted text (no positions)', () => {
  it('reads one-line rows with VAT codes, quantity and discount lines', () => {
    const d = draftFromBoxes(pasted(`Esimerkkikauppa
EUR
Kivennäisvesi 1,46 B
Pullopantti 0,20 A
Kaurapuuro 4,08 B
4 x 1,02 EUR
4 kpl 3,50 eurolla -0,58
YHTEENSÄ 5,16
Korttimaksu 5,16`));
    expect(rows(d)).toEqual([
      item('Kivennäisvesi', 166, { depositCents: 20 }),
      item('Kaurapuuro', 350, { quantity: 4, unit: 'pcs', unitPriceCents: 102, discountCents: -58 }),
    ]);
    expect(d.printedTotalCents).toBe(516);
  });

  it('pairs a price on the next line without flagging it', () => {
    const d = draftFromBoxes(pasted(`Kivennäisvesi
1,46 B
Leipä
2,77
YHTEENSÄ
4,23`));
    expect(rows(d)).toEqual([item('Kivennäisvesi', 146), item('Leipä', 277)]);
    expect(d.printedTotalCents).toBe(423);
  });

  it('pairs a separate price column in order and flags the pairs', () => {
    const d = draftFromBoxes(pasted(`Esimerkkikauppa
Kivennäisvesi
Kaurapuuro
4 x 1,02 EUR
Leipä
YHTEENSÄ
1,46 B
4,08 B
2,77
8,31`));
    expect(rows(d)).toEqual([
      item('Kivennäisvesi', 146, { flags: ['reordered'] }),
      item('Kaurapuuro', 408, { quantity: 4, unit: 'pcs', unitPriceCents: 102, flags: ['reordered'] }),
      item('Leipä', 277, { flags: ['reordered'] }),
    ]);
    expect(d.printedTotalCents).toBe(831);
  });

  it('treats "2 x 2,59" as a quantity line, not a price', () => {
    const d = draftFromBoxes(pasted(`Pasta 5,18
2 x 2,59
YHTEENSÄ 5,18`));
    expect(rows(d)).toEqual([item('Pasta', 518, { quantity: 2, unit: 'pcs', unitPriceCents: 259 })]);
  });

  it('flags a name whose price never comes', () => {
    const d = draftFromBoxes(pasted(`Leipä 2,77
Juusto
YHTEENSÄ 2,77`));
    expect(rows(d)).toEqual([item('Leipä', 277), item('Juusto', 0, { flags: ['missing-price'] })]);
  });
});

describe('review fixes (invented values)', () => {
  it('payment words inside the item region do not end it; a priced line starting with one is flagged', () => {
    const d = draftFromBoxes(printed(`KAHVI 500G                5,85
BONUSETU                  0,50-
LAHJAKORTTI              20,00
KEKSI                     1,95
YHTEENSÄ                 27,30
Korttimaksu              27,30`));
    expect(rows(d)).toEqual([
      item('KAHVI 500G', 535, { discountCents: -50 }),
      item('LAHJAKORTTI', 2000, { flags: ['possible-payment'] }),
      item('KEKSI', 195),
    ]);
    expect(d.printedTotalCents).toBe(2730);
    expect(d.warnings).toEqual([]);
  });

  it('flags a discount-worded line without a minus and the item above it, without changing amounts', () => {
    const d = draftFromBoxes(printed(`ESIMERKKIKAUPPA
JUUSTO 400G               4,97
KAMPANJA-ETU              0,83
ETUPAKKAUS KEKSI          2,27
SUKLAA                    1,63
ALENNUS                  -0,37
YHTEENSÄ                  7,67`));
    expect(rows(d)).toEqual([
      item('JUUSTO 400G', 497, { flags: ['unsigned-discount'] }),
      item('KAMPANJA-ETU', 83, { flags: ['unsigned-discount'] }),
      item('ETUPAKKAUS KEKSI', 227),
      item('SUKLAA', 126, { discountCents: -37 }),
    ]);
    // The printed total shows the lost minus: the rows sum to 2 × 0,83 more.
    expect(d.printedTotalCents).toBe(767);
    expect(d.warnings).toEqual(['total-difference:166']);
  });

  it('finds discount words at the end of compounds and avoids look-alike product words', () => {
    const d = draftFromBoxes(printed(`ESIMERKKIKAUPPA
ETUOVIMATTO               8,43
VALKOSIPULI               0,79
SÄÄSTÖPAKKAUS NAPPI       3,17
KAHVI                     4,61
MÄÄRÄALENNUS              0,52
TEE                       2,38
BONUSETU                  0,41
MEHU                      1,96
OSTOSALENNUS              0,64
YHTEENSÄ                 19,77`));
    const flagged = { flags: ['unsigned-discount'] };
    expect(rows(d)).toEqual([
      item('ETUOVIMATTO', 843),
      item('VALKOSIPULI', 79),
      item('SÄÄSTÖPAKKAUS NAPPI', 317),
      item('KAHVI', 461, flagged),
      item('MÄÄRÄALENNUS', 52, flagged),
      item('TEE', 238, flagged),
      item('BONUSETU', 41, flagged),
      item('MEHU', 196, flagged),
      item('OSTOSALENNUS', 64, flagged),
    ]);
    expect(d.purchaseDiscountCents).toBe(0);
    expect(d.warnings).toEqual(['total-difference:314']);
  });

  it('a first row starting with a payment word starts the item region and is flagged', () => {
    const d = draftFromBoxes(pasted(`Esimerkkikauppa
Maksu kortilla tai käteisellä
LAHJAKORTTI 25,00
LEIPÄ 2,66
YHTEENSÄ 27,66
KORTTI 27,66`));
    expect(rows(d)).toEqual([item('LAHJAKORTTI', 2500, { flags: ['possible-payment'] }), item('LEIPÄ', 266)]);
    expect(d.printedTotalCents).toBe(2766);
    expect(d.warnings).toEqual([]);
    const p = draftFromBoxes(printed(`Kortti hyväksytään
LAHJAKORTTI              25,00
LEIPÄ                     2,66
YHTEENSÄ                 27,66`));
    expect(p.rows.map((r) => [r.name, r.flags])).toEqual([['LAHJAKORTTI', ['possible-payment']], ['LEIPÄ', []]]);
  });

  it('flags payment lines read as rows when the total line is missing', () => {
    const d = draftFromBoxes(printed(`KEKSI                     1,95
Korttimaksu               1,95`));
    expect(d.rows.map((r) => r.flags)).toEqual([[], ['possible-payment']]);
    expect(d.warnings).toEqual(['total-not-found']);
  });

  it('flags a group whose header cannot check it', () => {
    const d = draftFromBoxes(printed(`TASAERÄ
JUOMA A                   1,85
JUOMA B                   1,85
LEIPÄ                     2,66
OMA ETU                   0,45-
YHTEENSÄ                  5,91`));
    expect(d.groupDiscounts).toEqual([{ rowIndexes: [0, 1, 2], discountCents: -45 }]);
    expect(d.rows.map((r) => r.flags)).toEqual([['group-unverified'], ['group-unverified'], ['group-unverified']]);
  });

  it('closes a group when the header count is reached', () => {
    const d = draftFromBoxes(printed(`ERÄ 2 KPL/3,25 EUR
JUOMA A                   1,85
JUOMA B                   1,85
LEIPÄ                     2,66
OMA ETU                   0,45-
YHTEENSÄ                  5,91`));
    expect(d.groupDiscounts).toEqual([]);
    expect(rows(d)).toEqual([
      item('JUOMA A', 185, { flags: ['group-mismatch'] }),
      item('JUOMA B', 185, { flags: ['group-mismatch'] }),
      item('LEIPÄ', 221, { discountCents: -45 }),
    ]);
  });

  it('adds a second deposit to the item above it outside groups', () => {
    const d = draftFromBoxes(printed(`LEIPÄ                     2,66
VESI 1,5L PULLO           0,87
PANTTI 0,20               0,20
PANTTI 0,20               0,20
YHTEENSÄ                  3,93`));
    expect(rows(d)).toEqual([item('LEIPÄ', 266), item('VESI 1,5L PULLO', 127, { depositCents: 40 })]);
  });

  it('reads thousands separators and flags the ambiguous space form', () => {
    const d = draftFromBoxes(printed(`TELEVISIO                 1 034,56
PESUKONE                  1.207,80
TUOTE 7                     234,56
VARAOSA                     034,56
YHTEENSÄ                  2.511,48`));
    expect(rows(d)).toEqual([
      item('TELEVISIO', 103456, { flags: ['thousands-separator'] }),
      item('PESUKONE', 120780),
      item('TUOTE 7', 23456),
      item('VARAOSA', 3456, { flags: ['thousands-separator'] }),
    ]);
    expect(d.printedTotalCents).toBe(251148);
    expect(rows(draftFromBoxes(pasted('Polkupyörä 1 034,56\nYHTEENSÄ 1 034,56')))).toEqual([
      item('Polkupyörä', 103456, { flags: ['thousands-separator'] }),
    ]);
  });

  it('never reads a number before a unit as a price, and VAT codes are capitals only', () => {
    const d = draftFromBoxes(pasted(`Juoma 0,25 l
1,63
Kerma 2 dl
0,98 B
YHTEENSÄ 2,61`));
    expect(rows(d)).toEqual([item('Juoma 0,25 l', 163), item('Kerma 2 dl', 98)]);
    const lower = draftFromBoxes(pasted('Leipä 2,64\nMehu 1,74 b\nYHTEENSÄ 4,38'));
    expect(rows(lower)).toEqual([item('Leipä', 264), item('Mehu 1,74 b', 0, { flags: ['missing-price'] })]);
  });
});

describe('determinism', () => {
  it('gives the same draft for the same input', () => {
    const text = `TUOTE A                   1,40
YHTEENSÄ                  1,40`;
    expect(draftFromBoxes(printed(text))).toEqual(draftFromBoxes(printed(text)));
  });
});

describe('prices split after the decimal separator (image recognition)', () => {
  it('joins "12, 34" into one price, also in the total line', () => {
    const draft = draftFromBoxes(printed(['KAURAKEKSI     2, 45 B', 'PUUROHIUTALE   1,10 B', 'YHTEENSÄ       3, 55'].join('\n')));
    expect(rows(draft).map((r) => [r.name, r.totalCents])).toEqual([
      ['KAURAKEKSI', 245],
      ['PUUROHIUTALE', 110],
    ]);
    expect(draft.printedTotalCents).toBe(355);
    expect(draft.warnings).toEqual([]);
  });

  it('does not join other numbers', () => {
    const draft = draftFromBoxes(printed(['MEHU 1 L 12     1,50', 'YHTEENSÄ        1,50'].join('\n')));
    expect(rows(draft)[0]!.name).toBe('MEHU 1 L 12');
  });
});

describe('pasted text split into more lines (Live Text)', () => {
  it('drops lone VAT code and currency lines so the price column stays together', () => {
    const d = draftFromBoxes(pasted(`Esimerkkikauppa 0,00 C
Omenamehu
Ruisleipä
2,37
B
1,80
EUR
YHTEENSÄ 4,17`));
    expect(rows(d)).toEqual([
      item('Omenamehu', 237, { flags: ['reordered'] }),
      item('Ruisleipä', 180, { flags: ['reordered'] }),
    ]);
    expect(d.printedTotalCents).toBe(417);
  });

  it('joins a quantity line broken in two', () => {
    const d = draftFromBoxes(pasted(`Kahvisuodatin 2,40
2 KPL
1,20 €/KPL
YHTEENSÄ 2,40`));
    expect(rows(d)).toEqual([item('Kahvisuodatin', 240, { quantity: 2, unit: 'pcs', unitPriceCents: 120 })]);
  });
});

describe('row structures after V6 (invented values)', () => {
  it('reads a price followed by a VAT code read as a digit', () => {
    const d = draftFromBoxes(printed(`TUOTE KOLMONEN            13,47 4
TUOTE NELONEN              2,08 B
YHTEENSÄ                  15,55`));
    expect(rows(d)).toEqual([item('TUOTE KOLMONEN', 1347), item('TUOTE NELONEN', 208)]);
  });

  it('takes only 4 and 8 (A and B misread) as VAT codes after a price', () => {
    const d = draftFromBoxes(printed(`TUOTE KOLMONEN            13,47 7
TUOTE NELONEN              2,08 8
YHTEENSÄ                  15,55`));
    expect(rows(d)).toEqual([item('TUOTE KOLMONEN 13,47 7', 0, { flags: ['missing-price'] }), item('TUOTE NELONEN', 208)]);
  });

  it('keeps a lone digit line of pasted text', () => {
    const d = draftFromBoxes(pasted('Tuote viitonen\n4\n6,13\nYHTEENSÄ 6,13'));
    expect(d.printedTotalCents).toBe(613);
    expect(rows(d)).toHaveLength(1);
  });

  it('joins a name without a price to the quantity line with the row total, also as the first item', () => {
    const d = draftFromBoxes(printed(`ESIMERKKIKAUPPA
KUITTI
LAATIKKO ISO
1 @ 6.17                   6.17
KORI PIENI
2 x 1.04                   2.08
Tuotteita kpl: 3
YHTEENSÄ                   8.25`));
    expect(rows(d)).toEqual([
      // Taken from before the item region: it could be header text, so it is flagged.
      item('LAATIKKO ISO', 617, { quantity: 1, unit: 'pcs', unitPriceCents: 617, flags: ['name-from-header'] }),
      item('KORI PIENI', 208, { quantity: 2, unit: 'pcs', unitPriceCents: 104 }),
    ]);
    expect(d.printedTotalCents).toBe(825);
  });

  it('takes the total from the next line when its label has no amount; payment lines after it are not items', () => {
    const d = draftFromBoxes(printed(`TUOTE KUUTONEN             5.31
Yhteensä
                           5.31
VISA                       5.31`));
    expect(rows(d)).toEqual([item('TUOTE KUUTONEN', 531)]);
    expect(d.printedTotalCents).toBe(531);
    expect(d.warnings).not.toContain('total-not-found');
  });

  it('does not take a total from a later line with text', () => {
    const d = draftFromBoxes(printed(`TUOTE SEITSEMÄN            5.31
Yhteensä
VISA                       5.31`));
    expect(d.printedTotalCents).toBeNull();
  });
});

describe('unit misreads in names (invented values)', () => {
  it('corrects names of priced rows only, never prices or quantities', () => {
    const d = draftFromBoxes(printed(`SAIPPUA 85m1               3,27
JUOMA 1,51
TALOUSPAPERI 12r1          4,63
YHTEENSÄ                   7,90`));
    expect(rows(d).map((r) => [r.name, r.totalCents])).toEqual([
      ['SAIPPUA 85ml', 327],
      ['JUOMA 1,51', 0],
      ['TALOUSPAPERI 12rl', 463],
    ]);
  });
});

describe('prices beside the price column (invented values)', () => {
  it('keeps a first item whose price is a little left of the column, flagged', () => {
    const d = draftFromBoxes(printed(`SAIPPUA                  3,27
TALOUSPAPERI               4,63
YHTEENSÄ                   7,90`));
    expect(rows(d)).toEqual([item('SAIPPUA', 327, { flags: ['price-off-column'] }), item('TALOUSPAPERI', 463)]);
  });

  it('flags the same offset on a later row, and a price a little right of the column', () => {
    const d = draftFromBoxes(printed(`TALOUSPAPERI               4,63
SAIPPUA                  3,27
KYNTTILÄ                     1,15
YHTEENSÄ                   9,05`));
    expect(rows(d)).toEqual([
      item('TALOUSPAPERI', 463),
      item('SAIPPUA', 327, { flags: ['price-off-column'] }),
      item('KYNTTILÄ', 115, { flags: ['price-off-column'] }),
    ]);
  });

  it('keeps a number far from the column in the name', () => {
    const d = draftFromBoxes(printed(`TALOUSPAPERI               4,63
SAIPPUA 3,27
KYNTTILÄ                   1,15
YHTEENSÄ                   9,05`));
    expect(rows(d)[1]).toEqual(item('SAIPPUA 3,27', 0, { flags: ['missing-price'] }));
  });

  it('keeps a first line with an unreadable price at the column as a flagged row, not as header', () => {
    const d = draftFromBoxes(printed(`ESIMERKKIKAUPPA
SAIPPUA                    3,27 7
TALOUSPAPERI               4,63
KYNTTILÄ                   1,15
YHTEENSÄ                   9,05`));
    expect(rows(d)).toEqual([item('SAIPPUA 3,27 7', 0, { flags: ['missing-price'] }), item('TALOUSPAPERI', 463), item('KYNTTILÄ', 115)]);
  });

  it('leaves header lines with a time or a number far from the column in the header', () => {
    const d = draftFromBoxes(printed(`ESIMERKKIKAUPPA
KASSA 4 KLO 16.50 1.2.2030
Aukioloaika 9,15
TALOUSPAPERI               4,63
YHTEENSÄ                   4,63`));
    expect(rows(d)).toEqual([item('TALOUSPAPERI', 463)]);
  });
});

describe('quantity lines with à', () => {
  it('reads "2 KPL à 1,04" and "2 à 1,04" as quantity lines', () => {
    for (const q of ['2 KPL à 1,04', '2 à 1,04']) {
      const d = draftFromBoxes(printed(`KUVITELTU MEHU             2,08
${q}
YHTEENSÄ                   2,08`));
      expect(rows(d)).toEqual([item('KUVITELTU MEHU', 208, { quantity: 2, unit: 'pcs', unitPriceCents: 104 })]);
    }
  });
});
