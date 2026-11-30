import { expect, it } from "vitest";
import { createFbxLoader } from "../src/index.js";
const fixture = `FBXHeaderExtension:{FBXVersion:7400}
Objects:{
Material: 7,"Material::paint","" {
ShadingModel:"Phong"
Properties70:{
P:"DiffuseColor","Color","","",0.5,0.25,0
P:"SpecularColor","Color","","",0,0,1
P:"Emissive","Vector3D","","",1,0,0
P:"EmissiveFactor","double","","",2
P:"Shininess","double","","",50
P:"TransparencyFactor","double","","",0.75
P:"Opacity","double","","",1
}
}
}`;
const read = (s: string) =>
  createFbxLoader().load(new Response(s), "surface.fbx");
it("decodes Phong parameters and FBX transparency precedence", async () => {
  const m = (await read(fixture)).materials.get("7")!;
  expect([
    m.name,
    m.shading,
    m.opacity,
    m.shininess,
    m.emissiveIntensity,
  ]).toEqual(["paint", "phong", 0.25, 50, 2]);
  expect(m.diffuse[0]).toBeCloseTo(0.21404114, 7);
  expect(m.specular).toEqual([0, 0, 1]);
  expect(m.emissive).toEqual([1, 0, 0]);
  for (const s of [
    fixture.replace("0.5,0.25,0", "0.5,0.25"),
    fixture.replace('"",50', '"",no'),
    fixture.replace(
      "Objects:{",
      'Objects:{\nModel:7,"Model::collision","Null"{}',
    ),
  ])
    await expect(read(s)).rejects.toThrow();
});
