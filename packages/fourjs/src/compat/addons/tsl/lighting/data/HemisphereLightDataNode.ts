/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import { Vector3 } from "../../../../math.js";
import type { HemisphereLight } from "../../../../lights.js";
import { mix, normalize, vec3, type TslNode } from "../../../../tsl.js";

/**
 * Packed TSL lighting data node storing hemisphere sky/ground colors and
 * up-axis vectors for dynamic lighting pipelines.
 */
export default class HemisphereLightDataNode {
  readonly isHemisphereLightDataNode = true;
  lights: HemisphereLight[] = [];
  data: Float32Array = new Float32Array(0);

  static get type(): string {
    return "HemisphereLightDataNode";
  }

  constructor(lights: readonly HemisphereLight[] = []) {
    this.setLights(lights);
  }

  /** Dynamic light data buffers change per frame and are not statically cacheable. */
  isCacheable(): boolean {
    return false;
  }

  /** Replaces the managed hemisphere lights and refreshes packed data. */
  setLights(lights: readonly HemisphereLight[]): this {
    this.lights = [...lights];
    this.update();
    return this;
  }

  /** Packs `[dir.x, dir.y, dir.z, 0, skyR, skyG, skyB, 0, groundR, groundG, groundB, intensity]` per light. */
  update(_frame?: unknown): void {
    const count = this.lights.length;
    if (this.data.length !== count * 12) {
      this.data = new Float32Array(count * 12);
    }
    const dir = new Vector3();
    for (let i = 0; i < count; i++) {
      const light = this.lights[i];
      light.getWorldPosition(dir);
      if (dir.lengthSq() > 0) dir.normalize();
      else dir.set(0, 1, 0);
      const offset = i * 12;
      this.data[offset] = dir.x;
      this.data[offset + 1] = dir.y;
      this.data[offset + 2] = dir.z;
      this.data[offset + 3] = 0;
      this.data[offset + 4] = light.color.r * light.intensity;
      this.data[offset + 5] = light.color.g * light.intensity;
      this.data[offset + 6] = light.color.b * light.intensity;
      this.data[offset + 7] = 0;
      this.data[offset + 8] = light.groundColor.r * light.intensity;
      this.data[offset + 9] = light.groundColor.g * light.intensity;
      this.data[offset + 10] = light.groundColor.b * light.intensity;
      this.data[offset + 11] = light.intensity;
    }
  }

  /** Returns a TSL `vec3` expression summing sky-to-ground hemisphere irradiance. */
  setup(_builder?: unknown): TslNode {
    const count = this.lights.length;
    if (count === 0) return vec3(0, 0, 0);
    const up = vec3(0, 1, 0);
    let total: TslNode = vec3(0, 0, 0);
    for (let i = 0; i < count; i++) {
      const offset = i * 12;
      const axis = normalize(
        vec3(this.data[offset], this.data[offset + 1], this.data[offset + 2]),
      );
      const sky = vec3(
        this.data[offset + 4],
        this.data[offset + 5],
        this.data[offset + 6],
      );
      const ground = vec3(
        this.data[offset + 8],
        this.data[offset + 9],
        this.data[offset + 10],
      );
      const hemiWeight = axis.dot(up).mul(0.5).add(0.5);
      total = total.add(mix(ground, sky, hemiWeight));
    }
    return total;
  }
}
