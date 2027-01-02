import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  CompletionTriggerKind,
  DocumentHighlightKind,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  ModelRegistry,
  Position,
  SymbolKind,
  Uri,
  analyzeJsText,
  registerJsLanguageFeatures,
} from "../src/editor/index.js";

describe("built-in JavaScript/TypeScript language service (@fourjs/ui/editor)", () => {
  it("renames a binding across scopes while preserving property names and shorthand keys", async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerJsLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
    });
    const source = [
      "const name = 1;",
      "user.name = { name, label: name, name: 2, [name]: name };",
      "function f(name) { return { name }; }",
      "{ const name = 2; user.name = name; }",
      "const result = name;",
    ].join("\n");
    const model = modelRegistry.createModel(source, "javascript");
    const { token } = new CancellationTokenSource();
    expect(
      await registry.provideRenameEdits(
        model,
        new Position(2, 7),
        "nextName",
        token,
      ),
    ).toBeNull();
    const rename = await registry.provideRenameEdits(
      model,
      new Position(1, 8),
      "nextName",
      token,
    );
    model.applyEdits(rename!.edits.map(({ textEdit }) => textEdit));
    expect(model.getValue()).toBe(
      [
        "const nextName = 1;",
        "user.name = { name: nextName, label: nextName, name: 2, [nextName]: nextName };",
        "function f(name) { return { name }; }",
        "{ const name = 2; user.name = name; }",
        "const result = nextName;",
      ].join("\n"),
    );
    registration.dispose();
  });

  it("renames a destructured parameter without touching the outer binding or its property key", async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerJsLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
    });
    const model = modelRegistry.createModel(
      "const name = 1;\nconst f = ({ name }) => ({ name });\nname;",
      "javascript",
    );
    const edit = await registry.provideRenameEdits(
      model,
      new Position(2, 15),
      "local",
      new CancellationTokenSource().token,
    );
    model.applyEdits(edit!.edits.map(({ textEdit }) => textEdit));
    expect(model.getValue()).toBe(
      "const name = 1;\nconst f = ({ name: local }) => ({ name: local });\nname;",
    );
    registration.dispose();
  });

  it("keeps same-spelled TypeScript type and value bindings distinct", async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerJsLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
    });
    const model = modelRegistry.createModel(
      "type Item = string;\nconst Item: Item = 'a';\nconsole.log(Item);",
      "typescript",
    );
    const edit = await registry.provideRenameEdits(
      model,
      new Position(1, 7),
      "Entry",
      new CancellationTokenSource().token,
    );
    model.applyEdits(edit!.edits.map(({ textEdit }) => textEdit));
    expect(model.getValue()).toBe(
      "type Entry = string;\nconst Item: Entry = 'a';\nconsole.log(Item);",
    );
    registration.dispose();
  });

  it.each([
    {
      scope: "an imported name and local export alias",
      source: `import { |value, other as alias } from "module";
export { value, alias as publicAlias };
export { value } from "other";
alias?.value ?? value;`,
      expected: `import { value as renamed, other as alias } from "module";
export { renamed as value, alias as publicAlias };
export { value } from "other";
alias?.value ?? renamed;`,
    },
    {
      scope: "a type-only import and typeof value",
      source: `import type { |Value } from "module";
interface Box { entry: Value; }
const Value = "x";
type Instance = typeof Value;`,
      expected: `import type { Value as renamed } from "module";
interface Box { entry: renamed; }
const Value = "x";
type Instance = typeof Value;`,
    },
    {
      scope: "a typed asynchronous generator expression",
      source: `const |step = 1;
const run = async function* step(value: number = 1): AsyncGenerator<number> {
  yield* step(value);
};
run(step);`,
      expected: `const renamed = 1;
const run = async function* step(value: number = 1): AsyncGenerator<number> {
  yield* step(value);
};
run(renamed);`,
    },
    {
      scope: "a catch binding that shadows an outer binding",
      source: `const |entry = 1;
try { read(entry); } catch (entry) { read(entry); }
const next = entry;`,
      expected: `const renamed = 1;
try { read(renamed); } catch (entry) { read(entry); }
const next = renamed;`,
    },
    {
      scope: "a var visible outside a loop body",
      source: `function run(values) {
  for (const value of values) { var |total = value, next = total; }
  return total;
}`,
      expected: `function run(values) {
  for (const value of values) { var renamed = value, next = renamed; }
  return renamed;
}`,
    },
    {
      scope: "a loop binding scoped to its body",
      source: `const |entry = 1;
async function run(entries) {
  for await (const entry of entries) read(entry);
  read(entry);
}`,
      expected: `const renamed = 1;
async function run(entries) {
  for await (const entry of entries) read(entry);
  read(renamed);
}`,
    },
    {
      scope: "a value used in computed members and optional access",
      source: `const |entry = "key";
class Box {
  private entry?: string;
  get [entry]() { return this?.entry; }
}
const callbacks = { [entry](local = entry) { return local; } };`,
      expected: `const renamed = "key";
class Box {
  private entry?: string;
  get [renamed]() { return this?.entry; }
}
const callbacks = { [renamed](local = renamed) { return local; } };`,
    },
    {
      scope: "an array rest binding inside an aliased object binding",
      source: `const { source: [first, ...|rest] } = input;
const result = { first, rest };`,
      expected: `const { source: [first, ...renamed] } = input;
const result = { first, rest: renamed };`,
    },
    {
      scope: "an arrow parameter with an expression body",
      source: `const run = |value => value + 1;
const value = run(2);`,
      expected: `const run = renamed => renamed + 1;
const value = run(2);`,
    },
  ])("renames $scope", async ({ source, expected }) => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerJsLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
    });
    const model = modelRegistry.createModel(
      source.replace("|", ""),
      "typescript",
    );
    try {
      const edit = await registry.provideRenameEdits(
        model,
        model.getPositionAt(source.indexOf("|")),
        "renamed",
        new CancellationTokenSource().token,
      );
      expect(edit).not.toBeNull();
      model.applyEdits(edit!.edits.map(({ textEdit }) => textEdit));
      expect(model.getValue()).toBe(expected);
    } finally {
      registration.dispose();
    }
  });

  it("keeps regex literals, strings and comments out of rename edits", async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerJsLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
    });
    const model = modelRegistry.createModel(
      'let i = 1; const s = "i"; /* i */ const r = /i/g; i++;',
      "javascript",
    );
    const rename = await registry.provideRenameEdits(
      model,
      new Position(1, 5),
      "count",
      new CancellationTokenSource().token,
    );
    model.applyEdits(rename!.edits.map(({ textEdit }) => textEdit));
    expect(model.getValue()).toBe(
      'let count = 1; const s = "i"; /* i */ const r = /i/g; count++;',
    );
    registration.dispose();
  });

  it.each([
    "const r = /[)]/;",
    "if (x) /\\(/.test(x);",
    'x.replace(/"/g, "");',
    "function f() {} /[)]/.test(s);",
    "const ratio = function () {} / 2 / (divisor);",
    "const result = count++ / 2 / (divisor);",
    "const result = (count) / /[/]/.exec(s).length;",
  ])("distinguishes regular expressions from division in %s", (source) => {
    expect(analyzeJsText(source).markers).toEqual([]);
  });

  it("analyzes valid JS/TS declarations, classes with methods, template literals, comments, and folding ranges", () => {
    const code = [
      "/* File header",
      " * multi-line comment",
      " */",
      "interface Config {",
      "  speed: number;",
      "}",
      "type Mode = 'fast' | 'slow';",
      "enum Axis { X, Y, Z }",
      "export class Mover {",
      "  constructor(private cfg: Config) {}",
      "  step(dt: number) {",
      "    const msg = `dt=${dt + (1 * 2)}`;",
      "    return msg;",
      "  }",
      "}",
      "export async function run(m: Mover) {",
      "  const arrow = (x: number) => x + 1;",
      "  let total = arrow(2);",
      "  return m.step(total);",
      "}",
    ].join("\n");
    const res = analyzeJsText(code);
    expect(res.valid).toBe(true);
    expect(res.markers).toHaveLength(0);
    const names = res.symbols.map((s) => s.name);
    expect(names).toEqual(["Config", "Mode", "Axis", "Mover", "run"]);
    expect(res.symbols[0].kind).toBe(SymbolKind.Interface);
    expect(res.symbols[2].kind).toBe(SymbolKind.Enum);
    expect(res.symbols[3].kind).toBe(SymbolKind.Class);
    expect(res.symbols[3].children?.map((c) => c.name)).toEqual([
      "constructor",
      "step",
    ]);
    expect(res.symbols[4].kind).toBe(SymbolKind.Function);
    expect(res.foldingRanges.length).toBeGreaterThanOrEqual(4);
  });

  it("reports unterminated strings, templates, block comments, mismatched/unclosed brackets, and deep nesting", () => {
    const badStr = analyzeJsText("const a = 'unterminated;\nconst b = 1;");
    expect(badStr.valid).toBe(false);
    expect(badStr.markers[0].severity).toBe(MarkerSeverity.Error);
    expect(badStr.markers[0].message).toMatch(/unterminated string/i);

    const badTpl = analyzeJsText("const t = `hello ${1 + 2");
    expect(badTpl.valid).toBe(false);
    expect(
      badTpl.markers.some((m) => /template|unclosed/i.test(m.message)),
    ).toBe(true);

    const badComment = analyzeJsText("/* unclosed comment");
    expect(badComment.valid).toBe(false);
    expect(badComment.markers[0].message).toMatch(/block comment/i);

    const mismatch = analyzeJsText("function f(a) { return [1, 2); }");
    expect(mismatch.valid).toBe(false);
    expect(mismatch.markers.some((m) => /mismatched/i.test(m.message))).toBe(
      true,
    );

    const stray = analyzeJsText("const x = 1; }");
    expect(stray.valid).toBe(false);
    expect(
      stray.markers.some((m) => /unexpected closing/i.test(m.message)),
    ).toBe(true);

    const unclosed = analyzeJsText("function g() { const x = (1 + 2;");
    expect(unclosed.valid).toBe(false);
    expect(unclosed.markers.length).toBeGreaterThanOrEqual(2);

    const deep = "(".repeat(70) + "1" + ")".repeat(70);
    const deepRes = analyzeJsText(deep);
    expect(deepRes.valid).toBe(false);
    expect(deepRes.markers.some((m) => /nesting depth/i.test(m.message))).toBe(
      true,
    );
  });

  it("registers live diagnostics, outline, folding, highlights, go-to-definition, rename, hover, and completions", async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const cts = new CancellationTokenSource();

    const sample = [
      "function computeSpeed(distance: number, time: number) {",
      "  const ratio = distance / time;",
      "  return Math.max(0, ratio);",
      "}",
      "const result = computeSpeed(10, 2);",
    ].join("\n");

    const tsModel = modelRegistry.createModel(
      sample,
      "typescript",
      Uri.parse("inmemory://physics.ts"),
    );
    const cssModel = modelRegistry.createModel(
      "body { color: red; }",
      "css",
      Uri.parse("inmemory://style.css"),
    );

    const registration = registerJsLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });

    // Live markers on typescript, ignored on css
    expect(
      markerService.getModelMarkers({
        resource: tsModel.uri,
        owner: "javascript",
      }),
    ).toHaveLength(0);
    expect(
      markerService.getModelMarkers({
        resource: cssModel.uri,
        owner: "javascript",
      }),
    ).toHaveLength(0);
    tsModel.setValue("const broken = [1, 2;");
    expect(
      markerService.getModelMarkers({
        resource: tsModel.uri,
        owner: "javascript",
      }).length,
    ).toBeGreaterThan(0);
    tsModel.setValue(sample);
    expect(
      markerService.getModelMarkers({
        resource: tsModel.uri,
        owner: "javascript",
      }),
    ).toHaveLength(0);

    // Symbols & folding
    const [symProvider] = registry.getDocumentSymbolProviders("typescript");
    const symbols = symProvider.provideDocumentSymbols(tsModel, cts.token);
    expect(Array.isArray(symbols) && symbols.map((s) => s.name)).toEqual([
      "computeSpeed",
      "result",
    ]);

    const [foldProvider] = registry.getFoldingRangeProviders("typescript");
    const folds = foldProvider.provideFoldingRanges(tsModel, {}, cts.token);
    expect(Array.isArray(folds) && folds.length).toBeGreaterThanOrEqual(1);

    // Document highlights (Write at declaration, Read at call site)
    const [hlProvider] = registry.getDocumentHighlightProviders("typescript");
    const highlights = hlProvider.provideDocumentHighlights(
      tsModel,
      new Position(5, 20),
      cts.token,
    );
    expect(Array.isArray(highlights) && highlights).toHaveLength(2);
    expect(Array.isArray(highlights) && highlights[0].kind).toBe(
      DocumentHighlightKind.Write,
    );
    expect(Array.isArray(highlights) && highlights[1].kind).toBe(
      DocumentHighlightKind.Read,
    );
    expect(
      hlProvider.provideDocumentHighlights(
        tsModel,
        new Position(1, 1),
        cts.token,
      ),
    ).toBeNull();

    // Go-to-definition
    const [defProvider] = registry.getDefinitionProviders("typescript");
    const def = await defProvider.provideDefinition(
      tsModel,
      new Position(5, 20),
      cts.token,
    );
    expect(def && "range" in def && def.range.startLineNumber).toBe(1);
    expect(
      defProvider.provideDefinition(tsModel, new Position(3, 12), cts.token),
    ).toBeNull();

    // Rename symbol
    const [renameProvider] = registry.getRenameProviders("typescript");
    const rename = renameProvider.provideRenameEdits(
      tsModel,
      new Position(5, 20),
      "calcSpeed",
      cts.token,
    );
    expect(rename && "edits" in rename && rename.edits).toHaveLength(2);
    expect(
      renameProvider.provideRenameEdits(
        tsModel,
        new Position(5, 20),
        "class",
        cts.token,
      ),
    ).toBeNull();
    expect(
      renameProvider.provideRenameEdits(
        tsModel,
        new Position(5, 20),
        "123bad",
        cts.token,
      ),
    ).toBeNull();

    // Hover docs for built-ins, keywords, and local declarations
    const [hoverProvider] = registry.getHoverProviders("typescript");
    const mathHover = await hoverProvider.provideHover(
      tsModel,
      new Position(3, 11),
      cts.token,
    );
    expect(mathHover?.contents[0].value).toContain("Math");
    const localHover = await hoverProvider.provideHover(
      tsModel,
      new Position(5, 20),
      cts.token,
    );
    expect(localHover?.contents[0].value).toContain("computeSpeed");
    const kwHover = await hoverProvider.provideHover(
      tsModel,
      new Position(1, 3),
      cts.token,
    );
    expect(kwHover?.contents[0].value).toContain("function");

    // Completions: general keywords/locals & Math.* member completions
    const [compProvider] = registry.getCompletionItemProviders("typescript");
    const memberModel = modelRegistry.createModel(
      "Math.cl",
      "javascript",
      Uri.parse("inmemory://math.js"),
    );
    const memberItems = compProvider.provideCompletionItems(
      memberModel,
      new Position(1, 8),
      {
        triggerKind: CompletionTriggerKind.TriggerCharacter,
        triggerCharacter: ".",
      },
      cts.token,
    );
    expect(
      memberItems &&
        "suggestions" in memberItems &&
        memberItems.suggestions.some(
          (s) =>
            s.label === "clz32" || s.label === "clamp" || s.label === "ceil",
        ),
    ).toBe(true);

    const localComp = compProvider.provideCompletionItems(
      tsModel,
      new Position(5, 22),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      localComp &&
        "suggestions" in localComp &&
        localComp.suggestions.some((s) => s.label === "computeSpeed"),
    ).toBe(true);

    // Disposal clears markers
    memberModel.dispose();
    registration.dispose();
    expect(
      markerService.getModelMarkers({
        resource: tsModel.uri,
        owner: "javascript",
      }),
    ).toHaveLength(0);
    tsModel.dispose();
    cssModel.dispose();
    cts.dispose();
  });

  it("handles escaped strings, single-line comments, language switches, unknown owners, and model disposal", () => {
    const code = [
      "// line comment with 'quote'",
      'const s = "a\\"b";',
      "const t = `a\\`b ${1}`;",
      "let count = 0;",
      "var legacy = 1;",
      "class Empty {}",
      "class Forward;",
    ].join("\n");
    const res = analyzeJsText(code);
    expect(res.valid).toBe(true);
    expect(res.symbols.map((s) => s.name)).toEqual([
      "s",
      "t",
      "count",
      "legacy",
      "Empty",
      "Forward",
    ]);

    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const cts = new CancellationTokenSource();
    const reg = registerJsLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });

    const m = modelRegistry.createModel(
      "unknownObj.x\nconst z = 1;",
      "javascript",
      Uri.parse("inmemory://edge.js"),
    );
    const [hoverP] = registry.getHoverProviders("javascript");
    expect(hoverP.provideHover(m, new Position(1, 3), cts.token)).toBeNull();
    expect(hoverP.provideHover(m, new Position(1, 11), cts.token)).toBeNull();

    const [defP] = registry.getDefinitionProviders("javascript");
    expect(
      defP.provideDefinition(m, new Position(1, 11), cts.token),
    ).toBeNull();

    const [renameP] = registry.getRenameProviders("javascript");
    expect(
      renameP.provideRenameEdits(m, new Position(2, 2), "okName", cts.token),
    ).toBeNull();

    const [compP] = registry.getCompletionItemProviders("javascript");
    const emptyMem = compP.provideCompletionItems(
      m,
      new Position(1, 12),
      {
        triggerKind: CompletionTriggerKind.TriggerCharacter,
        triggerCharacter: ".",
      },
      cts.token,
    );
    expect(
      emptyMem && "suggestions" in emptyMem && emptyMem.suggestions,
    ).toEqual([]);

    // Language switch clears JS markers
    m.setValue("const bad = (1;");
    expect(
      markerService.getModelMarkers({ resource: m.uri, owner: "javascript" }),
    ).toHaveLength(1);
    modelRegistry.setModelLanguage(m, "plaintext");
    expect(
      markerService.getModelMarkers({ resource: m.uri, owner: "javascript" }),
    ).toHaveLength(0);

    m.dispose();
    reg.dispose();
    cts.dispose();
  });
});
