// Service worker of the "receipt-lab" app. Scope: this directory only (PR-03).
//
// Caches only this app's page and the build's hashed JS/CSS (allowlist). Never
// caches images, PDFs, blob: URLs or other user files (TS-03).
// Release a new version of this app only: bump VERSION (see README).
'use strict';

const APP_ID = 'receipt-lab';
const VERSION = '0.1.0';

const SHELL_PREFIX = `${APP_ID}-shell-`;
const SHELL_CACHE = `${SHELL_PREFIX}${VERSION}`;
const SCOPE_PATH = new URL(self.registration.scope).pathname; // e.g. /pwa-apps/receipt-lab/
const ASSETS_PATH = new URL('../assets/', self.registration.scope).pathname; // e.g. /pwa-apps/assets/
const CACHEABLE_ASSET = /\.(?:js|css)$/;

function isCacheable(request, url) {
  if (request.method !== 'GET' || url.origin !== self.location.origin) return false;
  if (request.mode === 'navigate') {
    return url.pathname === SCOPE_PATH || url.pathname === `${SCOPE_PATH}index.html`;
  }
  return url.pathname.startsWith(ASSETS_PATH) && CACHEABLE_ASSET.test(url.pathname);
}

function isStorable(response) {
  return response.ok && response.type === 'basic' && !response.redirected;
}

// Page: network first, so a new deployment is picked up whenever online.
async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (isStorable(response)) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw error;
  }
}

// Hashed build files never change, so the cached copy is always valid.
async function cacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isStorable(response)) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (!isCacheable(event.request, url)) return; // browser default, nothing stored
  event.respondWith(event.request.mode === 'navigate' ? networkFirst(event.request) : cacheFirst(event.request));
});

// Delete only this app's older shell caches; other apps' caches and this
// app's other caches (e.g. models) are never touched (PR-04).
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE)
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

// A new version waits until the user chooses to take it into use.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'GET_VERSION') {
    event.source?.postMessage({ type: 'VERSION', appId: APP_ID, version: VERSION });
  }
});
