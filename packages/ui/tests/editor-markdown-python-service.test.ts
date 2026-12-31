import { describe, expect, it } from "vitest";
import {
  CompletionTriggerKind,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  Position,
  TextModel,
  analyzeMarkdownText,
  analyzePythonText,
  formatMarkdownText,
  registerMarkdownLanguageFeatures,
  registerPythonLanguageFeatures,
} from "../src/editor/index.js";
import { CancellationTokenSource } from "../src/editor/model/uri-events.js";

const token = new CancellationTokenSource().token;
const invokeContext = { triggerKind: CompletionTriggerKind.Invoke };

describe("@fourjs/ui/editor Markdown language service", () => {
  it("extracts nested heading symbols, section/fence folds, links, and diagnostics", () => {
    const md = [
      "# Project Guide",
      "",
      "See [Setup](#setup-guide), [Broken](#missing-anchor), [Docs][docs-ref], and [Missing][nope].",
      "Also visit <https://example.com/api> and [Empty]().",
      "",
      "## Setup Guide",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "### Details",
      "More text.",
      "",
      "[docs-ref]: https://example.com/docs",
      "[docs-ref]: https://example.com/dup",
      "",
      "```js",
      "unclosed()",
    ].join("\n");

    const result = analyzeMarkdownText(md);
    expect(result.symbols.length).toBe(1);
    expect(result.symbols[0].name).toBe("Project Guide");
    expect(result.symbols[0].children?.length).toBe(1);
    expect(result.symbols[0].children?.[0]?.name).toBe("Setup Guide");
    expect(result.symbols[0].children?.[0]?.children?.[0]?.name).toBe(
      "Details",
    );

    expect(result.foldingRanges.length).toBeGreaterThanOrEqual(3);
    expect(result.links.some((l) => l.url === "https://example.com/api")).toBe(
      true,
    );
    expect(result.links.some((l) => l.url === "https://example.com/docs")).toBe(
      true,
    );

    const messages = result.diagnostics.map((d) => d.message);
    expect(messages.some((m) => m.includes("missing-anchor"))).toBe(true);
    expect(messages.some((m) => m.includes("nope"))).toBe(true);
    expect(messages.some((m) => m.includes("Empty link target"))).toBe(true);
    expect(messages.some((m) => m.includes("Duplicate link reference"))).toBe(
      true,
    );
    expect(messages.some((m) => m.includes("Unclosed fenced code block"))).toBe(
      true,
    );
  });

  it("formats headings, blank lines, and trailing spaces while preserving code fences and hard breaks", () => {
    const raw = [
      "#Title   ",
      "",
      "",
      "",
      "Line with hard break  ",
      "next line   ",
      "```ts",
      "#not a heading   ",
      "",
      "",
      "```",
    ].join("\n");

    const formatted = formatMarkdownText(raw);
    expect(formatted).toBe(
      [
        "# Title",
        "",
        "Line with hard break  ",
        "next line",
        "```ts",
        "#not a heading   ",
        "",
        "",
        "```",
      ].join("\n"),
    );
  });

  it("registers live Markdown providers (symbols, folds, links, hover, completions, formatting, markers)", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const handle = registerMarkdownLanguageFeatures(registry, {
      markerService: markers,
    });
    const model = new TextModel(
      [
        "# Intro Guide",
        "",
        "Check [ref][api] and [jump](#",
        "",
        "[api]: https://example.com/api",
      ].join("\n"),
      "markdown",
    );
    const attached = handle.attachModel(model);
    expect(markers.getModelMarkers({ resource: model.uri }).length).toBe(0);

    const symbols = await registry.provideDocumentSymbols(model, token);
    expect(symbols.length).toBe(1);

    const links = await registry.provideLinks(model, token);
    expect(links.some((l) => l.url === "https://example.com/api")).toBe(true);

    const hovers = await registry.provideHover(
      model,
      new Position(3, 14),
      token,
    );
    expect(hovers.length).toBe(1);
    expect(hovers[0]?.contents[0]?.value).toContain("https://example.com/api");

    const noHover = await registry.provideHover(
      model,
      new Position(1, 3),
      token,
    );
    expect(noHover.length).toBe(0);

    const completions = await registry.provideCompletionItems(
      model,
      new Position(3, 30),
      invokeContext,
      token,
    );
    expect(
      completions.suggestions.some((s) => s.label === "#intro-guide"),
    ).toBe(true);

    const generalCompletions = await registry.provideCompletionItems(
      model,
      new Position(2, 1),
      invokeContext,
      token,
    );
    expect(
      generalCompletions.suggestions.some((s) => s.label === "[api]"),
    ).toBe(true);
    expect(
      generalCompletions.suggestions.some((s) => s.label === "codeblock"),
    ).toBe(true);

    const folds = await registry.provideFoldingRanges(model, {}, token);
    expect(folds.length).toBeGreaterThanOrEqual(1);

    const edits = await registry.provideDocumentFormattingEdits(
      model,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits.length).toBe(0);

    model.setValue(
      "#BadHeading\n\n## Intro\n\n## Intro\n\n[ok](https://example.com) and [broken](#missing)\n~~~js\nnot-closing~~x\n~~~",
    );
    expect(markers.getModelMarkers({ resource: model.uri }).length).toBe(1);

    const fmtEdits = await registry.provideDocumentFormattingEdits(
      model,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(fmtEdits.length).toBe(1);
    expect(fmtEdits[0].text).toContain("# BadHeading");

    attached.dispose();
    attached.dispose();
    expect(markers.getModelMarkers({ resource: model.uri }).length).toBe(0);
    handle.dispose();
    model.dispose();
  });
});

describe("@fourjs/ui/editor Python language service", () => {
  it("analyzes Python classes, methods, functions, folds, and syntax diagnostics", () => {
    const py = [
      '"""Module docstring."""',
      "import math",
      "",
      "GRAVITY = 9.81",
      "",
      "class Outer:",
      '    """',
      "    Multi-line docstring.",
      '    """',
      "    class Inner:",
      "        pass",
      "    def __init__(self, mass):",
      '        self.label = "a\\"b#not-comment"',
      "        self.mass = mass # trailing comment",
      "",
      "    async def step(self, dt):",
      "        return self.mass * dt",
      "",
      "def compute_energy(v):",
      '    """Returns kinetic energy."""',
      "    return 0.5 * v * v",
      "",
      "def no_doc():",
      "    x = 1",
      "    return x",
    ].join("\n");

    const result = analyzePythonText(py);
    expect(result.diagnostics).toEqual([]);
    expect(result.symbols.map((s) => s.name)).toEqual([
      "GRAVITY",
      "Outer",
      "compute_energy",
      "no_doc",
    ]);
    const cls = result.symbols.find((s) => s.name === "Outer");
    expect(cls?.children?.map((c) => c.name)).toEqual([
      "Inner",
      "__init__",
      "step",
    ]);
    expect(result.foldingRanges.length).toBeGreaterThanOrEqual(5);
  });

  it("reports unterminated strings, bracket errors, missing colons, mixed indentation, and nesting overflow", () => {
    const bad = [
      "def broken(x)",
      "\t  return (x + 1]",
      'msg = "unterminated',
      "open_only = [1, 2",
      '"""unclosed triple',
    ].join("\n");
    const result = analyzePythonText(bad);
    const errors = result.diagnostics.filter(
      (d) => d.severity === MarkerSeverity.Error,
    );
    expect(errors.some((d) => d.message.includes("Expected ':'"))).toBe(true);
    expect(errors.some((d) => d.message.includes("Mismatched closing"))).toBe(
      true,
    );
    expect(errors.some((d) => d.message.includes("Unterminated string"))).toBe(
      true,
    );
    expect(errors.some((d) => d.message.includes('Unclosed "["'))).toBe(true);
    expect(
      result.diagnostics.some((d) =>
        d.message.includes("Mixed tabs and spaces"),
      ),
    ).toBe(true);

    const deep = "(".repeat(70) + ")".repeat(70);
    const deepRes = analyzePythonText(deep);
    expect(
      deepRes.diagnostics.some((d) => d.message.includes("nesting depth")),
    ).toBe(true);
  });

  it("registers live Python providers (symbols, folds, hover, completions, highlights, markers)", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const handle = registerPythonLanguageFeatures(registry, {
      markerService: markers,
    });
    const model = new TextModel(
      [
        "class Vec:",
        "    pass",
        "",
        "def scale_vec(v, factor):",
        '    """Scales a vector by factor."""',
        "    return len(v) * factor",
        "",
        "total = scale_vec([1, 2], 3)",
        "num = 42",
      ].join("\n"),
      "python",
    );
    const attached = handle.attachModel(model);
    expect(markers.getModelMarkers({ resource: model.uri }).length).toBe(0);

    const symbols = await registry.provideDocumentSymbols(model, token);
    expect(symbols.length).toBe(4);

    const folds = await registry.provideFoldingRanges(model, {}, token);
    expect(folds.length).toBeGreaterThanOrEqual(2);

    const builtinHover = await registry.provideHover(
      model,
      new Position(6, 13),
      token,
    );
    expect(builtinHover[0]?.contents[0]?.value).toContain("len");

    const localHover = await registry.provideHover(
      model,
      new Position(8, 12),
      token,
    );
    expect(localHover[0]?.contents[0]?.value).toContain(
      "def scale_vec(v, factor)",
    );
    expect(localHover[0]?.contents[0]?.value).toContain("Scales a vector");

    const classHover = await registry.provideHover(
      model,
      new Position(1, 8),
      token,
    );
    expect(classHover[0]?.contents[0]?.value).toContain("class Vec");

    const numberHover = await registry.provideHover(
      model,
      new Position(9, 7),
      token,
    );
    expect(numberHover.length).toBe(0);

    const spaceHover = await registry.provideHover(
      model,
      new Position(3, 1),
      token,
    );
    expect(spaceHover.length).toBe(0);

    const unknownHover = await registry.provideHover(
      model,
      new Position(6, 22),
      token,
    );
    expect(unknownHover.length).toBe(0);

    const highlights = await registry.provideDocumentHighlights(
      model,
      new Position(8, 12),
      token,
    );
    expect(highlights.length).toBe(2);

    const noHighlights = await registry.provideDocumentHighlights(
      model,
      new Position(3, 1),
      token,
    );
    expect(noHighlights.length).toBe(0);

    const completions = await registry.provideCompletionItems(
      model,
      new Position(8, 12),
      invokeContext,
      token,
    );
    expect(completions.suggestions.some((s) => s.label === "scale_vec")).toBe(
      true,
    );
    expect(completions.suggestions.some((s) => s.label === "Vec")).toBe(true);
    expect(completions.suggestions.some((s) => s.label === "total")).toBe(true);
    expect(completions.suggestions.some((s) => s.label === "enumerate")).toBe(
      true,
    );
    expect(completions.suggestions.some((s) => s.label === "def")).toBe(true);

    const emptyLineCompletions = await registry.provideCompletionItems(
      model,
      new Position(3, 1),
      invokeContext,
      token,
    );
    expect(emptyLineCompletions.suggestions.length).toBeGreaterThan(10);

    model.setValue("if True\n    pass");
    expect(markers.getModelMarkers({ resource: model.uri }).length).toBe(1);

    attached.dispose();
    attached.dispose();
    expect(markers.getModelMarkers({ resource: model.uri }).length).toBe(0);
    handle.dispose();
    model.dispose();
  });
});
