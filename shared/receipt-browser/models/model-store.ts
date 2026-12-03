/**
 * Recognition models shared by the apps (receipt-lab, receipt-calculator): download
 * from this site (public/models/), check size and SHA-256 (TS-01), keep in the
 * calling app's own Cache Storage cache (TS-04), and check them again on every use.
 * iOS may clear the cache; a missing model is then downloaded again (VR-20).
 * Receipt images are never stored here (TS-03).
 */
import { integrityProblem, type ExpectedFile } from '../../receipt-core/engines/model-integrity.ts';

/** Directory of the model files under public/models/. */
export const MODEL_SET_ID = 'pp-ocrv5-mobile';
/**
 * Part of the cache name. Bump when the model files or their URLs change: cache keys
 * are URLs, and downloading deletes the app's other model caches. "2": served from
 * the shared public/models/ since S0.
 */
export const MODEL_CACHE_VERSION = `${MODEL_SET_ID}-2`;

/** Prefix of an app's model caches, e.g. "receipt-lab-models-" (TS-04). */
export const modelCachePrefix = (appId: string): string => `${appId}-models-`;
export const modelCacheName = (appId: string): string => `${modelCachePrefix(appId)}${MODEL_CACHE_VERSION}`;

export interface ModelFile extends ExpectedFile {
  role: 'det' | 'rec' | 'dict';
}

/** Same files, sizes and checksums as tools/models/manifest.ts (a test keeps them in step). */
export const MODEL_FILES: readonly ModelFile[] = [
  {
    role: 'det',
    name: 'PP-OCRv5_mobile_det.onnx',
    bytes: 4_826_518,
    sha256: 'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d',
  },
  {
    role: 'rec',
    name: 'latin_PP-OCRv5_mobile_rec.onnx',
    bytes: 8_042_023,
    sha256: '7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498',
  },
  {
    role: 'dict',
    name: 'latin_PP-OCRv5_mobile_rec.yml',
    bytes: 6_817,
    sha256: '0bbe984570f597af3638e50bdf2e8276f3ab26a61966096538b3b0d1849f5c84',
  },
];

export const MODEL_TOTAL_BYTES = MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0);

export interface LoadedModels {
  det: ArrayBuffer;
  rec: ArrayBuffer;
  /** Text of the recognition model's inference.yml (character list). */
  dict: string;
}

export interface ModelStatus {
  /** Files present in the cache. */
  storedFiles: number;
  storedBytes: number;
  complete: boolean;
}

export interface DownloadProgress {
  loadedBytes: number;
  totalBytes: number;
}

/** The calling app and the browser APIs used, so tests can pass fakes. */
export interface ModelStoreEnv {
  /** App id; the models are kept in the app's own caches (TS-04). */
  appId: string;
  caches: Pick<CacheStorage, 'open' | 'keys' | 'delete'>;
  fetch: typeof fetch;
  /** Directory URL of the model files, ending in "/". */
  baseUrl: string;
}

export function browserModelEnv(appId: string): ModelStoreEnv {
  return {
    appId,
    caches,
    fetch: (input, init) => fetch(input, init),
    baseUrl: new URL(`${import.meta.env.BASE_URL}models/${MODEL_SET_ID}/`, location.origin).href,
  };
}

const fileUrl = (env: ModelStoreEnv, file: ModelFile): string => new URL(file.name, env.baseUrl).href;

export async function modelStatus(env: ModelStoreEnv): Promise<ModelStatus> {
  const cache = await env.caches.open(modelCacheName(env.appId));
  let storedFiles = 0;
  let storedBytes = 0;
  for (const file of MODEL_FILES) {
    if (await cache.match(fileUrl(env, file))) {
      storedFiles++;
      storedBytes += file.bytes;
    }
  }
  return { storedFiles, storedBytes, complete: storedFiles === MODEL_FILES.length };
}

async function readBody(
  response: Response,
  file: ModelFile,
  onChunk: (bytes: number) => void,
  signal: AbortSignal | undefined,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok) throw new Error(`Mallin ${file.name} lataus epäonnistui (HTTP ${response.status}).`);
  const out = new Uint8Array(file.bytes);
  let offset = 0;
  if (!response.body) {
    const all = new Uint8Array(await response.arrayBuffer());
    if (all.byteLength !== file.bytes) throw new Error(`Mallin ${file.name} koko on väärä.`);
    onChunk(all.byteLength);
    return all;
  }
  const reader = response.body.getReader();
  for (;;) {
    signal?.throwIfAborted();
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.byteLength > out.byteLength) {
      await reader.cancel();
      throw new Error(`Malli ${file.name} on odotettua suurempi.`);
    }
    out.set(value, offset);
    offset += value.byteLength;
    onChunk(value.byteLength);
  }
  if (offset !== out.byteLength) throw new Error(`Malli ${file.name} jäi vajaaksi (${offset}/${out.byteLength} tavua).`);
  return out;
}

/**
 * Downloads the files that are missing (or all, with `force`), checks each one and
 * stores it. Deletes this app's older model caches. A file that fails the check is
 * not stored.
 */
export async function downloadModels(
  options: { onProgress?: (progress: DownloadProgress) => void; signal?: AbortSignal; force?: boolean } = {},
  env: ModelStoreEnv,
): Promise<void> {
  const cache = await env.caches.open(modelCacheName(env.appId));
  const todo: ModelFile[] = [];
  for (const file of MODEL_FILES) {
    if (options.force || !(await cache.match(fileUrl(env, file)))) todo.push(file);
  }
  const totalBytes = todo.reduce((sum, file) => sum + file.bytes, 0);
  let loadedBytes = 0;
  options.onProgress?.({ loadedBytes, totalBytes });
  for (const file of todo) {
    const url = fileUrl(env, file);
    const response = await env.fetch(url, { cache: 'no-store', signal: options.signal });
    const data = await readBody(response, file, (n) => {
      loadedBytes += n;
      options.onProgress?.({ loadedBytes, totalBytes });
    }, options.signal);
    const problem = await integrityProblem(data, file);
    if (problem !== null) throw new Error(`Malli ${file.name} ei läpäissyt tarkistusta: ${problem}.`);
    await cache.put(url, new Response(data, { headers: { 'Content-Type': 'application/octet-stream' } }));
  }
  for (const name of await env.caches.keys()) {
    if (name.startsWith(modelCachePrefix(env.appId)) && name !== modelCacheName(env.appId)) await env.caches.delete(name);
  }
}

/**
 * Reads the models from the cache and checks them (TS-01). Returns null when a file is
 * missing; a file that fails the check is removed and reported as an error, so the
 * next download replaces it.
 */
export async function loadModels(env: ModelStoreEnv): Promise<LoadedModels | null> {
  const cache = await env.caches.open(modelCacheName(env.appId));
  const parts = new Map<ModelFile['role'], Uint8Array>();
  for (const file of MODEL_FILES) {
    const url = fileUrl(env, file);
    const response = await cache.match(url);
    if (!response) return null;
    const data = new Uint8Array(await response.arrayBuffer());
    const problem = await integrityProblem(data, file);
    if (problem !== null) {
      await cache.delete(url);
      throw new Error(`Tallennettu malli ${file.name} oli vioittunut ja poistettiin: ${problem}. Lataa mallit uudelleen.`);
    }
    parts.set(file.role, data);
  }
  const buffer = (role: ModelFile['role']): ArrayBuffer => {
    const data = parts.get(role)!;
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  };
  return { det: buffer('det'), rec: buffer('rec'), dict: new TextDecoder().decode(parts.get('dict')) };
}

/** Removes this app's model caches (all versions). */
export async function deleteModels(env: ModelStoreEnv): Promise<void> {
  for (const name of await env.caches.keys()) {
    if (name.startsWith(modelCachePrefix(env.appId))) await env.caches.delete(name);
  }
}
