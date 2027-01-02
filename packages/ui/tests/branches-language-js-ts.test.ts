import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  DocumentHighlightKind,
  FoldingRangeKind,
  LanguageRegistry,
  MarkerService,
  Position,
  SignatureHelpTriggerKind,
  SymbolKind,
  TextModel,
  Uri,
  analyzeJsTsText,
  formatJsTsText,
  registerJsTsLanguageFeatures,
} from "../src/editor/index.js";

type Lang = "javascript" | "typescript";

const token = new CancellationTokenSource().token;

let uriCounter = 0;
function makeModel(text: string, lang: string = "typescript"): TextModel {
  uriCounter += 1;
  return new TextModel(
    text,
    lang,
    Uri.parse(`inmemory://jsts-${uriCounter}.ts`),
  );
}

/** Splits a source with a `|` cursor marker into the text and the position. */
function cursor(marked: string) {
  const offset = marked.indexOf("|");
  const text = marked.slice(0, offset) + marked.slice(offset + 1);
  const before = marked.slice(0, offset).split("\n");
  return {
    text,
    position: new Position(before.length, before.at(-1)!.length + 1),
  };
}

function setup(marked: string, lang: Lang = "typescript") {
  const registry = new LanguageRegistry();
  const markers = new MarkerService();
  const handle = registerJsTsLanguageFeatures(registry, {
    markerService: markers,
  });
  const { text, position } = cursor(marked);
  return {
    registry,
    markers,
    handle,
    position,
    model: makeModel(text, lang),
  };
}

/** Renames at the cursor and returns the new text, or null when refused. */
async function rename(
  marked: string,
  newName: string,
  lang: Lang = "typescript",
): Promise<string | null> {
  const { registry, model, position } = setup(marked, lang);
  const result = await registry.provideRenameEdits(
    model,
    position,
    newName,
    token,
  );
  if (!result) return null;
  const text = model.getValue();
  const edits = result.edits
    .map((edit) => {
      const e = edit as {
        textEdit: {
          range: {
            startLineNumber: number;
            startColumn: number;
            endColumn: number;
          };
          text: string;
        };
      };
      const start = model.getOffsetAt(
        new Position(
          e.textEdit.range.startLineNumber,
          e.textEdit.range.startColumn,
        ),
      );
      const length = e.textEdit.range.endColumn - e.textEdit.range.startColumn;
      return { start, length, text: e.textEdit.text };
    })
    .sort((a, b) => b.start - a.start);
  return edits.reduce(
    (out, e) => out.slice(0, e.start) + e.text + out.slice(e.start + e.length),
    text,
  );
}

const codes = (text: string, lang: Lang = "typescript") =>
  analyzeJsTsText(text, lang).diagnostics.map(
    (d) => `${d.startLineNumber}:${d.startColumn} ${d.code as string}`,
  );

describe("JS/TS scanner diagnostics and folding", () => {
  it.each([
    ["a single-line block comment", "/* note */ const a = 1;", []],
    ["a regex with a class and escape", "const r = /[/)\\]]+\\//g;", []],
    ["a slash that starts no closed regex", "const a = (\n/ 2);", []],
    ["a spread argument", "f(...items);", []],
    ["a template with an escaped backtick", "const s = `a\\`b`;", []],
    [
      "const enum and enum merge rules",
      "const enum A { X }\nenum B { X }\nenum B { Y }",
      [],
    ],
    [
      "a type followed by a class of the same name",
      "type X = number;\nclass X {}",
      ["2:7 duplicate-declaration"],
    ],
    [
      "a class followed by a type of the same name",
      "class X {}\ntype X = number;",
      ["2:6 duplicate-declaration"],
    ],
    [
      "a function overload followed by its body",
      "function f(a: number): void;\nfunction f(a: any) {}",
      [],
    ],
    [
      "two function bodies",
      "function f() {}\nfunction f() {}",
      ["2:10 duplicate-declaration"],
    ],
    ["two var declarations", "var v = 1;\nvar v = 2;", []],
    [
      "var followed by let",
      "var v = 1;\nlet v = 2;",
      ["2:5 duplicate-declaration"],
    ],
    ["an interface and a value", "interface P {}\nconst P = 1;", []],
  ])("reports the exact diagnostics for %s", (_name, source, expected) => {
    expect(codes(source)).toEqual(expected);
  });

  it("treats two JavaScript function declarations as duplicates", () => {
    expect(codes("function f();\nfunction f();", "javascript")).toEqual([
      "2:10 duplicate-declaration",
    ]);
  });

  it("folds only multi-line comments, regions, and import groups", () => {
    const folds = analyzeJsTsText(
      [
        'import a from "a";',
        "// #endregion",
        "/* one",
        "two */",
        "// #region x",
        "// #endregion",
        "// #region same",
      ].join("\n"),
    ).foldingRanges;
    expect(folds).toEqual([
      { start: 3, end: 4, kind: FoldingRangeKind.Comment },
      { start: 5, end: 6, kind: FoldingRangeKind.Region },
    ]);
  });

  it("reads JSDoc only from a documentation block", () => {
    const docs = (comment: string) =>
      analyzeJsTsText(`${comment}\nfunction f() {}`).declarations[0]
        .documentation;
    expect(docs("/**\n * First.\n *\n * Second.\n */\n")).toBe(
      "First. Second.",
    );
    expect(docs("/** */")).toBeUndefined();
    expect(docs("/* plain */")).toBeUndefined();
    expect(docs("x */")).toBeUndefined();
  });

  it("splits parameters at top-level commas only", () => {
    const params = (list: string) =>
      analyzeJsTsText(`function f(${list}) {}`).declarations[0].parameters;
    expect(params("a: Map<K, V>, b: [x, y], c: {d, e}")).toEqual([
      "a: Map<K, V>",
      "b: [x, y]",
      "c: {d, e}",
    ]);
    expect(params("a,, b,")).toEqual(["a", "b"]);
    expect(params("   ")).toEqual([]);
  });

  it("ends an unclosed declaration on its first line", () => {
    const [decl] = analyzeJsTsText("class A {\n  x = 1;").declarations;
    expect(decl.range.endLineNumber).toBe(1);
  });

  it("documents a class method and keeps it under the class", () => {
    const { symbols, declarations } = analyzeJsTsText(
      "class A {\n  /** Runs. */\n  run(a) {}\n}",
    );
    expect(declarations[1]).toMatchObject({
      name: "run",
      kind: "method",
      documentation: "Runs.",
      parameters: ["a"],
    });
    expect(symbols[0].children![0]).toMatchObject({
      name: "run",
      kind: SymbolKind.Method,
    });
  });

  it("keeps template text unchanged while formatting", () => {
    expect(formatJsTsText("{\nconst s = `a  \n  b`;\n}", {})).toBe(
      "{\n  const s = `a  \n  b`;\n}",
    );
  });
});

describe("JS/TS rename over local bindings", () => {
  it.each<[string, string, string]>([
    [
      "object and array patterns with renames, nesting and rest",
      "const { a: b, c: [d], ...e } = o;\nuse(|b, d, e);",
      "const { a: z, c: [d], ...e } = o;\nuse(z, d, e);",
    ],
    [
      "a shorthand pattern property",
      "const { |a } = o;\nuse(a);",
      "const { a: z } = o;\nuse(z);",
    ],
    [
      "typed declarators with initializers",
      "let |q: number = 1, r: string = s;\nq++;",
      "let z: number = 1, r: string = s;\nz++;",
    ],
    [
      "a generic function type parameter",
      "function f<|T extends Map<A, B>, U = T>(x: T): U {}",
      "function f<z extends Map<A, B>, U = z>(x: z): U {}",
    ],
    [
      "a parameter used after an object return type",
      "function f(|a: number): { x: number } {\n  return { x: a };\n}",
      "function f(z: number): { x: number } {\n  return { x: z };\n}",
    ],
    [
      "a parameter used after a union of object types",
      "function f(|a: A): null | { x: A } {\n  return { x: a };\n}",
      "function f(z: A): null | { x: A } {\n  return { x: z };\n}",
    ],
    [
      "a generator",
      "function* gen(|a) {\n  yield a;\n}",
      "function* gen(z) {\n  yield z;\n}",
    ],
    [
      "a named function expression",
      "const h = function |again(n) {\n  return again(n);\n};",
      "const h = function z(n) {\n  return z(n);\n};",
    ],
    [
      "a named async function expression",
      "run(async function |again() {\n  again();\n});",
      "run(async function z() {\n  z();\n});",
    ],
    [
      "a named generator expression",
      "run(function* |again() {\n  again();\n});",
      "run(function* z() {\n  z();\n});",
    ],
    [
      "a catch parameter",
      "try {} catch (|err) {\n  log(err);\n}",
      "try {} catch (z) {\n  log(z);\n}",
    ],
    ["an arrow without parentheses", "map(|x => x + 1);", "map(z => z + 1);"],
    [
      "an arrow with a block body",
      "map((|x) => { return x; });",
      "map((z) => { return z; });",
    ],
    [
      "a var that escapes its block",
      "function f() {\n  { var |n = 1; }\n  return n;\n}",
      "function f() {\n  { var z = 1; }\n  return z;\n}",
    ],
    [
      "a loop variable",
      "for (const |item of list) use(item);",
      "for (const z of list) use(z);",
    ],
    [
      "an interface",
      "interface |P { x: number }\nlet p: P;",
      "interface z { x: number }\nlet p: z;",
    ],
    [
      "a type alias",
      "type |N = number;\nlet n: N;",
      "type z = number;\nlet n: z;",
    ],
    [
      "a named import",
      'import { |a } from "m";\na();',
      'import { a as z } from "m";\nz();',
    ],
    [
      "an aliased import",
      'import { x as |a } from "m";\na();',
      'import { x as z } from "m";\nz();',
    ],
    [
      "a type import",
      'import type { |A } from "m";\nlet v: A;',
      'import type { A as z } from "m";\nlet v: z;',
    ],
    [
      "an object shorthand value",
      "const |a = 1;\nconst o = { a };",
      "const z = 1;\nconst o = { a: z };",
    ],
    [
      "a method parameter used after a return type",
      "const b = 1;\nclass C {\n  m(a: number, |b: number): number {\n    return b;\n  }\n}",
      "const b = 1;\nclass C {\n  m(a: number, z: number): number {\n    return z;\n  }\n}",
    ],
    [
      "a call before the colon of a ternary",
      "const |x = 1;\nconst r = c\n  ? f(x)\n  : { k: x };",
      "const z = 1;\nconst r = c\n  ? f(z)\n  : { k: z };",
    ],
    [
      "a call that continues an expression on a new line",
      "const |x = 1\nconst r = c ? a +\n  f(x) : x\nif (r) {\n  use(x)\n}",
      "const z = 1\nconst r = c ? a +\n  f(z) : z\nif (r) {\n  use(z)\n}",
    ],
    [
      "a private method with a return type",
      "const b = 1;\nclass C {\n  #m(|b: number): number {\n    return b;\n  }\n}",
      "const b = 1;\nclass C {\n  #m(z: number): number {\n    return z;\n  }\n}",
    ],
  ])("renames %s", async (_name, source, expected) => {
    expect(await rename(source, "z")).toBe(expected);
  });

  it.each([
    ["the new name exists in the same scope", "const |a = 1;\nconst z = 2;"],
    [
      "an inner scope would capture a use",
      "const |a = 1;\nfunction f(z) {\n  return a + z;\n}",
    ],
    [
      "a free use of the new name would be captured",
      "const |a = 1;\nuse(a, z);",
    ],
  ])("refuses the rename when %s", async (_name, source) => {
    expect(await rename(source, "z")).toBeNull();
  });

  it("returns no edits when the name does not change", async () => {
    expect(await rename("const |a = 1;", "a")).toBe("const a = 1;");
  });

  it("allows a new name that an unrelated inner scope owns", async () => {
    expect(
      await rename("const |a = 1;\nfunction f(z) {\n  return z;\n}", "z"),
    ).toBe("const z = 1;\nfunction f(z) {\n  return z;\n}");
  });

  it.each([
    "import |x;",
    "import x = |y.z;",
    "import {\n|a\n",
    "const o = {\n  |a: 1,\n};",
    "obj.|prop = 1;",
    "const a = (b) => {\n  |free;",
    "function f(a) {\n  (|free",
    "|",
  ])("stays consistent on the incomplete or unbound input %j", async (src) => {
    const { registry, model, position } = setup(src);
    const location = await registry.resolveRenameLocation(
      model,
      position,
      token,
    );
    expect(location?.text ?? null).toBe(src === "import |x;" ? "x" : null);
  });
});

describe("JS/TS providers", () => {
  const labels = async (marked: string, lang: Lang = "typescript") => {
    const { registry, model, position } = setup(marked, lang);
    const result = await registry.provideCompletionItems(
      model,
      position,
      { triggerKind: 0 },
      token,
    );
    return result.suggestions.map((s) => s.label as string);
  };

  it("lists each name once when user names shadow built-ins", async () => {
    const list = await labels(
      "const console = 1;\ntype Partial = number;\nfunction f() {}\nfunction f(a) {}\n|",
    );
    for (const name of ["console", "Partial", "f"]) {
      expect(list.filter((label) => label === name)).toHaveLength(1);
    }
  });

  it("offers no members for an unknown receiver", async () => {
    expect(await labels("thing.|")).toEqual([]);
  });

  it("replaces the whole word under the cursor in a member completion", async () => {
    const { registry, model, position } = setup("Math.at|an2");
    const result = await registry.provideCompletionItems(
      model,
      position,
      { triggerKind: 0 },
      token,
    );
    expect(result.suggestions[0].range).toMatchObject({
      startColumn: 6,
      endColumn: 11,
    });
  });

  const hover = async (marked: string) => {
    const { registry, model, position } = setup(marked);
    const result = await registry.provideHover(model, position, token);
    return result[0]?.contents[0]?.value ?? null;
  };

  it("hovers a declaration without documentation and an unknown word", async () => {
    expect(await hover("const |a = 1;")).toBe(
      "```typescript\nconst a = 1;\n```",
    );
    expect(await hover("use(|mystery);")).toBeNull();
  });

  const signature = async (marked: string) => {
    const { registry, model, position } = setup(marked);
    const result = await registry.provideSignatureHelp(
      model,
      position,
      { triggerKind: SignatureHelpTriggerKind.Invoke, isRetrigger: false },
      token,
    );
    if (!result) return null;
    const { signatures, activeParameter } = result.value;
    return {
      label: signatures[0].label,
      documentation: signatures[0].documentation,
      parameters: signatures[0].parameters.map((p) => p.label),
      activeParameter,
    };
  };

  it("finds the callee through an optional call and closed groups", async () => {
    const result = await signature("function add(a, b) {}\nadd?.([1, 2], |");
    expect(result).toMatchObject({
      label: "function add(a, b) {}",
      parameters: ["a", "b"],
      activeParameter: 1,
    });
  });

  it("clamps the active parameter and handles an empty parameter list", async () => {
    expect(
      (await signature("function g() {}\ng(1, 2, |"))?.activeParameter,
    ).toBe(0);
    expect(
      (await signature("function add(a, b) {}\nadd(1, 2, 3, |"))
        ?.activeParameter,
    ).toBe(1);
  });

  it("skips a control keyword and uses the outer call", async () => {
    expect(
      (await signature("function add(a, b) {}\nadd(1, if (|"))?.parameters,
    ).toEqual(["a", "b"]);
  });

  it("shows method documentation and falls back for unknown members", async () => {
    expect(
      await signature(
        "class A {\n  /** Runs. */\n  run(x) {}\n}\nnew A().run(|",
      ),
    ).toMatchObject({ documentation: "Runs.", parameters: ["x"] });
    expect(await signature("Math.nothing(|")).toBeNull();
    expect(await signature("console(|")).toBeNull();
  });
});

describe("JS/TS live markers", () => {
  it("ignores attach and release calls after disposal", () => {
    const { handle, markers, model } = setup("const a = (|");
    const first = handle.attachModel(model);
    const second = handle.attachModel(model);
    first.dispose();
    first.dispose();
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(1);
    handle.dispose();
    handle.dispose();
    second.dispose();
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(0);
    handle.attachModel(model).dispose();
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(0);
  });

  it("does not publish for a language that it does not serve", () => {
    const { handle, markers } = setup("|");
    const model = makeModel("const a = (", "plaintext");
    handle.attachModel(model);
    model.setValue("const b = (");
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(0);
  });
});

describe("JS/TS undocumented and repeated names", () => {
  it("has no documentation for a method without a comment", () => {
    const method = analyzeJsTsText("class A {\n  run() {}\n}").declarations[1];
    expect(method.documentation).toBeUndefined();
  });

  it("lists a name once when a variable has the name of a keyword", async () => {
    const { registry, model, position } = setup("const type = 1;\n|");
    const result = await registry.provideCompletionItems(
      model,
      position,
      { triggerKind: 0 },
      token,
    );
    expect(result.suggestions.filter((s) => s.label === "type")).toHaveLength(
      1,
    );
  });

  it("gives a constant member no parameters", async () => {
    const { registry, model, position } = setup("Math.PI(|");
    const result = await registry.provideSignatureHelp(
      model,
      position,
      { triggerKind: SignatureHelpTriggerKind.Invoke, isRetrigger: false },
      token,
    );
    expect(result?.value.signatures[0]?.parameters).toEqual([]);
  });
});

describe("JS/TS highlights", () => {
  it("highlights whole identifiers only, at both ends of a line", async () => {
    const { registry, model, position } = setup("|id + idle + sid + id");
    const highlights = await registry.provideDocumentHighlights(
      model,
      position,
      token,
    );
    expect(highlights.map((h) => h.range.startColumn)).toEqual([1, 19]);
  });
});

describe("JS/TS rename in module, type and class syntax", () => {
  it.each([
    [
      "const after",
      "namespace A { export type X = 1; }\nconst |A = 1;\ntype T = A.X; f(A);",
      "namespace z { export type X = 1; }\nconst z = 1;\ntype T = z.X; f(z);",
    ],
    [
      "const before",
      "const |A = 1;\nnamespace A { export type X = 1; }\ntype T = A.X; f(A);",
      "const z = 1;\nnamespace z { export type X = 1; }\ntype T = z.X; f(z);",
    ],
    [
      "from namespace, const after",
      "namespace |A { export type X = 1; }\nconst A = 1;\ntype T = A.X; f(A);",
      "namespace z { export type X = 1; }\nconst z = 1;\ntype T = z.X; f(z);",
    ],
    [
      "import alias",
      "namespace |A { export type X = 1; }\nimport Y = A.X;\nlet v: Y;",
      "namespace z { export type X = 1; }\nimport Y = z.X;\nlet v: Y;",
    ],
    [
      "export default",
      "namespace |A { export type X = 1; }\nexport default A;",
      "namespace z { export type X = 1; }\nexport default z;",
    ],
    [
      "export =",
      "namespace |A { export type X = 1; }\nexport = A;",
      "namespace z { export type X = 1; }\nexport = z;",
    ],
    [
      "export list",
      "namespace |A { export type X = 1; }\nexport { A };",
      "namespace z { export type X = 1; }\nexport { z as A };",
    ],
    [
      "type position",
      "namespace |A { export interface I {} }\nclass C implements A.I {}\nlet v: A.I;",
      "namespace z { export interface I {} }\nclass C implements z.I {}\nlet v: z.I;",
    ],
    [
      "class after",
      "namespace |A { export type X = 1; }\nclass A {}\nnew A(); let v: A.X;",
      "namespace z { export type X = 1; }\nclass z {}\nnew z(); let v: z.X;",
    ],
    [
      "const enum only",
      'import type { |A } from "./mod";\nnamespace N { export namespace A { export const enum E { a } } export type B = typeof A; }',
      'import type { A as z } from "./mod";\nnamespace N { export namespace A { export const enum E { a } } export type B = typeof A; }',
    ],
    [
      "empty namespace",
      'import type { |A } from "./mod";\nnamespace N { export namespace A {} export type B = typeof A; }',
      'import type { A as z } from "./mod";\nnamespace N { export namespace A {} export type B = typeof z; }',
    ],
    [
      "outer value, alias inside",
      'import { |A } from "./mod";\nnamespace N { export namespace A { export type X = 1 } import Y = A.X; f(A); }',
      'import { A as z } from "./mod";\nnamespace N { export namespace A { export type X = 1 } import Y = A.X; f(z); }',
    ],
    [
      "comment and semicolon",
      'import type { |A } from "./mod";\nnamespace N { export namespace A { /* c */ export type X = 1; export interface I {} } export type B = typeof A; }',
      'import type { A as z } from "./mod";\nnamespace N { export namespace A { /* c */ export type X = 1; export interface I {} } export type B = typeof z; }',
    ],
    [
      "typeof member",
      'import type { |A } from "./mod";\nnamespace N { export namespace A { export type X = 1 } export type B = typeof A.q; }',
      'import type { A as z } from "./mod";\nnamespace N { export namespace A { export type X = 1 } export type B = typeof z.q; }',
    ],
    [
      "qualified exported import alias",
      "namespace N { export namespace |A { export type X = 1; } export import Y = A.X; }",
      "namespace N { export namespace z { export type X = 1; } export import Y = z.X; }",
    ],
    [
      "unqualified import alias",
      "namespace |A { export type X = 1; } import Y = A;",
      "namespace z { export type X = 1; } import Y = z;",
    ],
    [
      "a var merged inside its enclosing namespace",
      'import type { A } from "./mod";\nnamespace N {\n  namespace |A { export type X = 1; }\n  var A = 1;\n  type T = A.X;\n  type U = typeof A;\n}\ntype V = typeof A;',
      'import type { A } from "./mod";\nnamespace N {\n  namespace z { export type X = 1; }\n  var z = 1;\n  type T = z.X;\n  type U = typeof z;\n}\ntype V = typeof A;',
    ],
    [
      "let before the merged namespace",
      "let |A = 1;\nnamespace A { export type X = 1; }\ntype T = A.X; type U = typeof A; f(A);",
      "let z = 1;\nnamespace z { export type X = 1; }\ntype T = z.X; type U = typeof z; f(z);",
    ],
    [
      "let after the merged namespace",
      "namespace |A { export type X = 1; }\nlet A = 1;\ntype T = A.X; type U = typeof A; f(A);",
      "namespace z { export type X = 1; }\nlet z = 1;\ntype T = z.X; type U = typeof z; f(z);",
    ],
    [
      "var before the merged namespace",
      "var |A = 1;\nnamespace A { export type X = 1; }\ntype T = A.X; type U = typeof A; f(A);",
      "var z = 1;\nnamespace z { export type X = 1; }\ntype T = z.X; type U = typeof z; f(z);",
    ],
    [
      "var after the merged namespace",
      "namespace |A { export type X = 1; }\nvar A = 1;\ntype T = A.X; type U = typeof A; f(A);",
      "namespace z { export type X = 1; }\nvar z = 1;\ntype T = z.X; type U = typeof z; f(z);",
    ],
  ])(
    "renames TypeScript namespaces through %s",
    async (_name, source, expected) => {
      expect(await rename(source, "z")).toBe(expected);
    },
  );

  it.each([
    [
      "a type-only namespace",
      "export namespace A { export type X = 1; export interface I {} }",
      "z",
    ],
    [
      "a namespace with a value",
      "export namespace A { export const X = 1; }",
      "A",
    ],
    [
      "nested type-only namespaces",
      "export namespace A { export namespace Inner { export type X = 1; } }",
      "z",
    ],
    [
      "nested value namespaces",
      "export namespace A { export namespace Inner { export const X = 1; } }",
      "A",
    ],
    [
      "a dotted type-only namespace",
      "export namespace A.Inner.Deep { export type X = { field: number }; }",
      "z",
    ],
    [
      "a dotted value namespace",
      "export namespace A.Inner { export const X = 1; }",
      "A",
    ],
    [
      "a type-only ambient namespace",
      "export declare namespace A { interface X {} }",
      "z",
    ],
    [
      "an ambient namespace with a value",
      "export declare namespace A { const X: number; }",
      "A",
    ],
    [
      "a class merged with a type-only namespace",
      "export class A {} export namespace A { export type X = 1; }",
      "A",
    ],
    [
      "a function merged with a type-only namespace",
      "export function A() {} export namespace A { export type X = 1; }",
      "A",
    ],
    [
      "an enum merged with a type-only namespace",
      "export enum A { X } export namespace A { export type Y = 1; }",
      "A",
    ],
    [
      "a namespace with a later value declaration",
      "export namespace A { export type X = 1; } export namespace A { export const Y = 2; }",
      "A",
    ],
  ])("resolves typeof behind %s", async (_name, declarations, expected) => {
    const body = `\nnamespace N {\n  ${declarations}\n  export type B = typeof `;
    expect(
      await rename('import type { |A } from "./mod";' + body + "A;\n}", "z"),
    ).toBe('import type { A as z } from "./mod";' + body + expected + ";\n}");
  });

  it.each([
    ["function first", "function |A() {} namespace A { export type X = 1; }"],
    ["namespace first", "namespace |A { export type X = 1; } function A() {}"],
  ])(
    "renames a merged function and type-only namespace with %s",
    async (_name, declarations) => {
      const source = declarations + "\ntype T = A.X; type U = typeof A; A();";
      expect(await rename(source, "z")).toBe(
        source.replace("|", "").replace(/\bA\b/g, "z"),
      );
    },
  );

  it.each<[string, string, string]>([
    [
      "an inline type import",
      'import { type |A, b } from "m";\nlet v: A;',
      'import { type A as z, b } from "m";\nlet v: z;',
    ],
    [
      "imports that have the names of keywords",
      'import { from, |of } from "rxjs";\nof(from);',
      'import { from, of as z } from "rxjs";\nz(from);',
    ],
    [
      "a default import next to a namespace import",
      'import d, * as |ns from "m";\nns.d(d);',
      'import d, * as z from "m";\nz.d(d);',
    ],
    [
      "the name of a default export",
      "export default function |run() {}\nrun();",
      "export default function z() {}\nz();",
    ],
    [
      "a type in an export list",
      "interface |A {}\nexport type { A };\nexport * as A from 'm';",
      "interface z {}\nexport type { z as A };\nexport * as A from 'm';",
    ],
    [
      "a variable with the name of a keyword",
      "const |type = 1;\nuse(type, { type });",
      "const z = 1;\nuse(z, { type: z });",
    ],
    [
      "a class expression that only its body can see",
      "const a = 1;\nconst C = class |a { m() { return a; } };\na;",
      "const a = 1;\nconst C = class z { m() { return z; } };\na;",
    ],
    [
      "a class that shares its name with an interface",
      "interface |A {}\nclass A {}\nnew A() as A;",
      "interface z {}\nclass z {}\nnew z() as z;",
    ],
    [
      "a function that shares its name with a namespace",
      "function |f() {}\nnamespace f { export const k = 1; }\nf(f.k);",
      "function z() {}\nnamespace z { export const k = 1; }\nz(z.k);",
    ],
    [
      "a type that a type parameter hides",
      "type |T = 1;\nclass Box<T> { v: T; }\ninterface Row<T> { v: T }\ntype List<T> = T[];\nlet t: T;",
      "type z = 1;\nclass Box<T> { v: T; }\ninterface Row<T> { v: T }\ntype List<T> = T[];\nlet t: z;",
    ],
    [
      "a type in heritage clauses, assertions and type arguments",
      "interface |I {}\nclass C<K, V> extends Map<K, I> implements I, J {}\nconst v = x as I;\nconst w = f<I>(x) satisfies I;",
      "interface z {}\nclass C<K, V> extends Map<K, z> implements z, J {}\nconst v = x as z;\nconst w = f<z>(x) satisfies z;",
    ],
    [
      "a conditional type",
      "type |A = 1;\ntype B = A extends string ? { a: A } : typeof A;\nconst A = 2;",
      "type z = 1;\ntype B = z extends string ? { a: z } : typeof A;\nconst A = 2;",
    ],
    [
      "a parameter of an arrow with a return type",
      "const a = 1;\nconst f = (|a: A): B => a;\na;",
      "const a = 1;\nconst f = (z: A): B => z;\na;",
    ],
    [
      "a value behind a function type",
      "const |a = 1;\nlet f: (a: A) => B = () => a;",
      "const z = 1;\nlet f: (a: A) => B = () => z;",
    ],
    [
      "a name that members of types and classes repeat",
      "const |a = 1;\ninterface I { a?: T; readonly a: T; a(b: T): void }\nenum E { a = 1 }\nexport default class { static a = a; declare a: T }",
      "const z = 1;\ninterface I { a?: T; readonly a: T; a(b: T): void }\nenum E { a = 1 }\nexport default class { static a = z; declare a: T }",
    ],
    [
      "a value in code without semicolons",
      "const |a = () => 1\nclass C {\n  f?: () => void\n  a = a\n  g() {\n    if (a) return\n    a()\n  }\n}",
      "const z = () => 1\nclass C {\n  f?: () => void\n  a = z\n  g() {\n    if (z) return\n    z()\n  }\n}",
    ],
    [
      "a function on the line after a type that ends with void",
      "type F = () => void\nfunction |a() {}\ntype G = () => void\nclass B {}\na(B)",
      "type F = () => void\nfunction z() {}\ntype G = () => void\nclass B {}\nz(B)",
    ],
    [
      "a function on the line after a return without a value",
      "function o() {\n  if (b) return\n  function |a() {}\n  a()\n}",
      "function o() {\n  if (b) return\n  function z() {}\n  z()\n}",
    ],
    [
      "a class on the line after a yield without a value",
      "function* g() {\n  yield\n  class |A {}\n  new A()\n}",
      "function* g() {\n  yield\n  class z {}\n  new z()\n}",
    ],
    [
      "a function on the line after a non-null assertion",
      "let b = c!\nfunction |a() {}\na()",
      "let b = c!\nfunction z() {}\nz()",
    ],
    [
      "a function on the line after a member with the name of a keyword",
      "let b = c.case\nasync function |a() {}\na()",
      "let b = c.case\nasync function z() {}\nz()",
    ],
    [
      "a function expression on the line after its operator",
      "f(!\n  function |a() { a() })\na()",
      "f(!\n  function z() { z() })\na()",
    ],
    [
      "a value on the line after a jump statement",
      "const |a = 1\nfor (;;) {\n  if (b) continue\n  a.c()\n}",
      "const z = 1\nfor (;;) {\n  if (b) continue\n  z.c()\n}",
    ],
    [
      "a loop variable in a body without braces",
      "for (const |a of b)\n  if (a) use(a);\n  else skip(a);\na;",
      "for (const z of b)\n  if (z) use(z);\n  else skip(z);\na;",
    ],
    [
      "a var that leaves a catch block",
      "function f() {\n  try {} catch (e) { var |a = e; }\n  return a;\n}",
      "function f() {\n  try {} catch (e) { var z = e; }\n  return z;\n}",
    ],
    [
      "a value in both branches of a conditional expression",
      "const |a = 1;\nconst r = b ? 0 : a;\nconst s = b ? a : c;",
      "const z = 1;\nconst r = b ? 0 : z;\nconst s = b ? z : c;",
    ],
    [
      "a value in a block after a call",
      "const |a = 1;\nf(a)\n{ use(a) }",
      "const z = 1;\nf(z)\n{ use(z) }",
    ],
    [
      "a value in the expressions of a template on several lines",
      "const f = (|a) => `\n  ${a}\n  ${a}`;",
      "const f = (z) => `\n  ${z}\n  ${z}`;",
    ],
    [
      "a name with letters outside ASCII",
      "const |t = 1;\nconst été = t;",
      "const z = 1;\nconst été = z;",
    ],
    [
      "a method parameter with a computed or reserved method name",
      "const a = 1;\nconst o = { [a](|a) { return a; }, delete(a) { return a; } };",
      "const a = 1;\nconst o = { [a](z) { return z; }, delete(a) { return a; } };",
    ],
    [
      "operands of comparisons",
      "const |a = 1;\nconst r = a < b && c > a;\nconst s = a << 2 >= (a);",
      "const z = 1;\nconst r = z < b && c > z;\nconst s = z << 2 >= (z);",
    ],
  ])("renames %s", async (_name, source, expected) => {
    expect(await rename(source, "z")).toBe(expected);
  });

  it.each([
    [
      "a parameter property is private",
      "class C {\n  constructor(private |v: V) { use(v); }\n}",
      "z",
    ],
    [
      "a parameter property is readonly",
      "class C {\n  constructor(readonly |v: V) {}\n}",
      "z",
    ],
    [
      "the class has a field with the new name of a parameter property",
      "class C {\n  z = 1;\n  constructor(public v: V) { use(|v); }\n}",
      "z",
    ],
    [
      "an export list stands for a value and a type",
      "type |A = 1;\nconst A = 1;\nexport { A };",
      "z",
    ],
    ["the new name is a strict mode word", "const |a = 1;", "static"],
    ["a type gets the name of a primitive type", "type |A = 1;", "string"],
    [
      "the brackets are too deep",
      `const |a = ${"[".repeat(65)}${"]".repeat(65)};`,
      "z",
    ],
    [
      "the function body declares the new name",
      "function f(|a) { const b = 1; return b; }",
      "b",
    ],
    [
      "a parameter has the new name",
      "const f = (a, c) => { const |b = c; return b; };",
      "a",
    ],
    [
      "the catch block declares the new name",
      "try {} catch (|a) { let b = 1; b; }",
      "b",
    ],
  ])("refuses the rename when %s", async (_name, source, newName) => {
    expect(await rename(source, newName)).toBeNull();
  });

  it("separates values from types and reads complete comma expressions", async () => {
    for (const [marked, renamed] of [
      // A value and a type with the same name are two things.
      [
        "const |Date = 1;\nlet d: Date = new Date();",
        "const z = 1;\nlet d: Date = new z();",
      ],
      [
        "type |Date = 1;\nlet d: Date = new Date();",
        "type z = 1;\nlet d: z = new Date();",
      ],
      // These are both a value and a type.
      ["class |A {}\nlet a: A = new A();", "class z {}\nlet a: z = new z();"],
      ["enum |E { X }\nlet e: E = E.X;", "enum z { X }\nlet e: z = z.X;"],
      [
        'import { |A } from "a";\nlet a: A = new A();',
        'import { A as z } from "a";\nlet a: z = new z();',
      ],
      [
        "namespace |N { export type T = 1; }\nlet a: N.T;",
        "namespace z { export type T = 1; }\nlet a: z.T;",
      ],
      // Some type positions name a value.
      ["const |a = 1;\nlet b: typeof a;", "const z = 1;\nlet b: typeof z;"],
      [
        "function f(|a: unknown): a is string { return !a; }",
        "function f(z: unknown): z is string { return !z; }",
      ],
      [
        "function f(|a: unknown): asserts a is string {}",
        "function f(z: unknown): asserts z is string {}",
      ],
      [
        "function f(|a: unknown): asserts a {}",
        "function f(z: unknown): asserts z {}",
      ],
      [
        "const |a = Symbol();\ninterface I { [a]: 1; readonly [a]: 1 }",
        "const z = Symbol();\ninterface I { [z]: 1; readonly [z]: 1 }",
      ],
      // A type with the same name does not hide the value there.
      [
        "type a = 1;\nfunction f(|a: unknown): a is string { return !a; }",
        "type a = 1;\nfunction f(z: unknown): z is string { return !z; }",
      ],
      [
        "type a = 1;\nfunction f(|a: unknown): asserts a is a {}",
        "type a = 1;\nfunction f(z: unknown): asserts z is a {}",
      ],
      [
        "type a = 1;\nconst |a = Symbol();\ninterface I { [a]: a }",
        "type a = 1;\nconst z = Symbol();\ninterface I { [z]: a }",
      ],
      [
        "const |a = Symbol();\ninterface I { [a]<T>(): T; b: [a]; c: 1\n [a] }",
        "const z = Symbol();\ninterface I { [z]<T>(): T; b: [a]; c: 1\n [z] }",
      ],
      [
        "const |a = { b: Symbol() };\ninterface I { [a.b]: 1; c: I[a] }",
        "const z = { b: Symbol() };\ninterface I { [z.b]: 1; c: I[a] }",
      ],
      [
        'import type { |A } from "a";\ntype B = typeof A;',
        'import type { A as z } from "a";\ntype B = typeof z;',
      ],
      [
        'import { type |A } from "a";\ntype B = InstanceType<typeof A>;',
        'import { type A as z } from "a";\ntype B = InstanceType<typeof z>;',
      ],
      [
        'import type * as |A from "a";\ntype B = typeof A.b;',
        'import type * as z from "a";\ntype B = typeof z.b;',
      ],
      // A type without a value does not hide the import there.
      [
        'import type { |A } from "a";\nfunction f() { interface A {} type B = typeof A; let b: A; }',
        'import type { A as z } from "a";\nfunction f() { interface A {} type B = typeof z; let b: A; }',
      ],
      // A local type does not hide the global value.
      [
        "interface |Date {}\ntype B = typeof Date;\nlet b: Date;",
        "interface z {}\ntype B = typeof Date;\nlet b: z;",
      ],
      // An export without a declaration covers values and types.
      [
        "interface |I {}\nexport default I;",
        "interface z {}\nexport default z;",
      ],
      ["interface |I {}\nexport { I };", "interface z {}\nexport { z as I };"],
      // The body of a loop holds a complete comma expression.
      [
        "const i = 9;\nfor (let |i = 0; i < 2; i++) f(i), g(i);\nh(i);",
        "const i = 9;\nfor (let z = 0; z < 2; z++) f(z), g(z);\nh(i);",
      ],
      [
        "for (const |i of a) if (i) f(i), g(i);\nelse g(i), f(i);",
        "for (const z of a) if (z) f(z), g(z);\nelse g(z), f(z);",
      ],
      [
        "const i = 9;\nfor (let |i of a) do f(i), g(i); while (i); h(i);",
        "const i = 9;\nfor (let z of a) do f(z), g(z); while (z); h(i);",
      ],
      [
        "const i = 9;\nfor (let |i of a) if (i) f(i), g(i)\nelse { h(i) } h(i);",
        "const i = 9;\nfor (let z of a) if (z) f(z), g(z)\nelse { h(z) } h(i);",
      ],
      [
        "const i = 9;\nfor (let |i of a) try { f(i) } catch (e) { g(i) } finally { g(i) } h(i);",
        "const i = 9;\nfor (let z of a) try { f(z) } catch (e) { g(z) } finally { g(z) } h(i);",
      ],
      // A block of its own can declare the name again.
      [
        "function f(|a) { { const z = 1; z; } }\nfor (const a of b) { a; }",
        "function f(z) { { const z = 1; z; } }\nfor (const a of b) { a; }",
      ],
      [
        "for (const |a of b) { const z = 1; z; }",
        "for (const z of b) { const z = 1; z; }",
      ],
      [
        "const i = 9;\nfor (let |i of a) b: switch (i) { case i: break b; } h(i);",
        "const i = 9;\nfor (let z of a) b: switch (z) { case z: break b; } h(i);",
      ],
    ])
      expect(await rename(marked, "z"), marked).toBe(renamed);
  });

  it("keeps the own key of a __proto__ shorthand", async () => {
    // `{ __proto__: z }` would set the prototype instead of a key.
    expect(
      await rename("const |__proto__ = 1;\nconst o = { __proto__ };", "z"),
    ).toBe('const z = 1;\nconst o = { ["__proto__"]: z };');
  });

  it("accepts names that are keywords in some places only", async () => {
    for (const name of ["type", "from", "of", "string"])
      expect(await rename("const |a = 1;", name)).toBe(`const ${name} = 1;`);
  });

  it.each([
    ["a name in JSX", "const a = 1;\nconst el = <b c={|a} />;"],
    ["a parameter property", "class C {\n  constructor(private |v: V) {}\n}"],
  ])("finds the definition of %s but offers no rename", async (_, source) => {
    const { registry, model, position } = setup(source);
    const found = await registry.provideDefinition(model, position, token);
    expect(found).toHaveLength(1);
    expect(
      await registry.resolveRenameLocation(model, position, token),
    ).toBeNull();
  });
});

describe("JS/TS outline of tokens", () => {
  const outline = (text: string, lang: Lang = "typescript") =>
    analyzeJsTsText(text, lang).symbols.map((symbol) =>
      symbol.children?.length
        ? [symbol.name, symbol.children.map((child) => child.name)]
        : symbol.name,
    );

  it.each<[string, string, unknown[]]>([
    ["several declarations on a line", "let a = 1; const b = 2;", ["a", "b"]],
    [
      "modifiers, generators and a decorator",
      "export declare function a(): void;\nfunction* b() {}\n@dec() export abstract class C {}\nexport declare const d: 1;",
      ["a", "b", "C", "d"],
    ],
    [
      "members on the line of the class",
      "class A { constructor() {} static async m<T>(a: T) {} #p() {} x = f(1); }",
      [["A", ["constructor", "m", "p"]]],
    ],
    [
      "members of an interface",
      "interface A {\n  m(): void\n  n?(): { o(): void }\n}",
      [["A", ["m", "n"]]],
    ],
    [
      "no loop variables, nested functions or expressions",
      "for (const a of b) {}\nfunction c() { function d() {} e(1); }\nconst f = function g() {};\nconst h = x as const\nconst i = 1",
      ["c", "f", "h", "i"],
    ],
    [
      "declarations after an unfinished one",
      "function a\nclass B\nenum C {",
      ["a", "B", "C"],
    ],
  ])("lists %s", (_name, source, expected) => {
    expect(outline(source)).toEqual(expected);
  });

  it("lists no TypeScript declarations for JavaScript", () => {
    const source = "interface A {}\ntype B = 1;\nenum C {}\nclass D {}";
    expect(outline(source, "javascript")).toEqual(["D"]);
  });

  it("joins a header on several lines and ends the range at the body", () => {
    const source =
      "export function f(\n  a: Map<K, V>,\n  b = { c: 1 },\n): void {\n  a;\n}";
    const { declarations, symbols } = analyzeJsTsText(source);
    expect(declarations[0]).toMatchObject({
      signature: "export function f(a: Map<K, V>, b = { c: 1 }): void",
      parameters: ["a: Map<K, V>", "b = { c: 1 }"],
      range: { startLineNumber: 1, endLineNumber: 6, endColumn: 2 },
    });
    expect(symbols[0].kind).toBe(SymbolKind.Function);
  });

  it("separates the constructor from the methods", () => {
    const [symbol] = analyzeJsTsText(
      "class A { constructor() {} m() {} }",
    ).symbols;
    expect(symbol.children!.map((child) => child.kind)).toEqual([
      SymbolKind.Constructor,
      SymbolKind.Method,
    ]);
  });

  it.each([
    ["an object type with separators", "const a: { b: 1; c: 2 } = d;", []],
    ["a type without a value", "const a: () => b;", ["1:7 const-initializer"]],
    ["an ambient constant", "export declare const a: 1;", []],
    [
      "overloads on several lines",
      "function f(\n  a: 1,\n): void;\nfunction f(\n  a: 2,\n): void;\nfunction f(a: any) {}",
      [],
    ],
  ])("reports the exact diagnostics for %s", (_name, source, expected) => {
    expect(codes(source)).toEqual(expected);
  });

  it("reports the real column of an open block comment", () => {
    expect(codes("a; /* b")).toEqual(["1:4 unterminated-comment"]);
  });

  it("folds parentheses, lists and imports, each pair of lines once", () => {
    const folds = (source: string) => analyzeJsTsText(source).foldingRanges;
    expect(folds("f({\n  a: [\n    1,\n  ],\n});")).toEqual([
      { start: 2, end: 4 },
      { start: 1, end: 5 },
    ]);
    expect(folds('import a from "a";\nimport b from "b";')).toEqual([
      { start: 1, end: 2, kind: FoldingRangeKind.Imports },
    ]);
  });
});

describe("JS/TS keywords and built-ins", () => {
  const hover = async (marked: string) => {
    const { registry, model, position } = setup(marked);
    const result = await registry.provideHover(model, position, token);
    return result[0]?.contents[0]?.value ?? null;
  };

  it("explains keywords only where they are keywords", async () => {
    expect(await hover("|const a = 1;")).toContain("read-only binding");
    expect(await hover("|type A = 1;")).toContain("type alias");
    expect(await hover("|async () => 1;")).toContain("asynchronous");
    expect(await hover("use(|type);")).toBeNull();
    expect(await hover("a.|type;")).toBeNull();
    expect(await hover("a.|Math;")).toBeNull();
    expect(await hover("// |const")).toBeNull();
  });

  it("offers the built-in members and the texts of keywords", async () => {
    const items = async (marked: string) => {
      const { registry, model, position } = setup(marked);
      const context = { triggerKind: 0 } as const;
      return (
        await registry.provideCompletionItems(model, position, context, token)
      ).suggestions;
    };
    for (const [receiver, names] of Object.entries({
      Array: ["from", "isArray", "of"],
      Math: [
        ...["PI", "abs", "acos", "asin", "atan", "atan2", "ceil", "clz32"],
        ...["cos", "exp", "floor", "hypot", "log", "log2", "max", "min"],
        ...["pow", "random", "round", "sign", "sin", "sqrt", "tan", "trunc"],
      ],
      Object: ["assign", "create", "entries", "freeze", "fromEntries"],
      console: ["error", "info", "log", "warn"],
    })) {
      const labels = (await items(`${receiver}.|`)).map(({ label }) => label);
      expect(labels).toEqual(expect.arrayContaining(names));
    }
    const all = new Map((await items("|")).map((item) => [item.label, item]));
    expect(all.get("await")?.documentation).toContain("Promise");
    expect(all.get("break")?.documentation).toBeUndefined();
    expect(all.has("Boolean") && all.has("Uint8Array")).toBe(true);
  });

  it("marks each declaration of a name as a write", async () => {
    const { registry, model, position } = setup(
      "const |a = 1;\nfunction f(a) { return a; } // a\nb.a;",
    );
    const found = await registry.provideDocumentHighlights(
      model,
      position,
      token,
    );
    expect(found.map(({ kind }) => kind)).toEqual([
      DocumentHighlightKind.Write,
      DocumentHighlightKind.Write,
      DocumentHighlightKind.Read,
      DocumentHighlightKind.Read,
    ]);
  });

  it("highlights the names of code that is too deep to index", async () => {
    const { registry, model, position } = setup(`|a${"(".repeat(65)}a`);
    const found = await registry.provideDocumentHighlights(
      model,
      position,
      token,
    );
    expect(found).toHaveLength(2);
  });
});

describe("JS/TS cost of large input", () => {
  // Another process can slow down one attempt. A quadratic scan fails them all.
  const timing = { retry: 3, timeout: 60_000 };

  /**
   * Cost of an eight times larger input relative to the small one. A linear
   * scan gives about 8, a quadratic scan about 64.
   */
  async function growth(unit: string, run: (text: string) => unknown) {
    const best = async (size: number) => {
      const text = `const a = 1;${unit.repeat(size / unit.length)}`;
      let least = Infinity;
      for (let attempt = 0; attempt < 5; attempt++) {
        const start = performance.now();
        await run(text);
        least = Math.min(least, performance.now() - start);
      }
      return least;
    };
    const small = await best(4000);
    return (await best(32000)) / Math.max(small, 4);
  }

  it.each([
    "function f();\n",
    "var v = 1;\n",
    "export ",
    "const x,",
    "class A ",
    "interface A\n",
  ])("analyzes repeated %j in linear time", timing, async (unit) => {
    expect(await growth(unit, (text) => analyzeJsTsText(text))).toBeLessThan(
      40,
    );
  });

  it.each([">(a)", ":{}", "a=>", "(a:b)=>", "const x=", "get "])(
    "renames in repeated %j in linear time",
    timing,
    async (unit) => {
      const registry = new LanguageRegistry();
      registerJsTsLanguageFeatures(registry, {
        markerService: new MarkerService(),
      });
      const run = (text: string) =>
        registry.provideRenameEdits(
          makeModel(text),
          new Position(1, 7),
          "z",
          token,
        );
      expect(await growth(unit, run)).toBeLessThan(40);
    },
  );
});
