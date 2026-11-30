/**
 * Compiles one graph that names RFC 0001's `angle` operator — a dedicated
 * file so `node-material-glsl.json` does not have to move.
 */

import { describe, expect, it } from "vitest";

import { emitShaderGraphGlsl } from "../src/index.js";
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

describe("emitShaderGraphGlsl — angle operator", () => {
  it("emits GLSL two-argument atan(y, x) for a vec2", () => {
    const emitted = emitShaderGraphGlsl(angleGraph());
    expect(emitted.fragment).toContain("float n1 = atan(n0.y, n0.x);");
    expect(emitted.fragment).not.toContain("angle(");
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
  const source = emitShaderGraphGlsl(graph).fragment;
  expect(source).toContain("pow(vec2(n1), n0)");
  expect(source).toContain("mod(n2, vec2(n1))");
  expect(source).toContain("atan(n3, n0)");
});

it("emits geometric and interpolation operators with scalar bounds and ratio", () => {
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "constant", type: "vec3", value: [1, 0, 0] },
      { kind: "constant", type: "vec3", value: [0, 1, 0] },
      { kind: "constant", type: "float", value: [0.5] },
      { kind: "binary", op: "cross", left: 0, right: 1 },
      { kind: "binary", op: "reflect", left: 3, right: 1 },
      { kind: "binary", op: "distance", left: 4, right: 1 },
      { kind: "ternary", op: "clamp", inputs: [4, 2, 1] },
      { kind: "ternary", op: "smoothstep", inputs: [2, 1, 6] },
      { kind: "ternary", op: "refract", inputs: [7, 1, 2] },
      { kind: "ternary", op: "faceForward", inputs: [8, 0, 1] },
      { kind: "compose", type: "vec4", parts: [9, 5] },
    ],
    color: 10,
  };
  const source = emitShaderGraphGlsl(graph).fragment;
  for (const expression of [
    "cross(n0, n1)",
    "reflect(n3, n1)",
    "distance(n4, n1)",
    "clamp(n4, vec3(n2), n1)",
    "smoothstep(vec3(n2), n1, n6)",
    "refract(n7, n1, n2)",
    "faceforward(n8, n0, n1)",
  ])
    expect(source).toContain(expression);
});

it("declares an explicit vertex sampler and emits biased fragment lookup", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "constant", type: "float", value: [1] },
      { kind: "texture", name: "coarse", uv: 0, level: 1 },
      { kind: "texture", name: "detail", uv: 0, bias: 1 },
      { kind: "swizzle", source: 2, pattern: "xyz" },
    ],
    color: 3,
    positionOffset: 4,
  };
  const emitted = emitShaderGraphGlsl(graph);
  expect(emitted.vertex).toContain("uniform sampler2D s_coarse;");
  expect(emitted.vertex).not.toContain("s_detail");
  expect(emitted.vertex).toContain("textureLod(s_coarse, n0, n1)");
  expect(emitted.fragment).toContain("texture(s_detail, n0, n1)");
});

it("emits explicit gradients after the spatial coordinates", () => {
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "constant", type: "vec2", value: [1, 0] },
      { kind: "constant", type: "vec2", value: [0, 1] },
      { kind: "texture", name: "map", uv: 0, grad: [1, 2] },
    ],
    color: 3,
  };
  expect(emitShaderGraphGlsl(graph).fragment).toContain(
    "textureGrad(s_map, n0, n1, n2)",
  );
});
