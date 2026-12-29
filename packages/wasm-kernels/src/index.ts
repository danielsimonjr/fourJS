// @fourjs/wasm-kernels — Barrel entry point re-exporting all per-domain WASM micro-modules.
// Consumer packages should import their specific subpath (e.g. `@fourjs/wasm-kernels/geometry-skinning`)
// so bundlers tree-shake unused WASM micro-modules to 0 bytes.

export {
  align16,
  decodeBase64Wasm,
  isWasmEnabled,
  setWasmEnabled,
  WasmArena,
  type BaseWasmExports,
  type DomainWasmRuntime,
  type WasmDomainBinaryInfo,
} from "./arena.js";

export {
  GEOMETRY_NORMALS_WASM_THRESHOLD,
  GEOMETRY_SKINNING_WASM_THRESHOLD,
  GEOMETRY_TRANSFORM_WASM_THRESHOLD,
  geometryNormalsWasmRuntime,
  geometrySkinningWasmRuntime,
  geometryTransformWasmRuntime,
  runWasmComputeVertexNormals,
  runWasmTransformGeometryF32,
  runWasmVertexSkinningF32,
  type GeometryNormalsWasmExports,
  type GeometrySkinningWasmExports,
  type GeometryTransformWasmExports,
} from "./geometry.js";

export {
  PARTICLES_TURBULENCE_WASM_THRESHOLD,
  particlesWasmRuntime,
  runWasmParticleTurbulenceSampleAllF64,
  type ParticlesWasmExports,
} from "./particles.js";

export {
  createResidentPbdWasmState,
  PBD_SOLVER_WASM_THRESHOLD,
  physicsSoftWasmRuntime,
  runWasmSoftComputeNormalsF32,
  SOFT_NORMALS_WASM_THRESHOLD,
  type PhysicsSoftWasmExports,
  type ResidentPbdWasmState,
} from "./physics-soft.js";

export {
  RENDER_RADIX_SORT_WASM_THRESHOLD,
  renderWasmRuntime,
  runWasmRadixSortF64Indexed,
  runWasmRadixSortFloat32Keys,
  type RenderWasmExports,
} from "./render.js";

import type { WasmDomainBinaryInfo } from "./arena.js";
import { geometryNormalsWasmRuntime } from "./geometry-normals.js";
import { geometrySkinningWasmRuntime } from "./geometry-skinning.js";
import { geometryTransformWasmRuntime } from "./geometry-transform.js";
import { particlesWasmRuntime } from "./particles.js";
import { physicsSoftWasmRuntime } from "./physics-soft.js";
import { renderWasmRuntime } from "./render.js";

/** Asynchronously initializes all six domain WASM micro-modules. */
export async function initWasmKernels(): Promise<boolean> {
  const results = await Promise.all([
    geometrySkinningWasmRuntime.init(),
    geometryTransformWasmRuntime.init(),
    geometryNormalsWasmRuntime.init(),
    particlesWasmRuntime.init(),
    physicsSoftWasmRuntime.init(),
    renderWasmRuntime.init(),
  ]);
  return results.every(Boolean);
}

/** Synchronously initializes all six domain WASM micro-modules (all < 3 KiB raw). */
export function tryInitWasmSync(): boolean {
  const gs = geometrySkinningWasmRuntime.tryInitSync();
  const gt = geometryTransformWasmRuntime.tryInitSync();
  const gn = geometryNormalsWasmRuntime.tryInitSync();
  const p = particlesWasmRuntime.tryInitSync();
  const s = physicsSoftWasmRuntime.tryInitSync();
  const r = renderWasmRuntime.tryInitSync();
  return gs && gt && gn && p && s && r;
}

/** Returns whether all six domain micro-modules are ready and enabled. */
export function isWasmReady(): boolean {
  return (
    geometrySkinningWasmRuntime.isReady() &&
    geometryTransformWasmRuntime.isReady() &&
    geometryNormalsWasmRuntime.isReady() &&
    particlesWasmRuntime.isReady() &&
    physicsSoftWasmRuntime.isReady() &&
    renderWasmRuntime.isReady()
  );
}

/** Returns raw and gzipped sizes and readiness for all six domain micro-modules. */
export function getWasmModuleSizes(): readonly WasmDomainBinaryInfo[] {
  return [
    geometrySkinningWasmRuntime.getBinaryInfo(),
    geometryTransformWasmRuntime.getBinaryInfo(),
    geometryNormalsWasmRuntime.getBinaryInfo(),
    particlesWasmRuntime.getBinaryInfo(),
    physicsSoftWasmRuntime.getBinaryInfo(),
    renderWasmRuntime.getBinaryInfo(),
  ];
}
