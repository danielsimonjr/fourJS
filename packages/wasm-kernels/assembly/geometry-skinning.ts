// @fourjs/wasm-kernels/geometry-skinning — WebAssembly SIMD micro-module for CpuSkinning.
// Compiled with: asc --optimizeLevel 3 --shrinkLevel 0 --converge --noAssert --runtime stub --enable simd

/** Returns the 16-byte aligned start of the host-managed scratch region. */
export function getScratchBase(): usize {
  return (__heap_base + 15) & ~(<usize>15);
}

/** Applies the joint palette to positions and optional normals and tangents. */
export function batchVertexSkinningF32(
  posPtr: usize,
  normPtr: usize,
  tanPtr: usize,
  jointsPtr: usize,
  weightsPtr: usize,
  palettePtr: usize,
  outPosPtr: usize,
  outNormPtr: usize,
  outTanPtr: usize,
  vertexCount: i32,
  hasNormals: i32,
  hasTangents: i32,
): void {
  let pp = posPtr;
  let np = normPtr;
  let tp = tanPtr;
  let jp = jointsPtr;
  let wp = weightsPtr;
  let opp = outPosPtr;
  let onp = outNormPtr;
  let otp = outTanPtr;

  const needDir = (hasNormals | hasTangents) != 0;

  for (let v = 0; v < vertexCount; v++) {
    const j0 = palettePtr + ((<usize>load<u16>(jp)) << 6);
    const j1 = palettePtr + ((<usize>load<u16>(jp + 2)) << 6);
    const j2 = palettePtr + ((<usize>load<u16>(jp + 4)) << 6);
    const j3 = palettePtr + ((<usize>load<u16>(jp + 6)) << 6);

    const w0 = f32x4.splat(load<f32>(wp));
    const w1 = f32x4.splat(load<f32>(wp + 4));
    const w2 = f32x4.splat(load<f32>(wp + 8));
    const w3 = f32x4.splat(load<f32>(wp + 12));

    const c0 = f32x4.add(
      f32x4.add(f32x4.mul(v128.load(j0), w0), f32x4.mul(v128.load(j1), w1)),
      f32x4.add(f32x4.mul(v128.load(j2), w2), f32x4.mul(v128.load(j3), w3)),
    );
    const c1 = f32x4.add(
      f32x4.add(
        f32x4.mul(v128.load(j0 + 16), w0),
        f32x4.mul(v128.load(j1 + 16), w1),
      ),
      f32x4.add(
        f32x4.mul(v128.load(j2 + 16), w2),
        f32x4.mul(v128.load(j3 + 16), w3),
      ),
    );
    const c2 = f32x4.add(
      f32x4.add(
        f32x4.mul(v128.load(j0 + 32), w0),
        f32x4.mul(v128.load(j1 + 32), w1),
      ),
      f32x4.add(
        f32x4.mul(v128.load(j2 + 32), w2),
        f32x4.mul(v128.load(j3 + 32), w3),
      ),
    );
    const c3 = f32x4.add(
      f32x4.add(
        f32x4.mul(v128.load(j0 + 48), w0),
        f32x4.mul(v128.load(j1 + 48), w1),
      ),
      f32x4.add(
        f32x4.mul(v128.load(j2 + 48), w2),
        f32x4.mul(v128.load(j3 + 48), w3),
      ),
    );

    const px = f32x4.splat(load<f32>(pp));
    const py = f32x4.splat(load<f32>(pp + 4));
    const pz = f32x4.splat(load<f32>(pp + 8));

    const outP = f32x4.add(
      f32x4.add(f32x4.mul(c0, px), f32x4.mul(c1, py)),
      f32x4.add(f32x4.mul(c2, pz), c3),
    );
    store<f32>(opp, f32x4.extract_lane(outP, 0));
    store<f32>(opp + 4, f32x4.extract_lane(outP, 1));
    store<f32>(opp + 8, f32x4.extract_lane(outP, 2));

    if (needDir) {
      // Cofactors and squared lengths can overflow f32 for finite transforms.
      // Keep direction arithmetic in binary64, as in the JS skinning path.
      const m0 = <f64>f32x4.extract_lane(c0, 0);
      const m1 = <f64>f32x4.extract_lane(c0, 1);
      const m2 = <f64>f32x4.extract_lane(c0, 2);

      const m4 = <f64>f32x4.extract_lane(c1, 0);
      const m5 = <f64>f32x4.extract_lane(c1, 1);
      const m6 = <f64>f32x4.extract_lane(c1, 2);

      const m8 = <f64>f32x4.extract_lane(c2, 0);
      const m9 = <f64>f32x4.extract_lane(c2, 1);
      const m10 = <f64>f32x4.extract_lane(c2, 2);

      const ei_fh = m5 * m10 - m9 * m6;
      const di_fg = m1 * m10 - m9 * m2;
      const dh_eg = m1 * m6 - m5 * m2;
      const det = m0 * ei_fh - m4 * di_fg + m8 * dh_eg;

      let outNx: f32 = 0.0;
      let outNy: f32 = 0.0;
      let outNz: f32 = 0.0;

      if (hasNormals != 0) {
        const inv: f64 = det == 0.0 ? 0.0 : 1.0 / det;
        const nx = load<f32>(np);
        const ny = load<f32>(np + 4);
        const nz = load<f32>(np + 8);

        const tx = (ei_fh * nx + -di_fg * ny + dh_eg * nz) * inv;
        const ty =
          ((m8 * m6 - m4 * m10) * nx +
            (m0 * m10 - m8 * m2) * ny +
            (m4 * m2 - m0 * m6) * nz) *
          inv;
        const tz =
          ((m4 * m9 - m8 * m5) * nx +
            (m8 * m1 - m0 * m9) * ny +
            (m0 * m5 - m4 * m1) * nz) *
          inv;

        const len = Math.sqrt(tx * tx + ty * ty + tz * tz);
        const scale: f64 = len == 0.0 ? 0.0 : 1.0 / len;
        outNx = <f32>(tx * scale);
        outNy = <f32>(ty * scale);
        outNz = <f32>(tz * scale);
        store<f32>(onp, outNx);
        store<f32>(onp + 4, outNy);
        store<f32>(onp + 8, outNz);
        np += 12;
        onp += 12;
      }

      if (hasTangents != 0) {
        const sx = load<f32>(tp);
        const sy = load<f32>(tp + 4);
        const sz = load<f32>(tp + 8);
        const sw = load<f32>(tp + 12);

        let tx = m0 * sx + m4 * sy + m8 * sz;
        let ty = m1 * sx + m5 * sy + m9 * sz;
        let tz = m2 * sx + m6 * sy + m10 * sz;

        if (hasNormals != 0) {
          const dot = tx * outNx + ty * outNy + tz * outNz;
          tx -= dot * outNx;
          ty -= dot * outNy;
          tz -= dot * outNz;
        }

        const length = Math.sqrt(tx * tx + ty * ty + tz * tz);
        const invLen: f64 = length > 0.0 ? 1.0 / length : 0.0;
        store<f32>(otp, <f32>(tx * invLen));
        store<f32>(otp + 4, <f32>(ty * invLen));
        store<f32>(otp + 8, <f32>(tz * invLen));
        store<f32>(otp + 12, det < 0.0 ? -sw : sw);
        tp += 16;
        otp += 16;
      }
    }

    pp += 12;
    jp += 8;
    wp += 16;
    opp += 12;
  }
}
