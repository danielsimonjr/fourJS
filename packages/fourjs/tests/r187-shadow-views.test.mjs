import * as T from "three";
import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Scene, SpotLight } from "@fourjs/scene";
import {
  ShadowView,
  collectSceneLights,
  createSceneLights,
} from "@fourjs/render";
import { cloneSceneNode } from "../src/scene-node-copy.js";

it("compares shadow camera, atlas viewport, copied settings and frustum after moving the light", () => {
  const light = new SpotLight({
    castShadow: true,
    outerConeAngle: 0.6,
    shadow: { near: 0.5, far: 20, mapSize: 256, radius: 2, blurSamples: 5 },
  });
  const scene = new Scene();
  scene.add(light);
  const ref = new T.SpotLight();
  const source = new T.LightShadow(
    new T.PerspectiveCamera((1.2 * 180) / Math.PI, 1, 0.5, 20),
  );
  source.mapSize.set(256, 256);
  source.radius = 2;
  source.blurSamples = 5;
  const shadow = new T.LightShadow(new T.PerspectiveCamera());
  shadow.copy(source);
  const copied = cloneSceneNode(light);
  source.radius = light.shadow.radius = 3;
  const json = shadow.toJSON();
  expect(copied.shadow.radius).toBe(json.radius);
  expect(copied.shadow.blurSamples).toBe(json.blurSamples);
  expect([copied.shadow.mapSize, copied.shadow.mapSize]).toEqual(json.mapSize);
  for (const x of [2, -4]) {
    light.position.set(x, 1, 3);
    ref.position.set(x, 1, 3);
    ref.target.position.set(x, 1, 2);
    ref.target.updateMatrixWorld();
    ref.updateMatrixWorld();
    shadow.updateMatrices(ref);
    const owners = new Map(),
      lights = collectSceneLights(
        scene,
        createSceneLights(),
        undefined,
        null,
        owners,
      );
    expect(lights.shadowTileCount).toBe(shadow.getViewportCount());
    const extents = shadow.getFrameExtents(),
      viewport = shadow.getViewport(0);
    const view = new ShadowView();
    expect(view.read(lights, owners, light)).toBe(true);
    expect(view.viewport).toEqual({
      x: (viewport.x * lights.shadowAtlasWidth) / extents.x,
      y: (viewport.y * lights.shadowAtlasHeight) / extents.y,
      width: (viewport.z * lights.shadowAtlasWidth) / extents.x,
      height: (viewport.w * lights.shadowAtlasHeight) / extents.y,
    });
    const camera = shadow.getCamera(0);
    const target = new T.Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    for (const [i, n] of target.elements.entries())
      expect(view.viewProjection.elements[i]).toBeCloseTo(n, 6);
    for (const p of [
      [x, 1, 1],
      [x + 20, 1, 0],
      [x, 1, -23],
    ])
      expect(view.frustum.containsPoint(new Vector3(...p))).toBe(
        shadow.getFrustum().containsPoint(new T.Vector3(...p)),
      );
  }
});
