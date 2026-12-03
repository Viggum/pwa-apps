/**
 * Environment-independent part of the recognition worker: settings, stage timings and the
 * run from a decoded image to a draft. The same core functions as the Node bench
 * (tools/bench/recognize-cli.ts): prepareImage → M1 engine → draftFromBoxes. Pure apart
 * from the engine and the clock passed in, so it is tested in Node with a fake engine.
 */
import type { OcrEngine } from '../../../shared/receipt-core/engines/engine.ts';
import { DEFAULT_PADDLE_OPTIONS, type PaddleOptions } from '../../../shared/receipt-core/engines/paddle-ocr.ts';
import type { RasterImage } from '../../../shared/receipt-core/preprocess/image.ts';
import { DEFAULT_PREPARE_OPTIONS, prepareImage, type PrepareOptions } from '../../../shared/receipt-core/preprocess/prepare.ts';
import { draftFromBoxes } from '../../../shared/receipt-core/parser/recognize.ts';
import type { RecognitionResult, RecognitionSettings, Stage, StageTimings } from './protocol.ts';

export interface ResolvedSettings {
  prepare: PrepareOptions;
  paddle: PaddleOptions;
}

/** Decision 0007 defaults with the given overrides. */
export function resolveSettings(settings: RecognitionSettings = {}): ResolvedSettings {
  const paddle = settings.paddle ?? {};
  return {
    prepare: { ...DEFAULT_PREPARE_OPTIONS, ...settings.prepare },
    paddle: { ...DEFAULT_PADDLE_OPTIONS, ...paddle, db: { ...DEFAULT_PADDLE_OPTIONS.db, ...paddle.db } },
  };
}

/**
 * Collects stage times from timestamps. Detection and recognition run inside one engine
 * call; the end of detection is the last `detect` progress report (fraction 1).
 */
export class StageClock {
  private readonly now: () => number;
  private readonly started: number;
  private last: number;
  private readonly times = new Map<Stage, number>();

  constructor(now: () => number) {
    this.now = now;
    this.started = now();
    this.last = this.started;
  }

  /** Ends `stage` now (time since the previous end). */
  end(stage: Stage): void {
    const t = this.now();
    this.times.set(stage, (this.times.get(stage) ?? 0) + (t - this.last));
    this.last = t;
  }

  timings(): StageTimings {
    const ms = (s: Stage): number => Math.round(this.times.get(s) ?? 0);
    return {
      decodeMs: ms('decode'),
      prepareMs: ms('prepare'),
      loadMs: ms('load'),
      detectMs: ms('detect'),
      recognizeMs: ms('recognize'),
      parseMs: ms('parse'),
      totalMs: Math.round(this.last - this.started),
    };
  }
}

export interface PipelineHooks {
  onProgress: (stage: Stage, fraction: number) => void;
  /** WebAssembly memory size at the end, or null. */
  wasmMemoryBytes: () => number | null;
}

/**
 * Runs an already decoded image (upright, `orientation` still to apply) through
 * preparation, model loading, recognition and parsing. `clock` has the decode time ended.
 * The engine is released before returning, also on failure.
 */
export async function recognizeRaster(
  decoded: RasterImage,
  orientation: number,
  engine: OcrEngine,
  settings: ResolvedSettings,
  clock: StageClock,
  hooks: PipelineHooks,
): Promise<RecognitionResult> {
  try {
    hooks.onProgress('prepare', 0);
    const image = prepareImage(decoded, orientation, settings.prepare);
    clock.end('prepare');

    await engine.load({ onProgress: (p) => hooks.onProgress('load', p.fraction) });
    clock.end('load');

    let detectEnded = false;
    const found = await engine.recognize(image, {
      onProgress: (p) => {
        if (p.stage === 'detect' && p.fraction >= 1 && !detectEnded) {
          detectEnded = true;
          clock.end('detect');
        }
        if (p.stage === 'detect' || p.stage === 'recognize') hooks.onProgress(p.stage, p.fraction);
      },
    });
    if (!detectEnded) clock.end('detect');
    clock.end('recognize');

    hooks.onProgress('parse', 0);
    const parsed = draftFromBoxes(found.boxes);
    const draft = { ...parsed, warnings: [...found.warnings, ...parsed.warnings] };
    clock.end('parse');

    return {
      draft,
      boxes: found.boxes,
      timings: clock.timings(),
      imageSize: { width: image.width, height: image.height },
      wasmMemoryBytes: hooks.wasmMemoryBytes(),
      warnings: [...found.warnings],
    };
  } finally {
    await engine.release();
  }
}
