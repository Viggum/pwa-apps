/**
 * Main-thread side of recognition (V6). Starts a new worker for every receipt and
 * terminates it when the run ends, fails or is cancelled (decision 0007), so the
 * WebAssembly memory of one run never carries over to the next.
 */
import {
  isWorkerResponse,
  type RecognitionModels,
  type RecognitionResult,
  type RecognitionSettings,
  type RecognizeRequest,
  type Stage,
} from './protocol.ts';

export type { RecognitionModels, RecognitionResult, RecognitionSettings, Stage, StageTimings } from './protocol.ts';

export interface RecognizeOptions {
  /** Stage and 0–1 progress within it. */
  onProgress?: (stage: Stage, fraction: number) => void;
  /** Aborting terminates the worker at once and rejects with `signal.reason`. */
  signal?: AbortSignal;
  /** Overrides of the decision 0007 defaults (V6 uses the defaults). */
  settings?: RecognitionSettings;
  /**
   * Stall watchdog: the worker is terminated and the run rejected when no message at all
   * arrives for this long (default DEFAULT_STALL_TIMEOUT_MS). Every message restarts it.
   */
  stallTimeoutMs?: number;
}

/**
 * The worker reports progress at least once per step: session creation of each model
 * (load 0 / 0.5 / 1), every detection strip and every recognised text line. The longest
 * silent step is the first session creation (compiling the ~15 MB WebAssembly and the
 * detection model), under a second on the computer. 120 s leaves a wide margin for a
 * slower phone while still ending a run that hangs.
 */
export const DEFAULT_STALL_TIMEOUT_MS = 120_000;

/** Error reported by the worker (its original error name is kept in `name`). */
export class RecognitionError extends Error {}

/**
 * Recognises one receipt image in a new worker.
 *
 * The model buffers are transferred to the worker, so `models.det` and `models.rec` are
 * detached (length 0) afterwards. Pass fresh buffers each run (the model store reads them
 * again from its cache) or copies (`buffer.slice(0)`) if the same ones are kept.
 * The image is passed as a Blob (no copy of the file is made) and is not stored (TS-03).
 */
export function recognizeReceipt(file: Blob, models: RecognitionModels, options: RecognizeOptions = {}): Promise<RecognitionResult> {
  const { onProgress, signal, settings = {}, stallTimeoutMs = DEFAULT_STALL_TIMEOUT_MS } = options;
  if (signal?.aborted) return Promise.reject(signal.reason);

  return new Promise<RecognitionResult>((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'receipt-recognition' });
    let done = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (outcome: () => void): void => {
      if (done) return;
      done = true;
      worker.terminate();
      clearTimeout(stallTimer);
      signal?.removeEventListener('abort', onAbort);
      outcome();
    };
    const restartStallTimer = (): void => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(
        () => finish(() => reject(new RecognitionError(`Recognition stalled: no progress from the worker in ${Math.round(stallTimeoutMs / 1000)} s.`))),
        stallTimeoutMs,
      );
    };
    const onAbort = (): void => finish(() => reject(signal?.reason));
    signal?.addEventListener('abort', onAbort, { once: true });
    restartStallTimer();

    worker.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (done) return;
      restartStallTimer();
      const message = event.data;
      if (!isWorkerResponse(message)) {
        finish(() => reject(new RecognitionError('Recognition worker sent an invalid message.')));
        return;
      }
      if (message.type === 'progress') {
        onProgress?.(message.stage, message.fraction);
      } else if (message.type === 'result') {
        finish(() => resolve(message.result));
      } else {
        const error = new RecognitionError(message.message);
        error.name = message.name;
        finish(() => reject(error));
      }
    });
    // Script load failure or an uncaught error in the worker.
    worker.addEventListener('error', (event: ErrorEvent) => {
      event.preventDefault();
      finish(() => reject(new RecognitionError(`Recognition worker failed: ${event.message || 'could not start'}`)));
    });
    worker.addEventListener('messageerror', () => {
      finish(() => reject(new RecognitionError('Recognition worker message could not be read.')));
    });

    const request: RecognizeRequest = { type: 'recognize', image: file, models, settings };
    try {
      worker.postMessage(request, [models.det, models.rec]);
    } catch (error) {
      finish(() => reject(error)); // e.g. buffers already detached by an earlier run
    }
  });
}
