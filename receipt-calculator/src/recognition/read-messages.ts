/**
 * Finnish texts of reading a receipt: the progress of each phase and what went wrong
 * (VR-04, VR-05, VR-19). No DOM, so they can be tested in Node.
 */
import { STAGES } from '../../../shared/receipt-browser/recognition/protocol.ts';
import { formatBytes } from '../../../shared/ui/format.ts';
import { ModelDownloadError, ModelsUnavailableError, type ReadPhase } from './read-receipt.ts';

const PHASE_LABELS: Record<ReadPhase, string> = {
  pdf: 'Luetaan PDF-kuittia',
  download: 'Ladataan tunnistusmalleja',
  models: 'Valmistellaan tunnistusta',
  decode: 'Avataan kuvaa',
  prepare: 'Käsitellään kuvaa',
  load: 'Käynnistetään tunnistusta',
  detect: 'Etsitään tekstiä',
  recognize: 'Luetaan tekstiä',
  parse: 'Kootaan ostosrivit',
};

export interface ProgressView {
  label: string;
  /** 0–1 for the progress bar. */
  value: number;
  /** Extra line under the label, or ''. */
  note: string;
}

/**
 * The image stages share one bar (as in the receipt-lab), so it does not restart at
 * each stage. A PDF and the model download have bars of their own.
 */
export function progressView(phase: ReadPhase, fraction: number, modelBytes: number): ProgressView {
  const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  const label = PHASE_LABELS[phase];
  if (phase === 'download') {
    return { label, value: f, note: `Vain ensimmäisellä kerralla: ${formatBytes(Math.round(modelBytes * f))} / ${formatBytes(modelBytes)}, tältä sivustolta.` };
  }
  if (phase === 'pdf') return { label, value: f, note: '' };
  if (phase === 'models') return { label, value: 0, note: '' };
  return { label, value: (STAGES.indexOf(phase) + f) / STAGES.length, note: '' };
}

/** Why reading failed, for choosing the message. */
export type ReadFailure = 'cancelled' | 'model-download' | 'storage-full' | 'models-unavailable' | 'stalled' | 'memory' | 'image' | 'pdf' | 'pdf-password' | 'no-rows' | 'other';

/** Errors that mean the PDF file cannot be read (pdf.js structure errors, our RangeError limits). */
const PDF_FILE_ERRORS = new Set(['InvalidPDFException', 'MissingPDFException', 'FormatError', 'RangeError']);

const errorName = (error: unknown): string => (error instanceof Error ? error.name : '');
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function classifyReadError(error: unknown, options: { aborted: boolean; pdf: boolean }): ReadFailure {
  if (options.aborted) return 'cancelled';
  const name = errorName(error);
  const message = errorMessage(error);
  if (error instanceof ModelDownloadError) {
    const cause = errorName(error.cause);
    return cause === 'QuotaExceededError' ? 'storage-full' : 'model-download';
  }
  if (error instanceof ModelsUnavailableError) return 'models-unavailable';
  if (name === 'QuotaExceededError') return 'storage-full';
  if (/stalled/i.test(message)) return 'stalled';
  if (/memory|allocation failed|\bOOM\b/i.test(message)) return 'memory';
  if (options.pdf) {
    if (name === 'PasswordException') return 'pdf-password';
    // Only pdf.js's own structure errors and our size limits mean the file itself is the problem;
    // e.g. a failed load of pdf.js (no network after an update) is worth a retry.
    if (PDF_FILE_ERRORS.has(name)) return 'pdf';
    return 'other';
  }
  if (name === 'InvalidStateError' || name === 'EncodingError' || /decode|image size/i.test(message)) return 'image';
  return 'other';
}

const FAILURE_TEXTS: Record<ReadFailure, string> = {
  cancelled: 'Luku keskeytettiin.',
  'model-download': 'Tunnistusmallien lataus epäonnistui. Tarkista verkkoyhteys ja yritä uudelleen. Mallit ladataan vain ensimmäisellä kerralla.',
  'models-unavailable': 'Tunnistusmallit puuttuivat tältä laitteelta tai olivat vioittuneet. Yritä uudelleen, niin ne ladataan uudestaan (vaatii verkon).',
  'storage-full': 'Laitteella ei ole tilaa tunnistusmalleille. Vapauta tilaa ja yritä uudelleen.',
  stalled: 'Tunnistus pysähtyi eikä edennyt. Yritä uudelleen; jos sama toistuu, ota kuitista uusi kuva.',
  memory: 'Laitteen muisti loppui kesken luvun. Sulje muita sovelluksia ja yritä uudelleen.',
  image: 'Kuvaa ei voitu avata. Valitse valokuva (esim. JPEG tai HEIC) tai kuitin PDF.',
  pdf: 'PDF:stä ei löytynyt luettavaa kuittia. Sähköisen kuitin PDF luetaan suoraan; skannattu PDF ei toimi, ota silloin kuitista valokuva.',
  'pdf-password': 'PDF on suojattu salasanalla, eikä sitä voi lukea.',
  'no-rows': 'Kuitista ei löytynyt ostosrivejä. Ota kuva suoraan edestä ja hyvässä valossa niin, että koko kuitti näkyy, tai käytä sähköisen kuitin PDF:ää.',
  other: 'Kuitin lukeminen epäonnistui. Yritä uudelleen tai valitse toinen kuva.',
};

export function failureText(failure: ReadFailure): string {
  return FAILURE_TEXTS[failure];
}

/** A retry with the same file is worth offering (not for a file that cannot be read). */
export function canRetry(failure: ReadFailure): boolean {
  return failure !== 'image' && failure !== 'pdf' && failure !== 'pdf-password' && failure !== 'no-rows';
}
