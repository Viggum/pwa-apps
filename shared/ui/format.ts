/** Formatting shared by the apps. No DOM, so it can be tested in Node. Money stays in integer cents. */

/** 123 → "1,23", -5 → "-0,05" (integer arithmetic only). */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kt`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mt`;
}

/** Quantity text: "0,456 kg", "2 kpl" or "". */
export function formatQuantity(quantity: number | null, unit: 'pcs' | 'kg' | null): string {
  if (quantity === null) return '';
  return `${String(quantity).replace('.', ',')} ${unit === 'kg' ? 'kg' : 'kpl'}`;
}
