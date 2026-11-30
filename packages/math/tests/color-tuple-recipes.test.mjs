import { expect, it } from "vitest";
import * as reference from "three";
import {
  ColorManagement,
  Vector3,
  Matrix3,
  unpackRgbHex,
  packRgbHex,
  rgbToHSL,
  hslToRGB,
} from "../src/index.ts";

it("matches reference tuple arithmetic, matrix operations and array interchange", () => {
  const a = [-0.5, 0.6, 1.4],
    b = [0.2, 1.5, -0.1];
  const first = new reference.Color(...a),
    second = new reference.Color(...b);
  const v = new Vector3().fromArray(a),
    w = new Vector3().fromArray(b);
  const compare = (color, vector) =>
    color
      .toArray()
      .forEach((component, i) =>
        expect(vector.toArray([])[i]).toBeCloseTo(component, 13),
      );
  compare(first.clone().add(second), v.clone().add(w));
  compare(
    new reference.Color().addColors(first, second),
    new Vector3().addVectors(v, w),
  );
  compare(first.clone().addScalar(-0.4), v.clone().addScalar(-0.4));
  compare(first.clone().sub(second), v.clone().sub(w).max(new Vector3()));
  compare(first.clone().multiply(second), v.clone().multiply(w));
  compare(first.clone().multiplyScalar(-0.2), v.clone().multiplyScalar(-0.2));
  compare(first.clone().lerp(second, 1.2), v.clone().lerp(w, 1.2));
  compare(
    new reference.Color().lerpColors(first, second, 0.2),
    new Vector3().lerpVectors(v, w, 0.2),
  );
  const matrix = [2, 3, 5, -7, 11, 13, 17, 19, 23];
  compare(
    first.clone().applyMatrix3(new reference.Matrix3().set(...matrix)),
    v.clone().applyMatrix3(new Matrix3().set(...matrix)),
  );
  expect(
    new reference.Color().setFromVector3(new reference.Vector3(...a)).toArray(),
  ).toEqual(v.toArray([]));
  expect(new reference.Color().copy(first).equals(first)).toBe(
    a.every((c, i) => c === [...a][i]),
  );
  expect([...first]).toEqual([...a]);
  const storage = [0, ...a, 9];
  expect(new reference.Color().fromArray(storage, 1).toArray([], 2)).toEqual(
    new Vector3().fromArray(storage, 1).toArray([], 2),
  );
  const attr = new reference.BufferAttribute(
    new Uint8Array([255, 0, 64, 12, 24, 48]),
    3,
    true,
  );
  expect(new reference.Color().fromBufferAttribute(attr, 1).toArray()).toEqual([
    12 / 255,
    24 / 255,
    48 / 255,
  ]);
});

it("matches tuple construction, managed RGB/HSL readback and six-digit JSON colors", () => {
  const manager = new ColorManagement(),
    color = new reference.Color();
  expect(color.setScalar(0.3).toArray()).toEqual(Array(3).fill(0.3));
  expect(color.set(0x01000f).toArray()).toEqual(unpackRgbHex(0x01000f));
  expect(color.getHexString()).toBe(
    packRgbHex(color.toArray()).toString(16).padStart(6, "0"),
  );
  expect(color.toJSON()).toBe(packRgbHex(color.toArray()));
  const rgb = manager.colorSpaceToWorking([0.1, 0.7, 0.9], "srgb");
  expect(color.setRGB(0.1, 0.7, 0.9, "srgb").toArray()).toEqual(rgb);
  const read = color.getRGB({}, "srgb");
  expect([read.r, read.g, read.b]).toEqual(
    manager.workingToColorSpace([...rgb], "srgb"),
  );
  const native = manager.colorSpaceToWorking(
    hslToRGB([0.43, 0.8, 0.6], [0, 0, 0]),
    "srgb",
  );
  color
    .setHSL(0.43, 0.8, 0.6, "srgb")
    .toArray()
    .forEach((v, i) => expect(v).toBeCloseTo(native[i], 12));
  const pose = color.getHSL({}, "srgb");
  const hsl = rgbToHSL(
    manager.workingToColorSpace([...native], "srgb"),
    [0, 0, 0],
  );
  [pose.h, pose.s, pose.l].forEach((v, i) => expect(v).toBeCloseTo(hsl[i], 12));
});
