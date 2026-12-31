import { expect, it } from "vitest";
import {
  ColorManagement,
  Cylindrical,
  Frustum,
  Matrix4,
  Spherical,
  Vector3,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 Spherical and Cylindrical azimuth, polar limits and Cartesian reconstruction", () => {
  const r187 = recording.inOrder("Spherical and Cylindrical azimuth, polar");

  for (const xyz of [
    [0, 0, 0],
    [-0, 1, -1],
    [0, -2, 0],
    [0, 3, 0],
    [-2, 5, 7],
    [1, -3, -8],
  ]) {
    const s = new Spherical().setFromCartesianCoords(...xyz);
    const c = new Cylindrical().setFromCartesianCoords(...xyz);
    expect([s.radius, s.phi, s.theta]).toEqual(r187("rs"));
    expect([c.radius, c.theta, c.y]).toEqual(r187("rc"));
    expect(s.makeSafe().phi).toBe(r187("phi"));
    expect(new Vector3().setFromSpherical(s).toArray()).toEqual(
      r187("setFromSpherical"),
    );
    expect(new Vector3().setFromCylindrical(c).toArray()).toEqual(
      r187("setFromCylindrical"),
    );
  }
});

it("compares Frustum point and sphere culling under both clip conventions and reversed depth", () => {
  const r187 = recording.inOrder("Frustum point and sphere culling under both");

  for (const range of [
    "negative-one-to-one",
    "zero-to-one",
    "reversed-zero-to-one",
  ]) {
    const projection = new Matrix4().setOrthographic(-2, 3, -1, 5, 1, 9, range);
    const native = new Frustum().setFromViewProjection(projection, range);
    for (const xyz of [
      [0, 0, 0],
      [0, 0, -1],
      [1, 1, -4],
      [-2.5, 0, -5],
      [0, 6, -5],
      [0, 0, -9],
      [0, 0, -10],
    ]) {
      const point = new Vector3(...xyz);
      expect(native.containsPoint(point)).toBe(r187("containsPoint"));
      for (const radius of [0, 0.5, 1]) {
        expect(native.intersectsSphere(point, radius)).toBe(
          r187("intersectsSphere"),
        );
      }
    }
  }
});

function float64Order(value) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const magnitude = bits & BigInt("0x7fffffffffffffff");
  return bits >> BigInt(63) === BigInt(1) ? -magnitude : magnitude;
}

/** Different Math.pow (libm) implementations can differ by one Float64 ULP. */
function expectWithinOneUlp(actual, expected) {
  expect(Array.isArray(expected)).toBe(true);
  const reference = expected;
  expect(actual).toHaveLength(reference.length);
  actual.forEach((value, index) => {
    const other = reference[index];
    expect(typeof other).toBe("number");
    expect(Number.isFinite(value)).toBe(true);
    expect(Number.isFinite(other)).toBe(true);
    if (value === 0 && other === 0) expect(value).toBe(other);
    const a = float64Order(value);
    const b = float64Order(other);
    const distance = a > b ? a - b : b - a;
    expect(
      distance <= BigInt(1),
      "component " +
        index +
        ": " +
        value +
        " differs from " +
        other +
        " by " +
        distance +
        " ULP",
    ).toBe(true);
  });
}

it("matches r187 ColorManagement conversion in both sRGB directions across transfer thresholds", () => {
  const r187 = recording.inOrder("ColorManagement conversion in both sRGB");

  const manager = new ColorManagement();
  for (const [source, target] of [
    ["srgb", "srgb-linear"],
    ["srgb-linear", "srgb"],
  ]) {
    for (const rgb of [
      [-0.1, 0.0031308, 0.04045],
      [0.45, 0.9, 1.2],
    ]) {
      const result = [...rgb];
      expect(manager.convert(result, source, target)).toBe(result);
      expectWithinOneUlp(result, r187("convert"));
    }
  }
});
