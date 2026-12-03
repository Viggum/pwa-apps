/**
 * Common interface of the image recognition engines (IMPLEMENTATION_PLAN B3 `OcrEngine`).
 * Every engine turns an upright RasterImage into TextBox[] in that image's pixel
 * coordinates; the parser never depends on the engine (TV-12).
 *
 * Lifecycle: load() once (model download / session creation, timed separately, EV-06),
 * recognize() any number of times, release() to free the memory before another method
 * is loaded (B8: one model in memory at a time).
 */
import type { MethodId, TextBox } from '../types.ts';
import type { RasterImage } from '../preprocess/image.ts';

export interface EngineProgress {
  /** Short stage id, e.g. "load", "detect", "recognize". */
  stage: string;
  /** 0–1 within the stage. */
  fraction: number;
}

export interface EngineCallOptions {
  /** Aborts between steps; the browser additionally terminates the worker (B3). */
  signal?: AbortSignal;
  onProgress?: (progress: EngineProgress) => void;
}

export interface RecognitionResult {
  boxes: TextBox[];
  /** Receipt-level warning codes (validate/flags.ts WARNING_CODES), e.g. too-many-text-regions. */
  warnings: string[];
}

export interface OcrEngine {
  readonly method: MethodId;
  load(options?: EngineCallOptions): Promise<void>;
  recognize(image: RasterImage, options?: EngineCallOptions): Promise<RecognitionResult>;
  /** Frees sessions / workers; the engine can be loaded again afterwards. */
  release(): Promise<void>;
}
