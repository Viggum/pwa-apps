/**
 * V7 memory probe on the computer (decision 0010): runs the same core as the receipt-lab
 * worker (receipt-lab/src/vlm/probe-core.ts) in Node on one development-set receipt and
 * prints the stage times and the WebAssembly memory. Models from models/florence2-base-ft
 * (npm run models), checked against the manifest's size and SHA-256 on every run.
 *
 * Only development-set receipts are accepted (decision 0004: the answer file must say
 * "set": "dev"). The recognised text is printed only with --show-text, for checking by
 * eye locally; it is never written anywhere.
 *
 * Usage: npm run vlm-probe -- --receipt <id> [--max-tokens <n>] [--cpu-arena on|off] [--mem-pattern on|off] [--show-text]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { decode as decodeJpeg } from 'jpeg-js';
import { verifiedModel } from '../../shared/receipt-core/engines/model-integrity.ts';
import { watchWasmMemory } from '../../shared/receipt-core/engines/wasm-memory.ts';
import { readJpegOrientation } from '../../shared/receipt-core/preprocess/exif.ts';
import { applyOrientation, MAX_IMAGE_PIXELS, type RasterImage } from '../../shared/receipt-core/preprocess/image.ts';
import { decodePng, isPng } from '../../shared/receipt-core/preprocess/png.ts';
import { VLM_MODEL_SET, type VlmRole } from '../../receipt-lab/src/vlm/manifest.ts';
import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_SESSION_MEMORY,
  MAX_TOKENS_LIMIT,
  OCR_PROMPT_IDS,
  pixelValues,
  runVlmModels,
  type SessionMemoryOptions,
} from '../../receipt-lab/src/vlm/probe-core.ts';
import { expectedFile, florence2File } from '../models/manifest.ts';
import { BenchError } from './validate.ts';
import { parseTokenizerJson } from './vlm-tokenizer.ts';

const USAGE = `Käyttö: npm run vlm-probe -- --receipt <kehitysjoukon tunniste> [--max-tokens <1–${MAX_TOKENS_LIMIT}>] [--cpu-arena on|off] [--mem-pattern on|off] [--show-text]`;

interface Options {
  receipt: string;
  maxTokens: number;
  session: SessionMemoryOptions;
  showText: boolean;
}

function parseOptions(argv: readonly string[]): Options {
  let receipt: string | null = null;
  let maxTokens = DEFAULT_MAX_TOKENS;
  const session = { ...DEFAULT_SESSION_MEMORY };
  let showText = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new BenchError(`Valitsimelta ${a} puuttuu arvo.\n${USAGE}`);
      return v;
    };
    const onOff = (): boolean => {
      const v = value();
      if (v !== 'on' && v !== 'off') throw new BenchError(`Virheellinen ${a} "${v}" (on tai off).`);
      return v === 'on';
    };
    if (a === '--receipt') {
      receipt = value();
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(receipt)) throw new BenchError(`Virheellinen tunniste "${receipt}".`);
    } else if (a === '--max-tokens') {
      const v = value();
      if (!/^\d{1,4}$/.test(v) || Number(v) < 1 || Number(v) > MAX_TOKENS_LIMIT) throw new BenchError(`Virheellinen --max-tokens "${v}".`);
      maxTokens = Number(v);
    } else if (a === '--cpu-arena') session.cpuArena = onOff();
    else if (a === '--mem-pattern') session.memoryPattern = onOff();
    else if (a === '--show-text') showText = true;
    else throw new BenchError(`Tuntematon valitsin ${a}.\n${USAGE}`);
  }
  if (receipt === null) throw new BenchError(`Valitsin --receipt puuttuu.\n${USAGE}`);
  return { receipt, maxTokens, session, showText };
}

const DATA_DIR = fileURLToPath(new URL('../../testdata', import.meta.url));
const MODELS_DIR = fileURLToPath(new URL('../../models', import.meta.url));

/** Image path of a development-set receipt; anything else is refused (decision 0004). */
function devImagePath(id: string): string {
  const answerFile = join(DATA_DIR, 'answers', `${id}.json`);
  if (!existsSync(answerFile)) throw new BenchError(`Vastaustiedostoa ${id} ei ole.`);
  const answer: unknown = JSON.parse(readFileSync(answerFile, 'utf8'));
  const record = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};
  if (record.set !== 'dev') throw new BenchError(`${id} ei ole kehitysjoukossa; vain kehitysjoukko on sallittu.`);
  const file = record.file;
  if (typeof file !== 'string' || !/^receipts\/[^\\]+\.(?:png|jpe?g)$/i.test(file) || file.split('/').includes('..')) {
    throw new BenchError(`${id}: kuvatiedosto puuttuu tai ei ole JPEG/PNG.`);
  }
  return join(DATA_DIR, file);
}

/** JPEG (jpeg-js) or PNG (zlib) as in recognize-cli.ts, EXIF orientation applied. */
function readImage(file: string): RasterImage {
  const bytes = new Uint8Array(readFileSync(file));
  if (isPng(bytes)) return decodePng(bytes, (d, max) => new Uint8Array(inflateSync(d, { maxOutputLength: max })));
  const decoded = decodeJpeg(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: MAX_IMAGE_PIXELS / 1e6, maxMemoryUsageInMB: 512 });
  const raster: RasterImage = {
    width: decoded.width,
    height: decoded.height,
    data: new Uint8ClampedArray(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength),
  };
  return applyOrientation(raster, readJpegOrientation(bytes));
}

async function readModelFile(name: string): Promise<Uint8Array> {
  const path = florence2File(name);
  const file = join(MODELS_DIR, path);
  if (!existsSync(file)) throw new BenchError(`Mallitiedosto puuttuu: ${file}. Aja ensin: npm run models`);
  return verifiedModel(new Uint8Array(readFileSync(file)), expectedFile(path));
}

const ROLE_FILES = new Map(VLM_MODEL_SET.files.map((f) => [f.role, f.name]));

function preparePixels(file: string, now: () => number) {
  const t0 = now();
  const image = readImage(file);
  const t1 = now();
  const pixels = pixelValues(image);
  return { pixels, imageSize: { width: image.width, height: image.height }, imageDecodeMs: t1 - t0, preprocessMs: now() - t1 };
}

const mb = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(0)} Mt`;
const ms = (value: number): string => `${Math.round(value)} ms`;

async function main(opts: Options): Promise<void> {
  const tokenizer = parseTokenizerJson(JSON.parse(new TextDecoder().decode(await readModelFile('tokenizer.json'))));
  const promptIds = tokenizer.encode('What is the text in the image?');
  if (promptIds.join() !== OCR_PROMPT_IDS.join()) throw new BenchError(`OCR_PROMPT_IDS ei vastaa tokenisoijaa (${promptIds.join(', ')}).`);
  process.stdout.write('Kehote: OCR_PROMPT_IDS vastaa tokenisoijaa.\n');

  const wasmMemoryBytes = watchWasmMemory();
  const ort = await import('onnxruntime-web');
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';

  const now = (): number => performance.now();
  const start = now();
  const prepared = preparePixels(devImagePath(opts.receipt), now);
  let peakRss = process.memoryUsage().rss;
  const result = await runVlmModels(
    ort,
    prepared.pixels,
    (role: VlmRole) => readModelFile(ROLE_FILES.get(role)!),
    {
      maxTokens: opts.maxTokens,
      wasmMemoryBytes,
      now,
      session: opts.session,
      onProgress: () => {
        peakRss = Math.max(peakRss, process.memoryUsage().rss);
      },
    },
  );
  const totalMs = now() - start;
  peakRss = Math.max(peakRss, process.memoryUsage().rss);

  const t = result.timings;
  const lines = [
    `Kuva ${prepared.imageSize.width} × ${prepared.imageSize.height}, istuntoasetukset arena ${opts.session.cpuArena ? 'on' : 'off'}, mem-pattern ${opts.session.memoryPattern ? 'on' : 'off'}`,
    `Ajat: kuva ${ms(prepared.imageDecodeMs)}, esikäsittely ${ms(prepared.preprocessMs)}`,
    `  vision: luku ${ms(t.visionReadMs)}, luonti ${ms(t.visionCreateMs)}, ajo ${ms(t.visionRunMs)}`,
    `  embed: luku ${ms(t.embedReadMs)}, luonti ${ms(t.embedCreateMs)}`,
    `  encoder: luku ${ms(t.encoderReadMs)}, luonti ${ms(t.encoderCreateMs)}, ajo ${ms(t.encoderRunMs)}`,
    `  decoder: luku ${ms(t.decoderReadMs)}, luonti ${ms(t.decoderCreateMs)}, generointi ${ms(t.generateMs)}` +
      ` (${result.tokens.length} merkkiä, ${ms(t.generateMs / Math.max(1, result.tokens.length))}/merkki, lopetus ${result.stoppedBy})`,
    `  yhteensä ${ms(totalMs)}`,
    `WebAssembly-muisti: ${Object.entries(result.wasmMemoryBytesByStage).map(([k, v]) => `${k} ${mb(v)}`).join(', ')}`,
    `Huippu: WebAssembly ${mb(Math.max(0, ...Object.values(result.wasmMemoryBytesByStage)))}, prosessin RSS ${mb(peakRss)} (vaiheiden välissä)`,
  ];
  if (opts.showText) lines.push('Teksti (vain paikallisesti):', tokenizer.decode(result.tokens));
  process.stdout.write(`${lines.join('\n')}\n`);
}

try {
  await main(parseOptions(process.argv.slice(2)));
} catch (err) {
  process.stderr.write(`Virhe: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
