import type {
  ShaderExpression,
  ShaderOperand,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

interface LineDistanceInputs {
  scale?: ShaderOperand;
  offset?: ShaderOperand;
  distance?: ShaderOperand;
}

/** Scaled and offset local path length interpolated across a wide-line mesh with path UVs. */
export function shaderLineDashDistance(
  b: ShaderGraphBuilder,
  options: LineDistanceInputs = {},
): ShaderExpression {
  const distance = b.expression(options.distance ?? b.uv().swizzle("x"));
  return distance.multiply(options.scale ?? 1).add(options.offset ?? 0);
}

/** A fragment coverage mask for a repeating line dash. Apply to a wide-line mesh built with pathUvs.
 * Lengths and phase use scaled local-space path units. Length and gap should sum to a positive period.
 */
export function shaderLineDashMask(
  b: ShaderGraphBuilder,
  options: LineDistanceInputs & { length: ShaderOperand; gap: ShaderOperand },
): ShaderExpression {
  const length = b.expression(options.length);
  const phase = shaderLineDashDistance(b, options);
  return phase.mod(length.add(options.gap)).compare("<=", length);
}
