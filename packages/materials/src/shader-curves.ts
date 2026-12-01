import type {
  ShaderExpression,
  ShaderOperand,
} from "./node-material-builder.js";

/** Symmetric unit-interval parabola raised to a shaping power. */
export function shaderParabola(
  x: ShaderExpression,
  power: ShaderOperand,
): ShaderExpression {
  return x.multiply(x.negate().add(1)).multiply(4).pow(power);
}

/** Piecewise gain curve with a fixed midpoint at one half. */
export function shaderGain(
  x: ShaderExpression,
  power: ShaderOperand,
): ShaderExpression {
  const low = x.multiply(2).pow(power).multiply(0.5);
  const high = x.negate().add(1).multiply(2).pow(power).multiply(-0.5).add(1);
  return x.compare("<", 0.5).choose(low, high);
}

/** Asymmetric power curve on the unit interval using positive shape parameters. */
export function shaderPowerCurve(
  x: ShaderExpression,
  a: ShaderExpression | number,
  b: ShaderOperand,
): ShaderExpression {
  const numerator = x.pow(a);
  return numerator
    .divide(numerator.add(x.negate().add(1).pow(b)))
    .pow(typeof a === "number" ? 1 / a : a.pow(-1));
}

/** Phase-shifted sinc with its removable singularity guarded at the curve peak. */
export function shaderSinc(
  x: ShaderExpression,
  frequency: ShaderOperand,
): ShaderExpression {
  const arg = x
    .multiply(frequency)
    .subtract(1)
    .multiply(Math.PI)
    .abs()
    .max(1e-6);
  return arg.sin().divide(arg);
}
