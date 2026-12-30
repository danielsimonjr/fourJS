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
import { vec4, type TslNode } from "./tsl.js";
import { bindTslUniforms } from "./tsl-uniforms.js";

/** Basic unlit surface accepting deferred numeric color and opacity expressions. */
export class MeshBasicNodeMaterial {
  readonly isMaterial = true;
  readonly isNodeMaterial = true;
  readonly isMeshBasicNodeMaterial = true;
  readonly type = "MeshBasicNodeMaterial";
  readonly color: Color;
  colorNode: TslNode | null = null;
  opacityNode: TslNode | null = null;
  transparent = false;
  visible = true;
  opacity = 1;
  wireframe = false;
  depthTest = true;
  depthWrite = true;
  #colorNode?: TslNode | null;
  #opacityNode?: TslNode | null;
  #constant = new Color();
  #native?: NodeMaterial;
  constructor(
    options: {
      color?: ColorRepresentation;
      colorNode?: TslNode;
      opacityNode?: TslNode;
      opacity?: number;
      transparent?: boolean;
    } = {},
  ) {
    this.color = new Color(options.color);
    this.colorNode = options.colorNode ?? null;
    this.opacityNode = options.opacityNode ?? null;
    this.opacity = options.opacity ?? 1;
    this.transparent = options.transparent ?? false;
  }
  get native() {
    if (
      !this.#native ||
      this.colorNode !== this.#colorNode ||
      this.opacityNode !== this.#opacityNode ||
      (!this.colorNode && !this.#constant.equals(this.color)) ||
      this.#native.transparent !== this.transparent
    ) {
      const builder = new NodeMaterialBuilder();
      const expr = (
        this.colorNode ?? vec4(this.color.r, this.color.g, this.color.b, 1)
      ).build(builder);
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
          color.swizzle("w").multiply(this.opacityNode.build(builder)),
        );
      builder.output.color = color;
      const next = builder.build({ transparent: this.transparent });
      try {
        bindTslUniforms(builder, next);
      } catch (error) {
        next.dispose();
        throw error;
      }
      this.#native?.dispose();
      this.#native = next;
      this.#constant.copy(this.color);
      this.#colorNode = this.colorNode;
      this.#opacityNode = this.opacityNode;
    }
    this.#native.visible = this.visible;
    this.#native.depthTest = this.depthTest;
    this.#native.depthWrite = this.depthWrite;
    this.#native.opacity =
      this.transparent && !this.opacityNode ? this.opacity : 1;
    return this.#native;
  }
  dispose() {
    this.#native?.dispose();
    this.#native = undefined;
  }
}
