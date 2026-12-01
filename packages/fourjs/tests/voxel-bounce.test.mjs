import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Box3, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Scene } from "@fourjs/scene";
import { createSceneVoxelVolume } from "../src/scene-voxel-volume.js";

it("reflects a red emitter from a diffuse surface and preserves the direct field and opacity", () => {
  const scene = new Scene(),
    geometry = new BufferGeometry({
      positions: Float32Array.of(-0.8, -0.8, 0, 0.8, -0.8, 0, 0, 0.8, 0),
    }),
    diffuse = new StandardMaterial(),
    glow = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const receiver = new Mesh(geometry, diffuse),
    emitter = new Mesh(geometry, glow);
  emitter.position.z = 0.65;
  scene.add(receiver);
  scene.add(emitter);
  const options = {
    bounds: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
    resolution: 16,
  };
  expect(() =>
    createSceneVoxelVolume(scene, { ...options, bounces: 0.5 }),
  ).toThrow(RangeError);
  const direct = createSceneVoxelVolume(scene, options),
    bounced = createSceneVoxelVolume(scene, { ...options, bounces: 1 });
  expect(direct.opacity).toEqual(bounced.opacity);
  const idx = 4 * (9 + 18 * (9 + 18 * 9));
  expect(direct.radiance[0].data[idx]).toBe(0);
  expect(bounced.radiance[0].data[idx]).toBeGreaterThan(0.01);
  expect(bounced.radiance[0].data[idx + 1]).toBe(0);
  expect(bounced.radiance[0].data[idx + 3]).toBe(
    direct.radiance[0].data[idx + 3],
  );
  expect(bounced.radiance[0].data[idx + 4 * 18 * 18 * 5]).toBe(
    direct.radiance[0].data[idx + 4 * 18 * 18 * 5],
  );
  const anisotropic = createSceneVoxelVolume(scene, {
    ...options,
    resolution: 32,
    directionalRadiance: true,
    bounces: 1,
  });
  expect(anisotropic.directionalRadiance.map((f) => f.width)).toEqual([
    108, 54,
  ]);
  expect(anisotropic.radiance).toHaveLength(1);
  const coarse = anisotropic.directionalRadiance[0],
    w = coarse.width / 6;
  // Front-facing XY triangles emit into -Z ray travel and remain dark for +Z.
  const peak = Array.from({ length: 6 }, (_, block) =>
    coarse.data.reduce(
      (max, v, i) =>
        i % 4 === 0 &&
        Math.floor(i / 4) % coarse.width >= block * w &&
        Math.floor(i / 4) % coarse.width < (block + 1) * w
          ? Math.max(max, v)
          : max,
      0,
    ),
  );
  expect(peak[5]).toBeGreaterThan(0.1);
  expect(peak[4]).toBe(0);
  const single = createSceneVoxelVolume(scene, {
    ...options,
    resolution: 8,
    directionalRadiance: true,
  });
  expect(single.directionalRadiance).toBeUndefined();
  geometry.dispose();
  diffuse.dispose();
  glow.dispose();
});
