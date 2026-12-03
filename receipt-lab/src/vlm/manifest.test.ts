import { describe, expect, it } from 'vitest';
import { FLORENCE2_REVISION, florence2File, MODEL_FILES } from '../../../tools/models/manifest.ts';
import { VLM_MODEL_SET, VLM_REVISION } from './manifest.ts';

describe('VLM_MODEL_SET', () => {
  it('has the same revision, files, sizes and checksums as the computer manifest', () => {
    expect(VLM_REVISION).toBe(FLORENCE2_REVISION);
    for (const file of VLM_MODEL_SET.files) {
      const twin = MODEL_FILES.find((f) => f.path === florence2File(file.name));
      expect(twin, file.name).toBeDefined();
      expect({ url: file.url, bytes: file.bytes, sha256: file.sha256 }).toEqual({ url: twin!.url, bytes: twin!.bytes, sha256: twin!.sha256 });
    }
  });

  it('has one file per role, pinned to the revision, in its own cache', () => {
    expect(VLM_MODEL_SET.files.map((f) => f.role)).toEqual(['vision', 'embed', 'encoder', 'decoder']);
    for (const file of VLM_MODEL_SET.files) {
      expect(file.url).toBe(`https://huggingface.co/onnx-community/Florence-2-base-ft/resolve/${VLM_REVISION}/onnx/${file.name}`);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(VLM_MODEL_SET.cacheName.startsWith(VLM_MODEL_SET.cachePrefix)).toBe(true);
    expect(VLM_MODEL_SET.cachePrefix.startsWith('receipt-lab-vlm-')).toBe(true);
  });
});
