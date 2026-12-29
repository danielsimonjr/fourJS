// @fourjs/wasm-kernels/geometry-transform — WebAssembly SIMD micro-module for transformGeometry.
// Compiled with: asc --optimizeLevel 3 --shrinkLevel 0 --converge --noAssert --runtime stub --enable simd

/** Returns the 16-byte aligned start of the host-managed scratch region. */
export function getScratchBase(): usize {
  return (__heap_base + 15) & ~(<usize>15);
}

export function batchTransformGeometryF32(
  posPtr: usize,
  normPtr: usize,
  tanPtr: usize,
  mat4Ptr: usize,
  mat3Ptr: usize,
  vertexCount: i32,
  hasNormals: i32,
  singularNormals: i32,
  hasTangents: i32,
  flipTangentW: i32,
): i32 {
  const c0 = v128.load(mat4Ptr);
  const c1 = v128.load(mat4Ptr + 16);
  const c2 = v128.load(mat4Ptr + 32);
  const c3 = v128.load(mat4Ptr + 48);
  const zero = f32x4.splat(0.0);

  let nonFiniteMask = i32x4.splat(0);
  let pp = posPtr;
  for (let i = 0; i < vertexCount; i++) {
    const vx = f32x4.splat(load<f32>(pp));
    const vy = f32x4.splat(load<f32>(pp + 4));
    const vz = f32x4.splat(load<f32>(pp + 8));

    const r = f32x4.add(
      f32x4.add(f32x4.mul(c0, vx), f32x4.mul(c1, vy)),
      f32x4.add(f32x4.mul(c2, vz), c3),
    );
    nonFiniteMask = v128.or(nonFiniteMask, f32x4.ne(f32x4.sub(r, r), zero));
    store<f32>(pp, f32x4.extract_lane(r, 0));
    store<f32>(pp + 4, f32x4.extract_lane(r, 1));
    store<f32>(pp + 8, f32x4.extract_lane(r, 2));
    pp += 12;
  }

  if ((i32x4.bitmask(nonFiniteMask) & 7) != 0) {
    return 1;
  }

  if (hasNormals != 0) {
    if (singularNormals != 0) {
      memory.fill(normPtr, 0, <usize>vertexCount * 12);
    } else {
      const n0 = f32x4(
        load<f32>(mat3Ptr),
        load<f32>(mat3Ptr + 4),
        load<f32>(mat3Ptr + 8),
        0.0,
      );
      const n1 = f32x4(
        load<f32>(mat3Ptr + 12),
        load<f32>(mat3Ptr + 16),
        load<f32>(mat3Ptr + 20),
        0.0,
      );
      const n2 = f32x4(
        load<f32>(mat3Ptr + 24),
        load<f32>(mat3Ptr + 28),
        load<f32>(mat3Ptr + 32),
        0.0,
      );

      let np = normPtr;
      for (let i = 0; i < vertexCount; i++) {
        const nx = f32x4.splat(load<f32>(np));
        const ny = f32x4.splat(load<f32>(np + 4));
        const nz = f32x4.splat(load<f32>(np + 8));
        const r = f32x4.add(
          f32x4.add(f32x4.mul(n0, nx), f32x4.mul(n1, ny)),
          f32x4.mul(n2, nz),
        );
        const rx = f32x4.extract_lane(r, 0);
        const ry = f32x4.extract_lane(r, 1);
        const rz = f32x4.extract_lane(r, 2);
        const lenSq = rx * rx + ry * ry + rz * rz;
        const inv: f32 = lenSq > 0.0 ? <f32>1.0 / Mathf.sqrt(lenSq) : <f32>0.0;
        const ox = rx * inv;
        const oy = ry * inv;
        const oz = rz * inv;
        if (ox - ox != 0.0 || oy - oy != 0.0 || oz - oz != 0.0) {
          return 1;
        }
        store<f32>(np, ox);
        store<f32>(np + 4, oy);
        store<f32>(np + 8, oz);
        np += 12;
      }
    }
  }

  if (hasTangents != 0) {
    const m0 = load<f32>(mat4Ptr);
    const m1 = load<f32>(mat4Ptr + 4);
    const m2 = load<f32>(mat4Ptr + 8);
    const m4 = load<f32>(mat4Ptr + 16);
    const m5 = load<f32>(mat4Ptr + 20);
    const m6 = load<f32>(mat4Ptr + 24);
    const m8 = load<f32>(mat4Ptr + 32);
    const m9 = load<f32>(mat4Ptr + 36);
    const m10 = load<f32>(mat4Ptr + 40);

    let tp = tanPtr;
    let np = normPtr;
    for (let i = 0; i < vertexCount; i++) {
      const x = load<f32>(tp);
      const y = load<f32>(tp + 4);
      const z = load<f32>(tp + 8);
      let tx = m0 * x + m4 * y + m8 * z;
      let ty = m1 * x + m5 * y + m9 * z;
      let tz = m2 * x + m6 * y + m10 * z;
      if (hasNormals != 0) {
        const nx = load<f32>(np);
        const ny = load<f32>(np + 4);
        const nz = load<f32>(np + 8);
        const dot = tx * nx + ty * ny + tz * nz;
        tx -= dot * nx;
        ty -= dot * ny;
        tz -= dot * nz;
        np += 12;
      }
      const lenSq = tx * tx + ty * ty + tz * tz;
      let invLen: f32 = 0.0;
      if (lenSq > <f32>1e-36 && lenSq < <f32>1e36) {
        invLen = <f32>1.0 / Mathf.sqrt(lenSq);
      } else {
        const dx = <f64>tx;
        const dy = <f64>ty;
        const dz = <f64>tz;
        const l64 = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (l64 > 0.0) invLen = <f32>(1.0 / l64);
      }
      store<f32>(tp, tx * invLen);
      store<f32>(tp + 4, ty * invLen);
      store<f32>(tp + 8, tz * invLen);
      if (flipTangentW != 0) {
        store<f32>(tp + 12, -load<f32>(tp + 12));
      }
      tp += 16;
    }
  }

  return 0;
}
