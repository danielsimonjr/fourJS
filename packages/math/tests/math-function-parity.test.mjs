import { expect, it } from "vitest";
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
import { attribute } from "./r187-components.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("preserves the omitted Z parameter and serializes Euler and quaternion components like r187", () => {
  const r187 = recording.inOrder("preserves the omitted Z parameter");

  expect(new Vector4().copy(new Vector3(3, -1, 2)).toArray()).toEqual([
    3, -1, 2, 1,
  ]);
  const v = new Vector3(2, 3, 4).set(6, -2);
  expect(v.toArray()).toEqual([6, -2, 4]);
  const angles = new Euler(1, -2, 3, "ZYX");
  expect([...angles]).toEqual([1, -2, 3, "ZYX"]);
  expect(angles.toArray([42], 1)).toEqual(r187("ref"));
  const q = new Quaternion().setFromEuler(angles);
  expect(JSON.parse(JSON.stringify(q))).toEqual(r187("toJSON"));
});
it("recovers a reflected affine matrix with the same signed scale as Three while retaining unsigned decomposition by default", () => {
  const r187 = recording.inOrder("recovers a reflected affine matrix with");

  for (const scale of [
    [-2, 3, 5],
    [2, -3, 5],
    [2, 3, -5],
    [-2, -3, 5],
    [-2, -3, -5],
    [2, 3, 5],
  ]) {
    const matrix = new Matrix4().fromArray(r187("reference")),
      pos = new Vector3(),
      rotation = new Quaternion(),
      signed = new Vector3();
    matrix.decompose(pos, rotation, signed, true);
    expect(pos.toArray()).toEqual(r187("p"));
    signed.toArray().forEach((v, i) => expect(v).toBeCloseTo(r187("s"), 11));
    const recomposed = new Matrix4().compose(pos, rotation, signed);
    recomposed.elements.forEach((v, i) =>
      expect(v).toBeCloseTo(r187("reference 2"), 11),
    );
    matrix.decompose(pos, rotation, signed);
    expect(signed.x).toBeGreaterThan(0);
  }
});
it("interpolates two-, three- and four-component values and clears degenerate outputs", () => {
  const r187 = recording.inOrder("interpolates two-, three-");

  const g = new Triangle(
    new Vector3(),
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
  );
  const p = new Vector3(0.2, 0.5, 0);
  for (const N of [Vector2, Vector3, Vector4]) {
    const a = new N(1, 2, 3, 4),
      b = new N(5, 6, 7, 8),
      c = new N(-1, -2, -3, -4);
    const result = g.getInterpolation(p, a, b, c, a);
    result
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(r187("reference"), 13));
    expect(new Triangle().getInterpolation(p, a, b, c, a)).toBeNull();
    expect(a.toArray().every((v) => v === 0)).toBe(true);
  }
});

it("matches r187 attribute bounds and bounding spheres, including empty inputs", () => {
  const r187 = recording.inOrder("attribute bounds and bounding spheres");

  for (const points of [[], [-3, 8, 2, 4, -1, 2, 5, 7, 9]]) {
    const attr = attribute(Float32Array.from(points), 3);
    const native = new Box3()
      .setFromBufferAttribute(attr)
      .getBoundingSphere(new Sphere());
    expect(native.center.toArray()).toEqual(r187("center"));
    expect(native.radius).toBeCloseTo(r187("radius"), 12);
  }
});
it("rotates native vectors through Euler and axis-angle quaternion composition", () => {
  const r187 = recording.inOrder("rotates native vectors through Euler");

  const e = new Euler(0.3, 0.6, -0.7, "ZXY"),
    v = new Vector3(2, -3, 4);
  const a = v.clone().applyQuaternion(new Quaternion().setFromEuler(e));
  a.toArray().forEach((n, i) => expect(n).toBeCloseTo(r187("b"), 12));
  const axis = new Vector3(3, 1, -2).normalize();
  v.applyQuaternion(new Quaternion().setFromAxisAngle(axis, -0.75));
  v.toArray().forEach((n, i) => expect(n).toBeCloseTo(r187("ref"), 12));
});
