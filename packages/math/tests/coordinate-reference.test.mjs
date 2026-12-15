import { expect, it } from "vitest";
import * as T from "three";
import {
  ColorManagement,
  Cylindrical,
  Frustum,
  Matrix4,
  Spherical,
  Vector3,
} from "../src/index.js";

it("matches r187 Spherical and Cylindrical azimuth, polar limits and Cartesian reconstruction", () => {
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
    const rs = new T.Spherical().setFromCartesianCoords(...xyz);
    const rc = new T.Cylindrical().setFromCartesianCoords(...xyz);
    expect([s.radius, s.phi, s.theta]).toEqual([rs.radius, rs.phi, rs.theta]);
    expect([c.radius, c.theta, c.y]).toEqual([rc.radius, rc.theta, rc.y]);
    expect(s.makeSafe().phi).toBe(rs.makeSafe().phi);
    expect(new Vector3().setFromSpherical(s).toArray()).toEqual(
      new T.Vector3().setFromSpherical(rs).toArray(),
    );
    expect(new Vector3().setFromCylindrical(c).toArray()).toEqual(
      new T.Vector3().setFromCylindrical(rc).toArray(),
    );
  }
});

it("compares Frustum point and sphere culling under both clip conventions and reversed depth", () => {
  for (const [range, system, reversed] of [
    ["negative-one-to-one", T.WebGLCoordinateSystem, false],
    ["zero-to-one", T.WebGPUCoordinateSystem, false],
    ["reversed-zero-to-one", T.WebGPUCoordinateSystem, true],
  ]) {
    const projection = new Matrix4().setOrthographic(-2, 3, -1, 5, 1, 9, range);
    const native = new Frustum().setFromViewProjection(projection, range);
    const reference = new T.Frustum().setFromProjectionMatrix(
      new T.Matrix4().fromArray(projection.elements),
      system,
      reversed,
    );
    for (const xyz of [
      [0, 0, 0],
      [0, 0, -1],
      [1, 1, -4],
      [-2.5, 0, -5],
      [0, 6, -5],
      [0, 0, -9],
      [0, 0, -10],
    ]) {
      const point = new Vector3(...xyz),
        ref = new T.Vector3(...xyz);
      expect(native.containsPoint(point)).toBe(reference.containsPoint(ref));
      for (const radius of [0, 0.5, 1]) {
        expect(native.intersectsSphere(point, radius)).toBe(
          reference.intersectsSphere(new T.Sphere(ref, radius)),
        );
      }
    }
  }
});

it("matches r187 ColorManagement conversion in both sRGB directions across transfer thresholds", () => {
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
      expect(result).toEqual(
        T.ColorManagement.convert(
          new T.Color(...rgb),
          source,
          target,
        ).toArray(),
      );
    }
  }
});
