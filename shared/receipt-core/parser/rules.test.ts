import { describe, expect, it } from 'vitest';
import {
  compileRules,
  correctName,
  DEFAULT_RULES,
  detectChain,
  extendedPriceCents,
  groupHeaderPrice,
  matchesKeyword,
  parseMoney,
  parseQuantity,
  type RulesData,
} from './rules.ts';
import rulesJson from './receipt-rules.json' with { type: 'json' };

describe('parseMoney', () => {
  it.each([
    ['3,18', 318],
    ['0,26', 26],
    ['12,46', 1246],
    ['41.07', 4107],
    ['-0,58', -58],
    ['1,13-', -113],
    ['−1,30', -130],
    ['€16,05', 1605],
    ['16,05€', 1605],
    ['1.034,56', 103456],
    ['-2.150,05', -215005],
  ])('%s -> %i cents', (token, cents) => {
    expect(parseMoney(token)).toEqual({ cents, corrected: false });
  });

  it.each(['1.1.2030', '10:05', '0,7', '1,234', 'KPL', '-1,30-', '2', 'B'])('rejects %s', (token) => {
    expect(parseMoney(token)).toBeNull();
  });

  it('corrects look-alike letters in prices and reports it', () => {
    expect(parseMoney('1,O7')).toEqual({ cents: 107, corrected: true });
    expect(parseMoney('l,63')).toEqual({ cents: 163, corrected: true });
    expect(parseMoney('1,1O-')).toEqual({ cents: -110, corrected: true });
  });

  it('does not turn words into prices', () => {
    expect(parseMoney('SOLO')).toBeNull();
    expect(parseMoney('IS,OS')).toBeNull();
  });
});

describe('parseQuantity', () => {
  it('reads weights', () => {
    const q = parseQuantity('0,612 KG 2,58 €/KG');
    expect(q).toEqual({ quantity: 0.612, unit: 'kg', unitPriceCents: 258, quantityMilli: 612 });
    expect(extendedPriceCents(q!)).toBe(158);
    expect(parseQuantity('0,41 kg x 3,26 EUR/kg')?.quantityMilli).toBe(410);
  });

  it('reads piece counts in several layouts', () => {
    expect(parseQuantity('2 KPL 1,57 €/KPL')).toMatchObject({ quantity: 2, unit: 'pcs', unitPriceCents: 157 });
    expect(parseQuantity('4 x 1,02 EUR')).toMatchObject({ quantity: 4, unit: 'pcs', unitPriceCents: 102 });
    expect(parseQuantity('2 x 2,59')).toMatchObject({ quantity: 2, unit: 'pcs', unitPriceCents: 259 });
    expect(parseQuantity('1  KPL   0,20 €/KPL')).toMatchObject({ quantity: 1, unitPriceCents: 20 });
  });

  it('accepts the multiplication sign and @ as separators (image recognition output)', () => {
    expect(parseQuantity('3 × 1,10 EUR')).toMatchObject({ quantity: 3, unit: 'pcs', unitPriceCents: 110 });
    expect(parseQuantity('2 @ 4.50')).toMatchObject({ quantity: 2, unit: 'pcs', unitPriceCents: 450 });
    expect(parseQuantity('0,250 kg × 9,90 €/kg')).toMatchObject({ unit: 'kg', unitPriceCents: 990, quantityMilli: 250 });
  });

  it('ignores lines that only mention pieces', () => {
    expect(parseQuantity('4 kpl 5 eurolla')).toBeNull();
    expect(parseQuantity('LEIPÄ 8KPL')).toBeNull();
    expect(parseQuantity('0 KPL 1,30')).toBeNull();
  });
});

describe('keywords', () => {
  it('total keywords must start the label', () => {
    expect(matchesKeyword('YHTEENSÄ', 'total')).toBe(true);
    expect(matchesKeyword('Välisumma', 'total')).toBe(true);
    expect(matchesKeyword('EDUT YHTEENSÄ', 'total')).toBe(false);
    expect(matchesKeyword('SUMMAKONE', 'total')).toBe(false);
  });

  it('payment keywords are whole words', () => {
    expect(matchesKeyword('Korttimaksu', 'payment')).toBe(true);
    expect(matchesKeyword('Bonuskuponki', 'payment')).toBe(true);
    expect(matchesKeyword('ONNITTELUKORTTI', 'payment')).toBe(false);
  });

  it('deposit matches compounds', () => {
    expect(matchesKeyword('Tölkkipantti 0,10', 'deposit')).toBe(true);
    expect(matchesKeyword('PANTTI 0,20 EUR', 'deposit')).toBe(true);
  });

  it('group header price', () => {
    expect(groupHeaderPrice('ERÄ 2 KPL/4,50 EUR')).toEqual({ count: 2, cents: 450 });
    expect(groupHeaderPrice('TASAERÄ')).toBeNull();
  });

  it('detects chains, more specific names first', () => {
    expect(detectChain('K-CITYMARKET JOKIKYLÄ')).toBe('K-Citymarket');
    expect(detectChain('*K-Market Kulma*')).toBe('K-Market');
    expect(detectChain('PRISMA KESKUSTA')).toBe('Prisma');
    expect(detectChain('Kauppa Oy')).toBeNull();
  });
});

describe('compileRules', () => {
  it('compiles the shipped data', () => {
    expect(DEFAULT_RULES.quantity.length).toBeGreaterThan(0);
  });

  it('rejects data with a missing keyword class', () => {
    const data = structuredClone(rulesJson) as unknown as RulesData;
    delete (data.keywords as Partial<RulesData['keywords']>).total;
    expect(() => compileRules(data)).toThrow(/total/);
  });
});

describe('correctName (invented names)', () => {
  it.each([
    ['Saippua 85m1 Mint', 'Saippua 85ml Mint'],
    ['Siirappi 4d1', 'Siirappi 4dl'],
    ['Viini 75cI', 'Viini 75cl'],
    ['MEHU 33C1', 'MEHU 33CL'],
    ['Talouspaperi 12r1', 'Talouspaperi 12rl'],
    ['Juoma Kirsikka 1,51', 'Juoma Kirsikka 1,5l'],
  ])('%s -> %s', (name, fixed) => {
    expect(correctName(name)).toBe(fixed);
  });

  it.each(['Juoma 1,51 Kirsikka', 'Tuote 12', 'Vitamiini B12', 'Paristo AA 4', 'Juoma 0,75l', 'Mehu 1'])('leaves %s alone', (name) => {
    expect(correctName(name)).toBe(name);
  });
});
