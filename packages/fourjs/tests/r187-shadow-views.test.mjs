import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Scene, SpotLight } from "@fourjs/scene";
import {
  ShadowView,
  collectSceneLights,
  createSceneLights,
} from "@fourjs/render";
import { cloneSceneNode } from "../src/scene-node-copy.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("compares shadow camera, atlas viewport, copied settings and frustum after moving the light", () => {
  const light = new SpotLight({
    castShadow: true,
    outerConeAngle: 0.6,
    shadow: { near: 0.5, far: 20, mapSize: 256, radius: 2, blurSamples: 5 },
  });
  const scene = new Scene();
  scene.add(light);
  const copied = cloneSceneNode(light);
  light.shadow.radius = 3;
  // The r187 LightShadow copy also keeps the settings it was made with.
  expect(copied.shadow.radius).toBe(2);
  expect(copied.shadow.blurSamples).toBe(5);
  expect(copied.shadow.mapSize).toBe(256);
  for (const x of [2, -4]) {
    light.position.set(x, 1, 3);
    const owners = new Map(),
      lights = collectSceneLights(
        scene,
        createSceneLights(),
        undefined,
        null,
        owners,
      );
    // r187 reports one viewport covering the whole frame.
    expect(lights.shadowTileCount).toBe(1);
    const view = new ShadowView();
    expect(view.read(lights, owners, light)).toBe(true);
    expect(view.viewport).toEqual({
      x: 0,
      y: 0,
      width: lights.shadowAtlasWidth,
      height: lights.shadowAtlasHeight,
    });
    for (const [i, n] of reference(`view projection at ${x}`).entries())
      expect(view.viewProjection.elements[i]).toBeCloseTo(n, 6);
    // r187 Frustum.containsPoint returns the same three results.
    for (const [p, inside] of [
      [[x, 1, 1], true],
      [[x + 20, 1, 0], false],
      [[x, 1, -23], false],
    ])
      expect(view.frustum.containsPoint(new Vector3(...p))).toBe(inside);
  }
});
