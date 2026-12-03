/** Builds the benchmark report (JSON and Markdown) from answers and predictions. Pure functions. */
import type { Answer, ReceiptSet } from './answer.ts';
import {
  aggregate, evaluateReceipt, FIELD_GROUP_NAMES,
  type AggregateMetrics, type Prediction, type ReceiptEval,
} from './metrics.ts';
import { formatRatio } from './stats.ts';

export type SetChoice = ReceiptSet | 'all';

export interface ReportGroup {
  /** "dev", "test" or "all". */
  label: string;
  metrics: AggregateMetrics;
  /** Per-receipt breakdown; only ever present for the dev set (B5: test set is not tuned against). */
  receipts?: ReceiptEval[];
}

export interface BenchReport {
  run: string;
  set: SetChoice;
  /** Tag filter the answers were selected with; null = none. */
  tag: string | null;
  generatedAt: string;
  includeUnverified: boolean;
  unverifiedIncluded: number;
  unverifiedExcluded: number;
  warnings: string[];
  groups: ReportGroup[];
}

export interface BuildOptions {
  run: string;
  set: SetChoice;
  includeUnverified: boolean;
  /** Tag filter already applied to `answers` (reported only). */
  tag?: string | null;
  generatedAt: string;
  /** Unverified answers that were left out because includeUnverified is false. */
  unverifiedExcluded: number;
}

/**
 * `answers` must already be filtered by verification state and set. `predictions` maps
 * answer id to prediction; a missing entry (or null) means no prediction file.
 */
export function buildReport(
  answers: readonly Answer[],
  predictions: ReadonlyMap<string, Prediction | null>,
  opts: BuildOptions,
): BenchReport {
  const evals = answers
    .map((a) => evaluateReceipt(a, predictions.get(a.id) ?? null))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const unverifiedIncluded = answers.filter((a) => !a.verified).length;
  const warnings: string[] = [];
  if (opts.includeUnverified && unverifiedIncluded > 0) {
    warnings.push(
      `VAROITUS: mukana ${unverifiedIncluded} tarkistamatonta vastausta. Tulokset eivät kelpaa päätöksentekoon.`,
    );
  }
  const group = (label: ReceiptSet): ReportGroup => {
    const subset = evals.filter((e) => e.set === label);
    return label === 'dev'
      ? { label, metrics: aggregate(subset), receipts: subset }
      : { label, metrics: aggregate(subset) };
  };
  const groups: ReportGroup[] = [];
  if (opts.set === 'dev' || opts.set === 'all') groups.push(group('dev'));
  if (opts.set === 'test' || opts.set === 'all') groups.push(group('test'));
  if (opts.set === 'all') groups.push({ label: 'all', metrics: aggregate(evals) });
  return {
    run: opts.run,
    set: opts.set,
    tag: opts.tag ?? null,
    generatedAt: opts.generatedAt,
    includeUnverified: opts.includeUnverified,
    unverifiedIncluded,
    unverifiedExcluded: opts.unverifiedExcluded,
    warnings,
    groups,
  };
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nimi', quantity: 'Määrä (määrä + yksikkö)', price: 'Hinta (yksikköhinta + summa)',
  discount: 'Alennus', deposit: 'Pantti', type: 'Rivityyppi',
};

function groupLines(g: ReportGroup, detail: boolean): string[] {
  const m = g.metrics;
  const lines = [
    `## Joukko: ${g.label}`,
    '',
    `Kuitteja: ${m.receipts}, puuttuvia ennustetiedostoja: ${m.missingPredictions}, korjauksia yhteensä: ${m.totalCorrections}`,
    `Puuttuvia rivejä yhteensä: ${m.missingRows}, ylimääräisiä rivejä yhteensä: ${m.extraRows}`,
    `Korjausten jakauma (kuittia): 0 korjausta ${m.correctionDistribution.zero}, 1 korjaus ${m.correctionDistribution.one}, 2 korjausta ${m.correctionDistribution.two}, 3 tai enemmän ${m.correctionDistribution.threeOrMore}`,
    '',
    '| Mittari | Tulos |',
    '| --- | --- |',
    `| Kuitit 0–1 korjauksella | ${formatRatio(m.withinOneCorrection)} |`,
    `| Rivitarkkuus | ${formatRatio(m.rowAccuracy)} |`,
  ];
  for (const f of FIELD_GROUP_NAMES) {
    lines.push(`| Kenttätarkkuus: ${FIELD_LABELS[f] ?? f} | ${formatRatio(m.fieldAccuracy[f])} |`);
  }
  lines.push(
    `| Merkintöjen kattavuus | ${formatRatio(m.flagCoverage)} |`,
    `| Väärät hälytykset | ${formatRatio(m.falseAlarms)} |`,
    `| Loppusumman täsmäys | ${formatRatio(m.totalMatch)} |`,
    '',
  );
  if (detail && g.receipts && g.receipts.length > 0) {
    lines.push(
      '### Kuittikohtainen erittely (vain kehitysjoukko)',
      '',
      '| Kuitti | Korjauksia | Puuttuvia rivejä | Ylimääräisiä rivejä | Virheelliset kentät (vastausrivi: kentät) | Summa täsmää |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const e of g.receipts) {
      const fields = e.wrongFields.map((w) => `${w.row}: ${w.fields.join(', ')}`).join('; ');
      const note = [e.groupCorrections > 0 ? `ryhmäalennukset (${e.groupCorrections} korjausta)` : '', e.purchaseDiscountDiffers ? 'koko ostoksen alennus' : ''].filter((s) => s !== '').join('; ');
      const all = [fields, note].filter((s) => s !== '').join('; ');
      lines.push(
        `| ${e.id}${e.predictionMissing ? ' (ennuste puuttuu)' : ''} | ${e.corrections} | ${e.missingRows} | ${e.extraRows} | ${all || '-'} | ${e.totalMatches ? 'kyllä' : 'ei'} |`,
      );
    }
    lines.push('');
  }
  return lines;
}

/** Markdown report. `detail` adds the per-receipt breakdown of the dev set (file output only). */
export function renderMarkdown(report: BenchReport, detail: boolean): string {
  const lines = [
    `# Mittausraportti: ajo ${report.run}, joukko ${report.set}${report.tag === null ? '' : `, merkintä ${report.tag}`}`,
    '',
    `Aikaleima: ${report.generatedAt}`,
    '',
  ];
  for (const w of report.warnings) lines.push(`> ${w}`, '');
  if (!report.includeUnverified) {
    lines.push(`Mukana vain tarkistetut vastaukset (poissuljettu tarkistamattomia: ${report.unverifiedExcluded}).`, '');
  }
  for (const g of report.groups) lines.push(...groupLines(g, detail));
  return lines.join('\n');
}
