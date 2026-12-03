/**
 * Downloads the locked model files (manifest.ts) into models/ and verifies size and
 * SHA-256. Existing files with the right checksum are kept; a mismatch is an error and
 * nothing is written. Usage: npm run models
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { integrityProblem } from '../../shared/receipt-core/engines/model-integrity.ts';
import { expectedFile, MODEL_FILES, type ModelFile } from './manifest.ts';

const MODELS_DIR = fileURLToPath(new URL('../../models', import.meta.url));

const verify = (file: ModelFile, data: Uint8Array): Promise<string | null> => integrityProblem(data, expectedFile(file.path));

async function fetchFile(file: ModelFile): Promise<string> {
  const target = join(MODELS_DIR, file.path);
  if (existsSync(target) && (await verify(file, readFileSync(target))) === null) return 'ok (valmiina)';
  const response = await fetch(file.url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`${file.path}: lataus epäonnistui (${response.status})`);
  const data = new Uint8Array(await response.arrayBuffer());
  const problem = await verify(file, data);
  if (problem !== null) throw new Error(`${file.path}: ${problem}`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  return 'ladattu';
}

let failed = false;
for (const file of MODEL_FILES) {
  try {
    process.stdout.write(`${file.path}: ${await fetchFile(file)}\n`);
  } catch (err) {
    failed = true;
    process.stderr.write(`Virhe: ${err instanceof Error ? err.message : String(err)}\n`);
  }
}
if (failed) process.exitCode = 1;
