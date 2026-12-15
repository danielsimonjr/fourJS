import { expect, it } from "vitest";
import { WGSLNodeBuilder } from "three/webgpu";
import {
  ShaderComputeBuiltinNode,
  ShaderSubgroupFunctionNode,
} from "../src/index.js";

it("matches r187 scalar invocation and subgroup declarations with one deduplicated directive", () => {
  const ref = new WGSLNodeBuilder(null, {
    backend: {},
    debug: { diagnostics: {} },
    hasFeature: (name) => name === "subgroups",
  });
  ref.shaderStage = "compute";
  const local = new ShaderComputeBuiltinNode("invocationLocalIndex", "uint");
  expect(local.value()).toBe(ref.getInvocationLocalIndex());
  expect(local.requiresSubgroups).toBe(false);
  expect(ref.getDirectives("compute")).toBe("");
  const declarations = [local.parameter()];
  for (const [name, reference] of [
    ["subgroupSize", ref.getSubgroupSize()],
    ["invocationSubgroupIndex", ref.getInvocationSubgroupIndex()],
    ["subgroupIndex", ref.getSubgroupIndex()],
  ]) {
    const native = new ShaderComputeBuiltinNode(name, "uint");
    expect(native.value()).toBe(reference);
    expect(native.requiresSubgroups).toBe(true);
    expect(native.requiresSubgroupIndex).toBe(name === "subgroupIndex");
    declarations.push(native.parameter());
    expect(() => native.component("x")).toThrow(/scalar/);
  }
  const compact = (s) => s.replaceAll(/\s+/g, "");
  expect(compact(ref.getBuiltins("attribute"))).toBe(
    compact(declarations.join(",")),
  );
  ref.enableSubGroups();
  ref.enableDirective("subgroups", "compute");
  const node = new ShaderSubgroupFunctionNode(
    "subgroupBroadcastFirst",
    local.value(),
  );
  expect(ref.getDirectives("compute").trim()).toBe(node.directive);
  expect(ref.getDirectives("vertex")).toBe("");
  expect(() => local.setBuiltinName("localId")).toThrow(/uvec3/);
  expect(local.setBuiltinName("subgroupIndex").requiresSubgroupIndex).toBe(
    true,
  );
});
