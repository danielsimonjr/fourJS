import { it, expect } from "vitest";
import * as T from "three";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";

it("compares HDR color arithmetic with native linear RGB vectors", () => {
  const a = new F.Vector3(-0.25, 1.25, 2.75),
    b = new T.Color(-0.25, 1.25, 2.75);
  const v = new F.Vector3(0.5, 0.05, 2),
    w = new T.Color(0.5, 0.05, 2);
  components(a.add(v), b.add(w));
  components(a.addScalar(-0.75), b.addScalar(-0.75));
  components(a.sub(v).max(new F.Vector3()), b.sub(w));
  components(a.multiply(v), b.multiply(w));
  components(a.multiplyScalar(1.75), b.multiplyScalar(1.75));
  components(a.lerp(v, 0.4), b.lerp(w, 0.4));
  const rows = [0.5, 0.1, -0.2, 0.4, 0.5, 0.8, 0.2, -0.7, 0.6];
  components(
    a.applyMatrix3(new F.Matrix3(...rows)),
    b.applyMatrix3(new T.Matrix3(...rows)),
  );
  expect(a.equals(v)).toBe(b.equals(w));
});

it("compares pole regularization and Cartesian conversions of spherical and cylindrical coordinates", () => {
  const a = new F.Spherical(),
    b = new T.Spherical();
  const c = new F.Cylindrical(),
    d = new T.Cylindrical();
  const xyz = (v) => [v.radius, v.theta, v.phi ?? v.y];
  function check(left, right) {
    components(xyz(left), xyz(right));
  }
  check(a.set(3, Math.PI, 4), b.set(3, Math.PI, 4));
  check(c.set(2, -3, 0.8), d.set(2, -3, 0.8));
  const ac = a.clone(),
    bc = b.clone(),
    cc = c.clone(),
    dc = d.clone();
  for (const p of [
    [0, 0, 0],
    [0, -1, 0],
    [-1, 2, 3],
    [0, 1, 0],
  ]) {
    check(
      a.setFromVector3(new F.Vector3(...p)),
      b.setFromVector3(new T.Vector3(...p)),
    );
    check(a.makeSafe(), b.makeSafe());
    check(
      c.setFromVector3(new F.Vector3(...p)),
      d.setFromVector3(new T.Vector3(...p)),
    );
  }
  check(a.copy(ac), b.copy(bc));
  check(c.copy(cc), d.copy(dc));
});

it("matches packed harmonic coefficients across blends and radiance evaluations", () => {
  const a = new F.SphericalHarmonics3(),
    b = new T.SphericalHarmonics3();
  const values = Array.from({ length: 9 }, (_, i) => [
    Math.sin(i),
    0.25 * i,
    1 - i,
  ]);
  const check = (left, right) =>
    components(left.toArray([]), right.toArray([]));
  check(
    a.set(values.map((p) => new F.Vector3(...p))),
    b.set(values.map((p) => new T.Vector3(...p))),
  );
  const copy = a.clone(),
    ref = b.clone();
  check(a.zero(), b.zero());
  check(a.addScaledSH(copy, -0.75), b.addScaledSH(ref, -0.75));
  check(a.add(copy), b.add(ref));
  check(a.scale(1.2), b.scale(1.2));
  check(a.lerp(copy, 0.25), b.lerp(ref, 0.25));
  components(a.toArray([0], 1), b.toArray([0], 1));
  for (const axis of [
    [1, 0, 0],
    [0, 0, 1],
    [-0.6, 0.8, 0],
  ]) {
    const p = new F.Vector3(...axis),
      q = new T.Vector3(...axis);
    components(a.getAt(p, new F.Vector3()), b.getAt(q, new T.Vector3()));
    components(
      a.getIrradianceAt(p, new F.Vector3()),
      b.getIrradianceAt(q, new T.Vector3()),
      4,
    );
  }
  expect(a.equals(copy)).toBe(b.equals(ref));
  check(a.copy(copy), b.copy(ref));
  expect(a.equals(copy)).toBe(b.equals(ref));
});
