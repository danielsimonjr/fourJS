import { expect, it } from "vitest";
import { createFbxLoader } from "../src/index.js";
const xml = `FBXHeaderExtension:{FBXVersion:7400}
Connections:{
C:"OO",1,2
C:"OP",2,3,"DiffuseColor"
C:"OP",2,3,"NormalMap"
}
Objects:{
Video:1,"Video::albedo","Clip" {
RelativeFilename:"images/paint.png"
Content: ,
"AQIDBA=="
}
Texture:2,"Texture::paint","" {
FileName:"fallback.png"
Properties70:{
P:"Scaling","Vector","","",2,3,1
P:"Translation","Vector","","",0.25,-0.5,0
P:"WrapModeU","enum","","",1
}
}
Material:3,"Material::panel","" {}
}`;
const read = (s: string) => createFbxLoader().load(new Response(s), "mesh.fbx");
it("resolves forward video and texture connections, embedded images, UV transforms and wrap", async () => {
  const bindings = (await read(xml)).textureBindings.get("3")!;
  expect(bindings.get("map")).toEqual({
    id: "2",
    filename: "images/paint.png",
    content: "AQIDBA==",
    offset: [0.25, -0.5],
    repeat: [2, 3],
    wrapU: "clamp-to-edge",
    wrapV: "repeat",
  });
  expect(bindings.get("normalMap")).toEqual(bindings.get("map"));
  const fallback = (
    await read(xml.replace('C:"OO",1,2', ";missing"))
  ).textureBindings
    .get("3")!
    .get("map")!;
  expect(fallback.filename).toBe("fallback.png");
  await expect(read(xml.replace("2,3,1", "bad,3,1"))).rejects.toThrow(
    /transform/,
  );
});
