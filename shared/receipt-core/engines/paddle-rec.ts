/**
 * M1 text recognition, pre- and post-processing for latin_PP-OCRv5_mobile_rec: a
 * detected box is cut out of the image as an upright 48 px high strip (PaddleOCR
 * get_rotate_crop_image + RecResizeImg), and the model output is decoded with CTC
 * using the model's character list. Pure functions.
 */
import type { Point, Quad } from '../types.ts';
import type { RasterImage } from '../preprocess/image.ts';

/** Model input height (inference.yml RecResizeImg image_shape). */
export const REC_HEIGHT = 48;
/** Upper limit of the strip width (inference.yml dynamic shape maximum). */
export const REC_MAX_WIDTH = 3200;

/**
 * Reads the CTC character list from the model's inference.yml (PostProcess.character_dict,
 * one YAML list item per character, plain or single-quoted). Throws when it is missing.
 */
export function parseCharacterDict(yaml: string): string[] {
  const lines = yaml.split(/\r?\n/u);
  const start = lines.findIndex((l) => /^\s*character_dict:\s*$/u.test(l));
  if (start < 0) throw new Error('character_dict not found in inference.yml');
  const out: string[] = [];
  let indent: string | null = null;
  for (const line of lines.slice(start + 1)) {
    const m = /^(\s*)- (.*)$/u.exec(line);
    if (!m || (indent !== null && m[1] !== indent)) break;
    indent = m[1]!;
    let value = m[2]!;
    if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1).replaceAll("''", "'");
    else if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = JSON.parse(value) as string;
    out.push(value);
  }
  if (out.length === 0) throw new Error('character_dict is empty');
  return out;
}

/** CTC classes of the model: blank, the dictionary, then a space (PaddleOCR use_space_char). */
export function ctcClasses(dictionary: readonly string[]): string[] {
  return ['', ...dictionary, ' '];
}

/**
 * Characters of Finnish, Swedish and English receipts. The latin model knows over 800
 * characters, and a worn or crumpled print is easily read as a foreign look-alike
 * (ä as ã). Kept:
 * - digits and the English alphabet;
 * - å ä ö (Finnish, Swedish), š ž (Finnish loanword letters), é è ü (product names:
 *   café, crème, müsli), and à (quantity lines "2 KPL à 1,04");
 * - the printable ASCII punctuation, € − × ° % (currency, minus sign, the multiplication
 *   sign of quantity lines, degrees), apostrophes and quotes (’ ‘ ´ “ ” „ « »),
 *   ® ™ © ½ and the ellipsis, which appear in product names.
 * Left out on purpose, since the model's version could break an amount or a quantity
 * line: other dashes (— ‒ ― ‐ ‑; a minus sign must stay one of - − – for the parser),
 * the middle dot, low comma and primes (decimal separators), superscript digits, µ and
 * the other accented letters (look-alikes of the letters above). They are read as the
 * most probable allowed character instead (see classFilter).
 */
export const RECEIPT_CHARSET =
  '0123456789' +
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz' +
  'ÅÄÖåäöŠšŽžÉéÈèÜüÀà' +
  ' !"#$%&\'()*+,-./:;<=>?@[\]^_`{|}~' +
  '€−×°' +
  '’‘´“”„«»®™©½…';

/**
 * Letters a foreign accented letter may be read as (the Finnish and Swedish letters and
 * the loanword letters). Not à: on a receipt a mark over an a is almost always ä or å.
 */
export const RECEIPT_SUBSTITUTE_LETTERS = 'ÅÄÖåäöŠšŽžÉéÈèÜü';

/** Restriction of the CTC classes to a charset (classFilter). */
export interface ClassFilter {
  /** 1 for the blank and every class whose character is in the charset, 0 otherwise. */
  allowed: Uint8Array;
  /**
   * For a class outside the charset: the allowed classes it is read as. An accented
   * letter goes to the substitute letters with a mark on the same base letter (ã, â →
   * ä, å; õ → ö), since the mark was seen; anything else to every allowed class (empty list).
   */
  substitutes: readonly (readonly number[])[];
}

const baseLetter = (c: string): string => c.normalize('NFD').replace(/\p{M}+/gu, '');
const hasMark = (c: string): boolean => /\p{M}/u.test(c.normalize('NFD'));

/**
 * Builds the class filter of `charset`; `substituteLetters` (a subset of it) are the
 * accented letters that foreign accented letters may become. The dictionary may list a
 * character twice; both are kept.
 */
export function classFilter(classes: readonly string[], charset: string, substituteLetters: string = RECEIPT_SUBSTITUTE_LETTERS): ClassFilter {
  const set = new Set(charset);
  const targets = new Set(substituteLetters);
  const allowed = Uint8Array.from(classes, (c, i) => (i === 0 || set.has(c) ? 1 : 0));
  const marked = new Map<string, number[]>();
  classes.forEach((c, i) => {
    if (allowed[i] === 1 && i > 0 && targets.has(c) && hasMark(c)) {
      const base = baseLetter(c);
      marked.set(base, [...(marked.get(base) ?? []), i]);
    }
  });
  const substitutes = classes.map((c, i) => (allowed[i] === 1 || !hasMark(c) ? [] : (marked.get(baseLetter(c)) ?? [])));
  return { allowed, substitutes };
}

export interface CropGeometry {
  /** Corners of the strip in the image: origin, along the text, across the text. */
  origin: Point;
  along: Point;
  across: Point;
  /** Strip size in image pixels (PaddleOCR crop width / height). */
  width: number;
  height: number;
}

/**
 * Geometry of the upright strip of a box (TL, TR, BR, BL). With `rotateTall` (PaddleOCR's
 * rule), a box at least 1.5 × taller than wide is treated as vertical text and turned 90°;
 * on receipts such boxes are mostly single characters, which the rule turns sideways.
 */
export function cropGeometry(quad: Quad, rotateTall: boolean): CropGeometry {
  const [p0, p1, p2, p3] = quad;
  const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
  const width = Math.max(dist(p0, p1), dist(p3, p2));
  const height = Math.max(dist(p0, p3), dist(p1, p2));
  if (rotateTall && height >= 1.5 * width && width > 0) {
    // np.rot90: the strip starts at TR, runs down along TR→BR, and across towards TL.
    return {
      origin: p1,
      along: { x: p2.x - p1.x, y: p2.y - p1.y },
      across: { x: p0.x - p1.x, y: p0.y - p1.y },
      width: height,
      height: width,
    };
  }
  return { origin: p0, along: { x: p1.x - p0.x, y: p1.y - p0.y }, across: { x: p3.x - p0.x, y: p3.y - p0.y }, width, height };
}

/** Width of the strip content after scaling to REC_HEIGHT (PaddleOCR: ceil(48 × w / h)). */
export function recContentWidth(geometry: CropGeometry): number {
  if (!(geometry.height > 0)) return 1;
  return Math.min(REC_MAX_WIDTH, Math.max(1, Math.ceil((REC_HEIGHT * geometry.width) / geometry.height)));
}

/**
 * Samples the strip into a B×3×48×W tensor at batch position `slot` (BGR, (v/255 − 0.5)/0.5,
 * zero padding on the right as in PaddleOCR). Bilinear sampling with supersampling when
 * the strip is shrunk, and border replication outside the image.
 */
export function fillRecTensor(
  image: RasterImage,
  geometry: CropGeometry,
  target: Float32Array,
  slot: number,
  tensorWidth: number,
): void {
  const content = Math.min(recContentWidth(geometry), tensorWidth);
  const plane = REC_HEIGHT * tensorWidth;
  const base = slot * 3 * plane;
  const steps = Math.min(4, Math.max(1, Math.ceil(geometry.height / REC_HEIGHT)));
  const { origin, along, across } = geometry;
  const src = image.data;
  const w = image.width;
  const h = image.height;
  const pixel = [0, 0, 0];
  for (let y = 0; y < REC_HEIGHT; y++) {
    for (let x = 0; x < content; x++) {
      pixel[0] = pixel[1] = pixel[2] = 0;
      for (let sy = 0; sy < steps; sy++) {
        const t = (y + (sy + 0.5) / steps) / REC_HEIGHT;
        for (let sx = 0; sx < steps; sx++) {
          const s = (x + (sx + 0.5) / steps) / content;
          const fx = Math.min(Math.max(origin.x + s * along.x + t * across.x - 0.5, 0), w - 1);
          const fy = Math.min(Math.max(origin.y + s * along.y + t * across.y - 0.5, 0), h - 1);
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          const x1 = Math.min(x0 + 1, w - 1);
          const y1 = Math.min(y0 + 1, h - 1);
          const wx = fx - x0;
          const wy = fy - y0;
          const a = (y0 * w + x0) * 4;
          const b = (y0 * w + x1) * 4;
          const c = (y1 * w + x0) * 4;
          const d = (y1 * w + x1) * 4;
          for (let k = 0; k < 3; k++) {
            pixel[k]! += (src[a + k]! * (1 - wx) + src[b + k]! * wx) * (1 - wy) + (src[c + k]! * (1 - wx) + src[d + k]! * wx) * wy;
          }
        }
      }
      const n = steps * steps;
      for (let ch = 0; ch < 3; ch++) {
        // ch 0 = B, 1 = G, 2 = R
        target[base + ch * plane + y * tensorWidth + x] = (pixel[2 - ch]! / n / 255 - 0.5) / 0.5;
      }
    }
  }
}

export interface DecodedText {
  text: string;
  /** Mean probability of the kept characters; 0 for empty text. */
  confidence: number;
  /**
   * Lowest probability of a kept character; 0 for empty text. Spaces are characters of
   * the model too, so an uncertain gap between words also lowers it.
   */
  minCharConfidence: number;
}

/**
 * Greedy CTC decoding of one sequence: the best class per time step, repeats merged,
 * blanks (class 0) removed. `probs` holds `steps × classes.length` values from `offset`.
 * With a `filter` (classFilter), a step whose best class is a character outside the
 * charset takes the most probable of its substitutes instead (a character was seen
 * there, so the blank is not an option); its own probability is reported. Ties go to
 * the lower class index, so the result is deterministic.
 */
export function ctcDecode(
  probs: Float32Array,
  offset: number,
  steps: number,
  classes: readonly string[],
  filter: ClassFilter | null = null,
): DecodedText {
  const n = classes.length;
  let text = '';
  let sum = 0;
  let kept = 0;
  let lowest = 1;
  let previous = -1;
  for (let t = 0; t < steps; t++) {
    const row = offset + t * n;
    let best = 0;
    let bestP = probs[row]!;
    for (let c = 1; c < n; c++) {
      const p = probs[row + c]!;
      if (p > bestP) {
        bestP = p;
        best = c;
      }
    }
    if (filter !== null && filter.allowed[best] === 0) {
      const substitutes = filter.substitutes[best] ?? [];
      bestP = -1;
      if (substitutes.length > 0) {
        for (const c of substitutes) {
          const p = probs[row + c]!;
          if (p > bestP) {
            bestP = p;
            best = c;
          }
        }
      } else {
        for (let c = 1; c < n; c++) {
          const p = probs[row + c]!;
          if (filter.allowed[c] === 1 && p > bestP) {
            bestP = p;
            best = c;
          }
        }
      }
      if (bestP < 0) best = 0; // no allowed character at all: nothing is read here
    }
    if (best !== 0 && best !== previous) {
      text += classes[best]!;
      sum += bestP;
      lowest = Math.min(lowest, bestP);
      kept++;
    }
    previous = best;
  }
  return { text, confidence: kept === 0 ? 0 : sum / kept, minCharConfidence: kept === 0 ? 0 : lowest };
}
