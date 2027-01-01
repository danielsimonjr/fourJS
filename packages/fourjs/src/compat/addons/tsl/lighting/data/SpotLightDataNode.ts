/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import { Vector3 } from "../../../../math.js";
import type { SpotLight } from "../../../../lights.js";
import {
  float,
  max,
  normalize,
  pow,
  smoothstep,
  vec3,
  type TslNode,
} from "../../../../tsl.js";

/**
 * Packed TSL lighting data node storing spotlight positions, cone axes,
 * penumbra cosines, range, decay, and linear RGB power.
 */
export default class SpotLightDataNode {
  readonly isSpotLightDataNode = true;
  lights: SpotLight[] = [];
  data: Float32Array = new Float32Array(0);

  static get type(): string {
    return "SpotLightDataNode";
  }

  constructor(lights: readonly SpotLight[] = []) {
    this.setLights(lights);
  }

  /** Dynamic light data buffers change per frame and are not statically cacheable. */
  isCacheable(): boolean {
    return false;
  }

  /** Replaces the managed spotlights and refreshes packed data. */
  setLights(lights: readonly SpotLight[]): this {
    this.lights = [...lights];
    this.update();
    return this;
  }

  /** Packs `[x, y, z, distance, dirX, dirY, dirZ, coneCos, r, g, b, penumbraCos]` per spotlight. */
  update(_frame?: unknown): void {
    const count = this.lights.length;
    if (this.data.length !== count * 12) {
      this.data = new Float32Array(count * 12);
    }
    const dir = new Vector3();
    const position = new Vector3();
    for (let i = 0; i < count; i++) {
      const light = this.lights[i];
      light.getWorldPosition(position);
      light.target.getWorldPosition(dir).sub(position);
      if (dir.lengthSq() > 0) dir.normalize();
      else dir.set(0, -1, 0);
      const coneCos = Math.cos(light.angle);
      const penumbraCos = Math.cos(light.angle * (1 - light.penumbra));
      const offset = i * 12;
      this.data[offset] = position.x;
      this.data[offset + 1] = position.y;
      this.data[offset + 2] = position.z;
      this.data[offset + 3] = light.distance;
      this.data[offset + 4] = dir.x;
      this.data[offset + 5] = dir.y;
      this.data[offset + 6] = dir.z;
      this.data[offset + 7] = coneCos;
      this.data[offset + 8] = light.color.r * light.intensity;
      this.data[offset + 9] = light.color.g * light.intensity;
      this.data[offset + 10] = light.color.b * light.intensity;
      this.data[offset + 11] = penumbraCos;
    }
  }

  /** Returns a TSL `vec3` expression accumulating spotlight irradiance with cone falloff. */
  setup(_builder?: unknown): TslNode {
    const count = this.lights.length;
    if (count === 0) return vec3(0, 0, 0);
    let total: TslNode = vec3(0, 0, 0);
    for (let i = 0; i < count; i++) {
      const offset = i * 12;
      const pos = vec3(
        this.data[offset],
        this.data[offset + 1],
        this.data[offset + 2],
      );
      const axis = normalize(
        vec3(
          this.data[offset + 4],
          this.data[offset + 5],
          this.data[offset + 6],
        ),
      );
      const toOrigin = normalize(pos.negate());
      const coneCos = float(this.data[offset + 7]);
      const penumbraCos = float(this.data[offset + 11]);
      const spotFactor = smoothstep(coneCos, penumbraCos, toOrigin.dot(axis));
      const dist = max(pos.length(), 1e-3);
      const attenuation = float(1).div(pow(dist, 2).add(1)).mul(spotFactor);
      const radiance = vec3(
        this.data[offset + 8],
        this.data[offset + 9],
        this.data[offset + 10],
      );
      total = total.add(radiance.mul(attenuation));
    }
    return total;
  }
}
