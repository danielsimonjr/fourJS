// @fourjs/wasm-kernels/render — Tree-shakeable WASM radix-sort kernels for @fourjs/render.

import {
  align16,
  createDomainRuntime,
  isWasmEnabled,
  setWasmEnabled,
  type BaseWasmExports,
  type DomainWasmRuntime,
  type WasmArena,
} from "./arena.js";
import {
  WASM_BASE64,
  WASM_GZIP_BYTES,
  WASM_RAW_BYTES,
} from "./render-binary.js";

/** Raw exports of `assembly/render.ts`. */
export interface RenderWasmExports extends BaseWasmExports {
  radixSortF64Indexed(
    keysF64Ptr: number,
    idxInOutPtr: number,
    scratchPtr: number,
    count: number,
    descending: number,
  ): void;

  radixSortFloat32Keys(
    keysF32Ptr: number,
    outIdxPtr: number,
    scratchPtr: number,
    count: number,
    descending: number,
  ): void;
}

/** Calibrated threshold where WASM radix sort beats JS TypedArray.sort. */
export const RENDER_RADIX_SORT_WASM_THRESHOLD = 256;

/** Lazy runtime controller for the render WASM micro-module. */
export const renderWasmRuntime: DomainWasmRuntime<RenderWasmExports> =
  /* @__PURE__ */ createDomainRuntime<RenderWasmExports>(
    "render",
    WASM_BASE64,
    WASM_RAW_BYTES,
    WASM_GZIP_BYTES,
  );

export { isWasmEnabled, setWasmEnabled };
export type { WasmArena };

/**
 * Stable O(N) LSD radix sort of `indices[0..count-1]` ordered by `keys[0..count-1]` (Float64).
 * Bit-exact ordering vs `indices.sort((a, b) => keys[a] - keys[b])`.
 * Returns `true` if WASM executed, `false` to run JS fallback.
 */
export function runWasmRadixSortF64Indexed(
  keys: Float64Array,
  indices: Uint32Array,
  count: number,
  descending: boolean,
): boolean {
  const arena = renderWasmRuntime.getArena();
  if (arena === null) return false;

  const keyBytes = count * 8;
  const idxBytes = count * 4;
  const scratchBytes = 1024 + keyBytes * 2 + idxBytes;
  if (!arena.ensure(keyBytes + idxBytes + scratchBytes + 96)) return false;

  const keysPtr = arena.baseOffset;
  const idxPtr = align16(keysPtr + keyBytes);
  const scratchPtr = align16(idxPtr + idxBytes);

  arena.f64.set(keys.subarray(0, count), keysPtr >>> 3);
  arena.u32.set(indices.subarray(0, count), idxPtr >>> 2);

  arena.exports.radixSortF64Indexed(
    keysPtr,
    idxPtr,
    scratchPtr,
    count,
    descending ? 1 : 0,
  );

  indices.set(arena.u32.subarray(idxPtr >>> 2, (idxPtr >>> 2) + count));
  return true;
}

/**
 * Stable O(N) LSD radix sort on Float32 keys, writing permutation `0..count-1` into `outIndices`.
 */
export function runWasmRadixSortFloat32Keys(
  keys: Float32Array,
  outIndices: Uint32Array,
  count: number,
  descending: boolean,
): boolean {
  const arena = renderWasmRuntime.getArena();
  if (arena === null) return false;

  const keyBytes = count * 4;
  const scratchBytes = 1024 + keyBytes * 3;
  if (!arena.ensure(keyBytes * 2 + scratchBytes + 64)) return false;

  const keysPtr = arena.baseOffset;
  const outPtr = align16(keysPtr + keyBytes);
  const scratchPtr = align16(outPtr + keyBytes);

  arena.f32.set(keys.subarray(0, count), keysPtr >>> 2);
  arena.exports.radixSortFloat32Keys(
    keysPtr,
    outPtr,
    scratchPtr,
    count,
    descending ? 1 : 0,
  );
  outIndices.set(arena.u32.subarray(outPtr >>> 2, (outPtr >>> 2) + count));
  return true;
}
