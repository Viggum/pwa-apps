/**
 * Main-thread side of the V7 memory probe (decision 0010). Starts a new worker for every
 * run and terminates it when the run ends, fails or is cancelled. The worker reads the
 * models from the cache itself, so only the image is sent (as a Blob, not stored; TS-03).
 */
import { checkMaxTokens, DEFAULT_MAX_TOKENS, type VlmStage } from './probe-core.ts';
import { isVlmWorkerResponse, type VlmProbeRequest, type VlmProbeResult } from './probe-protocol.ts';

export type { VlmProbeResult, VlmStage, VlmTimings } from './probe-protocol.ts';

export interface VlmProbeOptions {
  /** Stage and 0–1 progress within it (`generate`: tokens of maxTokens). */
  onProgress?: (stage: VlmStage, fraction: number) => void;
  /** Aborting terminates the worker at once and rejects with `signal.reason`. */
  signal?: AbortSignal;
  /** Most tokens to generate (default DEFAULT_MAX_TOKENS, 1–MAX_TOKENS_LIMIT). */
  maxTokens?: number;
  /**
   * Stall watchdog: the worker is terminated and the run rejected when no message at all
   * arrives for this long (default DEFAULT_VLM_STALL_TIMEOUT_MS).
   */
  stallTimeoutMs?: number;
}

/**
 * The longest silent steps are one session creation (up to ~100 MB of model) and the
 * vision encoder run at 768 × 768 (a few seconds on the computer with WebAssembly and one
 * thread); every generated token sends progress. A phone may be several times slower,
 * so 5 minutes ends only a run that really hangs.
 */
export const DEFAULT_VLM_STALL_TIMEOUT_MS = 300_000;

/** Error reported by the probe worker (its original error name is kept in `name`). */
export class VlmProbeError extends Error {}

/** Runs the memory probe on one image in a new worker. */
export function runVlmProbe(image: Blob, options: VlmProbeOptions = {}): Promise<VlmProbeResult> {
  const { onProgress, signal, stallTimeoutMs = DEFAULT_VLM_STALL_TIMEOUT_MS } = options;
  if (signal?.aborted) return Promise.reject(signal.reason);
  let maxTokens: number;
  try {
    maxTokens = checkMaxTokens(options.maxTokens ?? DEFAULT_MAX_TOKENS);
  } catch (error) {
    return Promise.reject(error);
  }

  return new Promise<VlmProbeResult>((resolve, reject) => {
    const worker = new Worker(new URL('./probe-worker.ts', import.meta.url), { type: 'module', name: 'receipt-lab-vlm-probe' });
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
        () => finish(() => reject(new VlmProbeError(`Probe stalled: no progress from the worker in ${Math.round(stallTimeoutMs / 1000)} s.`))),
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
      if (!isVlmWorkerResponse(message)) {
        finish(() => reject(new VlmProbeError('Probe worker sent an invalid message.')));
        return;
      }
      if (message.type === 'progress') {
        onProgress?.(message.stage, message.fraction);
      } else if (message.type === 'result') {
        finish(() => resolve(message.result));
      } else {
        const error = new VlmProbeError(message.message);
        error.name = message.name;
        finish(() => reject(error));
      }
    });
    // Script load failure or an uncaught error in the worker (e.g. out of memory).
    worker.addEventListener('error', (event: ErrorEvent) => {
      event.preventDefault();
      finish(() => reject(new VlmProbeError(`Probe worker failed: ${event.message || 'could not start'}`)));
    });
    worker.addEventListener('messageerror', () => {
      finish(() => reject(new VlmProbeError('Probe worker message could not be read.')));
    });

    const request: VlmProbeRequest = { type: 'vlm-probe', image, maxTokens };
    worker.postMessage(request);
  });
}
