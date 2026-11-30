import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createFbxLoader } from "../src/fbx.js";
const fixtures = new URL("./fixtures/fbx/", import.meta.url);
it("matches Three.js r187 corner attributes on six real mesh instances", async () => {
  const expected = JSON.parse(
    readFileSync(new URL("corner-signatures.json", fixtures), "utf8"),
  ) as Record<string, Record<string, string>>;
  for (const [file, byId] of Object.entries(expected)) {
    const asset = await createFbxLoader().load(
      new Response(new Uint8Array(readFileSync(new URL(file, fixtures)))),
      file,
    );
    for (const model of asset.models) {
      const geom = asset.meshes.find(
        (g) => g.id === model.meshIds[0],
      )!.renderGeometry!;
      const keys = new Set<string>();
      for (let i = 0; i < geom.positions.length / 3; i++) {
        const v = [
          ...geom.positions.slice(i * 3, i * 3 + 3),
          ...geom.normals!.slice(i * 3, i * 3 + 3),
          ...geom.uvs!.slice(i * 2, i * 2 + 2),
        ];
        if (geom.colors) v.push(...geom.colors.slice(i * 4, i * 4 + 3));
        keys.add(v.map((x) => Math.round(x * 10000)).join(","));
      }
      expect(
        createHash("sha256")
          .update([...keys].sort().join("\n"))
          .digest("hex"),
      ).toBe(byId[model.id]);
    }
  }
});
const array = (name: string, a: number[]) =>
  name + ": *" + a.length + " {a: " + a.join(",") + "}\n";
const layer = (
  name: string,
  n: number,
  map: string,
  ref: string,
  arrays: string,
) =>
  "LayerElement" +
  name +
  ": " +
  n +
  ' {\nName: "uv' +
  n +
  '"\nMappingInformationType: "' +
  map +
  '"\nReferenceInformationType: "' +
  ref +
  '"\n' +
  arrays +
  "}\n";
const read = (layers: string) =>
  createFbxLoader().load(
    new Response(
      'FBXHeaderExtension: {FBXVersion: 7400}\nObjects: {\nGeometry: 3,"Geometry::G","Mesh" {\n' +
        array("Vertices", [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]) +
        array("PolygonVertexIndex", [0, 1, -3, 0, 2, -4]) +
        layers +
        "}\n}",
    ),
    "layers.fbx",
  );
it("resolves independently indexed corners, additional UV sets, alpha and material slots", async () => {
  const layers =
    layer(
      "Normal",
      0,
      "ByPolygon",
      "IndexToDirect",
      array("Normals", [0, 0, 1, 0, 0, -1]) + array("NormalsIndex", [0, 1]),
    ) +
    layer(
      "UV",
      0,
      "ByVertice",
      "Direct",
      array("UV", [0, 0, 1, 0, 1, 1, 0, 1]),
    ) +
    layer(
      "UV",
      1,
      "AllSame",
      "IndexToDirect",
      array("UV", [0, 0, 0.25, 0.75]) + array("UVIndex", [1]),
    ) +
    layer("Color", 0, "AllSame", "Direct", array("Colors", [0.5, 1, 0, 0.25])) +
    layer(
      "Material",
      0,
      "ByPolygon",
      "IndexToDirect",
      array("Materials", [4, -1]),
    );
  const mesh = (await read(layers)).meshes[0],
    g = mesh.renderGeometry!;
  expect([...mesh.indices]).toEqual([0, 1, 2, 0, 2, 3]);
  expect([...g.controlPoints]).toEqual([0, 1, 2, 0, 2, 3]);
  expect([...g.indices]).toEqual([0, 1, 2, 3, 4, 5]);
  expect(Array.from(g.normals!.slice(9, 12))).toEqual([0, 0, -1]);
  expect(g.uvSets.map((l) => l.name)).toEqual(["uv0", "uv1"]);
  expect([...g.uvs1!.slice(0, 2)]).toEqual([0.25, 0.75]);
  expect(g.colors![0]).toBeCloseTo(0.214041);
  expect(g.colors![3]).toBe(0.25);
  expect([...g.materialIndices!]).toEqual([4, -1]);
  const unassigned = (
    await read(layer("Material", 0, "NoMappingInformation", "Direct", ""))
  ).meshes[0].renderGeometry!;
  expect([...unassigned.materialIndices!]).toEqual([0, 0]);
});
it("rejects invalid attribute mappings, reference modes, direct arrays and material values", async () => {
  for (const l of [
    layer("UV", -1, "AllSame", "Direct", array("UV", [0, 1])),
    layer("UV", 0, "ByEdge", "Direct", array("UV", [0, 0])),
    layer("UV", 0, "AllSame", "Other", array("UV", [0, 0])),
    layer("UV", 0, "ByPolygon", "Direct", array("UV", [0, 1])),
    layer("UV", 0, "AllSame", "Direct", array("UV", [1])),
    layer("UV", 0, "AllSame", "IndexToDirect", array("UV", [1, 2])),
    layer(
      "UV",
      0,
      "AllSame",
      "Index",
      array("UV", [0, 1]) + array("UVIndex", [-1]),
    ),
    layer(
      "UV",
      0,
      "ByPolygonVertex",
      "Index",
      array("UV", [0, 1]) + array("UVIndex", [0]),
    ),
    layer(
      "Color",
      0,
      "AllSame",
      "Direct",
      array("Colors", [1, 2, 3, Infinity]),
    ),
    layer("Material", 0, "ByVertex", "Direct", array("Materials", [1])),
    layer("Material", 0, "AllSame", "Direct", array("Materials", [0.5])),
  ])
    await expect(read(l)).rejects.toThrow();
});

it("retains per-corner UVs and material slots after ear clipping a concave polygon", async () => {
  const xyz = [0, 0, 0, 2, 0, 0, 2, 2, 0, 1, 0.5, 0, 0, 2, 0];
  const uv = [0, 0, 1, 0, 1, 1, 0.5, 0.25, 0, 1];
  const fbx =
    'FBXHeaderExtension:{FBXVersion:7400}\nObjects:{\nGeometry:1,"Geometry::Arrow","Mesh" {\n' +
    array("Vertices", xyz) +
    array("PolygonVertexIndex", [0, 1, 2, 3, -5]) +
    layer("UV", 0, "ByPolygonVertex", "Direct", array("UV", uv)) +
    layer("Material", 0, "AllSame", "IndexToDirect", array("Materials", [5])) +
    "}\n}";
  const mesh = (await createFbxLoader().load(new Response(fbx), "arrow.fbx"))
      .meshes[0],
    g = mesh.renderGeometry!;
  expect(Array.from(g.materialIndices!)).toEqual([5, 5, 5]);
  expect(Array.from(g.indices, (i) => g.controlPoints[i])).toEqual(
    Array.from(mesh.indices),
  );
  for (const i of g.indices)
    expect(Array.from(g.uvs!.slice(i * 2, i * 2 + 2))).toEqual(
      uv.slice(g.controlPoints[i] * 2, g.controlPoints[i] * 2 + 2),
    );
});
