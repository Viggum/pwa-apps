/**
 * Worker of the V7 memory probe (decision 0010, module worker). Handles exactly one
 * request and is then terminated by the client, so the WebAssembly memory of one run
 * never carries over to the next and cancelling is immediate.
 *
 * Reads the Florence-2 files itself from the app's model cache one at a time, just before
 * each session is created (loadSet checks size and SHA-256, TS-01), so only one model's
 * bytes exist in this worker at a time. onnxruntime-web WebAssembly, one thread, no proxy
 * worker; the WebAssembly file is served from this site. The image stays in this worker's
 * memory only (TS-03). Every failure is reported as an `error` message.
 */
import { watchWasmMemory } from '../../../shared/receipt-core/engines/wasm-memory.ts';
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { applyOrientation } from '../../../shared/receipt-core/preprocess/image.ts';
import { loadSet } from '../models/model-store.ts';
import { decodeImage } from '../recognition/decode.ts';
import { VLM_MODEL_SET, type VlmRole } from './manifest.ts';
import { pixelValues, runVlmModels, type VlmStage } from './probe-core.ts';
import { isVlmProbeRequest, type VlmProbeRequest, type VlmWorkerResponse } from './probe-protocol.ts';

// Installed before the first session instantiates the WebAssembly module.
const wasmMemoryBytes = watchWasmMemory();

ort.env.wasm.wasmPaths = { wasm: wasmUrl };
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.logLevel = 'error';

const post = (message: VlmWorkerResponse): void => self.postMessage(message);
const onProgress = (stage: VlmStage, fraction: number): void =>
  post({ type: 'progress', stage, fraction: Math.min(1, Math.max(0, fraction)) });

/** One model file from the cache, checked. Missing → error (the page downloads the set first). */
async function readModel(role: VlmRole): Promise<Uint8Array> {
  const file = VLM_MODEL_SET.files.find((f) => f.role === role);
  if (file === undefined) throw new Error(`No model file for ${role}.`);
  const parts = await loadSet({ ...VLM_MODEL_SET, files: [file] });
  const data = parts?.get(role);
  if (data === undefined) throw new Error(`Mallitiedosto ${file.name} puuttuu välimuistista. Lataa malli uudelleen.`);
  return data;
}

/**
 * Decodes the image and returns only the model input, so the full-size pixels can be
 * collected before the first model is read.
 */
async function preparePixels(image: Blob) {
  const t0 = performance.now();
  onProgress('decode', 0);
  const decoded = await decodeImage(image);
  const raster = applyOrientation(decoded.image, decoded.orientation);
  const t1 = performance.now();
  onProgress('preprocess', 0);
  const pixels = pixelValues(raster);
  const t2 = performance.now();
  return { pixels, imageSize: { width: raster.width, height: raster.height }, imageDecodeMs: t1 - t0, preprocessMs: t2 - t1 };
}

async function run(request: VlmProbeRequest): Promise<void> {
  const start = performance.now();
  const prepared = await preparePixels(request.image);
  const result = await runVlmModels(ort, prepared.pixels, readModel, { maxTokens: request.maxTokens, onProgress, wasmMemoryBytes });
  const peak = Math.max(0, ...Object.values(result.wasmMemoryBytesByStage));
  post({
    type: 'result',
    result: {
      timings: {
        imageDecodeMs: prepared.imageDecodeMs,
        preprocessMs: prepared.preprocessMs,
        ...result.timings,
        totalMs: performance.now() - start,
      },
      wasmMemoryBytesByStage: result.wasmMemoryBytesByStage,
      peakWasmMemoryBytes: peak,
      tokens: result.tokens,
      stoppedBy: result.stoppedBy,
      imageSize: prepared.imageSize,
    },
  });
}

let started = false;

self.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (started) return; // one request per worker
  started = true;
  if (!isVlmProbeRequest(event.data)) {
    post({ type: 'error', name: 'TypeError', message: 'Invalid probe request.' });
    return;
  }
  run(event.data).catch((error: unknown) => {
    const e = error instanceof Error ? error : new Error(String(error));
    post({ type: 'error', name: e.name.slice(0, 200), message: e.message.slice(0, 2000) });
  });
});
