/**
 * Display mesh of a SubD control net.
 *
 * Ported from ON_SubD::GetControlNetMesh and ON_Mesh::ComputeVertexNormals in
 * openNURBS 8, with the vertex splits at creases and the triangle order of the
 * rhino3dm 9.2 buffers. Copyright (c) 1993-2026 Robert McNeel & Associates. All
 * rights reserved. openNURBS, Rhinoceros, and Rhino3D are registered trademarks
 * of Robert McNeel & Associates. The original is provided "as is" without
 * express or implied warranty. See http://www.opennurbs.org.
 */
import { rhinoError } from "./rhino-error.js";
import {
  cornerVertex,
  EDGE_CREASE,
  edgeCorners,
  edgeFaceCount,
  isSmoothEdge,
  SubDSectorWalk,
  VERTEX_DART,
  VERTEX_SMOOTH,
  type SubDLevel,
} from "./rhino-subd-level.js";
import { faceSubdivisionPoint, length3, unitize } from "./rhino-subd-refine.js";

/** Triangle attributes of a decoded SubD in model coordinates. */
export interface RhinoSubDMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
}

/** Meets a crease between two faces, so its mesh vertex must be split. */
function needsSplit(level: SubDLevel, vertex: number): boolean {
  if (level.vertexTags[vertex] === VERTEX_SMOOTH) return false;
  const { vertexEdges, vertexFaces, edgeTags } = level;
  if (vertexFaces.start[vertex + 1] - vertexFaces.start[vertex] < 2)
    return false;
  const first = vertexEdges.start[vertex],
    end = vertexEdges.start[vertex + 1];
  if (end - first < 2) return false;
  for (let at = first; at < end; at++) {
    const edge = vertexEdges.items[at];
    if (!isSmoothEdge(edgeTags[edge]) && edgeFaceCount(level, edge) > 1)
      return true;
  }
  return false;
}

/** One use of a vertex that may need its own copy in the mesh. */
interface Use {
  readonly face: number;
  readonly corner: number;
  /** Mesh face that receives a new vertex index. */
  readonly meshFace: number;
  sector: number;
}

/**
 * Internal_DuplicateVertices(): gives each sector between creases its own mesh
 * vertex. Returns the source vertex of every added mesh vertex.
 */
function splitVertices(
  level: SubDLevel,
  faces: Uint32Array,
  meshVertices: number,
  split: Uint8Array,
  meshFaceStart: (face: number) => number,
): number[] {
  const uses = new Map<number, Use[]>();
  const { start } = level.faceEdges;
  let repeated = false;
  for (let face = 0; face + 1 < start.length; face++) {
    const count = start[face + 1] - start[face],
      meshFace = meshFaceStart(face);
    for (let corner = 0; corner < count; corner++) {
      const vertex = cornerVertex(level, start[face] + corner);
      if (!split[vertex]) continue;
      let list = uses.get(vertex);
      if (!list) uses.set(vertex, (list = []));
      if (list.length > 0 && list[list.length - 1].face === face) {
        repeated = true;
        continue;
      }
      list.push({
        face,
        corner,
        // Only the first triangle that uses a corner of an n-gon is recorded.
        meshFace: count > 4 ? meshFace + Math.max(0, corner - 1) : meshFace,
        sector: 0,
      });
    }
  }
  const added: number[] = [];
  if (uses.size === 0) return added;
  const vertices = [...uses.keys()].sort((a, b) => a - b);
  // openNURBS stops before the last vertex after it removes repeated uses.
  if (repeated) vertices.pop();
  const walk = new SubDSectorWalk(level, edgeCorners(level));

  const replace = (use: Use, vertex: number, next: number) => {
    for (let i = 4 * use.meshFace; i < 4 * use.meshFace + 4; i++)
      if (faces[i] === vertex) faces[i] = next;
  };
  const find = (list: readonly Use[], face: number): Use | undefined => {
    let low = 0,
      high = list.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (list[middle].face < face) low = middle + 1;
      else high = middle;
    }
    return list[low]?.face === face ? list[low] : undefined;
  };
  const addVertex = (vertex: number) => meshVertices + added.push(vertex) - 1;

  /** Splits both sides of the crease that ends at a dart. */
  const splitDart = (list: readonly Use[], vertex: number) => {
    const edge = walk.sides[0] >>> 1;
    if (
      level.edgeTags[edge] !== EDGE_CREASE ||
      edgeFaceCount(level, edge) !== 2
    )
      return;
    const first = level.edgeFaces.start[edge];
    for (let i = 0; i < 2; i++) {
      const use = find(list, level.edgeFaces.items[first + i] >>> 1);
      if (!use) return;
      replace(use, vertex, addVertex(vertex));
    }
  };

  /** Numbers the sectors in the order they are found. Returns zero when damaged. */
  const findSectors = (list: readonly Use[], vertex: number): number => {
    let sectors = 0;
    for (const use of list) {
      if (use.sector > 0) continue;
      sectors++;
      if (!walk.begin(use.face, use.corner) || !walk.rewind()) return 0;
      if (sectors === 1 && level.vertexTags[vertex] === VERTEX_DART) {
        splitDart(list, vertex);
        return 0;
      }
      let steps = 0;
      do {
        const current = find(list, walk.face);
        if (!current) return 0;
        if (++steps > 2 * list.length) rhinoError("Invalid 3DM SubD sector.");
        current.sector = sectors;
      } while (walk.step(1));
    }
    return sectors;
  };

  for (const vertex of vertices) {
    const list = uses.get(vertex)!;
    if (list.length < 2 || findSectors(list, vertex) === 0) continue;
    list.sort((a, b) => a.sector - b.sector || a.face - b.face);
    let next = vertex;
    for (let i = 0; i < list.length; i++) {
      if (i > 0 && list[i].sector !== list[i - 1].sector)
        next = addVertex(vertex);
      if (next !== vertex) replace(list[i], vertex, next);
    }
  }
  return added;
}

/** Sums face normals into vertex normals in the original single-precision order. */
function meshNormals(
  points: Float64Array,
  faces: Uint32Array,
  vertexCount: number,
): Float32Array {
  const normals = new Float32Array(3 * vertexCount);
  const normal: [number, number, number] = [0, 0, 0];
  for (let face = faces.length - 4; face >= 0; face -= 4) {
    const i = faces[face],
      j = faces[face + 1],
      k = faces[face + 2],
      l = faces[face + 3];
    if (i === j || j === k || k === i || (k !== l && (i === l || j === l)))
      continue;
    // The cross product of the diagonals also serves triangles, where l = k.
    const ax = points[3 * k] - points[3 * i],
      ay = points[3 * k + 1] - points[3 * i + 1],
      az = points[3 * k + 2] - points[3 * i + 2],
      bx = points[3 * l] - points[3 * j],
      by = points[3 * l + 1] - points[3 * j + 1],
      bz = points[3 * l + 2] - points[3 * j + 2];
    normal[0] = ay * bz - by * az;
    normal[1] = az * bx - bz * ax;
    normal[2] = ax * by - bx * ay;
    unitize(normal);
    for (let axis = 0; axis < 3; axis++) {
      const value = Math.fround(normal[axis]);
      normals[3 * i + axis] += value;
      normals[3 * j + axis] += value;
      normals[3 * k + axis] += value;
      if (l !== k) normals[3 * l + axis] += value;
    }
  }
  for (let at = 0; at < normals.length; at += 3) {
    const length = length3(normals[at], normals[at + 1], normals[at + 2]);
    if (length > 0)
      for (let axis = 0; axis < 3; axis++) normals[at + axis] /= length;
    else normals[at + 2] = 1;
  }
  return normals;
}

/** Converts a level to triangles. Returns undefined when it has no usable face. */
export function subdControlNetMesh(
  level: SubDLevel,
  reserve: (bytes: number) => void,
): RhinoSubDMesh | undefined {
  const { start } = level.faceEdges;
  const vertexCount = level.vertexTags.length,
    faceCount = start.length - 1;
  if (vertexCount < 3 || level.edgeTags.length < 3 || faceCount < 1) return;

  // Quads and triangles map to one mesh face. Larger faces become a fan of
  // triangles around an added center vertex.
  let meshFaces = 0,
    centers = 0,
    indexCount = 0;
  const faceStart = new Uint32Array(faceCount);
  for (let face = 0; face < faceCount; face++) {
    const count = start[face + 1] - start[face];
    faceStart[face] = meshFaces;
    if (count > 4) centers++;
    meshFaces += count > 4 ? count : 1;
    indexCount += count === 4 ? 6 : count === 3 ? 3 : 3 * count;
  }
  const faces = new Uint32Array(4 * meshFaces);
  let center = vertexCount;
  for (let face = 0; face < faceCount; face++) {
    const first = start[face],
      count = start[face + 1] - first,
      out = 4 * faceStart[face];
    if (count <= 4) {
      for (let i = 0; i < 4; i++)
        faces[out + i] = cornerVertex(level, first + Math.min(i, count - 1));
      continue;
    }
    for (let i = 0; i < count; i++) {
      faces[out + 4 * i] = cornerVertex(level, first + i);
      faces[out + 4 * i + 1] = cornerVertex(level, first + ((i + 1) % count));
      faces[out + 4 * i + 2] = faces[out + 4 * i + 3] = center;
    }
    center++;
  }

  const split = new Uint8Array(vertexCount);
  let splits = false;
  for (let vertex = 0; vertex < vertexCount; vertex++)
    if (needsSplit(level, vertex)) {
      split[vertex] = 1;
      splits = true;
    }
  const added = splits
    ? splitVertices(level, faces, center, split, (face) => faceStart[face])
    : [];
  const meshVertices = center + added.length;
  // Positions, normals and indices, four bytes each.
  reserve(4 * (6 * meshVertices + indexCount));

  const points = new Float64Array(3 * meshVertices);
  points.set(level.points);
  if (centers > 0) {
    const point: [number, number, number] = [0, 0, 0];
    let at = 3 * vertexCount;
    for (let face = 0; face < faceCount; face++)
      if (start[face + 1] - start[face] > 4) {
        faceSubdivisionPoint(level, face, point);
        points.set(point, at);
        at += 3;
      }
  }
  added.forEach((vertex, i) => {
    for (let axis = 0; axis < 3; axis++)
      points[3 * (center + i) + axis] = level.points[3 * vertex + axis];
  });
  const positions = Float32Array.from(points);
  if (!positions.every(Number.isFinite))
    rhinoError("Invalid 3DM display mesh attributes.");

  const indices = new Uint32Array(indexCount);
  let at = 0;
  for (let face = 0; face < faces.length; face += 4) {
    indices[at++] = faces[face];
    indices[at++] = faces[face + 1];
    indices[at++] = faces[face + 2];
    if (faces[face + 2] === faces[face + 3]) continue;
    indices[at++] = faces[face + 2];
    indices[at++] = faces[face + 3];
    indices[at++] = faces[face];
  }
  return {
    positions,
    normals: meshNormals(points, faces, meshVertices),
    indices: at === indexCount ? indices : indices.slice(0, at),
  };
}
