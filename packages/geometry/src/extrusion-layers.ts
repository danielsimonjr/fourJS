import {
  requireNonNegative,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";
import {
  openPolygonRing,
  triangulatePolygon,
  type Point2D,
} from "./tessellation.js";

type Rings = readonly (readonly Point2D[])[];
interface Layer {
  rings: Rings;
  z: number;
  bevelToNext: boolean;
}

/** Options for axial subdivisions and the rounded extrusion profile. */
export interface ExtrusionProfileOptions {
  /** Flat wall subdivisions along the body. Defaults to 1. */
  steps?: number;
  /** Adds bevel bands to both ends. Defaults to false. */
  bevelEnabled?: boolean;
  /** Axial distance of each cap beyond the body. Defaults to 0.2. */
  bevelThickness?: number;
  /** Change in lateral offset from cap to body. Defaults to thickness minus 0.1. */
  bevelSize?: number;
  /** Signed lateral offset at the caps. Defaults to zero. */
  bevelOffset?: number;
  /** Quarter-ellipse subdivisions per end. Defaults to 3. */
  bevelSegments?: number;
}

/** Removes adjacent coincident samples before an extrusion constructs its walls and caps. */
export function extrusionRing(
  source: readonly Point2D[],
  capped: boolean,
): readonly Point2D[] {
  const ring: Point2D[] = [];
  function overlaps(a: Point2D, b: Point2D): boolean {
    const magnitude = Math.max(
      Math.abs(a.x),
      Math.abs(a.y),
      Math.abs(b.x),
      Math.abs(b.y),
    );
    return Math.hypot(a.x - b.x, a.y - b.y) <= magnitude * 1e-10;
  }
  for (const p of source) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y))
      throw new RangeError("Extrusion outline point is not finite.");
    if (!ring.length || !overlaps(ring[ring.length - 1], p)) ring.push(p);
  }
  while (ring.length > 1 && overlaps(ring[ring.length - 1], ring[0]))
    ring.pop();
  const result = !capped && ring.length < 3 ? openPolygonRing(source) : ring;
  if (result.length < 3)
    throw new RangeError(
      "An extruded outline needs at least 3 points after merging coincident endpoints.",
    );
  return result;
}

/** Builds the ring-offset direction from the right normals of adjacent edges. */
function cornerMoves(ring: readonly Point2D[]): Point2D[] {
  const normals = ring.map((p, i) => {
    const next = ring[(i + 1) % ring.length],
      x = next.x - p.x,
      y = next.y - p.y,
      length = Math.hypot(x, y);
    if (length === 0)
      throw new RangeError("Bevel contours require nonzero edge lengths.");
    return { x: y / length, y: -x / length };
  });
  return normals.map((n, i) => {
    const prev = normals[(i + ring.length - 1) % ring.length],
      x = prev.x + n.x,
      y = prev.y + n.y;
    const length = Math.hypot(x, y);
    if (length === 0)
      throw new RangeError(
        "Bevel contours cannot reverse along the same edge.",
      );
    // Intersection of the two offset lines, limited to sqrt(2) at sharp joins.
    const scale = Math.min(2 / (x * x + y * y), Math.SQRT2 / length);
    return { x: x * scale, y: y * scale };
  });
}

/** Computes the contour at each distinct depth, sharing the axial body's rings. */
export function extrusionLayers(
  rings: Rings,
  depth: number,
  options: ExtrusionProfileOptions,
): Layer[] {
  const steps = requireSegments("steps", options.steps ?? 1, 1),
    half = depth / 2;
  const segments = options.bevelEnabled
    ? requireSegments("bevelSegments", options.bevelSegments ?? 3, 0)
    : 0;
  const ringPoints = rings.reduce((sum, ring) => sum + ring.length, 0);
  // Each wall between two layers has at least four vertices a ring point.
  requireVertexCount(4 * ringPoints * (steps + 2 * segments));
  const layers: Layer[] = [];
  let body = rings;
  if (options.bevelEnabled) {
    const thickness = requireNonNegative(
        "bevelThickness",
        options.bevelThickness ?? 0.2,
      ),
      size = options.bevelSize ?? thickness - 0.1,
      offset = options.bevelOffset ?? 0;
    if (!Number.isFinite(size) || !Number.isFinite(offset))
      throw new RangeError("Bevel size and offset must be finite.");
    const moves = rings.map(cornerMoves);
    const shifted = (amount: number): Rings => {
      if (amount === 0) return rings;
      const result = rings.map((ring, k) => {
        const shifted = ring.map((p, i) => ({
          x: p.x + amount * moves[k][i].x,
          y: p.y + amount * moves[k][i].y,
        }));
        for (let i = 0; i < ring.length; i++) {
          const j = (i + 1) % ring.length;
          if (
            (ring[j].x - ring[i].x) * (shifted[j].x - shifted[i].x) +
              (ring[j].y - ring[i].y) * (shifted[j].y - shifted[i].y) <=
            0
          )
            throw new RangeError(
              "Bevel offset collapses or reverses a contour edge.",
            );
        }
        return shifted;
      });
      // Refuse overlaps and lost holes before generating crossing side walls.
      triangulatePolygon(result[0], result.slice(1));
      return result;
    };
    for (let i = 0; i < segments; i++) {
      const angle = ((i / segments) * Math.PI) / 2;
      layers.push({
        rings: shifted(offset + size * Math.sin(angle)),
        z: -half - thickness * Math.cos(angle),
        bevelToNext: true,
      });
    }
    body = shifted(size + offset);
  }
  for (let i = 0; i <= steps; i++)
    layers.push({
      rings: body,
      z: (i / steps - 0.5) * depth,
      bevelToNext: i === steps && segments > 0,
    });
  for (let i = segments - 1; i >= 0; i--)
    layers.push({
      rings: layers[i].rings,
      z: -layers[i].z,
      bevelToNext: i > 0,
    });
  return layers;
}
