import { describe, expect, it } from 'vitest';

/**
 * Static checks of every page and app (PWA/iOS checklist in the plan's
 * appendix): own manifest with scope = app directory, own icons, a CSP on
 * every page, no inline scripts and no third-party scripts.
 */
const pages = import.meta.glob<string>(['/index.html', '/*/*.html', '!/dist/**', '!/node_modules/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const manifests = import.meta.glob<string>('/public/*/manifest.webmanifest', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const icons = import.meta.glob('/public/*/icons/*.png');
const mainSources = import.meta.glob<string>('/*/main.ts', { query: '?raw', import: 'default', eager: true });

const appIds = Object.keys(manifests).map((path) => path.split('/')[2]!);

function cspOf(html: string): string {
  const match = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
  if (!match?.[1]) throw new Error('No CSP meta tag');
  return match[1];
}

describe.each(Object.entries(pages))('page %s', (_path, html) => {
  it('has a strict CSP', () => {
    const csp = cspOf(html);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it('has no inline or external scripts', () => {
    for (const [tag] of html.matchAll(/<script\b[^>]*>/g)) {
      expect(tag).toMatch(/\bsrc="\.\//);
    }
  });
});

it('allows WebAssembly compilation only in receipt-lab', () => {
  for (const [path, html] of Object.entries(pages)) {
    const allowed = path.startsWith('/receipt-lab/');
    expect(cspOf(html).includes("'wasm-unsafe-eval'"), path).toBe(allowed);
  }
});

it('connects to another origin only from the V7 experiment page, and only to Hugging Face (decision 0010)', () => {
  expect(Object.keys(pages)).toContain('/receipt-lab/vlm.html');
  for (const [path, html] of Object.entries(pages)) {
    const connect = /connect-src ([^;]+)/.exec(cspOf(html))?.[1]?.trim();
    const expected =
      path === '/receipt-lab/vlm.html'
        ? "'self' https://huggingface.co/onnx-community/Florence-2-base-ft/resolve/e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f/ https://*.hf.co"
        : "'self'";
    expect(connect, path).toBe(expected);
  }
});

// Workers get no CSP from the page (decision 0008), so the V7 worker must not touch the network:
// it only reads the model the page downloaded and checked (decision 0010).
const vlmSources = import.meta.glob<string>(['/receipt-lab/src/vlm/*.ts', '!/receipt-lab/src/vlm/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

it('the V7 worker code never downloads anything', () => {
  expect(Object.keys(vlmSources).length).toBeGreaterThan(0);
  for (const [path, source] of Object.entries(vlmSources)) {
    expect(/\bfetch\s*\(|downloadSet|XMLHttpRequest|importScripts/.test(source), path).toBe(false);
  }
});

it('portal is not installable', () => {
  const portal = pages['/index.html'];
  expect(portal).toBeDefined();
  expect(portal).not.toContain('rel="manifest"');
  expect(portal).not.toContain('serviceWorker');
});

it('every app directory has a manifest', () => {
  expect(appIds.sort()).toEqual(['counter', 'receipt-lab']);
});

it('no app id is another app id plus "-" (cache-name prefixes must not overlap, TS-04)', () => {
  for (const a of appIds) {
    for (const b of appIds) expect(a !== b && b.startsWith(`${a}-`)).toBe(false);
  }
});

describe.each(appIds)('app %s', (appId) => {
  const manifest = JSON.parse(manifests[`/public/${appId}/manifest.webmanifest`]!) as Record<string, unknown>;
  const html = pages[`/${appId}/index.html`];

  it('manifest is scoped to the app directory and has a unique id', () => {
    // Resolution per the Web App Manifest spec: start_url and scope against the
    // manifest URL, id against the ORIGIN of start_url (so "./" would be "/").
    const manifestUrl = new URL(`https://example.github.io/pwa-apps/${appId}/manifest.webmanifest`);
    const appUrl = `https://example.github.io/pwa-apps/${appId}/`;
    const startUrl = new URL(String(manifest.start_url), manifestUrl);
    expect(startUrl.href).toBe(appUrl);
    expect(new URL(String(manifest.scope), manifestUrl).href).toBe(appUrl);
    expect(new URL(String(manifest.id), startUrl.origin).href).toBe(appUrl);
    expect(manifest.display).toBe('standalone');
    expect(manifest.name).toEqual(expect.any(String));
    expect(manifest.short_name).toEqual(expect.any(String));
  });

  it('main.ts uses the directory name as its app id', () => {
    expect(mainSources[`/${appId}/main.ts`]).toContain(`const APP_ID = '${appId}';`);
  });

  it('manifest icons exist', () => {
    const entries = manifest.icons as { src: string; sizes: string }[];
    expect(entries.map((icon) => icon.sizes).sort()).toEqual(['192x192', '512x512']);
    for (const icon of entries) expect(icons).toHaveProperty(`/public/${appId}/${icon.src}`);
    expect(icons).toHaveProperty(`/public/${appId}/icons/icon-180.png`);
  });

  it('page links its own manifest and apple-touch-icon', () => {
    expect(html).toBeDefined();
    expect(html).toContain(`<link rel="manifest" href="/${appId}/manifest.webmanifest" />`);
    expect(html).toContain(`<link rel="apple-touch-icon" href="/${appId}/icons/icon-180.png" />`);
  });
});
