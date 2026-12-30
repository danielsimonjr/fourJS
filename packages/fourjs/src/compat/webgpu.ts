import {
  WebgpuRenderer,
  WgpuBatching,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { instanceBatching } from "./instance-batching.js";
import { SceneRenderer, type RendererOptions } from "./renderer.js";
export * from "./three.js";
export { IESSpotLight, ProjectorLight } from "./webgpu-lights.js";

/** Await init before the first synchronous draw or call renderAsync. */
export class WebGPURenderer extends SceneRenderer<WebgpuRenderer> {
  readonly isWebGPURenderer = true;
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

import { NodeMaterialBuilder, type NodeMaterial } from "@fourjs/materials";
import { Color, type ColorRepresentation } from "./basic.js";
import {
  Material,
  type MaterialParameters,
  type MaterialState,
} from "./material.js";
import { snapshot, vec4, type TslNode } from "./tsl-core.js";
import { bindTslUniforms } from "./tsl-uniforms.js";

/** Live state and typed expression inputs accepted by the unlit node material. */
export interface MeshBasicNodeMaterialParameters extends MaterialParameters {
  color?: ColorRepresentation;
  colorNode?: TslNode | null;
  opacityNode?: TslNode | null;
}

/** Basic unlit surface accepting deferred numeric color and opacity expressions. */
export class MeshBasicNodeMaterial extends Material {
  readonly isNodeMaterial = true;
  readonly isMeshBasicNodeMaterial = true;
  override readonly type = "MeshBasicNodeMaterial";
  readonly color = new Color();
  colorNode: TslNode | null = null;
  opacityNode: TslNode | null = null;
  #colorNode?: TslNode | null;
  #opacityNode?: TslNode | null;
  #constant = new Color();
  // Compiling a graph can fail. Editing render state must neither build a
  // pending graph nor replace the native material before validation succeeds.
  readonly #state: MaterialState = {
    visible: true,
    opacity: 1,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    colorWrite: true,
    depthFunc: "lequal",
    side: "front",
    shadowSide: null,
    allowOverride: true,
    forceSinglePass: false,
    alphaToCoverage: false,
    polygonOffset: undefined,
  };
  declare protected nativeMaterial?: NodeMaterial;
  protected override get renderState() {
    return this.#state;
  }
  constructor(options: MeshBasicNodeMaterialParameters = {}) {
    super();
    this.setValues(options);
  }
  override setValues(options: MeshBasicNodeMaterialParameters) {
    super.setValues(options);
    if (options.color !== undefined) this.color.set(options.color);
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
      this.opacityNode !== this.#opacityNode ||
      (!this.colorNode && !this.#constant.equals(this.color)) ||
      this.nativeMaterial.transparent !== this.transparent
    ) {
      const builder = new NodeMaterialBuilder();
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
      try {
        bindTslUniforms(builder, next);
      } catch (error) {
        next.dispose();
        throw error;
      }
      this.nativeMaterial?.dispose();
      this.nativeMaterial = next;
      this.#constant.copy(this.color);
      this.#colorNode = this.colorNode;
      this.#opacityNode = this.opacityNode;
    }
    this.nativeMaterial.visible = this.visible;
    this.nativeMaterial.side = this.#state.side;
    this.nativeMaterial.shadowSide = this.#state.shadowSide;
    this.nativeMaterial.forceSinglePass = this.forceSinglePass;
    this.nativeMaterial.allowOverride = this.allowOverride;
    this.nativeMaterial.alphaToCoverage = this.alphaToCoverage;
    this.nativeMaterial.colorWrite = this.colorWrite;
    this.nativeMaterial.depthFunc = this.#state.depthFunc;
    if (
      this.nativeMaterial.polygonOffset?.factor !==
        this.#state.polygonOffset?.factor ||
      this.nativeMaterial.polygonOffset?.units !==
        this.#state.polygonOffset?.units
    )
      this.nativeMaterial.polygonOffset = this.#state.polygonOffset;
    this.nativeMaterial.depthTest = this.depthTest;
    this.nativeMaterial.depthWrite = this.depthWrite;
    this.nativeMaterial.opacity =
      this.transparent && !this.opacityNode ? this.opacity : 1;
    return this.nativeMaterial;
  }
  override dispose() {
    this.nativeMaterial?.dispose();
    this.nativeMaterial = undefined;
    this.dispatchEvent({ type: "dispose" });
  }
}
