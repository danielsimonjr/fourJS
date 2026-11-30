import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createFbxLoader } from "../src/index.js";
const identity = "1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1";
const text = `FBXHeaderExtension: { FBXVersion: 7400 }
Objects: {
Geometry: 1,"Tri","Mesh" {
 Vertices: *9 {a:0,0,0,1,0,0,0,1,0}
 PolygonVertexIndex: *3 {a:0,1,-3}
}
Model: 2,"Joint","LimbNode" {}
Deformer: 3,"Skin","Skin" {}
Deformer: 4,"JointCluster","Cluster" {
 Indexes: *2 {a:0,1}
 Weights: *2 {a:0.25,0}
 TransformLink: *16 {a:${identity}}
}
Pose: 5,"Rest","BindPose" {
 PoseNode: {
 Node: 2
 Matrix: *16 {a:${identity}}
 }
}
}
Connections: {
 C: "OO",3,1
 C: "OO",4,3
 C: "OO",2,4
}`;
const load = (s: string) => createFbxLoader().load(new Response(s), "tiny.fbx");
it("loads ASCII bind poses, normalizes non-unit weights and matches the first-joint fallback", async () => {
  const a = await load(text),
    s = a.skins!.get("1")!;
  expect(s.bones).toEqual(["2"]);
  expect(Array.from(s.weights)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  expect(a.bindPoses!.get("2")).toEqual(s.transformLinks[0]);
});
it("rejects incomplete bind data, broken cluster links and invalid influences", async () => {
  for (const [from, to, message] of [
    ["*2 {a:0,1}", "*1 {a:0}", "counts differ"],
    ["*2 {a:0,1}", "*2 {a:0,3}", "influence"],
    ["a:0.25,0", "a:-1,0", "influence"],
    ["TransformLink:", "Unused:", "bind matrix"],
    ['C: "OO",2,4', 'C: "OO",7,4', "linked model"],
    ['C: "OO",4,3', 'C: "OO",4,7', "joint count"],
    ["Node: 2", "Bad: 2", "pose node"],
    ["a:" + identity, "a:" + identity.replace("1", "NaN"), "bind matrix"],
  ])
    await expect(load(text.replace(from, to))).rejects.toThrow(message);
});

it("retains four normalized weights in the binary rig and finite global bind transforms for every linked joint", async () => {
  const bytes = new Uint8Array(
    readFileSync(
      new URL("fixtures/fbx/animation_with_skeleton.fbx", import.meta.url),
    ),
  );
  const asset = await createFbxLoader().load(new Response(bytes), "rig.fbx");
  const skin = asset.skins!.get(asset.meshes[0].id)!;
  expect(skin.bones).toHaveLength(14);
  expect(skin.transformLinks.every((m) => m.every(Number.isFinite))).toBe(true);
  let blended = 0;
  for (let p = 0; p < skin.weights.length; p += 4) {
    const weights = skin.weights.subarray(p, p + 4);
    expect(weights.reduce((sum, x) => sum + x, 0)).toBeCloseTo(1, 6);
    if (weights[3] > 0) blended++;
  }
  expect(blended).toBeGreaterThan(0);
  expect(asset.bindPoses!.size).toBeGreaterThan(0);
});
it("checks duplicate deformers and resolves empty clusters without fabricating additional joints", async () => {
  await expect(
    load(text.replace("Deformer: 4", "Deformer: 3")),
  ).rejects.toThrow(/Duplicate/);
  await expect(
    load(text.replace('C: "OO",4,3', 'C: "OO",3,1\n C: "OO",4,3')),
  ).rejects.toThrow(/Multiple FBX/);
  const empty = await load(
    text
      .replace("Indexes: *2 {a:0,1}", "")
      .replace("Weights: *2 {a:0.25,0}", ""),
  );
  expect(empty.skins!.get("1")!.weights[0]).toBe(1);
});
