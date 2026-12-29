// @fourjs/wasm-kernels/render — WebAssembly micro-module for @fourjs/render.
// Compiled with: asc --optimizeLevel 3 --shrinkLevel 0 --converge --noAssert --runtime stub --enable simd

/** Returns the 16-byte aligned start of the host-managed scratch region. */
export function getScratchBase(): usize {
  return (__heap_base + 15) & ~(<usize>15);
}

// ============================================================================
// 1. Stable O(N) LSD Radix Sort on Float64 Keys + Uint32 Payload Indices
//    Bit-exact ordering vs `order.sort((a, b) => depth[a] - depth[b])`.
//    Skips constant-byte passes automatically.
//    Scratch layout: 1024 (hist) + count*8 (keysA) + count*8 (keysB) + count*4 (idxB)
// ============================================================================

class SortableKeys {
  @inline
  static float64ToSortableU64(f: f64, descending: i32): u64 {
    // Normalize -0.0 to +0.0 so -0.0 and +0.0 compare equal (preserving stability).
    const norm = f == 0.0 ? 0.0 : f;
    const bits = reinterpret<u64>(norm);
    const mask: u64 = (<u64>((<i64>bits) >> 63)) | 0x8000000000000000;
    const ordered = bits ^ mask;
    return descending != 0 ? ~ordered : ordered;
  }

  @inline
  static float32ToSortableU32(f: f32, descending: i32): u32 {
    const norm = f == 0.0 ? <f32>0.0 : f;
    const bits = reinterpret<u32>(norm);
    const mask: u32 = (<u32>((<i32>bits) >> 31)) | 0x80000000;
    const ordered = bits ^ mask;
    return descending != 0 ? ~ordered : ordered;
  }
}

/** Stably sorts the supplied indices by their double-precision keys. */
export function radixSortF64Indexed(
  keysF64Ptr: usize,
  idxInOutPtr: usize,
  scratchPtr: usize,
  count: i32,
  descending: i32,
): void {
  if (count <= 1) return;

  const histPtr = scratchPtr;
  const keysAPtr = histPtr + 1024;
  const keysBPtr = keysAPtr + ((<usize>count) << 3);
  const idxBPtr = keysBPtr + ((<usize>count) << 3);

  const firstKey = SortableKeys.float64ToSortableU64(
    load<f64>(keysF64Ptr),
    descending,
  );
  store<u64>(keysAPtr, firstKey);
  let diffBits: u64 = 0;
  for (let i = 1; i < count; i++) {
    const off = (<usize>i) << 3;
    const k = SortableKeys.float64ToSortableU64(
      load<f64>(keysF64Ptr + off),
      descending,
    );
    store<u64>(keysAPtr + off, k);
    diffBits |= k ^ firstKey;
  }
  if (diffBits == 0) return;

  let srcK = keysAPtr;
  let srcI = idxInOutPtr;
  let dstK = keysBPtr;
  let dstI = idxBPtr;
  let passesDone = 0;

  for (let pass = 0; pass < 8; pass++) {
    const shift = <u64>(pass << 3);
    if (((diffBits >> shift) & 0xff) == 0) continue;

    memory.fill(histPtr, 0, 1024);
    for (let i = 0; i < count; i++) {
      const bucket = <usize>(
        ((load<u64>(srcK + ((<usize>i) << 3)) >> shift) & 255)
      );
      const hp = histPtr + (bucket << 2);
      store<u32>(hp, load<u32>(hp) + 1);
    }

    let sum: u32 = 0;
    for (let b = 0; b < 256; b++) {
      const hp = histPtr + ((<usize>b) << 2);
      const c = load<u32>(hp);
      store<u32>(hp, sum);
      sum += c;
    }

    for (let i = 0; i < count; i++) {
      const k = load<u64>(srcK + ((<usize>i) << 3));
      const v = load<u32>(srcI + ((<usize>i) << 2));
      const bucket = <usize>((k >> shift) & 255);
      const hp = histPtr + (bucket << 2);
      const pos = load<u32>(hp);
      store<u32>(hp, pos + 1);
      store<u64>(dstK + ((<usize>pos) << 3), k);
      store<u32>(dstI + ((<usize>pos) << 2), v);
    }

    const tmpK = srcK;
    srcK = dstK;
    dstK = tmpK;
    const tmpI = srcI;
    srcI = dstI;
    dstI = tmpI;
    passesDone += 1;
  }

  if ((passesDone & 1) != 0) {
    memory.copy(idxInOutPtr, srcI, (<usize>count) << 2);
  }
}

// ============================================================================
// 2. Stable O(N) LSD Radix Sort on Float32 Keys (returns 0..count-1 permutation)
// ============================================================================

/** Writes a stable index permutation for the single-precision keys. */
export function radixSortFloat32Keys(
  keysF32Ptr: usize,
  outIdxPtr: usize,
  scratchPtr: usize,
  count: i32,
  descending: i32,
): void {
  if (count <= 0) return;
  if (count == 1) {
    store<u32>(outIdxPtr, 0);
    return;
  }
  const histPtr = scratchPtr;
  const keysAPtr = histPtr + 1024;
  const keysBPtr = keysAPtr + ((<usize>count) << 2);
  const idxBPtr = keysBPtr + ((<usize>count) << 2);

  for (let i = 0; i < count; i++) {
    const off = (<usize>i) << 2;
    store<u32>(
      keysAPtr + off,
      SortableKeys.float32ToSortableU32(
        load<f32>(keysF32Ptr + off),
        descending,
      ),
    );
    store<u32>(outIdxPtr + off, <u32>i);
  }

  let srcK = keysAPtr;
  let srcI = outIdxPtr;
  let dstK = keysBPtr;
  let dstI = idxBPtr;

  for (let pass = 0; pass < 4; pass++) {
    const shift = pass << 3;
    memory.fill(histPtr, 0, 1024);
    for (let i = 0; i < count; i++) {
      const bucket = (load<u32>(srcK + ((<usize>i) << 2)) >> shift) & 255;
      const hp = histPtr + ((<usize>bucket) << 2);
      store<u32>(hp, load<u32>(hp) + 1);
    }
    let sum: u32 = 0;
    for (let b = 0; b < 256; b++) {
      const hp = histPtr + ((<usize>b) << 2);
      const c = load<u32>(hp);
      store<u32>(hp, sum);
      sum += c;
    }
    for (let i = 0; i < count; i++) {
      const off = (<usize>i) << 2;
      const k = load<u32>(srcK + off);
      const v = load<u32>(srcI + off);
      const bucket = (k >> shift) & 255;
      const hp = histPtr + ((<usize>bucket) << 2);
      const pos = load<u32>(hp);
      store<u32>(hp, pos + 1);
      const dOff = (<usize>pos) << 2;
      store<u32>(dstK + dOff, k);
      store<u32>(dstI + dOff, v);
    }
    const tmpK = srcK;
    srcK = dstK;
    dstK = tmpK;
    const tmpI = srcI;
    srcI = dstI;
    dstI = tmpI;
  }
}
