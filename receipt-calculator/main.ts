import './receipt-calculator.css';
import { setupServiceWorker } from '../shared/pwa/service-worker-client.ts';
import { renderStorageDiagnostics } from '../shared/pwa/storage-diagnostics.ts';
import { appendLog, appStorage, clearLog, markRunEnded, markRunHidden, markRunStarted, readLog, takeInterruptedRun } from '../shared/receipt-browser/diagnostics/log.ts';
import { browserModelEnv, deleteModels, downloadModels, loadModels, MODEL_TOTAL_BYTES, modelStatus } from '../shared/receipt-browser/models/model-store.ts';
import { recognizeReceipt } from '../shared/receipt-browser/recognition/client.ts';
import { isPdf, recognizePdf } from '../shared/receipt-browser/recognition/pdf.ts';
import { formatBytes } from '../shared/ui/format.ts';
import { APP_VERSION } from './src/app-version.ts';
import { readLogText, readStats, readStatsText } from './src/diagnostics/read-log.ts';
import { canRetry, classifyReadError, failureText, progressView, type ReadFailure } from './src/recognition/read-messages.ts';
import { readReceipt, type ReadDeps } from './src/recognition/read-receipt.ts';
import { calculationFromDraft, emptyCalculation, type Calculation } from './src/state/calculation.ts';
import { summarize } from './src/state/summary.ts';
import { loadCalculation } from './src/storage/calculation-store.ts';
import { byId, element } from './src/views/dom.ts';
import { resumeText } from './src/views/result-texts.ts';
import { createReview } from './src/views/review.ts';

/** Prefix for every cache name and storage key of this app (TS-04). Must match sw.js. */
const APP_ID = 'receipt-calculator';

const errorText = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));

const ui = {
  file: byId<HTMLInputElement>('file'),
  crash: byId('crash'),
  views: {
    start: byId('view-start'),
    reading: byId('view-reading'),
    error: byId('view-error'),
    review: byId('view-review'),
  },
  resume: byId('resume'),
  resumeText: byId('resume-text'),
  resumeButton: byId<HTMLButtonElement>('resume-button'),
  readingLabel: byId('reading-label'),
  readingProgress: byId<HTMLProgressElement>('reading-progress'),
  readingNote: byId('reading-note'),
  cancel: byId<HTMLButtonElement>('cancel'),
  errorText: byId('error-text'),
  retry: byId<HTMLButtonElement>('retry'),
  errorBack: byId<HTMLButtonElement>('error-back'),
  errorManual: byId<HTMLButtonElement>('error-manual'),
  manual: byId<HTMLButtonElement>('manual'),
  reviewBack: byId<HTMLButtonElement>('review-back'),
  reviewMenu: byId<HTMLButtonElement>('review-menu'),
  modelStatus: byId('model-status'),
  modelProgress: byId<HTMLProgressElement>('model-progress'),
  modelDownload: byId<HTMLButtonElement>('model-download'),
  modelDelete: byId<HTMLButtonElement>('model-delete'),
  version: byId('version'),
  update: byId<HTMLButtonElement>('update'),
  storage: byId('storage'),
  log: byId('log'),
  clearLog: byId<HTMLButtonElement>('clear-log'),
  readStats: byId('read-stats'),
};

/** The log, the run marker and the calculation, all under this app's prefix (TS-04). */
const store = appStorage(localStorage, APP_ID);
const modelEnv = browserModelEnv(APP_ID);
const deps: ReadDeps = {
  isPdf,
  recognizePdf,
  modelStatus: () => modelStatus(modelEnv),
  downloadModels: (options) => downloadModels(options, modelEnv),
  loadModels: () => loadModels(modelEnv),
  recognizeReceipt,
};

let busy = false;
let controller: AbortController | null = null;
/** The chosen file, kept in memory only until it has been read, for "Yritä uudelleen" (TS-03). */
let currentFile: File | null = null;
/**
 * The file of the last read receipt, in memory only while the app is open, so the user
 * can look at it ("Näytä kuitti", user's decision 3.12.2026). Never stored (TS-03).
 */
let readReceiptFile: { file: File; createdAt: string } | null = null;

// ---- Log and busy state ----

function log(level: 'info' | 'warn' | 'error', message: string): void {
  appendLog(store, level, message);
  renderLog();
}

function renderLog(): void {
  const entries = readLog(store);
  ui.readStats.textContent = readStatsText(readStats(entries));
  ui.log.replaceChildren(
    ...(entries.length === 0
      ? [element('li', 'Loki on tyhjä.')]
      : entries
          .slice()
          .reverse()
          .map((e) => element('li', `${e.at.slice(5, 19).replace('T', ' ')} ${e.message}`, e.level === 'info' ? '' : e.level))),
  );
}

function setBusy(value: boolean): void {
  busy = value;
  document.body.classList.toggle('busy', value);
  ui.file.disabled = value;
  ui.cancel.disabled = false;
  // The update button reloads the page, which crash detection would report as a crash.
  for (const button of [ui.modelDownload, ui.modelDelete, ui.update, ui.resumeButton, ui.retry, ui.manual, ui.errorManual]) button.disabled = value;
}

// iOS may close a home-screen app in the background; such an interruption is not a crash.
document.addEventListener('visibilitychange', () => {
  if (busy && document.hidden) markRunHidden(store);
});

// ---- Views ----

type View = keyof typeof ui.views;

function show(view: View): void {
  for (const [name, section] of Object.entries(ui.views)) section.hidden = name !== view;
  // The ‹ and ⋯ buttons in the top bar belong to the review.
  ui.reviewBack.hidden = view !== 'review';
  ui.reviewMenu.hidden = view !== 'review';
  window.scrollTo(0, 0);
}

const review = createReview({
  store,
  log,
  onCleared: () => {
    readReceiptFile = null;
    showStart();
  },
});

function showStart(): void {
  currentFile = null;
  review.close();
  const calc = loadCalculation(store);
  // The file belongs to one calculation; once that is replaced or gone, let it go (C5).
  if (readReceiptFile !== null && readReceiptFile.createdAt !== calc?.createdAt) readReceiptFile = null;
  ui.resume.hidden = calc === null;
  if (calc !== null) ui.resumeText.textContent = resumeText(calc, summarize(calc));
  show('start');
}

function showError(failure: ReadFailure): void {
  ui.retry.hidden = !canRetry(failure) || currentFile === null;
  show('error');
  // The text is set after the view is shown, so VoiceOver announces the alert.
  ui.errorText.textContent = failureText(failure);
}

function showReview(calc: Calculation, options: { addRow?: boolean; saveNow?: boolean } = {}): void {
  show('review');
  const file = readReceiptFile !== null && readReceiptFile.createdAt === calc.createdAt ? readReceiptFile.file : null;
  review.open(calc, { ...options, file });
}

// ---- Reading a receipt ----

async function read(file: File): Promise<void> {
  if (busy) return;
  currentFile = file;
  const pdf = isPdf(file);
  setBusy(true);
  controller = new AbortController();
  const { signal } = controller;
  try {
    ui.crash.hidden = true;
    ui.readingLabel.textContent = 'Luetaan kuittia…';
    ui.readingProgress.value = 0;
    ui.readingNote.textContent = '';
    show('reading');
    markRunStarted(store, pdf ? 'pdf' : 'image');
    log('info', readLogText.start(pdf, file.type, file.size));
    const started = performance.now();
    let lastLabel = '';
    const result = await readReceipt(file, deps, {
      signal,
      onProgress: (phase, fraction) => {
        const view = progressView(phase, fraction, MODEL_TOTAL_BYTES);
        // Only when the phase changes: the label is a live region for VoiceOver.
        if (view.label !== lastLabel) {
          lastLabel = view.label;
          ui.readingLabel.textContent = `${view.label}…`;
        }
        ui.readingProgress.value = view.value;
        ui.readingNote.textContent = view.note;
      },
    });
    // What the user waited (models, worker, recognition), without the first model download (EV-05, EV-06).
    const totalMs = performance.now() - started - (result.timings.modelDownloadMs ?? 0);
    if (result.modelsDownloaded) {
      log('info', readLogText.modelsDownloaded(result.timings.modelDownloadMs ?? 0));
      void renderModelStatus();
    }
    if (result.draft.rows.length === 0) {
      log('warn', readLogText.noRows(totalMs));
      showError(pdf ? 'pdf' : 'no-rows');
      return;
    }
    const calc = calculationFromDraft(result.draft, result.source, new Date());
    log('info', readLogText.done(pdf, calc.rows.length, summarize(calc).rowsWithIssues, totalMs));
    readReceiptFile = { file, createdAt: calc.createdAt };
    currentFile = null;
    showReview(calc); // saves it, replacing the previous receipt (VR-17)
  } catch (error) {
    const failure = classifyReadError(error, { aborted: signal.aborted, pdf });
    log(failure === 'cancelled' ? 'info' : 'error', failure === 'cancelled' ? readLogText.cancelled() : readLogText.failed(failure, errorText(error)));
    showError(failure);
    void renderModelStatus();
  } finally {
    markRunEnded(store);
    controller = null;
    setBusy(false);
  }
}

ui.file.addEventListener('change', () => {
  const file = ui.file.files?.[0];
  ui.file.value = ''; // the same file can be chosen again
  if (file) void read(file);
});
ui.cancel.addEventListener('click', () => {
  // Reading the models or opening a PDF stops only at the next step, which can take a moment on a phone.
  ui.cancel.disabled = true;
  ui.readingLabel.textContent = 'Keskeytetään…';
  controller?.abort();
});
ui.retry.addEventListener('click', () => {
  if (currentFile !== null) void read(currentFile);
});
ui.errorBack.addEventListener('click', showStart);
ui.reviewBack.addEventListener('click', showStart);
ui.resumeButton.addEventListener('click', () => {
  const calc = loadCalculation(store);
  if (calc === null) showStart();
  else showReview(calc);
});
// Entering a receipt by hand (VR-07), e.g. when it cannot be read; replaces the previous one at its first row.
const enterByHand = (): void => {
  if (busy) return;
  currentFile = null;
  log('info', 'Kuitti syötetään käsin.');
  showReview(emptyCalculation(), { addRow: true, saveNow: false });
};
ui.manual.addEventListener('click', enterByHand);
ui.errorManual.addEventListener('click', enterByHand);

// ---- Settings: models (VR-20), version, storage, log ----

async function renderModelStatus(): Promise<void> {
  try {
    const status = await modelStatus(modelEnv);
    ui.modelStatus.textContent = status.complete
      ? `Mallit ovat tällä laitteella (${formatBytes(status.storedBytes)}).`
      : status.storedFiles === 0
        ? `Malleja ei ole ladattu (${formatBytes(MODEL_TOTAL_BYTES)}). Ne ladataan tältä sivustolta, kun kuvaat ensimmäisen kuitin. PDF-kuitti ei tarvitse malleja.`
        : `Mallit ovat vajaat (${status.storedFiles}/3 tiedostoa). Lataa ne uudelleen.`;
    ui.modelDownload.textContent = status.complete ? 'Lataa mallit uudelleen' : 'Lataa mallit';
    ui.modelDelete.hidden = status.storedFiles === 0;
  } catch (error) {
    ui.modelStatus.textContent = `Mallien tilaa ei voitu lukea: ${errorText(error)}`;
  } finally {
    void renderStorageDiagnostics(APP_ID, ui.storage);
  }
}

ui.modelDownload.addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  ui.modelProgress.hidden = false;
  ui.modelProgress.value = 0;
  try {
    await downloadModels(
      {
        force: true,
        onProgress: ({ loadedBytes, totalBytes }) => {
          ui.modelProgress.value = totalBytes === 0 ? 1 : loadedBytes / totalBytes;
          ui.modelStatus.textContent = `Ladataan malleja… ${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)}`;
        },
      },
      modelEnv,
    );
    log('info', 'Mallit ladattu uudelleen.');
  } catch (error) {
    log('error', `Mallien lataus epäonnistui: ${errorText(error)}`);
  } finally {
    ui.modelProgress.hidden = true;
    setBusy(false);
    await renderModelStatus();
  }
});

ui.modelDelete.addEventListener('click', async () => {
  if (busy || !confirm('Poistetaanko tunnistusmallit tältä laitteelta? Ne ladataan uudelleen, kun kuvaat seuraavan kuitin.')) return;
  setBusy(true);
  try {
    await deleteModels(modelEnv);
    log('info', 'Mallit poistettu.');
  } catch (error) {
    log('error', `Mallien poisto epäonnistui: ${errorText(error)}`);
  } finally {
    setBusy(false);
    await renderModelStatus();
  }
});

ui.clearLog.addEventListener('click', () => {
  clearLog(store);
  renderLog();
});

// ---- Start ----

const interrupted = takeInterruptedRun(store);
if (interrupted !== null) {
  ui.crash.textContent = interrupted.hidden
    ? 'Edellinen kuitin luku jäi kesken, kun sovellus oli taustalla. Valitse kuitti uudelleen.'
    : 'Edellinen kuitin luku keskeytyi, koska sovellus sulkeutui kesken (ehkä muisti loppui). Yritä uudelleen; jos sama toistuu, sulje muita sovelluksia tai käytä sähköisen kuitin PDF:ää.';
  ui.crash.hidden = false;
  appendLog(store, 'warn', readLogText.interrupted(interrupted.receiptId, interrupted.startedAt, interrupted.hidden === true));
}

ui.version.textContent = `Versio ${APP_VERSION}`;
renderLog();
showStart();
void renderModelStatus();
// The update reloads the page once the new worker takes over; no reading may start before that,
// or the reload would be reported as a crash on the next start.
ui.update.addEventListener('click', () => setBusy(true));
setupServiceWorker({
  appDir: `${APP_ID}/`,
  status: byId('sw-status'),
  updateButton: ui.update,
});
