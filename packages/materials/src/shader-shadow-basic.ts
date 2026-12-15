import type { DepthFunc } from "./material.js";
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
  b: ShaderGraphBuilder,
  texel: ShaderExpression,
  reference: ShaderExpression,
  options: { compare?: DepthFunc; reversedDepth?: boolean },
): ShaderExpression {
  switch (
    options.compare ??
    (options.reversedDepth === true ? "gequal" : "lequal")
  ) {
    case "never":
      return b.constant(0);
    case "always":
      return b.constant(1);
    case "less":
      return reference.compare("<", texel);
    case "lequal":
      return texel.compare(">=", reference);
    case "equal":
      return reference.compare("==", texel);
    case "notequal":
      return reference.compare("!=", texel);
    case "greater":
      return reference.compare(">", texel);
    case "gequal":
      return reference.compare(">=", texel);
    default:
      throw new RangeError("Invalid shadow depth comparison.");
  }
}

/**
 * The r187 `BasicShadowFilter` planar filter: an unfiltered shadow map whose
 * result is the binary depth comparison of the texel at `shadowCoord.xy`
 * against `shadowCoord.z`. Bind a nearest-filtered depth data texture.
 * Set `compare` to test reference depth against stored depth explicitly.
 * It overrides the default `"lequal"` or `"gequal"` for reversed depth.
 * This comparison runs in the graph after sampling. It does not implement
 * hardware interpolation of comparison results.
 */
export function shaderBasicShadowFilter(
  b: ShaderGraphBuilder,
  depthTexture: string,
  shadowCoord: ShaderOperand,
  options: ShaderPlanarShadowFilterOptions & { compare?: DepthFunc } = {},
): ShaderExpression {
  const coord = b.expression(shadowCoord);
  return compareDepth(
    b,
    shadowTexel(b, depthTexture, coord, options.depthLayer),
    coord.swizzle("z"),
    options,
  );
}

/**
 * The r187 `BasicPointShadowFilter` point filter: the binary depth comparison
 * of the shadow cube map texel along `bd3D` against `dp`. `bd3D` is the
 * direction from the light to the fragment and `dp` the precomputed reference
 * depth. Use nearest filtering and set `compare` to override the default
 * depth predicate as in {@link shaderBasicShadowFilter}.
 */
export function shaderBasicPointShadowFilter(
  b: ShaderGraphBuilder,
  depthTexture: string,
  bd3D: ShaderOperand,
  dp: ShaderOperand,
  options: ShaderPointShadowFilterOptions & { compare?: DepthFunc } = {},
): ShaderExpression {
  return compareDepth(
    b,
    b.sampler(depthTexture, b.expression(bd3D), "cube").swizzle("x"),
    b.expression(dp),
    options,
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
