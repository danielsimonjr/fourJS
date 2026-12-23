import { expect, it } from "vitest";
import * as F from "../src/index.js";
import { attribute, components } from "./r187-components.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("preserves row input, column output and aliased UV transforms", () => {
  const r187 = recording.inOrder("preserves row input, column output");

  components(new F.Matrix2().set(1, -3, 2, 4), [1, 2, -3, 4]);
  const a = new F.Matrix3();
  const left = new F.Matrix3();
  components(a.makeTranslation(2, 5), r187("makeTranslation"));
  components(left.makeRotation(-1.3), r187("makeRotation"));
  components(a.multiply(left), r187("multiply"));
  components(left.makeScale(3, 0.25), r187("makeScale"));
  components(a.premultiply(left), r187("premultiply"));
  components(a.multiplyMatrices(left, a), r187("multiplyMatrices"));
  components(a.multiplyScalar(0.5), r187("multiplyScalar"));
  expect(a.determinant()).toBeCloseTo(0.0703125, 12);
  components(a.invert(), r187("invert"));
  components(a.transposeIntoArray([]), r187("transposeIntoArray"));
  components(a.transpose(), r187("transpose"));
  components(a.scale(-1, 3), r187("scale"));
  components(a.rotate(0.35), r187("rotate"));
  components(a.translate(1, -4), r187("translate"));
  const uv = [0.3, 0.6, -2, 3, 0.4, 0.2, 0.7];
  components(left.setUvTransform(...uv), r187("setUvTransform"));
  const axes = [new F.Vector3(), new F.Vector3(), new F.Vector3()];
  left.extractBasis(...axes);
  axes.forEach((v, i) => components(v, r187("expected")));
  expect(a.equals(left)).toBe(false);
  components(a.copy(left), r187("copy"));
  expect(a.equals(left)).toBe(true);
  components(a.toArray([1, 2], 2), r187("b"));
  const copy = a.clone();
  components(a.identity(), r187("identity"));
  components(copy, r187("ref"));
});

it("matches bases, reflected decomposition and projection conventions", () => {
  const r187 = recording.inOrder("bases, reflected decomposition");

  const a = new F.Matrix4();
  const u = new F.Matrix4();
  const x = new F.Vector3(1, 0, 0),
    y = new F.Vector3(0, 1, 0),
    z = new F.Vector3(0, 0, 1);
  components(a.makeBasis(y, z, x), r187("makeBasis"));
  components(a.makeRotationAxis(y, -0.71), r187("makeRotationAxis"));
  components(u.makeRotationX(1.5), r187("makeRotationX"));
  components(a.premultiply(u), r187("premultiply"));
  components(a.setPosition(1, -2, 7), r187("setPosition"));
  components(a.scale(new F.Vector3(-2, 4, 0.5)), r187("scale"));
  expect(a.determinant()).toBeCloseTo(-4, 10);
  expect(a.determinantAffine()).toBeCloseTo(-4, 10);
  expect(a.getMaxScaleOnAxis()).toBeCloseTo(4, 10);
  components(u.extractRotation(a), r187("extractRotation"));
  components(u.copyPosition(a), r187("copyPosition"));
  a.extractBasis(x, y, z);
  components(x, r187("i"));
  components(y, r187("j"));
  components(z, r187("k"));
  const q = new F.Quaternion();
  a.decompose(x, q, y, true);
  components(x, [1, -2, 7]);
  components(q, r187("r"));
  components(y, [-2, 4, 0.5]);
  components(
    u.makeRotationFromQuaternion(q),
    r187("makeRotationFromQuaternion"),
  );
  components(u.lookAt(x, y, z), r187("lookAt"));
  components(
    u.setFromMatrix3(new F.Matrix3().makeTranslation(7, 9)),
    r187("setFromMatrix3"),
  );
  components(u.copy(a), r187("copy"));
  expect(a.equals(u)).toBe(true);
  components(a.multiplyScalar(-2), r187("multiplyScalar"));
  components(a.transpose(), r187("transpose"));
  components(a.invert(), r187("invert"));
  const copy = a.clone();
  components(a.identity(), r187("identity"));
  components(copy, r187("ref"));
  // r187 WebGLCoordinateSystem and WebGPUCoordinateSystem
  for (const convention of [2000, 2001]) {
    for (const reversed of [false, true]) {
      components(
        a.makeOrthographic(-2, 5, 7, -1, 0.5, 35, convention, reversed),
        r187("makeOrthographic"),
      );
    }
  }
});

it("preserves orientations and component ordering across all Euler orders", () => {
  const r187 = recording.inOrder("preserves orientations and component");

  const e = new F.Euler();
  const q = new F.Quaternion();
  for (const order of ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"]) {
    components(e.set(0.2, -0.4, 0.8, order), r187("set"));
    components(q.setFromEuler(e), r187("setFromEuler"));
    components(e.setFromQuaternion(q, order), r187("setFromQuaternion"));
    const copy = e.clone();
    components(e.reorder("ZYX"), r187("reorder"));
    expect(e.equals(copy)).toBe(r187("equals"));
    components(e.copy(copy), r187("copy"));
    expect(e.equals(copy)).toBe(r187("r.equals"));
    components(
      e.setFromVector3(new F.Vector3(1, 2, 3), order),
      r187("setFromVector3"),
    );
    const packed = [9, -0.5, 1.1, 0.33, order];
    components(e.fromArray(packed, 1), r187("fromArray"));
  }
});

it("compares quaternion arithmetic, shortest rotations, interpolation and packed aliases", () => {
  const r187 = recording.inOrder("quaternion arithmetic, shortest rotations");

  const a = new F.Quaternion();
  const u = new F.Quaternion();
  components(a.set(1, -2, 3, -4), [1, -2, 3, -4]);
  expect(a.lengthSq()).toBe(30);
  expect(a.length()).toBeCloseTo(r187("length"), 12);
  components(a.normalize(), r187("normalize"));
  components(u.copy(a), r187("copy"));
  expect(a.equals(u)).toBe(true);
  components(u.conjugate(), r187("conjugate"));
  components(a.invert(), r187("invert"));
  const copy = a.clone();
  components(a.identity(), [0, 0, 0, 1]);
  components(copy, r187("ref"));
  components(
    a.setFromRotationMatrix(new F.Matrix4().makeRotationX(2.7)),
    r187("setFromRotationMatrix"),
  );
  for (const axis of [
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, -1],
  ]) {
    components(
      u.setFromUnitVectors(new F.Vector3(1, 0, 0), new F.Vector3(...axis)),
      r187("setFromUnitVectors"),
    );
    expect(a.dot(u)).toBeCloseTo(r187("dot"), 12);
    expect(a.angleTo(u)).toBeCloseTo(r187("angleTo"), 10);
    components(a.rotateTowards(u, 0.25), r187("rotateTowards"));
    components(a.multiply(u), r187("multiply"));
    components(a.premultiply(u), r187("premultiply"));
    components(a.multiplyQuaternions(u, a), r187("multiplyQuaternions"));
    components(a.slerp(u, 0.6), r187("slerp"));
    components(a.slerpQuaternions(copy, u, 0.2), r187("slerpQuaternions"));
  }
  const packed = [9, ...copy.toArray(), ...u.toArray(), 7];
  F.Quaternion.slerpFlat(packed, 2, packed, 1, packed, 5, 0.3);
  components(packed, r187("expected"));
  F.Quaternion.multiplyQuaternionsFlat(packed, 4, packed, 1, packed, 5);
  components(packed, r187("expected 2"));
  const attr = attribute(new Float32Array(packed), 4);
  components(a.fromBufferAttribute(attr, 1), r187("fromBufferAttribute"));
  components(a.fromArray(packed, 2), r187("fromArray"));
  components(a.toArray([12], 1), r187("b"));
  components(a.toJSON(), r187("toJSON"));
});
