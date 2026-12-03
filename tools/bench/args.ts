/** Command-line argument parsing. */
import type { SetChoice } from './report.ts';
import { BenchError } from './validate.ts';

export interface CliOptions {
  run: string;
  set: SetChoice;
  includeUnverified: boolean;
  /** Overrides the testdata directory (default: <repo>/testdata). */
  dataDir: string | null;
}

export const USAGE = `Käyttö: node tools/bench/cli.ts --run <ajon nimi|truth> [--set dev|test|all] [--include-unverified] [--data-dir <kansio>]
  npm run bench -- --run truth --include-unverified --set all`;

export function parseArgs(argv: readonly string[]): CliOptions {
  let run: string | null = null;
  let set: SetChoice = 'dev';
  let includeUnverified = false;
  let dataDir: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new BenchError(`Valitsimelta ${a} puuttuu arvo.\n${USAGE}`);
      return v;
    };
    if (a === '--run') run = value();
    else if (a === '--set') {
      const v = value();
      if (v !== 'dev' && v !== 'test' && v !== 'all') throw new BenchError(`Tuntematon joukko "${v}" (dev, test tai all).`);
      set = v;
    } else if (a === '--include-unverified') includeUnverified = true;
    else if (a === '--data-dir') dataDir = value();
    else throw new BenchError(`Tuntematon valitsin ${a}.\n${USAGE}`);
  }
  if (run === null) throw new BenchError(`Valitsin --run puuttuu.\n${USAGE}`);
  if (!/^[A-Za-z0-9._-]+$/.test(run) || run === '.' || run === '..')
    throw new BenchError(`Virheellinen ajon nimi "${run}" (sallittu: kirjaimet, numerot, piste, alaviiva, viiva).`);
  return { run, set, includeUnverified, dataDir };
}
