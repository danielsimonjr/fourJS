import { expect, it } from "vitest";
import { Line2NodeMaterial, NoBlending } from "three/webgpu";
import { vec3 } from "three/tsl";
import { NodeMaterialBuilder } from "../src/index.js";

/**
 * r187 renamed `Line2NodeMaterial.lineColorNode` to the inherited
 * `NodeMaterial.colorNode` in r185 and kept the old name as a deprecated
 * alias: the getter reads `colorNode` and the setter warns once and assigns
 * `colorNode`, so both spellings address one output — never a second one.
 * This host check pins that against the pinned `three@0.187.0` export.
 */
it("lineColorNode writes through to colorNode and reads back from it", () => {
  const material = new Line2NodeMaterial();
  expect(material.blending).toBe(NoBlending);
  const color = vec3(0.2, 0.4, 0.6);
  material.lineColorNode = color;
  expect(material.colorNode).toBe(color);
  expect(material.lineColorNode).toBe(color);
  const renamed = vec3(1, 0, 0);
  material.colorNode = renamed;
  expect(material.lineColorNode).toBe(renamed);
});

/**
 * fourJS's wide-line node surface expresses the same single output: a graph
 * whose fragment colour is the override is not the plain-colour graph, so
 * authoring the override cannot silently keep the base colour.
 */
it("the fourJS override graph and the plain-colour graph are different graphs", () => {
  const override = new NodeMaterialBuilder();
  override.output.color = override.vec4(0.2, 0.4, 0.6, 1);
  const plain = new NodeMaterialBuilder();
  plain.output.color = plain.vec4(1, 0, 0, 1);
  expect(override.graph()).not.toEqual(plain.graph());
});
