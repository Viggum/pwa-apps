/**
 * Minimal Node typings for the bench CLI. @types/node is not a dependency (no new
 * dependencies without permission), so only the few functions the CLI uses are declared.
 */
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readFileSync(path: string): Uint8Array;
  export function writeFileSync(path: string, data: string, encoding: 'utf8'): void;
  export function writeFileSync(path: string, data: Uint8Array): void;
  export function readdirSync(path: string): string[];
  export function existsSync(path: string): boolean;
  export function mkdirSync(path: string, options: { recursive: boolean }): void;
}
declare module 'node:path' {
  export function join(...parts: string[]): string;
  export function dirname(path: string): string;
}
declare module 'node:url' {
  export function fileURLToPath(url: URL | string): string;
}
declare module 'node:zlib' {
  export function inflateSync(data: Uint8Array, options?: { maxOutputLength?: number }): Uint8Array;
}
declare const process: {
  memoryUsage(): { rss: number; heapUsed: number; external: number; arrayBuffers: number };
  argv: string[];
  exitCode: number | undefined;
  stdout: { write(text: string): void };
  stderr: { write(text: string): void };
};
