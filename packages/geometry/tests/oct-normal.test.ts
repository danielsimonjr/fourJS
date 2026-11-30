import { expect, it } from "vitest";
import { packOctNormals, unpackOctNormals } from "../src/oct-normal.js";

it("preserves zero, nonunit axes and directions on both sides of the fold", () => {
  const source = Float32Array.of(0, 0, 0, 0, 0, -5, 3, 0, 0, 0, -9, 0, 0, 0, 2);
  for (const bits of [8, 16] as const) {
    const packed = packOctNormals(source, bits);
    expect(packed.byteLength).toBe((5 * 2 * bits) / 8);
    expect([...unpackOctNormals(packed)]).toEqual([
      0, 0, 0, 0, 0, -1, 1, 0, 0, 0, -1, 0, 0, 0, 1,
    ]);
    for (let i = 0; i < 4096; i++) {
      const z = (2 * (i + 0.5)) / 4096 - 1,
        r = Math.sqrt(1 - z * z),
        a = i * 2.39996323;
      const xyz = Float32Array.of(r * Math.cos(a), r * Math.sin(a), z);
      const n = unpackOctNormals(packOctNormals(xyz, bits));
      const error = Math.hypot(n[0] - xyz[0], n[1] - xyz[1], n[2] - xyz[2]);
      expect(error).toBeLessThan(bits === 8 ? 0.017 : 0.00007);
    }
  }
});
it("rejects partial normals and nonfinite input", () => {
  expect(() => packOctNormals(Float32Array.of(1))).toThrow(RangeError);
  expect(() => packOctNormals(Float32Array.of(1, 0, Infinity))).toThrow(
    RangeError,
  );
  expect(() => unpackOctNormals(Int8Array.of(0))).toThrow(RangeError);
});
