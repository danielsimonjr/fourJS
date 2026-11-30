import { expect, it } from "vitest";
import {
  ColorManagement,
  Matrix3,
  type ColorRGB,
  type ColorRGBA,
} from "../src/index.js";

it("matches r187 matrix and transfer results for negative, HDR and wide-gamut authored colors", () => {
  const manager = new ColorManagement("rec2020-linear");
  const source: ColorRGBA = [-0.3, 0.2, 1.35, 0.42];
  expect(manager.colorSpaceToWorking(source, "display-p3")).toBe(source);
  const expected = [
    0.08368278048303834, 0.05493455714245457, 1.9569295231608779, 0.42,
  ];
  expected.forEach((value, i) => expect(source[i]).toBeCloseTo(value, 12));
  expect(
    manager.workingToColorSpace([-0.3, 0.2, 1.35], "extended-srgb"),
  ).toEqual([-9.2251740949504, 0.5397341941227151, 1.1926501589540024]);
  expect(manager.getToneMappingMode("extended-srgb")).toBe("extended");
  expect(manager.getToneMappingMode("display-p3")).toBe("standard");
  expect(manager.getSpace("display-p3-linear").unpackColorSpace).toBe(
    "display-p3",
  );
  expect(manager.getPrimaries("srgb")).toEqual([
    0.64, 0.33, 0.3, 0.6, 0.15, 0.06,
  ]);
  expect(manager.getLuminanceCoefficients()).toEqual([0.2627, 0.678, 0.0593]);
  expect(manager.getTransfer("")).toBe("linear");
  expect(manager.getTransfer("display-p3")).toBe("srgb");
});
it("uses custom working primaries and converts back to native lighting RGB without changing other contexts", () => {
  const m = new ColorManagement(),
    other = new ColorManagement();
  const linear = m.getSpace("linear");
  // RGB primaries and matrices permuted to B,R,G for an independently auditable custom space.
  const [r, g, b, d, e, f, h, i, j] = linear.toXYZ;
  const [k, l, n, o, p, q, t, u, v] = linear.fromXYZ;
  m.define({
    brg: {
      ...linear,
      primaries: [0.15, 0.06, 0.64, 0.33, 0.3, 0.6],
      toXYZ: [b, r, g, f, d, e, j, h, i],
      fromXYZ: [t, u, v, k, l, n, o, p, q],
      luminanceCoefficients: [0.0722, 0.2126, 0.7152],
    },
  });
  m.workingColorSpace = "brg";
  const value = m.colorSpaceToWorking([0.2, 0.4, 0.8], "srgb-linear");
  [0.8, 0.2, 0.4].forEach((x, i) => expect(value[i]).toBeCloseTo(x, 6));
  const mat = new Matrix3();
  expect(m.getMatrix("linear", "brg", mat)).toBe(mat);
  expect(mat.elements[1]).toBeCloseTo(1, 6);
  expect(m.getMatrix("brg", "linear").elements[2]).toBeCloseTo(1, 6);
  const native = m.workingToColorSpace(value, "linear");
  [0.2, 0.4, 0.8].forEach((x, i) => expect(native[i]).toBeCloseTo(x, 6));
  expect(other.workingColorSpace).toBe("linear");
  expect(() => other.getSpace("brg")).toThrow("Unknown RGB");
  expect(() => (m.workingColorSpace = "display-p3")).toThrow("linear");
  expect(() => m.define({ brg: m.getSpace("srgb") })).toThrow("linear");
});
it("supports disabled conversion, unlabeled data, and thresholds of the reference transfer", () => {
  const m = new ColorManagement(),
    sample: ColorRGB = [-0.5, 0.003, 0.04045];
  expect(m.convert(sample, "", "srgb")).toBe(sample);
  expect(m.convert(sample, "linear", "")).toBe(sample);
  expect(m.convert(sample, "srgb", "srgb")).toBe(sample);
  m.enabled = false;
  expect(m.convert(sample, "srgb", "linear")).toEqual([-0.5, 0.003, 0.04045]);
  m.enabled = true;
  expect(m.convert([-0.5, 0.003, 0.04045], "srgb", "linear")[0]).toBe(
    -0.5 * 0.0773993808,
  );
  expect(m.convert([-0.5, 0.003, 0.04045], "linear", "srgb")[0]).toBe(-6.46);
});
