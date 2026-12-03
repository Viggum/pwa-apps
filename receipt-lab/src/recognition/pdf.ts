/**
 * M5 in the browser (V6): text layer of a receipt PDF with the modern pdf.js build and
 * its own worker from this site (decision 0005; no image recognition, no models). pdf.js
 * is loaded only when a PDF is chosen. The PDF bytes stay in memory only (TS-03).
 */
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractPdfText } from '../../../shared/receipt-core/engines/pdf-text.ts';
import { draftFromPdfText } from '../../../shared/receipt-core/parser/recognize.ts';
import type { ReceiptDraft } from '../../../shared/receipt-core/types.ts';

export interface PdfRecognitionResult {
  draft: ReceiptDraft;
  pageCount: number;
  timings: { libraryLoadMs: number; readMs: number; textMs: number; parseMs: number; totalMs: number };
}

export function isPdf(file: Blob & { name?: string }): boolean {
  return file.type === 'application/pdf' || (file.name ?? '').toLowerCase().endsWith('.pdf');
}

export async function recognizePdf(
  file: Blob,
  options: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {},
): Promise<PdfRecognitionResult> {
  const { signal, onProgress } = options;
  const t0 = performance.now();
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const t1 = performance.now();
  const data = new Uint8Array(await file.arrayBuffer());
  const t2 = performance.now();
  const text = await extractPdfText(pdfjs, data, {
    signal,
    onProgress: ({ page, pageCount }) => onProgress?.(page / pageCount),
  });
  const t3 = performance.now();
  const draft = draftFromPdfText(text);
  const t4 = performance.now();
  return {
    draft,
    pageCount: text.pageCount,
    timings: { libraryLoadMs: t1 - t0, readMs: t2 - t1, textMs: t3 - t2, parseMs: t4 - t3, totalMs: t4 - t0 },
  };
}
