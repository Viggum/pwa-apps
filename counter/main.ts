import './counter.css';
import { setupServiceWorker } from '../shared/pwa/service-worker-client.ts';
import { renderStorageDiagnostics } from '../shared/pwa/storage-diagnostics.ts';

/** Prefix for every cache name and storage key of this app (TS-04). Must match sw.js. */
const APP_ID = 'counter';
const COUNT_KEY = `${APP_ID}:count`;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const output = byId<HTMLOutputElement>('count');
const storageList = byId<HTMLUListElement>('storage');

function readCount(): number {
  const value = Number.parseInt(localStorage.getItem(COUNT_KEY) ?? '0', 10);
  return Number.isSafeInteger(value) ? value : 0;
}

function writeCount(value: number): void {
  localStorage.setItem(COUNT_KEY, String(value));
  output.textContent = String(value);
  void renderStorageDiagnostics(APP_ID, storageList);
}

byId('increment').addEventListener('click', () => writeCount(readCount() + 1));
byId('decrement').addEventListener('click', () => writeCount(readCount() - 1));
byId('reset').addEventListener('click', () => writeCount(0));

output.textContent = String(readCount());
void renderStorageDiagnostics(APP_ID, storageList);
setupServiceWorker({
  appDir: `${APP_ID}/`,
  status: byId('sw-status'),
  updateButton: byId<HTMLButtonElement>('update'),
});
