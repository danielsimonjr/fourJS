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
