import { describe, expect, it } from "vitest";

import {
  CompletionTriggerKind,
  EditorTabGroupModel,
  EditorWorkbenchLayout,
  LanguageRegistry,
  MarkerService,
  ModelRegistry,
  Position,
  SymbolKind,
  TOML_LANGUAGE_CONFIGURATION,
  TOML_MONARCH_LANGUAGE,
  Uri,
  analyzeTomlText,
  formatTomlText,
  registerTomlLanguage,
  registerTomlLanguageFeatures,
} from "../src/editor/index.js";

describe("EditorTabGroupModel and EditorWorkbenchLayout", () => {
  it("manages preview/permanent/pinned tabs, MRU activation, view-state caching, reordering, and reopen", () => {
    const group = new EditorTabGroupModel("main");
    const events: string[] = [];
    const sub = group.onDidChange((ev) => events.push(ev.reason));

    const uA = Uri.parse("file:///project/a.ts");
    const uB = Uri.parse("file:///project/b.ts");
    const uC = Uri.parse("file:///project/c.ts");
    const uD = Uri.parse("file:///project/d.toml");

    // Open preview tab A, then preview tab B replaces preview A
    group.openTab({
      uri: uA,
      title: "a.ts",
      languageId: "typescript",
      preview: true,
    });
    expect(group.tabs).toHaveLength(1);
    expect(group.activeTab?.uri.toString()).toBe(uA.toString());

    group.openTab({
      uri: uB,
      title: "b.ts",
      languageId: "typescript",
      preview: true,
    });
    expect(group.tabs.map((t) => t.title)).toEqual(["b.ts"]);
    expect(group.activeTab?.preview).toBe(true);

    // Re-opening B without preview promotes it to permanent
    group.openTab({ uri: uB, title: "b.ts", preview: false });
    expect(group.activeTab?.preview).toBe(false);

    // Open A and C as permanent tabs, D with default title derived from URI path
    group.openTab({ uri: uA, title: "a.ts" });
    group.openTab({ uri: uC, title: "c.ts" });
    group.openTab({ uri: uD });
    expect(group.tabs.map((t) => t.title)).toEqual([
      "b.ts",
      "a.ts",
      "c.ts",
      "d.toml",
    ]);

    // Save/restore view state & dirty/title updates
    group.setDirty(uC, true);
    group.setTitle(uD, "Cargo.toml");
    expect(group.getTab(uC)?.dirty).toBe(true);
    expect(group.getTab(uD)?.title).toBe("Cargo.toml");
    const viewState = {
      cursorState: [],
      scrollTop: 120,
      scrollLeft: 0,
      collapsedFoldLines: [],
    };
    group.saveViewState(uC, viewState);
    expect(group.getViewState(uC)).toEqual(viewState);
    expect(group.getViewState(Uri.parse("file:///missing.ts"))).toBeNull();

    // Pinning moves tab to left pinned group and promotes out of preview
    group.pinTab(uC);
    expect(group.tabs.map((t) => t.title)).toEqual([
      "c.ts",
      "b.ts",
      "a.ts",
      "Cargo.toml",
    ]);
    expect(group.getTab(uC)?.pinned).toBe(true);

    // Move respects pinned/unpinned boundary
    group.moveTab(uD, 0); // cannot move before pinned c.ts -> lands at index 1
    expect(group.tabs.map((t) => t.title)).toEqual([
      "c.ts",
      "Cargo.toml",
      "b.ts",
      "a.ts",
    ]);

    // Unpin moves tab after pinned group
    group.unpinTab(uC);
    expect(group.getTab(uC)?.pinned).toBe(false);
    group.pinTab(uC);

    // Navigation: activateIndex, activateNext, activatePrevious, activateMru
    group.activateIndex(0);
    expect(group.activeTab?.uri.toString()).toBe(uC.toString());
    group.activateNext();
    expect(group.activeTab?.uri.toString()).toBe(uD.toString());
    group.activatePrevious();
    expect(group.activeTab?.uri.toString()).toBe(uC.toString());
    group.activateMru(1);
    expect(group.activeTab?.uri.toString()).toBe(uD.toString());

    // Close active tab activates MRU tab; reopen restores it
    expect(group.closeTab(uD)).toBe(true);
    expect(group.closeTab(Uri.parse("file:///nope.ts"))).toBe(false);
    expect(group.activeTab?.uri.toString()).toBe(uC.toString());

    const reopened = group.reopenClosedTab();
    expect(reopened?.uri.toString()).toBe(uD.toString());
    expect(group.reopenClosedTab()).toBeNull();

    // Bulk close helpers protect pinned tabs by default
    expect(group.closeTabsToRight(uD)).toBe(2); // closes b.ts and a.ts
    expect(group.tabs.map((t) => t.title)).toEqual(["c.ts", "Cargo.toml"]);

    group.openTab({ uri: uA, title: "a.ts" });
    expect(group.closeOtherTabs(uA)).toBe(1); // closes Cargo.toml, preserves pinned c.ts
    expect(group.tabs.map((t) => t.title)).toEqual(["c.ts", "a.ts"]);

    // closeSavedTabs closes non-dirty unpinned tabs
    expect(group.closeSavedTabs()).toBe(1); // closes a.ts (c.ts is pinned & dirty)
    expect(group.tabs.map((t) => t.title)).toEqual(["c.ts"]);

    // closeAllTabs without includePinned keeps pinned; with includePinned clears all
    expect(group.closeAllTabs()).toBe(0);
    expect(group.closeAllTabs({ includePinned: true })).toBe(1);
    expect(group.tabs).toHaveLength(0);
    expect(group.activeTab).toBeNull();
    expect(events.length).toBeGreaterThan(5);

    sub.dispose();
    group.dispose();
  });

  it("manages split workbench groups, cross-group tab moves, focus, and group removal", () => {
    const layout = new EditorWorkbenchLayout();
    const reasons: string[] = [];
    const sub = layout.onDidChange((ev) => reasons.push(ev.reason));

    const g1 = layout.activeGroup;
    const u1 = Uri.parse("file:///app/index.ts");
    const u2 = Uri.parse("file:///app/config.toml");
    g1.openTab({ uri: u1, title: "index.ts" });
    g1.openTab({ uri: u2, title: "config.toml" });

    // Split active group clones active tab into new focused group
    const g2 = layout.splitActiveGroup();
    expect(layout.groups).toHaveLength(2);
    expect(layout.activeGroup.id).toBe(g2.id);
    expect(g2.activeTab?.uri.toString()).toBe(u2.toString());

    // Move u1 from g1 to g2
    expect(layout.moveTabToGroup(u1, g1.id, g2.id)).toBe(true);
    expect(layout.moveTabToGroup(u1, g1.id, g2.id)).toBe(false); // already moved
    expect(layout.findTabByUri(u1)?.group.id).toBe(g2.id);
    expect(layout.findTabByUri(Uri.parse("file:///none.ts"))).toBeNull();

    // Focus & remove group (cannot remove last remaining group)
    expect(layout.focusGroup(g1.id)).toBe(true);
    expect(layout.focusGroup("nonexistent")).toBe(false);
    expect(layout.removeGroup(g2.id)).toBe(true);
    expect(layout.groups).toHaveLength(1);
    expect(layout.removeGroup(g1.id)).toBe(false);
    expect(reasons.length).toBeGreaterThanOrEqual(3);

    sub.dispose();
    layout.dispose();
  });
});

describe("TOML built-in language service", () => {
  it("analyzes TOML diagnostics, symbols, folding, and formats canonical TOML", () => {
    const sample = [
      "# Workspace manifest",
      "# Line two",
      "[package]",
      'name = "fourjs-demo"',
      'name = "duplicate"',
      "version = 1",
      "enabled = true",
      'tags = ["3d", "webgpu"]',
      "meta = { author = 'dev' }",
      "",
      "[package]",
      "[]",
      "bad_line_without_equals",
      'unclosed_str = "oops',
      "unclosed_arr = [1, 2",
      "extra_close = }",
      "[[bins]]",
      'path = """',
      "line one",
      'line two"""',
      "literal = '''",
      "keep = raw",
      "'''",
      "multi_arr = [",
      "  1,",
      "  2,",
      "]",
    ].join("\n");

    const analysis = analyzeTomlText(sample);
    const msgs = analysis.diagnostics.map((d) => d.message);
    expect(msgs.some((m) => m.includes("Duplicate key"))).toBe(true);
    expect(msgs.some((m) => m.includes("Duplicate table"))).toBe(true);
    expect(msgs.some((m) => m.includes("Empty table header"))).toBe(true);
    expect(msgs.some((m) => m.includes("Expected '='"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unclosed string"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unmatched"))).toBe(true);

    // Symbols & folding
    expect(
      analysis.symbols.some(
        (s) => s.name === "package" && s.kind === SymbolKind.Namespace,
      ),
    ).toBe(true);
    expect(
      analysis.symbols.some(
        (s) => s.name === "bins" && s.kind === SymbolKind.Array,
      ),
    ).toBe(true);
    expect(analysis.foldingRanges.length).toBeGreaterThanOrEqual(4);

    // Deep nesting guard (§96)
    const deep = `a = ${"[".repeat(66)}${"]".repeat(66)}`;
    expect(
      analyzeTomlText(deep).diagnostics.some((d) =>
        d.message.includes("nesting depth"),
      ),
    ).toBe(true);

    // Canonical formatting normalizes key spacing & table headers while preserving multi-line strings
    const messy = [
      "[  package  ]  ",
      'name="demo"   ',
      'doc = """',
      "keep=spacing",
      '"""',
      "[[ items ]]  ",
      "count=3",
    ].join("\n");
    expect(formatTomlText(messy)).toBe(
      [
        "[package]",
        'name = "demo"',
        'doc = """',
        "keep=spacing",
        '"""',
        "[[items]]",
        "count = 3",
      ].join("\n"),
    );
  });

  it("registers TOML Monarch grammar and interactive providers (symbols, folding, hover, highlights, completions, formatting)", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const models = new ModelRegistry();

    const langDisp = registerTomlLanguage(registry);
    expect(registry.getLanguages().some((l) => l.id === "toml")).toBe(true);
    expect(TOML_MONARCH_LANGUAGE.tokenPostfix).toBe(".toml");
    expect(TOML_LANGUAGE_CONFIGURATION.comments?.lineComment).toBe("#");

    const tokenizer = registry.getTokensProvider("toml");
    expect(tokenizer).not.toBeNull();
    const tokenized = tokenizer!.tokenize(
      'name = "fourjs" # comment',
      tokenizer!.getInitialState(),
    );
    expect(tokenized.tokens.length).toBeGreaterThan(0);

    const handle = registerTomlLanguageFeatures(registry, {
      markerService: markers,
    });
    const model = models.createModel(
      [
        "[scene]",
        'title = "Studio"',
        "shadows = tr",
        "[render]",
        'title = "Viewport"',
      ].join("\n"),
      "toml",
      Uri.parse("file:///project/scene.toml"),
    );

    const detach = handle.attachModel(model);
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(0);

    // Hover on table header, key, and miss
    const tableHover = await registry.provideHover(model, new Position(1, 4));
    expect(tableHover[0]?.contents[0]?.value).toContain("[scene]");
    const keyHover = await registry.provideHover(model, new Position(2, 3));
    expect(keyHover[0]?.contents[0]?.value).toContain("scene.title");
    expect(
      await registry.provideHover(model, new Position(2, 16)),
    ).toHaveLength(0);

    // Highlights find matching key names across tables
    const highlights = await registry.provideDocumentHighlights(
      model,
      new Position(2, 3),
    );
    expect(highlights).toHaveLength(2);
    expect(
      await registry.provideDocumentHighlights(model, new Position(1, 2)),
    ).toHaveLength(0);

    // Completions after '=' suggest booleans; general position suggests tables/keys
    const ctx = { triggerKind: CompletionTriggerKind.Invoke };
    const valComp = await registry.provideCompletionItems(
      model,
      new Position(3, 13),
      ctx,
    );
    expect(valComp.suggestions.some((s) => s.label === "true")).toBe(true);
    const keyComp = await registry.provideCompletionItems(
      model,
      new Position(5, 1),
      ctx,
    );
    expect(keyComp.suggestions.some((s) => s.label === "title")).toBe(true);

    // Folding & formatting edits
    const folds = await registry.provideFoldingRanges(model, {});
    expect(folds.length).toBeGreaterThanOrEqual(2);
    expect(
      await registry.provideDocumentFormattingEdits(model, {
        tabSize: 2,
        insertSpaces: true,
      }),
    ).toHaveLength(0);

    model.setValue("[ scene ]\na=1\n");
    const dirtyEdits = await registry.provideDocumentFormattingEdits(model, {
      tabSize: 2,
      insertSpaces: true,
    });
    expect(dirtyEdits).toHaveLength(1);
    expect(dirtyEdits[0]?.text).toBe("[scene]\na = 1\n");

    detach.dispose();
    detach.dispose();
    handle.dispose();
    langDisp.dispose();
    langDisp.dispose();
    models.disposeAll();
  });
});
