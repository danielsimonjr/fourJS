import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createFbxLoader } from "../src/index.js";
const model = (id: string, p = "") =>
  "Model: " +
  id +
  ',"Model::Model","Null" {\nProperties70:{\n' +
  p +
  "\n}\n}\n";
const read = (models: string, connections = "") =>
  createFbxLoader().load(
    new Response(
      "FBXHeaderExtension:{FBXVersion:7400}\nObjects:{\n" +
        models +
        "}\nConnections:{\n" +
        connections +
        "}",
    ),
    "model.fbx",
  );
it("rejects invalid transforms, model ids, ambiguous parenting and cycles", async () => {
  for (const [m, c] of [
    [model("X"), ""],
    [model("1") + model("1"), ""],
    [model("1", 'P:"Lcl Rotation","","","",0,1,NaN'), ""],
    [model("1", 'P:"RotationOrder","","","",7'), ""],
    [model("1", 'P:"InheritType","","","",-1'), ""],
    [model("1"), 'C:"OO",1\n'],
    [model("1"), 'C:"OO",1,1\n'],
    [model("1") + model("2") + model("3"), 'C:"OO",1,2\nC:"OO",1,3\n'],
  ])
    await expect(read(m, c)).rejects.toThrow();
});

it("exposes authored binary and ASCII channels, geometry connections and exact model ids", async () => {
  for (const name of [
    "RotationTest",
    "cubes_with_mirroring_and_pivot",
    "pivots",
  ]) {
    const bytes = new Uint8Array(
      readFileSync(new URL("./fixtures/fbx/" + name + ".fbx", import.meta.url)),
    );
    const asset = await createFbxLoader().load(new Response(bytes), name);
    expect(asset.models.length).toBe(name === "RotationTest" ? 1 : 4);
    if (name === "RotationTest") {
      expect(asset.models[0].transform.vectors.get("Lcl Scaling")).toEqual([
        100, 100, 100,
      ]);
      expect(asset.models[0].meshIds).toEqual([asset.meshes[0].id]);
    }
    if (name === "pivots") {
      expect(asset.models.slice(1).map((m) => m.transform.inheritType)).toEqual(
        [0, 1, 2],
      );
      expect(asset.models.slice(1).map((m) => m.parent)).toEqual([
        "1",
        "1",
        "1",
      ]);
    }
  }
  const id = "9007199254740999";
  expect(
    (await read(model(id), 'C:"OO",' + id + ',0\nC:"OP",2,1,"color"\n'))
      .models[0].id,
  ).toBe(id);
});
