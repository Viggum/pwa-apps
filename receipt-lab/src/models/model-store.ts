/**
 * Recognition models of receipt-lab: download, check size and SHA-256 (TS-01), keep
 * in the app's own Cache Storage cache (TS-04), and check them again on every use.
 * iOS may clear the cache; a missing model is then downloaded again (VR-20). Receipt
 * images are never stored here (TS-03).
 *
 * A model set (files + cache name) is generic, so the same code serves the M1 models
 * from this site and the V7 experiment's models (decision 0010). Works in the page and
 * in a worker (Cache Storage and crypto.subtle exist in both).
 */
import { integrityProblem, type ExpectedFile } from '../../../shared/receipt-core/engines/model-integrity.ts';

/** Bump when the model files change; older model caches of this app are deleted. */
export const MODEL_SET_ID = 'pp-ocrv5-mobile';
export const MODEL_CACHE_PREFIX = 'receipt-lab-models-';
export const MODEL_CACHE = `${MODEL_CACHE_PREFIX}${MODEL_SET_ID}`;

export interface ModelFile extends ExpectedFile {
  role: string;
  /** Absolute URL; when omitted the file is `name` under the environment's baseUrl. */
  url?: string;
}

/** Files of one model set and the cache that holds them. */
export interface ModelSet {
  /** Every cache of this set starts with this; older versions are deleted after a download. */
  cachePrefix: string;
  cacheName: string;
  files: readonly ModelFile[];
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

/** The M1 (PaddleOCR) models served from this site. */
export const M1_MODEL_SET: ModelSet = { cachePrefix: MODEL_CACHE_PREFIX, cacheName: MODEL_CACHE, files: MODEL_FILES };

export const totalBytes = (set: ModelSet): number => set.files.reduce((sum, file) => sum + file.bytes, 0);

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

/** The browser APIs used, so tests can pass fakes. */
export interface ModelStoreEnv {
  caches: Pick<CacheStorage, 'open' | 'keys' | 'delete'>;
  fetch: typeof fetch;
  /** Directory URL of the model files, ending in "/". */
  baseUrl: string;
}

export function defaultEnv(): ModelStoreEnv {
  return {
    caches,
    fetch: (input, init) => fetch(input, init),
    baseUrl: new URL(`${import.meta.env.BASE_URL}receipt-lab/models/${MODEL_SET_ID}/`, location.origin).href,
  };
}

const fileUrl = (env: ModelStoreEnv, file: ModelFile): string => file.url ?? new URL(file.name, env.baseUrl).href;

export async function setStatus(set: ModelSet, env: ModelStoreEnv = defaultEnv()): Promise<ModelStatus> {
  const cache = await env.caches.open(set.cacheName);
  let storedFiles = 0;
  let storedBytes = 0;
  for (const file of set.files) {
    if (await cache.match(fileUrl(env, file))) {
      storedFiles++;
      storedBytes += file.bytes;
    }
  }
  return { storedFiles, storedBytes, complete: storedFiles === set.files.length };
}

export const modelStatus = (env: ModelStoreEnv = defaultEnv()): Promise<ModelStatus> => setStatus(M1_MODEL_SET, env);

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
export interface DownloadOptions {
  onProgress?: (progress: DownloadProgress) => void;
  signal?: AbortSignal;
  force?: boolean;
}

export async function downloadSet(set: ModelSet, options: DownloadOptions = {}, env: ModelStoreEnv = defaultEnv()): Promise<void> {
  const cache = await env.caches.open(set.cacheName);
  const todo: ModelFile[] = [];
  for (const file of set.files) {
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
    if (name.startsWith(set.cachePrefix) && name !== set.cacheName) await env.caches.delete(name);
  }
}

export const downloadModels = (options: DownloadOptions = {}, env: ModelStoreEnv = defaultEnv()): Promise<void> =>
  downloadSet(M1_MODEL_SET, options, env);

/**
 * Reads the models from the cache and checks them (TS-01). Returns null when a file is
 * missing; a file that fails the check is removed and reported as an error, so the
 * next download replaces it.
 */
export async function loadSet(set: ModelSet, env: ModelStoreEnv = defaultEnv()): Promise<Map<string, Uint8Array<ArrayBuffer>> | null> {
  const cache = await env.caches.open(set.cacheName);
  const parts = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const file of set.files) {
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
  return parts;
}

export async function loadModels(env: ModelStoreEnv = defaultEnv()): Promise<LoadedModels | null> {
  const parts = await loadSet(M1_MODEL_SET, env);
  if (parts === null) return null;
  const buffer = (role: string): ArrayBuffer => {
    const data = parts.get(role)!;
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  };
  return { det: buffer('det'), rec: buffer('rec'), dict: new TextDecoder().decode(parts.get('dict')) };
}

/** Removes the caches of a model set (all versions). */
export async function deleteSet(set: ModelSet, env: ModelStoreEnv = defaultEnv()): Promise<void> {
  for (const name of await env.caches.keys()) {
    if (name.startsWith(set.cachePrefix)) await env.caches.delete(name);
  }
}

export const deleteModels = (env: ModelStoreEnv = defaultEnv()): Promise<void> => deleteSet(M1_MODEL_SET, env);
