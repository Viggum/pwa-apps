import { describe, expect, it } from 'vitest';
import { integrityProblem, sha256Hex, verifiedModel } from './model-integrity.ts';

const abc = new TextEncoder().encode('abc');
// SHA-256("abc"), FIPS 180-2 test vector.
const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

describe('model integrity', () => {
  it('hashes with SHA-256', async () => {
    expect(await sha256Hex(abc)).toBe(ABC_SHA256);
  });

  it('accepts a matching file and rejects a wrong size or checksum', async () => {
    expect(await verifiedModel(abc, { name: 'x', bytes: 3, sha256: ABC_SHA256 })).toBe(abc);
    expect(await integrityProblem(abc, { name: 'x', bytes: 4, sha256: ABC_SHA256 })).toMatch(/size 3/);
    await expect(verifiedModel(abc, { name: 'm/x.onnx', bytes: 3, sha256: '0'.repeat(64) })).rejects.toThrow(/m\/x\.onnx.*SHA-256/);
  });
});
