import { describe, expect, it } from "vitest";
import { isFourError } from "@fourjs/core";
import {
  NodeMaterialBuilder,
  shaderCodeNode,
  shaderExpressionNode,
  shaderFunctionNode,
} from "../src/index.js";

/**
 * Adversarial companion to `shader-source-boundary.test.mjs` (RFC 0012, §96).
 *
 * The guard in `shader-code-nodes.ts` is `rawSourceReason`: one
 * `stripCommentsForMarkers` pass (BOM stripped, comments replaced with spaces
 * while keeping newlines, first close-delimiter wins, unterminated block tail
 * kept) then language-aware program markers. These cases stay pinned so that
 * scan cannot regress into a split original-vs-stripped check.
 */

/** A snippet entirely inside the documented subset. */
const SUBSET = "float quarter(float x) { return x * 0.25; }";

function screen() {
  return new NodeMaterialBuilder();
}

/** Runs `thrower` and returns the error it raised. */
function catchError(thrower) {
  try {
    thrower();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
}

describe("boundary guard: comment stripping disagrees with directive detection", () => {
  it("does not refuse an in-subset snippet whose block comment mentions #include", () => {
    // RFC 0012 §5: "Comment text is stripped before marker detection, so a
    // snippet that merely mentions a construct still compiles." The directive
    // regex is tested against the unstripped source, so a `#include` in a
    // *multi-line* comment is refused; the single-line form the suite pins
    // (`/* #include <common> */`) escapes only because the regex is
    // line-anchored and the directive is not at a line start there.
    const source = `/*\n#include <common>\n*/\n${SUBSET}`;
    const node = shaderCodeNode(source, [], "glsl");
    expect(node.source).toBe(source);
    expect(node.declarations().has("quarter")).toBe(true);
  });

  it("does not start a block comment after // /*", () => {
    const hidden = shaderCodeNode(`// /*\n${SUBSET}`, [], "glsl");
    expect(hidden.declarations().has("quarter")).toBe(true);
    const error = catchError(() =>
      shaderCodeNode(`// /*\n#include <common>\n${SUBSET}`, [], "glsl"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({ reason: "shader-chunk-include" });
  });

  it("treats // inside /* // */ as comment text, not a line comment", () => {
    const hidden = shaderCodeNode(
      `/* // #include <common> */\n${SUBSET}`,
      [],
      "glsl",
    );
    expect(hidden.declarations().has("quarter")).toBe(true);
    const error = catchError(() =>
      shaderCodeNode(`/* // */\n#include <common>\n${SUBSET}`, [], "glsl"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({ reason: "shader-chunk-include" });
  });

  it("refuses a directive after CRLF, a bare CR, or a leading tab", () => {
    for (const source of [
      `#include <common>\r\n${SUBSET}`,
      `float pad;\r#include <common>\n${SUBSET}`,
      `\t#include <common>\n${SUBSET}`,
    ]) {
      const error = catchError(() => shaderCodeNode(source, [], "glsl"));
      expect(isFourError(error)).toBe(true);
      expect(error.context).toMatchObject({
        entry: "shaderCodeNode",
        reason: "shader-chunk-include",
      });
    }
  });

  it("does not refuse an in-subset snippet whose block comment mentions #version", () => {
    const source = `/*\n * requires #version 300 es upstream\n */\n${SUBSET}`;
    expect(
      shaderCodeNode(source, [], "glsl").declarations().has("quarter"),
    ).toBe(true);
  });

  it("still refuses a real directive after an inline block comment", () => {
    // The complement of the two cases above: here the directive is real
    // program text and the comment merely precedes it on the same line.
    // Spaces replace the comment, so `#include` stays at a line start.
    const source = `/* pad */ #include <common>\n${SUBSET}`;
    const error = catchError(() => shaderCodeNode(source, [], "glsl"));
    expect(isFourError(error)).toBe(true);
    expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    expect(error.context).toMatchObject({ reason: "shader-chunk-include" });
  });

  it("still refuses a real directive after a byte-order mark", () => {
    // A BOM is stripped before marker detection so `#include` is still at a
    // line start.
    const source = `\uFEFF#include <common>\n${SUBSET}`;
    const error = catchError(() => shaderCodeNode(source, [], "glsl"));
    expect(isFourError(error)).toBe(true);
    expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    expect(error.context).toMatchObject({ reason: "shader-chunk-include" });
  });

  it("still refuses a real directive hidden behind a non-nested block comment", () => {
    // GLSL block comments do not nest: `/* /* */` ends at the first `*/`, so
    // `#include` here is real program text after the comment is replaced with
    // spaces.
    const source = `/* /* */ #include <common>\n${SUBSET}`;
    const error = catchError(() => shaderCodeNode(source, [], "glsl"));
    expect(isFourError(error)).toBe(true);
    expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    expect(error.context).toMatchObject({ reason: "shader-chunk-include" });
  });

  it("still refuses a directive that is only the last line of a stripped comment", () => {
    // Unterminated block comment: the tail is kept verbatim so a directive
    // that only appears there is still refused at the boundary. The tokenizer
    // would otherwise raise RangeError for the missing `*/`. The other
    // direction is not a bypass: tokenize() also refuses an unterminated
    // comment, so the tail never becomes subset tokens.
    const source = `${SUBSET}\n/*\n#include <common>`;
    const error = catchError(() => shaderCodeNode(source, [], "glsl"));
    expect(isFourError(error)).toBe(true);
    expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    expect(error.context).toMatchObject({ reason: "shader-chunk-include" });
  });
});

describe("boundary guard: program-text markers", () => {
  it("refuses a main entry point split by a comment", () => {
    // `void main` is the GLSL entry-point marker. Comment characters become
    // spaces, so `void/*c*/main()` still matches `void\s+main`.
    const error = catchError(() =>
      shaderCodeNode("void/*c*/main() { }", [], "glsl"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    expect(error.context).toMatchObject({ reason: "glsl-program-source" });
  });

  it("does not refuse gl_ inside a longer identifier", () => {
    // `gl_` must be a whole identifier prefix: `single_gl_x` and `my_gl_value`
    // are in the subset, and the guard's `\b` already gets these right. Pinned
    // so a future tightening of the regex cannot start rejecting them.
    expect(
      shaderCodeNode("float single_gl_x(float x) { return x; }", [], "glsl")
        .declarations()
        .has("single_gl_x"),
    ).toBe(true);
    expect(
      shaderCodeNode(
        "float f(float my_gl_value) { return my_gl_value; }",
        [],
        "glsl",
      )
        .declarations()
        .has("f"),
    ).toBe(true);
  });

  it("does not apply the GLSL gl_ marker to a WGSL snippet", () => {
    // `gl_scale` is a perfectly ordinary WGSL function name: WGSL has no
    // built-ins with that prefix. GLSL program markers run only for `glsl`
    // and expression snippets.
    const source = "fn gl_scale(x: f32) -> f32 { return x * 2.0; }";
    const node = shaderCodeNode(source, [], "wgsl");
    expect(node.language).toBe("wgsl");
    expect(node.declarations().has("gl_scale")).toBe(true);
  });

  it("refuses a gl_ built-in wherever it appears", () => {
    // The control for the two cases above: a real built-in is refused, so the
    // WGSL fix cannot be "drop the gl_ regex".
    const error = catchError(() =>
      shaderCodeNode(
        "float viewDepth() { return -gl_Position.w; }",
        [],
        "glsl",
      ),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({ reason: "glsl-program-source" });
  });
});

describe("boundary guard: error shape is entry-point consistent", () => {
  it("names shaderFunctionNode as the entry that refused", () => {
    // `ShaderFunctionNode` passes `shaderFunctionNode` as the constructor
    // entry so `context.entry` names the factory the host called.
    const error = catchError(() =>
      shaderFunctionNode(`#include <common>\n${SUBSET}`, [], "glsl"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    expect(error.context).toMatchObject({
      entry: "shaderFunctionNode",
      reason: "shader-chunk-include",
    });
    expect(error.message).toContain("shaderFunctionNode");
  });

  it("names shaderFunctionNode for a GLSL program too", () => {
    const error = catchError(() =>
      shaderFunctionNode("void main() { }", [], "glsl"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({
      entry: "shaderFunctionNode",
      reason: "glsl-program-source",
    });
  });

  it("names shaderExpressionNode for a chunk include", () => {
    // The expression entry point does report itself; pinned so a shared-helper
    // refactor cannot regress it while fixing the function entry point.
    const error = catchError(() =>
      shaderExpressionNode(screen(), "#include <common> + 0.5"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({
      entry: "shaderExpressionNode",
      reason: "shader-chunk-include",
    });
  });
});

describe("boundary guard: quotes are not string delimiters", () => {
  it("does not treat a quoted #include as a string that bypasses the tokenizer", () => {
    // The subset has no string literals. `"` is an unsupported character; a
    // quoted include must not compile, and `#include` mid-quote is not a
    // line-anchored directive.
    expect(() => shaderExpressionNode(screen(), '"#include <common>"')).toThrow(
      RangeError,
    );
  });

  it("still treats /* after a quote as a comment opener", () => {
    // Quotes do not hide `/*`. An unterminated block keeps the tail, so a
    // `void main` after `/*` is still the GLSL program marker — not a way to
    // smuggle entry-point text past the guard, and not a legal expression.
    const error = catchError(() =>
      shaderExpressionNode(screen(), '"/* void main() { }"'),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({
      entry: "shaderExpressionNode",
      reason: "glsl-program-source",
    });
  });
});

describe("boundary guard: ordering", () => {
  it("runs the boundary before the subset tokenizer", () => {
    // A string that is both raw program text and outside the tokenizer's
    // alphabet must report the boundary, because RFC 0012 says the guard runs
    // "before anything parses it". `@` is not a subset character.
    const program = catchError(() =>
      shaderCodeNode("void main() { @ }", [], "glsl"),
    );
    expect(isFourError(program)).toBe(true);
    expect(program.context).toMatchObject({ reason: "glsl-program-source" });

    const include = catchError(() =>
      shaderCodeNode("#include <common> &", [], "glsl"),
    );
    expect(isFourError(include)).toBe(true);
    expect(include.context).toMatchObject({ reason: "shader-chunk-include" });
  });

  it("runs the non-string type check before the boundary", () => {
    // Type is checked first, so a host passing the wrong type gets the
    // TypeError it can act on rather than an untrusted-input refusal.
    expect(() => shaderCodeNode(0.5, [], "glsl")).toThrow(TypeError);
    expect(() => shaderFunctionNode(0.5, [], "glsl")).toThrow(TypeError);
    expect(() => shaderExpressionNode(screen(), 0.5)).toThrow(TypeError);
  });

  it("runs the boundary before the language and include checks", () => {
    // A raw program and a bad language together: the refusal is the one the
    // host can act on, and it is not the language RangeError. This is the
    // documented ordering, pinned for both neighbours.
    const badLanguage = catchError(() =>
      shaderCodeNode("void main() { }", [], "hlsl"),
    );
    expect(isFourError(badLanguage)).toBe(true);
    expect(badLanguage.code).toBe("UNTRUSTED_INPUT_REJECTED");

    const badIncludes = catchError(() =>
      shaderCodeNode("#include <common>", "not an array", "glsl"),
    );
    expect(isFourError(badIncludes)).toBe(true);
    expect(badIncludes.code).toBe("UNTRUSTED_INPUT_REJECTED");

    const languageOnly = catchError(() => shaderCodeNode(SUBSET, [], "hlsl"));
    expect(languageOnly).toBeInstanceOf(RangeError);
    expect(isFourError(languageOnly)).toBe(false);
  });

  it("names shaderCodeNode when that factory refused", () => {
    const error = catchError(() =>
      shaderCodeNode("void main() { }", [], "glsl"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({
      entry: "shaderCodeNode",
      reason: "glsl-program-source",
    });
    expect(error.message).toContain("shaderCodeNode");
  });
});

describe("boundary guard: dynamic node expressions", () => {
  it("reports the unresolved name and offset for a bare reference", () => {
    const error = catchError(() =>
      shaderExpressionNode(screen(), "0.5 + time"),
    );
    expect(isFourError(error)).toBe(true);
    expect(error.context).toMatchObject({
      entry: "shaderExpressionNode",
      reason: "dynamic-node-expression",
      name: "time",
      at: 6,
    });
  });

  it("reports an unresolved call as the same category", () => {
    for (const snippet of ["sin(0.5)", "pow(2.0, 3.0)", "uv()"]) {
      const error = catchError(() => shaderExpressionNode(screen(), snippet));
      expect(isFourError(error)).toBe(true);
      expect(error.context).toMatchObject({
        reason: "dynamic-node-expression",
      });
      expect(error.context.name).toBe(snippet.split("(")[0]);
    }
  });

  it("does not reclassify a tokenizer error as a dynamic expression", () => {
    // The refusal is only reachable from the parser. A snippet whose *first*
    // problem is a character outside the alphabet reports that, not the
    // dynamic-expression category, even though it also contains a name.
    expect(() => shaderExpressionNode(screen(), "time & 0.5")).toThrow(
      RangeError,
    );
    expect(() => shaderExpressionNode(screen(), "time @ 1")).toThrow(
      RangeError,
    );
  });

  it("keeps an unresolved name inside a declared module a typo", () => {
    // Module mode has a scope, so `y` is a typo of a parameter or local and the
    // error stays an authoring RangeError. Pinned because the expression-mode
    // flag is easy to leak into `parseModule` while fixing the above.
    const error = catchError(() =>
      shaderFunctionNode("float f(float x) { return y; }", [], "glsl"),
    );
    expect(error).toBeInstanceOf(RangeError);
    expect(isFourError(error)).toBe(false);
  });
});
