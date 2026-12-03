/**
 * Measures the WebAssembly memory of the inference engine (B8: memory on the iPhone).
 * Wraps WebAssembly.instantiate and instantiateStreaming to remember every Memory that
 * is imported or exported; must be installed before the engine instantiates its module.
 * The memory only grows, so its size at the end of a run is its peak. Used by the bench
 * (Node) and the recognition worker (browser); no environment-specific code.
 */

type Instantiate = (...args: unknown[]) => Promise<unknown>;

/** Installs the wrapper on `wasm` (globalThis.WebAssembly) and returns a size reader. */
export function watchWasmMemory(wasm: typeof WebAssembly = WebAssembly): () => number | null {
  const memories = new Set<WebAssembly.Memory>();
  const collect = (values: Iterable<unknown>): void => {
    for (const v of values) if (v instanceof wasm.Memory) memories.add(v);
  };
  const instanceOf = (result: unknown): WebAssembly.Instance | null => {
    if (result instanceof wasm.Instance) return result;
    const instance = (result as { instance?: unknown } | null)?.instance;
    return instance instanceof wasm.Instance ? instance : null;
  };
  const wrap = (original: Instantiate): Instantiate =>
    async (...args: unknown[]): Promise<unknown> => {
      const imports = args[1];
      if (typeof imports === 'object' && imports !== null) {
        for (const ns of Object.values(imports)) if (typeof ns === 'object' && ns !== null) collect(Object.values(ns));
      }
      const result = await original.apply(wasm, args);
      const instance = instanceOf(result);
      if (instance) collect(Object.values(instance.exports));
      return result;
    };
  wasm.instantiate = wrap(wasm.instantiate as Instantiate) as typeof WebAssembly.instantiate;
  if (typeof wasm.instantiateStreaming === 'function') {
    wasm.instantiateStreaming = wrap(wasm.instantiateStreaming as Instantiate) as typeof WebAssembly.instantiateStreaming;
  }
  return () => (memories.size === 0 ? null : [...memories].reduce((sum, m) => sum + m.buffer.byteLength, 0));
}
