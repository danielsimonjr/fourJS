import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { HullOutlineMaterial, UnlitMaterial } from "@fourjs/materials";
import { Bone, MorphWeights, Skeleton } from "@fourjs/scene";
import { buildRenderList, Mesh, MeshOutline } from "../src/index.js";

it("binds an outline to the same pose, geometry range and per-group colors", () => {
  const source = new BufferGeometry({
    positions: new Float32Array(18),
    normals: new Float32Array(18).fill(1),
    positions1: new Float32Array(18).fill(2),
  });
  source.addGroup(0, 3, 0);
  source.addGroup(3, 3, 1);
  source.setDrawRange(3, 3);
  const fill = new UnlitMaterial(),
    a = new HullOutlineMaterial(),
    b = new HullOutlineMaterial({ color: [1, 0, 0] });
  const mesh = new Mesh(source, [fill, fill]);
  mesh.layers = 2;
  mesh.renderOrder = 3;
  mesh.renderLayer = 1;
  const outline = new MeshOutline(mesh, [a, b]);
  expect(outline.parent).toBe(mesh);
  expect(outline.layers).toBe(2);
  const weights = mesh.addComponent(new MorphWeights([0.5])).weights;
  expect(outline.geometry.positions[0]).toBe(1);
  weights[0] = 1;
  const bone = new Bone();
  source.joints = new Uint16Array(24);
  source.weights = Float32Array.from({ length: 24 }, (_, i) =>
    i % 4 === 0 ? 1 : 0,
  );
  mesh.skeleton = new Skeleton([bone]);
  bone.position.x = 3;
  const item = buildRenderList(mesh, []).find((x) => x.material === b)!;
  expect([
    item.drawStart,
    item.drawCount,
    item.geometry.positions[0],
    item.renderOrder,
    item.renderLayer,
  ]).toEqual([3, 3, 5, 4, 1]);
  expect(outline.bindGeometry).toBe(source);
  mesh.dispose();
  source.dispose();
  fill.dispose();
  a.dispose();
  b.dispose();
});
it("requires triangle normals", () => {
  const ink = new HullOutlineMaterial(),
    fill = new UnlitMaterial();
  for (const mode of ["points", "triangles"] as const) {
    const g = new BufferGeometry({ positions: new Float32Array(9), mode });
    expect(() => new MeshOutline(new Mesh(g, fill), ink)).toThrow(/normals/);
    g.dispose();
  }
  ink.dispose();
  fill.dispose();
});
