import type { DepthRange } from "@fourjs/math";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Converts homogeneous clip coordinates to screen UVs measured from the top left. */
export function shaderScreenPositionFromClip(
  b: ShaderGraphBuilder,
  clip: ShaderExpression,
): ShaderExpression {
  const ndc = clip.swizzle("xy").divide(clip.swizzle("w"));
  return ndc.multiply([0.5, -0.5]).add([0.5, 0.5]);
}

/** Projects a view-space point to top-left screen UVs. */
export function shaderScreenPosition(
  b: ShaderGraphBuilder,
  viewPosition: ShaderExpression,
  projection: ShaderOperand,
): ShaderExpression {
  return shaderScreenPositionFromClip(
    b,
    b.expression(projection).multiply(b.vec4(viewPosition, 1)),
  );
}

/** Reconstructs view space from screen UVs and a sampled depth using the camera's clip depth range. */
export function shaderViewPosition(
  b: ShaderGraphBuilder,
  uv: ShaderExpression,
  depth: ShaderOperand,
  inverseProjection: ShaderOperand,
  range: DepthRange,
): ShaderExpression {
  const z = b.expression(depth);
  const clip = b.vec4(
    uv.multiply([2, -2]).add([-1, 1]),
    range === "negative-one-to-one" ? z.multiply(2).subtract(1) : z,
    1,
  );
  const view = b.expression(inverseProjection).multiply(clip);
  return view.swizzle("xyz").divide(view.swizzle("w"));
}

/** Returns a numeric predicate for the far clear value of the supplied depth convention. */
export function shaderIsBackgroundDepth(
  b: ShaderGraphBuilder,
  depth: ShaderOperand,
  range: DepthRange,
): ShaderExpression {
  const d = b.expression(depth);
  return range === "reversed-zero-to-one"
    ? d.compare("<=", 0)
    : d.compare(">=", 1);
}

/** Reconstructs a signed view-space normal from a depth binding and top-left screen UVs.
 * On each axis choose the side whose two neighboring depth samples extrapolate closest to the center.
 */
export function shaderNormalFromDepth(
  b: ShaderGraphBuilder,
  uv: ShaderExpression,
  depthSampler: string,
  inverseProjection: ShaderOperand,
  range: DepthRange,
): ShaderExpression {
  const size = b.textureSize(depthSampler);
  const step = b.constant([1, 1]).divide(size);
  const pixel = uv.multiply(size).floor();
  // Sample texel centers and explicitly zero off-image neighbors to match textureLoad.
  // Native samplers take bottom-left UVs; the projection helpers take top-left UVs.
  function depth(offset: readonly [number, number]) {
    const neighbor = pixel.add(offset);
    const center = neighbor.add([0.5, 0.5]).divide(size);
    const nativeUv = b.vec2(
      center.swizzle("x"),
      b.constant(1).subtract(center.swizzle("y")),
    );
    const value = b.sampler(depthSampler, nativeUv).swizzle("x");
    const amount = offset[0] || offset[1];
    if (amount === 0) return value;
    const axis = offset[0] ? "x" : "y";
    const index = neighbor.swizzle(axis);
    return (
      amount < 0
        ? index.compare(">=", 0)
        : index.compare("<", size.swizzle(axis))
    ).choose(value, 0);
  }
  const z = depth([0, 0]);
  const center = shaderViewPosition(b, uv, z, inverseProjection, range);
  function derivative(delta: readonly [number, number]) {
    const [x, y] = delta;
    const forward = depth(delta),
      back = depth([-x, -y]);
    const errForward = forward
      .multiply(2)
      .subtract(depth([2 * x, 2 * y]))
      .subtract(z)
      .abs();
    const errBack = back
      .multiply(2)
      .subtract(depth([-2 * x, -2 * y]))
      .subtract(z)
      .abs();
    const d = step.multiply(delta);
    const left = center.subtract(
      shaderViewPosition(b, uv.subtract(d), back, inverseProjection, range),
    );
    const right = shaderViewPosition(
      b,
      uv.add(d),
      forward,
      inverseProjection,
      range,
    ).subtract(center);
    return errBack.compare("<", errForward).choose(left, right);
  }
  return derivative([1, 0])
    .cross(derivative([0, -1]))
    .normalize();
}
