import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Samples a linearly filtered 2D texture with a cubic B-spline at an explicit, possibly fractional mip level. */
export function shaderTextureBicubicLevel(
  b: ShaderGraphBuilder,
  name: string,
  level: ShaderOperand,
  uv: ShaderOperand = b.uv(),
): ShaderExpression {
  return sampleBicubic(b, name, uv, b.expression(level), b.maxMipLevel(name));
}

/** Maps a normalized strength to the mip range of a 2D texture before bicubic filtering. */
export function shaderTextureBicubic(
  b: ShaderGraphBuilder,
  name: string,
  strength: ShaderOperand = 0,
  uv: ShaderOperand = b.uv(),
): ShaderExpression {
  const maximum = b.maxMipLevel(name);
  return sampleBicubic(
    b,
    name,
    uv,
    b.expression(strength).multiply(maximum),
    maximum,
  );
}

function sampleBicubic(
  b: ShaderGraphBuilder,
  name: string,
  uv: ShaderOperand,
  requested: ShaderExpression,
  maximum: ShaderExpression,
): ShaderExpression {
  const coordinate = b.expression(uv);
  if (b.typeOf(coordinate) !== "vec2" || b.typeOf(requested) !== "float")
    throw new RangeError(
      "Bicubic sampling requires vec2 UVs and a scalar mip level.",
    );
  const lod = requested.clamp(0, maximum.floor());
  const fine = lod.floor();
  const coarse = b.unary("ceil", lod);
  const size = b.vec4(b.textureSize(name, fine), b.textureSize(name, coarse));
  const grid = coordinate.swizzle("xyxy").multiply(size).add(0.5);
  const texel = grid.floor().subtract(0.5);
  const t = grid.fract();

  // Combine adjacent spline weights so four hardware bilinear taps cover a 4×4 kernel.
  const w0 = t.oneMinus().cube().divide(6);
  const w1 = t.multiply(3).subtract(6).multiply(t.square()).add(4).divide(6);
  const w2 = t
    .multiply(-3)
    .add(3)
    .multiply(t)
    .add(3)
    .multiply(t)
    .add(1)
    .divide(6);
  const w3 = t.cube().divide(6);
  const left = w0.add(w1);
  const right = w2.add(w3);
  const p0 = texel.subtract(1).add(w1.divide(left)).divide(size);
  const p3 = texel.add(1).add(w3.divide(right)).divide(size);

  function sampleMip(
    axes: "xy" | "zw",
    mip: ShaderExpression,
  ): ShaderExpression {
    const lo = p0.swizzle(axes),
      hi = p3.swizzle(axes);
    const l = left.swizzle(axes),
      r = right.swizzle(axes);
    const row = (y: ShaderExpression) =>
      b
        .sampler(name, b.vec2(lo.swizzle("x"), y))
        .level(mip)
        .multiply(l.swizzle("x"))
        .add(
          b
            .sampler(name, b.vec2(hi.swizzle("x"), y))
            .level(mip)
            .multiply(r.swizzle("x")),
        );
    return row(lo.swizzle("y"))
      .multiply(l.swizzle("y"))
      .add(row(hi.swizzle("y")).multiply(r.swizzle("y")));
  }

  return sampleMip("xy", fine).mix(sampleMip("zw", coarse), lod.fract());
}
