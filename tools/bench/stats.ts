/** Counts with a Wilson 95 % confidence interval (IMPLEMENTATION_PLAN B5, "Pienen aineiston tulkinta"). */

const Z_95 = 1.959963984540054;

export interface Ratio {
  /** Numerator. */
  k: number;
  /** Denominator. */
  n: number;
  /** k / n; null ("ei määritelty") when n = 0. */
  rate: number | null;
  /** Wilson interval bounds; null when n = 0. */
  low: number | null;
  high: number | null;
}

export function wilsonInterval(k: number, n: number): { low: number; high: number } | null {
  if (n <= 0) return null;
  const p = k / n;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (Z_95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    low: k === 0 ? 0 : Math.max(0, centre - half),
    high: k === n ? 1 : Math.min(1, centre + half),
  };
}

export function ratio(k: number, n: number): Ratio {
  if (n <= 0) return { k, n, rate: null, low: null, high: null };
  const ci = wilsonInterval(k, n);
  return { k, n, rate: k / n, low: ci ? ci.low : null, high: ci ? ci.high : null };
}

function pct(x: number): string {
  return (x * 100).toFixed(1).replace('.', ',');
}

export function formatRatio(r: Ratio): string {
  if (r.rate === null || r.low === null || r.high === null) return `ei määritelty (${r.k}/${r.n})`;
  return `${r.k}/${r.n} = ${pct(r.rate)} % (95 % luottamusväli ${pct(r.low)}–${pct(r.high)} %)`;
}
