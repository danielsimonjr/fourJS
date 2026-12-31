/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { AmbientLight } from "../../../../lights.js";
import { vec3, type TslNode } from "../../../../tsl.js";

/**
 * Packed TSL lighting data node aggregating scene {@link AmbientLight}
 * irradiance contributions for dynamic and clustered lighting pipelines.
 */
export default class AmbientLightDataNode {
  readonly isAmbientLightDataNode = true;
  lights: AmbientLight[] = [];
  data: Float32Array = new Float32Array(4);

  static get type(): string {
    return "AmbientLightDataNode";
  }

  constructor(lights: readonly AmbientLight[] = []) {
    this.setLights(lights);
  }

  /** Dynamic light data buffers change per frame and are not statically cacheable. */
  isCacheable(): boolean {
    return false;
  }

  /** Replaces the managed list of ambient lights and refreshes packed irradiance data. */
  setLights(lights: readonly AmbientLight[]): this {
    this.lights = [...lights];
    this.update();
    return this;
  }

  /** Packs accumulated linear ambient RGB into a 4-float RGBA buffer. */
  update(_frame?: unknown): void {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const light of this.lights) {
      r += light.color.r * light.intensity;
      g += light.color.g * light.intensity;
      b += light.color.b * light.intensity;
    }
    this.data[0] = r;
    this.data[1] = g;
    this.data[2] = b;
    this.data[3] = this.lights.length;
  }

  /** Returns a TSL `vec3` expression representing the summed ambient irradiance. */
  setup(_builder?: unknown): TslNode {
    return vec3(this.data[0], this.data[1], this.data[2]);
  }
}
