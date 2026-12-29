// @fourjs/wasm-kernels/particles — WebAssembly SIMD micro-module for @fourjs/particles.
// Compiled with: asc --optimizeLevel 3 --shrinkLevel 0 --converge --noAssert --runtime stub --enable simd

/** Returns the 16-byte aligned start of the host-managed scratch region. */
export function getScratchBase(): usize {
  return (__heap_base + 15) & ~(<usize>15);
}

// Exact bit-identical hash + trilinear quintic value noise matching packages/particles/src/fields.ts (§33).
const HASH_MUL_X: i32 = 0x27d4eb2d;
const HASH_MUL_Y: i32 = <i32>0x85ebca6b;
const HASH_MUL_Z: i32 = <i32>0xc2b2ae35;
const HASH_MUL_F: i32 = <i32>0x9e3779b1;
const INV_TWO_POW_31: f64 = 1.0 / 2147483648.0; // (u32 / 2^32) * 2 = u32 / 2^31

class Noise {
  @inline
  static fadeF64(t: f64): f64 {
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  }
}

function evalNoiseSimd(
  ixVec: v128,
  iyVec: v128,
  iz0Vec: v128,
  iz1Vec: v128,
  ux: f64,
  uy: f64,
  uz: f64,
  saltVec: v128,
): f64 {
  // 4-wide SIMD hash for z = iz0
  let h0 = i32x4.mul(v128.xor(saltVec, ixVec), i32x4.splat(HASH_MUL_X));
  h0 = v128.xor(h0, i32x4.shr_u(h0, 15));
  h0 = i32x4.mul(v128.xor(h0, iyVec), i32x4.splat(HASH_MUL_Y));
  h0 = v128.xor(h0, i32x4.shr_u(h0, 13));
  h0 = i32x4.mul(v128.xor(h0, iz0Vec), i32x4.splat(HASH_MUL_Z));
  h0 = v128.xor(h0, i32x4.shr_u(h0, 16));
  h0 = i32x4.mul(h0, i32x4.splat(HASH_MUL_F));
  h0 = v128.xor(h0, i32x4.shr_u(h0, 16));

  // 4-wide SIMD hash for z = iz0 + 1
  let h1 = i32x4.mul(v128.xor(saltVec, ixVec), i32x4.splat(HASH_MUL_X));
  h1 = v128.xor(h1, i32x4.shr_u(h1, 15));
  h1 = i32x4.mul(v128.xor(h1, iyVec), i32x4.splat(HASH_MUL_Y));
  h1 = v128.xor(h1, i32x4.shr_u(h1, 13));
  h1 = i32x4.mul(v128.xor(h1, iz1Vec), i32x4.splat(HASH_MUL_Z));
  h1 = v128.xor(h1, i32x4.shr_u(h1, 16));
  h1 = i32x4.mul(h1, i32x4.splat(HASH_MUL_F));
  h1 = v128.xor(h1, i32x4.shr_u(h1, 16));

  const scaleV = f64x2.splat(INV_TWO_POW_31);
  const oneV = f64x2.splat(1.0);
  const lo0 = f64x2.sub(
    f64x2.mul(
      f64x2.convert_low_i32x4_u(i32x4.shuffle(h0, h0, 0, 2, 0, 0)),
      scaleV,
    ),
    oneV,
  );
  const hi0 = f64x2.sub(
    f64x2.mul(
      f64x2.convert_low_i32x4_u(i32x4.shuffle(h0, h0, 1, 3, 0, 0)),
      scaleV,
    ),
    oneV,
  );
  const lo1 = f64x2.sub(
    f64x2.mul(
      f64x2.convert_low_i32x4_u(i32x4.shuffle(h1, h1, 0, 2, 0, 0)),
      scaleV,
    ),
    oneV,
  );
  const hi1 = f64x2.sub(
    f64x2.mul(
      f64x2.convert_low_i32x4_u(i32x4.shuffle(h1, h1, 1, 3, 0, 0)),
      scaleV,
    ),
    oneV,
  );

  const uxV = f64x2.splat(ux);
  const x0 = f64x2.add(lo0, f64x2.mul(f64x2.sub(hi0, lo0), uxV));
  const x1 = f64x2.add(lo1, f64x2.mul(f64x2.sub(hi1, lo1), uxV));

  const yLo = i64x2.shuffle(x0, x1, 0, 2);
  const yHi = i64x2.shuffle(x0, x1, 1, 3);
  const y = f64x2.add(yLo, f64x2.mul(f64x2.sub(yHi, yLo), f64x2.splat(uy)));
  const y0 = f64x2.extract_lane(y, 0);
  const y1 = f64x2.extract_lane(y, 1);
  return y0 + (y1 - y0) * uz;
}

/** Samples turbulence at each particle position and writes three doubles per particle. */
export function particleTurbulenceSampleAllF64(
  posF32Ptr: usize,
  outAccF64Ptr: usize,
  count: i32,
  saltX: u32,
  saltY: u32,
  saltZ: u32,
  frequency: f64,
  amplitude: f64,
  scrollOffsetX: f64,
  scrollOffsetY: f64,
  scrollOffsetZ: f64,
): void {
  const sX = i32x4.splat(<i32>saltX);
  const sY = i32x4.splat(<i32>saltY);
  const sZ = i32x4.splat(<i32>saltZ);
  const step: f64 = 0.5;
  const scale: f64 = amplitude * 0.25;

  let pp = posF32Ptr;
  let op = outAccF64Ptr;
  for (let i = 0; i < count; i++) {
    const sx = (<f64>load<f32>(pp) - scrollOffsetX) * frequency;
    const sy = (<f64>load<f32>(pp + 4) - scrollOffsetY) * frequency;
    const sz = (<f64>load<f32>(pp + 8) - scrollOffsetZ) * frequency;

    const fx0 = Math.floor(sx);
    const fy0 = Math.floor(sy);
    const fz0 = Math.floor(sz);
    const ix0 = <i32>fx0;
    const iy0 = <i32>fy0;
    const iz0 = <i32>fz0;
    const ux0 = Noise.fadeF64(sx - fx0);
    const uy0 = Noise.fadeF64(sy - fy0);
    const uz0 = Noise.fadeF64(sz - fz0);

    const ix0Vec = i32x4(ix0, ix0 + 1, ix0, ix0 + 1);
    const iy0Vec = i32x4(iy0, iy0, iy0 + 1, iy0 + 1);
    const iz0Vec = i32x4.splat(iz0);
    const iz1Vec = i32x4.splat(iz0 + 1);

    const syp = sy + step;
    const fyp = Math.floor(syp);
    const iyp = <i32>fyp;
    const uyp = Noise.fadeF64(syp - fyp);
    const iypVec = i32x4(iyp, iyp, iyp + 1, iyp + 1);
    const nz_yp = evalNoiseSimd(
      ix0Vec,
      iypVec,
      iz0Vec,
      iz1Vec,
      ux0,
      uyp,
      uz0,
      sZ,
    );
    const nx_yp = evalNoiseSimd(
      ix0Vec,
      iypVec,
      iz0Vec,
      iz1Vec,
      ux0,
      uyp,
      uz0,
      sX,
    );

    const sym = sy - step;
    const fym = Math.floor(sym);
    const iym = <i32>fym;
    const uym = Noise.fadeF64(sym - fym);
    const iymVec = i32x4(iym, iym, iym + 1, iym + 1);
    const nz_ym = evalNoiseSimd(
      ix0Vec,
      iymVec,
      iz0Vec,
      iz1Vec,
      ux0,
      uym,
      uz0,
      sZ,
    );
    const nx_ym = evalNoiseSimd(
      ix0Vec,
      iymVec,
      iz0Vec,
      iz1Vec,
      ux0,
      uym,
      uz0,
      sX,
    );

    const szp = sz + step;
    const fzp = Math.floor(szp);
    const izp = <i32>fzp;
    const uzp = Noise.fadeF64(szp - fzp);
    const izp0 = i32x4.splat(izp);
    const izp1 = i32x4.splat(izp + 1);
    const ny_zp = evalNoiseSimd(ix0Vec, iy0Vec, izp0, izp1, ux0, uy0, uzp, sY);
    const nx_zp = evalNoiseSimd(ix0Vec, iy0Vec, izp0, izp1, ux0, uy0, uzp, sX);

    const szm = sz - step;
    const fzm = Math.floor(szm);
    const izm = <i32>fzm;
    const uzm = Noise.fadeF64(szm - fzm);
    const izm0 = i32x4.splat(izm);
    const izm1 = i32x4.splat(izm + 1);
    const ny_zm = evalNoiseSimd(ix0Vec, iy0Vec, izm0, izm1, ux0, uy0, uzm, sY);
    const nx_zm = evalNoiseSimd(ix0Vec, iy0Vec, izm0, izm1, ux0, uy0, uzm, sX);

    const sxp = sx + step;
    const fxp = Math.floor(sxp);
    const ixp = <i32>fxp;
    const uxp = Noise.fadeF64(sxp - fxp);
    const ixpVec = i32x4(ixp, ixp + 1, ixp, ixp + 1);
    const nz_xp = evalNoiseSimd(
      ixpVec,
      iy0Vec,
      iz0Vec,
      iz1Vec,
      uxp,
      uy0,
      uz0,
      sZ,
    );
    const ny_xp = evalNoiseSimd(
      ixpVec,
      iy0Vec,
      iz0Vec,
      iz1Vec,
      uxp,
      uy0,
      uz0,
      sY,
    );

    const sxm = sx - step;
    const fxm = Math.floor(sxm);
    const ixm = <i32>fxm;
    const uxm = Noise.fadeF64(sxm - fxm);
    const ixmVec = i32x4(ixm, ixm + 1, ixm, ixm + 1);
    const nz_xm = evalNoiseSimd(
      ixmVec,
      iy0Vec,
      iz0Vec,
      iz1Vec,
      uxm,
      uy0,
      uz0,
      sZ,
    );
    const ny_xm = evalNoiseSimd(
      ixmVec,
      iy0Vec,
      iz0Vec,
      iz1Vec,
      uxm,
      uy0,
      uz0,
      sY,
    );

    const dzy = nz_yp - nz_ym;
    const dyz = ny_zp - ny_zm;
    const dxz = nx_zp - nx_zm;
    const dzx = nz_xp - nz_xm;
    const dyx = ny_xp - ny_xm;
    const dxy = nx_yp - nx_ym;

    store<f64>(op, load<f64>(op) + scale * (dzy - dyz));
    store<f64>(op + 8, load<f64>(op + 8) + scale * (dxz - dzx));
    store<f64>(op + 16, load<f64>(op + 16) + scale * (dyx - dxy));

    pp += 12;
    op += 24;
  }
}
