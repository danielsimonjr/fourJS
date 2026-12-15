import * as T from "three/webgpu";
import * as S from "three/tsl";
import { expect, it, vi } from "vitest";
import { shaderFn, ShaderGraphBuilder } from "@fourjs/materials";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";

it("compares isolated builds, replacement contexts, stack and bypass assignments against r187", () => {
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    withObservedMethods(
      { IsolateNode: "getParent isCacheable setParent" },
      () => {
        for (const method of [
          "overrideNode",
          "overrideNodes",
          "context",
          "toStack",
          "cache",
          "isolate",
          "bypass",
        ]) {
          for (const assign of [false, true]) {
            const x = S.property("float", "x"),
              v = S.float(4),
              key = method + (assign ? "Assign" : "");
            const b = new T.NodeBuilder(
              null,
              { debug: { diagnostics: {} } },
              null,
            );
            b.setShaderStage("fragment");
            const params = {
              overrideNode: [x, v],
              overrideNodes: [[[x, v]]],
              context: [{ overrideNodes: new Map([[x, () => v]]) }],
              toStack: [],
              cache: [false],
              isolate: [],
              bypass: [v],
            };
            const old = S.getCurrentStack(),
              stack = S.stack();
            S.setCurrentStack(stack);
            let result;
            try {
              result = x[key](...params[method]);
            } finally {
              S.setCurrentStack(old);
            }
            const source = assign ? stack.nodes.at(-1).sourceNode : result;

            if (source.isIsolateNode) {
              expect(source.getParent()).toBe(method !== "cache");
              expect(source.isCacheable(b)).toBe(false);
              expect(source.setParent(method !== "cache")).toBe(source);
            }
            const { code, result: out } = b.flowStagesNode(
              assign ? stack : result,
            );
            const replacement =
              method.startsWith("override") || method === "context";
            const term = replacement ? "4.0" : "x";
            expect((code + out).replace(/\s+/g, "")).toBe(
              (method === "bypass" ? "4.0;" : "") +
                (assign ? "x=" + term + ";" : term),
            );
            const graph = new ShaderGraphBuilder("screen"),
              input = Native.float(2).toVar(),
              value = Native.float(4);
            const inspected = [];
            const values = {
              overrideNode: [input, value],
              overrideNodes: [[[input, value]]],
              context: [{ overrideNodes: new Map([[input, value]]) }],
              toStack: [],
              cache: [false],
              isolate: [],
              bypass: [value.debug((_, id) => inspected.push(id))],
            };
            const authored = input[key](...values[method]);
            if (assign) expect(authored).toBe(input);
            graph.output.color = shaderFn(graph, () =>
              Native.vec4(authored).build(graph),
            );
            expect(evaluateScreenGraph(graph.graph(), {})).toEqual(
              Array(4).fill(replacement ? 4 : 2),
            );
            expect(inspected.length).toBe(method === "bypass" ? 1 : 0);
          }
        }
      },
    );
  } finally {
    warning.mockRestore();
  }
});

it("keeps nested replacements and detached caches local to each build, including failures", () => {
  const b = new ShaderGraphBuilder("screen");
  const x = Native.float(2),
    y = Native.float(3),
    sum = x.add(y);
  const original = sum.build(b);
  expect(sum.isolate().build(b)).toBe(original);
  expect(sum.cache(false).build(b)).not.toBe(original);
  expect(() => sum.overrideNode(x, Native.vec2(1)).build(b)).toThrow(
    /preserve/,
  );
  const broken = sum
    .debug(() => {
      throw Error("debug");
    })
    .overrideNode(x, Native.float(1));
  expect(() => broken.build(b)).toThrow(/debug/);
  expect(sum.build(b)).toBe(original);
  const changed = sum
    .overrideNode(y, Native.float(6))
    .overrideNode(x, Native.float(7));
  const doubled = sum.overrideNodes([
    [x, Native.float(4)],
    [y, Native.float(6)],
  ]);
  b.output.color = Native.vec4(sum, changed, doubled, sum).build(b);
  expect(evaluateScreenGraph(b.graph(), {})).toEqual([5, 13, 10, 5]);
});
