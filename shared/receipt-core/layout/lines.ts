/**
 * Row formation (IMPLEMENTATION_PLAN B4 "Rivien muodostus"): text boxes -> text lines.
 * Boxes with positions are grouped by vertical position, using the median box height as
 * the tolerance, and ordered left to right. Boxes without positions (M4 pasted text) are
 * already lines and are kept in their order. Pure functions; no knowledge of receipts.
 */
import type { TextBox } from '../types.ts';

export interface LineToken {
  text: string;
  /** Horizontal extent in image units; null when the source has no positions. */
  left: number | null;
  right: number | null;
  /** Index of the TextBox the token came from. */
  box: number;
}

export interface TextLine {
  tokens: LineToken[];
  /** Tokens joined with single spaces. */
  text: string;
  /** Indexes of the TextBoxes on the line, ascending. */
  boxIndexes: number[];
  /** Lowest box confidence on the line. */
  confidence: number;
  /** Vertical extent; null without positions. */
  top: number | null;
  bottom: number | null;
}

export interface PriceColumn {
  /** Right edge of right-aligned prices. */
  right: number;
  /** A price belongs to the column when its right edge is within this distance. */
  tolerance: number;
}

interface PlacedBox {
  index: number;
  box: TextBox;
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerY: number;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Splits a box into whitespace-separated tokens; positions are spread by character offset. */
function tokensOf(p: PlacedBox | null, box: TextBox, index: number): LineToken[] {
  const out: LineToken[] = [];
  const text = box.text;
  const charWidth = p && text.length > 0 ? (p.right - p.left) / text.length : 0;
  for (const m of text.matchAll(/\S+/gu)) {
    const start = m.index;
    out.push({
      text: m[0],
      left: p ? p.left + start * charWidth : null,
      right: p ? p.left + (start + m[0].length) * charWidth : null,
      box: index,
    });
  }
  return out;
}

function makeLine(tokens: LineToken[], boxes: readonly TextBox[], top: number | null, bottom: number | null): TextLine {
  const boxIndexes = [...new Set(tokens.map((t) => t.box))].sort((a, b) => a - b);
  return {
    tokens,
    text: tokens.map((t) => t.text).join(' '),
    boxIndexes,
    confidence: boxIndexes.reduce((m, i) => Math.min(m, boxes[i]!.confidence), 1),
    top,
    bottom,
  };
}

export interface LineOptions {
  /** Max distance of a box centre from the line centre, as a fraction of the median box height. */
  toleranceFactor: number;
}

export const DEFAULT_LINE_OPTIONS: LineOptions = { toleranceFactor: 0.5 };

/** Input limit: a long receipt has a few hundred boxes; more means wrong input. */
export const MAX_TEXT_BOXES = 20_000;

/**
 * Groups boxes into lines. When any box lacks a position, every box is treated as one
 * line in input order (pasted text). Empty boxes are dropped.
 */
export function buildLines(boxes: readonly TextBox[], options: LineOptions = DEFAULT_LINE_OPTIONS): TextLine[] {
  if (boxes.length > MAX_TEXT_BOXES) {
    throw new RangeError(`Too many text boxes (${boxes.length}, limit ${MAX_TEXT_BOXES}).`);
  }
  const usable = boxes.map((box, index) => ({ box, index })).filter(({ box }) => box.text.trim() !== '');
  if (usable.some(({ box }) => box.quad === null)) {
    return usable.map(({ box, index }) => makeLine(tokensOf(null, box, index), boxes, null, null));
  }
  const placed: PlacedBox[] = usable.map(({ box, index }) => {
    const xs = box.quad!.map((p) => p.x);
    const ys = box.quad!.map((p) => p.y);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    return { index, box, left: Math.min(...xs), right: Math.max(...xs), top, bottom, centerY: (top + bottom) / 2 };
  });
  const tolerance = median(placed.map((p) => p.bottom - p.top)) * options.toleranceFactor;
  placed.sort((a, b) => a.centerY - b.centerY || a.left - b.left || a.index - b.index);
  const groups: PlacedBox[][] = [];
  let current: PlacedBox[] = [];
  let centerSum = 0;
  for (const p of placed) {
    if (current.length > 0 && Math.abs(p.centerY - centerSum / current.length) > tolerance) {
      groups.push(current);
      current = [];
      centerSum = 0;
    }
    current.push(p);
    centerSum += p.centerY;
  }
  if (current.length > 0) groups.push(current);
  return groups.map((g) => {
    g.sort((a, b) => a.left - b.left || a.index - b.index);
    const tokens = g.flatMap((p) => tokensOf(p, p.box, p.index));
    let top = Infinity;
    let bottom = -Infinity;
    for (const p of g) {
      top = Math.min(top, p.top);
      bottom = Math.max(bottom, p.bottom);
    }
    return makeLine(tokens, boxes, top, bottom);
  });
}

/**
 * Finds the price column: the right edge shared by most price-shaped tokens at line ends
 * (B4). `priceTokenAt` returns the index of the line's trailing price token, or -1.
 * Returns null without positions or when fewer than two lines agree.
 */
export function findPriceColumn(
  lines: readonly TextLine[],
  priceTokenAt: (line: TextLine) => number,
): PriceColumn | null {
  const rights: number[] = [];
  const heights: number[] = [];
  for (const line of lines) {
    if (line.top === null || line.bottom === null) return null;
    heights.push(line.bottom - line.top);
    const i = priceTokenAt(line);
    const right = i >= 0 ? line.tokens[i]!.right : null;
    if (right !== null) rights.push(right);
  }
  const tolerance = median(heights);
  // Sliding window over the sorted edges: the edge with most others within ±tolerance
  // (ties: the rightmost). O(n log n).
  rights.sort((a, b) => a - b);
  let bestFrom = 0;
  let bestTo = 0;
  let lo = 0;
  let hi = 0;
  for (const r of rights) {
    while (rights[lo]! < r - tolerance) lo++;
    while (hi < rights.length && rights[hi]! <= r + tolerance) hi++;
    if (hi - lo >= bestTo - bestFrom) {
      bestFrom = lo;
      bestTo = hi;
    }
  }
  if (bestTo - bestFrom < 2) return null;
  return { right: median(rights.slice(bestFrom, bestTo)), tolerance };
}
