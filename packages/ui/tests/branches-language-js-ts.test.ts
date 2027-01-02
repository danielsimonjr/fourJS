import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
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
      "parameter modifiers",
      "class C {\n  constructor(private |v: number) {\n    use(v);\n  }\n}",
      "class C {\n  constructor(private z: number) {\n    use(z);\n  }\n}",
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
