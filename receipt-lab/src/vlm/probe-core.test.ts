import { describe, expect, it, vi } from 'vitest';
import type * as Ort from 'onnxruntime-web';
import { createRaster } from '../../../shared/receipt-core/preprocess/image.ts';
import type { VlmRole } from './manifest.ts';
import {
  argmax,
  bannedNextTokens,
  BOS_TOKEN_ID,
  checkMaxTokens,
  DECODER_LAYERS,
  EOS_TOKEN_ID,
  greedyGenerate,
  HIDDEN_SIZE,
  IMAGE_MEAN,
  IMAGE_SIZE,
  IMAGE_STD,
  IMAGE_TOKENS,
  OCR_PROMPT_IDS,
  pixelValues,
  runVlmModels,
  VOCAB_SIZE,
} from './probe-core.ts';

describe('pixelValues', () => {
  it('normalises channels first with the processor mean and std', () => {
    const image = createRaster(IMAGE_SIZE, IMAGE_SIZE);
    image.data.set([255, 0, 51, 255]); // first pixel
    const out = pixelValues(image);
    const plane = IMAGE_SIZE * IMAGE_SIZE;
    expect(out.length).toBe(3 * plane);
    expect(out[0]).toBeCloseTo((1 - IMAGE_MEAN[0]) / IMAGE_STD[0], 5);
    expect(out[plane]).toBeCloseTo((0 - IMAGE_MEAN[1]) / IMAGE_STD[1], 5);
    expect(out[2 * plane]).toBeCloseTo((0.2 - IMAGE_MEAN[2]) / IMAGE_STD[2], 5);
    expect(out[1]).toBeCloseTo(-IMAGE_MEAN[0] / IMAGE_STD[0], 5);
  });

  it('stretches any size to 768 × 768 (down- and upscaling)', () => {
    for (const [w, h] of [
      [2000, 900],
      [100, 3000],
      [50, 40],
    ] as const) {
      const image = createRaster(w, h);
      image.data.fill(255);
      const out = pixelValues(image);
      expect(out.length).toBe(3 * IMAGE_SIZE * IMAGE_SIZE);
      expect(out[out.length - 1]).toBeCloseTo((1 - IMAGE_MEAN[2]) / IMAGE_STD[2], 4);
    }
  });
});

describe('bannedNextTokens', () => {
  it('bans the token that would repeat a trigram', () => {
    expect([...bannedNextTokens([2, 7, 8, 9, 7, 8], 3)]).toEqual([9]);
    expect([...bannedNextTokens([2, 7, 8, 9], 3)]).toEqual([]);
  });

  it('needs at least n - 1 tokens and bans nothing when n < 1', () => {
    expect(bannedNextTokens([2], 3).size).toBe(0);
    expect(bannedNextTokens([2, 2, 2], 0).size).toBe(0);
    expect([...bannedNextTokens([4, 5, 4], 1)].sort()).toEqual([4, 5]);
  });
});

describe('argmax', () => {
  it('takes the largest allowed value, the lowest index on ties', () => {
    expect(argmax([0.1, 0.9, 0.9, 0.2])).toBe(1);
    expect(argmax([0.1, 0.9, 0.5], new Set([1]))).toBe(2);
    expect(argmax([0.1, 0.9], new Set([0, 1]))).toBe(EOS_TOKEN_ID);
  });
});

describe('checkMaxTokens', () => {
  it('accepts 1–1023 integers only', () => {
    expect(checkMaxTokens(1)).toBe(1);
    expect(checkMaxTokens(1023)).toBe(1023);
    for (const bad of [0, 1024, 1.5, Number.NaN]) expect(() => checkMaxTokens(bad)).toThrow(RangeError);
  });
});

/** Logits that pick `token`. */
const pick = (token: number, size = 8): Float32Array => {
  const logits = new Float32Array(size);
  logits[token] = 1;
  return logits;
};

describe('greedyGenerate', () => {
  it('forces <s> first, feeds back each token and stops at </s>', async () => {
    const fed: number[] = [];
    const script = [5, 6, 7, EOS_TOKEN_ID];
    let n = 0;
    const result = await greedyGenerate(
      async (token) => {
        fed.push(token);
        return n++ === 0 ? pick(4) : pick(script[n - 2]!);
      },
      { maxTokens: 10, noRepeatNgram: 3 },
    );
    expect(result).toEqual({ tokens: [BOS_TOKEN_ID, 5, 6, 7, EOS_TOKEN_ID], stoppedBy: 'eos' });
    expect(fed).toEqual([2, BOS_TOKEN_ID, 5, 6, 7]);
  });

  it('stops after maxTokens and reports progress per token', async () => {
    const onToken = vi.fn();
    const result = await greedyGenerate(async () => pick(5), { maxTokens: 3, noRepeatNgram: 0, onToken });
    expect(result).toEqual({ tokens: [BOS_TOKEN_ID, 5, 5], stoppedBy: 'max-tokens' });
    expect(onToken.mock.calls.map((c) => c[0])).toEqual([1, 2, 3]);
  });

  it('avoids a repeated trigram', async () => {
    // Prefers 5 and 6 in turn; after "5 6 5 6" another 5 would repeat "5 6 5", so 7 is taken.
    let n = 0;
    const result = await greedyGenerate(
      async () => {
        n++;
        const logits = new Float32Array(8);
        logits[n % 2 === 0 ? 5 : 6] = 3;
        logits[7] = 1;
        return logits;
      },
      { maxTokens: 6, noRepeatNgram: 3 },
    );
    expect(result.tokens).toEqual([BOS_TOKEN_ID, 5, 6, 5, 6, 7]);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    const run = greedyGenerate(
      async () => {
        controller.abort(new Error('stop'));
        return pick(5);
      },
      { maxTokens: 5, noRepeatNgram: 3, signal: controller.signal },
    );
    await expect(run).rejects.toThrow('stop');
  });
});

/**
 * Fake onnxruntime-web: each "model" is recognised from its one-byte file, returns
 * outputs of the real shapes, and the decoder spells `script` then </s>. Only the members
 * used by the probe are implemented.
 */
function fakeOrt(script: readonly number[]) {
  const roles: VlmRole[] = ['vision', 'embed', 'encoder', 'decoder'];
  const events: string[] = [];
  const decoderFeeds: Record<string, Tensor>[] = [];
  let live = 0;
  let maxLive = 0;
  class Tensor {
    readonly type: string;
    readonly data: Float32Array | BigInt64Array | Uint8Array;
    readonly dims: readonly number[];
    constructor(type: string, data: Float32Array | BigInt64Array | Uint8Array, dims: readonly number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
    dispose(): void {}
  }
  const float = (dims: number[], fill = 0): Tensor => new Tensor('float32', new Float32Array(dims.reduce((a, b) => a * b, 1)).fill(fill), dims);
  let step = 0;
  const run = (role: VlmRole, feeds: Record<string, Tensor>): Record<string, Tensor> => {
    if (role === 'vision') return { image_features: float([1, IMAGE_TOKENS, HIDDEN_SIZE], 1) };
    if (role === 'embed') return { inputs_embeds: float([1, feeds.input_ids!.dims[1]!, HIDDEN_SIZE], 2) };
    if (role === 'encoder') {
      events.push(`encoder input ${feeds.inputs_embeds!.dims.join('x')}, mask ${feeds.attention_mask!.dims.join('x')}`);
      return { last_hidden_state: float(feeds.inputs_embeds!.dims.slice()) };
    }
    decoderFeeds.push(feeds);
    const past = feeds['past_key_values.0.decoder.key']!.dims[2]!;
    const encoderLength = feeds.encoder_hidden_states!.dims[1]!;
    const out: Record<string, Tensor> = {};
    const logits = new Float32Array(VOCAB_SIZE);
    logits[step === 0 ? 9 : (script[step - 1] ?? EOS_TOKEN_ID)] = 1;
    step++;
    out.logits = new Tensor('float32', logits, [1, 1, VOCAB_SIZE]);
    for (let i = 0; i < DECODER_LAYERS; i++) {
      for (const kind of ['key', 'value']) {
        out[`present.${i}.decoder.${kind}`] = new Tensor('float32', new Float32Array(0), [1, 12, past + 1, 64]);
        out[`present.${i}.encoder.${kind}`] = new Tensor('float32', new Float32Array(0), [1, 12, encoderLength, 64]);
      }
    }
    return out;
  };
  const ort = {
    Tensor,
    InferenceSession: {
      create: vi.fn(async (bytes: Uint8Array) => {
        const role = roles[bytes[0]!]!;
        events.push(`create ${role}`);
        maxLive = Math.max(maxLive, ++live);
        return {
          run: async (feeds: Record<string, Tensor>) => run(role, feeds),
          release: async () => {
            events.push(`release ${role}`);
            live--;
          },
        };
      }),
    },
  };
  const readModel = async (role: VlmRole): Promise<Uint8Array> => {
    events.push(`read ${role}`);
    return new Uint8Array([roles.indexOf(role)]);
  };
  // The fake implements only what the probe uses; the cast is limited to this test.
  return { ort: ort as unknown as typeof Ort, readModel, events, decoderFeeds, maxLive: () => maxLive };
}

const pixels = (): Float32Array => new Float32Array(3 * IMAGE_SIZE * IMAGE_SIZE);

describe('runVlmModels', () => {
  it('opens one large model at a time and releases every session', async () => {
    const f = fakeOrt([30, 31]);
    const result = await runVlmModels(f.ort, pixels(), f.readModel);
    expect(result.tokens).toEqual([BOS_TOKEN_ID, 30, 31, EOS_TOKEN_ID]);
    expect(result.stoppedBy).toBe('eos');
    const encoderLength = IMAGE_TOKENS + OCR_PROMPT_IDS.length;
    expect(f.events).toEqual([
      'read vision',
      'create vision',
      'release vision',
      'read embed',
      'create embed',
      'read encoder',
      'create encoder',
      `encoder input 1x${encoderLength}x${HIDDEN_SIZE}, mask 1x${encoderLength}`,
      'release encoder',
      'read decoder',
      'create decoder',
      'release decoder',
      'release embed',
    ]);
    expect(f.maxLive()).toBe(2);
  });

  it('starts without a cache, then feeds back the decoder cache and the first encoder keys', async () => {
    const f = fakeOrt([30, 31]);
    await runVlmModels(f.ort, pixels(), f.readModel);
    const [first, second, third] = f.decoderFeeds;
    expect([...(first!.use_cache_branch!.data as Uint8Array)]).toEqual([0]);
    expect(first!['past_key_values.5.decoder.value']!.dims).toEqual([1, 12, 0, 64]);
    expect(first!['past_key_values.0.encoder.key']!.dims).toEqual([1, 12, 0, 64]);
    expect([...(second!.use_cache_branch!.data as Uint8Array)]).toEqual([1]);
    expect(second!['past_key_values.5.decoder.value']!.dims).toEqual([1, 12, 1, 64]);
    expect(third!['past_key_values.5.decoder.value']!.dims).toEqual([1, 12, 2, 64]);
    expect(second!['past_key_values.0.encoder.key']!.dims[2]).toBe(IMAGE_TOKENS + OCR_PROMPT_IDS.length);
    expect(third!['past_key_values.0.encoder.key']).toBe(second!['past_key_values.0.encoder.key']);
    expect(Object.keys(first!).length).toBe(4 + DECODER_LAYERS * 4);
  });

  it('records timings, memory after each step and progress', async () => {
    const f = fakeOrt([30]);
    let clock = 0;
    const stages = new Set<string>();
    const result = await runVlmModels(f.ort, pixels(), f.readModel, {
      maxTokens: 8,
      now: () => (clock += 10),
      wasmMemoryBytes: () => 1000,
      onProgress: (stage) => stages.add(stage),
    });
    expect(Object.keys(result.wasmMemoryBytesByStage)).toEqual([
      'vision.create',
      'vision.run',
      'embed.create',
      'encoder.create',
      'encoder.run',
      'decoder.create',
      'generate',
    ]);
    expect(Object.values(result.timings).every((t) => t >= 0)).toBe(true);
    expect(result.timings.visionRunMs).toBeGreaterThan(0);
    expect([...stages]).toEqual(['vision', 'encoder', 'decoder', 'generate']);
  });

  it('leaves memory out when it is not visible and releases sessions on abort', async () => {
    const f = fakeOrt([30, 31, 32]);
    const controller = new AbortController();
    const run = runVlmModels(f.ort, pixels(), f.readModel, {
      signal: controller.signal,
      wasmMemoryBytes: () => null,
      onProgress: (stage) => {
        if (stage === 'generate') controller.abort(new Error('cancelled'));
      },
    });
    await expect(run).rejects.toThrow('cancelled');
    expect(f.events.filter((e) => e.startsWith('release'))).toEqual(['release vision', 'release encoder', 'release decoder', 'release embed']);
  });

  it('rejects wrong pixel counts and token limits', async () => {
    const f = fakeOrt([]);
    await expect(runVlmModels(f.ort, new Float32Array(10), f.readModel)).rejects.toThrow(RangeError);
    await expect(runVlmModels(f.ort, pixels(), f.readModel, { maxTokens: 0 })).rejects.toThrow(RangeError);
  });
});
