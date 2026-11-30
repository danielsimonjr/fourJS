import { expect, it } from "vitest";
import { SphereGeometry } from "three";
import { spherePatchGeometry } from "../src/index.js";

it("matches r187 positions, unit normals, pole UV offsets, oriented indices and open edges across angular ranges", () => {
  for (const [phiStart, phiLength, thetaStart, thetaLength] of [
    [0, 2 * Math.PI, 0, Math.PI],
    [0.25, 1.2, 0, 1.1],
    [-1.5, Math.PI, 0.4, Math.PI - 0.4],
    [5.8, 1.7, 0.35, 0.8],
    [0.7, -1, 0.6, -0.25],
    [0.3, 2, 0.2, Math.PI],
    [0, 0, 0, 0],
  ]) {
    const radius = 1.75,
      w = 12,
      h = 7;
    const native = spherePatchGeometry({
      radius,
      widthSegments: w,
      heightSegments: h,
      phiStart,
      phiLength,
      thetaStart,
      thetaLength,
    });
    const ref = new SphereGeometry(
      radius,
      w,
      h,
      phiStart,
      phiLength,
      thetaStart,
      thetaLength,
    );
    for (const [array, key] of [
      [native.positions, "position"],
      [native.normals, "normal"],
      [native.uvs, "uv"],
    ]) {
      const expected = ref.getAttribute(key).array;
      expect(array.length).toBe(expected.length);
      for (let i = 0; i < array.length; i++)
        expect(Math.abs(array[i] - expected[i])).toBeLessThan(0.000001);
    }
    expect(native.indices).toEqual(ref.index.array);
    native.dispose();
    ref.dispose();
  }
});
it("uses narrow indices until the patch requires 32-bit addressing and rejects invalid parameters", () => {
  expect(spherePatchGeometry().indices).toBeInstanceOf(Uint16Array);
  expect(
    spherePatchGeometry({ widthSegments: 256, heightSegments: 255 }).indices,
  ).toBeInstanceOf(Uint32Array);
  for (const key of [
    "radius",
    "widthSegments",
    "heightSegments",
    "phiStart",
    "phiLength",
    "thetaStart",
    "thetaLength",
  ])
    expect(() => spherePatchGeometry({ [key]: NaN })).toThrow(RangeError);
});
