import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderLineDashMask,
  shaderLineDashDistance,
} from "../src/index.js";

it("builds scalar surface coverage from UV distance or an explicit path coordinate", () => {
  for (const distance of [undefined, 2]) {
    const b = new NodeMaterialBuilder();
    const coverage = shaderLineDashMask(b, {
      length: b.uniform("dashLength", "float"),
      gap: 0.25,
      ...(distance === undefined ? {} : { distance }),
    });
    expect(b.typeOf(coverage)).toBe("float");
    b.output.color = b.vec4(1, 1, 1, 1);
    b.output.coverage = coverage;
    expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  }
});

it("exposes the same scaled coordinate to line color and coverage", () => {
  const b = new NodeMaterialBuilder();
  const phase = shaderLineDashDistance(b, {
    distance: 2,
    scale: 3,
    offset: 0.25,
  });
  b.output.color = b.vec4(phase, phase, phase, 1);
  b.output.coverage = shaderLineDashMask(b, {
    length: 0.75,
    gap: 0.25,
    distance: phase,
  });
  const graph = b.graph();
  expect(graph.nodes[phase.nodeId]).toMatchObject({
    kind: "binary",
    op: "add",
  });
  expect(b.typeOf(phase)).toBe("float");
});
