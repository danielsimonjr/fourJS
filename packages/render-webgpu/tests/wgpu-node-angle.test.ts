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
  const source = emitShaderGraphWgsl(graph).code;
  for (const expression of [
    "cross(n0, n1)",
    "reflect(n3, n1)",
    "distance(n4, n1)",
    "clamp(n4, vec3<f32>(n2), n1)",
    "smoothstep(vec3<f32>(n2), n1, n6)",
    "refract(n7, n1, n2)",
    "faceForward(n8, n0, n1)",
  ])
    expect(source).toContain(expression);
});

it("emits fragment derivatives using the native Y-up convention", () => {
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "unary", op: "dFdx", source: 0 },
      { kind: "unary", op: "dFdy", source: 0 },
      { kind: "binary", op: "add", left: 1, right: 2 },
      { kind: "unary", op: "fwidth", source: 0 },
      { kind: "compose", type: "vec4", parts: [3, 4] },
    ],
    color: 5,
  };
  const source = emitShaderGraphWgsl(graph).code;
  for (const expression of ["dpdx(n0)", "(-dpdy(n0))", "fwidth(n0)"])
    expect(source).toContain(expression);
});

it.each(["2d", "cube", "3d", "array"] as const)(
  "emits distinct explicit and biased %s texture samples",
  (dimension) => {
    const two = dimension === "2d";
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        {
          kind: "constant",
          type: two ? "vec2" : "vec3",
          value: two ? [0, 0] : [0, 0, 0],
        },
        { kind: "constant", type: "float", value: [1] },
        { kind: "texture", name: "coarse", dimension, uv: 0, level: 1 },
        { kind: "texture", name: "detail", dimension, uv: 0, bias: 1 },
        { kind: "swizzle", source: 2, pattern: "xyz" },
      ],
      color: 3,
      positionOffset: 4,
    };
    const emitted = emitShaderGraphWgsl(graph);
    const coords = dimension === "array" ? "n0.xy, i32(round(n0.z))" : "n0";
    expect(emitted.code).toContain(
      `textureSampleLevel(t_coarse, s_coarse, ${coords}, n1)`,
    );
    expect(emitted.code).toContain(
      `textureSampleBias(t_detail, s_detail, ${coords}, n1)`,
    );
    expect(emitted.vertexTextures).toEqual([0]);
  },
);

it.each(["2d", "array", "cube", "3d"] as const)(
  "emits scoped gradient coordinates for %s",
  (dimension) => {
    const array = dimension === "array",
      two = dimension === "2d";
    const small = two || array;
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        {
          kind: "constant",
          type: two ? "vec2" : "vec3",
          value: two ? [0, 0] : [0, 0, 1],
        },
        {
          kind: "constant",
          type: small ? "vec2" : "vec3",
          value: small ? [1, 0] : [1, 0, 0],
        },
        {
          kind: "constant",
          type: small ? "vec2" : "vec3",
          value: small ? [0, 1] : [0, 1, 0],
        },
        { kind: "texture", dimension, name: "map", uv: 0, grad: [1, 2] },
      ],
      color: 3,
    };
    const expected = `textureSampleGrad(t_map, s_map, ${array ? "n0.xy, i32(round(n0.z))" : "n0"}, n1, n2)`;
    expect(emitShaderGraphWgsl(graph).code).toContain(expected);
    if (two) {
      expect(
        emitShaderGraphWgsl({ ...graph, domain: "screen" }, ["map"]).code,
      ).toContain(expected);
      expect(
        emitShaderGraphWgsl({ ...graph, domain: "screen" }).code,
      ).toContain(
        "vec2<f32>(n0.x, 1.0 - n0.y), vec2<f32>(n1.x, -n1.y), vec2<f32>(n2.x, -n2.y)",
      );
    }
  },
);
