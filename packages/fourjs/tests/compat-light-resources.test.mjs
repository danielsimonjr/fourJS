import { expect, it } from "vitest";
import * as T from "three";
import * as W from "three/webgpu";
import {
  collectUnshadowedSceneLights,
  createSceneLights,
} from "@fourjs/render";
import * as F from "../src/compat/webgpu.js";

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
  class ReferenceChild extends T.Light {}
  class Child extends F.Light {}
  const ref = new T.Light(0xffffff, 3),
    actual = new F.Light(0xffffff, 3);
  const originals = [T.Light, F.Light].map((Type) =>
    Object.getOwnPropertyDescriptor(Type.prototype, "_lightNode"),
  );
  // Exercise r187's actual host-side lookup with each registered object.
  function resolve(light) {
    const lights = new W.LightsNode().setLights([light]);
    const [node] = lights.setupLightsNode({
      context: { materialLightings: [] },
      getDataFromNode: () => ({}),
    });
    return node.value;
  }
  try {
    T.Light.registerNode(Brightness);
    F.Light.registerNode(Brightness);
    expect(resolve(actual)).toBe(resolve(ref));
    const expected = new ReferenceChild(0xffffff, 4),
      child = new Child(0xffffff, 4);
    expect(resolve(child)).toBe(resolve(expected));
    ReferenceChild.registerNode(DoubleBrightness);
    Child.registerNode(DoubleBrightness);
    expect(resolve(new Child(0xffffff, 5))).toBe(
      resolve(new ReferenceChild(0xffffff, 5)),
    );
    // The prototype changes immediately. LightsNode retains the node it
    // already created for this light identity in its renderer-side cache.
    expect(child._lightNode).toBe(expected._lightNode);
    expect(new child._lightNode(child).value).toBe(8);
    expect(resolve(child)).toBe(resolve(expected));
    expect(resolve(child)).toBe(4);
    expect(resolve(new Child(0xffffff, 5))).toBe(10);
    expect(resolve(actual)).toBe(3);
  } finally {
    for (const [index, Type] of [T.Light, F.Light].entries()) {
      if (originals[index])
        Object.defineProperty(Type.prototype, "_lightNode", originals[index]);
      else delete Type.prototype._lightNode;
    }
  }
});

it("disposes only the assigned light shadow targets, including a separate filtering pass", () => {
  for (const keys of [[], ["map"], ["mapPass"], ["map", "mapPass"]]) {
    const ref = new T.LightShadow(new T.PerspectiveCamera());
    const actual = new F.SpotLight();
    const events = [];
    for (const key of keys) {
      ref[key] = new T.RenderTarget(2, 2);
      ref[key].addEventListener("dispose", () => events.push(key));
      actual.shadow[key] = new F.RenderTarget(2, 2);
    }
    ref.dispose();
    actual.shadow.dispose();
    const released = keys.filter((key) => actual.shadow[key].native.disposed);
    expect(released).toEqual(events);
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
  const ref = new W.IESSpotLight(...params),
    source = new F.IESSpotLight(...params);
  const bytes = new Uint8Array(16);
  const profile = new F.DataTexture(bytes, 4, 1);
  const image = new W.DataTexture(bytes, 4, 1);
  source.iesMap = profile;
  ref.iesMap = image;
  source.add(new F.Object3D());
  ref.add(new W.Object3D());
  source.target.position.x = ref.target.position.x = 2;
  const expected = new W.IESSpotLight();
  const actual = new F.IESSpotLight();
  expect(expected.copy(ref, false)).toBe(expected);
  expect(actual.copy(source, false)).toBe(actual);
  source.iesMap = ref.iesMap = null;
  source.angle = ref.angle = 0.8;
  source.target.position.x = ref.target.position.x = 7;
  expect(actual.children.length).toBe(expected.children.length);
  expect(actual.angle).toBe(expected.angle);
  expect(actual.penumbra).toBe(expected.penumbra);
  expect(actual.target.position.x).toBe(expected.target.position.x);
  expect(actual.iesMap === profile).toBe(expected.iesMap === image);
  expect(collect(actual).iesMaps[0]).toBe(profile.native);
  actual.copy(source);
  expected.copy(ref);
  expect(actual.children.length).toBe(expected.children.length);
  expect(actual.native.iesMap).toBe(expected.iesMap);
  expect(profile.native.disposed).toBe(false);
  for (const object of [source, ref, expected, actual, image, profile])
    object.dispose();
});

it("copies the projector lens by value and follows slide resizing only in automatic mode", () => {
  const ref = new W.ProjectorLight();
  const source = new F.ProjectorLight();
  const data = new Uint8Array(16);
  const slide = new F.DataTexture(data, 4, 1);
  const image = new W.DataTexture(data, 4, 1);
  ref.map = image;
  source.map = slide;
  ref.aspect = source.aspect = 1.75;
  const actual = new F.ProjectorLight();
  const expected = new W.ProjectorLight();
  expected.copy(ref);
  actual.copy(source);
  source.aspect = ref.aspect = 2;
  source.map = ref.map = null;
  const updater = new W.ProjectorLightNode(expected);
  updater.update();
  expect(actual.aspect).toBe(expected.aspect);
  expect(actual.map === slide).toBe(expected.map === image);
  expect(actual.toJSON().object.map).toBe(slide.uuid);
  const packet = collect(actual);
  expect(packet.projectorLenses[0]).toBeCloseTo(expected.shadow.aspect);
  expect(packet.iesMaps[0]).toBe(slide.native);
  expected.aspect = actual.aspect = null;
  for (const [width, height] of [
    [4, 1],
    [2, 2],
  ]) {
    slide.image = image.image = { data, width, height };
    slide.needsUpdate = image.needsUpdate = true;
    updater.update();
    expect(collect(actual).projectorLenses[0]).toBeCloseTo(
      expected.shadow.aspect,
    );
  }
  actual.map = expected.map = null;
  updater.update();
  expect(actual.native.shadowProjection.aspect).toBe(expected.shadow.aspect);
  expect(() => (actual.aspect = 0)).toThrow(/aspect/);
  expect(actual.aspect).toBeNull();
  expect(actual.native.projector).toBe(true);
  for (const object of [source, ref, actual, expected, image, slide])
    object.dispose();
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
  expect(point.decay).toBe(new T.PointLight().decay);
  expect(spot.decay).toBe(new T.SpotLight().decay);
  point.dispose();
  spot.dispose();
});

it("serializes ground tint and rectangular light dimensions", () => {
  const sky = new T.HemisphereLight(0xff00ff, 0x112233, 2);
  const area = new T.RectAreaLight(0xaabbcc, 3, 4, 5);
  expect(
    new F.HemisphereLight(0xff00ff, 0x112233, 2).toJSON().object.groundColor,
  ).toBe(sky.toJSON().object.groundColor);
  const { width, height } = area.toJSON().object;
  expect(new F.RectAreaLight(0xaabbcc, 3, 4, 5).toJSON().object).toMatchObject({
    width,
    height,
  });
});
