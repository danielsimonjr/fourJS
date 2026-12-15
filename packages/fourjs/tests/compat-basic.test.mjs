import * as T from "three";
import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import {
  BackSide,
  Color,
  DoubleSide,
  FrontSide,
  MeshBasicMaterial,
} from "../src/compat/basic.js";

function compareColor(actual, ref) {
  expect(actual.toJSON()).toBe(ref.toJSON());
  expect(actual.getHexString()).toBe(ref.getHexString());
  expect(actual.getHex()).toBe(ref.getHex());
  const values = ref.toArray([]);
  for (let i = 0; i < 3; i++)
    expect(actual.native[i]).toBeCloseTo(values[i], 8);
}
it("decodes sRGB input and copies independent linear components", () => {
  const ref = new T.Color();
  const color = new Color();
  compareColor(color, ref);
  for (const hex of [0x010203, 0x3366cc, 0xabcdef, 0xff0000]) {
    ref.setHex(hex);
    expect(color.setHex(hex)).toBe(color);
    compareColor(color, ref);
  }
  compareColor(new Color(0x8caf32), new T.Color(0x8caf32));
  compareColor(new Color("#88caff"), new T.Color("#88caff"));
  compareColor(new Color(0.25, 0.5, 0.75), new T.Color(0.25, 0.5, 0.75));
  ref.setRGB(0.5, -0.2, 1.4);
  color.setRGB(0.5, -0.2, 1.4);
  const other = ref.clone(),
    clone = color.clone();
  expect(color.equals(clone)).toBe(ref.equals(other));
  other.b = clone.b = 0.4;
  expect(color.equals(clone)).toBe(ref.equals(other));
  ref.copy(other);
  color.copy(clone);
  compareColor(color, ref);
  expect(color.toArray([0], 1)).toEqual(ref.toArray([0], 1));
  expect(() => color.setHex(Infinity)).toThrow(RangeError);
  expect(() => color.setRGB(2, NaN, 1)).toThrow(RangeError);
  compareColor(color, ref);
});

it("reflects component edits in the material a native mesh already holds", () => {
  const ref = new T.MeshBasicMaterial();
  const view = new MeshBasicMaterial();
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const mesh = new Mesh(geometry, view.native);
  const material = mesh.material;
  expect(material.color).toEqual([...ref.color.toArray(), 1]);
  const options = {
    color: 0x123456,
    name: "test",
    transparent: true,
    depthWrite: false,
    depthTest: false,
    wireframe: true,
    vertexColors: true,
    visible: false,
    colorWrite: false,
    opacity: 0.35,
  };
  ref.setValues(options);
  view.setValues(options);
  compareColor(view.color, ref.color);
  const version = material.version;
  ref.color.r = view.color.r = 0.65;
  ref.color.g = view.color.g = 0.41;
  ref.color.b = view.color.b = 0.2;
  expect(material.version).toBeGreaterThan(version);
  expect(material.color).toEqual([...ref.color.toArray(), 1]);
  for (const side of [FrontSide, BackSide, DoubleSide]) {
    ref.side = side;
    view.side = side;
    expect(view.side).toBe(ref.side);
    expect(material.side).toBe(["front", "back", "double"][ref.side]);
  }
  for (const field of [
    "transparent",
    "depthTest",
    "depthWrite",
    "colorWrite",
    "opacity",
    "visible",
    "vertexColors",
  ])
    expect(material[field]).toBe(ref[field]);
  const expected = new T.MeshBasicMaterial();
  expected.copy(ref);
  const copy = new MeshBasicMaterial();
  copy.copy(view);
  const clone = view.clone();
  view.color = new Color(0);
  expect(copy.native.color).toEqual([...expected.color.toArray(), 1]);
  expect(clone.native.color).toEqual(copy.native.color);
  expect(copy.name).toBe(expected.name);
  expect(copy.wireframe).toBe(expected.wireframe);
  expect(copy.native).not.toBe(view.native);
  expect(() => new MeshBasicMaterial({ side: 7 })).toThrow(RangeError);
  copy.dispose();
  clone.dispose();
  view.dispose();
  geometry.dispose();
  ref.dispose();
  expected.dispose();
  expect(material.disposed).toBe(true);
});
