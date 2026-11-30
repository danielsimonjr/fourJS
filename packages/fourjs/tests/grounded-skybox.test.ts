import { expect, it } from "vitest";
import { GroundedSkybox } from "three/addons/objects/GroundedSkybox.js";
import { Texture as ThreeTexture } from "three";
import { Texture } from "@fourjs/render";
import { createGroundedSkybox } from "../src/grounded-skybox.js";

it.each([0.25, 1, 2.75, 12])(
  "matches r187 projection and UVs at resolution %s",
  (n) => {
    const tex = new Texture({ width: 1, height: 1 });
    const height = 3,
      radius = 20,
      rings = Math.max(2, Math.floor(n)),
      columns = Math.max(3, Math.floor(2 * n));
    const mesh = createGroundedSkybox(tex, height, radius, n);
    const ref = new GroundedSkybox(new ThreeTexture(), height, radius, n);
    const pos = ref.geometry.getAttribute("position"),
      uv = ref.geometry.getAttribute("uv");
    expect(mesh.geometry.vertexCount).toBe(pos.count);
    for (let row = 0; row <= rings; row++)
      for (let col = 0; col <= columns; col++) {
        const i = row * (columns + 1) + col,
          j = (rings - row) * (columns + 1) + col;
        const p = mesh.geometry.positions;
        expect(p[i * 3]).toBeCloseTo(pos.getX(j), 5);
        expect(p[i * 3 + 1]).toBeCloseTo(pos.getY(j), 5);
        expect(p[i * 3 + 2]).toBeCloseTo(pos.getZ(j), 5);
        expect(mesh.geometry.uvs![2 * i]).toBeCloseTo(uv.getX(j), 6);
        expect(mesh.geometry.uvs![2 * i + 1]).toBeCloseTo(uv.getY(j), 6);
      }
    const equator = 3 * ((rings / 2) * (columns + 1) + Math.floor(columns / 2));
    expect(mesh.geometry.positions[equator]).toBeCloseTo(
      -radius * Math.cos((2 * Math.PI * Math.floor(columns / 2)) / columns),
    );
    expect(mesh.geometry.normals![equator]).toBeLessThan(0);
    expect(mesh.material.map).toBe(tex);
    expect(mesh.material.depthWrite).toBe(false);
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);
  },
);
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
