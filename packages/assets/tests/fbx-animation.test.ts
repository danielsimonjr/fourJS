import { it, expect } from "vitest";
import { createFbxLoader } from "../src/fbx.js";
import { FbxAnimationTable } from "../src/fbx-animation.js";
import { ModelBudget } from "../src/model-package.js";
const table = () => new FbxAnimationTable(new ModelBudget(100000, "fbx"));
it("links the first authored layer, preserves sparse axes and resolves morph percentages", () => {
  const t = table();
  for (const id of ["1", "2", "3"])
    t.resource("AnimationStack", [id, "AnimStack::" + id]);
  for (const id of ["4", "5", "6"]) t.resource("AnimationLayer", [id, ""]);
  for (const id of ["7", "8", "9", "10", "11", "12"])
    t.resource("AnimationCurveNode", [id, ""]);
  t.resource("AnimationCurve", ["13", ""], [-46186158000, 0], [10, 20]);
  t.property("13", "7", "d|Z");
  t.property("13", "8", "d|DeformPercent");
  t.property("13", "8", "unknown");
  t.property("7", "99", "Lcl Translation");
  t.property("8", "90", "DeformPercent");
  t.property("9", "99", "Lcl Rotation");
  t.property("10", "99", "Lcl Scaling");
  t.property("11", "99", "Visibility");
  t.property("12", "99", "Lcl Translation");
  t.property("99", "12", "d|X");
  const out = t.finish([
    ["4", "1"],
    ["5", "1"],
    ["6", "3"],
    ["7", "4"],
    ["8", "4"],
    ["9", "4"],
    ["10", "5"],
    ["0", "1"],
  ]);
  expect(out[0].tracks.map((v) => v.kind)).toEqual(["position", "morph"]);
  expect([...out[0].tracks[0].axes[2]!.times]).toEqual([-1, 0]);
  expect([...out[0].tracks[1].axes[0]!.values]).toEqual([10, 20]);
  expect(out[1].tracks).toEqual([]);
  expect(out[2].tracks).toEqual([]);
});
it("rejects duplicate objects, invalid key ordering, value overflow, and mismatched key counts", () => {
  const t = table();
  for (const [kind, id] of [
    ["AnimationStack", "1"],
    ["AnimationLayer", "2"],
    ["AnimationCurveNode", "3"],
    ["AnimationCurve", "4"],
  ]) {
    t.resource(kind, [id, ""]);
    expect(() => t.resource(kind, [id, ""])).toThrow(/duplicate/);
  }
  for (const header of [["not-numeric", ""], ["5"]])
    expect(() => t.resource("AnimationCurve", header)).toThrow(/Invalid/);
  for (const [times, values] of [
    [[1], [1, 2]],
    [
      [1, 1],
      [0, 1],
    ],
    [[0.5], [0]],
    [[1], [1e100]],
  ])
    expect(() =>
      t.resource("AnimationCurve", ["9", ""], times, values),
    ).toThrow();
});

it("decodes ASCII stack connections before or after objects and ignores empty curves", async () => {
  const body = `FBXHeaderExtension: { FBXVersion: 7500 }
Connections: {
C: "OO", 4,5
C: "OO", 3,4
C: "OP", 2,3,"d|X"
C: "OP", 3,1,"Lcl Translation"
C: "OP", 6,3,"d|Y"
}
Objects: {
Model: 1,"Model::Mover","Null" {}
AnimationCurve: 2,"AnimCurve::X","" {
KeyTime: *2 { a: 0,46186158000 }
KeyValueFloat: *2 { a: 0,8 }
}
AnimationCurveNode: 3,"AnimCurveNode::T","" {}
AnimationLayer: 4,"AnimLayer::Base","" {}
AnimationStack: 5,"AnimStack::Take","" {}
AnimationCurve: 6,"AnimCurve::Y","" {}
}`;
  const a = await createFbxLoader().load(new Response(body), "take.fbx");
  const [stack] = a.animations!;
  expect(stack.name).toBe("Take");
  const [track] = stack.tracks;
  expect(track.target).toBe("1");
  expect(track.axes).toHaveLength(1);
  expect([...track.axes[0]!.times]).toEqual([0, 1]);
  expect([...track.axes[0]!.values]).toEqual([0, 8]);
  await expect(
    createFbxLoader().load(
      new Response(body.replace("KeyValueFloat: *2 { a: 0,8 }", "")),
      "bad.fbx",
    ),
  ).rejects.toThrow(/counts differ/);
});
