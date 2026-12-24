/**
 * Snippet sources are strings an application may load. A hostile one must end
 * in the parser's own RangeError, never in the engine's stack overflow.
 */
import { describe, expect, it } from "vitest";

import {
  ShaderGraphBuilder,
  shaderCodeNode,
  shaderExpressionNode,
  shaderJs,
} from "../src/index.js";

const HUGE = 200_000;
const nesting = /nests deeper than 256 levels/;
const operands = /exceeds 1024 operands/;

function expression(source: string): unknown {
  return shaderExpressionNode(new ShaderGraphBuilder("surface"), source);
}

function declaration(body: string): unknown {
  return shaderCodeNode(`float f(float x) { return ${body}; }`).declarations();
}

describe("snippet parser bounds", () => {
  it("refuses deep parentheses", () => {
    const deep = (value: string) => "(".repeat(HUGE) + value + ")".repeat(HUGE);
    expect(() => expression(deep("1.0"))).toThrow(nesting);
    expect(() => declaration(deep("x"))).toThrow(nesting);
    expect(() => shaderJs(`(x) => ${deep("x")}`)).toThrow(nesting);
  });

  it("refuses long sign chains", () => {
    const signs = "-".repeat(HUGE);
    expect(() => expression(`${signs}1.0`)).toThrow(nesting);
    expect(() => declaration(`${signs}x`)).toThrow(nesting);
    expect(() => shaderJs(`(x) => ${signs}x`)).toThrow(nesting);
  });

  it("refuses deep call nesting", () => {
    const calls = (value: string) =>
      "float(".repeat(HUGE) + value + ")".repeat(HUGE);
    expect(() => expression(calls("1.0"))).toThrow(nesting);
    expect(() => declaration(calls("x"))).toThrow(nesting);
  });

  it("refuses very long operator chains", () => {
    expect(() => expression("1.0" + "+1.0".repeat(HUGE))).toThrow(operands);
    expect(() => declaration("x" + "+x".repeat(HUGE))).toThrow(operands);
    expect(() => shaderJs("(x) => x" + "+x".repeat(HUGE))).toThrow(operands);
    expect(() =>
      expression("vec4(1.0, 2.0, 3.0, 4.0)" + ".xyzw".repeat(HUGE)),
    ).toThrow(operands);
  });

  it("still accepts expressions at the bounds", () => {
    const nested = "(".repeat(255) + "x" + ")".repeat(255);
    expect(shaderJs(`(x) => ${nested}`).evaluate([3])).toBe(3);
    const sum = shaderJs("(x) => x" + "+x".repeat(1023));
    expect(sum.evaluate([1])).toBe(1024);
    expect(() => declaration(nested)).not.toThrow();
    expect(() => declaration("x" + "+x".repeat(1023))).not.toThrow();
  });

  it("gives every statement of a body its own operand budget", () => {
    const term = "x" + "+x".repeat(900);
    const node = shaderCodeNode(
      `float f(float x) { float a = ${term}; float b = ${term}; return a + b; }`,
    );
    expect(node.declarations().has("f")).toBe(true);
  });
});
