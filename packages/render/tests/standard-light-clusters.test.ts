import { expect, it } from "vitest";
import {
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  PointLight,
  SpotLight,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  createSceneLights,
  collectSceneLights,
  packStandardLightClusters,
} from "../src/index.js";

it("keeps the forward prefix and maps each view's layers to independent indexed light lists", () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera({ near: 1, far: 100 }),
    lights = createSceneLights();
  lights.clustered = [];
  for (let i = 0; i < 8; i++) scene.add(new PointLight());
  const point = new PointLight({
      intensity: 2,
      color: [0.5, 0.75, 1],
      range: 0,
    }),
    spot = new SpotLight({ range: 1, decay: 2 });
  point.layers = 1;
  spot.layers = 2;
  point.position.set(1, 2, -4);
  spot.position.set(0, 0, -5);
  scene.add(point);
  scene.add(spot);
  collectSceneLights(scene, lights);
  expect(lights.punctualCount).toBe(8);
  expect(lights.clustered).toEqual([point, spot]);
  const view = createFullscreenViewport(camera);
  const data = packStandardLightClusters(
    lights.clustered,
    [
      { ...view, layerMask: 1 },
      { ...view, layerMask: 2 },
      { ...view, layerMask: 4 },
    ],
    { columns: 1, rows: 1, slices: 1 },
  );
  expect(data[0]).toBe(3);
  expect(data.slice(16, 24)).toEqual(
    Float32Array.of(1, 2, -4, 0, 1, 1.5, 2, 0),
  );
  const pointers = [data[4], data[8], data[12]];
  expect(pointers[2]).toBe(0);
  for (const [i, h] of pointers.slice(0, 2).entries()) {
    const cell = data[h * 4 + 3] * 4;
    expect(data[cell + 1]).toBe(1);
    expect(data[data[cell]]).toBe(4 + i * 4);
  }
  scene.remove(spot);
  scene.remove(point);
  collectSceneLights(scene, lights);
  expect(packStandardLightClusters(lights.clustered, [view])).toEqual(
    new Float32Array(4),
  );
});

it("uses a conservative cell if the authored lens has no positive logarithmic interval", () => {
  const camera = new OrthographicCamera({ near: 0, far: 10 }),
    view = createFullscreenViewport(camera),
    light = new PointLight();
  const data = packStandardLightClusters([light], [view]);
  const h = data[4] * 4;
  expect(Array.from(data.slice(h, h + 3))).toEqual([1, 1, 1]);
  expect(data[data[h + 3] * 4 + 1]).toBe(1);
  expect(packStandardLightClusters([light], [])).toEqual(new Float32Array(4));
});
