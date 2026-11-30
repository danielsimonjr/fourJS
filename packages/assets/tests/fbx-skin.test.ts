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
