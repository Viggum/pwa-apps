/**
 * Model files of the V7 memory probe (M3, decision 0010): Florence-2-base-ft, int8 ONNX
 * export of onnx-community (MIT), pinned to a revision and checked with SHA-256 (TS-01).
 * Downloaded straight from Hugging Face into this app's own cache; the same files and
 * checksums are in tools/models/manifest.ts for the computer (a test keeps them in step).
 */
import type { ModelSet } from '../models/model-store.ts';

export const VLM_REVISION = 'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f';
const BASE = `https://huggingface.co/onnx-community/Florence-2-base-ft/resolve/${VLM_REVISION}/onnx/`;

export type VlmRole = 'vision' | 'embed' | 'encoder' | 'decoder';

export const VLM_MODEL_SET: ModelSet = {
  cachePrefix: 'receipt-lab-vlm-',
  cacheName: 'receipt-lab-vlm-florence2-base-int8@e88a44e',
  files: [
    {
      role: 'vision',
      name: 'vision_encoder_int8.onnx',
      url: `${BASE}vision_encoder_int8.onnx`,
      bytes: 93_746_478,
      sha256: 'd7876c1ab0f7ec11998942ca189e99a775c5a4a912b813c7745d0f6fa9343487',
    },
    {
      role: 'embed',
      name: 'embed_tokens_int8.onnx',
      url: `${BASE}embed_tokens_int8.onnx`,
      bytes: 39_390_433,
      sha256: '6b2258db1c8ee9b160576ccde3cd3814d83a2edaed0dd1c6ca9ff3c38fa62214',
    },
    {
      role: 'encoder',
      name: 'encoder_model_int8.onnx',
      url: `${BASE}encoder_model_int8.onnx`,
      bytes: 43_651_493,
      sha256: 'f4ad7a68f1fb875d3bcf735ea14a7021b7ba7e83baf7cf10289881b4ed6d9b85',
    },
    {
      role: 'decoder',
      name: 'decoder_model_merged_int8.onnx',
      url: `${BASE}decoder_model_merged_int8.onnx`,
      bytes: 98_177_697,
      sha256: 'f22f52f980c33df0efa15932c2f3db6d9d3595ce6387eca938b8cfe23dc4c641',
    },
  ],
};
