import { AssetManager, createStlLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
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
