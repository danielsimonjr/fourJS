import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";

/** Builds an indexed mesh from positions sampled on the unit UV square.
 * The callback writes its result to the supplied vector. Increasing U then V
 * determines front-face winding. Normals use one-sided parameter derivatives.
 */
export function parametricGeometry(
  sample: (u: number, v: number, out: Vector3) => void = (u, v, out) => {
    out.set(u, v, Math.cos(u) * Math.sin(v));
  },
  slices = 8,
  stacks = 8,
): BufferGeometry {
  requireSegments("slices", slices, 1);
  requireSegments("stacks", stacks, 1);
  const stride = slices + 1;
  const count = requireVertexCount(stride * (stacks + 1));
  const positions = new Float32Array(3 * count);
  const normals = new Float32Array(3 * count);
  const uvs = new Float32Array(2 * count);
  const indices = createIndices(6 * slices * stacks, count);
  const point = new Vector3(),
    du = new Vector3(),
    dv = new Vector3();
  const epsilon = 1e-5;
  let face = 0;
  for (let row = 0; row <= stacks; row++) {
    const v = row / stacks;
    const stepV = v < epsilon ? epsilon : -epsilon;
    const vNeg = stepV < 0;
    const rowBase = row * stride;
    for (let col = 0; col <= slices; col++) {
      const u = col / slices;
      const stepU = u < epsilon ? epsilon : -epsilon;
      const i = rowBase + col;
      const p3 = i * 3;
      sample(u, v, point);
      const px = point.x;
      const py = point.y;
      const pz = point.z;
      positions[p3] = px;
      positions[p3 + 1] = py;
      positions[p3 + 2] = pz;
      sample(u + stepU, v, du);
      sample(u, v + stepV, dv);
      const dux = du.x - px;
      const duy = du.y - py;
      const duz = du.z - pz;
      const dvx = dv.x - px;
      const dvy = dv.y - py;
      const dvz = dv.z - pz;
      let nx = duy * dvz - duz * dvy;
      let ny = duz * dvx - dux * dvz;
      let nz = dux * dvy - duy * dvx;
      const lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq > 0) {
        const inv = (stepU < 0 !== vNeg ? -1 : 1) / Math.sqrt(lenSq);
        nx *= inv;
        ny *= inv;
        nz *= inv;
      }
      normals[p3] = nx;
      normals[p3 + 1] = ny;
      normals[p3 + 2] = nz;
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
      if (col < slices && row < stacks) {
        indices[face++] = i;
        indices[face++] = i + 1;
        indices[face++] = i + stride;
        indices[face++] = i + 1;
        indices[face++] = i + stride + 1;
        indices[face++] = i + stride;
      }
    }
  }
  return new BufferGeometry({ positions, normals, uvs, indices });
}
