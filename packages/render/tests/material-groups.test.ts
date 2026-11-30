import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial, LitMaterial } from "@fourjs/materials";
import { Scene } from "@fourjs/scene";
import {
  Mesh,
  Renderable,
  buildRenderList,
  type RenderItem,
} from "../src/index.js";
it("submits overlapping intersections, preserves gaps, skips missing slots and clears pooled ranges", () => {
  const g = new BufferGeometry({ positions: new Float32Array(36) });
  const a = new UnlitMaterial(),
    b = new LitMaterial();
  const mesh = new Mesh(g, [a, b]),
    scene = new Scene(),
    pool: RenderItem[] = [];
  scene.add(mesh);
  expect(buildRenderList(scene, pool)).toEqual([]);
  g.addGroup(-4, 10, 0);
  g.addGroup(3, 6, 1);
  g.addGroup(9, 3, 3);
  g.addGroup(19, 5, 1);
  g.setDrawRange(2, 10);
  expect(
    buildRenderList(scene, pool).map((i) => [
      i.material,
      i.drawStart,
      i.drawCount,
    ]),
  ).toEqual([
    [a, 2, 4],
    [b, 3, 6],
  ]);
  g.groups[0].materialIndex = 1;
  scene.overrideMaterial = a;
  expect(buildRenderList(scene, pool).map((i) => i.material)).toEqual([a, a]);
  scene.overrideMaterial = null;
  mesh.material = [];
  const child = new Renderable(g, a);
  mesh.add(child);
  g.setDrawRange(0, Infinity);
  expect(
    buildRenderList(scene, pool).map((i) => [i.material, i.drawCount]),
  ).toEqual([[a, undefined]]);
  g.setDrawRange(5, 0);
  expect(buildRenderList(scene, pool)).toEqual([]);
});

it("uses the same intervals for color and stencil masks with independently visible children", () => {
  const g = new BufferGeometry({ positions: new Float32Array(27) }),
    m = new UnlitMaterial();
  g.addGroup(0, 3);
  g.addGroup(3, 3, 7);
  g.addGroup(6, 3);
  const parent = new Renderable(g, [m], { clip: true }),
    child = new Renderable(g, m);
  parent.add(child);
  const items = buildRenderList(parent, []);
  expect(
    items
      .filter((i) => i.clip?.maskPass)
      .map((i) => [i.drawStart, i.drawCount]),
  ).toEqual([
    [0, 3],
    [6, 3],
  ]);
  expect(
    items.filter((i) => !i.clip).map((i) => [i.drawStart, i.drawCount]),
  ).toEqual([
    [0, 3],
    [6, 3],
  ]);
  expect(items.filter((i) => i.clip && !i.clip.maskPass)).toHaveLength(1);
});
