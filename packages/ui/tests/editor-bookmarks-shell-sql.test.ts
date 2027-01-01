import { describe, expect, it, vi } from "vitest";
import {
  type EditorBookmark,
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

describe("@fourjs/ui/editor Shell analysis of valid scripts", () => {
  it.each([
    ["a multi-line string", 'echo "one\nif two\n# three\nfour"\nexit 0'],
    ["an escaped quote", 'echo "a \\" b"'],
    ["a heredoc", "cat <<EOF\ndon't stop if done\nEOF\necho ok"],
    ["a quoted heredoc", "cat <<'END'\n\"\nEND"],
    ["an indented heredoc", "cat <<-EOF\n\tit's\n\tEOF\necho ok"],
    ["a here-string", "cat <<< word\necho ok"],
    ["a shift", "x=$((1 << y))\ny=1"],
    ["keywords as arguments", "echo waiting for done\ngit log --until now"],
    ["keywords in file names", "./run-if.sh\nsource for.sh"],
    ["an argument after an expansion", "echo $(date) done\necho ${x} fi"],
    ["a keyword as a case pattern", "case $1 in\n  done) echo x;;\nesac"],
    ["one-line blocks", "if a; then b; fi; for i in 1; do c; done"],
    ["nested blocks", "while ! a; do if b; then (if c; then d; fi); fi; done"],
  ])("reports nothing for %s", (_name, text) => {
    expect(analyzeShellText(text).diagnostics).toEqual([]);
  });

  it("reports an unclosed string on its first line and continues", () => {
    const found = analyzeShellText('echo "open\nif true; then').diagnostics;
    expect(found.map((d) => [d.startLineNumber, d.message])).toEqual([
      [1, "Unterminated double-quoted string."],
      [2, "Unclosed 'if' block starting on line 2."],
    ]);
  });

  it("records one-line and nested functions with their own ranges", () => {
    const text = "a() { echo; }\nb() {\n  c() {\n    :\n  }\n}\nd() { :; }";
    const spans = analyzeShellText(text).functions.map((f) => [
      f.name,
      f.lineNumber,
      f.endLine,
    ]);
    expect(spans).toEqual([
      ["a", 1, 1],
      ["c", 3, 5],
      ["b", 2, 6],
      ["d", 7, 7],
    ]);
  });
});

describe("@fourjs/ui/editor SQL text fidelity", () => {
  it.each([
    ["quoted identifiers", 'SELECT "order", `key`, [index] FROM "table";'],
    ["a multi-line string", "SELECT 'first  \nselect from  \nlast';"],
    ["a dollar-quoted body", "AS $fn$ select 'x  \n from $fn$;"],
    ["bind parameters", "SELECT a FROM b WHERE c = :limit AND d = @set;"],
    ["a block comment", "/* select  \n from */"],
    ["line endings", "SELECT 1;\r\nSELECT 2;\r\n"],
  ])("does not change %s", (_name, text) => {
    expect(formatSqlText(text)).toBe(text);
  });

  it("formats code around protected text", () => {
    expect(formatSqlText('select "from" from t  \n\n\n')).toBe(
      'SELECT "from" FROM t\n',
    );
    expect(formatSqlText("select 1  -- from  \r\nfrom t")).toBe(
      "SELECT 1  -- from\r\nFROM t",
    );
  });

  it.each([
    ["a multi-line string", "INSERT INTO t VALUES ('a\n;(b');"],
    ["punctuation in an identifier", 'SELECT "a;(b" FROM t;'],
    ["a dollar-quoted body", "DO $$ BEGIN; (; END $$;"],
  ])("reports nothing for %s", (_name, text) => {
    expect(analyzeSqlText(text).diagnostics).toEqual([]);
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

describe("@fourjs/ui/editor bookmark import", () => {
  it("notifies listeners once", () => {
    const source = new EditorBookmarkManager();
    for (let line = 1; line <= 5; line++) source.add("file:///a.ts", line);
    const target = new EditorBookmarkManager();
    const sizes: number[] = [];
    target.onDidChange((bookmarks) => sizes.push(bookmarks.length));
    expect(target.fromJson(source.toJson())).toBe(5);
    expect(target.fromJson("[]")).toBe(0);
    expect(sizes).toEqual([5]);
  });
});

describe("@fourjs/ui/editor SQL statement analysis", () => {
  const messages = (sql: string): string[] =>
    analyzeSqlText(sql).diagnostics.map((d) => d.message);

  it("finds a WHERE only in the outer statement", () => {
    for (const sql of [
      "UPDATE users SET name = (SELECT name FROM d WHERE id = 1);",
      'DELETE FROM "where";',
      'UPDATE users SET "where" = 1;',
      "DELETE FROM users RETURNING (SELECT 1 WHERE true);",
    ]) {
      expect(messages(sql), sql).toEqual([
        expect.stringContaining("without WHERE"),
      ]);
    }
    for (const sql of [
      "UPDATE users SET a = (SELECT 1) WHERE id = 1;",
      "DELETE/*note*/FROM users WHERE id IN (SELECT 1);",
    ]) {
      expect(messages(sql), sql).toEqual([]);
    }
  });

  it("reads quoted names in full and ignores syntax inside them", () => {
    const sql = [
      'CREATE TABLE "order-items" (id INT);',
      'CREATE TABLE app."a""b" (id INT);',
      "CREATE VIEW [my view] AS SELECT 1;",
      "CREATE/*note*/TABLE `t;(` (id INT);",
      'SELECT "(";',
    ].join("\n");
    const result = analyzeSqlText(sql);
    expect(result.objects.map((o) => [o.kind, o.name, o.startLine])).toEqual([
      ["TABLE", "order-items", 1],
      ["TABLE", 'app.a"b', 2],
      ["VIEW", "my view", 3],
      ["TABLE", "t;(", 4],
    ]);
    expect(result.diagnostics).toEqual([]);
  });
});

describe("@fourjs/ui/editor Shell lines that continue", () => {
  it("does not read a continued argument as syntax", () => {
    for (const script of [
      "echo \\\ndone",
      'echo "a\nb" done',
      "echo a \\\n  fi \\\n  esac",
      "echo $(date) \\\n  done",
    ]) {
      expect(analyzeShellText(script).diagnostics, script).toEqual([]);
    }
    expect(analyzeShellText("echo \\\nA=1").variables).toEqual([]);
    expect(analyzeShellText("echo a\ndone").diagnostics).toHaveLength(1);
    expect(analyzeShellText("true && \\\n  done").diagnostics).toHaveLength(1);
  });

  it("gives a function the body that starts on a later line", () => {
    const result = analyzeShellText(
      "greet()\n\n# body\n{\n  echo hi\n}\nsub() (true)\nlast()",
    );
    expect(
      result.functions.map((f) => [f.name, f.lineNumber, f.endLine]),
    ).toEqual([
      ["greet", 1, 6],
      ["sub", 7, 7],
      ["last", 8, 8],
    ]);
    expect(result.foldingRanges).toContainEqual(
      expect.objectContaining({ start: 1, end: 6 }),
    );
    expect(analyzeShellText("a()\necho hi").functions).toEqual([
      expect.objectContaining({ name: "a", endLine: 1 }),
    ]);
  });
});

describe("SQL scanner and schema regressions", () => {
  it.each([
    [
      "select E'it\\'s from here' from t;",
      "SELECT E'it\\'s from here' FROM t;",
    ],
    [
      "select 1 /* outer /* inner */ select from here */ from t;",
      "SELECT 1 /* outer /* inner */ select from here */ FROM t;",
    ],
  ])("protects literal and nested-comment content in %s", (sql, formatted) => {
    expect(formatSqlText(sql)).toBe(formatted);
    expect(analyzeSqlText(sql).diagnostics).toEqual([]);
  });

  it("reports an unfinished dollar-quoted body and keeps its text verbatim", () => {
    const sql = "select $body$\n select from here; ((  \n";
    expect(
      analyzeSqlText(sql).diagnostics.map(({ message }) => message),
    ).toEqual(["Unterminated string literal."]);
    expect(formatSqlText(sql)).toBe("SELECT $body$\n select from here; ((  \n");
  });

  it.each(["DELETE FROM samples", "UPDATE samples SET size=2"])(
    "checks the outer WHERE after a CTE before %s",
    (operation) => {
      const withList =
        "WITH source AS (SELECT 1 WHERE true), v(n) AS (SELECT (2)) ";
      expect(analyzeSqlText(withList + operation + ";").diagnostics).toEqual([
        expect.objectContaining({
          message: expect.stringContaining("without WHERE"),
        }),
      ]);
      expect(
        analyzeSqlText(withList + operation + " WHERE id = 3;").diagnostics,
      ).toEqual([]);
      expect(
        analyzeSqlText(withList + "SELECT * FROM source;").diagnostics,
      ).toEqual([]);
    },
  );

  it("compares SQL identifiers by component and respects quoted case", () => {
    const sql = [
      'CREATE TABLE "Foo" (id int);',
      'CREATE TABLE "foo" (id int);',
      'CREATE TABLE "x.y" (id int);',
      "CREATE TABLE x.y (id int);",
      "CREATE TABLE FOO (id int);",
    ].join("\n");
    const diagnostics = analyzeSqlText(sql).diagnostics;
    expect(
      diagnostics.map(({ message, startLineNumber }) => [
        message,
        startLineNumber,
      ]),
    ).toEqual([["Duplicate CREATE TABLE 'FOO' (first defined on line 2).", 5]]);
  });

  it("inserts the original quoted identifier components from schema completion", async () => {
    const registry = new LanguageRegistry();
    const handle = registerSqlLanguageFeatures(registry);
    const model = new TextModel(
      'CREATE TABLE "order-items" (id int);\nCREATE TABLE "x.y" (id int);\nCREATE TABLE x.y (id int);\nSELECT * FROM ',
      "sql",
    );
    const { suggestions } = await registry.provideCompletionItems(
      model,
      new Position(4, 15),
      invokeContext,
      token,
    );
    const inserted = suggestions
      .filter(({ label }) => label === "order-items" || label === "x.y")
      .map(({ insertText }) => insertText);
    expect(inserted).toEqual(['"order-items"', '"x.y"', "x.y"]);
    handle.dispose();
    model.dispose();
  });
});

describe("shell parser regressions", () => {
  it("recognizes select loops", () => {
    expect(
      analyzeShellText("select fruit in apple pear; do echo fruit; done")
        .diagnostics,
    ).toEqual([]);
  });

  it("reads reserved words in case patterns as patterns", () => {
    const shell =
      "case $choice in\n  if|then) echo one;;\n  (esac) echo two;;\n  *) if test; then echo other; fi;;\nesac";
    expect(analyzeShellText(shell).diagnostics).toEqual([]);
  });

  it("consumes every heredoc body in redirection order", () => {
    const result = analyzeShellText(
      "cat <<FIRST <<-'SECOND'\nfirst\nFIRST\n\tif example; then\n\tSECOND\nOUT=1",
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.variables).toEqual([
      { name: "OUT", exported: false, lineNumber: 6 },
    ]);
  });

  it("diagnoses an unterminated heredoc at its redirection", () => {
    const result = analyzeShellText("cat <<END\nif this is body text; then");
    expect(
      result.diagnostics.map(({ message, startLineNumber }) => [
        message,
        startLineNumber,
      ]),
    ).toEqual([[expect.stringMatching(/unterminated.*heredoc.*END/i), 1]]);
  });

  it("requires then after if and elif conditions", () => {
    for (const shell of [
      "if true; echo hi; fi",
      "if true; then :; elif true; echo hi; fi",
    ]) {
      expect(
        analyzeShellText(shell).diagnostics.map(({ message }) => message),
      ).toEqual([expect.stringMatching(/expected.*then/i)]);
    }
  });

  it("reports and outlines a function whose body reaches EOF", () => {
    const result = analyzeShellText("a() {\n echo hi");
    expect(result.diagnostics.map(({ message }) => message)).toEqual([
      expect.stringMatching(/unclosed function.*a/i),
    ]);
    expect(result.functions).toEqual([
      { name: "a", lineNumber: 1, endLine: 2 },
    ]);
  });
});

describe.each([
  ["shell", "if true; then", registerShellLanguageFeatures],
  ["sql", "select (1;", registerSqlLanguageFeatures],
] as const)("%s live diagnostics ownership", (language, text, register) => {
  function modelWithDiagnostics() {
    const markers = new MarkerService();
    const handle = register(new LanguageRegistry(), { markerService: markers });
    const model = new TextModel(text, language);
    return { markers, handle, model };
  }

  it("retains markers until both subscriptions are released", () => {
    const { markers, handle, model } = modelWithDiagnostics();
    const first = handle.attachModel(model);
    const second = handle.attachModel(model);
    first.dispose();
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(1);
    second.dispose();
    expect(markers.getModelMarkers({ resource: model.uri })).toEqual([]);
    model.dispose();
    handle.dispose();
  });

  it("does not reattach after feature disposal", () => {
    const { markers, handle, model } = modelWithDiagnostics();
    handle.dispose();
    const refresh = vi.spyOn(markers, "setModelMarkers");
    const attachment = handle.attachModel(model);
    model.setValue(text + "\n");
    expect(refresh).not.toHaveBeenCalled();
    attachment.dispose();
    model.dispose();
  });

  it("cleans up diagnostics directly on model disposal", () => {
    const { markers, handle, model } = modelWithDiagnostics();
    const attachment = handle.attachModel(model);
    const refresh = vi.spyOn(markers, "setModelMarkers");
    model.dispose();
    expect(refresh.mock.calls.map(([, , entries]) => entries)).toEqual([[]]);
    attachment.dispose();
    handle.dispose();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("bookmark record and edit regressions", () => {
  const uri = "file:///scene.txt";
  it("keeps its line index intact when records are exposed", () => {
    const manager = new EditorBookmarkManager();
    const snapshots: (readonly EditorBookmark[])[] = [];
    manager.onDidChange((bookmarks) => snapshots.push(bookmarks));
    const added = manager.add(uri, 3);
    const records = [
      added,
      manager.list(uri)[0],
      manager.nextBookmark(uri, 1),
      manager.prevBookmark(uri, 4),
      snapshots[0][0],
    ];
    for (const record of records) {
      if (!record) throw new Error("Expected a bookmark record.");
      Reflect.set(record, "lineNumber", 9);
      expect(manager.nextBookmark(uri, 1)?.lineNumber).toBe(3);
    }
    manager.adjustForLineEdit(uri, 2, 2);
    Reflect.set(snapshots.at(-1)![0], "lineNumber", 9);
    expect(manager.remove(uri, 5)).toBe(true);
  });

  it("normalizes URIs for toggling, listing, shifting, removing and clearing", () => {
    const manager = new EditorBookmarkManager();
    const spacedUri = " " + uri + " ";
    expect(manager.toggle(spacedUri, 2)).toBe(true);
    expect(manager.toggle(spacedUri, 2)).toBe(false);
    manager.add(uri, 2);
    expect(manager.list(spacedUri)).toHaveLength(1);
    manager.adjustForLineEdit(spacedUri, 1, 1);
    expect(manager.nextBookmark(spacedUri, 1)?.lineNumber).toBe(3);
    expect(manager.remove(spacedUri, 3)).toBe(true);
    manager.add(uri, 4);
    manager.clear(spacedUri);
    expect(manager.list()).toEqual([]);
  });

  it("validates integer line edits atomically and keeps JSON round-trippable", () => {
    const manager = new EditorBookmarkManager();
    manager.add(uri, 2);
    manager.add(uri, Number.MAX_SAFE_INTEGER);
    const serialized = manager.toJson();
    const changed = vi.fn();
    manager.onDidChange(changed);
    for (const [start, delta] of [
      [1, 0.5],
      [1.5, 1],
      [1, Infinity],
      [1, 1],
    ]) {
      expect(() => manager.adjustForLineEdit(uri, start, delta)).toThrow(
        RangeError,
      );
      expect(manager.toJson()).toBe(serialized);
    }
    expect(changed).not.toHaveBeenCalled();
    const restored = new EditorBookmarkManager();
    expect(restored.fromJson(serialized)).toBe(2);
    expect(restored.list()).toEqual(manager.list());
  });
});
