import { expect, it } from "vitest";
import * as THREE from "three";
import {
  Box3,
  Sphere,
  Euler,
  Matrix4,
  Quaternion,
  Triangle,
  Vector2,
  Vector3,
  Vector4,
} from "../src/index.js";

it("preserves the omitted Z parameter and serializes Euler and quaternion components like r187", () => {
  expect(new Vector4().copy(new Vector3(3, -1, 2)).toArray()).toEqual(
    new THREE.Vector4().copy(new THREE.Vector3(3, -1, 2)).toArray(),
  );
  const v = new Vector3(2, 3, 4).set(6, -2);
  expect(v.toArray()).toEqual(new THREE.Vector3(2, 3, 4).set(6, -2).toArray());
  const angles = new Euler(1, -2, 3, "ZYX"),
    ref = new THREE.Euler(1, -2, 3, "ZYX");
  expect([...angles]).toEqual([...ref]);
  expect(angles.toArray([42], 1)).toEqual(ref.toArray([42], 1));
  const q = new Quaternion().setFromEuler(angles);
  expect(JSON.parse(JSON.stringify(q))).toEqual(
    new THREE.Quaternion().setFromEuler(ref).toJSON(),
  );
});
it("recovers a reflected affine matrix with the same signed scale as Three while retaining unsigned decomposition by default", () => {
  for (const scale of [
    [-2, 3, 5],
    [2, -3, 5],
    [2, 3, -5],
    [-2, -3, 5],
    [-2, -3, -5],
    [2, 3, 5],
  ]) {
    const reference = new THREE.Matrix4().compose(
      new THREE.Vector3(3, 2, 1),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.4, 0.7)),
      new THREE.Vector3(...scale),
    );
    const p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3();
    reference.decompose(p, q, s);
    const matrix = new Matrix4().fromArray(reference.elements),
      pos = new Vector3(),
      rotation = new Quaternion(),
      signed = new Vector3();
    matrix.decompose(pos, rotation, signed, true);
    expect(pos.toArray()).toEqual(p.toArray());
    signed
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(s.toArray()[i], 11));
    const recomposed = new Matrix4().compose(pos, rotation, signed);
    recomposed.elements.forEach((v, i) =>
      expect(v).toBeCloseTo(reference.elements[i], 11),
    );
    matrix.decompose(pos, rotation, signed);
    expect(signed.x).toBeGreaterThan(0);
  }
});
it("interpolates two-, three- and four-component values and clears degenerate outputs", () => {
  const g = new Triangle(
    new Vector3(),
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
  );
  const p = new Vector3(0.2, 0.5, 0);
  for (const [N, R] of [
    [Vector2, THREE.Vector2],
    [Vector3, THREE.Vector3],
    [Vector4, THREE.Vector4],
  ]) {
    const a = new N(1, 2, 3, 4),
      b = new N(5, 6, 7, 8),
      c = new N(-1, -2, -3, -4);
    const result = g.getInterpolation(p, a, b, c, a);
    const reference = THREE.Triangle.getInterpolation(
      new THREE.Vector3(0.2, 0.5, 0),
      new THREE.Vector3(),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new R(1, 2, 3, 4),
      new R(5, 6, 7, 8),
      new R(-1, -2, -3, -4),
      new R(),
    );
    result
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(reference.toArray()[i], 13));
    expect(new Triangle().getInterpolation(p, a, b, c, a)).toBeNull();
    expect(a.toArray().every((v) => v === 0)).toBe(true);
  }
});

it("matches r187 attribute bounds and bounding spheres, including empty inputs", () => {
  for (const points of [[], [-3, 8, 2, 4, -1, 2, 5, 7, 9]]) {
    const attr = new THREE.Float32BufferAttribute(points, 3);
    const native = new Box3()
      .setFromBufferAttribute(attr)
      .getBoundingSphere(new Sphere());
    const upstream = new THREE.Box3()
      .setFromBufferAttribute(attr)
      .getBoundingSphere(new THREE.Sphere());
    expect(native.center.toArray()).toEqual(upstream.center.toArray());
    expect(native.radius).toBeCloseTo(upstream.radius, 12);
  }
});
it("rotates native vectors through Euler and axis-angle quaternion composition", () => {
  const e = new Euler(0.3, 0.6, -0.7, "ZXY"),
    v = new Vector3(2, -3, 4),
    ref = new THREE.Vector3(2, -3, 4);
  const a = v.clone().applyQuaternion(new Quaternion().setFromEuler(e)),
    b = ref.clone().applyEuler(new THREE.Euler(...e));
  a.toArray().forEach((n, i) => expect(n).toBeCloseTo(b.toArray()[i], 12));
  const axis = new Vector3(3, 1, -2).normalize();
  v.applyQuaternion(new Quaternion().setFromAxisAngle(axis, -0.75));
  ref.applyAxisAngle(new THREE.Vector3(...axis), -0.75);
  v.toArray().forEach((n, i) => expect(n).toBeCloseTo(ref.toArray()[i], 12));
});
