import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderFn,
  shaderGetCurrentStack,
  shaderIf,
  shaderSwitch,
} from "@fourjs/materials";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";

it("preserves typed struct members and array indexing from an r187 kernel", () => {
  // An r187 kernel builds `table` from two Pixel structs and `factors` from
  // float(0.125).toArray(8), and writes this for each lane:
  //   vec4<f32>( table[ ( localId.x % 2u ) ].color,
  //     ( table[ ( localId.x % 2u ) ].alpha + factors[ localId.x ] ) )
  // Screen graphs lower record fields to typed tables. Supply the same
  // indices as the kernel and evaluate all eight lanes on the CPU.
  const pixel = Native.struct({ color: "vec3", alpha: "float" });
  const first = pixel({ color: Native.vec3(1, 0, 0), alpha: 0.25 });
  const second = pixel({ color: Native.vec3(0, 0, 1), alpha: 0.75 });
  const uv = Native.uv();
  const field = (name) =>
    Native.array([first.get(name), second.get(name)]).element(uv.x);
  const factor = Native.float(0.125).toVar();
  const array = factor.toArray(8);
  factor.assign(0.5);
  expect(array.getArrayCount()).toBe(8);
  const graph = new ShaderGraphBuilder("screen");
  graph.output.color = Native.vec4(
    field("color"),
    field("alpha").add(array.element(uv.y)),
  ).build(graph);
  for (let lane = 0; lane < 8; lane++)
    expect(
      evaluateScreenGraph(graph.graph(), { uv: [lane % 2, lane] }),
    ).toEqual(lane % 2 ? [0, 0, 1, 0.875] : [1, 0, 0, 0.375]);
});

it("rejects inconsistent member and array initializers", () => {
  const pixel = Native.struct({ color: "vec3", alpha: "float" });
  const b = new ShaderGraphBuilder("screen");
  expect(() => pixel({ alpha: 1 })).toThrow(/number/);
  expect(() => pixel({ alpha: 1, x: 1 })).toThrow(/color/);
  expect(() => pixel({ alpha: 1, color: 1 }).get("color").build(b)).toThrow(
    /vec3/,
  );
  expect(() => Native.array([])).toThrow(/length/);
  expect(() => Native.float().toArray(0.25)).toThrow(/length/);
  expect(() => Native.float().toArray(Number.MAX_SAFE_INTEGER)).toThrow(
    /length/,
  );
});

it("authors each r187 If, ElseIf and Else branch once, with first-match priority", () => {
  for (const useSwitch of [false, true]) {
    // The values r187 StackNode branches write, in the order it emits them. The
    // If tests key > 2, then key > 1. The Switch tests key == 1 or 2, then 3.
    const values = useSwitch ? [3, 4, 6] : [11, 7, 5];
    const graph = new ShaderGraphBuilder("screen");
    const actual = [];
    const pick = shaderFn(graph, () => {
      const key = graph.uniform("key", "float");
      if (useSwitch)
        return shaderSwitch(key)
          .case(1, 2, () => 3)
          .case(3, () => 4)
          .defaultValue(() => 6);
      return shaderIf(key.compare(">", 2), () => {
        actual.push("a");
        return 11;
      })
        .elseIf(key.compare(">", 1), () => {
          actual.push("b");
          return 7;
        })
        .elseValue(() => {
          actual.push("c");
          return 5;
        });
    });
    if (!useSwitch) expect(actual).toEqual(["a", "b", "c"]);
    graph.output.color = graph.vec4(pick, 0, 0, 1);
    for (const key of [0, 1, 2, 3, 4]) {
      const expected = useSwitch
        ? key === 1 || key === 2
          ? 0
          : key === 3
            ? 1
            : 2
        : key > 2
          ? 0
          : key > 1
            ? 1
            : 2;
      expect(evaluateScreenGraph(graph.graph(), { uniforms: { key } })[0]).toBe(
        values[expected],
      );
    }
  }
});

it("restores an outer authoring stack even when a nested body throws", () => {
  const b = new ShaderGraphBuilder("screen");
  shaderFn(b, (outer) => {
    expect(() =>
      shaderFn(b, () => {
        throw Error("inner");
      }),
    ).toThrow(/inner/);
    expect(shaderGetCurrentStack()).toBe(outer);
    const previous = shaderFn(b, () => 3);
    expect(shaderGetCurrentStack()).toBe(outer);
    const branch = shaderIf(1, () => previous);
    const calls = [];
    branch.recordThen(() => calls.push("recorded"));
    expect(calls).toEqual(["recorded"]);
    return branch.elseValue(() => 4);
  });
  expect(shaderGetCurrentStack()).toBeNull();
});
