// Native readers and writers for Three.js records. The optional import
// adapters have their own public paths under compat/.
export { createThreeAnimationLoader } from "../three-animation-loader.js";
export { createThreeBufferGeometryLoader } from "../three-buffer-geometry-loader.js";
export {
  writeThreeCamera,
  type ThreeCameraRecord,
} from "../three-camera-writer.js";
export {
  parseThreeMaterial,
  createThreeMaterialLoader,
  type ThreeMaterialAsset,
  type ThreeMaterialImportOptions,
} from "../three-material.js";
export {
  parseThreeObject,
  createThreeObjectLoader,
  type ThreeObjectAsset,
  type ThreeObjectImportOptions,
} from "../three-object.js";
export type { ThreeGeometryReader } from "../three-primitive.js";
export {
  writeThreeObject,
  type ThreeSceneWriteOptions,
} from "../three-scene-writer.js";
export {
  parseThreeShaderNode,
  type ThreeShaderExpression,
} from "../three-shader-node.js";
export {
  createThreeTextureLoader,
  parseThreeTextureResources,
  writeThreeTexture,
  type ThreeHostImage,
  type ThreeTextureBinding,
  type ThreeTextureImportOptions,
  type ThreeTextureJSONMeta,
  type ThreeTextureResources,
  type ThreeTextureUv,
  type ThreeTextureWriteOptions,
} from "../three-texture.js";
