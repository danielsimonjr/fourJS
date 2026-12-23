import { expect, it } from "vitest";
import {
  ColorManagement,
  Vector3,
  Matrix3,
  unpackRgbHex,
  packRgbHex,
  rgbToHSL,
  hslToRGB,
} from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches reference tuple arithmetic, matrix operations and array interchange", () => {
  const r187 = recording.inOrder("reference tuple arithmetic, matrix");

  const a = [-0.5, 0.6, 1.4],
    b = [0.2, 1.5, -0.1];
  const v = new Vector3().fromArray(a),
    w = new Vector3().fromArray(b);
  const compare = (color, vector) =>
    Array.from(color).forEach((component, i) =>
      expect(vector.toArray([])[i]).toBeCloseTo(component, 13),
    );
  compare(r187("add"), v.clone().add(w));
  compare(r187("addColors"), new Vector3().addVectors(v, w));
  compare(r187("addScalar"), v.clone().addScalar(-0.4));
  compare([0, 0, 1.5], v.clone().sub(w).max(new Vector3()));
  compare(r187("multiply"), v.clone().multiply(w));
  compare(r187("multiplyScalar"), v.clone().multiplyScalar(-0.2));
  compare(r187("lerp"), v.clone().lerp(w, 1.2));
  compare(r187("lerpColors"), new Vector3().lerpVectors(v, w, 0.2));
  const matrix = [2, 3, 5, -7, 11, 13, 17, 19, 23];
  compare(
    r187("applyMatrix3"),
    v.clone().applyMatrix3(new Matrix3().set(...matrix)),
  );
  expect(v.toArray([])).toEqual([-0.5, 0.6, 1.4]);
  const storage = [0, ...a, 9];
  expect(new Vector3().fromArray(storage, 1).toArray([], 2)).toEqual(
    r187("fromArray"),
  );
});

it("matches tuple construction, managed RGB/HSL readback and six-digit JSON colors", () => {
  const r187 = recording.inOrder("tuple construction, managed RGB/HSL");

  const manager = new ColorManagement();
  expect(unpackRgbHex(0x01000f)).toEqual(r187("set"));
  expect(packRgbHex(r187("color")).toString(16).padStart(6, "0")).toBe(
    "01000f",
  );
  expect(packRgbHex(r187("color 2"))).toBe(65551);
  const rgb = manager.colorSpaceToWorking([0.1, 0.7, 0.9], "srgb");
  expect(rgb).toEqual(r187("setRGB"));
  expect(manager.workingToColorSpace([...rgb], "srgb")).toEqual(r187("read"));
  const native = manager.colorSpaceToWorking(
    hslToRGB([0.43, 0.8, 0.6], [0, 0, 0]),
    "srgb",
  );
  r187("setHSL").forEach((v, i) => expect(v).toBeCloseTo(native[i], 12));
  const hsl = rgbToHSL(
    manager.workingToColorSpace([...native], "srgb"),
    [0, 0, 0],
  );
  r187("pose").forEach((v, i) => expect(v).toBeCloseTo(hsl[i], 12));
});
