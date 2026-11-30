import { readFileSync } from "node:fs";
import { createColladaSceneLoader } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateCollada } from "../src/collada.js";
const xml = readFileSync(
  new URL("../../assets/tests/fixtures/collada-robot-arm.dae", import.meta.url),
  "utf8",
);
function load(text = xml) {
  return createColladaSceneLoader().load(new Response(text), "arm.dae");
}
it("poses independent native instances in authored operation order with degrees and document lengths", async () => {
  const asset = await load(),
    instance = instantiateCollada(asset),
    sibling = instantiateCollada(asset);
  const node = asset.nodes[0];
  const matrix = instance.nodes.get(node)!.transform.localMatrix.elements;
  const elbow = instance.joints.get("model/elbow/a")!,
    slide = instance.joints.get("model/slide/a")!;
  expect(elbow.position).toBe(90);
  expect(matrix[1]).toBeCloseTo(2);
  slide.setPosition(4);
  expect(matrix[12]).toBeCloseTo(3);
  expect(matrix[13]).toBeCloseTo(4);
  elbow.setPosition(0);
  expect(matrix[12]).toBeCloseTo(7);
  instance.syncTransforms();
  expect(matrix[12]).toBeCloseTo(7);
  expect(node.matrix[12]).toBe(3);
  expect(sibling.nodes.get(node)!.transform.localMatrix.elements[13]).toBe(0);
  for (const v of [NaN, 91, -91])
    expect(() => elbow.setPosition(v)).toThrow(/limits/);
  expect(elbow.position).toBe(0);
  instance.dispose();
  sibling.dispose();
});
it("rejects missing joint targets and cyclic indirect parameters", async () => {
  const asset = await load(xml.replace('target="arm/r"', 'target="absent/r"'));
  expect(() => instantiateCollada(asset)).toThrow(/transform/);
  await expect(load(xml.replace("k/m/elbow/a", "k/axis"))).rejects.toThrow(
    /Cyclic/,
  );
  await expect(load(xml.replace("<float>90", "<float>91"))).rejects.toThrow(
    /position/,
  );
});

it("disambiguates repeated link SIDs using their visual parent and rejects an unscoped ambiguous target", async () => {
  const branches = `<node id="left"><node id="armA" sid="arm"><rotate sid="r">0 0 1 0</rotate><translate sid="t">0 0 0</translate></node></node>
  <node id="right"><node id="armB" sid="arm"><rotate sid="r">0 0 1 0</rotate><translate sid="t">0 0 0</translate></node></node>`;
  const duplicate = xml.replace(/<node id="arm">[\s\S]*?<\/node>/, branches);
  const asset = await load(
    duplicate.replaceAll('target="arm/', 'target="right/arm/'),
  );
  const instance = instantiateCollada(asset);
  instance.joints.get("model/slide/a")!.setPosition(2);
  const matrices = asset.nodes.map(
    (n) => instance.nodes.get(n.children[0])!.transform.localMatrix.elements,
  );
  expect(matrices[0][13]).toBe(0);
  expect(matrices[1][13]).toBeCloseTo(2);
  instance.dispose();
  const ambiguous = await load(duplicate);
  expect(() => instantiateCollada(ambiguous)).toThrow(/Ambiguous/);
});

it("applies one joint to two transform slots without losing either update", async () => {
  const extra =
    '<bind_joint_axis target="arm/r2"><axis><param>axis</param></axis></bind_joint_axis>';
  const asset = await load(
    xml
      .replace(
        '<rotate sid="r">',
        '<rotate sid="r2">0 0 1 0</rotate><rotate sid="r">',
      )
      .replace("<value><float>90</float></value>", "")
      .replace(
        "</instance_kinematics_scene>",
        extra + "</instance_kinematics_scene>",
      ),
  );
  const instance = instantiateCollada(asset);
  const control = instance.joints.get("model/elbow/a")!;
  expect(control.position).toBe(0);
  control.setPosition(45);
  const matrix = instance.nodes.get(asset.nodes[0])!.transform.localMatrix
    .elements;
  expect(matrix[0]).toBeCloseTo(0);
  expect(matrix[1]).toBeCloseTo(2);
  instance.dispose();
});

it("binds SID-only visual links and accepts scenes created before joint data was available", async () => {
  const asset = await load(xml.replace('id="arm"', 'sid="arm"'));
  const model = instantiateCollada(asset);
  expect(model.joints.size).toBe(2);
  model.dispose();
  delete asset.kinematics;
  const legacy = instantiateCollada(asset);
  expect(legacy.joints.size).toBe(0);
  legacy.dispose();
});
