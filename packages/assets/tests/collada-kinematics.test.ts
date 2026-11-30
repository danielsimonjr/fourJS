import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  createColladaSceneLoader,
  composeColladaJointMatrix,
} from "../src/index.js";
const arm = readFileSync(
  new URL("./fixtures/collada-robot-arm.dae", import.meta.url),
  "utf8",
);
const load = (xml: string) =>
  createColladaSceneLoader().load(new Response(xml), "arm.dae");
it("resolves a selected parameter chain and preserves fixed, unbounded and limited axes", async () => {
  const doc = arm
    .replace(
      '<newparam sid="axis">',
      '<newparam sid="p"><float>30</float></newparam><bind symbol="angle"><param ref="k/p"/></bind><newparam sid="axis">',
    )
    .replace(
      "<value><float>90</float></value>",
      "<value><param>angle</param></value>",
    )
    .replace(
      "</technique_common>",
      '<joint sid="fixed" name="Weld"><extra/><revolute sid="a"><axis>0 0 0</axis><limits><min>0</min><max>0</max></limits></revolute></joint></technique_common>',
    );
  const asset = await load(doc),
    k = asset.kinematics!;
  expect(k.bindings.map((b) => [b.joint.id, b.initial])).toEqual([
    ["model/elbow/a", 30],
    ["model/slide/a", undefined],
  ]);
  expect(k.joints.get("model/fixed/a")).toMatchObject({
    name: "Weld",
    axis: [0, 0, 0],
    min: 0,
    max: 0,
  });
  expect(k.joints.get("model/slide/a")).toMatchObject({
    kind: "prismatic",
    min: -Infinity,
    max: Infinity,
  });
  expect(k.joints.get("model/elbow/a")!.axis).toEqual([0, 0, 1]);
  expect(
    composeColladaJointMatrix(asset.nodes[0], new Map([["t", [2, 0, 0]]]))[12],
  ).toBe(5);
});
it.each([
  ["<axis>0 0 2", "<axis>0 0"],
  ["<axis>0 0 2", "<axis>0 0 0"],
  ["<min>-90", "<min>100"],
  ["<min>-90", "<min>1 2"],
  ['sid="elbow"', 'name="elbow"'],
  ['<revolute sid="a">', "<revolute>"],
  ['url="#k"', 'url="#absent"'],
  ["k/m/elbow/a", "k/axis"],
  ["k/m/elbow/a", "k/m/absent/a"],
  ['target="arm/r"', 'other="arm/r"'],
  ["<float>90", "<float>-91"],
  ["<float>90", "<float>91"],
  ["<float>90</float>", "<param>unknown</param>"],
])("rejects invalid kinematic data %s → %s", async (a, b) => {
  await expect(load(arm.replace(a, b))).rejects.toThrow(/COLLADA/);
});
