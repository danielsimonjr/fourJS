import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Smooth range fog at a forward-positive camera-space depth. */
export function shaderRangeFogFactor(
  b: ShaderGraphBuilder,
  near: ShaderOperand,
  far: ShaderOperand,
  viewDepth: ShaderOperand,
): ShaderExpression {
  return b.expression(viewDepth).smoothstep(near, far);
}

/** Squared exponential fog at a forward-positive camera-space depth. */
export function shaderDensityFogFactor(
  b: ShaderGraphBuilder,
  density: ShaderOperand,
  viewDepth: ShaderOperand,
): ShaderExpression {
  const distance = b.expression(density).multiply(viewDepth);
  return b.unary("exp", distance.multiply(distance).negate()).oneMinus();
}

/** Scales exponential fog by the fragment's distance below a Y-up world-space height. */
export function shaderExponentialHeightFogFactor(
  b: ShaderGraphBuilder,
  density: ShaderOperand,
  height: ShaderOperand,
  worldY: ShaderOperand,
  viewDepth: ShaderOperand,
): ShaderExpression {
  const below = b.expression(height).subtract(worldY).max(0);
  return shaderDensityFogFactor(b, density, below.multiply(viewDepth));
}

/** Mixes an output's linear RGB toward fog color while preserving its original alpha. */
export function shaderFog(
  b: ShaderGraphBuilder,
  output: ShaderOperand,
  color: ShaderOperand,
  factor: ShaderOperand,
): ShaderExpression {
  const rgba = b.expression(output);
  return b.vec4(rgba.swizzle("xyz").mix(color, factor), rgba.swizzle("w"));
}
