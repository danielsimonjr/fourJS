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
