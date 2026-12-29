// @fourjs/wasm-kernels/physics-soft — WebAssembly SIMD micro-module for @fourjs/physics-soft.
// Compiled with: asc --optimizeLevel 3 --shrinkLevel 0 --converge --noAssert --runtime stub --enable simd

/** Returns the 16-byte aligned start of the host-managed scratch region. */
export function getScratchBase(): usize {
  return (__heap_base + 15) & ~(<usize>15);
}

// ============================================================================
// 1. Exact F64 PBD Distance-Constraint Projection & Full Step
//    Bit-identical to packages/physics-soft/src/pbd.ts (§33 / RFC 0011).
//    aByteOffPtr / bByteOffPtr store precomputed byte pointers into linear
//    memory (`posPtr + i * 24` when free, `~(posPtr + i * 24)` when pinned).
// ============================================================================

class Constraints {
  @inline
  static projectRangeDirectF64(
    aPtrBuf: usize,
    bPtrBuf: usize,
    lenBuf: usize,
    start: i32,
    end: i32,
    k: f64,
  ): void {
    const halfK = k * 0.5;
    let ap = aPtrBuf + ((<usize>start) << 2);
    let bp = bPtrBuf + ((<usize>start) << 2);
    let lp = lenBuf + ((<usize>start) << 3);

    for (let c = start; c < end; c++) {
      const ia = load<i32>(ap);
      const ib = load<i32>(bp);
      const restLen = load<f64>(lp);
      ap += 4;
      bp += 4;
      lp += 8;

      if ((ia | ib) >= 0) {
        const pa = <usize>ia;
        const pb = <usize>ib;
        const ax = load<f64>(pa);
        const ay = load<f64>(pa + 8);
        const az = load<f64>(pa + 16);
        const bx = load<f64>(pb);
        const by = load<f64>(pb + 8);
        const bz = load<f64>(pb + 16);
        const dx = ax - bx;
        const dy = ay - by;
        const dz = az - bz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < 1e-24) continue;
        const d = Math.sqrt(dSq);
        const s = ((d - restLen) / d) * halfK;
        const sx = dx * s;
        const sy = dy * s;
        const sz = dz * s;
        store<f64>(pa, ax - sx);
        store<f64>(pa + 8, ay - sy);
        store<f64>(pa + 16, az - sz);
        store<f64>(pb, bx + sx);
        store<f64>(pb + 8, by + sy);
        store<f64>(pb + 16, bz + sz);
      } else if (ia < 0) {
        const pa = <usize>~ia;
        const pb = <usize>ib;
        const bx = load<f64>(pb);
        const by = load<f64>(pb + 8);
        const bz = load<f64>(pb + 16);
        const dx = load<f64>(pa) - bx;
        const dy = load<f64>(pa + 8) - by;
        const dz = load<f64>(pa + 16) - bz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < 1e-24) continue;
        const d = Math.sqrt(dSq);
        const s = ((d - restLen) / d) * k;
        store<f64>(pb, bx + dx * s);
        store<f64>(pb + 8, by + dy * s);
        store<f64>(pb + 16, bz + dz * s);
      } else {
        const pa = <usize>ia;
        const pb = <usize>~ib;
        const ax = load<f64>(pa);
        const ay = load<f64>(pa + 8);
        const az = load<f64>(pa + 16);
        const dx = ax - load<f64>(pb);
        const dy = ay - load<f64>(pb + 8);
        const dz = az - load<f64>(pb + 16);
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < 1e-24) continue;
        const d = Math.sqrt(dSq);
        const s = ((d - restLen) / d) * k;
        store<f64>(pa, ax - dx * s);
        store<f64>(pa + 8, ay - dy * s);
        store<f64>(pa + 16, az - dz * s);
      }
    }
  }
}

/** Runs all substeps of a cloth/rope PBD step in-place on resident linear memory. */
export function pbdClothStepDirectF64(
  posPtr: usize,
  prevPtr: usize,
  velPtr: usize,
  invMassPtr: usize,
  aPtrBuf: usize,
  bPtrBuf: usize,
  restLenPtr: usize,
  pinnedPtr: usize,
  pinFromPtr: usize,
  pinToPtr: usize,
  count: i32,
  constraintCount: i32,
  stretchEnd: i32,
  pinCount: i32,
  substeps: i32,
  iterations: i32,
  dt: f64,
  gx: f64,
  gy: f64,
  gz: f64,
  damp: f64,
  stretchK: f64,
  bendK: f64,
): void {
  const h = dt / <f64>substeps;
  const invH = 1.0 / h;
  const gxh = gx * h;
  const gyh = gy * h;
  const gzh = gz * h;
  const posBytes = <usize>count * 24;
  const vH = f64x2.splat(h);
  const vInvH = f64x2.splat(invH);
  const vDamp = f64x2.splat(damp);
  const vGxy = f64x2(gxh, gyh);

  for (let s = 0; s < substeps; s++) {
    const t = <f64>(s + 1) / <f64>substeps;
    memory.copy(prevPtr, posPtr, posBytes);

    if (pinCount == 0) {
      let pp = posPtr;
      let vp = velPtr;
      for (let i = 0; i < count; i++) {
        const vxy = f64x2.mul(f64x2.add(v128.load(vp), vGxy), vDamp);
        const vz = (load<f64>(vp + 16) + gzh) * damp;
        v128.store(vp, vxy);
        store<f64>(vp + 16, vz);
        v128.store(pp, f64x2.add(v128.load(pp), f64x2.mul(vxy, vH)));
        store<f64>(pp + 16, load<f64>(pp + 16) + vz * h);
        pp += 24;
        vp += 24;
      }
    } else {
      let pp = posPtr;
      let vp = velPtr;
      let wp = invMassPtr;
      for (let i = 0; i < count; i++) {
        if (load<f64>(wp) != 0.0) {
          const vxy = f64x2.mul(f64x2.add(v128.load(vp), vGxy), vDamp);
          const vz = (load<f64>(vp + 16) + gzh) * damp;
          v128.store(vp, vxy);
          store<f64>(vp + 16, vz);
          v128.store(pp, f64x2.add(v128.load(pp), f64x2.mul(vxy, vH)));
          store<f64>(pp + 16, load<f64>(pp + 16) + vz * h);
        }
        pp += 24;
        vp += 24;
        wp += 8;
      }
      if (t == 1.0) {
        for (let k = 0; k < pinCount; k++) {
          const pOff =
            posPtr + <usize>load<u32>(pinnedPtr + ((<usize>k) << 2)) * 24;
          const tOff = pinToPtr + <usize>k * 24;
          v128.store(pOff, v128.load(tOff));
          store<f64>(pOff + 16, load<f64>(tOff + 16));
        }
      } else {
        for (let k = 0; k < pinCount; k++) {
          const pOff =
            posPtr + <usize>load<u32>(pinnedPtr + ((<usize>k) << 2)) * 24;
          const kOff = <usize>k * 24;
          const fOff = pinFromPtr + kOff;
          const tOff = pinToPtr + kOff;
          const fx = load<f64>(fOff);
          const fy = load<f64>(fOff + 8);
          const fz = load<f64>(fOff + 16);
          store<f64>(pOff, fx + (load<f64>(tOff) - fx) * t);
          store<f64>(pOff + 8, fy + (load<f64>(tOff + 8) - fy) * t);
          store<f64>(pOff + 16, fz + (load<f64>(tOff + 16) - fz) * t);
        }
      }
    }

    for (let it = 0; it < iterations; it++) {
      if (stretchEnd > 0 && stretchK > 0.0) {
        Constraints.projectRangeDirectF64(
          aPtrBuf,
          bPtrBuf,
          restLenPtr,
          0,
          stretchEnd,
          stretchK,
        );
      }
      if (stretchEnd < constraintCount && bendK > 0.0) {
        Constraints.projectRangeDirectF64(
          aPtrBuf,
          bPtrBuf,
          restLenPtr,
          stretchEnd,
          constraintCount,
          bendK,
        );
      }
    }

    if (pinCount == 0) {
      let pp = posPtr;
      let pr = prevPtr;
      let vp = velPtr;
      for (let i = 0; i < count; i++) {
        v128.store(
          vp,
          f64x2.mul(f64x2.sub(v128.load(pp), v128.load(pr)), vInvH),
        );
        store<f64>(vp + 16, (load<f64>(pp + 16) - load<f64>(pr + 16)) * invH);
        pp += 24;
        pr += 24;
        vp += 24;
      }
    } else {
      let pp = posPtr;
      let pr = prevPtr;
      let vp = velPtr;
      let wp = invMassPtr;
      for (let i = 0; i < count; i++) {
        if (load<f64>(wp) != 0.0) {
          v128.store(
            vp,
            f64x2.mul(f64x2.sub(v128.load(pp), v128.load(pr)), vInvH),
          );
          store<f64>(vp + 16, (load<f64>(pp + 16) - load<f64>(pr + 16)) * invH);
        }
        pp += 24;
        pr += 24;
        vp += 24;
        wp += 8;
      }
    }
  }
}

// ============================================================================
// 2. Indexed Area-Weighted Vertex Normals (F32, fallback (0, 1, 0))
//    Matches packages/physics-soft/src/pbd.ts `computeNormals`.
// ============================================================================

/** Writes area-weighted vertex normals for an indexed triangle mesh. */
export function computeNormalsIndexedF32(
  posPtr: usize,
  idxPtr: usize,
  outPtr: usize,
  vertexCount: i32,
  indexCount: i32,
): void {
  const byteLen = <usize>vertexCount * 12;
  memory.fill(outPtr, 0, byteLen);

  for (let t = 0; t < indexCount; t += 3) {
    const ip = idxPtr + ((<usize>t) << 2);
    const iOff = <usize>load<u32>(ip) * 12;
    const jOff = <usize>load<u32>(ip + 4) * 12;
    const kOff = <usize>load<u32>(ip + 8) * 12;

    const pi = posPtr + iOff;
    const pj = posPtr + jOff;
    const pk = posPtr + kOff;

    const px = load<f32>(pi);
    const py = load<f32>(pi + 4);
    const pz = load<f32>(pi + 8);

    const ux = load<f32>(pj) - px;
    const uy = load<f32>(pj + 4) - py;
    const uz = load<f32>(pj + 8) - pz;

    const vx = load<f32>(pk) - px;
    const vy = load<f32>(pk + 4) - py;
    const vz = load<f32>(pk + 8) - pz;

    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;

    const ni = outPtr + iOff;
    store<f32>(ni, load<f32>(ni) + nx);
    store<f32>(ni + 4, load<f32>(ni + 4) + ny);
    store<f32>(ni + 8, load<f32>(ni + 8) + nz);

    const nj = outPtr + jOff;
    store<f32>(nj, load<f32>(nj) + nx);
    store<f32>(nj + 4, load<f32>(nj + 4) + ny);
    store<f32>(nj + 8, load<f32>(nj + 8) + nz);

    const nk = outPtr + kOff;
    store<f32>(nk, load<f32>(nk) + nx);
    store<f32>(nk + 4, load<f32>(nk + 4) + ny);
    store<f32>(nk + 8, load<f32>(nk + 8) + nz);
  }

  let np = outPtr;
  for (let v = 0; v < vertexCount; v++) {
    const x = load<f32>(np);
    const y = load<f32>(np + 4);
    const z = load<f32>(np + 8);
    const l = Mathf.sqrt(x * x + y * y + z * z);
    if (l > 0.0) {
      const inv = <f32>1.0 / l;
      store<f32>(np, x * inv);
      store<f32>(np + 4, y * inv);
      store<f32>(np + 8, z * inv);
    } else {
      store<f32>(np, 0.0);
      store<f32>(np + 4, 1.0);
      store<f32>(np + 8, 0.0);
    }
    np += 12;
  }
}
