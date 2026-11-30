/**
 * Compiles one graph that names RFC 0001's `angle` operator — a dedicated
 * file so `node-material-wgsl.json` does not have to move.
 */

import { describe, expect, it } from "vitest";

import { emitShaderGraphWgsl } from "../src/index.js";
import type { ShaderGraph } from "@fourjs/render";

function angleGraph(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "unary", op: "angle", source: 0 },
      { kind: "constant", type: "vec3", value: [0, 0, 1] },
      { kind: "compose", type: "vec4", parts: [1, 2] },
    ],
    color: 3,
  };
}

describe("emitShaderGraphWgsl — angle operator", () => {
  it("emits WGSL atan2(y, x) for a vec2", () => {
    const emitted = emitShaderGraphWgsl(angleGraph());
    expect(emitted.code).toContain("let n1 : f32 = atan2(n0.y, n0.x);");
    expect(emitted.code).not.toContain("angle(");
  });
});

it("emits portable binary math for scalar-left, scalar-right and equal-width pairs", () => {
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "constant", type: "float", value: [2] },
      { kind: "binary", op: "pow", left: 1, right: 0 },
      { kind: "binary", op: "mod", left: 2, right: 1 },
      { kind: "binary", op: "atan2", left: 3, right: 0 },
      { kind: "compose", type: "vec4", parts: [4, 4] },
    ],
    color: 5,
  };
  const source = emitShaderGraphWgsl(graph).code;
  expect(source).toContain("pow(vec2<f32>(n1), n0)");
  expect(source).toContain("n2 - vec2<f32>(n1) * floor(n2 / vec2<f32>(n1))");
  expect(source).toContain("atan2(n3, n0)");
});
