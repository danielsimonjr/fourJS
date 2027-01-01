import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  CompletionTriggerKind,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  ModelRegistry,
  Position,
  Uri,
  analyzeCssText,
  formatCssText,
  registerCssLanguageFeatures,
} from "../src/editor/index.js";

describe("built-in CSS language service (@fourjs/ui/editor)", () => {
  it("keeps data URLs and their embedded delimiters intact", () => {
    const value = "url(data:image/svg+xml;utf8,<svg><!--{}--></svg>)";
    const formatted = formatCssText(".i{background:" + value + "}");
    expect(formatted).toContain(value);
    expect(formatCssText(formatted!)).toBe(formatted);
  });

  it.each([
    ["@page :first", "margin:1cm"],
    ["@supports selector(a:hover)", "a{color:red}"],
    ["@scope (.a:hover)", "a{color:red}"],
    ["@media (width:400px)", "a{color:red}"],
  ])("keeps the at-rule prelude %s intact", (prelude, body) => {
    const formatted = formatCssText(prelude + "{" + body + "}");
    expect(formatted).toContain(prelude + " {");
    expect(formatCssText(formatted!)).toBe(formatted);
  });

  it("preserves selector whitespace and quoted attribute values", () => {
    const selector = '[title="a  b"]  >  .item';
    expect(formatCssText(selector + "{color:red}")).toContain(selector + " {");
  });

  it.each([
    ["a\\;b{color:red}", "a\\;b"],
    ["a\\{b{color:red}", "a\\{b"],
    ["a\\ {color:red}", "a\\ "],
    [":root{--a:{x:y; q: z};}", "{x:y; q: z}"],
    [":root{--a:{x:y; q: z} }", "{x:y; q: z} }"],
  ])(
    "keeps escaped delimiters and custom property blocks in %s",
    (source, preserved) => {
      const formatted = formatCssText(source);
      expect(formatted).not.toBeNull();
      expect(formatted).toContain(preserved);
      expect(analyzeCssText(formatted!).valid).toBe(true);
      expect(formatCssText(formatted!)).toBe(formatted);
    },
  );

  it.each(["\n", "\r\n"])("preserves CSS final line endings %j", (eol) => {
    const formatted = formatCssText("a{color:red}" + eol);
    expect(formatted?.endsWith("}" + eol)).toBe(true);
    expect(formatCssText(formatted!)).toBe(formatted);
  });

  it("only offers color swatches for unquoted, non-URL values", () => {
    const source =
      'p{background:url(icons.svg#abc) #123; content:"#fff red"; color:rgb(1, 2, 3)}';
    const colors = analyzeCssText(source).colors;
    expect(
      colors.map(({ range }) =>
        source.slice(range.startColumn - 1, range.endColumn - 1),
      ),
    ).toEqual(["#123", "rgb(1, 2, 3)"]);
  });

  it("refreshes css markers when a model changes language", () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const model = modelRegistry.createModel("a{", "plaintext");
    const active = modelRegistry.createModel("a{", "css");
    const registration = registerCssLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });
    const markers = () =>
      markerService.getModelMarkers({ resource: model.uri, owner: "css" });
    modelRegistry.setModelLanguage(active, "plaintext");
    expect
      .soft(
        markerService.getModelMarkers({ resource: active.uri, owner: "css" }),
      )
      .toHaveLength(0);
    modelRegistry.setModelLanguage(model, "css");
    expect.soft(markers().length).toBeGreaterThan(0);
    modelRegistry.setModelLanguage(model, "plaintext");
    expect(markers()).toHaveLength(0);
    modelRegistry.setModelLanguage(model, "css");
    expect(markers().length).toBeGreaterThan(0);
    registration.dispose();
    expect(markers()).toHaveLength(0);
  });

  it("analyzes valid CSS rules, nested at-rules, custom properties, and colors", () => {
    const css = [
      "/* Theme */",
      ":root {",
      "  --accent: #3366ff;",
      "}",
      ".panel {",
      "  display: flex;",
      "  color: #f0a;",
      "  background-color: rgba(16, 32, 64, 0.5);",
      "  border-color: #11223380;",
      "  -webkit-user-select: none;",
      "}",
      "@media (max-width: 600px) {",
      "  .panel {",
      "    display: block;",
      "    color: rgb(255, 0, 128);",
      "  }",
      "}",
    ].join("\n");
    const result = analyzeCssText(css);
    expect(result.valid).toBe(true);
    expect(result.markers).toHaveLength(0);
    expect(result.symbols.map((s) => s.name)).toEqual([
      ":root",
      ".panel",
      "@media (max-width: 600px)",
    ]);
    expect(result.symbols[2].children?.map((c) => c.name)).toEqual([".panel"]);
    expect(result.colors).toHaveLength(5);
    expect(result.colors[0].color.blue).toBeCloseTo(1, 3);
    expect(result.colors[2].color.alpha).toBeCloseTo(0.5, 3);
    expect(result.colors[3].color.alpha).toBeCloseTo(128 / 255, 2);
  });

  it("reports syntax errors, duplicate properties, empty rules, and unknown properties", () => {
    expect(analyzeCssText("/* unclosed").valid).toBe(false);
    expect(analyzeCssText('.a { content: "unclosed; }').valid).toBe(false);
    expect(analyzeCssText(".a { color: red;").valid).toBe(false);
    expect(analyzeCssText(".a { color: red; } }").valid).toBe(false);
    expect(analyzeCssText(".a { broken-decl; }").valid).toBe(false);

    const warnings = analyzeCssText(
      ".empty {}\n.dup { color: red; color: blue; unknown-prop: 1; }",
    );
    expect(warnings.valid).toBe(true);
    const messages = warnings.markers.map((m) => m.message);
    expect(messages.some((m) => /empty/i.test(m))).toBe(true);
    expect(messages.some((m) => /duplicate/i.test(m))).toBe(true);
    expect(messages.some((m) => /unknown/i.test(m))).toBe(true);
    expect(
      warnings.markers.every((m) => m.severity === MarkerSeverity.Warning),
    ).toBe(true);

    // Prototype-named properties do not throw or collide with Object.prototype
    const protoRes = analyzeCssText(
      ".x { constructor: 1; toString: 2; __proto__: 3; }",
    );
    expect(protoRes.valid).toBe(true);
    expect(protoRes.markers).toHaveLength(3);
  });

  it("formats minified and nested CSS deterministically and rejects broken syntax", () => {
    const raw =
      "/* hdr */ .btn{color:#fff;display:flex}@media (min-width:400px){.btn{padding:8px;margin:0}}";
    const formatted = formatCssText(raw, { tabSize: 2, insertSpaces: true });
    expect(formatted).toBe(
      [
        "/* hdr */",
        ".btn {",
        "  color: #fff;",
        "  display: flex",
        "}",
        "@media (min-width:400px) {",
        "  .btn {",
        "    padding: 8px;",
        "    margin: 0",
        "  }",
        "}",
      ].join("\n"),
    );
    const tabs = formatCssText(".a{color:red}", {
      tabSize: 4,
      insertSpaces: false,
    });
    expect(tabs).toBe(".a {\n\tcolor: red\n}");
    expect(formatCssText(".a { color: red;")).toBeNull();
    expect(formatCssText("/* unclosed")).toBeNull();
  });

  it("registers live diagnostics, formatting, symbols, color, completion, and hover providers", async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const cts = new CancellationTokenSource();

    const pre = modelRegistry.createModel(
      ".card { display: flex; color: #336699; }",
      "css",
      Uri.parse("inmemory://style.css"),
    );
    const other = modelRegistry.createModel(
      "const x = 1;",
      "javascript",
      Uri.parse("inmemory://app.js"),
    );

    const registration = registerCssLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });

    // Live markers update on edit and ignore non-css models
    expect(
      markerService.getModelMarkers({ resource: pre.uri, owner: "css" }),
    ).toHaveLength(0);
    expect(
      markerService.getModelMarkers({ resource: other.uri, owner: "css" }),
    ).toHaveLength(0);
    pre.setValue(".card { color: red; color: blue; }");
    expect(
      markerService.getModelMarkers({ resource: pre.uri, owner: "css" }),
    ).toHaveLength(1);
    pre.setValue(
      [
        ".card {",
        "  display: flex;",
        "  color: #336699;",
        "  position: relative;",
        "}",
      ].join("\n"),
    );
    expect(
      markerService.getModelMarkers({ resource: pre.uri, owner: "css" }),
    ).toHaveLength(0);

    // Formatting provider
    const [fmtProvider] = registry.getDocumentFormattingEditProviders("css");
    const edits = fmtProvider.provideDocumentFormattingEdits(
      pre,
      { tabSize: 2, insertSpaces: true },
      cts.token,
    );
    expect(Array.isArray(edits) && edits.length).toBe(1);

    // Symbol provider
    const [symProvider] = registry.getDocumentSymbolProviders("css");
    const symbols = symProvider.provideDocumentSymbols(pre, cts.token);
    expect(Array.isArray(symbols) && symbols[0].name).toBe(".card");

    // Color provider + presentations
    const [colorProvider] = registry.getColorProviders("css");
    const colors = await colorProvider.provideDocumentColors(pre, cts.token);
    expect(Array.isArray(colors) && colors.length).toBe(1);
    const presentations = await colorProvider.provideColorPresentations(
      pre,
      colors![0],
      cts.token,
    );
    expect(
      Array.isArray(presentations) && presentations.length,
    ).toBeGreaterThanOrEqual(2);
    expect(presentations!.some((p) => p.label.startsWith("#"))).toBe(true);
    expect(presentations!.some((p) => p.label.startsWith("rgb"))).toBe(true);

    // Completion provider (property names, property values, at-rules)
    const [compProvider] = registry.getCompletionItemProviders("css");
    const propItems = compProvider.provideCompletionItems(
      pre,
      new Position(2, 5),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      propItems &&
        "suggestions" in propItems &&
        propItems.suggestions.some((s) => s.label === "display"),
    ).toBe(true);

    const valItems = compProvider.provideCompletionItems(
      pre,
      new Position(2, 13),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      valItems &&
        "suggestions" in valItems &&
        valItems.suggestions.some((s) => s.label === "flex"),
    ).toBe(true);

    // Top-level at-rule completions
    const atModel = modelRegistry.createModel(
      "@me",
      "css",
      Uri.parse("inmemory://at.css"),
    );
    const atItems = compProvider.provideCompletionItems(
      atModel,
      new Position(1, 4),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      atItems &&
        "suggestions" in atItems &&
        atItems.suggestions.some((s) => s.label === "@media"),
    ).toBe(true);

    // Hover provider
    const [hoverProvider] = registry.getHoverProviders("css");
    const hover = await hoverProvider.provideHover(
      pre,
      new Position(2, 5),
      cts.token,
    );
    expect(hover).not.toBeNull();
    expect(hover!.contents[0].value).toContain("display");
    expect(
      hoverProvider.provideHover(pre, new Position(1, 1), cts.token),
    ).toBeNull();

    // Disposal clears markers & stops tracking
    atModel.dispose();
    registration.dispose();
    expect(
      markerService.getModelMarkers({ resource: pre.uri, owner: "css" }),
    ).toHaveLength(0);
    pre.dispose();
    other.dispose();
    cts.dispose();
  });

  it("handles edge cases (comments in declarations, escaped strings, @import, stray selectors, alpha color presentations)", async () => {
    const css = [
      '@import url("base.css");',
      '.box { content: "a\\"b"; /* inline */ color: #f0a8; ; }',
      "@media screen { .nested { opacity: 0.5; } }",
      ".stray",
    ].join("\n");
    const res = analyzeCssText(css);
    expect(res.valid).toBe(false);
    expect(res.markers.some((m) => /Expected '\{'/.test(m.message))).toBe(true);
    expect(res.colors).toHaveLength(1);
    expect(res.colors[0].color.alpha).toBeCloseTo(0x88 / 255, 2);

    const missingProp = analyzeCssText(".a { : red; }");
    expect(missingProp.valid).toBe(false);
    expect(
      missingProp.markers.some((m) => /Missing CSS property/.test(m.message)),
    ).toBe(true);

    const unclosedStr = analyzeCssText('.a { content: "oops\n}');
    expect(unclosedStr.valid).toBe(false);

    const fmtWithStr = formatCssText(
      '@import "x.css"; .a { content: "hi\\"there"; /* c */ color: #123456; }',
    );
    expect(fmtWithStr).toContain('@import "x.css";');
    expect(fmtWithStr).toContain('content: "hi\\"there";');
    expect(fmtWithStr).toContain("/* c */");

    const fmtImportUrl = formatCssText(
      '@charset "UTF-8"; @import url("https://example.com/a.css"); .a { color: /* c */ blue; }',
    );
    expect(fmtImportUrl).toBe(
      [
        '@charset "UTF-8";',
        '@import url("https://example.com/a.css");',
        ".a {",
        "  color: /* c */ blue;",
        "}",
      ].join("\n"),
    );

    const deepCss =
      "@media screen { ".repeat(70) + ".a { color: red; }" + " }".repeat(70);
    const deepRes = analyzeCssText(deepCss);
    expect(deepRes.valid).toBe(false);
    expect(deepRes.markers.some((m) => /nesting depth/i.test(m.message))).toBe(
      true,
    );

    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const cts = new CancellationTokenSource();
    const reg = registerCssLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });
    const m = modelRegistry.createModel(
      "@media screen {\n  .x {\n    color: rgba(10, 20, 30, 0.5);\n    --custom: 1;\n  }\n}\n",
      "css",
      Uri.parse("inmemory://edge.css"),
    );
    const [colorProvider] = registry.getColorProviders("css");
    const colors = await colorProvider.provideDocumentColors(m, cts.token);
    expect(Array.isArray(colors) && colors.length).toBe(1);
    const pres = await colorProvider.provideColorPresentations(
      m,
      colors![0],
      cts.token,
    );
    expect(
      Array.isArray(pres) && pres.some((p) => p.label.startsWith("rgba(")),
    ).toBe(true);

    const [hoverProvider] = registry.getHoverProviders("css");
    const nestedHover = await hoverProvider.provideHover(
      m,
      new Position(3, 6),
      cts.token,
    );
    expect(nestedHover?.contents[0].value).toContain("color");
    expect(
      hoverProvider.provideHover(m, new Position(4, 6), cts.token),
    ).toBeNull();

    const [compProvider] = registry.getCompletionItemProviders("css");
    const topEmpty = compProvider.provideCompletionItems(
      m,
      new Position(1, 1),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      topEmpty && "suggestions" in topEmpty && topEmpty.suggestions,
    ).toEqual([]);

    const [fmtProvider] = registry.getDocumentFormattingEditProviders("css");
    const bad = modelRegistry.createModel(
      ".a { color: red;",
      "css",
      Uri.parse("inmemory://bad.css"),
    );
    expect(
      fmtProvider.provideDocumentFormattingEdits(
        bad,
        { tabSize: 2, insertSpaces: true },
        cts.token,
      ),
    ).toEqual([]);
    bad.dispose();
    m.dispose();
    reg.dispose();
    cts.dispose();
  });
});
