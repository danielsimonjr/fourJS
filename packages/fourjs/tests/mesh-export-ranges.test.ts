import {
  createObjLoader,
  createPlyLoader,
  createStlLoader,
} from "@fourjs/assets";
import { BufferGeometry, exportPly } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { exportMeshSceneObj } from "../src/obj-scene.js";
import { exportMeshScenePly } from "../src/ply-scene.js";
import { exportMeshSceneStl } from "../src/stl-scene.js";

function example(indexed: boolean) {
  const positions = Float32Array.from({ length: 36 }, (_, i) =>
    i % 3 === 0
      ? i / 3
      : i % 3 === 1
        ? Math.floor(i / 3) % 3
        : Math.floor(i / 3) % 2,
  );
  const indices = indexed
    ? Uint16Array.from({ length: 12 }, (_, i) => 11 - i)
    : undefined;
  const geometry = new BufferGeometry({ positions, indices });
  geometry.setDrawRange(2, 8);
  geometry.addGroup(0, 8, 1);
  geometry.addGroup(4, 6, 0);
  geometry.addGroup(4, 6, 5);
  geometry.addGroup(9, 1, 1);
  return geometry;
}
function xCorners(data: {
  positions: Float32Array;
  indices?: Uint16Array | Uint32Array;
}) {
  return Array.from(
    data.indices ??
      Array.from({ length: data.positions.length / 3 }, (_, i) => i),
    (i) => data.positions[3 * i],
  );
}
it.each([false, true])(
  "reimports only submitted triangle groups in draw order (indexed %s)",
  async (indexed) => {
    const g = example(indexed),
      red = new UnlitMaterial(),
      blue = new UnlitMaterial(),
      mesh = new Mesh(g, [red, blue]);
    mesh.name = "housing";
    const submitted = [2, 3, 4, 5, 6, 7, 4, 5, 6, 7, 8, 9].map((i) =>
      indexed ? 11 - i : i,
    );
    const obj = await createObjLoader().load(
      new Response(
        exportMeshSceneObj(mesh, (m) => (m === blue ? "blue" : "red")),
      ),
      "model.obj",
    );
    expect(xCorners(obj)).toEqual(submitted);
    expect(
      obj.ranges.map((r) => [r.objectName, r.material, r.vertexCount]),
    ).toEqual([
      ["housing", "blue", 6],
      ["housing", "red", 6],
    ]);
    for (const format of [
      "ascii",
      "binary_little_endian",
      "binary_big_endian",
    ] as const) {
      const ply = await createPlyLoader().load(
        new Response(exportMeshScenePly(mesh, format)),
        "model.ply",
      );
      expect(xCorners(ply)).toEqual(submitted);
      expect(ply.materialIndices).toEqual(Uint32Array.of(1, 1, 0, 0));
    }
    for (const format of ["ascii", "binary"] as const) {
      const stl = await createStlLoader().load(
        new Response(exportMeshSceneStl(mesh, format)),
        "model.stl",
      );
      expect(xCorners(stl)).toEqual(submitted);
    }
    const scalarMesh = new Mesh(g, red);
    const scalar = await createPlyLoader().load(
      new Response(exportMeshScenePly(scalarMesh)),
      "scalar.ply",
    );
    expect(xCorners(scalar)).toEqual(submitted.slice(0, 6));
    expect(scalar.materialIndices).toBeUndefined();
  },
);
it("round-trips empty submitted spans without fabricating a point cloud", async () => {
  const g = example(false),
    mesh = new Mesh(g, [new UnlitMaterial()]);
  g.setDrawRange(11, 1);
  const obj = await createObjLoader().load(
    new Response(exportMeshSceneObj(mesh)),
    "empty.obj",
  );
  expect(obj.positions.length).toBe(0);
  const ply = await createPlyLoader().load(
    new Response(exportMeshScenePly(mesh, "binary_big_endian")),
    "empty.ply",
  );
  expect(ply.positions.length).toBe(0);
  for (const format of ["ascii", "binary"] as const) {
    const stl = await createStlLoader().load(
      new Response(exportMeshSceneStl(mesh, format)),
      "empty.stl",
    );
    expect(stl.positions.length).toBe(0);
  }
});
it("preserves indexed points, repeated point draws and property alignment after a partial range", async () => {
  const g = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(10, 0, 0, 20, 0, 0, 30, 0, 0),
    indices: Uint16Array.of(0, 2, 2, 1, 0),
  });
  g.setDrawRange(1, 3);
  g.addGroup(1, 2, 0);
  g.addGroup(2, 2, 0);
  const mesh = new Mesh(g, [new UnlitMaterial()]);
  const obj = await createObjLoader().load(
    new Response(exportMeshSceneObj(mesh)),
    "points.obj",
  );
  expect(xCorners(obj.points!)).toEqual([30, 30, 30, 20]);
  const file = exportPly(
    [
      {
        geometry: g,
        groups: g.groups,
        properties: { label: Uint8Array.of(1, 2, 3) },
      },
    ],
    "binary_little_endian",
  );
  const ply = await createPlyLoader({ vertexProperties: ["label"] }).load(
    new Response(file),
    "points.ply",
  );
  expect(xCorners(ply)).toEqual([30, 30, 30, 20]);
  expect(ply.properties?.label).toEqual(Uint8Array.of(3, 3, 3, 2));
  g.setDrawRange(5, 1);
  const root = new Group(),
    solid = new Mesh(example(false), new UnlitMaterial());
  root.add(mesh, solid);
  const solids = await createPlyLoader().load(
    new Response(exportMeshScenePly(root)),
    "solid.ply",
  );
  expect(solids.mode).toBe("triangles");
});
it("clips OBJ line pairs and restricts an explicit PLY point-cloud conversion to submitted corners", async () => {
  const line = new BufferGeometry({
    mode: "lines",
    positions: Float32Array.of(
      0,
      0,
      0,
      1,
      0,
      0,
      2,
      0,
      0,
      3,
      0,
      0,
      4,
      0,
      0,
      5,
      0,
      0,
    ),
  });
  line.setDrawRange(1, 3);
  const obj = await createObjLoader().load(
    new Response(exportMeshSceneObj(new Mesh(line, new UnlitMaterial()))),
    "line.obj",
  );
  expect(xCorners(obj.lines!)).toEqual([1, 2]);
  const cloud = await createPlyLoader().load(
    new Response(
      exportPly([{ geometry: example(true) }], "ascii", {
        excludeAttributes: ["index"],
      }),
    ),
    "points.ply",
  );
  expect(xCorners(cloud)).toEqual([9, 8, 7, 6, 5, 4]);
});
