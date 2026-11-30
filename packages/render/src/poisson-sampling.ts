import type { ShaderGraphBuilder, ShaderExpression } from "@fourjs/materials";
/** Builds depth sampling and view-space reconstruction for a camera color/depth capture. */
export function sampling(b: ShaderGraphBuilder) {
  const uv = b.attribute("uv"),
    inverse = b.uniform("inverse", "mat4"),
    one = b.constant(1),
    small = b.constant(1e-7),
    two = b.constant(2),
    tiny = b.constant(1e-9),
    clear = b.uniform("clear", "float");
  const depth = (p: ShaderExpression) =>
    b.sampler("sourceDepth", p).swizzle("x");
  const position = (p: ShaderExpression, d: ShaderExpression) => {
    const h = inverse.multiply(b.vec4(p.multiply(two).subtract(one), d, one));
    return h.swizzle("xyz").divide(h.swizzle("w").max(small));
  };
  const center = depth(uv),
    origin = position(uv, center);
  const occupied = (d: ShaderExpression) => tiny.step(d.subtract(clear).abs());
  return { uv, one, small, depth, position, origin, center, occupied };
}

/** The 5 × 5 r187 magic-square rotation expressed as the two base-five digits of its index. */
export function noiseAngle(pixel: ShaderExpression) {
  const x = pixel.swizzle("x"),
    y = pixel.swizzle("y");
  const modulo = (v: ShaderExpression) => v.divide(5).fract().multiply(5);
  return modulo(x.add(y).negate().add(1))
    .multiply(5)
    .add(modulo(x.add(y.multiply(2)).negate().add(3)))
    .add(1)
    .multiply((2 * Math.PI) / 25);
}
/** Builds the r187 Poisson disk spiral and its noise-dependent screen-space rotation. */
export function poissonSpiral(
  b: ShaderGraphBuilder,
  uv: ShaderExpression,
  texel: ShaderExpression,
  angle: ShaderExpression,
  radius: ShaderExpression,
  count: number,
  rings: number,
  exponent: number,
) {
  const one = b.constant(1),
    cs = angle.cos(),
    sn = angle.sin(),
    scale = radius.subtract(1),
    tx = texel.swizzle("x"),
    ty = texel.swizzle("y");
  return (i: number) => {
    const rotation = (2 * Math.PI * rings * i) / count,
      x = tx.multiply(Math.cos(rotation)),
      y = ty.multiply(Math.sin(rotation));
    return uv.add(
      b
        .vec2(sn.multiply(x.add(y)), cs.multiply(y.subtract(x)))
        .multiply(
          scale.multiply((i / Math.max(1, count - 1)) ** exponent).add(one),
        ),
    );
  };
}
