import type { ColorRGB, ColorRGBA } from "./color.js";
import { Matrix3 } from "./matrix3.js";
import { toXyz, fromXyz, transform } from "./rgb-spaces.js";

type Rows = Readonly<Parameters<Matrix3["set"]>>;
/** Defines RGB primaries and the transfer to and from their linear values. Both XYZ transforms use row-major order. */
export interface RgbSpaceDefinition {
  readonly primaries: readonly [number, number, number, number, number, number];
  readonly whitePoint: readonly [number, number];
  readonly transfer: "linear" | "srgb";
  readonly toXYZ: Rows;
  readonly fromXYZ: Rows;
  /** Weights for converting linear red, green and blue to relative luminance. */
  readonly luminanceCoefficients: readonly [
    red: number,
    green: number,
    blue: number,
  ];
  readonly drawingBufferColorSpace?: string;
  readonly unpackColorSpace?: string;
  readonly toneMappingMode?: "standard" | "extended";
}

/** Scoped RGB conversions for authored colors. Convert working values to native linear sRGB before assigning them to lights and materials. */
export class ColorManagement {
  /** Disables conversions within this context when false. */
  enabled = true;
  #working = "linear";
  readonly #spaces = new Map<string, RgbSpaceDefinition>();
  constructor(workingColorSpace = "linear") {
    const whitePoint = [0.3127, 0.329] as const;
    const space = (
      gamut: keyof typeof toXyz,
      primaries: RgbSpaceDefinition["primaries"],
      luminanceCoefficients: RgbSpaceDefinition["luminanceCoefficients"],
    ): RgbSpaceDefinition => ({
      primaries,
      whitePoint,
      transfer: "linear",
      toXYZ: toXyz[gamut],
      fromXYZ: fromXyz[gamut],
      luminanceCoefficients,
    });
    const linear = {
      ...space(
        "srgb",
        [0.64, 0.33, 0.3, 0.6, 0.15, 0.06],
        [0.2126, 0.7152, 0.0722],
      ),
      drawingBufferColorSpace: "srgb",
      unpackColorSpace: "srgb",
    };
    const p3 = {
      ...space(
        "p3",
        [0.68, 0.32, 0.265, 0.69, 0.15, 0.06],
        [0.2289, 0.6917, 0.0793],
      ),
      drawingBufferColorSpace: "display-p3",
      unpackColorSpace: "display-p3",
    };
    const encoded = (linear: RgbSpaceDefinition): RgbSpaceDefinition => ({
      ...linear,
      transfer: "srgb",
      unpackColorSpace: undefined,
    });
    this.define({
      linear,
      "srgb-linear": linear,
      srgb: encoded(linear),
      "extended-srgb": { ...encoded(linear), toneMappingMode: "extended" },
      "display-p3-linear": p3,
      "display-p3": encoded(p3),
      "rec2020-linear": space(
        "rec2020",
        [0.708, 0.292, 0.17, 0.797, 0.131, 0.046],
        [0.2627, 0.678, 0.0593],
      ),
    });
    this.workingColorSpace = workingColorSpace;
  }
  /** Registers or replaces space definitions in this context. */
  define(spaces: Readonly<Record<string, RgbSpaceDefinition>>): void {
    if (spaces[this.#working] && spaces[this.#working].transfer !== "linear")
      throw new RangeError("A working RGB space must have a linear transfer.");
    for (const [name, space] of Object.entries(spaces))
      this.#spaces.set(name, space);
  }
  /** Returns the colorimetry and optional output/unpack configuration of a registered space. */
  getSpace(name: string): RgbSpaceDefinition {
    const space = this.#spaces.get(name);
    if (!space) throw new RangeError("Unknown RGB color space: " + name);
    return space;
  }
  /** Linear working space used by this context's input and output conversions. */
  get workingColorSpace(): string {
    return this.#working;
  }
  set workingColorSpace(value: string) {
    if (this.getSpace(value).transfer !== "linear")
      throw new RangeError("A working RGB space must have a linear transfer.");
    this.#working = value;
  }
  /** Returns the xy chromaticities of the red, green and blue primaries. */
  getPrimaries(name: string): RgbSpaceDefinition["primaries"] {
    return this.getSpace(name).primaries;
  }
  /** Returns the registered transfer. Unspecified data has a linear transfer. */
  getTransfer(name: string): "linear" | "srgb" {
    return name ? this.getSpace(name).transfer : "linear";
  }
  /** Returns the output tone mapping configuration, defaulting to standard range. */
  getToneMappingMode(name: string): "standard" | "extended" {
    return this.getSpace(name).toneMappingMode ?? "standard";
  }
  /** Returns the working or requested space's luminance coefficients. */
  getLuminanceCoefficients(
    name = this.#working,
  ): readonly [red: number, green: number, blue: number] {
    return this.getSpace(name).luminanceCoefficients;
  }
  /** Supplies the linear-primary conversion matrix for a CPU or shader transformation. */
  getMatrix(from: string, to: string, out = new Matrix3()): Matrix3 {
    const a = this.getSpace(from),
      b = this.getSpace(to);
    return out.set(...b.fromXYZ).multiply(new Matrix3(...a.toXYZ));
  }
  /** Converts RGB in place, retaining alpha and extended values. Empty space labels leave data untouched. */
  convert<T extends ColorRGB | ColorRGBA>(
    color: T,
    from: string,
    to: string,
  ): T {
    if (!this.enabled || !from || !to || from === to) return color;
    const a = this.getSpace(from),
      b = this.getSpace(to);
    if (a.transfer === "srgb")
      for (let i = 0; i < 3; i++) {
        const c = color[i];
        color[i] =
          c < 0.04045
            ? c * 0.0773993808
            : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
      }
    if (a.primaries !== b.primaries || a.whitePoint !== b.whitePoint) {
      transform(a.toXYZ, color);
      transform(b.fromXYZ, color);
    }
    if (b.transfer === "srgb")
      for (let i = 0; i < 3; i++) {
        const c = color[i];
        color[i] =
          c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055;
      }
    return color;
  }
  /** Decodes an authored color into this context's working primaries. */
  colorSpaceToWorking<T extends ColorRGB | ColorRGBA>(
    color: T,
    source: string,
  ): T {
    return this.convert(color, source, this.#working);
  }
  /** Converts working RGB to the requested output encoding. Use "linear" for renderer inputs. */
  workingToColorSpace<T extends ColorRGB | ColorRGBA>(
    color: T,
    target: string,
  ): T {
    return this.convert(color, this.#working, target);
  }
}
