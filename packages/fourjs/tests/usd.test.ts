import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createUsdLoader } from "@fourjs/assets";
import { instantiateUsd } from "../src/index.js";
async function usd(text: string) {
  return instantiateUsd(
    await createUsdLoader().load(
      new Response("#usda 1.0\n" + text),
      "test.usda",
    ),
  );
}
const topology =
  "int[] faceVertexCounts=[3] int[] faceVertexIndices=[0,1,2] point3f[] points=[(0,0,0),(1,0,0),(0,1,0)]";
it("instantiates the OpenUSD-packaged quad, retaining its world placement and corners", async () => {
  const bytes = await readFile(
    new URL("../../assets/tests/fixtures/usd/quad.usdz", import.meta.url),
  );
  const instance = instantiateUsd(
    await createUsdLoader().load(
      new Response(Uint8Array.from(bytes).buffer),
      "quad.usdz",
    ),
  );
  expect(
    [...instance.nodes.get("/World")!.transform.localMatrix.elements].slice(
      12,
      15,
    ),
  ).toEqual([3, 2, 1]);
  const { geometry } = instance.meshes[0];
  expect(geometry.positions.length).toBe(18);
  for (let i = 0; i < 6; i++) {
    expect(geometry.normals![i * 3 + 2]).toBe(1);
    expect(geometry.uvs![i * 2]).toBe((geometry.positions[i * 3] + 1) / 2);
  }
  instance.dispose();
  expect(geometry.disposed).toBe(true);
});
it("converts authored stage units and axis, inherits a Preview Surface and preserves alpha seams", async () => {
  const x =
    await usd(`(upAxis="Z") def Xform "P" { rel material:binding=</Paint>
def Mesh "M" { ${topology}
token orientation="leftHanded"
color3f[] primvars:displayColor=[(1,0,1)]
float[] primvars:displayOpacity=[.4,.8] (interpolation="faceVarying")
int[] primvars:displayOpacity:indices=[0,1,0]
texCoord2f[] primvars:st1=[(.2,.3)]
}
} def Material "Paint" { token outputs:surface.connect=</Paint/S.outputs:surface> def Shader "S" {color3f inputs:diffuseColor=(.1,.2,.3) float inputs:metallic=.7 float inputs:opacityThreshold=.25} }`);
  const m = x.meshes[0];
  expect(m.material.metalness).toBe(0.7);
  expect(m.material.alphaCutoff).toBe(0.25);
  expect(m.geometry.normals![2]).toBe(-1);
  expect(m.geometry.colors![11]).toBeCloseTo(0.8);
  expect(m.geometry.uvs1![0]).toBeCloseTo(0.2);
  expect(x.scene.transform.scale.x).toBe(0.01);
  expect(x.scene.transform.rotation.x).toBeCloseTo(-Math.SQRT1_2);
  x.dispose();
});
it("applies ordered affine and inverse pivot ops and resets inherited transforms", async () => {
  const x =
    await usd(`def Xform "A" {double3 xformOp:translate=(1,2,3) token[] xformOpOrder=["xformOp:translate"]
def Xform "B" { double3 xformOp:translate:pivot=(1,2,3) double3 xformOp:scale=(2,2,2) double3 xformOp:rotateZYX=(0,0,0) double xformOp:rotateX=0 quatf xformOp:orient=(1,0,0,0) matrix4d xformOp:transform=((1,0,0,0),(0,1,0,0),(0,0,1,0),(4,5,6,1))
token[] xformOpOrder=["xformOp:scale","!resetXformStack!","xformOp:transform","xformOp:rotateX","xformOp:orient","xformOp:rotateZYX","xformOp:translate:pivot","xformOp:scale","!invert!xformOp:translate:pivot"] }
class "Template" {} def Xform "Hidden" (active=false) {}
}`);
  expect(
    [...x.nodes.get("/A/B")!.transform.localMatrix.elements].slice(12, 15),
  ).toEqual([2, 1, 0]);
  expect(x.nodes.size).toBe(2);
  x.dispose();
});
it.each([
  'def Mesh "M" {}',
  'def Mesh "M" { ' + topology.replace("[0,1,2]", "[0,-1,2]") + " }",
  'def Mesh "M" { ' + topology + " normal3f[] normals=[] }",
  'def Xform "M" {token[] xformOpOrder=["xformOp:bad"]}',
  'def Xform "M" {token[] xformOpOrder=[3]}',
  'def Xform "M" {token xformOpOrder="bad"}',
  '(metersPerUnit="bad")',
  'def Mesh "M" { ' + topology + " color3f primvars:displayColor=3 }",
  'def Mesh "M" { ' + topology + " color3f[] primvars:displayColor=[(1,2)] }",
])("reports invalid scene data %s", async (body) => {
  await expect(usd(body)).rejects.toThrow();
});

it("preserves area-weighted smooth normals across indexed UV and material boundaries", async () => {
  const scene = await usd(`def Mesh "Fold" {
int[] faceVertexCounts=[3,3]
int[] faceVertexIndices=[0,1,2,0,3,1]
point3f[] points=[(0,0,0),(1,0,0),(0,1,0),(0,0,2)]
texCoord2f[] primvars:UVMap=[(0,0),(1,0),(0,1)] (interpolation="faceVarying")
int[] primvars:UVMap:indices=[0,1,2,1,2,0]
def GeomSubset "Side" { int[] indices=[1] rel material:binding=</Side> }
}
def Material "Side" {}`);
  expect(scene.meshes).toHaveLength(2);
  for (const { geometry } of scene.meshes) {
    expect(geometry.normals![1]).toBeCloseTo(2 / Math.sqrt(5));
    expect(geometry.normals![2]).toBeCloseTo(1 / Math.sqrt(5));
  }
  expect(scene.meshes[0].geometry.uvs![0]).toBe(0);
  expect(scene.meshes[1].geometry.uvs![0]).toBe(1);
  scene.dispose();
});
