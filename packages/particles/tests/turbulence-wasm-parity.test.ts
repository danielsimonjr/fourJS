import { afterEach, describe, expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { setWasmEnabled } from "@fourjs/wasm-kernels/particles";

import { turbulenceField } from "../src/index.js";

afterEach(() => {
  setWasmEnabled(true);
});

describe("@fourjs/particles turbulenceField WASM bit-exact parity (§33)", () => {
  it("produces bit-identical Float64 accumulator output in WASM and JS fallback above and below threshold", () => {
    const field = turbulenceField(20260802, {
      frequency: 0.75,
      amplitude: 3.5,
      scroll: new Vector3(0.4, -0.25, 0.15),
    });

    for (const count of [64, 512]) {
      const positions = new Float32Array(count * 3);
      const velocities = new Float32Array(count * 3);
      let s = (1337 + count) >>> 0;
      for (let i = 0; i < positions.length; i += 1) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        positions[i] = (s / 0x100000000 - 0.5) * 40;
      }

      const outJs = new Float64Array(count * 3);
      const outWasm = new Float64Array(count * 3);
      outJs.fill(0.5);
      outWasm.fill(0.5);

      setWasmEnabled(false);
      field.sampleAll!(positions, velocities, count, 2.75, outJs);

      setWasmEnabled(true);
      field.sampleAll!(positions, velocities, count, 2.75, outWasm);

      expect(outWasm).toEqual(outJs);
    }
  });
});
