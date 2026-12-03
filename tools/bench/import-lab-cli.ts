/**
 * Imports a receipt-lab export into testdata/runs/<run>-<attempt>/<id>.json.
 * Usage: npm run import-lab -- --file <export.json> --run <name>
 * Then: npm run bench -- --run <name>-1 --set dev   (and -2, -3)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importLabRuns, parseLabExport, summariseTimings } from './import-lab.ts';
import { BenchError, parseJson } from './validate.ts';

function parse(argv: readonly string[]): { file: string; run: string } {
  let file: string | null = null;
  let run: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if ((a === '--file' || a === '--run') && v === undefined) throw new BenchError(`Valitsimelta ${a} puuttuu arvo.`);
    if (a === '--file') file = argv[++i]!;
    else if (a === '--run') run = argv[++i]!;
    else throw new BenchError(`Tuntematon valitsin ${a}.`);
  }
  if (file === null || run === null) throw new BenchError('Käyttö: npm run import-lab -- --file <vienti.json> --run <nimi>');
  if (!/^[A-Za-z0-9._-]+$/.test(run) || run === '.' || run === '..') throw new BenchError(`Virheellinen ajon nimi "${run}".`);
  return { file, run };
}

try {
  const { file, run } = parse(process.argv.slice(2));
  const data = parseLabExport(parseJson(readFileSync(file, 'utf8'), file), file);
  const { predictions, skipped } = importLabRuns(data);
  const runsDir = fileURLToPath(new URL('../../testdata/runs/', import.meta.url));
  const attempts = [...predictions].sort((a, b) => a[0] - b[0]);
  const existing = [...attempts.map(([attempt]) => `${run}-${attempt}`), `${run}-timings.json`].filter((name) => existsSync(join(runsDir, name)));
  if (existing.length > 0) throw new BenchError(`Ajo on jo olemassa (${existing.join(', ')}). Valitse toinen --run-nimi.`);
  for (const [attempt, byId] of attempts) {
    const dir = join(runsDir, `${run}-${attempt}`);
    mkdirSync(dir, { recursive: true });
    for (const [id, prediction] of byId) writeFileSync(join(dir, `${id}.json`), `${JSON.stringify(prediction, null, 2)}\n`, 'utf8');
    process.stdout.write(`${run}-${attempt}: ${byId.size} kuittia\n`);
  }
  const summary = summariseTimings(data);
  writeFileSync(join(runsDir, `${run}-timings.json`), `${JSON.stringify({ appVersion: data.appVersion, device: data.device, ...summary }, null, 2)}\n`, 'utf8');
  process.stdout.write(`Ajoja ${summary.runs}, epäonnistuneita ${summary.failed}, ohitettuja ${skipped.length}. Ajat: ${runsDir}${run}-timings.json\n`);
} catch (error) {
  process.stderr.write(`Virhe: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
