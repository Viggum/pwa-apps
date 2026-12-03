/**
 * Format of a verified answer: testdata/answers/<id>.json (IMPLEMENTATION_PLAN B5).
 * Answers live only in testdata/ and are never committed (TS-06).
 */
import type { ReceiptContent } from '../../shared/receipt-core/types.ts';

export const ANSWER_SCHEMA_VERSION = 1;

/** dev = rules may be developed against it; test = only aggregate results are looked at. */
export type ReceiptSet = 'dev' | 'test';

/** Features used to balance the dev/test split and to read results. */
export const RECEIPT_TAGS = [
  'pdf-text', // PDF with a text layer (M5)
  'pdf-scanned', // PDF without a text layer
  'photo',
  'screenshot', // screenshot of a digital receipt
  'item-discount',
  'purchase-discount',
  'group-discount', // discount shared by several rows
  'deposit',
  'bottle-return',
  'weighed',
  'multi-piece',
  'long',
  'faded',
  'crumpled',
  'skewed',
  'low-resolution',
] as const;

export type ReceiptTag = (typeof RECEIPT_TAGS)[number];

export interface Answer extends ReceiptContent {
  schemaVersion: typeof ANSWER_SCHEMA_VERSION;
  /** Stable id, e.g. "r01". */
  id: string;
  /** Path of the receipt file relative to testdata/, e.g. "receipts/x.jpeg". */
  file: string;
  set: ReceiptSet;
  tags: ReceiptTag[];
  /** Only the user sets this to true after checking the answer against the receipt. */
  verified: boolean;
  /** Free-form notes: unclear characters, assumptions to check, etc. */
  notes: string[];
}
