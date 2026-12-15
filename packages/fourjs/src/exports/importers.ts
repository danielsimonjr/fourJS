// Assemble parsed assets into live scenes here. Format decoders stay in
// @fourjs/assets, which has no dependency on rendering or animation.
export { instantiateAmf, type AmfInstance } from "../amf.js";
export { instantiateBvh, type BvhInstance } from "../bvh.js";
export {
  instantiateCollada,
  type ColladaInstance,
  type ColladaMorphInstance,
  type ColladaTextures,
} from "../collada.js";
export type { ColladaJointControl } from "../collada-joints.js";
export {
  createKmzSceneLoader,
  createNativeColladaLoader,
  instantiateTexturedCollada,
  type ColladaImageOptions,
  type KmzSceneLoaderOptions,
} from "../collada-images.js";
export {
  createCubeTextureLoader,
  type CubeTextureLoadOptions,
} from "../cube-texture-loader.js";
export { instantiateFbx, type FbxInstance } from "../fbx.js";
export type { FbxAnimationTarget } from "../fbx-animation.js";
export { instantiateGltf, type GltfInstance } from "../gltf.js";
export { instantiateLdraw, type LdrawInstance } from "../ldraw.js";
export { mergeLdrawParts } from "../merge-ldraw.js";
export {
  instantiateLwo,
  createNativeLwoLoader,
  type NativeLwoLoaderOptions,
  type LwoInstance,
} from "../lwo.js";
export type { LwoMaterialOptions } from "../lwo-material.js";
export { instantiateMaterialXSurface } from "../materialx.js";
export { createMaterialXUnlitGraph } from "../materialx-sampled.js";
export { instantiateObj, type ObjTextureResolver } from "../obj-import.js";
export {
  createNativeObjLoader,
  type NativeObjLoaderOptions,
} from "../obj-loader.js";
export { instantiateRhino } from "../rhino.js";
export {
  instantiateTds,
  type TdsInstance,
  type TdsTextureResolver,
} from "../tds.js";
export {
  createTdsSceneLoader,
  type TdsSceneLoaderOptions,
} from "../tds-images.js";
export { instantiateThreeMf, type ThreeMfInstance } from "../three-mf.js";
export { instantiateTexturedThreeMf } from "../three-mf-images.js";
export { instantiateUsd, type UsdInstance } from "../usd.js";
export {
  createUsdSceneLoader,
  type UsdSceneLoaderOptions,
} from "../usd-loader.js";
export type { UsdTimeline } from "../usd-time.js";
export {
  instantiateTexturedUsd,
  type UsdImageOptions,
} from "../usd-textures.js";
export { instantiateVox, type VoxInstance } from "../vox.js";
export { instantiateVrml, type VrmlInstance } from "../vrml.js";
