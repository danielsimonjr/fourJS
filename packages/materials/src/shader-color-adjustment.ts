import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

const rec709 = [0.2126, 0.7152, 0.0722] as const;

/** Linear luminance or grayscale from RGB, with optional working-space coefficients. */
export function shaderLuminance(
  rgb: ShaderExpression,
  coefficients: ShaderOperand = rec709,
): ShaderExpression {
  return rgb.dot(coefficients);
}

/** Grayscale luminance for RGB matching r187 `grayscale` (scalar output). */
export function shaderGrayscale(
  rgb: ShaderExpression,
  coefficients: ShaderOperand = rec709,
): ShaderExpression {
  return shaderLuminance(rgb, coefficients);
}

/** Adjusts RGB saturation around the input luminance. */
export function shaderSaturation(
  rgb: ShaderExpression,
  amount: ShaderOperand = 1,
  coefficients: ShaderOperand = rec709,
): ShaderExpression {
  const gray = shaderLuminance(rgb, coefficients);
  return rgb.subtract(gray).multiply(amount).add(gray).max(0);
}

/** Adjusts the least saturated RGB channels most strongly. */
export function shaderVibrance(
  rgb: ShaderExpression,
  amount: ShaderOperand = 0,
): ShaderExpression {
  const r = rgb.swizzle("x"),
    g = rgb.swizzle("y"),
    b = rgb.swizzle("z");
  const average = r.add(g).add(b).divide(3);
  const largest = r.max(g.max(b));
  const weight = largest.subtract(average).multiply(amount).multiply(-3);
  return largest.subtract(rgb).multiply(weight).add(rgb).max(0);
}

/** Rotates RGB around the gray axis by an angle in radians. */
export function shaderHue(
  builder: ShaderGraphBuilder,
  rgb: ShaderExpression,
  radians: ShaderOperand = 1,
): ShaderExpression {
  const k = builder.constant([0.57735, 0.57735, 0.57735]),
    angle = builder.expression(radians);
  const cosine = angle.cos();
  return rgb
    .multiply(cosine)
    .add(
      k
        .cross(rgb)
        .multiply(angle.sin())
        .add(
          k.multiply(k.dot(rgb).multiply(builder.constant(1).subtract(cosine))),
        ),
    )
    .max(0);
}

/** Quantizes each component to an integral multiple of one divided by steps. */
export function shaderPosterize(
  value: ShaderExpression,
  steps: ShaderOperand,
): ShaderExpression {
  return value.multiply(steps).floor().divide(steps);
}

/** ASC CDL grading parameters for a linear shader graph expression. */
export interface ShaderCdlOptions {
  /** Per-channel input scale. */
  slope?: ShaderOperand;
  /** Per-channel bias applied before exponentiation. */
  offset?: ShaderOperand;
  /** Positive per-channel exponent. */
  power?: ShaderOperand;
  /** Graded channel deviation from the original luminance. */
  saturation?: ShaderOperand;
  /** RGB coefficients for computing input luminance; defaults to Rec. 709. */
  coefficients?: ShaderOperand;
}

/** Applies slope, offset, power and saturation to RGB while retaining the input alpha. */
export function shaderCdl(
  builder: ShaderGraphBuilder,
  rgba: ShaderExpression,
  options: ShaderCdlOptions = {},
): ShaderExpression {
  const rgb = rgba.swizzle("xyz");
  const luma = shaderLuminance(rgb, options.coefficients);
  const base = rgb
    .multiply(options.slope ?? 1)
    .add(options.offset ?? 0)
    .max(0);
  const powered = base.pow(options.power ?? 1);
  const channels = ["x", "y", "z"] as const;
  const gradedChannels = channels.map((axis) =>
    base
      .swizzle(axis)
      .compare(">", 0)
      .choose(powered.swizzle(axis), base.swizzle(axis)),
  );
  const graded = luma
    .add(
      builder
        .vec3(gradedChannels[0], gradedChannels[1], gradedChannels[2])
        .subtract(luma)
        .multiply(options.saturation ?? 1),
    )
    .max(0);
  return builder.vec4(graded, rgba.swizzle("w"));
}

/** Converts live RGB to MaterialX hue (turns), saturation and value without clamping HDR channels. */
export function shaderRgbToHsv(
  b: ShaderGraphBuilder,
  rgb: ShaderExpression,
): ShaderExpression {
  if (b.typeOf(rgb) !== "vec3")
    throw new RangeError("RGB conversion requires a vec3.");
  const r = rgb.swizzle("x"),
    g = rgb.swizzle("y"),
    blue = rgb.swizzle("z");
  const value = r.max(g).max(blue),
    chroma = value.subtract(r.min(g).min(blue));
  const positive = value.compare(">", 0),
    chromatic = chroma.compare(">", 0);
  const saturation = positive.choose(
    chroma.divide(positive.choose(value, 1)),
    0,
  );
  const difference = r
    .compare("==", value)
    .choose(
      g.subtract(blue),
      g.compare("==", value).choose(blue.subtract(r), r.subtract(g)),
    );
  const sector = r
    .compare("==", value)
    .choose(0, g.compare("==", value).choose(2, 4));
  const hue = sector
    .add(difference.divide(chromatic.choose(chroma, 1)))
    .divide(6)
    .fract();
  return b.vec3(saturation.compare(">", 0).choose(hue, 0), saturation, value);
}

/** Converts a MaterialX HSV expression to RGB, wrapping hue in turns and retaining extended values. */
export function shaderHsvToRgb(
  b: ShaderGraphBuilder,
  hsv: ShaderExpression,
): ShaderExpression {
  if (b.typeOf(hsv) !== "vec3")
    throw new RangeError("HSV conversion requires a vec3.");
  const saturation = hsv.swizzle("y"),
    value = hsv.swizzle("z");
  const ramps = hsv
    .swizzle("x")
    .fract()
    .multiply(6)
    .add([0, 4, 2])
    .mod(6)
    .subtract(3)
    .abs()
    .subtract(1)
    .saturate();
  const amount = saturation.compare("<", 0.0001).choose(0, saturation);
  return ramps.subtract(1).multiply(amount).add(1).multiply(value);
}
