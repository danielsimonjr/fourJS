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
