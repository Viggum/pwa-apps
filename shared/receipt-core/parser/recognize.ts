/**
 * Engine-independent pipeline (B3, TV-12): TextBox[] -> lines -> draft -> checks.
 * Every recognition method ends here, so the parser never depends on the engine.
 */
import type { ReceiptDraft, TextBox } from '../types.ts';
import type { PdfTextResult } from '../engines/pdf-text.ts';
import { buildLines, DEFAULT_LINE_OPTIONS, type LineOptions } from '../layout/lines.ts';
import { DEFAULT_VALIDATION_OPTIONS, validateDraft, type ValidationOptions } from '../validate/validate-draft.ts';
import { DEFAULT_RULES, type Rules } from './rules.ts';
import { parseLines } from './parse-receipt.ts';

export interface RecognizeOptions {
  lines: LineOptions;
  rules: Rules;
  validation: ValidationOptions;
}

export function draftFromBoxes(boxes: readonly TextBox[], options: Partial<RecognizeOptions> = {}): ReceiptDraft {
  const lines = buildLines(boxes, options.lines ?? DEFAULT_LINE_OPTIONS);
  const draft = parseLines(lines, { rules: options.rules ?? DEFAULT_RULES });
  return validateDraft(draft, options.validation ?? DEFAULT_VALIDATION_OPTIONS);
}

/** M5: a PDF without a text layer gives an empty draft with the warning no-text-layer (needs image recognition). */
export function draftFromPdfText(result: PdfTextResult, options: Partial<RecognizeOptions> = {}): ReceiptDraft {
  const draft = draftFromBoxes(result.boxes, options);
  return result.hasTextLayer ? draft : { ...draft, warnings: ['no-text-layer', ...draft.warnings] };
}
