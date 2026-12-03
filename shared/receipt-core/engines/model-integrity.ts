/**
 * Checks model and language data files against their locked size and SHA-256 every time
 * they are used, not only when downloaded (TS-01). Uses Web Crypto (crypto.subtle), which
 * exists in Node, browsers and workers (secure contexts), so it runs in both environments.
 */

export interface ExpectedFile {
  /** Name for error messages (e.g. the path under models/). */
  name: string;
  bytes: number;
  /** Lower-case hex. */
  sha256: string;
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  // digest does not accept views on shared buffers, so only those are copied: a model
  // file of ~100 MB would otherwise exist twice in memory during the check.
  const view = data.buffer instanceof ArrayBuffer ? (data as Uint8Array<ArrayBuffer>) : new Uint8Array(data);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', view));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Returns a description of the mismatch, or null when size and checksum match. */
export async function integrityProblem(data: Uint8Array, expected: ExpectedFile): Promise<string | null> {
  if (data.byteLength !== expected.bytes) return `size ${data.byteLength}, expected ${expected.bytes}`;
  const hash = await sha256Hex(data);
  return hash === expected.sha256 ? null : `SHA-256 ${hash}, expected ${expected.sha256}`;
}

/** Throws when the file does not match; returns the data unchanged otherwise. */
export async function verifiedModel(data: Uint8Array, expected: ExpectedFile): Promise<Uint8Array> {
  const problem = await integrityProblem(data, expected);
  if (problem !== null) throw new Error(`Model file ${expected.name} failed the integrity check: ${problem}.`);
  return data;
}
