import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VLM_STALL_TIMEOUT_MS, runVlmProbe, VlmProbeError } from './probe-client.ts';
import type { VlmProbeResult } from './probe-protocol.ts';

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

const image = (): Blob => new Blob([new Uint8Array([1, 2, 3])]);

const result = (): VlmProbeResult => ({
  timings: {
    imageDecodeMs: 1,
    preprocessMs: 1,
    visionReadMs: 1,
    visionCreateMs: 1,
    visionRunMs: 1,
    embedReadMs: 1,
    embedCreateMs: 1,
    encoderReadMs: 1,
    encoderCreateMs: 1,
    encoderRunMs: 1,
    decoderReadMs: 1,
    decoderCreateMs: 1,
    generateMs: 1,
    totalMs: 13,
  },
  wasmMemoryBytesByStage: { generate: 300 },
  peakWasmMemoryBytes: 300,
  tokens: [0, 2],
  stoppedBy: 'eos',
  imageSize: { width: 30, height: 60 },
});

function start(options: Parameters<typeof runVlmProbe>[1] = {}) {
  const promise = runVlmProbe(image(), options);
  const outcome: { settled: boolean } = { settled: false };
  promise.then(
    () => (outcome.settled = true),
    () => (outcome.settled = true),
  );
  return { promise, worker: FakeWorker.instances.at(-1)!, outcome };
}

beforeEach(() => {
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('runVlmProbe', () => {
  it('sends one request with the image and the token limit', () => {
    const blob = image();
    runVlmProbe(blob, { maxTokens: 32 }).catch(() => {});
    const worker = FakeWorker.instances[0]!;
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.postMessage.mock.calls[0]).toEqual([{ type: 'vlm-probe', image: blob, maxTokens: 32 }]);
  });

  it('uses 64 tokens by default and rejects a bad limit without a worker', async () => {
    runVlmProbe(image()).catch(() => {});
    expect(FakeWorker.instances[0]!.postMessage.mock.calls[0]![0]).toMatchObject({ maxTokens: 64 });
    await expect(runVlmProbe(image(), { maxTokens: 0 })).rejects.toThrow(RangeError);
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('reports progress, resolves with the result and terminates the worker once', async () => {
    const onProgress = vi.fn();
    const { promise, worker } = start({ onProgress });
    worker.send({ type: 'progress', stage: 'vision', fraction: 0.5 });
    worker.send({ type: 'result', result: result() });
    await expect(promise).resolves.toEqual(result());
    worker.send({ type: 'progress', stage: 'generate', fraction: 1 });
    worker.fail('late');
    expect(onProgress.mock.calls).toEqual([['vision', 0.5]]);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects with the worker error, keeping its name', async () => {
    const { promise, worker } = start();
    worker.send({ type: 'error', name: 'RangeError', message: 'Out of memory.' });
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VlmProbeError);
    expect(error).toMatchObject({ name: 'RangeError', message: 'Out of memory.' });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid message, an error event and a messageerror', async () => {
    const a = start();
    a.worker.send({ type: 'progress', stage: 'detect', fraction: 0 });
    await expect(a.promise).rejects.toThrow(/invalid message/);
    const b = start();
    b.worker.fail('boom');
    await expect(b.promise).rejects.toThrow(/Probe worker failed: boom/);
    const c = start();
    c.worker.dispatchEvent(new Event('messageerror'));
    await expect(c.promise).rejects.toBeInstanceOf(VlmProbeError);
    for (const w of FakeWorker.instances) expect(w.terminate).toHaveBeenCalledTimes(1);
  });

  it('terminates at once and rejects with the reason when aborted', async () => {
    const controller = new AbortController();
    const { promise, worker } = start({ signal: controller.signal });
    const reason = new Error('cancelled');
    controller.abort(reason);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    await expect(promise).rejects.toBe(reason);
  });

  it('does not start a worker when already aborted', async () => {
    const controller = new AbortController();
    controller.abort(new Error('already'));
    await expect(runVlmProbe(image(), { signal: controller.signal })).rejects.toThrow('already');
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('ends a stalled run; every message restarts the watchdog', async () => {
    vi.useFakeTimers();
    const { promise, worker, outcome } = start();
    promise.catch(() => {});
    vi.advanceTimersByTime(DEFAULT_VLM_STALL_TIMEOUT_MS - 1);
    worker.send({ type: 'progress', stage: 'vision', fraction: 0 });
    vi.advanceTimersByTime(DEFAULT_VLM_STALL_TIMEOUT_MS - 1);
    await Promise.resolve();
    expect(outcome.settled).toBe(false);
    vi.advanceTimersByTime(1);
    await expect(promise).rejects.toThrow(/stalled/);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
