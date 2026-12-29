import { afterEach, describe, expect, it } from "vitest";

import {
  align16,
  createResidentPbdWasmState,
  decodeBase64Wasm,
  geometryNormalsWasmRuntime,
  geometrySkinningWasmRuntime,
  geometryTransformWasmRuntime,
  getWasmModuleSizes,
  initWasmKernels,
  isWasmEnabled,
  isWasmReady,
  particlesWasmRuntime,
  physicsSoftWasmRuntime,
  renderWasmRuntime,
  runWasmComputeVertexNormals,
  runWasmParticleTurbulenceSampleAllF64,
  runWasmRadixSortF64Indexed,
  runWasmRadixSortFloat32Keys,
  runWasmSoftComputeNormalsF32,
  runWasmTransformGeometryF32,
  runWasmVertexSkinningF32,
  setWasmEnabled,
  tryInitWasmSync,
} from "../src/index.js";

afterEach(() => {
  setWasmEnabled(true);
});

describe("@fourjs/wasm-kernels micro-modules", () => {
  it("compiles all four per-domain micro-modules under 4 KiB raw and passes sync + async init", async () => {
    expect(align16(0)).toBe(0);
    expect(align16(1)).toBe(16);
    expect(align16(16)).toBe(16);
    expect(decodeBase64Wasm("AA==")).toEqual(new Uint8Array([0]));
    expect(decodeBase64Wasm("AAA=")).toEqual(new Uint8Array([0, 0]));

    expect(tryInitWasmSync()).toBe(true);
    expect(await initWasmKernels()).toBe(true);
    expect(isWasmReady()).toBe(true);

    const sizes = getWasmModuleSizes();
    expect(sizes).toHaveLength(6);
    for (const info of sizes) {
      expect(info.ready).toBe(true);
      expect(info.rawBytes).toBeGreaterThan(200);
      expect(info.rawBytes).toBeLessThan(4096);
      expect(info.gzipBytes).toBeLessThan(2048);
      expect(info.linearMemoryBytes).toBeGreaterThanOrEqual(65536);
    }

    for (const rt of [
      geometrySkinningWasmRuntime,
      geometryTransformWasmRuntime,
      geometryNormalsWasmRuntime,
      particlesWasmRuntime,
      physicsSoftWasmRuntime,
      renderWasmRuntime,
    ]) {
      expect(rt.getInitError()).toBeNull();
      expect(WebAssembly.validate(rt.decodeBinary())).toBe(true);
    }
  });

  it("honors setWasmEnabled(false) across every domain dispatcher", () => {
    setWasmEnabled(false);
    expect(isWasmEnabled()).toBe(false);
    expect(isWasmReady()).toBe(false);

    expect(
      runWasmVertexSkinningF32(
        new Float32Array(3),
        undefined,
        undefined,
        new Uint16Array(4),
        new Float32Array(4),
        new Float32Array(16),
        new Float32Array(3),
        undefined,
        undefined,
        1,
      ),
    ).toBe(false);
    expect(
      runWasmTransformGeometryF32(
        new Float32Array(3),
        undefined,
        undefined,
        new Float32Array(16),
        undefined,
        1,
        false,
        false,
      ),
    ).toBe("unavailable");
    expect(
      runWasmComputeVertexNormals(
        new Float32Array(9),
        undefined,
        new Float32Array(9),
        3,
        3,
      ),
    ).toBe(false);
    expect(
      runWasmParticleTurbulenceSampleAllF64(
        new Float32Array(3),
        new Float64Array(3),
        1,
        1,
        2,
        3,
        1,
        1,
        0,
        0,
        0,
      ),
    ).toBe(false);
    expect(
      createResidentPbdWasmState(
        4,
        new Int32Array(0),
        new Int32Array(0),
        new Float64Array(0),
        0,
        new Uint32Array(0),
      ),
    ).toBeNull();
    expect(
      runWasmSoftComputeNormalsF32(
        new Float32Array(9),
        new Uint32Array([0, 1, 2]),
        new Float32Array(9),
      ),
    ).toBe(false);
    expect(
      runWasmRadixSortF64Indexed(
        new Float64Array([1, 0]),
        new Uint32Array([0, 1]),
        2,
        false,
      ),
    ).toBe(false);
    expect(
      runWasmRadixSortFloat32Keys(
        new Float32Array([1, 0]),
        new Uint32Array(2),
        2,
        false,
      ),
    ).toBe(false);
  });

  it("geometry micro-module skins positions/normals/tangents, detects overflow, and computes F64-safe normals", () => {
    // Skinning: 1 vertex with reflection + tangent handedness flip
    const pos = new Float32Array([1, 2, 3]);
    const norm = new Float32Array([1, 0, 0]);
    const tan = new Float32Array([0, 1, 0, 1]);
    const joints = new Uint16Array([0, 0, 0, 0]);
    const weights = new Float32Array([1, 0, 0, 0]);
    const pal = new Float32Array([
      -2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 5, 6, 1,
    ]);
    const outP = new Float32Array(3);
    const outN = new Float32Array(3);
    const outT = new Float32Array(4);
    expect(
      runWasmVertexSkinningF32(
        pos,
        norm,
        tan,
        joints,
        weights,
        pal,
        outP,
        outN,
        outT,
        1,
      ),
    ).toBe(true);
    expect([...outP]).toEqual([2, 7, 9]);
    expect(outN[0]).toBeCloseTo(-1, 5);
    expect(outT[1]).toBeCloseTo(1, 5);
    expect(outT[3]).toBe(-1);

    // Transform overflow detection
    const bigPos = new Float32Array([1e38, 0, 0]);
    const scale10 = new Float32Array([
      10, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);
    expect(
      runWasmTransformGeometryF32(
        bigPos,
        undefined,
        undefined,
        scale10,
        undefined,
        1,
        false,
        false,
      ),
    ).toBe("non-finite");

    // Singular normal matrix zeroes normals cleanly
    const nPos = new Float32Array([1, 2, 3]);
    const nNorm = new Float32Array([0, 1, 0]);
    const singularMat = new Float32Array([
      0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);
    expect(
      runWasmTransformGeometryF32(
        nPos,
        nNorm,
        undefined,
        singularMat,
        undefined,
        1,
        true,
        false,
      ),
    ).toBe("ok");
    expect([...nNorm]).toEqual([0, 0, 0]);

    // Extreme 1e20 positions normals (must not overflow to NaN!)
    const extPos = new Float32Array([0, 0, 0, 1e20, 0, 0, 0, 1e20, 0]);
    const extNorm = new Float32Array(9);
    expect(
      runWasmComputeVertexNormals(
        extPos,
        new Uint16Array([0, 1, 2]),
        extNorm,
        3,
        3,
      ),
    ).toBe(true);
    expect(extNorm[2]).toBeCloseTo(1, 5);
    expect(extNorm[5]).toBeCloseTo(1, 5);
    expect(extNorm[8]).toBeCloseTo(1, 5);
  });

  it("render micro-module radix-sorts Float64 and Float32 keys stably including -0, negatives, and ties", () => {
    const keys64 = new Float64Array([
      3.5,
      -0.0,
      -100.25,
      0.0,
      3.5,
      1e-12,
      -1e-12,
      1e30,
      -1e30,
    ]);
    const idx = Uint32Array.from([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(runWasmRadixSortF64Indexed(keys64, idx, keys64.length, false)).toBe(
      true,
    );
    expect([...idx]).toEqual([18, 12, 16, 11, 13, 15, 10, 14, 17]);

    // Descending
    const idxDesc = Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(
      runWasmRadixSortF64Indexed(keys64, idxDesc, keys64.length, true),
    ).toBe(true);
    expect([...idxDesc]).toEqual([7, 0, 4, 5, 1, 3, 6, 2, 8]);

    // Float32 sort
    const keys32 = new Float32Array([2, -5, 0, -0, 2, 10]);
    const out32 = new Uint32Array(keys32.length);
    expect(runWasmRadixSortFloat32Keys(keys32, out32, keys32.length, false)).toBe(
      true,
    );
    expect([...out32]).toEqual([1, 2, 3, 0, 4, 5]);
  });

  it("physics-soft micro-module runs resident PBD and indexed normals cleanly", () => {
    const state = createResidentPbdWasmState(
      2,
      new Int32Array([~0]),
      new Int32Array([3]),
      new Float64Array([1.0]),
      1,
      new Uint32Array([0]),
    );
    expect(state).not.toBeNull();
    state!.positions.set([0, 0, 0, 0, -1, 0]);
    state!.previous.set(state!.positions);
    state!.inverseMasses.set([0, 2]);
    state!.pinFrom.set([0, 0, 0]);
    state!.pinTo.set([0, 0, 0]);
    state!.step(4, 4, 1 / 60, 0, -9.81, 0, Math.exp(-0.1 / 240), 1, 0);
    expect(state!.positions[0]).toBe(0);
    expect(state!.positions[1]).toBe(0);
    expect(state!.positions[4]).toBeCloseTo(-1, 5);

    const triPos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const triNorm = new Float32Array(9);
    expect(
      runWasmSoftComputeNormalsF32(triPos, new Uint32Array([0, 1, 2]), triNorm),
    ).toBe(true);
    expect([...triNorm]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  });

  it("particles micro-module evaluates deterministic turbulence", () => {
    const pos = new Float32Array([1.2, -0.5, 3.7, -2.1, 4.4, 0.3]);
    const outA = new Float64Array(6);
    const outB = new Float64Array(6);
    expect(
      runWasmParticleTurbulenceSampleAllF64(
        pos,
        outA,
        2,
        111,
        222,
        333,
        0.5,
        2.0,
        0.1,
        0.2,
        0.3,
      ),
    ).toBe(true);
    expect(
      runWasmParticleTurbulenceSampleAllF64(
        pos,
        outB,
        2,
        111,
        222,
        333,
        0.5,
        2.0,
        0.1,
        0.2,
        0.3,
      ),
    ).toBe(true);
    expect([...outA]).toEqual([...outB]);
    for (const v of outA) {
      expect(Math.abs(v)).toBeLessThanOrEqual(2.0);
    }
  });
});
