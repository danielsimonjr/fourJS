import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Box3, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  Scene,
  Group,
  PointLight,
  SpotLight,
  DirectionalLight,
} from "@fourjs/scene";
import { createSceneVoxelVolume } from "../src/scene-voxel-volume.js";

it("bakes visible lights up to the requested limit and traces voxel occlusion", () => {
  const root = new Scene(),
    geometry = new BufferGeometry({
      positions: Float32Array.of(-1, -1, 0, 1, -1, 0, 0, 1, 0),
    });
  const surface = new StandardMaterial(),
    mesh = new Mesh(geometry, surface);
  const hidden = new Group();
  hidden.visible = false;
  hidden.add(new DirectionalLight({ intensity: 100 }));
  root.add(hidden);
  root.add(mesh);
  const sun = new DirectionalLight({ color: [1, 0, 0] }),
    bulb = new PointLight({ color: [0, 1, 0] }),
    spot = new SpotLight({
      color: [0, 0, 1],
      innerConeAngle: 0.5,
      outerConeAngle: 0.5,
    });
  spot.position.z = bulb.position.z = 1;
  for (const light of [sun, bulb, spot]) root.add(light);
  const bounds = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  function bake(maxLights, shadowMaps) {
    const field = createSceneVoxelVolume(root, {
      bounds,
      resolution: 16,
      maxLights,
      shadowMaps,
    }).radiance[0];
    // The center of the receiver lies in the z=9 slice including the voxel border.
    return Array.from(
      field.data.slice(
        4 * (9 + field.width * (9 + 9 * field.height)),
        4 * (9 + field.width * (9 + 9 * field.height)) + 3,
      ),
    );
  }
  expect(() => bake(-1)).toThrow(RangeError);
  expect(bake(0)).toEqual([0, 0, 0]);
  const first = bake(1);
  expect(first[0]).toBeGreaterThan(0);
  expect(first.slice(1)).toEqual([0, 0]);
  const lit = bake();
  for (const value of lit) expect(value).toBeGreaterThan(0);
  const mapped = bake(undefined, (light) => (light === sun ? 0 : undefined));
  expect(mapped[0]).toBe(0);
  expect(mapped.slice(1)).toEqual(lit.slice(1));
  surface.side = "back";
  expect(bake()).toEqual([0, 0, 0]);
  surface.side = "double";
  const blocker = new Mesh(geometry, new StandardMaterial());
  blocker.position.z = 0.5;
  root.add(blocker);
  const shadow = bake();
  shadow.forEach((value, c) => expect(value).toBeLessThan(lit[c] * 0.75));
  blocker.material.dispose();
  surface.dispose();
  geometry.dispose();
});
