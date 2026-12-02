import type { DepthRange } from "@fourjs/math";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Matches r187 `EPSILON` when clamping the near plane for logarithmic depth. */
const SHADER_DEPTH_EPSILON = 1e-6;

/** Scope values for {@link shaderViewportDepth}, aligned with r187 `ViewportDepthNode`. */
export type ShaderViewportDepthScope = "depth" | "linearDepth";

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

/** Converts a view-space Z to normalized orthographic depth. */
export function shaderViewZToOrthographicDepth(
  b: ShaderGraphBuilder,
  viewZ: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
): ShaderExpression {
  const z = b.expression(viewZ),
    n = b.expression(near),
    f = b.expression(far);
  return z.add(n).divide(n.subtract(f));
}

/** Converts a view-space Z to reversed orthographic depth. */
export function shaderViewZToReversedOrthographicDepth(
  b: ShaderGraphBuilder,
  viewZ: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
): ShaderExpression {
  const z = b.expression(viewZ),
    n = b.expression(near),
    f = b.expression(far);
  return z.add(f).divide(f.subtract(n));
}

/** Reconstructs view Z from orthographic depth using the active clip convention. */
export function shaderOrthographicDepthToViewZ(
  b: ShaderGraphBuilder,
  depth: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
  reversedDepth: boolean,
): ShaderExpression {
  const d = b.expression(depth),
    n = b.expression(near),
    f = b.expression(far);
  return reversedDepth
    ? f.subtract(n).multiply(d).subtract(f)
    : n.subtract(f).multiply(d).subtract(n);
}

/** Converts a view-space Z to perspective depth. */
export function shaderViewZToPerspectiveDepth(
  b: ShaderGraphBuilder,
  viewZ: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
): ShaderExpression {
  const z = b.expression(viewZ),
    n = b.expression(near),
    f = b.expression(far);
  return n.add(z).multiply(f).divide(f.subtract(n).multiply(z));
}

/** Converts a view-space Z to reversed perspective depth. */
export function shaderViewZToReversedPerspectiveDepth(
  b: ShaderGraphBuilder,
  viewZ: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
): ShaderExpression {
  const z = b.expression(viewZ),
    n = b.expression(near),
    f = b.expression(far);
  return n.multiply(z.add(f)).divide(z.multiply(n.subtract(f)));
}

/** Reconstructs view Z from perspective depth using the active clip convention. */
export function shaderPerspectiveDepthToViewZ(
  b: ShaderGraphBuilder,
  depth: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
  reversedDepth: boolean,
): ShaderExpression {
  const d = b.expression(depth),
    n = b.expression(near),
    f = b.expression(far);
  return reversedDepth
    ? n.multiply(f).divide(n.subtract(f).multiply(d).subtract(n))
    : n.multiply(f).divide(f.subtract(n).multiply(d).subtract(f));
}

/** Converts view Z to logarithmic depth in the Ulrich near-plane formulation. */
export function shaderViewZToLogarithmicDepth(
  b: ShaderGraphBuilder,
  viewZ: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
): ShaderExpression {
  const z = b.expression(viewZ);
  const n = b.expression(near).max(b.constant(SHADER_DEPTH_EPSILON));
  const f = b.expression(far);
  const numerator = b.unary("log2", z.negate().divide(n));
  const denominator = b.unary("log2", f.divide(n));
  return numerator.divide(denominator);
}

/** Reconstructs view Z from a logarithmic depth value. */
export function shaderLogarithmicDepthToViewZ(
  b: ShaderGraphBuilder,
  depth: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
): ShaderExpression {
  const d = b.expression(depth),
    n = b.expression(near),
    f = b.expression(far);
  const exponent = d.multiply(b.unary("log", f.divide(n)));
  return b.constant(Math.E).pow(exponent).multiply(n).negate();
}

/** Maps stored logarithmic depth back through perspective projection when enabled. */
export function shaderProjectionDepth(
  b: ShaderGraphBuilder,
  depth: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
  logarithmicDepth: boolean,
): ShaderExpression {
  const d = b.expression(depth),
    n = b.expression(near),
    f = b.expression(far);
  if (!logarithmicDepth) return d;
  return shaderViewZToPerspectiveDepth(
    b,
    shaderLogarithmicDepthToViewZ(b, d, n, f),
    n,
    f,
  );
}

/** Options for {@link shaderViewportDepth} and {@link shaderViewportLinearDepth}. */
export interface ShaderViewportDepthOptions {
  readonly viewZ?: ShaderExpression;
  readonly near: ShaderOperand;
  readonly far: ShaderOperand;
  readonly perspective?: boolean;
  readonly inputDepth?: ShaderExpression;
  readonly reversedDepth?: boolean;
}

/**
 * Builds r187 `ViewportDepthNode` depth or linear-depth output for the active view-space Z
 * or for a sampled perspective depth value.
 */
export function shaderViewportDepth(
  b: ShaderGraphBuilder,
  scope: ShaderViewportDepthScope,
  options: ShaderViewportDepthOptions,
): ShaderExpression {
  const {
    near,
    far,
    perspective = true,
    reversedDepth = false,
    inputDepth,
    viewZ = b.uniform("viewZ", "float"),
  } = options;
  if (scope === "depth") {
    return perspective
      ? shaderViewZToPerspectiveDepth(b, viewZ, near, far)
      : shaderViewZToOrthographicDepth(b, viewZ, near, far);
  }
  if (inputDepth !== undefined) {
    if (perspective) {
      const vz = shaderPerspectiveDepthToViewZ(
        b,
        inputDepth,
        near,
        far,
        reversedDepth,
      );
      return shaderViewZToOrthographicDepth(b, vz, near, far);
    }
    return inputDepth;
  }
  return shaderViewZToOrthographicDepth(b, viewZ, near, far);
}

/** Converts a sampled viewport perspective depth to linear orthographic depth. */
export function shaderViewportLinearDepth(
  b: ShaderGraphBuilder,
  sampledDepth: ShaderExpression,
  near: ShaderOperand,
  far: ShaderOperand,
  options?: Omit<ShaderViewportDepthOptions, "near" | "far" | "inputDepth">,
): ShaderExpression {
  return shaderViewportDepth(b, "linearDepth", {
    near,
    far,
    inputDepth: sampledDepth,
    perspective: options?.perspective ?? true,
    reversedDepth: options?.reversedDepth ?? false,
  });
}
