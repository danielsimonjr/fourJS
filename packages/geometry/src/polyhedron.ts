import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";

/** Options shared by the regular solid builders. */
export interface SolidGeometryOptions {
  /** Distance from the origin to each generated vertex. Defaults to 1. */
  radius?: number;
  /** Number of extra subdivisions along each triangle edge. Defaults to zero. */
  detail?: number;
}

/** A triangulated base mesh to subdivide and project onto a sphere. */
export interface PolyhedronGeometryOptions extends SolidGeometryOptions {
  /** XYZ triplets relative to the sphere centre. */
  vertices: ArrayLike<number>;
  /** Vertex indices in outward-facing triangle order. */
  indices: ArrayLike<number>;
}

/** Reads a vertex from a packed array. */
function readVertex(
  vertices: ArrayLike<number>,
  index: number,
  target: Vector3,
): void {
  target.set(
    vertices[index * 3],
    vertices[index * 3 + 1],
    vertices[index * 3 + 2],
  );
}

/** Builds an indexless spherical subdivision with flat normals at detail zero and radial normals otherwise. */
export function polyhedronGeometry(
  options: PolyhedronGeometryOptions,
): BufferGeometry {
  const { vertices, indices } = options;
  const radius = requirePositive("radius", options.radius ?? 1);
  const detail = requireSegments("detail", options.detail ?? 0, 0);
  if (vertices.length % 3 !== 0 || indices.length % 3 !== 0)
    throw new RangeError(
      "vertices and indices must contain complete triplets.",
    );
  for (let i = 0; i < vertices.length; i++)
    if (!Number.isFinite(vertices[i]))
      throw new RangeError("vertices must be finite.");
  for (let i = 0; i < indices.length; i++)
    if (
      !Number.isInteger(indices[i]) ||
      indices[i] < 0 ||
      indices[i] >= vertices.length / 3
    )
      throw new RangeError("indices must refer to vertices.");

  const divisions = detail + 1;
  const count = requireVertexCount(indices.length * divisions * divisions);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  const left = new Vector3(),
    right = new Vector3();
  const normal = new Vector3(),
    edge = new Vector3();
  let cursor = 0;

  /** Interpolates one row of the base triangle and projects its points to the unit sphere. */
  function fillRow(row: Vector3[], level: number): void {
    left.copy(a).lerp(c, level / divisions);
    right.copy(b).lerp(c, level / divisions);
    const intervals = divisions - level;
    for (let i = 0; i <= intervals; i++) {
      const point = row[i] ?? (row[i] = new Vector3());
      point.copy(left).lerp(right, intervals === 0 ? 0 : i / intervals);
      point.normalize();
    }
  }

  /** Emits the three independent corners so UV adjustments can vary across the seam and poles. */
  function writeFace(p: Vector3, q: Vector3, r: Vector3): void {
    if (detail === 0)
      normal.copy(q).sub(p).cross(edge.copy(r).sub(p)).normalize();
    const middleU =
      0.5 + Math.atan2(p.z + q.z + r.z, -(p.x + q.x + r.x)) / (2 * Math.PI);
    const firstUV = cursor * 2;
    for (let corner = 0; corner < 3; corner++) {
      const point = corner === 0 ? p : corner === 1 ? q : r;
      const n = detail === 0 ? normal : point;
      const { x, y, z } = point;
      positions[cursor * 3] = x * radius;
      positions[cursor * 3 + 1] = y * radius;
      positions[cursor * 3 + 2] = z * radius;
      normals[cursor * 3] = n.x;
      normals[cursor * 3 + 1] = n.y;
      normals[cursor * 3 + 2] = n.z;
      let u = 0.5 + Math.atan2(z, -x) / (2 * Math.PI);
      if (x === 0 && z === 0) u = middleU;
      else if (u === 1 && middleU < 0.5) u = 0;
      uvs[cursor * 2] = u;
      uvs[cursor * 2 + 1] = 0.5 + Math.atan2(y, Math.hypot(x, z)) / Math.PI;
      cursor++;
    }
    const u0 = uvs[firstUV],
      u1 = uvs[firstUV + 2],
      u2 = uvs[firstUV + 4];
    if (Math.min(u0, u1, u2) < 0.1 && Math.max(u0, u1, u2) > 0.9) {
      for (let i = firstUV; i < firstUV + 6; i += 2)
        if (uvs[i] < 0.2) uvs[i] += 1;
    }
  }

  let current: Vector3[] = [],
    next: Vector3[] = [];
  for (let face = 0; face < indices.length; face += 3) {
    readVertex(vertices, indices[face], a);
    readVertex(vertices, indices[face + 1], b);
    readVertex(vertices, indices[face + 2], c);
    fillRow(current, 0);
    for (let level = 0; level < divisions; level++) {
      fillRow(next, level + 1);
      for (let i = 0; i < divisions - level; i++) {
        writeFace(current[i + 1], next[i], current[i]);
        if (i + 1 < divisions - level)
          writeFace(current[i + 1], next[i + 1], next[i]);
      }
      const previous = current;
      current = next;
      next = previous;
    }
  }
  return new BufferGeometry({ positions, normals, uvs });
}

/*! Base vertex and triangle order from three.js r187.
 * The MIT License
 *
 * Copyright © 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
const phi = (1 + Math.sqrt(5)) / 2;
const invPhi = 1 / phi;

// prettier-ignore
const tetrahedronVertices = [
  1, 1, 1,  -1, -1, 1,  -1, 1, -1,
  1, -1, -1,
];

// prettier-ignore
const tetrahedronIndices = [
  2, 1, 0,  0, 3, 2,  1, 3, 0,
  2, 3, 1,
];

/** Builds a regular tetrahedron centred on the origin. */
export function tetrahedronGeometry(
  options: SolidGeometryOptions = {},
): BufferGeometry {
  return polyhedronGeometry({
    ...options,
    vertices: tetrahedronVertices,
    indices: tetrahedronIndices,
  });
}

// prettier-ignore
const octahedronVertices = [
  1, 0, 0,  -1, 0, 0,  0, 1, 0,
  0, -1, 0,  0, 0, 1,  0, 0, -1,
];

// prettier-ignore
const octahedronIndices = [
  0, 2, 4,  0, 4, 3,  0, 3, 5,
  0, 5, 2,  1, 2, 5,  1, 5, 3,
  1, 3, 4,  1, 4, 2,
];

/** Builds a regular octahedron centred on the origin. */
export function octahedronGeometry(
  options: SolidGeometryOptions = {},
): BufferGeometry {
  return polyhedronGeometry({
    ...options,
    vertices: octahedronVertices,
    indices: octahedronIndices,
  });
}

// prettier-ignore
const icosahedronVertices = [
  -1, phi, 0,  1, phi, 0,  -1, -phi, 0,
  1, -phi, 0,  0, -1, phi,  0, 1, phi,
  0, -1, -phi,  0, 1, -phi,  phi, 0, -1,
  phi, 0, 1,  -phi, 0, -1,  -phi, 0, 1,
];

// prettier-ignore
const icosahedronIndices = [
  0, 11, 5,  0, 5, 1,  0, 1, 7,
  0, 7, 10,  0, 10, 11,  1, 5, 9,
  5, 11, 4,  11, 10, 2,  10, 7, 6,
  7, 1, 8,  3, 9, 4,  3, 4, 2,
  3, 2, 6,  3, 6, 8,  3, 8, 9,
  4, 9, 5,  2, 4, 11,  6, 2, 10,
  8, 6, 7,  9, 8, 1,
];

/** Builds a regular icosahedron centred on the origin. */
export function icosahedronGeometry(
  options: SolidGeometryOptions = {},
): BufferGeometry {
  return polyhedronGeometry({
    ...options,
    vertices: icosahedronVertices,
    indices: icosahedronIndices,
  });
}

// prettier-ignore
const dodecahedronVertices = [
  -1, -1, -1,  -1, -1, 1,  -1, 1, -1,
  -1, 1, 1,  1, -1, -1,  1, -1, 1,
  1, 1, -1,  1, 1, 1,  0, -invPhi, -phi,
  0, -invPhi, phi,  0, invPhi, -phi,  0, invPhi, phi,
  -invPhi, -phi, 0,  -invPhi, phi, 0,  invPhi, -phi, 0,
  invPhi, phi, 0,  -phi, 0, -invPhi,  phi, 0, -invPhi,
  -phi, 0, invPhi,  phi, 0, invPhi,
];

// prettier-ignore
const dodecahedronIndices = [
  3, 11, 7,  3, 7, 15,  3, 15, 13,
  7, 19, 17,  7, 17, 6,  7, 6, 15,
  17, 4, 8,  17, 8, 10,  17, 10, 6,
  8, 0, 16,  8, 16, 2,  8, 2, 10,
  0, 12, 1,  0, 1, 18,  0, 18, 16,
  6, 10, 2,  6, 2, 13,  6, 13, 15,
  2, 16, 18,  2, 18, 3,  2, 3, 13,
  18, 1, 9,  18, 9, 11,  18, 11, 3,
  4, 14, 12,  4, 12, 0,  4, 0, 8,
  11, 9, 5,  11, 5, 19,  11, 19, 7,
  19, 5, 14,  19, 14, 4,  19, 4, 17,
  1, 12, 14,  1, 14, 5,  1, 5, 9,
];

/** Builds a regular dodecahedron centred on the origin. */
export function dodecahedronGeometry(
  options: SolidGeometryOptions = {},
): BufferGeometry {
  return polyhedronGeometry({
    ...options,
    vertices: dodecahedronVertices,
    indices: dodecahedronIndices,
  });
}
