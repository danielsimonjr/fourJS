import { BufferGeometry } from "./buffer-geometry.js";
import type { SphereGeometryOptions } from "./primitives-3d.js";
import {
  createIndices,
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";

/** Angular bounds in radians for an open spherical surface. */
export interface SpherePatchGeometryOptions extends SphereGeometryOptions {
  /** Starting longitude, measured from −X toward +Z. Defaults to zero. */
  phiStart?: number;
  /** Longitude swept by the patch. Defaults to one full turn. */
  phiLength?: number;
  /** Starting polar angle measured down from +Y. Defaults to zero. */
  thetaStart?: number;
  /** Polar angle swept by the patch. Defaults to π. */
  thetaLength?: number;
}

/** Builds the r187 UV sphere chart, omitting collapsed pole faces and shifting pole UVs half a column. */
export function spherePatchGeometry(
  options: SpherePatchGeometryOptions = {},
): BufferGeometry {
  const radius = requirePositive("radius", options.radius ?? 1);
  const width = requireSegments(
    "widthSegments",
    options.widthSegments ?? 32,
    3,
  );
  const height = requireSegments(
    "heightSegments",
    options.heightSegments ?? 16,
    2,
  );
  const phiStart = options.phiStart ?? 0,
    phiLength = options.phiLength ?? 2 * Math.PI;
  const thetaStart = options.thetaStart ?? 0,
    thetaLength = options.thetaLength ?? Math.PI;
  if (
    ![
      phiStart,
      phiLength,
      thetaStart,
      thetaLength,
      phiStart + phiLength,
      thetaStart + thetaLength,
    ].every(Number.isFinite)
  )
    throw new RangeError("Sphere angular bounds must be finite.");
  const thetaEnd = Math.min(thetaStart + thetaLength, Math.PI);
  const stride = width + 1,
    count = requireVertexCount(stride * (height + 1));
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    uvs = new Float32Array(count * 2);
  // Match the reference's endpoint tests even on deliberately reversed or extended sweeps.
  const northFace = thetaStart > 0,
    southFace = thetaEnd < Math.PI;
  const indices = createIndices(
    3 * width * (2 * height - Number(!northFace) - Number(!southFace)),
    count,
  );
  let next = 0;
  for (let row = 0; row <= height; row++) {
    const v = row / height,
      polar = thetaStart + v * thetaLength;
    const ny = Math.cos(polar),
      ring = Math.sqrt(Math.max(0, 1 - ny * ny));
    const uOffset =
      row === 0 && thetaStart === 0
        ? 0.5 / width
        : row === height && thetaEnd === Math.PI
          ? -0.5 / width
          : 0;
    for (let column = 0; column <= width; column++) {
      const u = column / width,
        phi = phiStart + u * phiLength;
      const x = -ring * Math.cos(phi),
        z = ring * Math.sin(phi);
      const i = row * stride + column;
      positions[3 * i] = radius * x;
      positions[3 * i + 1] = radius * ny;
      positions[3 * i + 2] = radius * z;
      normals[3 * i] = x;
      normals[3 * i + 1] = ny;
      normals[3 * i + 2] = z;
      uvs[2 * i] = u + uOffset;
      uvs[2 * i + 1] = 1 - v;
      if (row === height || column === width) continue;
      if (row !== 0 || northFace) {
        indices[next++] = i + 1;
        indices[next++] = i;
        indices[next++] = i + stride + 1;
      }
      if (row !== height - 1 || southFace) {
        indices[next++] = i;
        indices[next++] = i + stride;
        indices[next++] = i + stride + 1;
      }
    }
  }
  return new BufferGeometry({ positions, normals, uvs, indices });
}
