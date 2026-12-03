/** Shared file loading for the bench tools. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Answer } from './answer.ts';
import { BenchError, parseJson, validateAnswer } from './validate.ts';

/**
 * Reads and validates every `<dataDir>/answers/*.json` (sorted by file name).
 * Throws BenchError naming the file on an invalid answer, and on duplicate ids.
 * Does not filter by verification state or set.
 */
export function loadAnswers(dataDir: string): Answer[] {
  const answersDir = join(dataDir, 'answers');
  if (!existsSync(answersDir)) throw new BenchError(`Kansiota ei löydy: ${answersDir}`);
  const files = readdirSync(answersDir).filter((f) => f.endsWith('.json')).sort();
  const answers = files.map((f) => validateAnswer(parseJson(readFileSync(join(answersDir, f), 'utf8'), f), f));
  const seen = new Set<string>();
  for (const a of answers) {
    if (seen.has(a.id)) throw new BenchError(`Kaksi vastausta samalla tunnisteella: ${a.id}`);
    seen.add(a.id);
  }
  return answers;
}
