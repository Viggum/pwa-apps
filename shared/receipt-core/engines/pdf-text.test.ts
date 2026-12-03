import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { MAX_TEXT_BOXES } from '../layout/lines.ts';
import { draftFromBoxes, draftFromPdfText } from '../parser/recognize.ts';
import { extractPdfText, itemToBox, MAX_PDF_BYTES, MAX_PDF_PAGES, type PdfjsLike, type PdfPageLike } from './pdf-text.ts';

/** [x, text] pieces of one line, drawn in 10 pt Courier. */
type PdfLine = [number, string][];

/**
 * Builds a minimal PDF (Latin-1, WinAnsi Courier) with one entry per page. Lines start
 * 20 pt from the top of a 200 × 300 pt page and are 12 pt apart.
 */
function makePdf(pages: PdfLine[][]): Uint8Array {
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';
  pages.forEach((lines, i) => {
    const escape = (s: string): string => s.replace(/[\\()]/g, (c) => `\\${c}`);
    const ops = lines.flatMap((pieces, row) =>
      pieces.map(([x, text]) => `BT /F1 10 Tf 1 0 0 1 ${x} ${280 - row * 12} Tm (${escape(text)}) Tj ET`),
    );
    const stream = ops.join('\n');
    objects[pageIds[i]!] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`;
    objects[pageIds[i]! + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 0xff);
}

describe('itemToBox', () => {
  it('converts a PDF text item to a top-down quad', () => {
    const box = itemToBox({ str: ' MAITO ', transform: [10, 0, 0, 10, 20, 280], width: 30 }, [1, 0, 0, -1, 0, 300], 0);
    expect(box).toEqual({
      text: 'MAITO',
      quad: [{ x: 20, y: 12 }, { x: 50, y: 12 }, { x: 50, y: 22 }, { x: 20, y: 22 }],
      confidence: 1,
      source: 'M5',
    });
    expect(itemToBox({ str: '  ', transform: [10, 0, 0, 10, 0, 0], width: 0 }, [1, 0, 0, -1, 0, 300], 0)).toBeNull();
  });
});

describe('extractPdfText with a fake pdf.js', () => {
  function fakePdfjs(pageItems: unknown[][]): { pdfjs: PdfjsLike; log: string[] } {
    const log: string[] = [];
    const page = (items: unknown[]): PdfPageLike => ({
      getViewport: () => ({ width: 200, height: 300, transform: [1, 0, 0, -1, 0, 300] }),
      getTextContent: () => Promise.resolve({ items }),
      cleanup: () => log.push('cleanup'),
    });
    const pdfjs: PdfjsLike = {
      getDocument: () => ({
        promise: Promise.resolve({ numPages: pageItems.length, getPage: (n: number) => Promise.resolve(page(pageItems[n - 1]!)) }),
        destroy: () => {
          log.push('destroy');
          return Promise.resolve();
        },
      }),
    };
    return { pdfjs, log };
  }

  const text = (str: string, y: number) => ({ str, transform: [10, 0, 0, 10, 20, y], width: 30, height: 10 });

  it('stacks pages vertically, skips marked content, reports progress and frees the document', async () => {
    const { pdfjs, log } = fakePdfjs([[text('A', 280), { type: 'beginMarkedContent' }], [text('B', 280)]]);
    const progress: string[] = [];
    const result = await extractPdfText(pdfjs, new Uint8Array(), { onProgress: (p) => progress.push(`${p.page}/${p.pageCount}`) });
    expect(result.boxes.map((b) => [b.text, b.quad![0].y])).toEqual([['A', 12], ['B', 312]]);
    expect(result).toMatchObject({ pageCount: 2, hasTextLayer: true });
    expect(progress).toEqual(['1/2', '2/2']);
    expect(log).toEqual(['cleanup', 'cleanup', 'destroy']);
  });

  it('reports a missing text layer', async () => {
    const { pdfjs } = fakePdfjs([[]]);
    expect(await extractPdfText(pdfjs, new Uint8Array())).toEqual({ boxes: [], pageCount: 1, hasTextLayer: false });
  });

  it('stops on abort and still frees the document', async () => {
    const { pdfjs, log } = fakePdfjs([[text('A', 280)], [text('B', 280)]]);
    const controller = new AbortController();
    const run = extractPdfText(pdfjs, new Uint8Array(), {
      signal: controller.signal,
      onProgress: () => controller.abort(new Error('stopped')),
    });
    await expect(run).rejects.toThrow('stopped');
    expect(log).toEqual(['cleanup', 'destroy']);
  });

  it('rejects input over the limits with a RangeError and frees the document', async () => {
    const { pdfjs } = fakePdfjs([[]]);
    await expect(extractPdfText(pdfjs, new Uint8Array(MAX_PDF_BYTES + 1))).rejects.toThrow(RangeError);
    const tooLong = fakePdfjs(Array.from({ length: MAX_PDF_PAGES + 1 }, () => []));
    await expect(extractPdfText(tooLong.pdfjs, new Uint8Array())).rejects.toThrow(RangeError);
    expect(tooLong.log).toEqual(['destroy']);
    const crowded = fakePdfjs([Array.from({ length: MAX_TEXT_BOXES + 1 }, () => text('A', 280))]);
    await expect(extractPdfText(crowded.pdfjs, new Uint8Array())).rejects.toThrow(RangeError);
  });

  it('gives a scanned PDF the no-text-layer warning in the shared core', () => {
    expect(draftFromPdfText({ boxes: [], pageCount: 1, hasTextLayer: false }).warnings).toEqual([
      'no-text-layer', 'no-rows', 'total-not-found',
    ]);
  });
});

describe('extractPdfText with pdf.js (legacy build, Node)', () => {
  it('reads an invented two-page receipt into a draft', async () => {
    const pdf = makePdf([
      [
        [[40, 'ESIMERKKIKAUPPA']],
        [[10, 'MAITO 1L'], [140, '1,37']],
        [[10, 'PORKKANA'], [140, '1,58']],
        [[10, '0,612 KG 2,58 /KG']],
      ],
      [
        [[10, 'VESI 1,5L'], [140, '0,87']],
        [[10, 'PANTTI 0,20'], [140, '0,20']],
        [[10, 'YHTEENSÄ'], [140, '4,02']],
      ],
    ]);
    const result = await extractPdfText(pdfjs, pdf);
    expect(result.pageCount).toBe(2);
    expect(result.boxes.every((b) => b.source === 'M5' && b.confidence === 1)).toBe(true);
    const draft = draftFromBoxes(result.boxes);
    expect(draft.rows.map((r) => [r.name, r.quantity, r.unit, r.unitPriceCents, r.depositCents, r.totalCents])).toEqual([
      ['MAITO 1L', null, null, null, 0, 137],
      ['PORKKANA', 0.612, 'kg', 258, 0, 158],
      ['VESI 1,5L', null, null, null, 20, 107],
    ]);
    expect(draft.printedTotalCents).toBe(402);
    expect(draft.warnings).toEqual([]);
  });

  it('reports a PDF without text', async () => {
    const result = await extractPdfText(pdfjs, makePdf([[]]));
    expect(result).toEqual({ boxes: [], pageCount: 1, hasTextLayer: false });
  });
});
