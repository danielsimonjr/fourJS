import { expect, it } from "vitest";
import * as T from "three";
import { IESSpotLight, ProjectorLight } from "three/webgpu";
import {
  DirectionalLight,
  PointLight,
  SpotLight,
  SunLight,
  setSpotShadowProjection,
} from "@fourjs/scene";
import { Texture } from "@fourjs/render";
import { cloneSceneNode } from "../src/scene-node-copy.ts";
import { registerSceneNodeTypes } from "../src/scene-serializers.ts";

it("copies color channels independently of the source like r187 Light", () => {
  const color = [0.2, 0.5, 0.9];
  const source = new PointLight({ color, intensity: 7 / Math.PI });
  const expected = new T.Light(new T.Color(...color), 7);
  const copy = cloneSceneNode(source);
  const ref = new T.Light().copy(expected);
  source.color[0] = expected.color.r = 0;
  source.intensity = expected.intensity = 0;
  expect(copy.color).toEqual(ref.color.toArray());
  expect(copy.intensity * Math.PI).toBeCloseTo(ref.intensity, 12);
});

it.each(
  [DirectionalLight, SunLight, PointLight, SpotLight].map((Type) => [
    Type.name,
    Type,
  ]),
)(
  "preserves r187 LightShadow filter settings on %s copies and native document reload",
  (_name, Type) => {
    const io = registerSceneNodeTypes();
    const light = new Type();
    const shadow = new T.LightShadow(new T.PerspectiveCamera());
    const fields = ["radius", "blurSamples", "mapType"];
    const capture = (s) => fields.map((field) => s[field]);
    const json = () => JSON.parse(JSON.stringify(io.write.nodeDataOf(light)));
    const load = (data) =>
      io.read.nodeFactory({ type: io.write.nodeTypeOf(light), data });
    const defaults = capture(light.shadow);
    for (const field of fields) expect(json().shadow?.[field]).toBeUndefined();
    const parameters = { radius: 0, blurSamples: 13, mapType: T.HalfFloatType };
    Object.assign(shadow, parameters);
    Object.assign(light.shadow, parameters);
    const copied = cloneSceneNode(light);
    const reference = shadow.clone();
    const data = json();
    const restored = load(data);
    light.shadow.radius = shadow.radius = 3;
    expect(capture(copied.shadow)).toEqual(capture(reference));
    expect(capture(restored.shadow)).toEqual(capture(reference.toJSON()));
    // Filter each malformed field independently. Keep valid neighbours.
    data.shadow.radius = -1;
    data.shadow.blurSamples = 0.5;
    expect(capture(load(data).shadow)).toEqual([
      defaults[0],
      defaults[1],
      parameters.mapType,
    ]);
    data.shadow.radius = 2.5;
    data.shadow.blurSamples = 4;
    data.shadow.mapType = 0;
    expect(capture(load(data).shadow)).toEqual([2.5, 4, defaults[2]]);
  },
);

it("shares the photometric profile like IESSpotLight and copies the ProjectorLight lens by value", () => {
  const profile = new Texture({ width: 1, height: 1 });
  const reference = new T.Texture();
  const ies = new IESSpotLight();
  const projector = new ProjectorLight();
  ies.iesMap = projector.map = reference;
  projector.aspect = 1.75;
  const lamp = new SpotLight({ iesMap: profile });
  const slide = new SpotLight({ projector: true, projectorMap: profile });
  setSpotShadowProjection(slide, 1, 1.75);
  const lampCopy = cloneSceneNode(lamp);
  const slideCopy = cloneSceneNode(slide);
  const iesCopy = ies.clone();
  const projectorCopy = projector.clone();
  lamp.iesMap = slide.projectorMap = null;
  ies.iesMap = projector.map = null;
  slide.shadowProjection.aspect = projector.aspect = 2;
  expect(iesCopy.iesMap).toBe(reference);
  expect(lampCopy.iesMap).toBe(profile);
  expect(projectorCopy.map).toBe(reference);
  expect(slideCopy.projectorMap).toBe(profile);
  expect(slideCopy.projector).toBe(true);
  expect(slideCopy.shadowProjection.aspect).toBe(projectorCopy.aspect);
  reference.dispose();
  profile.dispose();
});
