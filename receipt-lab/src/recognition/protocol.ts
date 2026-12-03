/**
 * Messages between the receipt test app and its recognition worker (V6). One worker runs
 * one receipt and is then terminated (decision 0007: WebAssembly memory never shrinks,
 * and preprocessing cannot be interrupted, so cancelling terminates the worker).
 * Incoming messages are checked on both sides; anything malformed is rejected.
 * The image travels as a Blob or bytes and is never stored (TS-03).
 */
import type { ReceiptDraft, TextBox } from '../../../shared/receipt-core/types.ts';
import { DEFAULT_PADDLE_OPTIONS, type PaddleOptions } from '../../../shared/receipt-core/engines/paddle-ocr.ts';
import { DEFAULT_PREPARE_OPTIONS, type PrepareOptions } from '../../../shared/receipt-core/preprocess/prepare.ts';

/** Model files as bytes (the app loads, checks and caches them; decision 0006). */
export interface RecognitionModels {
  /** ONNX bytes of the detection model. */
  det: ArrayBuffer;
  /** ONNX bytes of the recognition model. */
  rec: ArrayBuffer;
  /** Text of the recognition model's inference.yml (character list). */
  dict: string;
}

/** Overrides of the decision 0007 defaults; omitted values keep the defaults. */
export interface RecognitionSettings {
  prepare?: Partial<PrepareOptions>;
  paddle?: Partial<Omit<PaddleOptions, 'db'>> & { db?: Partial<PaddleOptions['db']> };
}

export type Stage = 'decode' | 'prepare' | 'load' | 'detect' | 'recognize' | 'parse';
export const STAGES: readonly Stage[] = ['decode', 'prepare', 'load', 'detect', 'recognize', 'parse'];

export interface StageTimings {
  decodeMs: number;
  prepareMs: number;
  /** Session creation from the model bytes (EV-06). */
  loadMs: number;
  detectMs: number;
  recognizeMs: number;
  parseMs: number;
  totalMs: number;
}

export interface RecognitionResult {
  draft: ReceiptDraft;
  /**
   * Recognised text boxes (in the prepared image's coordinates), for debugging only;
   * neither the log nor the results export includes them.
   */
  boxes: TextBox[];
  timings: StageTimings;
  /** Size of the image after preparation. */
  imageSize: { width: number; height: number };
  /** WebAssembly memory of the inference engine at the end (its peak); null if not visible. */
  wasmMemoryBytes: number | null;
  /** Engine and decoding warnings (also in draft.warnings when they concern the receipt). */
  warnings: string[];
}

export interface RecognizeRequest {
  type: 'recognize';
  image: Blob | ArrayBuffer;
  models: RecognitionModels;
  settings: RecognitionSettings;
}

export type WorkerResponse =
  | { type: 'progress'; stage: Stage; fraction: number }
  | { type: 'result'; result: RecognitionResult }
  | { type: 'error'; name: string; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Allowed values of the text options. A text option missing here accepts nothing, so a
 * new one must be listed before the worker takes it.
 */
const CHOICES: Readonly<Record<string, readonly string[]>> = {
  resample: ['area', 'bilinear'] satisfies readonly PrepareOptions['resample'][],
  deskew: ['off', 'boxes', 'image'] satisfies readonly PaddleOptions['deskew'][],
  boxConfidence: ['mean', 'min'] satisfies readonly PaddleOptions['boxConfidence'][],
  charset: ['receipt', 'all'] satisfies readonly PaddleOptions['charset'][],
};

/** Overrides must name known options with the type of their default value; text options one of CHOICES. */
function validOverrides(value: unknown, defaults: object): boolean {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  const base = defaults as Record<string, unknown>;
  return Object.entries(value).every(([key, v]) => {
    if (!Object.hasOwn(base, key)) return false;
    const d = base[key];
    if (isRecord(d)) return validOverrides(v, d);
    if (typeof d === 'number') return isFiniteNumber(v);
    if (typeof d === 'string') return typeof v === 'string' && (CHOICES[key]?.includes(v) ?? false);
    return typeof v === typeof d;
  });
}

export function isRecognitionSettings(value: unknown): value is RecognitionSettings {
  if (!isRecord(value)) return false;
  const known = Object.keys(value).every((k) => k === 'prepare' || k === 'paddle');
  return known && validOverrides(value.prepare, DEFAULT_PREPARE_OPTIONS) && validOverrides(value.paddle, DEFAULT_PADDLE_OPTIONS);
}

export function isRecognizeRequest(value: unknown): value is RecognizeRequest {
  if (!isRecord(value) || value.type !== 'recognize') return false;
  const image = value.image;
  if (!(image instanceof Blob) && !(image instanceof ArrayBuffer)) return false;
  const models = value.models;
  if (!isRecord(models)) return false;
  if (!(models.det instanceof ArrayBuffer) || !(models.rec instanceof ArrayBuffer) || typeof models.dict !== 'string') return false;
  return isRecognitionSettings(value.settings);
}

function isTimings(v: unknown): v is StageTimings {
  if (!isRecord(v)) return false;
  return ['decodeMs', 'prepareMs', 'loadMs', 'detectMs', 'recognizeMs', 'parseMs', 'totalMs'].every((k) => isFiniteNumber(v[k]));
}

/**
 * Checks a message from the worker. The draft and boxes come from our own core code in
 * the worker; only their outer shape is checked here (the receipt text inside them is
 * untrusted recognition output, TS-02, and is shown as text only).
 */
export function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case 'progress':
      return STAGES.includes(value.stage as Stage) && isFiniteNumber(value.fraction) && value.fraction >= 0 && value.fraction <= 1;
    case 'error':
      return typeof value.name === 'string' && typeof value.message === 'string';
    case 'result': {
      const r = value.result;
      if (!isRecord(r) || !isRecord(r.draft) || !Array.isArray(r.draft.rows) || !Array.isArray(r.boxes)) return false;
      if (!isTimings(r.timings) || !isRecord(r.imageSize) || !isFiniteNumber(r.imageSize.width) || !isFiniteNumber(r.imageSize.height)) return false;
      if (!(r.wasmMemoryBytes === null || isFiniteNumber(r.wasmMemoryBytes))) return false;
      return Array.isArray(r.warnings) && r.warnings.every((w) => typeof w === 'string');
    }
    default:
      return false;
  }
}
