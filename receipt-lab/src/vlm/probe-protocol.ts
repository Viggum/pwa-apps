/**
 * Messages between the V7 memory probe page and its worker (decision 0010). One worker
 * runs one probe and is then terminated (WebAssembly memory never shrinks). Messages are
 * checked on both sides; anything malformed is rejected. The image travels as a Blob and
 * is never stored (TS-03).
 */
import {
  MAX_TOKENS_LIMIT,
  VLM_STAGES,
  VOCAB_SIZE,
  type StopReason,
  type VlmModelTimings,
  type VlmStage,
} from './probe-core.ts';

export type { VlmStage } from './probe-core.ts';

export interface VlmTimings extends VlmModelTimings {
  /** Image file to pixels (createImageBitmap, canvas, EXIF orientation). */
  imageDecodeMs: number;
  /** Resize to 768 × 768 and normalisation. */
  preprocessMs: number;
  totalMs: number;
}

export interface VlmProbeResult {
  timings: VlmTimings;
  /** WebAssembly memory after each step (`vision.create`, `vision.run`, …), bytes. */
  wasmMemoryBytesByStage: Record<string, number>;
  /** Largest value of wasmMemoryBytesByStage (the memory only grows); 0 when not visible. */
  peakWasmMemoryBytes: number;
  /** Generated token ids (forced `<s>`, the text, `</s>` when reached). */
  tokens: number[];
  stoppedBy: StopReason;
  /** Decoded image size before the resize to 768 × 768. */
  imageSize: { width: number; height: number };
}

export interface VlmProbeRequest {
  type: 'vlm-probe';
  image: Blob;
  maxTokens: number;
}

export type VlmWorkerResponse =
  | { type: 'progress'; stage: VlmStage; fraction: number }
  | { type: 'result'; result: VlmProbeResult }
  | { type: 'error'; name: string; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNonNegative = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isPositiveInteger = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
const isShortString = (v: unknown): v is string => typeof v === 'string' && v.length <= 2000;

const TIMING_KEYS: readonly (keyof VlmTimings)[] = [
  'imageDecodeMs',
  'preprocessMs',
  'visionReadMs',
  'visionCreateMs',
  'visionRunMs',
  'embedReadMs',
  'embedCreateMs',
  'encoderReadMs',
  'encoderCreateMs',
  'encoderRunMs',
  'decoderReadMs',
  'decoderCreateMs',
  'generateMs',
  'totalMs',
];
const STOP_REASONS: readonly StopReason[] = ['eos', 'max-tokens'];
/** Memory step names: `<model>.<step>` or `generate`. */
const MEMORY_STAGE = /^(?:(?:vision|embed|encoder|decoder)\.(?:create|run)|generate)$/;

export function isVlmProbeRequest(v: unknown): v is VlmProbeRequest {
  return (
    isRecord(v) &&
    v.type === 'vlm-probe' &&
    v.image instanceof Blob &&
    Number.isInteger(v.maxTokens) &&
    (v.maxTokens as number) >= 1 &&
    (v.maxTokens as number) <= MAX_TOKENS_LIMIT
  );
}

function isResult(v: unknown): v is VlmProbeResult {
  if (!isRecord(v) || !isRecord(v.timings) || !isRecord(v.wasmMemoryBytesByStage) || !isRecord(v.imageSize)) return false;
  const timings = v.timings;
  if (Object.keys(timings).length !== TIMING_KEYS.length || !TIMING_KEYS.every((k) => isNonNegative(timings[k]))) return false;
  const memory = Object.entries(v.wasmMemoryBytesByStage);
  if (memory.length > 16 || !memory.every(([k, bytes]) => MEMORY_STAGE.test(k) && isNonNegative(bytes))) return false;
  return (
    isNonNegative(v.peakWasmMemoryBytes) &&
    Array.isArray(v.tokens) &&
    v.tokens.length <= MAX_TOKENS_LIMIT &&
    v.tokens.every((t) => Number.isInteger(t) && t >= 0 && t < VOCAB_SIZE) &&
    STOP_REASONS.includes(v.stoppedBy as StopReason) &&
    isPositiveInteger(v.imageSize.width) &&
    isPositiveInteger(v.imageSize.height)
  );
}

export function isVlmWorkerResponse(v: unknown): v is VlmWorkerResponse {
  if (!isRecord(v)) return false;
  switch (v.type) {
    case 'progress':
      return VLM_STAGES.includes(v.stage as VlmStage) && isNonNegative(v.fraction) && v.fraction <= 1;
    case 'result':
      return isResult(v.result);
    case 'error':
      return isShortString(v.name) && isShortString(v.message);
    default:
      return false;
  }
}
