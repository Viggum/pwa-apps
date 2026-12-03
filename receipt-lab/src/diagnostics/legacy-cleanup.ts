/**
 * Removes what the V7 memory test page (decision 0010, removed in V8) left on the
 * device: its model cache (about 275 MB) and its run list and run marker. Only names
 * with this app's prefixes are touched (TS-04); other caches are never deleted.
 */

export const LEGACY_CACHE_PREFIXES: readonly string[] = ['receipt-lab-vlm-'];
export const LEGACY_STORAGE_KEYS: readonly string[] = ['receipt-lab:vlm-runs', 'receipt-lab:vlm-active-run'];

export interface LegacyCleanupEnv {
  store: Pick<Storage, 'removeItem'>;
  /** Undefined where Cache Storage is unavailable. */
  caches?: Pick<CacheStorage, 'keys' | 'delete'>;
}

/** Returns the names of the deleted caches. */
export async function removeLegacyData(env: LegacyCleanupEnv): Promise<string[]> {
  // The large model cache first, so a storage error cannot leave it behind.
  const deleted: string[] = [];
  if (env.caches) {
    for (const name of await env.caches.keys()) {
      if (LEGACY_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix)) && (await env.caches.delete(name))) deleted.push(name);
    }
  }
  for (const key of LEGACY_STORAGE_KEYS) {
    try {
      env.store.removeItem(key);
    } catch {
      // Nothing more to do; the keys hold no receipt content.
    }
  }
  return deleted;
}
