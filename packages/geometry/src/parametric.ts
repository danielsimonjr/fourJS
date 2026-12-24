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
    for (let col = 0; col <= slices; col++) {
      const u = col / slices;
      const stepU = u < epsilon ? epsilon : -epsilon;
      const i = row * stride + col;
      sample(u, v, point);
      point.toArray(positions, 3 * i);
      sample(u + stepU, v, du);
      sample(u, v + stepV, dv);
      du.sub(point);
      dv.sub(point);
      du.cross(dv).normalize();
      if (stepU < 0 !== stepV < 0) du.multiplyScalar(-1);
      du.toArray(normals, 3 * i);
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
