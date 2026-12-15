import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import {
  ShaderComputeBuiltinNode,
  ShaderSubgroupFunctionNode,
} from "@fourjs/render-webgpu";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

function builder() {
  const b = new T.WGSLNodeBuilder(null, {
    backend: {},
    debug: { diagnostics: {} },
    hasFeature: (name) => name === "subgroups",
  });
  b.setShaderStage("compute");
  return b;
}

// Strip the graph envelope, keeping the fields owned by the individual node.
function fields(node) {
  const { uuid, type, metadata, nodes, ...record } = JSON.parse(
    JSON.stringify(node.toJSON()),
  );
  return record;
}

it("restores r187 compute builtins and queries identifiers in the active stage", () => {
  withObservedMethods(
    { ComputeBuiltinNode: "hasBuiltin serialize deserialize" },
    () => {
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
        const b = builder();
        const original = new T.ComputeBuiltinNode(name, type);
        original.global = type === "uint";
        const record = fields(original);
        const native = ShaderComputeBuiltinNode.deserialize(record);
        expect(native.nodeType).toBe(type);
        expect(native.serialize()).toEqual(record);
        const restored = new T.ComputeBuiltinNode("localId", type);
        restored.deserialize(native.serialize());
        expect(restored.global).toBe(original.global);
        expect(b.flowStagesNode(restored).result).toBe(native.identifier);
        // WGSL attributes and stage-local lookup keys are separate registries.
        b.getBuiltin(native.attribute, name, native.wgslType, "attribute");
        b.setShaderStage("attribute");
        expect(b.hasBuiltin(native.attribute)).toBe(true);
        expect(native.hasBuiltin(new Set([native.attribute]))).toBe(
          restored.hasBuiltin(b),
        );
        b.setShaderStage("compute");
        const registered = new Set();
        expect(native.hasBuiltin(registered)).toBe(restored.hasBuiltin(b));
        b.getBuiltin(name, name, native.wgslType);
        registered.add(name);
        expect(restored.hasBuiltin(b)).toBe(true);
        expect(native.hasBuiltin(registered)).toBe(restored.hasBuiltin(b));
        b.setShaderStage("fragment");
        expect(native.hasBuiltin(new Set())).toBe(restored.hasBuiltin(b));
      }
    },
  );
});

it("preserves r187 subgroup call operands, shared UUIDs and lowered expressions", () => {
  withObservedMethods({ SubgroupFunctionNode: "serialize deserialize" }, () => {
    const value = S.uint(4),
      index = S.uint(1);
    for (const [method, a = null, b = null] of [
      ["subgroupElect"],
      ["subgroupBallot", S.bool(true)],
      ["subgroupAll", S.bool(false)],
      ["subgroupAny", S.bool(true)],
      ["subgroupAdd", value],
      ["subgroupInclusiveAdd", value],
      ["subgroupExclusiveAdd", value],
      ["subgroupMul", value],
      ["subgroupInclusiveMul", value],
      ["subgroupExclusiveMul", value],
      ["subgroupAnd", value],
      ["subgroupOr", value],
      ["subgroupXor", value],
      ["subgroupMin", value],
      ["subgroupMax", value],
      ["quadSwapX", value],
      ["quadSwapY", value],
      ["quadSwapDiagonal", value],
      ["subgroupBroadcastFirst", value],
      ["subgroupBroadcast", value, index],
      ["subgroupShuffle", value, index],
      ["subgroupShuffleDown", value, index],
      ["subgroupShuffleUp", value, index],
      ["subgroupShuffleXor", value, index],
      ["quadBroadcast", index, index],
    ]) {
      const graph = builder();
      const original = new T.SubgroupFunctionNode(method, a, b);
      const record = fields(original);
      const children = [a, b].filter(Boolean);
      const nodes = Object.fromEntries(children.map((n) => [n.uuid, n]));
      const bindings = new Map(
        children.map((n) => [n.uuid, graph.flowStagesNode(n).result]),
      );
      const native = ShaderSubgroupFunctionNode.deserialize(record, bindings);
      expect(native.wgsl()).toBe(graph.flowStagesNode(original).result);
      const serialized = native.serialize(record.inputNodes);
      expect(serialized).toEqual(record);
      const restored = new T.SubgroupFunctionNode();
      restored.deserialize({ ...serialized, meta: { nodes } });
      expect(restored.aNode).toBe(a);
      expect(restored.bNode).toBe(b);
      expect(graph.flowStagesNode(restored).result).toBe(native.wgsl());
    }
  });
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
