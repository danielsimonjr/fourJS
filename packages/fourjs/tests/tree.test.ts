import { expect, it } from "vitest";
import { BufferGeometry, treeGeometry } from "@fourjs/geometry";
import { Texture } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { createTreeMaterial, treeBarkGrain } from "../src/tree-bark.js";
import { createTree } from "../src/tree.js";
it("bakes independent linear bark grain, preserves HDR modulation and caller ownership", () => {
  const g = treeGeometry({ levels: 1 }),
    dark = createTreeMaterial(g, { barkColor: 0, textureSize: 32 }),
    light = createTreeMaterial(g, {
      barkColor: [1, 1, 1],
      barkScale: [1, 3, 2],
      textureSize: 32,
    });
  expect(dark.map).not.toBe(light.map);
  expect(light.baseColor).toEqual([2, 2, 2, 1]);
  expect(light.roughness).toBe(0.95);
  expect(light.metalness).toBe(0);
  const map = light.map!;
  if (!(map instanceof Texture)) throw new Error("Missing baked texture");
  expect(new Set(map.data ?? []).size).toBeGreaterThan(10);
  expect(treeBarkGrain(0, 0, 0)).toBe(0.9);
  expect(treeBarkGrain(1.2, 2.1, -0.4)).not.toBe(0.9);
  light.dispose();
  expect(map.disposed).toBe(true);
  expect(g.disposed).toBe(false);
  const custom = new UnlitMaterial(),
    mesh = createTree({ levels: 1 }, custom);
  expect(mesh.name).toBe("Tree");
  expect(mesh.material).toBe(custom);
  mesh.dispose();
  expect(custom.disposed).toBe(false);
  const native = createTree({ levels: 1 }, undefined, { textureSize: 32 });
  native.geometry.dispose();
  native.material.dispose();
  native.dispose();
  mesh.geometry.dispose();
  custom.dispose();
  dark.dispose();
  g.dispose();
});
it("rejects missing UV charts and invalid resolutions or grain scale", () => {
  const g = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  });
  expect(() => createTreeMaterial(g)).toThrow(/UV/);
  for (const opts of [
    { textureSize: 0 },
    { textureSize: 4097 },
    { barkScale: [NaN, 2, 1] as const },
  ])
    expect(() => createTree({ levels: 1 }, undefined, opts)).toThrow(
      RangeError,
    );
  g.dispose();
});
