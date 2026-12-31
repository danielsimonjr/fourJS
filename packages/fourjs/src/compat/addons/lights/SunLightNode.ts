import type { DirectionalLight } from "../../lights.js";
import { float, vec3, type TslNode } from "../../tsl.js";
import { SunShadowNode } from "./SunShadowNode.js";

/** Compatibility node representation of a directional sun light for TSL/WebGPU pipelines. */
export class SunLightNode {
  /** Upstream Three.js node type identifier. */
  static get type(): string {
    return "SunLightNode";
  }

  readonly isLightNode = true;
  readonly isSunLightNode = true;
  readonly light: DirectionalLight;

  constructor(light: DirectionalLight) {
    this.light = light;
  }

  /** Builds a direct solar radiance expression (`color * intensity`) in the node graph. */
  setupDirect(_builder?: unknown): TslNode {
    const c = this.light.color;
    const intensity = Math.max(0, this.light.intensity);
    return vec3(c.r, c.g, c.b).mul(float(intensity));
  }

  /** Creates a paired {@link SunShadowNode} bound to this sun light. */
  setupShadowNode(): SunShadowNode {
    return new SunShadowNode(this.light);
  }
}
