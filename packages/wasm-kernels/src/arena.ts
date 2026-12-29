// Browser-safe shared runtime for @fourjs/wasm-kernels micro-modules.
// Zero node:* imports; all module-scope state is lazy and pure for tree-shaking.

/** Minimal exports required by every @fourjs/wasm-kernels micro-module. */
export interface BaseWasmExports {
  readonly memory: WebAssembly.Memory;
  getScratchBase(): number;
}

/** Rounds a byte offset up to a 16-byte SIMD alignment boundary. */
export function align16(offset: number): number {
  return (offset + 15) & ~15;
}

let base64Lookup: Uint8Array | null = null;

function getBase64Lookup(): Uint8Array {
  if (base64Lookup !== null) return base64Lookup;
  const table = new Uint8Array(128);
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < alphabet.length; i += 1) {
    table[alphabet.charCodeAt(i)] = i;
  }
  base64Lookup = table;
  return table;
}

/**
 * Decodes a base64-encoded WebAssembly binary into a fresh `Uint8Array`.
 * Works identically in browsers, Node, and Bun with zero `node:*` imports.
 */
export function decodeBase64Wasm(b64: string): Uint8Array<ArrayBuffer> {
  const len = b64.length;
  let pad = 0;
  if (len >= 2 && b64.charCodeAt(len - 1) === 61) pad += 1;
  if (len >= 2 && b64.charCodeAt(len - 2) === 61) pad += 1;
  const outLen = ((len * 3) >> 2) - pad;
  const out = new Uint8Array(new ArrayBuffer(outLen));
  const lookup = getBase64Lookup();
  let p = 0;
  const limit = len - (pad > 0 ? 4 : 0);
  for (let i = 0; i < limit; i += 4) {
    const c0 = lookup[b64.charCodeAt(i)];
    const c1 = lookup[b64.charCodeAt(i + 1)];
    const c2 = lookup[b64.charCodeAt(i + 2)];
    const c3 = lookup[b64.charCodeAt(i + 3)];
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[p++] = (triple >> 16) & 255;
    out[p++] = (triple >> 8) & 255;
    out[p++] = triple & 255;
  }
  if (pad === 1) {
    const c0 = lookup[b64.charCodeAt(limit)];
    const c1 = lookup[b64.charCodeAt(limit + 1)];
    const c2 = lookup[b64.charCodeAt(limit + 2)];
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6);
    out[p++] = (triple >> 16) & 255;
    out[p++] = (triple >> 8) & 255;
  } else if (pad === 2) {
    const c0 = lookup[b64.charCodeAt(limit)];
    const c1 = lookup[b64.charCodeAt(limit + 1)];
    const triple = (c0 << 18) | (c1 << 12);
    out[p++] = (triple >> 16) & 255;
  }
  return out;
}

/** Shared minimal imports table for stub-runtime AssemblyScript modules. */
export const WASM_IMPORTS: WebAssembly.Imports = /* @__PURE__ */ (() => ({
  env: {
    /** Converts a kernel abort into a host exception. */
    abort(_msg: number, _file: number, _line: number, _col: number): void {
      throw new Error("WebAssembly kernel aborted");
    },
  },
}))();

/**
 * Persistent reusable scratch arena backed by WASM linear memory.
 * Caches typed-array views over `memory.buffer` and refreshes them ONLY when
 * `memory.grow(...)` replaces the underlying `ArrayBuffer`.
 */
export class WasmArena<TExports extends BaseWasmExports> {
  readonly exports: TExports;
  readonly memory: WebAssembly.Memory;
  readonly baseOffset: number;

  #buffer: ArrayBuffer;
  #u8: Uint8Array;
  #u16: Uint16Array;
  #i32: Int32Array;
  #u32: Uint32Array;
  #f32: Float32Array;
  #f64: Float64Array;

  constructor(exports: TExports) {
    this.exports = exports;
    this.memory = exports.memory;
    this.baseOffset = exports.getScratchBase() >>> 0;
    const buf = this.memory.buffer;
    this.#buffer = buf;
    this.#u8 = new Uint8Array(buf);
    this.#u16 = new Uint16Array(buf);
    this.#i32 = new Int32Array(buf);
    this.#u32 = new Uint32Array(buf);
    this.#f32 = new Float32Array(buf);
    this.#f64 = new Float64Array(buf);
  }

  /** Returns false if the host cannot provide the requested scratch space. */
  ensure(requiredScratchBytes: number): boolean {
    const neededTotal = this.baseOffset + requiredScratchBytes;
    // Each compiled micro-module caps linear memory at 16,384 pages.
    if (neededTotal > 16384 * 65536) return false;
    const currentBytes = this.memory.buffer.byteLength;
    if (neededTotal > currentBytes) {
      const pagesNeeded = Math.ceil((neededTotal - currentBytes) / 65536);
      const pagesToGrow = Math.max(pagesNeeded, (currentBytes >>> 16) >> 1);
      try {
        this.memory.grow(pagesToGrow);
      } catch {
        if (pagesToGrow === pagesNeeded) return false;
        try {
          this.memory.grow(pagesNeeded);
        } catch {
          return false;
        }
      }
    }
    if (this.memory.buffer !== this.#buffer) this.#refreshViews();
    return true;
  }

  #refreshViews(): void {
    const buf = this.memory.buffer;
    this.#buffer = buf;
    this.#u8 = new Uint8Array(buf);
    this.#u16 = new Uint16Array(buf);
    this.#i32 = new Int32Array(buf);
    this.#u32 = new Uint32Array(buf);
    this.#f32 = new Float32Array(buf);
    this.#f64 = new Float64Array(buf);
  }

  get u8(): Uint8Array {
    return this.#u8;
  }
  get u16(): Uint16Array {
    return this.#u16;
  }
  get i32(): Int32Array {
    return this.#i32;
  }
  get u32(): Uint32Array {
    return this.#u32;
  }
  get f32(): Float32Array {
    return this.#f32;
  }
  get f64(): Float64Array {
    return this.#f64;
  }
  get byteLength(): number {
    return this.#buffer.byteLength;
  }
}

let globalWasmEnabled = true;

/** Globally enables or disables WASM dispatch across all domain micro-modules. */
export function setWasmEnabled(enabled: boolean): void {
  globalWasmEnabled = enabled;
}

/** Returns whether WASM dispatch is currently enabled. */
export function isWasmEnabled(): boolean {
  return globalWasmEnabled;
}

/** Binary metadata for one compiled micro-module. */
export interface WasmDomainBinaryInfo {
  readonly domain: string;
  readonly rawBytes: number;
  readonly gzipBytes: number;
  readonly ready: boolean;
  readonly linearMemoryBytes: number;
}

/**
 * Lazy per-domain micro-module controller.
 * Compiles synchronously on first use (all micro-modules are < 4 KiB raw),
 * cleanly catching `RangeError` / CSP / unsupported-SIMD errors and falling
 * back to JS, while also exposing an async `init()` path.
 */
export interface DomainWasmRuntime<TExports extends BaseWasmExports> {
  readonly domain: string;
  readonly rawBytes: number;
  readonly gzipBytes: number;
  decodeBinary(): Uint8Array<ArrayBuffer>;
  tryInitSync(): boolean;
  init(): Promise<boolean>;
  isReady(): boolean;
  getInitError(): unknown;
  getArena(): WasmArena<TExports> | null;
  getModule(): WebAssembly.Module | null;
  createDedicatedInstance(): TExports | null;
  getBinaryInfo(): WasmDomainBinaryInfo;
}

/** Creates a lazy, tree-shakeable runtime controller for one WASM micro-module. */
export function createDomainRuntime<TExports extends BaseWasmExports>(
  domain: string,
  base64: string,
  rawBytes: number,
  gzipBytes: number,
): DomainWasmRuntime<TExports> {
  let compiledModule: WebAssembly.Module | null = null;
  let arena: WasmArena<TExports> | null = null;
  let initPromise: Promise<boolean> | null = null;
  let syncAttempted = false;
  let lastError: unknown = null;

  function decodeBinary(): Uint8Array<ArrayBuffer> {
    return decodeBase64Wasm(base64);
  }

  function tryInitSync(): boolean {
    if (arena !== null) return true;
    if (syncAttempted) return false;
    syncAttempted = true;
    if (typeof WebAssembly === "undefined") {
      lastError = new Error("WebAssembly is not available");
      return false;
    }
    try {
      const bytes = decodeBase64Wasm(base64);
      if (!WebAssembly.validate(bytes)) {
        lastError = new Error(
          `WebAssembly SIMD binary (${domain}) failed validation`,
        );
        return false;
      }
      const mod = new WebAssembly.Module(bytes);
      const inst = new WebAssembly.Instance(mod, WASM_IMPORTS);
      compiledModule = mod;
      arena = new WasmArena(inst.exports as unknown as TExports);
      lastError = null;
      return true;
    } catch (err) {
      lastError = err;
      return false;
    }
  }

  function init(): Promise<boolean> {
    if (arena !== null) return Promise.resolve(true);
    if (initPromise !== null) return initPromise;
    if (typeof WebAssembly === "undefined") {
      lastError = new Error("WebAssembly is not available");
      return Promise.resolve(false);
    }
    initPromise = (async () => {
      try {
        const bytes = decodeBase64Wasm(base64);
        if (!WebAssembly.validate(bytes)) {
          lastError = new Error(
            `WebAssembly SIMD binary (${domain}) failed validation`,
          );
          return false;
        }
        const mod = await WebAssembly.compile(bytes);
        const inst = await WebAssembly.instantiate(mod, WASM_IMPORTS);
        compiledModule = mod;
        arena = new WasmArena(inst.exports as unknown as TExports);
        lastError = null;
        return true;
      } catch (err) {
        lastError = err;
        return false;
      }
    })().finally(() => {
      initPromise = null;
    });
    return initPromise;
  }

  function getArena(): WasmArena<TExports> | null {
    if (!globalWasmEnabled) return null;
    if (arena !== null) return arena;
    if (!syncAttempted) tryInitSync();
    return arena;
  }

  function getModule(): WebAssembly.Module | null {
    if (!globalWasmEnabled) return null;
    if (compiledModule !== null) return compiledModule;
    if (!syncAttempted) tryInitSync();
    return compiledModule;
  }

  function createDedicatedInstance(): TExports | null {
    const mod = getModule();
    if (mod === null) return null;
    try {
      const inst = new WebAssembly.Instance(mod, WASM_IMPORTS);
      return inst.exports as unknown as TExports;
    } catch (err) {
      lastError = err;
      return null;
    }
  }

  return {
    domain,
    rawBytes,
    gzipBytes,
    decodeBinary,
    tryInitSync,
    init,
    isReady: () => globalWasmEnabled && arena !== null,
    getInitError: () => lastError,
    getArena,
    getModule,
    createDedicatedInstance,
    getBinaryInfo: () => ({
      domain,
      rawBytes,
      gzipBytes,
      ready: arena !== null,
      linearMemoryBytes: arena !== null ? arena.byteLength : 0,
    }),
  };
}
