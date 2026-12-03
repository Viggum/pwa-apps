import { defineConfig, type Plugin } from 'vitest/config';

/**
 * One HTML entry per page. The portal is the root index.html (served at /pwa-apps/);
 * every app lives in its own directory. Adding an app: see README.
 */
const pages = {
  portal: 'index.html',
  'receipt-calculator': 'receipt-calculator/index.html',
  'receipt-lab': 'receipt-lab/index.html',
  counter: 'counter/index.html',
};

/**
 * The dev server injects CSS as inline <style> elements, which the strict CSP
 * in each page blocks. Relax style-src for the dev server only; production
 * builds keep the CSP exactly as written in the HTML.
 */
function allowInlineStylesInDev(): Plugin {
  return {
    name: 'allow-inline-styles-in-dev',
    apply: 'serve',
    transformIndexHtml: (html) => html.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'"),
  };
}

export default defineConfig({
  // Resolve the root from the working directory. Otherwise, on Windows, the root and
  // module paths can differ in drive-letter case (C: vs c:), which loads Vitest twice.
  root: '.',
  base: '/pwa-apps/',
  plugins: [allowInlineStylesInDev()],
  build: {
    rolldownOptions: { input: pages },
  },
  test: {
    include: ['**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', 'testdata/**'],
  },
});
