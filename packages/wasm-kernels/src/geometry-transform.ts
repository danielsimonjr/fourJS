// @fourjs/wasm-kernels/geometry-transform — Tree-shakeable WASM SIMD transform micro-module.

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
} from "./geometry-transform-binary.js";

/** Raw exports of `assembly/geometry-transform.ts`. */
export interface GeometryTransformWasmExports extends BaseWasmExports {
  batchTransformGeometryF32(
    posPtr: number,
    normPtr: number,
    tanPtr: number,
    mat4Ptr: number,
    mat3Ptr: number,
    vertexCount: number,
    hasNormals: number,
    singularNormals: number,
    hasTangents: number,
    flipTangentW: number,
  ): number;
}

/** Calibrated vertex-count crossover threshold where WASM beats Wave-1 JS. */
export const GEOMETRY_TRANSFORM_WASM_THRESHOLD = 256;

/** Lazy runtime controller for the geometry-transform WASM micro-module. */
export const geometryTransformWasmRuntime: DomainWasmRuntime<GeometryTransformWasmExports> =
  /* @__PURE__ */ createDomainRuntime<GeometryTransformWasmExports>(
    "geometry-transform",
    WASM_BASE64,
    WASM_RAW_BYTES,
    WASM_GZIP_BYTES,
  );

export { isWasmEnabled, setWasmEnabled };
export type { WasmArena };

/**
 * Transforms positions, optional normals, and optional tangents in-place via WASM SIMD.
 * Returns `"ok"` on success, `"non-finite"` if an output float overflowed Float32,
 * or `"unavailable"` if WASM is disabled/unavailable (caller runs JS fallback).
 */
export function runWasmTransformGeometryF32(
  positions: Float32Array,
  normals: Float32Array | undefined,
  tangents: Float32Array | undefined,
  mat4Elements: ArrayLike<number>,
  mat3Elements: ArrayLike<number> | undefined,
  vertexCount: number,
  singularNormals: boolean,
  flipTangentW: boolean,
): "ok" | "non-finite" | "unavailable" {
  const arena = geometryTransformWasmRuntime.getArena();
  if (arena === null) return "unavailable";

  const hasNormals = normals !== undefined;
  const hasTangents = tangents !== undefined;
  const posBytes = vertexCount * 12;
  const normBytes = hasNormals ? posBytes : 0;
  const tanBytes = hasTangents ? vertexCount * 16 : 0;

  if (!arena.ensure(posBytes + normBytes + tanBytes + 128 + 96))
    return "unavailable";

  const mat4Ptr = arena.baseOffset;
  const mat3Ptr = align16(mat4Ptr + 64);
  const posPtr = align16(mat3Ptr + 48);
  const normPtr = align16(posPtr + posBytes);
  const tanPtr = align16(normPtr + normBytes);

  const f32 = arena.f32;
  const m4Off = mat4Ptr >>> 2;
  for (let i = 0; i < 16; i += 1) f32[m4Off + i] = mat4Elements[i];
  if (hasNormals && !singularNormals) {
    // Never reuse a normal matrix from a previous invocation.
    if (mat3Elements === undefined) return "unavailable";
    const m3Off = mat3Ptr >>> 2;
    for (let i = 0; i < 9; i += 1) f32[m3Off + i] = mat3Elements[i];
  }

  const v3 = vertexCount * 3;
  const v4 = vertexCount * 4;
  f32.set(positions.subarray(0, v3), posPtr >>> 2);
  if (hasNormals && !singularNormals) {
    f32.set(normals.subarray(0, v3), normPtr >>> 2);
  }
  if (hasTangents) {
    f32.set(tangents.subarray(0, v4), tanPtr >>> 2);
  }

  const nonFinite = arena.exports.batchTransformGeometryF32(
    posPtr,
    normPtr,
    tanPtr,
    mat4Ptr,
    mat3Ptr,
    vertexCount,
    hasNormals ? 1 : 0,
    singularNormals ? 1 : 0,
    hasTangents ? 1 : 0,
    flipTangentW ? 1 : 0,
  );

  if (nonFinite !== 0) return "non-finite";

  positions.set(f32.subarray(posPtr >>> 2, (posPtr >>> 2) + v3));
  if (hasNormals) {
    normals.set(f32.subarray(normPtr >>> 2, (normPtr >>> 2) + v3));
  }
  if (hasTangents) {
    tangents.set(f32.subarray(tanPtr >>> 2, (tanPtr >>> 2) + v4));
  }
  return "ok";
}
