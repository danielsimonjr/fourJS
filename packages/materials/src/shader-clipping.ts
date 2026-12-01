import type {
  ShaderGraphBuilder,
  ShaderOperand,
  ShaderExpression,
} from "./node-material-builder.js";

/** Plane coefficients are XYZ normals and an additive W constant, in the same space as the position. */
export interface ShaderClippingOptions {
  /** Clip where any of these planes has negative signed distance. */
  union?: readonly ShaderOperand[];
  /** Clip only where every one of these planes has negative signed distance. */
  intersection?: readonly ShaderOperand[];
  mode?: "fragment" | "alpha" | "hardware";
}

/** Apply union and intersection planes to a surface graph. In alpha mode, call after assigning the graph color. */
export function applyShaderClipping(
  b: ShaderGraphBuilder,
  position: ShaderOperand,
  options: ShaderClippingOptions,
): void {
  if (b.domain !== "surface")
    throw new RangeError("Shader clipping requires a surface graph.");
  if (!options.union?.length && !options.intersection?.length) return;
  const point = b.vec4(position, 1),
    distance = (plane: ShaderOperand) => point.dot(plane);
  const union = (options.union ?? []).map(distance),
    intersection = (options.intersection ?? []).map(distance);
  // Only the union of at most eight planes fits the optional vertex builtin.
  const hardware =
    options.mode === "hardware" &&
    b.output.clipDistances.length + union.length <= 8;
  const alpha = options.mode === "alpha";
  const visible = (d: ShaderExpression) => {
    if (!alpha) return d.compare(">=", 0);
    const width = d.fwidth().multiply(0.5).max(1e-8);
    return d.smoothstep(width.negate(), width);
  };
  if (hardware) {
    b.output.clipDistances = [...b.output.clipDistances, ...union];
    if (!intersection.length) return;
  }
  let coverage = b.constant(1);
  if (!hardware)
    for (const d of union) coverage = coverage.multiply(visible(d));
  if (intersection.length) {
    let outside = b.constant(1);
    for (const d of intersection)
      outside = outside.multiply(visible(d).oneMinus());
    coverage = coverage.multiply(outside.oneMinus());
  }
  if (alpha) {
    const color = b.output.color;
    if (!color)
      throw new RangeError(
        "Assign output.color before applying alpha clipping.",
      );
    coverage = color.swizzle("w").multiply(coverage);
    b.output.color = b.vec4(color.swizzle("xyz"), coverage);
  }
  b.output.coverage = b.output.coverage?.multiply(coverage) ?? coverage;
}
