import { readFileSync } from "node:fs";
import rhino3dm from "rhino3dm";
import { expect, it } from "vitest";
import { createRhinoLoader } from "../src/index.js";
const bytes = Uint8Array.from(
  readFileSync(new URL("./fixtures/rhino/cached.3dm", import.meta.url)),
).buffer;
const codec = await rhino3dm();
it("imports real OpenNURBS meshes, point clouds, cached faces and extrusions without rotating model coordinates", async () => {
  const asset = await createRhinoLoader(codec).load(
    new Response(bytes),
    "cached.3dm",
  );
  expect(asset.layers[0].name).toBe("Design");
  expect(asset.objects.map((o) => o.name)).toEqual([
    "Quad",
    "Cloud",
    "Cached face",
    "Cached extrusion",
    "Point",
  ]);
  expect(asset.skipped).toHaveLength(1);
  const quad = asset.objects[0].primitives[0];
  expect(Array.from(quad.positions)).toEqual([
    0, 0, 3, 2, 0, 3, 2, 1, 3, 0, 1, 3,
  ]);
  expect(Array.from(quad.indices!)).toEqual([0, 1, 2, 2, 3, 0]);
  expect(Array.from(quad.uvs!)).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
  expect(quad.colors![0]).toBeCloseTo(0.21586, 4);
  expect(asset.objects[2].primitives).toEqual([quad]);
  expect(asset.objects[3].primitives).toEqual([quad]);
  const cloud = asset.objects[1].primitives[0];
  expect(cloud.mode).toBe("points");
  expect(Array.from(cloud.positions)).toEqual([2, 3, 4]);
  expect(Array.from(cloud.normals!)).toEqual([0, 1, 0]);
  expect(asset.objects[4].color[1]).toBeCloseTo(0.21586, 4);
  expect(Array.from(asset.objects[4].primitives[0].positions)).toEqual([
    1, 2, 3,
  ]);
});
it("rejects oversized input, decoded meshes and invalid archives", async () => {
  await expect(
    createRhinoLoader(codec, { maximumBytes: 8 }).load(
      new Response(bytes),
      "x",
    ),
  ).rejects.toThrow(/maximumBytes/);
  await expect(
    createRhinoLoader(codec, { maximumDecodedBytes: 12 }).load(
      new Response(bytes),
      "x",
    ),
  ).rejects.toThrow(/maximumDecodedBytes/);
  await expect(
    createRhinoLoader(codec).load(new Response(new Uint8Array(8)), "x"),
  ).rejects.toThrow(/3DM/);
});

it("retains plain point clouds and reports an extrusion without render meshes", async () => {
  const doc = new codec.File3dm(),
    table = doc.objects(),
    attr = new codec.ObjectAttributes(),
    cloud = new codec.PointCloud();
  cloud.add([0, 0, 1]);
  table.addPointCloud(cloud, attr);
  const curve = new codec.PolylineCurve([
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 0, 0],
  ]);
  const extrusion = codec.Extrusion.create(curve, 1, true);
  const id = table.addExtrusion(extrusion, attr);
  const asset = await createRhinoLoader(codec).load(
    new Response(Uint8Array.from(doc.toByteArray()).buffer),
    "plain.3dm",
  );
  expect(asset.objects[0].primitives[0]).toEqual({
    mode: "points",
    positions: new Float32Array([0, 0, 1]),
    indices: undefined,
    normals: undefined,
    uvs: undefined,
    colors: undefined,
  });
  expect(asset.skipped).toEqual([id]);
  const base = doc as unknown as { delete(): void };
  for (const h of [extrusion, curve, cloud, attr, table, doc])
    base.delete.call(h);
});
