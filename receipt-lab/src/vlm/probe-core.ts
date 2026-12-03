/**
 * V7 memory probe (decision 0010): runs Florence-2-base-ft (int8 ONNX, task `<OCR>`) once
 * on one image and measures the time and WebAssembly memory of every stage. A memory
 * and speed test only; its text is not parsed into a receipt.
 *
 * Environment independent like M1: the onnxruntime-web module and a model reader are
 * passed in (worker: the app's model cache, Node CLI: models/). WebAssembly, one thread.
 *
 * Memory order: one large session at a time. vision (create → run → release), then the
 * small token embedding model (kept, every decoder step needs it), encoder (create → run
 * → release), decoder (create → generate → release). The model bytes are read just
 * before their session is created and not referenced afterwards; ORT copies them into
 * its WebAssembly heap and frees the copy once the session exists.
 *
 * Model inputs and outputs (from the ONNX files): vision `pixel_values` → `image_features`
 * [1, 577, 768]; embed `input_ids` → `inputs_embeds`; encoder `attention_mask`,
 * `inputs_embeds` → `last_hidden_state`; merged decoder `encoder_attention_mask`,
 * `encoder_hidden_states`, `inputs_embeds`, `past_key_values.{i}.{decoder,encoder}.{key,value}`,
 * `use_cache_branch` → `logits`, `present.{i}.…`.
 */
import type * as Ort from 'onnxruntime-web';
import { resizeArea, resizeBilinear, type RasterImage } from '../../../shared/receipt-core/preprocess/image.ts';
import type { VlmRole } from './manifest.ts';

type OrtModule = typeof Ort;

/**
 * Image input per the model's preprocessor_config.json (CLIPImageProcessor): resized to
 * exactly 768 × 768 (no aspect ratio kept, no centre crop), scaled by 1/255, normalised
 * with the ImageNet mean and std, channels first. The processor resizes with PIL bicubic;
 * here a downscale is area-averaged (resizeArea, like PIL's antialiased downscale keeps
 * thin strokes) and an upscale bilinear, a small deviation that is fine for this test.
 */
export const IMAGE_SIZE = 768;
export const IMAGE_MEAN = [0.485, 0.456, 0.406] as const;
export const IMAGE_STD = [0.229, 0.224, 0.225] as const;
/** image_seq_length of the processor: tokens from the vision encoder. */
export const IMAGE_TOKENS = 577;

/** From the model's config.json (text_config) and generation_config.json. */
export const HIDDEN_SIZE = 768;
export const DECODER_LAYERS = 6;
export const ATTENTION_HEADS = 12;
export const HEAD_SIZE = HIDDEN_SIZE / ATTENTION_HEADS;
export const VOCAB_SIZE = 51_289;
export const BOS_TOKEN_ID = 0;
export const EOS_TOKEN_ID = 2;
export const DECODER_START_TOKEN_ID = 2;
/** no_repeat_ngram_size of generation_config.json (applied as in transformers). */
export const NO_REPEAT_NGRAM_SIZE = 3;
/** Decoder positions (max_position_embeddings 1024) less the start token. */
export const MAX_TOKENS_LIMIT = 1023;
export const DEFAULT_MAX_TOKENS = 64;

/**
 * Token ids of the `<OCR>` task. Florence-2's processor (processing_florence2.py,
 * task_prompts_without_inputs) turns `<OCR>` into "What is the text in the image?", which
 * the RoBERTa byte-level BPE tokenizer (tokenizer.json of the same revision) encodes as
 * `<s>` What Ġis Ġthe Ġtext Ġin Ġthe Ġimage ? `</s>`. Checked by the CLI
 * (tools/bench/vlm-probe-cli.ts) with its tokenizer on every run.
 */
export const OCR_PROMPT_IDS: readonly number[] = [0, 2264, 16, 5, 2788, 11, 5, 2274, 116, 2];

export type VlmStage = 'decode' | 'preprocess' | 'vision' | 'encoder' | 'decoder' | 'generate';
export const VLM_STAGES: readonly VlmStage[] = ['decode', 'preprocess', 'vision', 'encoder', 'decoder', 'generate'];

/** Times of the model stages (ms). Read = model bytes from storage incl. the SHA-256 check. */
export interface VlmModelTimings {
  visionReadMs: number;
  visionCreateMs: number;
  visionRunMs: number;
  embedReadMs: number;
  embedCreateMs: number;
  encoderReadMs: number;
  encoderCreateMs: number;
  encoderRunMs: number;
  decoderReadMs: number;
  decoderCreateMs: number;
  generateMs: number;
}

export type StopReason = 'eos' | 'max-tokens';

export interface VlmModelResult {
  timings: VlmModelTimings;
  /** WebAssembly memory after each step (bytes); a step is missing when the memory is not visible. */
  wasmMemoryBytesByStage: Record<string, number>;
  /** Generated ids after the decoder start token: forced `<s>`, the text, `</s>` when reached. */
  tokens: number[];
  stoppedBy: StopReason;
}

export interface SessionMemoryOptions {
  cpuArena: boolean;
  memoryPattern: boolean;
}

export const DEFAULT_SESSION_MEMORY: SessionMemoryOptions = { cpuArena: true, memoryPattern: true };

export interface VlmModelOptions {
  maxTokens?: number;
  signal?: AbortSignal;
  onProgress?: (stage: VlmStage, fraction: number) => void;
  /** Size reader of watchWasmMemory, installed before the first session. */
  wasmMemoryBytes?: () => number | null;
  now?: () => number;
  session?: SessionMemoryOptions;
}

/** Throws a RangeError unless 1 ≤ maxTokens ≤ MAX_TOKENS_LIMIT (integer). */
export function checkMaxTokens(maxTokens: number): number {
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MAX_TOKENS_LIMIT) {
    throw new RangeError(`maxTokens must be an integer 1–${MAX_TOKENS_LIMIT}.`);
  }
  return maxTokens;
}

/** The model's pixel_values [1, 3, 768, 768] (float32, channels first) from an RGBA image. */
export function pixelValues(image: RasterImage): Float32Array {
  const size = IMAGE_SIZE;
  const resized =
    image.width === size && image.height === size
      ? image
      : image.width >= size && image.height >= size
        ? resizeArea(image, size, size)
        : resizeBilinear(image, size, size);
  const plane = size * size;
  const out = new Float32Array(3 * plane);
  const src = resized.data;
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) out[c * plane + i] = (src[i * 4 + c]! / 255 - IMAGE_MEAN[c]!) / IMAGE_STD[c]!;
  }
  return out;
}

/**
 * Tokens that would repeat an n-gram already in `sequence` (transformers'
 * NoRepeatNGramLogitsProcessor; `sequence` includes the decoder start token).
 */
export function bannedNextTokens(sequence: readonly number[], n: number): Set<number> {
  const banned = new Set<number>();
  if (n < 1 || sequence.length + 1 < n) return banned;
  const prefixStart = sequence.length - (n - 1);
  for (let i = 0; i + n <= sequence.length; i++) {
    let match = true;
    for (let k = 0; k < n - 1; k++) {
      if (sequence[i + k] !== sequence[prefixStart + k]) {
        match = false;
        break;
      }
    }
    if (match) banned.add(sequence[i + n - 1]!);
  }
  return banned;
}

/** Index of the largest logit outside `banned` (lowest index on ties); EOS when all are banned. */
export function argmax(logits: ArrayLike<number>, banned: ReadonlySet<number> = new Set()): number {
  let best = -1;
  let bestValue = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    const v = logits[i]!;
    if (v > bestValue && !banned.has(i)) {
      best = i;
      bestValue = v;
    }
  }
  return best === -1 ? EOS_TOKEN_ID : best;
}

export interface GenerateOptions {
  maxTokens: number;
  noRepeatNgram: number;
  signal?: AbortSignal;
  onToken?: (count: number) => void;
}

/**
 * Greedy decoding (the published config uses 3 beams; greedy keeps one decoder state,
 * which is what a phone can afford). `step(token)` runs the decoder on the previous token
 * and returns the next-token logits. The first generated token is forced to `<s>` (the
 * config's forced_bos_token_id); generation stops at `</s>` or after maxTokens tokens.
 */
export async function greedyGenerate(
  step: (token: number) => Promise<ArrayLike<number>>,
  options: GenerateOptions,
): Promise<{ tokens: number[]; stoppedBy: StopReason }> {
  const sequence = [DECODER_START_TOKEN_ID];
  const tokens: number[] = [];
  while (tokens.length < options.maxTokens) {
    options.signal?.throwIfAborted();
    const logits = await step(sequence[sequence.length - 1]!);
    const next = tokens.length === 0 ? BOS_TOKEN_ID : argmax(logits, bannedNextTokens(sequence, options.noRepeatNgram));
    tokens.push(next);
    sequence.push(next);
    options.onToken?.(tokens.length);
    if (next === EOS_TOKEN_ID) return { tokens, stoppedBy: 'eos' };
  }
  return { tokens, stoppedBy: 'max-tokens' };
}

/** Float32 output `name` checked against the expected dims (-1 = any). */
function floatOutput(results: Ort.InferenceSession.ReturnType, name: string, dims: readonly number[]): Ort.Tensor {
  const t = results[name];
  if (t === undefined || t.type !== 'float32') throw new Error(`Model output ${name} is missing or not float32.`);
  if (t.dims.length !== dims.length || dims.some((d, i) => d !== -1 && t.dims[i] !== d)) {
    throw new Error(`Model output ${name} has dims [${t.dims.join(', ')}], expected [${dims.join(', ')}].`);
  }
  return t;
}

const disposeAll = (results: Ort.InferenceSession.ReturnType, keep: ReadonlySet<Ort.Tensor> = new Set()): void => {
  for (const t of Object.values(results)) if (!keep.has(t)) t.dispose();
};

/** Runs the four models on `pixels` (pixelValues of the image) and generates the `<OCR>` tokens. */
export async function runVlmModels(
  ort: OrtModule,
  pixels: Float32Array,
  readModel: (role: VlmRole) => Promise<Uint8Array>,
  options: VlmModelOptions = {},
): Promise<VlmModelResult> {
  const { signal, onProgress, wasmMemoryBytes, now = () => performance.now() } = options;
  const maxTokens = checkMaxTokens(options.maxTokens ?? DEFAULT_MAX_TOKENS);
  if (pixels.length !== 3 * IMAGE_SIZE * IMAGE_SIZE) throw new RangeError('pixels must be 3 × 768 × 768 values.');
  const memory = options.session ?? DEFAULT_SESSION_MEMORY;
  const sessionOptions: Ort.InferenceSession.SessionOptions = {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    enableCpuMemArena: memory.cpuArena,
    enableMemPattern: memory.memoryPattern,
    logSeverityLevel: 3,
  };
  const timings: VlmModelTimings = {
    visionReadMs: 0,
    visionCreateMs: 0,
    visionRunMs: 0,
    embedReadMs: 0,
    embedCreateMs: 0,
    encoderReadMs: 0,
    encoderCreateMs: 0,
    encoderRunMs: 0,
    decoderReadMs: 0,
    decoderCreateMs: 0,
    generateMs: 0,
  };
  const wasmMemoryBytesByStage: Record<string, number> = {};
  const noteMemory = (stage: string): void => {
    const bytes = wasmMemoryBytes?.() ?? null;
    if (bytes !== null) wasmMemoryBytesByStage[stage] = bytes;
  };
  const timed = async <T>(key: keyof VlmModelTimings, work: () => Promise<T>): Promise<T> => {
    const start = now();
    try {
      return await work();
    } finally {
      timings[key] = now() - start;
    }
  };

  async function open(role: VlmRole): Promise<Ort.InferenceSession> {
    signal?.throwIfAborted();
    const readKey = `${role}ReadMs` as const;
    const createKey = `${role}CreateMs` as const;
    const session = await timed(createKey, async () => {
      // The bytes live only inside this callback, so they can be collected once ORT has copied them.
      const bytes = await timed(readKey, () => readModel(role));
      signal?.throwIfAborted();
      return ort.InferenceSession.create(bytes, sessionOptions);
    });
    timings[createKey] -= timings[readKey];
    noteMemory(`${role}.create`);
    return session;
  }

  async function embedTokens(embed: Ort.InferenceSession, ids: readonly number[]): Promise<Float32Array> {
    const input = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
    const results = await embed.run({ input_ids: input });
    input.dispose();
    const out = floatOutput(results, 'inputs_embeds', [1, ids.length, HIDDEN_SIZE]);
    const data = out.data as Float32Array;
    disposeAll(results);
    return data;
  }

  // Vision encoder.
  onProgress?.('vision', 0);
  let imageFeatures: Float32Array;
  {
    const vision = await open('vision');
    try {
      onProgress?.('vision', 0.5);
      signal?.throwIfAborted();
      const input = new ort.Tensor('float32', pixels, [1, 3, IMAGE_SIZE, IMAGE_SIZE]);
      const results = await timed('visionRunMs', () => vision.run({ pixel_values: input }));
      input.dispose();
      imageFeatures = floatOutput(results, 'image_features', [1, IMAGE_TOKENS, HIDDEN_SIZE]).data as Float32Array;
      disposeAll(results);
    } finally {
      await vision.release();
    }
    noteMemory('vision.run');
    onProgress?.('vision', 1);
  }

  const embed = await open('embed');
  try {
    // Encoder: image features followed by the prompt embeddings (Florence-2's
    // _merge_input_ids_with_image_features), all positions attended.
    onProgress?.('encoder', 0);
    const encoderLength = IMAGE_TOKENS + OCR_PROMPT_IDS.length;
    const encoderInput = new Float32Array(encoderLength * HIDDEN_SIZE);
    encoderInput.set(imageFeatures);
    encoderInput.set(await embedTokens(embed, OCR_PROMPT_IDS), imageFeatures.length);
    const attentionMask = new ort.Tensor('int64', new BigInt64Array(encoderLength).fill(1n), [1, encoderLength]);
    let encoderStates: Float32Array;
    {
      const encoder = await open('encoder');
      try {
        onProgress?.('encoder', 0.5);
        signal?.throwIfAborted();
        const input = new ort.Tensor('float32', encoderInput, [1, encoderLength, HIDDEN_SIZE]);
        const results = await timed('encoderRunMs', () => encoder.run({ attention_mask: attentionMask, inputs_embeds: input }));
        input.dispose();
        encoderStates = floatOutput(results, 'last_hidden_state', [1, encoderLength, HIDDEN_SIZE]).data as Float32Array;
        disposeAll(results);
      } finally {
        await encoder.release();
      }
      noteMemory('encoder.run');
      onProgress?.('encoder', 1);
    }

    // Decoder with its key/value cache. The first step (use_cache_branch false, empty
    // past) also returns the encoder keys/values, which are fed back unchanged afterwards.
    onProgress?.('decoder', 0);
    const decoder = await open('decoder');
    onProgress?.('decoder', 1);
    try {
      const hiddenStates = new ort.Tensor('float32', encoderStates, [1, encoderLength, HIDDEN_SIZE]);
      const empty = (): Ort.Tensor => new ort.Tensor('float32', new Float32Array(0), [1, ATTENTION_HEADS, 0, HEAD_SIZE]);
      const past = new Map<string, Ort.Tensor>();
      for (let layer = 0; layer < DECODER_LAYERS; layer++) {
        for (const part of ['decoder', 'encoder'] as const) {
          for (const kind of ['key', 'value'] as const) past.set(`${layer}.${part}.${kind}`, empty());
        }
      }
      let firstStep = true;
      const step = async (token: number): Promise<Float32Array> => {
        const embeds = new ort.Tensor('float32', await embedTokens(embed, [token]), [1, 1, HIDDEN_SIZE]);
        const useCache = new ort.Tensor('bool', new Uint8Array([firstStep ? 0 : 1]), [1]);
        const feeds: Record<string, Ort.Tensor> = {
          encoder_attention_mask: attentionMask,
          encoder_hidden_states: hiddenStates,
          inputs_embeds: embeds,
          use_cache_branch: useCache,
        };
        for (const [name, tensor] of past) feeds[`past_key_values.${name}`] = tensor;
        const results = await decoder.run(feeds);
        embeds.dispose();
        useCache.dispose();
        const logits = floatOutput(results, 'logits', [1, 1, VOCAB_SIZE]).data as Float32Array;
        const keep = new Set<Ort.Tensor>();
        for (const name of past.keys()) {
          if (!firstStep && name.includes('.encoder.')) continue;
          const present = floatOutput(results, `present.${name}`, [1, ATTENTION_HEADS, -1, HEAD_SIZE]);
          past.get(name)?.dispose();
          past.set(name, present);
          keep.add(present);
        }
        disposeAll(results, keep);
        firstStep = false;
        return logits;
      };
      const generated = await timed('generateMs', () =>
        greedyGenerate(step, {
          maxTokens,
          noRepeatNgram: NO_REPEAT_NGRAM_SIZE,
          signal,
          onToken: (count) => onProgress?.('generate', count / maxTokens),
        }),
      );
      for (const t of past.values()) t.dispose();
      noteMemory('generate');
      return { timings, wasmMemoryBytesByStage, tokens: generated.tokens, stoppedBy: generated.stoppedBy };
    } finally {
      await decoder.release();
    }
  } finally {
    await embed.release();
  }
}
