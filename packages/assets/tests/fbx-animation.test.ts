import { it, expect } from "vitest";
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
