import type { MaterialTexture } from "./texture.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Estimates the inward-facing normal of a scalar volume from its red channel.
 * Coordinates span the unit cube. At its faces the normal points into the volume.
 */
export function shaderVolumeNormal(
  b: ShaderGraphBuilder,
  sampler: string,
  coordinate: ShaderOperand,
): ShaderExpression {
  const uv = b.expression(coordinate);
  if (b.typeOf(uv) !== "vec3")
    throw new RangeError("Volume normals require a vec3 coordinate.");

  function difference(offset: readonly number[]) {
    const lo = b.sampler(sampler, uv.subtract(offset), "3d");
    const hi = b.sampler(sampler, uv.add(offset), "3d");
    return lo.swizzle("x").subtract(hi.swizzle("x"));
  }
  const gradient = b.vec3(
    difference([0.01, 0, 0]),
    difference([0, 0.01, 0]),
    difference([0, 0, 0.01]),
  );
  const x = uv.swizzle("x"),
    y = uv.swizzle("y"),
    z = uv.swizzle("z");
  // Match face precedence at edges and corners: low X, Y, Z, then high X, Y, Z.
  let normal = z.compare(">", 0.9999).choose([0, 0, -1], gradient);
  normal = y.compare(">", 0.9999).choose([0, -1, 0], normal);
  normal = x.compare(">", 0.9999).choose([-1, 0, 0], normal);
  normal = z.compare("<", 0.0001).choose([0, 0, 1], normal);
  normal = y.compare("<", 0.0001).choose([0, 1, 0], normal);
  return x.compare("<", 0.0001).choose([1, 0, 0], normal).normalize();
}

/** Samples a blurred color texture by scaling its mip bias to the largest image dimension.
 * Zero uses the derivative-selected mip level; one adds the full base-image mip span.
 */
export function shaderBlurredTexture(
  b: ShaderGraphBuilder,
  name: string,
  uv: ShaderOperand,
  amount: ShaderOperand,
  dimension: MaterialTexture["dimension"] = "2d",
): ShaderExpression {
  return b
    .sampler(name, uv, dimension)
    .bias(b.expression(amount).multiply(b.maxMipLevel(name, dimension)));
}

/** Projects a world-space reflection ray onto an axis-aligned environment box.
 * The returned vector points from the capture center to the exit point and can
 * feed a cube sampler directly. Size is the full box extent in world units.
 */
export function shaderParallaxCorrectNormal(
  b: ShaderGraphBuilder,
  direction: ShaderOperand,
  cubeSize: ShaderOperand,
  cubeCenter: ShaderOperand,
  worldPosition: ShaderOperand,
): ShaderExpression {
  const dir = b.expression(direction).normalize();
  const center = b.expression(cubeCenter);
  const position = b.expression(worldPosition);
  const extent = b.expression(cubeSize).multiply(0.5);
  const side = b.vec3(0, 0, 0).step(dir).multiply(2).subtract(1);
  // An exactly parallel axis uses the positive slab, as in r187.
  const safeDirection = dir.abs().max(1e-6).multiply(side);
  const distances = extent
    .multiply(side)
    .add(center)
    .subtract(position)
    .divide(safeDirection);
  const exit = distances
    .swizzle("x")
    .min(distances.swizzle("y"))
    .min(distances.swizzle("z"));
  return position.add(dir.multiply(exit)).subtract(center);
}
