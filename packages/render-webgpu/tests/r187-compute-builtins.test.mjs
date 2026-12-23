import { expect, it } from "vitest";
import {
  ShaderComputeBuiltinNode,
  ShaderSubgroupFunctionNode,
} from "../src/index.js";

it("matches r187 scalar invocation and subgroup declarations with one deduplicated directive", () => {
  const local = new ShaderComputeBuiltinNode("invocationLocalIndex", "uint");
  expect(local.value()).toBe("invocationLocalIndex");
  expect(local.requiresSubgroups).toBe(false);
  const declarations = [local.parameter()];
  // WGSLNodeBuilder in r187 reads each of these builtins by its own name.
  for (const name of [
    "subgroupSize",
    "invocationSubgroupIndex",
    "subgroupIndex",
  ]) {
    const native = new ShaderComputeBuiltinNode(name, "uint");
    expect(native.value()).toBe(name);
    expect(native.requiresSubgroups).toBe(true);
    expect(native.requiresSubgroupIndex).toBe(name === "subgroupIndex");
    declarations.push(native.parameter());
    expect(() => native.component("x")).toThrow(/scalar/);
  }
  const compact = (s) => s.replaceAll(/\s+/g, "");
  // getBuiltins after those four reads in r187
  expect(compact(declarations.join(","))).toBe(
    "@builtin(local_invocation_index)invocationLocalIndex:u32," +
      "@builtin(subgroup_size)subgroupSize:u32," +
      "@builtin(subgroup_invocation_id)invocationSubgroupIndex:u32," +
      "@builtin(subgroup_id)subgroupIndex:u32",
  );
  const node = new ShaderSubgroupFunctionNode(
    "subgroupBroadcastFirst",
    local.value(),
  );
  // r187 writes this directive once, and only in the compute stage.
  expect(node.directive).toBe("enable subgroups;");
  expect(() => local.setBuiltinName("localId")).toThrow(/uvec3/);
  expect(local.setBuiltinName("subgroupIndex").requiresSubgroupIndex).toBe(
    true,
  );
});
