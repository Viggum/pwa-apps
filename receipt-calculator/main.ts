import './receipt-calculator.css';
import { setupServiceWorker } from '../shared/pwa/service-worker-client.ts';
import { renderStorageDiagnostics } from '../shared/pwa/storage-diagnostics.ts';

/** Prefix for every cache name and storage key of this app (TS-04). Must match sw.js. */
const APP_ID = 'receipt-calculator';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

void renderStorageDiagnostics(APP_ID, byId('storage'));
setupServiceWorker({
  appDir: `${APP_ID}/`,
  status: byId('sw-status'),
  updateButton: byId<HTMLButtonElement>('update'),
});
