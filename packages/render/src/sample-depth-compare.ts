import type {
  ShaderComparisonOp,
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "@fourjs/materials";

/** Sampling controls for a graph effect's source depth attachment. */
export interface DepthCompareOptions {
  /** Normalized texture coordinates; defaults to the current screen UV. */
  readonly uv?: ShaderOperand;
  /** Compares reference depth (left) with stored depth (right). Defaults to <=. */
  readonly comparison?: ShaderComparisonOp;
  /** Linear filtering interpolates four individual comparison outcomes. */
  readonly filter?: "nearest" | "linear";
}

/**
 * Returns a scalar depth comparison for a screen graph effect with sourceDepth enabled.
 * Reference and stored values use the source target's native depth convention.
 */
export function sampleDepthCompare(
  graph: ShaderGraphBuilder,
  reference: ShaderOperand,
  options: DepthCompareOptions = {},
): ShaderExpression {
  if (graph.domain !== "screen")
    throw new RangeError("Depth comparisons require a screen graph.");
  const uv =
    options.uv === undefined ? graph.uv() : graph.expression(options.uv);
  const ref = graph.expression(reference);
  const compare = (coord: ShaderExpression) =>
    ref.compare(
      options.comparison ?? "<=",
      graph.sampler("sourceDepth", coord).swizzle("x"),
    );
  if (options.filter !== "linear") return compare(uv);
  const size = graph.textureSize("sourceDepth");
  const p = uv.multiply(size).subtract(0.5);
  const low = p.floor().add(0.5);
  const weights = p.fract();
  const tap = (x: number, y: number) => compare(low.add([x, y]).divide(size));
  return tap(0, 0)
    .mix(tap(1, 0), weights.swizzle("x"))
    .mix(tap(0, 1).mix(tap(1, 1), weights.swizzle("x")), weights.swizzle("y"));
}
