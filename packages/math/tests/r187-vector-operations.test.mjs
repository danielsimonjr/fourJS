import * as T from "three";
import { expect, it, vi } from "vitest";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";

it("matches Vector2 component writes, lengths and aliased arithmetic", () => {
  const v = new F.Vector2(),
    r = new T.Vector2();
  const p = new F.Vector2(-2.75, 3.5),
    q = new T.Vector2(-2.75, 3.5);
  const u = new F.Vector2(4, -2),
    t = new T.Vector2(4, -2);
  components(v.setScalar(-2), r.setScalar(-2));
  components(v.setX(3.5), r.setX(3.5));
  components(v.setY(2.5), r.setY(2.5));
  components(v.setComponent(1, -7), r.setComponent(1, -7));
  expect(v.getComponent(1)).toBe(r.getComponent(1));
  components(v.copy(p), r.copy(q));
  components(v.clone(), r.clone());
  expect(v.equals(p)).toBe(r.equals(q));
  components(v.add(u), r.add(t));
  components(v.addScalar(-3), r.addScalar(-3));
  components(v.addVectors(v, p), r.addVectors(r, q));
  components(v.sub(u), r.sub(t));
  components(v.subScalar(0.5), r.subScalar(0.5));
  components(v.subVectors(p, v), r.subVectors(q, r));
  components(v.multiply(u), r.multiply(t));
  components(v.multiplyScalar(-0.25), r.multiplyScalar(-0.25));
  components(v.divide(u), r.divide(t));
  components(v.divideScalar(-2), r.divideScalar(-2));
  expect(v.equals(p)).toBe(r.equals(q));
  expect(v.length()).toBeCloseTo(r.length());
  expect(v.lengthSq()).toBeCloseTo(r.lengthSq());
  expect(v.manhattanLength()).toBeCloseTo(r.manhattanLength());
  expect(v.dot(u)).toBeCloseTo(r.dot(t));
  expect(v.distanceTo(u)).toBeCloseTo(r.distanceTo(t));
  expect(v.manhattanDistanceTo(u)).toBeCloseTo(r.manhattanDistanceTo(t));
  expect(v.angleTo(u)).toBeCloseTo(r.angleTo(t));
  expect(v.angle()).toBeCloseTo(r.angle());
  expect(v.cross(u)).toBeCloseTo(r.cross(t));
  components(v.normalize(), r.normalize());
  components(v.setLength(7), r.setLength(7));
  components(v.clampLength(2, 4), r.clampLength(2, 4));
  components(v.clampScalar(-1.5, 1.5), r.clampScalar(-1.5, 1.5));
  components(
    v.clamp(p.clone().min(u), p.clone().max(u)),
    r.clamp(q.clone().min(t), q.clone().max(t)),
  );
  components(v.lerp(p, 0.4), r.lerp(q, 0.4));
  components(v.lerpVectors(v, u, 1.25), r.lerpVectors(r, t, 1.25));
  components(v.negate(), r.negate());
  components(v.min(p), r.min(q));
  components(v.max(u), r.max(t));
  v.copy(p);
  r.copy(q);
  components(v.floor(), r.floor());
  v.copy(p);
  r.copy(q);
  components(v.ceil(), r.ceil());
  v.copy(p);
  r.copy(q);
  components(v.round(), r.round());
  v.copy(p);
  r.copy(q);
  components(v.roundToZero(), r.roundToZero());
});

it("matches Vector3 component writes, lengths and aliased arithmetic", () => {
  const v = new F.Vector3(),
    r = new T.Vector3();
  const p = new F.Vector3(-2.75, 3.5, 0.25),
    q = new T.Vector3(-2.75, 3.5, 0.25);
  const u = new F.Vector3(4, -2, 1.5),
    t = new T.Vector3(4, -2, 1.5);
  components(v.setScalar(-2), r.setScalar(-2));
  components(v.setX(3.5), r.setX(3.5));
  components(v.setY(2.5), r.setY(2.5));
  components(v.setZ(1.5), r.setZ(1.5));
  components(v.setComponent(2, -7), r.setComponent(2, -7));
  expect(v.getComponent(2)).toBe(r.getComponent(2));
  components(v.copy(p), r.copy(q));
  components(v.clone(), r.clone());
  expect(v.equals(p)).toBe(r.equals(q));
  components(v.add(u), r.add(t));
  components(v.addScalar(-3), r.addScalar(-3));
  components(v.addVectors(v, p), r.addVectors(r, q));
  components(v.sub(u), r.sub(t));
  components(v.subScalar(0.5), r.subScalar(0.5));
  components(v.subVectors(p, v), r.subVectors(q, r));
  components(v.multiply(u), r.multiply(t));
  components(v.multiplyScalar(-0.25), r.multiplyScalar(-0.25));
  components(v.divide(u), r.divide(t));
  components(v.divideScalar(-2), r.divideScalar(-2));
  components(v.multiplyVectors(v, p), r.multiplyVectors(r, q));
  expect(v.equals(p)).toBe(r.equals(q));
  expect(v.length()).toBeCloseTo(r.length());
  expect(v.lengthSq()).toBeCloseTo(r.lengthSq());
  expect(v.manhattanLength()).toBeCloseTo(r.manhattanLength());
  expect(v.dot(u)).toBeCloseTo(r.dot(t));
  expect(v.distanceTo(u)).toBeCloseTo(r.distanceTo(t));
  expect(v.manhattanDistanceTo(u)).toBeCloseTo(r.manhattanDistanceTo(t));
  expect(v.angleTo(u)).toBeCloseTo(r.angleTo(t));
  components(v.cross(u), r.cross(t));
  components(v.projectOnVector(p), r.projectOnVector(q));
  components(v.reflect(u.normalize()), r.reflect(t.normalize()));
  components(v.normalize(), r.normalize());
  components(v.setLength(7), r.setLength(7));
  components(v.clampLength(2, 4), r.clampLength(2, 4));
  components(v.clampScalar(-1.5, 1.5), r.clampScalar(-1.5, 1.5));
  components(
    v.clamp(p.clone().min(u), p.clone().max(u)),
    r.clamp(q.clone().min(t), q.clone().max(t)),
  );
  components(v.lerp(p, 0.4), r.lerp(q, 0.4));
  components(v.lerpVectors(v, u, 1.25), r.lerpVectors(r, t, 1.25));
  components(v.negate(), r.negate());
  components(v.min(p), r.min(q));
  components(v.max(u), r.max(t));
  v.copy(p);
  r.copy(q);
  components(v.floor(), r.floor());
  v.copy(p);
  r.copy(q);
  components(v.ceil(), r.ceil());
  v.copy(p);
  r.copy(q);
  components(v.round(), r.round());
  v.copy(p);
  r.copy(q);
  components(v.roundToZero(), r.roundToZero());
});

it("matches Vector4 component writes, lengths and aliased arithmetic", () => {
  const v = new F.Vector4(),
    r = new T.Vector4();
  const p = new F.Vector4(-2.75, 3.5, 0.25, -4.5),
    q = new T.Vector4(-2.75, 3.5, 0.25, -4.5);
  const u = new F.Vector4(4, -2, 1.5, 3),
    t = new T.Vector4(4, -2, 1.5, 3);
  components(v.setScalar(-2), r.setScalar(-2));
  components(v.setX(3.5), r.setX(3.5));
  components(v.setY(2.5), r.setY(2.5));
  components(v.setZ(1.5), r.setZ(1.5));
  components(v.setW(0.5), r.setW(0.5));
  components(v.setComponent(3, -7), r.setComponent(3, -7));
  expect(v.getComponent(3)).toBe(r.getComponent(3));
  components(v.copy(p), r.copy(q));
  components(v.clone(), r.clone());
  expect(v.equals(p)).toBe(r.equals(q));
  components(v.add(u), r.add(t));
  components(v.addScalar(-3), r.addScalar(-3));
  components(v.addVectors(v, p), r.addVectors(r, q));
  components(v.sub(u), r.sub(t));
  components(v.subScalar(0.5), r.subScalar(0.5));
  components(v.subVectors(p, v), r.subVectors(q, r));
  components(v.multiply(u), r.multiply(t));
  components(v.multiplyScalar(-0.25), r.multiplyScalar(-0.25));
  components(v.divide(u), r.divide(t));
  components(v.divideScalar(-2), r.divideScalar(-2));
  expect(v.equals(p)).toBe(r.equals(q));
  expect(v.length()).toBeCloseTo(r.length());
  expect(v.lengthSq()).toBeCloseTo(r.lengthSq());
  expect(v.manhattanLength()).toBeCloseTo(r.manhattanLength());
  expect(v.dot(u)).toBeCloseTo(r.dot(t));
  components(v.normalize(), r.normalize());
  components(v.setLength(7), r.setLength(7));
  components(v.clampLength(2, 4), r.clampLength(2, 4));
  components(v.clampScalar(-1.5, 1.5), r.clampScalar(-1.5, 1.5));
  components(
    v.clamp(p.clone().min(u), p.clone().max(u)),
    r.clamp(q.clone().min(t), q.clone().max(t)),
  );
  components(v.lerp(p, 0.4), r.lerp(q, 0.4));
  components(v.lerpVectors(v, u, 1.25), r.lerpVectors(r, t, 1.25));
  components(v.negate(), r.negate());
  components(v.min(p), r.min(q));
  components(v.max(u), r.max(t));
  v.copy(p);
  r.copy(q);
  components(v.floor(), r.floor());
  v.copy(p);
  r.copy(q);
  components(v.ceil(), r.ceil());
  v.copy(p);
  r.copy(q);
  components(v.round(), r.round());
  v.copy(p);
  r.copy(q);
  components(v.roundToZero(), r.roundToZero());
  components(v.set(-2, 0, -1, 6), r.set(-2, 0, -1, 6));
  components(v.toArray([9], 1), r.toArray([9], 1));
});

it("reads offsets in packed values and samples identical component streams", () => {
  const data = new T.BufferAttribute(
    Float32Array.of(9, 9, 9, 9, 0.5, -8, 0.25, 2),
    4,
  );
  const v2 = new F.Vector2(),
    r2 = new T.Vector2();
  const v3 = new F.Vector3(),
    r3 = new T.Vector3();
  const v4 = new F.Vector4(),
    r4 = new T.Vector4();
  components(v2.fromBufferAttribute(data, 1), r2.fromBufferAttribute(data, 1));
  components(v4.fromBufferAttribute(data, 1), r4.fromBufferAttribute(data, 1));
  const values = [0.1, 0.5, 0.0, 0.88, 0.4, 0.63, 0.75, 0.99, 0.3];
  let a = 0,
    b = 0;
  const rng = { nextFloat01: () => values[a++] };
  const random = vi.spyOn(Math, "random").mockImplementation(() => values[b++]);
  try {
    components(F.sampleVectorComponents(rng, v2), r2.random());
    components(F.sampleVectorComponents(rng, v3), r3.random());
    components(F.sampleVectorComponents(rng, v4), r4.random());
  } finally {
    random.mockRestore();
  }
});

it("extracts matrix columns, translation, scale and axis angles from rotated coordinates", () => {
  const v = new F.Vector3(),
    r = new T.Vector3();
  const q = new F.Quaternion().setFromAxisAngle(new F.Vector3(0, 1, 0), 1.2);
  const angle = new T.Quaternion().setFromAxisAngle(
    new T.Vector3(0, 1, 0),
    1.2,
  );
  const m = new F.Matrix4().makeRotationFromQuaternion(q),
    t = new T.Matrix4().makeRotationFromQuaternion(angle);
  const a = new F.Vector4(),
    b = new T.Vector4();
  components(
    a.setAxisAngleFromQuaternion(q),
    b.setAxisAngleFromQuaternion(angle),
  );
  components(
    a.setAxisAngleFromRotationMatrix(m),
    b.setAxisAngleFromRotationMatrix(t),
  );
  m.scale(new F.Vector3(-2, 3, 0.5)).setPosition(4, -5, 8);
  t.scale(new T.Vector3(-2, 3, 0.5)).setPosition(4, -5, 8);
  components(a.setFromMatrixPosition(m), b.setFromMatrixPosition(t));
  components(a.applyMatrix4(m), b.applyMatrix4(t));
  components(v.setFromMatrixScale(m), r.setFromMatrixScale(t));
  components(v.setFromMatrixPosition(m), r.setFromMatrixPosition(t));
  const normal = new F.Matrix3().getNormalMatrix(m),
    other = new T.Matrix3().getNormalMatrix(t);
  for (let i = 0; i < 3; ++i) {
    components(v.setFromMatrixColumn(m, i), r.setFromMatrixColumn(t, i));
    components(
      v.setFromMatrix3Column(normal, i),
      r.setFromMatrix3Column(other, i),
    );
  }
  components(
    v.setFromEuler(new F.Euler(2, 1, 3)),
    r.setFromEuler(new T.Euler(2, 1, 3)),
  );
  components(v.applyMatrix3(normal), r.applyMatrix3(other));
  components(v.applyNormalMatrix(normal), r.applyNormalMatrix(other));
  components(v.applyQuaternion(q), r.applyQuaternion(angle));
  components(
    v.setFromSphericalCoords(3, 0.2, -2),
    r.setFromSphericalCoords(3, 0.2, -2),
  );
  components(
    v.setFromCylindricalCoords(2, -1, 4),
    r.setFromCylindricalCoords(2, -1, 4),
  );
  components(
    v.setFromColor({ r: 0.3, g: 0.1, b: 1.4 }),
    r.setFromColor(new T.Color(0.3, 0.1, 1.4)),
  );
});
