import type { ColorRepresentation } from "../../basic.js";
import { DirectionalLight } from "../../lights.js";
import { SunLightShadow } from "./SunLightShadow.js";

/** Directional sun light with solar disc angular size and {@link SunLightShadow}. */
export class SunLight extends DirectionalLight {
  readonly isSunLight = true;
  override type = "SunLight";
  declare readonly shadow: SunLightShadow;
  /** Apparent angular diameter of the sun disc in radians (default ~0.53 deg). */
  angularDiameter = 0.0093;

  constructor(color: ColorRepresentation = 0xffffff, intensity = 1) {
    super(color, intensity);
    Object.defineProperty(this, "shadow", {
      value: new SunLightShadow(this.native),
      enumerable: true,
      configurable: true,
      writable: false,
    });
  }

  /** Copies color, intensity, shadow settings, target, and solar angular diameter. */
  override copy(
    source: Parameters<DirectionalLight["copy"]>[0],
    recursive = true,
  ): this {
    super.copy(source, recursive);
    if (source instanceof SunLight)
      this.angularDiameter = source.angularDiameter;
    return this;
  }

  /** Releases native light and shadow resources. */
  override dispose(): void {
    super.dispose();
  }

  /** Serializes the sun light to Three.js Object JSON format. */
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.angularDiameter = this.angularDiameter;
    return data;
  }
}
