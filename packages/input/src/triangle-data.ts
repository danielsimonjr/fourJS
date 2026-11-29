import type { Vector3 } from "@fourjs/math";

/** Local-space indexed or consecutive triangle position triples for picking. */
export interface PickableTriangles {
  /**
   * Vertex positions, 3 floats per vertex, in the node's local space —
   * `BufferGeometry.positions`' layout, and usually that very array.
   */
  positions: Float32Array;
  /**
   * Triangle indices into `positions`, 3 per triangle —
   * `BufferGeometry.indices`' layout. Absent means non-indexed: consecutive
   * position triples are the triangles.
   */
  indices?: Uint16Array | Uint32Array;
}

/** Returns the forward ray parameter for one triangle, or -1 when it misses. */
export function triangleParameter(
  triangles: PickableTriangles,
  i: number,
  origin: Vector3,
  direction: Vector3,
): number {
  const { positions, indices } = triangles;
  const ox = origin.x;
  const oy = origin.y;
  const oz = origin.z;
  const dx = direction.x;
  const dy = direction.y;
  const dz = direction.z;

  const corner = 3 * i;
  const a = 3 * (indices === undefined ? corner : indices[corner]);
  const b = 3 * (indices === undefined ? corner + 1 : indices[corner + 1]);
  const c = 3 * (indices === undefined ? corner + 2 : indices[corner + 2]);
  const ax = positions[a];
  const ay = positions[a + 1];
  const az = positions[a + 2];

  const edge1x = positions[b] - ax;
  const edge1y = positions[b + 1] - ay;
  const edge1z = positions[b + 2] - az;
  const edge2x = positions[c] - ax;
  const edge2y = positions[c + 1] - ay;
  const edge2z = positions[c + 2] - az;

  // p = direction × edge2; det = edge1 · p.
  const px = dy * edge2z - dz * edge2y;
  const py = dz * edge2x - dx * edge2z;
  const pz = dx * edge2y - dy * edge2x;
  const det = edge1x * px + edge1y * py + edge1z * pz;
  if (det === 0) {
    return -1;
  }
  const inverseDet = 1 / det;

  const sx = ox - ax;
  const sy = oy - ay;
  const sz = oz - az;
  const u = (sx * px + sy * py + sz * pz) * inverseDet;
  if (!(u >= 0 && u <= 1)) {
    return -1;
  }

  // q = s × edge1.
  const qx = sy * edge1z - sz * edge1y;
  const qy = sz * edge1x - sx * edge1z;
  const qz = sx * edge1y - sy * edge1x;
  const v = (dx * qx + dy * qy + dz * qz) * inverseDet;
  if (!(v >= 0 && u + v <= 1)) {
    return -1;
  }

  const t = (edge2x * qx + edge2y * qy + edge2z * qz) * inverseDet;
  return t >= 0 ? t : -1;
}
