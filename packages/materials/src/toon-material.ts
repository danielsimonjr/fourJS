import type { MaterialOptions } from "./material.js";
import {
  StandardMaterial,
  type StandardMaterialOptions,
} from "./standard-material.js";
import type { MaterialTexture } from "./texture.js";

/** Diffuse surface inputs shared with standard shading, plus an optional luminance ramp. */
export interface ToonMaterialOptions
  extends
    MaterialOptions,
    Pick<
      StandardMaterialOptions,
      | "baseColor"
      | "map"
      | "normalMap"
      | "normalScale"
      | "normalScaleY"
      | "normalMapFlipY"
      | "alphaCutoff"
      | "lightMapChannel"
      | "emissive"
      | "emissiveMap"
      | "occlusionMap"
      | "occlusionStrength"
      | "lightMap"
      | "lightMapIntensity"
      | "vertexColors"
    > {
  /** Red-channel lookup across the signed incoming light angle. */
  gradientMap?: MaterialTexture | null;
}

/** Banded diffuse lighting for directional and local lights. */
export class ToonMaterial extends StandardMaterial {
  override readonly toon: { gradientMap: MaterialTexture | null };

  constructor(options: ToonMaterialOptions = {}) {
    super(options);
    this.toon = { gradientMap: options.gradientMap ?? null };
  }

  /** Light-response ramp. Null selects the derivative-filtered two-band response. */
  get gradientMap(): MaterialTexture | null {
    return this.toon.gradientMap;
  }
  set gradientMap(value: MaterialTexture | null) {
    this.toon.gradientMap = value;
    this.markDirty();
  }
}
