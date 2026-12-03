import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MODEL_FILES as MANIFEST_FILES } from '../../../tools/models/manifest.ts';
import {
  deleteModels, downloadModels, loadModels, MODEL_FILES, MODEL_TOTAL_BYTES, modelCacheName, modelStatus,
  type ModelStoreEnv,
} from './model-store.ts';

const BASE = 'https://example.github.io/pwa-apps/models/pp-ocrv5-mobile/';
const MODEL_CACHE = modelCacheName('receipt-lab');
const fileBytes = new Map(
  MODEL_FILES.map((f) => [f.name, new Uint8Array(readFileSync(`public/models/pp-ocrv5-mobile/${f.name}`))]),
);

function fakeEnv(options: { existing?: string[]; corrupt?: string } = {}) {
  const stores = new Map<string, Map<string, Response>>((options.existing ?? []).map((n) => [n, new Map()]));
  const fetched: string[] = [];
  const env: ModelStoreEnv = {
    appId: 'receipt-lab',
    baseUrl: BASE,
    caches: {
      open: async (name: string) => {
        const store = stores.get(name) ?? new Map<string, Response>();
        stores.set(name, store);
        return {
          match: async (url: string) => store.get(url)?.clone(),
          put: async (url: string, response: Response) => void store.set(url, response),
          delete: async (url: string) => store.delete(url),
        } as unknown as Cache;
      },
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: (async (input: string | URL | Request) => {
      const url = String(input);
      fetched.push(url);
      const name = url.slice(BASE.length);
      const data = fileBytes.get(name);
      if (!data) return new Response(null, { status: 404 });
      const body = name === options.corrupt ? data.slice().fill(0, 0, 16) : data;
      return new Response(body);
    }) as typeof fetch,
  };
  return { env, stores, fetched };
}

describe('model set', () => {
  it('matches the locked manifest of the benchmark tool', () => {
    for (const file of MODEL_FILES) {
      const locked = MANIFEST_FILES.find((m) => m.path.endsWith(`/${file.name}`));
      expect(locked, file.name).toBeDefined();
      expect(file.bytes).toBe(locked!.bytes);
      expect(file.sha256).toBe(locked!.sha256);
    }
  });

  it('matches the files published on the site', () => {
    for (const file of MODEL_FILES) expect(fileBytes.get(file.name)!.byteLength).toBe(file.bytes);
  });
});

describe('model store', () => {
  it('downloads, checks and stores the models, then loads them from the cache', async () => {
    const { env, fetched } = fakeEnv({ existing: [`receipt-lab-models-old`, 'counter-shell-0.1.1'] });
    expect((await modelStatus(env)).complete).toBe(false);
    expect(await loadModels(env)).toBeNull();

    const progress: number[] = [];
    await downloadModels({ onProgress: (p) => progress.push(p.loadedBytes) }, env);
    expect(progress.at(-1)).toBe(MODEL_TOTAL_BYTES);
    expect(await modelStatus(env)).toEqual({ storedFiles: 3, storedBytes: MODEL_TOTAL_BYTES, complete: true });

    const models = await loadModels(env);
    expect(models!.det.byteLength).toBe(4_826_518);
    expect(models!.rec.byteLength).toBe(8_042_023);
    expect(models!.dict).toContain('character_dict');
    expect(fetched).toHaveLength(3);

    // Already stored: nothing is downloaded again.
    await downloadModels({}, env);
    expect(fetched).toHaveLength(3);
  });

  it("deletes only this app's older model caches", async () => {
    // receipt-lab-models-pp-ocrv5-mobile: the cache name before S0 (models then under receipt-lab/models/).
    const { env, stores } = fakeEnv({ existing: ['receipt-lab-models-pp-ocrv5-mobile', 'receipt-lab-shell-0.2.0', 'counter-shell-0.1.1'] });
    await downloadModels({}, env);
    expect([...stores.keys()].sort()).toEqual(['counter-shell-0.1.1', MODEL_CACHE, 'receipt-lab-shell-0.2.0'].sort());
    await deleteModels(env);
    expect([...stores.keys()].sort()).toEqual(['counter-shell-0.1.1', 'receipt-lab-shell-0.2.0']);
  });

  it("keeps each app's models in its own caches (TS-04)", async () => {
    const { env, stores } = fakeEnv({ existing: ['receipt-lab-models-pp-ocrv5-mobile'] });
    const calculator: ModelStoreEnv = { ...env, appId: 'receipt-calculator' };
    await downloadModels({}, calculator);
    expect([...stores.keys()].sort()).toEqual(['receipt-calculator-models-pp-ocrv5-mobile-2', 'receipt-lab-models-pp-ocrv5-mobile']);
    await deleteModels(calculator);
    expect([...stores.keys()]).toEqual(['receipt-lab-models-pp-ocrv5-mobile']);
  });

  it('does not store a file that fails the check', async () => {
    const { env } = fakeEnv({ corrupt: 'latin_PP-OCRv5_mobile_rec.onnx' });
    await expect(downloadModels({}, env)).rejects.toThrow(/tarkistusta/);
    expect((await modelStatus(env)).storedFiles).toBe(1); // only the file before it
  });

  it('removes a stored file that no longer passes the check', async () => {
    const { env, stores } = fakeEnv();
    await downloadModels({}, env);
    const store = stores.get(MODEL_CACHE)!;
    const url = `${BASE}PP-OCRv5_mobile_det.onnx`;
    store.set(url, new Response(new Uint8Array(4_826_518)));
    await expect(loadModels(env)).rejects.toThrow(/vioittunut/);
    expect(store.has(url)).toBe(false);
    expect(await loadModels(env)).toBeNull();
  });

  it('can be cancelled', async () => {
    const { env } = fakeEnv();
    const controller = new AbortController();
    controller.abort();
    await expect(downloadModels({ signal: controller.signal }, env)).rejects.toThrow();
  });
});
