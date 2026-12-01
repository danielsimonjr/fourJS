import type {
  ShaderExpression,
  ShaderOperand,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/** A fragment coverage mask for a repeating line dash. Apply to a wide-line mesh built with pathUvs.
 * Lengths and phase use scaled local-space path units. Length and gap should sum to a positive period.
 */
export function shaderLineDashMask(
  b: ShaderGraphBuilder,
  options: {
    length: ShaderOperand;
    gap: ShaderOperand;
    scale?: ShaderOperand;
    offset?: ShaderOperand;
    distance?: ShaderOperand;
  },
): ShaderExpression {
  const distance = b.expression(options.distance ?? b.uv().swizzle("x"));
  const length = b.expression(options.length);
  const phase = distance.multiply(options.scale ?? 1).add(options.offset ?? 0);
  return phase.mod(length.add(options.gap)).compare("<=", length);
}
