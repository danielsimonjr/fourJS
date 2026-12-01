import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Rotates UV coordinates about a pivot, in radians. */
export function rotateShaderUv(
  b: ShaderGraphBuilder,
  uv: ShaderExpression,
  radians: ShaderOperand,
  center: ShaderOperand = [0.5, 0.5],
): ShaderExpression {
  const d = uv.subtract(center),
    a = b.expression(radians);
  const x = d.swizzle("x"),
    y = d.swizzle("y"),
    c = a.cos(),
    s = a.sin();
  return b
    .vec2(
      x.multiply(c).subtract(y.multiply(s)),
      x.multiply(s).add(y.multiply(c)),
    )
    .add(center);
}

/** Applies radial spherical distortion around the supplied UV center. */
export function spherizeShaderUv(
  uv: ShaderExpression,
  strength: ShaderOperand,
  center: ShaderOperand = [0.5, 0.5],
): ShaderExpression {
  const delta = uv.subtract(center),
    radius2 = delta.dot(delta);
  return uv.add(delta.multiply(radius2.multiply(radius2).multiply(strength)));
}

/** Selects a top-row-first atlas frame, wrapping fractional or signed frame indices. */
export function spriteSheetShaderUv(
  b: ShaderGraphBuilder,
  count: ShaderOperand,
  uv = b.uv(),
  frame: ShaderOperand = 0,
): ShaderExpression {
  const grid = b.expression(count),
    width = grid.swizzle("x"),
    height = grid.swizzle("y");
  const cell = b.expression(frame).mod(width.multiply(height)).floor();
  const row = height.subtract(b.unary("ceil", cell.add(1).divide(width)));
  return uv.add(b.vec2(cell.mod(width), row)).divide(grid);
}

/** Converts a world-space direction into equirectangular UVs with +X at the center. */
export function equirectShaderUv(
  b: ShaderGraphBuilder,
  direction: ShaderExpression,
): ShaderExpression {
  const longitude = direction.swizzle("z").atan2(direction.swizzle("x"));
  const latitude = b.unary("asin", direction.swizzle("y").clamp(-1, 1));
  return b.vec2(
    longitude.multiply(1 / (2 * Math.PI)).add(0.5),
    latitude.multiply(1 / Math.PI).add(0.5),
  );
}

/** Reconstructs the unit direction associated with equirectangular coordinates. */
export function equirectShaderDirection(
  b: ShaderGraphBuilder,
  uv = b.uv(),
): ShaderExpression {
  const theta = uv
    .swizzle("x")
    .subtract(0.5)
    .multiply(2 * Math.PI);
  const latitude = uv.swizzle("y").subtract(0.5).multiply(Math.PI),
    cos = latitude.cos();
  return b.vec3(
    cos.multiply(theta.cos()),
    latitude.sin(),
    cos.multiply(theta.sin()),
  );
}

/** Computes interleaved gradient noise from two-dimensional pixel coordinates. */
export function interleavedGradientNoise(
  position: ShaderExpression,
): ShaderExpression {
  return position
    .dot([0.06711056, 0.00583715])
    .fract()
    .multiply(52.9829189)
    .fract();
}

/** Returns a rotated Vogel disk offset for a zero-based sample in a positive-size sequence. */
export function vogelDiskSample(
  b: ShaderGraphBuilder,
  sampleIndex: ShaderOperand,
  sampleCount: ShaderOperand,
  rotation: ShaderOperand,
): ShaderExpression {
  const index = b.unary("trunc", b.expression(sampleIndex));
  const count = b.unary("trunc", b.expression(sampleCount));
  const radius = b.unary("sqrt", index.add(0.5).divide(count));
  const angle = index.multiply(2.399963229728653).add(rotation);
  return b.vec2(angle.cos(), angle.sin()).multiply(radius);
}
