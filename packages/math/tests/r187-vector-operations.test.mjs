import { expect, it, vi } from "vitest";
import * as F from "../src/index.js";
import { attribute, components } from "./r187-components.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches Vector2 component writes, lengths and aliased arithmetic", () => {
  const r187 = recording.inOrder("Vector2 component writes, lengths");

  const v = new F.Vector2();
  const p = new F.Vector2(-2.75, 3.5);
  const u = new F.Vector2(4, -2);
  components(v.setScalar(-2), [-2, -2]);
  components(v.setX(3.5), [3.5, -2]);
  components(v.setY(2.5), [3.5, 2.5]);
  components(v.setComponent(1, -7), [3.5, -7]);
  expect(v.getComponent(1)).toBe(-7);
  components(v.copy(p), [-2.75, 3.5]);
  components(v.clone(), [-2.75, 3.5]);
  expect(v.equals(p)).toBe(true);
  components(v.add(u), [1.25, 1.5]);
  components(v.addScalar(-3), [-1.75, -1.5]);
  components(v.addVectors(v, p), [-4.5, 2]);
  components(v.sub(u), [-8.5, 4]);
  components(v.subScalar(0.5), [-9, 3.5]);
  components(v.subVectors(p, v), [6.25, 0]);
  components(v.multiply(u), [25, -0]);
  components(v.multiplyScalar(-0.25), [-6.25, 0]);
  components(v.divide(u), [-1.5625, -0]);
  components(v.divideScalar(-2), [0.78125, 0]);
  expect(v.equals(p)).toBe(false);
  expect(v.length()).toBeCloseTo(0.78125);
  expect(v.lengthSq()).toBeCloseTo(r187("lengthSq"));
  expect(v.manhattanLength()).toBeCloseTo(0.78125);
  expect(v.dot(u)).toBeCloseTo(3.125);
  expect(v.distanceTo(u)).toBeCloseTo(r187("distanceTo"));
  expect(v.manhattanDistanceTo(u)).toBeCloseTo(5.21875);
  expect(v.angleTo(u)).toBeCloseTo(r187("angleTo"));
  expect(v.angle()).toBeCloseTo(0);
  expect(v.cross(u)).toBeCloseTo(-1.5625);
  components(v.normalize(), [1, 0]);
  components(v.setLength(7), [7, 0]);
  components(v.clampLength(2, 4), [4, 0]);
  components(v.clampScalar(-1.5, 1.5), [1.5, 0]);
  components(v.clamp(p.clone().min(u), p.clone().max(u)), [1.5, 0]);
  components(v.lerp(p, 0.4), r187("lerp"));
  components(v.lerpVectors(v, u, 1.25), r187("lerpVectors"));
  components(v.negate(), r187("negate"));
  components(v.min(p), r187("min"));
  components(v.max(u), r187("max"));
  v.copy(p);
  components(v.floor(), [-3, 3]);
  v.copy(p);
  components(v.ceil(), [-2, 4]);
  v.copy(p);
  components(v.round(), [-3, 4]);
  v.copy(p);
  components(v.roundToZero(), [-2, 3]);
});

it("matches Vector3 component writes, lengths and aliased arithmetic", () => {
  const r187 = recording.inOrder("Vector3 component writes, lengths");

  const v = new F.Vector3();
  const p = new F.Vector3(-2.75, 3.5, 0.25);
  const u = new F.Vector3(4, -2, 1.5);
  components(v.setScalar(-2), [-2, -2, -2]);
  components(v.setX(3.5), [3.5, -2, -2]);
  components(v.setY(2.5), [3.5, 2.5, -2]);
  components(v.setZ(1.5), [3.5, 2.5, 1.5]);
  components(v.setComponent(2, -7), [3.5, 2.5, -7]);
  expect(v.getComponent(2)).toBe(-7);
  components(v.copy(p), [-2.75, 3.5, 0.25]);
  components(v.clone(), [-2.75, 3.5, 0.25]);
  expect(v.equals(p)).toBe(true);
  components(v.add(u), [1.25, 1.5, 1.75]);
  components(v.addScalar(-3), [-1.75, -1.5, -1.25]);
  components(v.addVectors(v, p), [-4.5, 2, -1]);
  components(v.sub(u), [-8.5, 4, -2.5]);
  components(v.subScalar(0.5), [-9, 3.5, -3]);
  components(v.subVectors(p, v), [6.25, 0, 3.25]);
  components(v.multiply(u), [25, -0, 4.875]);
  components(v.multiplyScalar(-0.25), [-6.25, 0, -1.21875]);
  components(v.divide(u), [-1.5625, -0, -0.8125]);
  components(v.divideScalar(-2), [0.78125, 0, 0.40625]);
  components(v.multiplyVectors(v, p), r187("multiplyVectors"));
  expect(v.equals(p)).toBe(false);
  expect(v.length()).toBeCloseTo(r187("length"));
  expect(v.lengthSq()).toBeCloseTo(r187("lengthSq"));
  expect(v.manhattanLength()).toBeCloseTo(2.25);
  expect(v.dot(u)).toBeCloseTo(r187("dot"));
  expect(v.distanceTo(u)).toBeCloseTo(r187("distanceTo"));
  expect(v.manhattanDistanceTo(u)).toBeCloseTo(r187("manhattanDistanceTo"));
  expect(v.angleTo(u)).toBeCloseTo(r187("angleTo"));
  components(v.cross(u), r187("cross"));
  components(v.projectOnVector(p), r187("projectOnVector"));
  components(v.reflect(u.normalize()), r187("reflect"));
  components(v.normalize(), r187("normalize"));
  components(v.setLength(7), r187("setLength"));
  components(v.clampLength(2, 4), r187("clampLength"));
  components(v.clampScalar(-1.5, 1.5), r187("clampScalar"));
  components(v.clamp(p.clone().min(u), p.clone().max(u)), r187("clamp"));
  components(v.lerp(p, 0.4), r187("lerp"));
  components(v.lerpVectors(v, u, 1.25), r187("lerpVectors"));
  components(v.negate(), r187("negate"));
  components(v.min(p), r187("min"));
  components(v.max(u), r187("max"));
  v.copy(p);
  components(v.floor(), [-3, 3, 0]);
  v.copy(p);
  components(v.ceil(), [-2, 4, 1]);
  v.copy(p);
  components(v.round(), [-3, 4, 0]);
  v.copy(p);
  components(v.roundToZero(), [-2, 3, 0]);
});

it("matches Vector4 component writes, lengths and aliased arithmetic", () => {
  const r187 = recording.inOrder("Vector4 component writes, lengths");

  const v = new F.Vector4();
  const p = new F.Vector4(-2.75, 3.5, 0.25, -4.5);
  const u = new F.Vector4(4, -2, 1.5, 3);
  components(v.setScalar(-2), [-2, -2, -2, -2]);
  components(v.setX(3.5), [3.5, -2, -2, -2]);
  components(v.setY(2.5), [3.5, 2.5, -2, -2]);
  components(v.setZ(1.5), [3.5, 2.5, 1.5, -2]);
  components(v.setW(0.5), [3.5, 2.5, 1.5, 0.5]);
  components(v.setComponent(3, -7), [3.5, 2.5, 1.5, -7]);
  expect(v.getComponent(3)).toBe(-7);
  components(v.copy(p), [-2.75, 3.5, 0.25, -4.5]);
  components(v.clone(), [-2.75, 3.5, 0.25, -4.5]);
  expect(v.equals(p)).toBe(true);
  components(v.add(u), [1.25, 1.5, 1.75, -1.5]);
  components(v.addScalar(-3), [-1.75, -1.5, -1.25, -4.5]);
  components(v.addVectors(v, p), [-4.5, 2, -1, -9]);
  components(v.sub(u), [-8.5, 4, -2.5, -12]);
  components(v.subScalar(0.5), [-9, 3.5, -3, -12.5]);
  components(v.subVectors(p, v), [6.25, 0, 3.25, 8]);
  components(v.multiply(u), [25, -0, 4.875, 24]);
  components(v.multiplyScalar(-0.25), [-6.25, 0, -1.21875, -6]);
  components(v.divide(u), [-1.5625, -0, -0.8125, -2]);
  components(v.divideScalar(-2), [0.78125, 0, 0.40625, 1]);
  expect(v.equals(p)).toBe(false);
  expect(v.length()).toBeCloseTo(r187("length"));
  expect(v.lengthSq()).toBeCloseTo(r187("lengthSq"));
  expect(v.manhattanLength()).toBeCloseTo(2.1875);
  expect(v.dot(u)).toBeCloseTo(r187("dot"));
  components(v.normalize(), r187("normalize"));
  components(v.setLength(7), r187("setLength"));
  components(v.clampLength(2, 4), r187("clampLength"));
  components(v.clampScalar(-1.5, 1.5), r187("clampScalar"));
  components(v.clamp(p.clone().min(u), p.clone().max(u)), r187("clamp"));
  components(v.lerp(p, 0.4), r187("lerp"));
  components(v.lerpVectors(v, u, 1.25), r187("lerpVectors"));
  components(v.negate(), r187("negate"));
  components(v.min(p), r187("min"));
  components(v.max(u), r187("max"));
  v.copy(p);
  components(v.floor(), [-3, 3, 0, -5]);
  v.copy(p);
  components(v.ceil(), [-2, 4, 1, -4]);
  v.copy(p);
  components(v.round(), [-3, 4, 0, -4]);
  v.copy(p);
  components(v.roundToZero(), [-2, 3, 0, -4]);
  components(v.set(-2, 0, -1, 6), [-2, 0, -1, 6]);
  components(v.toArray([9], 1), r187("r 2"));
});

it("reads offsets in packed values and samples identical component streams", () => {
  const data = attribute(Float32Array.of(9, 9, 9, 9, 0.5, -8, 0.25, 2), 4);
  const v2 = new F.Vector2();
  const v3 = new F.Vector3();
  const v4 = new F.Vector4();
  components(v2.fromBufferAttribute(data, 1), [0.5, -8]);
  components(v4.fromBufferAttribute(data, 1), [0.5, -8, 0.25, 2]);
  const values = [0.1, 0.5, 0.0, 0.88, 0.4, 0.63, 0.75, 0.99, 0.3];
  let a = 0,
    b = 0;
  const rng = { nextFloat01: () => values[a++] };
  const random = vi.spyOn(Math, "random").mockImplementation(() => values[b++]);
  try {
    components(F.sampleVectorComponents(rng, v2), [0.1, 0.5]);
    components(F.sampleVectorComponents(rng, v3), [0, 0.88, 0.4]);
    components(F.sampleVectorComponents(rng, v4), [0.63, 0.75, 0.99, 0.3]);
  } finally {
    random.mockRestore();
  }
});

it("extracts matrix columns, translation, scale and axis angles from rotated coordinates", () => {
  const r187 = recording.inOrder("extracts matrix columns, translation, scale");

  const v = new F.Vector3();
  const q = new F.Quaternion().setFromAxisAngle(new F.Vector3(0, 1, 0), 1.2);
  const m = new F.Matrix4().makeRotationFromQuaternion(q);
  const a = new F.Vector4();
  components(a.setAxisAngleFromQuaternion(q), [0, 1, 0, 1.2]);
  components(
    a.setAxisAngleFromRotationMatrix(m),
    r187("setAxisAngleFromRotationMatrix"),
  );
  m.scale(new F.Vector3(-2, 3, 0.5)).setPosition(4, -5, 8);
  components(a.setFromMatrixPosition(m), [4, -5, 8, 1]);
  components(a.applyMatrix4(m), r187("applyMatrix4"));
  components(v.setFromMatrixScale(m), [2, 3, 0.5]);
  components(v.setFromMatrixPosition(m), [4, -5, 8]);
  const normal = new F.Matrix3().getNormalMatrix(m);
  for (let i = 0; i < 3; ++i) {
    components(v.setFromMatrixColumn(m, i), r187("setFromMatrixColumn"));
    components(v.setFromMatrix3Column(normal, i), r187("setFromMatrix3Column"));
  }
  components(v.setFromEuler(new F.Euler(2, 1, 3)), [2, 1, 3]);
  components(v.applyMatrix3(normal), r187("applyMatrix3"));
  components(v.applyNormalMatrix(normal), r187("applyNormalMatrix"));
  components(v.applyQuaternion(q), r187("applyQuaternion"));
  components(
    v.setFromSphericalCoords(3, 0.2, -2),
    r187("setFromSphericalCoords"),
  );
  components(
    v.setFromCylindricalCoords(2, -1, 4),
    r187("setFromCylindricalCoords"),
  );
  components(v.setFromColor({ r: 0.3, g: 0.1, b: 1.4 }), [0.3, 0.1, 1.4]);
});
