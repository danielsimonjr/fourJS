import {
  ColorManagement as NativeColorManagement,
  Matrix3,
  type RgbSpaceDefinition,
  type ColorRGB,
} from "@fourjs/math";

/** Compatibility color conversions are scoped independently of native math defaults. */
export const authoredColors = /* @__PURE__ */ new NativeColorManagement(
  "srgb-linear",
);

type Rows = RgbSpaceDefinition["toXYZ"];
/** Colorimetric data for registering a linear or sRGB-transfer space. Matrices
 * may be Matrix3 instances or native row-major tuples. */
export interface ColorSpaceDefinition {
  readonly primaries: RgbSpaceDefinition["primaries"];
  readonly whitePoint: RgbSpaceDefinition["whitePoint"];
  readonly transfer: RgbSpaceDefinition["transfer"];
  readonly toXYZ: Matrix3 | Rows;
  readonly fromXYZ: Matrix3 | Rows;
  readonly luminanceCoefficients: RgbSpaceDefinition["luminanceCoefficients"];
  readonly workingColorSpaceConfig?: { readonly unpackColorSpace: string };
  readonly outputColorSpaceConfig?: {
    readonly drawingBufferColorSpace: string;
    readonly toneMappingMode?: RgbSpaceDefinition["toneMappingMode"];
  };
}

type ColorSpace = ColorSpaceDefinition & {
  readonly toXYZ: Matrix3;
  readonly fromXYZ: Matrix3;
};

type ColorValue = {
  r: number;
  g: number;
  b: number;
  setRGB(r: number, g: number, b: number): unknown;
};
function numeric<T extends readonly number[]>(v: T, length: number): T {
  if (
    !Array.isArray(v) ||
    v.length !== length ||
    !Array.from(v).every(Number.isFinite)
  )
    throw new TypeError("Expected finite color space coefficients.");
  return Object.freeze([...v]) as unknown as T;
}
function rows(m: Matrix3 | Rows): Rows {
  if (!(m instanceof Matrix3)) return numeric(m, 9);
  const e = m.elements;
  return numeric<Rows>(
    [e[0], e[3], e[6], e[1], e[4], e[7], e[2], e[5], e[8]],
    9,
  );
}
function definition(space: ColorSpaceDefinition): RgbSpaceDefinition {
  const mode = space.outputColorSpaceConfig?.toneMappingMode;
  if (space.transfer !== "linear" && space.transfer !== "srgb")
    throw new RangeError("Expected a linear or sRGB transfer.");
  if (mode !== undefined && mode !== "standard" && mode !== "extended")
    throw new RangeError("Expected standard or extended tone mapping.");
  return {
    primaries: numeric(space.primaries, 6),
    whitePoint: numeric(space.whitePoint, 2),
    transfer: space.transfer,
    toXYZ: rows(space.toXYZ),
    fromXYZ: rows(space.fromXYZ),
    luminanceCoefficients: numeric(space.luminanceCoefficients, 3),
    drawingBufferColorSpace:
      space.outputColorSpaceConfig?.drawingBufferColorSpace,
    unpackColorSpace: space.workingColorSpaceConfig?.unpackColorSpace,
    toneMappingMode: mode,
  };
}

const names = /* @__PURE__ */ new Set([
  "srgb-linear",
  "srgb",
  "extended-srgb",
  "display-p3",
  "display-p3-linear",
  "rec2020-linear",
]);

function convert<T extends ColorValue>(
  color: T,
  source: string,
  target: string,
): T {
  if (authoredColors.enabled && source && target && source !== target) {
    const values: ColorRGB = [color.r, color.g, color.b];
    authoredColors.convert(values, source, target);
    color.setRGB(...values);
  }
  return color;
}

/** Authoring context shared by compatibility Color instances. Changing primaries
 * affects subsequent color operations only. Native renderers still consume
 * linear sRGB and do not change their output transforms or shader settings. */
export const ColorManagement = {
  /** Whether automatic input and output color conversions are active. */
  get enabled() {
    return authoredColors.enabled;
  },
  /** Enable or disable automatic conversion for subsequent operations. */
  set enabled(enabled: boolean) {
    authoredColors.enabled = enabled;
  },
  /** The space used for color components during authoring. */
  get workingColorSpace() {
    return authoredColors.workingColorSpace;
  },
  /** Select the registered linear working space for future color operations. */
  set workingColorSpace(space: string) {
    authoredColors.workingColorSpace = space;
  },
  /** Read a snapshot of registered spaces. Use define() to register changes. */
  get spaces() {
    const result = Object.create(null) as Record<string, ColorSpace>;
    for (const name of names) {
      const space = authoredColors.getSpace(name);
      result[name] = {
        primaries: [...space.primaries],
        whitePoint: [...space.whitePoint],
        transfer: space.transfer,
        toXYZ: new Matrix3(...space.toXYZ),
        fromXYZ: new Matrix3(...space.fromXYZ),
        luminanceCoefficients: [...space.luminanceCoefficients],
        ...(space.unpackColorSpace && {
          workingColorSpaceConfig: { unpackColorSpace: space.unpackColorSpace },
        }),
        ...(space.drawingBufferColorSpace && {
          outputColorSpaceConfig: {
            drawingBufferColorSpace: space.drawingBufferColorSpace,
            toneMappingMode: authoredColors.getToneMappingMode(name),
          },
        }),
      };
    }
    return result;
  },
  /** Register all records together after validating their dimensions and transfer curves. */
  define(spaces: Readonly<Record<string, ColorSpaceDefinition>>) {
    const definitions = Object.create(null) as Record<
      string,
      RgbSpaceDefinition
    >;
    for (const [name, space] of Object.entries(spaces)) {
      if (!name) throw new RangeError("A color space needs a nonempty name.");
      definitions[name] = definition(space);
    }
    authoredColors.define(definitions);
    for (const name of Object.keys(definitions)) names.add(name);
  },
  convert,
  /** Decode an authored RGB triplet directly into its existing Color. */
  colorSpaceToWorking<T extends ColorValue>(color: T, source: string) {
    return convert(color, source, authoredColors.workingColorSpace);
  },
  /** Encode working values into a named space in place. */
  workingToColorSpace<T extends ColorValue>(color: T, target: string) {
    return convert(color, authoredColors.workingColorSpace, target);
  },
  /** Read xy coordinates in red, green and blue order. */
  getPrimaries(space: string) {
    return authoredColors.getPrimaries(space);
  },
  /** Return the transfer function, treating untagged values as linear. */
  getTransfer(space: string) {
    return authoredColors.getTransfer(space);
  },
  /** Output range configuration, independent of any renderer. */
  getToneMappingMode(space: string) {
    return authoredColors.getToneMappingMode(space);
  },
  /** Write relative luminance weights into the supplied Vector3. */
  getLuminanceCoefficients<
    T extends { set(x: number, y: number, z: number): unknown },
  >(target: T, space?: string): T {
    target.set(...authoredColors.getLuminanceCoefficients(space));
    return target;
  },
};
