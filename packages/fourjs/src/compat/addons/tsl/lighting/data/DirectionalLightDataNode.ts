/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import { Vector3 } from "../../../../math.js";
import type { DirectionalLight } from "../../../../lights.js";
import { max, normalize, vec3, type TslNode } from "../../../../tsl.js";

/**
 * Packed TSL lighting data node storing directional light vectors and
 * intensity-weighted linear colors for dynamic lighting pipelines.
 */
export default class DirectionalLightDataNode {
  readonly isDirectionalLightDataNode = true;
  lights: DirectionalLight[] = [];
  data: Float32Array = new Float32Array(0);

  static get type(): string {
    return "DirectionalLightDataNode";
  }

  constructor(lights: readonly DirectionalLight[] = []) {
    this.setLights(lights);
  }

  /** Dynamic light data buffers change per frame and are not statically cacheable. */
  isCacheable(): boolean {
    return false;
  }

  /** Replaces the managed directional lights and refreshes packed data. */
  setLights(lights: readonly DirectionalLight[]): this {
    this.lights = [...lights];
    this.update();
    return this;
  }

  /** Packs the world direction, shadow flag, linear RGB power, and intensity. */
  update(_frame?: unknown): void {
    const count = this.lights.length;
    if (this.data.length !== count * 8) {
      this.data = new Float32Array(count * 8);
    }
    const dir = new Vector3();
    const target = new Vector3();
    for (let i = 0; i < count; i++) {
      const light = this.lights[i];
      light.getWorldPosition(dir).sub(light.target.getWorldPosition(target));
      if (dir.lengthSq() > 0) dir.normalize();
      else dir.set(0, 1, 0);
      const offset = i * 8;
      this.data[offset] = dir.x;
      this.data[offset + 1] = dir.y;
      this.data[offset + 2] = dir.z;
      this.data[offset + 3] = light.castShadow ? 1 : 0;
      this.data[offset + 4] = light.color.r * light.intensity;
      this.data[offset + 5] = light.color.g * light.intensity;
      this.data[offset + 6] = light.color.b * light.intensity;
      this.data[offset + 7] = light.intensity;
    }
  }

  /** Returns a TSL `vec3` expression summing diffuse directional irradiance along +Y. */
  setup(_builder?: unknown): TslNode {
    const count = this.lights.length;
    if (count === 0) return vec3(0, 0, 0);
    const up = vec3(0, 1, 0);
    let total: TslNode = vec3(0, 0, 0);
    for (let i = 0; i < count; i++) {
      const offset = i * 8;
      const lightDir = normalize(
        vec3(this.data[offset], this.data[offset + 1], this.data[offset + 2]),
      );
      const radiance = vec3(
        this.data[offset + 4],
        this.data[offset + 5],
        this.data[offset + 6],
      );
      const ndotl = max(lightDir.dot(up), 0);
      total = total.add(radiance.mul(ndotl));
    }
    return total;
  }
}
