import * as T from "three";
import { expect, it } from "vitest";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";

it("preserves row input, column output and aliased UV transforms", () => {
  components(
    new F.Matrix2().set(1, -3, 2, 4),
    new T.Matrix2().set(1, -3, 2, 4),
  );
  const a = new F.Matrix3(),
    b = new T.Matrix3();
  const left = new F.Matrix3(),
    right = new T.Matrix3();
  components(a.makeTranslation(2, 5), b.makeTranslation(2, 5));
  components(left.makeRotation(-1.3), right.makeRotation(-1.3));
  components(a.multiply(left), b.multiply(right));
  components(left.makeScale(3, 0.25), right.makeScale(3, 0.25));
  components(a.premultiply(left), b.premultiply(right));
  components(a.multiplyMatrices(left, a), b.multiplyMatrices(right, b));
  components(a.multiplyScalar(0.5), b.multiplyScalar(0.5));
  expect(a.determinant()).toBeCloseTo(b.determinant(), 12);
  components(a.invert(), b.invert());
  components(a.transposeIntoArray([]), b.transposeIntoArray([]));
  components(a.transpose(), b.transpose());
  components(a.scale(-1, 3), b.scale(-1, 3));
  components(a.rotate(0.35), b.rotate(0.35));
  components(a.translate(1, -4), b.translate(1, -4));
  const uv = [0.3, 0.6, -2, 3, 0.4, 0.2, 0.7];
  components(left.setUvTransform(...uv), right.setUvTransform(...uv));
  const axes = [new F.Vector3(), new F.Vector3(), new F.Vector3()];
  const expected = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  left.extractBasis(...axes);
  right.extractBasis(...expected);
  axes.forEach((v, i) => components(v, expected[i]));
  expect(a.equals(left)).toBe(b.equals(right));
  components(a.copy(left), b.copy(right));
  expect(a.equals(left)).toBe(b.equals(right));
  components(a.toArray([1, 2], 2), b.toArray([1, 2], 2));
  const copy = a.clone(),
    ref = b.clone();
  components(a.identity(), b.identity());
  components(copy, ref);
});

it("matches bases, reflected decomposition and projection conventions", () => {
  const a = new F.Matrix4(),
    b = new T.Matrix4();
  const u = new F.Matrix4(),
    v = new T.Matrix4();
  const x = new F.Vector3(1, 0, 0),
    y = new F.Vector3(0, 1, 0),
    z = new F.Vector3(0, 0, 1);
  const i = new T.Vector3(1, 0, 0),
    j = new T.Vector3(0, 1, 0),
    k = new T.Vector3(0, 0, 1);
  components(a.makeBasis(y, z, x), b.makeBasis(j, k, i));
  components(a.makeRotationAxis(y, -0.71), b.makeRotationAxis(j, -0.71));
  components(u.makeRotationX(1.5), v.makeRotationX(1.5));
  components(a.premultiply(u), b.premultiply(v));
  components(a.setPosition(1, -2, 7), b.setPosition(1, -2, 7));
  components(
    a.scale(new F.Vector3(-2, 4, 0.5)),
    b.scale(new T.Vector3(-2, 4, 0.5)),
  );
  expect(a.determinant()).toBeCloseTo(b.determinant(), 10);
  expect(a.determinantAffine()).toBeCloseTo(b.determinantAffine(), 10);
  expect(a.getMaxScaleOnAxis()).toBeCloseTo(b.getMaxScaleOnAxis(), 10);
  components(u.extractRotation(a), v.extractRotation(b));
  components(u.copyPosition(a), v.copyPosition(b));
  a.extractBasis(x, y, z);
  b.extractBasis(i, j, k);
  components(x, i);
  components(y, j);
  components(z, k);
  const q = new F.Quaternion(),
    r = new T.Quaternion();
  a.decompose(x, q, y, true);
  b.decompose(i, r, j);
  components(x, i);
  components(q, r);
  components(y, j);
  components(u.makeRotationFromQuaternion(q), v.makeRotationFromQuaternion(r));
  components(u.lookAt(x, y, z), v.lookAt(i, j, k));
  components(
    u.setFromMatrix3(new F.Matrix3().makeTranslation(7, 9)),
    v.setFromMatrix3(new T.Matrix3().makeTranslation(7, 9)),
  );
  components(u.copy(a), v.copy(b));
  expect(a.equals(u)).toBe(b.equals(v));
  components(a.multiplyScalar(-2), b.multiplyScalar(-2));
  components(a.transpose(), b.transpose());
  components(a.invert(), b.invert());
  const copy = a.clone(),
    ref = b.clone();
  components(a.identity(), b.identity());
  components(copy, ref);
  for (const convention of [
    T.WebGLCoordinateSystem,
    T.WebGPUCoordinateSystem,
  ]) {
    for (const reversed of [false, true]) {
      components(
        a.makeOrthographic(-2, 5, 7, -1, 0.5, 35, convention, reversed),
        b.makeOrthographic(-2, 5, 7, -1, 0.5, 35, convention, reversed),
      );
    }
  }
});

it("preserves orientations and component ordering across all Euler orders", () => {
  const e = new F.Euler(),
    r = new T.Euler();
  const q = new F.Quaternion(),
    t = new T.Quaternion();
  for (const order of ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"]) {
    components(e.set(0.2, -0.4, 0.8, order), r.set(0.2, -0.4, 0.8, order));
    components(q.setFromEuler(e), t.setFromEuler(r));
    components(e.setFromQuaternion(q, order), r.setFromQuaternion(t, order));
    const copy = e.clone(),
      ref = r.clone();
    components(e.reorder("ZYX"), r.reorder("ZYX"));
    expect(e.equals(copy)).toBe(r.equals(ref));
    components(e.copy(copy), r.copy(ref));
    expect(e.equals(copy)).toBe(r.equals(ref));
    components(
      e.setFromVector3(new F.Vector3(1, 2, 3), order),
      r.setFromVector3(new T.Vector3(1, 2, 3), order),
    );
    const packed = [9, -0.5, 1.1, 0.33, order];
    components(e.fromArray(packed, 1), r.fromArray(packed, 1));
  }
});

it("compares quaternion arithmetic, shortest rotations, interpolation and packed aliases", () => {
  const a = new F.Quaternion(),
    b = new T.Quaternion();
  const u = new F.Quaternion(),
    v = new T.Quaternion();
  components(a.set(1, -2, 3, -4), b.set(1, -2, 3, -4));
  expect(a.lengthSq()).toBe(b.lengthSq());
  expect(a.length()).toBeCloseTo(b.length(), 12);
  components(a.normalize(), b.normalize());
  components(u.copy(a), v.copy(b));
  expect(a.equals(u)).toBe(b.equals(v));
  components(u.conjugate(), v.conjugate());
  components(a.invert(), b.invert());
  const copy = a.clone(),
    ref = b.clone();
  components(a.identity(), b.identity());
  components(copy, ref);
  components(
    a.setFromRotationMatrix(new F.Matrix4().makeRotationX(2.7)),
    b.setFromRotationMatrix(new T.Matrix4().makeRotationX(2.7)),
  );
  for (const axis of [
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, -1],
  ]) {
    components(
      u.setFromUnitVectors(new F.Vector3(1, 0, 0), new F.Vector3(...axis)),
      v.setFromUnitVectors(new T.Vector3(1, 0, 0), new T.Vector3(...axis)),
    );
    expect(a.dot(u)).toBeCloseTo(b.dot(v), 12);
    expect(a.angleTo(u)).toBeCloseTo(b.angleTo(v), 10);
    components(a.rotateTowards(u, 0.25), b.rotateTowards(v, 0.25));
    components(a.multiply(u), b.multiply(v));
    components(a.premultiply(u), b.premultiply(v));
    components(a.multiplyQuaternions(u, a), b.multiplyQuaternions(v, b));
    components(a.slerp(u, 0.6), b.slerp(v, 0.6));
    components(
      a.slerpQuaternions(copy, u, 0.2),
      b.slerpQuaternions(ref, v, 0.2),
    );
  }
  const packed = [9, ...copy.toArray(), ...u.toArray(), 7];
  const expected = packed.slice();
  F.Quaternion.slerpFlat(packed, 2, packed, 1, packed, 5, 0.3);
  T.Quaternion.slerpFlat(expected, 2, expected, 1, expected, 5, 0.3);
  components(packed, expected);
  F.Quaternion.multiplyQuaternionsFlat(packed, 4, packed, 1, packed, 5);
  T.Quaternion.multiplyQuaternionsFlat(expected, 4, expected, 1, expected, 5);
  components(packed, expected);
  const attr = new T.BufferAttribute(new Float32Array(packed), 4);
  components(a.fromBufferAttribute(attr, 1), b.fromBufferAttribute(attr, 1));
  components(a.fromArray(packed, 2), b.fromArray(expected, 2));
  components(a.toArray([12], 1), b.toArray([12], 1));
  components(a.toJSON(), b.toJSON());
});
