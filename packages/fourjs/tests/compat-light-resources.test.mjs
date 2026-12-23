import { expect, it } from "vitest";
import {
  collectUnshadowedSceneLights,
  createSceneLights,
} from "@fourjs/render";
import * as F from "../src/compat/webgpu.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("registers node constructors on existing lights and specializes a subclass independently", () => {
  class Brightness {
    constructor(light) {
      this.value = light.intensity;
    }
  }
  class DoubleBrightness extends Brightness {
    constructor(light) {
      super(light);
      this.value *= 2;
    }
  }
  class Child extends F.Light {}
  const actual = new F.Light(0xffffff, 3);
  const original = Object.getOwnPropertyDescriptor(
    F.Light.prototype,
    "_lightNode",
  );
  // r187's LightsNode creates light._lightNode once per light and keeps it.
  const nodes = new WeakMap();
  function resolve(light) {
    if (!nodes.has(light)) nodes.set(light, new light._lightNode(light));
    return nodes.get(light).value;
  }
  try {
    F.Light.registerNode(Brightness);
    expect(resolve(actual)).toBe(3);
    const child = new Child(0xffffff, 4);
    expect(resolve(child)).toBe(4);
    Child.registerNode(DoubleBrightness);
    expect(resolve(new Child(0xffffff, 5))).toBe(10);
    // The prototype changes immediately. LightsNode retains the node it
    // already created for this light identity in its renderer-side cache.
    expect(child._lightNode).toBe(DoubleBrightness);
    expect(child._lightNode.name).toBe("DoubleBrightness");
    expect(new child._lightNode(child).value).toBe(8);
    expect(resolve(child)).toBe(4);
    expect(resolve(child)).toBe(4);
    expect(resolve(new Child(0xffffff, 5))).toBe(10);
    expect(resolve(actual)).toBe(3);
  } finally {
    if (original)
      Object.defineProperty(F.Light.prototype, "_lightNode", original);
    else delete F.Light.prototype._lightNode;
  }
});

it("disposes only the assigned light shadow targets, including a separate filtering pass", () => {
  const r187 = recording.inOrder("shadow targets");
  for (const keys of [[], ["map"], ["mapPass"], ["map", "mapPass"]]) {
    const actual = new F.SpotLight();
    for (const key of keys) {
      actual.shadow[key] = new F.RenderTarget(2, 2);
    }
    actual.shadow.dispose();
    const released = keys.filter((key) => actual.shadow[key].native.disposed);
    expect(released).toEqual(r187("events"));
    expect(released).toEqual(keys);
  }
});

function collect(light) {
  const scene = new F.Scene();
  scene.add(light);
  scene.updateMatrixWorld();
  const packet = createSceneLights();
  collectUnshadowedSceneLights(scene.native, packet);
  scene.remove(light);
  return packet;
}

it("shares IES profile resources on copy while keeping targets, cone settings and children independent", () => {
  const params = [0x5588dd, 3, 14, 0.5, 0.2, 1.5];
  const source = new F.IESSpotLight(...params);
  const bytes = new Uint8Array(16);
  const profile = new F.DataTexture(bytes, 4, 1);
  source.iesMap = profile;
  source.add(new F.Object3D());
  source.target.position.x = 2;
  const actual = new F.IESSpotLight();
  expect(actual.copy(source, false)).toBe(actual);
  source.iesMap = null;
  source.angle = 0.8;
  source.target.position.x = 7;
  expect(actual.children.length).toBe(0);
  expect(actual.angle).toBe(0.5);
  expect(actual.penumbra).toBe(0.2);
  expect(actual.target.position.x).toBe(2);
  expect(actual.iesMap === profile).toBe(true);
  expect(collect(actual).iesMaps[0]).toBe(profile.native);
  actual.copy(source);
  expect(actual.children.length).toBe(1);
  expect(actual.native.iesMap).toBe(null);
  expect(profile.native.disposed).toBe(false);
  for (const object of [source, actual, profile]) object.dispose();
});

it("copies the projector lens by value and follows slide resizing only in automatic mode", () => {
  const r187 = recording.inOrder("copies the projector lens by value");

  const source = new F.ProjectorLight();
  const data = new Uint8Array(16);
  const slide = new F.DataTexture(data, 4, 1);
  source.map = slide;
  source.aspect = 1.75;
  const actual = new F.ProjectorLight();
  actual.copy(source);
  source.aspect = 2;
  source.map = null;
  expect(actual.aspect).toBe(1.75);
  expect(actual.map === slide).toBe(true);
  expect(actual.toJSON().object.map).toBe(slide.uuid);
  const packet = collect(actual);
  expect(packet.projectorLenses[0]).toBeCloseTo(1.75);
  expect(packet.iesMaps[0]).toBe(slide.native);
  actual.aspect = null;
  for (const [width, height] of [
    [4, 1],
    [2, 2],
  ]) {
    slide.image = { data, width, height };
    slide.needsUpdate = true;
    expect(collect(actual).projectorLenses[0]).toBeCloseTo(
      r187("expected.aspect 2"),
    );
  }
  actual.map = null;
  expect(actual.native.shadowProjection.aspect).toBe(1);
  expect(() => (actual.aspect = 0)).toThrow(/aspect/);
  expect(actual.aspect).toBeNull();
  expect(actual.native.projector).toBe(true);
  for (const object of [source, actual, slide]) object.dispose();
});

it("retains the last shadow resolution when an invalid dimension is rejected", () => {
  const spot = new F.SpotLight();
  spot.shadow.mapSize.set(256, 128);
  expect(() => (spot.shadow.mapSize.y = 0)).toThrow(/positive integer/);
  expect(spot.shadow.mapSize.toArray()).toEqual([256, 128]);
  expect(spot.native.shadowProjection.aspect).toBe(2);
  spot.dispose();
});

it("uses the default attenuation when the native light omits decay", () => {
  const point = new F.PointLight();
  const spot = new F.SpotLight();
  delete point.native.decay;
  delete spot.native.decay;
  expect(point.decay).toBe(2);
  expect(spot.decay).toBe(2);
  point.dispose();
  spot.dispose();
});

it("serializes ground tint and rectangular light dimensions", () => {
  const r187 = recording.inOrder("serializes ground tint and rectangular");

  expect(
    new F.HemisphereLight(0xff00ff, 0x112233, 2).toJSON().object.groundColor,
  ).toBe(r187("groundColor"));
  const { width, height } = r187("object");
  expect(new F.RectAreaLight(0xaabbcc, 3, 4, 5).toJSON().object).toMatchObject({
    width,
    height,
  });
});
