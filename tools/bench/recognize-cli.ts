/**
 * Runs a recognition method on the receipts and writes predictions for the bench:
 * testdata/runs/<run>/<id>.json (ReceiptDraft). Prints only ids, counts, times and
 * warning codes, never receipt content; test-set receipts only as aggregates (0004).
 * A failing receipt is reported and the run continues (see recognize-run.ts).
 *
 * Usage: node tools/bench/recognize-cli.ts --method M5|M4 --run <name> [--set dev|test|all] [--data-dir <dir>]
 *   M5: receipts whose file is a PDF (text layer). M4: receipts with testdata/livetext/<id>.txt.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReceiptDraft } from '../../shared/receipt-core/types.ts';
import { extractPdfText } from '../../shared/receipt-core/engines/pdf-text.ts';
import { pastedTextToBoxes } from '../../shared/receipt-core/engines/pasted-text.ts';
import { draftFromBoxes, draftFromPdfText } from '../../shared/receipt-core/parser/recognize.ts';
import type { SetChoice } from './report.ts';
import { loadAnswers } from './io.ts';
import { recognizeEach, summaryLines } from './recognize-run.ts';
import { BenchError } from './validate.ts';

type Method = 'M4' | 'M5';

interface Options {
  method: Method;
  run: string;
  set: SetChoice;
  dataDir: string | null;
}

const USAGE = `Käyttö: node tools/bench/recognize-cli.ts --method M5|M4 --run <ajon nimi> [--set dev|test|all] [--data-dir <kansio>]
  npm run recognize -- --method M5 --run m5-v3 --set dev`;

function parseOptions(argv: readonly string[]): Options {
  let method: Method | null = null;
  let run: string | null = null;
  let set: SetChoice = 'dev';
  let dataDir: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new BenchError(`Valitsimelta ${a} puuttuu arvo.\n${USAGE}`);
      return v;
    };
    if (a === '--method') {
      const v = value();
      if (v !== 'M4' && v !== 'M5') throw new BenchError(`Tuntematon menetelmä "${v}" (M5 tai M4).`);
      method = v;
    } else if (a === '--run') run = value();
    else if (a === '--set') {
      const v = value();
      if (v !== 'dev' && v !== 'test' && v !== 'all') throw new BenchError(`Tuntematon joukko "${v}" (dev, test tai all).`);
      set = v;
    } else if (a === '--data-dir') dataDir = value();
    else throw new BenchError(`Tuntematon valitsin ${a}.\n${USAGE}`);
  }
  if (method === null) throw new BenchError(`Valitsin --method puuttuu.\n${USAGE}`);
  if (run === null) throw new BenchError(`Valitsin --run puuttuu.\n${USAGE}`);
  if (!/^[A-Za-z0-9._-]+$/.test(run) || run === '.' || run === '..' || run === 'truth')
    throw new BenchError(`Virheellinen ajon nimi "${run}" (sallittu: kirjaimet, numerot, piste, alaviiva, viiva; ei "truth").`);
  return { method, run, set, dataDir };
}

/** Thin Node-specific part of M5: load the pdf.js legacy build (the modern build needs newer JS than Node 24). */
async function recognizePdf(file: string): Promise<ReceiptDraft> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return draftFromPdfText(await extractPdfText(pdfjs, new Uint8Array(readFileSync(file))));
}

async function main(opts: Options): Promise<void> {
  const dir = opts.dataDir ?? fileURLToPath(new URL('../../testdata', import.meta.url));
  const answers = loadAnswers(dir)
    .filter((a) => opts.set === 'all' || a.set === opts.set)
    .filter((a) =>
      opts.method === 'M5' ? a.file.toLowerCase().endsWith('.pdf') : existsSync(join(dir, 'livetext', `${a.id}.txt`)),
    );
  const outDir = join(dir, 'runs', opts.run);
  const outcomes = await recognizeEach(answers, async (a) =>
    opts.method === 'M5'
      ? recognizePdf(join(dir, a.file))
      : draftFromBoxes(pastedTextToBoxes(readFileSync(join(dir, 'livetext', `${a.id}.txt`), 'utf8'))),
  );
  if (outcomes.length > 0) mkdirSync(outDir, { recursive: true });
  for (const o of outcomes) writeFileSync(join(outDir, `${o.id}.json`), `${JSON.stringify(o.draft, null, 2)}\n`, 'utf8');
  for (const line of summaryLines(outcomes)) process.stdout.write(`${line}\n`);
  process.stdout.write(`${opts.method}: ${outcomes.length} kuittia → ${outDir}\n`);
  if (outcomes.length === 0) process.stdout.write(`Ei yhtään kuittia menetelmälle ${opts.method} joukossa ${opts.set}.\n`);
  if (outcomes.some((o) => o.error !== null)) process.exitCode = 1;
}

try {
  await main(parseOptions(process.argv.slice(2)));
} catch (err) {
  if (err instanceof BenchError) {
    process.stderr.write(`Virhe: ${err.message}\n`);
    process.exitCode = 1;
  } else throw err;
}
