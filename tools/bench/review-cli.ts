/**
 * Writes a review page per answer to testdata/review/<id>.md.
 * Usage: npm run review   (open a page in VS Code: Ctrl+Shift+V or "Open Preview to the Side")
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderReviewPage } from './review.ts';
import { loadAnswers } from './io.ts';

const dataDir = fileURLToPath(new URL('../../testdata/', import.meta.url));
const reviewDir = join(dataDir, 'review');

try {
  const answers = loadAnswers(dataDir);
  mkdirSync(reviewDir, { recursive: true });
  const index: string[] = ['# Vastausten tarkistus', '', '| Kuitti | Joukko | Tarkistettu |', '| --- | --- | --- |'];
  for (const answer of answers) {
    writeFileSync(join(reviewDir, `${answer.id}.md`), renderReviewPage(answer), 'utf8');
    index.push(`| [${answer.id}](${answer.id}.md) | ${answer.set} | ${answer.verified ? 'kyllä' : 'ei'} |`);
  }
  writeFileSync(join(reviewDir, 'README.md'), `${index.join('\n')}\n`, 'utf8');
  process.stdout.write(`Tarkistussivuja: ${answers.length} → ${reviewDir}\n`);
} catch (error) {
  process.stderr.write(`Virhe: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
