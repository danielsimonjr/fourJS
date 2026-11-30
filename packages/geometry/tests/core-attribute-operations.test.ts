import { expect, it } from "vitest";
import * as T from "three";
import { Matrix3, Matrix4 } from "@fourjs/math";
import {
  BufferAttribute,
  Float16BufferAttribute,
  copyAttributeElement,
  setAttributeElement,
  transformAttribute,
} from "../src/index.js";
it("matches normalized scalar writes and raw copies against r187", () => {
  for (const Type of [
    Float32Array,
    Int8Array,
    Uint8Array,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
  ]) {
    const source = new BufferAttribute(new Type(12), 4, true),
      ref = new T.BufferAttribute(new Type(12), 4, true);
    for (const [i, values] of [
      [0, [0.1, 0.8, 0.3, 1]],
      [1, [0.9, 0.12, 0.21, 0.45]],
    ] as const) {
      setAttributeElement(source, i, ...values);
      ref.setXYZW(i, values[0], values[1], values[2], values[3]);
    }
    copyAttributeElement(source, 2, source, 1);
    ref.copyAt(2, ref, 1);
    expect(source.array).toEqual(ref.array);
    expect(source.version).toBeGreaterThan(0);
  }
});
it("transforms points, directions, normals and UVs without changing trailing components", () => {
  const m = new Matrix4().makeScale(0.5, 1.5, 2),
    tm = new T.Matrix4().fromArray(m.elements);
  const n = new Matrix3().getNormalMatrix(m),
    tn = new T.Matrix3().getNormalMatrix(tm);
  for (const mode of ["point", "normal", "direction"] as const) {
    const src = new BufferAttribute(
        new Float32Array([0.2, 0.4, 0.6, 0.8, -0.3, 0.7, 0.1, 1]),
        4,
      ),
      ref = new T.BufferAttribute(src.array.slice(), 4);
    transformAttribute(src, mode === "normal" ? n : m, mode);
    if (mode === "point") ref.applyMatrix4(tm);
    else if (mode === "normal") ref.applyNormalMatrix(tn);
    else ref.transformDirection(tm);
    expect(Array.from(src.array)).toEqual(Array.from(ref.array));
  }
  const uv = new Float16BufferAttribute(new Uint16Array(2), 2);
  setAttributeElement(uv, 0, 0.5, 1);
  transformAttribute(uv, new Matrix3().set(2, 0, 1, 0, 2, -1, 0, 0, 1));
  expect(Array.from(uv.toFloat32())).toEqual([2, 1]);
  const xyz = new BufferAttribute(new Float32Array([1, 2, 3]), 3);
  transformAttribute(xyz, new Matrix3());
  expect(xyz.array).toEqual(new Float32Array([1, 2, 3]));
  expect(() => transformAttribute(uv, m)).toThrow();
  expect(() => transformAttribute(xyz, n, "direction")).toThrow();
  expect(() => transformAttribute(xyz, m, "normal")).toThrow();
  expect(() => transformAttribute(xyz, m, "bad" as "point")).toThrow();
  expect(() => setAttributeElement(uv, 0)).toThrow();
  expect(() => setAttributeElement(uv, 0, 1, 2, 3)).toThrow();
  for (const [to, from] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [0.5, 0],
    [0, 0.5],
  ])
    expect(() => copyAttributeElement(xyz, to, xyz, from)).toThrow();
  expect(() => copyAttributeElement(uv, 0, xyz, 0)).toThrow();
});
