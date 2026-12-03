import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { APP_VERSION } from './app-version.ts';

it('keeps the app version in step with the service worker', () => {
  const swSource = readFileSync(new URL('../../public/receipt-calculator/sw.js', import.meta.url), 'utf8');
  expect(swSource).toContain(`const VERSION = '${APP_VERSION}';`);
});
