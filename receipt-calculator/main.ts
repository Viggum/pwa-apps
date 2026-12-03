import './receipt-calculator.css';
import { setupServiceWorker } from '../shared/pwa/service-worker-client.ts';
import { renderStorageDiagnostics } from '../shared/pwa/storage-diagnostics.ts';
import { appendLog, appStorage, clearLog, markRunEnded, markRunHidden, markRunStarted, readLog, takeInterruptedRun } from '../shared/receipt-browser/diagnostics/log.ts';
import { browserModelEnv, deleteModels, downloadModels, loadModels, MODEL_TOTAL_BYTES, modelStatus } from '../shared/receipt-browser/models/model-store.ts';
import { recognizeReceipt } from '../shared/receipt-browser/recognition/client.ts';
import { isPdf, recognizePdf } from '../shared/receipt-browser/recognition/pdf.ts';
import { formatBytes, formatCents } from '../shared/ui/format.ts';
import { APP_VERSION } from './src/app-version.ts';
import { canRetry, classifyReadError, failureText, progressView, type ReadFailure } from './src/recognition/read-messages.ts';
import { readReceipt, type ReadDeps } from './src/recognition/read-receipt.ts';
import { calculationFromDraft, type Calculation } from './src/state/calculation.ts';
import { rowIssues, summarize } from './src/state/summary.ts';
import { loadCalculation, saveCalculation } from './src/storage/calculation-store.ts';
import { extraLines, resumeText, rowDetail, rowName, rowsText, totalText } from './src/views/result-texts.ts';

/** Prefix for every cache name and storage key of this app (TS-04). Must match sw.js. */
const APP_ID = 'receipt-calculator';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text; // recognised text is untrusted (TS-02): text only, never HTML
  if (className) node.className = className;
  return node;
}

const errorText = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));

const ui = {
  file: byId<HTMLInputElement>('file'),
  crash: byId('crash'),
  views: {
    start: byId('view-start'),
    reading: byId('view-reading'),
    error: byId('view-error'),
    result: byId('view-result'),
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
  resultSummary: byId('result-summary'),
  resultTotal: byId('result-total'),
  resultSaved: byId('result-saved'),
  resultRows: byId('result-rows'),
  resultExtra: byId('result-extra'),
  resultBack: byId<HTMLButtonElement>('result-back'),
  modelStatus: byId('model-status'),
  modelProgress: byId<HTMLProgressElement>('model-progress'),
  modelDownload: byId<HTMLButtonElement>('model-download'),
  modelDelete: byId<HTMLButtonElement>('model-delete'),
  version: byId('version'),
  update: byId<HTMLButtonElement>('update'),
  storage: byId('storage'),
  log: byId('log'),
  clearLog: byId<HTMLButtonElement>('clear-log'),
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

// ---- Log and busy state ----

function log(level: 'info' | 'warn' | 'error', message: string): void {
  appendLog(store, level, message);
  renderLog();
}

function renderLog(): void {
  const entries = readLog(store);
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
  for (const button of [ui.modelDownload, ui.modelDelete, ui.update, ui.resumeButton, ui.retry]) button.disabled = value;
}

// iOS may close a home-screen app in the background; such an interruption is not a crash.
document.addEventListener('visibilitychange', () => {
  if (busy && document.hidden) markRunHidden(store);
});

// ---- Views ----

type View = keyof typeof ui.views;

function show(view: View): void {
  for (const [name, section] of Object.entries(ui.views)) section.hidden = name !== view;
  window.scrollTo(0, 0);
}

function showStart(): void {
  currentFile = null;
  const calc = loadCalculation(store);
  ui.resume.hidden = calc === null;
  if (calc !== null) ui.resumeText.textContent = resumeText(calc, summarize(calc));
  show('start');
}

function showError(failure: ReadFailure): void {
  ui.errorText.textContent = failureText(failure);
  ui.retry.hidden = !canRetry(failure) || currentFile === null;
  show('error');
}

function showResult(calc: Calculation, saved: boolean): void {
  const summary = summarize(calc);
  ui.resultSummary.textContent = rowsText(calc, summary);
  ui.resultTotal.textContent = totalText(summary);
  ui.resultSaved.textContent = saved
    ? 'Laskelma säilyy tällä laitteella 24 tuntia kuitin lukemisesta. Kuvaa ei tallenneta.'
    : 'Laskelmaa ei voitu tallentaa (tallennustila täynnä?). Se katoaa, jos sovellus suljetaan.';
  ui.resultRows.replaceChildren(
    ...calc.rows.map((row) => {
      const detail = rowDetail(row);
      const li = element('li', '', rowIssues(row).length > 0 ? 'issue' : '');
      li.append(element('span', rowName(row), 'name'), element('span', `${formatCents(row.totalCents)} €`, 'amount'));
      if (detail !== '') li.append(element('span', detail, 'detail'));
      return li;
    }),
  );
  ui.resultExtra.replaceChildren(...extraLines(calc).map((text) => element('li', text)));
  show('result');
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
    log('info', `Luku alkaa: ${pdf ? 'PDF' : 'kuva'}, ${file.type || 'tuntematon tyyppi'}, ${formatBytes(file.size)}.`);
    const result = await readReceipt(file, deps, {
      signal,
      onProgress: (phase, fraction) => {
        const view = progressView(phase, fraction, MODEL_TOTAL_BYTES);
        ui.readingLabel.textContent = `${view.label}…`;
        ui.readingProgress.value = view.value;
        ui.readingNote.textContent = view.note;
      },
    });
    const seconds = ((result.timings.totalMs ?? 0) / 1000).toFixed(1).replace('.', ',');
    if (result.modelsDownloaded) {
      log('info', `Mallit ladattu (${(((result.timings.modelDownloadMs ?? 0) / 1000).toFixed(1)).replace('.', ',')} s).`);
      void renderModelStatus();
    }
    if (result.draft.rows.length === 0) {
      log('warn', `Luku valmis, ei ostosrivejä (${seconds} s).`);
      showError(pdf ? 'pdf' : 'no-rows');
      return;
    }
    const calc = calculationFromDraft(result.draft, result.source, new Date());
    const saved = saveCalculation(store, calc);
    const summary = summarize(calc);
    log('info', `Luku valmis: ${calc.rows.length} riviä, ${summary.rowsWithIssues} tarkistettavaa, ${seconds} s.`);
    if (!saved) log('warn', 'Laskelman tallennus epäonnistui.');
    currentFile = null;
    showResult(calc, saved);
  } catch (error) {
    const failure = classifyReadError(error, { aborted: signal.aborted, pdf });
    log(failure === 'cancelled' ? 'info' : 'error', failure === 'cancelled' ? 'Luku keskeytettiin.' : `Luku epäonnistui (${failure}): ${errorText(error)}`);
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
ui.resultBack.addEventListener('click', showStart);
ui.resumeButton.addEventListener('click', () => {
  const calc = loadCalculation(store);
  if (calc === null) showStart();
  else showResult(calc, true);
});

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
  appendLog(store, 'warn', `Edellinen luku keskeytyi (${interrupted.receiptId}, alkoi ${interrupted.startedAt}${interrupted.hidden ? ', taustalla' : ''}).`);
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
