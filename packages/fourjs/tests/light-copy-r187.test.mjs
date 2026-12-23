import { expect, it } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("copies color channels independently of the source like r187 Light", () => {
  const color = [0.2, 0.5, 0.9];
  const source = new PointLight({ color, intensity: 7 / Math.PI });
  const copy = cloneSceneNode(source);
  source.color[0] = 0;
  source.intensity = 0;
  // r187 Light.copy keeps the original color and intensity.
  expect(copy.color).toEqual([0.2, 0.5, 0.9]);
  expect(copy.intensity * Math.PI).toBeCloseTo(7, 12);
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
    const fields = ["radius", "blurSamples", "mapType"];
    const capture = (s) => fields.map((field) => s[field]);
    const json = () => JSON.parse(JSON.stringify(io.write.nodeDataOf(light)));
    const load = (data) =>
      io.read.nodeFactory({ type: io.write.nodeTypeOf(light), data });
    const defaults = capture(light.shadow);
    for (const field of fields) expect(json().shadow?.[field]).toBeUndefined();
    const parameters = { radius: 0, blurSamples: 13, mapType: 1016 }; // HalfFloatType
    Object.assign(light.shadow, parameters);
    const copied = cloneSceneNode(light);
    const data = json();
    const restored = load(data);
    light.shadow.radius = 3;
    const { clone, document } = reference("LightShadow copy");
    expect(capture(copied.shadow)).toEqual(clone);
    expect(capture(restored.shadow)).toEqual(document);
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
  const lamp = new SpotLight({ iesMap: profile });
  const slide = new SpotLight({ projector: true, projectorMap: profile });
  setSpotShadowProjection(slide, 1, 1.75);
  const lampCopy = cloneSceneNode(lamp);
  const slideCopy = cloneSceneNode(slide);
  lamp.iesMap = slide.projectorMap = null;
  slide.shadowProjection.aspect = 2;
  expect(lampCopy.iesMap).toBe(profile);
  expect(slideCopy.projectorMap).toBe(profile);
  expect(slideCopy.projector).toBe(true);
  expect(slideCopy.shadowProjection.aspect).toBe(1.75);
  profile.dispose();
});
