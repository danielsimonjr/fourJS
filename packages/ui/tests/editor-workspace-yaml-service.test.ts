import { describe, expect, it } from "vitest";

import {
  CompletionTriggerKind,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  ModelRegistry,
  Position,
  Range,
  SymbolKind,
  Uri,
  YAML_LANGUAGE_CONFIGURATION,
  YAML_MONARCH_LANGUAGE,
  analyzeYamlText,
  collectWorkspaceProblems,
  formatYamlText,
  matchUriGlob,
  queryWorkspaceSymbols,
  registerMarkdownLanguageFeatures,
  registerYamlLanguage,
  registerYamlLanguageFeatures,
  replaceInWorkspace,
  searchWorkspace,
} from "../src/editor/index.js";

describe("WorkspaceService (multi-model search, replace, symbols, and problems)", () => {
  it("matches URI globs and searches/replaces across registered models deterministically", () => {
    expect(matchUriGlob("file:///src/app.ts", "**/*.ts")).toBe(true);
    expect(matchUriGlob("file:///src/app.ts", "**/*.yaml")).toBe(false);
    expect(matchUriGlob("file:///src/a1.ts", "**/a?.ts")).toBe(true);
    expect(matchUriGlob("file:///src/a12.ts", "**/a?.ts")).toBe(false);
    expect(matchUriGlob("file:///src/app.ts", "")).toBe(false);
    expect(matchUriGlob("file:///src/app.ts", "file://**/*.ts")).toBe(true);
    expect(
      matchUriGlob(Uri.parse("file:///src/(v1)/app.ts"), "/src/(v1)/*.ts"),
    ).toBe(true);
    expect(matchUriGlob("src\\nested\\file.ts", "src/**")).toBe(true);

    const models = new ModelRegistry();
    const mA = models.createModel(
      "const speed = 10;\nconst maxSpeed = speed * 2;\n",
      "typescript",
      Uri.parse("file:///project/src/motion.ts"),
    );
    const mB = models.createModel(
      "speed: 10\nspeedLimit: 20\n",
      "yaml",
      Uri.parse("file:///project/config/scene.yaml"),
    );
    const mC = models.createModel(
      "ignored speed text",
      "plaintext",
      Uri.parse("file:///project/dist/out.txt"),
    );
    const mD = models.createModel(
      "no matches here",
      "plaintext",
      Uri.parse("file:///project/src/readme.txt"),
    );

    // Empty query returns empty
    const empty = searchWorkspace("", { modelRegistry: models });
    expect(empty.totalMatches).toBe(0);
    expect(empty.files).toHaveLength(0);

    // Whole-word case-sensitive search excluding dist/**
    const res = searchWorkspace("speed", {
      modelRegistry: models,
      matchWholeWord: true,
      matchCase: true,
      exclude: ["**/dist/**"],
    });
    expect(res.totalMatches).toBe(3);
    expect(res.truncated).toBe(false);
    expect(res.files.map((f) => f.uri.toString())).toEqual([
      "file:///project/config/scene.yaml",
      "file:///project/src/motion.ts",
    ]);
    expect(res.files[1]?.matches[0]?.preview).toContain("const speed = 10;");

    // Include filter + maxResults truncation within a single file
    const capped = searchWorkspace("speed", {
      modelRegistry: models,
      include: ["**/*.ts"],
      maxResults: 1,
    });
    expect(capped.totalMatches).toBe(1);
    expect(capped.truncated).toBe(true);

    // Cross-file maxResults truncation (exact limit hit on file 1, probe detects match in file 2)
    const crossCapped = searchWorkspace("speed", {
      modelRegistry: models,
      matchWholeWord: true,
      matchCase: true,
      exclude: ["**/dist/**"],
      maxResults: 1,
    });
    expect(crossCapped.totalMatches).toBe(1);
    expect(crossCapped.truncated).toBe(true);

    // Exact match count without further matches is not truncated
    const exactFit = searchWorkspace("speed", {
      modelRegistry: models,
      matchWholeWord: true,
      matchCase: true,
      exclude: ["**/dist/**"],
      maxResults: 3,
    });
    expect(exactFit.totalMatches).toBe(3);
    expect(exactFit.truncated).toBe(false);

    // Regex search & invalid regex guard
    const rx = searchWorkspace("speed\\w*", {
      modelRegistry: models,
      isRegex: true,
      include: ["**/*.yaml"],
    });
    expect(rx.totalMatches).toBe(2);
    const badRx = searchWorkspace("[unclosed", {
      modelRegistry: models,
      isRegex: true,
    });
    expect(badRx.totalMatches).toBe(0);

    // Bulk replace across filtered models (supports undo on each model)
    const rep = replaceInWorkspace("speed", "velocity", {
      modelRegistry: models,
      matchWholeWord: true,
      matchCase: true,
      include: ["**/*.ts"],
    });
    expect(rep.replacedCount).toBe(2);
    expect(rep.filesModified).toBe(1);
    expect(mA.getValue()).toBe(
      "const velocity = 10;\nconst maxSpeed = velocity * 2;\n",
    );
    expect(mB.getValue()).toContain("speed: 10");
    expect(mC.getValue()).toBe("ignored speed text");
    expect(mD.getValue()).toBe("no matches here");

    // Empty & invalid regex replacements are no-ops
    expect(
      replaceInWorkspace("", "x", { modelRegistry: models }).replacedCount,
    ).toBe(0);
    expect(
      replaceInWorkspace("[unclosed", "x", {
        modelRegistry: models,
        isRegex: true,
      }).replacedCount,
    ).toBe(0);

    // Undo restores original model text
    mA.undo();
    expect(mA.getValue()).toContain("const speed = 10;");

    // Regex capture-group replacement
    const rxRep = replaceInWorkspace("(speed)(\\w*)", "fast_$1$2", {
      modelRegistry: models,
      isRegex: true,
      include: ["**/*.yaml"],
    });
    expect(rxRep.replacedCount).toBe(2);
    expect(mB.getValue()).toBe("fast_speed: 10\nfast_speedLimit: 20\n");
    mB.undo();

    // Preserve-case literal replacement
    const mCase = models.createModel(
      "Speed SPEED speed",
      "plaintext",
      Uri.parse("file:///project/src/case.txt"),
    );
    const caseRep = replaceInWorkspace("speed", "rate", {
      modelRegistry: models,
      preserveCase: true,
      include: ["**/case.txt"],
    });
    expect(caseRep.replacedCount).toBe(3);
    expect(mCase.getValue()).toBe("Rate RATE rate");

    models.disposeAll();
  });

  it("queries workspace symbols across models with fuzzy ranking and aggregates workspace problems", async () => {
    const models = new ModelRegistry();
    const registry = new LanguageRegistry();
    const markers = new MarkerService();

    const mdHandle = registerMarkdownLanguageFeatures(registry, {
      markerService: markers,
    });
    const yamlHandle = registerYamlLanguageFeatures(registry, {
      markerService: markers,
    });

    const mMd = models.createModel(
      "# Scene Setup\n## Camera Rig\nBroken [ref][missing]\n",
      "markdown",
      Uri.parse("file:///docs/guide.md"),
    );
    const mYaml = models.createModel(
      "scene:\n  camera:\n    fov: 60\n  target: *missingAnchor\n",
      "yaml",
      Uri.parse("file:///config/camera.yaml"),
    );
    const mPlain = models.createModel(
      "plain notes",
      "plaintext",
      Uri.parse("file:///docs/notes.txt"),
    );

    const d1 = mdHandle.attachModel(mMd);
    const d2 = yamlHandle.attachModel(mYaml);

    // Add Info and Hint markers to test all severity buckets and glob filters
    markers.setModelMarkers(mPlain, "custom-linter", [
      {
        severity: MarkerSeverity.Info,
        message: "Info note",
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 5,
      },
      {
        severity: MarkerSeverity.Hint,
        message: "Hint note",
        startLineNumber: 1,
        startColumn: 6,
        endLineNumber: 1,
        endColumn: 10,
      },
    ]);

    // Query all symbols (empty query)
    const allSymbols = await queryWorkspaceSymbols("", {
      modelRegistry: models,
      languageRegistry: registry,
    });
    expect(allSymbols.length).toBeGreaterThanOrEqual(5);
    expect(
      allSymbols.some(
        (s) => s.name === "Camera Rig" && s.containerName === "Scene Setup",
      ),
    ).toBe(true);
    expect(
      allSymbols.some((s) => s.name === "fov" && s.containerName === "camera"),
    ).toBe(true);

    // Exact match ranks highest
    const exactFov = await queryWorkspaceSymbols("fov", {
      modelRegistry: models,
      languageRegistry: registry,
    });
    expect(exactFov[0]?.name).toBe("fov");
    expect(exactFov[0]?.score).toBe(100);

    // Ranked query matches prefix/substring/subsequence
    const camSymbols = await queryWorkspaceSymbols("cam", {
      modelRegistry: models,
      languageRegistry: registry,
      maxResults: 3,
    });
    expect(camSymbols.length).toBeGreaterThanOrEqual(2);
    expect(camSymbols[0]?.name.toLowerCase()).toContain("cam");

    // Word-boundary substring match ("rig" in "Camera Rig") and subsequence match ("crg")
    const rigSymbols = await queryWorkspaceSymbols("rig", {
      modelRegistry: models,
      languageRegistry: registry,
    });
    expect(rigSymbols[0]?.name).toBe("Camera Rig");
    const subseq = await queryWorkspaceSymbols("crg", {
      modelRegistry: models,
      languageRegistry: registry,
    });
    expect(subseq.some((s) => s.name === "Camera Rig")).toBe(true);

    // Non-matching query
    const none = await queryWorkspaceSymbols("zzzznotfound", {
      modelRegistry: models,
      languageRegistry: registry,
    });
    expect(none).toHaveLength(0);

    // Collect workspace problems across models (excluding notes.txt for first check)
    const allProblems = collectWorkspaceProblems({
      markerService: markers,
      exclude: ["**/*.txt"],
    });
    expect(allProblems.total).toBeGreaterThanOrEqual(2);
    expect(allProblems.errors).toBeGreaterThanOrEqual(1);
    expect(allProblems.warnings).toBeGreaterThanOrEqual(1);
    expect(allProblems.files).toHaveLength(2);

    // Collect all severities including Info and Hint
    const everything = collectWorkspaceProblems({ markerService: markers });
    expect(everything.infos).toBe(1);
    expect(everything.hints).toBe(1);
    expect(everything.files).toHaveLength(3);

    // Filter by minimum severity (errors only) and owner
    const errorsOnly = collectWorkspaceProblems({
      markerService: markers,
      minSeverity: MarkerSeverity.Error,
    });
    expect(errorsOnly.warnings).toBe(0);
    expect(errorsOnly.errors).toBeGreaterThanOrEqual(1);

    const yamlOnly = collectWorkspaceProblems({
      markerService: markers,
      owner: "yaml-service",
    });
    expect(yamlOnly.files).toHaveLength(1);
    expect(yamlOnly.files[0]?.uri.toString()).toBe(
      "file:///config/camera.yaml",
    );

    d1.dispose();
    d2.dispose();
    mdHandle.dispose();
    yamlHandle.dispose();
    models.disposeAll();
  });
});

describe("YAML built-in language service", () => {
  it("analyzes YAML diagnostics, anchors/aliases, symbols, folding, and formats canonical YAML", () => {
    const sample = [
      "# Scene configuration",
      "# Version 1",
      "defaults: &base",
      "  fov: 50",
      "  fov: 60",
      "camera:",
      "\tnear: 0.1",
      "  base: *base",
      "  bad: *nope",
      '  quote: "unterminated',
      "  flow: [1, 2",
      "  notes: |",
      "    line one   ",
      "",
      "    line two",
      "---",
      "enabled: true",
      "items:",
      "  - name: 'it''s ok'",
      '    escaped: "say \\"hi\\" # not comment"',
      "    arr: [1, 2, 3]",
      "    obj: { x: 1, y: 2 }",
      "extraClose: ]",
      "trailingBlock: >-",
      "  folded text",
      "",
    ].join("\n");

    const analysis = analyzeYamlText(sample);
    const messages = analysis.diagnostics.map((d) => d.message);
    expect(messages.some((m) => m.includes("Duplicate key"))).toBe(true);
    expect(messages.some((m) => m.includes("Tab indentation"))).toBe(true);
    expect(messages.some((m) => m.includes("Undefined alias"))).toBe(true);
    expect(messages.some((m) => m.includes("Unclosed"))).toBe(true);
    expect(messages.some((m) => m.includes("Unmatched"))).toBe(true);
    expect(messages.some((m) => m.includes('Unmatched closing "]"'))).toBe(
      true,
    );

    // Symbols & folding
    expect(analysis.symbols.some((s) => s.name === "defaults")).toBe(true);
    expect(
      analysis.symbols.some(
        (s) => s.name === "camera" && s.kind === SymbolKind.Namespace,
      ),
    ).toBe(true);
    expect(
      analysis.symbols.some(
        (s) => s.name === "enabled" && s.kind === SymbolKind.Boolean,
      ),
    ).toBe(true);
    expect(analysis.foldingRanges.length).toBeGreaterThanOrEqual(3);
    expect(analysis.anchors.has("base")).toBe(true);

    // Deep flow bracket nesting guard (§96)
    const deepFlow = `flow: ${"[".repeat(66)}${"]".repeat(66)}`;
    expect(
      analyzeYamlText(deepFlow).diagnostics.some((d) =>
        d.message.includes("nesting depth"),
      ),
    ).toBe(true);

    // Formatting normalizes indentation and preserves scalar punctuation and trailing content.
    const messy =
      "root:   \n\tchild:value  \n  text: |\n    keep:spacing  \n  # comment  \n";
    const formatted = formatYamlText(messy, { tabSize: 2 });
    expect(formatted).toBe(
      "root:\n  child:value\n  text: |\n    keep:spacing  \n  # comment\n",
    );

    const urlAndBlank = "url: https://example.com/a\n\ntext: |\n  a\n\n  b\n";
    expect(formatYamlText(urlAndBlank)).toBe(urlAndBlank);
  });

  it("registers YAML Monarch grammar and interactive providers (completion, hover, definition, highlight, rename, formatting)", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const models = new ModelRegistry();

    const langDisp = registerYamlLanguage(registry);
    expect(registry.getLanguages().some((l) => l.id === "yaml")).toBe(true);
    expect(YAML_MONARCH_LANGUAGE.tokenPostfix).toBe(".yaml");
    expect(YAML_LANGUAGE_CONFIGURATION.comments?.lineComment).toBe("#");

    const tokenizer = registry.getTokensProvider("yaml");
    expect(tokenizer).not.toBeNull();
    const tokenized = tokenizer!.tokenize(
      "material: &stdMat # comment",
      tokenizer!.getInitialState(),
    );
    expect(tokenized.tokens.length).toBeGreaterThan(0);

    const handle = registerYamlLanguageFeatures(registry, {
      markerService: markers,
    });
    const model = models.createModel(
      [
        "material: &stdMat",
        "  roughness: 0.4",
        "  metalness: 0.2",
        "mesh:",
        "  mat: *stdMat",
        "  visible: tr",
        "  missing: *ghost",
        "bare",
      ].join("\n"),
      "yaml",
      Uri.parse("file:///scene.yaml"),
    );

    const detach = handle.attachModel(model);
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(1);

    // Hover on alias, anchor, undefined alias, section key, scalar key, and miss
    const aliasHover = await registry.provideHover(model, new Position(5, 10));
    expect(aliasHover).toHaveLength(1);
    const anchorHover = await registry.provideHover(model, new Position(1, 13));
    expect(anchorHover).toHaveLength(1);
    const missingHover = await registry.provideHover(
      model,
      new Position(7, 14),
    );
    expect(missingHover[0]?.contents[0]?.value).toContain("Undefined");
    const sectionHover = await registry.provideHover(model, new Position(4, 2));
    expect(sectionHover[0]?.contents[0]?.value).toContain("mapping section");
    const keyHover = await registry.provideHover(model, new Position(2, 5));
    expect(keyHover).toHaveLength(1);
    const emptyHover = await registry.provideHover(model, new Position(8, 2));
    expect(emptyHover).toHaveLength(0);

    // Go-to-definition from *stdMat to &stdMat, undefined alias, and non-alias
    const defs = await registry.provideDefinition(model, new Position(5, 10));
    expect(defs).toHaveLength(1);
    expect(defs[0]?.range.startLineNumber).toBe(1);
    expect(
      await registry.provideDefinition(model, new Position(7, 14)),
    ).toHaveLength(0);
    expect(
      await registry.provideDefinition(model, new Position(2, 5)),
    ).toHaveLength(0);

    // Document highlights on anchor/alias and miss
    const highlights = await registry.provideDocumentHighlights(
      model,
      new Position(5, 10),
    );
    expect(highlights).toHaveLength(2);
    expect(
      await registry.provideDocumentHighlights(model, new Position(2, 5)),
    ).toHaveLength(0);

    // Rename anchor updates both &stdMat and *stdMat; invalid name / miss returns null
    const renameEdit = await registry.provideRenameEdits(
      model,
      new Position(5, 10),
      "pbrMat",
    );
    expect(renameEdit?.edits).toHaveLength(2);
    expect(
      await registry.provideRenameEdits(
        model,
        new Position(5, 10),
        "bad name!",
      ),
    ).toBeNull();
    expect(
      await registry.provideRenameEdits(model, new Position(2, 5), "validName"),
    ).toBeNull();

    // Completions for alias (*...), boolean values, and general fallback
    const invokeCtx = { triggerKind: CompletionTriggerKind.Invoke };
    const aliasComp = await registry.provideCompletionItems(
      model,
      new Position(5, 10),
      invokeCtx,
    );
    expect(aliasComp.suggestions.some((s) => s.label === "*stdMat")).toBe(true);
    const valComp = await registry.provideCompletionItems(
      model,
      new Position(6, 14),
      invokeCtx,
    );
    expect(valComp.suggestions.some((s) => s.label === "true")).toBe(true);
    const fallbackComp = await registry.provideCompletionItems(
      model,
      new Position(8, 5),
      invokeCtx,
    );
    expect(fallbackComp.suggestions.some((s) => s.label === "null")).toBe(true);

    // Folding & formatting edits (both changed and unchanged)
    const folds = await registry.provideFoldingRanges(model, {});
    expect(folds.length).toBeGreaterThanOrEqual(2);
    const edits = await registry.provideDocumentFormattingEdits(model, {
      tabSize: 2,
      insertSpaces: true,
    });
    expect(edits).toHaveLength(0);

    model.setValue("root:\n\tbad:val\n");
    const dirtyEdits = await registry.provideDocumentFormattingEdits(model, {
      tabSize: 2,
      insertSpaces: true,
    });
    expect(dirtyEdits).toHaveLength(1);
    expect(dirtyEdits[0]?.text).toBe("root:\n  bad:val\n");

    // Deep nesting guard (§96)
    const deep = Array.from(
      { length: 70 },
      (_, i) => `${"  ".repeat(i)}k${i}:`,
    ).join("\n");
    const deepAnalysis = analyzeYamlText(deep);
    expect(
      deepAnalysis.diagnostics.some((d) => d.message.includes("nesting depth")),
    ).toBe(true);

    // Verify Range import used
    expect(new Range(1, 1, 1, 2).startLineNumber).toBe(1);

    detach.dispose();
    detach.dispose(); // idempotent
    handle.dispose();
    langDisp.dispose();
    langDisp.dispose(); // idempotent
    models.disposeAll();
  });
});

it.each([
  "- 12:34\n",
  "text: |\r\n  keep  \r\n  \r\n",
  "items:\n  - |+\n    preserve  \n",
  'text: "first\n  a:b  \n  second"\n',
])("formats %j without rewriting scalar data", (source) => {
  expect(formatYamlText(source)).toBe(source);
});

it.each([Infinity, -1, 0, 1.5, 1e9])(
  "defaults invalid YAML tab size %s",
  (tabSize) => {
    const source = "root:\n\tchild: yes\n";
    expect(formatYamlText(source, { tabSize })).toBe("root:\n  child: yes\n");
  },
);

it.each([
  "author: O'Reilly\n",
  "a: fish [\n",
  'text: "first\n  second"\n',
  "text: 'first\n  it''s *notAnAlias [# text'\n",
])("accepts scalar punctuation in %j", (source) => {
  expect(analyzeYamlText(source).diagnostics).toEqual([]);
});

it("tracks the scope of block sequence items separately", () => {
  const distinct =
    "items:\n  - name: one\n    value: 1\n  - name: two\n    value: 2\n";
  expect(analyzeYamlText(distinct).diagnostics).toEqual([]);
  expect(
    analyzeYamlText("items:\n  - value: 1\n    value: 2\n").diagnostics,
  ).toEqual([
    expect.objectContaining({
      message: 'Duplicate key "value".',
      startLineNumber: 3,
    }),
  ]);
});

it("tracks the scope of every flow mapping separately", () => {
  expect(
    analyzeYamlText('map: { a: 1, nested: { a: 2 }, "a": 3 }\n').diagnostics,
  ).toEqual([expect.objectContaining({ message: 'Duplicate key "a".' })]);
  expect(analyzeYamlText("values: [{ a: 1 }, { a: 2 }]\n").diagnostics).toEqual(
    [],
  );
});

it("skips content inside a block scalar immediately following a sequence marker", () => {
  const source = "items:\n  - |2-\n    *text\n    &notAnAnchor\n  - *missing\n";
  const analysis = analyzeYamlText(source);
  expect(analysis.aliases.map(({ name }) => name)).toEqual(["missing"]);
  expect(analysis.anchors.size).toBe(0);
  expect(analysis.diagnostics).toEqual([
    expect.objectContaining({
      message: 'Undefined alias "*missing".',
      startLineNumber: 5,
    }),
  ]);
});

it.each(["a: *id\nb: &id 2\n", "a: &id 1\n---\nb: *id\n"])(
  "reports an alias without a preceding same-document anchor in %j",
  (source) => {
    expect(analyzeYamlText(source).diagnostics).toEqual([
      expect.objectContaining({ message: 'Undefined alias "*id".' }),
    ]);
  },
);

function yamlFixture(text: string, language = "yaml") {
  const registry = new LanguageRegistry();
  const markers = new MarkerService();
  const handle = registerYamlLanguageFeatures(registry, {
    markerService: markers,
  });
  const models = new ModelRegistry();
  const model = models.createModel(
    text,
    language,
    Uri.parse("inmemory://fixture.yaml"),
  );
  return { registry, markers, handle, model };
}

it("binds YAML definition, highlights, and rename to the nearest preceding anchor", async () => {
  const { registry, model } = yamlFixture("a: &id 1\nb: *id\nc: &id 2\nd: *id");
  const first = new Position(2, 5);
  const second = new Position(4, 5);
  expect(
    (await registry.provideDefinition(model, first))[0]?.range.startLineNumber,
  ).toBe(1);
  expect(
    (await registry.provideDefinition(model, second))[0]?.range.startLineNumber,
  ).toBe(3);
  expect(
    (await registry.provideDocumentHighlights(model, first)).map(
      ({ range }) => range.startLineNumber,
    ),
  ).toEqual([1, 2]);
  const edit = await registry.provideRenameEdits(model, first, "other");
  expect(
    edit?.edits.map(({ textEdit }) => textEdit.range.startLineNumber),
  ).toEqual([1, 2]);
});

it.each([
  ["a: &old 1\nb: &other 2\nc: *old\n", 3],
  ["a: &old 1\nb: *other\nc: *old\n", 3],
  ["a: &old 1\nb: *old\nc: &old 2\nd: *old\n", 4],
] as const)(
  "rejects a rename that would change an alias binding in %j",
  async (text, line) => {
    const { registry, model } = yamlFixture(text);
    const name = line === 4 ? "old" : "other";
    if (line === 4) {
      const edits = await registry.provideRenameEdits(
        model,
        new Position(line, 5),
        "renamed",
      );
      expect(
        edits?.edits.map(({ textEdit }) => textEdit.range.startLineNumber),
      ).toEqual([3, 4]);
    } else {
      expect(
        await registry.provideRenameEdits(model, new Position(line, 5), name),
      ).toBeNull();
    }
  },
);

it("completes only preceding anchors in the current document and replaces the whole alias", async () => {
  const { registry, model } = yamlFixture(
    "a: &previous 1\n---\na: &anchor 2\nb: *anchor\nc: &future 3",
  );
  const completions = await registry.provideCompletionItems(
    model,
    new Position(4, 7),
    {
      triggerKind: CompletionTriggerKind.Invoke,
    },
  );
  expect(completions.suggestions.map(({ label }) => label)).toEqual([
    "*anchor",
  ]);
  expect(completions.suggestions[0]?.range).toMatchObject({
    startColumn: 4,
    endColumn: 11,
  });
});

it("replaces the suffix of a partially typed alias", async () => {
  const { registry, model } = yamlFixture("a: &anchor 1\nb: *anchor");
  const completions = await registry.provideCompletionItems(
    model,
    new Position(2, 7),
    {
      triggerKind: CompletionTriggerKind.Invoke,
    },
  );
  expect(completions.suggestions[0]?.range).toMatchObject({
    startColumn: 4,
    endColumn: 11,
  });
});

it("gates attached diagnostics on YAML and refreshes on language changes", () => {
  const { markers, handle, model } = yamlFixture("a: *unknown", "plaintext");
  handle.attachModel(model);
  const getMarkers = () => markers.getModelMarkers({ resource: model.uri });
  expect(getMarkers()).toHaveLength(0);
  model.setLanguage("yaml");
  expect(getMarkers()).toHaveLength(1);
  model.setLanguage("plaintext");
  expect(getMarkers()).toHaveLength(0);
  handle.dispose();
});

it("shares YAML marker ownership between attachment handles", () => {
  const { markers, handle, model } = yamlFixture("a: *unknown");
  const first = handle.attachModel(model);
  const second = handle.attachModel(model);
  const getMarkers = () => markers.getModelMarkers({ resource: model.uri });
  first.dispose();
  expect(getMarkers()).toHaveLength(1);
  second.dispose();
  expect(getMarkers()).toHaveLength(0);
});

it("cannot reattach YAML markers or listeners after disposal", () => {
  const { markers, handle, model } = yamlFixture("a: *unknown");
  handle.dispose();
  const attached = handle.attachModel(model);
  model.setValue("b: *unknown");
  expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(0);
  attached.dispose();
});

it("skips pending workspace candidates that close during a replacement", () => {
  const models = new ModelRegistry();
  const first = models.createModel(
    "x",
    "plaintext",
    Uri.parse("inmemory://a.txt"),
  );
  const second = models.createModel(
    "x",
    "plaintext",
    Uri.parse("inmemory://b.txt"),
  );
  const third = models.createModel(
    "x x",
    "plaintext",
    Uri.parse("inmemory://c.txt"),
  );
  first.onDidChangeContent(() => second.dispose());

  const result = replaceInWorkspace("x", "y", { modelRegistry: models });
  expect(result).toEqual({
    replacedCount: 3,
    filesModified: 2,
    files: [
      { uri: first.uri, replacedCount: 1 },
      { uri: third.uri, replacedCount: 2 },
    ],
  });
  expect(first.getValue()).toBe("y");
  expect(third.getValue()).toBe("y y");
  expect(second.isDisposed()).toBe(true);
  models.disposeAll();
});
