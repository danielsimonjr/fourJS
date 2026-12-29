// @fourjs/wasm-kernels/particles — Tree-shakeable WASM SIMD kernel for @fourjs/particles.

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
} from "./particles-binary.js";

/** Raw exports of `assembly/particles.ts`. */
export interface ParticlesWasmExports extends BaseWasmExports {
  particleTurbulenceSampleAllF64(
    posF32Ptr: number,
    outAccF64Ptr: number,
    count: number,
    saltX: number,
    saltY: number,
    saltZ: number,
    frequency: number,
    amplitude: number,
    scrollOffsetX: number,
    scrollOffsetY: number,
    scrollOffsetZ: number,
  ): void;
}

/** Calibrated particle-count threshold where WASM beats Wave-1 deduplicated JS. */
export const PARTICLES_TURBULENCE_WASM_THRESHOLD = 256;

/** Lazy runtime controller for the particles WASM micro-module. */
export const particlesWasmRuntime: DomainWasmRuntime<ParticlesWasmExports> =
  /* @__PURE__ */ createDomainRuntime<ParticlesWasmExports>(
    "particles",
    WASM_BASE64,
    WASM_RAW_BYTES,
    WASM_GZIP_BYTES,
  );

export { isWasmEnabled, setWasmEnabled };
export type { WasmArena };

/**
 * Bit-identical SIMD value-noise curl turbulence batch evaluator (§33).
 * Adds into `outAccumulator` in binary64. Returns `true` if WASM ran, `false` for JS fallback.
 */
export function runWasmParticleTurbulenceSampleAllF64(
  positions: Float32Array,
  outAccumulator: Float64Array,
  count: number,
  saltX: number,
  saltY: number,
  saltZ: number,
  frequency: number,
  amplitude: number,
  scrollOffsetX: number,
  scrollOffsetY: number,
  scrollOffsetZ: number,
): boolean {
  const arena = particlesWasmRuntime.getArena();
  if (arena === null) return false;

  const posBytes = count * 12;
  const accBytes = count * 24;
  if (!arena.ensure(posBytes + accBytes + 48)) return false;

  const posPtr = arena.baseOffset;
  const accPtr = align16(posPtr + posBytes);
  const c3 = count * 3;
  arena.f32.set(positions.subarray(0, c3), posPtr >>> 2);
  arena.f64.set(outAccumulator.subarray(0, c3), accPtr >>> 3);

  arena.exports.particleTurbulenceSampleAllF64(
    posPtr,
    accPtr,
    count,
    saltX >>> 0,
    saltY >>> 0,
    saltZ >>> 0,
    frequency,
    amplitude,
    scrollOffsetX,
    scrollOffsetY,
    scrollOffsetZ,
  );

  outAccumulator.set(arena.f64.subarray(accPtr >>> 3, (accPtr >>> 3) + c3));
  return true;
}
