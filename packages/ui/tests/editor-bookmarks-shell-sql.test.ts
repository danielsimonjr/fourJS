import { describe, expect, it } from "vitest";
import {
  CompletionTriggerKind,
  EditorBookmarkManager,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  Position,
  SHELL_LANGUAGE_CONFIGURATION,
  SHELL_MONARCH_LANGUAGE,
  SQL_LANGUAGE_CONFIGURATION,
  SQL_MONARCH_LANGUAGE,
  TextModel,
  analyzeShellText,
  analyzeSqlText,
  formatSqlText,
  registerShellLanguage,
  registerShellLanguageFeatures,
  registerSqlLanguage,
  registerSqlLanguageFeatures,
} from "../src/editor/index.js";
import { CancellationTokenSource } from "../src/editor/model/uri-events.js";

const token = new CancellationTokenSource().token;
const invokeContext = { triggerKind: CompletionTriggerKind.Invoke };

describe("@fourjs/ui/editor EditorBookmarkManager", () => {
  it("toggles, navigates with wrap-around, shifts on edits, and serializes safely", () => {
    const manager = new EditorBookmarkManager();
    const events: number[] = [];
    const sub = manager.onDidChange((bms) => events.push(bms.length));

    const b1 = manager.add("file:///a.ts", 10, "Entry point");
    expect(b1.lineNumber).toBe(10);
    expect(b1.label).toBe("Entry point");
    manager.add("file:///a.ts", 3, "Imports");
    manager.add("file:///a.ts", 25);
    manager.add("file:///b.ts", 5, "Helper");

    expect(manager.list("file:///a.ts").map((b) => b.lineNumber)).toEqual([
      3, 10, 25,
    ]);
    expect(manager.list().length).toBe(4);

    expect(manager.nextBookmark("file:///a.ts", 3)?.lineNumber).toBe(10);
    expect(manager.nextBookmark("file:///a.ts", 25)?.lineNumber).toBe(3); // wrap
    expect(manager.prevBookmark("file:///a.ts", 10)?.lineNumber).toBe(3);
    expect(manager.prevBookmark("file:///a.ts", 3)?.lineNumber).toBe(25); // wrap
    expect(manager.nextBookmark("file:///none.ts", 1)).toBeNull();
    expect(manager.prevBookmark("file:///none.ts", 1)).toBeNull();

    // Insert 4 lines at line 5 -> 10 becomes 14, 25 becomes 29, 3 unchanged
    manager.adjustForLineEdit("file:///a.ts", 5, 4);
    expect(manager.list("file:///a.ts").map((b) => b.lineNumber)).toEqual([
      3, 14, 29,
    ]);

    // Delete 5 lines starting at line 12 -> removes line 14, shifts 29 -> 24
    manager.adjustForLineEdit("file:///a.ts", 12, -5);
    expect(manager.list("file:///a.ts").map((b) => b.lineNumber)).toEqual([
      3, 24,
    ]);
    // Zero delta is no-op
    manager.adjustForLineEdit("file:///a.ts", 1, 0);

    // Toggle removes existing, then adds back
    expect(manager.toggle("file:///a.ts", 3)).toBe(false);
    expect(manager.toggle("file:///a.ts", 3, "Re-added")).toBe(true);
    expect(manager.remove("file:///a.ts", 999)).toBe(false);

    const json = manager.toJson();
    const restored = new EditorBookmarkManager();
    expect(restored.fromJson(json)).toBe(3);
    expect(restored.list("file:///b.ts")[0]?.label).toBe("Helper");

    expect(() => manager.add("  ", 1)).toThrow();
    expect(() => manager.add("file:///a.ts", 0)).toThrow();
    expect(() => restored.fromJson("{bad")).toThrow();
    expect(() => restored.fromJson("{}")).toThrow();
    expect(() => restored.fromJson("[null]")).toThrow();
    expect(() =>
      restored.fromJson(JSON.stringify([{ uri: "", lineNumber: 1 }])),
    ).toThrow();

    manager.clear("file:///b.ts");
    expect(manager.list("file:///b.ts").length).toBe(0);
    manager.clear();
    expect(manager.list().length).toBe(0);
    sub.dispose();
    expect(events.length).toBeGreaterThan(3);
  });
});

describe("@fourjs/ui/editor Shell language service", () => {
  it("analyzes functions, exports, folds, and block/quote diagnostics", () => {
    const sh = [
      "#!/usr/bin/env bash",
      "# Build script",
      "# Line 2",
      "export BUILD_ENV=release",
      "function build_all() {",
      "  if [ -d dist ]; then",
      "    echo 'building'",
      "  fi",
      "}",
      "build_all() {",
      "  echo duplicate",
      "}",
      "for x in 1 2; do",
      '  echo "unterminated',
      "fi",
      "done",
      "while true; do",
    ].join("\n");

    const res = analyzeShellText(sh);
    expect(res.functions.length).toBe(2);
    expect(res.variables.some((v) => v.name === "BUILD_ENV")).toBe(true);
    expect(res.symbols.some((s) => s.name === "build_all")).toBe(true);
    expect(res.foldingRanges.length).toBeGreaterThanOrEqual(2);

    const msgs = res.diagnostics.map((d) => d.message);
    expect(msgs.some((m) => m.includes("Duplicate function 'build_all'"))).toBe(
      true,
    );
    expect(msgs.some((m) => m.includes("Unterminated double-quoted"))).toBe(
      true,
    );
    expect(msgs.some((m) => m.includes("Unexpected 'fi'"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unclosed 'while'"))).toBe(true);
  });

  it("registers Shell language, hover, completions, and live diagnostics", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const langDisp = registerShellLanguage(registry);
    expect(SHELL_MONARCH_LANGUAGE.tokenizer.root.length).toBeGreaterThan(0);
    expect(SHELL_LANGUAGE_CONFIGURATION.comments?.lineComment).toBe("#");
    expect(registry.getLanguages().some((l) => l.id === "shell")).toBe(true);

    const handle = registerShellLanguageFeatures(registry, {
      markerService: markers,
      owner: "sh-test",
    });

    const model = new TextModel(
      [
        "export APP_NAME=fourjs",
        "deploy() {",
        "  echo $APP_NAME",
        "}",
        "if true; then",
      ].join("\n"),
      "shell",
    );
    const attached = handle.attachModel(model);
    expect(
      markers.getModelMarkers({ resource: model.uri, owner: "sh-test" }).length,
    ).toBe(1);

    const syms = await registry.provideDocumentSymbols(model, token);
    expect(syms.some((s) => s.name === "deploy")).toBe(true);

    const folds = await registry.provideFoldingRanges(model, {}, token);
    expect(folds.length).toBeGreaterThanOrEqual(1);

    const echoHover = await registry.provideHover(
      model,
      new Position(3, 4),
      token,
    );
    expect(echoHover[0]?.contents[0]?.value).toContain("echo");

    const fnHover = await registry.provideHover(
      model,
      new Position(2, 2),
      token,
    );
    expect(fnHover[0]?.contents[0]?.value).toContain("deploy");

    const varHover = await registry.provideHover(
      model,
      new Position(1, 10),
      token,
    );
    expect(varHover[0]?.contents[0]?.value).toContain("APP_NAME");

    const noHover = await registry.provideHover(
      model,
      new Position(4, 1),
      token,
    );
    expect(noHover).toEqual([]);

    const comp = await registry.provideCompletionItems(
      model,
      new Position(3, 5),
      invokeContext,
      token,
    );
    expect(comp.suggestions.some((s) => s.label === "echo")).toBe(true);
    expect(comp.suggestions.some((s) => s.label === "deploy")).toBe(true);
    expect(comp.suggestions.some((s) => s.label === "APP_NAME")).toBe(true);

    attached.dispose();
    attached.dispose();
    handle.dispose();
    langDisp.dispose();
    langDisp.dispose();
    model.dispose();
  });
});

describe("@fourjs/ui/editor SQL language service", () => {
  it("analyzes tables, views, folds, formatting, and SQL safety diagnostics", () => {
    const sql = [
      "-- Schema definitions",
      "-- Version 1",
      "create table users (",
      "  id int primary key,",
      "  name text",
      ");",
      "CREATE TABLE users (id int);",
      "CREATE VIEW active_users AS SELECT id FROM users;",
      "DELETE FROM users;",
      "UPDATE users SET name = 'x';",
      "SELECT (1 + 2;",
      "SELECT 'unterminated;",
      "/* unclosed comment",
    ].join("\n");

    const res = analyzeSqlText(sql);
    expect(res.objects.some((o) => o.name === "users")).toBe(true);
    expect(res.objects.some((o) => o.name === "active_users")).toBe(true);
    expect(res.symbols.length).toBeGreaterThanOrEqual(2);
    expect(res.foldingRanges.length).toBeGreaterThanOrEqual(2);

    const msgs = res.diagnostics.map((d) => d.message);
    expect(msgs.some((m) => m.includes("Duplicate CREATE TABLE 'users'"))).toBe(
      true,
    );
    expect(msgs.some((m) => m.includes("DELETE without WHERE"))).toBe(true);
    expect(msgs.some((m) => m.includes("UPDATE without WHERE"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unbalanced parenthesis"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unterminated string literal"))).toBe(
      true,
    );
    expect(msgs.some((m) => m.includes("Unclosed block comment"))).toBe(true);

    const formatted = formatSqlText(
      "select id, 'select literal' from users where id = 1; -- select note\n",
    );
    expect(formatted).toContain(
      "SELECT id, 'select literal' FROM users WHERE id = 1;",
    );
    expect(formatted).toContain("-- select note");
  });

  it("registers SQL language, providers, formatting, and live diagnostics", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const langDisp = registerSqlLanguage(registry);
    expect(SQL_MONARCH_LANGUAGE.tokenizer.root.length).toBeGreaterThan(0);
    expect(SQL_LANGUAGE_CONFIGURATION.comments?.lineComment).toBe("--");
    expect(registry.getLanguages().some((l) => l.id === "sql")).toBe(true);

    const handle = registerSqlLanguageFeatures(registry, {
      markerService: markers,
      owner: "sql-test",
    });

    const model = new TextModel(
      [
        "create table scenes (id int);",
        "select id from scenes where id = 1;",
        "delete from scenes;",
      ].join("\n"),
      "sql",
    );
    const attached = handle.attachModel(model);
    expect(
      markers
        .getModelMarkers({ resource: model.uri, owner: "sql-test" })
        .some((m) => m.severity === MarkerSeverity.Warning),
    ).toBe(true);

    const syms = await registry.provideDocumentSymbols(model, token);
    expect(syms.some((s) => s.name === "scenes")).toBe(true);

    const kwHover = await registry.provideHover(
      model,
      new Position(2, 2),
      token,
    );
    expect(kwHover[0]?.contents[0]?.value).toContain("SELECT");

    const tblHover = await registry.provideHover(
      model,
      new Position(2, 18),
      token,
    );
    expect(tblHover[0]?.contents[0]?.value).toContain("scenes");

    const noHover = await registry.provideHover(
      model,
      new Position(2, 34),
      token,
    );
    expect(noHover).toEqual([]);

    const comp = await registry.provideCompletionItems(
      model,
      new Position(2, 18),
      invokeContext,
      token,
    );
    expect(comp.suggestions.some((s) => s.label === "SELECT")).toBe(true);
    expect(comp.suggestions.some((s) => s.label === "scenes")).toBe(true);

    const edits = await registry.provideDocumentFormattingEdits(
      model,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits.length).toBe(1);
    expect(edits[0].text).toContain("SELECT id FROM scenes");

    const cleanModel = new TextModel("SELECT 1;", "sql");
    expect(
      await registry.provideDocumentFormattingEdits(
        cleanModel,
        { tabSize: 2, insertSpaces: true },
        token,
      ),
    ).toEqual([]);
    cleanModel.dispose();

    attached.dispose();
    attached.dispose();
    handle.dispose();
    langDisp.dispose();
    langDisp.dispose();
    model.dispose();
  });
});
