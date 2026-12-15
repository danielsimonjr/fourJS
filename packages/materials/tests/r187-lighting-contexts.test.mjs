import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import {
  ShaderGraphBuilder,
  shaderBuiltinAOContext,
  shaderBuiltinGIContext,
  shaderBuiltinShadowContext,
} from "../src/index.js";

function reference(method, ...args) {
  const b = new T.NodeBuilder(null, { debug: { diagnostics: {} } }, null);
  b.setShaderStage("fragment");
  const x = S.property("float", "x");
  const previous = S.getCurrentStack();
  const stack = S.stack();
  let wrapper;
  S.setCurrentStack(stack);
  try {
    const result = x[method](...args);
    if (method.endsWith("Assign")) {
      expect(result).toBe(x);
      const assignment = stack.nodes.at(-1);
      expect(assignment.generateNodeType(b)).toBe("float");
      expect(assignment.generateNodeType(b, "void")).toBe("void");
      wrapper = assignment.sourceNode;
    } else wrapper = result;
  } finally {
    S.setCurrentStack(previous);
  }
  expect(wrapper.getScope()).toBe(x);
  expect(wrapper.getMemberType(b, "unknown")).toBe(
    x.getMemberType(b, "unknown"),
  );
  const flow = b.flowStagesNode(method.endsWith("Assign") ? stack : wrapper);
  expect((flow.code + flow.result).replace(/\s+/g, "")).toBe(
    method.endsWith("Assign") ? "x=x;" : "x",
  );
  return {
    context: wrapper.getFlowContextData(),
    emit: (node) => b.flowStagesNode(node).result.replace(/\s+/g, ""),
  };
}

it("composes r187 ambient and indirect contributions without double-occluding GI", () => {
  for (const suffix of ["", "Assign"]) {
    for (const withGI of [false, true]) {
      const b = new ShaderGraphBuilder("screen");
      const occlusion = b.constant(0.2),
        indirect = b.constant([0.25, 0.75, 1]);
      const ours = withGI
        ? shaderBuiltinGIContext(occlusion, indirect)
        : shaderBuiltinAOContext(occlusion);
      const method =
        (withGI ? "builtinGIContext" : "builtinAOContext") + suffix;
      const { context, emit } = reference(
        method,
        S.float(0.2),
        S.vec3(0.25, 0.75, 1),
      );
      const input = b.constant(0.375);
      const transparent = { material: { transparent: true } },
        opaque = { material: { transparent: false } };
      expect(ours.getAO(input, true)).toBe(input);
      expect(emit(context.getAO(S.float(0.375), transparent))).toBe("0.375");
      const scale = withGI ? "max(0.2,0.001)" : "0.2";
      expect(emit(context.getAO(null, opaque))).toBe(scale);
      expect(emit(context.getAO(S.float(0.375), opaque))).toBe(
        "(0.375*" + scale + ")",
      );
      const factor = ours.getAO(null),
        ao = ours.getAO(input);
      const ambient = b.constant([0.5, 0.5, 0.5]);
      let light, combined;
      if (withGI) {
        expect(ours.getGI(ambient, true)).toBe(ambient);
        expect(emit(context.getGI(S.vec3(0.5), transparent))).toBe(
          "vec3(0.5,0.5,0.5)",
        );
        const gi = "(vec3(0.25,0.75,1.0)/vec3(" + scale + "))";
        expect(emit(context.getGI(null, opaque))).toBe(gi);
        expect(emit(context.getGI(S.vec3(0.5), opaque))).toBe(
          "(vec3(0.5,0.5,0.5)+" + gi + ")",
        );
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
  }
});

it("scopes r187 shadow overrides to the exact light", () => {
  const light = {},
    other = {};
  for (const method of ["builtinShadowContext", "builtinShadowContextAssign"]) {
    const { context, emit } = reference(method, S.float(0.2), light);
    const shadowColorNode = S.vec3(0.5);
    expect(context.getShadow({ light: other, shadowColorNode })).toBe(
      shadowColorNode,
    );
    expect(emit(context.getShadow({ light, shadowColorNode }))).toBe(
      "(vec3(0.5,0.5,0.5)*vec3(0.2))",
    );
    const b = new ShaderGraphBuilder("screen");
    const input = b.constant([0.5, 0.5, 0.5]),
      factor = b.constant(0.2);
    const native = shaderBuiltinShadowContext(factor, light);
    expect(native.getShadow(input, other)).toBe(input);
    const term = native.getShadow(input, light);
    b.output.color = b.vec4(term, 1);
    expect(b.graph().nodes[term.nodeId]).toMatchObject({
      op: "multiply",
      left: input.nodeId,
      right: factor.nodeId,
    });
  }
});
