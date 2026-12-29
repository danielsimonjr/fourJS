// @fourjs/wasm-kernels/geometry-skinning — Tree-shakeable WASM SIMD skinning micro-module.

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
} from "./geometry-skinning-binary.js";

/** Raw exports of `assembly/geometry-skinning.ts`. */
export interface GeometrySkinningWasmExports extends BaseWasmExports {
  batchVertexSkinningF32(
    posPtr: number,
    normPtr: number,
    tanPtr: number,
    jointsPtr: number,
    weightsPtr: number,
    palettePtr: number,
    outPosPtr: number,
    outNormPtr: number,
    outTanPtr: number,
    vertexCount: number,
    hasNormals: number,
    hasTangents: number,
  ): void;
}

/** Calibrated vertex-count crossover threshold where WASM beats Wave-1 JS. */
export const GEOMETRY_SKINNING_WASM_THRESHOLD = 128;

/** Lazy runtime controller for the geometry-skinning WASM micro-module. */
export const geometrySkinningWasmRuntime: DomainWasmRuntime<GeometrySkinningWasmExports> =
  /* @__PURE__ */ createDomainRuntime<GeometrySkinningWasmExports>(
    "geometry-skinning",
    WASM_BASE64,
    WASM_RAW_BYTES,
    WASM_GZIP_BYTES,
  );

export { isWasmEnabled, setWasmEnabled };
export type { WasmArena };

/**
 * Runs SIMD linear-blend vertex skinning (positions + optional normals + optional tangents).
 * Returns `true` if WASM executed, or `false` if unavailable/disabled (caller runs JS fallback).
 */
export function runWasmVertexSkinningF32(
  positions: Float32Array,
  normals: Float32Array | undefined,
  tangents: Float32Array | undefined,
  joints: Uint16Array,
  weights: Float32Array,
  palette: Float32Array,
  outPositions: Float32Array,
  outNormals: Float32Array | undefined,
  outTangents: Float32Array | undefined,
  vertexCount: number,
): boolean {
  const arena = geometrySkinningWasmRuntime.getArena();
  if (arena === null) return false;

  const hasNormals = normals !== undefined && outNormals !== undefined;
  const hasTangents = tangents !== undefined && outTangents !== undefined;
  const posBytes = vertexCount * 12;
  const normBytes = hasNormals ? posBytes : 0;
  const tanBytes = hasTangents ? vertexCount * 16 : 0;
  const jointBytes = vertexCount * 8;
  const weightBytes = vertexCount * 16;
  const palBytes = palette.length * 4;

  if (
    !arena.ensure(
      posBytes * 2 +
        normBytes * 2 +
        tanBytes * 2 +
        jointBytes +
        weightBytes +
        palBytes +
        192,
    )
  )
    return false;

  const posPtr = arena.baseOffset;
  const normPtr = align16(posPtr + posBytes);
  const tanPtr = align16(normPtr + normBytes);
  const jointPtr = align16(tanPtr + tanBytes);
  const weightPtr = align16(jointPtr + jointBytes);
  const palPtr = align16(weightPtr + weightBytes);
  const outPosPtr = align16(palPtr + palBytes);
  const outNormPtr = align16(outPosPtr + posBytes);
  const outTanPtr = align16(outNormPtr + normBytes);

  const f32 = arena.f32;
  const v3 = vertexCount * 3;
  const v4 = vertexCount * 4;
  f32.set(positions.subarray(0, v3), posPtr >>> 2);
  if (hasNormals) f32.set(normals.subarray(0, v3), normPtr >>> 2);
  if (hasTangents) f32.set(tangents.subarray(0, v4), tanPtr >>> 2);
  arena.u16.set(joints.subarray(0, v4), jointPtr >>> 1);
  f32.set(weights.subarray(0, v4), weightPtr >>> 2);
  f32.set(palette, palPtr >>> 2);

  arena.exports.batchVertexSkinningF32(
    posPtr,
    normPtr,
    tanPtr,
    jointPtr,
    weightPtr,
    palPtr,
    outPosPtr,
    outNormPtr,
    outTanPtr,
    vertexCount,
    hasNormals ? 1 : 0,
    hasTangents ? 1 : 0,
  );

  outPositions.set(f32.subarray(outPosPtr >>> 2, (outPosPtr >>> 2) + v3));
  if (hasNormals) {
    outNormals.set(f32.subarray(outNormPtr >>> 2, (outNormPtr >>> 2) + v3));
  }
  if (hasTangents) {
    outTangents.set(f32.subarray(outTanPtr >>> 2, (outTanPtr >>> 2) + v4));
  }
  return true;
}
