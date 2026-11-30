import { createUsdLoader } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/index.js";
const load = async (pairs: string) =>
  instantiateUsd(
    await createUsdLoader().load(
      new Response(`#usda 1.0
def Mesh "Frame" {
int[] faceVertexCounts=[4,4]
int[] faceVertexIndices=[0,1,2,3,4,5,6,7]
point3f[] points=[(-2,-2,0),(2,-2,0),(2,2,0),(-2,2,0),(-1,-1,0),(-1,1,0),(1,1,0),(1,-1,0)]
int[] primvars:arnold:polygon_holes=[${pairs}]
texCoord2f[] primvars:st=[(0,0),(1,1)] (interpolation="faceVarying")
int[] primvars:st:indices=[0,0,0,0,1,1,1,1]
}`),
      "frame.usda",
    ),
  );
it("tessellates an Arnold inner contour and preserves the inner face-varying UVs", async () => {
  const scene = await load("1,0"),
    g = scene.meshes[0].geometry,
    p = g.positions;
  let area = 0;
  for (let i = 0; i < p.length; i += 9)
    area +=
      ((p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) -
        (p[i + 4] - p[i + 1]) * (p[i + 6] - p[i])) /
      2;
  expect(area).toBe(12);
  for (let i = 0; i < g.vertexCount; i++)
    expect(g.uvs![2 * i]).toBe(Math.abs(p[3 * i]) === 1 ? 1 : 0);
  scene.dispose();
});
it.each(["1", "0,0", "3,0", "1,0,1,0", "1,0,0,1"])(
  "rejects malformed contour pairs %s",
  async (pairs) => {
    await expect(load(pairs)).rejects.toThrow("hole");
  },
);
