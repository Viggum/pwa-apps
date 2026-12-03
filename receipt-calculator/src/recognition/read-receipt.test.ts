import { describe, expect, it, vi } from 'vitest';
import { RecognitionError } from '../../../shared/receipt-browser/recognition/client.ts';
import { draft, draftRow } from '../state/test-helpers.ts';
import { canRetry, classifyReadError, failureText, progressView, type ReadFailure } from './read-messages.ts';
import { ModelDownloadError, ModelsUnavailableError, readReceipt, type ReadDeps, type ReadPhase } from './read-receipt.ts';

const IMAGE = new File([new Uint8Array([1, 2, 3])], 'kuitti.jpg', { type: 'image/jpeg' });
const PDF = new File([new Uint8Array([4])], 'kuitti.pdf', { type: 'application/pdf' });
const MODELS = { det: new ArrayBuffer(1), rec: new ArrayBuffer(1), dict: 'a' };
const DRAFT = draft([draftRow({ name: 'KEKSI', totalCents: 199 })]);

/** Fake browser services; `complete` tells whether the models are already stored. */
function fakes(complete: boolean, overrides: Partial<ReadDeps> = {}) {
  const calls: string[] = [];
  const deps: ReadDeps = {
    isPdf: (file) => file.name.endsWith('.pdf'),
    recognizePdf: async (_file, { onProgress }) => {
      calls.push('pdf');
      onProgress?.(1);
      return { draft: DRAFT, pageCount: 1, timings: { libraryLoadMs: 1, readMs: 1, textMs: 1, parseMs: 1, totalMs: 4 } };
    },
    modelStatus: async () => ({ storedFiles: complete ? 3 : 0, storedBytes: complete ? 100 : 0, complete }),
    downloadModels: async ({ onProgress }) => {
      calls.push('download');
      onProgress?.({ loadedBytes: 50, totalBytes: 100 });
      complete = true;
    },
    loadModels: async () => {
      calls.push('load-models');
      return complete ? { ...MODELS } : null;
    },
    recognizeReceipt: async (_file, _models, { onProgress }) => {
      calls.push('recognize');
      onProgress?.('detect', 0.5);
      return { draft: DRAFT, timings: { totalMs: 10 } } as never;
    },
    ...overrides,
  };
  return { deps, calls };
}

describe('readReceipt (VR-01, VR-02, VR-19)', () => {
  it('reads a PDF from its text layer, without models', async () => {
    const { deps, calls } = fakes(false);
    const phases: ReadPhase[] = [];
    const result = await readReceipt(PDF, deps, { onProgress: (p) => phases.push(p) });
    expect(calls).toEqual(['pdf']);
    expect(result).toMatchObject({ source: 'pdf', modelsDownloaded: false, draft: DRAFT });
    expect(new Set(phases)).toEqual(new Set(['pdf']));
  });

  it('reads an image with the stored models', async () => {
    const { deps, calls } = fakes(true);
    const result = await readReceipt(IMAGE, deps);
    expect(calls).toEqual(['load-models', 'recognize']);
    expect(result).toMatchObject({ source: 'image', modelsDownloaded: false });
    expect(result.timings).toHaveProperty('modelReadMs');
    expect(result.timings).toHaveProperty('totalMs', 10);
  });

  it('downloads missing models first and reports it (EV-06)', async () => {
    const { deps, calls } = fakes(false);
    const progress: [ReadPhase, number][] = [];
    const result = await readReceipt(IMAGE, deps, { onProgress: (p, f) => progress.push([p, f]) });
    expect(calls).toEqual(['download', 'load-models', 'recognize']);
    expect(result.modelsDownloaded).toBe(true);
    expect(result.timings).toHaveProperty('modelDownloadMs');
    expect(progress).toEqual([['download', 0], ['download', 0.5], ['models', 0], ['detect', 0.5]]);
  });

  it('turns a failed download into ModelDownloadError, keeping the cause', async () => {
    const cause = new TypeError('Failed to fetch');
    const { deps } = fakes(false, { downloadModels: async () => { throw cause; } });
    const error = await readReceipt(IMAGE, deps).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelDownloadError);
    expect((error as Error).cause).toBe(cause);
  });

  it('reports missing or broken stored models so that a retry downloads them again', async () => {
    const missing = fakes(false, { downloadModels: async () => undefined });
    await expect(readReceipt(IMAGE, missing.deps)).rejects.toBeInstanceOf(ModelsUnavailableError);
    const broken = fakes(true, { loadModels: async () => { throw new Error('vioittunut'); } });
    await expect(readReceipt(IMAGE, broken.deps)).rejects.toBeInstanceOf(ModelsUnavailableError);
  });

  it('stops at once when cancelled, before and during the run (VR-04)', async () => {
    const before = new AbortController();
    before.abort();
    const { deps, calls } = fakes(true);
    await expect(readReceipt(IMAGE, deps, { signal: before.signal })).rejects.toThrow();
    expect(calls).toEqual([]);

    const during = new AbortController();
    const download = fakes(false, {
      downloadModels: async ({ signal }) => {
        during.abort();
        signal?.throwIfAborted();
      },
    });
    const error = await readReceipt(IMAGE, download.deps, { signal: during.signal }).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ModelDownloadError); // a cancel is not a download failure
    expect(during.signal.aborted).toBe(true);
  });

  it('passes the signal to the recognition so it can end the worker', async () => {
    const recognizeReceipt = vi.fn(async () => ({ draft: DRAFT, timings: {} }) as never);
    const { deps } = fakes(true, { recognizeReceipt });
    const controller = new AbortController();
    await readReceipt(IMAGE, deps, { signal: controller.signal });
    expect(recognizeReceipt).toHaveBeenCalledWith(IMAGE, expect.anything(), expect.objectContaining({ signal: controller.signal }));
  });
});

describe('progress texts', () => {
  it('shows the image stages on one bar that only moves forward', () => {
    const values = (['decode', 'prepare', 'load', 'detect', 'recognize', 'parse'] as const).flatMap((s) => [0, 0.5, 1].map((f) => progressView(s, f, 0).value));
    expect(values[0]).toBe(0);
    expect(values.at(-1)).toBe(1);
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!);
  });

  it('shows the model download with its size and that it happens once', () => {
    const view = progressView('download', 0.5, 2 * 1024 * 1024);
    expect(view.value).toBe(0.5);
    expect(view.note).toContain('1,0 Mt / 2,0 Mt');
    expect(view.note).toContain('ensimmäisellä kerralla');
  });

  it('keeps the bar between 0 and 1 for odd input', () => {
    expect(progressView('pdf', 2, 0).value).toBe(1);
    expect(progressView('pdf', Number.NaN, 0).value).toBe(0);
  });
});

describe('error texts (VR-05)', () => {
  const named = (name: string, message = 'x') => Object.assign(new Error(message), { name });
  it.each<[string, unknown, { aborted: boolean; pdf: boolean }, ReadFailure]>([
    ['a cancel', new DOMException('aborted', 'AbortError'), { aborted: true, pdf: false }, 'cancelled'],
    ['a failed download', new ModelDownloadError('x', { cause: new TypeError('Failed to fetch') }), { aborted: false, pdf: false }, 'model-download'],
    ['a full storage', new ModelDownloadError('x', { cause: named('QuotaExceededError') }), { aborted: false, pdf: false }, 'storage-full'],
    ['a stalled worker', new RecognitionError('Recognition stalled: no progress from the worker in 120 s.'), { aborted: false, pdf: false }, 'stalled'],
    ['missing stored models', new ModelsUnavailableError('x'), { aborted: false, pdf: false }, 'models-unavailable'],
    ['running out of memory', named('RangeError', 'Array buffer allocation failed'), { aborted: false, pdf: false }, 'memory'],
    ['an Emscripten OOM abort', new RecognitionError('Aborted(OOM)'), { aborted: false, pdf: false }, 'memory'],
    ['an image that cannot be decoded', named('InvalidStateError', 'The source image could not be decoded.'), { aborted: false, pdf: false }, 'image'],
    ['a broken PDF', named('InvalidPDFException', 'Invalid PDF structure.'), { aborted: false, pdf: true }, 'pdf'],
    ['a PDF over the size limit', named('RangeError', 'PDF is larger than 10485760 bytes.'), { aborted: false, pdf: true }, 'pdf'],
    ['pdf.js failing to load (no network after an update)', new TypeError('Importing a module script failed.'), { aborted: false, pdf: true }, 'other'],
    ['a password-protected PDF', named('PasswordException', 'No password given'), { aborted: false, pdf: true }, 'pdf-password'],
    ['anything else', new Error('?'), { aborted: false, pdf: false }, 'other'],
  ])('recognises %s', (_label, error, options, expected) => {
    expect(classifyReadError(error, options)).toBe(expected);
  });

  it('has a Finnish text for every failure and offers retry only when it can help', () => {
    const all: ReadFailure[] = ['cancelled', 'model-download', 'storage-full', 'models-unavailable', 'stalled', 'memory', 'image', 'pdf', 'pdf-password', 'no-rows', 'other'];
    for (const failure of all) expect(failureText(failure)).toMatch(/\.$/);
    expect(all.filter(canRetry)).toEqual(['cancelled', 'model-download', 'storage-full', 'models-unavailable', 'stalled', 'memory', 'other']);
  });
});
