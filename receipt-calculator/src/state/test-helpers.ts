/** Test helpers: drafts with invented values (never real receipt content). */
import type { DraftRow, ReceiptDraft } from '../../../shared/receipt-core/types.ts';

export function draftRow(fields: Partial<DraftRow> & Pick<DraftRow, 'name' | 'totalCents'>): DraftRow {
  return {
    type: 'item',
    quantity: null,
    unit: null,
    unitPriceCents: null,
    discountCents: 0,
    depositCents: 0,
    confidence: 1,
    flags: [],
    sourceBoxes: [],
    ...fields,
  };
}

export function draft(rows: DraftRow[], extra: Partial<ReceiptDraft> = {}): ReceiptDraft {
  return { chain: null, rows, groupDiscounts: [], purchaseDiscountCents: 0, printedTotalCents: null, warnings: [], ...extra };
}
