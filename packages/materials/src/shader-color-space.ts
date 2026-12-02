import { ColorManagement } from "@fourjs/math";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

const defaultManagement = /* @__PURE__ */ new ColorManagement();

/** Capture the working RGB space's luminance coefficients as a constant shader vector. */
export function shaderWorkingLuminanceCoefficients(
  builder: ShaderGraphBuilder,
  management: ColorManagement = defaultManagement,
): ShaderExpression {
  return builder.constant(management.getLuminanceCoefficients());
}

/** Decode shader RGB from sRGB to linear light using the piecewise display transfer. */
export function shaderSrgbToLinear(rgb: ShaderExpression): ShaderExpression {
  const curved = rgb.multiply(0.9478672986).add(0.0521327014).max(0).pow(2.4);
  return curved.mix(
    rgb.multiply(0.0773993808),
    rgb.step([0.04045, 0.04045, 0.04045]),
  );
}

/** Encode linear-light shader RGB for an sRGB display, including negative and HDR components. */
export function shaderLinearToSrgb(rgb: ShaderExpression): ShaderExpression {
  const curved = rgb.max(0).pow(0.41666).multiply(1.055).subtract(0.055);
  return curved.mix(
    rgb.multiply(12.92),
    rgb.step([0.0031308, 0.0031308, 0.0031308]),
  );
}

/** Source and destination space labels resolved when building a graph. Omitted labels use the context's working space. */
export interface ShaderColorSpaceOptions {
  readonly source?: string;
  readonly target?: string;
  readonly management?: ColorManagement;
}

/** Convert RGBA between registered RGB spaces while preserving alpha. */
export function shaderConvertColorSpace(
  b: ShaderGraphBuilder,
  rgba: ShaderExpression,
  options: ShaderColorSpaceOptions = {},
): ShaderExpression {
  const management = options.management ?? defaultManagement;
  const source = options.source ?? management.workingColorSpace,
    target = options.target ?? management.workingColorSpace;
  if (!management.enabled || !source || !target || source === target)
    return rgba;
  const from = management.getSpace(source),
    to = management.getSpace(target);
  let rgb = rgba.swizzle("xyz");
  if (from.transfer === "srgb") rgb = shaderSrgbToLinear(rgb);
  if (from.primaries !== to.primaries || from.whitePoint !== to.whitePoint)
    rgb = b.constant(management.getMatrix(source, target)).multiply(rgb);
  if (to.transfer === "srgb") rgb = shaderLinearToSrgb(rgb);
  return b.vec4(rgb, rgba.swizzle("w"));
}

/** Convert straight RGBA to premultiplied RGBA. */
export function shaderPremultiplyAlpha(
  b: ShaderGraphBuilder,
  rgba: ShaderExpression,
): ShaderExpression {
  const alpha = rgba.swizzle("w");
  return b.vec4(rgba.swizzle("xyz").multiply(alpha), alpha);
}

/** Recover straight RGBA and return transparent black when alpha is zero. */
export function shaderUnpremultiplyAlpha(
  b: ShaderGraphBuilder,
  rgba: ShaderExpression,
): ShaderExpression {
  const alpha = rgba.swizzle("w"),
    zero = alpha.compare("==", 0);
  return zero.choose(
    [0, 0, 0, 0],
    b.vec4(rgba.swizzle("xyz").divide(alpha.add(zero)), alpha),
  );
}
