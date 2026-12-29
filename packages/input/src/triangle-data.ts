import { rayTriangleParameter, Vector3 } from "@fourjs/math";

/** Triangle faces accepted by a local ray in authored winding order. */
export type TrianglePickSide = "front" | "back" | "double";

/** Local-space indexed or consecutive triangle position triples for picking. */
export interface PickableTriangles {
  /** Visible interval in index entries or sequential vertices. Changes apply to subsequent picks. */
  readonly drawRange?: Readonly<{ start: number; count: number }>;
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

/** Rejects fractional offsets before an element-based triangle traversal. */
export function validateTriangleDrawRange(
  range: NonNullable<PickableTriangles["drawRange"]>,
): void {
  if (
    !Number.isSafeInteger(range.start) ||
    !(Number.isSafeInteger(range.count) || range.count === Infinity)
  )
    throw new RangeError(
      "Triangle draw ranges require integral offsets and counts.",
    );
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

const vertexA = new Vector3(),
  vertexB = new Vector3(),
  vertexC = new Vector3(),
  weights = new Vector3();

/** Precomputed watertight ray parameters (Woop, Benthin & Wald, 2013) shared across a mesh. */
export interface PreparedRay {
  valid: boolean;
  kx: number;
  ky: number;
  kz: number;
  ox: number;
  oy: number;
  oz: number;
  sx: number;
  sy: number;
  along: number;
}

/** Allocates a reusable {@link PreparedRay} record. */
export function createPreparedRay(): PreparedRay {
  return {
    valid: false,
    kx: 0,
    ky: 1,
    kz: 2,
    ox: 0,
    oy: 0,
    oz: 0,
    sx: 0,
    sy: 0,
    along: 0,
  };
}

/** Precomputes dominant-axis shear parameters once per ray for exact triangle tests. */
export function prepareRay(
  origin: Vector3,
  direction: Vector3,
  out: PreparedRay,
): boolean {
  const dx = Math.abs(direction.x);
  const dy = Math.abs(direction.y);
  const dz = Math.abs(direction.z);
  const kz = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
  const along = kz === 0 ? direction.x : kz === 1 ? direction.y : direction.z;
  if (along === 0 || !Number.isFinite(along)) {
    out.valid = false;
    return false;
  }
  const next = kz === 0 ? 1 : kz === 1 ? 2 : 0;
  const last = kz === 0 ? 2 : kz === 1 ? 0 : 1;
  const kx = along > 0 ? next : last;
  const ky = along > 0 ? last : next;
  out.kx = kx;
  out.ky = ky;
  out.kz = kz;
  out.ox = kx === 0 ? origin.x : kx === 1 ? origin.y : origin.z;
  out.oy = ky === 0 ? origin.x : ky === 1 ? origin.y : origin.z;
  out.oz = kz === 0 ? origin.x : kz === 1 ? origin.y : origin.z;
  const dkx = kx === 0 ? direction.x : kx === 1 ? direction.y : direction.z;
  const dky = ky === 0 ? direction.x : ky === 1 ? direction.y : direction.z;
  out.sx = dkx / along;
  out.sy = dky / along;
  out.along = along;
  out.valid = true;
  return true;
}

/** Encodes {@link TrianglePickSide} as a small integer for tight inner loops. */
export function encodeTriangleSide(side: TrianglePickSide): 0 | 1 | 2 {
  return side === "front" ? 1 : side === "back" ? 2 : 0;
}

/**
 * Watertight ray/triangle intersection using precomputed ray shear parameters.
 * Bit-identical to `rayTriangleParameter` without `Vector3.fromArray` or
 * dynamic axis property lookups.
 */
export function intersectTrianglePrepared(
  ray: PreparedRay,
  positions: Float32Array,
  indices: Uint16Array | Uint32Array | undefined,
  corner: number,
  surface: TrianglePickSurface | undefined,
  nearest: number,
  sideCode: 0 | 1 | 2,
): number {
  const a = 3 * (indices === undefined ? corner : indices[corner]);
  const b = 3 * (indices === undefined ? corner + 1 : indices[corner + 1]);
  const c = 3 * (indices === undefined ? corner + 2 : indices[corner + 2]);
  const kx = ray.kx;
  const ky = ray.ky;
  const kz = ray.kz;
  const ox = ray.ox;
  const oy = ray.oy;
  const oz = ray.oz;
  const sx = ray.sx;
  const sy = ray.sy;
  const az = positions[a + kz] - oz;
  const bz = positions[b + kz] - oz;
  const cz = positions[c + kz] - oz;
  const ax = positions[a + kx] - ox - sx * az;
  const ay = positions[a + ky] - oy - sy * az;
  const bx = positions[b + kx] - ox - sx * bz;
  const by = positions[b + ky] - oy - sy * bz;
  const cx = positions[c + kx] - ox - sx * cz;
  const cy = positions[c + ky] - oy - sy * cz;
  const u = cx * by - cy * bx;
  const v = ax * cy - ay * cx;
  const w = bx * ay - by * ax;
  if (
    (u < 0 || v < 0 || w < 0) &&
    (sideCode === 1 || u > 0 || v > 0 || w > 0)
  ) {
    return -1;
  }
  const det = u + v + w;
  if (!Number.isFinite(det) || det === 0 || (sideCode === 2 && det > 0)) {
    return -1;
  }
  const along = ray.along;
  const t =
    az === bz && bz === cz
      ? az / along
      : (u * az + v * bz + w * cz) / along / det;
  if (!(t >= 0)) return -1;
  if (surface !== undefined) {
    surface.record(
      t,
      nearest,
      Math.floor(corner / 3),
      a,
      b,
      c,
      v / det,
      w / det,
    );
  }
  return t;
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
  const a = 3 * (indices === undefined ? corner : indices[corner]);
  const b = 3 * (indices === undefined ? corner + 1 : indices[corner + 1]);
  const c = 3 * (indices === undefined ? corner + 2 : indices[corner + 2]);
  const t = rayTriangleParameter(
    origin,
    direction,
    vertexA.fromArray(positions, a),
    vertexB.fromArray(positions, b),
    vertexC.fromArray(positions, c),
    side,
    surface ? weights : undefined,
  );
  if (t >= 0)
    surface?.record(
      t,
      nearest,
      Math.floor(corner / 3),
      a,
      b,
      c,
      weights.y,
      weights.z,
    );
  return t;
}
