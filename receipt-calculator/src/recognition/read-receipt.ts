/**
 * Reads one receipt file into a draft (VR-01, VR-02, VR-04, VR-19): a PDF with its text
 * layer (M5), an image with on-device recognition (M1) in a worker. Downloads the models
 * first when they are missing. The file stays in memory only (TS-03).
 *
 * The browser services are passed in, so the flow can be tested without a browser.
 */
import type { PdfRecognitionResult } from '../../../shared/receipt-browser/recognition/pdf.ts';
import type { RecognitionModels, RecognitionResult, RecognizeOptions, Stage } from '../../../shared/receipt-browser/recognition/client.ts';
import type { DownloadProgress, LoadedModels, ModelStatus } from '../../../shared/receipt-browser/models/model-store.ts';
import type { ReceiptDraft } from '../../../shared/receipt-core/types.ts';

/** Where reading is; image stages come from the recognition worker. */
export type ReadPhase = 'pdf' | 'download' | 'models' | Stage;

export interface ReadDeps {
  isPdf(file: File): boolean;
  recognizePdf(file: File, options: { signal?: AbortSignal; onProgress?: (fraction: number) => void }): Promise<PdfRecognitionResult>;
  modelStatus(): Promise<ModelStatus>;
  downloadModels(options: { signal?: AbortSignal; onProgress?: (progress: DownloadProgress) => void }): Promise<void>;
  loadModels(): Promise<LoadedModels | null>;
  recognizeReceipt(file: File, models: RecognitionModels, options: RecognizeOptions): Promise<RecognitionResult>;
}

export interface ReadOptions {
  signal?: AbortSignal;
  /** Phase and 0–1 progress within it. */
  onProgress?: (phase: ReadPhase, fraction: number) => void;
}

export interface ReadResult {
  draft: ReceiptDraft;
  source: 'image' | 'pdf';
  /** Milliseconds per step, for the log (no receipt content). */
  timings: Record<string, number>;
  /** The models were downloaded during this read (EV-06: first download measured separately). */
  modelsDownloaded: boolean;
}

/** Thrown when the models could not be downloaded (e.g. no network). */
export class ModelDownloadError extends Error {
  override name = 'ModelDownloadError';
}

/**
 * Thrown when the stored models are missing (e.g. iOS cleared the cache) or failed the
 * check (the broken file was removed). Retrying downloads them again.
 */
export class ModelsUnavailableError extends Error {
  override name = 'ModelsUnavailableError';
}

export async function readReceipt(file: File, deps: ReadDeps, options: ReadOptions = {}): Promise<ReadResult> {
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  if (deps.isPdf(file)) {
    onProgress?.('pdf', 0);
    const pdf = await deps.recognizePdf(file, { signal, onProgress: (f) => onProgress?.('pdf', f) });
    return { draft: pdf.draft, source: 'pdf', timings: { ...pdf.timings }, modelsDownloaded: false };
  }

  const timings: Record<string, number> = {};
  let modelsDownloaded = false;
  if (!(await deps.modelStatus()).complete) {
    onProgress?.('download', 0);
    const started = performance.now();
    try {
      await deps.downloadModels({
        signal,
        onProgress: ({ loadedBytes, totalBytes }) => onProgress?.('download', totalBytes === 0 ? 1 : loadedBytes / totalBytes),
      });
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      throw new ModelDownloadError(error instanceof Error ? error.message : String(error), { cause: error });
    }
    timings.modelDownloadMs = performance.now() - started;
    modelsDownloaded = true;
  }
  signal?.throwIfAborted();

  onProgress?.('models', 0);
  const readStarted = performance.now();
  let models;
  try {
    models = await deps.loadModels();
  } catch (error) {
    throw new ModelsUnavailableError(error instanceof Error ? error.message : String(error), { cause: error });
  }
  if (models === null) throw new ModelsUnavailableError('Models missing from the cache.');
  timings.modelReadMs = performance.now() - readStarted;
  signal?.throwIfAborted();

  const result = await deps.recognizeReceipt(file, models, { signal, onProgress });
  return { draft: result.draft, source: 'image', timings: { ...timings, ...result.timings }, modelsDownloaded };
}
