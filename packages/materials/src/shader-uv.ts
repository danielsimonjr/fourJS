import type { EulerOrder } from "@fourjs/math";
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
  return rotatePlane(b, uv.subtract(center), b.expression(radians)).add(center);
}

function rotatePlane(
  b: ShaderGraphBuilder,
  point: ShaderExpression,
  angle: ShaderExpression,
): ShaderExpression {
  const x = point.swizzle("x"),
    y = point.swizzle("y");
  const c = angle.cos(),
    s = angle.sin();
  return b.vec2(
    x.multiply(c).subtract(y.multiply(s)),
    x.multiply(s).add(y.multiply(c)),
  );
}

/** Rotates a 2D position by a scalar angle or a 3D position by Euler angles in radians. */
export function rotateShaderPosition(
  b: ShaderGraphBuilder,
  position: ShaderExpression,
  rotation: ShaderOperand,
  order: EulerOrder = "XYZ",
): ShaderExpression {
  const angles = b.expression(rotation);
  const dimension = b.typeOf(position);
  if (dimension === "vec2" && b.typeOf(angles) === "float")
    return rotatePlane(b, position, angles);
  if (dimension !== "vec3" || b.typeOf(angles) !== "vec3")
    throw new RangeError(
      "Rotation requires a vec2 and scalar angle or a vec3 and Euler angles.",
    );
  if (!["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"].includes(order))
    throw new RangeError("Unknown Euler rotation order.");
  let point = position;
  // The rightmost rotation in the Euler matrix product acts on the point first.
  for (let index = order.length - 1; index >= 0; index--) {
    const axis = order[index];
    if (axis === "X") {
      const yz = rotatePlane(b, point.swizzle("yz"), angles.swizzle("x"));
      point = b.vec3(point.swizzle("x"), yz);
    } else if (axis === "Y") {
      const zx = rotatePlane(b, point.swizzle("zx"), angles.swizzle("y"));
      point = b.vec3(zx.swizzle("y"), point.swizzle("y"), zx.swizzle("x"));
    } else {
      const xy = rotatePlane(b, point.swizzle("xy"), angles.swizzle("z"));
      point = b.vec3(xy, point.swizzle("z"));
    }
  }
  return point;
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

/** Inputs for rejecting refraction samples that would pull foreground geometry over a surface. */
export interface DepthSafeShaderUvOptions {
  /** Undistorted and proposed sampling locations, in the sampled image's coordinate convention. */
  readonly screenUv: ShaderExpression;
  readonly refractedUv: ShaderExpression;
  /** Read scalar scene depth at the proposed location, from a completed depth capture. */
  readonly sampleDepth: (uv: ShaderExpression) => ShaderExpression;
  /** Depth of the refracting surface in the same projection. Defaults to raster depth for surface graphs. */
  readonly surfaceDepth?: ShaderOperand;
  /** Set when larger stored depth values are nearer the camera. */
  readonly reversedDepth?: boolean;
}

/** Keep the original UV when the displaced sample lies in front of the refracting fragment. */
export function depthSafeShaderUv(
  b: ShaderGraphBuilder,
  options: DepthSafeShaderUvOptions,
): ShaderExpression {
  const { screenUv, refractedUv } = options;
  if (b.typeOf(screenUv) !== "vec2" || b.typeOf(refractedUv) !== "vec2")
    throw new RangeError(
      "Depth-safe refraction requires two vec2 coordinates.",
    );
  const sampled = options.sampleDepth(refractedUv);
  const surface =
    options.surfaceDepth === undefined
      ? b.fragmentDepth()
      : b.expression(options.surfaceDepth);
  if (b.typeOf(sampled) !== "float" || b.typeOf(surface) !== "float")
    throw new RangeError("Depth-safe refraction requires scalar depths.");
  return sampled
    .compare(options.reversedDepth ? ">" : "<", surface)
    .choose(screenUv, refractedUv);
}

/** The sine-argument fold of the shared coordinate hash. `"modPi"` folds the
 * dot product with `mod(·, π)` before `sin` (r187 `common.glsl.js` `rand()`,
 * triangle-blur style); `"plain"` hashes the raw dot product (r187
 * `HalftoneShader`/`DigitalGlitchShader` style). The two variants disagree
 * wherever the folded argument crosses an odd multiple of π, so call sites
 * must name the one their reference pass uses. */
export type ShaderRandomVariant = "modPi" | "plain";

/** Deterministic scalar noise from 2D shader coordinates, in the named variant. */
export function shaderCoordinateRandom(
  uv: ShaderExpression,
  variant: ShaderRandomVariant = "modPi",
): ShaderExpression {
  if (variant !== "modPi" && variant !== "plain")
    throw new RangeError("Unknown coordinate-random variant.");
  const dotted = uv.dot([12.9898, 78.233]);
  return (variant === "plain" ? dotted : dotted.mod(Math.PI))
    .sin()
    .multiply(43758.5453)
    .fract();
}

/** Alternates zero and one across half-unit UV cells, repeating in both directions. */
export function shaderChecker(
  b: ShaderGraphBuilder,
  uv = b.uv(),
): ShaderExpression {
  const cell = uv.multiply(2).floor();
  return b.unary("sign", cell.swizzle("x").add(cell.swizzle("y")).mod(2));
}

/** Circle mask in UV space. A multisampled alpha-to-coverage draw uses a one-derivative-wide transition at its edge. */
export function shaderShapeCircle(
  b: ShaderGraphBuilder,
  uv = b.uv(),
  options: {
    readonly alphaToCoverage?: boolean;
    readonly samples?: number;
  } = {},
): ShaderExpression {
  if (b.typeOf(uv) !== "vec2")
    throw new RangeError("A circle mask needs vec2 coordinates.");
  const centered = uv.multiply(2).subtract(1);
  const radiusSquared = centered.dot(centered);
  if (!options.alphaToCoverage || (options.samples ?? 1) <= 1)
    return radiusSquared.compare("<=", 1);
  const width = radiusSquared.fwidth(),
    one = b.constant(1);
  return one.subtract(
    radiusSquared.smoothstep(one.subtract(width), one.add(width)),
  );
}

/** Rotates a vector using MaterialX clockwise angles in degrees. For 3D the default axis is +Y. */
export function rotateMaterialXVector(
  b: ShaderGraphBuilder,
  vector: ShaderExpression,
  degrees: ShaderOperand = 0,
  axis?: ShaderOperand,
): ShaderExpression {
  const angle = b.expression(degrees);
  if (b.typeOf(angle) !== "float")
    throw new RangeError("MaterialX rotation requires a scalar angle.");
  const radians = angle.multiply(-Math.PI / 180);
  if (b.typeOf(vector) === "vec2" && axis === undefined)
    return rotatePlane(b, vector, radians);
  const direction = b.expression(axis ?? [0, 1, 0]);
  if (b.typeOf(vector) !== "vec3" || b.typeOf(direction) !== "vec3")
    throw new RangeError("Expected a vec2 or a vec3 with a vec3 axis.");
  const n = direction.normalize(),
    c = radians.cos();
  return vector
    .multiply(c)
    .add(n.cross(vector).multiply(radians.sin()))
    .add(n.multiply(n.dot(vector)).multiply(b.constant(1).subtract(c)));
}
