import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  DiffPatchConflictError,
  DiffReviewSession,
  EditorOutlineModel,
  LanguageRegistry,
  MarkerService,
  Position,
  SymbolKind,
  TextModel,
  Uri,
  XML_LANGUAGE_CONFIGURATION,
  XML_MONARCH_LANGUAGE,
  analyzeXmlText,
  createUnifiedDiffFromText,
  formatUnifiedDiff,
  formatXmlText,
  parseUnifiedDiff,
  registerXmlLanguage,
  registerXmlLanguageFeatures,
} from "../src/editor/index.js";

describe("XML / SVG / MaterialX / Collada language service", () => {
  it("preserves XML character data when formatting mixed and space-preserving content", () => {
    expect(formatXmlText("<p>a<b/> b</p>")).toBe("<p>a<b/> b</p>");
    expect(formatXmlText('<text xml:space="preserve">  x  </text>')).toBe(
      '<text xml:space="preserve">  x  </text>',
    );
    const nested = '<r xml:space="preserve"> <b><c/></b> </r>';
    expect(formatXmlText(nested)).toBe(nested);
    expect(formatXmlText("<r> x </r>")).toBe("<r> x </r>");
  });

  it("diagnoses text outside the root, malformed tags and attributes, and forbidden character references", () => {
    const invalid = [
      ["before<root/>", /outside the root/],
      ["<root/>after", /outside the root/],
      ["<root flag/>", /quoted attribute/],
      ['<root x="<"/>', /less-than/],
      ["<root>ok</root unexpected", /Malformed closing tag/],
      ["<root>ok</root unexpected>", /Malformed closing tag/],
      ["<root>&#1;</root>", /Invalid character reference/],
      ["<root>&#xFFFE;</root>", /Invalid character reference/],
    ] as const;
    for (const [xml, diagnostic] of invalid) {
      expect(analyzeXmlText(xml).diagnostics.map((d) => d.message)).toEqual(
        expect.arrayContaining([expect.stringMatching(diagnostic)]),
      );
    }
    expect(
      analyzeXmlText("<root>&#9;&#xD;&#x10000;</root>").diagnostics,
    ).toEqual([]);
  });

  it("accepts Unicode names and entities declared in an internal DOCTYPE subset", () => {
    const xml =
      '<!DOCTYPE 根 [<!-- ]> --> <!ENTITY msg "a > b">]><根><𐀀>&msg;</𐀀></根>';
    const result = analyzeXmlText(xml);
    expect(result.diagnostics).toEqual([]);
    expect(result.symbols[0]?.name).toBe("根");
    expect(result.symbols[0]?.children?.[0]?.name).toBe("𐀀");
    expect(analyzeXmlText("<根>&msg;</根>").diagnostics[0]?.message).toMatch(
      /Unknown XML entity/,
    );
  });

  it("detects duplicate attributes by expanded name and respects namespace shadowing", () => {
    const xml =
      '<r xmlns:a="urn:x" xmlns:b="urn:x"><c a:k="1" b:k="2"/><c xmlns:b="urn:y" a:k="1" b:k="2"/></r>';
    expect(analyzeXmlText(xml).diagnostics.map((d) => d.message)).toEqual([
      expect.stringMatching(/Duplicate attribute "b:k"/),
    ]);
  });

  it("reports deep XML without overflowing while constructing symbols", () => {
    const count = 10_000;
    const result = analyzeXmlText("<a>".repeat(count) + "</a>".repeat(count));
    expect(result.diagnostics.map((d) => d.message)).toEqual([
      expect.stringMatching(/Maximum XML nesting depth/),
    ]);
    expect(result.symbols[0]?.name).toBe("a");
  });

  it("completes closing tags from actual open XML elements", async () => {
    const registry = new LanguageRegistry();
    const features = registerXmlLanguageFeatures(registry);
    const text = '<svg><!-- <fake> --><![CDATA[<wrong>]]><g title=">"></g></';
    const model = new TextModel(text, "xml");
    const [provider] = registry.getCompletionItemProviders("xml");
    const list = await provider.provideCompletionItems(
      model,
      new Position(1, text.length + 1),
      { triggerKind: 1, triggerCharacter: "/" },
      new CancellationTokenSource().token,
    );
    expect(list?.suggestions.map((item) => item.label)).toEqual(["svg"]);
    features.dispose();
    model.dispose();
  });

  it("clears attached XML markers and stops publishing on registration disposal", () => {
    const markerService = new MarkerService();
    const features = registerXmlLanguageFeatures(new LanguageRegistry(), {
      markerService,
    });
    const model = new TextModel(
      "<unclosed>",
      "xml",
      Uri.parse("file:///example.xml"),
    );
    const markers = () =>
      markerService.getModelMarkers({ resource: model.uri });
    const attachment = features.attachModel(model);
    expect(markers()).not.toHaveLength(0);
    features.dispose();
    expect(markers()).toEqual([]);
    model.setValue("<still-unclosed>");
    expect(markers()).toEqual([]);
    features.attachModel(model).dispose();
    expect(markers()).toEqual([]);
    attachment.dispose();
    model.dispose();
  });

  it("registers the xml language, extensions, configuration, and Monarch tokenizer", () => {
    const registry = new LanguageRegistry();
    expect(XML_LANGUAGE_CONFIGURATION.comments?.blockComment).toEqual([
      "<!--",
      "-->",
    ]);
    expect(XML_MONARCH_LANGUAGE.tokenizer.root.length).toBeGreaterThan(0);

    const handle = registerXmlLanguage(registry);
    // Idempotent second registration does not duplicate the language entry
    const handle2 = registerXmlLanguage(registry);
    expect(registry.resolveLanguageByExtension("material.mtlx")).toBe("xml");
    expect(registry.resolveLanguageByExtension("icon.svg")).toBe("xml");
    expect(registry.resolveLanguageByExtension("scene.dae")).toBe("xml");
    expect(registry.resolveLanguageByExtension("model.3mf")).toBe("xml");
    expect(registry.resolveLanguageByExtension("config.xml")).toBe("xml");

    const provider = registry.getTokensProvider("xml");
    expect(provider).not.toBeNull();
    const state0 = provider!.getInitialState();
    const line1 = provider!.tokenize(
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><!-- note -->',
      state0,
    );
    expect(line1.tokens.length).toBeGreaterThan(2);
    const line2 = provider!.tokenize(
      "<script><![CDATA[a < b & c]]></script>",
      line1.endState,
    );
    expect(line2.tokens.length).toBeGreaterThan(1);

    handle2.dispose();
    handle.dispose();
  });

  it("analyzes well-formed SVG, MaterialX, and Collada documents into symbols, folding ranges, and namespaces", () => {
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<!-- MaterialX surface graph -->",
      '<materialx version="1.38" xmlns:four="https://fourjs.dev/ns">',
      '  <standard_surface name="SR_metal" type="surfaceshader">',
      '    <input name="base_color" type="color3" value="0.8, 0.7, 0.6" />',
      '    <four:hint key="quality">high &amp; sharp &#x21; &#33;</four:hint>',
      "    <![CDATA[raw <tag> & text]]>",
      "  </standard_surface>",
      "</materialx>",
    ].join("\n");

    const result = analyzeXmlText(xml);
    expect(result.diagnostics).toEqual([]);
    expect(result.namespaces.get("four")).toBe("https://fourjs.dev/ns");
    expect(result.elements.length).toBe(4);
    expect(result.symbols.length).toBe(1);
    expect(result.symbols[0].name).toBe("materialx");
    expect(result.symbols[0].children?.length).toBe(1);
    expect(result.symbols[0].children?.[0].name).toBe("standard_surface");
    expect(result.symbols[0].children?.[0].detail).toContain('name="SR_metal"');
    expect(result.foldingRanges.length).toBeGreaterThanOrEqual(2);
  });

  it("reports malformed XML diagnostics across tags, attributes, namespaces, entities, and depth", () => {
    const broken = [
      '<root id="1" id="2" bad=unquoted xmlns:a="urn:a">',
      "  <a:ok />",
      "  <missing:ns>bad &unknown; &#xZZ; &#0;</missing:ns>",
      "  <open><span></open>",
      "</root>",
      "<extraRoot />",
      "</orphan>",
    ].join("\n");

    const res = analyzeXmlText(broken);
    const messages = res.diagnostics.map((d) => d.message);
    expect(messages.some((m) => /Duplicate attribute "id"/.test(m))).toBe(true);
    expect(messages.some((m) => /quoted attribute/i.test(m))).toBe(true);
    expect(
      messages.some((m) => /Unbound namespace prefix "missing"/.test(m)),
    ).toBe(true);
    expect(messages.some((m) => /Unknown XML entity "&unknown;"/.test(m))).toBe(
      true,
    );
    expect(messages.some((m) => /Invalid character reference/i.test(m))).toBe(
      true,
    );
    expect(messages.some((m) => /Mismatched closing tag/i.test(m))).toBe(true);
    expect(messages.some((m) => /Multiple root elements/i.test(m))).toBe(true);
    expect(messages.some((m) => /Unexpected closing tag/i.test(m))).toBe(true);

    // Unclosed comment, CDATA, PI, and unclosed tag / attribute
    const unclosedComment = analyzeXmlText("<root><!-- oops");
    expect(
      unclosedComment.diagnostics.some((d) =>
        /Unclosed XML comment/.test(d.message),
      ),
    ).toBe(true);
    expect(
      unclosedComment.diagnostics.some((d) =>
        /Unclosed tag <root>/.test(d.message),
      ),
    ).toBe(true);

    const unclosedCdata = analyzeXmlText("<root><![CDATA[never ends");
    expect(
      unclosedCdata.diagnostics.some((d) => /Unclosed CDATA/.test(d.message)),
    ).toBe(true);

    const unclosedPi = analyzeXmlText("<?xml version='1.0'");
    expect(
      unclosedPi.diagnostics.some((d) =>
        /Unclosed processing instruction/.test(d.message),
      ),
    ).toBe(true);

    const unclosedAttr = analyzeXmlText('<root attr="unterminated>');
    expect(
      unclosedAttr.diagnostics.some((d) =>
        /Unterminated attribute value/.test(d.message),
      ),
    ).toBe(true);

    // Depth cap prevents stack overflow on deeply nested untrusted input
    let deep = "";
    for (let i = 0; i < 70; i++) deep += "<a>";
    for (let i = 0; i < 70; i++) deep += "</a>";
    const deepRes = analyzeXmlText(deep);
    expect(
      deepRes.diagnostics.some((d) =>
        /Maximum XML nesting depth/.test(d.message),
      ),
    ).toBe(true);

    // Additional edge cases: unterminated entity, surrogate char ref, unbound attr prefix,
    // default xmlns, xml:lang, DOCTYPE with quotes, stray '<', unclosed start tag,
    // boolean attribute, multiline comment & CDATA folding, mismatched tag with no ancestor match
    const edgeXml = [
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">',
      "<!-- line1",
      "     line2 -->",
      '<svg xmlns="http://www.w3.org/2000/svg" xml:lang="en" bad:x="1" flag>',
      "  <![CDATA[a",
      "  b]]>",
      "  <g>text &unterm &#xD800; < 1</g>",
      "  <a></nomatch></a>",
      "  <unclosed a='1'",
    ].join("\n");
    const edgeRes = analyzeXmlText(edgeXml);
    expect(edgeRes.namespaces.get("")).toBe("http://www.w3.org/2000/svg");
    expect(edgeRes.foldingRanges.length).toBeGreaterThanOrEqual(3);
    const edgeMsgs = edgeRes.diagnostics.map((d) => d.message);
    expect(edgeMsgs.some((m) => /Unterminated XML entity/.test(m))).toBe(true);
    expect(edgeMsgs.some((m) => /Invalid character reference/.test(m))).toBe(
      true,
    );
    expect(edgeMsgs.some((m) => /Unbound namespace prefix "bad"/.test(m))).toBe(
      true,
    );
    expect(edgeMsgs.some((m) => /Unexpected '<'/.test(m))).toBe(true);
    expect(edgeMsgs.some((m) => /Unclosed start tag/.test(m))).toBe(true);
    expect(edgeMsgs.some((m) => /Mismatched closing tag/.test(m))).toBe(true);
  });

  it("formats XML preserving declarations, DOCTYPE, comments, CDATA, inline text, and indentation", () => {
    const messy =
      '<?xml version="1.0"?><!DOCTYPE svg><svg viewBox="0 0 10 10"><!-- box --><title>Icon</title><g><path d="M0 0"/><script><![CDATA[x < 1]]></script></g></svg>';
    const formatted = formatXmlText(messy, { tabSize: 2, insertSpaces: true });
    expect(formatted).toBe(
      [
        '<?xml version="1.0"?>',
        "<!DOCTYPE svg>",
        '<svg viewBox="0 0 10 10">',
        "  <!-- box -->",
        "  <title>Icon</title>",
        "  <g>",
        '    <path d="M0 0" />',
        "    <script>",
        "      <![CDATA[x < 1]]>",
        "    </script>",
        "  </g>",
        "</svg>",
      ].join("\n"),
    );

    const tabbed = formatXmlText("<a ><b/></a>", {
      tabSize: 4,
      insertSpaces: false,
    });
    expect(tabbed).toBe("<a>\n\t<b />\n</a>");

    // Default options, multiline text, single-quoted attributes, trailing text
    const formattedDefault = formatXmlText(
      "<custom a='x'>line1\nline2</custom>tail",
    );
    expect(formattedDefault).toContain("<custom a='x'>");
    expect(formattedDefault).toContain("tail");
  });

  it("registers live XML providers for diagnostics, symbols, folding, formatting, highlights, rename, hover, and completions", async () => {
    const registry = new LanguageRegistry();
    const markerService = new MarkerService();
    const features = registerXmlLanguageFeatures(registry, {
      markerService,
      owner: "xml-test",
    });

    const uri = Uri.parse("file:///scene.mtlx");
    const model = new TextModel(
      [
        '<materialx version="1.38">',
        '  <standard_surface name="mat">',
        '    <input name="roughness" value="0.2" />',
        "  </standard_surface>",
        "</materialx>",
      ].join("\n"),
      "xml",
      uri,
    );
    const attached = features.attachModel(model);
    expect(markerService.getModelMarkers({ resource: uri })).toEqual([]);

    const token = new CancellationTokenSource().token;
    const symProviders = registry.getDocumentSymbolProviders("xml");
    expect(symProviders.length).toBe(1);
    const symbols = await symProviders[0].provideDocumentSymbols(model, token);
    expect(symbols?.length).toBe(1);

    const foldProviders = registry.getFoldingRangeProviders("xml");
    const folds = await foldProviders[0].provideFoldingRanges(model, {}, token);
    expect(folds?.length).toBeGreaterThanOrEqual(2);

    const fmtProviders = registry.getDocumentFormattingEditProviders("xml");
    const edits = await fmtProviders[0].provideDocumentFormattingEdits(
      model,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits?.length).toBe(1);

    // Matching tag highlights on opening tag
    const hlProviders = registry.getDocumentHighlightProviders("xml");
    const highlights = await hlProviders[0].provideDocumentHighlights(
      model,
      new Position(2, 6),
      token,
    );
    expect(highlights?.length).toBe(2);
    expect(highlights?.[0].range.startLineNumber).toBe(2);
    expect(highlights?.[1].range.startLineNumber).toBe(4);

    // Synchronized rename of opening + closing tag
    const renameProviders = registry.getRenameProviders("xml");
    const renameEdit = await renameProviders[0].provideRenameEdits(
      model,
      new Position(4, 8),
      "open_pbr_surface",
      token,
    );
    expect(renameEdit?.edits.length).toBe(2);

    // Invalid XML tag name rejected during rename
    const badRename = await renameProviders[0].provideRenameEdits(
      model,
      new Position(2, 6),
      "123 bad",
      token,
    );
    expect(badRename).toBeNull();

    // Hover docs for MaterialX / SVG / Collada tags, unknown tag, and miss
    const hoverProviders = registry.getHoverProviders("xml");
    const hover = await hoverProviders[0].provideHover(
      model,
      new Position(2, 6),
      token,
    );
    expect(hover?.contents[0]?.value).toContain("standard_surface");
    expect(
      await hoverProviders[0].provideHover(model, new Position(1, 1), token),
    ).toBeNull();
    const customModel = new TextModel("<customTag />", "xml");
    const customHover = await hoverProviders[0].provideHover(
      customModel,
      new Position(1, 4),
      token,
    );
    expect(customHover?.contents[0]?.value).toContain("XML element");
    const selfCloseHl = await hlProviders[0].provideDocumentHighlights(
      customModel,
      new Position(1, 4),
      token,
    );
    expect(selfCloseHl?.length).toBe(1);
    const selfCloseRename = await renameProviders[0].provideRenameEdits(
      customModel,
      new Position(1, 4),
      "renamedTag",
      token,
    );
    expect(selfCloseRename?.edits.length).toBe(1);
    expect(
      await hlProviders[0].provideDocumentHighlights(
        customModel,
        new Position(1, 12),
        token,
      ),
    ).toBeNull();
    expect(
      await renameProviders[0].provideRenameEdits(
        customModel,
        new Position(1, 12),
        "ok",
        token,
      ),
    ).toBeNull();

    // Completions: closing tag, element tag, attribute names, and plain text
    const compProviders = registry.getCompletionItemProviders("xml");
    const closeModel = new TextModel("<svg>\n  </", "xml");
    const closeList = await compProviders[0].provideCompletionItems(
      closeModel,
      new Position(2, 5),
      { triggerKind: 1, triggerCharacter: "/" },
      token,
    );
    expect(closeList?.suggestions.some((s) => s.label === "svg")).toBe(true);

    const tagModel = new TextModel("<svg>\n  <pa", "xml");
    const tagList = await compProviders[0].provideCompletionItems(
      tagModel,
      new Position(2, 6),
      { triggerKind: 0 },
      token,
    );
    expect(tagList?.suggestions.some((s) => s.label === "path")).toBe(true);

    const attrModel = new TextModel("<svg view", "xml");
    const attrList = await compProviders[0].provideCompletionItems(
      attrModel,
      new Position(1, 10),
      { triggerKind: 0 },
      token,
    );
    expect(attrList?.suggestions.some((s) => s.label === "viewBox")).toBe(true);

    const plainList = await compProviders[0].provideCompletionItems(
      customModel,
      new Position(1, 13),
      { triggerKind: 0 },
      token,
    );
    expect(plainList?.suggestions).toEqual([]);

    // Live model edit updates diagnostics
    model.setValue("<materialx><broken></materialx>");
    expect(
      markerService.getModelMarkers({ resource: uri }).length,
    ).toBeGreaterThan(0);

    attached.dispose();
    attached.dispose();
    expect(markerService.getModelMarkers({ resource: uri })).toEqual([]);
    model.dispose();
    customModel.dispose();
    closeModel.dispose();
    tagModel.dispose();
    attrModel.dispose();
    features.dispose();
    features.dispose();
  });
});

describe("EditorOutlineModel", () => {
  it("cancels superseded outline requests and discards refreshes after disposal", async () => {
    const registry = new LanguageRegistry();
    const outline = new EditorOutlineModel();
    const first = new TextModel("<first/>", "xml");
    const second = new TextModel("<second/>", "xml");
    const requests: Array<{ complete: () => void; cancelled: () => boolean }> =
      [];
    registry.registerDocumentSymbolProvider("xml", {
      provideDocumentSymbols(model, token) {
        return new Promise((resolve) => {
          requests.push({
            complete: () => resolve(analyzeXmlText(model.getValue()).symbols),
            cancelled: () => token.isCancellationRequested,
          });
        });
      },
    });
    const older = outline.refresh(first, registry);
    const newer = outline.refresh(second, registry);
    requests[1].complete();
    await newer;
    requests[0].complete();
    await older;
    expect(outline.getSymbols()[0]?.name).toBe("second");
    expect(requests[0].cancelled()).toBe(true);
    const pending = outline.refresh(first, registry);
    outline.dispose();
    requests[2].complete();
    await pending;
    expect(outline.getSymbols()[0]?.name).toBe("second");
    expect(requests[2].cancelled()).toBe(true);
    first.dispose();
    second.dispose();
  });

  it("maintains outline selection and collapse across same-name insertions and prunes removed IDs", () => {
    const outline = new EditorOutlineModel();
    const symbols = (items: string) =>
      analyzeXmlText("<r>" + items + "</r>").symbols;
    outline.setSymbols(symbols('<item id="a"/><item id="b"><child/></item>'));
    const id = outline.getVisibleNodes()[2].id;
    outline.selectNode(id);
    outline.collapse(id);
    outline.setSymbols(
      symbols('<item id="new"/><item id="a"/><item id="b"><child/></item>'),
    );
    expect(
      outline.getVisibleNodes().find((item) => item.selected)?.symbol.detail,
    ).toBe('id="b"');
    expect(
      outline.getVisibleNodes().find((item) => item.selected)?.expanded,
    ).toBe(false);
    outline.setSymbols(symbols('<item id="new"/><item id="a"/>'));
    expect(outline.getSelectedNodeId()).toBeNull();
    expect(outline.isCollapsed(id)).toBe(false);
  });

  it("flattens large outlines without passing descendants as function arguments", () => {
    const outline = new EditorOutlineModel();
    const [root] = analyzeXmlText("<root/>").symbols;
    const [child] = analyzeXmlText("<child/>").symbols;
    const children = Array.from({ length: 200_000 }, () => child);
    // The list must be too long for the arguments of one call, or the test proves nothing.
    expect(() => [].push(...(children as never[]))).toThrow(RangeError);
    outline.setSymbols([{ ...root, children }]);
    outline.setFilter("child");
    const visible = outline.getVisibleNodes();
    expect(visible).toHaveLength(200_001);
    expect(visible[0].symbol.name).toBe("root");
    expect(visible.at(-1)?.depth).toBe(1);
  }, 15_000);

  it("builds, sorts, filters, expands/collapses, and tracks breadcrumb paths from live document symbols", async () => {
    const registry = new LanguageRegistry();
    const xmlFeatures = registerXmlLanguageFeatures(registry);
    const model = new TextModel(
      [
        '<COLLADA version="1.4.1">',
        '  <library_geometries id="geos">',
        '    <geometry id="cube" name="CubeMesh" />',
        '    <geometry id="alpha" name="AlphaMesh" />',
        "  </library_geometries>",
        '  <asset id="meta" />',
        "</COLLADA>",
      ].join("\n"),
      "xml",
    );

    const outline = new EditorOutlineModel();
    const reasons: string[] = [];
    const sub = outline.onDidChange((e) => reasons.push(e.reason));

    const loaded = await outline.refresh(model, registry);
    expect(loaded.length).toBe(1);
    expect(reasons).toContain("symbols");

    // Visible nodes in position order
    const visiblePos = outline.getVisibleNodes();
    expect(visiblePos.map((n) => n.symbol.name)).toEqual([
      "COLLADA",
      "library_geometries",
      "geometry",
      "geometry",
      "asset",
    ]);

    // Active breadcrumb path at line 3 (inside COLLADA -> library_geometries -> geometry#cube)
    outline.setActivePosition(new Position(3, 10));
    const crumbs = outline.getBreadcrumbPath();
    expect(crumbs.map((s) => s.name)).toEqual([
      "COLLADA",
      "library_geometries",
      "geometry",
    ]);
    expect(outline.getActiveItem()?.symbol.detail).toContain('id="cube"');

    // Sort by name puts asset before library_geometries
    outline.setSortMode("name");
    const visibleByName = outline.getVisibleNodes();
    expect(visibleByName[1].symbol.name).toBe("asset");
    expect(visibleByName[2].symbol.name).toBe("library_geometries");

    // Sort by kind & collapse/expand
    outline.setSortMode("kind");
    const libId = visiblePos[1].id;
    outline.collapse(libId);
    expect(
      outline.getVisibleNodes().some((n) => n.symbol.name === "geometry"),
    ).toBe(false);
    outline.toggle(libId);
    expect(
      outline.getVisibleNodes().some((n) => n.symbol.name === "geometry"),
    ).toBe(true);
    outline.collapseAll();
    expect(outline.getVisibleNodes().length).toBe(1);
    outline.expandAll();
    expect(outline.getVisibleNodes().length).toBe(5);

    // Filter preserves ancestor path for matching descendants
    outline.setFilter("cube");
    const filtered = outline.getVisibleNodes();
    expect(filtered.map((n) => n.symbol.name)).toEqual([
      "COLLADA",
      "library_geometries",
      "geometry",
    ]);
    expect(filtered[2].matched).toBe(true);
    expect(filtered[0].matched).toBe(false);

    // Kind filter
    outline.setFilter("");
    outline.setKindFilter([SymbolKind.Function]);
    expect(outline.getVisibleNodes()).toEqual([]);
    outline.setKindFilter(null);
    expect(outline.getVisibleNodes().length).toBe(5);

    // Select node returns its selectionRange
    const targetRange = outline.selectNode(visiblePos[2].id);
    expect(targetRange?.startLineNumber).toBe(3);
    expect(outline.getSelectedNodeId()).toBe(visiblePos[2].id);
    expect(outline.selectNode("nonexistent")).toBeNull();

    // Check getters, fuzzy subsequence filter, no-op branches, null active pos, stale selection reset
    expect(outline.sortMode).toBe("kind");
    outline.setSortMode("kind");
    expect(outline.filter).toBe("");
    outline.setFilter("");
    expect(outline.kindFilter).toBeNull();
    expect(outline.getSymbols().length).toBe(1);
    expect(outline.isCollapsed(libId)).toBe(false);
    outline.expand(libId);
    outline.collapse("missing-id");
    outline.expandAll();
    outline.collapseAll();
    outline.collapseAll();
    outline.expandAll();
    outline.setFilter("cbms");
    expect(outline.getVisibleNodes().some((n) => n.matched)).toBe(true);
    outline.setActivePosition(null);
    expect(outline.getBreadcrumbPath()).toEqual([]);
    expect(outline.getActiveItem()).toBeNull();
    outline.setSymbols([]);
    expect(outline.getSelectedNodeId()).toBeNull();

    sub.dispose();
    outline.dispose();
    outline.dispose();
    outline.setFilter("after-dispose");
    model.dispose();
    xmlFeatures.dispose();
  });
});

describe("Unified diff parser, formatter, and DiffReviewSession", () => {
  it("rejects truncated and overlong unified diff hunks", () => {
    const header = "--- a/f\n+++ b/f\n";
    for (const body of [
      "@@ -1,2 +1,1 @@\n-a\n+x\n",
      "@@ -1 +1 @@\n-a\n+x\n+y\n",
      "@@ -1 +1,2 @@\n-a\n-b\n+x\n+y\n",
    ]) {
      expect(() => parseUnifiedDiff(header + body)).toThrow(/hunk.*count/i);
    }
  });

  it("checks the original newline precondition on changed and context lines", () => {
    const session = DiffReviewSession.fromUnifiedDiff(
      "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n",
    );
    session.acceptAll();
    expect(session.applyAcceptedHunks("f", "a")).toBe("b\n");
    expect(() => session.applyAcceptedHunks("f", "a\n")).toThrow(
      DiffPatchConflictError,
    );
    const inverse = DiffReviewSession.fromUnifiedDiff(
      "--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n-a\n+b\n end\n",
    );
    inverse.acceptAll();
    expect(() => inverse.applyAcceptedHunks("f", "a\nend")).toThrow(
      DiffPatchConflictError,
    );
  });

  it("round-trips Git rename-only headers and C-quoted paths", () => {
    const patch = [
      'diff --git a/a "b/my\\tfile"',
      "similarity index 100%",
      "rename from a",
      'rename to "my\\tfile"',
      "",
    ].join("\n");
    const files = parseUnifiedDiff(patch);
    expect(files).toEqual([
      {
        oldPath: "a",
        newPath: "my\tfile",
        path: "my\tfile",
        status: "renamed",
        hunks: [],
        additions: 0,
        deletions: 0,
      },
    ]);
    expect(formatUnifiedDiff(files)).toContain('rename to "my\\tfile"');
    expect(parseUnifiedDiff(formatUnifiedDiff(files))).toEqual(files);
    const modified = parseUnifiedDiff(
      '--- "a/\\303\\251"\n+++ "b/\\303\\251"\n@@ -1 +1 @@\n-a\n+b\n',
    );
    expect(modified[0].path).toBe("é");
    expect(parseUnifiedDiff(formatUnifiedDiff(modified))).toEqual(modified);
  });

  it("applies edits around large unchanged ranges", () => {
    const unchanged = "line\n".repeat(800_000);
    const session = DiffReviewSession.fromUnifiedDiff(
      "--- a/f\n+++ b/f\n@@ -800001 +800001 @@\n-a\n+b\n",
    );
    session.acceptAll();
    const result = session.applyAcceptedHunks(
      "f",
      unchanged + "a\n" + unchanged,
    );
    expect(result === unchanged + "b\n" + unchanged).toBe(true);
  }, 15_000);

  it("rejects invalid unified diff context sizes", () => {
    for (const contextLines of [NaN, Infinity, -1, 1.5]) {
      expect(() =>
        createUnifiedDiffFromText("f", "f", "old\n", "new\n", { contextLines }),
      ).toThrow(RangeError);
    }
  });

  it("creates, formats, and round-trip parses unified diffs with multi-hunk changes", () => {
    const original = [
      "line 1",
      "line 2",
      "line 3",
      "line 4",
      "line 5",
      "line 6",
      "line 7",
      "line 8",
      "line 9",
      "line 10",
    ].join("\n");
    const modified = [
      "line 1",
      "line TWO",
      "line 3",
      "line 4",
      "line 5",
      "line 6",
      "line 7",
      "line 8",
      "line NINE",
      "line 10",
      "line 11",
    ].join("\n");

    const file = createUnifiedDiffFromText(
      "src/app.ts",
      "src/app.ts",
      original,
      modified,
      { contextLines: 1 },
    );
    expect(file.hunks.length).toBe(2);
    // "line 10" gains a newline, so it is deleted and added again.
    expect(file.additions).toBe(4);
    expect(file.deletions).toBe(3);

    const patchText = formatUnifiedDiff([file]);
    expect(patchText).toContain("--- a/src/app.ts");
    expect(patchText).toContain("+++ b/src/app.ts");
    expect(patchText).toContain("@@ -1,3 +1,3 @@");

    const reparsed = parseUnifiedDiff(patchText);
    expect(reparsed.length).toBe(1);
    expect(reparsed[0].hunks.length).toBe(2);
    expect(reparsed[0].additions).toBe(4);
    expect(reparsed[0].deletions).toBe(3);
    expect(reparsed).toEqual([file]);

    // Identical files produce zero hunks
    const empty = createUnifiedDiffFromText("a.ts", "a.ts", "same\n", "same\n");
    expect(empty.hunks).toEqual([]);

    // Pure insertion, pure deletion, renamed status, and merged overlapping context windows
    const pureIns = createUnifiedDiffFromText(
      "a.ts",
      "b.ts",
      "one\nthree",
      "one\ntwo\nthree",
    );
    expect(pureIns.status).toBe("renamed");
    expect(pureIns.additions).toBe(1);
    const pureDel = createUnifiedDiffFromText(
      "a.ts",
      "a.ts",
      "one\ntwo\nthree",
      "one\nthree",
    );
    expect(pureDel.deletions).toBe(1);
    const merged = createUnifiedDiffFromText(
      "a.ts",
      "a.ts",
      "a\nb\nc\nd\ne",
      "A\nb\nc\nD\ne",
      { contextLines: 2 },
    );
    expect(merged.hunks.length).toBe(1);
  });

  it("manages hunk accept/reject/reset, partial hunk application, comment threads, and navigation", () => {
    const original = [
      "alpha",
      "beta",
      "gamma",
      "delta",
      "epsilon",
      "zeta",
      "eta",
      "theta",
    ].join("\n");
    const modified = [
      "ALPHA",
      "beta",
      "gamma",
      "delta",
      "epsilon",
      "zeta",
      "ETA",
      "theta",
    ].join("\n");

    const file = createUnifiedDiffFromText(
      "scene.ts",
      "scene.ts",
      original,
      modified,
      { contextLines: 1 },
    );
    const session = new DiffReviewSession([file]);
    const events: string[] = [];
    const sub = session.onDidChange((e) => events.push(e.reason));

    expect(session.getSummary()).toEqual({
      totalFiles: 1,
      totalHunks: 2,
      acceptedHunks: 0,
      rejectedHunks: 0,
      pendingHunks: 2,
      additions: 2,
      deletions: 2,
      openThreads: 0,
      resolvedThreads: 0,
    });

    const firstPending = session.nextPendingHunk();
    expect(firstPending?.hunkIndex).toBe(0);
    const nextPending = session.nextPendingHunk(firstPending?.id);
    expect(nextPending?.hunkIndex).toBe(1);
    const prevPending = session.previousPendingHunk(nextPending?.id);
    expect(prevPending?.hunkIndex).toBe(0);

    // Accept ONLY hunk 0, reject hunk 1 -> selective patch application
    session.acceptHunk(firstPending!.id);
    session.rejectHunk(nextPending!.id);
    expect(session.getHunkStatus(firstPending!.id)).toBe("accepted");
    expect(session.getHunkStatus(nextPending!.id)).toBe("rejected");
    expect(session.nextPendingHunk()).toBeNull();

    const partiallyPatched = session.applyAcceptedHunks("scene.ts", original);
    expect(partiallyPatched).toBe(
      [
        "ALPHA",
        "beta",
        "gamma",
        "delta",
        "epsilon",
        "zeta",
        "eta",
        "theta",
      ].join("\n"),
    );

    // Accept all applies both hunks -> matches modified exactly
    session.acceptAll();
    expect(session.applyAcceptedHunks("scene.ts", original)).toBe(modified);

    // Reset and file-level reject/accept
    session.resetHunk(firstPending!.id);
    expect(session.getHunkStatus(firstPending!.id)).toBe("pending");
    session.rejectFile("scene.ts");
    expect(session.getSummary().rejectedHunks).toBe(2);
    session.acceptFile("scene.ts");
    expect(session.getSummary().acceptedHunks).toBe(2);
    session.resetAll();
    expect(session.getSummary().pendingHunks).toBe(2);

    // Inline review comment threads
    const thread = session.addCommentThread(
      "scene.ts",
      1,
      "modified",
      "alice",
      "Should this be uppercase?",
    );
    expect(session.getSummary().openThreads).toBe(1);
    session.replyToThread(thread.id, "bob", "Yes, matches constant naming.");
    expect(
      session.getThreads({ filePath: "scene.ts" })[0].comments.length,
    ).toBe(2);
    session.resolveThread(thread.id);
    expect(session.getSummary().resolvedThreads).toBe(1);
    expect(session.getThreads({ resolved: false })).toEqual([]);
    session.reopenThread(thread.id);
    expect(session.getSummary().openThreads).toBe(1);
    expect(session.deleteThread(thread.id)).toBe(true);
    expect(session.deleteThread("missing")).toBe(false);

    // Parses new-file and deleted-file git patches cleanly
    const rawGitPatch = [
      "diff --git a/old.txt b/old.txt",
      "deleted file mode 100644",
      "--- a/old.txt",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-gone 1",
      "-gone 2",
      "\\ No newline at end of file",
      "diff --git a/new.txt b/new.txt",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/new.txt",
      "@@ -0,0 +1,2 @@",
      "+hello",
      "+world",
      "\\ No newline at end of file",
    ].join("\n");
    const parsed = parseUnifiedDiff(rawGitPatch);
    expect(parsed.length).toBe(2);
    expect(parsed[0].status).toBe("deleted");
    expect(parsed[1].status).toBe("added");
    const fromPatch = DiffReviewSession.fromUnifiedDiff(rawGitPatch);
    expect(fromPatch.getFiles().length).toBe(2);
    fromPatch.acceptFile("new.txt");
    expect(fromPatch.applyAcceptedHunks("new.txt", "")).toBe("hello\nworld");
    fromPatch.acceptFile("old.txt");
    expect(fromPatch.applyAcceptedHunks("old.txt", "gone 1\ngone 2")).toBe("");
    const formattedGit = formatUnifiedDiff(parsed);
    expect(formattedGit).toContain("\\ No newline at end of file");

    // Edge branches: empty session, unknown IDs, duplicate state transitions, explicit timestamps
    const emptySession = new DiffReviewSession([]);
    expect(emptySession.nextPendingHunk()).toBeNull();
    expect(emptySession.previousPendingHunk()).toBeNull();
    expect(emptySession.getHunkStatus("nope")).toBe("pending");
    expect(emptySession.applyAcceptedHunks("nope", "orig")).toBe("orig");
    expect(session.applyAcceptedHunks("scene.ts", original)).toBe(original);
    session.acceptHunk("unknown-hunk");
    session.acceptHunk(firstPending!.id);
    session.acceptHunk(firstPending!.id);
    expect(session.replyToThread("missing", "bob", "hi")).toBeNull();
    const t2 = session.addCommentThread(
      "scene.ts",
      2,
      "original",
      "alice",
      "check",
      1000,
    );
    expect(t2.comments[0].createdAt).toBe(1000);
    expect(session.reopenThread(t2.id)).toBe(false);
    expect(session.resolveThread(t2.id)).toBe(true);
    expect(session.resolveThread(t2.id)).toBe(false);
    expect(session.getThreads({ filePath: "other.ts" })).toEqual([]);
    expect(session.previousPendingHunk()).not.toBeNull();
    expect(session.previousPendingHunk(firstPending!.id)).not.toBeNull();

    expect(events.length).toBeGreaterThan(5);
    sub.dispose();
    session.dispose();
    session.dispose();
    session.resetAll();
    fromPatch.dispose();
    emptySession.dispose();
  });

  it("writes and applies trailing newline changes as standard patches", () => {
    const patch = (from: string, to: string): string =>
      formatUnifiedDiff([createUnifiedDiffFromText("f", "f", from, to)]);
    expect(patch("a\n", "a")).toBe(
      "--- a/f\n+++ b/f\n@@ -1,1 +1,1 @@\n-a\n+a\n\\ No newline at end of file\n",
    );
    expect(patch("", "a\n")).toBe("--- a/f\n+++ b/f\n@@ -0,0 +1,1 @@\n+a\n");

    const texts = ["", "a", "a\n", "\n", "a\nb", "a\nb\n", "a\n\n", "b\na\n"];
    for (const from of texts) {
      for (const to of texts) {
        for (const contextLines of [0, 1, 3]) {
          const file = createUnifiedDiffFromText("f", "f", from, to, {
            contextLines,
          });
          const session = DiffReviewSession.fromUnifiedDiff(
            formatUnifiedDiff([file]),
          );
          session.acceptAll();
          expect(
            session.applyAcceptedHunks("f", from),
            JSON.stringify({ from, to, contextLines }),
          ).toBe(to);
          session.dispose();
        }
      }
    }
  });

  it("places hunks without context after the right line", () => {
    const from = "1\n2\n3\n4\n5\n";
    const to = "1\n2\nnew\n3\n5\n";
    const file = createUnifiedDiffFromText("f", "f", from, to, {
      contextLines: 0,
    });
    expect(
      file.hunks.map((h) => [h.oldStart, h.oldCount, h.newStart, h.newCount]),
    ).toEqual([
      [2, 0, 3, 1],
      [4, 1, 4, 0],
    ]);
    const session = new DiffReviewSession([file]);
    session.acceptHunk("f#0");
    expect(session.applyAcceptedHunks("f", from)).toBe("1\n2\nnew\n3\n4\n5\n");
    session.dispose();
  });

  it("keeps CRLF line endings", () => {
    const from = "a\r\nb\r\nc\r\n";
    const file = createUnifiedDiffFromText("f", "f", from, "a\nB\nc\n");
    expect([file.additions, file.deletions]).toEqual([1, 1]);
    const session = new DiffReviewSession([file]);
    session.acceptAll();
    expect(session.applyAcceptedHunks("f", from)).toBe("a\r\nB\r\nc\r\n");
    session.dispose();
  });

  it("parses timestamps, header-like content and stripped blank context", () => {
    const [file, second] = parseUnifiedDiff(
      [
        "--- a/query.sql\t2026-01-01 00:00:00.000 +0000",
        "+++ b/query.sql\t2026-01-02 00:00:00.000 +0000",
        "@@ -1,3 +1,3 @@",
        "--- old comment",
        "+++ new",
        "",
        " select 1;",
        "--- a/other.sql",
        "+++ b/other.sql",
        "@@ -1 +1 @@",
        "-x",
        "+y",
        "",
      ].join("\n"),
    );
    expect([file.path, file.status, file.hunks[0].id]).toEqual([
      "query.sql",
      "modified",
      "query.sql#0",
    ]);
    expect(file.hunks[0].lines.map((l) => [l.kind, l.text])).toEqual([
      ["delete", "-- old comment"],
      ["add", "++ new"],
      ["context", ""],
      ["context", "select 1;"],
    ]);
    expect([second.path, second.additions, second.deletions]).toEqual([
      "other.sql",
      1,
      1,
    ]);
  });

  it("rejects accepted hunks that no longer match", () => {
    const from = "a\nb\nc\nd\n";
    const session = new DiffReviewSession([
      createUnifiedDiffFromText("f", "f", from, "a\nB\nc\nd\n", {
        contextLines: 1,
      }),
    ]);
    // A hunk that is not accepted is not checked.
    expect(session.applyAcceptedHunks("f", "other\n")).toBe("other\n");
    session.acceptAll();
    for (const [text, line] of [
      ["a\nchanged\nc\nd\n", 2],
      ["new\na\nb\nc\nd\n", 1],
      ["a\nb\n", 3],
    ] as const) {
      expect(() => session.applyAcceptedHunks("f", text)).toThrow(
        expect.objectContaining({
          name: "DiffPatchConflictError",
          hunkId: "f#0",
          lineNumber: line,
        }),
      );
    }

    const insertion = DiffReviewSession.fromUnifiedDiff(
      "--- a/f\n+++ b/f\n@@ -9,0 +10,1 @@\n+x\n",
    );
    insertion.acceptAll();
    expect(() => insertion.applyAcceptedHunks("f", from)).toThrow(
      DiffPatchConflictError,
    );
    session.dispose();
    insertion.dispose();
  });

  it("wraps backwards from the last hunk for an unknown anchor", () => {
    const lines = Array.from({ length: 9 }, (_, i) => `${i}\n`);
    const changed = lines.map((l, i) => (i % 4 === 0 ? `x${l}` : l));
    const session = new DiffReviewSession([
      createUnifiedDiffFromText("f", "f", lines.join(""), changed.join(""), {
        contextLines: 0,
      }),
    ]);
    expect(session.previousPendingHunk("missing")?.hunkIndex).toBe(2);
    expect(session.previousPendingHunk()?.hunkIndex).toBe(2);
    expect(session.previousPendingHunk("f#2")?.hunkIndex).toBe(1);
    session.dispose();
  });
});

describe("XML attribute completion across lines", () => {
  async function labels(marked: string): Promise<unknown[]> {
    const offset = marked.indexOf("|");
    const model = new TextModel(marked.replace("|", ""), "xml");
    const registry = new LanguageRegistry();
    registerXmlLanguageFeatures(registry);
    const [provider] = registry.getCompletionItemProviders("xml");
    const list = await provider.provideCompletionItems(
      model,
      model.getPositionAt(offset),
      { triggerKind: 0 },
      { isCancellationRequested: false } as never,
    );
    return (list?.suggestions ?? []).map((s) => s.label);
  }

  it("suggests attributes on a later line of a start tag", async () => {
    for (const text of [
      "<svg\n  view|",
      "<svg\nview|",
      '<svg a="x>y"\n  view|',
    ]) {
      expect(await labels(text)).toContain("viewBox");
    }
  });

  it("suggests none in a value, a comment or after the tag", async () => {
    for (const text of [
      '<svg a="x\n  view|',
      "<!-- <svg\n  view|",
      "<svg\n>  view|",
      "<![CDATA[<svg\n  view|",
    ]) {
      expect(await labels(text)).toEqual([]);
    }
  });
});
