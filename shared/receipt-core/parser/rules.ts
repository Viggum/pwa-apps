/**
 * Compiled receipt vocabulary and price formats. The data lives in receipt-rules.json
 * (B4: keywords and price formats as data); this module only compiles and applies it.
 * All functions are pure.
 */
import rulesJson from './receipt-rules.json' with { type: 'json' };
import type { QuantityUnit } from '../types.ts';

export interface RulesData {
  money: string;
  digitCorrections: Record<string, string>;
  trailingCodes: string;
  trailingCodeMisreads: string;
  unitTokens: string;
  currencyTokens: string;
  separator: string;
  nameCorrections: { pattern: string; replacement: string; lastTokenOnly: boolean }[];
  quantity: { unit: QuantityUnit; pattern: string }[];
  keywords: Record<KeywordClass, string>;
  chains: { name: string; pattern: string }[];
}

export const KEYWORD_CLASSES = [
  'total', 'payment', 'vat', 'rounding', 'deposit', 'bottleReturn', 'purchaseDiscount', 'groupHeader', 'discount', 'itemCount',
] as const;
export type KeywordClass = (typeof KEYWORD_CLASSES)[number];

export interface Rules {
  money: RegExp;
  digitCorrections: ReadonlyMap<string, string>;
  /** VAT codes printed after a price (case-sensitive: "1,23 B"). */
  trailingCodes: RegExp;
  /** A VAT code read as a digit ("1,23 4"); accepted only directly after a price. */
  trailingCodeMisreads: RegExp;
  /** Units ("0,25 l"): a number before a unit is never a price. */
  unitTokens: RegExp;
  currencyTokens: RegExp;
  separator: RegExp;
  /** Misread units in item names ("75m1" -> "75ml"), whole tokens, case-sensitive. */
  nameCorrections: { pattern: RegExp; replacement: string; lastTokenOnly: boolean }[];
  quantity: { unit: QuantityUnit; pattern: RegExp }[];
  keywords: Record<KeywordClass, RegExp>;
  chains: { name: string; pattern: RegExp }[];
}

const re = (source: string): RegExp => new RegExp(source, 'iu');

/** Compiles rule data; throws on an invalid pattern or a missing keyword class. */
export function compileRules(data: RulesData): Rules {
  const keywords = {} as Record<KeywordClass, RegExp>;
  for (const k of KEYWORD_CLASSES) {
    const source = data.keywords[k];
    if (typeof source !== 'string') throw new Error(`receipt rules: keyword class ${k} missing`);
    keywords[k] = re(source);
  }
  return {
    money: new RegExp(data.money, 'u'),
    digitCorrections: new Map(Object.entries(data.digitCorrections)),
    trailingCodes: new RegExp(data.trailingCodes, 'u'),
    trailingCodeMisreads: new RegExp(data.trailingCodeMisreads, 'u'),
    unitTokens: re(data.unitTokens),
    currencyTokens: re(data.currencyTokens),
    separator: re(data.separator),
    nameCorrections: data.nameCorrections.map((c) => ({ pattern: new RegExp(c.pattern, 'u'), replacement: c.replacement, lastTokenOnly: c.lastTokenOnly })),
    quantity: data.quantity.map((q) => ({ unit: q.unit, pattern: re(q.pattern) })),
    keywords,
    chains: data.chains.map((c) => ({ name: c.name, pattern: re(c.pattern) })),
  };
}

export const DEFAULT_RULES: Rules = compileRules(rulesJson as RulesData);

export interface Money {
  cents: number;
  /** True when letters were read as digits (e.g. O -> 0) to make the token a price. */
  corrected: boolean;
}

function matchMoney(token: string, rules: Rules): number | null {
  const m = rules.money.exec(token);
  if (!m?.groups) return null;
  const { lead, int, dec, trail } = m.groups;
  if (int === undefined || dec === undefined) return null;
  if (lead !== undefined && trail !== undefined) return null;
  const cents = Number(int.replace(/\D/gu, '')) * 100 + Number(dec); // "1.034" -> 1034
  return lead !== undefined || trail !== undefined ? -cents : cents;
}

/**
 * Reads a price token such as "1,23", "-0,45", "0,45-" or "€12,34" as integer cents.
 * Letters that look like digits are corrected only when the token has a decimal
 * separator followed by two characters and at least one real digit (B4: corrections only
 * in price fields), and the correction is reported.
 */
export function parseMoney(token: string, rules: Rules = DEFAULT_RULES): Money | null {
  const cents = matchMoney(token, rules);
  if (cents !== null) return { cents, corrected: false };
  if (!/\d/u.test(token) || !/[,.].{2}[-−–]?$/u.test(token)) return null;
  const fixed = [...token].map((ch) => rules.digitCorrections.get(ch) ?? ch).join('');
  if (fixed === token) return null;
  const fixedCents = matchMoney(fixed, rules);
  return fixedCents === null ? null : { cents: fixedCents, corrected: true };
}

/** Exact cents of a price string already known to have two decimals ("1,23" -> 123). */
function priceCents(text: string): number | null {
  const m = /^(\d{1,6})[,.](\d{2})$/u.exec(text);
  return m ? Number(m[1]) * 100 + Number(m[2]) : null;
}

export interface QuantityInfo {
  quantity: number;
  unit: QuantityUnit;
  unitPriceCents: number;
  /** Quantity in thousandths (pcs: count × 1000), for exact integer checks. */
  quantityMilli: number;
}

/** Recognises a quantity or weight line such as "2 KPL 1,23 €/KPL" or "0,456 KG 1,23 €/KG". */
export function parseQuantity(label: string, rules: Rules = DEFAULT_RULES): QuantityInfo | null {
  const text = label.replace(/\s+/gu, ' ').trim();
  for (const q of rules.quantity) {
    const m = q.pattern.exec(text);
    const qty = m?.groups?.qty;
    const price = m?.groups?.price;
    if (qty === undefined || price === undefined) continue;
    const unitPriceCents = priceCents(price);
    if (unitPriceCents === null) continue;
    const [whole = '0', frac = ''] = qty.split(/[,.]/u);
    const quantityMilli = Number(whole) * 1000 + Number(frac.padEnd(3, '0'));
    if (quantityMilli === 0) continue;
    return { quantity: quantityMilli / 1000, unit: q.unit, unitPriceCents, quantityMilli };
  }
  return null;
}

/** Quantity × unit price in cents, rounded half up, using integers only. */
export function extendedPriceCents(q: QuantityInfo): number {
  return Math.floor((q.quantityMilli * q.unitPriceCents + 500) / 1000);
}

/**
 * Corrects misread units in an item name token by token (the first matching rule per
 * token). Names only: prices and quantities are parsed before and never changed.
 */
export function correctName(name: string, rules: Rules = DEFAULT_RULES): string {
  const tokens = name.split(' ');
  return tokens
    .map((token, i) => {
      const last = i === tokens.length - 1;
      const rule = rules.nameCorrections.find((c) => (last || !c.lastTokenOnly) && c.pattern.test(token));
      return rule ? token.replace(rule.pattern, rule.replacement) : token;
    })
    .join(' ');
}

export function matchesKeyword(label: string, kind: KeywordClass, rules: Rules = DEFAULT_RULES): boolean {
  return rules.keywords[kind].test(label);
}

/** Price printed in a group header such as "3 KPL/4,80 EUR"; null if not printed. */
export function groupHeaderPrice(label: string, rules: Rules = DEFAULT_RULES): { count: number; cents: number } | null {
  const m = rules.keywords.groupHeader.exec(label);
  const count = m?.groups?.count;
  const price = m?.groups?.price;
  if (count === undefined || price === undefined) return null;
  const cents = priceCents(price);
  return cents === null ? null : { count: Number(count), cents };
}

export function detectChain(text: string, rules: Rules = DEFAULT_RULES): string | null {
  for (const c of rules.chains) if (c.pattern.test(text)) return c.name;
  return null;
}
