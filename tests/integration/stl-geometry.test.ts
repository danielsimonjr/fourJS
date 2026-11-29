import { AssetManager, createStlLoader } from "@fourjs/assets";
import { BufferGeometry, exportBinaryStl } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";

it("loads an STL through the asset manager and constructs a native triangle mesh", async () => {
  const body =
    "solid plate\nfacet normal 0 0 1 outer loop vertex -2 0 0 vertex 2 0 0 vertex 0 3 0 endloop endfacet\nendsolid plate";
  let requests = 0;
  const manager = new AssetManager({
    fetch: () => {
      requests++;
      return Promise.resolve(new Response(body));
    },
  });
  const loader = createStlLoader();
  const [first, second] = await Promise.all([
    manager.load("plate.stl", loader),
    manager.load("plate.stl", loader),
  ]);
  expect(first).toBe(second);
  expect(requests).toBe(1);
  const mesh = new BufferGeometry(first);
  expect(mesh.positions).toBe(first.positions);
  expect(mesh.normals).toBe(first.normals);
  expect(mesh.drawCount).toBe(3);
  expect(mesh.computeBounds().min.x).toBe(-2);
  expect(mesh.computeBounds().max.y).toBe(3);
  mesh.dispose();
  manager.release("plate.stl", loader);
  manager.release("plate.stl", loader);
  manager.dispose();
});

it("round-trips transformed indexed and unindexed meshes in a single STL", async () => {
  const triangle = new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0]);
  const a = new BufferGeometry({ positions: triangle });
  const b = new BufferGeometry({
    positions: triangle,
    indices: new Uint16Array([0, 2, 1]),
  });
  const transform = new Matrix4();
  transform.elements[12] = 5;
  const body = exportBinaryStl([{ geometry: a }, { geometry: b, transform }]);
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(body)),
  });
  const loader = createStlLoader();
  const result = await manager.load("merged.stl", loader);
  expect([...result.positions]).toEqual([
    ...triangle,
    5,
    0,
    0,
    5,
    1,
    0,
    7,
    0,
    0,
  ]);
  expect(result.normals[2]).toBe(1);
  expect(result.normals[11]).toBe(-1);
  manager.release("merged.stl", loader);
  manager.dispose();
  a.dispose();
  b.dispose();
});
