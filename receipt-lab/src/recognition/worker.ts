/**
 * Recognition worker (V6, module worker). Handles exactly one request and is then
 * terminated by the client (decision 0007): WebAssembly memory never shrinks, and the
 * preprocessing cannot be interrupted midway, so a fresh worker per receipt keeps the
 * memory bounded and cancelling is immediate.
 *
 * Same core as the Node bench: decode → prepareImage → M1 (onnxruntime-web, WebAssembly,
 * one thread, no proxy worker) → draftFromBoxes. The WebAssembly file is served from this
 * site (Vite asset URL); nothing is fetched from elsewhere. Images and model bytes live
 * in this worker's memory only (TS-03). Every failure is reported as an `error` message.
 */
import { watchWasmMemory } from '../../../shared/receipt-core/engines/wasm-memory.ts';
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { createPaddleEngine } from '../../../shared/receipt-core/engines/paddle-ocr.ts';
import { parseCharacterDict } from '../../../shared/receipt-core/engines/paddle-rec.ts';
import { decodeImage } from './decode.ts';
import { recognizeRaster, resolveSettings, StageClock } from './pipeline.ts';
import { isRecognizeRequest, type RecognizeRequest, type Stage, type WorkerResponse } from './protocol.ts';

// Installed before the first session instantiates the WebAssembly module.
const wasmMemoryBytes = watchWasmMemory();

ort.env.wasm.wasmPaths = { wasm: wasmUrl };
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

const post = (message: WorkerResponse): void => self.postMessage(message);

async function run(request: RecognizeRequest): Promise<void> {
  const clock = new StageClock(() => performance.now());
  const onProgress = (stage: Stage, fraction: number): void =>
    post({ type: 'progress', stage, fraction: Math.min(1, Math.max(0, fraction)) });

  onProgress('decode', 0);
  const file = request.image instanceof Blob ? request.image : new Blob([request.image]);
  const decoded = await decodeImage(file);
  clock.end('decode');

  const settings = resolveSettings(request.settings);
  let models: RecognizeRequest['models'] | null = request.models;
  const engine = createPaddleEngine(
    ort,
    async () => {
      if (models === null) throw new Error('Models were already used.');
      const bytes = { det: new Uint8Array(models.det), rec: new Uint8Array(models.rec), dictionary: parseCharacterDict(models.dict) };
      models = null; // the engine drops the bytes once its sessions exist
      return bytes;
    },
    settings.paddle,
  );
  const result = await recognizeRaster(decoded.image, decoded.orientation, engine, settings, clock, { onProgress, wasmMemoryBytes });
  post({ type: 'result', result: { ...result, warnings: [...decoded.warnings, ...result.warnings] } });
}

let started = false;

self.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (started) return; // one request per worker
  started = true;
  if (!isRecognizeRequest(event.data)) {
    post({ type: 'error', name: 'TypeError', message: 'Invalid recognition request.' });
    return;
  }
  run(event.data).catch((error: unknown) => {
    const e = error instanceof Error ? error : new Error(String(error));
    post({ type: 'error', name: e.name, message: e.message });
  });
});
