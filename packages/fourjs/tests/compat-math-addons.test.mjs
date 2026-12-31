import { expect, it, vi } from "vitest";
import * as F from "../src/compat/three.js";
import { Capsule } from "../src/compat/addons/math/Capsule.js";
import { OBB } from "../src/compat/addons/math/OBB.js";
import { MeshSurfaceSampler } from "../src/compat/addons/math/MeshSurfaceSampler.js";
import { ColorConverter } from "../src/compat/addons/math/ColorConverter.js";
import * as spaces from "../src/compat/addons/math/ColorSpaces.js";
import { Lut, ColorMapKeywords } from "../src/compat/addons/math/Lut.js";

it("exposes a mutable capsule axis and tests oriented bounds", () => {
  const a = new F.Vector3(0, 0, 1),
    b = new F.Vector3(0, 1, 1);
  const capsule = new Capsule(a, b, 0.25);
  expect(capsule.start).toBe(a);
  expect(capsule.end).toBe(b);
  const clone = capsule.clone();
  capsule.start = new F.Vector3(5, 0, 1);
  capsule.end = new F.Vector3(5, 1, 1);
  const box = new F.Box3(new F.Vector3(-2, -1, -1), new F.Vector3(2, 1, 1));
  expect(capsule.intersectsBox(box)).toBe(false);
  expect(clone.intersectsBox(box)).toBe(true);
  expect(clone.getCenter(new F.Vector3()).toArray()).toEqual([0, 0.5, 1]);
  const oriented = new OBB()
    .fromBox3(box)
    .applyMatrix4(new F.Matrix4().makeRotationZ(Math.PI / 2));
  expect(oriented.containsPoint(new F.Vector3(0, 1.5, 0))).toBe(true);
  expect(oriented.containsPoint(new F.Vector3(1.5, 0, 0))).toBe(false);
  const ray = new F.Ray(new F.Vector3(0, 5, 0), new F.Vector3(0, -1, 0));
  expect(oriented.intersectRay(ray, new F.Vector3()).y).toBeCloseTo(2);
});

it("round-trips HSV values and registers independent RGB definitions", () => {
  const c = new F.Color();
  expect(ColorConverter.setHSV(c, 1 + 1 / 3, 0.5, 0.75)).toBe(c);
  const target = {};
  expect(ColorConverter.getHSV(c, target)).toBe(target);
  expect(target.h).toBeCloseTo(1 / 3);
  expect(target.s).toBeCloseTo(0.5);
  expect(target.v).toBeCloseTo(0.75);
  for (const [name, definition] of [
    [spaces.ExtendedSRGBColorSpace, spaces.ExtendedSRGBColorSpaceImpl],
    [spaces.DisplayP3ColorSpace, spaces.DisplayP3ColorSpaceImpl],
    [spaces.LinearDisplayP3ColorSpace, spaces.LinearDisplayP3ColorSpaceImpl],
    [spaces.LinearRec2020ColorSpace, spaces.LinearRec2020ColorSpaceImpl],
  ]) {
    const current = F.ColorManagement.spaces[name];
    expect(definition.toXYZ).not.toBe(current.toXYZ);
    expect(definition.toXYZ.elements).toEqual(current.toXYZ.elements);
    F.ColorManagement.define({ [name]: definition });
    const v = new F.Color().setRGB(0.05, 0.2, 0.4, name);
    const result = v.getRGB({}, name);
    expect(result.g).toBeCloseTo(0.2, 4);
  }
});

it("maps scalars to an inclusive color table and renders an ordered canvas legend", () => {
  const lut = new Lut("grayscale", 4).setMin(-1).setMax(1);
  expect(lut.getColor(-10).getHex()).toBe(0);
  expect(lut.getColor(3).getHex()).toBe(0xffffff);
  expect(lut.getColor(0)).toBe(lut.lut[2]);
  expect(new Lut("missing").map).toBe(ColorMapKeywords.rainbow);
  const copy = new Lut().set(lut);
  const data = new Uint8ClampedArray(16);
  const putImageData = vi.fn();
  const ctx = { getImageData: () => ({ data }), putImageData };
  const canvas = { style: {}, getContext: () => ctx };
  vi.stubGlobal("document", { createElementNS: () => canvas });
  try {
    expect(lut.createCanvas()).toBe(canvas);
    expect(canvas).toMatchObject({ width: 1, height: 4 });
    expect(data[0]).toBeGreaterThan(data[12]);
    expect(putImageData).toHaveBeenCalledWith({ data }, 0, 0);
    lut
      .addColorMap("test-blue", [
        [0, 0],
        [1, 255],
      ])
      .setColorMap("test-blue", 2);
    expect(lut.getColor(1).getHex()).toBe(255);
    expect(copy.getColor(1).getHex()).toBe(0xffffff);
    expect(() => lut.addColorMap("test-blue", [[0.4, 1]])).toThrow();
    expect(ColorMapKeywords["test-blue"][1][1]).toBe(255);
  } finally {
    vi.unstubAllGlobals();
    delete ColorMapKeywords["test-blue"];
  }
  expect(() => lut.setColorMap("rainbow", 65537)).toThrow();
  expect(() => lut.updateCanvas({ getContext: () => null })).toThrow(/2D/);
  expect(() => lut.getColor(NaN)).toThrow(/finite/);
  expect(
    lut.setMin(-Number.MAX_VALUE).setMax(Number.MAX_VALUE).getColor(0),
  ).toBe(lut.lut[1]);
});

it("weights two disjoint faces and interpolates normals, colors and UVs deterministically", () => {
  const g = new F.BufferGeometry();
  const attr = (name, values, n) =>
    g.setAttribute(name, new F.Float32BufferAttribute(values, n));
  attr("position", [0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 0], 3);
  attr("weight", [0, 0, 0, 1, 1, 1], 1);
  attr("color", [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 3);
  attr("uv", [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 2);
  g.setIndex([0, 1, 2, 3, 4, 5]);
  const mesh = new F.Mesh(g);
  const sampler = new MeshSurfaceSampler(mesh)
    .setWeightAttribute("weight")
    .setRandomGenerator(() => 0.25)
    .build();
  const p = new F.Vector3(),
    n = new F.Vector3(),
    color = new F.Color(),
    uv = new F.Vector2();
  expect(sampler.sample(p, n, color, uv)).toBe(sampler);
  expect(p.toArray()).toEqual([5.25, 0.5, 0]);
  expect(uv.toArray()).toEqual([0.25, 0.5]);
  expect(color.toArray()).toEqual([0.25, 0.25, 0.5]);
  expect(n.toArray()).toEqual([0, 0, 1]);
  sampler.setWeightAttribute(null).sample(p);
  expect(p.x).toBe(0.25);
  sampler.setRandomGenerator(() => 1);
  expect(() => sampler.sample(p)).toThrow();
  g.setAttribute("deviceOnly", new F.GLBufferAttribute({}, 0x1406, 1, 4, 6));
  expect(() => sampler.setWeightAttribute("deviceOnly").build()).toThrow(/CPU/);
  g.dispose();
  mesh.material.dispose();
});
