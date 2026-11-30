import { Box3, Vector3, Sphere } from "@fourjs/math";
import type { BufferGeometry } from "./buffer-geometry.js";
import { createIndices, type IndexArray } from "./primitive-support.js";

/** An independently cullable triangle range in the packed meshlet index buffer. */
export interface MeshletRange {
  readonly start: number;
  readonly count: number;
  readonly bounds: Box3;
  /** Object-space sphere enclosing every referenced triangle. */
  readonly sphere: Sphere;
  /** Conservative backface cone, absent for clusters spanning opposing directions. */
  readonly cone: { axis: Vector3; apex: Vector3; cutoff: number } | null;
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
  return clusterMeshletIndices(source, source.indices, first, count, limit);
}

/** Partitions indices for one draw or LOD, preserving the source vertex IDs. */
export function clusterMeshletIndices(
  source: BufferGeometry,
  draw: IndexArray | undefined,
  first: number,
  count: number,
  limit: number,
): MeshletSet {
  const indices = createIndices(3 * count, source.vertexCount),
    sourceTriangles = new Uint32Array(count);
  const centers = new Float64Array(3 * count),
    keys = new Uint32Array(count);
  const centroidBounds = new Box3(),
    point = new Vector3(),
    centroid = new Vector3();
  const vertex = (i: number) => draw?.[i] ?? i;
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
    const start = 3 * base,
      indexCount = 3 * (end - base);
    clusters.push({
      start,
      count: indexCount,
      bounds,
      ...clusterBounds(source.positions, indices, start, indexCount, bounds),
    });
  }
  return { indices, sourceTriangles, clusters };
}

function clusterBounds(
  positions: Float32Array,
  indices: IndexArray,
  start: number,
  count: number,
  bounds: Box3,
) {
  const center = bounds.getCenter(new Vector3()),
    axis = new Vector3(),
    a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  let radiusSq = 0;
  function face(i: number) {
    a.fromArray(positions, indices[i] * 3);
    b.fromArray(positions, indices[i + 1] * 3);
    c.fromArray(positions, indices[i + 2] * 3);
    return b.sub(a).cross(c.sub(a)).normalize();
  }
  for (let i = start; i < start + count; i++) {
    radiusSq = Math.max(
      radiusSq,
      a.fromArray(positions, indices[i] * 3).distanceToSquared(center),
    );
    if ((i - start) % 3 === 0) axis.add(face(i));
  }
  const sphere = new Sphere(center, Math.sqrt(radiusSq));
  if (axis.lengthSq() === 0) return { sphere, cone: null };
  axis.normalize();
  let cosine = 1,
    offset = 0;
  for (let i = start; i < start + count; i += 3) {
    const normal = face(i);
    if (!normal.lengthSq()) continue;
    const dot = normal.dot(axis);
    if (dot <= 1e-6) return { sphere, cone: null };
    cosine = Math.min(cosine, dot);
    // Place the cone apex behind every triangle's supporting plane.
    offset = Math.max(offset, c.subVectors(center, a).dot(normal) / dot);
  }
  return {
    sphere,
    cone: {
      axis,
      apex: center.clone().addScaledVector(axis, -offset),
      cutoff: Math.sqrt(Math.max(0, 1 - cosine * cosine)),
    },
  };
}
