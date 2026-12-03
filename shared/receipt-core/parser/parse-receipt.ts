/**
 * General receipt parser (IMPLEMENTATION_PLAN B4 "Yleinen jäsennin"): text lines ->
 * ReceiptDraft. No chain-specific code: vocabulary and price formats come from
 * receipt-rules.json. Pure and deterministic; recognised prices are never adjusted to
 * match the printed total (TV-08).
 *
 * Regions: header (until the first item line), items (until the first total or VAT
 * line), then totals and payments. Payment words do not end the item region, because a
 * product name can contain them; a priced line starting with one is flagged instead.
 * Extra lines are attached to the item above them: quantity and weight lines, discounts
 * (negative amounts) and deposits (pantti). A name printed without a price is completed
 * by a quantity line with the row total below it ("1 @ 2,49   2,49"), also as the first
 * item. A total label without an amount takes the amount-only line right below it.
 */
import type { DraftRow, GroupDiscount, ReceiptDraft } from '../types.ts';
import { findPriceColumn, type LineToken, type PriceColumn, type TextLine } from '../layout/lines.ts';
import type { RowFlag } from '../validate/flags.ts';
import {
  correctName,
  DEFAULT_RULES,
  detectChain,
  extendedPriceCents,
  groupHeaderPrice,
  matchesKeyword,
  parseMoney,
  parseQuantity,
  type QuantityInfo,
  type Rules,
} from './rules.ts';

/** A line split into its label and its trailing amount (the price column). */
export interface LineInfo {
  /** The whole line. */
  text: string;
  /** Text without the trailing amount and its VAT code or currency. */
  label: string;
  amountCents: number | null;
  /** Uncertainty of the amount itself (digit correction, thousands separator, payment word). */
  amountFlags: RowFlag[];
  boxIndexes: number[];
  confidence: number;
  /** The amount was paired from another line (pasted text). */
  reordered: boolean;
  /**
   * The line has no amount, but ends in a price-shaped token at the price column that
   * could not be read as its price (e.g. "4,63 7": an unknown code after it).
   */
  strayPrice: boolean;
}

const SIGN_TOKENS = new Set(['-', '−', '–']);

interface TrailingAmount {
  /** Index of the first token belonging to the amount (sign and thousands included). */
  start: number;
  /** Index of the price token itself. */
  priceIndex: number;
  cents: number;
  flags: RowFlag[];
}

interface AmountToken {
  text: string;
  left?: number | null;
  right?: number | null;
}

/**
 * Joins "1 034,56" (space as thousands separator) when the two tokens are next to each
 * other; the result is flagged because a name ending in a number looks the same.
 */
function thousandsPart(tokens: readonly AmountToken[], priceIndex: number): number | null {
  const prev = tokens[priceIndex - 1];
  const price = tokens[priceIndex]!;
  const intDigits = /^€?(\d+)[,.]/u.exec(price.text.replace(/^[-−–]/u, ''))?.[1];
  if (!prev || intDigits?.length !== 3 || !/^\d{1,3}$/u.test(prev.text)) return null;
  if (prev.right != null && price.left != null && price.right != null) {
    const charWidth = (price.right - price.left) / price.text.length;
    if (price.left - prev.right > 1.5 * charWidth) return null;
  }
  return Number(prev.text);
}

/** Finds a price at the end of the line, optionally followed by a VAT code or currency. */
export function trailingAmount(tokens: readonly AmountToken[], rules: Rules = DEFAULT_RULES): TrailingAmount | null {
  let end = tokens.length - 1;
  if (end < 0) return null;
  const last = tokens[end]!.text;
  const isTrailer =
    (rules.trailingCodes.test(last) || rules.trailingCodeMisreads.test(last) || rules.currencyTokens.test(last)) && !rules.unitTokens.test(last);
  if (end >= 1 && isTrailer && parseMoney(tokens[end - 1]!.text, rules) !== null) end--;
  let sign = 1;
  let priceIndex = end;
  if (SIGN_TOKENS.has(tokens[end]!.text) && end >= 1) {
    sign = -1;
    priceIndex = end - 1;
  }
  const money = parseMoney(tokens[priceIndex]!.text, rules);
  if (money === null) return null;
  const flags: RowFlag[] = money.corrected ? ['digit-correction'] : [];
  let magnitude = Math.abs(money.cents);
  if (money.cents < 0) sign = -sign;
  let start = priceIndex;
  const thousands = thousandsPart(tokens, priceIndex);
  if (thousands !== null) {
    magnitude += thousands * 100_000;
    start--;
    flags.push('thousands-separator');
  } else if (/^[-−–]?€?0\d/u.test(tokens[priceIndex]!.text)) {
    flags.push('thousands-separator'); // "034,56": a leading zero suggests a lost thousands part
  }
  if (sign === 1 && start >= 1 && SIGN_TOKENS.has(tokens[start - 1]!.text)) {
    sign = -1;
    start--;
  }
  return { start, priceIndex, cents: sign * magnitude, flags };
}

/**
 * Image recognition sometimes reads a space after the decimal separator ("18, 71"). Such
 * a pair (digits ending in a separator, then exactly two digits) is joined into one token.
 */
export function joinSplitDecimals(tokens: readonly LineToken[]): LineToken[] {
  const out: LineToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const next = tokens[i + 1];
    if (next && /^[-−–]?€?\d{1,6}[,.]$/u.test(t.text) && /^\d{2}[-−–€]?$/u.test(next.text)) {
      out.push({ text: t.text + next.text, left: t.left, right: next.right, box: t.box });
      i++;
    } else out.push(t);
  }
  return out;
}

/**
 * A trailing amount at most this many line heights beside the price column is still the
 * line's price, flagged price-off-column (a crumpled or skewed receipt bends the column;
 * without this the first item of a receipt could vanish into the header unnoticed).
 * Farther away it is text, e.g. opening hours.
 */
const NEAR_COLUMN_LINE_HEIGHTS = 4;

/**
 * Splits lines into labels and amounts. Amounts in the price column are prices, amounts
 * near it are flagged prices, and amounts farther away stay in the label.
 */
export function readLines(textLines: readonly TextLine[], rules: Rules = DEFAULT_RULES): LineInfo[] {
  const lines = textLines.map((l) => ({ ...l, tokens: joinSplitDecimals(l.tokens) }));
  const column: PriceColumn | null = findPriceColumn(lines, (l) => trailingAmount(l.tokens, rules)?.priceIndex ?? -1);
  return lines.map((line) => {
    const amount = trailingAmount(line.tokens, rules);
    const right = amount ? line.tokens[amount.priceIndex]!.right : null;
    const offset = column === null || right === null ? 0 : Math.abs(right - column.right);
    const inColumn = column === null || offset <= column.tolerance;
    const nearColumn = !inColumn && column !== null && offset <= NEAR_COLUMN_LINE_HEIGHTS * column.tolerance;
    const kept = amount && (inColumn || nearColumn) ? amount : null;
    const labelTokens = kept ? line.tokens.slice(0, kept.start) : line.tokens;
    return {
      text: line.text,
      label: labelTokens.map((t) => t.text).join(' '),
      amountCents: kept ? kept.cents : null,
      amountFlags: kept ? (nearColumn ? [...kept.flags, 'price-off-column'] : kept.flags) : [],
      boxIndexes: line.boxIndexes,
      confidence: line.confidence,
      reordered: false,
      strayPrice: kept === null && column !== null && hasStrayPrice(line.tokens, column, rules),
    };
  });
}

const hasLetters = (s: string, n: number): boolean => (s.match(/\p{L}/gu)?.length ?? 0) >= n;

/**
 * A price-shaped token at the price column, last on the line or followed by one short
 * token (at most two characters), that trailingAmount did not take.
 */
function hasStrayPrice(tokens: readonly LineToken[], column: PriceColumn, rules: Rules): boolean {
  const last = tokens.length - 1;
  const at = (i: number): boolean => {
    const t = tokens[i];
    if (!t || t.right === null || parseMoney(t.text, rules) === null) return false;
    return Math.abs(t.right - column.right) <= NEAR_COLUMN_LINE_HEIGHTS * column.tolerance;
  };
  return at(last) || (last >= 1 && tokens[last]!.text.length <= 2 && at(last - 1));
}

/** Lines that are never an item name: totals, VAT, payments, item counts and the like. */
function isKeywordLine(label: string, rules: Rules): boolean {
  return (['total', 'vat', 'payment', 'rounding', 'deposit', 'bottleReturn', 'purchaseDiscount', 'groupHeader', 'discount', 'itemCount'] as const).some(
    (k) => matchesKeyword(label, k, rules),
  );
}

function isSeparator(info: LineInfo, rules: Rules): boolean {
  return info.amountCents === null && (rules.separator.test(info.label) || !/[\p{L}\p{N}]/u.test(info.label));
}

/** A label line that should have a price of its own (used to pair pasted text). */
function needsAmount(info: LineInfo, rules: Rules): boolean {
  return (
    info.amountCents === null &&
    hasLetters(info.label, 2) &&
    parseQuantity(info.label, rules) === null &&
    !matchesKeyword(info.label, 'groupHeader', rules) &&
    !matchesKeyword(info.label, 'vat', rules) &&
    !isSeparator(info, rules)
  );
}

/** How far back a price-only line looks for its name (keeps pairing linear). */
const MAX_PAIR_DISTANCE = 200;

/**
 * Pasted text (no positions) may list prices apart from their names, e.g. all names
 * first and the prices after them as a column (M4 Live Text). Each run of price-only
 * lines is paired, in order, with the nearest preceding label lines that lack a price.
 * Pairs that are not simply "name line, price line" are marked as reordered.
 */
export function pairDetachedAmounts(infos: readonly LineInfo[], rules: Rules = DEFAULT_RULES): LineInfo[] {
  const out = infos.map((i) => ({ ...i }));
  const removed = new Set<number>();
  let i = 0;
  while (i < out.length) {
    const amountOnly = (k: number): boolean => out[k]!.label === '' && out[k]!.amountCents !== null;
    if (!amountOnly(i)) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < out.length && amountOnly(j + 1)) j++;
    const n = j - i + 1;
    const partners: number[] = [];
    for (let k = i - 1; k >= 0 && k >= i - MAX_PAIR_DISTANCE && partners.length < n; k--) {
      if (removed.has(k)) continue;
      const info = out[k]!;
      if (parseQuantity(info.text, rules) !== null) continue; // "3 x 1,23" lies between names
      if (info.amountCents !== null) break; // a priced line ends the column
      if (needsAmount(info, rules)) partners.unshift(k);
    }
    const adjacent = n === 1 && partners.length === 1 && partners[0] === i - 1;
    partners.forEach((k, idx) => {
      const src = out[i + idx]!;
      const dst = out[k]!;
      dst.amountCents = src.amountCents;
      dst.amountFlags = src.amountFlags;
      dst.boxIndexes = [...dst.boxIndexes, ...src.boxIndexes];
      dst.confidence = Math.min(dst.confidence, src.confidence);
      dst.reordered = !adjacent;
      removed.add(i + idx);
    });
    i = j + 1;
  }
  return out.filter((_, k) => !removed.has(k));
}

interface Group {
  rows: number[];
  /** Count and price printed in the header ("2 KPL/4,50"); null when not printed. */
  header: { count: number; cents: number } | null;
}

/** The row-affecting line just above: quantity lines under a deposit or a return belong to it. */
type Attachable = { kind: 'item' } | { kind: 'deposit'; cents: number } | { kind: 'return' } | { kind: 'none' };

class DraftBuilder {
  readonly rows: DraftRow[] = [];
  readonly groupDiscounts: GroupDiscount[] = [];
  readonly warnings: string[] = [];
  purchaseDiscountCents = 0;
  lastItem: number | null = null;
  last: Attachable = { kind: 'none' };
  group: Group | null = null;
  /** Rows of the most recently closed group; deposits printed after a group belong to its rows. */
  recentGroup: number[] = [];
  pendingQuantity: { q: QuantityInfo; info: LineInfo } | null = null;

  private lineFlags(info: LineInfo): RowFlag[] {
    return info.reordered ? [...info.amountFlags, 'reordered'] : [...info.amountFlags];
  }

  addRow(row: Omit<DraftRow, 'confidence' | 'flags' | 'sourceBoxes'>, info: LineInfo, flags: RowFlag[] = []): number {
    const f: RowFlag[] = [];
    for (const x of [...flags, ...this.lineFlags(info)]) if (!f.includes(x)) f.push(x);
    this.rows.push({ ...row, confidence: info.confidence, flags: f, sourceBoxes: [...info.boxIndexes] });
    return this.rows.length - 1;
  }

  /** Adds a line's boxes, confidence and flags to an existing row. */
  touch(index: number, info: LineInfo, flags: RowFlag[] = []): void {
    const row = this.rows[index]!;
    row.sourceBoxes = [...new Set([...row.sourceBoxes, ...info.boxIndexes])].sort((a, b) => a - b);
    row.confidence = Math.min(row.confidence, info.confidence);
    this.flag(index, [...flags, ...this.lineFlags(info)]);
  }

  flag(index: number, flags: readonly RowFlag[]): void {
    const row = this.rows[index]!;
    for (const f of flags) if (!row.flags.includes(f)) row.flags.push(f);
  }

  item(info: LineInfo, cents: number | null): void {
    const group = this.group;
    if (group?.header && group.rows.length >= group.header.count) this.closeGroup(null, null);
    const index = this.addRow(
      {
        type: 'item',
        name: info.label,
        quantity: null,
        unit: null,
        unitPriceCents: null,
        discountCents: 0,
        depositCents: 0,
        totalCents: cents ?? 0,
      },
      info,
      cents === null ? ['missing-price'] : [],
    );
    this.lastItem = index;
    this.last = { kind: 'item' };
    this.group?.rows.push(index);
    if (this.pendingQuantity) {
      const { q, info: qInfo } = this.pendingQuantity;
      this.pendingQuantity = null;
      this.setQuantity(index, q, qInfo);
    }
  }

  setQuantity(index: number, q: QuantityInfo, info: LineInfo): void {
    const row = this.rows[index]!;
    row.quantity = q.quantity;
    row.unit = q.unit;
    row.unitPriceCents = q.unitPriceCents;
    this.touch(index, info);
  }

  quantity(q: QuantityInfo, info: LineInfo): void {
    const last = this.last;
    if (info.amountCents === null) {
      // e.g. "1 KPL 0,20 €/KPL" under a deposit line describes the deposit, not the item.
      if (last.kind === 'deposit' && extendedPriceCents(q) === last.cents) return;
      if (last.kind === 'return') return;
    }
    const index = this.lastItem;
    const target = index === null ? null : this.rows[index]!;
    if (index !== null && target && target.quantity === null && last.kind !== 'none') {
      this.setQuantity(index, q, info);
      if (info.amountCents !== null && target.flags.includes('missing-price')) {
        target.totalCents += info.amountCents;
        target.flags = target.flags.filter((f) => f !== 'missing-price');
      }
      return;
    }
    if (info.amountCents !== null) {
      // "2 x 1,23   2,46" with no item above: the quantity line is the item.
      this.item({ ...info, label: '' }, info.amountCents);
      this.setQuantity(this.rows.length - 1, q, info);
      return;
    }
    if (this.pendingQuantity) this.warnings.push('unattached-quantity');
    this.pendingQuantity = { q, info };
  }

  /**
   * A deposit belongs to the item above it, also when that item already has one (a second
   * deposit for the same item). Only after a group (several items, then the group
   * discount, then their deposits) does it go to the nearest group row without a deposit.
   */
  deposit(info: LineInfo, cents: number): void {
    const last = this.lastItem;
    if (last === null) {
      this.addRow(
        { type: 'item', name: info.label, quantity: null, unit: null, unitPriceCents: null, discountCents: 0, depositCents: cents, totalCents: cents },
        info,
        ['orphan-deposit'],
      );
      this.last = { kind: 'deposit', cents };
      return;
    }
    let target = last;
    const groupRows = this.group?.rows ?? this.recentGroup;
    if (this.rows[last]!.depositCents > 0 && groupRows.includes(last)) {
      for (let k = groupRows.length - 1; k >= 0; k--) {
        if (this.rows[groupRows[k]!]!.depositCents === 0) {
          target = groupRows[k]!;
          break;
        }
      }
    }
    const row = this.rows[target]!;
    row.depositCents += cents;
    row.totalCents += cents;
    this.touch(target, info, target === last ? [] : ['deposit-not-adjacent']);
    this.last = { kind: 'deposit', cents };
  }

  /**
   * Closes the open group. With a discount and two or more rows it becomes a group
   * discount, checked against the header's count and price; a group that cannot be
   * checked is flagged. Returns false when the discount still needs a row of its own.
   */
  closeGroup(cents: number | null, info: LineInfo | null): boolean {
    const group = this.group;
    this.group = null;
    if (!group) return false;
    this.recentGroup = group.rows;
    const base = group.rows.reduce((s, k) => s + this.rows[k]!.totalCents - this.rows[k]!.depositCents, 0);
    const header = group.header;
    const flags: RowFlag[] = [];
    if (header === null) flags.push('group-unverified');
    else if (group.rows.length !== header.count || base + (cents ?? 0) !== header.cents) flags.push('group-mismatch');
    if (cents === null || info === null || group.rows.length < 2) {
      if (group.rows.length > 0 && (cents === null || header === null || header.count !== group.rows.length)) {
        for (const k of group.rows) this.flag(k, flags);
      }
      return false;
    }
    this.groupDiscounts.push({ rowIndexes: [...group.rows], discountCents: cents });
    for (const k of group.rows) this.touch(k, info, flags);
    return true;
  }

  discount(info: LineInfo, cents: number): void {
    if (this.closeGroup(cents, info)) return;
    if (this.lastItem === null) {
      this.addRow(
        { type: 'item', name: info.label, quantity: null, unit: null, unitPriceCents: null, discountCents: cents, depositCents: 0, totalCents: cents },
        info,
        ['orphan-discount'],
      );
      return;
    }
    const row = this.rows[this.lastItem]!;
    row.discountCents += cents;
    row.totalCents += cents;
    this.touch(this.lastItem, info);
  }

  bottleReturn(info: LineInfo, cents: number): void {
    this.addRow(
      { type: 'bottle-return', name: info.label, quantity: null, unit: null, unitPriceCents: null, discountCents: 0, depositCents: 0, totalCents: cents },
      info,
    );
    this.last = { kind: 'return' };
  }
}

/**
 * The first priced line that can be an item starts the item region. A payment word does
 * not prevent it (e.g. a gift card bought); such a row is flagged possible-payment.
 */
function isItemStart(info: LineInfo, rules: Rules): boolean {
  const l = info.label;
  return (
    info.amountCents !== null &&
    info.amountCents > 0 &&
    hasLetters(l, 2) &&
    parseQuantity(l, rules) === null &&
    !(['total', 'vat', 'rounding', 'deposit'] as const).some((k) => matchesKeyword(l, k, rules))
  );
}

export interface ParseOptions {
  rules: Rules;
}

/**
 * Pasted text (no positions) splits receipt lines more than positioned recognition does
 * (seen with Live Text): a VAT code or currency printed after a price becomes a line of
 * its own, and a quantity line can break in two ("2 KPL" / "1,23 €/KPL"). Lone VAT code
 * and currency lines are dropped, and two lines that only together form a quantity line
 * are joined.
 */
export function tidyPastedLines(lines: readonly TextLine[], rules: Rules = DEFAULT_RULES): TextLine[] {
  const isTrailer = (t: string): boolean => (rules.trailingCodes.test(t) || rules.currencyTokens.test(t)) && !rules.unitTokens.test(t);
  const kept = lines.filter((l) => !(l.tokens.length > 0 && l.tokens.every((t) => isTrailer(t.text))));
  const out: TextLine[] = [];
  for (let i = 0; i < kept.length; i++) {
    const line = kept[i]!;
    const next = kept[i + 1];
    if (next && parseQuantity(line.text, rules) === null && parseQuantity(next.text, rules) === null) {
      const text = `${line.text} ${next.text}`;
      if (parseQuantity(text, rules) !== null) {
        out.push({
          ...line,
          tokens: [...line.tokens, ...next.tokens],
          text,
          boxIndexes: [...line.boxIndexes, ...next.boxIndexes],
          confidence: Math.min(line.confidence, next.confidence),
        });
        i++;
        continue;
      }
    }
    out.push(line);
  }
  return out;
}

/** Parses text lines into a receipt draft (without validation flags; see validate/). */
export function parseLines(textLines: readonly TextLine[], options: Partial<ParseOptions> = {}): ReceiptDraft {
  const rules = options.rules ?? DEFAULT_RULES;
  const positioned = textLines.length > 0 && textLines.every((l) => l.top !== null);
  const lines = positioned ? textLines : tidyPastedLines(textLines, rules);
  let infos = readLines(lines, rules);
  if (!positioned) infos = pairDetachedAmounts(infos, rules);

  const b = new DraftBuilder();
  let printedTotalCents: number | null = null;
  let phase: 'header' | 'items' | 'after' = 'header';
  let headerText = '';
  let paymentSeen = false;
  let totalAfterDiscount = false;
  /** A total label without an amount was the previous line; its amount may be on the next. */
  let totalPending = false;
  /** The previous header line, when it can be an item name printed without a price. */
  let headerName: LineInfo | null = null;

  for (const lineInfo of infos) {
    let info = lineInfo;
    const label = info.label;
    const amount = info.amountCents;
    const is = (k: Parameters<typeof matchesKeyword>[1]): boolean => matchesKeyword(label, k, rules);

    if (phase === 'header') {
      const quantityWithTotal = amount !== null && amount > 0 && parseQuantity(label, rules) !== null;
      if (quantityWithTotal && headerName !== null) {
        // The name line above the first quantity line; it may also be header text (a seller's name).
        b.item({ ...headerName, amountFlags: [...headerName.amountFlags, 'name-from-header'] }, null);
      } else if (!isItemStart(info, rules) && !(amount === null && is('groupHeader'))) {
        headerText += `${label}\n`;
        headerName = amount === null && hasLetters(label, 3) && !isKeywordLine(label, rules) ? info : null;
        continue;
      } else if (headerName !== null && headerName.strayPrice) {
        // The line just above the first item has a price at the column that could not be
        // read as its price (e.g. "4,63 7"): it is the first item, kept with missing-price
        // as it would be anywhere else on the receipt.
        b.item(headerName, null);
      }
      phase = 'items';
    }

    if (phase === 'after') {
      const pending = totalPending;
      totalPending = false;
      if (pending && amount !== null && (label === '' || rules.currencyTokens.test(label))) {
        printedTotalCents = amount;
        continue;
      }
      if (is('payment') || is('vat')) paymentSeen = true;
      else if (!paymentSeen && amount !== null && amount < 0 && is('purchaseDiscount')) {
        b.purchaseDiscountCents += amount;
        totalAfterDiscount = true;
      } else if (!paymentSeen && totalAfterDiscount && amount !== null && is('total')) {
        printedTotalCents = amount;
        totalAfterDiscount = false;
      }
      continue;
    }

    // Item region.
    if (isSeparator(info, rules) || (amount === null && !hasLetters(label, 1))) continue;
    // "2 x 1,23" (pasted text) is a quantity line, not a price; "2 x 1,23  2,46" carries the total.
    const wholeQuantity = parseQuantity(info.text, rules);
    if (wholeQuantity) {
      b.quantity(wholeQuantity, { ...info, amountCents: null, amountFlags: [] });
      continue;
    }
    const labelQuantity = amount !== null && amount > 0 ? parseQuantity(label, rules) : null;
    if (labelQuantity) {
      b.quantity(labelQuantity, info);
      continue;
    }
    if (is('total') || is('vat')) {
      b.closeGroup(null, null);
      if (is('total')) {
        printedTotalCents = amount;
        totalPending = amount === null;
      } else paymentSeen = true;
      phase = 'after';
      continue;
    }
    if (is('rounding')) continue;
    if (amount === null && is('itemCount')) continue;
    if (amount === null) {
      if (is('groupHeader')) {
        b.closeGroup(null, null);
        b.group = { rows: [], header: groupHeaderPrice(label, rules) };
      } else if (hasLetters(label, 3)) b.item(info, null);
      continue;
    }
    if (is('payment')) info = { ...info, amountFlags: [...info.amountFlags, 'possible-payment'] };
    if (amount < 0 && is('purchaseDiscount')) b.purchaseDiscountCents += amount;
    else if (amount < 0 && (is('bottleReturn') || is('deposit'))) b.bottleReturn(info, amount);
    else if (is('deposit')) b.deposit(info, amount);
    else if (amount < 0) b.discount(info, amount);
    else if (is('discount') || is('purchaseDiscount')) {
      // A discount or purchase discount with a positive amount: the minus sign may be lost.
      // Never turned negative here (TV-08, TV-09): only flagged for checking.
      if (b.lastItem !== null) b.flag(b.lastItem, ['unsigned-discount']);
      b.item({ ...info, amountFlags: [...info.amountFlags, 'unsigned-discount'] }, amount);
    } else b.item(info, amount);
  }
  b.closeGroup(null, null);
  if (b.pendingQuantity) b.warnings.push('unattached-quantity');

  const allText = infos.map((i) => i.label).join('\n');
  return {
    chain: detectChain(headerText, rules) ?? detectChain(allText, rules),
    // Unit misreads in names; a row without a price keeps its text (it may hold a stray price).
    rows: b.rows.map((r) => (r.flags.includes('missing-price') ? r : { ...r, name: correctName(r.name, rules) })),
    groupDiscounts: b.groupDiscounts,
    purchaseDiscountCents: b.purchaseDiscountCents,
    printedTotalCents,
    warnings: b.warnings,
  };
}
