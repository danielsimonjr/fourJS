import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

function triangle(x: ShaderExpression): ShaderExpression {
  return x.fract().subtract(0.5).abs();
}

/** Four octaves of animated three-dimensional triangle noise. */
export function shaderTriangleNoise3d(
  b: ShaderGraphBuilder,
  position: ShaderExpression,
  speed: ShaderOperand,
  time: ShaderOperand,
): ShaderExpression {
  const rate = b.expression(speed),
    elapsed = b.expression(time);
  if (
    b.typeOf(position) !== "vec3" ||
    b.typeOf(rate) !== "float" ||
    b.typeOf(elapsed) !== "float"
  )
    throw new RangeError(
      "Triangle noise requires a vec3 position and scalar speed and time.",
    );
  const velocity = elapsed.multiply(rate.multiply(0.1));
  let point = position,
    base = position,
    amplitudeDivisor = Math.fround(1.4),
    sum = b.constant(0);
  for (let octave = 0; octave < 4; octave++) {
    const doubled = base.multiply(2);
    const x = triangle(doubled.swizzle("x")),
      y = doubled.swizzle("y"),
      z = doubled.swizzle("z");
    const gradient = b.vec3(
      triangle(z.add(triangle(y))),
      triangle(z.add(x)),
      triangle(y.add(x)),
    );
    point = point.add(gradient.add(velocity)).multiply(1.2);
    amplitudeDivisor = Math.fround(amplitudeDivisor * 1.5);
    const sample = triangle(
      point
        .swizzle("z")
        .add(triangle(point.swizzle("x").add(triangle(point.swizzle("y"))))),
    );
    sum = sum.add(sample.divide(amplitudeDivisor));
    base = base.multiply(1.8).add(0.14);
  }
  return sum;
}
