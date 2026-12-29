import { Matrix3, Matrix4, Vector3 } from "@fourjs/math";
import {
  GEOMETRY_TRANSFORM_WASM_THRESHOLD,
  runWasmTransformGeometryF32,
} from "@fourjs/wasm-kernels/geometry-transform";
import type { BufferGeometry } from "./buffer-geometry.js";

function directionLength(x: number, y: number, z: number): number {
  const squared = x * x + y * y + z * z;
  return squared > 1e-300 && squared < 1e300
    ? Math.sqrt(squared)
    : Math.hypot(x, y, z);
}

// The SIMD kernel stores its matrices in Float32. Preserve tiny coefficients
// and very large scales until after the final divide in the JS implementation.
function fitsKernelMatrix(elements: Float64Array): boolean {
  for (const value of elements) {
    const magnitude = Math.abs(value);
    if (
      magnitude > 3.4028234663852886e38 ||
      (magnitude !== 0 && magnitude < 2 ** -126)
    )
      return false;
  }
  return true;
}

/** Returns an independent mesh with an affine transform baked into base and absolute morph positions and normals. */
export function transformGeometry(
  source: BufferGeometry,
  matrix: Matrix4,
): BufferGeometry {
  const m = matrix.elements;
  for (let i = 0; i < 16; i++) {
    const v = m[i];
    if (v - v !== 0)
      throw new RangeError("Geometry baking requires a finite affine matrix.");
  }
  if (m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1)
    throw new RangeError("Geometry baking requires a finite affine matrix.");

  const m0 = m[0],
    m1 = m[1],
    m2 = m[2];
  const m4 = m[4],
    m5 = m[5],
    m6 = m[6];
  const m8 = m[8],
    m9 = m[9],
    m10 = m[10];
  const m12 = m[12],
    m13 = m[13],
    m14 = m[14];
  let det =
    m0 * (m5 * m10 - m9 * m6) -
    m4 * (m1 * m10 - m9 * m2) +
    m8 * (m1 * m6 - m5 * m2);

  const hasNormals =
    source.normals ||
    source.normals1 ||
    source.extraMorphTargets?.some((t) => t.normals);
  let normalMatrix: Matrix3 | undefined;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-300) {
    // A cube of a finite scale can overflow or round to zero. Factor the
    // positive column scales out before computing handedness and the inverse.
    const linear = new Matrix4();
    const scales = [
      Math.max(Math.abs(m0), Math.abs(m1), Math.abs(m2)) || 1,
      Math.max(Math.abs(m4), Math.abs(m5), Math.abs(m6)) || 1,
      Math.max(Math.abs(m8), Math.abs(m9), Math.abs(m10)) || 1,
    ];
    for (let col = 0; col < 3; col++)
      for (let row = 0; row < 3; row++) {
        const i = col * 4 + row;
        linear.elements[i] = m[i] / scales[col];
      }
    det = linear.determinant();
    if (hasNormals) {
      normalMatrix = new Matrix3().getNormalMatrix(linear);
      for (let col = 0; col < 3; col++)
        for (let row = 0; row < 3; row++)
          normalMatrix.elements[col * 3 + row] /= scales[col];
    }
  } else if (hasNormals) {
    normalMatrix = new Matrix3().getNormalMatrix(matrix);
  }
  const singular = hasNormals && det === 0;
  const nm = normalMatrix?.elements;
  const useKernel =
    source.vertexCount >= GEOMETRY_TRANSFORM_WASM_THRESHOLD &&
    fitsKernelMatrix(m) &&
    (!nm || fitsKernelMatrix(nm));

  function bakePositions(
    stream: Float32Array | undefined,
    tryKernel = useKernel,
  ): void {
    if (!stream) return;
    const vc = stream.length / 3;
    if (tryKernel) {
      const status = runWasmTransformGeometryF32(
        stream,
        undefined,
        undefined,
        m,
        undefined,
        vc,
        false,
        false,
      );
      if (status === "ok") return;
      // A failed kernel leaves the stream untouched. Recheck in binary64:
      // large intermediate products may cancel to a finite final coordinate.
    }
    const len = stream.length;
    for (let i = 0; i < len; i += 3) {
      const x = stream[i];
      const y = stream[i + 1];
      const z = stream[i + 2];
      stream[i] = m0 * x + m4 * y + m8 * z + m12;
      stream[i + 1] = m1 * x + m5 * y + m9 * z + m13;
      stream[i + 2] = m2 * x + m6 * y + m10 * z + m14;
      const ox = stream[i];
      const oy = stream[i + 1];
      const oz = stream[i + 2];
      if (ox - ox !== 0 || oy - oy !== 0 || oz - oz !== 0) {
        throw new RangeError(
          "Transformed coordinates exceed finite Float32 storage.",
        );
      }
    }
  }

  function bakeNormals(
    stream: Float32Array | undefined,
    rest?: Float32Array,
  ): void {
    if (!stream) return;
    if (singular) {
      stream.fill(0);
      return;
    }
    const n0 = nm![0],
      n1 = nm![1],
      n2 = nm![2];
    const n3 = nm![3],
      n4 = nm![4],
      n5 = nm![5];
    const n6 = nm![6],
      n7 = nm![7],
      n8 = nm![8];
    const len = stream.length;
    if (rest) {
      // One scale per vertex preserves weighted sums across absolute poses.
      for (let i = 0; i < len; i += 3) {
        const rx = rest[i],
          ry = rest[i + 1],
          rz = rest[i + 2];
        const rtx = n0 * rx + n3 * ry + n6 * rz;
        const rty = n1 * rx + n4 * ry + n7 * rz;
        const rtz = n2 * rx + n5 * ry + n8 * rz;
        const length = directionLength(rtx, rty, rtz) || 1;
        const inv = 1 / length;
        const x = stream[i],
          y = stream[i + 1],
          z = stream[i + 2];
        stream[i] = (n0 * x + n3 * y + n6 * z) * inv;
        stream[i + 1] = (n1 * x + n4 * y + n7 * z) * inv;
        stream[i + 2] = (n2 * x + n5 * y + n8 * z) * inv;
        const ox = stream[i];
        const oy = stream[i + 1];
        const oz = stream[i + 2];
        if (ox - ox !== 0 || oy - oy !== 0 || oz - oz !== 0) {
          throw new RangeError(
            "Transformed coordinates exceed finite Float32 storage.",
          );
        }
      }
    } else {
      for (let i = 0; i < len; i += 3) {
        const x = stream[i],
          y = stream[i + 1],
          z = stream[i + 2];
        const tx = n0 * x + n3 * y + n6 * z;
        const ty = n1 * x + n4 * y + n7 * z;
        const tz = n2 * x + n5 * y + n8 * z;
        const length = directionLength(tx, ty, tz);
        const inv = length > 0 ? 1 / length : 0;
        stream[i] = tx * inv;
        stream[i + 1] = ty * inv;
        stream[i + 2] = tz * inv;
        const ox = stream[i];
        const oy = stream[i + 1];
        const oz = stream[i + 2];
        if (ox - ox !== 0 || oy - oy !== 0 || oz - oz !== 0) {
          throw new RangeError(
            "Transformed coordinates exceed finite Float32 storage.",
          );
        }
      }
    }
  }

  // Scale every absolute tangent pose by its transformed rest length so
  // blending commutes with a nonuniform affine transform at partial weights.
  function bakeTangent(stream: Float32Array | undefined): void {
    if (!stream) return;
    const base = source.tangents!;
    const len = stream.length;
    for (let i = 0, j = 0; i < len; i += 3, j += 4) {
      const x = base[j],
        y = base[j + 1],
        z = base[j + 2];
      const bx = m0 * x + m4 * y + m8 * z;
      const by = m1 * x + m5 * y + m9 * z;
      const bz = m2 * x + m6 * y + m10 * z;
      const length = directionLength(bx, by, bz);
      const scale = length === 0 ? 1 : 1 / length;
      const tx = stream[i],
        ty = stream[i + 1],
        tz = stream[i + 2];
      stream[i] = (m0 * tx + m4 * ty + m8 * tz) * scale;
      stream[i + 1] = (m1 * tx + m5 * ty + m9 * tz) * scale;
      stream[i + 2] = (m2 * tx + m6 * ty + m10 * tz) * scale;
    }
  }

  const output = source.clone();
  try {
    const baseVc = output.vertexCount;
    const baseWasm = useKernel
      ? runWasmTransformGeometryF32(
          output.positions,
          output.normals,
          output.tangents,
          m,
          nm,
          baseVc,
          Boolean(singular),
          det < 0,
        )
      : "unavailable";
    if (baseWasm !== "ok") {
      bakePositions(output.positions, false);
      bakeNormals(output.normals);
      const outTangents = output.tangents;
      if (outTangents) {
        const outNormals = output.normals;
        const flipW = det < 0;
        const vc = output.vertexCount;
        for (let v = 0, i = 0, n = 0; v < vc; v++, i += 4, n += 3) {
          const x = outTangents[i],
            y = outTangents[i + 1],
            z = outTangents[i + 2];
          let tx = m0 * x + m4 * y + m8 * z;
          let ty = m1 * x + m5 * y + m9 * z;
          let tz = m2 * x + m6 * y + m10 * z;
          if (outNormals) {
            const nx = outNormals[n],
              ny = outNormals[n + 1],
              nz = outNormals[n + 2];
            const dot = tx * nx + ty * ny + tz * nz;
            tx -= dot * nx;
            ty -= dot * ny;
            tz -= dot * nz;
          }
          const length = directionLength(tx, ty, tz);
          if (length) {
            const inv = 1 / length;
            outTangents[i] = tx * inv;
            outTangents[i + 1] = ty * inv;
            outTangents[i + 2] = tz * inv;
          } else {
            outTangents[i] = 0;
            outTangents[i + 1] = 0;
            outTangents[i + 2] = 0;
          }
          if (flipW) outTangents[i + 3] = -outTangents[i + 3];
        }
      }
    }
    bakeTangent(output.tangents1);
    bakePositions(output.positions1);
    bakeNormals(output.normals1, source.normals);
    for (const target of output.extraMorphTargets ?? []) {
      bakeTangent(target.tangents);
      bakePositions(target.positions);
      bakeNormals(target.normals, source.normals);
    }
    output.markDirty();
    return output;
  } catch (error) {
    output.dispose();
    throw error;
  }
}

/** Centers base vertices around their axis-aligned bounds and applies the same offset to each morph pose. */
export function centerGeometry(source: BufferGeometry): BufferGeometry {
  if (!source.vertexCount) return source.clone();
  const { x, y, z } = source.bounds.center;
  return transformGeometry(source, new Matrix4().makeTranslation(-x, -y, -z));
}

/** Bakes a rotation about the local origin so positive Z points at the target. */
export function orientGeometry(
  source: BufferGeometry,
  target: Vector3,
  up = new Vector3(0, 1, 0),
): BufferGeometry {
  return transformGeometry(
    source,
    new Matrix4().lookAt(target, new Vector3(), up),
  );
}
