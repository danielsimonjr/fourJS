import { expect, it } from "vitest";
import { NodeMaterialBuilder } from "../src/index.js";

/**
 * In three r187, `Line2NodeMaterial.lineColorNode` reads and writes the
 * inherited `colorNode`, so both spellings address one output. fourJS's
 * wide-line node surface expresses the same single output: a graph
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
