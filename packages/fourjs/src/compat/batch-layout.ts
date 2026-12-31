import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferAttribute, BufferGeometry } from "./geometry.js";

/** A geometry's reserved span and current primitive stream in the source buffers. */
export interface BatchRange {
  vertexStart: number;
  vertexCount: number;
  reservedVertexCount: number;
  indexStart: number;
  indexCount: number;
  reservedIndexCount: number;
  start: number;
  count: number;
}
/** A reserved span keeps its allocation until compaction even after deletion. */
export type BatchSlot = BatchRange & { active: boolean };

// fourJS stages one transformed copy per instance. Bound both the reserved
// buffers and the expanded streams, including hidden objects and repeated indices.
export const vertexLimit = 1_048_576;
export const indexLimit = 3 * vertexLimit;
export const slotLimit = 100_000;
/** Check a requested batch capacity against the applicable allocation limit. */
export function capacity(n: number, max: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > max)
    throw new RangeError("Invalid batch capacity or reservation.");
  return n;
}

/** A free-list backed by a min-heap. Public IDs survive compaction and the
 * smallest vacant ID is assigned first, independent of deletion order. */
export class BatchIds {
  readonly #free: number[] = [];
  size = 0;
  remove(id: number) {
    const free = this.#free;
    let i = free.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (free[p] < id) break;
      free[i] = free[p];
      i = p;
    }
    free[i] = id;
  }
  get next() {
    return this.#free[0] ?? this.size;
  }
  take() {
    const free = this.#free,
      last = free.pop();
    if (last === undefined) this.size++;
    else if (free.length) {
      let i = 0;
      while (2 * i + 1 < free.length) {
        let child = 2 * i + 1;
        if (free[child + 1] < free[child]) child++;
        if (free[child] >= last) break;
        free[i] = free[child];
        i = child;
      }
      free[i] = last;
    }
  }
  reset(count: number, live: ReadonlySet<number>) {
    this.size = count;
    this.#free.length = 0;
    for (let id = 0; id < count; id++) if (!live.has(id)) this.#free.push(id);
  }
}

const fields = [
  ["position", "positions", 3],
  ["normal", "normals", 3],
  ["uv", "uvs", 2],
  ["uv1", "uvs1", 2],
  ["color", "colors", 4],
  ["tangent", "tangents", 4],
] as const;

/** Rigid native streams have one canonical Float32 representation. */
export function checkShape(g: NativeGeometry, indexed?: boolean) {
  if (
    g.disposed ||
    g.mode !== "triangles" ||
    !g.drawCount ||
    g.joints ||
    g.weights ||
    g.positions1 ||
    g.normals1 ||
    g.tangents1 ||
    g.morphColors ||
    g.extraMorphTargets?.length ||
    g.attributes?.byteLength ||
    g.drawRange.instanceCount !== undefined
  )
    throw new TypeError(
      "BatchedMesh requires live rigid triangles with standard vertex attributes.",
    );
  if (indexed !== undefined && indexed !== !!g.indices)
    throw new TypeError("All batch geometries must have the same index mode.");
}

/** Separate source storage from the per-camera, per-instance native draw. */
export function allocate(
  target: BufferGeometry,
  source: NativeGeometry,
  vertices: number,
  indices: number,
) {
  for (const [name, key, size] of fields)
    if (source[key])
      target.setAttribute(
        name,
        new BufferAttribute(new Float32Array(vertices * size), size),
      );
  if (source.indices) {
    const Index = vertices > 65535 ? Uint32Array : Uint16Array;
    target.setIndex(new BufferAttribute(new Index(indices), 1));
  }
}

/** Copy one shape, clearing any tail left by replacing a larger shape. */
export function pack(
  target: BufferGeometry,
  source: NativeGeometry,
  slot: BatchRange,
) {
  for (const [name, key, size] of fields) {
    const values = source[key];
    if (!values) continue;
    const attr = target.getAttribute(name);
    const begin = slot.vertexStart * size;
    attr.array.set(values, begin);
    attr.array.fill(
      0,
      begin + values.length,
      begin + slot.reservedVertexCount * size,
    );
    attr.needsUpdate = true;
  }
  const index = target.index;
  if (index && source.indices) {
    for (let i = 0; i < source.indices.length; i++)
      index.array[slot.indexStart + i] = source.indices[i] + slot.vertexStart;
    index.array.fill(
      slot.vertexStart,
      slot.indexStart + source.indices.length,
      slot.indexStart + slot.reservedIndexCount,
    );
    index.needsUpdate = true;
  }
  target.boundingSphere = null;
}
