import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STALL_TIMEOUT_MS, recognizeReceipt, RecognitionError } from './client.ts';
import type { RecognitionModels, RecognitionResult } from './protocol.ts';

/** Stand-in for the browser Worker: records calls and lets the test send its events. */
class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  readonly terminate = vi.fn();
  readonly postMessage = vi.fn();
  constructor() {
    super();
    FakeWorker.instances.push(this);
  }
  send(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  fail(message: string): void {
    this.dispatchEvent(Object.assign(new Event('error', { cancelable: true }), { message }));
  }
}

const models = (): RecognitionModels => ({ det: new ArrayBuffer(8), rec: new ArrayBuffer(8), dict: 'character_dict:\n- a\n' });
const image = (): Blob => new Blob([new Uint8Array([1, 2, 3])]);

const result = (): RecognitionResult => ({
  draft: { chain: null, rows: [], groupDiscounts: [], purchaseDiscountCents: 0, printedTotalCents: null, warnings: [] },
  boxes: [],
  timings: { decodeMs: 1, prepareMs: 1, loadMs: 1, detectMs: 1, recognizeMs: 1, parseMs: 1, totalMs: 6 },
  imageSize: { width: 10, height: 10 },
  wasmMemoryBytes: null,
  warnings: [],
});

/** Starts a run and returns its worker and a way to read the outcome without awaiting. */
function start(options: Parameters<typeof recognizeReceipt>[2] = {}) {
  const promise = recognizeReceipt(image(), models(), options);
  const outcome: { value?: RecognitionResult; error?: unknown; settled: boolean } = { settled: false };
  promise.then(
    (value) => Object.assign(outcome, { value, settled: true }),
    (error: unknown) => Object.assign(outcome, { error, settled: true }),
  );
  const worker = FakeWorker.instances.at(-1)!;
  return { promise, worker, outcome };
}

beforeEach(() => {
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('recognizeReceipt', () => {
  it('sends one request with the models transferred', () => {
    const m = models();
    recognizeReceipt(image(), m).catch(() => {});
    const worker = FakeWorker.instances[0]!;
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    const [request, transfer] = worker.postMessage.mock.calls[0]!;
    expect(request).toMatchObject({ type: 'recognize', settings: {} });
    expect(transfer).toEqual([m.det, m.rec]);
  });

  it('resolves with the result and terminates the worker once', async () => {
    const { promise, worker } = start();
    worker.send({ type: 'result', result: result() });
    await expect(promise).resolves.toEqual(result());
    worker.fail('late failure');
    worker.send({ type: 'error', name: 'Error', message: 'late' });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects with the worker error, keeping its name', async () => {
    const { promise, worker } = start();
    worker.send({ type: 'error', name: 'RangeError', message: 'Image too large.' });
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RecognitionError);
    expect(error).toMatchObject({ name: 'RangeError', message: 'Image too large.' });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid message', async () => {
    const { promise, worker } = start();
    worker.send({ type: 'progress', stage: 'upload', fraction: 0 });
    await expect(promise).rejects.toThrow(/invalid message/);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects on an error event (script load failure or uncaught error)', async () => {
    const { promise, worker } = start();
    worker.fail('boom');
    await expect(promise).rejects.toThrow(/Recognition worker failed: boom/);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects on a messageerror event', async () => {
    const { promise, worker } = start();
    worker.dispatchEvent(new Event('messageerror'));
    await expect(promise).rejects.toBeInstanceOf(RecognitionError);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('terminates at once and rejects with the reason when aborted mid-run', async () => {
    const controller = new AbortController();
    const onProgress = vi.fn();
    const { promise, worker } = start({ signal: controller.signal, onProgress });
    worker.send({ type: 'progress', stage: 'detect', fraction: 0.5 });
    const reason = new Error('cancelled by the user');
    controller.abort(reason);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    await expect(promise).rejects.toBe(reason);
    worker.send({ type: 'progress', stage: 'recognize', fraction: 0.5 });
    worker.send({ type: 'result', result: result() });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('does not start a worker when the signal is already aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('already cancelled');
    controller.abort(reason);
    await expect(recognizeReceipt(image(), models(), { signal: controller.signal })).rejects.toBe(reason);
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('reports progress only until the run ends', async () => {
    const onProgress = vi.fn();
    const { promise, worker } = start({ onProgress });
    worker.send({ type: 'progress', stage: 'decode', fraction: 0 });
    worker.send({ type: 'progress', stage: 'load', fraction: 1 });
    worker.send({ type: 'result', result: result() });
    await promise;
    worker.send({ type: 'progress', stage: 'parse', fraction: 1 });
    expect(onProgress.mock.calls).toEqual([
      ['decode', 0],
      ['load', 1],
    ]);
  });
});

describe('stall watchdog', () => {
  it('rejects and terminates when no message arrives in time; every message restarts it', async () => {
    vi.useFakeTimers();
    const { worker, outcome } = start({ stallTimeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(999);
    worker.send({ type: 'progress', stage: 'load', fraction: 0.5 });
    await vi.advanceTimersByTimeAsync(999);
    expect(outcome.settled).toBe(false);
    expect(worker.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome.error).toBeInstanceOf(RecognitionError);
    expect(String((outcome.error as Error).message)).toMatch(/stalled/);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('defaults to 120 s', async () => {
    vi.useFakeTimers();
    expect(DEFAULT_STALL_TIMEOUT_MS).toBe(120_000);
    const { worker, outcome } = start();
    await vi.advanceTimersByTimeAsync(119_999);
    expect(outcome.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome.error).toBeInstanceOf(RecognitionError);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('is cleared when the run ends', async () => {
    vi.useFakeTimers();
    const { promise, worker } = start({ stallTimeoutMs: 1000 });
    worker.send({ type: 'result', result: result() });
    await promise;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
