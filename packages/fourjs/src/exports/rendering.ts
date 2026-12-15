// Compute, visibility and scene lighting. Keep the rendering backends
// behind their own namespaces and dedicated entry points.
export type {
  ComputePassBindingEntry,
  ComputePassBindings,
  ComputePassOptions,
} from "../compute-pass.js";
export { ComputePass } from "../compute-pass.js";
export { MeshletDraw } from "../meshlet-draw.js";
export { WebgpuMeshletDraw } from "../webgpu-meshlet-draw.js";
export {
  WebgpuVisibilityPass,
  type VisibilityDraw,
} from "../webgpu-visibility-pass.js";
export { WebgpuDepthPyramid } from "../webgpu-depth-pyramid.js";
export {
  createSceneVoxelVolume,
  type SceneVoxelVolumeOptions,
} from "../scene-voxel-volume.js";
export {
  collectVoxelSceneTriangles,
  type VoxelSceneTriangle,
  type VoxelSceneOptions,
} from "../voxel-scene.js";
export { createPanoramaPmrem } from "../panorama-pmrem.js";
export { createColorEnvironment } from "../color-environment.js";
export { DebugEnvironment } from "../debug-environment.js";
export { RoomEnvironment } from "../room-environment.js";
export { createGroundedSkybox } from "../grounded-skybox.js";
export { PlanarSurface, type PlanarSurfaceOptions } from "../planar-surface.js";
export { SsrGroundReflector } from "../ssr-ground-reflector.js";
export { WaterSurface, type WaterSurfaceOptions } from "../water.js";
export type {
  SunlitWaterOptions,
  FlowWaterOptions,
  WaterShadingOptions,
} from "../water-material.js";
export { bakeSvgFillTexture } from "../svg-fill-texture.js";
export { createSvgSolidPaintMaterial } from "../svg-solid-paint.js";
