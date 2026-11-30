import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createFbxLoader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { Group, resolveWorldTransform } from "@fourjs/scene";
import { instantiateFbx } from "../src/fbx.js";
const fixtures = new URL("../../assets/tests/fixtures/fbx/", import.meta.url);
it("matches every world matrix on binary and ASCII reference models with mirrors, pivots and all inheritance modes", async () => {
  const expected = JSON.parse(
    readFileSync(new URL("world-matrices.json", fixtures), "utf8"),
  ) as Record<string, Record<string, number[]>>;
  for (const [file, entries] of Object.entries(expected)) {
    const asset = await createFbxLoader().load(
      new Response(
        new Uint8Array(readFileSync(new URL(file + ".fbx", fixtures))),
      ),
      file,
    );
    const out = instantiateFbx(asset);
    expect(out.models.size).toBe(Object.keys(entries).length);
    for (const [id, m] of out.models) {
      const actual = resolveWorldTransform(m).elements;
      expect(Array.from(actual)).toHaveLength(16);
      entries[id].forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 7));
    }
    const owner = new Group();
    owner.add(out.scene);
    out.dispose();
    expect(owner.children).toHaveLength(0);
  }
});
it("instances shared geometry and isolates geometric placement from descendant models", async () => {
  const doc =
    'FBXHeaderExtension: { FBXVersion: 7400 }\nObjects: {\nGeometry: 9,"Geometry::Tri","Mesh" {\nVertices: *9 {a:0,0,0,1,0,0,0,1,0}\nPolygonVertexIndex: *3 {a:0,1,-3}\n}\nModel: 1,"Model::Parent","Mesh" { Properties70: { P: "GeometricTranslation","","","",7,8,9 } }\nModel: 2,"Model::Child","Mesh" {}\n}\nConnections: {\nC: "OO",2,1\nC: "OO",9,1\nC: "OO",9,2\n}\n';
  const asset = await createFbxLoader().load(new Response(doc), "scene.fbx");
  const out = instantiateFbx(asset);
  expect(out.meshes[0].geometry).toBe(out.meshes[1].geometry);
  expect(
    Array.from(resolveWorldTransform(out.meshes[0]).elements.slice(12, 15)),
  ).toEqual([7, 8, 9]);
  expect(
    Array.from(resolveWorldTransform(out.meshes[1]).elements.slice(12, 15)),
  ).toEqual([0, 0, 0]);
  out.dispose();
  const legacy = instantiateFbx({ ...asset, models: [] });
  expect(legacy.meshes[0].name).toBe("Tri");
  legacy.dispose();
});
it("matches r187 material assignment and linear diffuse colors on real binary and ASCII files", async () => {
  for (const file of ["RotationTest", "cubes_with_mirroring_and_pivot"]) {
    const asset = await createFbxLoader().load(
      new Response(
        new Uint8Array(readFileSync(new URL(file + ".fbx", fixtures))),
      ),
      file,
    );
    const out = instantiateFbx(asset);
    expect(out.materials.size).toBe(file === "RotationTest" ? 0 : 2);
    for (const m of asset.models) {
      const src = asset.materials.get(m.materialIds[0])!;
      const draw = out.models
        .get(m.id)!
        .children.find((n) => out.meshes.some((mesh) => mesh === n));
      const mesh = out.meshes.find((d) => d === draw)!;
      if (src) expect(mesh.material).toBe(out.materials.get(src.id));
      const expected =
        file === "RotationTest"
          ? [0.6038273388475408, 0.6038273388475408, 0.6038273388475408]
          : src.name === "Mat_Red"
            ? [0.6038273590529664, 0, 0]
            : [0, 0.6038273590529664, 0];
      expected.forEach((x, i) =>
        expect(mesh.material.baseColor[i]).toBeCloseTo(x, 6),
      );
      expect(mesh.material.opacity).toBe(1);
    }
    out.dispose();
  }
});

it("renders authored FBX corner normals, UV seams and vertex color as native geometry attributes", async () => {
  const bytes = new Uint8Array(readFileSync(new URL("vCube.fbx", fixtures)));
  const asset = await createFbxLoader().load(new Response(bytes), "vCube.fbx");
  const out = instantiateFbx(asset);
  expect(out.meshes[0].geometry.colors).toEqual(
    asset.meshes[0].renderGeometry!.colors,
  );
  expect(out.meshes[0].geometry.uvs).toEqual(
    asset.meshes[0].renderGeometry!.uvs,
  );
  expect(out.meshes[0].geometry.normals).toEqual(
    asset.meshes[0].renderGeometry!.normals,
  );
  expect(out.meshes[0].material.vertexColors).toBe(true);
  out.dispose();
});
it("uses each triangle's material slot, preserves draw order and shares draws across instances", async () => {
  const bytes = new Uint8Array(
    readFileSync(new URL("cubes_with_mirroring_and_pivot.fbx", fixtures)),
  );
  const asset = await createFbxLoader().load(new Response(bytes), "cubes.fbx");
  const [source] = asset.meshes;
  const geometry = source.renderGeometry!;
  const indices = Int32Array.from(
    { length: geometry.indices.length / 3 },
    (_, i) => (i === 0 ? 1 : i === 1 ? 0 : 1),
  );
  const mesh = {
    ...source,
    renderGeometry: { ...geometry, materialIndices: indices },
  };
  const slots = [...asset.materials.keys()];
  const models = asset.models.slice(0, 2).map((m) => ({
    ...m,
    parent: undefined,
    meshIds: [mesh.id],
    materialIds: slots,
  }));
  const out = instantiateFbx({ ...asset, meshes: [mesh], models });
  expect(out.meshes).toHaveLength(6);
  expect(out.meshes.slice(0, 3).map((m) => m.material)).toEqual(
    [1, 0, 1].map((i) => out.materials.get(slots[i])),
  );
  expect(out.meshes[0].geometry).toBe(out.meshes[3].geometry);
  const pos = out.meshes.slice(0, 3).flatMap((m) => [...m.geometry.positions]);
  expect(pos).toEqual(
    [...geometry.indices].flatMap((i) => [
      ...geometry.positions.subarray(i * 3, i * 3 + 3),
    ]),
  );
  out.dispose();
});
it("binds resolved FBX texture slots without taking ownership of the texture", async () => {
  const doc =
    'FBXHeaderExtension:{FBXVersion:7400}\nObjects:{\nMaterial:1,"Material::gloss","" {}\nTexture:2,"Texture::map","" {RelativeFilename:"gloss.png"}\n}\nConnections:{\nC:"OP",2,1,"SpecularColor"\n}';
  const asset = await createFbxLoader().load(new Response(doc), "mat.fbx");
  const tex = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([255, 255, 255, 255]),
  });
  const calls: string[] = [];
  const instance = instantiateFbx(asset, (map, slot) => {
    calls.push(map.filename + " " + slot);
    return tex;
  });
  expect(calls).toEqual(["gloss.png specularColorMap"]);
  expect(instance.materials.get("1")!.specularColorMap).toBe(tex);
  instance.dispose();
});
