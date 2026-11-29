import { AssetManager, createObjLoader } from "@fourjs/assets";
import { BufferGeometry, exportObj } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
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

it("round-trips a transformed native triangle mesh and a named line group through ASCII Wavefront OBJ", async () => {
  const triangle = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 0, 0, 1, 1, -1, 0]),
    normals: new Float32Array([1, 1, 0, 1, 1, 0, 1, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
    colors: new Float32Array([0.25, 0, 1, 0.5, 1, 1, 1, 1, 0, 1, 0, 1]),
    indices: new Uint16Array([0, 1, 2]),
  });
  const line = new BufferGeometry({
    mode: "lines",
    positions: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    uvs: new Float32Array([0, 0, 0.5, 0.5, 1, 1]),
    indices: new Uint16Array([2, 0, 0, 1]),
  });
  const transform = new Matrix4();
  transform.elements[0] = -2;
  transform.elements[5] = 3;
  transform.elements[12] = 5;
  transform.elements[14] = 2;
  const obj = exportObj([
    {
      geometry: triangle,
      objectName: "sloping roof",
      groups: ["top", "shell"],
      material: "paint",
      transform,
    },
    { geometry: line, objectName: "edge", groups: ["outline"] },
  ]);
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(obj)),
  });
  const loader = createObjLoader();
  const decoded = await manager.load("roundtrip.obj", loader);
  expect([...decoded.positions]).toEqual([5, 0, 2, 3, -3, 2, 5, 0, 3]);
  expect([...decoded.uvs!]).toEqual([0, 0, 0, 1, 1, 0]);
  expect(decoded.normals[0]).toBeCloseTo(-3 / Math.sqrt(13), 6);
  expect(decoded.normals[1]).toBeCloseTo(2 / Math.sqrt(13), 6);
  expect(decoded.normals[2]).toBe(0);
  expect(decoded.colors![0]).toBeCloseTo(0.25, 6);
  expect(decoded.colors![3]).toBe(0.5);
  expect(decoded.ranges[0]).toMatchObject({
    objectName: "sloping roof",
    groups: ["top", "shell"],
    material: "paint",
  });
  expect(decoded.lines?.ranges[0]).toMatchObject({
    objectName: "edge",
    groups: ["outline"],
    material: "",
  });
  expect([...decoded.lines!.positions]).toEqual([
    7, 8, 9, 1, 2, 3, 1, 2, 3, 4, 5, 6,
  ]);
  expect([...decoded.lines!.uvs!]).toEqual([1, 1, 0, 0, 0, 0, 0.5, 0.5]);
  manager.release("roundtrip.obj", loader);
  manager.dispose();
  triangle.dispose();
  line.dispose();
});

it("round-trips indexed OBJ point samples into native renderable point geometry", async () => {
  const points = new BufferGeometry({
    mode: "points",
    positions: new Float32Array([1, 2, 3, 4, 5, 6]),
    indices: new Uint16Array([1, 0, 1]),
    colors: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1]),
  });
  const text = exportObj([
    { geometry: points, objectName: "scanner", groups: ["samples"] },
  ]);
  const loaded = await createObjLoader().load(new Response(text), "scan.obj");
  if (!loaded.points) throw new Error("Expected exported point samples");
  const mesh = new BufferGeometry(loaded.points);
  expect(mesh.mode).toBe("points");
  expect(mesh.drawCount).toBe(3);
  expect([...mesh.positions]).toEqual([4, 5, 6, 1, 2, 3, 4, 5, 6]);
  expect([...mesh.colors!]).toEqual([0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1]);
  expect(loaded.points.ranges[0]).toMatchObject({
    objectName: "scanner",
    groups: ["samples"],
  });
  mesh.dispose();
  points.dispose();
});
