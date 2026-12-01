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
