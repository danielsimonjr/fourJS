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

it("constructs native line-list geometry from an OBJ polyline alongside its point set", async () => {
  const manager = new AssetManager({
    fetch: () =>
      Promise.resolve(new Response("v 1 2 3\nv 2 3 4\nv -1 0 2\nl 1 2 3\np 3")),
  });
  const loader = createObjLoader();
  const model = await manager.load("path.obj", loader);
  if (!model.lines) throw new Error("Expected native line data");
  const lineMesh = new BufferGeometry(model.lines);
  expect(lineMesh.mode).toBe("lines");
  expect(lineMesh.drawCount).toBe(4);
  expect(lineMesh.computeBounds().min.x).toBe(-1);
  expect([...model.points!.positions]).toEqual([-1, 0, 2]);
  lineMesh.dispose();
  manager.release("path.obj", loader);
  manager.dispose();
});
