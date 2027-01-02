import { describe, expect, it, vi } from "vitest";
import {
  CompletionItemInsertTextRule,
  CompletionItemKind,
  CompletionTriggerKind,
  EditorMacroRecorder,
  EditorMacroRegistry,
  INI_LANGUAGE_CONFIGURATION,
  INI_MONARCH_LANGUAGE,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  Position,
  Range,
  Selection,
  SnippetController,
  SnippetLibrary,
  SuggestController,
  TextModel,
  Uri,
  analyzeIniText,
  expandUserSnippet,
  formatIniText,
  registerIniLanguage,
  registerIniLanguageFeatures,
  type EditorMacroReplayTarget,
} from "../src/editor/index.js";
import { CancellationTokenSource } from "../src/editor/model/uri-events.js";

const token = new CancellationTokenSource().token;
const invokeContext = { triggerKind: CompletionTriggerKind.Invoke };

describe("@fourjs/ui/editor INI / .env language service", () => {
  it("analyzes sections, keys, symbols, folds, and diagnostics accurately", () => {
    const src = [
      "; Global comment",
      "# Second comment line",
      "APP_ENV=production",
      "APP_ENV=staging",
      "",
      "[renderer]",
      "backend = webgpu",
      "msaa = true",
      'title = "FourJS \\"Studio\\""',
      "inline_note = 123 # trailing note",
      "single_q = 'ok'",
      "empty_val =",
      "backend = webgl2",
      "badline",
      "=missing_key",
      'unterminated = "hello',
      "",
      "[]",
      "[unclosed",
      "[renderer]",
      "vsync: false",
    ].join("\n");

    const res = analyzeIniText(src);
    expect(res.sections.length).toBeGreaterThanOrEqual(2);
    expect(res.entries.some((e) => e.key === "APP_ENV")).toBe(true);
    expect(
      res.entries.some(
        (e) =>
          e.section === "renderer" &&
          e.key === "backend" &&
          e.value === "webgpu",
      ),
    ).toBe(true);
    expect(res.symbols.some((s) => s.name === "[renderer]")).toBe(true);
    expect(res.foldingRanges.length).toBeGreaterThanOrEqual(2);

    const msgs = res.diagnostics.map((d) => d.message);
    expect(msgs.some((m) => m.includes("Duplicate key 'APP_ENV'"))).toBe(true);
    expect(msgs.some((m) => m.includes("Duplicate key 'backend'"))).toBe(true);
    expect(msgs.some((m) => m.includes("Missing '=' or ':'"))).toBe(true);
    expect(msgs.some((m) => m.includes("Empty key name"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unterminated quoted value"))).toBe(
      true,
    );
    expect(msgs.some((m) => m.includes("Empty section name"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unclosed section header"))).toBe(true);
    expect(msgs.some((m) => m.includes("Duplicate section '[renderer]'"))).toBe(
      true,
    );
  });

  it("attaches keys below a malformed header to no section", () => {
    for (const header of ["[broken", "[]"]) {
      const result = analyzeIniText(
        [
          "root=0",
          "[good]",
          "a=1",
          header,
          "a=2",
          "root=3",
          "[next]",
          "b=4",
        ].join("\n"),
      );
      expect(result.entries.map((e) => [e.key, e.section])).toEqual([
        ["root", null],
        ["a", "good"],
        ["a", null],
        ["root", null],
        ["b", "next"],
      ]);
      expect(result.diagnostics, header).toHaveLength(1);
    }
  });

  it("formats INI text cleanly while preserving comments and quoted strings", () => {
    const raw = [
      "; header comment   ",
      "KEY=value   ",
      "",
      "",
      "[  graphics  ]   ",
      "  msaa=true  ",
      'label = "a = b"   ',
      "colon : 42  ",
    ].join("\n");

    const formatted = formatIniText(raw);
    expect(formatted).toBe(
      [
        "; header comment",
        "KEY = value",
        "",
        "[graphics]",
        "msaa = true",
        'label = "a = b"',
        "colon = 42",
      ].join("\n"),
    );

    const compact = formatIniText("a = 1\nb = 2\nempty =\nrawline", {
      spacesAroundSeparator: false,
    });
    expect(compact).toBe("a=1\nb=2\nempty=\nrawline");
  });

  it("keeps section names, comments, continuations and line endings", () => {
    // Each line is already formatted, so no character may change.
    for (const text of [
      "[a=b] ; see http://x",
      "[a] # k=v",
      "[unclosed: name",
      "path = one,\\\n  two:three=4\nnext = 1",
      "a = 1\r\nb = 2\r\n",
      "a = 1\n",
    ]) {
      expect(formatIniText(text)).toBe(text);
    }
    expect(formatIniText("[ a ]   ; note")).toBe("[a] ; note");
    expect(formatIniText("a=1\r\n\r\n\r\n")).toBe("a = 1\r\n");
  });

  it.each([
    ["file:///app/.env", "A=1\nB=2"],
    ["file:///app/.env.local", "A=1\nB=2"],
    ["file:///app/prod.env", "A=1\nB=2"],
    ["file:///app/env.ini", "A = 1\nB = 2"],
  ])("formats %s for its reader", async (uri, expected) => {
    const registry = new LanguageRegistry();
    const handle = registerIniLanguageFeatures(registry, {
      markerService: new MarkerService(),
    });
    const model = new TextModel("A=1\nB = 2", "ini", Uri.parse(uri));
    const edits = await registry.provideDocumentFormattingEdits(
      model,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits[0]?.text).toBe(expected);
    handle.dispose();
    model.dispose();
  });

  it("registers INI Monarch language, providers, and live diagnostics", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();

    const langDisp = registerIniLanguage(registry);
    expect(INI_MONARCH_LANGUAGE.tokenizer.root.length).toBeGreaterThan(0);
    expect(INI_LANGUAGE_CONFIGURATION.comments?.lineComment).toBe(";");
    expect(registry.getLanguages().some((l) => l.id === "ini")).toBe(true);

    const handle = registerIniLanguageFeatures(registry, {
      markerService: markers,
      owner: "ini-test",
    });

    const model = new TextModel(
      ["[render]", "shadows = true", "shadows = false", "mode = "].join("\n"),
      "ini",
    );
    const attached = handle.attachModel(model);
    expect(
      markers.getModelMarkers({ resource: model.uri, owner: "ini-test" })
        .length,
    ).toBe(1);

    const symbols = await registry.provideDocumentSymbols(model, token);
    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe("[render]");

    const folds = await registry.provideFoldingRanges(model, {}, token);
    expect(folds.length).toBeGreaterThanOrEqual(1);

    const hover = await registry.provideHover(model, new Position(2, 3), token);
    expect(hover.length).toBeGreaterThan(0);
    expect(hover[0]?.contents[0]?.value).toContain("shadows");

    const sectionHover = await registry.provideHover(
      model,
      new Position(1, 3),
      token,
    );
    expect(sectionHover[0]?.contents[0]?.value).toContain("[render]");

    const emptyHover = await registry.provideHover(
      model,
      new Position(2, 12),
      token,
    );
    expect(emptyHover).toEqual([]);

    const globalModel = new TextModel("GLOBAL = 1\n", "ini");
    const globalHover = await registry.provideHover(
      globalModel,
      new Position(1, 2),
      token,
    );
    expect(globalHover[0]?.contents[0]?.value).toContain("GLOBAL");
    const noEdits = await registry.provideDocumentFormattingEdits(
      new TextModel("GLOBAL = 1", "ini"),
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(noEdits).toEqual([]);
    globalModel.dispose();

    const valueCompletions = await registry.provideCompletionItems(
      model,
      new Position(4, 8),
      invokeContext,
      token,
    );
    expect(valueCompletions.suggestions.some((s) => s.label === "true")).toBe(
      true,
    );

    const keyCompletions = await registry.provideCompletionItems(
      model,
      new Position(2, 3),
      invokeContext,
      token,
    );
    expect(keyCompletions.suggestions.some((s) => s.label === "shadows")).toBe(
      true,
    );

    const edits = await registry.provideDocumentFormattingEdits(
      model,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits.length).toBe(1);

    model.setValue("[render]\nshadows = true\n");
    expect(
      markers
        .getModelMarkers({ resource: model.uri, owner: "ini-test" })
        .filter((m) => m.severity === MarkerSeverity.Warning).length,
    ).toBe(0);

    attached.dispose();
    attached.dispose();
    expect(
      markers.getModelMarkers({ resource: model.uri, owner: "ini-test" })
        .length,
    ).toBe(0);
    handle.dispose();
    langDisp.dispose();
    langDisp.dispose();
    model.dispose();
  });
});

describe("@fourjs/ui/editor Macro Recorder and Registry", () => {
  function createMockTarget(initial: string): {
    target: EditorMacroReplayTarget;
    model: TextModel;
    commands: string[];
  } {
    const model = new TextModel(initial, "plaintext");
    const commands: string[] = [];
    let pos = new Position(1, 1);
    let sel = new Selection(1, 1, 1, 1);
    const target: EditorMacroReplayTarget = {
      getModel: () => model,
      getPosition: () => pos,
      setPosition(p) {
        pos = new Position(p.lineNumber, p.column);
        sel = new Selection(p.lineNumber, p.column, p.lineNumber, p.column);
      },
      setSelection(s) {
        sel = new Selection(
          s.selectionStartLineNumber,
          s.selectionStartColumn,
          s.positionLineNumber,
          s.positionColumn,
        );
        pos = new Position(s.positionLineNumber, s.positionColumn);
      },
      executeEdits(_source, edits) {
        model.pushEditOperations(
          [sel],
          edits.map((e) => ({
            range: Range.lift(e.range),
            text: e.text,
            forceMoveMarkers: e.forceMoveMarkers,
          })),
          () => [sel],
        );
        return true;
      },
      trigger(_source, handlerId, payload) {
        if (
          handlerId === "type" &&
          typeof payload === "object" &&
          payload !== null &&
          "text" in payload &&
          typeof (payload as { text?: unknown }).text === "string"
        ) {
          const text = (payload as { text: string }).text;
          const r = new Range(
            sel.startLineNumber,
            sel.startColumn,
            sel.endLineNumber,
            sel.endColumn,
          );
          model.pushEditOperations([sel], [{ range: r, text }], () => [sel]);
          pos = new Position(pos.lineNumber, pos.column + text.length);
          sel = new Selection(
            pos.lineNumber,
            pos.column,
            pos.lineNumber,
            pos.column,
          );
          return;
        }
        commands.push(handlerId);
      },
      executeCommand(_source, commandId) {
        commands.push(commandId);
      },
    };
    return { target, model, commands };
  }

  it("records, pauses, resumes, serializes, and replays editor macros", () => {
    const recorder = new EditorMacroRecorder();
    expect(recorder.isRecording).toBe(false);
    recorder.pause();
    recorder.resume();
    recorder.recordType("ignored-before-start");
    recorder.recordCommand("ignored");
    recorder.recordCursor(new Position(1, 1));
    recorder.recordSelection(new Selection(1, 1, 1, 1));
    recorder.recordEdit(new Range(1, 1, 1, 1), "");
    recorder.start();
    expect(recorder.isRecording).toBe(true);

    recorder.recordType("hello");
    recorder.recordCommand("editor.action.commentLine", { toggle: true });
    recorder.pause();
    expect(recorder.isPaused).toBe(true);
    recorder.recordType("ignored");
    recorder.resume();
    expect(recorder.isPaused).toBe(false);
    recorder.recordCursor(new Position(1, 6));
    recorder.recordType("!");
    recorder.recordSelection(new Selection(1, 1, 1, 7));
    recorder.recordEdit(new Range(1, 1, 1, 1), ">");

    expect(recorder.stepCount).toBe(6);
    const macro = recorder.stop("greet", "Insert greeting");
    expect(recorder.isRecording).toBe(false);
    expect(macro.name).toBe("greet");
    expect(macro.steps.length).toBe(6);

    const registry = new EditorMacroRegistry();
    registry.register(macro);
    expect(registry.get("greet")?.description).toBe("Insert greeting");
    expect(registry.list().length).toBe(1);

    const json = registry.toJson();
    const restored = new EditorMacroRegistry();
    const loadedCount = restored.fromJson(json);
    expect(loadedCount).toBe(1);

    const { target, model, commands } = createMockTarget("");
    const result = restored.replay("greet", target, { count: 2 });
    expect(result.executedSteps).toBe(12);
    expect(result.iterations).toBe(2);
    expect(result.truncated).toBe(false);
    expect(commands).toEqual([
      "editor.action.commentLine",
      "editor.action.commentLine",
    ]);
    expect(model.getValue()).toContain("hello");
    expect(model.getValue()).toContain(">");

    // Enforces maxSteps safety cap
    const capped = restored.replay("greet", target, {
      count: 10,
      maxSteps: 5,
    });
    expect(capped.truncated).toBe(true);
    expect(capped.executedSteps).toBe(5);

    expect(restored.remove("greet")).toBe(true);
    expect(restored.remove("greet")).toBe(false);
    expect(() => restored.replay("missing", target)).toThrow();
    expect(() => restored.fromJson("{not-json")).toThrow();
    expect(() => restored.fromJson("123")).toThrow();
    expect(() => restored.fromJson("[null]")).toThrow();
    expect(() =>
      restored.fromJson(
        JSON.stringify([{ name: "bad", steps: [{ kind: "unknown" }] }]),
      ),
    ).toThrow();
    expect(() =>
      restored.fromJson(
        JSON.stringify([
          {
            name: "badEdit",
            steps: [{ kind: "edit", range: null, text: "a" }],
          },
        ]),
      ),
    ).toThrow();
    expect(() => recorder.stop("   ")).toThrow();
    expect(() => restored.register({ name: "  ", steps: [] })).toThrow();

    const inlineRes = restored.replay(macro, target, { count: 0 });
    expect(inlineRes.executedSteps).toBe(0);

    model.dispose();
  });
});

describe("@fourjs/ui/editor macro and snippet safety", () => {
  const idle = {} as EditorMacroReplayTarget;

  it("registers no macro when one entry of an import is malformed", () => {
    const registry = new EditorMacroRegistry();
    const payload = JSON.stringify([{ name: "ok", steps: [] }, { name: "" }]);
    expect(() => registry.fromJson(payload)).toThrow(/Malformed/);
    expect(registry.list()).toEqual([]);
  });

  it("rejects an import with a description that is not text", () => {
    const registry = new EditorMacroRegistry();
    const json = JSON.stringify([
      { name: "ok", steps: [] },
      { name: "bad", description: 5, steps: [] },
    ]);
    expect(() => registry.fromJson(json)).toThrow(/Malformed macro/);
    expect(registry.list()).toEqual([]);
  });

  it("rejects replay limits that do not bound the replay", () => {
    const registry = new EditorMacroRegistry();
    const macro = { name: "empty", steps: [] };
    for (const options of [
      { maxSteps: Number.NaN },
      { maxSteps: Infinity },
      { count: Infinity },
      { count: Number.NaN },
    ]) {
      expect(() => registry.replay(macro, idle, options)).toThrow(RangeError);
    }
  });

  it("does not iterate a macro that has no steps", () => {
    const registry = new EditorMacroRegistry();
    const result = registry.replay({ name: "empty", steps: [] }, idle, {
      count: Number.MAX_SAFE_INTEGER,
    });
    expect(result).toEqual({
      macroName: "empty",
      iterations: 0,
      executedSteps: 0,
      truncated: false,
    });
  });

  it("adds no snippet when one entry of an import has no usable prefix", () => {
    const library = new SnippetLibrary();
    const payload = JSON.stringify({
      Good: { prefix: "g", body: "g" },
      Blank: { prefix: ["  "], body: "b" },
    });
    expect(() => library.addFromJson("typescript", payload)).toThrow(/Blank/);
    expect(library.getSnippets("typescript")).toEqual([]);
  });

  it("gives no date to a snippet that is expanded without a clock", () => {
    const body = "${CURRENT_YEAR:no clock}";
    const snippet = { name: "Year", prefix: "y", body };
    expect(expandUserSnippet(snippet).text).toBe("no clock");
    const now = new Date(Date.UTC(2026, 11, 31));
    expect(expandUserSnippet(snippet, { now }).text).toBe("2026");
  });
});

describe("@fourjs/ui/editor SnippetLibrary and variable expansion", () => {
  it("stores, expands, serializes, and provides TextMate snippets", async () => {
    const library = new SnippetLibrary();
    library.addSnippet("typescript", {
      name: "FourJS Mesh",
      prefix: "fmesh",
      description: "Create a fourJS Mesh node",
      body: [
        "// File: $TM_FILENAME ($CURRENT_YEAR-$CURRENT_MONTH-$CURRENT_DATE)",
        "const ${1:mesh} = new Mesh(${2:geometry}, ${3:material});",
        "$0",
      ],
    });

    const added = library.addFromJson(
      "typescript",
      JSON.stringify({
        "Console Log": {
          prefix: ["clog", "log"],
          body: "console.log(${1:$TM_SELECTED_TEXT});$0",
          description: "Log selected value",
        },
      }),
    );
    expect(added).toBe(1);
    expect(library.getSnippets("typescript").length).toBe(2);
    expect(library.findByPrefix("typescript", "cl").length).toBe(1);

    const meshSnippet = library.getSnippets("typescript")[0];
    const expanded = expandUserSnippet(meshSnippet, {
      filePath: "/workspace/src/scene.ts",
      selectedText: "cube",
      currentLine: "  fmesh",
      lineNumber: 12,
      lineComment: "//",
      now: new Date(Date.UTC(2026, 11, 31)),
    });
    expect(expanded.text).toContain("// File: scene.ts (2026-12-31)");
    expect(expanded.text).toContain(
      "const mesh = new Mesh(geometry, material);",
    );
    expect(expanded.tabstops.length).toBe(4);

    const json = library.toJson("typescript");
    expect(json).toContain("FourJS Mesh");

    const registry = new LanguageRegistry();
    const disp = library.registerWithLanguageRegistry(registry, "typescript");
    const model = new TextModel("fm", "typescript");
    const completions = await registry.provideCompletionItems(
      model,
      new Position(1, 3),
      invokeContext,
      token,
    );
    const hit = completions.suggestions.find((s) => s.label === "fmesh");
    expect(hit).toBeDefined();
    expect(hit?.kind).toBe(CompletionItemKind.Snippet);
    expect(hit?.insertTextRules).toBe(
      CompletionItemInsertTextRule.InsertAsSnippet,
    );

    const defaultExpanded = expandUserSnippet(
      {
        name: "Simple",
        prefix: "simp",
        body: "$TM_FILENAME_BASE $EXTRA",
      },
      {
        filePath: "plainfile",
        extraVariables: { EXTRA: "ok" },
      },
    );
    expect(defaultExpanded.text).toBe("plainfile ok");
    expect(
      expandUserSnippet({ name: "Min", prefix: "m", body: "$TM_FILENAME" })
        .text,
    ).toBe("untitled");

    const clModel = new TextModel("cl", "typescript");
    const clComp = await registry.provideCompletionItems(
      clModel,
      new Position(1, 3),
      invokeContext,
      token,
    );
    expect(clComp.suggestions.some((s) => s.label === "clog")).toBe(true);
    expect(clComp.suggestions.some((s) => s.label === "log")).toBe(false);
    clModel.dispose();

    expect(library.removeSnippet("typescript", "FourJS Mesh")).toBe(true);
    expect(library.removeSnippet("typescript", "FourJS Mesh")).toBe(false);
    expect(library.getSnippets("unknown-lang")).toEqual([]);
    expect(() =>
      library.addSnippet("", { name: "x", prefix: "x", body: "x" }),
    ).toThrow();
    expect(() => library.addFromJson("typescript", "[]")).toThrow();
    expect(() => library.addFromJson("typescript", "{bad")).toThrow();
    expect(() =>
      library.addFromJson("typescript", JSON.stringify({ a: 1 })),
    ).toThrow();
    expect(() =>
      library.addFromJson(
        "typescript",
        JSON.stringify({ a: { prefix: 1, body: "x" } }),
      ),
    ).toThrow();

    disp.dispose();
    model.dispose();
  });
});

describe("regressions in INI language and editor workspace features", () => {
  function iniModel(text: string, filename: string) {
    const registry = new LanguageRegistry();
    registerIniLanguage(registry);
    const markers = new MarkerService();
    const handle = registerIniLanguageFeatures(registry, {
      markerService: markers,
    });
    const model = new TextModel(text, "ini", Uri.parse("file:///" + filename));
    const readMarkers = () => markers.getModelMarkers({ resource: model.uri });
    const format = async () =>
      (
        await registry.provideDocumentFormattingEdits(
          model,
          { tabSize: 2, insertSpaces: true },
          token,
        )
      )[0]?.text ?? model.getValue();
    return { registry, markers, handle, model, readMarkers, format };
  }

  it("parses Java properties whitespace separators, comments, quotes and escapes", async () => {
    const { registry, handle, model, readMarkers, format } = iniModel(
      '! explanation\nendpoint http://example.test\nescaped\\ key\\:x: "literal" # text',
      "app.properties",
    );
    handle.attachModel(model);
    expect(readMarkers()).toEqual([]);
    expect(
      (await registry.provideDocumentSymbols(model, token)).map(
        ({ name, detail }) => [name, detail],
      ),
    ).toEqual([
      ["endpoint", "http://example.test"],
      ["escaped key:x", '"literal" # text'],
    ]);
    expect(await format()).toBe(
      '! explanation\nendpoint = http://example.test\nescaped\\ key\\:x = "literal" # text',
    );
    model.dispose();
    handle.dispose();
  });

  it("treats each continued property as one entry", async () => {
    const { registry, handle, model, readMarkers } = iniModel(
      "a=1\\\n  b:2\\\n  more\nnext=3",
      "app.properties",
    );
    handle.attachModel(model);
    expect(
      (await registry.provideDocumentSymbols(model, token)).map(
        ({ name, detail }) => [name, detail],
      ),
    ).toEqual([
      ["a", "1b:2more"],
      ["next", "3"],
    ]);
    expect(readMarkers()).toEqual([]);
    model.dispose();
    handle.dispose();
  });

  it("keeps trailing spaces that prevent a new continuation", () => {
    expect(formatIniText("path=one\\  \nnext=2")).toBe(
      "path = one\\  \nnext = 2",
    );
  });

  it("keeps dotenv key case and recognizes multiline quoted values", async () => {
    const { registry, handle, model, readMarkers, format } = iniModel(
      'FOO=1\nfoo=2\nMESSAGE = "first\n  # second\nlast"\nFOO=3',
      ".env.local",
    );
    handle.attachModel(model);
    expect(readMarkers().map(({ message }) => message)).toEqual([
      "Duplicate key 'FOO' (first defined on line 1).",
    ]);
    expect(
      (await registry.provideDocumentSymbols(model, token)).map(
        ({ name, detail }) => [name, detail],
      ),
    ).toContainEqual(["MESSAGE", "first\n  # second\nlast"]);
    expect(await format()).toBe(
      'FOO=1\nfoo=2\nMESSAGE="first\n  # second\nlast"\nFOO=3',
    );
    model.dispose();
    handle.dispose();
  });

  it("finds INI through normal resolution for dotenv filenames", () => {
    const registry = new LanguageRegistry();
    registerIniLanguage(registry);
    expect(registry.resolveLanguageByExtension("config/.env.local")).toBe(
      "ini",
    );
    expect(
      registry.resolveLanguageByExtension("config/.env.production.local"),
    ).toBe("ini");
  });

  it("replaces the opening bracket when completing a section", async () => {
    const { registry, handle, model } = iniModel("[render]\n  [ren", "app.ini");
    const controller = new SuggestController(model, registry);
    await controller.trigger(new Position(2, 7));
    controller.filter("");
    expect((await controller.acceptSelected()).inserted).toBe(true);
    expect(model.getLineContent(2)).toBe("  [render]");
    controller.dispose();
    handle.dispose();
    model.dispose();
  });

  it("keeps live markers until the last attachment is released", () => {
    const { handle, model, readMarkers } = iniModel("key=1\nkey=2", "app.ini");
    const first = handle.attachModel(model);
    const second = handle.attachModel(model);
    first.dispose();
    expect(readMarkers()).toHaveLength(1);
    second.dispose();
    expect(readMarkers()).toEqual([]);
    model.dispose();
    handle.dispose();
  });

  it("does not subscribe after feature disposal", () => {
    const { handle, markers, model } = iniModel("badline", "app.ini");
    handle.dispose();
    const refresh = vi.spyOn(markers, "setModelMarkers");
    const attachment = handle.attachModel(model);
    model.setValue("another badline");
    expect(refresh).not.toHaveBeenCalled();
    attachment.dispose();
    model.dispose();
  });

  it("clears an attached model's markers during model disposal", () => {
    const { handle, markers, model } = iniModel("badline", "app.ini");
    handle.attachModel(model);
    const refresh = vi.spyOn(markers, "setModelMarkers");
    model.dispose();
    expect(refresh).toHaveBeenCalledWith(model, "ini-service", []);
    handle.dispose();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  const editMacro = {
    name: "edit",
    steps: [
      { kind: "edit" as const, range: new Range(1, 1, 1, 1), text: "insert" },
    ],
  };

  it("surfaces a rejected edit and stops replay", () => {
    const executeEdits = vi.fn(() => false);
    const target = { executeEdits } as unknown as EditorMacroReplayTarget;
    expect(() =>
      new EditorMacroRegistry().replay(editMacro, target, { count: 2 }),
    ).toThrow(/rejected/i);
    expect(executeEdits).toHaveBeenCalledTimes(1);
  });

  it("performs zero steps when maxSteps is zero", () => {
    const executeEdits = vi.fn(() => true);
    const target = { executeEdits } as unknown as EditorMacroReplayTarget;
    const result = new EditorMacroRegistry().replay(editMacro, target, {
      maxSteps: 0,
    });
    expect(result).toMatchObject({
      executedSteps: 0,
      iterations: 0,
      truncated: true,
    });
    expect(executeEdits).not.toHaveBeenCalled();
  });

  it.each(["record", "register"])(
    "snapshots JSON command arguments on %s",
    (operation) => {
      const recorder = new EditorMacroRecorder();
      const registry = new EditorMacroRegistry();
      const argument = { values: [1] };
      if (operation === "record") {
        recorder.start();
        recorder.recordCommand("command", argument);
        const macro = recorder.stop("macro");
        argument.values[0] = 2;
        registry.register(macro);
      } else {
        registry.register({
          name: "macro",
          steps: [{ kind: "command", commandId: "command", args: [argument] }],
        });
        argument.values[0] = 2;
      }
      const executeCommand = vi.fn();
      const target = { executeCommand } as unknown as EditorMacroReplayTarget;
      registry.replay("macro", target);
      expect(executeCommand).toHaveBeenCalledWith("macro:macro", "command", {
        values: [1],
      });
    },
  );

  it("rejects command arguments that lose data in JSON", () => {
    const recorder = new EditorMacroRecorder();
    recorder.start();
    expect(() =>
      recorder.recordCommand("command", { value: undefined }),
    ).toThrow();
    expect(recorder.stepCount).toBe(0);
    const registry = new EditorMacroRegistry();
    expect(() =>
      registry.register({
        name: "bad",
        steps: [{ kind: "command", commandId: "command", args: [Number.NaN] }],
      }),
    ).toThrow();
    expect(registry.get("bad")).toBeNull();
  });

  it("round-trips a snippet named __proto__", () => {
    const library = new SnippetLibrary();
    library.addSnippet("typescript", {
      name: "__proto__",
      prefix: "example",
      body: "example",
    });
    const imported = new SnippetLibrary();
    expect(
      imported.addFromJson("typescript", library.toJson("typescript")),
    ).toBe(1);
    expect(imported.getSnippets("typescript")[0]?.name).toBe("__proto__");
  });

  it("matches and replaces the typed portion of a dotted snippet prefix", async () => {
    const library = new SnippetLibrary();
    library.addSnippet("typescript", {
      name: "log",
      prefix: "console.log",
      body: "console.log($1)",
    });
    const registry = new LanguageRegistry();
    library.registerWithLanguageRegistry(registry, "typescript");
    const model = new TextModel("  console.lo", "typescript");
    const snippets = new SnippetController();
    const controller = new SuggestController(model, registry, snippets);
    await controller.trigger(new Position(1, 13));
    expect((await controller.acceptSelected()).inserted).toBe(true);
    expect(model.getValue()).toBe("  console.log()");
    controller.dispose();
    snippets.dispose();
    model.dispose();
  });

  it("resolves snippet variables during completion with tabstops intact", async () => {
    const library = new SnippetLibrary();
    library.addSnippet("typescript", {
      name: "file",
      prefix: "file",
      body: "${TM_FILENAME_BASE:missing} ${1:edit}$0",
    });
    const registry = new LanguageRegistry();
    library.registerWithLanguageRegistry(registry, "typescript");
    const model = new TextModel(
      "fi",
      "typescript",
      Uri.parse("file:///scene.ts"),
    );
    const snippets = new SnippetController();
    const controller = new SuggestController(model, registry, snippets);
    await controller.trigger(new Position(1, 3));
    const result = await controller.acceptSelected();
    expect(model.getValue()).toBe("scene edit");
    expect(result.selections).toEqual([new Selection(1, 7, 1, 11)]);
    expect(snippets.isActive()).toBe(true);
    controller.dispose();
    snippets.dispose();
    model.dispose();
  });
});
