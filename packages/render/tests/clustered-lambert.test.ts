import { expect, it } from "vitest";
import { Scene, PerspectiveCamera, PointLight, SpotLight } from "@fourjs/scene";
import {
  ClusteredLambertMaterial,
  Texture,
  decodeFloat16,
} from "../src/index.js";

it("uploads reference indices and authored light values, refreshes empty cells and owns its textures", () => {
  const material = new ClusteredLambertMaterial({
    columns: 1,
    rows: 1,
    slices: 1,
    capacity: 2,
  });
  const camera = new PerspectiveCamera({ near: 1, far: 100 });
  const point = new PointLight({ intensity: 3, range: 0 }),
    spot = new SpotLight({
      range: 2,
      decay: 2,
      innerConeAngle: 0.3,
      outerConeAngle: 0.3,
    });
  point.position.z = -5;
  spot.position.z = -12;
  material.update([point, spot], camera);
  const indices = material.getTexture("clusterIndices") as Texture,
    lights = material.getTexture("clusterLights") as Texture;
  const words = (texture: Texture) =>
    Array.from(new Uint16Array(texture.data!.buffer), decodeFloat16);
  expect(words(indices)).toEqual([2, 0, 0, 0, 1, 0, 0, 0]);
  expect(words(lights).slice(16, 24)).toEqual([0, 0, -5, 0, 3, 3, 3, 0]);
  expect(words(lights)[39]).toBe(3);
  expect(words(lights)[44]).toBe(65504);
  material.update([], camera);
  expect(words(indices)).toEqual(Array(8).fill(0));
  expect(lights.height).toBe(1);
  expect(() =>
    material.update(Array<PointLight>(2048).fill(point), camera),
  ).toThrow("2047");
  point.position.set(1e5, 0, -5);
  expect(() => material.update([point], camera)).toThrow("binary16");
  material.dispose();
  expect(indices.disposed && lights.disposed).toBe(true);
});

it("validates dimensions and builds the default eight-slot surface", () => {
  for (const options of [
    { columns: 0 },
    { capacity: 9 },
    { columns: 2049 },
    { rows: 2049 },
    { rows: 128, columns: 256, slices: 8 },
  ])
    expect(() => new ClusteredLambertMaterial(options)).toThrow("dimensions");
  const material = new ClusteredLambertMaterial();
  expect(material.reflection.textures).toHaveLength(2);
  material.dispose();
});

it("collects only enabled visible scene lights on the selected layers", () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    material = new ClusteredLambertMaterial({ capacity: 1 });
  const light = new PointLight(),
    hidden = new PointLight(),
    disabled = new PointLight(),
    masked = new PointLight();
  hidden.visible = false;
  disabled.enabled = false;
  masked.layers = 2;
  light.layers = 1;
  for (const item of [light, hidden, disabled, masked]) scene.add(item);
  material.updateFromScene(scene, camera, 1);
  expect(material.getTexture("clusterLights")!.height).toBe(2);
  material.dispose();
});
