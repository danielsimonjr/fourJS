import { FourError, isFourError } from "@fourjs/core";
import { afterEach, describe, expect, it } from "vitest";

import { type IModelDecorationsChangedEvent } from "../src/editor/index.js";
import {
  ModelRegistry,
  TextModel,
  createModel,
  getDefaultModelRegistry,
  getModel,
  getModels,
  onDidCreateModel,
  onWillDisposeModel,
  setModelLanguage,
  type IModelLanguageChangedEvent,
  type IModelOptionsChangedEvent,
} from "../src/editor/index.js";
import {
  EndOfLinePreference,
  EndOfLineSequence,
  Position,
  Range,
  Selection,
  TrackedRangeStickiness,
  Uri,
  type IModelContentChangedEvent,
} from "../src/editor/index.js";

const USUAL_SEPARATORS = "`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?";

function readSnapshot(model: TextModel, preserveBOM = false): string {
  const snap = model.createSnapshot(preserveBOM);
  const parts: string[] = [];
  let chunk = snap.read();
  while (chunk !== null) {
    parts.push(chunk);
    chunk = snap.read();
  }
  return parts.join("");
}

describe("TextModel", () => {
  describe("construction, identity, BOM, and initial options", () => {
    it("assigns deterministic monotonic ids and default inmemory URIs", () => {
      const m1 = new TextModel("hello");
      const m2 = new TextModel("world", "typescript");

      const num1 = Number(m1.id.replace("$model", ""));
      const num2 = Number(m2.id.replace("$model", ""));
      expect(m1.id).toMatch(/^\$model\d+$/);
      expect(num2).toBe(num1 + 1);
      expect(m1.uri.toString()).toBe(`inmemory://model/${num1}`);
      expect(m2.uri.toString()).toBe(`inmemory://model/${num2}`);
      expect(m1.getLanguageId()).toBe("plaintext");
      expect(m2.getLanguageId()).toBe("typescript");
      expect(m1.isDisposed()).toBe(false);
      expect(m1.getVersionId()).toBe(1);
      expect(m1.getAlternativeVersionId()).toBe(1);

      m1.dispose();
      m2.dispose();
    });

    it("uses explicit URI and custom creation options", () => {
      const uri = Uri.file("/workspace/app.ts");
      const model = new TextModel("no newline", "typescript", uri, {
        tabSize: 2,
        indentSize: 8,
        insertSpaces: false,
        trimAutoWhitespace: false,
        defaultEOL: EndOfLineSequence.CRLF,
        maxUndoStackSize: 2,
      });

      expect(model.uri.equals(uri)).toBe(true);
      expect(model.getEOL()).toBe("\r\n");
      expect(model.getEndOfLineSequence()).toBe(EndOfLineSequence.CRLF);
      expect(model.getOptions()).toEqual({
        tabSize: 2,
        indentSize: 8,
        insertSpaces: false,
        trimAutoWhitespace: false,
        defaultEOL: EndOfLineSequence.CRLF,
      });

      // Verify maxUndoStackSize = 2
      model.pushEditOperations(null, [
        { range: new Range(1, 1, 1, 1), text: "A\n" },
      ]);
      model.pushEditOperations(null, [
        { range: new Range(1, 1, 1, 1), text: "B\n" },
      ]);
      model.pushEditOperations(null, [
        { range: new Range(1, 1, 1, 1), text: "C\n" },
      ]);
      expect(model.undo()).toBeNull();
      expect(model.undo()).toBeNull();
      expect(model.canUndo()).toBe(false);

      model.dispose();
    });

    it("normalizes non-positive or non-finite tabSize/indentSize options", () => {
      const model = new TextModel("x", "plaintext", undefined, {
        tabSize: 0,
        indentSize: Number.NaN,
      });
      expect(model.getOptions().tabSize).toBe(1);
      expect(model.getOptions().indentSize).toBe(1);

      const m2 = new TextModel("x", "plaintext", undefined, {
        tabSize: Number.POSITIVE_INFINITY,
        indentSize: "tabSize",
      });
      expect(m2.getOptions().tabSize).toBe(4);
      expect(m2.getOptions().indentSize).toBe(4);

      model.dispose();
      m2.dispose();
    });

    it("strips UTF-8 BOM internally and restores it when preserveBOM is true", () => {
      const model = new TextModel("\uFEFFalpha\nbeta");
      expect(model.getValue()).toBe("alpha\nbeta");
      expect(model.getValue(EndOfLinePreference.TextDefined, false)).toBe(
        "alpha\nbeta",
      );
      expect(model.getValue(EndOfLinePreference.TextDefined, true)).toBe(
        "\uFEFFalpha\nbeta",
      );
      expect(model.getValue(EndOfLinePreference.CRLF, true)).toBe(
        "\uFEFFalpha\r\nbeta",
      );
      expect(model.getLineContent(1)).toBe("alpha");
      expect(readSnapshot(model, false)).toBe("alpha\nbeta");
      expect(readSnapshot(model, true)).toBe("\uFEFFalpha\nbeta");

      model.setValue("gamma");
      expect(model.getValue(EndOfLinePreference.TextDefined, true)).toBe(
        "gamma",
      );

      model.setValue("\uFEFFdelta");
      expect(model.getValue(EndOfLinePreference.TextDefined, true)).toBe(
        "\uFEFFdelta",
      );

      model.dispose();
    });
  });

  describe("value, line, offset, and range queries", () => {
    it("computes value length and range lengths across EOL preferences", () => {
      const lfModel = new TextModel("aa\nbbb\nc");
      expect(lfModel.getValue()).toBe("aa\nbbb\nc");
      expect(lfModel.getValue(EndOfLinePreference.LF)).toBe("aa\nbbb\nc");
      expect(lfModel.getValue(EndOfLinePreference.CRLF)).toBe("aa\r\nbbb\r\nc");

      expect(lfModel.getValueLength()).toBe(8);
      expect(lfModel.getValueLength(EndOfLinePreference.LF)).toBe(8);
      expect(lfModel.getValueLength(EndOfLinePreference.CRLF)).toBe(10);

      const range = new Range(1, 2, 3, 2); // "a\nbbb\nc"
      expect(lfModel.getValueInRange(range)).toBe("a\nbbb\nc");
      expect(lfModel.getValueInRange(range, EndOfLinePreference.CRLF)).toBe(
        "a\r\nbbb\r\nc",
      );
      expect(lfModel.getValueLengthInRange(range)).toBe(7);
      expect(lfModel.getValueLengthInRange(range, EndOfLinePreference.LF)).toBe(
        7,
      );
      expect(
        lfModel.getValueLengthInRange(range, EndOfLinePreference.CRLF),
      ).toBe(9);

      const crlfModel = new TextModel("aa\r\nbbb\r\nc");
      expect(crlfModel.getValueLength()).toBe(10);
      expect(crlfModel.getValueLength(EndOfLinePreference.CRLF)).toBe(10);
      expect(crlfModel.getValueLength(EndOfLinePreference.LF)).toBe(8);
      expect(
        crlfModel.getValueLengthInRange(range, EndOfLinePreference.LF),
      ).toBe(7);
      expect(
        crlfModel.getValueLengthInRange(range, EndOfLinePreference.CRLF),
      ).toBe(9);

      lfModel.dispose();
      crlfModel.dispose();
    });

    it("supports line metadata and whitespace boundary queries", () => {
      const model = new TextModel("  \thello world \t \n   \t  \n\nabc");
      expect(model.getLinesContent()).toEqual([
        "  \thello world \t ",
        "   \t  ",
        "",
        "abc",
      ]);
      expect(model.getLineCount()).toBe(4);
      expect(model.getLineContent(1)).toBe("  \thello world \t ");
      expect(model.getLineLength(1)).toBe(17);
      expect(model.getLineMinColumn(1)).toBe(1);
      expect(model.getLineMaxColumn(1)).toBe(18);
      expect(model.getLineFirstNonWhitespaceColumn(1)).toBe(4);
      expect(model.getLineLastNonWhitespaceColumn(1)).toBe(15);

      expect(model.getLineFirstNonWhitespaceColumn(2)).toBe(0);
      expect(model.getLineLastNonWhitespaceColumn(2)).toBe(0);

      expect(model.getLineFirstNonWhitespaceColumn(3)).toBe(0);
      expect(model.getLineLastNonWhitespaceColumn(3)).toBe(0);

      expect(model.getLineFirstNonWhitespaceColumn(4)).toBe(1);
      expect(model.getLineLastNonWhitespaceColumn(4)).toBe(4);

      expect(model.getFullModelRange().equalsRange(new Range(1, 1, 4, 4))).toBe(
        true,
      );

      model.dispose();
    });

    it("counts Unicode code points accurately in getCharacterCountInRange", () => {
      const model = new TextModel("a😀b\n🚀x");
      expect(model.getValueLengthInRange(new Range(1, 1, 1, 5))).toBe(4);
      expect(model.getCharacterCountInRange(new Range(1, 1, 1, 5))).toBe(3);
      expect(model.getCharacterCountInRange(model.getFullModelRange())).toBe(6);
      expect(
        model.getCharacterCountInRange(
          model.getFullModelRange(),
          EndOfLinePreference.CRLF,
        ),
      ).toBe(7);

      model.dispose();
    });

    it("converts between positions and offsets and modifies positions", () => {
      const model = new TextModel("abc\ndefg\nhi");
      expect(model.getOffsetAt({ lineNumber: 1, column: 1 })).toBe(0);
      expect(model.getOffsetAt({ lineNumber: 2, column: 3 })).toBe(6);
      expect(model.getOffsetAt({ lineNumber: 3, column: 3 })).toBe(11);

      expect(model.getPositionAt(0).equals(new Position(1, 1))).toBe(true);
      expect(model.getPositionAt(6).equals(new Position(2, 3))).toBe(true);
      expect(model.getPositionAt(11).equals(new Position(3, 3))).toBe(true);

      expect(
        model
          .modifyPosition({ lineNumber: 1, column: 2 }, 4)
          .equals(new Position(2, 2)),
      ).toBe(true);
      expect(
        model
          .modifyPosition({ lineNumber: 2, column: 2 }, -100)
          .equals(new Position(1, 1)),
      ).toBe(true);
      expect(
        model
          .modifyPosition({ lineNumber: 2, column: 2 }, 100)
          .equals(new Position(3, 3)),
      ).toBe(true);

      model.dispose();
    });
  });

  describe("position and range validation including UTF-16 surrogate pairs", () => {
    it("clamps lines and columns and avoids splitting surrogate pairs", () => {
      // "a😀b" -> 'a' col 1..2, '😀' (0xD83D 0xDE00) col 2..4, 'b' col 4..5
      const model = new TextModel("a😀b\ncd");

      expect(
        model
          .validatePosition({ lineNumber: -5, column: 2 })
          .equals(new Position(1, 2)),
      ).toBe(true);
      expect(
        model
          .validatePosition({ lineNumber: 99, column: 99 })
          .equals(new Position(2, 3)),
      ).toBe(true);
      expect(
        model
          .validatePosition({ lineNumber: Number.NaN, column: Number.NaN })
          .equals(new Position(1, 1)),
      ).toBe(true);
      expect(
        model
          .validatePosition({ lineNumber: 1, column: 0 })
          .equals(new Position(1, 1)),
      ).toBe(true);

      // Column 3 sits between high and low surrogate of '😀' -> snaps back to 2
      expect(
        model
          .validatePosition({ lineNumber: 1, column: 3 })
          .equals(new Position(1, 2)),
      ).toBe(true);
      // Column 2 (before '😀') and column 4 (after '😀') remain intact
      expect(
        model
          .validatePosition({ lineNumber: 1, column: 2 })
          .equals(new Position(1, 2)),
      ).toBe(true);
      expect(
        model
          .validatePosition({ lineNumber: 1, column: 4 })
          .equals(new Position(1, 4)),
      ).toBe(true);

      // validateRange: empty range at col 3 snaps back to (1,2 -> 1,2)
      expect(
        model
          .validateRange({
            startLineNumber: 1,
            startColumn: 3,
            endLineNumber: 1,
            endColumn: 3,
          })
          .equalsRange(new Range(1, 2, 1, 2)),
      ).toBe(true);

      // Non-empty range ending at col 3 expands forward to col 4 to include '😀'
      expect(
        model
          .validateRange({
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: 1,
            endColumn: 3,
          })
          .equalsRange(new Range(1, 1, 1, 4)),
      ).toBe(true);

      // Non-empty range starting at col 3 snaps back to col 2
      expect(
        model
          .validateRange({
            startLineNumber: 1,
            startColumn: 3,
            endLineNumber: 1,
            endColumn: 5,
          })
          .equalsRange(new Range(1, 2, 1, 5)),
      ).toBe(true);

      // Inverted and out-of-bounds range
      expect(
        model
          .validateRange({
            startLineNumber: 5,
            startColumn: 10,
            endLineNumber: 0,
            endColumn: 0,
          })
          .equalsRange(new Range(1, 1, 2, 3)),
      ).toBe(true);

      // Non-finite end bounds
      expect(
        model
          .validateRange({
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: Number.NaN,
            endColumn: Number.POSITIVE_INFINITY,
          })
          .equalsRange(new Range(1, 1, 1, 1)),
      ).toBe(true);

      model.dispose();
    });
  });

  describe("word lookup", () => {
    it("finds words at and until a position with default and custom definitions", () => {
      const model = new TextModel("const $foo_1 = -3.14 + bar;");

      expect(model.getWordAtPosition({ lineNumber: 1, column: 1 })).toEqual({
        word: "const",
        startColumn: 1,
        endColumn: 6,
      });
      expect(model.getWordAtPosition({ lineNumber: 1, column: 6 })).toEqual({
        word: "const",
        startColumn: 1,
        endColumn: 6,
      });
      expect(model.getWordAtPosition({ lineNumber: 1, column: 9 })).toEqual({
        word: "$foo_1",
        startColumn: 7,
        endColumn: 13,
      });
      expect(model.getWordAtPosition({ lineNumber: 1, column: 18 })).toEqual({
        word: "-3.14",
        startColumn: 16,
        endColumn: 21,
      });
      // On '=' punctuation -> null
      expect(model.getWordAtPosition({ lineNumber: 1, column: 15 })).toBeNull();

      // getWordUntilPosition
      expect(model.getWordUntilPosition({ lineNumber: 1, column: 4 })).toEqual({
        word: "con",
        startColumn: 1,
        endColumn: 4,
      });
      expect(model.getWordUntilPosition({ lineNumber: 1, column: 15 })).toEqual(
        {
          word: "",
          startColumn: 15,
          endColumn: 15,
        },
      );

      // Custom wordDefinition without 'g' flag
      expect(
        model.getWordAtPosition({ lineNumber: 1, column: 25 }, /[a-z]+/i),
      ).toEqual({
        word: "bar",
        startColumn: 24,
        endColumn: 27,
      });

      // Custom wordDefinition with 'g' flag and potential zero-length matches
      const m2 = new TextModel("   abc");
      expect(
        m2.getWordAtPosition({ lineNumber: 1, column: 5 }, /[a-z]*/g),
      ).toEqual({
        word: "abc",
        startColumn: 4,
        endColumn: 7,
      });

      model.dispose();
      m2.dispose();
    });
  });

  describe("setValue, EOL changes, language, and options", () => {
    it("setValue emits flush event, clears undo stack, and updates decorations", () => {
      const model = new TextModel("old line 1\nold line 2");
      const events: IModelContentChangedEvent[] = [];
      model.onDidChangeContent((e) => events.push(e));

      model.pushEditOperations(null, [
        { range: new Range(1, 1, 1, 4), text: "NEW" },
      ]);
      expect(model.canUndo()).toBe(true);

      const [decId] = model.deltaDecorations(
        [],
        [{ range: new Range(1, 1, 1, 4), options: { className: "hl" } }],
      );
      expect(model.getDecorationRange(decId)?.toString()).toBe("[1,1 -> 1,4]");

      model.setValue("fresh");
      expect(model.getValue()).toBe("fresh");
      expect(model.canUndo()).toBe(false);
      expect(model.canRedo()).toBe(false);
      expect(model.getAlternativeVersionId()).toBe(model.getVersionId());

      const flushEvent = events[events.length - 1];
      expect(flushEvent.isFlush).toBe(true);
      expect(flushEvent.isEolChange).toBe(false);
      expect(flushEvent.isUndoing).toBe(false);
      expect(flushEvent.isRedoing).toBe(false);
      expect(flushEvent.changes).toHaveLength(1);
      expect(flushEvent.changes[0].text).toBe("fresh");

      // Decoration was collapsed by full-range replacement
      expect(model.getDecorationRange(decId)?.toString()).toBe("[1,1 -> 1,1]");

      model.dispose();
    });

    it("setEOL and pushEOL convert line endings and pushEOL integrates with undo/redo", () => {
      const model = new TextModel("a\nb\nc");
      const events: IModelContentChangedEvent[] = [];
      model.onDidChangeContent((e) => events.push(e));

      // No-op setEOL to same sequence
      model.setEOL(EndOfLineSequence.LF);
      expect(events).toHaveLength(0);

      // setEOL LF -> CRLF (non-undoable)
      model.setEOL(EndOfLineSequence.CRLF);
      expect(model.getEOL()).toBe("\r\n");
      expect(model.getEndOfLineSequence()).toBe(EndOfLineSequence.CRLF);
      expect(model.getValue()).toBe("a\r\nb\r\nc");
      expect(model.canUndo()).toBe(false);
      expect(events).toHaveLength(1);
      expect(events[0].isEolChange).toBe(true);
      expect(events[0].eol).toBe("\r\n");

      // No-op pushEOL to same sequence
      model.pushEOL(EndOfLineSequence.CRLF);
      expect(events).toHaveLength(1);

      const versionBeforePush = model.getVersionId();
      // pushEOL CRLF -> LF (undoable)
      model.pushEOL(EndOfLineSequence.LF);
      expect(model.getEOL()).toBe("\n");
      expect(model.getEndOfLineSequence()).toBe(EndOfLineSequence.LF);
      expect(model.canUndo()).toBe(true);
      const versionAfterPush = model.getVersionId();
      expect(events[1].isEolChange).toBe(true);

      // Undo restores CRLF and previous alternativeVersionId
      model.undo();
      expect(model.getEOL()).toBe("\r\n");
      expect(model.getAlternativeVersionId()).toBe(versionBeforePush);
      expect(events[2].isUndoing).toBe(true);
      expect(events[2].isEolChange).toBe(true);
      expect(events[2].eol).toBe("\r\n");

      // Redo reapplies LF and restores pushed alternativeVersionId
      model.redo();
      expect(model.getEOL()).toBe("\n");
      expect(model.getAlternativeVersionId()).toBe(versionAfterPush);
      expect(events[3].isRedoing).toBe(true);
      expect(events[3].isEolChange).toBe(true);
      expect(events[3].eol).toBe("\n");

      model.dispose();
    });

    it("setLanguage and updateOptions emit events only on actual changes", () => {
      const model = new TextModel("const x = 1;", "javascript");
      const langEvents: IModelLanguageChangedEvent[] = [];
      const optEvents: IModelOptionsChangedEvent[] = [];

      model.onDidChangeLanguage((e) => langEvents.push(e));
      model.onDidChangeOptions((e) => optEvents.push(e));

      model.setLanguage("javascript");
      expect(langEvents).toHaveLength(0);

      model.setLanguage("typescript");
      expect(model.getLanguageId()).toBe("typescript");
      expect(langEvents).toEqual([
        { oldLanguage: "javascript", newLanguage: "typescript" },
      ]);

      // Updating tabSize when indentSize === "tabSize" updates both
      model.updateOptions({ tabSize: 2 });
      expect(model.getOptions()).toMatchObject({ tabSize: 2, indentSize: 2 });
      expect(optEvents).toEqual([
        {
          tabSize: true,
          indentSize: true,
          insertSpaces: false,
          trimAutoWhitespace: false,
        },
      ]);

      // Explicit numeric indentSize decouples from tabSize
      model.updateOptions({ indentSize: 4 });
      model.updateOptions({ tabSize: 8 });
      expect(model.getOptions()).toMatchObject({ tabSize: 8, indentSize: 4 });
      expect(optEvents[2]).toEqual({
        tabSize: true,
        indentSize: false,
        insertSpaces: false,
        trimAutoWhitespace: false,
      });

      // Re-linking indentSize to "tabSize"
      model.updateOptions({
        indentSize: "tabSize",
        insertSpaces: false,
        trimAutoWhitespace: false,
      });
      expect(model.getOptions()).toMatchObject({
        tabSize: 8,
        indentSize: 8,
        insertSpaces: false,
        trimAutoWhitespace: false,
      });
      expect(optEvents[3]).toEqual({
        tabSize: false,
        indentSize: true,
        insertSpaces: true,
        trimAutoWhitespace: true,
      });

      // No-op update emits nothing
      model.updateOptions({ tabSize: 8, insertSpaces: false });
      expect(optEvents).toHaveLength(4);

      model.dispose();
    });
  });

  describe("detectIndentation and normalizeIndentation", () => {
    it("detects 2-space indentation", () => {
      const model = new TextModel(
        ["function foo() {", "  if (true) {", "    return 1;", "  }", "}"].join(
          "\n",
        ),
      );
      model.detectIndentation(true, 4);
      expect(model.getOptions()).toMatchObject({
        insertSpaces: true,
        tabSize: 2,
        indentSize: 2,
      });
      model.dispose();
    });

    it("detects 4-space indentation", () => {
      const model = new TextModel(
        [
          "function foo() {",
          "    if (true) {",
          "        return 1;",
          "    }",
          "}",
        ].join("\n"),
      );
      model.detectIndentation(true, 2);
      expect(model.getOptions()).toMatchObject({
        insertSpaces: true,
        tabSize: 4,
      });
      model.dispose();
    });

    it("detects 8-space indentation", () => {
      const model = new TextModel("fn() {\n        body();\n}");
      model.detectIndentation(true, 4);
      expect(model.getOptions()).toMatchObject({
        insertSpaces: true,
        tabSize: 8,
      });
      model.dispose();
    });

    it("detects tab indentation and keeps defaultTabSize", () => {
      const model = new TextModel(
        [
          "function foo() {",
          "\t// comment",
          "   ",
          "\tif (true) {",
          "\t\treturn 1;",
          "\t}",
          "}",
        ].join("\n"),
      );
      model.detectIndentation(true, 4);
      expect(model.getOptions()).toMatchObject({
        insertSpaces: false,
        tabSize: 4,
      });
      model.dispose();
    });

    it("falls back to defaults on empty or unindented documents and respects tie-breaking", () => {
      const empty = new TextModel("");
      empty.detectIndentation(false, 2);
      expect(empty.getOptions()).toMatchObject({
        insertSpaces: false,
        tabSize: 2,
      });
      empty.dispose();

      // Single-space lines (like JSDoc) do not trigger space indent voting
      const jsdoc = new TextModel("/**\n * doc\n */\nconst x = 1;");
      jsdoc.detectIndentation(false, 4);
      expect(jsdoc.getOptions()).toMatchObject({
        insertSpaces: false,
        tabSize: 4,
      });
      jsdoc.dispose();

      // Tie between 2-space and 4-space diffs resolves to defaultTabSize (4)
      const tied = new TextModel("a\n  b\n      c");
      tied.detectIndentation(true, 4);
      expect(tied.getOptions()).toMatchObject({
        insertSpaces: true,
        tabSize: 4,
      });
      tied.dispose();

      // Lines beyond 1000 are ignored
      const lines: string[] = [];
      for (let i = 0; i < 1005; i++) {
        lines.push(i < 1000 ? "plain" : "\t\tdeepTab");
      }
      const huge = new TextModel(lines.join("\n"));
      huge.detectIndentation(true, 4);
      expect(huge.getOptions().insertSpaces).toBe(true);
      huge.dispose();
    });

    it("normalizes indentation to spaces or tabs while preserving line endings", () => {
      const spaceModel = new TextModel("", "plaintext", undefined, {
        tabSize: 4,
        insertSpaces: true,
      });
      expect(spaceModel.normalizeIndentation("")).toBe("");
      expect(spaceModel.normalizeIndentation("\tfoo")).toBe("    foo");
      expect(spaceModel.normalizeIndentation("  \tfoo")).toBe("    foo");
      expect(spaceModel.normalizeIndentation("\t  foo")).toBe("      foo");
      expect(spaceModel.normalizeIndentation("plain\r\n\tindented\n")).toBe(
        "plain\r\n    indented\n",
      );
      spaceModel.dispose();

      const tabModel = new TextModel("", "plaintext", undefined, {
        tabSize: 4,
        insertSpaces: false,
      });
      expect(tabModel.normalizeIndentation("    foo")).toBe("\tfoo");
      expect(tabModel.normalizeIndentation("      foo")).toBe("\t  foo");
      expect(tabModel.normalizeIndentation("        foo")).toBe("\t\tfoo");
      tabModel.dispose();
    });
  });

  describe("applyEdits, multi-edits, and overlap validation", () => {
    it("applies single edits, normalizes EOLs, and does not push to undo stack", () => {
      const model = new TextModel("hello\r\nworld");
      const events: IModelContentChangedEvent[] = [];
      model.onDidChangeContent((e) => events.push(e));

      const inverse = model.applyEdits([
        { range: new Range(1, 6, 1, 6), text: "\nthere" },
      ]);
      expect(model.getValue()).toBe("hello\r\nthere\r\nworld");
      expect(model.canUndo()).toBe(false);
      expect(events).toHaveLength(1);
      expect(events[0].changes[0].text).toBe("\r\nthere");

      // Re-applying inverse restores original text
      model.applyEdits(inverse);
      expect(model.getValue()).toBe("hello\r\nworld");

      // Empty edits & no-op edits do not bump version or emit events
      const ver = model.getVersionId();
      expect(model.applyEdits([])).toEqual([]);
      expect(
        model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "" }]),
      ).toEqual([{ range: new Range(1, 1, 1, 1), text: "" }]);
      expect(model.getVersionId()).toBe(ver);

      // text: null deletes the range
      model.applyEdits([{ range: new Range(1, 1, 1, 6), text: null }]);
      expect(model.getValue()).toBe("\r\nworld");

      model.dispose();
    });

    it("applies unsorted multi-edits in reverse offset order and returns aligned inverse edits", () => {
      const model = new TextModel("aaa\nbbb\nccc");
      // Intentionally unsorted: line 3 first, then line 1 (which adds a line)
      const inverse = model.applyEdits([
        { range: new Range(3, 1, 3, 4), text: "33" },
        { range: new Range(1, 1, 1, 4), text: "1111\n2222" },
      ]);

      expect(model.getValue()).toBe("1111\n2222\nbbb\n33");
      // inverse[0] corresponds to caller's op[0] (now shifted to line 4!)
      expect(inverse[0].range.equalsRange(new Range(4, 1, 4, 3))).toBe(true);
      expect(inverse[0].text).toBe("ccc");
      // inverse[1] corresponds to caller's op[1]
      expect(inverse[1].range.equalsRange(new Range(1, 1, 2, 5))).toBe(true);
      expect(inverse[1].text).toBe("aaa");

      // Applying inverse edits restores exact original text
      model.applyEdits(inverse);
      expect(model.getValue()).toBe("aaa\nbbb\nccc");

      model.dispose();
    });

    it("restores adjacent deletions in document order while keeping inverse edits caller-aligned", () => {
      const initial = "ab\r\ncd";
      const model = new TextModel(initial);
      const edits = [
        { range: new Range(2, 1, 2, 2), text: null },
        { range: new Range(1, 2, 1, 3), text: null },
        { range: new Range(1, 3, 2, 1), text: null },
      ];
      const inverse = model.applyEdits(edits);
      expect(model.getValue()).toBe("ad");
      expect(inverse.map((op) => op.text)).toEqual(["c", "b", "\r\n"]);
      model.applyEdits(inverse);
      expect(model.getValue()).toBe(initial);

      model.pushEditOperations(null, edits, (ops) => {
        expect(ops.map((op) => op.text)).toEqual(["c", "b", "\r\n"]);
        return null;
      });
      model.undo();
      expect(model.getValue()).toBe(initial);
      model.redo();
      expect(model.getValue()).toBe("ad");
      model.undo();
      expect(model.getValue()).toBe(initial);
      model.dispose();
    });

    it("permits touching ranges and multiple empty insertions at the same position", () => {
      const model = new TextModel("abcd");
      // Adjacent touching ranges [1,1->1,3] and [1,3->1,5]
      const inv1 = model.applyEdits([
        { range: new Range(1, 1, 1, 3), text: "AB" },
        { range: new Range(1, 3, 1, 5), text: "CD" },
      ]);
      expect(model.getValue()).toBe("ABCD");
      model.applyEdits(inv1);
      expect(model.getValue()).toBe("abcd");

      // Two empty insertions at the same position (1, 3)
      const inv2 = model.applyEdits([
        { range: new Range(1, 3, 1, 3), text: "X" },
        { range: new Range(1, 3, 1, 3), text: "Y" },
      ]);
      expect(model.getValue()).toBe("abXYcd");
      model.applyEdits(inv2);
      expect(model.getValue()).toBe("abcd");

      model.dispose();
    });

    it("rejects overlapping non-empty edit ranges with FourError without mutating", () => {
      const model = new TextModel("abcdef");

      const overlappingCases = [
        // Partial overlap
        [
          { range: new Range(1, 1, 1, 4), text: "X" },
          { range: new Range(1, 3, 1, 6), text: "Y" },
        ],
        // Identical non-empty range
        [
          { range: new Range(1, 2, 1, 4), text: "X" },
          { range: new Range(1, 2, 1, 4), text: "Y" },
        ],
        // Empty insertion strictly inside non-empty replacement
        [
          { range: new Range(1, 1, 1, 5), text: "X" },
          { range: new Range(1, 3, 1, 3), text: "Y" },
        ],
      ];

      for (const ops of overlappingCases) {
        let caught: unknown;
        try {
          model.applyEdits(ops);
        } catch (err) {
          caught = err;
        }
        expect(isFourError(caught)).toBe(true);
        expect((caught as FourError).code).toBe("INVALID_APPLICATION_STATE");
        expect(model.getValue()).toBe("abcdef");
      }

      model.dispose();
    });
  });

  describe("pushEditOperations, coalescing, undo/redo, and alternativeVersionId", () => {
    it("records undo/redo with cursor states and alternativeVersionId", () => {
      const model = new TextModel("hello world");
      const v0 = model.getVersionId();
      const beforeSel = [new Selection(1, 7, 1, 12)];

      const afterSel = model.pushEditOperations(
        beforeSel,
        [{ range: new Range(1, 7, 1, 12), text: "fourJS" }],
        (inverse) => [
          Selection.fromPositions(inverse[0].range.getEndPosition()),
        ],
        "replace-word",
      );

      expect(model.getValue()).toBe("hello fourJS");
      expect(afterSel).toHaveLength(1);
      expect(afterSel![0].getPosition().equals(new Position(1, 13))).toBe(true);
      expect(model.canUndo()).toBe(true);
      expect(model.canRedo()).toBe(false);
      const v1 = model.getVersionId();
      expect(model.getAlternativeVersionId()).toBe(v1);

      const events: IModelContentChangedEvent[] = [];
      model.onDidChangeContent((e) => events.push(e));

      // Undo restores text, cursors, and alternativeVersionId
      const restoredUndo = model.undo();
      expect(model.getValue()).toBe("hello world");
      expect(restoredUndo![0].equalsSelection(beforeSel[0])).toBe(true);
      expect(model.getAlternativeVersionId()).toBe(v0);
      expect(model.canUndo()).toBe(false);
      expect(model.canRedo()).toBe(true);
      expect(events[0].isUndoing).toBe(true);
      expect(events[0].isRedoing).toBe(false);

      // Redo reapplies text, cursors, and alternativeVersionId
      const restoredRedo = model.redo();
      expect(model.getValue()).toBe("hello fourJS");
      expect(restoredRedo![0].equalsSelection(afterSel![0])).toBe(true);
      expect(model.getAlternativeVersionId()).toBe(v1);
      expect(model.canUndo()).toBe(true);
      expect(model.canRedo()).toBe(false);
      expect(events[1].isUndoing).toBe(false);
      expect(events[1].isRedoing).toBe(true);

      // Empty operations in pushEditOperations
      expect(model.pushEditOperations(null, [])).toBeNull();
      expect(
        model.pushEditOperations(null, [], (inv) => {
          expect(inv).toEqual([]);
          return beforeSel;
        }),
      ).toEqual(beforeSel);

      // Empty undo/redo returns null
      model.undo();
      expect(model.undo()).toBeNull();
      model.redo();
      expect(model.redo()).toBeNull();

      model.dispose();
    });

    it("coalesces typing, backspace, and forward-delete and honors pushStackElement", () => {
      const model = new TextModel("");

      // Type "abc" sequentially -> coalesced into 1 undo step
      model.pushEditOperations(
        [new Selection(1, 1, 1, 1)],
        [{ range: new Range(1, 1, 1, 1), text: "a" }],
        () => [new Selection(1, 2, 1, 2)],
      );
      model.pushEditOperations(
        [new Selection(1, 2, 1, 2)],
        [{ range: new Range(1, 2, 1, 2), text: "b" }],
        () => [new Selection(1, 3, 1, 3)],
      );
      model.pushEditOperations(
        [new Selection(1, 3, 1, 3)],
        [{ range: new Range(1, 3, 1, 3), text: "c" }],
        () => [new Selection(1, 4, 1, 4)],
      );
      expect(model.getValue()).toBe("abc");

      // Explicit boundary
      model.pushStackElement();
      model.pushEditOperations(
        [new Selection(1, 4, 1, 4)],
        [{ range: new Range(1, 4, 1, 4), text: "d" }],
        () => [new Selection(1, 5, 1, 5)],
      );
      expect(model.getValue()).toBe("abcd");

      // Undo removes only "d"
      model.undo();
      expect(model.getValue()).toBe("abc");

      // Undo removes entire coalesced "abc"
      model.undo();
      expect(model.getValue()).toBe("");

      // Redo restores entire coalesced "abc"
      model.redo();
      expect(model.getValue()).toBe("abc");

      // Coalesced backspace of 'c' then 'b'
      model.pushStackElement();
      model.pushEditOperations(
        [new Selection(1, 4, 1, 4)],
        [{ range: new Range(1, 3, 1, 4), text: "" }],
        () => [new Selection(1, 3, 1, 3)],
      );
      model.pushEditOperations(
        [new Selection(1, 3, 1, 3)],
        [{ range: new Range(1, 2, 1, 3), text: "" }],
        () => [new Selection(1, 2, 1, 2)],
      );
      expect(model.getValue()).toBe("a");

      model.undo();
      expect(model.getValue()).toBe("abc");
      model.redo();
      expect(model.getValue()).toBe("a");

      // Coalesced forward-delete on "xyz"
      model.setValue("xyz");
      model.pushEditOperations(
        [new Selection(1, 1, 1, 1)],
        [{ range: new Range(1, 1, 1, 2), text: "" }],
        () => [new Selection(1, 1, 1, 1)],
      );
      model.pushEditOperations(
        [new Selection(1, 1, 1, 1)],
        [{ range: new Range(1, 1, 1, 2), text: "" }],
        () => [new Selection(1, 1, 1, 1)],
      );
      expect(model.getValue()).toBe("z");
      model.undo();
      expect(model.getValue()).toBe("xyz");
      model.redo();
      expect(model.getValue()).toBe("z");

      model.dispose();
    });
  });

  describe("snapshots", () => {
    it("produces immutable point-in-time snapshots unaffected by later edits", () => {
      const model = new TextModel("initial text");
      const snap = model.createSnapshot();
      model.applyEdits([{ range: new Range(1, 1, 1, 8), text: "mutated" }]);

      expect(model.getValue()).toBe("mutated text");
      const chunks: string[] = [];
      let next = snap.read();
      while (next !== null) {
        chunks.push(next);
        next = snap.read();
      }
      expect(chunks.join("")).toBe("initial text");

      model.dispose();
    });
  });

  describe("findMatches, findNextMatch, and findPreviousMatch", () => {
    it("handles empty search, plain text, case sensitivity, metacharacters, and limits", () => {
      const model = new TextModel("Foo foo FOO a.b[0]+ a.b[0]+");

      expect(model.findMatches("", true, false, false, null, false)).toEqual(
        [],
      );
      expect(
        model.findMatches("foo", true, false, false, null, false, 0),
      ).toEqual([]);

      // Case-insensitive plain search
      const ci = model.findMatches("foo", false, false, false, null, true);
      expect(ci.map((m) => m.range.toString())).toEqual([
        "[1,1 -> 1,4]",
        "[1,5 -> 1,8]",
        "[1,9 -> 1,12]",
      ]);
      expect(ci.map((m) => m.matches)).toEqual([["Foo"], ["foo"], ["FOO"]]);

      // Case-sensitive plain search
      const cs = model.findMatches("foo", true, false, true, null, false);
      expect(cs).toHaveLength(1);
      expect(cs[0].range.toString()).toBe("[1,5 -> 1,8]");
      expect(cs[0].matches).toBeNull();

      // Limit result count
      const limited = model.findMatches(
        "foo",
        true,
        false,
        false,
        null,
        false,
        2,
      );
      expect(limited).toHaveLength(2);

      // Escaped regex metacharacters in plain mode
      const meta = model.findMatches("a.b[0]+", true, false, true, null, false);
      expect(meta).toHaveLength(2);

      model.dispose();
    });

    it("supports regex search, captures, multiline anchors on CRLF, invalid regex, and zero-length regex", () => {
      const model = new TextModel("alpha=1\r\nbeta=22\r\ngamma=");

      // Captures including optional unmatched group
      const rx = model.findMatches(
        "^([a-z]+)=(\\d+)?$",
        true,
        true,
        true,
        null,
        true,
      );
      expect(rx).toHaveLength(3);
      expect(rx[0].range.toString()).toBe("[1,1 -> 1,8]");
      expect(rx[0].matches).toEqual(["alpha=1", "alpha", "1"]);
      expect(rx[1].range.toString()).toBe("[2,1 -> 2,8]");
      expect(rx[1].matches).toEqual(["beta=22", "beta", "22"]);
      expect(rx[2].range.toString()).toBe("[3,1 -> 3,7]");
      expect(rx[2].matches).toEqual(["gamma=", "gamma", ""]);

      // Multi-line plain text match on CRLF model
      const ml = model.findMatches("1\nbeta", true, false, true, null, false);
      expect(ml).toHaveLength(1);
      expect(ml[0].range.toString()).toBe("[1,7 -> 2,5]");

      // Invalid regex returns [] gracefully
      expect(
        model.findMatches("[unclosed", true, true, true, null, false),
      ).toEqual([]);

      // Zero-length regex terminates cleanly
      const zero = model.findMatches("^", true, true, true, null, false);
      expect(zero.map((m) => m.range.toString())).toEqual([
        "[1,1 -> 1,1]",
        "[2,1 -> 2,1]",
        "[3,1 -> 3,1]",
      ]);

      // Zero-length regex hitting end-of-text
      const mShort = new TextModel("a");
      const allEmpty = mShort.findMatches("x*", true, true, true, null, false);
      expect(allEmpty.length).toBe(2);

      model.dispose();
      mShort.dispose();
    });

    it("enforces whole-word boundaries using wordSeparators", () => {
      const model = new TextModel("foo foobar _foo foo_ (foo)\nfoo");

      const whole = model.findMatches(
        "foo",
        true,
        false,
        true,
        USUAL_SEPARATORS,
        false,
      );
      expect(whole.map((m) => m.range.toString())).toEqual([
        "[1,1 -> 1,4]",
        "[1,23 -> 1,26]",
        "[2,1 -> 2,4]",
      ]);

      // Empty separator string treats only whitespace & line boundaries as delimiters
      const wsOnly = model.findMatches("foo", true, false, true, "", false);
      expect(wsOnly.map((m) => m.range.toString())).toEqual([
        "[1,1 -> 1,4]",
        "[2,1 -> 2,4]",
      ]);

      // Multi-line match with whole word separators
      const mlWhole = model.findMatches(
        "(foo)\nfoo",
        true,
        false,
        true,
        USUAL_SEPARATORS,
        false,
      );
      expect(mlWhole).toHaveLength(1);

      model.dispose();
    });

    it("respects single-range and multi-range search scopes without false line anchors", () => {
      const model = new TextModel("barfoo\nfoo bar foo\nfoo end");

      // Mid-line scope should NOT match ^foo at column 4 of line 1
      const anchored = model.findMatches(
        "^foo",
        new Range(1, 4, 1, 7),
        true,
        true,
        null,
        false,
      );
      expect(anchored).toEqual([]);

      // Multi-range scopes with limit
      const multi = model.findMatches(
        "foo",
        [new Range(1, 1, 1, 7), new Range(2, 1, 2, 12), new Range(3, 1, 3, 8)],
        false,
        true,
        null,
        false,
        3,
      );
      expect(multi.map((m) => m.range.toString())).toEqual([
        "[1,4 -> 1,7]",
        "[2,1 -> 2,4]",
        "[2,9 -> 2,12]",
      ]);

      model.dispose();
    });

    it("counts distinct matches before limiting overlapping search scopes", () => {
      const model = new TextModel("cat cat");
      const search = (scopes: Range[]) =>
        model.findMatches("cat", scopes, false, true, null, true, 2);
      const first = new Range(1, 1, 1, 4);
      const both = search([first, model.getFullModelRange()]);
      expect(both.map((m) => m.range.startColumn)).toEqual([1, 5]);
      // A match must fit within one scope, even if their union contains it.
      expect(search([new Range(1, 1, 1, 3), new Range(1, 2, 1, 4)])).toEqual(
        [],
      );
      model.dispose();
    });

    it("supports findNextMatch and findPreviousMatch with wrap-around", () => {
      const model = new TextModel("cat dog cat bird cat");

      expect(
        model.findNextMatch(
          "",
          { lineNumber: 1, column: 1 },
          false,
          true,
          null,
          false,
        ),
      ).toBeNull();
      expect(
        model.findPreviousMatch(
          "",
          { lineNumber: 1, column: 1 },
          false,
          true,
          null,
          false,
        ),
      ).toBeNull();
      expect(
        model.findNextMatch(
          "zebra",
          { lineNumber: 1, column: 1 },
          false,
          true,
          null,
          false,
        ),
      ).toBeNull();
      expect(
        model.findPreviousMatch(
          "zebra",
          { lineNumber: 1, column: 1 },
          false,
          true,
          null,
          false,
        ),
      ).toBeNull();

      // findNextMatch from start
      expect(
        model
          .findNextMatch(
            "cat",
            { lineNumber: 1, column: 1 },
            false,
            true,
            null,
            false,
          )
          ?.range.toString(),
      ).toBe("[1,1 -> 1,4]");
      // findNextMatch after first match start -> second match
      expect(
        model
          .findNextMatch(
            "cat",
            { lineNumber: 1, column: 2 },
            false,
            true,
            null,
            false,
          )
          ?.range.toString(),
      ).toBe("[1,9 -> 1,12]");
      // findNextMatch past last match start -> wraps to first
      expect(
        model
          .findNextMatch(
            "cat",
            { lineNumber: 1, column: 19 },
            false,
            true,
            null,
            false,
          )
          ?.range.toString(),
      ).toBe("[1,1 -> 1,4]");

      // findPreviousMatch at end of third match -> third match
      expect(
        model
          .findPreviousMatch(
            "cat",
            { lineNumber: 1, column: 21 },
            false,
            true,
            null,
            false,
          )
          ?.range.toString(),
      ).toBe("[1,18 -> 1,21]");
      // findPreviousMatch inside third match -> second match
      expect(
        model
          .findPreviousMatch(
            "cat",
            { lineNumber: 1, column: 19 },
            false,
            true,
            null,
            false,
          )
          ?.range.toString(),
      ).toBe("[1,9 -> 1,12]");
      // findPreviousMatch at start of document -> wraps to last match
      expect(
        model
          .findPreviousMatch(
            "cat",
            { lineNumber: 1, column: 1 },
            false,
            true,
            null,
            false,
          )
          ?.range.toString(),
      ).toBe("[1,18 -> 1,21]");

      model.dispose();
    });
  });

  describe("decorations integration", () => {
    it("forces markers forward for an insertion and its redo, independent of stickiness", () => {
      const model = new TextModel("abcd");
      const [left, caret, right] = model.deltaDecorations(
        [],
        [
          {
            range: new Range(1, 1, 1, 3),
            options: {
              stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          },
          { range: new Range(1, 3, 1, 3), options: {} },
          { range: new Range(1, 3, 1, 5), options: {} },
        ],
      );
      const ranges = () =>
        [left, caret, right].map((id) =>
          model.getDecorationRange(id)?.toString(),
        );
      const before = ranges();
      model.pushEditOperations(null, [
        { range: new Range(1, 3, 1, 3), text: "\n_", forceMoveMarkers: true },
      ]);
      const after = ["[1,1 -> 2,2]", "[2,2 -> 2,2]", "[2,2 -> 2,4]"];
      expect(ranges()).toEqual(after);
      model.undo();
      expect(ranges()).toEqual(before);
      model.redo();
      expect(ranges()).toEqual(after);
      model.applyEdits([
        { range: new Range(2, 1, 2, 3), text: "xyz", forceMoveMarkers: true },
      ]);
      expect(ranges()).toEqual([
        "[1,1 -> 2,4]",
        "[2,4 -> 2,4]",
        "[2,4 -> 2,5]",
      ]);
      model.dispose();
    });

    it("tracks decorations across edits, undo/redo, owner filtering, and collections", () => {
      const model = new TextModel("line1\nline2\nline3");
      const decEvents: IModelDecorationsChangedEvent[] = [];
      model.onDidChangeDecorations((e) => decEvents.push(e));

      const [id1, id2] = model.deltaDecorations(
        [],
        [
          {
            range: new Range(2, 1, 2, 6),
            options: {
              className: "highlight",
              stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          },
          {
            range: new Range(3, 1, 3, 99), // clamped to (3, 6)
            options: {
              className: "squiggly-error",
              glyphMarginClassName: "err-glyph",
            },
          },
        ],
      );

      expect(decEvents).toHaveLength(1);
      expect(decEvents[0].affectsGlyphMargin).toBe(true);
      expect(model.getDecorationRange(id2)?.toString()).toBe("[3,1 -> 3,6]");
      expect(model.getDecorationOptions(id1)?.className).toBe("highlight");
      expect(model.getAllDecorations(0, true)).toHaveLength(1);
      expect(model.getAllDecorations(0, false)).toHaveLength(2);
      expect(model.getLineDecorations(2)).toHaveLength(1);
      expect(model.getLinesDecorations(2, 3)).toHaveLength(2);
      expect(model.getDecorationsInRange(new Range(2, 2, 2, 4))).toHaveLength(
        1,
      );

      // Scoped collection with ownerId = 7
      const col = model.createDecorationsCollection(
        [{ range: new Range(1, 1, 1, 6), options: { inlineClassName: "tag" } }],
        7,
      );
      expect(col.length).toBe(1);
      expect(model.getAllDecorations(7)).toHaveLength(3);
      expect(model.getAllDecorations(9)).toHaveLength(2); // owner 0 only

      // Insert a new line at top -> decorations shift down by 1 line
      model.pushEditOperations(null, [
        { range: new Range(1, 1, 1, 1), text: "header\n" },
      ]);
      expect(model.getDecorationRange(id1)?.toString()).toBe("[3,1 -> 3,6]");
      expect(model.getDecorationRange(id2)?.toString()).toBe("[4,1 -> 4,6]");

      // Undo shifts decorations back up
      model.undo();
      expect(model.getDecorationRange(id1)?.toString()).toBe("[2,1 -> 2,6]");
      expect(model.getDecorationRange(id2)?.toString()).toBe("[3,1 -> 3,6]");

      // Redo shifts decorations back down
      model.redo();
      expect(model.getDecorationRange(id1)?.toString()).toBe("[3,1 -> 3,6]");

      col.clear();
      expect(col.length).toBe(0);
      model.dispose();
    });
  });

  describe("disposal guards", () => {
    it("fires onWillDispose once, allows inspection during callback, and guards post-disposal calls", () => {
      const model = new TextModel("important");
      let disposeCalls = 0;
      let textDuringDispose = "";
      let disposedDuringCallback = true;

      model.onWillDispose(() => {
        disposeCalls++;
        disposedDuringCallback = model.isDisposed();
        textDuringDispose = model.getValue();
      });

      model.dispose();
      model.dispose(); // idempotent

      expect(disposeCalls).toBe(1);
      expect(disposedDuringCallback).toBe(false);
      expect(textDuringDispose).toBe("important");
      expect(model.isDisposed()).toBe(true);

      // Safe read-only metadata after dispose
      expect(model.getLanguageId()).toBe("plaintext");
      expect(model.getVersionId()).toBe(1);
      expect(model.getAlternativeVersionId()).toBe(1);
      expect(model.getOptions().tabSize).toBe(4);
      expect(model.canUndo()).toBe(false);
      expect(model.canRedo()).toBe(false);
      expect(model.getDecorationRange("dec-1")).toBeNull();
      expect(model.getDecorationsInRange(new Range(1, 1, 1, 1))).toEqual([]);

      // Guarded methods throw FourError("INVALID_APPLICATION_STATE")
      const guardedCalls: Array<() => unknown> = [
        () => model.getValue(),
        () => model.getValueLength(),
        () => model.setValue("x"),
        () => model.getLinesContent(),
        () => model.getLineCount(),
        () => model.getLineContent(1),
        () => model.getLineLength(1),
        () => model.getLineMinColumn(1),
        () => model.getLineMaxColumn(1),
        () => model.getLineFirstNonWhitespaceColumn(1),
        () => model.getLineLastNonWhitespaceColumn(1),
        () => model.getFullModelRange(),
        () => model.getValueInRange(new Range(1, 1, 1, 1)),
        () => model.getValueLengthInRange(new Range(1, 1, 1, 1)),
        () => model.getCharacterCountInRange(new Range(1, 1, 1, 1)),
        () => model.getOffsetAt({ lineNumber: 1, column: 1 }),
        () => model.getPositionAt(0),
        () => model.validatePosition({ lineNumber: 1, column: 1 }),
        () => model.validateRange(new Range(1, 1, 1, 1)),
        () => model.modifyPosition({ lineNumber: 1, column: 1 }, 1),
        () => model.getWordAtPosition({ lineNumber: 1, column: 1 }),
        () => model.getWordUntilPosition({ lineNumber: 1, column: 1 }),
        () => model.getEOL(),
        () => model.getEndOfLineSequence(),
        () => model.setEOL(EndOfLineSequence.CRLF),
        () => model.pushEOL(EndOfLineSequence.CRLF),
        () => model.setLanguage("ts"),
        () => model.updateOptions({ tabSize: 2 }),
        () => model.detectIndentation(true, 4),
        () => model.normalizeIndentation("  a"),
        () => model.applyEdits([]),
        () => model.pushEditOperations(null, []),
        () => model.pushStackElement(),
        () => model.undo(),
        () => model.redo(),
        () => model.createSnapshot(),
        () => model.findMatches("a", true, false, true, null, false),
        () =>
          model.findNextMatch(
            "a",
            { lineNumber: 1, column: 1 },
            false,
            true,
            null,
            false,
          ),
        () =>
          model.findPreviousMatch(
            "a",
            { lineNumber: 1, column: 1 },
            false,
            true,
            null,
            false,
          ),
        () => model.deltaDecorations([], []),
        () => model.createDecorationsCollection(),
      ];

      for (const fn of guardedCalls) {
        let err: unknown;
        try {
          fn();
        } catch (caught) {
          err = caught;
        }
        expect(isFourError(err)).toBe(true);
        expect((err as FourError).code).toBe("INVALID_APPLICATION_STATE");
      }
    });
  });
});

describe("ModelRegistry and default convenience helpers", () => {
  afterEach(() => {
    getDefaultModelRegistry().disposeAll();
  });

  it("manages models by URI, auto-assigns URIs, rejects duplicates, and cleans up on dispose", () => {
    const registry = new ModelRegistry();
    const created: string[] = [];
    const disposed: string[] = [];

    registry.onDidCreateModel((m) => created.push(m.uri.toString()));
    registry.onWillDisposeModel((m) => {
      // Model is already unregistered before onWillDisposeModel fires, yet still readable
      expect(registry.getModel(m.uri)).toBeNull();
      expect(m.isDisposed()).toBe(false);
      disposed.push(m.uri.toString());
    });

    // Manually occupy inmemory://model/1 first to verify auto-URI skips collisions
    const manualUri = Uri.parse("inmemory://model/1");
    const mManual = registry.createModel("manual", "plaintext", manualUri);
    const mAuto = registry.createModel("auto", "typescript");

    expect(mManual.uri.toString()).toBe("inmemory://model/1");
    expect(mAuto.uri.toString()).toBe("inmemory://model/2");
    expect(registry.getModel(manualUri)).toBe(mManual);
    expect(registry.getModel("inmemory://model/1")).toBe(mManual);
    expect(registry.getModel("inmemory://model/999")).toBeNull();
    expect(registry.getModel(Uri.file("/missing.ts"))).toBeNull();
    expect(registry.getModels()).toEqual([mManual, mAuto]);
    expect(created).toEqual(["inmemory://model/1", "inmemory://model/2"]);

    // Duplicate active URI throws FourError("INVALID_APPLICATION_STATE")
    let duplicateErr: unknown;
    try {
      registry.createModel("dup", "plaintext", Uri.parse("inmemory://model/1"));
    } catch (err) {
      duplicateErr = err;
    }
    expect(isFourError(duplicateErr)).toBe(true);
    expect((duplicateErr as FourError).code).toBe("INVALID_APPLICATION_STATE");

    // setModelLanguage updates model and emits language event
    let changedTo = "";
    mManual.onDidChangeLanguage((e) => {
      changedTo = e.newLanguage;
    });
    registry.setModelLanguage(mManual, "json");
    expect(mManual.getLanguageId()).toBe("json");
    expect(changedTo).toBe("json");

    // Direct disposal removes from registry and frees URI for reuse
    mManual.dispose();
    expect(registry.getModels()).toEqual([mAuto]);
    expect(disposed).toEqual(["inmemory://model/1"]);

    const mReused = registry.createModel("reused", "plaintext", manualUri);
    expect(registry.getModel(manualUri)).toBe(mReused);

    // disposeAll cleans up all remaining models
    registry.disposeAll();
    expect(registry.getModels()).toEqual([]);
    expect(mAuto.isDisposed()).toBe(true);
    expect(mReused.isDisposed()).toBe(true);
  });

  it("exposes lazy singleton convenience helpers", () => {
    const created: string[] = [];
    const disposed: string[] = [];
    const subCreate = onDidCreateModel((m) => created.push(m.uri.toString()));
    const subDispose = onWillDisposeModel((m) =>
      disposed.push(m.uri.toString()),
    );

    const uri = Uri.file("/src/index.ts");
    const model = createModel("export const a = 1;", "typescript", uri);

    expect(getModel(uri)).toBe(model);
    expect(getModel("file:///src/index.ts")).toBe(model);
    expect(getModels()).toContain(model);

    setModelLanguage(model, "javascript");
    expect(model.getLanguageId()).toBe("javascript");

    model.dispose();
    expect(getModel(uri)).toBeNull();
    expect(created).toEqual(["file:///src/index.ts"]);
    expect(disposed).toEqual(["file:///src/index.ts"]);

    subCreate.dispose();
    subDispose.dispose();
  });
});
