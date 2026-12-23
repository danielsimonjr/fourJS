import { expect, it } from "vitest";
import { shaderFn, ShaderGraphBuilder } from "@fourjs/materials";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("compares isolated builds, replacement contexts, stack and bypass assignments against r187", () => {
  // GLSL that r187 generates when "x" is replaced by, or followed by, 4.0
  const code = reference("generated code");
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
      const key = method + (assign ? "Assign" : "");
      const [bypassed, term] = code[key]
        .match(/^(4\.0;)?(?:x=)?(4\.0|x);?$/)
        .slice(1);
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
      expect(evaluateScreenGraph(graph.graph(), {}), key).toEqual(
        Array(4).fill(term === "x" ? 2 : 4),
      );
      expect(inspected, key).toHaveLength(bypassed ? 1 : 0);
    }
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
