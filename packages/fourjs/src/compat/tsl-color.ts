import {
  blendShaderColors,
  materialXContrast,
  materialXHeightToNormal,
  shaderCdl,
  shaderConvertColorSpace,
  shaderGrayscale,
  shaderHsvToRgb,
  shaderHue,
  shaderLinearToSrgb,
  shaderLuminance,
  shaderPosterize,
  shaderPremultiplyAlpha,
  shaderRgbToHsv,
  shaderSaturation,
  shaderSrgbToLinear,
  shaderUnpremultiplyAlpha,
  shaderVibrance,
  shaderWorkingLuminanceCoefficients,
  type ShaderBlendMode,
  type ShaderExpression,
  type ShaderGraphBuilder,
} from "@fourjs/materials";
import {
  shaderToneMapRgb,
  shaderToneMappingExposure,
  type ShaderToneMappingOperator,
} from "@fourjs/render";
import {
  node,
  snapshot,
  vec2,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";

// Conversions capture a variable's current recipe. Capturing inside the
// deferred function would instead read the last assignment made before build.
function blend(mode: ShaderBlendMode) {
  const cast = mode === "source-over" ? vec4 : vec3;
  return (base: TslInput, foreground: TslInput): TslNode => {
    const a = cast(base).build,
      b = cast(foreground).build;
    return node((graph) => blendShaderColors(graph, mode, a(graph), b(graph)));
  };
}

/** Darken RGB with a component-wise color burn. */
export const blendBurn = /* @__PURE__ */ blend("burn");
/** Lighten RGB with a component-wise color dodge. */
export const blendDodge = /* @__PURE__ */ blend("dodge");
/** Combine multiply and screen according to each base channel. */
export const blendOverlay = /* @__PURE__ */ blend("overlay");
/** Invert the product of the two inverted RGB colors. */
export const blendScreen = /* @__PURE__ */ blend("screen");
/** Composite straight RGBA foreground over straight RGBA background. */
export const blendColor = /* @__PURE__ */ blend("source-over");

/** RGB weights for the graph's default linear sRGB working space. */
export const workingLuminanceCoefficients = /* @__PURE__ */ node(
  shaderWorkingLuminanceCoefficients,
);

/** Compute a scalar luminance with optional RGB channel weights. */
export function luminance(
  color: TslInput,
  coefficients: TslInput = workingLuminanceCoefficients,
): TslNode {
  const rgb = vec3(color).build,
    weights = vec3(coefficients).build;
  return node((b) => shaderLuminance(rgb(b), weights(b)));
}

/** Return the grayscale intensity of an RGB color. */
export function grayscale(color: TslInput): TslNode {
  const rgb = vec3(color).build;
  return node((b) => shaderGrayscale(rgb(b)));
}

/** Adjust chroma relative to luminance. One leaves the original saturation. */
export function saturation(color: TslInput, adjustment: TslInput = 1): TslNode {
  const rgb = vec3(color).build,
    amount = snapshot(adjustment);
  return node((b) => shaderSaturation(rgb(b), amount(b)));
}

/** Apply a saturation adjustment weighted by the dominant color channel. */
export function vibrance(color: TslInput, adjustment: TslInput = 0): TslNode {
  const rgb = vec3(color).build,
    amount = snapshot(adjustment);
  return node((b) => shaderVibrance(rgb(b), amount(b)));
}

/** Rotate RGB around the neutral axis by an angle in radians. */
export function hue(color: TslInput, adjustment: TslInput = 1): TslNode {
  const rgb = vec3(color).build,
    angle = snapshot(adjustment);
  return node((b) => shaderHue(b, rgb(b), angle(b)));
}

/** Quantize a scalar or vector to multiples of one over the step count. */
export function posterize(value: TslInput, steps: TslInput): TslNode {
  const input = snapshot(value),
    count = snapshot(steps);
  return node((b) => shaderPosterize(input(b), count(b)));
}

/** Apply ASC CDL slope, offset, power and saturation while preserving alpha. */
export function cdl(
  color: TslInput,
  slope: TslInput = 1,
  offset: TslInput = 0,
  power: TslInput = 1,
  saturation: TslInput = 1,
): TslNode {
  const rgba = vec4(color).build,
    scale = snapshot(slope),
    bias = snapshot(offset),
    exponent = snapshot(power),
    amount = snapshot(saturation);
  return node((b) =>
    shaderCdl(b, rgba(b), {
      slope: scale(b),
      offset: bias(b),
      power: exponent(b),
      saturation: amount(b),
    }),
  );
}

function adjustRgb(operation: (rgb: ShaderExpression) => ShaderExpression) {
  return (color: TslInput): TslNode => {
    const rgb = vec3(color).build;
    return node((b) => operation(rgb(b)));
  };
}

/** Decode sRGB components into linear light. */
export const sRGBTransferEOTF = /* @__PURE__ */ adjustRgb(shaderSrgbToLinear);
/** Encode linear-light components for sRGB output. */
export const sRGBTransferOETF = /* @__PURE__ */ adjustRgb(shaderLinearToSrgb);

/** Convert RGBA between named native RGB spaces, retaining the alpha component. */
export function convertColorSpace(
  color: TslInput,
  source: string,
  target: string,
): TslNode {
  const rgba = vec4(color).build;
  return node((b) => shaderConvertColorSpace(b, rgba(b), { source, target }));
}

/** Convert from a named space into linear sRGB. */
export function colorSpaceToWorking(color: TslInput, source: string): TslNode {
  return convertColorSpace(color, source, "srgb-linear");
}

/** Convert from linear sRGB into a named space. */
export function workingToColorSpace(color: TslInput, target: string): TslNode {
  return convertColorSpace(color, "srgb-linear", target);
}

function withBuilder(
  operation: (
    b: ShaderGraphBuilder,
    input: ShaderExpression,
  ) => ShaderExpression,
  width: 3 | 4,
) {
  const cast = width === 4 ? vec4 : vec3;
  return (input: TslInput): TslNode => {
    const read = cast(input).build;
    return node((b) => operation(b, read(b)));
  };
}

/** Multiply RGB by coverage. */
export const premultiplyAlpha = /* @__PURE__ */ withBuilder(
  shaderPremultiplyAlpha,
  4,
);
/** Recover straight RGBA, mapping zero coverage to transparent black. */
export const unpremultiplyAlpha = /* @__PURE__ */ withBuilder(
  shaderUnpremultiplyAlpha,
  4,
);

/** Map signed normal components to RGB. */
export const packNormalToRGB = /* @__PURE__ */ adjustRgb((normal) =>
  normal.packNormalToRGB(),
);
/** Decode signed components from RGB. */
export const unpackRGBToNormal = /* @__PURE__ */ adjustRgb((rgb) =>
  rgb.unpackRGBToNormal(),
);
/** Encode a signed direction as a color. */
export const directionToColor = packNormalToRGB;
/** Recover a signed direction from a color. */
export const colorToDirection = unpackRGBToNormal;
/** Reconstruct the nonnegative Z of a tangent-space normal from its signed XY. */
export function unpackNormal(normal: TslInput): TslNode {
  const xy = vec2(normal).build;
  return node((b) => xy(b).unpackNormal());
}

/** Convert MaterialX RGB to hue in turns, saturation and value. */
export const mx_rgbtohsv = /* @__PURE__ */ withBuilder(shaderRgbToHsv, 3);
/** Convert MaterialX HSV to RGB, wrapping the hue. */
export const mx_hsvtorgb = /* @__PURE__ */ withBuilder(shaderHsvToRgb, 3);
/** Decode a MaterialX sRGB texture sample to linear Rec. 709. */
export const mx_srgb_texture_to_lin_rec709 = sRGBTransferEOTF;
/** Scale the first MaterialX input component around a pivot. */
export function mx_contrast(
  input: TslInput,
  amount: TslInput = 1,
  pivot: TslInput = 0.5,
): TslNode {
  const value = snapshot(input),
    scale = snapshot(amount),
    center = snapshot(pivot);
  return node((b) => materialXContrast(b, value(b), scale(b), center(b)));
}
/** Derive an encoded normal from a height field using fragment derivatives. */
export function mx_heighttonormal(
  height: TslInput,
  scale: TslInput = 1,
  texcoord?: TslInput,
): TslNode {
  const value = snapshot(height),
    strength = snapshot(scale);
  const coords = texcoord === undefined ? undefined : vec2(texcoord).build;
  return node((b) =>
    materialXHeightToNormal(b, value(b), strength(b), coords?.(b)),
  );
}

/** Exposure uniform populated by the native updateShaderToneMappingExposure draw hook. */
export const toneMappingExposure = /* @__PURE__ */ node(
  shaderToneMappingExposure,
);

function toneCurve(mode: ShaderToneMappingOperator) {
  return (color: TslInput, exposure: TslInput = 1): TslNode => {
    const rgb = vec3(color).build,
      gain = snapshot(exposure);
    return node((b) => shaderToneMapRgb(b, rgb(b), mode, gain(b)));
  };
}

/** Apply exposure and clamp linear RGB. */
export const linearToneMapping = /* @__PURE__ */ toneCurve("linear");
/** Compress highlights with the Reinhard curve. */
export const reinhardToneMapping = /* @__PURE__ */ toneCurve("reinhard");
/** Apply the Cineon film response. */
export const cineonToneMapping = /* @__PURE__ */ toneCurve("cineon");
/** Apply the fitted ACES filmic display transform. */
export const acesFilmicToneMapping = /* @__PURE__ */ toneCurve("aces-filmic");
/** Apply the AgX display transform. */
export const agxToneMapping = /* @__PURE__ */ toneCurve("agx");
/** Apply the neutral display transform. */
export const neutralToneMapping = /* @__PURE__ */ toneCurve("neutral");

/** Map an explicit RGBA expression. Pass undefined for the native exposure binding. */
export function toneMapping(
  mode: Parameters<TslNode["toneMapping"]>[0],
  exposure: TslInput | undefined,
  color: TslInput,
): TslNode {
  return vec4(color).toneMapping(mode, exposure ?? toneMappingExposure);
}
