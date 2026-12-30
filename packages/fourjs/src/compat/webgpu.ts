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
  Texture as NativeTexture,
  type TextureSlice,
  type RenderTarget as NativeTarget,
  GGX_DFG_LUT_SIZE,
  ggxDfgLutBytes,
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

import { NodeMaterialBuilder } from "@fourjs/materials";
import { Color, type ColorRepresentation } from "./basic.js";
import { type MaterialParameters } from "./material.js";
import { GraphMaterial } from "./graph-material.js";
import { snapshot, vec4, type TslNode } from "./tsl-core.js";
import { bindTslTextures } from "./tsl-textures.js";
import { bindTslUniforms } from "./tsl-uniforms.js";

/** Live state and typed expression inputs accepted by the unlit node material. */
export interface MeshBasicNodeMaterialParameters extends MaterialParameters {
  color?: ColorRepresentation;
  colorNode?: TslNode | null;
  positionNode?: TslNode | null;
  opacityNode?: TslNode | null;
}

/** Basic unlit surface accepting deferred numeric color and opacity expressions. */
export class MeshBasicNodeMaterial extends GraphMaterial {
  readonly isNodeMaterial = true;
  readonly isMeshBasicNodeMaterial = true;
  override readonly type = "MeshBasicNodeMaterial";
  readonly color = new Color();
  colorNode: TslNode | null = null;
  /** Object-local vertex position, before the model and camera transforms. */
  positionNode: TslNode | null = null;
  #positionNode?: TslNode | null;
  opacityNode: TslNode | null = null;
  #colorNode?: TslNode | null;
  #opacityNode?: TslNode | null;
  #constant = new Color();
  #lookup?: NativeTexture;
  constructor(options: MeshBasicNodeMaterialParameters = {}) {
    super();
    this.setValues(options);
  }
  override setValues(options: MeshBasicNodeMaterialParameters) {
    super.setValues(options);
    if (options.color !== undefined) this.color.set(options.color);
    if (options.positionNode !== undefined)
      this.positionNode = options.positionNode;
    if (options.colorNode !== undefined) this.colorNode = options.colorNode;
    if (options.opacityNode !== undefined)
      this.opacityNode = options.opacityNode;
  }
  override clone(): MeshBasicNodeMaterial {
    return new MeshBasicNodeMaterial(this);
  }
  override toJSON(): never {
    throw new TypeError(
      "Live TSL expressions cannot be embedded in material JSON.",
    );
  }
  override get native() {
    if (
      !this.nativeMaterial ||
      this.colorNode !== this.#colorNode ||
      this.positionNode !== this.#positionNode ||
      this.opacityNode !== this.#opacityNode ||
      (!this.colorNode && !this.#constant.equals(this.color)) ||
      this.nativeMaterial.transparent !== this.transparent
    ) {
      const builder = new NodeMaterialBuilder();
      if (this.positionNode) {
        const position = snapshot(this.positionNode)(builder);
        if (builder.typeOf(position) !== "vec3")
          throw new TypeError("Use vec3 for positionNode.");
        builder.output.positionOffset = position.subtract(
          builder.attribute("position"),
        );
      }
      const expr = snapshot(
        this.colorNode ?? vec4(this.color.r, this.color.g, this.color.b, 1),
      )(builder);
      const type = builder.typeOf(expr);
      let color;
      if (type === "float") color = builder.vec4(expr, expr, expr, 1);
      else if (type === "vec3") color = builder.vec4(expr, 1);
      else if (type === "vec4") color = expr;
      else throw new TypeError("Use float, vec3 or vec4 for colorNode.");
      if (!this.transparent) color = builder.vec4(color.swizzle("xyz"), 1);
      else if (this.opacityNode)
        color = builder.vec4(
          color.swizzle("xyz"),
          color.swizzle("w").multiply(snapshot(this.opacityNode)(builder)),
        );
      builder.output.color = color;
      const next = builder.build({ transparent: this.transparent });
      let lookup: NativeTexture | undefined;
      try {
        bindTslUniforms(builder, next);
        bindTslTextures(builder, next);
        if (
          next.reflection.textures.some(
            (texture) => texture.name === "fourDfgLut",
          )
        ) {
          lookup =
            this.#lookup ??
            new NativeTexture({
              width: GGX_DFG_LUT_SIZE,
              height: GGX_DFG_LUT_SIZE,
              format: "rgba16float",
              filter: "linear",
              data: ggxDfgLutBytes(),
            });
          next.setTexture("fourDfgLut", lookup);
        }
      } catch (error) {
        if (lookup !== this.#lookup) lookup?.dispose();
        next.dispose();
        throw error;
      }
      this.nativeMaterial?.dispose();
      if (lookup !== this.#lookup) this.#lookup?.dispose();
      this.#lookup = lookup;
      this.nativeMaterial = next;
      this.#constant.copy(this.color);
      this.#colorNode = this.colorNode;
      this.#positionNode = this.positionNode;
      this.#opacityNode = this.opacityNode;
    }
    return this.syncGraph(
      this.nativeMaterial,
      this.transparent && !this.opacityNode ? this.opacity : 1,
    );
  }
  override dispose() {
    this.#lookup?.dispose();
    this.#lookup = undefined;
    super.dispose();
  }
}
