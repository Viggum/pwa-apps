import { describe, expect, it } from 'vitest';
import { LEGACY_STORAGE_KEYS, removeLegacyData } from './legacy-cleanup.ts';

function fakeCaches(names: string[]) {
  const live = new Set(names);
  return {
    live,
    caches: {
      keys: async () => [...live],
      delete: async (name: string) => live.delete(name),
    },
  };
}

describe('removeLegacyData', () => {
  it('deletes the V7 model cache and keys, and nothing else', async () => {
    const { live, caches } = fakeCaches([
      'receipt-lab-vlm-florence2-base-int8@e88a44e',
      'receipt-lab-models-pp-ocrv5-mobile',
      'receipt-lab-shell-0.5.0',
      'counter-shell-0.1.0',
    ]);
    const removed: string[] = [];
    const deleted = await removeLegacyData({ store: { removeItem: (key) => removed.push(key) }, caches });
    expect(deleted).toEqual(['receipt-lab-vlm-florence2-base-int8@e88a44e']);
    expect([...live].sort()).toEqual(['counter-shell-0.1.0', 'receipt-lab-models-pp-ocrv5-mobile', 'receipt-lab-shell-0.5.0']);
    expect(removed).toEqual([...LEGACY_STORAGE_KEYS]);
  });

  it('works without Cache Storage and when there is nothing to remove', async () => {
    expect(await removeLegacyData({ store: { removeItem: () => undefined } })).toEqual([]);
    const { caches } = fakeCaches(['receipt-lab-models-pp-ocrv5-mobile']);
    expect(await removeLegacyData({ store: { removeItem: () => undefined }, caches })).toEqual([]);
  });
});
