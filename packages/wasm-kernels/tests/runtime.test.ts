import { afterEach, describe, expect, it, vi } from "vitest";

import { createDomainRuntime, WasmArena, WASM_IMPORTS } from "../src/arena.js";
import { WASM_BASE64 } from "../src/render-binary.js";
import {
  createResidentPbdWasmState,
  runWasmComputeVertexNormals,
  runWasmParticleTurbulenceSampleAllF64,
  runWasmRadixSortF64Indexed,
  runWasmRadixSortFloat32Keys,
  runWasmSoftComputeNormalsF32,
  runWasmTransformGeometryF32,
  runWasmVertexSkinningF32,
} from "../src/index.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function runtime(bytes = WASM_BASE64) {
  return createDomainRuntime("test", bytes, 0, 0);
}

describe("WebAssembly runtime", () => {
  it("shares concurrent initialization and permits later synchronous access", async () => {
    const rt = runtime();
    expect(rt.getBinaryInfo().linearMemoryBytes).toBe(0);
    const pending = rt.init();
    expect(rt.init()).toBe(pending);
    expect(await pending).toBe(true);
    expect(rt.tryInitSync()).toBe(true);
    expect(rt.getModule()).toBeInstanceOf(WebAssembly.Module);
    expect(rt.createDedicatedInstance()?.memory).not.toBe(
      rt.getArena()?.memory,
    );
  });

  it("initializes on demand for shared and dedicated users", () => {
    expect(runtime().getModule()).toBeInstanceOf(WebAssembly.Module);
    expect(runtime().getArena()).toBeInstanceOf(WasmArena);
    const rt = runtime();
    expect(rt.tryInitSync()).toBe(true);
    vi.stubGlobal("WebAssembly", undefined);
    expect(rt.createDedicatedInstance()).toBeNull();
    expect(rt.getInitError()).toBeInstanceOf(TypeError);
    const unsupported = runtime();
    expect(unsupported.getModule()).toBeNull();
    expect(unsupported.getModule()).toBeNull();
    expect(unsupported.getArena()).toBeNull();
    expect(unsupported.getInitError()).toMatchObject({
      message: "WebAssembly is not available",
    });
  });

  it("falls back when WebAssembly is unavailable", async () => {
    vi.stubGlobal("WebAssembly", undefined);
    const rt = runtime();
    expect(await rt.init()).toBe(false);
    expect(rt.tryInitSync()).toBe(false);
    expect(rt.tryInitSync()).toBe(false);
    expect(rt.getArena()).toBeNull();
  });

  it("reports invalid modules without attempting to instantiate them", async () => {
    const rt = runtime("AAAA");
    expect(rt.tryInitSync()).toBe(false);
    expect(await rt.init()).toBe(false);
    expect(rt.getInitError()).toMatchObject({
      message: expect.stringContaining("failed validation"),
    });
  });

  it("allows an asynchronous retry after a host refuses compilation", async () => {
    const rt = runtime();
    const blocked = new Error("blocked");
    vi.spyOn(WebAssembly, "validate").mockImplementationOnce(() => {
      throw blocked;
    });
    expect(rt.tryInitSync()).toBe(false);
    expect(rt.getInitError()).toBe(blocked);
    vi.spyOn(WebAssembly, "compile").mockRejectedValueOnce(blocked);
    expect(await rt.init()).toBe(false);
    expect(rt.getInitError()).toBe(blocked);
    expect(await rt.init()).toBe(true);
    expect(rt.getInitError()).toBeNull();
  });

  it("propagates the runtime's abort message", () => {
    const abort = WASM_IMPORTS.env.abort as () => void;
    expect(abort).toThrow("WebAssembly kernel aborted");
  });

  it("refreshes every view on growth and retries with the exact required pages", () => {
    const page = 65536;
    const memory = new WebAssembly.Memory({ initial: 4, maximum: 5 });
    const arena = new WasmArena({ memory, getScratchBase: () => 16 });
    arena.u8[16] = 44;
    expect(arena.ensure(4 * page)).toBe(true);
    expect(arena.byteLength).toBe(5 * page);
    expect(arena.u8[16]).toBe(44);
    expect(arena.i32.buffer).toBe(memory.buffer);
    expect(arena.u16.buffer).toBe(memory.buffer);
    expect(arena.ensure(5 * page)).toBe(false);
    expect(arena.ensure(2 ** 32)).toBe(false);
    expect(arena.ensure(7 * page)).toBe(false);
  });

  it("lets each dispatcher fall back without overwriting output when memory cannot grow", () => {
    const n = 12000;
    const pos = new Float32Array(3 * n).fill(1);
    const out = new Float32Array(3 * n).fill(42);
    const ids = new Uint32Array(n);
    const empty = new Int32Array();
    vi.spyOn(WebAssembly.Memory.prototype, "grow").mockImplementation(() => {
      throw new RangeError("insufficient memory");
    });
    expect(runWasmComputeVertexNormals(pos, undefined, out, n, n)).toBe(false);
    expect(
      runWasmTransformGeometryF32(
        pos,
        undefined,
        undefined,
        [],
        undefined,
        n,
        false,
        false,
      ),
    ).toBe("unavailable");
    expect(
      runWasmVertexSkinningF32(
        pos,
        undefined,
        undefined,
        new Uint16Array(n * 4),
        new Float32Array(n * 4),
        new Float32Array(16),
        out,
        undefined,
        undefined,
        n,
      ),
    ).toBe(false);
    expect(runWasmSoftComputeNormalsF32(pos, ids, out)).toBe(false);
    expect(
      runWasmParticleTurbulenceSampleAllF64(
        pos,
        new Float64Array(3 * n),
        n,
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
    expect(runWasmRadixSortF64Indexed(new Float64Array(n), ids, n, false)).toBe(
      false,
    );
    expect(runWasmRadixSortFloat32Keys(pos, ids, n, true)).toBe(false);
    expect(
      createResidentPbdWasmState(
        n,
        empty,
        empty,
        new Float64Array(),
        0,
        new Uint32Array(),
      ),
    ).toBeNull();
    expect(out.every((v) => v === 42)).toBe(true);
  });

  it("rejects an oversized resident state before pointer alignment", () => {
    const empty = new Int32Array();
    expect(
      createResidentPbdWasmState(
        2 ** 28,
        empty,
        empty,
        new Float64Array(),
        0,
        new Uint32Array(),
      ),
    ).toBeNull();
  });

  it("grows a dedicated solver and handles both free and pinned endpoints", () => {
    const state = createResidentPbdWasmState(
      1024,
      new Int32Array([0]),
      new Int32Array([~3]),
      new Float64Array([1]),
      1,
      new Uint32Array([1]),
    );
    expect(state?.positions).toHaveLength(3072);
    expect(state?.positions.byteLength).toBe(3 * 1024 * 8);
    const unpinned = createResidentPbdWasmState(
      1,
      new Int32Array(),
      new Int32Array(),
      new Float64Array(),
      0,
      new Uint32Array(),
    );
    expect(unpinned?.pinTo).toHaveLength(0);
  });
});

describe("kernel variants", () => {
  it.each([1e-25, 1e20])("keeps directions normalized at scale %s", (scale) => {
    const pos = new Float32Array([1, 0, 0]);
    const norm = new Float32Array([1, 0, 0]);
    const tan = new Float32Array([0, 1, 0, 1]);
    const m = new Float32Array([
      scale,
      0,
      0,
      0,
      0,
      scale,
      0,
      0,
      0,
      0,
      scale,
      0,
      0,
      0,
      0,
      1,
    ]);
    const nm = new Float32Array([
      1 / scale,
      0,
      0,
      0,
      1 / scale,
      0,
      0,
      0,
      1 / scale,
    ]);
    const out = new Float32Array(3);
    const outN = new Float32Array(3);
    const outT = new Float32Array(4);
    const joints = new Uint16Array(4);
    const weights = new Float32Array([1, 0, 0, 0]);
    expect(
      runWasmVertexSkinningF32(
        pos,
        norm,
        tan,
        joints,
        weights,
        m,
        out,
        outN,
        outT,
        1,
      ),
    ).toBe(true);
    expect(outN[0]).toBeCloseTo(1);
    expect(outT[1]).toBeCloseTo(1);
    expect(
      runWasmVertexSkinningF32(
        pos,
        undefined,
        undefined,
        joints,
        weights,
        m,
        out,
        undefined,
        undefined,
        1,
      ),
    ).toBe(true);
    expect(
      runWasmTransformGeometryF32(pos, norm, tan, m, nm, 1, false, true),
    ).toBe("ok");
    const point = new Float32Array([1, 0, 0]);
    expect(
      runWasmTransformGeometryF32(
        point,
        undefined,
        undefined,
        m,
        undefined,
        1,
        false,
        false,
      ),
    ).toBe("ok");
    expect(point[0]).toBe(m[0]);
    expect(
      runWasmTransformGeometryF32(
        pos,
        norm,
        tan,
        m,
        undefined,
        1,
        false,
        false,
      ),
    ).toBe("unavailable");
    expect(norm[0]).toBeCloseTo(1);
    expect(tan[1]).toBeCloseTo(1);
    expect(tan[3]).toBe(-1);
  });

  it("supports unindexed, 32-bit and array-like normal inputs", () => {
    const triangle = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const out = new Float32Array(9);
    for (const ids of [undefined, new Uint32Array([0, 1, 2])]) {
      expect(runWasmComputeVertexNormals(triangle, ids, out, 3, 3)).toBe(true);
      expect(out[2]).toBe(1);
    }
    expect(runWasmSoftComputeNormalsF32(triangle, [0, 2, 1], out)).toBe(true);
    expect(out[2]).toBe(-1);
    const order = new Uint32Array(3);
    expect(
      runWasmRadixSortFloat32Keys(new Float32Array([1, 3, 2]), order, 3, true),
    ).toBe(true);
    expect([...order]).toEqual([1, 2, 0]);
  });
});
