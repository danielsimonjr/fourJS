import {
  packRgbHex,
  unpackRgbHex,
  parseColorRGB,
  srgbToLinearRGB,
  type ColorRGB,
} from "@fourjs/math";

type FogColor = number | string | Readonly<ColorRGB>;

function linearColor(value: FogColor): ColorRGB {
  if (typeof value === "number") return unpackRgbHex(value);
  if (typeof value === "string")
    return srgbToLinearRGB(parseColorRGB(value), [0, 0, 0]);
  return [...value];
}

/** Linear camera-depth haze, with packed sRGB, CSS or linear RGB input. */
export class Fog {
  /** Selects the native linear equation in setSceneFog. */
  readonly kind = "linear" as const;
  /** Application name serialized with the fog. */
  name = "";
  /** Mutable linear RGB channels. */
  readonly color: ColorRGB;
  /** Constructs a linear ramp from near to far camera depth. */
  constructor(
    color: FogColor = 0xffffff,
    public near = 1,
    public far = 1000,
  ) {
    this.color = linearColor(color);
  }
  /** Copies the color and range into an independently editable fog. */
  clone(): Fog {
    return new Fog(this.color, this.near, this.far);
  }
  /** Writes the r187 scene JSON fog representation. */
  toJSON() {
    return {
      type: "Fog",
      name: this.name,
      color: packRgbHex(this.color),
      near: this.near,
      far: this.far,
    };
  }
}

/** Squared exponential camera-depth haze, accepting the same colors as Fog. */
export class FogExp2 {
  /** Selects the native exponential equation in setSceneFog. */
  readonly kind = "exp2" as const;
  /** Application name serialized with the fog. */
  name = "";
  /** Mutable linear RGB channels. */
  readonly color: ColorRGB;
  /** Constructs exponential fog with inverse-distance density. */
  constructor(
    color: FogColor = 0xffffff,
    public density = 0.00025,
  ) {
    this.color = linearColor(color);
  }
  /** Copies the color and density into an independently editable fog. */
  clone(): FogExp2 {
    return new FogExp2(this.color, this.density);
  }
  /** Writes the r187 scene JSON fog representation. */
  toJSON() {
    return {
      type: "FogExp2",
      name: this.name,
      color: packRgbHex(this.color),
      density: this.density,
    };
  }
}
