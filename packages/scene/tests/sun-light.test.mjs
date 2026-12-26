import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { DirectionalLightShadow, SunLight, Node } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("emits parallel rays from the resolved world position like r187 SunLight", () => {
  const r187 = recording.inOrder("emits parallel rays from the resolved world");

  const sun = new SunLight();
  const rig = new Node();
  expect(sun.getWorldTargetPosition(new Vector3(10, 20, 30)).toArray()).toEqual(
    [0, 0, 0],
  );
  rig.add(sun);
  expect(sun.position.toArray()).toEqual([0, 1, 0]);
  expect(sun.shadow.mapSize).toBe(1024);
  expect(sun.shadow.cascades).toBe(2);
  for (const p of [
    [0, 1, 0],
    [2, 3, -4],
    [0, 0, 0],
  ]) {
    rig.position.set(...p);
    const direction = sun.getWorldDirection(new Vector3());
    expect(direction.toArray()).toEqual(r187("expected"));
    const projection = sun.computeShadowMatrix(new Matrix4());
    const center = new Vector3().applyMatrix4(projection);
    expect(center.x).toBeCloseTo(0, 6);
    expect(center.y).toBeCloseTo(0, 6);
  }
});

it("copies accessor-backed shadow settings without sharing the source", () => {
  const settings = {
    mapSize: 2048,
    cascades: 3,
    intensity: 0.25,
    near: 1,
    far: 250,
    cascadeDistance: 125,
    cascadeFade: 0,
    cascadeLambda: 0,
    cascadeBreaks: () => [0.25, 0.5, 1],
    radius: 2,
    blurSamples: 4,
    mapType: 1015,
    extent: 12,
    bias: -0.001,
    normalBias: 0.2,
    autoUpdate: false,
  };
  const source = new DirectionalLightShadow(settings);
  const sun = new SunLight({ shadow: source });
  source.mapSize = 512;
  expect(sun.shadow).toMatchObject(settings);
});

it("retains explicit overrides and fills omitted solar defaults", () => {
  const sun = new SunLight({
    castShadow: true,
    intensity: 0,
    shadow: { cascades: 1, cascadeFade: 0, mapSize: 256 },
  });
  expect(sun.castShadow).toBe(true);
  expect(sun.intensity).toBe(0);
  expect(sun.shadow).toMatchObject({
    cascades: 1,
    cascadeFade: 0,
    mapSize: 256,
    near: 0.5,
    far: 500,
    cascadeDistance: 500,
  });
});
