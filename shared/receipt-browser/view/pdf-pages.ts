/**
 * Draws the pages of a receipt PDF on canvases so the user can look at the receipt
 * (decision of 3.12.2026, C5). Same pdf.js build and worker as the text reading; loaded
 * only when needed. Nothing is stored: the canvases live as long as the view (TS-03).
 */
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** A receipt has few pages; more are not drawn (memory on the phone). */
export const MAX_VIEW_PAGES = 5;
/** Largest canvas side in pixels; a long receipt page is scaled down to fit (iOS canvas limits). */
const MAX_CANVAS_SIDE = 4096;
/** All canvases together at most about 32 MB (4 bytes per pixel); WebKit has a shared canvas memory limit. */
export const MAX_TOTAL_PIXELS = 8_000_000;

export interface PdfPages {
  canvases: HTMLCanvasElement[];
  /** Pages in the PDF; more than canvases.length when the rest did not fit. */
  pageCount: number;
}

/** Gives a canvas's memory back at once instead of at garbage collection (iOS). */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

export async function renderPdfPages(file: Blob, options: { width: number; signal?: AbortSignal }): Promise<PdfPages> {
  const { width, signal } = options;
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  // Glyphs are drawn as paths: no fonts are loaded, which the CSP (font-src) would refuse.
  const task = pdfjs.getDocument({ data, verbosity: 0, disableFontFace: true, useSystemFonts: false });
  const canvases: HTMLCanvasElement[] = [];
  try {
    const doc = await task.promise;
    let pixels = 0;
    for (let n = 1; n <= Math.min(doc.numPages, MAX_VIEW_PAGES); n++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(width / base.width, MAX_CANVAS_SIDE / base.width, MAX_CANVAS_SIDE / base.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      if (canvases.length > 0 && pixels + canvas.width * canvas.height > MAX_TOTAL_PIXELS) {
        releaseCanvas(canvas);
        break;
      }
      pixels += canvas.width * canvas.height;
      canvases.push(canvas);
      const render = page.render({ canvas, viewport });
      const cancel = (): void => render.cancel();
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        await render.promise;
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
      page.cleanup();
    }
    signal?.throwIfAborted();
    return { canvases, pageCount: doc.numPages };
  } catch (error) {
    for (const canvas of canvases) releaseCanvas(canvas);
    throw error;
  } finally {
    await task.destroy();
  }
}
