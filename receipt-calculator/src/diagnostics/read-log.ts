/**
 * The log lines of reading a receipt and the usage summary computed from them, for the
 * final test on the iPhone (EV-04 no crashes, EV-05 time). The lines hold no receipt
 * content: kind, size, counts and times only. Lines and their parsing live together so
 * they cannot drift apart.
 */
import type { LogEntry } from '../../../shared/receipt-browser/diagnostics/log.ts';
import { formatBytes } from '../../../shared/ui/format.ts';

const seconds = (ms: number): string => (ms / 1000).toFixed(1).replace('.', ',');

export const readLogText = {
  start: (pdf: boolean, type: string, bytes: number): string => `Luku alkaa: ${pdf ? 'PDF' : 'kuva'}, ${type || 'tuntematon tyyppi'}, ${formatBytes(bytes)}.`,
  /** `ms`: what the user waited, without the first model download (EV-05, EV-06). */
  done: (pdf: boolean, rows: number, issues: number, ms: number): string =>
    `Luku valmis (${pdf ? 'PDF' : 'kuva'}): ${rows} riviä, ${issues} tarkistettavaa, ${seconds(ms)} s.`,
  noRows: (ms: number): string => `Luku valmis, ei ostosrivejä (${seconds(ms)} s).`,
  failed: (failure: string, detail: string): string => `Luku epäonnistui (${failure}): ${detail}`,
  cancelled: (): string => 'Luku keskeytettiin.',
  interrupted: (kind: string, startedAt: string, hidden: boolean): string => `Edellinen luku keskeytyi (${kind}, alkoi ${startedAt}${hidden ? ', taustalla' : ''}).`,
  modelsDownloaded: (ms: number): string => `Mallit ladattu (${seconds(ms)} s).`,
};

export interface ReadStats {
  started: number;
  images: number;
  pdfs: number;
  /** Read with rows. */
  done: number;
  noRows: number;
  failed: number;
  cancelled: number;
  /** The app closed during a read in the foreground: a crash (EV-04). */
  crashed: number;
  /** The app closed during a read while in the background (iOS, or closed by the user). */
  closedInBackground: number;
  /** Started reads with no outcome line: still running, or lines lost (log limit, storage). */
  unknown: number;
  /** Seconds of the successful photo reads (PDFs take well under a second and are left out, EV-05). */
  medianSeconds: number | null;
  maxSeconds: number | null;
}

const parseSeconds = (text: string): number => Number(text.replace(',', '.'));

export function readStats(entries: readonly LogEntry[]): ReadStats {
  const stats: ReadStats = {
    started: 0,
    images: 0,
    pdfs: 0,
    done: 0,
    noRows: 0,
    failed: 0,
    cancelled: 0,
    crashed: 0,
    closedInBackground: 0,
    unknown: 0,
    medianSeconds: null,
    maxSeconds: null,
  };
  const times: number[] = [];
  for (const { message } of entries) {
    let m: RegExpExecArray | null;
    if ((m = /^Luku alkaa: (PDF|kuva),/.exec(message))) {
      stats.started++;
      if (m[1] === 'PDF') stats.pdfs++;
      else stats.images++;
    } else if ((m = /^Luku valmis \((PDF|kuva)\): \d+ riviä, \d+ tarkistettavaa, ([\d,]+) s\.$/.exec(message))) {
      stats.done++;
      if (m[1] === 'kuva') times.push(parseSeconds(m[2]!));
    } else if (/^Luku valmis, ei ostosrivejä/.test(message)) stats.noRows++;
    else if (/^Luku epäonnistui /.test(message)) stats.failed++;
    else if (message === readLogText.cancelled()) stats.cancelled++;
    else if ((m = /^Edellinen luku keskeytyi \(.*?(, taustalla)?\)\.$/.exec(message))) {
      if (m[1]) stats.closedInBackground++;
      else stats.crashed++;
    }
  }
  const ended = stats.done + stats.noRows + stats.failed + stats.cancelled + stats.crashed + stats.closedInBackground;
  stats.unknown = Math.max(0, stats.started - ended);
  if (times.length > 0) {
    const sorted = [...times].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    stats.medianSeconds = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
    stats.maxSeconds = sorted.at(-1)!;
  }
  return stats;
}

const s = (n: number): string => n.toFixed(1).replace('.', ',');

/** One short paragraph for the settings; the numbers the final test asks for. */
export function readStatsText(stats: ReadStats): string {
  if (stats.started === 0) return 'Ei luettuja kuitteja tämän lokin aikana.';
  const parts = [
    `Luettu ${stats.started} kertaa (kuvia ${stats.images}, PDF:iä ${stats.pdfs}): onnistui ${stats.done}`,
    stats.noRows > 0 ? `ei rivejä ${stats.noRows}` : '',
    stats.failed > 0 ? `virhe ${stats.failed}` : '',
    stats.cancelled > 0 ? `keskeytetty ${stats.cancelled}` : '',
    stats.closedInBackground > 0 ? `suljettu taustalla ${stats.closedInBackground}` : '',
    stats.unknown > 0 ? `kesken tai tuntematon ${stats.unknown}` : '',
  ].filter((p) => p !== '');
  const crash = stats.crashed === 0 ? 'Kaatumisia: 0.' : `Kaatumisia: ${stats.crashed} (sovellus sulkeutui kesken luvun).`;
  const time = stats.medianSeconds === null ? '' : ` Kuvan lukuaika: mediaani ${s(stats.medianSeconds)} s, pisin ${s(stats.maxSeconds!)} s.`;
  return `${parts.join(', ')}. ${crash}${time}`;
}
