import { expect, it } from "vitest";
import { GroundedSkybox } from "three/addons/objects/GroundedSkybox.js";
import { Texture as ThreeTexture } from "three";
import { Texture } from "@fourjs/render";
import { createGroundedSkybox } from "../src/grounded-skybox.js";

it("matches the r187 ground projection and panorama orientation at every latitude", () => {
  const tex = new Texture({ width: 1, height: 1 });
  const n = 12,
    height = 3,
    radius = 20,
    columns = 2 * n;
  const mesh = createGroundedSkybox(tex, height, radius, n);
  const ref = new GroundedSkybox(new ThreeTexture(), height, radius, n);
  const pos = ref.geometry.getAttribute("position"),
    uv = ref.geometry.getAttribute("uv");
  for (let row = 0; row <= n; row++)
    for (let col = 0; col <= columns; col++) {
      const i = row * (columns + 1) + col,
        j = (n - row) * (columns + 1) + col;
      const p = mesh.geometry.positions;
      expect(p[i * 3]).toBeCloseTo(pos.getX(j), 5);
      expect(p[i * 3 + 1]).toBeCloseTo(pos.getY(j), 5);
      expect(p[i * 3 + 2]).toBeCloseTo(pos.getZ(j), 5);
      expect(mesh.geometry.uvs![2 * i]).toBeCloseTo(uv.getX(j), 6);
      expect(mesh.geometry.uvs![2 * i + 1]).toBeCloseTo(uv.getY(j), 6);
    }
  const equator = 3 * ((n / 2) * (columns + 1) + columns / 2);
  expect(mesh.geometry.positions[equator]).toBeCloseTo(radius);
  expect(mesh.geometry.normals![equator]).toBeLessThan(0);
  expect(mesh.material.map).toBe(tex);
  expect(mesh.material.depthWrite).toBe(false);
  expect(mesh.castShadow).toBe(false);
  expect(mesh.receiveShadow).toBe(false);
});
it("rejects unsuitable textures and invalid dimensions", () => {
  const tex = new Texture({ width: 1, height: 1 });
  for (const h of [0, Infinity, NaN])
    expect(() => createGroundedSkybox(tex, h, 10)).toThrow();
  expect(() => createGroundedSkybox(tex, 1, -1)).toThrow();
  expect(() => createGroundedSkybox(tex, 1, 10, 0)).toThrow();
  expect(() =>
    createGroundedSkybox(
      new Texture({ width: 1, height: 1, dimension: "cube" }),
      1,
      10,
    ),
  ).toThrow(/panorama/);
});
