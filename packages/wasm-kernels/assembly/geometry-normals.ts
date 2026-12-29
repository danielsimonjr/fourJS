// @fourjs/wasm-kernels/geometry-normals — WebAssembly micro-module for BufferGeometry.computeVertexNormals.
// Compiled with: asc --optimizeLevel 3 --shrinkLevel 0 --converge --noAssert --runtime stub --enable simd

/** Returns the 16-byte aligned start of the host-managed scratch region. */
export function getScratchBase(): usize {
  return (__heap_base + 15) & ~(<usize>15);
}

/** Accumulates face normals in double precision and writes normalized vertex normals. */
export function computeVertexNormalsF64Acc(
  posPtr: usize,
  idxPtr: usize,
  accF64Ptr: usize,
  outNormPtr: usize,
  vertexCount: i32,
  drawCount: i32,
  indexMode: i32, // 0 = non-indexed, 1 = u16 indexed, 2 = u32 indexed
): void {
  if (indexMode == 2) {
    memory.fill(accF64Ptr, 0, <usize>vertexCount * 24);
    for (let t = 0; t < drawCount; t += 3) {
      const ip = idxPtr + ((<usize>t) << 2);
      const ia = <usize>load<u32>(ip);
      const ib = <usize>load<u32>(ip + 4);
      const ic = <usize>load<u32>(ip + 8);

      const pa = posPtr + ia * 12;
      const pb = posPtr + ib * 12;
      const pc = posPtr + ic * 12;

      const bx = <f64>load<f32>(pb);
      const by = <f64>load<f32>(pb + 4);
      const bz = <f64>load<f32>(pb + 8);

      const cbx = <f64>load<f32>(pc) - bx;
      const cby = <f64>load<f32>(pc + 4) - by;
      const cbz = <f64>load<f32>(pc + 8) - bz;

      const abx = <f64>load<f32>(pa) - bx;
      const aby = <f64>load<f32>(pa + 4) - by;
      const abz = <f64>load<f32>(pa + 8) - bz;

      const nx = cby * abz - cbz * aby;
      const ny = cbz * abx - cbx * abz;
      const nz = cbx * aby - cby * abx;

      const aa = accF64Ptr + ia * 24;
      store<f64>(aa, load<f64>(aa) + nx);
      store<f64>(aa + 8, load<f64>(aa + 8) + ny);
      store<f64>(aa + 16, load<f64>(aa + 16) + nz);

      const ab = accF64Ptr + ib * 24;
      store<f64>(ab, load<f64>(ab) + nx);
      store<f64>(ab + 8, load<f64>(ab + 8) + ny);
      store<f64>(ab + 16, load<f64>(ab + 16) + nz);

      const ac = accF64Ptr + ic * 24;
      store<f64>(ac, load<f64>(ac) + nx);
      store<f64>(ac + 8, load<f64>(ac + 8) + ny);
      store<f64>(ac + 16, load<f64>(ac + 16) + nz);
    }
  } else if (indexMode == 1) {
    memory.fill(accF64Ptr, 0, <usize>vertexCount * 24);
    for (let t = 0; t < drawCount; t += 3) {
      const ip = idxPtr + ((<usize>t) << 1);
      const ia = <usize>load<u16>(ip);
      const ib = <usize>load<u16>(ip + 2);
      const ic = <usize>load<u16>(ip + 4);

      const pa = posPtr + ia * 12;
      const pb = posPtr + ib * 12;
      const pc = posPtr + ic * 12;

      const bx = <f64>load<f32>(pb);
      const by = <f64>load<f32>(pb + 4);
      const bz = <f64>load<f32>(pb + 8);

      const cbx = <f64>load<f32>(pc) - bx;
      const cby = <f64>load<f32>(pc + 4) - by;
      const cbz = <f64>load<f32>(pc + 8) - bz;

      const abx = <f64>load<f32>(pa) - bx;
      const aby = <f64>load<f32>(pa + 4) - by;
      const abz = <f64>load<f32>(pa + 8) - bz;

      const nx = cby * abz - cbz * aby;
      const ny = cbz * abx - cbx * abz;
      const nz = cbx * aby - cby * abx;

      const aa = accF64Ptr + ia * 24;
      store<f64>(aa, load<f64>(aa) + nx);
      store<f64>(aa + 8, load<f64>(aa + 8) + ny);
      store<f64>(aa + 16, load<f64>(aa + 16) + nz);

      const ab = accF64Ptr + ib * 24;
      store<f64>(ab, load<f64>(ab) + nx);
      store<f64>(ab + 8, load<f64>(ab + 8) + ny);
      store<f64>(ab + 16, load<f64>(ab + 16) + nz);

      const ac = accF64Ptr + ic * 24;
      store<f64>(ac, load<f64>(ac) + nx);
      store<f64>(ac + 8, load<f64>(ac + 8) + ny);
      store<f64>(ac + 16, load<f64>(ac + 16) + nz);
    }
  } else {
    let pp = posPtr;
    let np = outNormPtr;
    const triVerts = drawCount - (drawCount % 3);
    for (let v = 0; v < triVerts; v += 3) {
      const bx = <f64>load<f32>(pp + 12);
      const by = <f64>load<f32>(pp + 16);
      const bz = <f64>load<f32>(pp + 20);

      const cbx = <f64>load<f32>(pp + 24) - bx;
      const cby = <f64>load<f32>(pp + 28) - by;
      const cbz = <f64>load<f32>(pp + 32) - bz;

      const abx = <f64>load<f32>(pp) - bx;
      const aby = <f64>load<f32>(pp + 4) - by;
      const abz = <f64>load<f32>(pp + 8) - bz;

      const x = cby * abz - cbz * aby;
      const y = cbz * abx - cbx * abz;
      const z = cbx * aby - cby * abx;

      const lenSq = x * x + y * y + z * z;
      let nx: f32 = 0.0;
      let ny: f32 = 0.0;
      let nz: f32 = 0.0;
      if (lenSq > 1e-300 && lenSq < 1e300) {
        const inv = 1.0 / Math.sqrt(lenSq);
        nx = <f32>(x * inv);
        ny = <f32>(y * inv);
        nz = <f32>(z * inv);
      } else {
        const ax = Math.abs(x);
        const ay = Math.abs(y);
        const az = Math.abs(z);
        const m = ax > ay ? (ax > az ? ax : az) : ay > az ? ay : az;
        if (m > 0.0) {
          const sx = x / m;
          const sy = y / m;
          const sz = z / m;
          const inv = 1.0 / Math.sqrt(sx * sx + sy * sy + sz * sz);
          nx = <f32>(sx * inv);
          ny = <f32>(sy * inv);
          nz = <f32>(sz * inv);
        }
      }

      store<f32>(np, nx);
      store<f32>(np + 4, ny);
      store<f32>(np + 8, nz);
      store<f32>(np + 12, nx);
      store<f32>(np + 16, ny);
      store<f32>(np + 20, nz);
      store<f32>(np + 24, nx);
      store<f32>(np + 28, ny);
      store<f32>(np + 32, nz);

      pp += 36;
      np += 36;
    }
    return;
  }

  let ap = accF64Ptr;
  let np = outNormPtr;
  for (let v = 0; v < vertexCount; v++) {
    const x = load<f64>(ap);
    const y = load<f64>(ap + 8);
    const z = load<f64>(ap + 16);
    const lenSq = x * x + y * y + z * z;
    if (lenSq > 1e-300 && lenSq < 1e300) {
      const inv = 1.0 / Math.sqrt(lenSq);
      store<f32>(np, <f32>(x * inv));
      store<f32>(np + 4, <f32>(y * inv));
      store<f32>(np + 8, <f32>(z * inv));
    } else {
      const ax = Math.abs(x);
      const ay = Math.abs(y);
      const az = Math.abs(z);
      const m = ax > ay ? (ax > az ? ax : az) : ay > az ? ay : az;
      if (m > 0.0) {
        const sx = x / m;
        const sy = y / m;
        const sz = z / m;
        const inv = 1.0 / Math.sqrt(sx * sx + sy * sy + sz * sz);
        store<f32>(np, <f32>(sx * inv));
        store<f32>(np + 4, <f32>(sy * inv));
        store<f32>(np + 8, <f32>(sz * inv));
      } else {
        store<f32>(np, 0.0);
        store<f32>(np + 4, 0.0);
        store<f32>(np + 8, 0.0);
      }
    }
    ap += 24;
    np += 12;
  }
}
