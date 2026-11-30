import { extrudeGeometry, type Point2D } from "@fourjs/geometry";
import { CityPart } from "./city-part.js";
const defaults = {
  width: 90,
  depth: 60,
  height: 0.5,
  radius: 5,
  curbWidth: 0.13,
  curbLip: 0.01,
};
function roundedRect(width: number, depth: number, radius: number): Point2D[] {
  const x = width / 2,
    z = depth / 2,
    r = Math.min(radius, x, z);
  if (r === 0)
    return [
      { x, y: -z },
      { x, y: z },
      { x: -x, y: z },
      { x: -x, y: -z },
    ];
  const ring: Point2D[] = [];
  for (const [cx, cz, sx, sz, ex, ez] of [
    [x, -z, x - r, -z, x, -z + r],
    [x, z, x, z - r, x - r, z],
    [-x, z, -x + r, z, -x, z - r],
    [-x, -z, -x, -z + r, -x + r, -z],
  ]) {
    for (let i = 0; i <= 6; i++) {
      const t = i / 6,
        s = 1 - t;
      const point = {
        x: s * s * sx + 2 * s * t * cx + t * t * ex,
        y: s * s * sz + 2 * s * t * cz + t * t * ez,
      };
      const last = ring.at(-1);
      if (!last || point.x !== last.x || point.y !== last.y) ring.push(point);
    }
  }
  return ring;
}
function extrudeUp(outline: Point2D[], holes: Point2D[][], height: number) {
  return new CityPart(extrudeGeometry({ shape: outline, holes, depth: height }))
    .translate(0, 0, height / 2)
    .rotateX(-Math.PI / 2).geometry;
}
/** Builds the rounded walking slab and its separate, slightly raised curb ring. The caller owns both geometries. */
export function sidewalkGeometry(options: Partial<typeof defaults> = {}) {
  const { width, depth, height, radius, curbWidth, curbLip } = {
    ...defaults,
    ...options,
  };
  if (
    ![width, depth, height, radius, curbWidth, curbLip].every(
      Number.isFinite,
    ) ||
    height <= 0 ||
    curbLip < 0 ||
    radius < 0 ||
    curbWidth <= 0 ||
    Math.min(width, depth) <= 2 * curbWidth
  )
    throw RangeError("Invalid sidewalk dimensions.");
  const innerWidth = width - 2 * curbWidth,
    innerDepth = depth - 2 * curbWidth,
    innerRadius = Math.max(0.5, radius - curbWidth);
  const slab = extrudeUp(
    roundedRect(innerWidth + 0.06, innerDepth + 0.06, innerRadius),
    [],
    height,
  );
  try {
    return {
      slab,
      curb: extrudeUp(
        roundedRect(width, depth, radius),
        [roundedRect(innerWidth, innerDepth, innerRadius)],
        height + curbLip,
      ),
    };
  } catch (error) {
    slab.dispose();
    throw error;
  }
}
