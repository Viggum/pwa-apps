import { describe, expect, it } from 'vitest';
import { watchWasmMemory } from './wasm-memory.ts';

/** Smallest module that exports one memory of one 64 KiB page. */
const EXPORTS_MEMORY = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // header
  0x05, 0x03, 0x01, 0x00, 0x01, // memory section: 1 memory, min 1 page
  0x07, 0x05, 0x01, 0x01, 0x6d, 0x02, 0x00, // export section: "m" = memory 0
]);

/** A copy of the namespace so the global WebAssembly is left untouched. */
function namespace(): typeof WebAssembly {
  return { Memory: WebAssembly.Memory, Instance: WebAssembly.Instance, Module: WebAssembly.Module, instantiate: WebAssembly.instantiate } as unknown as typeof WebAssembly;
}

describe('watchWasmMemory', () => {
  it('is null before any module is instantiated', () => {
    expect(watchWasmMemory(namespace())()).toBeNull();
  });

  it('measures an exported memory, including later growth', async () => {
    const wasm = namespace();
    const size = watchWasmMemory(wasm);
    const { instance } = await wasm.instantiate(EXPORTS_MEMORY);
    expect(size()).toBe(65536);
    (instance.exports.m as WebAssembly.Memory).grow(2);
    expect(size()).toBe(3 * 65536);
  });

  it('measures an imported memory and an instance from a compiled module', async () => {
    const wasm = namespace();
    const size = watchWasmMemory(wasm);
    const imported = new WebAssembly.Memory({ initial: 2 });
    const module = new WebAssembly.Module(EXPORTS_MEMORY);
    await wasm.instantiate(module, { env: { memory: imported } });
    expect(size()).toBe(3 * 65536);
  });
});
