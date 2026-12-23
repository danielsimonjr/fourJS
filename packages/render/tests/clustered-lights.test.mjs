import { expect, it } from "vitest";
import {
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
} from "@fourjs/scene";
import { assignClusteredLights } from "../src/clustered-lights.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches recorded r187 point and spot sphere lists in screen tiles and logarithmic depth slices", () => {
  const camera = new PerspectiveCamera({
    near: 1,
    far: 64,
    aspect: 1,
    fieldOfView: Math.PI / 2,
  });
  const lights = [];
  for (const [x, y, z, range, angle] of [
    [-3, 2, -6, 0.5, 0],
    [3, -1, -3.9, 2, 0.3],
    [0, 1, -16, 5, 1.2],
    [0, 0, -35, 3, 0],
    [0, 0, -4, 0, 0],
  ]) {
    const light = angle
      ? new SpotLight({ range, outerConeAngle: angle })
      : new PointLight({ range });
    light.transform.position.set(x, y, z);
    lights.push(light);
  }
  // r187 bounding spheres against each tile's view-space box, in x, y, z order.
  const expected = reference("light lists");
  expect(assignClusteredLights(lights, camera, 4, 3, 3)).toEqual(expected);
  expect(assignClusteredLights(lights, camera, 4, 3, 3, 1)).toEqual(
    expected.map((v) => v.slice(0, 1)),
  );
});

it("updates orthographic assignments after motion and bounds allocations", () => {
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    bottom: -1,
    top: 1,
    near: 1,
    far: 8,
  });
  const light = new PointLight({ range: 0.1 });
  light.transform.position.set(-1, 0, -3);
  expect(assignClusteredLights([light], camera, 2, 1, 1)).toEqual([[0], []]);
  light.transform.position.set(1, 0, -3);
  expect(assignClusteredLights([light], camera, 2, 1, 1)).toEqual([[], [0]]);
  for (const n of [0, 1.5, 1e8])
    expect(() => assignClusteredLights([], camera, n, 1, 1)).toThrow();
  camera.near = 0;
  expect(() => assignClusteredLights([], camera, 1, 1, 1)).toThrow();
});
