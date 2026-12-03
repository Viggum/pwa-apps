import { describe, expect, it } from 'vitest';
import { isRecognitionSettings, isRecognizeRequest, isWorkerResponse, type RecognitionResult } from './protocol.ts';

const models = () => ({ det: new ArrayBuffer(4), rec: new ArrayBuffer(4), dict: 'character_dict:\n- a\n' });

const result = (): RecognitionResult => ({
  draft: { chain: null, rows: [], groupDiscounts: [], purchaseDiscountCents: 0, printedTotalCents: null, warnings: [] },
  boxes: [],
  timings: { decodeMs: 1, prepareMs: 2, loadMs: 3, detectMs: 4, recognizeMs: 5, parseMs: 6, totalMs: 21 },
  imageSize: { width: 10, height: 20 },
  wasmMemoryBytes: null,
  warnings: [],
});

describe('isRecognitionSettings', () => {
  it('accepts empty settings and known overrides of the right type', () => {
    expect(isRecognitionSettings({})).toBe(true);
    expect(isRecognitionSettings({ prepare: { maxSide: 2000, stretchContrast: false, resample: 'bilinear' } })).toBe(true);
    expect(isRecognitionSettings({ paddle: { detMaxWidth: 640, boxConfidence: 'mean', db: { thresh: 0.25 } } })).toBe(true);
  });

  it('rejects unknown keys, wrong types and non-finite numbers', () => {
    expect(isRecognitionSettings(null)).toBe(false);
    expect(isRecognitionSettings({ other: {} })).toBe(false);
    expect(isRecognitionSettings({ prepare: { unknownOption: 1 } })).toBe(false);
    expect(isRecognitionSettings({ prepare: { maxSide: '2400' } })).toBe(false);
    expect(isRecognitionSettings({ prepare: { maxSide: Number.NaN } })).toBe(false);
    expect(isRecognitionSettings({ paddle: { db: { thresh: Infinity } } })).toBe(false);
    expect(isRecognitionSettings({ paddle: { db: 1 } })).toBe(false);
    expect(isRecognitionSettings({ paddle: [] })).toBe(false);
  });

  it('accepts only the known values of text options', () => {
    expect(isRecognitionSettings({ paddle: { charset: 'receipt' } })).toBe(true);
    expect(isRecognitionSettings({ paddle: { charset: 'all' } })).toBe(true);
    expect(isRecognitionSettings({ paddle: { charset: 'latin' } })).toBe(false);
    expect(isRecognitionSettings({ paddle: { charset: '' } })).toBe(false);
    expect(isRecognitionSettings({ paddle: { deskew: 'image' } })).toBe(true);
    expect(isRecognitionSettings({ paddle: { deskew: 'sideways' } })).toBe(false);
    expect(isRecognitionSettings({ paddle: { boxConfidence: 'max' } })).toBe(false);
    expect(isRecognitionSettings({ prepare: { resample: 'nearest' } })).toBe(false);
  });
});

describe('isRecognizeRequest', () => {
  it('accepts a Blob or bytes with models and settings', () => {
    expect(isRecognizeRequest({ type: 'recognize', image: new Blob([new Uint8Array(3)]), models: models(), settings: {} })).toBe(true);
    expect(isRecognizeRequest({ type: 'recognize', image: new ArrayBuffer(3), models: models(), settings: {} })).toBe(true);
  });

  it('rejects missing or malformed parts', () => {
    expect(isRecognizeRequest({ type: 'other', image: new ArrayBuffer(3), models: models(), settings: {} })).toBe(false);
    expect(isRecognizeRequest({ type: 'recognize', image: 'file.jpg', models: models(), settings: {} })).toBe(false);
    expect(isRecognizeRequest({ type: 'recognize', image: new ArrayBuffer(3), models: { ...models(), det: new Uint8Array(4) }, settings: {} })).toBe(false);
    expect(isRecognizeRequest({ type: 'recognize', image: new ArrayBuffer(3), models: { ...models(), dict: 1 }, settings: {} })).toBe(false);
    expect(isRecognizeRequest({ type: 'recognize', image: new ArrayBuffer(3), models: models() })).toBe(false);
  });
});

describe('isWorkerResponse', () => {
  it('accepts progress within 0–1 for a known stage', () => {
    expect(isWorkerResponse({ type: 'progress', stage: 'detect', fraction: 0.5 })).toBe(true);
    expect(isWorkerResponse({ type: 'progress', stage: 'detect', fraction: 1.5 })).toBe(false);
    expect(isWorkerResponse({ type: 'progress', stage: 'upload', fraction: 0 })).toBe(false);
  });

  it('accepts errors with a name and a message', () => {
    expect(isWorkerResponse({ type: 'error', name: 'RangeError', message: 'Too large.' })).toBe(true);
    expect(isWorkerResponse({ type: 'error', message: 'Too large.' })).toBe(false);
  });

  it('checks the outer shape of a result', () => {
    expect(isWorkerResponse({ type: 'result', result: result() })).toBe(true);
    expect(isWorkerResponse({ type: 'result', result: { ...result(), wasmMemoryBytes: 1024 } })).toBe(true);
    expect(isWorkerResponse({ type: 'result', result: { ...result(), timings: { ...result().timings, totalMs: 'slow' } } })).toBe(false);
    expect(isWorkerResponse({ type: 'result', result: { ...result(), warnings: [1] } })).toBe(false);
    expect(isWorkerResponse({ type: 'result', result: { ...result(), boxes: null } })).toBe(false);
    expect(isWorkerResponse({ type: 'result' })).toBe(false);
    expect(isWorkerResponse('result')).toBe(false);
  });
});
