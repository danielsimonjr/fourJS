import { it, expect } from "vitest";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("compares HDR color arithmetic with native linear RGB vectors", () => {
  const r187 = recording.inOrder("HDR color arithmetic with native linear RGB");

  const a = new F.Vector3(-0.25, 1.25, 2.75);
  const v = new F.Vector3(0.5, 0.05, 2);
  components(a.add(v), [0.25, 1.3, 4.75]);
  components(a.addScalar(-0.75), [-0.5, 0.55, 4]);
  components(a.sub(v).max(new F.Vector3()), [0, 0.5, 2]);
  components(a.multiply(v), [0, 0.025, 4]);
  components(a.multiplyScalar(1.75), r187("multiplyScalar"));
  components(a.lerp(v, 0.4), r187("lerp"));
  const rows = [0.5, 0.1, -0.2, 0.4, 0.5, 0.8, 0.2, -0.7, 0.6];
  components(a.applyMatrix3(new F.Matrix3(...rows)), r187("applyMatrix3"));
  expect(a.equals(v)).toBe(false);
});

it("compares pole regularization and Cartesian conversions of spherical and cylindrical coordinates", () => {
  const r187 = recording.inOrder("pole regularization and Cartesian");

  const a = new F.Spherical();
  const c = new F.Cylindrical();
  const xyz = (v) => [v.radius, v.theta, v.phi ?? v.y];
  function check(left, right) {
    components(xyz(left), xyz(right));
  }
  check(a.set(3, Math.PI, 4), r187("set"));
  check(c.set(2, -3, 0.8), { radius: 2, theta: -3, y: 0.8 });
  const ac = a.clone(),
    cc = c.clone();
  for (const p of [
    [0, 0, 0],
    [0, -1, 0],
    [-1, 2, 3],
    [0, 1, 0],
  ]) {
    check(a.setFromVector3(new F.Vector3(...p)), r187("setFromVector3"));
    check(a.makeSafe(), r187("makeSafe"));
    check(c.setFromVector3(new F.Vector3(...p)), r187("d.setFromVector3"));
  }
  check(a.copy(ac), r187("copy"));
  check(c.copy(cc), { radius: 2, theta: -3, y: 0.8 });
});

it("matches packed harmonic coefficients across blends and radiance evaluations", () => {
  const r187 = recording.inOrder("packed harmonic coefficients across blends");

  const a = new F.SphericalHarmonics3();
  const values = Array.from({ length: 9 }, (_, i) => [
    Math.sin(i),
    0.25 * i,
    1 - i,
  ]);
  const check = (left, right) => components(left.toArray([]), right);
  check(a.set(values.map((p) => new F.Vector3(...p))), r187("set"));
  const copy = a.clone();
  check(a.zero(), r187("zero"));
  check(a.addScaledSH(copy, -0.75), r187("addScaledSH"));
  check(a.add(copy), r187("add"));
  check(a.scale(1.2), r187("scale"));
  check(a.lerp(copy, 0.25), r187("lerp"));
  components(a.toArray([0], 1), r187("b"));
  for (const axis of [
    [1, 0, 0],
    [0, 0, 1],
    [-0.6, 0.8, 0],
  ]) {
    const p = new F.Vector3(...axis);
    components(a.getAt(p, new F.Vector3()), r187("getAt"));
    components(
      a.getIrradianceAt(p, new F.Vector3()),
      r187("getIrradianceAt"),
      4,
    );
  }
  expect(a.equals(copy)).toBe(false);
  check(a.copy(copy), r187("copy"));
  expect(a.equals(copy)).toBe(true);
});
