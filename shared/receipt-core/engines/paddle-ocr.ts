/**
 * M1: PaddleOCR PP-OCRv5 (mobile detection + latin_PP-OCRv5_mobile_rec) with ONNX
 * Runtime Web (IMPLEMENTATION_PLAN B2, B3). Own thin pipeline: detection → DB
 * post-processing → upright strips → recognition → CTC → TextBox[] (source M1).
 *
 * The onnxruntime-web module and the model bytes are passed in, so this file has no
 * environment-specific code: Node passes `onnxruntime-web` (its Node build runs the same
 * WebAssembly), the browser worker (V6) the WebAssembly build. WebAssembly with one
 * thread is the default (GitHub Pages cannot send COOP/COEP, so no threads in the
 * browser). The image stays in memory only (TS-03).
 */
import type * as Ort from 'onnxruntime-web';
import type { TextBox } from '../types.ts';
import type { RasterImage } from '../preprocess/image.ts';
import type { EngineCallOptions, OcrEngine, RecognitionResult } from './engine.ts';
import { dbPostprocess, DEFAULT_DB_OPTIONS, detInputSize, detTensorData, scaleBoxes, type DbOptions } from './paddle-det.ts';
import { ctcClasses, ctcDecode, cropGeometry, fillRecTensor, recContentWidth, REC_HEIGHT, REC_MAX_WIDTH } from './paddle-rec.ts';

type OrtModule = typeof Ort;

export interface PaddleModels {
  /** ONNX bytes of the detection model. */
  det: Uint8Array;
  /** ONNX bytes of the recognition model. */
  rec: Uint8Array;
  /** Character list of the recognition model (parseCharacterDict of its inference.yml). */
  dictionary: string[];
}

export interface PaddleOptions {
  db: DbOptions;
  /** Longer side of the detection input in pixels (memory grows with its square). */
  detMaxSide: number;
  /**
   * Strips per recognition run. PaddleOCR uses 6, but padding then changes the result of
   * a strip depending on its neighbours; 1 was fastest and as accurate on the dev set (V4).
   */
  recBatchSize: number;
  /** Strips are padded to at least this width (PaddleOCR pads to 320; 8 was faster and as accurate in V4). */
  recMinWidth: number;
  /** PaddleOCR's vertical-text rule for tall boxes (see cropGeometry). */
  recRotateTall: boolean;
  /** WebAssembly threads; 1 in the browser without cross-origin isolation. */
  numThreads: number;
  /**
   * Recognised texts below this confidence are dropped as noise (PaddleOCR 2.x drop_score
   * 0.5). Measured on the dev set in V4: removes stray marks and see-through print that
   * would otherwise end up as tokens after prices.
   */
  minTextConfidence: number;
}

export const DEFAULT_PADDLE_OPTIONS: PaddleOptions = { db: DEFAULT_DB_OPTIONS, detMaxSide: 2400, recBatchSize: 1, recMinWidth: 8, recRotateTall: true, numThreads: 1, minTextConfidence: 0.5 };

interface Loaded {
  det: Ort.InferenceSession;
  rec: Ort.InferenceSession;
  classes: string[];
}

/**
 * Creates the M1 engine. `loadModels` fetches the model files (bench: from models/,
 * browser: from the app's model cache); the bytes are released after the sessions exist.
 */
export function createPaddleEngine(
  ort: OrtModule,
  loadModels: (options: EngineCallOptions) => Promise<PaddleModels>,
  options: PaddleOptions = DEFAULT_PADDLE_OPTIONS,
): OcrEngine {
  let loaded: Loaded | null = null;

  const sessionOptions: Ort.InferenceSession.SessionOptions = {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  };

  async function run(session: Ort.InferenceSession, input: Ort.Tensor): Promise<Ort.Tensor> {
    const results = await session.run({ [session.inputNames[0]!]: input });
    const output = results[session.outputNames[0]!];
    if (output === undefined) throw new Error('Model gave no output.');
    return output;
  }

  return {
    method: 'M1',

    async load(call: EngineCallOptions = {}): Promise<void> {
      if (loaded) return;
      call.signal?.throwIfAborted();
      ort.env.wasm.numThreads = options.numThreads;
      ort.env.logLevel = 'error';
      call.onProgress?.({ stage: 'load', fraction: 0 });
      const models = await loadModels(call);
      call.signal?.throwIfAborted();
      const det = await ort.InferenceSession.create(models.det, sessionOptions);
      call.onProgress?.({ stage: 'load', fraction: 0.5 });
      let rec: Ort.InferenceSession;
      try {
        call.signal?.throwIfAborted();
        rec = await ort.InferenceSession.create(models.rec, sessionOptions);
      } catch (err) {
        await det.release();
        throw err;
      }
      loaded = { det, rec, classes: ctcClasses(models.dictionary) };
      call.onProgress?.({ stage: 'load', fraction: 1 });
    },

    async recognize(image: RasterImage, call: EngineCallOptions = {}): Promise<RecognitionResult> {
      if (!loaded) throw new Error('M1 engine is not loaded.');
      const { det, rec, classes } = loaded;
      const { signal, onProgress } = call;
      signal?.throwIfAborted();

      // Detection.
      onProgress?.({ stage: 'detect', fraction: 0 });
      const size = detInputSize(image.width, image.height, options.detMaxSide);
      const detInput = new ort.Tensor('float32', detTensorData(image, size.width, size.height), [1, 3, size.height, size.width]);
      const prob = await run(det, detInput);
      detInput.dispose();
      const [, , mapH = 0, mapW = 0] = prob.dims;
      const found = dbPostprocess(prob.data as Float32Array, mapW, mapH, options.db);
      const boxes = scaleBoxes(found.boxes, image.width / mapW, image.height / mapH);
      prob.dispose();
      onProgress?.({ stage: 'detect', fraction: 1 });

      // Recognition in batches of similar aspect ratio (less padding).
      const strips = boxes.map((b, index) => {
        const geometry = cropGeometry(b.quad, options.recRotateTall);
        return { index, geometry, contentWidth: recContentWidth(geometry) };
      });
      const order = [...strips].sort((a, b) => a.contentWidth - b.contentWidth);
      const texts: ({ text: string; confidence: number } | undefined)[] = new Array(boxes.length);
      for (let from = 0; from < order.length; from += options.recBatchSize) {
        signal?.throwIfAborted();
        const batch = order.slice(from, from + options.recBatchSize);
        const width = Math.min(REC_MAX_WIDTH, Math.max(options.recMinWidth, ...batch.map((s) => s.contentWidth)));
        const data = new Float32Array(batch.length * 3 * REC_HEIGHT * width);
        batch.forEach((s, slot) => fillRecTensor(image, s.geometry, data, slot, width));
        const input = new ort.Tensor('float32', data, [batch.length, 3, REC_HEIGHT, width]);
        const output = await run(rec, input);
        input.dispose();
        const [, steps = 0, classCount = 0] = output.dims;
        if (classCount !== classes.length) {
          output.dispose();
          throw new Error(`Recognition model has ${classCount} classes, dictionary ${classes.length}.`);
        }
        const probs = output.data as Float32Array;
        batch.forEach((s, slot) => {
          texts[s.index] = ctcDecode(probs, slot * steps * classCount, steps, classes);
        });
        output.dispose();
        onProgress?.({ stage: 'recognize', fraction: Math.min(1, (from + batch.length) / order.length) });
      }

      const out: TextBox[] = [];
      boxes.forEach((b, i) => {
        const t = texts[i];
        const text = t?.text.trim() ?? '';
        if (t && text !== '' && t.confidence >= options.minTextConfidence) out.push({ text, quad: b.quad, confidence: t.confidence, source: 'M1' });
      });
      return { boxes: out, warnings: found.truncated ? ['too-many-text-regions'] : [] };
    },

    async release(): Promise<void> {
      const l = loaded;
      loaded = null;
      if (l) {
        await l.det.release();
        await l.rec.release();
      }
    },
  };
}
