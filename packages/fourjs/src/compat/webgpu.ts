import type { Rectangle2 } from "@fourjs/math";
import {
  WebgpuRenderer,
  WgpuBatching,
  copyWebgpuTextureSlice,
  readWebgpuTextureSlice,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { instanceBatching } from "./instance-batching.js";
import {
  type TextureSlice,
  type RenderTarget as NativeTarget,
} from "@fourjs/render";
import { SceneRenderer, type RendererOptions } from "./renderer.js";
export * from "./three.js";
export { WebGLCubeRenderTarget as CubeRenderTarget } from "./render-target.js";
export { WebGPUPMREMGenerator as PMREMGenerator } from "./pmrem.js";
export { IESSpotLight, ProjectorLight } from "./webgpu-lights.js";

/** Await init before the first synchronous draw or call renderAsync. */
export class WebGPURenderer extends SceneRenderer<WebgpuRenderer> {
  readonly isWebGPURenderer = true;
  protected override layerLimits(volume: boolean) {
    const limits = this.native.nativeDevice?.limits;
    const layers = volume
      ? (limits?.maxTextureDimension3D ?? 2048)
      : (limits?.maxTextureArrayLayers ?? 256);
    return { edge: volume ? layers : this.capabilities.maxTextureSize, layers };
  }
  protected override copyLayer(surface: NativeTarget, slice: TextureSlice) {
    copyWebgpuTextureSlice(this.native, surface, slice);
  }
  protected override readLayer(slice: TextureSlice, region: Rectangle2) {
    return readWebgpuTextureSlice(this.native, slice, region);
  }
  protected override enableInstances(): void {
    this.native.batching ??= instanceBatching(new WgpuBatching());
  }
  #loopRequest = 0;
  /** Initialize before starting a loop. Later requests supersede pending ones. */
  async setAnimationLoop(callback: ((time: number) => void) | null) {
    const request = ++this.#loopRequest;
    if (callback && !this.ready) await this.init();
    if (request === this.#loopRequest) this.scheduleLoop(callback);
  }
  constructor(options: RendererOptions = {}) {
    registerWebgpuNodeMaterialPipeline();
    super(new WebgpuRenderer(), options);
  }
}

export {
  NodeMaterial,
  MeshBasicNodeMaterial,
  MeshNormalNodeMaterial,
  MeshMatcapNodeMaterial,
  type NodeMaterialParameters,
  type MeshBasicNodeMaterialParameters,
  type MeshNormalNodeMaterialParameters,
  type MeshMatcapNodeMaterialParameters,
} from "./node-material.js";
export * from "./node-lighting.js";
export * from "./node-primitives.js";

export {
  Line2NodeMaterial,
  type Line2NodeMaterialParameters,
} from "./wide-line-material.js";
export { NodeMaterialObserver } from "@fourjs/materials";
export { NodeUtils } from "./tsl-utils.js";
export {
  InspectorBase,
  NodeError,
  StackTrace,
  NodeAccess,
  NodeShaderStage,
  NodeType,
  NodeUpdateType,
  defaultBuildStages,
  defaultShaderStages,
  shaderStages,
  vectorComponents,
  RendererUtils,
  type SavedRendererState,
} from "./tsl-node-meta.js";
export {
  PassNode,
  ToonOutlinePassNode,
  ReflectorNode,
  RTTNode,
  RenderOutputNode,
  type CompatReflectorOptions,
} from "./tsl-pipeline.js";
export {
  QuadMesh,
  PostProcessing,
  RenderPipeline,
  ClippingGroup,
  BundleGroup,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
  IndirectStorageBufferAttribute,
  StorageTexture,
  Storage3DTexture,
  StorageArrayTexture,
  type QuadRenderHost,
} from "./webgpu-core.js";
export * as TSL from "./tsl.js";
