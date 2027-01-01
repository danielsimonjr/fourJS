/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import { Vector3 } from "../../../../math.js";
import type { PointLight } from "../../../../lights.js";
import { float, max, pow, vec3, type TslNode } from "../../../../tsl.js";

/**
 * Packed TSL lighting data node storing point light positions, range,
 * decay exponents, and linear RGB power for dynamic/clustered lighting.
 */
export default class PointLightDataNode {
  readonly isPointLightDataNode = true;
  lights: PointLight[] = [];
  data: Float32Array = new Float32Array(0);

  static get type(): string {
    return "PointLightDataNode";
  }

  constructor(lights: readonly PointLight[] = []) {
    this.setLights(lights);
  }

  /** Dynamic light data buffers change per frame and are not statically cacheable. */
  isCacheable(): boolean {
    return false;
  }

  /** Replaces the managed point lights and refreshes packed data. */
  setLights(lights: readonly PointLight[]): this {
    this.lights = [...lights];
    this.update();
    return this;
  }

  /** Packs the world position, range, linear RGB power, and decay. */
  update(_frame?: unknown): void {
    const count = this.lights.length;
    if (this.data.length !== count * 8) {
      this.data = new Float32Array(count * 8);
    }
    const position = new Vector3();
    for (let i = 0; i < count; i++) {
      const light = this.lights[i];
      light.getWorldPosition(position);
      const offset = i * 8;
      this.data[offset] = position.x;
      this.data[offset + 1] = position.y;
      this.data[offset + 2] = position.z;
      this.data[offset + 3] = light.distance;
      this.data[offset + 4] = light.color.r * light.intensity;
      this.data[offset + 5] = light.color.g * light.intensity;
      this.data[offset + 6] = light.color.b * light.intensity;
      this.data[offset + 7] = light.decay;
    }
  }

  /** Returns a TSL `vec3` expression accumulating attenuated point light irradiance. */
  setup(_builder?: unknown): TslNode {
    const count = this.lights.length;
    if (count === 0) return vec3(0, 0, 0);
    let total: TslNode = vec3(0, 0, 0);
    for (let i = 0; i < count; i++) {
      const offset = i * 8;
      const pos = vec3(
        this.data[offset],
        this.data[offset + 1],
        this.data[offset + 2],
      );
      const dist = max(pos.length(), 1e-3);
      const decay = float(this.data[offset + 7]);
      const attenuation = float(1).div(pow(dist, decay).add(1));
      const radiance = vec3(
        this.data[offset + 4],
        this.data[offset + 5],
        this.data[offset + 6],
      );
      total = total.add(radiance.mul(attenuation));
    }
    return total;
  }
}
