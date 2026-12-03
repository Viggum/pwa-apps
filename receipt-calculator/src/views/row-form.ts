/**
 * The row editor's fields (VR-06, VR-07): from a row to text and back, with Finnish
 * messages. Signs follow the receipt's meaning so the user can type either: a discount
 * and a bottle return are always ≤ 0, a deposit ≥ 0. The total is never computed from
 * quantity × price ("Hintoja ei koskaan muuteta automaattisesti"); a mismatch is shown.
 */
import { formatCents } from '../../../shared/ui/format.ts';
import { extendedCents, hasQuantityMismatch } from '../../../shared/receipt-core/validate/validate-draft.ts';
import type { RowType } from '../../../shared/receipt-core/types.ts';
import { MAX_NAME_LENGTH, type CalcRow, type NewRow } from '../state/calculation.ts';
import { centsInput, parseEuroCents, parseQuantity, quantityInput } from './input-parse.ts';

export interface RowFormValues {
  type: RowType;
  name: string;
  quantity: string;
  unit: 'pcs' | 'kg';
  unitPrice: string;
  discount: string;
  deposit: string;
  total: string;
}

export type RowField = keyof RowFormValues;

export const emptyRowForm = (): RowFormValues => ({ type: 'item', name: '', quantity: '', unit: 'pcs', unitPrice: '', discount: '', deposit: '', total: '' });

export function rowFormValues(row: CalcRow): RowFormValues {
  return {
    type: row.type,
    name: row.name,
    quantity: quantityInput(row.quantity),
    unit: row.unit ?? 'pcs',
    unitPrice: centsInput(row.unitPriceCents),
    discount: row.discountCents === 0 ? '' : centsInput(row.discountCents),
    deposit: row.depositCents === 0 ? '' : centsInput(row.depositCents),
    total: centsInput(row.totalCents),
  };
}

/** All fields of a row, as accepted by updateRow and addRow. */
export type RowFields = Required<NewRow>;

export type RowFormResult = { ok: true; fields: RowFields } | { ok: false; errors: Partial<Record<RowField, string>> };

/** −|cents|, but 0 stays 0 (never −0, which would differ in comparisons and storage). */
const negative = (cents: number): number => (cents === 0 ? 0 : -Math.abs(cents));

export function parseRowForm(values: RowFormValues): RowFormResult {
  const errors: Partial<Record<RowField, string>> = {};
  const name = values.name.trim();
  if (name.length > MAX_NAME_LENGTH) errors.name = 'Nimi on liian pitkä.';
  if (values.type === 'item' && name === '') errors.name = 'Anna tuotteen nimi.';

  const quantity = parseQuantity(values.quantity);
  if (!quantity.ok) errors.quantity = quantity.error;
  const unitPrice = parseEuroCents(values.unitPrice);
  if (!unitPrice.ok) errors.unitPrice = unitPrice.error;
  else if (unitPrice.value !== null && unitPrice.value < 0) errors.unitPrice = 'Yksikköhinta ei voi olla negatiivinen.';
  const discount = parseEuroCents(values.discount);
  if (!discount.ok) errors.discount = discount.error;
  const deposit = parseEuroCents(values.deposit);
  if (!deposit.ok) errors.deposit = deposit.error;
  else if (deposit.value !== null && deposit.value < 0) errors.deposit = 'Pantti ei voi olla negatiivinen.';
  const total = parseEuroCents(values.total);
  if (!total.ok) errors.total = total.error;
  else if (total.value === null) errors.total = 'Anna rivin summa kuitilta.';

  if (!quantity.ok || !unitPrice.ok || !discount.ok || !deposit.ok || !total.ok || Object.keys(errors).length > 0) return { ok: false, errors };

  const totalCents = total.value!;
  return {
    ok: true,
    fields: {
      type: values.type,
      name,
      quantity: quantity.value,
      unit: quantity.value === null ? null : values.unit,
      unitPriceCents: unitPrice.value,
      // A discount reduces and a bottle return pays back, whichever sign was typed.
      discountCents: negative(discount.value ?? 0),
      depositCents: deposit.value ?? 0,
      totalCents: values.type === 'bottle-return' ? negative(totalCents) : totalCents,
    },
  };
}

/**
 * Under the fields while typing, or '': quantity × unit price against the row's price,
 * and the price without discount and deposit, which the receipt usually prints on
 * separate lines (the total must include them, A5).
 */
export function quantityHint(values: RowFormValues): string {
  const parsed = parseRowForm(values);
  if (!parsed.ok) return '';
  const row = parsed.fields;
  const product = extendedCents(row);
  // The comparison is before the row's discount and deposit, as on the receipt (TV-09).
  const before = row.totalCents - row.discountCents - row.depositCents;
  const extra = row.discountCents !== 0 || row.depositCents !== 0 ? ' ennen alennusta ja panttia' : '';
  if (product === null) return extra === '' ? '' : `Rivin hinta${extra}: ${formatCents(before)} €.`;
  return hasQuantityMismatch(row)
    ? `Määrä × hinta = ${formatCents(product)} €, mutta rivin hinta${extra} on ${formatCents(before)} €. Tarkista kuitilta; summaa ei muuteta itsestään.`
    : `Määrä × hinta = ${formatCents(product)} € täsmää.`;
}
