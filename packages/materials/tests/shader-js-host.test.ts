import { describe, expect, it } from "vitest";
import { CodeNode, js as r187Js } from "three/tsl";
import { ShaderJsNode, shaderJs } from "../src/index.js";

const ADD_QUARTER = "(x) => x + 0.25";
const QUARTER = "(x) => x * 0.25";
const QUARTER_NAMED = "function quarter(x) { return x * 0.25; }";
const CALLED = "(x) => quarter(x) + 0.25";

describe("the r187 js() code node", () => {
  it("is a CodeNode whose language is js", () => {
    const reference = r187Js(ADD_QUARTER);
    expect(reference).toBeInstanceOf(CodeNode);
    expect(reference.language).toBe("js");
    expect(reference.code).toBe(ADD_QUARTER);
    expect(reference.isCodeNode).toBe(true);
  });

  it("stores the include list it is given", () => {
    const reference = r187Js(ADD_QUARTER, [r187Js(QUARTER)]);
    expect(reference.includes.map((include) => include.code)).toEqual([
      QUARTER,
    ]);
    // The plan's challenger: `js(src)` with no includes stores the default
    // empty list, not the array the helper would invent.
    expect(r187Js(ADD_QUARTER).includes).toEqual([]);
  });

  it("carries the language even when the helper is called with two arguments", () => {
    // The plan's challenger: a language left "" because the call went through
    // the two-argument `code(src, includes)` form must not happen here.
    const reference = r187Js(ADD_QUARTER, [r187Js(QUARTER)]);
    expect(reference.language).toBe("js");
    expect(reference.language).not.toBe("");
  });
});

describe("ShaderJsNode mirrors the r187 node on the host", () => {
  it("keeps the same source, language and include list", () => {
    const reference = r187Js(ADD_QUARTER, [r187Js(QUARTER)]);
    const native = shaderJs(ADD_QUARTER, [shaderJs(QUARTER)]);
    expect(native.isCodeNode).toBe(reference.isCodeNode);
    expect(native.source).toBe(reference.code);
    expect(native.language).toBe("js");
    expect(native.language).toBe(reference.language);
    expect(native.getIncludes().map((include) => include.source)).toEqual([
      QUARTER,
    ]);
  });

  it("copies the include array instead of holding or mutating the caller's", () => {
    // The plan's challenger: includes mutated by one side. The caller's array
    // is copied at construction, so changing it afterwards cannot change the
    // node, and the passed array is left untouched.
    const includes: ShaderJsNode[] = [shaderJs(QUARTER)];
    const native = shaderJs(ADD_QUARTER, includes);
    includes.length = 0;
    expect(native.getIncludes()).toHaveLength(1);
    const held: ShaderJsNode[] = [shaderJs(QUARTER)];
    const other = new ShaderJsNode(ADD_QUARTER);
    other.setIncludes(held);
    held.length = 0;
    expect(other.getIncludes()).toHaveLength(1);
  });

  it("refuses a non-array include list and a foreign include node", () => {
    expect(() =>
      shaderJs(ADD_QUARTER, "quarter" as unknown as readonly ShaderJsNode[]),
    ).toThrow(/includes must be an array/);
    // An r187 CodeNode is a Node, not a fourJS js node; the host evaluation
    // could never resolve declarations inside it.
    expect(() =>
      shaderJs(ADD_QUARTER, [r187Js(QUARTER) as unknown as ShaderJsNode]),
    ).toThrow(/must be a js code node/);
    const node = shaderJs(ADD_QUARTER);
    expect(() =>
      node.setIncludes("quarter" as unknown as readonly ShaderJsNode[]),
    ).toThrow(/includes must be an array/);
  });

  it("refuses a non-string source", () => {
    expect(() => shaderJs(1 as unknown as string)).toThrow(
      /source must be a string/,
    );
  });
});

describe("host evaluation against the independent CPU value", () => {
  it("evaluates (x) => x + 0.25 at 0.5 to exactly 0.75", () => {
    const input = 0.5;
    // The independent number, computed without either renderer.
    const cpu = input + 0.25;
    expect(shaderJs(ADD_QUARTER).evaluate([input])).toBe(cpu);
    expect(shaderJs(ADD_QUARTER).evaluate([input])).toBe(0.75);
  });

  it("evaluates a zero-parameter arrow with no arguments", () => {
    expect(shaderJs("() => 0.25").evaluate()).toBe(0.25);
  });

  it("evaluates a bare-parameter arrow and a named function declaration", () => {
    expect(shaderJs("x => x + 0.25").evaluate([0.5])).toBe(0.75);
    expect(
      shaderJs("function addQuarter(x) { return x + 0.25; }").evaluate([0.5]),
    ).toBe(0.75);
  });

  it("evaluates unary plus, unary minus, subtraction, division and parentheses", () => {
    const input = 1;
    const cpu = input / 2 - 0.25;
    expect(shaderJs("(x) => +x / 2 - 0.25").evaluate([input])).toBe(cpu);
    expect(shaderJs("(x) => (x / 2) - 0.25").evaluate([input])).toBe(0.25);
    expect(shaderJs("(x) => +(+x)").evaluate([input])).toBe(1);
    expect(shaderJs("(x) => -x + 0.25").evaluate([0.5])).toBe(-0.25);
    expect(shaderJs("(x) => -(x)").evaluate([0.5])).toBe(-0.5);
  });

  it("skips line and block comments in the source", () => {
    expect(shaderJs("(x) => x + 0.25 // done").evaluate([0.5])).toBe(0.75);
    expect(shaderJs("(x) // noted\n=> x + 0.25").evaluate([0.5])).toBe(0.75);
    expect(shaderJs("(x) => /* inline */ x + 0.25").evaluate([0.5])).toBe(0.75);
  });

  it("refuses a source that ends inside a parameter list", () => {
    expect(() => shaderJs("(x,")).toThrow(/unexpected end of source/);
    expect(() => shaderJs("function f(")).toThrow(/unexpected end of source/);
  });

  it("evaluates a call into an included declaration", () => {
    const input = 0.5;
    const cpu = input * 0.25 + 0.25;
    const native = shaderJs(CALLED, [shaderJs(QUARTER_NAMED)]);
    expect(native.evaluate([input])).toBe(cpu);
    expect(native.evaluate([input])).toBe(0.375);
    const reference = r187Js(CALLED, [r187Js(QUARTER_NAMED)]);
    expect(reference.code).toBe(CALLED);
    expect(reference.includes.map((include) => include.code)).toEqual([
      QUARTER_NAMED,
    ]);
  });

  it("cannot call an anonymous include, which has no declared name", () => {
    // A JS arrow function is anonymous, so a body cannot call it by name the
    // way it calls a `function` declaration; the refusal is exact, not silent.
    const native = shaderJs(CALLED, [shaderJs(QUARTER)]);
    expect(() => native.evaluate([0.5])).toThrow(/unknown function "quarter"/);
  });

  it("evaluates a zero-parameter named declaration with no arguments", () => {
    expect(shaderJs("function one() { return 1; }").evaluate()).toBe(1);
  });

  it("fails when the include is empty, so the helper is genuinely required", () => {
    const native = shaderJs(CALLED, []);
    expect(() => native.evaluate([0.5])).toThrow(/unknown function "quarter"/);
    // r187 stores the same unresolvable source without a host error; the
    // refusal here is the fourJS subset refusing what it cannot evaluate.
    const reference = r187Js(CALLED, []);
    expect(reference.code).toBe(CALLED);
    expect(reference.includes).toEqual([]);
  });

  it("checks the arity of both the node and the calls it makes", () => {
    const native = shaderJs(ADD_QUARTER);
    expect(() => native.evaluate()).toThrow(/takes 1 argument\(s\), got 0/);
    expect(() => native.evaluate([0.5, 0.5])).toThrow(
      /takes 1 argument\(s\), got 2/,
    );
    const called = shaderJs("(x) => quarter(x, x) + 0.25", [
      shaderJs(QUARTER_NAMED),
    ]);
    expect(() => called.evaluate([0.5])).toThrow(
      /"quarter" takes 1 argument\(s\), got 2/,
    );
  });

  it("refuses arguments that are not finite numbers", () => {
    const native = shaderJs(ADD_QUARTER);
    expect(() => native.evaluate([Number.NaN])).toThrow(/finite number/);
    expect(() => native.evaluate([Number.POSITIVE_INFINITY])).toThrow(
      /finite number/,
    );
    expect(() => native.evaluate(["x" as unknown as number])).toThrow(
      /finite number/,
    );
  });
});

describe("the js subset refuses the rest of JavaScript", () => {
  it("refuses control flow, assignment and member access tokens", () => {
    expect(() => shaderJs("(x) => { return x + 0.25; }")).toThrow(
      /expected a value/,
    );
    expect(() => shaderJs("(x) => x = 1")).toThrow(/unsupported character/);
    expect(() => shaderJs("(x) => x.y")).toThrow(/unsupported character/);
    expect(() => shaderJs("(x) => x ? 1 : 2")).toThrow(/unsupported character/);
    expect(() => shaderJs("/* x")).toThrow(/unterminated comment/);
  });

  it("refuses reserved words where a value or a parameter belongs", () => {
    expect(() => shaderJs("(x) => return")).toThrow(/outside this subset/);
    expect(() => shaderJs("(if) => 1")).toThrow(/is not allowed here/);
    expect(() => shaderJs("if => 1")).toThrow(/is not allowed here/);
    expect(() => shaderJs("(1) => 1")).toThrow(/expected a parameter name/);
    expect(() => shaderJs("(x) => true")).toThrow(/outside this subset/);
  });

  it("refuses a body that is not one expression and a duplicate parameter", () => {
    expect(() => shaderJs("(x) => x 1")).toThrow(/trailing text/);
    expect(() => shaderJs("(x) x + 1")).toThrow(/expected "=>"/);
    expect(() => shaderJs("(x, x) => x")).toThrow(/duplicate parameter/);
  });

  it("refuses a named declaration that does not return one expression", () => {
    expect(() => shaderJs("function f(x) { 1.0; }")).toThrow(
      /expected "return"/,
    );
    expect(() => shaderJs("function f(x) { y; }")).toThrow(
      /expected "return", got "y"/,
    );
  });

  it("refuses a second declaration and a trailing statement", () => {
    expect(() =>
      shaderJs(`${QUARTER_NAMED} function other(x) { return x; }`),
    ).toThrow(/trailing text/);
  });
});

describe("mutual recursion", () => {
  it("refuses a call cycle across includes at evaluation time", () => {
    const a = shaderJs("function a(x) { return b(x) + 1; }");
    const b = shaderJs("function b(x) { return a(x) + 1; }");
    a.setIncludes([b]);
    b.setIncludes([a]);
    expect(() => a.evaluate([1])).toThrow(/recursive call to "a"/);
    expect(a.getIncludes()).toEqual([b]);
  });

  it("refuses a call back into the node that started the evaluation", () => {
    const inner = shaderJs("function inner(x) { return outer(x) * 2; }");
    const native = shaderJs("function outer(x) { return inner(x) + 0.25; }", [
      inner,
    ]);
    inner.setIncludes([native]);
    expect(() => native.evaluate([0.5])).toThrow(/recursive call to "outer"/);
  });
});
