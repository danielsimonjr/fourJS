// @fourjs/wasm-kernels/geometry-normals — Tree-shakeable WASM vertex-normals micro-module.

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
} from "./geometry-normals-binary.js";

/** Raw exports of `assembly/geometry-normals.ts`. */
export interface GeometryNormalsWasmExports extends BaseWasmExports {
  computeVertexNormalsF64Acc(
    posPtr: number,
    idxPtr: number,
    accF64Ptr: number,
    outNormPtr: number,
    vertexCount: number,
    drawCount: number,
    indexMode: number,
  ): void;
}

/** Calibrated vertex-count crossover threshold where WASM beats Wave-1 JS. */
export const GEOMETRY_NORMALS_WASM_THRESHOLD = 256;

/** Lazy runtime controller for the geometry-normals WASM micro-module. */
export const geometryNormalsWasmRuntime: DomainWasmRuntime<GeometryNormalsWasmExports> =
  /* @__PURE__ */ createDomainRuntime<GeometryNormalsWasmExports>(
    "geometry-normals",
    WASM_BASE64,
    WASM_RAW_BYTES,
    WASM_GZIP_BYTES,
  );

export { isWasmEnabled, setWasmEnabled };
export type { WasmArena };

/**
 * Computes area-weighted unit vertex normals with F64 accumulation (zero Float32
 * cross-product overflow) for u16 indexed, u32 indexed, or non-indexed triangles.
 * Returns `true` if WASM executed, `false` to use JS fallback.
 */
export function runWasmComputeVertexNormals(
  positions: Float32Array,
  indices: Uint16Array | Uint32Array | undefined,
  outNormals: Float32Array,
  vertexCount: number,
  drawCount: number,
): boolean {
  const arena = geometryNormalsWasmRuntime.getArena();
  if (arena === null) return false;

  const indexMode =
    indices === undefined ? 0 : indices instanceof Uint16Array ? 1 : 2;
  const posBytes = vertexCount * 12;
  const idxBytes =
    indexMode === 0 ? 0 : indexMode === 1 ? drawCount << 1 : drawCount * 4;
  const accBytes = indexMode === 0 ? 0 : vertexCount * 24;

  if (!arena.ensure(posBytes * 2 + idxBytes + accBytes + 96)) return false;

  const posPtr = arena.baseOffset;
  const idxPtr = align16(posPtr + posBytes);
  const accPtr = align16(idxPtr + idxBytes);
  const outPtr = align16(accPtr + accBytes);

  const v3 = vertexCount * 3;
  arena.f32.set(positions.subarray(0, v3), posPtr >>> 2);
  if (indexMode === 1) {
    arena.u16.set(
      (indices as Uint16Array).subarray(0, drawCount),
      idxPtr >>> 1,
    );
  } else if (indexMode === 2) {
    arena.u32.set(
      (indices as Uint32Array).subarray(0, drawCount),
      idxPtr >>> 2,
    );
  }

  arena.exports.computeVertexNormalsF64Acc(
    posPtr,
    idxPtr,
    accPtr,
    outPtr,
    vertexCount,
    drawCount,
    indexMode,
  );

  outNormals.set(arena.f32.subarray(outPtr >>> 2, (outPtr >>> 2) + v3));
  return true;
}
