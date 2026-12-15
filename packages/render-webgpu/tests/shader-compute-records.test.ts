import { expect, it } from "vitest";
import {
  ShaderComputeBuiltinNode,
  ShaderSubgroupFunctionNode,
} from "../src/shader-compute-dispatch.js";

it("recovers builtin types from the saved name and tracks renames against exact stage keys", () => {
  const local = new ShaderComputeBuiltinNode("localId", "uvec3");
  const stage = new Set(["localId", "workgroup_id"]);
  expect(local.hasBuiltin(stage)).toBe(true);
  const saved = local.serialize();
  expect(saved).toEqual({ _builtinName: "localId", global: false });
  local.setBuiltinName("workgroupId");
  local.global = true;
  expect(local.hasBuiltin(stage)).toBe(false);
  const first = ShaderComputeBuiltinNode.deserialize(saved);
  expect(first.nodeType).toBe("uvec3");
  expect(first.hasBuiltin(stage)).toBe(true);
  expect(first.global).toBe(false);
  const next = ShaderComputeBuiltinNode.deserialize(local.serialize());
  expect(next.global).toBe(true);
  expect(next.parameter()).toBe(
    "@builtin(workgroup_id) workgroupId: vec3<u32>",
  );
  const scalar = ShaderComputeBuiltinNode.deserialize({
    _builtinName: "subgroupIndex",
    global: false,
  });
  expect(scalar.nodeType).toBe("uint");
  expect(scalar.requiresSubgroupIndex).toBe(true);
});

it("rejects invalid sharing flags and inherited or non-string builtin names", () => {
  for (const record of [null, {}, { _builtinName: "localId", global: 1 }])
    expect(() => ShaderComputeBuiltinNode.deserialize(record as never)).toThrow(
      TypeError,
    );
  for (const _builtinName of [
    "constructor",
    "__proto__",
    "local_invocation_id",
    ["localId"],
    null,
  ])
    expect(() =>
      ShaderComputeBuiltinNode.deserialize({
        global: false,
        _builtinName,
      } as never),
    ).toThrow(RangeError);
});

const bindings = new Map([
  ["value", "weight"],
  ["lane", "1u"],
]);

it("saves only graph references and resolves them in the destination graph", () => {
  const elect = new ShaderSubgroupFunctionNode("subgroupElect");
  expect(elect.serialize()).toEqual({ method: "subgroupElect" });
  expect(
    ShaderSubgroupFunctionNode.deserialize(elect.serialize(), bindings).wgsl(),
  ).toBe("subgroupElect()");
  const sum = new ShaderSubgroupFunctionNode("subgroupAdd", "source.x");
  const id = { aNode: "value" };
  const saved = sum.serialize(id);
  id.aNode = "lane";
  expect(saved).toEqual({
    method: "subgroupAdd",
    inputNodes: { aNode: "value" },
  });
  expect(ShaderSubgroupFunctionNode.deserialize(saved, bindings).wgsl()).toBe(
    "subgroupAdd( weight )",
  );
  for (const method of [
    "quadBroadcast",
    "subgroupBroadcast",
    "subgroupShuffleXor",
  ]) {
    const transfer = new ShaderSubgroupFunctionNode(method, "source.x", "0u");
    const inputs = { aNode: "value", bNode: "lane" };
    const record = transfer.serialize(inputs);
    expect(record).toEqual({ method, inputNodes: inputs });
    expect(
      ShaderSubgroupFunctionNode.deserialize(record, bindings).wgsl(),
    ).toBe(method + "( weight, 1u )");
  }
});

it("requires a valid method and the correct set of input slots", () => {
  for (const record of [null, { method: 1 }, { method: "undefinedFunction" }])
    expect(() =>
      ShaderSubgroupFunctionNode.deserialize(record as never, bindings),
    ).toThrow(/method/);
  for (const inputNodes of [
    "value",
    null,
    [],
    {},
    { aNode: "value" },
    { aNode: "value", lane: "lane" },
    { aNode: 4, bNode: "lane" },
    { aNode: "value", bNode: "" },
  ])
    expect(() =>
      ShaderSubgroupFunctionNode.deserialize(
        { method: "quadBroadcast", inputNodes } as never,
        bindings,
      ),
    ).toThrow(/references/);
  expect(() =>
    new ShaderSubgroupFunctionNode("subgroupElect").serialize({
      aNode: "lane",
    }),
  ).toThrow(/references/);
  expect(() =>
    new ShaderSubgroupFunctionNode("subgroupAdd").serialize({ aNode: "value" }),
  ).toThrow(/matching/);
  expect(() =>
    new ShaderSubgroupFunctionNode("subgroupShuffle", "source.x").serialize({
      aNode: "value",
      bNode: "lane",
    }),
  ).toThrow(/matching/);
});

it("refuses expression text in place of a bound graph ID, including the second slot", () => {
  for (const inputNodes of [
    { aNode: "source.x", bNode: "lane" },
    { aNode: "value", bNode: "1u" },
  ]) {
    expect(() =>
      ShaderSubgroupFunctionNode.deserialize(
        { method: "subgroupShuffle", inputNodes },
        bindings,
      ),
    ).toThrow(/Unresolved/);
  }
});
