import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ActionRegistry,
  CommandPaletteModel,
  CommandRegistry,
  ContextKeyService,
  KeyCode,
  KeyMod,
  KeybindingService,
} from "../src/editor/keybindings.js";
import {
  CodeActionKind,
  CodeActionTriggerType,
  CompletionItemInsertTextRule,
  CompletionItemKind,
  CompletionTriggerKind,
  InlayHintKind,
  LanguageRegistry,
  SignatureHelpTriggerKind,
  SnippetController,
  type CodeAction,
  type CodeLens,
  type CompletionItem,
  type InlayHint,
  type LocationLink,
  type RenameLocation,
  type SignatureHelp,
  type WorkspaceEdit,
} from "../src/editor/languages.js";
import { MarkerService } from "../src/editor/markers.js";
import { ModelRegistry, TextModel } from "../src/editor/text-model.js";
import {
  MarkerSeverity,
  Position,
  Range,
  Selection,
  Uri,
} from "../src/editor/types.js";
import {
  CodeActionController,
  CodeLensController,
  CommandPaletteController,
  ContentWidgetManager,
  ContentWidgetPositionPreference,
  HoverController,
  InlayHintsController,
  OverlayWidgetManager,
  OverlayWidgetPositionPreference,
  PeekController,
  RenameController,
  SignatureHelpController,
  SuggestController,
  ViewZoneManager,
  applyWorkspaceEdit,
  type IContentWidget,
  type IOverlayWidget,
  type IViewZone,
} from "../src/editor/widgets.js";

function createDeferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} {
  let resolveFn!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    resolveFn = resolve;
  });
  return { promise, resolve: resolveFn };
}

describe("Editor widget managers and interactive language controllers", () => {
  const disposables: Array<{ dispose(): void }> = [];

  function track<T extends { dispose(): void }>(item: T): T {
    disposables.push(item);
    return item;
  }

  afterEach(() => {
    while (disposables.length > 0) {
      disposables.pop()!.dispose();
    }
  });

  // -------------------------------------------------------------------------
  // 1. ContentWidgetManager, OverlayWidgetManager, ViewZoneManager
  // -------------------------------------------------------------------------

  describe("ContentWidgetManager", () => {
    it("manages content widgets, layout updates, removal, events, and disposal", () => {
      expect(ContentWidgetPositionPreference.EXACT).toBe(0);
      expect(ContentWidgetPositionPreference.ABOVE).toBe(1);
      expect(ContentWidgetPositionPreference.BELOW).toBe(2);

      const manager = track(new ContentWidgetManager());
      const snapshots: number[] = [];
      manager.onDidChangeWidgets((list) => snapshots.push(list.length));

      let pos = new Position(2, 5);
      const widgetA: IContentWidget = {
        getId: () => "suggest-widget",
        getDomNode: () => ({ tag: "suggest" }),
        getPosition: () => ({
          position: pos,
          preference: [
            ContentWidgetPositionPreference.BELOW,
            ContentWidgetPositionPreference.ABOVE,
          ],
        }),
        allowEditorOverflow: true,
        suppressMouseDown: true,
      };
      const widgetB: IContentWidget = {
        getId: () => "hover-widget",
        getDomNode: () => ({ tag: "hover" }),
        getPosition: () => null,
      };

      manager.addContentWidget(widgetA);
      manager.addContentWidget(widgetB);
      expect(manager.getContentWidgets()).toEqual([widgetA, widgetB]);
      expect(manager.getContentWidget("suggest-widget")).toBe(widgetA);
      expect(manager.getContentWidget("missing")).toBeNull();

      pos = new Position(3, 1);
      manager.layoutContentWidget(widgetA);
      manager.layoutContentWidget({
        getId: () => "unregistered",
        getDomNode: () => null,
        getPosition: () => null,
      });
      expect(snapshots).toEqual([1, 2, 2]);

      manager.removeContentWidget(widgetA);
      manager.removeContentWidget("hover-widget");
      manager.removeContentWidget("nonexistent");
      expect(manager.getContentWidgets()).toEqual([]);
      expect(snapshots).toEqual([1, 2, 2, 1, 0]);

      manager.dispose();
      manager.dispose();
      manager.addContentWidget(widgetA);
      manager.layoutContentWidget(widgetA);
      manager.removeContentWidget(widgetA);
      expect(manager.getContentWidgets()).toEqual([]);
    });
  });

  describe("OverlayWidgetManager", () => {
    it("manages overlay widgets with corner/coordinate positions and disposal", () => {
      expect(OverlayWidgetPositionPreference.TOP_RIGHT_CORNER).toBe(0);
      expect(OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER).toBe(1);
      expect(OverlayWidgetPositionPreference.TOP_CENTER).toBe(2);

      const manager = track(new OverlayWidgetManager());
      const events: number[] = [];
      manager.onDidChangeWidgets((list) => events.push(list.length));

      const findWidget: IOverlayWidget = {
        getId: () => "find-widget",
        getDomNode: () => ({ id: "find" }),
        getPosition: () => ({
          preference: OverlayWidgetPositionPreference.TOP_RIGHT_CORNER,
        }),
      };
      const floatingWidget: IOverlayWidget = {
        getId: () => "floating",
        getDomNode: () => ({ id: "floating" }),
        getPosition: () => ({ preference: { top: 24, left: 120 } }),
      };

      manager.addOverlayWidget(findWidget);
      manager.addOverlayWidget(floatingWidget);
      expect(manager.getOverlayWidget("find-widget")).toBe(findWidget);
      expect(manager.getOverlayWidget("unknown")).toBeNull();
      expect(manager.getOverlayWidgets()).toHaveLength(2);

      manager.layoutOverlayWidget(findWidget);
      manager.layoutOverlayWidget({
        getId: () => "missing",
        getDomNode: () => null,
        getPosition: () => null,
      });
      expect(events).toEqual([1, 2, 2]);

      manager.removeOverlayWidget(findWidget);
      manager.removeOverlayWidget("floating");
      manager.removeOverlayWidget("missing");
      expect(manager.getOverlayWidgets()).toEqual([]);
      expect(events).toEqual([1, 2, 2, 1, 0]);

      manager.dispose();
      manager.dispose();
      manager.addOverlayWidget(findWidget);
      manager.layoutOverlayWidget(findWidget);
      manager.removeOverlayWidget(findWidget);
      expect(manager.getOverlayWidgets()).toEqual([]);
    });
  });

  describe("ViewZoneManager", () => {
    it("batches zone changes, computes per-line heights, and exposes a height provider", () => {
      const manager = track(new ViewZoneManager());
      const changeCounts: number[] = [];
      manager.onDidChangeViewZones((zones) => changeCounts.push(zones.length));

      let id1 = "";
      let id2 = "";
      let id3 = "";
      let id4 = "";

      const zone1: IViewZone = {
        afterLineNumber: 2,
        heightInLines: 3,
        domNode: { kind: "peek" },
      };
      const zone2: IViewZone = {
        afterLineNumber: 2,
        heightInPx: 42,
      };
      const zone3: IViewZone = {
        afterLineNumber: 0,
      };
      const zone4: IViewZone = {
        afterLineNumber: 5,
        heightInPx: -10,
      };

      manager.changeViewZones((accessor) => {
        id1 = accessor.addZone(zone1);
        id2 = accessor.addZone(zone2);
        id3 = accessor.addZone(zone3);
        id4 = accessor.addZone(zone4);
      });

      expect(changeCounts).toEqual([4]);
      expect(manager.getZones().map((z) => z.id)).toEqual([id1, id2, id3, id4]);

      expect(manager.getExtraHeightAfterLine(2, 20)).toBe(3 * 20 + 42);
      expect(manager.getExtraHeightAfterLine(0, 18)).toBe(18);
      expect(manager.getExtraHeightAfterLine(5, 20)).toBe(0);
      expect(manager.getExtraHeightAfterLine(99, 20)).toBe(0);

      const heightProvider = manager.getHeightProvider(20);
      expect(heightProvider(2)).toBe(102);
      expect(heightProvider(0)).toBe(20);

      // No-op transaction does not emit.
      manager.changeViewZones((accessor) => {
        accessor.removeZone("missing");
        accessor.layoutZone("missing");
      });
      expect(changeCounts).toEqual([4]);

      // layoutZone and removeZone emit once.
      manager.changeViewZones((accessor) => {
        accessor.layoutZone(id1);
        accessor.removeZone(id2);
      });
      expect(changeCounts).toEqual([4, 3]);
      expect(heightProvider(2)).toBe(60);

      manager.dispose();
      manager.dispose();
      manager.changeViewZones((accessor) => {
        accessor.addZone(zone1);
      });
      expect(manager.getZones()).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // 2. applyWorkspaceEdit
  // -------------------------------------------------------------------------

  describe("applyWorkspaceEdit", () => {
    it("groups edits by URI, enforces versionId, and skips missing/disposed models", () => {
      const registry = new ModelRegistry();
      const uriA = Uri.parse("file:///a.ts");
      const uriB = Uri.parse("file:///b.ts");
      const uriDisposed = Uri.parse("file:///disposed.ts");
      const modelA = track(
        registry.createModel(
          "const foo = 1;\nconst bar = foo;",
          "typescript",
          uriA,
        ),
      );
      const modelB = track(
        registry.createModel("import { foo } from './a';", "typescript", uriB),
      );
      const modelDisposed = registry.createModel(
        "foo",
        "typescript",
        uriDisposed,
      );
      modelDisposed.dispose();

      expect(applyWorkspaceEdit({ edits: [] }, registry)).toBe(0);

      const edit: WorkspaceEdit = {
        edits: [
          {
            resource: uriA,
            versionId: modelA.getVersionId(),
            textEdit: { range: new Range(1, 7, 1, 10), text: "baz" },
          },
          {
            resource: uriA,
            versionId: 999, // Stale version -> skipped
            textEdit: { range: new Range(2, 13, 2, 16), text: "stale" },
          },
          {
            resource: uriB,
            textEdit: { range: new Range(1, 10, 1, 13), text: "baz" },
          },
          {
            resource: uriDisposed,
            textEdit: { range: new Range(1, 1, 1, 4), text: "baz" },
          },
          {
            resource: Uri.parse("file:///missing.ts"),
            textEdit: { range: new Range(1, 1, 1, 2), text: "x" },
          },
        ],
      };

      const count = applyWorkspaceEdit(edit, registry);
      expect(count).toBe(2);
      expect(modelA.getValue()).toBe("const baz = 1;\nconst bar = foo;");
      expect(modelB.getValue()).toBe("import { baz } from './a';");

      // Group where all edits have mismatched versionId applies 0 edits.
      const staleOnlyCount = applyWorkspaceEdit(
        {
          edits: [
            {
              resource: uriA,
              versionId: 999,
              textEdit: { range: new Range(1, 1, 1, 2), text: "X" },
            },
          ],
        },
        registry,
      );
      expect(staleOnlyCount).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // 3. SuggestController
  // -------------------------------------------------------------------------

  describe("SuggestController", () => {
    it("triggers, filters, scores, sorts, navigates, resolves, and accepts plain completions with additionalTextEdits", async () => {
      const model = track(
        new TextModel(
          "const x = 1;\ncon",
          "typescript",
          Uri.parse("file:///suggest.ts"),
        ),
      );
      const languages = track(new LanguageRegistry());
      const disposedLists = vi.fn();

      languages.registerCompletionItemProvider("typescript", {
        triggerCharacters: ["."],
        provideCompletionItems(_m, pos) {
          const wordRange = new Range(
            pos.lineNumber,
            1,
            pos.lineNumber,
            pos.column,
          );
          const suggestions: CompletionItem[] = [
            {
              label: "consoleLog",
              kind: CompletionItemKind.Function,
              insertText: "consoleLog()",
              range: wordRange,
              sortText: "b",
            },
            {
              label: { label: "const", detail: " keyword" },
              kind: CompletionItemKind.Keyword,
              insertText: "const ",
              range: { insert: wordRange, replace: wordRange },
              sortText: "a",
              preselect: true,
            },
            {
              label: "my_container",
              kind: CompletionItemKind.Variable,
              insertText: "my_container",
              filterText: "con_alias",
              range: wordRange,
            },
            {
              label: "ContainerBox",
              kind: CompletionItemKind.Class,
              insertText: "ContainerBox",
              range: wordRange,
            },
            {
              label: "alpha",
              kind: CompletionItemKind.Variable,
              insertText: "alpha",
              range: wordRange,
            },
            {
              label: "con",
              kind: CompletionItemKind.Variable,
              insertText: "con",
              range: wordRange,
            },
            {
              label: "c_o_n_far_gap_test",
              kind: CompletionItemKind.Variable,
              insertText: "c_o_n_far_gap_test",
              range: wordRange,
            },
            {
              label: "aConB",
              kind: CompletionItemKind.Variable,
              insertText: "aConB",
              range: wordRange,
            },
            {
              label: "xyz_item",
              kind: CompletionItemKind.Variable,
              insertText: "xyz_item",
              filterText: "con_nonmatching_label",
              range: wordRange,
            },
            {
              label: "xy",
              kind: CompletionItemKind.Variable,
              insertText: "xy",
              range: wordRange,
            },
          ];
          return {
            suggestions,
            incomplete: true,
            dispose: disposedLists,
          };
        },
        resolveCompletionItem(item) {
          return {
            ...item,
            documentation: { value: "Resolved docs" },
            additionalTextEdits: [
              {
                range: new Range(1, 1, 1, 1),
                text: "import { helper } from 'lib';\n",
              },
            ],
          };
        },
      });

      const controller = track(new SuggestController(model, languages));
      const states: boolean[] = [];
      controller.onDidChangeState((s) => states.push(s.visible));

      // No-op actions while hidden.
      controller.selectNext();
      controller.selectPrev();
      controller.selectIndex(0);
      expect(await controller.resolveSelected()).toBeNull();
      expect(
        await controller.acceptSelected(new Selection(2, 4, 2, 4)),
      ).toEqual({
        inserted: false,
        selections: [new Selection(2, 4, 2, 4)],
      });

      const state = await controller.trigger(new Position(2, 4), {
        triggerKind: CompletionTriggerKind.TriggerCharacter,
        triggerCharacter: ".",
      });
      expect(state.visible).toBe(true);
      expect(state.isIncomplete).toBe(true);
      expect(state.filterPrefix).toBe("con");
      // Exact match "con" scores highest.
      expect(state.items[0].label).toBe("con");
      // "const" was preselected.
      expect(state.items[state.selectedIndex].label).toBe("const");
      // "alpha" and "xy" filtered out.
      expect(state.items.map((i) => i.label)).not.toContain("alpha");
      expect(state.items.map((i) => i.label)).not.toContain("xy");

      // Navigation & wrap-around.
      const total = state.items.length;
      controller.selectIndex(0);
      controller.selectIndex(0); // same index -> no-op
      controller.selectIndex(-1); // out-of-bounds -> no-op
      controller.selectIndex(total); // out-of-bounds -> no-op
      controller.selectPrev();
      expect(controller.getState().selectedIndex).toBe(total - 1);
      controller.selectNext();
      expect(controller.getState().selectedIndex).toBe(0);

      // Re-filter empty prefix sorts by sortText / label.
      const allFiltered = controller.filter("");
      expect(allFiltered.items.length).toBe(10);
      const constIdx = allFiltered.items.findIndex((i) => i.label === "const");
      expect(allFiltered.selectedIndex).toBe(constIdx);

      // Filter with no matches hides widget.
      const none = controller.filter("zzzzz");
      expect(none.visible).toBe(false);
      expect(none.selectedIndex).toBe(-1);

      // Re-filter back to "const" and resolve + accept.
      controller.filter("const");
      const resolved = await controller.resolveSelected();
      expect(resolved?.documentation).toEqual({ value: "Resolved docs" });

      const acceptRes = await controller.acceptSelected(
        new Selection(2, 4, 2, 4),
      );
      expect(acceptRes.inserted).toBe(true);
      expect(model.getValue()).toBe(
        "import { helper } from 'lib';\nconst x = 1;\nconst ",
      );
      expect(acceptRes.selections[0].getPosition()).toEqual(new Position(3, 7));
      expect(controller.getState().visible).toBe(false);
      expect(disposedLists).toHaveBeenCalledTimes(1);
    });

    it("expands snippet completions via SnippetController with additionalTextEdits (including CRLF)", async () => {
      const model = track(
        new TextModel(
          "const a = 1;\r\nfn",
          "typescript",
          Uri.parse("file:///snippet.ts"),
        ),
      );
      const languages = track(new LanguageRegistry());
      const snippets = track(new SnippetController());

      languages.registerCompletionItemProvider("typescript", {
        provideCompletionItems(_m, pos) {
          return {
            suggestions: [
              {
                label: "fn",
                kind: CompletionItemKind.Snippet,
                insertText: "function ${1:name}() {\n  $0\n}",
                insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
                range: new Range(pos.lineNumber, 1, pos.lineNumber, pos.column),
                additionalTextEdits: [
                  {
                    range: new Range(1, 1, 1, 1),
                    text: "// header\r\n",
                  },
                  {
                    range: new Range(2, 3, 2, 3),
                    text: "",
                  },
                ],
              },
            ],
          };
        },
      });

      const controller = track(
        new SuggestController(model, languages, snippets),
      );
      await controller.trigger(new Position(2, 3));
      const res = await controller.acceptSelected();

      expect(res.inserted).toBe(true);
      expect(snippets.isActive()).toBe(true);
      expect(model.getLineContent(1)).toBe("// header");
      expect(model.getLineContent(3)).toBe("function name() {");
      expect(res.selections[0]).toEqual(new Selection(3, 10, 3, 14));

      // Snippet with LF newline + same-line prefix edit and explicit currentSelection,
      // plus plain completion without additionalTextEdits or currentSelection.
      const model2 = track(
        new TextModel(
          "let a;\n  fn",
          "typescript",
          Uri.parse("file:///snip2.ts"),
        ),
      );
      const lang2 = track(new LanguageRegistry());
      lang2.registerCompletionItemProvider("typescript", {
        provideCompletionItems(_m, pos) {
          return {
            suggestions: [
              {
                label: "fn",
                kind: CompletionItemKind.Snippet,
                insertText: "fn($1)",
                insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
                range: new Range(pos.lineNumber, 3, pos.lineNumber, pos.column),
                additionalTextEdits: [
                  { range: new Range(1, 1, 1, 1), text: "// lf\n" },
                  { range: new Range(2, 1, 2, 1), text: "  " },
                ],
              },
              {
                label: "plain",
                kind: CompletionItemKind.Text,
                insertText: "plainText",
                range: new Range(1, 1, 1, 4),
              },
            ],
          };
        },
      });
      const snippets2 = track(new SnippetController());
      const ctrl2 = track(new SuggestController(model2, lang2, snippets2));
      await ctrl2.trigger(new Position(2, 5));
      const res2 = await ctrl2.acceptSelected(new Selection(2, 5, 2, 5));
      expect(res2.inserted).toBe(true);
      expect(model2.getLineContent(1)).toBe("// lf");
      expect(model2.getLineContent(3)).toBe("    fn()");

      await ctrl2.trigger(new Position(1, 1));
      ctrl2.filter("plain");
      const plainRes = await ctrl2.acceptSelected();
      expect(plainRes.inserted).toBe(true);
    });

    it("cancels stale completion requests and handles cancel/dispose during async resolve", async () => {
      const model = track(
        new TextModel("foo", "typescript", Uri.parse("file:///race.ts")),
      );
      const languages = track(new LanguageRegistry());
      const firstDeferred = createDeferred<{
        suggestions: CompletionItem[];
        dispose: () => void;
      }>();
      let firstTokenCancelled = false;
      let callNum = 0;

      languages.registerCompletionItemProvider("typescript", {
        provideCompletionItems(_m, _pos, _ctx, token) {
          callNum++;
          if (callNum === 1) {
            token.onCancellationRequested(() => {
              firstTokenCancelled = true;
            });
            return firstDeferred.promise;
          }
          return {
            suggestions: [
              {
                label: "foobar",
                kind: CompletionItemKind.Variable,
                insertText: "foobar",
                range: new Range(1, 1, 1, 4),
              },
            ],
          };
        },
      });

      const controller = track(new SuggestController(model, languages));
      const p1 = controller.trigger(new Position(1, 4));
      const p2 = controller.trigger(new Position(1, 4));

      const s2 = await p2;
      expect(s2.items.map((i) => i.label)).toEqual(["foobar"]);

      firstDeferred.resolve({
        suggestions: [
          {
            label: "stale",
            kind: CompletionItemKind.Text,
            insertText: "stale",
            range: new Range(1, 1, 1, 4),
          },
        ],
        dispose: () => {},
      });
      await p1;
      expect(firstTokenCancelled).toBe(true);
      expect(controller.getState().items.map((i) => i.label)).toEqual([
        "foobar",
      ]);

      // Resolve with no resolver returns original item.
      const resolved = await controller.resolveSelected();
      expect(resolved?.insertText).toBe("foobar");

      // Cancel during async resolveSelected aborts acceptSelected.
      const resolveDeferred = createDeferred<CompletionItem>();
      languages.registerCompletionItemProvider("typescript", {
        provideCompletionItems: () => ({
          suggestions: [
            {
              label: "fooAsync",
              kind: CompletionItemKind.Variable,
              insertText: "fooAsync",
              range: new Range(1, 1, 1, 4),
            },
          ],
        }),
        resolveCompletionItem: () => resolveDeferred.promise,
      });

      await controller.trigger(new Position(1, 4));
      const sel = new Selection(1, 4, 1, 4);
      const acceptPromise = controller.acceptSelected(sel);
      controller.cancel();
      resolveDeferred.resolve({
        label: "fooAsync",
        kind: CompletionItemKind.Variable,
        insertText: "fooAsync",
        range: new Range(1, 1, 1, 4),
      });
      expect(await acceptPromise).toEqual({
        inserted: false,
        selections: [sel],
      });

      // Dispose while resolveSelected is in flight returns null cleanly.
      const resolveDisposeDeferred = createDeferred<CompletionItem>();
      const langDispose = track(new LanguageRegistry());
      langDispose.registerCompletionItemProvider("typescript", {
        provideCompletionItems: () => ({
          suggestions: [
            {
              label: "fooDisp",
              kind: CompletionItemKind.Variable,
              insertText: "fooDisp",
              range: new Range(1, 1, 1, 4),
            },
          ],
        }),
        resolveCompletionItem: () => resolveDisposeDeferred.promise,
      });
      const ctrlDisp = track(new SuggestController(model, langDispose));
      await ctrlDisp.trigger(new Position(1, 4));
      const rDisp = ctrlDisp.resolveSelected();
      ctrlDisp.dispose();
      resolveDisposeDeferred.resolve({
        label: "fooDisp",
        kind: CompletionItemKind.Variable,
        insertText: "fooDisp",
        range: new Range(1, 1, 1, 4),
      });
      expect(await rDisp).toBeNull();

      // Post-dispose no-ops.
      controller.dispose();
      controller.dispose();
      expect((await controller.trigger(new Position(1, 1))).visible).toBe(
        false,
      );
      expect(controller.filter("a").visible).toBe(false);
      expect((await controller.acceptSelected()).inserted).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 4. HoverController
  // -------------------------------------------------------------------------

  describe("HoverController", () => {
    it("aggregates markers and multiple hover providers, unions ranges, and handles cancellation", async () => {
      const model = track(
        new TextModel(
          "const value = 42;\n   ",
          "typescript",
          Uri.parse("file:///hover.ts"),
        ),
      );
      const languages = track(new LanguageRegistry());
      const markers = track(new MarkerService());

      markers.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Type mismatch",
          source: "ts",
          code: "TS2322",
          startLineNumber: 1,
          startColumn: 7,
          endLineNumber: 1,
          endColumn: 12,
        },
        {
          severity: MarkerSeverity.Warning,
          message: "Deprecated usage",
          code: { value: "W1", target: Uri.parse("https://example.com/w1") },
          startLineNumber: 1,
          startColumn: 7,
          endLineNumber: 1,
          endColumn: 15,
        },
        {
          severity: MarkerSeverity.Info,
          message: "Info note",
          code: { value: "I1", target: Uri.parse("") },
          startLineNumber: 1,
          startColumn: 7,
          endLineNumber: 1,
          endColumn: 12,
        },
      ]);

      languages.registerHoverProvider("typescript", {
        provideHover() {
          return {
            contents: [
              { value: "```ts\nconst value: number\n```" },
              { value: "" },
            ],
            range: new Range(1, 1, 1, 12),
          };
        },
      });

      const controller = track(new HoverController(model, languages, markers));
      const events: boolean[] = [];
      controller.onDidChangeState((s) => events.push(s.visible));

      const state = await controller.showAtPosition(new Position(1, 8));
      expect(state.visible).toBe(true);
      expect(state.position).toEqual(new Position(1, 8));
      expect(state.range).toEqual(new Range(1, 1, 1, 15));
      expect(state.contents.map((c) => c.value)).toEqual([
        "[ts] Type mismatch (TS2322)",
        "Deprecated usage ([W1](https://example.com/w1))",
        "Info note (I1)",
        "```ts\nconst value: number\n```",
      ]);

      // Hide when visible, and no-op hide when already hidden.
      controller.hide();
      controller.hide();
      expect(controller.getState().visible).toBe(false);
      expect(events).toEqual([true, false]);

      // Hover without range falls back to word range or empty range at whitespace.
      const langNoRange = track(new LanguageRegistry());
      langNoRange.registerHoverProvider("typescript", {
        provideHover(_m, pos) {
          if (pos.lineNumber === 1) {
            return { contents: [{ value: "Word hover" }] };
          }
          if (pos.column === 2) {
            return { contents: [{ value: "Whitespace hover" }] };
          }
          return null;
        },
      });

      const hover2 = track(new HoverController(model, langNoRange));
      const wordHover = await hover2.showAtPosition(new Position(1, 8));
      expect(wordHover.range).toEqual(new Range(1, 7, 1, 12));

      const spaceHover = await hover2.showAtPosition(new Position(2, 2));
      expect(spaceHover.range).toEqual(new Range(2, 2, 2, 2));

      // Hover with explicit range and no markers.
      const langWithRange = track(new LanguageRegistry());
      langWithRange.registerHoverProvider("typescript", {
        provideHover: () => ({
          contents: [{ value: "Explicit range" }],
          range: new Range(1, 7, 1, 12),
        }),
      });
      const hoverWithRange = track(new HoverController(model, langWithRange));
      const rHover = await hoverWithRange.showAtPosition(new Position(1, 8));
      expect(rHover.range).toEqual(new Range(1, 7, 1, 12));

      // No hover hides previously visible state.
      const emptyHover = await hover2.showAtPosition(new Position(2, 3));
      expect(emptyHover.visible).toBe(false);

      // Stale request cancellation.
      const deferred = createDeferred<{ contents: { value: string }[] }>();
      const langRace = track(new LanguageRegistry());
      let count = 0;
      langRace.registerHoverProvider("typescript", {
        provideHover() {
          count++;
          if (count === 1) return deferred.promise;
          return { contents: [{ value: "fresh" }] };
        },
      });
      const hoverRace = track(new HoverController(model, langRace));
      const r1 = hoverRace.showAtPosition(new Position(1, 1));
      const r2 = hoverRace.showAtPosition(new Position(1, 2));
      await r2;
      deferred.resolve({ contents: [{ value: "stale" }] });
      await r1;
      expect(hoverRace.getState().contents[0].value).toBe("fresh");

      hoverRace.dispose();
      hoverRace.dispose();
      expect((await hoverRace.showAtPosition(new Position(1, 1))).visible).toBe(
        false,
      );
    });
  });

  // -------------------------------------------------------------------------
  // 5. SignatureHelpController
  // -------------------------------------------------------------------------

  describe("SignatureHelpController", () => {
    it("triggers, cycles overloads with/without wrap, clamps parameters, and disposes results", async () => {
      const model = track(
        new TextModel("add(1, 2)", "typescript", Uri.parse("file:///sig.ts")),
      );
      const languages = track(new LanguageRegistry());
      const resultDispose = vi.fn();

      const helpPayload: SignatureHelp = {
        activeSignature: 0,
        activeParameter: 1,
        signatures: [
          {
            label: "add(a: number, b: number): number",
            parameters: [{ label: "a: number" }, { label: "b: number" }],
          },
          {
            label: "add(a: string): string",
            parameters: [{ label: "a: string" }],
            activeParameter: 5, // clamped to 0
          },
          {
            label: "add(): void",
            parameters: [],
          },
        ],
      };

      let returnEmpty = false;
      languages.registerSignatureHelpProvider("typescript", {
        signatureHelpTriggerCharacters: ["(", ","],
        provideSignatureHelp(_m, _pos, _tok, ctx) {
          if (returnEmpty) {
            return {
              value: { signatures: [], activeSignature: 0, activeParameter: 0 },
              dispose: resultDispose,
            };
          }
          expect(ctx.triggerKind).toBeDefined();
          return { value: helpPayload, dispose: resultDispose };
        },
      });

      const controller = track(new SignatureHelpController(model, languages));
      // Hidden no-ops.
      controller.nextSignature();
      controller.prevSignature();
      controller.hide();

      const s1 = await controller.trigger(new Position(1, 8), {
        triggerKind: SignatureHelpTriggerKind.TriggerCharacter,
        triggerCharacter: ",",
      });
      expect(s1.visible).toBe(true);
      expect(s1.activeSignature).toBe(0);
      expect(s1.activeParameter).toBe(1);

      // Cycle forward and clamp parameter.
      controller.nextSignature(false);
      expect(controller.getState().activeSignature).toBe(1);
      expect(controller.getState().activeParameter).toBe(0);

      controller.nextSignature(false);
      expect(controller.getState().activeSignature).toBe(2);
      expect(controller.getState().activeParameter).toBe(0);

      // cycle = false does not wrap at end.
      controller.nextSignature(false);
      expect(controller.getState().activeSignature).toBe(2);

      // cycle = true wraps to 0.
      controller.nextSignature(true);
      expect(controller.getState().activeSignature).toBe(0);

      // prevSignature with cycle = false stops at 0; cycle = true wraps to 2.
      controller.prevSignature(false);
      expect(controller.getState().activeSignature).toBe(0);
      controller.prevSignature(true);
      expect(controller.getState().activeSignature).toBe(2);
      controller.prevSignature(true);
      expect(controller.getState().activeSignature).toBe(1);

      // Retrigger with empty signatures hides widget and disposes previous result.
      returnEmpty = true;
      const sEmpty = await controller.trigger(new Position(1, 9));
      expect(sEmpty.visible).toBe(false);
      expect(resultDispose).toHaveBeenCalled();

      // Stale request cancels first token and preserves newer result.
      returnEmpty = false;
      let firstSigCancelled = false;
      const deferred = createDeferred<{
        value: SignatureHelp;
        dispose: () => void;
      }>();
      const langRace = track(new LanguageRegistry());
      let n = 0;
      langRace.registerSignatureHelpProvider("typescript", {
        provideSignatureHelp(_m, _pos, token) {
          n++;
          if (n === 1) {
            token.onCancellationRequested(() => {
              firstSigCancelled = true;
            });
            return deferred.promise;
          }
          return { value: helpPayload };
        },
      });
      const sigRace = track(new SignatureHelpController(model, langRace));
      const p1 = sigRace.trigger(new Position(1, 5));
      const p2 = sigRace.trigger(new Position(1, 6));
      await p2;
      deferred.resolve({ value: helpPayload, dispose: () => {} });
      await p1;
      expect(firstSigCancelled).toBe(true);
      expect(sigRace.getState().position).toEqual(new Position(1, 6));

      sigRace.hide();
      expect(sigRace.getState().visible).toBe(false);
      sigRace.dispose();
      sigRace.dispose();
      expect((await sigRace.trigger(new Position(1, 5))).visible).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 6. CodeActionController
  // -------------------------------------------------------------------------

  describe("CodeActionController", () => {
    it("collects overlapping markers, manages lightbulb/menu, resolves, and applies edits & commands", async () => {
      const registry = new ModelRegistry();
      const uri = Uri.parse("file:///fix.ts");
      const model = track(
        registry.createModel("const x = bad;\nconst y = 2;", "typescript", uri),
      );
      const languages = track(new LanguageRegistry());
      const markers = track(new MarkerService());
      const commands = track(new CommandRegistry());

      const executedCmd = vi.fn();
      commands.registerCommand("fix.notify", (...args) => executedCmd(...args));

      markers.setModelMarkers(model, "lint", [
        {
          severity: MarkerSeverity.Error,
          message: "bad identifier",
          startLineNumber: 1,
          startColumn: 11,
          endLineNumber: 1,
          endColumn: 14,
        },
        {
          severity: MarkerSeverity.Warning,
          message: "unrelated line 2",
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 5,
        },
      ]);

      let seenMarkersCount = 0;
      languages.registerCodeActionProvider("typescript", {
        providedCodeActionKinds: [
          CodeActionKind.QuickFix,
          CodeActionKind.Refactor,
        ],
        provideCodeActions(_m, _r, ctx) {
          seenMarkersCount = ctx.markers.length;
          const actions: CodeAction[] = [
            {
              title: "Disabled action",
              kind: CodeActionKind.QuickFix,
              disabled: "Not applicable",
            },
            {
              title: "Replace bad with good",
              kind: CodeActionKind.QuickFix,
              isPreferred: true,
              edit: {
                edits: [
                  {
                    resource: uri,
                    textEdit: { range: new Range(1, 11, 1, 14), text: "good" },
                  },
                ],
              },
              command: {
                id: "fix.notify",
                title: "Notify",
                arguments: ["fixed"],
              },
            },
            {
              title: "Lazy resolved refactor",
              kind: CodeActionKind.RefactorExtract,
            },
          ];
          return { actions };
        },
        resolveCodeAction(action) {
          return {
            ...action,
            command: { id: "fix.notify", title: "Lazy", arguments: ["lazy"] },
          };
        },
      });

      const controller = track(
        new CodeActionController(model, languages, markers, registry, commands),
      );

      // Empty menu guards.
      controller.openMenu();
      controller.closeMenu();
      controller.selectNext();
      controller.selectPrev();
      expect(await controller.applyAction()).toBe(false);

      // Auto refresh filters only QuickFix and exposes lightbulb without opening menu.
      const autoState = await controller.refresh(
        new Range(1, 11, 1, 14),
        CodeActionTriggerType.Auto,
        CodeActionKind.QuickFix,
      );
      expect(seenMarkersCount).toBe(1);
      expect(autoState.lightbulbVisible).toBe(true);
      expect(autoState.visible).toBe(false);
      expect(autoState.actions).toHaveLength(2);
      expect(autoState.selectedIndex).toBe(1); // preferred action

      controller.openMenu();
      controller.openMenu(); // idempotent
      expect(controller.getState().visible).toBe(true);
      controller.selectNext();
      expect(controller.getState().selectedIndex).toBe(0);
      // Disabled action returns false.
      expect(await controller.applyAction()).toBe(false);
      controller.selectPrev();
      expect(controller.getState().selectedIndex).toBe(1);
      controller.closeMenu();
      expect(controller.getState().visible).toBe(false);

      // Apply preferred action (edit + command).
      controller.openMenu();
      expect(await controller.applyAction()).toBe(true);
      expect(model.getLineContent(1)).toBe("const x = good;");
      expect(executedCmd).toHaveBeenCalledWith("fixed");
      expect(controller.getState().visible).toBe(false);

      // Invoke refresh without `only` opens menu immediately; test lazy resolve on index 2.
      const invokeState = await controller.refresh(
        new Range(1, 1, 1, 5),
        CodeActionTriggerType.Invoke,
      );
      expect(invokeState.visible).toBe(true);
      expect(await controller.applyAction(2)).toBe(true);
      expect(executedCmd).toHaveBeenCalledWith("lazy");
      expect(await controller.applyAction(99)).toBe(false);

      // Fallback when all actions are disabled, empty actions, non-preferred action,
      // single-model edit without ModelRegistry, command without args, and dispose during resolve.
      const lang2 = track(new LanguageRegistry());
      const deferred = createDeferred<{ actions: CodeAction[] }>();
      let c = 0;
      lang2.registerCodeActionProvider("typescript", {
        provideCodeActions() {
          c++;
          if (c === 1) return deferred.promise;
          if (c === 2) {
            return { actions: [{ title: "Only disabled", disabled: "nope" }] };
          }
          if (c === 3) {
            return { actions: [] };
          }
          return {
            actions: [
              {
                title: "Single model edit + no-arg cmd",
                edit: {
                  edits: [
                    {
                      resource: uri,
                      textEdit: { range: new Range(2, 7, 2, 8), text: "z" },
                    },
                  ],
                },
                command: { id: "fix.notify", title: "Notify NoArgs" },
              },
            ],
          };
        },
      });
      const ctrl2 = track(
        new CodeActionController(model, lang2, undefined, undefined, commands),
      );
      const p1 = ctrl2.refresh(new Range(1, 1, 1, 2));
      const p2 = ctrl2.refresh(new Range(1, 1, 1, 2));
      await p2;
      deferred.resolve({ actions: [{ title: "Stale" }] });
      await p1;
      expect(ctrl2.getState().actions[0].title).toBe("Only disabled");
      expect(ctrl2.getState().selectedIndex).toBe(0);

      // Empty actions result.
      const emptyActions = await ctrl2.refresh(new Range(1, 1, 1, 2));
      expect(emptyActions.lightbulbVisible).toBe(false);
      expect(emptyActions.selectedIndex).toBe(-1);

      // Non-preferred enabled action with fallbackModel + no-arg command.
      const singleModelState = await ctrl2.refresh(new Range(2, 1, 2, 10));
      expect(singleModelState.selectedIndex).toBe(0);
      expect(await ctrl2.applyAction(0)).toBe(true);
      expect(model.getLineContent(2)).toBe("const z = 2;");

      // Dispose while resolveCodeAction is pending + provider without resolveCodeAction.
      const resolveActionDeferred = createDeferred<CodeAction>();
      const lang3 = track(new LanguageRegistry());
      lang3.registerCodeActionProvider("typescript", {
        provideCodeActions: () => ({ actions: [{ title: "Unresolved" }] }),
      });
      lang3.registerCodeActionProvider("typescript", {
        provideCodeActions: () => null,
        resolveCodeAction: () => resolveActionDeferred.promise,
      });
      const ctrl3 = track(new CodeActionController(model, lang3));
      await ctrl3.refresh(new Range(1, 1, 1, 2));
      const applyPending = ctrl3.applyAction(0);
      ctrl3.dispose();
      resolveActionDeferred.resolve({ title: "Resolved" });
      expect(await applyPending).toBe(false);

      ctrl2.dispose();
      ctrl2.dispose();
      expect((await ctrl2.refresh(new Range(1, 1, 1, 2))).actions).toEqual([]);
      expect(await ctrl2.applyAction(0)).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 7. CodeLensController
  // -------------------------------------------------------------------------

  describe("CodeLensController", () => {
    it("refreshes, resolves unresolved lenses, manages view zones, invokes commands, and clears", async () => {
      const model = track(
        new TextModel(
          "function a() {}\n\nfunction b() {}\n",
          "typescript",
          Uri.parse("file:///lens.ts"),
        ),
      );
      const languages = track(new LanguageRegistry());
      const viewZones = track(new ViewZoneManager());
      const commands = track(new CommandRegistry());
      const runSpy = vi.fn();
      commands.registerCommand("lens.run", (...args) => runSpy(...args));

      languages.registerCodeLensProvider("typescript", {
        provideCodeLenses() {
          return {
            lenses: [
              { range: new Range(1, 1, 1, 10), id: "l1" },
              {
                range: new Range(1, 1, 1, 10),
                id: "l1b",
                command: { id: "lens.run", title: "Debug", arguments: ["a"] },
              },
              { range: new Range(3, 1, 3, 10), id: "l2" },
            ],
          };
        },
        resolveCodeLens(_m, lens) {
          return {
            ...lens,
            command: {
              id: "lens.run",
              title: `Run ${lens.id}`,
              arguments: [lens.id],
            },
          };
        },
      });

      const controller = track(
        new CodeLensController(model, languages, viewZones, commands),
      );
      const lensEvents: number[] = [];
      controller.onDidChangeLenses((l) => lensEvents.push(l.length));

      const lenses = await controller.refresh();
      expect(lenses).toHaveLength(3);
      expect(lenses[0].command?.title).toBe("Run l1");
      expect(lenses[2].command?.title).toBe("Run l2");
      expect(controller.getLenses()).toHaveLength(3);

      // Two distinct lines: line 1 -> afterLineNumber 0; line 3 -> afterLineNumber 2.
      const zones = viewZones.getZones();
      expect(zones).toHaveLength(2);
      expect(zones.map((z) => z.zone.afterLineNumber)).toEqual([0, 2]);

      // Invoke resolved lens (with and without args) and reject invalid/unresolved lens.
      expect(controller.invokeLens(lenses[0])).toBe(true);
      expect(runSpy).toHaveBeenCalledWith("l1");
      expect(
        controller.invokeLens({
          range: new Range(1, 1, 1, 2),
          command: { id: "lens.run", title: "NoArgs" },
        }),
      ).toBe(true);
      expect(controller.invokeLens({ range: new Range(1, 1, 1, 2) })).toBe(
        false,
      );
      expect(
        controller.invokeLens({
          range: new Range(1, 1, 1, 2),
          command: { id: "missing.cmd", title: "Missing" },
        }),
      ).toBe(false);

      // Refresh again replaces previous zones cleanly.
      await controller.refresh();
      expect(viewZones.getZones()).toHaveLength(2);

      // Clear removes lenses and view zones.
      controller.clear();
      controller.clear(); // idempotent
      expect(controller.getLenses()).toEqual([]);
      expect(viewZones.getZones()).toEqual([]);
      expect(lensEvents).toEqual([3, 3, 0]);

      // Stale cancellation during provide and resolve, plus provider without resolveCodeLens.
      const provideDeferred = createDeferred<{ lenses: CodeLens[] }>();
      const provideStarted = createDeferred<void>();
      const resolveDeferred = createDeferred<CodeLens>();
      const resolveStarted = createDeferred<void>();
      const langRace = track(new LanguageRegistry());
      let provideCalls = 0;
      let resolveCalls = 0;
      langRace.registerCodeLensProvider("typescript", {
        provideCodeLenses: () => null,
      });
      langRace.registerCodeLensProvider("typescript", {
        provideCodeLenses() {
          provideCalls++;
          if (provideCalls === 1) {
            provideStarted.resolve();
            return provideDeferred.promise;
          }
          return { lenses: [{ range: new Range(1, 1, 1, 2), id: "r2" }] };
        },
        resolveCodeLens(_m, lens) {
          resolveCalls++;
          if (resolveCalls === 1) {
            resolveStarted.resolve();
            return resolveDeferred.promise;
          }
          return {
            ...lens,
            command: { id: "lens.run", title: "Done" },
          };
        },
      });
      const ctrlRace = track(new CodeLensController(model, langRace));
      const p1 = ctrlRace.refresh();
      await provideStarted.promise;
      const p2 = ctrlRace.refresh();
      await resolveStarted.promise;
      const p3 = ctrlRace.refresh();
      provideDeferred.resolve({ lenses: [{ range: new Range(1, 1, 1, 2) }] });
      resolveDeferred.resolve({ range: new Range(1, 1, 1, 2) });
      await Promise.all([p1, p2, p3]);
      expect(ctrlRace.getLenses()[0].command?.title).toBe("Done");

      ctrlRace.dispose();
      ctrlRace.dispose();
      expect(await ctrlRace.refresh()).toEqual([]);
      expect(ctrlRace.invokeLens(lenses[0])).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 8. InlayHintsController
  // -------------------------------------------------------------------------

  describe("InlayHintsController", () => {
    it("projects type and parameter inlay hints as after/before decorations with padding and tooltips", async () => {
      const model = track(
        new TextModel(
          "const n = add(1, 2);",
          "typescript",
          Uri.parse("file:///hints.ts"),
        ),
      );
      const languages = track(new LanguageRegistry());

      const sampleHints: InlayHint[] = [
        {
          position: new Position(1, 8),
          label: ": number",
          kind: InlayHintKind.Type,
          paddingLeft: true,
          tooltip: "Inferred type",
        },
        {
          position: new Position(1, 15),
          label: [{ label: "a" }, { label: ":" }],
          kind: InlayHintKind.Parameter,
          paddingRight: true,
          tooltip: { value: "**param a**" },
        },
        {
          position: new Position(1, 18),
          label: "b:",
          kind: InlayHintKind.Parameter,
        },
      ];

      languages.registerInlayHintsProvider("typescript", {
        provideInlayHints() {
          return { hints: sampleHints };
        },
      });

      const controller = track(new InlayHintsController(model, languages));
      const events: number[] = [];
      controller.onDidChangeHints((h) => events.push(h.length));

      const hints = await controller.refresh(new Range(1, 1, 1, 21));
      expect(hints).toHaveLength(3);
      expect(controller.getHints()).toHaveLength(3);

      const decorations = model.getAllDecorations();
      expect(decorations).toHaveLength(3);
      expect(decorations[2].options.hoverMessage).toBeUndefined();

      const typeDec = decorations[0];
      expect(typeDec.options.after?.content).toBe(" : number");
      expect(typeDec.options.after?.inlineClassName).toBe(
        "four-editor-inlay-hint-type",
      );
      expect(typeDec.options.before).toBeUndefined();
      expect(typeDec.options.hoverMessage).toEqual({ value: "Inferred type" });

      const paramDec = decorations[1];
      expect(paramDec.options.before?.content).toBe("a: ");
      expect(paramDec.options.before?.inlineClassName).toBe(
        "four-editor-inlay-hint-parameter",
      );
      expect(paramDec.options.after).toBeUndefined();
      expect(paramDec.options.hoverMessage).toEqual({ value: "**param a**" });

      controller.clear();
      controller.clear();
      expect(model.getAllDecorations()).toHaveLength(0);
      expect(events).toEqual([3, 0]);

      // Stale cancellation and dispose.
      const deferred = createDeferred<{ hints: InlayHint[] }>();
      const langRace = track(new LanguageRegistry());
      let calls = 0;
      langRace.registerInlayHintsProvider("typescript", {
        provideInlayHints() {
          calls++;
          if (calls === 1) return deferred.promise;
          return { hints: [sampleHints[0]] };
        },
      });
      const ctrlRace = track(new InlayHintsController(model, langRace));
      const r1 = ctrlRace.refresh(new Range(1, 1, 1, 10));
      const r2 = ctrlRace.refresh(new Range(1, 1, 1, 10));
      await r2;
      deferred.resolve({ hints: sampleHints });
      await r1;
      expect(ctrlRace.getHints()).toHaveLength(1);

      ctrlRace.dispose();
      ctrlRace.dispose();
      expect(model.getAllDecorations()).toHaveLength(0);
      expect(await ctrlRace.refresh(new Range(1, 1, 1, 10))).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // 9. PeekController
  // -------------------------------------------------------------------------

  describe("PeekController", () => {
    it("peeks definitions and references with view zones, preview lines, revealDefinition, and navigation", async () => {
      const registry = new ModelRegistry();
      const uriMain = Uri.parse("file:///main.ts");
      const uriLib = Uri.parse("file:///lib.ts");
      const modelMain = track(
        registry.createModel("callTarget();\n", "typescript", uriMain),
      );
      track(
        registry.createModel(
          "export function callTarget() {}\nexport function overload() {}",
          "typescript",
          uriLib,
        ),
      );

      const languages = track(new LanguageRegistry());
      const viewZones = track(new ViewZoneManager());

      let defsMode: "none" | "single" | "multi" = "multi";
      languages.registerDefinitionProvider("typescript", {
        provideDefinition() {
          if (defsMode === "none") return null;
          const link1: LocationLink = {
            uri: uriLib,
            range: new Range(1, 1, 1, 32),
            targetSelectionRange: new Range(1, 17, 1, 27),
          };
          if (defsMode === "single") return [link1];
          return [
            link1,
            {
              uri: uriLib,
              range: new Range(2, 1, 2, 30),
            },
            {
              uri: Uri.parse("file:///external.ts"),
              range: new Range(1, 1, 1, 5),
            },
          ];
        },
      });

      languages.registerReferenceProvider("typescript", {
        provideReferences(_m, _pos, ctx) {
          if (!ctx.includeDeclaration) {
            return [{ uri: uriMain, range: new Range(1, 1, 1, 11) }];
          }
          return [
            { uri: uriLib, range: new Range(1, 17, 1, 27) },
            { uri: uriMain, range: new Range(1, 1, 1, 11) },
          ];
        },
      });

      const controller = track(
        new PeekController(modelMain, languages, viewZones, registry),
      );

      // Closed state guards.
      expect(controller.getSelectedResult()).toBeNull();
      controller.selectNext();
      controller.selectPrev();
      controller.selectIndex(0);

      // Multi-definition peek.
      const defState = await controller.peekDefinition(new Position(1, 3));
      expect(defState.visible).toBe(true);
      expect(defState.title).toBe("Definitions");
      expect(defState.results).toHaveLength(3);
      expect(defState.results[0].previewLine).toBe(
        "export function callTarget() {}",
      );
      expect(defState.results[0].targetSelectionRange).toEqual(
        new Range(1, 17, 1, 27),
      );
      expect(defState.results[2].previewLine).toBeUndefined();
      expect(defState.viewZoneId).not.toBeNull();
      expect(viewZones.getZones()).toHaveLength(1);

      // Navigation.
      controller.selectNext();
      expect(controller.getState().selectedIndex).toBe(1);
      controller.selectPrev();
      expect(controller.getState().selectedIndex).toBe(0);
      controller.selectPrev();
      expect(controller.getState().selectedIndex).toBe(2);
      controller.selectIndex(1);
      controller.selectIndex(1); // same -> no-op
      controller.selectIndex(99); // invalid -> no-op
      expect(controller.getSelectedResult()?.range).toEqual(
        new Range(2, 1, 2, 30),
      );

      // Peek references replaces existing peek view zone.
      const refState = await controller.peekReferences(
        new Position(1, 3),
        false,
      );
      expect(refState.title).toBe("References");
      expect(refState.results).toHaveLength(1);
      expect(refState.results[0].previewLine).toBe("callTarget();");
      expect(viewZones.getZones()).toHaveLength(1);

      // revealDefinition with single result closes peek and returns target directly.
      defsMode = "single";
      const single = await controller.revealDefinition(new Position(1, 3));
      expect(single?.uri.toString()).toBe(uriLib.toString());
      expect(controller.getState().visible).toBe(false);
      expect(viewZones.getZones()).toHaveLength(0);

      // revealDefinition with multiple results opens peek and returns first target.
      defsMode = "multi";
      const multi = await controller.revealDefinition(new Position(1, 3));
      expect(multi?.uri.toString()).toBe(uriLib.toString());
      expect(controller.getState().visible).toBe(true);
      expect(viewZones.getZones()).toHaveLength(1);

      // Empty peekDefinition closes previously open peek.
      defsMode = "none";
      expect(
        (await controller.peekDefinition(new Position(1, 3))).visible,
      ).toBe(false);
      expect(viewZones.getZones()).toHaveLength(0);
      expect(await controller.revealDefinition(new Position(1, 3))).toBeNull();

      // Stale cancellation on peekDefinition/peekReferences/revealDefinition and dispose.
      const d1 = createDeferred<LocationLink[]>();
      const dRef = createDeferred<LocationLink[]>();
      const dRev = createDeferred<LocationLink[]>();
      const langRace = track(new LanguageRegistry());
      let calls = 0;
      langRace.registerDefinitionProvider("typescript", {
        provideDefinition() {
          calls++;
          if (calls === 1) return d1.promise;
          if (calls === 3) return dRev.promise;
          return [{ uri: uriMain, range: new Range(1, 1, 1, 5) }];
        },
      });
      langRace.registerReferenceProvider("typescript", {
        provideReferences: () => dRef.promise,
      });
      const peekRace = track(new PeekController(modelMain, langRace));
      const p1 = peekRace.peekDefinition(new Position(1, 1));
      const p2 = peekRace.peekDefinition(new Position(1, 2));
      await p2;
      d1.resolve([{ uri: uriLib, range: new Range(1, 1, 1, 2) }]);
      await p1;
      expect(peekRace.getState().results[0].uri.equals(uriMain)).toBe(true);

      const pr1 = peekRace.peekReferences(new Position(1, 1));
      peekRace.close();
      dRef.resolve([{ uri: uriMain, range: new Range(1, 1, 1, 2) }]);
      expect((await pr1).visible).toBe(false);

      const rv1 = peekRace.revealDefinition(new Position(1, 1));
      peekRace.close();
      dRev.resolve([{ uri: uriMain, range: new Range(1, 1, 1, 2) }]);
      expect(await rv1).toBeNull();

      peekRace.close();
      peekRace.close();
      peekRace.dispose();
      peekRace.dispose();
      expect((await peekRace.peekDefinition(new Position(1, 1))).visible).toBe(
        false,
      );
      expect((await peekRace.peekReferences(new Position(1, 1))).visible).toBe(
        false,
      );
      expect(await peekRace.revealDefinition(new Position(1, 1))).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // 10. RenameController
  // -------------------------------------------------------------------------

  describe("RenameController", () => {
    it("handles prepare, rejectReason, word fallback, validation, commit, and cancellation", async () => {
      const registry = new ModelRegistry();
      const uri1 = Uri.parse("file:///r1.ts");
      const uri2 = Uri.parse("file:///r2.ts");
      const model1 = track(
        registry.createModel("const oldName = 1;\n   ", "typescript", uri1),
      );
      const model2 = track(
        registry.createModel("console.log(oldName);", "typescript", uri2),
      );
      const languages = track(new LanguageRegistry());

      let prepareMode: "ok" | "reject" | "null" = "ok";
      let editMode: "ok" | "reject" | "null" = "ok";

      languages.registerRenameProvider("typescript", {
        resolveRenameLocation(_m, _pos) {
          if (prepareMode === "null") return null;
          if (prepareMode === "reject") {
            return {
              range: new Range(1, 1, 1, 6),
              text: "const",
              rejectReason: "Cannot rename keyword.",
            } as RenameLocation;
          }
          return {
            range: new Range(1, 7, 1, 14),
            text: "oldName",
          };
        },
        provideRenameEdits(_m, _pos, newName) {
          if (editMode === "null") return null;
          if (editMode === "reject") {
            return {
              edits: [],
              rejectReason: "Invalid identifier.",
            } as WorkspaceEdit;
          }
          return {
            edits: [
              {
                resource: uri1,
                textEdit: { range: new Range(1, 7, 1, 14), text: newName },
              },
              {
                resource: uri2,
                textEdit: { range: new Range(1, 13, 1, 20), text: newName },
              },
            ],
          };
        },
      });

      const controller = track(
        new RenameController(model1, languages, registry),
      );

      // Inactive commit & setInputValue guards.
      controller.setInputValue("ignored");
      expect((await controller.commit()).applied).toBe(false);

      // Prepare rejectReason.
      prepareMode = "reject";
      const rejected = await controller.startRename(new Position(1, 2));
      expect(rejected.visible).toBe(false);
      expect(rejected.errorMessage).toBe("Cannot rename keyword.");
      controller.cancel();
      expect(controller.getState().errorMessage).toBeNull();

      // Fallback to getWordAtPosition when resolveRenameLocation returns null.
      prepareMode = "null";
      const whitespace = await controller.startRename(new Position(2, 2));
      expect(whitespace.visible).toBe(false);
      expect(whitespace.errorMessage).toBe("No renameable symbol at cursor.");

      const fallbackWord = await controller.startRename(new Position(1, 8));
      expect(fallbackWord.visible).toBe(true);
      expect(fallbackWord.currentName).toBe("oldName");
      expect(fallbackWord.range).toEqual(new Range(1, 7, 1, 14));

      // Empty name validation.
      controller.setInputValue("   ");
      const emptyCommit = await controller.commit();
      expect(emptyCommit.applied).toBe(false);
      expect(emptyCommit.errorMessage).toBe("New name cannot be empty.");

      // Provider returns null edit.
      controller.setInputValue("newName");
      editMode = "null";
      const nullCommit = await controller.commit();
      expect(nullCommit.applied).toBe(false);
      expect(nullCommit.errorMessage).toBe("No rename edits provided.");

      // Provider returns rejected edit.
      editMode = "reject";
      const rejectCommit = await controller.commit();
      expect(rejectCommit.applied).toBe(false);
      expect(rejectCommit.errorMessage).toBe("Invalid identifier.");

      // Successful resolveRenameLocation + multi-file commit.
      prepareMode = "ok";
      editMode = "ok";
      const prepared = await controller.startRename(new Position(1, 9));
      expect(prepared.visible).toBe(true);
      controller.setInputValue("renamedVar");
      const okCommit = await controller.commit();
      expect(okCommit).toEqual({
        applied: true,
        editCount: 2,
        errorMessage: null,
      });
      expect(model1.getLineContent(1)).toBe("const renamedVar = 1;");
      expect(model2.getValue()).toBe("console.log(renamedVar);");
      expect(controller.getState().visible).toBe(false);

      // Cancellation during async startRename and commit + dispose.
      const dStart = createDeferred<RenameLocation | null>();
      const dCommit = createDeferred<WorkspaceEdit | null>();
      const langRace = track(new LanguageRegistry());
      langRace.registerRenameProvider("typescript", {
        resolveRenameLocation: () => dStart.promise,
        provideRenameEdits: () => dCommit.promise,
      });
      const ctrlRace = track(new RenameController(model1, langRace));
      const sp = ctrlRace.startRename(new Position(1, 8));
      ctrlRace.cancel();
      dStart.resolve({ range: new Range(1, 7, 1, 17), text: "renamedVar" });
      expect((await sp).visible).toBe(false);

      // Start cleanly via fallback then cancel during commit.
      const langRace2 = track(new LanguageRegistry());
      langRace2.registerRenameProvider("typescript", {
        provideRenameEdits: () => dCommit.promise,
      });
      const ctrlRace2 = track(new RenameController(model1, langRace2));
      await ctrlRace2.startRename(new Position(1, 8));
      const cp = ctrlRace2.commit();
      ctrlRace2.cancel();
      dCommit.resolve({ edits: [] });
      expect(await cp).toEqual({
        applied: false,
        editCount: 0,
        errorMessage: null,
      });

      ctrlRace2.dispose();
      ctrlRace2.dispose();
      expect((await ctrlRace2.startRename(new Position(1, 8))).visible).toBe(
        false,
      );
    });
  });

  // -------------------------------------------------------------------------
  // 11. CommandPaletteController
  // -------------------------------------------------------------------------

  describe("CommandPaletteController", () => {
    it("opens, filters, navigates with wrap-around, executes selected action, and disposes", async () => {
      const commands = track(new CommandRegistry());
      const keybindings = track(new KeybindingService());
      const contextKeys = track(new ContextKeyService());
      const actions = track(
        new ActionRegistry(commands, keybindings, contextKeys),
      );

      const executed: string[] = [];
      actions.addAction({
        id: "editor.format",
        label: "Format Document",
        category: "Format",
        keybindings: [KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF],
        run: () => {
          executed.push("format");
        },
      });
      actions.addAction({
        id: "editor.foldAll",
        label: "Fold All",
        run: async () => {
          await Promise.resolve();
          executed.push("foldAll");
        },
      });
      actions.addAction({
        id: "editor.unfoldAll",
        label: "Unfold All",
        run: () => {
          executed.push("unfoldAll");
        },
      });

      const paletteModel = new CommandPaletteModel(actions, keybindings);
      const controller = track(new CommandPaletteController(paletteModel));
      const visibilityLog: boolean[] = [];
      controller.onDidChangeState((s) => visibilityLog.push(s.visible));

      // Closed no-op guards.
      controller.setQuery("fold");
      controller.selectNext();
      controller.selectPrev();
      controller.close();
      expect(await controller.acceptSelected()).toBe(false);

      // Open with all items.
      controller.open();
      expect(controller.getState().visible).toBe(true);
      expect(controller.getState().items).toHaveLength(3);
      expect(controller.getState().selectedIndex).toBe(0);

      // Wrap-around navigation.
      controller.selectPrev();
      expect(controller.getState().selectedIndex).toBe(2);
      controller.selectNext();
      expect(controller.getState().selectedIndex).toBe(0);

      // Filter with no results.
      controller.setQuery("nonexistent-xyz");
      expect(controller.getState().items).toEqual([]);
      expect(controller.getState().selectedIndex).toBe(-1);
      controller.selectNext();
      controller.selectPrev();
      expect(await controller.acceptSelected()).toBe(false);

      // Filter and accept async action.
      controller.setQuery("Fold All");
      expect(controller.getState().items[0].id).toBe("editor.foldAll");
      expect(await controller.acceptSelected()).toBe(true);
      expect(executed).toEqual(["foldAll"]);
      expect(controller.getState().visible).toBe(false);

      // Open with initial query that matches nothing -> selectedIndex -1.
      controller.open("zzz");
      expect(controller.getState().selectedIndex).toBe(-1);
      controller.close();

      // Dispose prevents further opens.
      controller.dispose();
      controller.dispose();
      controller.open();
      expect(controller.getState().visible).toBe(false);
    });
  });
});
