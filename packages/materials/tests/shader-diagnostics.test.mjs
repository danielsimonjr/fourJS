import { expect, it } from "vitest";
import {
  Node,
  NodeError,
  StackTrace,
  StorageBufferAttribute,
  WebGPURenderer,
  WGSLNodeBuilder,
} from "three/webgpu";
import * as t from "three/tsl";
import {
  NodeMaterialBuilder,
  ShaderGraphError,
  ShaderStackTrace,
  analyzeShaderGraph,
} from "../src/index.js";

it("matches r187 author locations and formatted diagnostics for saved browser stacks", () => {
  const stacks = [
    "Error: authoring\n    at tint (https://example.test/shaders/color.js?v=42:18:7)\n    at https://example.test/main.js:9:2",
    "colorize@https://example.test/shaders/color.js:8:11\n@https://example.test/main.js:2:6",
    "Error: no usable frames",
  ];
  for (const source of stacks) {
    const upstream = new StackTrace(source);
    const error = new Error();
    error.stack = source;
    const trace = new ShaderStackTrace(error);
    expect(
      trace.frames.map(({ fn, file, line, column }) => ({
        fn,
        file,
        line,
        column,
      })),
    ).toEqual(upstream.stack);
    expect(trace.getLocation()).toBe(upstream.getLocation());
    expect(trace.getError("invalid expression")).toBe(
      upstream.getError("invalid expression"),
    );
  }
});

it("retains distinct script paths for application frames with matching file names", () => {
  const trace = new ShaderStackTrace(
    "Error\n    at build (https://app.test/first/index.js?v=5:12:1)\n    at caller (https://app.test/second/index.js#v:9:3)",
  );
  expect(trace.frames.map((frame) => frame.source)).toEqual([
    "https://app.test/first/index.js",
    "https://app.test/second/index.js",
  ]);
});

// Both paths author an invalid selection now and discover it only during later validation.
function authorInvalidChoice(builder) {
  if (!builder) return t.select(t.bvec2(true, false), t.mat2(), t.mat2());
  const matrix = builder.mat2([1, 0, 0, 1]);
  return builder.constant([1, 0]).choose(matrix, matrix);
}

function thrown(action) {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error("Expected shader validation to fail");
}

it("reports the author of a failing node during later validation like a real r187 NodeError", () => {
  const previous = Node.captureStackTrace;
  let reference;
  try {
    Node.captureStackTrace = true;
    const invalid = authorInvalidChoice();
    const output = t.storage(
      new StorageBufferAttribute(new Float32Array(1), 1),
      "float",
      1,
    );
    const kernel = t
      .Fn(() => {
        output.element(0).assign(invalid.element(0).x);
      })()
      .compute(1);
    const renderer = new WebGPURenderer({ canvas: {} });
    const compiler = new WGSLNodeBuilder(null, renderer);
    compiler.compute = kernel;
    reference = thrown(() => compiler.build());
    expect(reference).toBeInstanceOf(NodeError);
    expect(reference.stackTrace).toBe(invalid.stackTrace);
    expect(reference.message).toMatch(/scalar or vector/);
  } finally {
    Node.captureStackTrace = previous;
  }

  const builder = new NodeMaterialBuilder();
  builder.captureStackTrace = true;
  const node = authorInvalidChoice(builder);
  builder.captureStackTrace = false;
  builder.output.color = builder.constant([0, 0, 0, 1]);
  const author = reference.stackTrace.stack.find((frame) =>
    frame.fn.endsWith("authorInvalidChoice"),
  );
  expect(author.file).toBe("shader-diagnostics.test.mjs");
  for (const validate of [() => builder.typeOf(node), () => builder.build()]) {
    const error = thrown(validate);
    expect(error).toBeInstanceOf(ShaderGraphError);
    expect(error).toBeInstanceOf(RangeError);
    expect(error.nodeId).toBe(node.nodeId);
    expect(error.message).toMatch(/scalar or vector/);
    expect(error.cause).toBeInstanceOf(ShaderGraphError);
    expect(error.cause.message).toBe(error.message);
    const first = error.stackTrace.frames[0];
    expect([first.fn, first.file]).toEqual([author.fn, author.file]);
    expect(first.line).toBeGreaterThan(0);
    expect(first.column).toBeGreaterThan(0);
    expect(error.stackTrace.getError(error.message)).toContain(first.file);
  }
});

it("keeps traces out of graph data and reports graph-wide or untraced failures without a source", () => {
  const snapshots = [false, true].map((enabled) => {
    const builder = new NodeMaterialBuilder();
    builder.captureStackTrace = enabled;
    builder.output.color = builder.constant([0, 0, 0, 1]);
    return builder.graph();
  });
  expect(JSON.stringify(snapshots[1])).toBe(JSON.stringify(snapshots[0]));
  const builder = new NodeMaterialBuilder();
  const bad = authorInvalidChoice(builder);
  builder.captureStackTrace = true;
  const error = thrown(() => builder.typeOf(bad));
  expect(error.nodeId).toBe(bad.nodeId);
  expect(error.stackTrace).toBeNull();
  expect(error.cause).toBeUndefined();
  const graphError = thrown(() =>
    analyzeShaderGraph({ ...snapshots[0], color: 999 }),
  );
  expect(graphError).toBeInstanceOf(ShaderGraphError);
  expect(graphError.nodeId).toBeNull();
  expect(graphError.stackTrace).toBeNull();
});
