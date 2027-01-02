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
  analyzeHtmlText,
  formatHtmlText,
  registerHtmlLanguageFeatures,
} from "../src/editor/index.js";

describe("built-in HTML language service (@fourjs/ui/editor)", () => {
  it.each([
    "<pre>  first\n  second  </pre>",
    "<pre>a <b>b</b> c\n</pre>",
    "<textarea>  keep\n</textarea>",
    '<script>const s = "</p>  ";\n</script>',
    '<style>a::after{content:"  "}</style>',
  ])("preserves whitespace-sensitive elements in %j", (element) => {
    const formatted = formatHtmlText("<div>" + element + "</div>");
    expect(formatted).toContain(element);
    expect(formatHtmlText(formatted!)).toBe(formatted);
  });

  it.each([
    "<p><b>Hello</b>, world</p>",
    "<p><b>a</b><i>b</i></p>",
    "<p>Hello  <b>big</b>\n world</p>",
    "<p>a < b</p>",
    "<span>a</span><span>b</span>",
  ])("preserves inline and text spacing in %j", (fragment) => {
    expect(formatHtmlText(fragment)).toBe(fragment);
  });

  it.each(["\n", "\r\n"])("preserves HTML final line endings %j", (eol) => {
    const input = "<div><p>x</p></div>" + eol;
    const formatted = formatHtmlText(input);
    expect(formatted?.endsWith("</div>" + eol)).toBe(true);
    expect(formatHtmlText(formatted!)).toBe(formatted);
  });

  it.each([
    ["<ul><li>One<li>Two</ul>", ["li", "li"]],
    ["<p>a<p>b</p>", []],
    ["<textarea>Use <b> for bold</textarea>", []],
  ] as const)(
    "accepts valid optional end tags and textarea text in %s",
    (input, children) => {
      const result = analyzeHtmlText(input);
      expect(result.markers).toEqual([]);
      expect(result.symbols[0].children?.map(({ name }) => name) ?? []).toEqual(
        children,
      );
      const formatted = formatHtmlText(input);
      expect(formatted).not.toBeNull();
      expect(formatHtmlText(formatted!)).toBe(formatted);
    },
  );

  it("refreshes html markers when a model changes language", () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const model = modelRegistry.createModel("<div>", "plaintext");
    const active = modelRegistry.createModel("<div>", "html");
    const registration = registerHtmlLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });
    const markers = () =>
      markerService.getModelMarkers({ resource: model.uri, owner: "html" });
    modelRegistry.setModelLanguage(active, "plaintext");
    expect
      .soft(
        markerService.getModelMarkers({ resource: active.uri, owner: "html" }),
      )
      .toHaveLength(0);
    modelRegistry.setModelLanguage(model, "html");
    expect.soft(markers().length).toBeGreaterThan(0);
    modelRegistry.setModelLanguage(model, "plaintext");
    expect(markers()).toHaveLength(0);
    modelRegistry.setModelLanguage(model, "html");
    expect(markers().length).toBeGreaterThan(0);
    registration.dispose();
    expect(markers()).toHaveLength(0);
  });

  it("analyzes valid HTML5 documents, void elements, comments, raw script/style, and nested symbols", () => {
    const html = [
      "<!DOCTYPE html>",
      "<!-- App shell -->",
      '<html lang="en">',
      "  <head>",
      '    <meta charset="utf-8">',
      "    <title>Demo</title>",
      "    <style>.a > .b { color: red; }</style>",
      "  </head>",
      "  <body>",
      '    <div id="app" class="shell">',
      '      <img src="hero.png" alt="Hero" />',
      "      <br>",
      "      <p>Hello <strong>world</strong></p>",
      "    </div>",
      "    <script>if (a < b && c > d) console.log('<span>');</script>",
      "  </body>",
      "</html>",
    ].join("\n");
    const res = analyzeHtmlText(html);
    expect(res.valid).toBe(true);
    expect(res.markers).toHaveLength(0);
    expect(res.symbols).toHaveLength(1);
    expect(res.symbols[0].name).toBe("html");
    expect(res.symbols[0].children?.map((c) => c.name)).toEqual([
      "head",
      "body",
    ]);
    expect(res.symbols[0].children?.[1].children?.[0].detail).toBe(
      "#app.shell",
    );
  });

  it("reports mismatched, unclosed, and stray tags, unclosed comments/quotes, duplicate attributes, and excessive nesting", () => {
    expect(analyzeHtmlText("<!-- unclosed").valid).toBe(false);
    expect(analyzeHtmlText('<div class="oops></div>').valid).toBe(false);
    expect(analyzeHtmlText("<div><span></div>").valid).toBe(false);
    expect(analyzeHtmlText("<div><p>unclosed").valid).toBe(false);
    expect(analyzeHtmlText("</div>").valid).toBe(false);
    expect(analyzeHtmlText("<script>unclosed").valid).toBe(false);

    const dup = analyzeHtmlText('<button id="a" ID="b" disabled></button>');
    expect(dup.valid).toBe(true);
    expect(dup.markers).toHaveLength(1);
    expect(dup.markers[0].severity).toBe(MarkerSeverity.Warning);
    expect(dup.markers[0].message).toMatch(/duplicate/i);

    const deep = "<div>".repeat(70) + "x" + "</div>".repeat(70);
    const deepRes = analyzeHtmlText(deep);
    expect(deepRes.valid).toBe(false);
    expect(deepRes.markers.some((m) => /nesting depth/i.test(m.message))).toBe(
      true,
    );
  });

  it("formats minified HTML deterministically and rejects broken syntax", () => {
    const raw =
      '<!DOCTYPE html><!-- hdr --><div id="x"><p>Hello</p><br><img src="a.png"><span>world</span></div>';
    const formatted = formatHtmlText(raw, { tabSize: 2, insertSpaces: true });
    expect(formatted).toBe(
      [
        "<!DOCTYPE html>",
        "<!-- hdr -->",
        '<div id="x">',
        "  <p>Hello</p>",
        '  <br><img src="a.png"><span>world</span></div>',
      ].join("\n"),
    );

    const tabbed = formatHtmlText("<div><p>Hi</p></div>", {
      tabSize: 4,
      insertSpaces: false,
    });
    expect(tabbed).toBe("<div>\n\t<p>Hi</p>\n</div>");

    expect(formatHtmlText("<div><span></div>")).toBeNull();
    expect(formatHtmlText("<!-- unclosed")).toBeNull();
  });

  it("registers live diagnostics, formatting, symbols, hover, completions, linked editing, and folding", async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const cts = new CancellationTokenSource();

    const htmlModel = modelRegistry.createModel(
      [
        '<section id="main">',
        '  <button type="button" class="cta">',
        "    Click",
        "  </button>",
        "</section>",
      ].join("\n"),
      "html",
      Uri.parse("inmemory://index.html"),
    );
    const jsModel = modelRegistry.createModel(
      "const x = 1;",
      "javascript",
      Uri.parse("inmemory://app.js"),
    );

    const registration = registerHtmlLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });

    // Live markers
    expect(
      markerService.getModelMarkers({ resource: htmlModel.uri, owner: "html" }),
    ).toHaveLength(0);
    expect(
      markerService.getModelMarkers({ resource: jsModel.uri, owner: "html" }),
    ).toHaveLength(0);
    htmlModel.setValue("<div><span></div>");
    expect(
      markerService.getModelMarkers({ resource: htmlModel.uri, owner: "html" })
        .length,
    ).toBeGreaterThan(0);
    htmlModel.setValue(
      [
        '<section id="main">',
        '  <button type="button" class="cta">',
        "    Click",
        "  </button>",
        "</section>",
      ].join("\n"),
    );
    expect(
      markerService.getModelMarkers({ resource: htmlModel.uri, owner: "html" }),
    ).toHaveLength(0);

    // Formatting provider
    const [fmtProvider] = registry.getDocumentFormattingEditProviders("html");
    const edits = fmtProvider.provideDocumentFormattingEdits(
      htmlModel,
      { tabSize: 2, insertSpaces: true },
      cts.token,
    );
    expect(Array.isArray(edits) && edits.length).toBe(1);

    // Symbols provider
    const [symProvider] = registry.getDocumentSymbolProviders("html");
    const symbols = symProvider.provideDocumentSymbols(htmlModel, cts.token);
    expect(Array.isArray(symbols) && symbols[0].name).toBe("section");

    // Folding provider
    const [foldProvider] = registry.getFoldingRangeProviders("html");
    const folds = foldProvider.provideFoldingRanges(htmlModel, {}, cts.token);
    expect(Array.isArray(folds) && folds.length).toBeGreaterThanOrEqual(2);

    // Matching tag highlights & synchronized F2 tag rename (<button> / </button>)
    const [hlProvider] = registry.getDocumentHighlightProviders("html");
    const highlights = hlProvider.provideDocumentHighlights(
      htmlModel,
      new Position(2, 5),
      cts.token,
    );
    expect(Array.isArray(highlights) && highlights).toHaveLength(2);
    expect(
      Array.isArray(highlights) && highlights[0].range.startLineNumber,
    ).toBe(2);
    expect(
      Array.isArray(highlights) && highlights[1].range.startLineNumber,
    ).toBe(4);
    expect(
      hlProvider.provideDocumentHighlights(
        htmlModel,
        new Position(3, 5),
        cts.token,
      ),
    ).toBeNull();

    const [renameProvider] = registry.getRenameProviders("html");
    const rename = renameProvider.provideRenameEdits(
      htmlModel,
      new Position(2, 5),
      "a",
      cts.token,
    );
    expect(rename && "edits" in rename && rename.edits).toHaveLength(2);
    expect(
      renameProvider.provideRenameEdits(
        htmlModel,
        new Position(2, 5),
        "123bad",
        cts.token,
      ),
    ).toBeNull();

    // Hover provider (tag name & attribute name)
    const [hoverProvider] = registry.getHoverProviders("html");
    const tagHover = await hoverProvider.provideHover(
      htmlModel,
      new Position(2, 5),
      cts.token,
    );
    expect(tagHover?.contents[0].value).toContain("button");
    const attrHover = await hoverProvider.provideHover(
      htmlModel,
      new Position(2, 12),
      cts.token,
    );
    expect(attrHover?.contents[0].value).toContain("type");
    expect(
      hoverProvider.provideHover(htmlModel, new Position(3, 5), cts.token),
    ).toBeNull();

    // Completion provider (tags, closing tag, attributes, attribute values)
    const [compProvider] = registry.getCompletionItemProviders("html");
    const tagModel = modelRegistry.createModel(
      "<di",
      "html",
      Uri.parse("inmemory://tag.html"),
    );
    const tagItems = compProvider.provideCompletionItems(
      tagModel,
      new Position(1, 4),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      tagItems &&
        "suggestions" in tagItems &&
        tagItems.suggestions.some((s) => s.label === "div"),
    ).toBe(true);

    const closeModel = modelRegistry.createModel(
      "<section><div></",
      "html",
      Uri.parse("inmemory://close.html"),
    );
    const closeItems = compProvider.provideCompletionItems(
      closeModel,
      new Position(1, 17),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      closeItems &&
        "suggestions" in closeItems &&
        closeItems.suggestions[0]?.label,
    ).toBe("div");

    const attrModel = modelRegistry.createModel(
      "<input ty",
      "html",
      Uri.parse("inmemory://attr.html"),
    );
    const attrItems = compProvider.provideCompletionItems(
      attrModel,
      new Position(1, 10),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      attrItems &&
        "suggestions" in attrItems &&
        attrItems.suggestions.some((s) => s.label === "type"),
    ).toBe(true);

    const valModel = modelRegistry.createModel(
      '<button type="sub',
      "html",
      Uri.parse("inmemory://val.html"),
    );
    const valItems = compProvider.provideCompletionItems(
      valModel,
      new Position(1, 18),
      { triggerKind: CompletionTriggerKind.Invoke },
      cts.token,
    );
    expect(
      valItems &&
        "suggestions" in valItems &&
        valItems.suggestions.some((s) => s.label === "submit"),
    ).toBe(true);

    // Disposal clears markers & stops tracking
    for (const m of [tagModel, closeModel, attrModel, valModel]) m.dispose();
    registration.dispose();
    expect(
      markerService.getModelMarkers({ resource: htmlModel.uri, owner: "html" }),
    ).toHaveLength(0);
    htmlModel.dispose();
    jsModel.dispose();
    cts.dispose();
  });
});
