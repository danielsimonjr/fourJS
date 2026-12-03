import { describe, expect, it } from "vitest";
import { FourError, isFourError } from "@fourjs/core";
import {
  NodeMaterialBuilder,
  shaderCodeNode,
  shaderExpressionNode,
  shaderFunctionNode,
} from "../src/index.js";

/**
 * The §96 boundary between raw r187 shader source and the closed graph
 * subset (§60, RFC 0012). Raw GLSL program text, shader-chunk includes and
 * dynamic node-expression strings are refused with a stable `FourError` code
 * before anything parses them; a snippet inside the documented subset still
 * compiles, and a subset syntax error stays an authoring `RangeError`.
 */

/** A raw GLSL program the way a r187 ShaderMaterial writes one. */
const RAW_GLSL_PROGRAM =
  "void main() { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }";

/** A raw GLSL helper that references a gl_ built-in without a main. */
const RAW_GLSL_BUILTIN = "float viewDepth() { return -gl_Position.w; }";

/** The r187 ShaderChunk route: splice upstream chunk text into a program. */
const CHUNK_INCLUDE =
  "#include <common>\nfloat square(float x) { return x * x; }";

/** A raw WGSL program the way a r187 wgslFn receives one. */
const RAW_WGSL_PROGRAM =
  "@fragment\nfn main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> { return vec4f(1.0); }";

/** A snippet that is entirely inside the documented subset. */
const SUBSET_SNIPPET = "float quarter(float x) { return x * 0.25; }";

function screen() {
  return new NodeMaterialBuilder();
}

/** Asserts the error is the boundary refusal with its code and category. */
function expectBoundaryRejection(thrower, reason) {
  try {
    thrower();
    expect.unreachable("expected a FourError");
  } catch (error) {
    expect(isFourError(error)).toBe(true);
    expect(error.name).toBe("FourError");
    expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    expect(error.context).toMatchObject({ reason });
  }
}

describe("raw source-string boundary (RFC 0012)", () => {
  it("refuses a raw GLSL program where a code node is expected", () => {
    expectBoundaryRejection(
      () => shaderCodeNode(RAW_GLSL_PROGRAM, [], "glsl"),
      "glsl-program-source",
    );
    expectBoundaryRejection(
      () => shaderFunctionNode(RAW_GLSL_PROGRAM, [], "glsl"),
      "glsl-program-source",
    );
  });

  it("refuses a gl_ built-in reference outside a main entry point", () => {
    expectBoundaryRejection(
      () => shaderCodeNode(RAW_GLSL_BUILTIN, [], "glsl"),
      "glsl-program-source",
    );
  });

  it("refuses a shader-chunk include before compiling the rest", () => {
    expectBoundaryRejection(
      () => shaderCodeNode(CHUNK_INCLUDE, [], "glsl"),
      "shader-chunk-include",
    );
    expectBoundaryRejection(
      () => shaderFunctionNode(CHUNK_INCLUDE, [], "glsl"),
      "shader-chunk-include",
    );
  });

  it("refuses a chunk include inside an expression snippet", () => {
    expectBoundaryRejection(
      () => shaderExpressionNode(screen(), "#include <common> + 0.5"),
      "shader-chunk-include",
    );
  });

  it("refuses a raw WGSL program", () => {
    expectBoundaryRejection(
      () => shaderCodeNode(RAW_WGSL_PROGRAM, [], "wgsl"),
      "wgsl-program-source",
    );
  });

  it("refuses a version directive, which only whole-program text carries", () => {
    expectBoundaryRejection(
      () =>
        shaderCodeNode(
          "#version 300 es\nprecision highp float;\nvoid main() { }",
          [],
          "glsl",
        ),
      "shader-chunk-include",
    );
  });

  it("does not refuse a comment that merely mentions the constructs", () => {
    // Comment text is stripped before marker detection, so a snippet that
    // documents the refusal compiles exactly as its code says.
    const commented = `// a raw main() or gl_FragColor reference stays out\n${SUBSET_SNIPPET}`;
    const fn = shaderFunctionNode(commented, [], "glsl");
    expect(fn.name).toBe("quarter");
    const blocked = `/* #include <common> */\n${SUBSET_SNIPPET}`;
    expect(shaderCodeNode(blocked, [], "glsl").source).toBe(blocked);
  });

  it("strips a line comment that runs to the end of the source", () => {
    const fn = shaderFunctionNode(
      `${SUBSET_SNIPPET}\n// a gl_FragColor mention with no trailing newline`,
      [],
      "glsl",
    );
    expect(fn.name).toBe("quarter");
  });

  it("refuses a dynamic node expression by name in an expression snippet", () => {
    // r187's expression() resolves `time` against its node grammar; the
    // closed subset has no scope in an expression, so any unresolved name is
    // that dynamic category, not a typo.
    expectBoundaryRejection(
      () => shaderExpressionNode(screen(), "time * 0.25"),
      "dynamic-node-expression",
    );
    expectBoundaryRejection(
      () => shaderExpressionNode(screen(), "sin(0.5)"),
      "dynamic-node-expression",
    );
  });

  it("keeps the refused name and offset in the error context", () => {
    try {
      shaderExpressionNode(screen(), "0.5 + time");
      expect.unreachable("expected a FourError");
    } catch (error) {
      expect(isFourError(error)).toBe(true);
      expect(error.context).toMatchObject({
        entry: "shaderExpressionNode",
        reason: "dynamic-node-expression",
        name: "time",
        at: 6,
      });
    }
  });

  it("still compiles an expression inside the subset", () => {
    const b = screen();
    const value = shaderExpressionNode(b, "0.5 * 2.0 + 0.25");
    expect(b.typeOf(value)).toBe("float");
  });

  it("keeps a subset syntax error an authoring RangeError, not a refusal", () => {
    // `&` is a malformed snippet, not raw program text: the tokenizer refuses
    // it after the boundary, as a RangeError.
    expect(() => shaderExpressionNode(screen(), "0.5 & 0.5")).toThrow(
      RangeError,
    );
    expect(() => shaderExpressionNode(screen(), "/* 0.5")).toThrow(RangeError);
  });

  it("keeps an unknown local in a declared function an authoring RangeError", () => {
    // Module mode has a scope, so an unresolved name there is a typo of a
    // parameter or local, not a dynamic node expression.
    expect(() =>
      shaderFunctionNode("float f(float x) { return y; }", [], "glsl"),
    ).toThrow(RangeError);
  });

  it("keeps the non-string type error ahead of the boundary", () => {
    expect(() => shaderCodeNode(0.5, [], "glsl")).toThrow(TypeError);
    expect(() => shaderExpressionNode(screen(), 0.5)).toThrow(TypeError);
  });
});
