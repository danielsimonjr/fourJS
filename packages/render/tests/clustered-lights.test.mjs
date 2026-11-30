import { expect, it } from "vitest";
import {
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
} from "@fourjs/scene";
import * as THREE from "three";
import Reference from "three/addons/tsl/lighting/ClusteredLightsNode.js";
import { assignClusteredLights } from "../src/clustered-lights.js";

it("matches r187 point and spot sphere lists in screen tiles and logarithmic depth slices", () => {
  const camera = new PerspectiveCamera({
    near: 1,
    far: 64,
    aspect: 1,
    fieldOfView: Math.PI / 2,
  });
  const ref = new Reference();
  const lights = [],
    bounds = [];
  for (const [x, y, z, range, angle] of [
    [-3, 2, -6, 0.5, 0],
    [3, -1, -3.9, 2, 0.3],
    [0, 1, -16, 5, 1.2],
    [0, 0, -35, 3, 0],
    [0, 0, -4, 0, 0],
  ]) {
    const source = angle
      ? new THREE.SpotLight(0xffffff, 1, range, angle)
      : new THREE.PointLight(0xffffff, 1, range);
    source.position.set(x, y, z);
    source.updateMatrixWorld();
    if (angle) {
      source.target.position.set(x, y, z - 1);
      source.target.updateMatrixWorld();
    }
    const light = angle
      ? new SpotLight({ range, outerConeAngle: angle })
      : new PointLight({ range });
    light.transform.position.set(x, y, z);
    lights.push(light);
    bounds.push({
      id: lights.length - 1,
      center: ref._getBoundingSphereCenter(source, new THREE.Vector3()),
      radius: ref._getBoundingSphereRadius(source),
    });
  }
  bounds.sort((a, b) => a.center.z - b.center.z);
  const expected = [];
  for (let z = 0; z < 3; z++)
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 4; x++) {
        const a = 4 ** z,
          b = a * 4;
        const xs = [x / 2 - 1, (x + 1) / 2 - 1].flatMap((k) => [a * k, b * k]);
        const ys = [1 - (y * 2) / 3, 1 - ((y + 1) * 2) / 3].flatMap((k) => [
          a * k,
          b * k,
        ]);
        const box = new THREE.Box3(
          new THREE.Vector3(Math.min(...xs), Math.min(...ys), -b),
          new THREE.Vector3(Math.max(...xs), Math.max(...ys), -a),
        );
        expected.push(
          bounds
            .filter(
              (s) =>
                s.radius < 0 ||
                box.intersectsSphere(new THREE.Sphere(s.center, s.radius)),
            )
            .map((s) => s.id),
        );
      }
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
