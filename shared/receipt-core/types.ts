/**
 * Shared data structures of the recognition core (IMPLEMENTATION_PLAN B3).
 * Every recognition method produces TextBox[]; the parser turns them into a
 * ReceiptDraft. The benchmark compares ReceiptDrafts against verified answers.
 * Money is always in integer cents.
 */

/** Recognition methods of the prototype (B2). */
export type MethodId = 'M1' | 'M2' | 'M3' | 'M4' | 'M5';

export interface Point {
  x: number;
  y: number;
}

/** Corners in image pixels, clockwise from top-left. */
export type Quad = readonly [Point, Point, Point, Point];

export interface TextBox {
  text: string;
  /** Position in the image; null when the method gives no positions (M4 pasted text). */
  quad: Quad | null;
  /** Recognition confidence 0–1. */
  confidence: number;
  source: MethodId;
}

/** Row types that are split between me and the friend (A5). */
export type RowType = 'item' | 'bottle-return';

export type QuantityUnit = 'pcs' | 'kg';

export interface ReceiptRow {
  type: RowType;
  /** Name as printed on the receipt. */
  name: string;
  /** Count (pcs) or weight (kg, e.g. 0.456) when printed; null when not printed (one piece). */
  quantity: number | null;
  unit: QuantityUnit | null;
  /** Unit price in cents (€/pcs or €/kg) when printed; null otherwise. */
  unitPriceCents: number | null;
  /** Item-specific discounts in cents, ≤ 0, already included in totalCents. */
  discountCents: number;
  /** Deposit (pantti) in cents, ≥ 0, already included in totalCents. */
  depositCents: number;
  /** aᵢ: final row total in cents incl. discount and deposit; negative for bottle returns. */
  totalCents: number;
}

/** Recognition-time extras of a row (not part of the verified answers). */
export interface DraftRow extends ReceiptRow {
  /** Row confidence 0–1. */
  confidence: number;
  /** Reasons the row is uncertain (B4 "Tarkistukset ja varmuus"); empty when certain. */
  flags: string[];
  /** Indexes into the TextBox[] the row was built from. */
  sourceBoxes: number[];
}

/**
 * A discount shared by several item rows (e.g. "5 kpl 10 eurolla" across
 * different products). It is allocated to its rows in proportion to their
 * totals (A5) and is NOT included in the rows' totalCents.
 */
export interface GroupDiscount {
  /** Indexes into rows (item rows only, each row in at most one group). */
  rowIndexes: number[];
  /** G: the discount in cents, ≤ 0. */
  discountCents: number;
}

export interface ReceiptContent<Row extends ReceiptRow = ReceiptRow> {
  /** Store chain when recognised, e.g. "Prisma", "Lidl", "K-Citymarket", "K-Market". */
  chain: string | null;
  rows: Row[];
  /** Discounts shared by several rows; empty when none. */
  groupDiscounts: GroupDiscount[];
  /** D: whole-purchase discount in cents, ≤ 0 (0 = none). */
  purchaseDiscountCents: number;
  /** Total printed on the receipt (YHTEENSÄ) in cents; null if not found. */
  printedTotalCents: number | null;
}

/** Parser output. */
export interface ReceiptDraft extends ReceiptContent<DraftRow> {
  warnings: string[];
}
