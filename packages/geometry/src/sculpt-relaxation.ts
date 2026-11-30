import { Vector3 } from "@fourjs/math";

/** Indexed triangle and original face identity retained during local topology edits. */
export interface SculptFace {
  vertices: number[];
  source: number;
}

/** Initial sculpt normals are face cross products averaged over the incident faces. */
export function sculptNeighborhood(
  points: Vector3[],
  faces: readonly SculptFace[],
) {
  const normals = points.map(() => new Vector3()),
    counts = new Uint32Array(points.length);
  const rings = points.map(() => new Set<number>());
  const normal = new Vector3(),
    edge = new Vector3();
  for (const {
    vertices: [a, b, c],
  } of faces) {
    normal
      .subVectors(points[b], points[a])
      .cross(edge.subVectors(points[c], points[a]));
    for (const i of [a, b, c]) {
      normals[i].add(normal);
      counts[i]++;
    }
    rings[a].add(b).add(c);
    rings[b].add(a).add(c);
    rings[c].add(a).add(b);
  }
  for (let i = 0; i < normals.length; i++)
    if (counts[i]) normals[i].multiplyScalar(1 / counts[i]);
  return { normals, boundary: rings.map((r, i) => r.size !== counts[i]) };
}

function direction(n: Vector3) {
  return n.lengthSq() ? n.clone().normalize() : new Vector3(1, 0, 0);
}

/** Offsets an edge midpoint using endpoint normal angle and signed curvature. */
export function curvedMidpoint(
  a: Vector3,
  b: Vector3,
  na: Vector3,
  nb: Vector3,
) {
  const n1 = direction(na),
    n2 = direction(nb);
  const angle = Math.acos(Math.max(-1, Math.min(1, n1.dot(n2))));
  const edge = new Vector3().subVectors(a, b);
  const offset =
    angle * 0.12 * edge.length() * (edge.dot(n1.sub(n2)) < 0 ? -1 : 1);
  return a
    .clone()
    .lerp(b, 0.5)
    .addScaledVector(na.clone().add(nb).normalize(), offset);
}

/** Moves original neighbors of the new midpoints on their tangent planes from one position snapshot. */
export function relaxSubdivision(
  points: Vector3[],
  normals: Vector3[],
  boundary: boolean[],
  faces: SculptFace[],
  firstNew: number,
) {
  const rings = points.map(() => new Set<number>()),
    affected = new Set<number>();
  for (const {
    vertices: [a, b, c],
  } of faces) {
    rings[a].add(b).add(c);
    rings[b].add(c).add(a);
    rings[c].add(a).add(b);
    if (a >= firstNew || b >= firstNew || c >= firstNew)
      for (const v of [a, b, c]) if (v < firstNew) affected.add(v);
  }
  const updates = new Map<number, Vector3>();
  for (const v of affected) {
    const ring = rings[v];
    if (ring.size <= 2 || normals[v].lengthSq() === 0) continue;
    const rim = boundary[v] ? [...ring].filter((i) => boundary[i]) : [];
    const neighbors = rim.length >= 2 ? rim : [...ring];
    updates.set(v, projectAverage(points, neighbors, points[v], normals[v]));
  }
  for (const [v, p] of updates) points[v] = p;
}

/** Projects a neighboring position mean onto the tangent plane through the original vertex. */
export function projectAverage(
  points: Vector3[],
  ring: Iterable<number>,
  origin: Vector3,
  normal: Vector3,
) {
  const average = new Vector3();
  let count = 0;
  for (const i of ring) {
    average.add(points[i]);
    count++;
  }
  average.multiplyScalar(1 / count).sub(origin);
  const axis = direction(normal);
  return average.addScaledVector(axis, -average.dot(axis)).add(origin);
}
