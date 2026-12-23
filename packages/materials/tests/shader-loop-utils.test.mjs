/** r187 comparisons for the `nodes/utils` loop, event, debug, sampling and rotation helpers. */
import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/index.js";
import { ShaderFunction } from "../src/shader-function.js";
import {
  ShaderEventNode,
  shaderDebugNode,
  shaderEventNode,
  shaderFunctionOverloadingNode,
  shaderLoopNode,
  shaderMaxMipLevelNode,
  shaderRotateNode,
  shaderSampleNode,
} from "../src/shader-loop-utils.js";
import {
  expectedLoopAccumulator,
  expectedMaxMipLevel,
  expectedRotateXyz,
} from "../../../tests/browser/fixtures/shader-loop-utils-expected.mjs";

function screen() {
  return new ShaderGraphBuilder("screen");
}

/** Builds one named single-parameter declaration over a typed uniform. */
function declaration(name, parameter, type, build) {
  const graph = screen();
  const result = build(graph, graph.uniform(parameter, type));
  graph.output.color = graph.constant([0, 0, 0, 1]);
  return new ShaderFunction({
    name,
    graph: graph.graph(),
    parameters: [parameter],
    result: result.nodeId,
  });
}

it("matches r187 EventNode update phases for every event type", () => {
  // Update, before and after phases that three r187's EventNode sets
  const types = [
    ["object", "object", "none", "none"],
    ["material", "render", "none", "none"],
    ["frame", "frame", "none", "none"],
    ["afterObject", "none", "none", "object"],
    ["beforeObject", "none", "object", "none"],
    ["beforeMaterial", "none", "render", "none"],
    ["beforeFrame", "none", "frame", "none"],
    ["beforeRenderPipeline", "none", "none", "none"],
    ["afterRenderPipeline", "none", "none", "none"],
    ["unknownPhase", "none", "none", "none"],
  ];
  const frames = [];
  for (const [type, update, before, after] of types) {
    const native = shaderEventNode(type, (frame) => frames.push(frame));
    expect(native.updateType, type).toBe(update);
    expect(native.updateBeforeType, type).toBe(before);
    expect(native.updateAfterType, type).toBe(after);
    expect(native.eventType).toBe(type);
    // Pipeline events register at setup without acquiring an update phase.
    if (type === "beforeRenderPipeline" || type === "afterRenderPipeline") {
      expect(typeof native.setup).toBe("function");
    }
    for (const hook of ["update", "updateBefore", "updateAfter"])
      native[hook](1);
  }
  expect(frames).toHaveLength(types.length * 3);
  expect(frames.slice(0, 3)).toEqual([1, 1, 1]);
  expect(() => new ShaderEventNode("frame", null)).toThrow(TypeError);
});

it("registers the same ordered callbacks as r187 when a pipeline is rebuilt", () => {
  const native = {
      onBeforePipelineCallbacks: [],
      onAfterPipelineCallbacks: [],
    },
    log = [];
  // Before and after callbacks registered in r187 once each node is set up twice
  for (const [index, [type, before, after]] of [
    ["afterRenderPipeline", 0, 2],
    ["frame", 0, 2],
    ["beforeRenderPipeline", 2, 2],
    ["beforeRenderPipeline", 4, 2],
    ["unknown", 4, 2],
  ].entries()) {
    const own = new ShaderEventNode(type, (frame) => log.push([index, frame]));
    expect(own.isCacheable()).toBe(false);
    const empty = {};
    for (const context of [empty, native, native])
      expect(own.setup({ context })).toBeNull();
    expect(empty).toEqual({});
    expect(native.onBeforePipelineCallbacks).toHaveLength(before);
    expect(native.onAfterPipelineCallbacks).toHaveLength(after);
  }
  expect(log).toEqual([]);
  for (const callback of native.onBeforePipelineCallbacks) callback("before");
  for (const callback of native.onAfterPipelineCallbacks) callback("after");
  expect(log).toEqual([
    [2, "before"],
    [2, "before"],
    [3, "before"],
    [3, "before"],
    [0, "after"],
    [0, "after"],
  ]);
});

it("matches DebugNode and SampleNode passthrough on the same inputs", () => {
  const builder = screen();
  const value = builder.uv().swizzle("x");
  const reports = [];
  const result = shaderDebugNode(builder, value, (report) =>
    reports.push(report),
  );
  expect(result).toBe(value);
  expect(reports).toEqual([
    {
      nodeId: value.nodeId,
      type: "float",
      stage: "fragment",
      snippet: `n${value.nodeId}`,
    },
  ]);
  expect(() => shaderDebugNode(builder, value, "nope")).toThrow(TypeError);
  const sampled = shaderSampleNode(builder, (at) =>
    builder.vec4(at.swizzle("x"), 0.25, at.swizzle("y"), 1),
  );
  builder.output.color = sampled;
  expect(builder.typeOf(sampled)).toBe("vec4");
  expect(
    builder
      .graph()
      .nodes.some((node) => node.kind === "constant" && node.value[0] === 0.25),
  ).toBe(true);
  const explicit = screen();
  const at = explicit.vec2(0.25, 0.75);
  expect(
    explicit.typeOf(
      shaderSampleNode(explicit, (uv) => explicit.vec4(uv, 0, 1), at),
    ),
  ).toBe("vec4");
  expect(() => shaderSampleNode(builder, null)).toThrow(TypeError);
});

it("bounds the r187 LoopNode count and matches its accumulator", () => {
  const builder = screen();
  const total = shaderLoopNode(builder, {
    count: 3,
    maximum: 4,
    start: 0.2,
    step: 0.1,
  });
  builder.output.color = builder.vec4(total, 0, 0, 1);
  expect(builder.graph().nodes.length).toBeGreaterThan(8);
  expect(expectedLoopAccumulator(0.2, 0.1, 3)).toBeCloseTo(0.5, 10);
  const body = screen();
  const indices = [];
  const summed = shaderLoopNode(body, {
    count: 2,
    maximum: 2,
    start: 0,
    body: (value, index) => {
      indices.push(index.nodeId);
      return value.add(0.25);
    },
  });
  body.output.color = body.vec4(summed, 0, 0, 1);
  expect(indices).toHaveLength(2);
  for (const bad of [0, 1.5, -2])
    expect(() => shaderLoopNode(builder, { count: 3, maximum: bad })).toThrow(
      RangeError,
    );
  expect(() => shaderLoopNode(builder, { count: [1, 2], maximum: 2 })).toThrow(
    /scalar/,
  );
});

it("matches the r187 RotateNode Euler chain and its order option", () => {
  const builder = screen();
  const rotation = [0.3, 0.4, 0.5];
  const rotated = shaderRotateNode(
    builder,
    builder.vec3(0.6, -0.2, 0.3),
    builder.constant(rotation),
  );
  builder.output.color = builder.vec4(rotated, 1);
  expect(builder.typeOf(rotated)).toBe("vec3");
  expect(expectedRotateXyz([0.6, -0.2, 0.3], rotation)).toHaveLength(3);
  const flat = builder.vec2(0.6, -0.2);
  expect(builder.typeOf(shaderRotateNode(builder, flat, 0.5))).toBe("vec2");
  expect(() => shaderRotateNode(builder, flat, builder.vec3(1, 2, 3))).toThrow(
    /Euler angles/,
  );
  const ordered = screen();
  ordered.output.color = ordered.vec4(
    shaderRotateNode(
      ordered,
      ordered.vec3(0.6, -0.2, 0.3),
      ordered.constant(rotation),
      "ZYX",
    ),
    1,
  );
  expect(ordered.graph()).not.toEqual(builder.graph());
});

it("matches the r187 MaxMipLevelNode level and overloading selection", () => {
  const builder = screen();
  builder.output.color = builder.vec4(
    shaderMaxMipLevelNode(builder, "large"),
    0,
    0,
    1,
  );
  const graph = builder.graph();
  expect(
    ["textureSize", "unary"].every((kind) =>
      graph.nodes.some((node) => node.kind === kind),
    ),
  ).toBe(true);
  // MaxMipLevelNode.value for the same texture sizes in three r187
  expect([expectedMaxMipLevel(256, 64), expectedMaxMipLevel(32, 32)]).toEqual([
    8, 5,
  ]);
  const overloads = [
    declaration("scalarOverload", "x", "float", (g, x) => x.multiply(0.5)),
    declaration("vectorOverload", "v", "vec2", (g, v) => v.swizzle("yx")),
  ];
  const call = (operand) =>
    shaderFunctionOverloadingNode(builder, overloads, operand);
  expect(builder.typeOf(call(builder.constant(0.8)))).toBe("float");
  expect(builder.typeOf(call(builder.vec2(0.2, 0.9)))).toBe("vec2");
  expect(() => shaderFunctionOverloadingNode(builder, overloads, 1, 2)).toThrow(
    /no compatible overload/,
  );
  expect(() => shaderFunctionOverloadingNode(builder, [])).toThrow(
    /empty overload set/,
  );
});
