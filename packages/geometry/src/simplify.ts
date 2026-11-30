import { Vector3 } from "@fourjs/math";
import { BufferGeometry, copyGeometryStreams } from "./buffer-geometry.js";
import { mergeVertices } from "./merge-vertices.js";
import { createIndices } from "./primitive-support.js";

interface Face {
  source: number;
  vertices: [number, number, number];
  normal: Vector3;
  originalNormal: Vector3;
}
interface Edge {
  a: number;
  b: number;
  faces: number[];
  balance: number;
}
interface Collapse {
  cost: number;
  keep: number;
  drop: number;
}

/** Adds the symmetric outer product of a unit face plane to a vertex quadric. */
function addPlane(q: Float64Array, n: Vector3, d: number): void {
  const { x, y, z } = n;
  q[0] += x * x;
  q[1] += x * y;
  q[2] += x * z;
  q[3] += x * d;
  q[4] += y * y;
  q[5] += y * z;
  q[6] += y * d;
  q[7] += z * z;
  q[8] += z * d;
  q[9] += d * d;
}

function error(q: Float64Array, p: Vector3): number {
  const { x, y, z } = p;
  return Math.max(
    0,
    x * (q[0] * x + 2 * q[1] * y + 2 * q[2] * z + 2 * q[3]) +
      y * (q[4] * y + 2 * q[5] * z + 2 * q[6]) +
      z * (q[7] * z + 2 * q[8]) +
      q[9],
  );
}

/** Reduces an indexed draw while retaining source vertex IDs. Optional radii accumulate the maximum displacement of collapsed vertices. */
export function reduceMeshIndices(
  source: BufferGeometry,
  indices: Uint16Array | Uint32Array,
  target: number,
  radii?: Float64Array,
  surviving?: number[],
  local?: {
    accepts(a: number, b: number, face: readonly number[]): boolean;
    relocate(
      keep: number,
      drop: number,
      neighbors: ReadonlySet<number>,
    ): Vector3;
    commit(keep: number, drop: number, position: Vector3): void;
  },
): number[] {
  const pos = source.positions,
    count = source.vertexCount;
  const center = source.computeBounds().min;
  const points = Array.from({ length: count }, (_, i) =>
    new Vector3().fromArray(pos, i * 3).sub(center),
  );
  const quadrics = points.map(() => new Float64Array(10));
  const pinned = new Uint8Array(count);
  const positions = new Map<string, number>();
  // Matching positions with different vertex indices form chart boundaries or
  // disconnected sheets. Keep their coincident coordinates paired.
  for (let i = 0; i < count; i++) {
    const key = pos[3 * i] + "," + pos[3 * i + 1] + "," + pos[3 * i + 2];
    const duplicate = positions.get(key);
    if (duplicate !== undefined) pinned[i] = pinned[duplicate] = 1;
    else positions.set(key, i);
  }
  const ab = new Vector3(),
    ac = new Vector3(),
    newNormal = new Vector3();
  function normal(a: number, b: number, c: number, out: Vector3): Vector3 {
    return out.crossVectors(
      ab.subVectors(points[b], points[a]),
      ac.subVectors(points[c], points[a]),
    );
  }
  let faces: Face[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const vertices: [number, number, number] = [
      indices[i],
      indices[i + 1],
      indices[i + 2],
    ];
    const n = normal(...vertices, new Vector3());
    if (n.lengthSq() === 0) continue;
    n.normalize();
    const d = -n.dot(points[vertices[0]]);
    for (const v of vertices) addPlane(quadrics[v], n, d);
    faces.push({
      source: i / 3,
      vertices,
      normal: n,
      originalNormal: n.clone(),
    });
  }
  const features: [Float32Array, number][] = [];
  for (const [s, w] of [
    [source.normals, 3],
    [source.tangents, 4],
    [source.uvs, 2],
    [source.uvs1, 2],
    [source.colors, 4],
    [source.weights, 4],
  ] as const)
    if (s) features.push([s, w]);
  function attributeDifference(a: number, b: number): number {
    let sum = 0;
    for (const [s, w] of features)
      for (let c = 0; c < w; c++) sum += (s[a * w + c] - s[b * w + c]) ** 2;
    if (source.joints)
      for (let c = 0; c < 4; c++)
        if (source.joints[4 * a + c] !== source.joints[4 * b + c]) sum += 1;
    return sum;
  }
  while (faces.length > target) {
    const incident = points.map(() => [] as number[]);
    const neighbors = points.map(() => new Set<number>());
    const edges = new Map<number, Edge>();
    for (let i = 0; i < faces.length; i++) {
      const vs = faces[i].vertices;
      for (let j = 0; j < 3; j++) {
        const a = vs[j],
          b = vs[(j + 1) % 3],
          lo = Math.min(a, b),
          hi = Math.max(a, b);
        incident[a].push(i);
        neighbors[a].add(b);
        neighbors[b].add(a);
        const key = lo * count + hi;
        let e = edges.get(key);
        if (!e) {
          e = { a: lo, b: hi, faces: [], balance: 0 };
          edges.set(key, e);
        }
        e.faces.push(i);
        e.balance += a === lo ? 1 : -1;
      }
    }
    // Preserve boundaries, inconsistent/nonmanifold edges, and sharp creases.
    for (const e of edges.values())
      if (
        e.faces.length !== 2 ||
        e.balance !== 0 ||
        faces[e.faces[0]].normal.dot(faces[e.faces[1]].normal) < 0.5
      )
        pinned[e.a] = pinned[e.b] = 1;
    // An edge-manifold bow-tie still has disconnected incident face fans.
    for (let v = 0; v < count; v++) {
      if (pinned[v] || incident[v].length === 0) continue;
      const todo = [incident[v][0]],
        seen = new Set<number>(todo);
      while (todo.length) {
        const f = faces[todo.pop()!];
        for (const n of f.vertices)
          if (n !== v) {
            const link = edges.get(Math.min(n, v) * count + Math.max(n, v))!;
            for (const next of link.faces)
              if (!seen.has(next)) {
                seen.add(next);
                todo.push(next);
              }
          }
      }
      if (seen.size !== incident[v].length) pinned[v] = 1;
    }
    const candidates: Collapse[] = [];
    for (const e of edges.values()) {
      if (e.faces.length !== 2 || (pinned[e.a] && pinned[e.b])) continue;
      if (
        local &&
        (pinned[e.a] ||
          pinned[e.b] ||
          !e.faces.some((i) => local.accepts(e.a, e.b, faces[i].vertices)))
      )
        continue;
      const a = e.a,
        b = e.b;
      const detail =
        points[a].distanceToSq(points[b]) * (0.005 + attributeDifference(a, b));
      if (!pinned[b])
        candidates.push({
          keep: a,
          drop: b,
          cost:
            error(quadrics[b], points[a]) +
            error(quadrics[a], points[a]) +
            detail,
        });
      if (!pinned[a])
        candidates.push({
          keep: b,
          drop: a,
          cost:
            error(quadrics[a], points[b]) +
            error(quadrics[b], points[b]) +
            detail,
        });
    }
    candidates.sort(
      (a, b) => a.cost - b.cost || a.keep - b.keep || a.drop - b.drop,
    );
    const edited = new Uint8Array(count),
      removed = new Set<number>();
    for (const { keep, drop } of candidates) {
      if (faces.length - removed.size <= target) break;
      if (edited[drop] || edited[keep]) continue;
      let common = 0;
      for (const v of neighbors[drop]) if (neighbors[keep].has(v)) common++;
      if (common !== 2) continue;
      const replacements: number[] = [],
        discard: number[] = [];
      let valid = true;
      for (const i of incident[drop]) {
        const f = faces[i],
          vs = f.vertices;
        if (vs.includes(keep)) {
          discard.push(i);
          continue;
        }
        const [a, b, c] = vs;
        normal(
          a === drop ? keep : a,
          b === drop ? keep : b,
          c === drop ? keep : c,
          newNormal,
        );
        if (
          Math.min(newNormal.dot(f.normal), newNormal.dot(f.originalNormal)) <=
          0.5 * newNormal.length()
        ) {
          valid = false;
          break;
        }
        // The link test alone permits collapsing a tetrahedron into a pair of
        // identical opposite triangles. Refuse every duplicate face.
        if (
          incident[keep].some((j) =>
            vs.every((v) => v === drop || faces[j].vertices.includes(v)),
          )
        ) {
          valid = false;
          break;
        }
        replacements.push(i);
      }
      if (!valid || faces.length - removed.size - discard.length < target)
        continue;
      if (radii)
        radii[keep] = Math.max(
          radii[keep],
          radii[drop] + points[drop].distanceTo(points[keep]),
        );
      if (local) {
        const ring = new Set([...neighbors[keep], ...neighbors[drop]]);
        ring.delete(keep);
        ring.delete(drop);
        const position = local.relocate(keep, drop, ring);
        const original = points[keep];
        points[keep] = position.clone().sub(center);
        const changed = [
          ...incident[keep].filter((i) => !discard.includes(i)),
          ...replacements,
        ];
        const safe = changed.every((i) => {
          const f = faces[i],
            [a, b, c] = f.vertices;
          normal(
            a === drop ? keep : a,
            b === drop ? keep : b,
            c === drop ? keep : c,
            newNormal,
          );
          return (
            Math.min(newNormal.dot(f.normal), newNormal.dot(f.originalNormal)) >
            0.5 * newNormal.length()
          );
        });
        if (!safe) {
          points[keep] = original;
          continue;
        }
        local.commit(keep, drop, position);
      }
      for (const i of discard) removed.add(i);
      for (const i of replacements) {
        const f = faces[i];
        f.vertices[f.vertices.indexOf(drop)] = keep;
        normal(...f.vertices, f.normal).normalize();
      }
      if (local)
        for (const i of incident[keep])
          normal(...faces[i].vertices, faces[i].normal).normalize();
      for (let j = 0; j < 10; j++) quadrics[keep][j] += quadrics[drop][j];
      // Disjoint one-rings may be edited in this pass using the same adjacency.
      edited[keep] = edited[drop] = 1;
      for (const v of neighbors[drop]) edited[v] = 1;
      for (const v of neighbors[keep]) edited[v] = 1;
    }
    if (!removed.size) break;
    faces = faces.filter((_, i) => !removed.has(i));
  }
  if (surviving) for (const face of faces) surviving.push(face.source);
  return faces.flatMap((face) => face.vertices);
}

function simplifyIndexed(
  source: BufferGeometry,
  target: number,
): BufferGeometry {
  const sourceIndices = reduceMeshIndices(source, source.indices!, target);
  const order: number[] = [],
    draw: number[] = [],
    remap = new Map<number, number>();
  for (const v of sourceIndices) {
    let index = remap.get(v);
    if (index === undefined) {
      index = order.length;
      order.push(v);
      remap.set(v, index);
    }
    draw.push(index);
  }
  const outputIndices = createIndices(draw.length, order.length);
  outputIndices.set(draw);
  return copyGeometryStreams(source, Uint32Array.from(order), outputIndices);
}

/**
 * Simplifies a triangle surface using plane-quadric edge collapses to original
 * vertices. The requested count is a lower bound: boundaries, attribute seams,
 * sharp edges and topology constraints can prevent further reduction. Copies
 * all surviving vertex attributes, including skinning and morph streams.
 */
export function simplifyGeometry(
  source: BufferGeometry,
  targetTriangles: number,
): BufferGeometry {
  if (source.disposed)
    throw new TypeError("Cannot simplify a disposed geometry.");
  if (source.mode !== "triangles")
    throw new RangeError("Mesh simplification requires triangles.");
  if (!Number.isSafeInteger(targetTriangles) || targetTriangles < 0)
    throw new RangeError(
      "Target triangle count must be a nonnegative integer.",
    );
  if (source.indices) return simplifyIndexed(source, targetTriangles);
  const indexed = mergeVertices(source, 0);
  try {
    return simplifyIndexed(indexed, targetTriangles);
  } finally {
    indexed.dispose();
  }
}
