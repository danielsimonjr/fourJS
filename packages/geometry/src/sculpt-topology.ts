import { Triangle, Vector3 } from "@fourjs/math";
import { BufferGeometry, copyGeometryStreams } from "./buffer-geometry.js";
import {
  sculptNeighborhood,
  curvedMidpoint,
  relaxSubdivision,
  projectAverage,
} from "./sculpt-relaxation.js";
import { midpointGeometry } from "./midpoint-streams.js";
import { createIndices } from "./primitive-support.js";
import { reduceMeshIndices } from "./simplify.js";

function validate(
  source: BufferGeometry,
  center: Vector3,
  radius: number,
  edge: number,
) {
  if (
    source.disposed ||
    source.mode !== "triangles" ||
    !source.indices ||
    source.indices.length % 3
  )
    throw new RangeError("Sculpt topology requires live indexed triangles.");
  if (
    ![center.x, center.y, center.z, radius, edge].every(Number.isFinite) ||
    radius <= 0 ||
    edge <= 0
  )
    throw new RangeError(
      "Sculpt topology requires a finite brush and positive radius and edge length.",
    );
  if (source.drawRange.start !== 0 || source.drawRange.count < source.drawCount)
    throw new RangeError("Sculpt topology requires a full draw range.");
  if (
    source.groups.some(
      (g) => g.start % 3 || (Number.isFinite(g.count) && g.count % 3),
    )
  )
    throw new RangeError("Sculpt topology requires triangle-aligned groups.");
  return source.indices;
}

function restoreGroups(
  source: BufferGeometry,
  result: BufferGeometry,
  faces: number[],
) {
  // Both edits retain source-face order, including overlapping material groups.
  const offsets = new Uint32Array(source.drawCount / 3 + 1);
  for (const face of faces) offsets[face + 1] += 3;
  for (let i = 1; i < offsets.length; i++) offsets[i] += offsets[i - 1];
  // Aligned groups can extend past either end of the source draw.
  const remap = (element: number) =>
    offsets[Math.max(0, Math.min(element / 3, offsets.length - 1))];
  for (const group of source.groups) {
    const start = remap(group.start);
    const end = remap(group.start + group.count);
    result.addGroup(start, Math.max(0, end - start), group.materialIndex);
  }
  result.drawRange.instanceCount = source.drawRange.instanceCount;
  return result;
}

/** Refines intersecting triangles until their longest edge fits the brush detail. Shared edge splits propagate to adjacent faces. */
export function subdivideSculptGeometry(
  source: BufferGeometry,
  center: Vector3,
  radius: number,
  maxEdgeLength: number,
  maxTriangles = 1_000_000,
): BufferGeometry {
  const indices = validate(source, center, radius, maxEdgeLength);
  if (!Number.isSafeInteger(maxTriangles) || maxTriangles < indices.length / 3)
    throw new RangeError("Invalid sculpt triangle budget.");
  const points = Array.from({ length: source.vertexCount }, (_, i) =>
    new Vector3().fromArray(source.positions, 3 * i),
  );
  let faces = Array.from({ length: indices.length / 3 }, (_, i) => ({
    vertices: [indices[i * 3], indices[i * 3 + 1], indices[i * 3 + 2]],
    source: i,
  }));
  const { normals, boundary } = sculptNeighborhood(points, faces);
  const parents: number[] = [];
  const tri = new Triangle(),
    closest = new Vector3();
  const edgeKey = (a: number, b: number) =>
    Math.min(a, b) + "," + Math.max(a, b);
  for (;;) {
    const firstNew = points.length;
    const mids = new Map<string, number>();
    for (const {
      vertices: [a, b, c],
    } of faces) {
      tri.set(points[a], points[b], points[c]);
      if (
        tri.closestPointToPoint(center, closest).distanceToSq(center) >=
        radius * radius
      )
        continue;
      const ab = points[a].distanceToSq(points[b]),
        bc = points[b].distanceToSq(points[c]),
        ca = points[c].distanceToSq(points[a]);
      if (Math.max(ab, bc, ca) <= maxEdgeLength * maxEdgeLength) continue;
      const [u, v] = ab > bc && ab > ca ? [a, b] : bc > ca ? [b, c] : [c, a];
      const key = edgeKey(u, v);
      if (!mids.has(key)) {
        mids.set(key, points.length);
        points.push(
          curvedMidpoint(points[u], points[v], normals[u], normals[v]),
        );
        normals.push(normals[u].clone().lerp(normals[v], 0.5));
        parents.push(u, v);
      }
    }
    if (!mids.size) break;
    if (
      source.attributes &&
      [...source.attributes.entries()].some(
        ([, attribute]) => attribute.rate === "vertex",
      )
    )
      throw new RangeError(
        "Sculpt subdivision requires an interpolation policy for custom attributes.",
      );
    const next: typeof faces = [];
    for (const face of faces) {
      let pieces = [face.vertices];
      for (let i = 0; i < 3; i++) {
        const a = face.vertices[i],
          b = face.vertices[(i + 1) % 3],
          mid = mids.get(edgeKey(a, b));
        if (mid === undefined) continue;
        pieces = pieces.flatMap((vs) => {
          const j = vs.indexOf(a);
          if (j < 0 || vs[(j + 1) % 3] !== b) return [vs];
          const c = vs[(j + 2) % 3];
          return [
            [a, mid, c],
            [mid, b, c],
          ];
        });
      }
      if (next.length + pieces.length > maxTriangles)
        throw new RangeError("Sculpt subdivision exceeds triangle budget.");
      for (const vertices of pieces)
        next.push({ vertices, source: face.source });
    }
    relaxSubdivision(points, normals, boundary, next, firstNew);
    faces = next;
  }
  if (!parents.length) return source.clone();
  const outIndices = createIndices(faces.length * 3, points.length);
  faces.forEach(({ vertices }, i) => outIndices.set(vertices, i * 3));
  const result = midpointGeometry(
    source,
    points.flatMap((p) => [p.x, p.y, p.z]),
    parents,
    points.map((_, i) => i),
    outIndices,
  );
  if (source.normals) result.computeVertexNormals();
  source.attributes?.copyTo(result);
  return restoreGroups(
    source,
    result,
    faces.map((f) => f.source),
  );
}

/** Collapses short edges using face-centroid brush falloff and tangent-plane relocation under native topology constraints. */
export function decimateSculptGeometry(
  source: BufferGeometry,
  center: Vector3,
  radius: number,
  minEdgeLength: number,
): BufferGeometry {
  const indices = validate(source, center, radius, minEdgeLength);
  const points = Array.from({ length: source.vertexCount }, (_, i) =>
    new Vector3().fromArray(source.positions, i * 3),
  );
  const edge = new Vector3(),
    other = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const a = points[indices[i]],
      b = points[indices[i + 1]],
      c = points[indices[i + 2]];
    if (edge.subVectors(b, a).cross(other.subVectors(c, a)).lengthSq() === 0)
      throw new RangeError(
        "Sculpt decimation requires nondegenerate triangles.",
      );
  }
  const faces = Array.from({ length: indices.length / 3 }, (_, i) => ({
    vertices: [indices[i * 3], indices[i * 3 + 1], indices[i * 3 + 2]],
    source: i,
  }));
  const { normals } = sculptNeighborhood(points, faces);
  const centroid = new Vector3();

  const surviving: number[] = [];
  const draw = reduceMeshIndices(source, indices, 0, undefined, surviving, {
    accepts(a, b, face) {
      centroid
        .copy(points[face[0]])
        .add(points[face[1]])
        .add(points[face[2]])
        .multiplyScalar(1 / 3);
      const distance = centroid.distanceTo(center) / radius;
      if (distance >= Math.SQRT2) return false;
      const t = Math.max(0, (distance - 1) / (Math.SQRT2 - 1));
      const falloff = 1 - 4 * t ** 3 + 3 * t ** 4;
      return points[a].distanceToSq(points[b]) < minEdgeLength ** 2 * falloff;
    },
    relocate(keep, drop, ring) {
      return projectAverage(
        points,
        ring,
        points[keep],
        normals[keep].clone().add(normals[drop]),
      );
    },
    commit(keep, drop, position) {
      normals[keep].add(normals[drop]).normalize();
      points[keep] = position;
    },
  });
  if (draw.length === indices.length) return source.clone();
  const order = Array.from(new Set(draw)),
    remap = new Map(order.map((v, i) => [v, i]));
  const output = createIndices(draw.length, order.length);
  draw.forEach((v, i) => {
    output[i] = remap.get(v)!;
  });
  const result = copyGeometryStreams(source, Uint32Array.from(order), output);
  order.forEach((v, i) => points[v].toArray(result.positions, i * 3));
  if (source.normals) result.computeVertexNormals();
  return restoreGroups(source, result, surviving);
}
