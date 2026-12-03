import './receipt-lab.css';
import { setupServiceWorker } from '../shared/pwa/service-worker-client.ts';
import { renderStorageDiagnostics } from '../shared/pwa/storage-diagnostics.ts';
import { APP_VERSION } from './src/app-version.ts';
import { removeLegacyData } from './src/diagnostics/legacy-cleanup.ts';
import { appendLog, appStorage, clearLog, markRunEnded, markRunHidden, markRunStarted, readLog, takeInterruptedRun } from '../shared/receipt-browser/diagnostics/log.ts';
import { buildExport, exportFileName, nextAttempt, shareOrDownload, type LabRun } from './src/diagnostics/results-export.ts';
import { clearRuns, freshRuns, loadRuns, saveRuns } from './src/diagnostics/run-store.ts';
import { browserModelEnv, MODEL_TOTAL_BYTES, deleteModels, downloadModels, loadModels, modelStatus } from '../shared/receipt-browser/models/model-store.ts';
import { recognizeReceipt, type RecognitionResult, type Stage } from '../shared/receipt-browser/recognition/client.ts';
import { isPdf, recognizePdf } from '../shared/receipt-browser/recognition/pdf.ts';
import { STAGES } from '../shared/receipt-browser/recognition/protocol.ts';
import type { ReceiptDraft } from '../shared/receipt-core/types.ts';
import {
  RECEIPT_ID_PATTERN,
  formatBytes,
  formatCents,
  formatMs,
  formatQuantity,
  labRunFromResult,
  runLogMessage,
  summarizeDraft,
} from './src/ui/format.ts';

/** Prefix for every cache name and storage key of this app (TS-04). Must match sw.js. */
const APP_ID = 'receipt-lab';

const STAGE_LABELS: Record<Stage, string> = {
  decode: 'Kuvan purku',
  prepare: 'Esikäsittely',
  load: 'Mallien käynnistys',
  detect: 'Tekstin paikannus',
  recognize: 'Tekstin tunnistus',
  parse: 'Jäsennys',
};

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
  crash: byId('crash'),
  modelStatus: byId('model-status'),
  modelProgress: byId<HTMLProgressElement>('model-progress'),
  modelDownload: byId<HTMLButtonElement>('model-download'),
  modelDelete: byId<HTMLButtonElement>('model-delete'),
  receiptId: byId<HTMLInputElement>('receipt-id'),
  receiptFile: byId<HTMLInputElement>('receipt-file'),
  run: byId<HTMLButtonElement>('run'),
  cancel: byId<HTMLButtonElement>('cancel'),
  runProgress: byId<HTMLProgressElement>('run-progress'),
  runStatus: byId('run-status'),
  result: byId('result'),
  resultSummary: byId('result-summary'),
  resultRows: byId('result-rows').querySelector('tbody')!,
  resultWarnings: byId('result-warnings'),
  resultTimings: byId('result-timings'),
  runsSummary: byId('runs-summary'),
  runs: byId('runs'),
  exportButton: byId<HTMLButtonElement>('export'),
  clearRunsButton: byId<HTMLButtonElement>('clear-runs'),
  log: byId('log'),
  clearLogButton: byId<HTMLButtonElement>('clear-log'),
  storage: byId('storage'),
  update: byId<HTMLButtonElement>('update'),
};

const store = localStorage;
/** Log and run marker keys under this app's prefix (TS-04). */
const diagnostics = appStorage(localStorage, APP_ID);
const modelEnv = browserModelEnv(APP_ID);
let runs: LabRun[] = loadRuns(store);
let busy = false;
let controller: AbortController | null = null;

function log(level: 'info' | 'warn' | 'error', message: string): void {
  appendLog(diagnostics, level, message);
  renderLog();
}

function renderLog(): void {
  const entries = readLog(diagnostics);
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
  // The update button reloads the page, which crash detection would report as a crash.
  for (const button of [ui.modelDownload, ui.modelDelete, ui.run, ui.clearRunsButton, ui.update]) button.disabled = value;
  ui.cancel.hidden = !value;
}

// iOS may close a home-screen app in the background; such an interruption is not a crash.
document.addEventListener('visibilitychange', () => {
  if (busy && document.hidden) markRunHidden(diagnostics);
});

async function renderModelStatus(): Promise<boolean> {
  try {
    const status = await modelStatus(modelEnv);
    ui.modelStatus.textContent = status.complete
      ? `Mallit tallessa tällä laitteella (${formatBytes(status.storedBytes)}).`
      : status.storedFiles === 0
        ? `Malleja ei ole ladattu (${formatBytes(MODEL_TOTAL_BYTES)}). Ne ladataan tältä sivustolta ensimmäisellä tunnistuskerralla.`
        : `Mallit ovat vajaat (${status.storedFiles}/3 tiedostoa). Lataa ne uudelleen.`;
    ui.modelDownload.textContent = status.complete ? 'Lataa mallit uudelleen' : 'Lataa mallit';
    return status.complete;
  } catch (error) {
    ui.modelStatus.textContent = `Mallien tilaa ei voitu lukea: ${errorText(error)}`;
    return false;
  } finally {
    void renderStorageDiagnostics(APP_ID, ui.storage);
  }
}

/** Downloads models with progress; returns the elapsed time. Throws on failure or abort. */
async function download(force: boolean, signal?: AbortSignal): Promise<number> {
  const started = performance.now();
  ui.modelProgress.hidden = false;
  ui.modelProgress.value = 0;
  try {
    await downloadModels(
      {
        force,
        signal,
        onProgress: ({ loadedBytes, totalBytes }) => {
          ui.modelProgress.value = totalBytes === 0 ? 1 : loadedBytes / totalBytes;
          ui.modelStatus.textContent = `Ladataan malleja… ${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)}`;
        },
      },
      modelEnv,
    );
  } finally {
    ui.modelProgress.hidden = true;
  }
  const elapsed = performance.now() - started;
  log('info', `Mallit ladattu ja tarkistettu (${formatMs(elapsed)}).`);
  return elapsed;
}

/** Shows a finished run. `details` are extra lines (image size, pages); `engineWarnings` those not in the draft. */
function renderResult(run: LabRun, draft: ReceiptDraft, details: string[], engineWarnings: readonly string[] = []): void {
  const summary = summarizeDraft(draft);
  const total =
    summary.printedCents === null
      ? `Loppusummaa ei löytynyt. Rivien summa ${formatCents(summary.computedCents)} €.`
      : summary.differenceCents === 0
        ? `Loppusumma ${formatCents(summary.printedCents)} € täsmää rivien summaan.`
        : `Loppusumma ${formatCents(summary.printedCents)} €, rivien summa ${formatCents(summary.computedCents)} €, erotus ${formatCents(summary.differenceCents!)} €.`;
  ui.resultSummary.textContent = `${run.receiptId} ajo ${run.attempt}: ${summary.rows} riviä, ${summary.flaggedRows} tarkistettavaa. ${total}`;

  ui.resultRows.replaceChildren(
    ...draft.rows.map((row) => {
      const tr = element('tr', '', row.flags.length > 0 ? 'flagged' : '');
      tr.append(
        element('td', row.type === 'bottle-return' ? `${row.name} (pullopalautus)` : row.name),
        element('td', formatQuantity(row.quantity, row.unit)),
        element('td', formatCents(row.totalCents), 'num'),
        element('td', row.flags.join(', '), 'flags'),
      );
      return tr;
    }),
  );
  const extra = [
    ...draft.groupDiscounts.map((g) => `Ryhmäalennus ${formatCents(g.discountCents)} € (${g.rowIndexes.length} riviä)`),
    ...(draft.purchaseDiscountCents !== 0 ? [`Ostoksen alennus ${formatCents(draft.purchaseDiscountCents)} €`] : []),
    ...draft.warnings.map((w) => `Varoitus: ${w}`),
    ...engineWarnings.filter((w) => !draft.warnings.includes(w)).map((w) => `Tunnistus: ${w}`),
  ];
  ui.resultWarnings.replaceChildren(...extra.map((text) => element('li', text)));
  ui.resultTimings.replaceChildren(
    ...Object.entries(run.timings).map(([stage, ms]) => element('li', `${stage}: ${formatMs(ms)}`)),
    ...details.map((text) => element('li', text)),
  );
  ui.result.hidden = false;
}

function imageDetails(run: LabRun, result: RecognitionResult): string[] {
  return [
    `Kuva tunnistuksessa ${result.imageSize.width} × ${result.imageSize.height} px`,
    `WebAssembly-muisti: ${run.wasmMemoryMb === undefined ? 'ei saatavilla' : `${run.wasmMemoryMb} Mt`}`,
  ];
}

function renderRuns(): void {
  const ok = runs.filter((r) => r.outcome === 'ok').length;
  ui.runsSummary.textContent =
    runs.length === 0
      ? 'Ei ajoja. Tulokset säilyvät tällä laitteella enintään 24 tuntia; vie ne sitä ennen.'
      : `${runs.length} ajoa, ${ok} onnistunutta. Säilyvät enintään 24 tuntia; vie ne JSON-tiedostona tietokoneelle.`;
  ui.exportButton.disabled = runs.length === 0;
  ui.runs.replaceChildren(
    ...runs
      .slice()
      .reverse()
      .map((r) => element('li', runLogMessage(r), r.outcome === 'ok' ? '' : r.outcome === 'error' ? 'error' : 'warn')),
  );
}

function recordRun(run: LabRun): void {
  runs = [...runs, run];
  if (!saveRuns(store, runs)) log('warn', 'Ajojen tallennus epäonnistui (tila täynnä?). Vie tulokset nyt.');
  log(run.outcome === 'ok' ? 'info' : run.outcome === 'error' ? 'error' : 'warn', runLogMessage(run));
  renderRuns();
}

async function runRecognition(): Promise<void> {
  const receiptId = ui.receiptId.value.trim();
  const file = ui.receiptFile.files?.[0];
  if (!RECEIPT_ID_PATTERN.test(receiptId)) {
    ui.runStatus.textContent = 'Anna kuitin tunniste (kirjaimia, numeroita, - tai _), esim. r05.';
    ui.receiptId.focus();
    return;
  }
  if (!file) {
    ui.runStatus.textContent = 'Valitse kuva.';
    return;
  }

  setBusy(true);
  controller = new AbortController();
  const { signal } = controller;
  const base = { receiptId, attempt: nextAttempt(runs, receiptId), startedAt: new Date().toISOString(), modelsDownloaded: false };
  const extraTimings: Record<string, number> = {};
  ui.result.hidden = true;
  ui.runProgress.hidden = false;
  ui.runProgress.value = 0;
  markRunStarted(diagnostics, receiptId);
  log('info', `${receiptId} #${base.attempt}: alkaa (${file.type || 'tuntematon tyyppi'}, ${formatBytes(file.size)}).`);

  try {
    if (isPdf(file)) {
      ui.runStatus.textContent = 'Luetaan PDF:n tekstiä…';
      const pdf = await recognizePdf(file, {
        signal,
        onProgress: (fraction) => {
          ui.runProgress.value = fraction;
        },
      });
      const run: LabRun = { ...base, outcome: 'ok', timings: { ...pdf.timings }, warnings: [], draft: pdf.draft };
      recordRun(run);
      renderResult(run, pdf.draft, [`PDF, ${pdf.pageCount} sivua, tekstikerros (ei kuvantunnistusta)`]);
      ui.runStatus.textContent = `Valmis (${formatMs(pdf.timings.totalMs)}).`;
      return;
    }
    if (!(await renderModelStatus())) {
      ui.runStatus.textContent = 'Ladataan malleja…';
      extraTimings.modelDownloadMs = await download(false, signal);
      base.modelsDownloaded = true;
      await renderModelStatus();
    }
    ui.runStatus.textContent = 'Luetaan malleja…';
    const readStarted = performance.now();
    const models = await loadModels(modelEnv);
    if (models === null) throw new Error('Mallit puuttuvat. Lataa ne uudelleen.');
    extraTimings.modelReadMs = performance.now() - readStarted;
    signal.throwIfAborted();

    const result = await recognizeReceipt(file, models, {
      signal,
      onProgress: (stage, fraction) => {
        ui.runProgress.value = (STAGES.indexOf(stage) + fraction) / STAGES.length;
        ui.runStatus.textContent = `${STAGE_LABELS[stage]}… ${Math.round(fraction * 100)} %`;
      },
    });
    const run = labRunFromResult(base, result, extraTimings);
    recordRun(run);
    renderResult(run, result.draft, imageDetails(run, result), result.warnings);
    ui.runStatus.textContent = `Valmis (${formatMs(result.timings.totalMs)}).`;
  } catch (error) {
    const cancelled = signal.aborted;
    recordRun({ ...base, outcome: cancelled ? 'cancelled' : 'error', error: cancelled ? undefined : errorText(error), timings: extraTimings, warnings: [] });
    ui.runStatus.textContent = cancelled ? 'Peruttu.' : `Virhe: ${errorText(error)}`;
    void renderModelStatus();
  } finally {
    markRunEnded(diagnostics);
    ui.runProgress.hidden = true;
    controller = null;
    setBusy(false);
  }
}

ui.modelDownload.addEventListener('click', () => {
  if (busy) return;
  setBusy(true);
  controller = new AbortController();
  void download(true, controller.signal)
    .catch((error: unknown) => {
      log(controller?.signal.aborted ? 'warn' : 'error', `Mallien lataus: ${controller?.signal.aborted ? 'peruttu' : errorText(error)}`);
    })
    .finally(() => {
      controller = null;
      setBusy(false);
      void renderModelStatus();
    });
});

ui.modelDelete.addEventListener('click', () => {
  if (busy || !confirm('Poistetaanko tunnistusmallit tältä laitteelta? Ne ladataan uudelleen seuraavalla tunnistuskerralla.')) return;
  void deleteModels(modelEnv)
    .then(() => log('info', 'Mallit poistettu.'))
    .catch((error: unknown) => log('error', `Mallien poisto: ${errorText(error)}`))
    .finally(() => void renderModelStatus());
});

ui.run.addEventListener('click', () => {
  if (!busy) void runRecognition();
});

ui.cancel.addEventListener('click', () => controller?.abort(new DOMException('Peruttu', 'AbortError')));

ui.exportButton.addEventListener('click', () => {
  const now = new Date();
  runs = freshRuns(runs, now); // never export runs older than 24 h (VR-18)
  renderRuns();
  const data = buildExport(runs, APP_VERSION, {
    userAgent: navigator.userAgent,
    standalone: matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
    hardwareConcurrency: navigator.hardwareConcurrency,
  }, now);
  void shareOrDownload(`${JSON.stringify(data, null, 2)}\n`, exportFileName(now))
    .then((how) => log('info', `Vienti: ${runs.length} ajoa, ${how === 'shared' ? 'jaettu' : how === 'downloaded' ? 'ladattu' : 'peruttu'}.`))
    .catch((error: unknown) => log('error', `Vienti epäonnistui: ${errorText(error)}`));
});

ui.clearRunsButton.addEventListener('click', () => {
  if (busy || runs.length === 0 || !confirm(`Poistetaanko ${runs.length} ajon tulokset? Vie ne ensin, jos tarvitset niitä.`)) return;
  runs = [];
  clearRuns(store);
  ui.result.hidden = true;
  log('info', 'Ajot tyhjennetty.');
  renderRuns();
});

ui.clearLogButton.addEventListener('click', () => {
  clearLog(diagnostics);
  renderLog();
});

// Crash detection: a run marker left from the previous page means that run never ended.
const interrupted = takeInterruptedRun(diagnostics);
if (interrupted) {
  const message = interrupted.hidden
    ? `Edellinen ajo (${interrupted.receiptId}, alkoi ${interrupted.startedAt}) keskeytyi, kun sovellus oli taustalla. iOS on voinut sulkea sen; tätä ei lasketa kaatumiseksi.`
    : `Edellinen ajo (${interrupted.receiptId}, alkoi ${interrupted.startedAt}) keskeytyi: sivu kaatui tai iOS latasi sen uudelleen, todennäköisesti muistin loppumisen vuoksi.`;
  ui.crash.textContent = message;
  ui.crash.hidden = false;
  if (RECEIPT_ID_PATTERN.test(interrupted.receiptId)) {
    recordRun({
      receiptId: interrupted.receiptId,
      attempt: nextAttempt(runs, interrupted.receiptId),
      startedAt: interrupted.startedAt,
      outcome: 'error',
      error: interrupted.hidden ? 'interrupted: page closed in the background during the run' : 'crash: page reloaded during the run',
      timings: {},
      modelsDownloaded: false,
      warnings: [],
    });
  } else {
    appendLog(diagnostics, 'error', message);
  }
}

renderLog();
renderRuns();
void renderModelStatus();
void removeLegacyData({ store, caches: 'caches' in globalThis ? caches : undefined })
  .then((deleted) => {
    if (deleted.length > 0) {
      log('info', 'V7-kokeen malli poistettu laitteelta (koe päättyi).');
      void renderStorageDiagnostics(APP_ID, ui.storage);
    }
  })
  .catch((error: unknown) => log('warn', `V7-kokeen jäänteiden poisto epäonnistui: ${error instanceof Error ? error.message : String(error)}`));
setupServiceWorker({
  appDir: `${APP_ID}/`,
  status: byId('sw-status'),
  updateButton: ui.update,
});
