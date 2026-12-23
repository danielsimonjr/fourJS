import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderBuiltinAOContext,
  shaderBuiltinGIContext,
  shaderBuiltinShadowContext,
} from "../src/index.js";

// The r187 factors quoted below come from the matching node methods, read
// through getFlowContextData() and flowStagesNode(). The Assign variants give
// the same factors.
it("composes r187 ambient and indirect contributions without double-occluding GI", () => {
  for (const withGI of [false, true]) {
    const b = new ShaderGraphBuilder("screen");
    const occlusion = b.constant(0.2),
      indirect = b.constant([0.25, 0.75, 1]);
    const ours = withGI
      ? shaderBuiltinGIContext(occlusion, indirect)
      : shaderBuiltinAOContext(occlusion);
    const input = b.constant(0.375);
    // r187 returns a transparent material's own occlusion.
    expect(ours.getAO(input, true)).toBe(input);
    // For an opaque one it gives 0.2, or max(0.2, 0.001) with GI, and
    // multiplies the material's own occlusion by that factor.
    const factor = ours.getAO(null),
      ao = ours.getAO(input);
    const ambient = b.constant([0.5, 0.5, 0.5]);
    let light, combined;
    if (withGI) {
      // A transparent material keeps its ambient light. An opaque one adds
      // vec3(0.25, 0.75, 1.0) / vec3(max(0.2, 0.001)).
      expect(ours.getGI(ambient, true)).toBe(ambient);
      light = ours.getGI(null);
      combined = ours.getGI(ambient);
    }
    b.output.color = b.vec4(combined ?? ambient, ao);
    const { nodes } = b.graph();
    expect(nodes[ao.nodeId]).toMatchObject({
      op: "multiply",
      left: input.nodeId,
      right: factor.nodeId,
    });
    if (withGI) {
      const bound = nodes[factor.nodeId];
      expect(bound).toMatchObject({ op: "max", left: occlusion.nodeId });
      expect(nodes[bound.right].value).toEqual([0.001]);
      expect(nodes[light.nodeId]).toMatchObject({
        op: "divide",
        left: indirect.nodeId,
        right: factor.nodeId,
      });
      const sum = nodes[combined.nodeId];
      expect(sum).toMatchObject({ op: "add", left: ambient.nodeId });
      expect(nodes[sum.right]).toEqual(nodes[light.nodeId]);
    } else expect(factor).toBe(occlusion);
  }
});

it("scopes r187 shadow overrides to the exact light", () => {
  const light = {},
    other = {};
  const b = new ShaderGraphBuilder("screen");
  const input = b.constant([0.5, 0.5, 0.5]),
    factor = b.constant(0.2);
  const native = shaderBuiltinShadowContext(factor, light);
  // r187 returns another light's shadow color node unchanged, and
  // vec3(0.5, 0.5, 0.5) * vec3(0.2) for the overridden light.
  expect(native.getShadow(input, other)).toBe(input);
  const term = native.getShadow(input, light);
  b.output.color = b.vec4(term, 1);
  expect(b.graph().nodes[term.nodeId]).toMatchObject({
    op: "multiply",
    left: input.nodeId,
    right: factor.nodeId,
  });
});
