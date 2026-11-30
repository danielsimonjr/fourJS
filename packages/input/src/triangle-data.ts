import type { Vector3 } from "@fourjs/math";

/** Triangle faces accepted by a local ray in authored winding order. */
export type TrianglePickSide = "front" | "back" | "double";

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

/** Source triangle ordinal, vertex indices and barycentric weights of a geometry hit. */
export class TrianglePickSurface {
  faceIndex = -1;
  /** Submitted material slot for this face. */
  materialIndex = 0;
  a = 0;
  b = 0;
  c = 0;
  weightA = 0;
  weightB = 0;
  weightC = 0;
  /** Records a nearer forward intersection, breaking exact ties by source face.
   * @internal
   */
  record(
    t: number,
    nearest: number,
    i: number,
    a: number,
    b: number,
    c: number,
    u: number,
    v: number,
  ): void {
    if (t > nearest || (t === nearest && i >= this.faceIndex)) return;
    this.faceIndex = i;
    this.materialIndex = 0;
    this.a = a / 3;
    this.b = b / 3;
    this.c = c / 3;
    this.weightA = 1 - u - v;
    this.weightB = u;
    this.weightC = v;
  }
}

/** Optional reusable surface records for one pick result list. Pass it as the final pick argument. */
export class TrianglePickPool {
  readonly #records: TrianglePickSurface[] = [];
  /** Reuses one record per output slot across queries.
   * @internal
   */
  at(slot: number): TrianglePickSurface {
    return (this.#records[slot] ??= new TrianglePickSurface());
  }
}

/** Interpolates a vertex stream at a picked surface, including UV, normal and color streams.
 * The caller owns the output. Normalize interpolated direction vectors when needed.
 */
export function samplePickAttribute(
  surface: TrianglePickSurface,
  values: ArrayLike<number>,
  width: number,
  out: Float32Array | Float64Array | number[],
): void {
  if (
    surface.faceIndex < 0 ||
    !Number.isSafeInteger(width) ||
    width < 1 ||
    out.length < width ||
    (Math.max(surface.a, surface.b, surface.c) + 1) * width > values.length
  )
    throw new RangeError(
      "Expected a triangle hit, a complete vertex stream and enough output components.",
    );
  for (let i = 0; i < width; i++)
    out[i] =
      values[surface.a * width + i] * surface.weightA +
      values[surface.b * width + i] * surface.weightB +
      values[surface.c * width + i] * surface.weightC;
}

/** Returns the forward ray parameter for one triangle, or -1 when it misses. */
export function triangleParameter(
  triangles: PickableTriangles,
  corner: number,
  origin: Vector3,
  direction: Vector3,
  surface?: TrianglePickSurface,
  nearest = Infinity,
  side: TrianglePickSide = "double",
): number {
  const { positions, indices } = triangles;
  const ox = origin.x;
  const oy = origin.y;
  const oz = origin.z;
  const dx = direction.x;
  const dy = direction.y;
  const dz = direction.z;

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
  if (
    det === 0 ||
    (side === "front" && det < 0) ||
    (side === "back" && det > 0)
  ) {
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
  if (t >= 0)
    surface?.record(t, nearest, Math.floor(corner / 3), a, b, c, u, v);
  return t >= 0 ? t : -1;
}
