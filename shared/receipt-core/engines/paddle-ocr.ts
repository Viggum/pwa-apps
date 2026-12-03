/**
 * M1: PaddleOCR PP-OCRv5 (mobile detection + latin_PP-OCRv5_mobile_rec) with ONNX
 * Runtime Web (IMPLEMENTATION_PLAN B2, B3). Own thin pipeline: detection → DB
 * post-processing → upright strips → recognition → CTC → TextBox[] (source M1).
 * Preprocessing steps that need text boxes (B4 "Esikäsittely" 3–5: deskew, crop to the
 * text, detection in strips) run here, each switchable for the V5 comparisons.
 *
 * The onnxruntime-web module and the model bytes are passed in, so this file has no
 * environment-specific code: Node passes `onnxruntime-web` (its Node build runs the same
 * WebAssembly), the browser worker (V6) the WebAssembly build. WebAssembly with one
 * thread is the default (GitHub Pages cannot send COOP/COEP, so no threads in the
 * browser). The image stays in memory only (TS-03).
 */
import type * as Ort from 'onnxruntime-web';
import type { Point, Quad, TextBox } from '../types.ts';
import { cropImage, resizeArea, rotateImage, type RasterImage } from '../preprocess/image.ts';
import { estimateSkewDegrees, rotateQuad, textArea } from '../preprocess/text-geometry.ts';
import type { EngineCallOptions, OcrEngine, RecognitionResult } from './engine.ts';
import {
  dbPostprocess,
  DEFAULT_DB_OPTIONS,
  detInputSize,
  detScale,
  detStrips,
  detTensorData,
  mergeStripBoxes,
  scaleBoxes,
  stripEdgeDistance,
  type DbOptions,
  type DetBox,
  type DetSizeLimits,
  type StripBox,
} from './paddle-det.ts';
import {
  classFilter,
  ctcClasses,
  ctcDecode,
  cropGeometry,
  fillRecTensor,
  RECEIPT_CHARSET,
  recContentWidth,
  REC_HEIGHT,
  REC_MAX_WIDTH,
  type ClassFilter,
  type DecodedText,
} from './paddle-rec.ts';

type OrtModule = typeof Ort;

export interface PaddleModels {
  /** ONNX bytes of the detection model. */
  det: Uint8Array;
  /** ONNX bytes of the recognition model. */
  rec: Uint8Array;
  /** Character list of the recognition model (parseCharacterDict of its inference.yml). */
  dictionary: string[];
}

/**
 * Skew correction from the text boxes: `boxes` turns the box coordinates (cheap; helps
 * line grouping only), `image` turns the image after a quick detection pass and detects
 * again (also straightens the recognition strips).
 */
export type DeskewMode = 'off' | 'boxes' | 'image';

export interface PaddleOptions {
  db: DbOptions;
  /** Longer side of the detection input in pixels; 0 = no limit. */
  detMaxSide: number;
  /** Most detection input pixels (width × height); 0 = no limit. Detection memory grows with this. */
  detMaxPixels: number;
  /** Widest detection input; 0 = no limit. Receipts are tall, so the width sets the text size. */
  detMaxWidth: number;
  /**
   * Detection in horizontal strips of this many input rows (multiple of 32); 0 = whole
   * image at once. Memory follows the strip size instead of the image size.
   */
  detStripHeight: number;
  /** Rows shared by neighbouring strips; at least twice the tallest text line. */
  detStripOverlap: number;
  deskew: DeskewMode;
  /** Smaller skews (degrees) are left alone. */
  deskewMinDegrees: number;
  /** Crop the image to the text found by the quick pass before the main detection. */
  autoCrop: boolean;
  /** Longer side of the quick detection pass used by deskew `image` and autoCrop (in strips like the main pass). */
  prepassMaxSide: number;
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
  /** ONNX Runtime session memory options (enableMemPattern, enableCpuMemArena). */
  memoryPattern: boolean;
  cpuArena: boolean;
  /**
   * Recognised texts below this confidence are dropped as noise (PaddleOCR 2.x drop_score
   * 0.5). Measured on the dev set in V4: removes stray marks and see-through print that
   * would otherwise end up as tokens after prices.
   */
  minTextConfidence: number;
  /**
   * Box confidence passed on to the checks: the mean character probability (PaddleOCR)
   * or the lowest one. V5: misread characters in otherwise clear names hid in the mean;
   * the lowest one flagged all wrong dev rows (see ValidationOptions.minConfidence).
   */
  boxConfidence: 'mean' | 'min';
  /**
   * Characters the recognition may output: `receipt` = Finnish, Swedish and English
   * receipt characters (RECEIPT_CHARSET), `all` = the whole model dictionary.
   */
  charset: 'receipt' | 'all';
}

/**
 * Chosen in V5 on the dev set: detection at most 768 px wide (the text size the model
 * handles best; larger inputs found fewer discount minus signs) in 640-row strips, so
 * WebAssembly memory stays about 130 MB whatever the image length (2400 px whole image:
 * about 900 MB). Recognition still reads the strips from the full prepared image.
 */
export const DEFAULT_PADDLE_OPTIONS: PaddleOptions = {
  db: DEFAULT_DB_OPTIONS,
  detMaxSide: 0,
  detMaxPixels: 0,
  detMaxWidth: 768,
  detStripHeight: 640,
  detStripOverlap: 128,
  deskew: 'off',
  deskewMinDegrees: 0.3,
  autoCrop: false,
  prepassMaxSide: 1024,
  recBatchSize: 1,
  recMinWidth: 8,
  recRotateTall: true,
  numThreads: 1,
  memoryPattern: true,
  cpuArena: true,
  minTextConfidence: 0.5,
  boxConfidence: 'min',
  charset: 'receipt',
};

interface Loaded {
  det: Ort.InferenceSession;
  rec: Ort.InferenceSession;
  classes: string[];
  /** Restriction to the charset; null = all classes. */
  filter: ClassFilter | null;
}

/** Text area margin around the quick-pass boxes, in median box heights. */
const CROP_MARGIN = 2;
/** Cropping is skipped when the text covers nearly the whole image anyway. */
const MIN_CROP_GAIN = 0.9;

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
    enableMemPattern: options.memoryPattern,
    enableCpuMemArena: options.cpuArena,
    logSeverityLevel: 3,
  };

  async function run(session: Ort.InferenceSession, input: Ort.Tensor): Promise<Ort.Tensor> {
    const results = await session.run({ [session.inputNames[0]!]: input });
    const output = results[session.outputNames[0]!];
    if (output === undefined) throw new Error('Model gave no output.');
    return output;
  }

  /** Detection boxes in image coordinates (whole image or strips). */
  async function detect(
    det: Ort.InferenceSession,
    image: RasterImage,
    limits: DetSizeLimits,
    stripHeight: number,
    signal: AbortSignal | undefined,
    onFraction: (f: number) => void,
  ): Promise<{ boxes: DetBox[]; truncated: boolean }> {
    const size = detInputSize(image.width, image.height, limits);
    // A real downscale is area-averaged first (bilinear alone drops thin strokes); a
    // rounding-only change goes straight to the bilinear tensor fill.
    const scale = detScale(image.width, image.height, limits);
    const source =
      scale < 0.95 ? resizeArea(image, Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale))) : image;
    const strips = detStrips(size.height, stripHeight, options.detStripOverlap);
    const found: StripBox[] = [];
    let truncated = false;
    for (const [i, strip] of strips.entries()) {
      signal?.throwIfAborted();
      const rows = strip.end - strip.start;
      const input = new ort.Tensor('float32', detTensorData(source, size.width, size.height, strip.start, rows), [1, 3, rows, size.width]);
      const prob = await run(det, input);
      input.dispose();
      const [, , mapH = 0, mapW = 0] = prob.dims;
      const result = dbPostprocess(prob.data as Float32Array, mapW, mapH, options.db);
      prob.dispose();
      truncated ||= result.truncated;
      for (const b of result.boxes) {
        const down = (p: Point): Point => ({ x: p.x, y: p.y + strip.start });
        const quad: Quad = [down(b.quad[0]), down(b.quad[1]), down(b.quad[2]), down(b.quad[3])];
        found.push({ box: { score: b.score, quad }, edgeDistance: stripEdgeDistance(quad, strip) });
      }
      onFraction((i + 1) / strips.length);
    }
    const merged = strips.length === 1 ? found.map((c) => c.box) : mergeStripBoxes(found);
    return { boxes: scaleBoxes(merged, image.width / size.width, image.height / size.height), truncated };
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
      const classes = ctcClasses(models.dictionary);
      loaded = { det, rec, classes, filter: options.charset === 'receipt' ? classFilter(classes, RECEIPT_CHARSET) : null };
      call.onProgress?.({ stage: 'load', fraction: 1 });
    },

    async recognize(input: RasterImage, call: EngineCallOptions = {}): Promise<RecognitionResult> {
      if (!loaded) throw new Error('M1 engine is not loaded.');
      const { det, rec, classes, filter } = loaded;
      const { signal, onProgress } = call;
      signal?.throwIfAborted();

      // Quick pass (deskew `image`, autoCrop): skew and text area at low resolution.
      let image = input;
      let offset = { x: 0, y: 0 };
      if (options.deskew === 'image' || options.autoCrop) {
        onProgress?.({ stage: 'detect', fraction: 0 });
        const pre = await detect(det, image, { maxSide: options.prepassMaxSide, maxPixels: 0, maxWidth: 0 }, options.detStripHeight, signal, () => {});
        let quads: Quad[] = pre.boxes.map((b) => b.quad);
        if (options.deskew === 'image') {
          const angle = estimateSkewDegrees(quads);
          if (Math.abs(angle) >= options.deskewMinDegrees) {
            quads = quads.map((q) => rotateQuad(q, -angle, image.width, image.height));
            image = rotateImage(image, -angle);
          }
        }
        if (options.autoCrop) {
          const area = textArea(quads, image.width, image.height, CROP_MARGIN);
          if (area && area.width * area.height < MIN_CROP_GAIN * image.width * image.height) {
            image = cropImage(image, area);
            offset = { x: area.x, y: area.y };
          }
        }
      }

      // Main detection.
      onProgress?.({ stage: 'detect', fraction: 0 });
      const limits = { maxSide: options.detMaxSide, maxPixels: options.detMaxPixels, maxWidth: options.detMaxWidth };
      const found = await detect(det, image, limits, options.detStripHeight, signal, (f) =>
        onProgress?.({ stage: 'detect', fraction: f }),
      );
      const boxes = found.boxes;

      // Recognition, one strip (or batch of similar width) at a time.
      const strips = boxes.map((b, index) => {
        const geometry = cropGeometry(b.quad, options.recRotateTall);
        return { index, geometry, contentWidth: recContentWidth(geometry) };
      });
      const order = [...strips].sort((a, b) => a.contentWidth - b.contentWidth);
      const texts: (DecodedText | undefined)[] = new Array(boxes.length);
      for (let from = 0; from < order.length; from += options.recBatchSize) {
        signal?.throwIfAborted();
        const batch = order.slice(from, from + options.recBatchSize);
        const width = Math.min(REC_MAX_WIDTH, Math.max(options.recMinWidth, ...batch.map((s) => s.contentWidth)));
        const data = new Float32Array(batch.length * 3 * REC_HEIGHT * width);
        batch.forEach((s, slot) => fillRecTensor(image, s.geometry, data, slot, width));
        const tensor = new ort.Tensor('float32', data, [batch.length, 3, REC_HEIGHT, width]);
        const output = await run(rec, tensor);
        tensor.dispose();
        const [, steps = 0, classCount = 0] = output.dims;
        if (classCount !== classes.length) {
          output.dispose();
          throw new Error(`Recognition model has ${classCount} classes, dictionary ${classes.length}.`);
        }
        const probs = output.data as Float32Array;
        batch.forEach((s, slot) => {
          texts[s.index] = ctcDecode(probs, slot * steps * classCount, steps, classes, filter);
        });
        output.dispose();
        onProgress?.({ stage: 'recognize', fraction: Math.min(1, (from + batch.length) / order.length) });
      }

      // Output coordinates: the input image, or the deskewed image when it was turned.
      // With deskew `boxes` only the coordinates are turned (for line grouping).
      let boxSkew = 0;
      if (options.deskew === 'boxes') {
        const angle = estimateSkewDegrees(boxes.map((b) => b.quad));
        if (Math.abs(angle) >= options.deskewMinDegrees) boxSkew = angle;
      }
      const place = (q: Quad): Quad => {
        const shift = (p: Point): Point => ({ x: p.x + offset.x, y: p.y + offset.y });
        const shifted: Quad = [shift(q[0]), shift(q[1]), shift(q[2]), shift(q[3])];
        return boxSkew === 0 ? shifted : rotateQuad(shifted, -boxSkew, input.width, input.height);
      };
      const out: TextBox[] = [];
      boxes.forEach((b, i) => {
        const t = texts[i];
        const text = t?.text.trim() ?? '';
        if (!t || text === '' || t.confidence < options.minTextConfidence) return;
        const confidence = options.boxConfidence === 'min' ? t.minCharConfidence : t.confidence;
        out.push({ text, quad: place(b.quad), confidence, source: 'M1' });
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
