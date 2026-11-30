import { Vector3 } from "@fourjs/math";
import {
  BufferGeometry,
  copyGeometryDrawState,
  copyGeometryStreams,
} from "./buffer-geometry.js";
import { weldGeometryStreams } from "./merge-vertices.js";
import { createIndices } from "./primitive-support.js";

/** Splits sharp shading seams while retaining indexed triangles and every aligned vertex stream. */
export function splitMeshEdges(
  source: BufferGeometry,
  cutoffAngle = Math.PI / 3,
  keepNormals = true,
  weldTolerance = 1e-4,
): BufferGeometry {
  if (
    source.disposed ||
    source.mode !== "triangles" ||
    !Number.isFinite(cutoffAngle) ||
    cutoffAngle < 0 ||
    cutoffAngle > Math.PI
  )
    throw new RangeError(
      "Edge splitting requires live triangle geometry and a cutoff angle in [0, π].",
    );
  if (!Number.isFinite(weldTolerance) || weldTolerance < 0)
    throw new RangeError("Edge weld tolerance must be finite and nonnegative.");
  const mesh = source.indices
    ? source
    : weldGeometryStreams(
        source,
        weldTolerance,
        keepNormals,
        weldTolerance > 0,
      );
  try {
    return splitIndexed(mesh, Math.cos(cutoffAngle) - 0.001, keepNormals);
  } finally {
    if (mesh !== source) mesh.dispose();
  }
}

function splitIndexed(
  mesh: BufferGeometry,
  cutoff: number,
  keepNormals: boolean,
): BufferGeometry {
  const original = mesh.indices!;
  const drawOrder = Uint32Array.from(original);
  const normals = new Float64Array(original.length);
  const cornersByVertex: number[][] = Array.from(
    { length: mesh.vertexCount },
    () => [],
  );
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (let i = 0; i < original.length; i += 3) {
    a.fromArray(mesh.positions, 3 * original[i]);
    b.fromArray(mesh.positions, 3 * original[i + 1]);
    c.fromArray(mesh.positions, 3 * original[i + 2]);
    c.sub(b).cross(a.sub(b));
    if (c.lengthSq() === 0) continue;
    c.normalize().toArray(normals, i);
    for (let j = i; j < i + 3; j++) cornersByVertex[original[j]].push(j);
  }
  const duplicates: number[] = [];
  const changed = new Uint8Array(mesh.vertexCount);
  function matches(a: number, b: number): boolean {
    const i = a - (a % 3),
      j = b - (b % 3);
    return (
      normals[i] * normals[j] +
        normals[i + 1] * normals[j + 1] +
        normals[i + 2] * normals[j + 2] >=
      cutoff
    );
  }
  for (let vertex = 0; vertex < cornersByVertex.length; vertex++) {
    const corners = cornersByVertex[vertex];
    if (
      corners.length < 2 ||
      corners.every((corner) => matches(corners[0], corner))
    )
      continue;

    // r187 takes the largest group compatible with a single face, with draw
    // order breaking ties. Track group sizes as faces leave the candidate set.
    let pending = corners.map((corner) => ({ corner, count: 1 }));
    for (let i = 0; i < pending.length; i++)
      for (let j = 0; j < i; j++)
        if (matches(pending[i].corner, pending[j].corner)) {
          pending[i].count++;
          pending[j].count++;
        }
    let keepOriginal = true;
    while (pending.length) {
      let best = pending[0];
      for (const candidate of pending)
        if (candidate.count > best.count) best = candidate;
      const taken: number[] = [];
      const remaining: typeof pending = [];
      for (const candidate of pending) {
        if (matches(best.corner, candidate.corner))
          taken.push(candidate.corner);
        else remaining.push(candidate);
      }
      if (!keepOriginal) {
        const duplicate = mesh.vertexCount + duplicates.length;
        duplicates.push(vertex);
        changed[vertex] = 1;
        for (const corner of taken) drawOrder[corner] = duplicate;
      }
      for (const next of remaining)
        for (const removed of taken)
          if (matches(next.corner, removed)) next.count--;
      pending = remaining;
      keepOriginal = false;
    }
  }
  const count = mesh.vertexCount + duplicates.length;
  const indices = createIndices(drawOrder.length, count);
  indices.set(drawOrder);
  const order = duplicates.length
    ? Uint32Array.from({ length: count }, (_, i) =>
        i < mesh.vertexCount ? i : duplicates[i - mesh.vertexCount],
      )
    : undefined;
  const result = copyGeometryStreams(mesh, order, indices);
  if (mesh.normals && (!keepNormals || duplicates.length)) {
    result.computeVertexNormals();
    if (keepNormals)
      for (let i = 0; i < mesh.vertexCount; i++)
        if (!changed[i]) {
          const p = i * 3;
          result.normals![p] = mesh.normals[p];
          result.normals![p + 1] = mesh.normals[p + 1];
          result.normals![p + 2] = mesh.normals[p + 2];
        }
  }
  return copyGeometryDrawState(mesh, result);
}
