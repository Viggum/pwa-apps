/**
 * V7 memory test page (decision 0010): can the iPhone run a small vision–language model
 * (Florence-2-base, int8, about 275 MB) in the browser? Measures time, WebAssembly memory
 * and crashes; it does not turn the receipt into text. Results hold no receipt content
 * (no text, no token ids), only counts, times and memory.
 */
import './receipt-lab.css';
import { APP_VERSION } from './src/app-version.ts';
import { appendLog, markRunEnded, markRunHidden, markRunStarted, readLog, takeInterruptedRun, VLM_RUN_MARKER_KEY } from './src/diagnostics/log.ts';
import { exportFileName, shareOrDownload } from './src/diagnostics/results-export.ts';
import { deleteSet, downloadSet, setStatus, totalBytes } from './src/models/model-store.ts';
import { formatBytes, formatMs } from './src/ui/format.ts';
import { VLM_MODEL_SET } from './src/vlm/manifest.ts';
import { runVlmProbe } from './src/vlm/probe-client.ts';

const RUNS_KEY = 'receipt-lab:vlm-runs';
const MAX_RUNS = 50;

interface VlmRun {
  n: number;
  startedAt: string;
  outcome: 'ok' | 'error' | 'cancelled' | 'crash' | 'background';
  /** True when the page went to the background during the run (iOS pauses it; not a model failure). */
  wasHidden?: boolean;
  error?: string;
  modelsDownloaded: boolean;
  timings: Record<string, number>;
  peakWasmMemoryMb?: number;
  wasmMemoryMbByStage?: Record<string, number>;
  tokenCount?: number;
  imageSize?: { width: number; height: number };
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const ui = {
  crash: byId('crash'),
  modelStatus: byId('model-status'),
  modelProgress: byId<HTMLProgressElement>('model-progress'),
  modelDownload: byId<HTMLButtonElement>('model-download'),
  modelDelete: byId<HTMLButtonElement>('model-delete'),
  imageFile: byId<HTMLInputElement>('image-file'),
  run: byId<HTMLButtonElement>('run'),
  cancel: byId<HTMLButtonElement>('cancel'),
  runProgress: byId<HTMLProgressElement>('run-progress'),
  runStatus: byId('run-status'),
  runsSummary: byId('runs-summary'),
  runs: byId('runs'),
  exportButton: byId<HTMLButtonElement>('export'),
  clearRuns: byId<HTMLButtonElement>('clear-runs'),
  log: byId('log'),
};

const store = localStorage;
const mb = (bytes: number): number => Math.round(bytes / (1024 * 1024));
const errorText = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));
let busy = false;
let hiddenDuringRun = false;
let controller: AbortController | null = null;

function loadRuns(): VlmRun[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(RUNS_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as VlmRun[]) : [];
  } catch {
    return [];
  }
}
let runs = loadRuns();

function saveRuns(): void {
  try {
    store.setItem(RUNS_KEY, JSON.stringify(runs.slice(-MAX_RUNS)));
  } catch {
    log('warn', 'V7: ajojen tallennus epäonnistui.');
  }
}

function log(level: 'info' | 'warn' | 'error', message: string): void {
  appendLog(store, level, message);
  renderLog();
}

function renderLog(): void {
  const entries = readLog(store).slice(-40).reverse();
  ui.log.replaceChildren(
    ...entries.map((e) => {
      const li = document.createElement('li');
      li.textContent = `${e.at.slice(5, 19).replace('T', ' ')} ${e.message}`;
      if (e.level !== 'info') li.className = e.level;
      return li;
    }),
  );
}

function runText(run: VlmRun): string {
  const head = `#${run.n}`;
  if (run.outcome !== 'ok') return `${head}: ${run.outcome}${run.error ? ` – ${run.error}` : ''}`;
  const total = run.timings.totalMs;
  return `${head}: ok, ${total === undefined ? '?' : formatMs(total)}, WASM-huippu ${run.peakWasmMemoryMb ?? '?'} Mt, ${run.tokenCount ?? 0} tokenia${run.modelsDownloaded ? ', malli ladattiin' : ''}`;
}

function renderRuns(): void {
  // B6: stop when the page crashes or restarts in at least 2 of 5 runs. Count the last five
  // attempts that ran to an end; cancelled and background-interrupted runs do not count.
  const counted = runs.filter((r) => r.outcome === 'ok' || r.outcome === 'crash' || r.outcome === 'error').slice(-5);
  const crashes = counted.filter((r) => r.outcome === 'crash').length;
  const ok = counted.filter((r) => r.outcome === 'ok').length;
  ui.runsSummary.textContent =
    runs.length === 0
      ? 'Ei ajoja. Aja koe viisi kertaa näyttö päällä; jos sivu kaatuu tai käynnistyy uudelleen vähintään kahdesti, koe lopetetaan (B6).'
      : `Viimeiset ${counted.length}/5 laskettavaa ajoa: ${ok} onnistui, ${crashes} kaatui.${crashes >= 2 ? ' Lopetusehto täyttyi: sivu kaatui vähintään kahdesti.' : ''}`;
  ui.exportButton.disabled = runs.length === 0;
  ui.runs.replaceChildren(
    ...runs
      .slice()
      .reverse()
      .map((r) => {
        const li = document.createElement('li');
        li.textContent = runText(r);
        if (r.outcome === 'crash' || r.outcome === 'error') li.className = 'error';
        else if (r.outcome !== 'ok') li.className = 'warn';
        return li;
      }),
  );
}

function record(run: VlmRun): void {
  runs = [...runs, run];
  saveRuns();
  log(run.outcome === 'ok' ? 'info' : 'error', `V7 ${runText(run)}`);
  renderRuns();
}

function setBusy(value: boolean): void {
  busy = value;
  for (const button of [ui.modelDownload, ui.modelDelete, ui.run, ui.clearRuns]) button.disabled = value;
  ui.cancel.hidden = !value;
}

async function renderModelStatus(): Promise<boolean> {
  try {
    const status = await setStatus(VLM_MODEL_SET);
    let quota = '';
    if (navigator.storage?.estimate) {
      const { usage, quota: limit } = await navigator.storage.estimate();
      if (usage !== undefined && limit !== undefined) quota = ` Tallennustilaa käytössä ${formatBytes(usage)} / ${formatBytes(limit)}.`;
    }
    ui.modelStatus.textContent = status.complete
      ? `Malli tallessa (${formatBytes(status.storedBytes)}).${quota}`
      : `Mallia ei ole ladattu (${status.storedFiles}/${VLM_MODEL_SET.files.length} tiedostoa, yhteensä ${formatBytes(totalBytes(VLM_MODEL_SET))}).${quota}`;
    ui.modelDownload.textContent = status.complete ? 'Lataa malli uudelleen' : 'Lataa malli';
    return status.complete;
  } catch (error) {
    ui.modelStatus.textContent = `Mallin tilaa ei voitu lukea: ${errorText(error)}`;
    return false;
  }
}

async function download(force: boolean, signal: AbortSignal): Promise<number> {
  const started = performance.now();
  ui.modelProgress.hidden = false;
  try {
    await downloadSet(VLM_MODEL_SET, {
      force,
      signal,
      onProgress: ({ loadedBytes, totalBytes: all }) => {
        ui.modelProgress.value = all === 0 ? 1 : loadedBytes / all;
        ui.modelStatus.textContent = `Ladataan mallia… ${formatBytes(loadedBytes)} / ${formatBytes(all)}`;
      },
    });
  } finally {
    ui.modelProgress.hidden = true;
  }
  const elapsed = performance.now() - started;
  log('info', `V7: malli ladattu ja tarkistettu (${formatMs(elapsed)}).`);
  ui.runStatus.textContent = 'Malli ladattu. Sulje sovellus ja avaa se uudelleen ennen koetta, jotta latauksen muisti vapautuu.';
  return elapsed;
}

async function runProbe(): Promise<void> {
  const file = ui.imageFile.files?.[0];
  if (!file) {
    ui.runStatus.textContent = 'Valitse kuva.';
    return;
  }
  setBusy(true);
  hiddenDuringRun = false;
  controller = new AbortController();
  const { signal } = controller;
  const base: VlmRun = { n: runs.length + 1, startedAt: new Date().toISOString(), outcome: 'ok', modelsDownloaded: false, timings: {} };
  ui.runProgress.hidden = false;
  ui.runProgress.value = 0;
  markRunStarted(store, `vlm-${base.n}`, new Date(), VLM_RUN_MARKER_KEY);
  log('info', `V7 #${base.n}: alkaa (${file.type || '?'}, ${formatBytes(file.size)}).`);
  try {
    // The download is not part of the test: its buffers would add to the memory being measured.
    if (!(await renderModelStatus())) throw new Error('Malli puuttuu. Lataa malli, sulje sovellus ja avaa se uudelleen ennen koetta.');
    const result = await runVlmProbe(file, {
      signal,
      onProgress: (stage: string, fraction: number) => {
        ui.runProgress.value = fraction;
        ui.runStatus.textContent = `${stage}… ${Math.round(fraction * 100)} %`;
      },
    });
    const byStage: Record<string, number> = {};
    for (const [stage, bytes] of Object.entries(result.wasmMemoryBytesByStage)) byStage[stage] = mb(bytes);
    record({
      ...base,
      wasHidden: hiddenDuringRun,
      timings: { ...base.timings, ...result.timings },
      peakWasmMemoryMb: mb(result.peakWasmMemoryBytes),
      wasmMemoryMbByStage: byStage,
      tokenCount: result.tokens.length,
      imageSize: result.imageSize,
    });
    ui.runStatus.textContent = `Valmis (${formatMs(result.timings.totalMs ?? 0)}).`;
  } catch (error) {
    const cancelled = signal.aborted;
    // A run cut short while the page was in the background (e.g. the stall guard firing after iOS
    // paused the page) is not a failure of the model.
    const outcome = cancelled ? 'cancelled' : hiddenDuringRun ? 'background' : 'error';
    record({ ...base, outcome, wasHidden: hiddenDuringRun, error: cancelled ? undefined : errorText(error) });
    ui.runStatus.textContent = cancelled ? 'Peruttu.' : `Virhe: ${errorText(error)}`;
  } finally {
    markRunEnded(store, VLM_RUN_MARKER_KEY);
    ui.runProgress.hidden = true;
    controller = null;
    setBusy(false);
    void renderModelStatus();
  }
}

document.addEventListener('visibilitychange', () => {
  if (busy && document.hidden) {
    hiddenDuringRun = true;
    markRunHidden(store, VLM_RUN_MARKER_KEY);
  }
});

ui.modelDownload.addEventListener('click', () => {
  if (busy) return;
  setBusy(true);
  controller = new AbortController();
  const { signal } = controller;
  void download(true, signal)
    .catch((error: unknown) => log(signal.aborted ? 'warn' : 'error', `V7: mallin lataus ${signal.aborted ? 'peruttu' : `epäonnistui: ${errorText(error)}`}`))
    .finally(() => {
      controller = null;
      setBusy(false);
      void renderModelStatus();
    });
});

ui.modelDelete.addEventListener('click', () => {
  if (busy || !confirm('Poistetaanko V7-kokeen malli (noin 275 Mt) tältä laitteelta?')) return;
  setBusy(true);
  void deleteSet(VLM_MODEL_SET)
    .then(() => log('info', 'V7: malli poistettu.'))
    .catch((error: unknown) => log('error', `V7: mallin poisto epäonnistui: ${errorText(error)}`))
    .finally(() => {
      setBusy(false);
      void renderModelStatus();
    });
});

ui.run.addEventListener('click', () => {
  if (!busy) void runProbe();
});

ui.cancel.addEventListener('click', () => controller?.abort(new DOMException('Peruttu', 'AbortError')));

ui.exportButton.addEventListener('click', () => {
  const now = new Date();
  const data = {
    format: 'receipt-lab-vlm-probe',
    version: 1,
    appVersion: APP_VERSION,
    exportedAt: now.toISOString(),
    device: { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency },
    model: { cacheName: VLM_MODEL_SET.cacheName, bytes: totalBytes(VLM_MODEL_SET) },
    runs,
  };
  void shareOrDownload(`${JSON.stringify(data, null, 2)}\n`, exportFileName(now).replace('receipt-lab-', 'receipt-lab-vlm-'))
    .then((how) => log('info', `V7: vienti ${how}.`))
    .catch((error: unknown) => log('error', `V7: vienti epäonnistui: ${errorText(error)}`));
});

ui.clearRuns.addEventListener('click', () => {
  if (busy || runs.length === 0 || !confirm(`Poistetaanko ${runs.length} V7-ajon tulokset?`)) return;
  runs = [];
  store.removeItem(RUNS_KEY);
  renderRuns();
});

// Crash detection: a run marker left from the previous page load means that run never ended.
const interrupted = takeInterruptedRun(store, VLM_RUN_MARKER_KEY);
if (interrupted) {
  const n = Number(interrupted.receiptId.replace('vlm-', '')) || runs.length + 1;
  ui.crash.textContent = interrupted.hidden
    ? `Ajo #${n} keskeytyi, kun sovellus oli taustalla. Tätä ei lasketa kaatumiseksi.`
    : `Ajo #${n} keskeytyi: sivu kaatui tai iOS latasi sen uudelleen, todennäköisesti muistin loppumisen vuoksi.`;
  ui.crash.hidden = false;
  record({
    n,
    startedAt: interrupted.startedAt,
    outcome: interrupted.hidden ? 'background' : 'crash',
    error: interrupted.hidden ? 'page closed in the background' : 'page reloaded during the run',
    modelsDownloaded: false,
    timings: {},
  });
}

renderLog();
renderRuns();
void renderModelStatus();
