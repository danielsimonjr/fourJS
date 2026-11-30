import { exportMeshSceneStl } from "../src/stl-scene.js";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, Renderable } from "@fourjs/render";
import { Bone, Group, MorphWeights, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";
import { exportMeshSceneObj } from "../src/obj-scene.js";

it("combines triangle, line and point draws with ancestor transforms and material names", () => {
  const ancestor = new Group(),
    root = new Group(),
    material = new UnlitMaterial();
  ancestor.add(root);
  ancestor.position.x = 10;
  root.position.y = 2;
  const triangle = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    }),
    material,
  );
  triangle.name = "triangle";
  triangle.scale.x = -1;
  const line = new Renderable(
    new BufferGeometry({
      mode: "lines",
      positions: Float32Array.of(0, 0, 0, 0, 1, 0),
    }),
    material,
  );
  const points = new Renderable(
    new BufferGeometry({ mode: "points", positions: Float32Array.of(0, 1, 2) }),
    material,
  );
  root.add(triangle, line, points);
  const text = exportMeshSceneObj(root);
  for (const record of [
    "o triangle",
    "usemtl " + material.id,
    "v 10 2 0",
    "v 9 2 0",
    "f 1 3 2",
    "l 4 5",
    "p 6",
  ])
    expect(text.split("\n")).toContain(record);
  expect(exportMeshSceneObj(root, () => "copper")).toContain("usemtl copper");
});

it("captures world-space morph poses in ASCII and binary STL", () => {
  const root = new Group();
  root.position.z = 5;
  const g = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    positions1: Float32Array.of(0, 0, 2, 1, 0, 2, 0, 1, 2),
  });
  const mesh = new Mesh(g, new UnlitMaterial());
  mesh.addComponent(new MorphWeights(1));
  mesh.morphTargetWeights![0] = 0.5;
  root.add(mesh);
  expect(exportMeshSceneStl(root)).toContain("vertex 0 0 6");
  const bytes = new DataView(exportMeshSceneStl(root, "binary"));
  expect(bytes.getUint32(80, true)).toBe(1);
  expect(bytes.getFloat32(104, true)).toBe(6);
  expect(g.positions[2]).toBe(0);
});

it("samples a moving bone outside the exported subtree on every capture", () => {
  const stage = new Group(),
    bone = new Bone(),
    geometry = new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      joints: new Uint16Array(12),
      weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
    });
  const mesh = new Mesh(geometry, new UnlitMaterial());
  mesh.skeleton = new Skeleton([bone]);
  stage.add(bone, mesh);
  stage.position.y = 7;
  for (const x of [3, -2]) {
    bone.position.set(x, 0, 0);
    const file = new DataView(exportMeshSceneStl(mesh, "binary"));
    expect([
      file.getFloat32(96, true),
      file.getFloat32(100, true),
      file.getFloat32(104, true),
    ]).toEqual([x, 7, 0]);
  }
  expect(mesh.bindGeometry).toBe(geometry);
  expect(geometry.positions[0]).toBe(0);
});

it("declares external material libraries before referencing their materials", () => {
  const mesh = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    }),
    new UnlitMaterial(),
  );
  const text = exportMeshSceneObj(mesh, () => "copper", [
    "metals/copper.mtl",
    "surface.mtl",
  ]);
  expect(text.split("\n").slice(0, 2)).toEqual([
    "mtllib metals/copper.mtl",
    "mtllib surface.mtl",
  ]);
  expect(text).toContain("usemtl copper");
  expect(() => exportMeshSceneObj(mesh, undefined, ["bad\nfile.mtl"])).toThrow(
    RangeError,
  );
});
