import { afterEach, describe, expect, it } from "vitest";
import { createTimeState } from "@fourjs/motion";
import { setWasmEnabled } from "@fourjs/wasm-kernels/physics-soft";

import { SoftBody, SoftBodySystem } from "../src/index.js";
import { computeNormals } from "../src/pbd.js";

afterEach(() => {
  setWasmEnabled(true);
});

describe("@fourjs/physics-soft WASM vs JS fallback parity (§33 / RFC 0011)", () => {
  it("reproduces exact bit-identical cloth-25x40 checksum in WASM and JS fallback", () => {
    const cloth = {
      kind: "cloth" as const,
      rows: 25,
      columns: 40,
      width: 3.9,
      height: 2.4,
      pinned: [0, 39],
    };
    const ctx = { time: createTimeState({ fixedDeltaTime: 1 / 60 }) };

    setWasmEnabled(false);
    const sysJs = new SoftBodySystem();
    const bodyJs = sysJs.track(new SoftBody(cloth));
    for (let i = 0; i < 40; i += 1) sysJs.fixedUpdate(ctx);
    const csJs = sysJs.checksum();

    setWasmEnabled(true);
    const sysWasm = new SoftBodySystem();
    const bodyWasm = sysWasm.track(new SoftBody(cloth));
    for (let i = 0; i < 40; i += 1) sysWasm.fixedUpdate(ctx);
    const csWasm = sysWasm.checksum();

    expect(csWasm).toBe(csJs);
    expect(bodyWasm.solver.positions).toEqual(bodyJs.solver.positions);
    expect(bodyWasm.solver.velocities).toEqual(bodyJs.solver.velocities);
    expect(bodyWasm.solver.substepsRun).toBe(bodyJs.solver.substepsRun);
    expect(bodyWasm.solver.iterationsRun).toBe(bodyJs.solver.iterationsRun);

    // Mid-run fallback toggle stays seamlessly synced on the same solver instance.
    setWasmEnabled(false);
    sysWasm.fixedUpdate(ctx);
    sysJs.fixedUpdate(ctx);
    expect(sysWasm.checksum()).toBe(sysJs.checksum());

    bodyJs.dispose();
    bodyWasm.dispose();
    sysJs.dispose();
    sysWasm.dispose();
  });

  it("computeNormals matches JS fallback above threshold", () => {
    const cloth = new SoftBody({
      kind: "cloth",
      rows: 20,
      columns: 20,
      width: 2,
      height: 2,
    });
    const pos = cloth.geometry.positions;
    const idx = cloth.geometry.indices!;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i + 1] = Math.sin(pos[i] * 2) * Math.cos(pos[i + 2] * 2) * 0.3;
    }
    const nJs = new Float32Array(pos.length);
    const nWasm = new Float32Array(pos.length);
    setWasmEnabled(false);
    computeNormals(pos, idx, nJs);
    setWasmEnabled(true);
    computeNormals(pos, idx, nWasm);
    for (let i = 0; i < nJs.length; i += 1) {
      expect(Math.abs(nWasm[i] - nJs[i])).toBeLessThan(1e-6);
    }
    cloth.dispose();
  });
});
