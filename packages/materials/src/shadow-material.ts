import { LitMaterial, type LitMaterialOptions } from "./lit-material.js";

/** A transparent receiver that composites the shadow tint where scene lights are occluded. */
export class ShadowMaterial extends LitMaterial {
  override get shadowOnly(): boolean {
    return true;
  }
  constructor(options: LitMaterialOptions = {}) {
    super({
      color: [0, 0, 0, 1],
      transparent: true,
      blendMode: "source-over",
      depthWrite: false,
      ...options,
    });
  }
}
