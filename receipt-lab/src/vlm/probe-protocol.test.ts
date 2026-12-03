import { describe, expect, it } from 'vitest';
import { isVlmProbeRequest, isVlmWorkerResponse, type VlmProbeResult } from './probe-protocol.ts';

const probeResult = (): VlmProbeResult => ({
  timings: {
    imageDecodeMs: 1,
    preprocessMs: 1,
    visionReadMs: 1,
    visionCreateMs: 1,
    visionRunMs: 1,
    embedReadMs: 1,
    embedCreateMs: 1,
    encoderReadMs: 1,
    encoderCreateMs: 1,
    encoderRunMs: 1,
    decoderReadMs: 1,
    decoderCreateMs: 1,
    generateMs: 1,
    totalMs: 13,
  },
  wasmMemoryBytesByStage: { 'vision.create': 100, 'vision.run': 200, generate: 200 },
  peakWasmMemoryBytes: 200,
  tokens: [0, 100, 2],
  stoppedBy: 'eos',
  imageSize: { width: 40, height: 90 },
});

describe('isVlmProbeRequest', () => {
  it('accepts a Blob with a token limit 1–1023', () => {
    const image = new Blob([new Uint8Array([1])]);
    expect(isVlmProbeRequest({ type: 'vlm-probe', image, maxTokens: 64 })).toBe(true);
    for (const maxTokens of [0, 1024, 2.5, '64']) expect(isVlmProbeRequest({ type: 'vlm-probe', image, maxTokens })).toBe(false);
    expect(isVlmProbeRequest({ type: 'vlm-probe', image: new ArrayBuffer(1), maxTokens: 64 })).toBe(false);
    expect(isVlmProbeRequest({ type: 'recognize', image, maxTokens: 64 })).toBe(false);
  });
});

describe('isVlmWorkerResponse', () => {
  it('accepts well-formed messages', () => {
    expect(isVlmWorkerResponse({ type: 'progress', stage: 'generate', fraction: 0.5 })).toBe(true);
    expect(isVlmWorkerResponse({ type: 'result', result: probeResult() })).toBe(true);
    expect(isVlmWorkerResponse({ type: 'error', name: 'Error', message: 'x' })).toBe(true);
  });

  it('rejects unknown stages, bad fractions and other types', () => {
    expect(isVlmWorkerResponse({ type: 'progress', stage: 'detect', fraction: 0.5 })).toBe(false);
    expect(isVlmWorkerResponse({ type: 'progress', stage: 'vision', fraction: 1.5 })).toBe(false);
    expect(isVlmWorkerResponse({ type: 'other' })).toBe(false);
    expect(isVlmWorkerResponse(null)).toBe(false);
    expect(isVlmWorkerResponse({ type: 'error', name: 'Error', message: 'x'.repeat(2001) })).toBe(false);
  });

  it('rejects malformed results', () => {
    const bad: ((r: VlmProbeResult) => unknown)[] = [
      (r) => ({ ...r, timings: { ...r.timings, totalMs: -1 } }),
      (r) => ({ ...r, timings: { ...r.timings, extraMs: 1 } }),
      (r) => ({ ...r, wasmMemoryBytesByStage: { 'vision.load': 1 } }),
      (r) => ({ ...r, wasmMemoryBytesByStage: { generate: Number.NaN } }),
      (r) => ({ ...r, peakWasmMemoryBytes: null }),
      (r) => ({ ...r, tokens: [0, 51_289] }),
      (r) => ({ ...r, tokens: [0.5] }),
      (r) => ({ ...r, stoppedBy: 'other' }),
      (r) => ({ ...r, imageSize: { width: 0, height: 1 } }),
    ];
    for (const change of bad) expect(isVlmWorkerResponse({ type: 'result', result: change(probeResult()) })).toBe(false);
  });
});
