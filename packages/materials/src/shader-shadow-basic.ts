import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/**
 * Options for the planar shadow filters, which mirror the r187
 * `ShadowFilterNode.js` functions. The compare direction follows the shadow
 * map's compare function: r187's `ShadowNode` picks `LessEqualCompare` for a
 * forward depth buffer and `GreaterEqualCompare` for a reversed one.
 */
export interface ShaderPlanarShadowFilterOptions {
  /** Layer of an array shadow map; omitting it samples a plain 2D map. */
  depthLayer?: ShaderOperand;
  /** Compares `shadowCoord.z >= texel`, as a reversed shadow map does. */
  reversedDepth?: boolean;
}

/** Options for the point shadow filters, which mirror `PointShadowNode.js`. */
export interface ShaderPointShadowFilterOptions {
  /** Compares `dp >= texel`, as a reversed shadow cube map does. */
  reversedDepth?: boolean;
}

/** Samples the stored depth texel the filter reads, honoring an array layer. */
function shadowTexel(
  b: ShaderGraphBuilder,
  depthTexture: string,
  shadowCoord: ShaderExpression,
  depthLayer: ShaderOperand | undefined,
): ShaderExpression {
  if (depthLayer === undefined)
    return b
      .sampler(depthTexture, shadowCoord.swizzle("xy"), "2d")
      .swizzle("x");
  return b
    .sampler(
      depthTexture,
      b.vec3(shadowCoord.swizzle("xy"), b.expression(depthLayer)),
      "array",
    )
    .swizzle("x");
}

/** Applies the shadow map's depth-compare predicate to one stored texel. */
function compareDepth(
  texel: ShaderExpression,
  reference: ShaderExpression,
  reversedDepth: boolean,
): ShaderExpression {
  return reversedDepth
    ? reference.compare(">=", texel)
    : texel.compare(">=", reference);
}

/**
 * The r187 `BasicShadowFilter` planar filter: an unfiltered shadow map whose
 * result is the binary depth comparison of the texel at `shadowCoord.xy`
 * against `shadowCoord.z`. The bound sampler must be a depth-storing data
 * texture — a color map's channels are not depth samples — and the comparison
 * is the hardware `sampler2DShadow` predicate, which for nearest filtering is
 * the same `step(reference, stored)` r187 falls back to without compare
 * support.
 */
export function shaderBasicShadowFilter(
  b: ShaderGraphBuilder,
  depthTexture: string,
  shadowCoord: ShaderOperand,
  options: ShaderPlanarShadowFilterOptions = {},
): ShaderExpression {
  const coord = b.expression(shadowCoord);
  return compareDepth(
    shadowTexel(b, depthTexture, coord, options.depthLayer),
    coord.swizzle("z"),
    options.reversedDepth === true,
  );
}

/**
 * The r187 `BasicPointShadowFilter` point filter: the binary depth comparison
 * of the shadow cube map texel along `bd3D` against `dp`. `bd3D` is the
 * direction from the light to the fragment and `dp` the precomputed reference
 * depth — arguments are a direction and a depth, not a uv.
 */
export function shaderBasicPointShadowFilter(
  b: ShaderGraphBuilder,
  depthTexture: string,
  bd3D: ShaderOperand,
  dp: ShaderOperand,
  options: ShaderPointShadowFilterOptions = {},
): ShaderExpression {
  return compareDepth(
    b.sampler(depthTexture, b.expression(bd3D), "cube").swizzle("x"),
    b.expression(dp),
    options.reversedDepth === true,
  );
}

/**
 * The r187 `VSMShadowFilter` variance filter over a two-moment shadow map.
 * The bound sampler stores the mean in red and the second moment in green;
 * the variance is that second moment squared, clamped away from zero. The
 * hard-shadow step direction follows the shadow map's depth order, and the
 * Chebyshev bound is remapped from [0.3, 1] onto [0, 1] to reduce light
 * bleeding. r187 skips the bound when the hard shadow already lit the
 * fragment; `max` with the hard shadow reproduces that result exactly.
 */
export function shaderVSMShadowFilter(
  b: ShaderGraphBuilder,
  depthTexture: string,
  shadowCoord: ShaderOperand,
  options: ShaderPlanarShadowFilterOptions = {},
): ShaderExpression {
  const coord = b.expression(shadowCoord);
  const layer = options.depthLayer;
  const moments = (
    layer === undefined
      ? b.sampler(depthTexture, coord.swizzle("xy"), "2d")
      : b.sampler(
          depthTexture,
          b.vec3(coord.swizzle("xy"), b.expression(layer)),
          "array",
        )
  ).swizzle("xy");
  const mean = moments.swizzle("x");
  const variance = b.constant(0.0000001).max(moments.swizzle("y").square());
  const z = coord.swizzle("z");
  const hardShadow =
    options.reversedDepth === true ? mean.step(z) : z.step(mean);
  const d = z.subtract(mean);
  const bound = variance
    .divide(variance.add(d.square()))
    .subtract(0.3)
    .divide(0.65)
    .clamp();
  return hardShadow.max(bound);
}
