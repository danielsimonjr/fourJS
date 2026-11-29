import { AssetManager, createObjLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { expect, it } from "vitest";

it("loads an OBJ mesh into native geometry without fetching its external material declarations", async () => {
  const urls: string[] = [];
  const text = `mtllib paint.mtl
o panel
v -2 0 0
v 2 0 0
v 2 3 0
v -2 3 0
g front
usemtl red
f -4 -3 -2 -1`;
  const manager = new AssetManager({
    fetch: (url) => {
      urls.push(url);
      return Promise.resolve(new Response(text));
    },
  });
  const loader = createObjLoader();
  const asset = await manager.load("panel.obj", loader);
  const geometry = new BufferGeometry(asset);
  expect(urls).toEqual(["panel.obj"]);
  expect(geometry.positions).toBe(asset.positions);
  expect(geometry.drawCount).toBe(6);
  expect(geometry.computeBounds().min.x).toBe(-2);
  expect(geometry.computeBounds().max.y).toBe(3);
  expect(asset.ranges[0]).toMatchObject({
    objectName: "panel",
    material: "red",
    groups: ["front"],
    firstVertex: 0,
    vertexCount: 6,
  });
  geometry.dispose();
  manager.release("panel.obj", loader);
  manager.dispose();
});
