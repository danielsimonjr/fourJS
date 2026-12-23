import { expect, it } from "vitest";
import {
  ShaderComputeBuiltinNode,
  ShaderSubgroupFunctionNode,
} from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("restores r187 compute builtins and queries identifiers in the active stage", () => {
  for (const [name, type] of [
    ["numWorkgroups", "uvec3"],
    ["workgroupId", "uvec3"],
    ["globalId", "uvec3"],
    ["localId", "uvec3"],
    ["invocationLocalIndex", "uint"],
    ["subgroupSize", "uint"],
    ["invocationSubgroupIndex", "uint"],
    ["subgroupIndex", "uint"],
  ]) {
    // The fields ComputeBuiltinNode serializes and the WGSL it generates.
    const { record, wgsl } = reference(name);
    const native = ShaderComputeBuiltinNode.deserialize(record);
    expect(native.nodeType).toBe(type);
    expect(native.serialize()).toEqual(record);
    expect(native.identifier).toBe(wgsl);
    // r187 reports a builtin only in the stage that registered it.
    const registered = new Set();
    expect(native.hasBuiltin(registered)).toBe(false);
    registered.add(name);
    expect(native.hasBuiltin(registered)).toBe(true);
    // Lookups use the TSL name, not the WGSL attribute name.
    expect(native.hasBuiltin(new Set([native.attribute]))).toBe(false);
    expect(native.hasBuiltin(new Set())).toBe(false);
  }
});

it("preserves r187 subgroup call operands, shared UUIDs and lowered expressions", () => {
  for (const [method, a, b] of [
    ["subgroupElect"],
    ["subgroupBallot", "true"],
    ["subgroupAll", "false"],
    ["subgroupAny", "true"],
    ["subgroupAdd", "value"],
    ["subgroupInclusiveAdd", "value"],
    ["subgroupExclusiveAdd", "value"],
    ["subgroupMul", "value"],
    ["subgroupInclusiveMul", "value"],
    ["subgroupExclusiveMul", "value"],
    ["subgroupAnd", "value"],
    ["subgroupOr", "value"],
    ["subgroupXor", "value"],
    ["subgroupMin", "value"],
    ["subgroupMax", "value"],
    ["quadSwapX", "value"],
    ["quadSwapY", "value"],
    ["quadSwapDiagonal", "value"],
    ["subgroupBroadcastFirst", "value"],
    ["subgroupBroadcast", "value", "index"],
    ["subgroupShuffle", "value", "index"],
    ["subgroupShuffleDown", "value", "index"],
    ["subgroupShuffleUp", "value", "index"],
    ["subgroupShuffleXor", "value", "index"],
    ["quadBroadcast", "index", "index"],
  ]) {
    // SubgroupFunctionNode fields, the WGSL for each operand UUID, and the call.
    const { record, operands, wgsl } = reference(method);
    const native = ShaderSubgroupFunctionNode.deserialize(
      record,
      new Map(Object.entries(operands)),
    );
    expect(native.wgsl()).toBe(wgsl);
    expect(native.serialize(record.inputNodes)).toEqual(record);
    expect(Object.keys(record.inputNodes ?? {})).toHaveLength(
      [a, b].filter(Boolean).length,
    );
  }
});

it("rejects malformed node fields and never lowers unbound operand IDs as WGSL", () => {
  for (const _builtinName of ["constructor", "__proto__", "", 42]) {
    expect(() =>
      ShaderComputeBuiltinNode.deserialize({ global: false, _builtinName }),
    ).toThrow(/builtin/);
  }
  expect(() =>
    ShaderComputeBuiltinNode.deserialize({
      _builtinName: "localId",
      global: 1,
    }),
  ).toThrow(/boolean/);
  const bindings = new Map([["id", "4u"]]);
  for (const record of [
    { method: "unknown" },
    { method: "subgroupElect", inputNodes: [] },
    { method: "subgroupAdd", inputNodes: { aNode: "4u" } },
    { method: "subgroupAdd", inputNodes: { aNode: "id", other: "id" } },
    { method: "subgroupAdd", inputNodes: { aNode: "" } },
    { method: "subgroupAdd", inputNodes: { aNode: 4 } },
    { method: "quadBroadcast", inputNodes: { aNode: "id" } },
    { method: "subgroupElect", inputNodes: { aNode: "id" } },
  ])
    expect(() =>
      ShaderSubgroupFunctionNode.deserialize(record, bindings),
    ).toThrow(/subgroup/);
  expect(() =>
    new ShaderSubgroupFunctionNode("subgroupAdd").serialize({ aNode: "id" }),
  ).toThrow(/operands/);
});
