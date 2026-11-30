import type { MaterialOptions } from "./material.js";
import {
  StandardMaterial,
  type StandardMaterialOptions,
} from "./standard-material.js";

/** Unlit square point sprites, optionally tinted by a texture and per-point RGBA. */
export interface PointMaterialOptions
  extends
    MaterialOptions,
    Pick<
      StandardMaterialOptions,
      "map" | "baseColor" | "vertexColors" | "alphaCutoff"
    > {
  size?: number;
  sizeAttenuation?: boolean;
}
/** Shared appearance of a PointCloud. Orthographic sizes are always measured in physical pixels. */
export class PointMaterial extends StandardMaterial {
  #size = 1;
  sizeAttenuation: boolean;
  constructor(options: PointMaterialOptions = {}) {
    super({ ...options, unlit: true, side: "double" });
    this.size = options.size ?? 1;
    this.sizeAttenuation = options.sizeAttenuation ?? true;
  }
  get size() {
    return this.#size;
  }
  set size(value: number) {
    if (!Number.isFinite(value) || value < 0)
      throw new RangeError("Point size must be finite and nonnegative.");
    this.#size = value;
  }
}
