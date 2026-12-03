/**
 * Review pages for checking draft answers: the receipt and the recorded rows
 * side by side in a Markdown preview. Pages are written to testdata/review/
 * (never committed). Pure rendering; review-cli.ts does the file I/O.
 */
import type { Answer } from './answer.ts';
import { computedTotalCents } from './metrics.ts';

/** 349 → "3,49", -15 → "−0,15". */
export function formatCents(cents: number | null): string {
  if (cents === null) return '–';
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/**
 * Receipt text is untrusted (TS-02): it must stay plain text in the Markdown
 * preview. Line breaks become spaces (they would end the table row), angle
 * brackets become entities (no HTML), and every other ASCII punctuation
 * character that Markdown gives meaning to is backslash-escaped (no links,
 * images, emphasis, code or headings).
 */
export function escapeCell(text: string): string {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\`*_{}[\]()#+\-.!|~&]/g, (character) => `\\${character}`)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatQuantity(quantity: number | null, unit: string | null): string {
  if (quantity === null) return '';
  return `${String(quantity).replace('.', ',')} ${unit === 'kg' ? 'kg' : 'kpl'}`;
}

/**
 * Display text of each row's share of its group discount (gᵢ = G·aᵢ/A, A5),
 * rounded to the nearest cent for display only and marked "≈" when inexact.
 * The calculation itself uses the exact fraction.
 */
export function groupShareTexts(answer: Answer): Map<number, string> {
  const texts = new Map<number, string>();
  for (const group of answer.groupDiscounts) {
    const groupSum = group.rowIndexes.reduce((sum, index) => sum + (answer.rows[index]?.totalCents ?? 0), 0);
    if (groupSum <= 0) continue;
    for (const index of group.rowIndexes) {
      const numerator = group.discountCents * (answer.rows[index]?.totalCents ?? 0);
      const rounded = Math.floor((2 * numerator + groupSum) / (2 * groupSum)); // nearest, integers only
      texts.set(index, `${numerator % groupSum === 0 ? '' : '≈ '}${formatCents(rounded)}`);
    }
  }
  return texts;
}

export function renderReviewPage(answer: Answer): string {
  const lines: string[] = [];
  const isPdf = answer.file.toLowerCase().endsWith('.pdf');
  const receiptPath = `../${answer.file}`;

  lines.push(`# ${answer.id} – ${escapeCell(answer.chain ?? 'ketju ei tiedossa')}`, '');
  lines.push(
    `Joukko: **${answer.set}** · Tarkistettu: **${answer.verified ? 'kyllä' : 'ei'}** · Merkinnät: ${answer.tags.join(', ') || '–'}`,
    '',
  );
  lines.push(
    `Kun kaikki täsmää kuittiin, muuta tiedostossa [answers/${answer.id}.json](../answers/${answer.id}.json) kohta \`"verified": false\` → \`"verified": true\`. Korjaa virheet samaan tiedostoon.`,
    '',
  );

  const notes = answer.notes.filter((note) => note.trim() !== '');
  if (notes.length > 0) {
    lines.push('## Tarkistettavat kohdat', '');
    for (const note of notes) lines.push(`- ${note.includes('TARKISTA') ? '⚠️ ' : ''}${escapeCell(note)}`);
    lines.push('');
  }

  lines.push('## Rivit', '');
  const groupShares = groupShareTexts(answer);
  const hasGroups = groupShares.size > 0;
  lines.push(`| # | Tyyppi | Nimi | Määrä | á-hinta | Alennus | Pantti | Rivin summa |${hasGroups ? ' Osuus ryhmäalennuksesta |' : ''}`);
  lines.push(`| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |${hasGroups ? ' ---: |' : ''}`);
  answer.rows.forEach((row, index) => {
    lines.push(
      `| ${index} | ${row.type === 'bottle-return' ? 'palautus' : 'tuote'} | ${escapeCell(row.name)} | ${formatQuantity(row.quantity, row.unit)} | ${row.unitPriceCents === null ? '' : formatCents(row.unitPriceCents)} | ${row.discountCents === 0 ? '' : formatCents(row.discountCents)} | ${row.depositCents === 0 ? '' : formatCents(row.depositCents)} | ${formatCents(row.totalCents)} |${hasGroups ? ` ${groupShares.get(index) ?? ''} |` : ''}`,
    );
  });
  lines.push('');
  if (hasGroups) {
    lines.push(
      'Ryhmäalennus jaetaan vain ryhmän riveille niiden summien suhteessa (A5), ei muille tuotteille. Osuus on laskennassa tarkka; tässä se on pyöristetty näyttöä varten.',
      '',
    );
  }

  const rowSum = answer.rows.reduce((sum, row) => sum + row.totalCents, 0);
  const computed = computedTotalCents(answer);
  lines.push('## Summat', '');
  lines.push('| | € |', '| --- | ---: |');
  lines.push(`| Rivit yhteensä | ${formatCents(rowSum)} |`);
  for (const group of answer.groupDiscounts) {
    lines.push(`| Ryhmäalennus riveille ${group.rowIndexes.join(', ')} | ${formatCents(group.discountCents)} |`);
  }
  if (answer.purchaseDiscountCents !== 0) {
    lines.push(`| Koko ostoksen alennus | ${formatCents(answer.purchaseDiscountCents)} |`);
  }
  lines.push(`| **Laskettu loppusumma** | **${formatCents(computed)}** |`);
  lines.push(`| Kuittiin tulostettu loppusumma | ${formatCents(answer.printedTotalCents)} |`);
  if (answer.printedTotalCents !== null && computed !== answer.printedTotalCents) {
    lines.push(`| ⚠️ Erotus | ${formatCents(computed - answer.printedTotalCents)} |`);
  }
  lines.push('');

  lines.push('## Kuitti', '');
  if (isPdf) lines.push(`[Avaa PDF](<${receiptPath}>)`);
  else lines.push(`![Kuitti](<${receiptPath}>)`);
  lines.push('');
  return lines.join('\n');
}
