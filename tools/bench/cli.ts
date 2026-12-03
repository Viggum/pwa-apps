/**
 * Thin CLI: reads files, calls the pure functions, prints and writes the report.
 * Usage: node tools/bench/cli.ts --run <name|truth> [--set dev|test|all] [--include-unverified]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Answer } from './answer.ts';
import { parseArgs, type CliOptions } from './args.ts';
import { loadAnswers } from './io.ts';
import type { Prediction } from './metrics.ts';
import { buildReport, renderMarkdown } from './report.ts';
import { BenchError, parseJson, validatePrediction } from './validate.ts';

function loadPredictions(dir: string, run: string, answers: readonly Answer[]): Map<string, Prediction | null> {
  const map = new Map<string, Prediction | null>();
  if (run === 'truth') {
    for (const a of answers) map.set(a.id, a);
    return map;
  }
  const runDir = join(dir, 'runs', run);
  if (!existsSync(runDir)) throw new BenchError(`Ajon kansiota ei löydy: ${runDir}`);
  for (const a of answers) {
    const file = join(runDir, `${a.id}.json`);
    map.set(
      a.id,
      existsSync(file) ? validatePrediction(parseJson(readFileSync(file, 'utf8'), `${a.id}.json`), `${a.id}.json`) : null,
    );
  }
  return map;
}

function timestamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
}

function main(opts: CliOptions): void {
  const dir = opts.dataDir ?? fileURLToPath(new URL('../../testdata', import.meta.url));
  const all = loadAnswers(dir);
  const unverifiedExcluded = opts.includeUnverified ? 0 : all.filter((a) => !a.verified).length;
  const answers = all
    .filter((a) => opts.includeUnverified || a.verified)
    .filter((a) => opts.set === 'all' || a.set === opts.set)
    .filter((a) => opts.tag === null || a.tags.includes(opts.tag));
  if (answers.length === 0) {
    throw new BenchError(
      `Ei yhtään vastausta (joukko ${opts.set}${opts.tag === null ? '' : `, merkintä ${opts.tag}`}, tarkistamattomat ${opts.includeUnverified ? 'mukana' : 'pois; käytä --include-unverified'}).`,
    );
  }
  const now = new Date();
  const report = buildReport(answers, loadPredictions(dir, opts.run, answers), {
    run: opts.run,
    set: opts.set,
    tag: opts.tag,
    includeUnverified: opts.includeUnverified,
    generatedAt: now.toISOString(),
    unverifiedExcluded,
  });
  // Console: aggregates only. The file also has the per-receipt breakdown of the dev set.
  process.stdout.write(`${renderMarkdown(report, false)}\n`);
  const reportsDir = join(dir, 'reports');
  mkdirSync(reportsDir, { recursive: true });
  const base = join(reportsDir, `${opts.run}-${opts.set}${opts.tag === null ? '' : `-${opts.tag}`}-${timestamp(now)}`);
  writeFileSync(`${base}.md`, renderMarkdown(report, true), 'utf8');
  writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  process.stdout.write(`Raportti kirjoitettu: ${base}.md ja .json\n`);
}

try {
  main(parseArgs(process.argv.slice(2)));
} catch (err) {
  if (err instanceof BenchError) {
    process.stderr.write(`Virhe: ${err.message}\n`);
    process.exitCode = 1;
  } else throw err;
}
