// @fourjs/wasm-kernels/geometry — Barrel re-exporting the 3 tree-shakeable geometry micro-modules.

export {
  isWasmEnabled,
  setWasmEnabled,
  type WasmArena,
} from "./arena.js";

export {
  GEOMETRY_SKINNING_WASM_THRESHOLD,
  geometrySkinningWasmRuntime,
  runWasmVertexSkinningF32,
  type GeometrySkinningWasmExports,
} from "./geometry-skinning.js";

export {
  GEOMETRY_TRANSFORM_WASM_THRESHOLD,
  geometryTransformWasmRuntime,
  runWasmTransformGeometryF32,
  type GeometryTransformWasmExports,
} from "./geometry-transform.js";

export {
  GEOMETRY_NORMALS_WASM_THRESHOLD,
  geometryNormalsWasmRuntime,
  runWasmComputeVertexNormals,
  type GeometryNormalsWasmExports,
} from "./geometry-normals.js";
