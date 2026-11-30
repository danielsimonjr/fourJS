import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { createFbxLoader } from "../src/fbx.js";
import { setFbxMorphWeights } from "../src/fbx-shape.js";
it("matches Three.js r187 sparse deltas on every distinct binary FBX position", async () => {
  const bytes = new Uint8Array(
    readFileSync(new URL("./fixtures/fbx/morph_test.fbx", import.meta.url)),
  );
  const a = await createFbxLoader().load(new Response(bytes), "morph.fbx");
  const mesh = a.meshes[0],
    ch = a.morphChannels!.get(mesh.id)![0],
    target = ch.targets[0];
  expect(ch.name).toBe("Key 1");
  expect(ch.percent).toBe(0);
  expect(target.fullWeight).toBe(100);
  const p = mesh.renderGeometry!.positions,
    keys = new Set<string>();
  for (let i = 0; i < p.length; i += 3) {
    const v = [
      ...p.slice(i, i + 3),
      ...Array.from(target.positions.slice(i, i + 3), (x, k) => x - p[i + k]),
    ];
    keys.add(v.map((x) => Math.round(x * 1e5)).join(","));
  }
  expect(
    createHash("sha256")
      .update([...keys].sort().join("\n"))
      .digest("hex"),
  ).toBe("9e1e4765055108ce6653e4a1e10c7943dff1bfe2994066e2fa61ad3bd1e40121");
});
const prefix =
  'FBXHeaderExtension:{FBXVersion:7400}\nObjects:{\nGeometry: 1,"Geometry::G","Mesh"{\nVertices:*9{a:0,0,0,1,0,0,0,1,0}\nPolygonVertexIndex:*3{a:0,1,-3}\n}\n';
const shape = (id: number, ix: number, values: string) =>
  "Geometry:" +
  id +
  ',"Geometry::Key' +
  id +
  '","Shape"{\nIndexes:*1{a:' +
  ix +
  "}\nVertices:*" +
  values.split(",").length +
  "{a:" +
  values +
  "}\n}\n";
const end = (weights: string) =>
  'Deformer:3,"Deformer::Face","BlendShape"{}\nDeformer:4,"SubDeformer::Smile","BlendShapeChannel"{\nDeformPercent:25\nFullWeights:*2{a:' +
  weights +
  '}\n}\n}\nConnections:{\nC:"OO",5,4\nC:"OO",6,4\nC:"OO",4,3\nC:"OO",3,1\n}';
const read = (source: string) =>
  createFbxLoader().load(new Response(source), "shape.fbx");
it("expands progressive ASCII shapes and interpolates percentages between successive targets", async () => {
  const a = await read(
    prefix + shape(5, 1, "1,0,0") + shape(6, 1, "3,0,0") + end("50,100"),
  );
  const ch = a.morphChannels!.get("1")![0];
  expect(ch.targets.map((t) => t.positions[3])).toEqual([2, 4]);
  const weights = new Float32Array(3);
  setFbxMorphWeights(weights, 1, ch, 25);
  expect([...weights]).toEqual([0, 0.5, 0]);
  setFbxMorphWeights(weights, 1, ch, 75);
  expect([...weights]).toEqual([0, 0.5, 0.5]);
  expect(() => setFbxMorphWeights(weights, 2, ch, 40)).toThrow();
  expect(() => setFbxMorphWeights(weights, 1, ch, Infinity)).toThrow();
});
it("rejects out-of-range points, inconsistent target sizes, nonfinite deltas and unordered weights", async () => {
  for (const [left, right, weights] of [
    [shape(5, 4, "1,0,0"), shape(6, 1, "0,0,0"), "50,100"],
    [shape(5, 0, "1,0"), "", "50,100"],
    [shape(5, 0, "1,0,Infinity"), "", "50,100"],
    [shape(5, 0, "1,0,0"), shape(6, 1, "1,0,0"), "50,50"],
    [shape(5, 0, "1,0,0"), shape(5, 1, "1,0,0"), "50,100"],
  ])
    await expect(read(prefix + left + right + end(weights))).rejects.toThrow();
});
