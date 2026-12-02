import { describe, expect, it } from "vitest";
import {
  CodeNode,
  FunctionCallNode,
  FunctionNode,
  expression as r187Expression,
} from "three/tsl";
import {
  NodeMaterialBuilder,
  ShaderCodeNode,
  ShaderFunctionNode,
  shaderCall,
  shaderCodeNode,
  shaderExpressionNode,
  shaderFunctionCallNode,
  shaderFunctionNode,
} from "../src/index.js";

const ADD_QUARTER = "float addQuarter(float x) { return x + 0.25; }";
const ADD_QUARTER_WGSL = "fn addQuarter(x: f32) -> f32 { return x + 0.25; }";
const QUARTER = "float quarter(float x) { return x * 0.25; }";
const SCALED = "float scaled(float x) { return quarter(x); }";

/** A builder whose graph will be built, for graphs that must construct. */
function screen() {
  return new NodeMaterialBuilder();
}

describe("CodeNode", () => {
  it("mirrors the r187 constructor's code, includes and language", () => {
    const source = "float identity(float x) { return x; }";
    const reference = new CodeNode(source, [], "glsl");
    const native = shaderCodeNode(source, [], "glsl");
    expect(native.isCodeNode).toBe(reference.isCodeNode);
    expect(native.source).toBe(reference.code);
    expect(native.language).toBe(reference.language);
    expect(native.getIncludes()).toEqual([]);
  });

  it("keeps the source out of the graph a backend compiles", () => {
    const b = screen();
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    b.output.color = b.vec4(
      shaderCall(b, fn, b.uniform("x", "float")),
      0,
      0,
      1,
    );
    const graph = b.build();
    const serialized = JSON.stringify(graph.graph);
    expect(serialized).not.toContain("addQuarter");
    expect(serialized).not.toContain("return");
    // The call inlined to a binary add, exactly as the source says.
    expect(graph.graph.nodes.some((node) => node.kind === "binary")).toBe(true);
  });

  it("refuses a language that is not glsl or wgsl", () => {
    // r187 accepts "js" as a third argument; that path is the host-only `js`
    // helper's, so a code node here is refused instead of half-compiling.
    expect(() => shaderCodeNode(QUARTER, [], "js")).toThrow(/language must be/);
  });

  it("refuses an include that is not a code node", () => {
    expect(() => shaderCodeNode(SCALED, [QUARTER])).toThrow(
      /include must be a code node/,
    );
  });

  it("resolves a call into an included declaration", () => {
    const include = shaderCodeNode(QUARTER, [], "glsl");
    const fn = shaderFunctionNode(SCALED, [include], "glsl");
    expect(fn.declarations().has("quarter")).toBe(true);
    const b = screen();
    b.output.color = b.vec4(shaderCall(b, fn, 1), 0, 0, 1);
    expect(() => b.build()).not.toThrow();
  });

  it("fails when the include is empty, so the helper is genuinely required", () => {
    // The same body with no include cannot resolve `quarter`; an empty include
    // string would otherwise pass silently.
    expect(() => shaderFunctionNode(SCALED, [], "glsl")).toThrow(
      /unknown function "quarter"/,
    );
  });
});

describe("ExpressionNode", () => {
  it("mirrors the r187 expression node type and drops the snippet text", () => {
    const reference = r187Expression("vec4(0.25, 0.5, 0.75, 1.0)", "vec4");
    // r187 sets `snippet`; `@types/three` misspells it `snipped`.
    expect(reference.snippet).toBe("vec4(0.25, 0.5, 0.75, 1.0)");
    const b = screen();
    const value = shaderExpressionNode(b, "vec4(0.25, 0.5, 0.75, 1.0)", "vec4");
    b.output.color = value;
    expect(b.typeOf(value)).toBe("vec4");
    const graph = b.build().graph;
    expect(graph.nodes.map((node) => node.kind)).toEqual([
      "constant",
      "constant",
      "constant",
      "constant",
      "compose",
    ]);
  });

  it("reads the node type as the second argument, not the first", () => {
    const b = screen();
    // The plan's challenger: `expression(nodeType, snippet)` swapped must fail,
    // because "vec4" read as a snippet names an unknown value.
    expect(() =>
      shaderExpressionNode(b, "vec4", "vec4(0.25, 0.5, 0.75, 1.0)"),
    ).toThrow(/unknown value "vec4"/);
  });

  it("refuses a declared type that disagrees with the snippet", () => {
    const b = screen();
    expect(() =>
      shaderExpressionNode(b, "vec3(0.25, 0.5, 0.75)", "vec4"),
    ).toThrow(/snippet is vec3, declared vec4/);
  });

  it("accepts the WGSL generic constructor spelling", () => {
    const b = screen();
    const value = shaderExpressionNode(
      b,
      "vec4<f32>(0.25, 0.5, 0.75, 1.0)",
      "vec4",
    );
    expect(b.typeOf(value)).toBe("vec4");
  });
});

describe("FunctionNode and call", () => {
  it("mirrors the r187 signature", () => {
    const reference = new FunctionNode(ADD_QUARTER, [], "glsl");
    const native = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    expect(native.name).toBe("addQuarter");
    expect(reference.constructor.type).toBe("FunctionNode");
    expect(native.returnType).toBe("float");
    expect(native.inputs).toEqual([{ name: "x", type: "float" }]);
  });

  it("reads the WGSL signature spelling", () => {
    const native = shaderFunctionNode(ADD_QUARTER_WGSL, [], "wgsl");
    expect(native.returnType).toBe("float");
    expect(native.inputs).toEqual([{ name: "x", type: "float" }]);
  });

  it("takes the function first and the parameters after it", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    const value = shaderCall(b, fn, 0.5);
    expect(b.typeOf(value)).toBe("float");
    // The plan's challenger: `call(float(0.5), fn)` swapped must fail.
    expect(() => shaderCall(b, 0.5, fn)).toThrow(
      /first argument must be a function node/,
    );
  });

  it("accepts a named-parameter record and rejects a mix of forms", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    expect(b.typeOf(shaderCall(b, fn, { x: b.constant(0.5) }))).toBe("float");
    expect(() => shaderCall(b, fn, { x: 0.5 }, 0.5)).toThrow(
      /either named or positional/,
    );
  });

  it("rejects an unknown or missing parameter name", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    expect(() => shaderCall(b, fn, { y: 0.5 })).toThrow(/unknown argument "y"/);
    expect(() => shaderCall(b, fn, {})).toThrow(/missing argument "x"/);
  });
});

describe("FunctionCallNode", () => {
  it("takes an object of parameters, not rest arguments", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    const value = shaderFunctionCallNode(b, fn, { x: b.constant(0.5) });
    expect(b.typeOf(value)).toBe("float");
    // r187's `new FunctionCallNode(fn, float(0.5))` passes a node where an
    // object belongs; the fourJS helper reads parameters by name, so that form
    // is refused rather than silently treated as one positional argument.
    expect(() => shaderFunctionCallNode(b, fn, b.constant(0.5))).toThrow();
  });

  it("also accepts the ordered array form r187 stores", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    const value = shaderFunctionCallNode(b, fn, [b.constant(0.5)]);
    expect(b.typeOf(value)).toBe("float");
  });

  it("requires a function node", () => {
    const b = screen();
    expect(() =>
      shaderFunctionCallNode(b, new FunctionCallNode(null, {}), { x: 0.5 }),
    ).toThrow(/func must be a function node/);
  });

  it("exposes the r187 class contract it mirrors", () => {
    const fn = new FunctionNode(ADD_QUARTER, [], "glsl");
    expect(fn.constructor.type).toBe("FunctionNode");
    const call = new FunctionCallNode(fn, { x: fn });
    expect(call.functionNode).toBe(fn);
    expect(Object.keys(call.parameters)).toEqual(["x"]);
  });
});

describe("the snippet subset", () => {
  it("refuses out and inout parameters, which belong to #1385", () => {
    expect(() =>
      shaderCodeNode("float f(out float x) { return x; }", [], "glsl"),
    ).toThrow(/out and inout parameters are outside this subset/);
  });

  it("refuses control flow rather than approximating it", () => {
    expect(() =>
      shaderCodeNode(
        "float f() { if (true) { return 1.0; } return 0.0; }",
        [],
        "glsl",
      ),
    ).toThrow();
  });

  it("refuses an unknown local", () => {
    expect(() =>
      shaderFunctionNode("float f(float x) { return y; }", [], "glsl"),
    ).toThrow(/unknown value "y"/);
  });

  it("refuses a recursive call when the body is evaluated", () => {
    // The declaration parses (its own name is in scope); inlining it is what
    // would recurse, so the refusal lands at the call, not at construction.
    const fn = shaderFunctionNode(
      "float f(float x) { return f(x); }",
      [],
      "glsl",
    );
    const b = screen();
    expect(() => shaderCall(b, fn, 0.5)).toThrow(/recursive call/);
  });

  it("refuses an argument whose type does not match the parameter", () => {
    const fn = shaderFunctionNode(
      "float f(vec2 x) { return 1.0; }",
      [],
      "glsl",
    );
    const b = screen();
    expect(() => shaderCall(b, fn, 0.5)).toThrow(
      /argument 0 is vec2, not float/,
    );
  });
});

describe("exported helper classes", () => {
  it("exposes the r187-shaped constructors the page imports", () => {
    expect(new ShaderCodeNode(QUARTER, [], "glsl").language).toBe("glsl");
    const fn = new ShaderFunctionNode(ADD_QUARTER, [], "glsl");
    expect(fn.name).toBe("addQuarter");
    expect(fn.returnType).toBe("float");
  });
});

describe("tokenizer and diagnostics", () => {
  it("skips line and block comments, exponents and a leading dot", () => {
    const b = screen();
    const value = shaderExpressionNode(
      b,
      "// leading\n0.5 /* inline */ + .25e0",
    );
    expect(b.typeOf(value)).toBe("float");
  });

  it("refuses an unterminated block comment", () => {
    expect(() => shaderExpressionNode(screen(), "/* 0.5")).toThrow(
      /unterminated comment/,
    );
  });

  it("refuses a character outside the subset", () => {
    expect(() => shaderExpressionNode(screen(), "0.5 & 0.5")).toThrow(
      /unsupported character/,
    );
  });

  it("refuses trailing text after an expression", () => {
    expect(() => shaderExpressionNode(screen(), "0.5 0.25")).toThrow(
      /trailing text/,
    );
  });

  it("refuses a source that declares no function where one is expected", () => {
    expect(() => shaderFunctionNode("", [], "glsl")).toThrow(
      /must declare one function/,
    );
  });

  it("refuses two declarations in a function node", () => {
    expect(() =>
      shaderFunctionNode(
        "float a(float x) { return x; } float b(float y) { return y; }",
        [],
        "glsl",
      ),
    ).toThrow(/declares exactly one function/);
  });

  it("refuses duplicate declarations inside one snippet", () => {
    expect(() =>
      shaderCodeNode(
        "float a(float x) { return x; } float a(float y) { return y; }",
        [],
        "glsl",
      ),
    ).toThrow(/duplicate declaration/);
  });

  it("refuses a return type that disagrees with the declaration", () => {
    expect(() =>
      shaderCodeNode("float f(float x) { return vec2(x, x); }", [], "glsl"),
    ).toThrow(/returns float, not vec2/);
  });

  it("refuses a function with no return", () => {
    expect(() => shaderCodeNode("float f() { }", [], "glsl")).toThrow(
      /expected a statement/,
    );
  });

  it("refuses a local whose type disagrees with its value", () => {
    expect(() =>
      shaderCodeNode(
        "float f() { float a = vec2(1.0, 2.0); return a; }",
        [],
        "glsl",
      ),
    ).toThrow(/local "a" is float, not vec2/);
  });

  it("refuses a duplicate local", () => {
    expect(() =>
      shaderCodeNode(
        "float f() { float a = 1.0; float a = 2.0; return a; }",
        [],
        "glsl",
      ),
    ).toThrow(/duplicate local "a"/);
  });

  it("refuses a declaration header without a body brace", () => {
    expect(() => shaderCodeNode("float f() 1.0", [], "glsl")).toThrow(
      /expected "\{"/,
    );
  });

  it("refuses a statement that is not a return or a local", () => {
    expect(() => shaderCodeNode("float f() { 1.0; }", [], "glsl")).toThrow(
      /expected a statement/,
    );
    expect(() =>
      shaderCodeNode("float f() { return 0.0; 0.0; }", [], "glsl"),
    ).toThrow(/expected "\}"/);
  });
});

describe("swizzles and constructors", () => {
  it("reads multi-lane swizzles and refuses an out-of-range lane name", () => {
    const b = screen();
    const value = shaderExpressionNode(b, "vec4(1.0, 1.0, 1.0, 1.0).yxzw");
    expect(b.typeOf(value)).toBe("vec4");
    expect(() => shaderExpressionNode(screen(), "vec2(1.0, 1.0).rgb")).toThrow(
      /unsupported swizzle/,
    );
  });

  it("refuses a swizzle on a scalar", () => {
    expect(() => shaderExpressionNode(screen(), "1.0.x")).toThrow(
      /scalar has no swizzle lanes/,
    );
  });

  it("broadcasts a scalar across a vector constructor", () => {
    const b = screen();
    const value = shaderExpressionNode(b, "vec3(0.5)");
    expect(b.typeOf(value)).toBe("vec3");
    b.output.color = b.vec4(value, 1);
    expect(b.graph().nodes.filter((n) => n.kind === "compose").length).toBe(2);
  });

  it("refuses a constructor with the wrong component count", () => {
    expect(() => shaderExpressionNode(screen(), "vec3(0.5, 0.5)")).toThrow(
      /vec3 takes 3 component\(s\), got 2/,
    );
  });

  it("refuses a multi-argument scalar constructor", () => {
    expect(() => shaderExpressionNode(screen(), "float(0.5, 0.5)")).toThrow(
      /float\(\) takes one argument/,
    );
  });

  it("refuses combining two vectors of different widths", () => {
    expect(() =>
      shaderExpressionNode(screen(), "vec2(0.5, 0.5) + vec3(0.5, 0.5, 0.5)"),
    ).toThrow(/cannot combine vec2 and vec3/);
  });

  it("refuses a vector constructor from a narrower vector without splat", () => {
    expect(() =>
      shaderExpressionNode(screen(), "vec4(vec2(1.0, 1.0))"),
    ).toThrow(/vec4 takes 4 component\(s\), got 2/);
  });

  it("widens a vector through a constructor that names it exactly", () => {
    const b = screen();
    const value = shaderExpressionNode(b, "vec2(vec2(0.25, 0.5))");
    expect(b.typeOf(value)).toBe("vec2");
  });
});

describe("parameters and argument checking", () => {
  it("refuses an unknown parameter in a named call", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    expect(() => shaderCall(b, fn, { x: 0.5, y: 0.5 })).toThrow(
      /unknown argument "y"/,
    );
  });

  it("refuses a call with the wrong argument count", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    expect(() => shaderCall(b, fn, 0.5, 0.5)).toThrow(/takes 1 argument/);
    expect(() => shaderCall(b, fn)).toThrow(/takes 1 argument\(s\), got 0/);
  });

  it("accepts the GLSL precision qualifier on a return type", () => {
    const fn = shaderFunctionNode(
      "highp float identity(highp float x) { return x; }",
      [],
      "glsl",
    );
    expect(fn.returnType).toBe("float");
    const b = screen();
    expect(b.typeOf(shaderCall(b, fn, 0.5))).toBe("float");
  });

  it("accepts the GLSL in qualifier and refuses a WGSL-in-GLSL type", () => {
    const fn = shaderFunctionNode(
      "float identity(in float x) { return x; }",
      [],
      "glsl",
    );
    expect(fn.inputs).toEqual([{ name: "x", type: "float" }]);
    expect(() =>
      shaderFunctionNode("float f(f32 x) { return x; }", [], "glsl"),
    ).toThrow(/unsupported type "f32"/);
  });

  it("refuses a WGSL declaration that is not introduced with fn", () => {
    expect(() =>
      shaderCodeNode("float f(float x) { return x; }", [], "wgsl"),
    ).toThrow(/unsupported type "float"/);
  });

  it("refuses an include that is reused with a conflicting declaration", () => {
    const include = shaderCodeNode(
      "float identity(float x) { return x; }",
      [],
      "glsl",
    );
    expect(() =>
      shaderFunctionNode(
        "float identity(float x) { return x; }",
        [include],
        "glsl",
      ),
    ).toThrow(/duplicate declaration/);
  });

  it("keeps the r187 signature of two declarations where the first is unused", () => {
    const node = shaderCodeNode(
      "float a(float x) { return x; } float b(float x) { return a(x); }",
      [],
      "glsl",
    );
    expect([...node.declarations().keys()]).toEqual(["a", "b"]);
  });
});

describe("remaining parser paths", () => {
  it("reads WGSL let and var locals with and without a type", () => {
    const typed = shaderFunctionNode(
      "fn f(x: f32) -> f32 { let a: f32 = x * 2.0; var b = a + 1.0; return b; }",
      [],
      "wgsl",
    );
    const b = screen();
    expect(b.typeOf(shaderCall(b, typed, 0.25))).toBe("float");
  });

  it("accepts the WGSL generic and short vector spellings", () => {
    for (const spelling of [
      "vec2<f32>",
      "vec3<f32>",
      "vec2f",
      "vec3f",
      "vec4f",
    ]) {
      const fn = shaderFunctionNode(
        `fn pass(x: ${spelling}) -> ${spelling} { return x; }`,
        [],
        "wgsl",
      );
      expect(fn.inputs[0].type, spelling).toBe(fn.returnType);
    }
  });

  it("reads two WGSL parameters separated by commas", () => {
    const fn = shaderFunctionNode(
      "fn mix2(a: f32, b: f32) -> f32 { return a + b; }",
      [],
      "wgsl",
    );
    expect(fn.inputs.map((input) => input.name)).toEqual(["a", "b"]);
    const b = screen();
    expect(b.typeOf(shaderCall(b, fn, { a: 0.25, b: 0.5 }))).toBe("float");
  });

  it("accepts unary plus and nested parentheses", () => {
    const b = screen();
    const value = shaderExpressionNode(b, "+(0.25) + ((-0.5))");
    expect(b.typeOf(value)).toBe("float");
  });

  it("reads two GLSL parameters and the mediump qualifier", () => {
    const fn = shaderFunctionNode(
      "mediump float mix2(float a, float b) { return a + b; }",
      [],
      "glsl",
    );
    expect(fn.inputs.map((input) => input.name)).toEqual(["a", "b"]);
    const b = screen();
    expect(b.typeOf(shaderCall(b, fn, 0.25, 0.5))).toBe("float");
  });

  it("accepts a lowp qualifier on a GLSL local", () => {
    const fn = shaderFunctionNode(
      "float f(float x) { lowp float a = x; return a; }",
      [],
      "glsl",
    );
    const b = screen();
    expect(b.typeOf(shaderCall(b, fn, 0.5))).toBe("float");
  });

  it("reads the array form of FunctionCallNode parameters", () => {
    const fn = shaderFunctionNode(ADD_QUARTER, [], "glsl");
    const b = screen();
    expect(b.typeOf(shaderFunctionCallNode(b, fn, [0.25]))).toBe("float");
  });

  it("rejects both a missing and an extra named parameter", () => {
    const fn = shaderFunctionNode(
      "float mix2(float a, float b) { return a + b; }",
      [],
      "glsl",
    );
    const b = screen();
    expect(() => shaderCall(b, fn, { a: 0.25 })).toThrow(
      /missing argument "b"/,
    );
    expect(() => shaderCall(b, fn, { a: 0.25, b: 0.5, c: 0.5 })).toThrow(
      /unknown argument "c"/,
    );
  });

  it("refuses a WGSL declaration whose body has no return", () => {
    expect(() => shaderCodeNode("fn f() -> f32 { }", [], "wgsl")).toThrow(
      /expected a statement/,
    );
  });
});

describe("defensive paths and evaluation branches", () => {
  it("rejects non-string sources and snippets, and a non-array include list", () => {
    expect(() => shaderCodeNode(1, [], "glsl")).toThrow(
      /source must be a string/,
    );
    expect(() => shaderExpressionNode(screen(), 1)).toThrow(
      /snippet must be a string/,
    );
    expect(() => shaderCodeNode("float f() { return 0.0; }", "x")).toThrow(
      /includes must be an array/,
    );
    const node = shaderCodeNode("float f() { return 0.0; }", [], "glsl");
    expect(() => node.setIncludes("x")).toThrow(/includes must be an array/);
  });

  it("reads a line comment at the very end of the source", () => {
    expect(() => shaderExpressionNode(screen(), "0.5 // done")).not.toThrow();
  });

  it("refuses an argument type that disagrees with an included declaration", () => {
    expect(() =>
      shaderFunctionNode(
        "float f(float x) { return quarter(vec2(x)); }",
        [shaderCodeNode(QUARTER, [], "glsl")],
        "glsl",
      ),
    ).toThrow(/quarter argument 0 is float, not vec2/);
  });

  it("reads vector subtraction, multiplication and division", () => {
    const b = screen();
    const value = shaderExpressionNode(
      b,
      "vec2(1.0, 1.0) + vec2(1.0, 1.0) - vec2(0.5, 0.5) * vec2(0.5, 0.5) / vec2(2.0, 2.0)",
    );
    expect(b.typeOf(value)).toBe("vec2");
  });

  it("refuses an argument record on a function with no matching name", () => {
    const fn = shaderFunctionNode(
      "float twice(float a) { return a * 2.0; }",
      [],
      "glsl",
    );
    const b = screen();
    expect(() => shaderCall(b, fn, { b: 0.5 })).toThrow(/unknown argument "b"/);
  });
});

describe("remaining reachable branches", () => {
  it("broadcasts a scalar on either side of a vector operation", () => {
    const b = screen();
    expect(b.typeOf(shaderExpressionNode(b, "2.0 * vec2(0.5, 0.5)"))).toBe(
      "vec2",
    );
    expect(b.typeOf(shaderExpressionNode(b, "vec2(0.5, 0.5) * 2.0"))).toBe(
      "vec2",
    );
  });

  it("refuses a reserved word where a value is expected", () => {
    expect(() => shaderExpressionNode(screen(), "return")).toThrow(
      /outside this subset/,
    );
  });

  it("refuses a malformed generic constructor", () => {
    expect(() => shaderExpressionNode(screen(), "vec2<> (0.5, 0.5)")).toThrow(
      /expected a scalar type/,
    );
  });

  it("refuses a type with a non-name generic argument", () => {
    expect(() =>
      shaderCodeNode("fn f(x: vec2<1>) -> f32 { return 0.0; }", [], "wgsl"),
    ).toThrow(/expected a scalar type/);
  });

  it("refuses a precision qualifier that is not followed by a type", () => {
    expect(() =>
      shaderCodeNode("float f() { highp = 1.0; return 0.0; }", [], "glsl"),
    ).toThrow(/expected a type/);
    expect(() =>
      shaderCodeNode(
        "highp float f() { lowp 1 = 1.0; return 0.0; }",
        [],
        "glsl",
      ),
    ).toThrow(/expected a type/);
  });

  it("splats a float into a three and four lane constructor", () => {
    const b = screen();
    expect(b.typeOf(shaderExpressionNode(b, "vec3(1.0)"))).toBe("vec3");
    expect(b.typeOf(shaderExpressionNode(b, "vec4(1.0)"))).toBe("vec4");
  });
});

/**
 * Challenger additions (C-Team relay, #1395a). A tiny CPU evaluator over the
 * serialized graph — constants only, no renderer — so the arithmetic subset's
 * numeric semantics are checked directly instead of only through node kinds.
 */
function evaluateGraph(graph) {
  const values = new Map();
  const valueOf = (id) => {
    const cached = values.get(id);
    if (cached !== undefined) return cached;
    const node = graph.nodes[id];
    let result;
    if (node.kind === "constant") {
      result = [...node.value];
    } else if (node.kind === "compose") {
      result = node.parts.flatMap((part) => valueOf(part));
    } else if (node.kind === "swizzle") {
      const source = valueOf(node.source);
      result = [...node.pattern].map(
        (letter) => source["xyzw".indexOf(letter)],
      );
    } else if (node.kind === "unary") {
      result = valueOf(node.source).map((lane) => -lane);
    } else if (node.kind === "binary") {
      const left = valueOf(node.left);
      const right = valueOf(node.right);
      const width = Math.max(left.length, right.length);
      const apply =
        node.op === "add"
          ? (a, b) => a + b
          : node.op === "subtract"
            ? (a, b) => a - b
            : node.op === "multiply"
              ? (a, b) => a * b
              : (a, b) => a / b;
      result = Array.from({ length: width }, (_, lane) =>
        apply(left[lane % left.length], right[lane % right.length]),
      );
    } else {
      throw new Error(
        `challenger evaluator: unsupported node kind ${node.kind}`,
      );
    }
    values.set(id, result);
    return result;
  };
  return valueOf(graph.color);
}

describe("challenger: numeric semantics of the compiled subset", () => {
  it("keeps multiplication ahead of subtraction and addition", () => {
    const b = screen();
    b.output.color = b.vec4(
      shaderExpressionNode(b, "2.0 - 3.0 * 4.0"),
      0,
      0,
      1,
    );
    expect(evaluateGraph(b.build().graph)).toEqual([-10, 0, 0, 1]);
  });

  it("keeps parentheses ahead of multiplication", () => {
    const b = screen();
    b.output.color = b.vec4(
      shaderExpressionNode(b, "(2.0 - 3.0) * 4.0"),
      0,
      0,
      1,
    );
    expect(evaluateGraph(b.build().graph)).toEqual([-4, 0, 0, 1]);
  });

  it("divides left to right", () => {
    const b = screen();
    b.output.color = b.vec4(
      shaderExpressionNode(b, "8.0 / 4.0 / 2.0"),
      0,
      0,
      1,
    );
    expect(evaluateGraph(b.build().graph)).toEqual([1, 0, 0, 1]);
  });

  it("keeps division ahead of addition", () => {
    const b = screen();
    b.output.color = b.vec4(
      shaderExpressionNode(b, "1.0 + 6.0 / 3.0"),
      0,
      0,
      1,
    );
    expect(evaluateGraph(b.build().graph)).toEqual([3, 0, 0, 1]);
  });

  it("negates a vector lane by lane and cancels a doubled minus", () => {
    const b = screen();
    b.output.color = shaderExpressionNode(b, "-vec4(1.0, 2.0, 3.0, 4.0)");
    expect(evaluateGraph(b.build().graph)).toEqual([-1, -2, -3, -4]);
    const doubled = screen();
    doubled.output.color = doubled.vec4(
      shaderExpressionNode(doubled, "- -0.5"),
      0,
      0,
      1,
    );
    expect(evaluateGraph(doubled.build().graph)).toEqual([0.5, 0, 0, 1]);
  });

  it("reads swizzled lanes in the written order", () => {
    const b = screen();
    b.output.color = shaderExpressionNode(b, "vec4(0.1, 0.2, 0.3, 0.4).wzyx");
    expect(evaluateGraph(b.build().graph)).toEqual([0.4, 0.3, 0.2, 0.1]);
    const pair = screen();
    pair.output.color = shaderExpressionNode(
      pair,
      "vec4(vec4(0.1, 0.2, 0.3, 0.4).zx, 0.0, 1.0)",
    );
    expect(evaluateGraph(pair.build().graph)).toEqual([0.3, 0.1, 0, 1]);
    const lane = screen();
    lane.output.color = lane.vec4(
      shaderExpressionNode(lane, "vec4(0.1, 0.2, 0.3, 0.4).w"),
      0,
      0,
      1,
    );
    expect(evaluateGraph(lane.build().graph)).toEqual([0.4, 0, 0, 1]);
  });

  it("splats a scalar constructor and broadcasts a scalar operand", () => {
    const b = screen();
    b.output.color = shaderExpressionNode(b, "vec4(0.5)");
    expect(evaluateGraph(b.build().graph)).toEqual([0.5, 0.5, 0.5, 0.5]);
    const times = screen();
    times.output.color = shaderExpressionNode(
      times,
      "2.0 * vec4(0.5, 1.0, 2.0, 4.0)",
    );
    expect(evaluateGraph(times.build().graph)).toEqual([1, 2, 4, 8]);
    const over = screen();
    over.output.color = shaderExpressionNode(
      over,
      "vec4(1.0, 2.0, 3.0, 4.0) / 2.0",
    );
    expect(evaluateGraph(over.build().graph)).toEqual([0.5, 1, 1.5, 2]);
    const minus = screen();
    minus.output.color = shaderExpressionNode(
      minus,
      "vec4(1.0, 2.0, 3.0, 4.0) - 1.0",
    );
    expect(evaluateGraph(minus.build().graph)).toEqual([0, 1, 2, 3]);
  });

  it("refuses a swizzle lane beyond the source width", () => {
    const b = screen();
    expect(() =>
      b.typeOf(shaderExpressionNode(b, "vec2(1.0, 2.0).zw")),
    ).toThrow(/outside a vec2/);
  });

  it("refuses reassigning a local, which the subset does not carry", () => {
    expect(() =>
      shaderFunctionNode(
        "float f(float x) { float a = x; a = a + 1.0; return a; }",
        [],
        "glsl",
      ),
    ).toThrow(/unsupported type "a"/);
  });

  it("keeps comments and local names out of the serialized graph", () => {
    const fn = shaderFunctionNode(
      "float f(float x) { /* addQuarter leak probe */ float hiddenLocal = x * 2.0; return hiddenLocal; }",
      [],
      "glsl",
    );
    const b = screen();
    b.output.color = b.vec4(shaderCall(b, fn, 0.5), 0, 0, 1);
    const serialized = JSON.stringify(b.build().graph);
    expect(serialized).not.toContain("addQuarter");
    expect(serialized).not.toContain("hiddenLocal");
  });

  // Defect: a scalar constructor from a vector must take the first component
  // (GLSL float(vecN) is v.x). The compiler passes the whole vector through
  // typed as float, and a declared nodeType of "float" does not catch it.
  it("takes the first component of float(vecN), as GLSL does", () => {
    const b = screen();
    const value = shaderExpressionNode(
      b,
      "float(vec4(0.1, 0.2, 0.3, 0.4))",
      "float",
    );
    expect(b.typeOf(value)).toBe("float");
    b.output.color = b.vec4(value, 0, 0, 1);
    expect(evaluateGraph(b.build().graph)).toEqual([0.1, 0, 0, 1]);
  });

  // Defect: splatting the misread scalar constructor would then differ from
  // GLSL's vec4(float(vec4(...))) = (v.x, v.x, v.x, v.x).
  it("splats float(vecN) across a wider constructor", () => {
    const b = screen();
    b.output.color = shaderExpressionNode(
      b,
      "vec4(float(vec4(0.1, 0.2, 0.3, 0.4)))",
    );
    expect(evaluateGraph(b.build().graph)).toEqual([0.1, 0.1, 0.1, 0.1]);
  });

  // Defect: WGSL has no vector-to-scalar conversion, so f32(vecN<f32>) is
  // refused by r187's WebGPU backend; the compiler must refuse it too.
  it("refuses the WGSL f32 conversion from a vector", () => {
    expect(() =>
      shaderExpressionNode(screen(), "f32(vec2f(0.5, 0.5))"),
    ).toThrow();
  });

  // Defect: two includes declaring the same name silently override; r187
  // concatenates include sources, so GLSL fails the redefinition at compile.
  it("refuses a name two includes both declare", () => {
    const quarterA = shaderCodeNode(
      "float quarter(float x) { return x * 0.25; }",
      [],
      "glsl",
    );
    const quarterC = shaderCodeNode(
      "float quarter(float x) { return x * 0.75; }",
      [],
      "glsl",
    );
    expect(() =>
      shaderFunctionNode(
        "float scaled(float x) { return quarter(x); }",
        [quarterA, quarterC],
        "glsl",
      ),
    ).toThrow(/duplicate declaration/);
  });

  // Defect: a declaration may not be named after a type spelling; r187's
  // backend would reject the source, and here every call resolves to the
  // constructor, silently dropping the declared function.
  it("refuses a declaration named after a type spelling", () => {
    expect(() =>
      shaderCodeNode("float float(float x) { return x + 1.0; }", [], "glsl"),
    ).toThrow(/type spelling/);
  });

  it("refuses a cyclic include graph with a named error", () => {
    const a = shaderCodeNode("float f(float x) { return x; }", [], "glsl");
    const b = shaderCodeNode("float g(float x) { return x; }", [], "glsl");
    a.setIncludes([b]);
    b.setIncludes([a]);
    expect(() => a.declarations()).toThrow(/include cycle/);
  });
});
