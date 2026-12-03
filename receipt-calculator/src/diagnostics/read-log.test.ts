import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../../../shared/receipt-browser/diagnostics/log.ts';
import { readLogText, readStats, readStatsText } from './read-log.ts';

const entries = (...messages: string[]): LogEntry[] => messages.map((message) => ({ at: '2026-12-03T12:00:00.000Z', level: 'info', message }));

describe('read log and its summary (EV-04, EV-05)', () => {
  it('counts reads, outcomes, crashes and closes in the background from the lines it writes', () => {
    const log = entries(
      readLogText.start(false, 'image/jpeg', 2_400_000),
      readLogText.modelsDownloaded(4200),
      readLogText.done(false, 23, 4, 8100),
      readLogText.start(true, 'application/pdf', 40_000),
      readLogText.done(true, 9, 0, 300),
      readLogText.start(false, '', 1_000_000),
      readLogText.cancelled(),
      readLogText.start(false, 'image/heic', 3_000_000),
      readLogText.interrupted('image', '2026-12-03T12:01:00.000Z', true),
      readLogText.start(false, 'image/heic', 3_000_000),
      readLogText.interrupted('image', '2026-12-03T12:02:00.000Z', false),
      readLogText.start(false, 'image/png', 500_000),
      readLogText.noRows(2000),
      readLogText.start(true, 'application/pdf', 1000),
      readLogText.failed('pdf', 'InvalidPDFException: Invalid PDF structure.'),
      readLogText.start(false, 'image/jpeg', 2_000_000),
      readLogText.done(false, 10, 1, 12_500),
      readLogText.start(false, 'image/jpeg', 2_000_000),
      'Mallit poistettu.',
    );
    const stats = readStats(log);
    expect(stats).toEqual({
      started: 9,
      images: 7,
      pdfs: 2,
      done: 3,
      noRows: 1,
      failed: 1,
      cancelled: 1,
      crashed: 1,
      closedInBackground: 1,
      unknown: 1,
      medianSeconds: 10.3, // photos only: 8,1 and 12,5
      maxSeconds: 12.5,
    });
    expect(readStatsText(stats)).toBe(
      'Luettu 9 kertaa (kuvia 7, PDF:iä 2): onnistui 3, ei rivejä 1, virhe 1, keskeytetty 1, suljettu taustalla 1, kesken tai tuntematon 1. Kaatumisia: 1 (sovellus sulkeutui kesken luvun). Kuvan lukuaika: mediaani 10,3 s, pisin 12,5 s.',
    );
  });

  it('reports no crashes plainly, leaves PDFs out of the time and handles an empty log', () => {
    const stats = readStats(
      entries(readLogText.start(true, 'application/pdf', 1), readLogText.done(true, 1, 0, 300), readLogText.start(false, 'image/jpeg', 1), readLogText.done(false, 1, 0, 6000)),
    );
    expect(stats.medianSeconds).toBe(6);
    expect(readStatsText(stats)).toBe('Luettu 2 kertaa (kuvia 1, PDF:iä 1): onnistui 2. Kaatumisia: 0. Kuvan lukuaika: mediaani 6,0 s, pisin 6,0 s.');
    expect(readStatsText(readStats([]))).toBe('Ei luettuja kuitteja tämän lokin aikana.');
  });

  it('keeps receipt content out of the lines', () => {
    expect(readLogText.done(false, 12, 3, 4567)).toBe('Luku valmis (kuva): 12 riviä, 3 tarkistettavaa, 4,6 s.');
  });
});
