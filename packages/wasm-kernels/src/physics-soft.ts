// @fourjs/wasm-kernels/physics-soft — Tree-shakeable WASM SIMD kernels for @fourjs/physics-soft.

import {
  align16,
  createDomainRuntime,
  isWasmEnabled,
  setWasmEnabled,
  type BaseWasmExports,
  type DomainWasmRuntime,
  type WasmArena,
} from "./arena.js";
import {
  WASM_BASE64,
  WASM_GZIP_BYTES,
  WASM_RAW_BYTES,
} from "./physics-soft-binary.js";

/** Raw exports of `assembly/physics-soft.ts`. */
export interface PhysicsSoftWasmExports extends BaseWasmExports {
  pbdClothStepDirectF64(
    posPtr: number,
    prevPtr: number,
    velPtr: number,
    invMassPtr: number,
    aPtrBuf: number,
    bPtrBuf: number,
    restLenPtr: number,
    pinnedPtr: number,
    pinFromPtr: number,
    pinToPtr: number,
    count: number,
    constraintCount: number,
    stretchEnd: number,
    pinCount: number,
    substeps: number,
    iterations: number,
    dt: number,
    gx: number,
    gy: number,
    gz: number,
    damp: number,
    stretchK: number,
    bendK: number,
  ): void;

  computeNormalsIndexedF32(
    posPtr: number,
    idxPtr: number,
    outPtr: number,
    vertexCount: number,
    indexCount: number,
  ): void;
}

/** Calibrated thresholds where WASM beats or matches Wave-1 JS. */
export const PBD_SOLVER_WASM_THRESHOLD = 256;
export const SOFT_NORMALS_WASM_THRESHOLD = 256;

/** Lazy runtime controller for the physics-soft WASM micro-module. */
export const physicsSoftWasmRuntime: DomainWasmRuntime<PhysicsSoftWasmExports> =
  /* @__PURE__ */ createDomainRuntime<PhysicsSoftWasmExports>(
    "physics-soft",
    WASM_BASE64,
    WASM_RAW_BYTES,
    WASM_GZIP_BYTES,
  );

export { isWasmEnabled, setWasmEnabled };
export type { WasmArena };

/**
 * Dedicated zero-copy WASM linear-memory backing for a single `PbdSolver`.
 * The instance's memory is sized once at construction and never grows, so
 * all returned TypedArray views stay permanently attached and directly
 * readable/writable from both JS and WASM with zero per-step copying.
 */
export interface ResidentPbdWasmState {
  readonly positions: Float64Array;
  readonly previous: Float64Array;
  readonly velocities: Float64Array;
  readonly inverseMasses: Float64Array;
  readonly pinFrom: Float64Array;
  readonly pinTo: Float64Array;
  step(
    substeps: number,
    iterations: number,
    dt: number,
    gx: number,
    gy: number,
    gz: number,
    damp: number,
    stretchK: number,
    bendK: number,
  ): void;
}

/**
 * Allocates a dedicated resident WASM instance for one `PbdSolver`.
 * Returns `null` if WASM is disabled or unavailable (caller uses regular JS arrays).
 */
export function createResidentPbdWasmState(
  count: number,
  a3: Int32Array,
  b3: Int32Array,
  activeLen: Float64Array,
  stretchEnd: number,
  pinned: Uint32Array,
): ResidentPbdWasmState | null {
  const exports = physicsSoftWasmRuntime.createDedicatedInstance();
  if (exports === null) return null;

  const constraintCount = a3.length;
  const pinCount = pinned.length;
  const baseOffset = exports.getScratchBase() >>> 0;

  const v3Bytes = count * 24;
  const wBytes = count * 8;
  const cIdxBytes = constraintCount * 4;
  const cLenBytes = constraintCount * 8;
  const pinIdxBytes = pinCount * 4;
  const pinVecBytes = pinCount * 24;

  // Check the byte count before 32-bit pointer alignment can wrap around.
  if (
    baseOffset +
      3 * v3Bytes +
      wBytes +
      2 * cIdxBytes +
      cLenBytes +
      pinIdxBytes +
      2 * pinVecBytes >
    16384 * 65536
  )
    return null;

  const posPtr = baseOffset;
  const prevPtr = align16(posPtr + v3Bytes);
  const velPtr = align16(prevPtr + v3Bytes);
  const wPtr = align16(velPtr + v3Bytes);
  const aPtrBuf = align16(wPtr + wBytes);
  const bPtrBuf = align16(aPtrBuf + cIdxBytes);
  const lenPtr = align16(bPtrBuf + cIdxBytes);
  const pinnedPtr = align16(lenPtr + cLenBytes);
  const pinFromPtr = align16(pinnedPtr + pinIdxBytes);
  const pinToPtr = align16(pinFromPtr + pinVecBytes);
  const totalNeeded = align16(pinToPtr + pinVecBytes + 64);

  const memory = exports.memory;
  const currentBytes = memory.buffer.byteLength;
  if (totalNeeded > currentBytes) {
    const pagesNeeded = (totalNeeded - currentBytes + 65535) >>> 16;
    try {
      memory.grow(pagesNeeded);
    } catch {
      return null;
    }
  }

  const buf = memory.buffer;
  const positions = new Float64Array(buf, posPtr, count * 3);
  const previous = new Float64Array(buf, prevPtr, count * 3);
  const velocities = new Float64Array(buf, velPtr, count * 3);
  const inverseMasses = new Float64Array(buf, wPtr, count);
  const pinFrom = new Float64Array(buf, pinFromPtr, pinCount * 3);
  const pinTo = new Float64Array(buf, pinToPtr, pinCount * 3);

  // Pre-encode direct linear-memory byte pointers into aPtrBuf / bPtrBuf:
  // free endpoint: posPtr + (ia * 8); pinned endpoint: ~(posPtr + (~ia * 8)).
  const aView = new Int32Array(buf, aPtrBuf, constraintCount);
  const bView = new Int32Array(buf, bPtrBuf, constraintCount);
  for (let c = 0; c < constraintCount; c += 1) {
    const ia = a3[c];
    const ib = b3[c];
    aView[c] = ia >= 0 ? posPtr + ia * 8 : ~(posPtr + ~ia * 8);
    bView[c] = ib >= 0 ? posPtr + ib * 8 : ~(posPtr + ~ib * 8);
  }
  new Float64Array(buf, lenPtr, constraintCount).set(activeLen);
  if (pinCount > 0) {
    new Uint32Array(buf, pinnedPtr, pinCount).set(pinned);
  }

  return {
    positions,
    previous,
    velocities,
    inverseMasses,
    pinFrom,
    pinTo,
    step(substeps, iterations, dt, gx, gy, gz, damp, stretchK, bendK): void {
      exports.pbdClothStepDirectF64(
        posPtr,
        prevPtr,
        velPtr,
        wPtr,
        aPtrBuf,
        bPtrBuf,
        lenPtr,
        pinnedPtr,
        pinFromPtr,
        pinToPtr,
        count,
        constraintCount,
        stretchEnd,
        pinCount,
        substeps,
        iterations,
        dt,
        gx,
        gy,
        gz,
        damp,
        stretchK,
        bendK,
      );
    },
  };
}

/**
 * Runs indexed area-weighted vertex normal computation (fallback `(0, 1, 0)`) in WASM.
 * Returns `true` if WASM executed, `false` to run JS fallback.
 */
export function runWasmSoftComputeNormalsF32(
  positions: Float32Array,
  indices: ArrayLike<number>,
  outNormals: Float32Array,
): boolean {
  const arena = physicsSoftWasmRuntime.getArena();
  if (arena === null) return false;

  const vertexCount = positions.length / 3;
  const indexCount = indices.length;
  const posBytes = positions.byteLength;
  const idxBytes = indexCount * 4;
  if (!arena.ensure(posBytes * 2 + idxBytes + 64)) return false;

  const posPtr = arena.baseOffset;
  const idxPtr = align16(posPtr + posBytes);
  const outPtr = align16(idxPtr + idxBytes);

  arena.f32.set(positions, posPtr >>> 2);
  const idxOff = idxPtr >>> 2;
  if (indices instanceof Uint32Array) {
    arena.u32.set(indices, idxOff);
  } else {
    const u32 = arena.u32;
    for (let i = 0; i < indexCount; i += 1) u32[idxOff + i] = indices[i];
  }

  arena.exports.computeNormalsIndexedF32(
    posPtr,
    idxPtr,
    outPtr,
    vertexCount,
    indexCount,
  );

  outNormals.set(
    arena.f32.subarray(outPtr >>> 2, (outPtr >>> 2) + positions.length),
  );
  return true;
}
