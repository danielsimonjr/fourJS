import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  Position,
  TextModel,
  Uri,
  analyzeJsTsText,
  formatJsTsText,
  registerJsTsLanguageFeatures,
} from "../src/editor/index.js";

const SAMPLE_TS = `import { Vector3 } from "@fourjs/math";
import { Scene } from "@fourjs/scene";

// #region Helpers
/** Linearly interpolates between a and b. */
export function lerpValue(a: number, b: number, t: number): number {
  const delta = b - a;
  return a + delta * t;
}

export interface OrbitConfig {
  radius: number;
  speed: number;
}

export type AxisName = "x" | "y" | "z";

export enum BlendState {
  Idle,
  Active,
}

export class OrbitController {
  private angle = 0;

  /** Advances the orbit angle. */
  step(dt: number, config: OrbitConfig): number {
    const label = "lerpValue inside string";
    /* lerpValue inside comment */
    this.angle = lerpValue(this.angle, this.angle + config.speed, dt);
    const tpl = \`angle=\${this.angle} \${label}\`;
    return Math.atan2(this.angle, tpl.length);
  }
}
// #endregion
`;

describe("Built-in JavaScript & TypeScript language service", () => {
  it("analyzes valid TypeScript into symbols, folding ranges, and declarations with zero diagnostics", () => {
    const result = analyzeJsTsText(SAMPLE_TS, "typescript");
    expect(result.diagnostics).toEqual([]);

    const names = result.symbols.map((s) => s.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "lerpValue",
        "OrbitConfig",
        "AxisName",
        "BlendState",
        "OrbitController",
      ]),
    );

    const ctrl = result.symbols.find((s) => s.name === "OrbitController");
    expect(ctrl?.children?.map((c) => c.name)).toContain("step");

    const lerpDecl = result.declarations.find((d) => d.name === "lerpValue");
    expect(lerpDecl?.kind).toBe("function");
    expect(lerpDecl?.parameters).toEqual([
      "a: number",
      "b: number",
      "t: number",
    ]);
    expect(lerpDecl?.documentation).toContain("Linearly interpolates");

    // Region fold, import fold, and brace block folds
    expect(result.foldingRanges.length).toBeGreaterThanOrEqual(4);
  });

  it("reports diagnostics for syntax errors, unclosed literals/brackets, duplicates, and nesting limit", () => {
    const badCode = [
      "const a = 1;",
      "const a = 2;",
      "const uninit;",
      "declare const okExternal: number;",
      "for (const item of [1, 2]) { console.log(item); }",
      "function broken(x) {",
      "  const s = 'unterminated;",
      "  const arr = [1, 2);",
      "/* unclosed comment",
    ].join("\n");

    const result = analyzeJsTsText(badCode, "typescript");
    const messages = result.diagnostics.map((d) => d.message);
    expect(messages.some((m) => /Duplicate declaration.*'a'/i.test(m))).toBe(
      true,
    );
    expect(messages.some((m) => /const.*initializer/i.test(m))).toBe(true);
    expect(messages.some((m) => /Unterminated string/i.test(m))).toBe(true);
    expect(messages.some((m) => /Mismatched closing/i.test(m))).toBe(true);
    expect(messages.some((m) => /Unterminated block comment/i.test(m))).toBe(
      true,
    );
    expect(messages.some((m) => /Unclosed/i.test(m))).toBe(true);
    expect(
      result.diagnostics.every((d) => d.severity >= MarkerSeverity.Warning),
    ).toBe(true);

    // Unterminated template literal & unexpected closing bracket
    const tplBad = "const t = `hello ${1 + 2}";
    const tplResult = analyzeJsTsText(tplBad, "javascript");
    expect(
      tplResult.diagnostics.some((d) =>
        /Unterminated template/i.test(d.message),
      ),
    ).toBe(true);

    const extraClose = "function f() {} }";
    expect(
      analyzeJsTsText(extraClose, "javascript").diagnostics.some((d) =>
        /Unexpected closing/i.test(d.message),
      ),
    ).toBe(true);

    // Excess nesting depth guard
    const deep = "(".repeat(70) + "1" + ")".repeat(70);
    expect(
      analyzeJsTsText(deep, "javascript").diagnostics.some((d) =>
        /nesting depth/i.test(d.message),
      ),
    ).toBe(true);
  });

  it("formats JS/TS code deterministically while preserving comments, strings, and blank lines", () => {
    const messy = [
      "function run(x) {",
      "if (x > 0) {",
      "switch (x) {",
      "case 1:",
      'return "a { b }";',
      "default:",
      "return 0;",
      "}",
      "}",
      "",
      "// trailing comment",
      "const fn = () => {",
      "return 42;",
      "};",
      "}",
    ].join("\n");

    const formatted = formatJsTsText(messy, { tabSize: 2, insertSpaces: true });
    expect(formatted).toContain("  if (x > 0) {");
    expect(formatted).toContain('      return "a { b }";');
    expect(formatted).toContain("  // trailing comment");

    const tabbed = formatJsTsText("function a() {\nreturn 1;\n}", {
      tabSize: 2,
      insertSpaces: false,
    });
    expect(tabbed).toBe("function a() {\n\treturn 1;\n}");
  });

  it("registers completions, hover, signature help, definition, highlights, rename, symbols, folding, formatting, and live markers", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const handle = registerJsTsLanguageFeatures(registry, {
      markerService: markers,
      owner: "test-jsts",
    });

    const tsModel = new TextModel(
      SAMPLE_TS,
      "typescript",
      Uri.parse("inmemory://orbit.ts"),
    );
    const jsModel = new TextModel(
      "const v = Math.\nconst c = console.\n",
      "javascript",
      Uri.parse("inmemory://script.js"),
    );
    const token = new CancellationTokenSource().token;

    // Live markers attach + update + dispose
    const attached = handle.attachModel(tsModel);
    expect(markers.getModelMarkers({ resource: tsModel.uri })).toHaveLength(0);
    tsModel.setValue("const broken = [1, 2;");
    expect(
      markers.getModelMarkers({ resource: tsModel.uri }).length,
    ).toBeGreaterThan(0);
    tsModel.setValue(SAMPLE_TS);
    expect(markers.getModelMarkers({ resource: tsModel.uri })).toHaveLength(0);

    // Member completions on Math. and console.
    const mathComp = await registry.provideCompletionItems(
      jsModel,
      new Position(1, 16),
      { triggerKind: 1, triggerCharacter: "." },
      token,
    );
    expect(mathComp.suggestions.some((s) => s.label === "atan2")).toBe(true);

    const consoleComp = await registry.provideCompletionItems(
      jsModel,
      new Position(2, 19),
      { triggerKind: 1, triggerCharacter: "." },
      token,
    );
    expect(consoleComp.suggestions.some((s) => s.label === "warn")).toBe(true);

    // General completions in TypeScript include TS types + local declarations
    const tsComp = await registry.provideCompletionItems(
      tsModel,
      new Position(7, 3),
      { triggerKind: 0 },
      token,
    );
    expect(tsComp.suggestions.some((s) => s.label === "lerpValue")).toBe(true);
    expect(tsComp.suggestions.some((s) => s.label === "interface")).toBe(true);
    expect(tsComp.suggestions.some((s) => s.label === "Record")).toBe(true);

    // Hover on local declaration & built-in
    const hoverLocal = await registry.provideHover(
      tsModel,
      new Position(30, 20),
      token,
    );
    expect(hoverLocal[0]?.contents[0]?.value).toContain("lerpValue");
    expect(hoverLocal[0]?.contents[0]?.value).toContain(
      "Linearly interpolates",
    );

    const hoverBuiltin = await registry.provideHover(
      tsModel,
      new Position(32, 13),
      token,
    );
    expect(hoverBuiltin[0]?.contents[0]?.value).toContain("Math");

    // Signature help on local function call and built-in call
    const sigLocal = await registry.provideSignatureHelp(
      tsModel,
      new Position(30, 50),
      { triggerKind: 1, isRetrigger: false, triggerCharacter: "," },
      token,
    );
    expect(sigLocal?.value.signatures[0]?.label).toContain("lerpValue");
    expect(sigLocal?.value.activeParameter).toBe(1);

    const sigBuiltin = await registry.provideSignatureHelp(
      tsModel,
      new Position(32, 36),
      { triggerKind: 1, isRetrigger: false, triggerCharacter: "," },
      token,
    );
    expect(sigBuiltin?.value.signatures[0]?.label).toContain("Math.atan2");
    expect(sigBuiltin?.value.activeParameter).toBe(1);

    // Go-to-definition jumps from call site (line 30) to declaration (line 6)
    const defs = await registry.provideDefinition(
      tsModel,
      new Position(30, 20),
      token,
    );
    const defList = Array.isArray(defs) ? defs : defs ? [defs] : [];
    expect(defList.length).toBeGreaterThan(0);
    expect(defList[0].range.startLineNumber).toBe(6);

    // Document highlights ignore occurrences inside strings and comments
    const highlights = await registry.provideDocumentHighlights(
      tsModel,
      new Position(30, 20),
      token,
    );
    expect(highlights.length).toBe(2); // line 6 declaration + line 30 call only

    // Rename provider resolves local identifier, rejects keywords, produces edits
    const renameLoc = await registry.resolveRenameLocation(
      tsModel,
      new Position(30, 20),
      token,
    );
    expect(renameLoc?.text).toBe("lerpValue");
    const renameKeyword = await registry.resolveRenameLocation(
      tsModel,
      new Position(7, 4),
      token,
    );
    expect(renameKeyword).toBeNull();

    const renameEdit = await registry.provideRenameEdits(
      tsModel,
      new Position(30, 20),
      "mixValue",
      token,
    );
    expect(renameEdit?.edits).toHaveLength(2);
    expect(
      await registry.provideRenameEdits(
        tsModel,
        new Position(30, 20),
        "123bad",
        token,
      ),
    ).toBeNull();

    // Document symbols, folding ranges, formatting via registry
    const symbols = await registry.provideDocumentSymbols(tsModel, token);
    expect(symbols.length).toBeGreaterThanOrEqual(5);

    const folds = await registry.provideFoldingRanges(tsModel, {}, token);
    expect(folds.length).toBeGreaterThanOrEqual(4);

    const noOpEdits = await registry.provideDocumentFormattingEdits(
      tsModel,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(noOpEdits).toEqual([]);

    const unformattedModel = new TextModel(
      "function foo(a, b) {\nreturn setTimeout(() => a + b, 10);\n}\nlet counter = 0;\nconst val = 1;\n",
      "javascript",
      Uri.parse("inmemory://unformatted.js"),
    );
    const edits = await registry.provideDocumentFormattingEdits(
      unformattedModel,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits.length).toBe(1);
    expect(edits[0].text).toContain("  return setTimeout");

    // Edge cases: global built-in signature help, unknown member completions, empty hover/def/rename/highlights, double dispose
    const sigTimeout = await registry.provideSignatureHelp(
      unformattedModel,
      new Position(2, 33),
      { triggerKind: 1, isRetrigger: false, triggerCharacter: "," },
      token,
    );
    expect(sigTimeout?.value.signatures[0]?.label).toContain("setTimeout");
    expect(sigTimeout?.value.activeParameter).toBe(1);

    const sigNone = await registry.provideSignatureHelp(
      unformattedModel,
      new Position(1, 5),
      { triggerKind: 0, isRetrigger: false },
      token,
    );
    expect(sigNone).toBeNull();

    const sigUnknown = await registry.provideSignatureHelp(
      new TextModel(
        "unknownFn(1, 2)",
        "javascript",
        Uri.parse("inmemory://u.js"),
      ),
      new Position(1, 12),
      { triggerKind: 0, isRetrigger: false },
      token,
    );
    expect(sigUnknown).toBeNull();

    const unknownMemberModel = new TextModel(
      "const x = unknownObj.\n",
      "javascript",
      Uri.parse("inmemory://unk.js"),
    );
    const unkComp = await registry.provideCompletionItems(
      unknownMemberModel,
      new Position(1, 22),
      { triggerKind: 1, triggerCharacter: "." },
      token,
    );
    expect(unkComp.suggestions).toEqual([]);

    const jsGeneralComp = await registry.provideCompletionItems(
      unformattedModel,
      new Position(4, 5),
      { triggerKind: 0 },
      token,
    );
    expect(jsGeneralComp.suggestions.some((s) => s.label === "counter")).toBe(
      true,
    );
    expect(jsGeneralComp.suggestions.some((s) => s.label === "Record")).toBe(
      false,
    );

    expect(
      await registry.provideHover(unformattedModel, new Position(1, 20), token),
    ).toEqual([]);
    expect(
      await registry.provideHover(
        new TextModel(
          "unknownIdent",
          "javascript",
          Uri.parse("inmemory://h.js"),
        ),
        new Position(1, 4),
        token,
      ),
    ).toEqual([]);
    expect(
      await registry.provideDefinition(
        unformattedModel,
        new Position(1, 20),
        token,
      ),
    ).toEqual([]);
    expect(
      await registry.provideDefinition(
        new TextModel(
          "unknownIdent",
          "javascript",
          Uri.parse("inmemory://d.js"),
        ),
        new Position(1, 4),
        token,
      ),
    ).toEqual([]);
    expect(
      await registry.provideDocumentHighlights(
        unformattedModel,
        new Position(1, 2),
        token,
      ),
    ).toEqual([]);
    expect(
      await registry.provideRenameEdits(
        unformattedModel,
        new Position(1, 2),
        "renamed",
        token,
      ),
    ).toBeNull();

    const jsAttached = handle.attachModel(unformattedModel);
    jsAttached.dispose();
    jsAttached.dispose(); // idempotent

    attached.dispose();
    expect(markers.getModelMarkers({ resource: tsModel.uri })).toHaveLength(0);
    handle.dispose();
    unformattedModel.dispose();
    unknownMemberModel.dispose();
    tsModel.dispose();
    jsModel.dispose();
  });
});
