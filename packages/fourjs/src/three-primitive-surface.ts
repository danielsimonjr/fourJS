import { BufferGeometry } from "@fourjs/geometry";
/** Serialized primitive constructor parameters. */
export type RecordData = Readonly<Record<string, unknown>>;
/** Radians in one full turn. */
export const turn = 2 * Math.PI;
/** Reads a finite constructor parameter with its upstream default. */
export function scalar(d: RecordData, key: string, fallback: number) {
  const value = d[key] ?? fallback;
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new TypeError("Invalid primitive parameter " + key);
  return value;
}
/** Rounds a subdivision parameter down to an integer and enforces a minimum. */
export function segments(
  d: RecordData,
  key: string,
  fallback: number,
  min = 1,
) {
  return Math.max(min, Math.floor(scalar(d, key, fallback)));
}
/** Checks the generated vertex count before allocating mesh storage. */
export function reserve(count: number) {
  if (count > 1_000_000)
    throw new RangeError("Primitive exceeds vertex limit.");
}
/** The most vertices one document's generated primitives may total. */
export const MAXIMUM_DOCUMENT_PRIMITIVE_VERTICES = 4_000_000;
/**
 * Totals the vertices generated from one document's primitive records. A
 * record of a few bytes expands to as many as a million vertices, so the sum
 * is bounded as well as each primitive.
 */
export class PrimitiveBudget {
  #remaining = MAXIMUM_DOCUMENT_PRIMITIVE_VERTICES;
  /** Sphere grids have an exact count before any streams are built. Other
   * shapes and the final counts still go through the normal running budget. */
  static checkSphereGrids(
    records: readonly unknown[],
    empty?: ReadonlySet<unknown>,
  ) {
    const estimate = new PrimitiveBudget();
    for (const value of records) {
      const d = value as RecordData | null;
      if (d?.type !== "SphereGeometry" || empty?.has(d.uuid)) continue;
      const cols = segments(d, "widthSegments", 32, 3);
      const rows = segments(d, "heightSegments", 16, 2);
      const count = (cols + 1) * (rows + 1);
      reserve(count);
      estimate.take(count);
    }
  }
  /** Charges one generated primitive, refusing the document once the total is exceeded. */
  take(vertices: number) {
    this.#remaining -= vertices;
    if (this.#remaining < 0)
      throw new RangeError(
        "Generated primitives exceed the document vertex limit.",
      );
  }
}
/** Accumulates parametric surface streams and material ranges in constructor order. */
export class Surface {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  groups: [number, number, number][] = [];
  /** Appends one surface position, normal and texture coordinate. */
  vertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
  ) {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
  }
  /** Packs the surface streams into native GPU-facing geometry. */
  finish(indexed = true) {
    const Index =
      this.positions.length / 3 >= 65536 ? Uint32Array : Uint16Array;
    const result = new BufferGeometry({
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      indices: indexed ? new Index(this.indices) : undefined,
    });
    for (const [start, count, material] of this.groups)
      result.addGroup(start, count, material);
    return result;
  }
}
