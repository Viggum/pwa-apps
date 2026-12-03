/**
 * M2: Tesseract.js with Finnish + English (IMPLEMENTATION_PLAN B2) → TextBox[] (source M2),
 * one box per recognised word.
 *
 * The tesseract.js module is passed in (structural type), so this file has no
 * environment-specific code and tests can use a fake. Language data, core and worker
 * script come only from the given local paths; nothing is fetched from a CDN, and
 * `cacheMethod: 'none'` keeps tesseract.js from writing language data anywhere. The image
 * is handed over as an in-memory PGM (no file, TS-03).
 */
import type { TextBox } from '../types.ts';
import { toGray, type RasterImage } from '../preprocess/image.ts';
import type { EngineCallOptions, OcrEngine, RecognitionResult } from './engine.ts';

interface Bbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface WordLike {
  text: string;
  confidence: number;
  bbox: Bbox;
}

interface PageLike {
  blocks: { paragraphs: { lines: { words: WordLike[] }[] }[] }[] | null;
}

export interface TesseractWorkerLike {
  recognize(image: Uint8Array, options: Record<string, never>, output: { blocks: boolean; text: boolean }): Promise<{ data: PageLike }>;
  setParameters(params: Record<string, string>): Promise<unknown>;
  terminate(): Promise<unknown>;
}

export interface TesseractWorkerOptions {
  langPath: string;
  corePath: string;
  workerPath: string;
  cacheMethod: 'none';
  gzip: boolean;
  logger: (message: { status: string; progress: number }) => void;
  errorHandler: (error: unknown) => void;
}

/** The subset of tesseract.js used here. */
export interface TesseractLike {
  createWorker(langs: string[], oem: number, options: TesseractWorkerOptions): Promise<TesseractWorkerLike>;
}

/**
 * All three are required so that tesseract.js never falls back to its CDN defaults.
 * Node: langPath = models/tessdata_fast, corePath = node_modules/tesseract.js-core,
 * workerPath = tesseract.js's Node worker script. Browser (V6): URLs on the own site.
 */
export interface TesseractPaths {
  /** Folder or URL with <lang>.traineddata files, uncompressed. */
  langPath: string;
  /** tesseract.js-core folder. */
  corePath: string;
  /** tesseract.js worker script. */
  workerPath: string;
}

export interface TesseractOptions {
  languages: string[];
  /** Page segmentation mode (tesseract PSM), e.g. "3" automatic, "4" single column, "6" block. */
  pageSegMode: string;
  /**
   * Resolution given to Tesseract (user_defined_dpi). Without it Tesseract estimates the
   * resolution per image (and prints the estimate); a fixed value keeps runs comparable.
   */
  dpi: string;
}

export const DEFAULT_TESSERACT_OPTIONS: TesseractOptions = { languages: ['fin', 'eng'], pageSegMode: '4', dpi: '300' };

/** OEM 1: LSTM only (the tessdata_fast models have no legacy engine data). */
const OEM_LSTM_ONLY = 1;

/** 8-bit greyscale as a binary PGM ("P5"), a format Leptonica reads without extra libraries. */
export function encodePgm(image: RasterImage): Uint8Array {
  const header = new TextEncoder().encode(`P5\n${image.width} ${image.height}\n255\n`);
  const out = new Uint8Array(header.length + image.width * image.height);
  out.set(header, 0);
  out.set(toGray(image), header.length);
  return out;
}

/** Words of a tesseract.js page as boxes; confidence 0–100 is scaled to 0–1. */
export function wordsToBoxes(page: PageLike): TextBox[] {
  const out: TextBox[] = [];
  for (const block of page.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        for (const word of line.words) {
          const text = word.text.trim();
          if (text === '') continue;
          const { x0, y0, x1, y1 } = word.bbox;
          out.push({
            text,
            quad: [
              { x: x0, y: y0 },
              { x: x1, y: y0 },
              { x: x1, y: y1 },
              { x: x0, y: y1 },
            ],
            confidence: Math.min(1, Math.max(0, word.confidence / 100)),
            source: 'M2',
          });
        }
      }
    }
  }
  return out;
}

export function createTesseractEngine(
  tesseract: TesseractLike,
  paths: TesseractPaths,
  options: TesseractOptions = DEFAULT_TESSERACT_OPTIONS,
): OcrEngine {
  let worker: TesseractWorkerLike | null = null;
  let progress: EngineCallOptions['onProgress'];

  async function terminate(): Promise<void> {
    const w = worker;
    worker = null;
    if (w) await w.terminate();
  }

  return {
    method: 'M2',

    async load(call: EngineCallOptions = {}): Promise<void> {
      if (worker) return;
      call.signal?.throwIfAborted();
      progress = call.onProgress;
      call.onProgress?.({ stage: 'load', fraction: 0 });
      const created = await tesseract.createWorker(options.languages, OEM_LSTM_ONLY, {
        langPath: paths.langPath,
        corePath: paths.corePath,
        workerPath: paths.workerPath,
        cacheMethod: 'none',
        gzip: false,
        logger: (m) => {
          if (m.status === 'recognizing text') progress?.({ stage: 'recognize', fraction: m.progress });
        },
        errorHandler: () => {},
      });
      worker = created;
      try {
        call.signal?.throwIfAborted();
        await created.setParameters({
          tessedit_pageseg_mode: options.pageSegMode,
          preserve_interword_spaces: '1',
          user_defined_dpi: options.dpi,
        });
      } catch (err) {
        await terminate();
        throw err;
      }
      call.onProgress?.({ stage: 'load', fraction: 1 });
    },

    async recognize(image: RasterImage, call: EngineCallOptions = {}): Promise<RecognitionResult> {
      const w = worker;
      if (!w) throw new Error('M2 engine is not loaded.');
      const { signal } = call;
      signal?.throwIfAborted();
      progress = call.onProgress;
      // Tesseract cannot stop a running job, and terminating its worker does not settle the
      // pending promise. So the job races the signal: aborting rejects at once with the
      // abort reason and terminates the worker (load again to continue).
      const job = w.recognize(encodePgm(image), {}, { blocks: true, text: false });
      if (!signal) return { boxes: wordsToBoxes((await job).data), warnings: [] };
      let onAbort: () => void = () => {};
      const aborted = new Promise<never>((_, reject) => {
        onAbort = (): void => {
          reject(signal.reason);
          terminate().catch(() => {});
        };
        signal.addEventListener('abort', onAbort, { once: true });
      });
      job.catch(() => {}); // the job may still fail after an abort; that is not an error here
      try {
        const result = await Promise.race([job, aborted]);
        return { boxes: wordsToBoxes(result.data), warnings: [] };
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    },

    release: terminate,
  };
}
