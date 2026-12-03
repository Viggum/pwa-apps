/**
 * Runs a recognition method on the receipts and writes predictions for the bench:
 * testdata/runs/<run>/<id>.json (ReceiptDraft). Prints only ids, counts, times and
 * warning codes, never receipt content; test-set receipts only as aggregates (0004).
 * A failing receipt is reported and the run continues (see recognize-run.ts).
 *
 * Image methods (M1, M2) also write `_timings.json` (load and per-stage times, dev
 * receipts one by one, test set only aggregated) and `<id>.boxes.json` (the TextBox[]
 * of dev receipts, for error analysis). Everything stays in the local testdata/.
 *
 * Usage: node tools/bench/recognize-cli.ts --method M1|M2|M4|M5 --run <name> [--set dev|test|all] [--data-dir <dir>]
 *          [--max-side <px>] [--rotate-tall on|off] [--psm <n>] [--dpi <n>]
 *   M5: receipts whose file is a PDF (text layer). M4: receipts with testdata/livetext/<id>.txt.
 *   M1 (PaddleOCR), M2 (Tesseract): receipts whose file is a JPEG or PNG; models from models/ (npm run models),
 *   checked against the manifest's size and SHA-256 on every run. --max-side: longer image side
 *   (default 2400; M1 detection uses the same limit). --rotate-tall: M1 vertical-text rule.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { decode as decodeJpeg } from 'jpeg-js';
import type { ReceiptDraft, TextBox } from '../../shared/receipt-core/types.ts';
import { extractPdfText } from '../../shared/receipt-core/engines/pdf-text.ts';
import { pastedTextToBoxes } from '../../shared/receipt-core/engines/pasted-text.ts';
import type { OcrEngine } from '../../shared/receipt-core/engines/engine.ts';
import { createPaddleEngine, DEFAULT_PADDLE_OPTIONS } from '../../shared/receipt-core/engines/paddle-ocr.ts';
import { verifiedModel } from '../../shared/receipt-core/engines/model-integrity.ts';
import { parseCharacterDict } from '../../shared/receipt-core/engines/paddle-rec.ts';
import { createTesseractEngine, DEFAULT_TESSERACT_OPTIONS, type TesseractLike } from '../../shared/receipt-core/engines/tesseract.ts';
import { readJpegOrientation } from '../../shared/receipt-core/preprocess/exif.ts';
import { DEFAULT_PREPARE_OPTIONS, MAX_IMAGE_PIXELS, prepareImage, type RasterImage } from '../../shared/receipt-core/preprocess/image.ts';
import { decodePng, isPng } from '../../shared/receipt-core/preprocess/png.ts';
import { draftFromBoxes, draftFromPdfText } from '../../shared/receipt-core/parser/recognize.ts';
import { expectedFile, PADDLE_DET_FILE, PADDLE_REC_DICT_FILE, PADDLE_REC_FILE, TESSDATA_DIR, tessdataFile } from '../models/manifest.ts';
import type { SetChoice } from './report.ts';
import type { Answer } from './answer.ts';
import { loadAnswers } from './io.ts';
import { recognizeEach, summaryLines, timingLine, timingReport, type RunOutcome, type StageTimes } from './recognize-run.ts';
import { BenchError } from './validate.ts';

type Method = 'M1' | 'M2' | 'M4' | 'M5';
const METHODS: readonly Method[] = ['M1', 'M2', 'M4', 'M5'];

interface Options {
  method: Method;
  run: string;
  set: SetChoice;
  dataDir: string | null;
  /** M2 only: Tesseract page segmentation mode and resolution ("0" = Tesseract estimates). */
  psm: string;
  dpi: string;
  /** M1, M2: longer image side after downscaling. */
  maxSide: number;
  /** M1 only: PaddleOCR's vertical-text rule. */
  rotateTall: boolean;
}

const USAGE = `Käyttö: node tools/bench/recognize-cli.ts --method M1|M2|M4|M5 --run <ajon nimi> [--set dev|test|all] [--data-dir <kansio>]
         [--max-side <px>] [--rotate-tall on|off] [--psm <n>] [--dpi <n>]
  npm run recognize -- --method M1 --run m1-v4 --set dev`;

function parseOptions(argv: readonly string[]): Options {
  let method: Method | null = null;
  let run: string | null = null;
  let set: SetChoice = 'dev';
  let dataDir: string | null = null;
  let psm = DEFAULT_TESSERACT_OPTIONS.pageSegMode;
  let dpi = DEFAULT_TESSERACT_OPTIONS.dpi;
  let maxSide = DEFAULT_PREPARE_OPTIONS.maxSide;
  let rotateTall = DEFAULT_PADDLE_OPTIONS.recRotateTall;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new BenchError(`Valitsimelta ${a} puuttuu arvo.\n${USAGE}`);
      return v;
    };
    if (a === '--method') {
      const v = value();
      const m = METHODS.find((x) => x === v);
      if (m === undefined) throw new BenchError(`Tuntematon menetelmä "${v}" (${METHODS.join(', ')}).`);
      method = m;
    } else if (a === '--run') run = value();
    else if (a === '--set') {
      const v = value();
      if (v !== 'dev' && v !== 'test' && v !== 'all') throw new BenchError(`Tuntematon joukko "${v}" (dev, test tai all).`);
      set = v;
    } else if (a === '--data-dir') dataDir = value();
    else if (a === '--psm') {
      const v = value();
      if (!/^(?:[0-9]|1[0-3])$/.test(v)) throw new BenchError(`Virheellinen --psm "${v}" (0–13).`);
      psm = v;
    } else if (a === '--dpi') {
      const v = value();
      if (!/^(?:0|[1-9]\d{1,3})$/.test(v)) throw new BenchError(`Virheellinen --dpi "${v}" (0 = arvio, muuten 10–9999).`);
      dpi = v;
    } else if (a === '--max-side') {
      const v = value();
      if (!/^\d{3,5}$/.test(v) || Number(v) < 320 || Number(v) > 8000) throw new BenchError(`Virheellinen --max-side "${v}" (320–8000).`);
      maxSide = Number(v);
    } else if (a === '--rotate-tall') {
      const v = value();
      if (v !== 'on' && v !== 'off') throw new BenchError(`Virheellinen --rotate-tall "${v}" (on tai off).`);
      rotateTall = v === 'on';
    } else throw new BenchError(`Tuntematon valitsin ${a}.\n${USAGE}`);
  }
  if (method === null) throw new BenchError(`Valitsin --method puuttuu.\n${USAGE}`);
  if (run === null) throw new BenchError(`Valitsin --run puuttuu.\n${USAGE}`);
  if (!/^[A-Za-z0-9._-]+$/.test(run) || run === '.' || run === '..' || run === 'truth')
    throw new BenchError(`Virheellinen ajon nimi "${run}" (sallittu: kirjaimet, numerot, piste, alaviiva, viiva; ei "truth").`);
  return { method, run, set, dataDir, psm, dpi, maxSide, rotateTall };
}

/** Thin Node-specific part of M5: load the pdf.js legacy build (the modern build needs newer JS than Node 24). */
async function recognizePdf(file: string): Promise<ReceiptDraft> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return draftFromPdfText(await extractPdfText(pdfjs, new Uint8Array(readFileSync(file))));
}

const isImageFile = (file: string): boolean => /\.(?:jpe?g|png)$/i.test(file);

/**
 * Node-specific image decoding (the browser uses createImageBitmap in V6): JPEG with jpeg-js,
 * PNG with zlib. Both are limited: PNG inflate to the exact expected length, JPEG to
 * MAX_IMAGE_PIXELS and jpeg-js's default memory limit (512 MB; an 8 Mpx photo needs ~70 MB).
 */
function readImage(file: string, maxSide: number): RasterImage {
  const bytes = new Uint8Array(readFileSync(file));
  const prepare = { maxSide };
  if (isPng(bytes)) {
    return prepareImage(decodePng(bytes, (d, max) => new Uint8Array(inflateSync(d, { maxOutputLength: max }))), 1, prepare);
  }
  const decoded = decodeJpeg(bytes, {
    useTArray: true,
    formatAsRGBA: true,
    maxResolutionInMP: MAX_IMAGE_PIXELS / 1e6,
    maxMemoryUsageInMB: 512,
  });
  const raster: RasterImage = {
    width: decoded.width,
    height: decoded.height,
    data: new Uint8ClampedArray(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength),
  };
  return prepareImage(raster, readJpegOrientation(bytes), prepare);
}

const MODELS_DIR = fileURLToPath(new URL('../../models', import.meta.url));

/** Reads a model file and checks its size and SHA-256 against the manifest (on every use). */
async function readModel(path: string): Promise<Uint8Array> {
  const file = join(MODELS_DIR, path);
  if (!existsSync(file)) throw new BenchError(`Mallitiedosto puuttuu: ${file}. Aja ensin: npm run models`);
  try {
    return await verifiedModel(new Uint8Array(readFileSync(file)), expectedFile(path));
  } catch (err) {
    throw new BenchError(`${err instanceof Error ? err.message : String(err)} Aja: npm run models`);
  }
}

const NODE_MODULES = fileURLToPath(new URL('../../node_modules', import.meta.url));

async function createEngine(opts: Options): Promise<OcrEngine> {
  if (opts.method === 'M1') {
    const ort = await import('onnxruntime-web');
    return createPaddleEngine(
      ort,
      async () => ({
        det: await readModel(PADDLE_DET_FILE),
        rec: await readModel(PADDLE_REC_FILE),
        dictionary: parseCharacterDict(new TextDecoder().decode(await readModel(PADDLE_REC_DICT_FILE))),
      }),
      { ...DEFAULT_PADDLE_OPTIONS, detMaxSide: opts.maxSide, recRotateTall: opts.rotateTall },
    );
  }
  // tesseract.js reads the language data itself, so the files are checked just before the worker starts.
  for (const lang of DEFAULT_TESSERACT_OPTIONS.languages) await readModel(tessdataFile(lang));
  // Node: tesseract.js-core and the worker script from node_modules (tesseract.js's Node build
  // loads the core with require; corePath is set anyway so no CDN default exists).
  const paths = {
    langPath: join(MODELS_DIR, TESSDATA_DIR),
    corePath: join(NODE_MODULES, 'tesseract.js-core'),
    workerPath: join(NODE_MODULES, 'tesseract.js', 'src', 'worker-script', 'node', 'index.js'),
  };
  const { createWorker } = await import('tesseract.js');
  const tesseract: TesseractLike = {
    async createWorker(langs, oem, options) {
      const worker = await createWorker(langs, oem, options);
      type ImageArg = Parameters<typeof worker.recognize>[0];
      type ParamsArg = Parameters<typeof worker.setParameters>[0];
      return {
        // tesseract.js (Node) reads any Uint8Array as an encoded image file; its typings list only Buffer.
        recognize: (image, options, output) => worker.recognize(image as ImageArg, options, output),
        // Typings use an enum for the PSM; tesseract.js passes the string through to Tesseract.
        setParameters: (params) => worker.setParameters(params as ParamsArg),
        terminate: () => worker.terminate(),
      };
    },
  };
  return createTesseractEngine(tesseract, paths, { ...DEFAULT_TESSERACT_OPTIONS, pageSegMode: opts.psm, dpi: opts.dpi });
}

interface ImageRun {
  outcomes: RunOutcome[];
  /** Writes _timings.json and the dev boxes; returns console lines. */
  write: (outDir: string) => string[];
}

async function runImageMethod(opts: Options, dir: string, answers: readonly Answer[]): Promise<ImageRun> {
  // Peak RSS is a lower bound: it is sampled every 20 ms and after each step, and the
  // WebAssembly inference blocks this thread, so short peaks inside a run can be missed.
  let peakRss = process.memoryUsage().rss;
  const sample = (): void => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  };
  const sampler = setInterval(sample, 20);
  const engine = await createEngine(opts);
  const loadStarted = performance.now();
  const times = new Map<string, StageTimes>();
  const boxes = new Map<string, TextBox[]>();
  try {
    await engine.load();
    const loadMs = performance.now() - loadStarted;
    sample();
    const outcomes = await recognizeEach(answers, async (a) => {
      const t0 = performance.now();
      const image = readImage(join(dir, a.file), opts.maxSide);
      const t1 = performance.now();
      const found = await engine.recognize(image);
      sample();
      const t2 = performance.now();
      const parsed = draftFromBoxes(found.boxes);
      const draft = { ...parsed, warnings: [...found.warnings, ...parsed.warnings] };
      const t3 = performance.now();
      times.set(a.id, { prepareMs: Math.round(t1 - t0), recognizeMs: Math.round(t2 - t1), parseMs: Math.round(t3 - t2), boxes: found.boxes.length });
      if (a.set === 'dev') boxes.set(a.id, found.boxes);
      return draft;
    });
    sample();
    const report = timingReport(opts.method, loadMs, peakRss, outcomes, times);
    return {
      outcomes,
      write: (outDir) => {
        writeFileSync(join(outDir, '_timings.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
        for (const [id, b] of boxes) writeFileSync(join(outDir, `${id}.boxes.json`), `${JSON.stringify(b)}\n`, 'utf8');
        return [timingLine(report)];
      },
    };
  } finally {
    clearInterval(sampler);
    await engine.release();
  }
}

async function main(opts: Options): Promise<void> {
  const dir = opts.dataDir ?? fileURLToPath(new URL('../../testdata', import.meta.url));
  const answers = loadAnswers(dir)
    .filter((a) => opts.set === 'all' || a.set === opts.set)
    .filter((a) => {
      if (opts.method === 'M5') return a.file.toLowerCase().endsWith('.pdf');
      if (opts.method === 'M4') return existsSync(join(dir, 'livetext', `${a.id}.txt`));
      return isImageFile(a.file);
    });
  const outDir = join(dir, 'runs', opts.run);
  let outcomes: RunOutcome[];
  let extra: ((outDir: string) => string[]) | null = null;
  if (opts.method === 'M1' || opts.method === 'M2') {
    const run = answers.length > 0 ? await runImageMethod(opts, dir, answers) : null;
    outcomes = run?.outcomes ?? [];
    extra = run?.write ?? null;
  } else {
    outcomes = await recognizeEach(answers, async (a) =>
      opts.method === 'M5'
        ? recognizePdf(join(dir, a.file))
        : draftFromBoxes(pastedTextToBoxes(readFileSync(join(dir, 'livetext', `${a.id}.txt`), 'utf8'))),
    );
  }
  if (outcomes.length > 0) mkdirSync(outDir, { recursive: true });
  for (const o of outcomes) writeFileSync(join(outDir, `${o.id}.json`), `${JSON.stringify(o.draft, null, 2)}\n`, 'utf8');
  const extraLines = extra && outcomes.length > 0 ? extra(outDir) : [];
  for (const line of [...summaryLines(outcomes), ...extraLines]) process.stdout.write(`${line}\n`);
  process.stdout.write(`${opts.method}: ${outcomes.length} kuittia → ${outDir}\n`);
  if (outcomes.length === 0) process.stdout.write(`Ei yhtään kuittia menetelmälle ${opts.method} joukossa ${opts.set}.\n`);
  if (outcomes.some((o) => o.error !== null)) process.exitCode = 1;
}

try {
  await main(parseOptions(process.argv.slice(2)));
} catch (err) {
  if (err instanceof BenchError) {
    process.stderr.write(`Virhe: ${err.message}\n`);
    process.exitCode = 1;
  } else throw err;
}
