import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Scene, PointLight, SpotLight } from "@fourjs/scene";
import {
  ShadowView,
  collectSceneLights,
  createSceneLights,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("classifies spot receivers like the recorded r187 shadow-camera frustum", () => {
  const light = new SpotLight({
    castShadow: true,
    outerConeAngle: 0.6,
    shadow: { near: 0.5, far: 20 },
  });
  light.transform.position.set(2, 1, 3);
  const scene = new Scene();
  scene.add(light);
  const owners = new Map();
  const lights = collectSceneLights(
    scene,
    createSceneLights(),
    undefined,
    null,
    owners,
  );
  const view = new ShadowView();
  expect(view.read(lights, owners, light)).toBe(true);
  const depths = [-19, -8, 1, 2.8, 5];
  for (const x of [-10, 0, 2, 4, 12])
    expect(
      depths.map((z) => view.frustum.containsPoint(new Vector3(x, 1, z))),
    ).toEqual(reference(`receivers at x ${x}`));
  const saved = Array.from(view.viewProjection.elements);
  light.transform.position.set(12, 1, 3);
  collectSceneLights(scene, lights, undefined, null, owners);
  expect(Array.from(view.viewProjection.elements)).toEqual(saved);
  expect(view.read(lights, owners, light)).toBe(true);
  expect(Array.from(view.viewProjection.elements)).not.toEqual(saved);
});

it("exposes complete point face viewports and preserves the last successful read", () => {
  const scene = new Scene(),
    light = new PointLight({ castShadow: true, shadow: { mapSize: 128 } }),
    owners = new Map();
  scene.add(light);
  const lights = collectSceneLights(
      scene,
      createSceneLights(),
      undefined,
      null,
      owners,
    ),
    view = new ShadowView();
  const directions = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  for (const [i, dir] of directions.entries()) {
    expect(view.read(lights, owners, light, i, true)).toBe(true);
    expect(view.viewport).toEqual({
      x: (i % 3) * 128,
      y: (1 - Math.floor(i / 3)) * 128,
      width: 128,
      height: 128,
    });
    for (const other of directions)
      expect(
        view.frustum.containsPoint(new Vector3(...other).multiplyScalar(2)),
      ).toBe(other === dir);
  }
  for (const i of [-1, 6, 1.5])
    expect(view.read(lights, owners, light, i)).toBe(false);
  expect(view.read(lights, owners, {})).toBe(false);
  lights.shadowTileCount = 0;
  expect(view.read(lights, owners, light)).toBe(false);
  expect(view.viewport.x).toBe(256);
});
