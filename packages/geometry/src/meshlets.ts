import { Box3, Vector3 } from "@fourjs/math";
import type { BufferGeometry } from "./buffer-geometry.js";
import { createIndices, type IndexArray } from "./primitive-support.js";

/** An independently cullable triangle range in the packed meshlet index buffer. */
export interface MeshletRange {
  readonly start: number;
  readonly count: number;
  readonly bounds: Box3;
}

/** Packed triangle indices reference the original vertex streams. Face IDs map back to source triangles. */
export interface MeshletSet {
  readonly indices: IndexArray;
  readonly sourceTriangles: Uint32Array;
  readonly clusters: readonly MeshletRange[];
}

/** Interleave the low ten bits with two zeros between successive bits. */
function spread(value: number): number {
  let v = (value | (value << 16)) & 0x030000ff;
  v = (v | (v << 8)) & 0x0300f00f;
  v = (v | (v << 4)) & 0x030c30c3;
  return (v | (v << 2)) & 0x09249249;
}

/** Groups neighboring triangle centroids in Morton order for bounded indexed draws and spatial culling. */
export function buildMeshlets(
  source: BufferGeometry,
  options: {
    maxTriangles?: number;
    firstTriangle?: number;
    triangleCount?: number;
  } = {},
): MeshletSet {
  if (source.disposed || source.mode !== "triangles" || source.drawCount % 3)
    throw new RangeError("Expected a live triangle mesh with complete faces.");
  const total = source.drawCount / 3,
    first = options.firstTriangle ?? 0,
    count = options.triangleCount ?? total - first,
    limit = options.maxTriangles ?? 64;
  if (
    ![first, count, limit].every(Number.isSafeInteger) ||
    first < 0 ||
    count < 0 ||
    first + count > total ||
    limit < 1
  )
    throw new RangeError("Invalid triangle range or meshlet capacity.");
  const indices = createIndices(3 * count, source.vertexCount),
    sourceTriangles = new Uint32Array(count);
  const centers = new Float64Array(3 * count),
    keys = new Uint32Array(count);
  const centroidBounds = new Box3(),
    point = new Vector3(),
    centroid = new Vector3();
  const vertex = (i: number) => source.indices?.[i] ?? i;
  for (let i = 0; i < count; i++) {
    centroid.set(0, 0, 0);
    for (let j = 0; j < 3; j++)
      centroid.add(
        point.fromArray(source.positions, 3 * vertex(3 * (first + i) + j)),
      );
    centroid.scale(1 / 3);
    centroid.toArray(centers, 3 * i);
    centroidBounds.expandByPoint(centroid);
    sourceTriangles[i] = first + i;
  }
  const { min, max } = centroidBounds;
  const quantize = (x: number, lo: number, hi: number) =>
    hi === lo ? 0 : Math.round((1023 * (x - lo)) / (hi - lo));
  for (let i = 0; i < count; i++) {
    const x = spread(quantize(centers[i * 3], min.x, max.x)),
      y = spread(quantize(centers[i * 3 + 1], min.y, max.y)),
      z = spread(quantize(centers[i * 3 + 2], min.z, max.z));
    keys[i] = x | (y << 1) | (z << 2);
  }
  sourceTriangles.sort((a, b) => keys[a - first] - keys[b - first]);
  const clusters: MeshletRange[] = [];
  for (let base = 0; base < count; base += limit) {
    const end = Math.min(base + limit, count),
      bounds = new Box3();
    for (let i = base; i < end; i++)
      for (let j = 0; j < 3; j++) {
        const index = vertex(sourceTriangles[i] * 3 + j);
        indices[3 * i + j] = index;
        bounds.expandByPoint(point.fromArray(source.positions, index * 3));
      }
    clusters.push({ start: 3 * base, count: 3 * (end - base), bounds });
  }
  return { indices, sourceTriangles, clusters };
}
