/** Opt-in compatibility entry point for applications migrating from Three.js. */
export * from "./constants.js";
export {
  getConsoleFunction,
  setConsoleFunction,
  log,
  warn,
  warnOnce,
  error,
} from "./console.js";
export { Material, type MaterialParameters } from "./material.js";
export * from "./math.js";
export { EventDispatcher, Layers, type Event } from "./events.js";
export * from "./uniforms.js";
export { Object3D, Group, Scene } from "./object3d.js";
export { LOD, type LODLevel } from "./lod.js";
export {
  Camera,
  PerspectiveCamera,
  OrthographicCamera,
  ArrayCamera,
  StereoCamera,
} from "./cameras.js";
export {
  FrontSide,
  BackSide,
  DoubleSide,
  Color,
  MeshBasicMaterial,
  type ColorRepresentation,
  type MeshBasicMaterialParameters,
} from "./basic.js";
export * from "./shadow-material.js";
export * from "./geometry.js";
export * from "./curves.js";
export * from "./shapes.js";
export * from "./lights.js";
export * from "./mesh.js";
export { BatchedMesh } from "./batched-mesh.js";
export { InstancedMesh } from "./instanced-mesh.js";
export * from "./primitives.js";
export * from "./sprite.js";
export { Bone, Skeleton, SkinnedMesh } from "./skinning.js";
export * from "./helpers.js";
export * from "./light-helpers.js";
export { CameraHelper } from "./camera-helper.js";
export { ArrowHelper } from "./arrow-helper.js";
export * from "./primitive-materials.js";
export {
  WebGLRenderer,
  WebGLRenderTarget,
  WebGLCubeRenderTarget,
  RenderTarget,
  type RendererOptions,
} from "./renderer.js";
export {
  RenderTarget3D,
  WebGL3DRenderTarget,
  WebGLArrayRenderTarget,
} from "./layered-render-target.js";
export { CubeCamera } from "./cube-camera.js";
export { WebXRController } from "./xr-controller.js";
export { Raycaster, type Intersection } from "./raycaster.js";
export * from "./animation.js";
export * from "./standard.js";
export * from "./texture.js";
export { DepthTexture, CubeDepthTexture } from "./depth-texture.js";
export * from "./compressed-texture.js";
export {
  CompressedTextureLoader,
  type DecodedBlocks,
} from "./compressed-loader.js";
export {
  PMREMGenerator,
  type PMREMTarget,
  type PMREMFromSceneOptions,
} from "./pmrem.js";
export {
  ObjectLoader,
  MaterialLoader,
  BufferGeometryLoader,
  AnimationLoader,
} from "./loaders.js";
export { Controls } from "./controls.js";
export { LoadingManager, DefaultLoadingManager } from "./loading-manager.js";
export { Loader, FileLoader } from "./file-loader.js";
export * from "./image-loaders.js";
export * from "./audio.js";
export * from "./time.js";
export * from "./loader-utils.js";
export {
  ColorManagement,
  type ColorSpaceDefinition,
} from "./color-management.js";
export { createCanvasElement } from "../canvas-element.js";
export { TextureUtils } from "./texture-utils.js";
export { HTMLTexture, type DrawableChild } from "./html-texture.js";
export { WebGLUtils } from "./webgl-utils.js";
export { ExternalTexture } from "./external-texture.js";
export { FramebufferTexture } from "./framebuffer-texture.js";

export {
  MeshNormalMaterial,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  type MeshDistanceMaterialParameters,
  type MeshNormalMaterialParameters,
  type MeshDepthMaterialParameters,
} from "./surface-materials.js";
export {
  MeshMatcapMaterial,
  type MeshMatcapMaterialParameters,
} from "./matcap.js";
export * from "./classic-materials.js";
