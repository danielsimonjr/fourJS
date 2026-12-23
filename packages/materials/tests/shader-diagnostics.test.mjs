import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderGraphError,
  ShaderStackTrace,
  analyzeShaderGraph,
} from "../src/index.js";

it("matches r187 author locations and formatted diagnostics for saved browser stacks", () => {
  // Parsed frames, location and formatted error from three r187's StackTrace
  const stacks = [
    [
      "Error: authoring\n    at tint (https://example.test/shaders/color.js?v=42:18:7)\n    at https://example.test/main.js:9:2",
      [
        { fn: "tint", file: "color.js", line: 18, column: 7 },
        { fn: "", file: "main.js", line: 9, column: 2 },
      ],
      '"tint()" at "color.js:18"',
      "invalid expression\n    at tint (color.js:18:7)\n    at main.js:9:2",
    ],
    [
      "colorize@https://example.test/shaders/color.js:8:11\n@https://example.test/main.js:2:6",
      [
        { fn: "colorize", file: "color.js", line: 8, column: 11 },
        { fn: "", file: "main.js", line: 2, column: 6 },
      ],
      '"colorize()" at "color.js:8"',
      "invalid expression\n    at colorize (color.js:8:11)\n    at main.js:2:6",
    ],
    ["Error: no usable frames", [], "[Unknown location]", "invalid expression"],
  ];
  for (const [source, frames, location, message] of stacks) {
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
    ).toEqual(frames);
    expect(trace.getLocation()).toBe(location);
    expect(trace.getError("invalid expression")).toBe(message);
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

// The invalid selection is discovered only during later validation.
function authorInvalidChoice(builder) {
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
  // The same choice in three r187 fails WGSLNodeBuilder.build() with a NodeError
  // that needs a scalar or vector and names authorInvalidChoice in this file.
  const builder = new NodeMaterialBuilder();
  builder.captureStackTrace = true;
  const node = authorInvalidChoice(builder);
  builder.captureStackTrace = false;
  builder.output.color = builder.constant([0, 0, 0, 1]);
  for (const validate of [() => builder.typeOf(node), () => builder.build()]) {
    const error = thrown(validate);
    expect(error).toBeInstanceOf(ShaderGraphError);
    expect(error).toBeInstanceOf(RangeError);
    expect(error.nodeId).toBe(node.nodeId);
    expect(error.message).toMatch(/scalar or vector/);
    expect(error.cause).toBeInstanceOf(ShaderGraphError);
    expect(error.cause.message).toBe(error.message);
    const first = error.stackTrace.frames[0];
    expect([first.fn, first.file]).toEqual([
      "authorInvalidChoice",
      "shader-diagnostics.test.mjs",
    ]);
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
