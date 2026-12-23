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
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function compareColor(actual, { json, hex, values }) {
  expect(actual.toJSON()).toBe(json);
  expect(actual.getHexString()).toBe(hex);
  expect(actual.getHex()).toBe(parseInt(hex, 16));
  for (let i = 0; i < 3; i++)
    expect(actual.native[i]).toBeCloseTo(values[i], 8);
}
it("decodes sRGB input and copies independent linear components", () => {
  const r187 = recording.inOrder("sRGB colors");
  const color = new Color();
  compareColor(color, r187("color"));
  for (const hex of [0x010203, 0x3366cc, 0xabcdef, 0xff0000]) {
    expect(color.setHex(hex)).toBe(color);
    compareColor(color, r187("color"));
  }
  compareColor(new Color(0x8caf32), r187("color"));
  compareColor(new Color("#88caff"), r187("color"));
  compareColor(new Color(0.25, 0.5, 0.75), r187("color"));
  color.setRGB(0.5, -0.2, 1.4);
  const clone = color.clone();
  expect(color.equals(clone)).toBe(true);
  clone.b = 0.4;
  expect(color.equals(clone)).toBe(false);
  color.copy(clone);
  compareColor(color, r187("color"));
  expect(color.toArray([0], 1)).toEqual([0, 0.5, -0.2, 0.4]);
  expect(() => color.setHex(Infinity)).toThrow(RangeError);
  expect(() => color.setRGB(2, NaN, 1)).toThrow(RangeError);
  compareColor(color, r187("color"));
});

it("reflects component edits in the material a native mesh already holds", () => {
  const r187 = recording.inOrder("material edits");
  const view = new MeshBasicMaterial();
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const mesh = new Mesh(geometry, view.native);
  const material = mesh.material;
  expect(material.color).toEqual([1, 1, 1, 1]);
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
  view.setValues(options);
  compareColor(view.color, r187("color"));
  const version = material.version;
  view.color.r = 0.65;
  view.color.g = 0.41;
  view.color.b = 0.2;
  expect(material.version).toBeGreaterThan(version);
  expect(material.color).toEqual([0.65, 0.41, 0.2, 1]);
  for (const side of [FrontSide, BackSide, DoubleSide]) {
    view.side = side;
    expect(view.side).toBe(r187("side"));
    expect(material.side).toBe(["front", "back", "double"][r187("ref.side")]);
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
    expect(material[field]).toBe(r187("field"));
  const copy = new MeshBasicMaterial();
  copy.copy(view);
  const clone = view.clone();
  view.color = new Color(0);
  expect(copy.native.color).toEqual([0.65, 0.41, 0.2, 1]);
  expect(clone.native.color).toEqual(copy.native.color);
  expect(copy.name).toBe("test");
  expect(copy.wireframe).toBe(true);
  expect(copy.native).not.toBe(view.native);
  expect(() => new MeshBasicMaterial({ side: 7 })).toThrow(RangeError);
  copy.dispose();
  clone.dispose();
  view.dispose();
  geometry.dispose();
  expect(material.disposed).toBe(true);
});
