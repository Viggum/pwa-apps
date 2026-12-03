import { describe, expect, it } from 'vitest';
import type { Answer } from './answer.ts';
import { parseArgs } from './args.ts';
import { aggregate, alignRows, computedTotalCents, evaluateReceipt, groupCorrections, normalizeName, type Prediction } from './metrics.ts';
import { buildReport, renderMarkdown } from './report.ts';
import { formatRatio, ratio, wilsonInterval } from './stats.ts';
import { BenchError, parseJson, validateAnswer, validatePrediction } from './validate.ts';
import type { ReceiptRow } from '../../shared/receipt-core/types.ts';

function row(name: string, totalCents: number, extra: Partial<ReceiptRow> = {}): ReceiptRow {
  return {
    type: 'item', name, quantity: null, unit: null, unitPriceCents: null,
    discountCents: 0, depositCents: 0, totalCents, ...extra,
  };
}

function answer(id: string, rows: ReceiptRow[], over: Partial<Answer> = {}): Answer {
  const total = rows.reduce((s, r) => s + r.totalCents, 0);
  return {
    schemaVersion: 1, id, file: `receipts/${id}.jpeg`, set: 'dev', tags: [], verified: true, notes: [],
    chain: 'Testi', rows, groupDiscounts: [], purchaseDiscountCents: 0, printedTotalCents: total, ...over,
  };
}

const rows3 = [row('Maito', 150), row('Leipä', 300), row('Juusto', 500)];

function pred(rows: ReceiptRow[], over: Partial<Prediction> = {}): Prediction {
  return {
    chain: 'Testi', rows, groupDiscounts: [], purchaseDiscountCents: 0,
    printedTotalCents: rows.reduce((s, r) => s + r.totalCents, 0), ...over,
  };
}

describe('normalizeName', () => {
  it('ignores case and whitespace', () => {
    expect(normalizeName('  MAITO   1L ')).toBe('maito1l');
    expect(normalizeName('Maito\t1L')).toBe('maito1l');
  });
});

describe('alignRows', () => {
  it('identical rows cost 0', () => {
    const al = alignRows(rows3, rows3);
    expect(al.cost).toBe(0);
    expect(al.pairs).toHaveLength(3);
  });

  it('missing row costs 1 and keeps the rest aligned', () => {
    const al = alignRows(rows3, [rows3[0]!, rows3[2]!]);
    expect(al.cost).toBe(1);
    expect(al.missing).toEqual([1]);
    expect(al.extra).toEqual([]);
    expect(al.pairs.map((p) => [p.answerIndex, p.predIndex])).toEqual([[0, 0], [2, 1]]);
  });

  it('extra row costs 1', () => {
    const al = alignRows([rows3[0]!, rows3[2]!], rows3);
    expect(al.cost).toBe(1);
    expect(al.extra).toEqual([1]);
    expect(al.missing).toEqual([]);
  });

  it('one differing field costs 1 and is a pair, not missing + extra', () => {
    const al = alignRows(rows3, [rows3[0]!, row('Leipä', 310), rows3[2]!]);
    expect(al.cost).toBe(1);
    expect(al.pairs[1]!.diff).toEqual(['totalCents']);
    expect(al.missing).toEqual([]);
  });

  it('counts every differing field', () => {
    const a = row('X', 200, { quantity: 2, unit: 'pcs', unitPriceCents: 100 });
    const p = row('X', 210, { quantity: 3, unit: 'pcs', unitPriceCents: 100 });
    expect(alignRows([a], [p]).cost).toBe(2);
  });

  it('a row differing in 3+ fields is cheaper as missing + extra (cost 2)', () => {
    const a = row('Maito', 100, { quantity: 1, unit: 'pcs' });
    const p = row('Olut', 999, { quantity: 2, unit: 'kg' });
    const al = alignRows([a], [p]);
    expect(al.cost).toBe(2);
    expect(al.missing).toEqual([0]);
    expect(al.extra).toEqual([0]);
  });

  it('order matters: swapped rows are not matched for free', () => {
    const al = alignRows([rows3[0]!, rows3[1]!], [rows3[1]!, rows3[0]!]);
    expect(al.cost).toBe(2);
  });

  it('name comparison is normalised', () => {
    expect(alignRows([row('Maito 1L', 100)], [row('  maito   1l', 100)]).cost).toBe(0);
  });

  it('empty sides', () => {
    expect(alignRows(rows3, []).cost).toBe(3);
    expect(alignRows([], rows3).cost).toBe(3);
    expect(alignRows([], []).cost).toBe(0);
  });

  it('is deterministic', () => {
    const p = [row('a', 1), row('b', 2), row('b', 2)];
    const a = [row('b', 2), row('a', 1)];
    expect(alignRows(a, p)).toEqual(alignRows(a, p));
  });
});

describe('corrections', () => {
  it('sums alignment cost; whole-purchase discount difference counts as 1', () => {
    const a = answer('r1', rows3, { purchaseDiscountCents: -100, printedTotalCents: 850 });
    const p = pred([rows3[0]!, row('Leipä', 310)], { purchaseDiscountCents: 0 });
    const e = evaluateReceipt(a, p);
    expect(e.missingRows).toBe(1);
    expect(e.corrections).toBe(1 + 1 + 1);
    expect(e.purchaseDiscountDiffers).toBe(true);
  });

  it('chain and printed total differences are not corrections', () => {
    const a = answer('r1', rows3);
    const e = evaluateReceipt(a, pred(rows3, { chain: 'Muu', printedTotalCents: 1 }));
    expect(e.corrections).toBe(0);
  });

  it('missing prediction = all rows missing', () => {
    const e = evaluateReceipt(answer('r1', rows3), null);
    expect(e.predictionMissing).toBe(true);
    expect(e.corrections).toBe(3);
    expect(e.totalMatches).toBe(false);
  });

  it('0-1 corrections ratio', () => {
    const evals = [
      evaluateReceipt(answer('a', rows3), pred(rows3)),
      evaluateReceipt(answer('b', rows3), pred([rows3[0]!, rows3[1]!])),
      evaluateReceipt(answer('c', rows3), pred([rows3[0]!])),
    ];
    const m = aggregate(evals);
    expect(m.withinOneCorrection.k).toBe(2);
    expect(m.withinOneCorrection.n).toBe(3);
    expect(m.totalCorrections).toBe(3);
  });
});

describe('row and field accuracy', () => {
  it('counts correct rows over answer rows and field groups separately', () => {
    const a = answer('r1', [
      row('Maito', 100, { quantity: 2, unit: 'pcs', unitPriceCents: 50 }),
      row('Pullo', 10, { depositCents: 10 }),
      row('Kinkku', 300, { discountCents: -50 }),
      row('Voi', 400),
    ]);
    const p = pred([
      row('maito', 100, { quantity: 3, unit: 'pcs', unitPriceCents: 50 }), // quantity wrong
      row('Pullo', 10, { depositCents: 0 }), // deposit wrong
      row('Kinkku', 300, { discountCents: -50 }),
      // Voi missing
    ]);
    const m = aggregate([evaluateReceipt(a, p)]);
    expect(m.rowAccuracy.k).toBe(1);
    expect(m.rowAccuracy.n).toBe(4);
    expect(m.fieldAccuracy.name.k).toBe(3);
    expect(m.fieldAccuracy.quantity.k).toBe(2);
    expect(m.fieldAccuracy.deposit.k).toBe(2);
    expect(m.fieldAccuracy.price.k).toBe(3);
    expect(m.fieldAccuracy.discount.k).toBe(3);
    expect(m.fieldAccuracy.price.n).toBe(4);
  });
});

describe('flag coverage and false alarms', () => {
  it('computes both from flagged rows', () => {
    const a = answer('r1', [row('A', 100), row('B', 200), row('C', 300), row('D', 400)]);
    const p = pred([
      { ...row('A', 100), flags: ['low-confidence'] } as ReceiptRow, // correct but flagged: false alarm
      { ...row('B', 205), flags: ['sum'] } as ReceiptRow, // wrong, flagged
      row('C', 305), // wrong, not flagged
      { ...row('D', 400) }, // correct, not flagged
      { ...row('E', 50), flags: ['x'] } as ReceiptRow, // extra, flagged
      row('F', 60), // extra, not flagged
    ]);
    const m = aggregate([evaluateReceipt(a, p)]);
    // wrong predicted rows: B, C, E, F = 4; flagged among them: B, E = 2
    expect(m.flagCoverage.k).toBe(2);
    expect(m.flagCoverage.n).toBe(4);
    // flagged rows: A, B, E = 3; correct among them: A = 1
    expect(m.falseAlarms.k).toBe(1);
    expect(m.falseAlarms.n).toBe(3);
  });

  it('undefined (n = 0) is reported as such, not NaN', () => {
    const m = aggregate([evaluateReceipt(answer('r1', rows3), pred(rows3))]);
    expect(m.flagCoverage.n).toBe(0);
    expect(m.flagCoverage.rate).toBeNull();
    expect(m.falseAlarms.rate).toBeNull();
    expect(formatRatio(m.flagCoverage)).toContain('ei määritelty');
    expect(formatRatio(m.flagCoverage)).not.toContain('NaN');
    expect(aggregate([]).rowAccuracy.rate).toBeNull();
  });
});

describe('total match', () => {
  it('uses predicted rows, purchase discount and predicted printed total', () => {
    const a = answer('r1', rows3);
    const ok = pred(rows3, { purchaseDiscountCents: -50, printedTotalCents: 900 });
    const bad = pred(rows3, { printedTotalCents: 951 });
    const nul = pred(rows3, { printedTotalCents: null });
    expect(evaluateReceipt(a, ok).totalMatches).toBe(true);
    expect(evaluateReceipt(a, bad).totalMatches).toBe(false);
    expect(evaluateReceipt(a, nul).totalMatches).toBe(false);
  });
});

describe('wilsonInterval', () => {
  it('matches known values', () => {
    const z = wilsonInterval(0, 12)!;
    expect(z.low).toBe(0);
    expect(z.high).toBeCloseTo(0.2425, 3);
    const all = wilsonInterval(12, 12)!;
    expect(all.low).toBeCloseTo(0.7575, 3);
    expect(all.high).toBe(1);
    const one = wilsonInterval(11, 12)!;
    expect(one.low).toBeCloseTo(0.6461, 3);
    expect(one.high).toBeCloseTo(0.9851, 3);
  });

  it('n = 0 is undefined', () => {
    expect(wilsonInterval(0, 0)).toBeNull();
    expect(ratio(0, 0)).toEqual({ k: 0, n: 0, rate: null, low: null, high: null });
  });

  it('formats counts, rate and interval', () => {
    expect(formatRatio(ratio(11, 12))).toBe('11/12 = 91,7 % (95 % luottamusväli 64,6–98,5 %)');
  });
});

describe('truth run', () => {
  it('gives 100 % everywhere on synthetic answers', () => {
    const answers = [
      answer('r1', rows3),
      answer('r2', [row('Pullo', -10, { type: 'bottle-return', depositCents: 0 }), row('Kala', 900, { quantity: 0.456, unit: 'kg', unitPriceCents: 1974 })], {
        set: 'test', purchaseDiscountCents: -20, printedTotalCents: 870,
      }),
    ];
    const truth = new Map(answers.map((a) => [a.id, a as Prediction]));
    const report = buildReport(answers, truth, {
      run: 'truth', set: 'all', includeUnverified: false, generatedAt: '2026-01-01T00:00:00.000Z', unverifiedExcluded: 0,
    });
    expect(report.groups.map((g) => g.label)).toEqual(['dev', 'test', 'all']);
    for (const g of report.groups) {
      const m = g.metrics;
      expect(m.withinOneCorrection.rate).toBe(1);
      expect(m.rowAccuracy.rate).toBe(1);
      expect(m.totalMatch.rate).toBe(1);
      expect(m.totalCorrections).toBe(0);
      for (const r of Object.values(m.fieldAccuracy)) expect(r.rate).toBe(1);
    }
  });
});

describe('report content', () => {
  const answers = [
    answer('d1', rows3, { verified: false }),
    answer('t1', [row('SALAINEN TUOTE', 100)], { set: 'test' }),
  ];
  const preds = new Map<string, Prediction | null>([
    ['d1', pred([rows3[0]!])],
    ['t1', pred([row('SALAINEN TUOTE', 100)])],
  ]);
  const opts = { run: 'x', set: 'all' as const, includeUnverified: true, generatedAt: 't', unverifiedExcluded: 0 };

  it('warns about unverified answers', () => {
    const r = buildReport(answers, preds, opts);
    expect(r.warnings[0]).toContain('VAROITUS');
    expect(renderMarkdown(r, false)).toContain('VAROITUS');
  });

  it('per-receipt details only for dev, and only in detail mode', () => {
    const r = buildReport(answers, preds, opts);
    expect(r.groups.find((g) => g.label === 'dev')!.receipts).toHaveLength(1);
    expect(r.groups.find((g) => g.label === 'test')!.receipts).toBeUndefined();
    expect(r.groups.find((g) => g.label === 'all')!.receipts).toBeUndefined();
    const withDetail = renderMarkdown(r, true);
    expect(withDetail).toContain('d1');
    expect(withDetail).not.toContain('t1');
    expect(renderMarkdown(r, false)).not.toContain('Kuittikohtainen');
  });

  it('never prints product names', () => {
    const r = buildReport(answers, preds, opts);
    for (const text of [renderMarkdown(r, true), renderMarkdown(r, false), JSON.stringify(r)]) {
      expect(text).not.toContain('SALAINEN');
      expect(text).not.toContain('Maito');
    }
  });

  it('test set alone has no breakdown', () => {
    const r = buildReport([answers[1]!], preds, { ...opts, set: 'test' });
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]!.receipts).toBeUndefined();
  });
});

describe('validation', () => {
  const good = answer('r1', rows3);

  it('accepts a valid answer', () => {
    expect(validateAnswer(JSON.parse(JSON.stringify(good)), 'r1.json').id).toBe('r1');
  });

  it('errors name the file and the field', () => {
    const bad = { ...good, rows: [{ ...rows3[0]!, totalCents: 1.5, discountCents: 10 }], set: 'x', verified: 'yes' };
    expect(() => validateAnswer(bad, 'r1.json')).toThrow(BenchError);
    try {
      validateAnswer(bad, 'r1.json');
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).toContain('r1.json');
      expect(msg).toContain('rows[0].totalCents');
      expect(msg).toContain('rows[0].discountCents');
      expect(msg).toContain('set');
      expect(msg).toContain('verified');
    }
  });

  it('rejects id that does not match the file name', () => {
    expect(() => validateAnswer(good, 'r2.json')).toThrow(/r2\.json[\s\S]*id/);
  });

  it('rejects non-objects and invalid JSON with the file name', () => {
    expect(() => validateAnswer([], 'a.json')).toThrow(/a\.json/);
    expect(() => parseJson('{oops', 'b.json')).toThrow(/b\.json/);
  });

  it('validates predictions; flags optional but must be strings', () => {
    expect(validatePrediction(pred(rows3), 'r1.json').rows).toHaveLength(3);
    const bad = pred([{ ...rows3[0]!, flags: [1] } as unknown as ReceiptRow]);
    expect(() => validatePrediction(bad, 'r1.json')).toThrow(/flags/);
  });
});

describe('parseArgs', () => {
  it('defaults and options', () => {
    expect(parseArgs(['--run', 'truth'])).toEqual({ run: 'truth', set: 'dev', includeUnverified: false, tag: null, dataDir: null });
    expect(parseArgs(['--run', 'a', '--tag', 'pdf-text']).tag).toBe('pdf-text');
    expect(parseArgs(['--run', 'a', '--set', 'all', '--include-unverified']).includeUnverified).toBe(true);
  });

  it('rejects bad input', () => {
    expect(() => parseArgs([])).toThrow(BenchError);
    expect(() => parseArgs(['--run', 'a', '--set', 'foo'])).toThrow(BenchError);
    expect(() => parseArgs(['--run', '../x'])).toThrow(BenchError);
    expect(() => parseArgs(['--run', 'a', '--bogus'])).toThrow(BenchError);
    expect(() => parseArgs(['--run', 'a', '--tag', 'nope'])).toThrow(BenchError);
  });

  it('allows --tag only for the dev set (decision 0004)', () => {
    expect(() => parseArgs(['--run', 'a', '--set', 'test', '--tag', 'faded'])).toThrow(BenchError);
    expect(() => parseArgs(['--run', 'a', '--set', 'all', '--tag', 'faded'])).toThrow(BenchError);
  });
});

describe('group discounts', () => {
  const rows = [row('A', 300), row('B', 200), row('C', 100)];
  const grp = (rowIndexes: number[], discountCents: number) => ({ rowIndexes, discountCents });
  const a = answer('g1', rows, { groupDiscounts: [grp([0, 1], -100)], printedTotalCents: 500 });

  it('identical group = 0 corrections', () => {
    const e = evaluateReceipt(a, pred(rows, { groupDiscounts: [grp([1, 0], -100)], printedTotalCents: 500 }));
    expect(e.corrections).toBe(0);
    expect(e.totalMatches).toBe(true);
  });

  it('missing group = 1, extra group = 1', () => {
    expect(evaluateReceipt(a, pred(rows, { printedTotalCents: 600 })).groupCorrections).toBe(1);
    const plain = answer('g2', rows);
    expect(evaluateReceipt(plain, pred(rows, { groupDiscounts: [grp([0, 1], -100)] })).groupCorrections).toBe(1);
  });

  it('wrong row set = 2 (one per side), wrong G in a paired group = 1', () => {
    expect(evaluateReceipt(a, pred(rows, { groupDiscounts: [grp([0, 2], -100)] })).groupCorrections).toBe(2);
    expect(evaluateReceipt(a, pred(rows, { groupDiscounts: [grp([0, 1], -90)] })).groupCorrections).toBe(1);
  });

  it('group is mapped through the row alignment (a missing predicted row breaks the match)', () => {
    const e = evaluateReceipt(a, pred([rows[0]!, rows[2]!], { groupDiscounts: [grp([0, 1], -100)] }));
    // row B missing (1) + pred group [A, C] does not match answer group [A, B] (2)
    expect(e.corrections).toBe(3);
    expect(groupCorrections([], [grp([5], -1)], [])).toBe(1);
  });

  it('shifted indexes still match when rows are aligned', () => {
    const p = pred([row('X', 50), ...rows], { groupDiscounts: [grp([1, 2], -100)] });
    const e = evaluateReceipt(a, p);
    expect(e.groupCorrections).toBe(0);
    expect(e.extraRows).toBe(1);
  });

  it('total match includes group discounts', () => {
    expect(evaluateReceipt(a, pred(rows, { groupDiscounts: [grp([0, 1], -100)], printedTotalCents: 500 })).totalMatches).toBe(true);
    expect(evaluateReceipt(a, pred(rows, { groupDiscounts: [grp([0, 1], -100)], printedTotalCents: 600 })).totalMatches).toBe(false);
  });

  it('validation of groupDiscounts', () => {
    const v = (g: unknown) => () => validateAnswer({ ...a, groupDiscounts: g }, 'g1.json');
    expect(v([grp([0, 1], -100)])).not.toThrow();
    expect(v(undefined)).toThrow(/g1\.json[\s\S]*groupDiscounts/);
    expect(v([grp([0, 5], -1)])).toThrow(/ei viittaa riviin/);
    expect(v([grp([0.5], -1)])).toThrow(/ei viittaa riviin/);
    expect(v([grp([0], -1), grp([0, 1], -1)])).toThrow(/useammassa ryhmässä/);
    expect(v([grp([0], 5)])).toThrow(/discountCents/);
    expect(v([grp([0], -1.5)])).toThrow(/discountCents/);
    expect(v([grp([], -1)])).toThrow(/rowIndexes/);
    const withBottle = { ...a, rows: [...rows, row('P', -10, { type: 'bottle-return' })], groupDiscounts: [grp([3], -1)] };
    expect(() => validateAnswer(withBottle, 'g1.json')).toThrow(/ei ole item-rivi/);
    expect(() => validatePrediction({ ...pred(rows), groupDiscounts: undefined }, 'g1.json')).toThrow(/groupDiscounts/);
  });
});

describe('review follow-ups', () => {
  it('normalizeName removes all whitespace and normalises to NFC', () => {
    expect(normalizeName('Ma ito 1 L')).toBe('maito1l');
    expect(normalizeName('Äiti')).toBe(normalizeName('Äiti'));
    expect(normalizeName('Äiti')).toBe('äiti');
    expect(alignRows([row('Maito 1L', 100)], [row('MAITO1L', 100)]).cost).toBe(0);
  });

  it('group pairing: all cases', () => {
    const g = (rowIndexes: number[], discountCents: number) => ({ rowIndexes, discountCents });
    const pairs = [0, 1, 2].map((i) => ({ answerIndex: i, predIndex: i, diff: [] }));
    expect(groupCorrections([g([0, 1], -10)], [g([1, 0], -10)], pairs)).toBe(0);
    expect(groupCorrections([g([0, 1], -10)], [g([0, 1], -20)], pairs)).toBe(1); // wrong G
    expect(groupCorrections([g([0, 1], -10)], [], pairs)).toBe(1); // not found
    expect(groupCorrections([], [g([0, 1], -10)], pairs)).toBe(1); // invented
    expect(groupCorrections([g([0, 1], -10)], [g([0, 2], -10)], pairs)).toBe(2); // wrong rows
    expect(groupCorrections([g([0, 1], -10)], [g([0, 1, 2], -10)], pairs)).toBe(2); // bigger set
    expect(groupCorrections([g([0, 1], -10), g([2], -5)], [g([2], -6), g([0, 1], -10)], pairs)).toBe(1);
  });

  it('computedTotalCents = sum of totals + group discounts + purchase discount', () => {
    expect(computedTotalCents(pred(rows3, { groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -100 }], purchaseDiscountCents: -50 }))).toBe(800);
  });

  it('report totals of missing/extra rows and correction distribution', () => {
    const evals = [
      evaluateReceipt(answer('a', rows3), pred(rows3)),
      evaluateReceipt(answer('b', rows3), pred(rows3.slice(0, 2))),
      evaluateReceipt(answer('c', rows3), pred([...rows3, row('X', 1), row('Y', 2)])),
      evaluateReceipt(answer('d', rows3), null),
    ];
    const m = aggregate(evals);
    expect(m.missingRows).toBe(1 + 3);
    expect(m.extraRows).toBe(2);
    expect(m.correctionDistribution).toEqual({ zero: 1, one: 1, two: 1, threeOrMore: 1 });
    const r = buildReport([answer('t', rows3, { set: 'test' })], new Map([['t', pred(rows3)]]), {
      run: 'x', set: 'test', includeUnverified: false, generatedAt: 't', unverifiedExcluded: 0,
    });
    expect(renderMarkdown(r, false)).toContain('Korjausten jakauma');
  });

  it('validation runs the answer through splitReceipt', () => {
    const base = answer('v1', rows3);
    const bad = (over: object) => () => validateAnswer({ ...base, ...over }, 'v1.json');
    expect(bad({})).not.toThrow();
    expect(bad({ groupDiscounts: [{ rowIndexes: [0, 1], discountCents: -451 }], printedTotalCents: 0 })).toThrow(/v1\.json[\s\S]*laskenta hylkää/);
    expect(bad({ purchaseDiscountCents: -951 })).toThrow(/laskenta hylkää/);
    expect(bad({ rows: [row('P', 100, { type: 'bottle-return' })] })).toThrow(/laskenta hylkää/);
    expect(bad({ groupDiscounts: [{ rowIndexes: [0], discountCents: -Number.MAX_SAFE_INTEGER - 2 }] })).toThrow(/discountCents/);
  });
});
