/**
 * M5: PDF text layer -> TextBox[] (IMPLEMENTATION_PLAN B2, TV-10). No image recognition.
 *
 * The pdf.js module is passed in, so this file has no environment-specific code: Node
 * passes `pdfjs-dist/legacy/build/pdf.mjs`, the browser (V6) the modern build with its
 * worker configured. The PDF bytes stay in memory only (TS-03). pdf.js 6 has no eval
 * option and the library does not use eval/new Function for text extraction.
 */
import type { Quad, TextBox } from '../types.ts';
import { MAX_TEXT_BOXES } from '../layout/lines.ts';

/** Input limits: a receipt PDF is small; larger input is rejected with a RangeError. */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;

/** The subset of the pdf.js API used here (structural, so tests can pass a fake). */
export interface PdfjsLike {
  getDocument(src: PdfSource): PdfLoadingTaskLike;
}

export interface PdfSource {
  /** Note: pdf.js may transfer this buffer to its worker, detaching it. */
  data: Uint8Array;
  verbosity?: number;
  disableFontFace?: boolean;
  useSystemFonts?: boolean;
}

export interface PdfLoadingTaskLike {
  promise: Promise<PdfDocumentLike>;
  destroy(): Promise<void>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
}

export interface PdfPageLike {
  getViewport(params: { scale: number }): { width: number; height: number; transform: number[] };
  getTextContent(): Promise<{ items: unknown[] }>;
  cleanup(): unknown;
}

export interface PdfTextOptions {
  signal?: AbortSignal;
  /** Called after each page. */
  onProgress?: (progress: { page: number; pageCount: number }) => void;
}

export interface PdfTextResult {
  /** Boxes in page coordinates (top-down); pages are stacked vertically in order. */
  boxes: TextBox[];
  pageCount: number;
  /** False when no page has text (scanned PDF: needs image recognition). */
  hasTextLayer: boolean;
}

interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
}

function isTextItem(x: unknown): x is PdfTextItem {
  if (typeof x !== 'object' || x === null) return false;
  const o = x as Record<string, unknown>;
  return typeof o.str === 'string' && Array.isArray(o.transform) && o.transform.length === 6 && typeof o.width === 'number';
}

/** 2-D affine matrix product m1 × m2 ([a, b, c, d, e, f] as in PDF). */
function multiply(m1: readonly number[], m2: readonly number[]): number[] {
  const [a1 = 0, b1 = 0, c1 = 0, d1 = 0, e1 = 0, f1 = 0] = m1;
  const [a2 = 0, b2 = 0, c2 = 0, d2 = 0, e2 = 0, f2 = 0] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

/** Share of the font size above the baseline; the rest is below it. */
const ASCENT = 0.8;

/** Converts one text item to a box in viewport coordinates, shifted down by `offsetY`. */
export function itemToBox(item: PdfTextItem, viewportTransform: readonly number[], offsetY: number): TextBox | null {
  const text = item.str.trim();
  if (text === '') return null;
  const t = multiply(viewportTransform, item.transform);
  const x = t[4]!;
  const baseline = t[5]! + offsetY;
  const size = Math.hypot(t[2]!, t[3]!);
  const scale = Math.hypot(viewportTransform[0]!, viewportTransform[1]!);
  const width = item.width * scale;
  const top = baseline - size * ASCENT;
  const bottom = baseline + size * (1 - ASCENT);
  const quad: Quad = [
    { x, y: top },
    { x: x + width, y: top },
    { x: x + width, y: bottom },
    { x, y: bottom },
  ];
  return { text, quad, confidence: 1, source: 'M5' };
}

/**
 * Reads the text layer of a PDF. Throws the abort reason when `signal` is aborted, a
 * RangeError when an input limit is exceeded, and pdf.js errors for broken or
 * password-protected files.
 */
export async function extractPdfText(pdfjs: PdfjsLike, data: Uint8Array, options: PdfTextOptions = {}): Promise<PdfTextResult> {
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  if (data.byteLength > MAX_PDF_BYTES) throw new RangeError(`PDF is larger than ${MAX_PDF_BYTES} bytes.`);
  const task = pdfjs.getDocument({ data, verbosity: 0, disableFontFace: true, useSystemFonts: false });
  try {
    const doc = await task.promise;
    if (doc.numPages > MAX_PDF_PAGES) throw new RangeError(`PDF has ${doc.numPages} pages (limit ${MAX_PDF_PAGES}).`);
    const boxes: TextBox[] = [];
    let offsetY = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!isTextItem(item)) continue;
        const box = itemToBox(item, viewport.transform, offsetY);
        if (box) boxes.push(box);
        if (boxes.length > MAX_TEXT_BOXES) throw new RangeError(`PDF has more than ${MAX_TEXT_BOXES} text items.`);
      }
      offsetY += viewport.height;
      page.cleanup();
      onProgress?.({ page: n, pageCount: doc.numPages });
    }
    signal?.throwIfAborted();
    return { boxes, pageCount: doc.numPages, hasTextLayer: boxes.length > 0 };
  } finally {
    await task.destroy();
  }
}
