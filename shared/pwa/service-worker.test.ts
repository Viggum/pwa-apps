import { describe, expect, it } from 'vitest';

/**
 * Runs each app's public/<app>/sw.js against fake browser APIs and checks the
 * security-relevant rules: what may be cached (TS-03) and which caches an
 * activation may delete (PR-04).
 */
const sources = import.meta.glob<string>('/public/*/sw.js', { query: '?raw', import: 'default', eager: true });
const apps = Object.entries(sources).map(([path, source]) => ({ appId: path.split('/')[2]!, source }));

const ORIGIN = 'https://example.github.io';

interface FakeRequest {
  url: string;
  method: string;
  mode: string;
}

interface FakeResponse {
  ok: boolean;
  type: string;
  redirected: boolean;
  clone(): FakeResponse;
}

type Listener = (event: Record<string, unknown>) => void;

function response(overrides: Partial<FakeResponse> = {}): FakeResponse {
  const result: FakeResponse = { ok: true, type: 'basic', redirected: false, clone: () => result, ...overrides };
  return result;
}

function loadServiceWorker(
  appId: string,
  source: string,
  existingCaches: string[] = [],
  networkResponse: FakeResponse = response(),
  putFails = false,
) {
  const listeners = new Map<string, Listener>();
  const stores = new Map<string, Map<string, FakeResponse>>(existingCaches.map((name) => [name, new Map()]));
  const fakeCaches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, FakeResponse>();
      stores.set(name, store);
      return {
        match: async (request: FakeRequest) => store.get(request.url),
        put: async (request: FakeRequest, response: FakeResponse) => {
          if (putFails) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          store.set(request.url, response);
        },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const fakeSelf = {
    registration: { scope: `${ORIGIN}/pwa-apps/${appId}/` },
    location: new URL(`${ORIGIN}/pwa-apps/${appId}/sw.js`),
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: () => undefined,
  };
  const fakeFetch = async () => networkResponse;
  new Function('self', 'caches', 'fetch', source)(fakeSelf, fakeCaches, fakeFetch);

  return {
    stores,
    /** Dispatches a fetch event; resolves to true if the service worker handled it. */
    /** The response the service worker gave for the last handled fetch. */
    lastResponse: undefined as unknown,
    async fetch(url: string, init: Partial<FakeRequest> = {}): Promise<boolean> {
      let handled: Promise<unknown> | undefined;
      const request: FakeRequest = { url, method: 'GET', mode: 'no-cors', ...init };
      listeners.get('fetch')!({ request, respondWith: (p: Promise<unknown>) => (handled = p) });
      if (handled) this.lastResponse = await handled;
      return handled !== undefined;
    },
    async activate(): Promise<void> {
      let done: Promise<unknown> | undefined;
      listeners.get('activate')!({ waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
    },
    cachedUrls(): string[] {
      return [...stores.values()].flatMap((store) => [...store.keys()]);
    },
  };
}

it('finds a service worker for every app', () => {
  expect(apps.map((app) => app.appId).sort()).toEqual(['counter', 'receipt-calculator', 'receipt-lab']);
});

describe.each(apps)('$appId/sw.js', ({ appId, source }) => {
  it('declares its own app id', () => {
    expect(source).toContain(`const APP_ID = '${appId}';`);
  });

  it("caches only the app's own page and hashed JS/CSS", async () => {
    const sw = loadServiceWorker(appId, source);
    const page = `${ORIGIN}/pwa-apps/${appId}/`;
    const script = `${ORIGIN}/pwa-apps/assets/main-AbC123.js`;
    const style = `${ORIGIN}/pwa-apps/assets/main-AbC123.css`;

    expect(await sw.fetch(page, { mode: 'navigate' })).toBe(true);
    expect(await sw.fetch(script)).toBe(true);
    expect(await sw.fetch(style)).toBe(true);
    expect(sw.cachedUrls().sort()).toEqual([page, style, script].sort());
    expect([...sw.stores.keys()].every((name) => name.startsWith(`${appId}-shell-`))).toBe(true);
  });

  it.each([
    ['receipt photo', `${ORIGIN}/pwa-apps/${appId}/receipt.jpg`, {}],
    ['PDF', `${ORIGIN}/pwa-apps/${appId}/receipt.pdf`, {}],
    ['image in assets', `${ORIGIN}/pwa-apps/assets/photo-AbC123.png`, {}],
    ['model file', `${ORIGIN}/pwa-apps/assets/model-AbC123.onnx`, {}],
    ['model in the app directory', `${ORIGIN}/pwa-apps/${appId}/models/pp-ocrv5-mobile/PP-OCRv5_mobile_det.onnx`, {}],
    ['shared model file', `${ORIGIN}/pwa-apps/models/pp-ocrv5-mobile/PP-OCRv5_mobile_det.onnx`, {}],
    ['blob URL', `blob:${ORIGIN}/0b7c5f1e-1111-2222-3333-444455556666`, {}],
    ['data URL', 'data:image/png;base64,AAAA', {}],
    ['another app', `${ORIGIN}/pwa-apps/other-app/`, { mode: 'navigate' }],
    ['the portal', `${ORIGIN}/pwa-apps/`, { mode: 'navigate' }],
    ['another origin', 'https://cdn.example.com/pwa-apps/assets/lib.js', {}],
    ['a POST request', `${ORIGIN}/pwa-apps/assets/main-AbC123.js`, { method: 'POST' }],
  ])('does not handle or cache: %s', async (_label, url, init) => {
    const sw = loadServiceWorker(appId, source);
    expect(await sw.fetch(url, init)).toBe(false);
    expect(sw.cachedUrls()).toEqual([]);
  });

  it('caches the WebAssembly runtime only in the receipt apps', async () => {
    const sw = loadServiceWorker(appId, source);
    const wasm = `${ORIGIN}/pwa-apps/assets/ort-wasm-simd-threaded-AbC123.wasm`;
    const glue = `${ORIGIN}/pwa-apps/assets/ort-wasm-simd-threaded-AbC123.mjs`;
    const expected = appId.startsWith('receipt-');
    expect(await sw.fetch(wasm)).toBe(expected);
    expect(await sw.fetch(glue)).toBe(expected);
    expect(sw.cachedUrls().sort()).toEqual(expected ? [glue, wasm].sort() : []);
  });

  it.runIf(appId.startsWith('receipt-'))('serves the response even when storing it fails', async () => {
    const network = response();
    const sw = loadServiceWorker(appId, source, [], network, true);
    expect(await sw.fetch(`${ORIGIN}/pwa-apps/assets/ort-wasm-simd-threaded-AbC123.wasm`)).toBe(true);
    expect(sw.lastResponse).toBe(network);
    expect(await sw.fetch(`${ORIGIN}/pwa-apps/${appId}/`, { mode: 'navigate' })).toBe(true);
    expect(sw.lastResponse).toBe(network);
  });

  it.each([
    ['an error response', response({ ok: false })],
    ['a redirected response', response({ redirected: true })],
    ['an opaque response', response({ type: 'opaque' })],
  ])('passes through but does not store %s', async (_label, networkResponse) => {
    const sw = loadServiceWorker(appId, source, [], networkResponse);
    expect(await sw.fetch(`${ORIGIN}/pwa-apps/${appId}/`, { mode: 'navigate' })).toBe(true);
    expect(await sw.fetch(`${ORIGIN}/pwa-apps/assets/main-AbC123.js`)).toBe(true);
    expect(sw.cachedUrls()).toEqual([]);
  });

  it("deletes only its own older shell caches on activation", async () => {
    const others = ['other-app-shell-1.0.0', `${appId}-models-v1`, `${appId}x-shell-0.0.1`];
    const sw = loadServiceWorker(appId, source, [`${appId}-shell-0.0.0-old`, ...others]);
    await sw.fetch(`${ORIGIN}/pwa-apps/${appId}/`, { mode: 'navigate' }); // creates the current shell cache
    const current = [...sw.stores.keys()].find((name) => !name.endsWith('-old') && !others.includes(name));

    await sw.activate();

    expect([...sw.stores.keys()].sort()).toEqual([current, ...others].sort());
  });
});
