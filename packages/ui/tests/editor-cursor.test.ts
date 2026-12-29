import { describe, expect, it, vi } from "vitest";

import {
  CursorChangeReason,
  CursorController,
  DEFAULT_WORD_SEPARATORS,
  type ICursorPositionChangedEvent,
  type ICursorSelectionChangedEvent,
} from "../src/editor/cursor.js";
import { TextModel } from "../src/editor/text-model.js";
import {
  EndOfLineSequence,
  Position,
  Range,
  Selection,
  SelectionDirection,
} from "../src/editor/types.js";

function createEditor(
  text: string,
  options?: {
    wordSeparators?: string;
    tabSize?: number;
    insertSpaces?: boolean;
    readOnly?: boolean;
    defaultEOL?: EndOfLineSequence;
  },
): { model: TextModel; cursor: CursorController } {
  const model = new TextModel(
    text,
    "plaintext",
    undefined,
    options?.defaultEOL !== undefined
      ? { defaultEOL: options.defaultEOL }
      : undefined,
  );
  const cursor = new CursorController(model, {
    wordSeparators: options?.wordSeparators,
    tabSize: options?.tabSize,
    insertSpaces: options?.insertSpaces,
    readOnly: options?.readOnly,
  });
  return { model, cursor };
}

describe("CursorController", () => {
  describe("construction, accessors, normalization, and events", () => {
    it("initializes at (1, 1) and exposes default word separators", () => {
      const { model, cursor } = createEditor("hello\nworld");
      expect(DEFAULT_WORD_SEPARATORS).toBe("`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?");
      expect(cursor.getPosition().equals(new Position(1, 1))).toBe(true);
      expect(
        cursor.getSelection().equalsSelection(new Selection(1, 1, 1, 1)),
      ).toBe(true);
      expect(cursor.getSelections()).toHaveLength(1);
      cursor.dispose();
      model.dispose();
    });

    it("validates setPosition and supports ISelection and IRange in setSelection", () => {
      const { model, cursor } = createEditor("abc\ndefg");
      const posEvents: ICursorPositionChangedEvent[] = [];
      const selEvents: ICursorSelectionChangedEvent[] = [];
      cursor.onDidChangeCursorPosition((e) => posEvents.push(e));
      cursor.onDidChangeCursorSelection((e) => selEvents.push(e));

      cursor.setPosition({ lineNumber: 99, column: 99 }, "test");
      expect(cursor.getPosition()).toEqual(new Position(2, 5));
      expect(posEvents).toHaveLength(1);
      expect(posEvents[0].source).toBe("test");
      expect(posEvents[0].reason).toBe(CursorChangeReason.Explicit);
      expect(selEvents).toHaveLength(1);
      expect(selEvents[0].modelVersionId).toBe(model.getVersionId());

      // Setting identical position emits no redundant event.
      cursor.setPosition({ lineNumber: 2, column: 5 });
      expect(posEvents).toHaveLength(1);
      expect(selEvents).toHaveLength(1);

      // Plain IRange creates LTR selection.
      cursor.setSelection({
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 4,
      });
      expect(cursor.getSelection().getDirection()).toBe(SelectionDirection.LTR);
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 1, 4));

      // Plain ISelection preserves RTL direction; active position stays at (1, 1)
      // after moving anchor only if we test position-unchanged selection update.
      cursor.setPosition({ lineNumber: 1, column: 1 });
      const posCountBefore = posEvents.length;
      const selCountBefore = selEvents.length;
      cursor.setSelection({
        selectionStartLineNumber: 1,
        selectionStartColumn: 4,
        positionLineNumber: 1,
        positionColumn: 1,
      });
      expect(cursor.getSelection().getDirection()).toBe(SelectionDirection.RTL);
      expect(posEvents).toHaveLength(posCountBefore);
      expect(selEvents).toHaveLength(selCountBefore + 1);

      cursor.dispose();
      model.dispose();
    });

    it("normalizes selections: merges duplicates/overlaps, keeps primary identity, sorts secondaries, preserves adjacent non-empty", () => {
      const { model, cursor } = createEditor("foofoo bar baz\nline2\nline3");

      // Empty setSelections is ignored.
      cursor.setSelections([]);
      expect(cursor.getPosition()).toEqual(new Position(1, 1));

      // Primary at line 3, overlapping secondaries on line 1, duplicate on line 2.
      cursor.setSelections([
        new Selection(3, 5, 3, 2), // primary RTL on line 3
        new Selection(2, 1, 2, 1),
        new Selection(2, 1, 2, 1), // duplicate empty
        new Selection(1, 1, 1, 4), // "foo"
        new Selection(1, 4, 1, 7), // adjacent "foo" -> kept distinct!
        new Selection(1, 8, 1, 12), // overlaps with next
        new Selection(1, 10, 1, 14),
        new Selection(1, 9, 1, 9), // empty inside overlap
      ]);

      const sels = cursor.getSelections();
      expect(sels).toHaveLength(5);
      // Primary stays at index 0 with RTL preserved.
      expect(sels[0]).toEqual(new Selection(3, 5, 3, 2));
      // Secondaries sorted ascending.
      expect(sels[1]).toEqual(new Selection(1, 1, 1, 4));
      expect(sels[2]).toEqual(new Selection(1, 4, 1, 7));
      expect(sels[3]).toEqual(new Selection(1, 8, 1, 14));
      expect(sels[4]).toEqual(new Selection(2, 1, 2, 1));

      // Primary merges with an earlier overlapping selection and keeps primary RTL.
      cursor.setSelections([
        new Selection(1, 10, 1, 5), // primary RTL [5..10]
        new Selection(1, 2, 1, 7), // earlier LTR [2..7]
      ]);
      expect(cursor.getSelections()).toEqual([new Selection(1, 10, 1, 2)]);

      // Primary merges with a later overlapping selection and keeps primary direction.
      cursor.setSelections([
        new Selection(1, 2, 1, 7), // primary LTR [2..7]
        new Selection(1, 10, 1, 5), // later RTL [5..10]
      ]);
      expect(cursor.getSelections()).toEqual([new Selection(1, 2, 1, 10)]);

      // Empty cursor before non-empty selection at same start merges and adopts non-empty direction.
      cursor.setSelections([
        new Selection(2, 1, 2, 1), // primary
        new Selection(1, 3, 1, 3), // empty at start of next
        new Selection(1, 6, 1, 3), // RTL [3..6]
      ]);
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 1, 2, 1),
        new Selection(1, 6, 1, 3),
      ]);

      // resetToPrimaryCursor drops secondaries; second call is a no-op.
      cursor.resetToPrimaryCursor("esc");
      expect(cursor.getSelections()).toEqual([new Selection(2, 1, 2, 1)]);
      cursor.resetToPrimaryCursor("esc");
      expect(cursor.getSelections()).toHaveLength(1);

      cursor.dispose();
      model.dispose();
    });

    it("handles model setValue (ContentFlush), external edits (RecoverFromMarkers), and dispose", () => {
      const { model, cursor } = createEditor("abcdef\nghijkl\nmnopqr");
      const posEvents: ICursorPositionChangedEvent[] = [];
      const selEvents: ICursorSelectionChangedEvent[] = [];
      cursor.onDidChangeCursorPosition((e) => posEvents.push(e));
      cursor.onDidChangeCursorSelection((e) => selEvents.push(e));

      cursor.setSelections([
        new Selection(3, 6, 3, 6),
        new Selection(2, 5, 2, 5),
      ]);
      posEvents.length = 0;
      selEvents.length = 0;

      // External edit deletes line 3 -> cursors clamped to line 2.
      model.applyEdits([{ range: new Range(2, 7, 3, 7), text: "" }]);
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 6, 2, 6),
        new Selection(2, 5, 2, 5),
      ]);
      expect(posEvents[0].reason).toBe(CursorChangeReason.RecoverFromMarkers);
      expect(selEvents[0].reason).toBe(CursorChangeReason.RecoverFromMarkers);

      // setValue flushes cursors to (1, 1) with ContentFlush.
      posEvents.length = 0;
      selEvents.length = 0;
      model.setValue("fresh");
      expect(cursor.getSelections()).toEqual([new Selection(1, 1, 1, 1)]);
      expect(posEvents).toHaveLength(1);
      expect(posEvents[0].reason).toBe(CursorChangeReason.ContentFlush);
      expect(selEvents).toHaveLength(1);
      expect(selEvents[0].reason).toBe(CursorChangeReason.ContentFlush);

      // Even when already at (1, 1), setValue still emits ContentFlush.
      posEvents.length = 0;
      model.setValue("again");
      expect(posEvents).toHaveLength(1);
      expect(posEvents[0].reason).toBe(CursorChangeReason.ContentFlush);

      // After dispose, methods and model updates become no-ops.
      cursor.dispose();
      cursor.dispose(); // idempotent
      posEvents.length = 0;
      model.setValue("after dispose");
      cursor.setPosition({ lineNumber: 1, column: 3 });
      cursor.setSelection(new Selection(1, 1, 1, 3));
      cursor.setSelections([new Selection(1, 1, 1, 3)]);
      cursor.resetToPrimaryCursor();
      cursor.moveLeft();
      cursor.moveRight();
      cursor.moveUp();
      cursor.moveDown();
      cursor.moveWordLeft();
      cursor.moveWordRight();
      cursor.moveLineStart();
      cursor.moveLineEnd();
      cursor.moveTop();
      cursor.moveBottom();
      cursor.selectAll();
      cursor.expandLineSelection();
      cursor.selectWordAtCursor();
      cursor.addCursorAbove();
      cursor.addCursorBelow();
      expect(cursor.addSelectionToNextFindMatch()).toBe(false);
      expect(cursor.selectAllOccurrences()).toBe(0);
      cursor.addCursorsToLineEnds();
      cursor.columnSelect(
        { lineNumber: 1, column: 1 },
        { lineNumber: 1, column: 3 },
      );
      cursor.type("x");
      expect(posEvents).toHaveLength(0);
      expect(model.getValue()).toBe("after dispose");

      model.dispose();
    });
  });

  describe("navigation (single-cursor and multi-cursor)", () => {
    it("supports moveLeft and moveRight with selection collapse, selection mode, and line wrapping", () => {
      const { model, cursor } = createEditor("ab\ncd");

      // At (1, 1), moveLeft stays at (1, 1).
      cursor.moveLeft();
      expect(cursor.getPosition()).toEqual(new Position(1, 1));

      // Move right across line 1 -> wraps to line 2.
      cursor.moveRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 2));
      cursor.moveRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 3));
      cursor.moveRight();
      expect(cursor.getPosition()).toEqual(new Position(2, 1));
      cursor.moveRight();
      cursor.moveRight();
      expect(cursor.getPosition()).toEqual(new Position(2, 3));
      // At EOF, moveRight stays put.
      cursor.moveRight();
      expect(cursor.getPosition()).toEqual(new Position(2, 3));

      // Move left wraps back to line 1 end.
      cursor.moveLeft();
      cursor.moveLeft();
      expect(cursor.getPosition()).toEqual(new Position(2, 1));
      cursor.moveLeft();
      expect(cursor.getPosition()).toEqual(new Position(1, 3));

      // Selection mode & collapse to start/end.
      cursor.setPosition({ lineNumber: 1, column: 1 });
      cursor.moveRight(true);
      cursor.moveRight(true);
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 1, 3));
      cursor.moveLeft(false); // collapses to start
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 1, 1));

      cursor.setSelection(new Selection(1, 1, 1, 3));
      cursor.moveRight(false); // collapses to end
      expect(cursor.getSelection()).toEqual(new Selection(1, 3, 1, 3));

      // Extending left in selection mode creates RTL selection.
      cursor.moveLeft(true);
      expect(cursor.getSelection()).toEqual(new Selection(1, 3, 1, 2));

      cursor.dispose();
      model.dispose();
    });

    it("supports moveUp and moveDown with leftoverVisibleColumn preservation and custom line count", () => {
      const { model, cursor } = createEditor(
        "0123456789\nhi\n\nabcdefghij\n1234567890",
      );
      cursor.setPosition({ lineNumber: 1, column: 8 });

      // Move down across shorter and empty lines -> remembers col 8.
      cursor.moveDown();
      expect(cursor.getPosition()).toEqual(new Position(2, 3));
      cursor.moveDown();
      expect(cursor.getPosition()).toEqual(new Position(3, 1));
      cursor.moveDown();
      expect(cursor.getPosition()).toEqual(new Position(4, 8));

      // Move up by 3 lines -> back to line 1 col 8.
      cursor.moveUp(false, 3);
      expect(cursor.getPosition()).toEqual(new Position(1, 8));

      // Moving up from line 1 goes to (1, 1) and resets desired col.
      cursor.moveUp();
      expect(cursor.getPosition()).toEqual(new Position(1, 1));

      // Moving down by 10 clamps to last line, then moving down on last line goes to line end.
      cursor.moveDown(false, 10);
      expect(cursor.getPosition()).toEqual(new Position(5, 1));
      cursor.moveDown();
      expect(cursor.getPosition()).toEqual(new Position(5, 11));

      // Non-empty selection: moveUp starts from start, moveDown starts from end.
      cursor.setSelection(new Selection(2, 1, 4, 5));
      cursor.moveUp();
      expect(cursor.getPosition()).toEqual(new Position(1, 1));

      cursor.setSelection(new Selection(2, 1, 4, 5));
      cursor.moveDown();
      expect(cursor.getPosition()).toEqual(new Position(5, 5));

      // Vertical selection mode preserves anchor and leftover column.
      cursor.setPosition({ lineNumber: 1, column: 8 });
      cursor.moveDown(true);
      cursor.moveDown(true);
      cursor.moveDown(true);
      expect(cursor.getSelection()).toEqual(new Selection(1, 8, 4, 8));
      cursor.moveUp(true, 2);
      expect(cursor.getSelection()).toEqual(new Selection(1, 8, 2, 3));

      // Non-finite and non-positive lines clamp to 1.
      cursor.moveDown(false, Number.NaN);
      expect(cursor.getPosition().lineNumber).toBe(3);
      cursor.moveDown(false, 0);
      expect(cursor.getPosition().lineNumber).toBe(4);

      cursor.dispose();
      model.dispose();
    });

    it("supports moveWordLeft and moveWordRight across words, punctuation, whitespace, and line breaks", () => {
      const { model, cursor } = createEditor("  foo.bar  \n  baz");

      cursor.moveWordRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 6)); // after foo
      cursor.moveWordRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 7)); // after .
      cursor.moveWordRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 10)); // after bar
      cursor.moveWordRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 12)); // EOL after trailing spaces
      cursor.moveWordRight();
      expect(cursor.getPosition()).toEqual(new Position(2, 1)); // start of line 2
      cursor.moveWordRight(true);
      expect(cursor.getSelection()).toEqual(new Selection(2, 1, 2, 6));
      // Already at EOF.
      cursor.moveWordRight();
      expect(cursor.getPosition()).toEqual(new Position(2, 6));

      // Walk backwards.
      cursor.moveWordLeft();
      expect(cursor.getPosition()).toEqual(new Position(2, 3)); // before baz
      cursor.moveWordLeft();
      expect(cursor.getPosition()).toEqual(new Position(2, 1)); // leading spaces only -> col 1
      cursor.moveWordLeft();
      expect(cursor.getPosition()).toEqual(new Position(1, 12)); // prev line EOL
      cursor.moveWordLeft();
      expect(cursor.getPosition()).toEqual(new Position(1, 7)); // before bar
      cursor.moveWordLeft(true);
      expect(cursor.getSelection()).toEqual(new Selection(1, 7, 1, 6)); // selects "."
      cursor.moveWordLeft();
      expect(cursor.getPosition()).toEqual(new Position(1, 3)); // before foo
      cursor.moveWordLeft();
      expect(cursor.getPosition()).toEqual(new Position(1, 1));
      cursor.moveWordLeft();
      expect(cursor.getPosition()).toEqual(new Position(1, 1));

      // Custom word separators (treat hyphen as part of word).
      model.setValue("my-var next");
      cursor.updateOptions({ wordSeparators: " ." });
      cursor.moveWordRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 7));

      cursor.dispose();
      model.dispose();
    });

    it("supports smart moveLineStart, moveLineEnd, moveTop, moveBottom, selectAll, expandLineSelection, and selectWordAtCursor", () => {
      const { model, cursor } = createEditor("    indented\nplain\n   \nlast");

      // Smart Home toggles between col 5 (first non-ws) and col 1.
      cursor.setPosition({ lineNumber: 1, column: 10 });
      cursor.moveLineStart();
      expect(cursor.getPosition()).toEqual(new Position(1, 5));
      cursor.moveLineStart();
      expect(cursor.getPosition()).toEqual(new Position(1, 1));
      cursor.moveLineStart(true);
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 1, 5));

      // Whitespace-only line goes to col 1.
      cursor.setPosition({ lineNumber: 3, column: 3 });
      cursor.moveLineStart();
      expect(cursor.getPosition()).toEqual(new Position(3, 1));

      // moveLineEnd (normal & selection mode).
      cursor.setPosition({ lineNumber: 2, column: 2 });
      cursor.moveLineEnd();
      expect(cursor.getPosition()).toEqual(new Position(2, 6));
      cursor.setPosition({ lineNumber: 2, column: 2 });
      cursor.moveLineEnd(true);
      expect(cursor.getSelection()).toEqual(new Selection(2, 2, 2, 6));

      // moveTop / moveBottom.
      cursor.moveBottom();
      expect(cursor.getPosition()).toEqual(new Position(4, 5));
      cursor.moveTop(true);
      expect(cursor.getSelection()).toEqual(new Selection(4, 5, 1, 1));
      cursor.moveTop();
      expect(cursor.getPosition()).toEqual(new Position(1, 1));
      cursor.moveBottom(true);
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 4, 5));

      // selectAll.
      cursor.setPosition({ lineNumber: 2, column: 2 });
      cursor.selectAll();
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 4, 5));

      // expandLineSelection progressively expands line by line.
      cursor.setPosition({ lineNumber: 1, column: 6 });
      cursor.expandLineSelection();
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 2, 1));
      cursor.expandLineSelection();
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 3, 1));
      cursor.expandLineSelection();
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 4, 1));
      cursor.expandLineSelection();
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 4, 5));
      // Expanding on last line directly selects to line end.
      cursor.setPosition({ lineNumber: 4, column: 2 });
      cursor.expandLineSelection();
      expect(cursor.getSelection()).toEqual(new Selection(4, 1, 4, 5));

      // selectWordAtCursor (middle, end of word, whitespace, empty line).
      model.setValue("alpha beta\n");
      cursor.setSelections([
        new Selection(1, 3, 1, 3), // middle of alpha
        new Selection(1, 11, 1, 11), // end of beta
        new Selection(2, 1, 2, 1), // empty line -> unchanged
      ]);
      cursor.selectWordAtCursor();
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 1, 1, 6),
        new Selection(1, 7, 1, 11),
        new Selection(2, 1, 2, 1),
      ]);

      cursor.dispose();
      model.dispose();
    });
  });

  describe("grapheme-safe navigation and editing (Intl.Segmenter and surrogate-pair fallback)", () => {
    it("steps across ZWJ emoji, flag emoji, combining marks, and skin tones as single graphemes", () => {
      const family = "👨‍👩‍👧‍👦"; // UTF-16 length 11
      const accent = "e\u0301"; // UTF-16 length 2
      const flag = "🇺🇸"; // UTF-16 length 4
      const { model, cursor } = createEditor(`a${family}${accent}${flag}z`);

      const colAfterA = 2;
      const colAfterFamily = colAfterA + family.length;
      const colAfterAccent = colAfterFamily + accent.length;
      const colAfterFlag = colAfterAccent + flag.length;
      const colEnd = colAfterFlag + 1;

      cursor.moveRight();
      expect(cursor.getPosition().column).toBe(colAfterA);
      cursor.moveRight();
      expect(cursor.getPosition().column).toBe(colAfterFamily);
      cursor.moveRight();
      expect(cursor.getPosition().column).toBe(colAfterAccent);
      cursor.moveRight();
      expect(cursor.getPosition().column).toBe(colAfterFlag);
      cursor.moveRight();
      expect(cursor.getPosition().column).toBe(colEnd);

      cursor.moveLeft();
      expect(cursor.getPosition().column).toBe(colAfterFlag);
      cursor.moveLeft();
      expect(cursor.getPosition().column).toBe(colAfterAccent);
      cursor.moveLeft();
      expect(cursor.getPosition().column).toBe(colAfterFamily);
      cursor.moveLeft();
      expect(cursor.getPosition().column).toBe(colAfterA);

      // deleteRight removes entire family emoji cluster in one step.
      cursor.deleteRight();
      expect(model.getValue()).toBe(`a${accent}${flag}z`);

      // deleteLeft at end of flag removes entire flag emoji.
      cursor.setPosition({
        lineNumber: 1,
        column: 1 + 1 + accent.length + flag.length,
      });
      cursor.deleteLeft();
      expect(model.getValue()).toBe(`a${accent}z`);

      // Vertical move snaps to grapheme boundary instead of landing inside cluster.
      model.setValue(`0123456789\na${family}z`);
      cursor.setPosition({ lineNumber: 1, column: 5 });
      cursor.moveDown();
      expect(cursor.getPosition()).toEqual(new Position(2, 2)); // snapped to start of family emoji

      cursor.dispose();
      model.dispose();
    });

    it("falls back cleanly to UTF-16 surrogate-pair stepping when Intl.Segmenter is unavailable", () => {
      const originalSegmenter = Intl.Segmenter;
      vi.stubGlobal("Intl", {
        ...Intl,
        Segmenter: undefined,
      });

      try {
        const emoji = "😀"; // UTF-16 surrogate pair length 2
        const { model, cursor } = createEditor(`01234\na${emoji}b`);

        cursor.setPosition({ lineNumber: 2, column: 1 });
        cursor.moveRight(); // after 'a' -> col 2
        expect(cursor.getPosition().column).toBe(2);
        cursor.moveRight(); // across surrogate pair -> col 4
        expect(cursor.getPosition().column).toBe(4);
        cursor.moveLeft(); // back across surrogate pair -> col 2
        expect(cursor.getPosition().column).toBe(2);

        // Vertical move landing between high and low surrogate snaps to start of pair.
        cursor.setPosition({ lineNumber: 1, column: 3 }); // idx 2 -> low surrogate on line 2
        cursor.moveDown();
        expect(cursor.getPosition()).toEqual(new Position(2, 2));

        // Vertical move landing on normal BMP character stays exact.
        cursor.setPosition({ lineNumber: 1, column: 4 });
        cursor.moveDown();
        expect(cursor.getPosition()).toEqual(new Position(2, 4));

        // Backspace removes full surrogate pair.
        cursor.deleteLeft();
        expect(model.getLineContent(2)).toBe("ab");

        // Forward delete removes full surrogate pair.
        model.setValue(`a${emoji}b`);
        cursor.setPosition({ lineNumber: 1, column: 2 });
        cursor.deleteRight();
        expect(model.getValue()).toBe("ab");

        cursor.dispose();
        model.dispose();
      } finally {
        vi.stubGlobal("Intl", {
          ...Intl,
          Segmenter: originalSegmenter,
        });
      }
    });
  });

  describe("multi-cursor and column/box selection", () => {
    it("supports addCursorAbove and addCursorBelow across shorter lines and single-line/multi-line selections", () => {
      const { model, cursor } = createEditor("abcdef\nhi\n123456\nxyz");

      // Collapsed cursor at line 1 col 6: addCursorAbove is no-op at line 1; addCursorBelow preserves col 6.
      cursor.setPosition({ lineNumber: 1, column: 6 });
      cursor.addCursorAbove();
      expect(cursor.getSelections()).toHaveLength(1);

      cursor.addCursorBelow();
      cursor.addCursorBelow();
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 6, 1, 6),
        new Selection(2, 3, 2, 3),
        new Selection(3, 6, 3, 6),
      ]);

      // Adding above across shorter line preserves leftover column.
      cursor.setPosition({ lineNumber: 3, column: 6 });
      cursor.addCursorAbove();
      cursor.addCursorAbove();
      expect(cursor.getSelections()).toEqual([
        new Selection(3, 6, 3, 6),
        new Selection(1, 6, 1, 6),
        new Selection(2, 3, 2, 3),
      ]);

      // Adding below at bottom line doesn't fail or create out-of-bounds cursors.
      cursor.setPosition({ lineNumber: 4, column: 2 });
      cursor.addCursorBelow();
      expect(cursor.getSelections()).toEqual([new Selection(4, 2, 4, 2)]);

      // Single-line selection copies column range above and below.
      cursor.setSelection(new Selection(3, 2, 3, 5));
      cursor.addCursorAbove();
      expect(cursor.getSelections()).toEqual([
        new Selection(3, 2, 3, 5),
        new Selection(2, 2, 2, 3),
      ]);

      cursor.setSelection(new Selection(1, 2, 1, 5));
      cursor.addCursorBelow();
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 2, 1, 5),
        new Selection(2, 2, 2, 3),
      ]);

      // Multi-line selection adds collapsed cursor above/below active line.
      cursor.setSelection(new Selection(2, 1, 3, 4));
      cursor.addCursorAbove();
      expect(cursor.getSelections().length).toBe(2);

      cursor.setSelection(new Selection(1, 1, 2, 2));
      cursor.addCursorBelow();
      expect(cursor.getSelections().length).toBe(2);

      cursor.dispose();
      model.dispose();
    });

    it("supports addSelectionToNextFindMatch with word auto-select, wrap-around, matchCase, and wholeWord", () => {
      const { model, cursor } = createEditor(
        "foo   bar Foo foobar\nfoo baz foo",
      );

      // Collapsed strictly inside whitespace -> returns false.
      cursor.setPosition({ lineNumber: 1, column: 5 });
      expect(cursor.addSelectionToNextFindMatch()).toBe(false);

      // Start on middle "foo" on line 2 col 2 -> selects word first.
      cursor.setPosition({ lineNumber: 2, column: 2 });
      expect(cursor.addSelectionToNextFindMatch(true, true)).toBe(true);
      expect(cursor.getSelections()).toEqual([new Selection(2, 1, 2, 4)]);

      // Next whole-word case-sensitive match -> (2, 9 -> 2, 12).
      expect(cursor.addSelectionToNextFindMatch(true, true)).toBe(true);
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 1, 2, 4),
        new Selection(2, 9, 2, 12),
      ]);

      // Wraps around to line 1 (1, 1 -> 1, 4), skipping "Foo" and "foobar".
      expect(cursor.addSelectionToNextFindMatch(true, true)).toBe(true);
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 1, 2, 4),
        new Selection(1, 1, 1, 4),
        new Selection(2, 9, 2, 12),
      ]);

      // All matching occurrences already selected -> returns false.
      expect(cursor.addSelectionToNextFindMatch(true, true)).toBe(false);

      // Case-insensitive, non-whole-word picks up "Foo" and "foo" in "foobar".
      expect(cursor.addSelectionToNextFindMatch(false, false)).toBe(true);
      expect(cursor.addSelectionToNextFindMatch(false, false)).toBe(true);
      expect(cursor.getSelections()).toHaveLength(5);
      expect(cursor.addSelectionToNextFindMatch(false, false)).toBe(false);

      // Touching adjacent occurrences ("foofoo") stay separate.
      model.setValue("foofoo");
      cursor.setSelection(new Selection(1, 1, 1, 4));
      expect(cursor.addSelectionToNextFindMatch()).toBe(true);
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 1, 1, 4),
        new Selection(1, 4, 1, 7),
      ]);

      // Selection not matching whole word when wholeWord=true returns false.
      model.setValue("foobar");
      cursor.setSelection(new Selection(1, 1, 1, 4));
      expect(cursor.addSelectionToNextFindMatch(false, true)).toBe(false);

      cursor.dispose();
      model.dispose();
    });

    it("supports selectAllOccurrences", () => {
      const { model, cursor } = createEditor("cat   Cat caterpillar cat");

      // Strictly inside whitespace returns 0.
      cursor.setPosition({ lineNumber: 1, column: 5 });
      expect(cursor.selectAllOccurrences()).toBe(0);

      // Collapsed on second whole-word "cat" (last word).
      cursor.setPosition({ lineNumber: 1, column: 24 });
      expect(cursor.selectAllOccurrences(true, true)).toBe(2);
      // Primary stays on the occurrence where cursor started.
      expect(cursor.getSelection()).toEqual(new Selection(1, 23, 1, 26));
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 23, 1, 26),
        new Selection(1, 1, 1, 4),
      ]);

      // Case-insensitive non-whole-word finds all 4 occurrences.
      expect(cursor.selectAllOccurrences(false, false)).toBe(4);
      expect(cursor.getSelections()).toHaveLength(4);

      // Non-whole-word selection with wholeWord=true finds the 2 whole words.
      cursor.setSelection(new Selection(1, 11, 1, 14)); // "cat" inside caterpillar
      expect(cursor.selectAllOccurrences(true, true)).toBe(2);

      cursor.setSelection(new Selection(1, 11, 1, 15)); // "cate"
      expect(cursor.selectAllOccurrences(true, true)).toBe(0);

      cursor.dispose();
      model.dispose();
    });

    it("supports addCursorsToLineEnds", () => {
      const { model, cursor } = createEditor("one\ntwo\nthree\nfour");

      // Multi-line selection ending at col 1 of line 4 covers lines 1..3.
      cursor.setSelection(new Selection(1, 1, 4, 1));
      cursor.addCursorsToLineEnds();
      expect(cursor.getSelections()).toEqual([
        new Selection(3, 6, 3, 6), // primary clamped to endLine 3
        new Selection(1, 4, 1, 4),
        new Selection(2, 4, 2, 4),
      ]);

      // RTL multi-line selection keeps primary on line 1.
      cursor.setSelection(new Selection(3, 3, 1, 2));
      cursor.addCursorsToLineEnds();
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 4, 1, 4),
        new Selection(2, 4, 2, 4),
        new Selection(3, 6, 3, 6),
      ]);

      cursor.dispose();
      model.dispose();
    });

    it("supports rectangular columnSelect in LTR/RTL and upward/downward directions with per-line clamping", () => {
      const { model, cursor } = createEditor("0123456789\nhi\n\nabcdefghij");

      // Top-to-bottom LTR.
      cursor.columnSelect(
        { lineNumber: 1, column: 3 },
        { lineNumber: 4, column: 8 },
      );
      expect(cursor.getPosition()).toEqual(new Position(4, 8));
      expect(cursor.getSelections()).toEqual([
        new Selection(4, 3, 4, 8), // primary on toPosition line
        new Selection(1, 3, 1, 8),
        new Selection(2, 3, 2, 3), // clamped on short line
        new Selection(3, 1, 3, 1), // clamped on empty line
      ]);

      // Bottom-to-top RTL.
      cursor.columnSelect(
        { lineNumber: 4, column: 8 },
        { lineNumber: 1, column: 3 },
      );
      expect(cursor.getPosition()).toEqual(new Position(1, 3));
      expect(cursor.getSelection().getDirection()).toBe(SelectionDirection.RTL);
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 8, 1, 3),
        new Selection(2, 3, 2, 3),
        new Selection(3, 1, 3, 1),
        new Selection(4, 8, 4, 3),
      ]);

      // Non-finite coordinates fall back cleanly to (1, 1).
      cursor.columnSelect(
        { lineNumber: Number.NaN, column: Number.NaN },
        { lineNumber: Number.POSITIVE_INFINITY, column: Number.NaN },
      );
      expect(cursor.getPosition()).toEqual(new Position(1, 1));

      cursor.dispose();
      model.dispose();
    });
  });

  describe("text and line editing commands", () => {
    it("supports type (single, multi-cursor, paste reason, empty string)", () => {
      const { model, cursor } = createEditor("foo\nbar");
      const selEvents: ICursorSelectionChangedEvent[] = [];
      cursor.onDidChangeCursorSelection((e) => selEvents.push(e));

      // Empty text with empty selections is a no-op.
      cursor.type("");
      expect(model.getValue()).toBe("foo\nbar");
      expect(selEvents).toHaveLength(0);

      // Multi-cursor typing replaces selections.
      cursor.setSelections([
        new Selection(2, 1, 2, 4), // primary on line 2
        new Selection(1, 1, 1, 4), // secondary on line 1
      ]);
      selEvents.length = 0;
      cursor.type("baz", "paste");
      expect(model.getValue()).toBe("baz\nbaz");
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 4, 2, 4), // primary stayed on line 2
        new Selection(1, 4, 1, 4),
      ]);
      expect(selEvents[0].reason).toBe(CursorChangeReason.Paste);
      expect(selEvents[0].source).toBe("paste");

      // Empty text with non-empty selection deletes it.
      cursor.setSelection(new Selection(1, 1, 1, 4));
      cursor.type("");
      expect(model.getValue()).toBe("\nbaz");

      cursor.dispose();
      model.dispose();
    });

    it("supports enter with auto-indentation, explicit indentText, and CRLF models", () => {
      const { model, cursor } = createEditor("    hello", {
        defaultEOL: EndOfLineSequence.CRLF,
      });

      // End of indented line preserves leading spaces.
      cursor.setPosition({ lineNumber: 1, column: 10 });
      cursor.enter();
      expect(model.getValue()).toBe("    hello\r\n    ");
      expect(cursor.getPosition()).toEqual(new Position(2, 5));

      // Inside leading whitespace only preserves indent up to cursor.
      cursor.setPosition({ lineNumber: 1, column: 3 });
      cursor.enter();
      expect(model.getLineContent(1)).toBe("  ");
      expect(model.getLineContent(2)).toBe("    hello");
      expect(cursor.getPosition()).toEqual(new Position(2, 3));

      // Explicit indentText overrides auto-indent.
      cursor.setPosition({ lineNumber: 2, column: 10 });
      cursor.enter("\t");
      expect(model.getLineContent(3)).toBe("\t");
      expect(cursor.getPosition()).toEqual(new Position(3, 2));

      cursor.dispose();
      model.dispose();
    });

    it("supports tab (spaces to tab stop, real tabs, multi-line selection indent, model options)", () => {
      const { model, cursor } = createEditor("ab\ncd", {
        tabSize: 4,
        insertSpaces: true,
      });

      // At col 3 ("ab|"), next tab stop is 2 spaces away.
      cursor.setPosition({ lineNumber: 1, column: 3 });
      cursor.tab();
      expect(model.getLineContent(1)).toBe("ab  ");
      expect(cursor.getPosition()).toEqual(new Position(1, 5));

      // Tab calculation on line containing a real tab.
      model.setValue("\ta");
      cursor.setPosition({ lineNumber: 1, column: 3 }); // visual col 5 -> 3 spaces to col 8
      cursor.tab();
      expect(model.getLineContent(1)).toBe("\ta   ");

      // insertSpaces: false inserts a literal tab.
      cursor.updateOptions({ insertSpaces: false });
      cursor.setPosition({ lineNumber: 1, column: 1 });
      cursor.tab();
      expect(model.getLineContent(1)).toBe("\t\ta   ");

      // Multi-line selection delegates to indentLines.
      model.setValue("a\nb\nc");
      cursor.updateOptions({ insertSpaces: true, tabSize: 2 });
      cursor.setSelection(new Selection(1, 1, 2, 2));
      cursor.tab();
      expect(model.getValue()).toBe("  a\n  b\nc");

      // Inheriting model options when controller options omit tabSize/insertSpaces.
      const model2 = new TextModel("x", "plaintext", undefined, {
        tabSize: 3,
        insertSpaces: true,
      });
      const cursor2 = new CursorController(model2);
      cursor2.tab();
      expect(model2.getValue()).toBe("   x");
      cursor2.dispose();
      model2.dispose();

      cursor.dispose();
      model.dispose();
    });

    it("supports deleteLeft, deleteRight, deleteWordLeft, and deleteWordRight including overlapping multi-cursor deletes", () => {
      const { model, cursor } = createEditor("hello world\nsecond line");

      // deleteLeft at (1, 1) is no-op.
      cursor.deleteLeft();
      expect(model.getValue()).toBe("hello world\nsecond line");

      // deleteLeft at line 2 col 1 merges lines.
      cursor.setPosition({ lineNumber: 2, column: 1 });
      cursor.deleteLeft();
      expect(model.getValue()).toBe("hello worldsecond line");
      expect(cursor.getPosition()).toEqual(new Position(1, 12));

      // deleteLeft with non-empty selection.
      cursor.setSelection(new Selection(1, 7, 1, 12));
      cursor.deleteLeft();
      expect(model.getValue()).toBe("hello second line");

      // deleteRight at EOF is no-op.
      cursor.moveBottom();
      cursor.deleteRight();
      expect(model.getValue()).toBe("hello second line");

      // deleteRight at EOL joins next line.
      model.setValue("ab\ncd");
      cursor.setPosition({ lineNumber: 1, column: 3 });
      cursor.deleteRight();
      expect(model.getValue()).toBe("abcd");
      expect(cursor.getPosition()).toEqual(new Position(1, 3));

      // deleteRight with non-empty selection.
      cursor.setSelection(new Selection(1, 2, 1, 4));
      cursor.deleteRight();
      expect(model.getValue()).toBe("ad");

      // deleteWordLeft & deleteWordRight with overlapping cursors inside same word.
      model.setValue("abcdef ghijkl");
      cursor.setSelections([
        new Selection(1, 3, 1, 3),
        new Selection(1, 5, 1, 5),
      ]);
      cursor.deleteWordLeft();
      expect(model.getValue()).toBe("ef ghijkl");
      expect(cursor.getSelections()).toEqual([new Selection(1, 1, 1, 1)]);

      // deleteWordLeft at (1, 1) is no-op.
      cursor.deleteWordLeft();
      expect(model.getValue()).toBe("ef ghijkl");

      // deleteWordLeft with selection deletes selection.
      cursor.setSelection(new Selection(1, 1, 1, 3));
      cursor.deleteWordLeft();
      expect(model.getValue()).toBe(" ghijkl");

      // deleteWordRight with overlapping cursors inside same word.
      model.setValue("abcdef ghijkl");
      cursor.setSelections([
        new Selection(1, 2, 1, 2),
        new Selection(1, 4, 1, 4),
      ]);
      cursor.deleteWordRight();
      expect(model.getValue()).toBe("a ghijkl");
      expect(cursor.getSelections()).toEqual([new Selection(1, 2, 1, 2)]);

      // deleteWordRight at EOF is no-op; with selection deletes selection.
      cursor.moveBottom();
      cursor.deleteWordRight();
      expect(model.getValue()).toBe("a ghijkl");
      cursor.setSelection(new Selection(1, 3, 1, 9));
      cursor.deleteWordRight();
      expect(model.getValue()).toBe("a ");

      // Multi-cursor deleteLeft where one cursor is at (1,1) (empty op) and another deletes.
      model.setValue("abcd");
      cursor.setSelections([
        new Selection(1, 1, 1, 1),
        new Selection(1, 4, 1, 4),
      ]);
      cursor.deleteLeft();
      expect(model.getValue()).toBe("abd");

      cursor.dispose();
      model.dispose();
    });

    it("supports deleteLines across first, middle, last, all, and multi-cursor lines", () => {
      const { model, cursor } = createEditor("one\ntwo\nthree\nfour\nfive");

      // Delete first line.
      cursor.setPosition({ lineNumber: 1, column: 2 });
      cursor.deleteLines();
      expect(model.getValue()).toBe("two\nthree\nfour\nfive");
      expect(cursor.getPosition()).toEqual(new Position(1, 2));

      // Delete last line -> cursor clamps up to new last line.
      cursor.setPosition({ lineNumber: 4, column: 4 });
      cursor.deleteLines();
      expect(model.getValue()).toBe("two\nthree\nfour");
      expect(cursor.getPosition()).toEqual(new Position(3, 4));

      // Multi-cursor delete disjoint lines (line 1 and line 3).
      cursor.setSelections([
        new Selection(1, 1, 1, 1),
        new Selection(3, 2, 3, 2),
      ]);
      cursor.deleteLines();
      expect(model.getValue()).toBe("three");
      expect(cursor.getPosition().lineNumber).toBe(1);

      // Delete only remaining line -> empty document.
      cursor.deleteLines();
      expect(model.getValue()).toBe("");
      expect(cursor.getPosition()).toEqual(new Position(1, 1));

      // Multi-line selection ending at col 1 deletes only covered lines.
      model.setValue("a\nb\nc");
      cursor.setSelection(new Selection(1, 1, 3, 1));
      cursor.deleteLines();
      expect(model.getValue()).toBe("c");

      cursor.dispose();
      model.dispose();
    });

    it("supports duplicateLines up and down for single, multi-line, and multi-cursor", () => {
      const { model, cursor } = createEditor("a\nb\nc");

      cursor.setSelection(new Selection(2, 1, 2, 2));
      cursor.duplicateLines("down");
      expect(model.getValue()).toBe("a\nb\nb\nc");
      expect(cursor.getSelection()).toEqual(new Selection(3, 1, 3, 2));

      cursor.duplicateLines("up");
      expect(model.getValue()).toBe("a\nb\nb\nb\nc");
      expect(cursor.getSelection()).toEqual(new Selection(3, 1, 3, 2));

      // Multi-cursor on lines 1 and 5.
      model.setValue("a\nb\nc");
      cursor.setSelections([
        new Selection(1, 1, 1, 1),
        new Selection(3, 2, 3, 2),
      ]);
      cursor.duplicateLines("down");
      expect(model.getValue()).toBe("a\na\nb\nc\nc");
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 1, 2, 1),
        new Selection(5, 2, 5, 2),
      ]);

      cursor.dispose();
      model.dispose();
    });

    it("supports moveLines up and down including boundary checks and partial multi-cursor moves", () => {
      const { model, cursor } = createEditor("one\ntwo\nthree\nfour");

      // Line 1 cannot move up.
      cursor.setPosition({ lineNumber: 1, column: 2 });
      cursor.moveLines("up");
      expect(model.getValue()).toBe("one\ntwo\nthree\nfour");

      // Line 4 cannot move down.
      cursor.setPosition({ lineNumber: 4, column: 2 });
      cursor.moveLines("down");
      expect(model.getValue()).toBe("one\ntwo\nthree\nfour");

      // Move multi-line block (lines 2..3) up.
      cursor.setSelection(new Selection(2, 1, 3, 3));
      cursor.moveLines("up");
      expect(model.getValue()).toBe("two\nthree\none\nfour");
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 2, 3));

      // Move it back down.
      cursor.moveLines("down");
      expect(model.getValue()).toBe("one\ntwo\nthree\nfour");
      expect(cursor.getSelection()).toEqual(new Selection(2, 1, 3, 3));

      // Partial move: cursor at line 1 (blocked) and cursor at line 3 (moves up).
      cursor.setSelections([
        new Selection(1, 1, 1, 1),
        new Selection(3, 2, 3, 2),
      ]);
      cursor.moveLines("up");
      expect(model.getValue()).toBe("one\nthree\ntwo\nfour");
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 1, 1, 1),
        new Selection(2, 2, 2, 2),
      ]);

      cursor.dispose();
      model.dispose();
    });

    it("supports insertLineAbove and insertLineBelow preserving indentation and deduplicating same-line cursors", () => {
      const { model, cursor } = createEditor("  first\n    second");

      // Two cursors on line 1 insert only one line above.
      cursor.setSelections([
        new Selection(1, 3, 1, 3),
        new Selection(1, 6, 1, 6),
      ]);
      cursor.insertLineAbove();
      expect(model.getValue()).toBe("  \n  first\n    second");
      expect(cursor.getSelections()).toEqual([new Selection(1, 3, 1, 3)]);

      // Multi-cursor insertLineBelow on lines 2 and 3.
      cursor.setSelections([
        new Selection(3, 5, 3, 5), // primary on line 3
        new Selection(2, 3, 2, 3),
        new Selection(2, 5, 2, 5), // duplicate on line 2
      ]);
      cursor.insertLineBelow();
      expect(model.getValue()).toBe("  \n  first\n  \n    second\n    ");
      expect(cursor.getSelections()).toEqual([
        new Selection(5, 5, 5, 5), // primary stays on new line below line 3
        new Selection(3, 3, 3, 3),
      ]);

      cursor.dispose();
      model.dispose();
    });

    it("supports indentLines and outdentLines for spaces, tabs, and partial indentation", () => {
      const { model, cursor } = createEditor("alpha\nbeta\ngamma", {
        tabSize: 2,
        insertSpaces: true,
      });

      // Indent lines 1 and 2 via RTL selection starting at (3, 1).
      cursor.setSelection(new Selection(3, 1, 1, 2));
      cursor.indentLines();
      expect(model.getValue()).toBe("  alpha\n  beta\ngamma");
      expect(cursor.getSelection()).toEqual(new Selection(3, 1, 1, 4));

      // Outdent back to 0 (line 3 is unaffected).
      cursor.outdentLines();
      expect(model.getValue()).toBe("alpha\nbeta\ngamma");
      expect(cursor.getSelection()).toEqual(new Selection(3, 1, 1, 2));

      // Outdent on unindented lines is a no-op.
      const ver = model.getVersionId();
      cursor.outdentLines();
      expect(model.getVersionId()).toBe(ver);

      // Outdent removes a single leading tab or partial leading spaces (< tabSize).
      model.setValue("\tfoo\n bar\n\n   baz");
      cursor.selectAll();
      cursor.outdentLines();
      expect(model.getValue()).toBe("foo\nbar\n\n baz");

      // Indent with tabs.
      cursor.updateOptions({ insertSpaces: false });
      cursor.setPosition({ lineNumber: 1, column: 2 });
      cursor.indentLines();
      expect(model.getLineContent(1)).toBe("\tfoo");
      expect(cursor.getPosition()).toEqual(new Position(1, 3));

      cursor.dispose();
      model.dispose();
    });

    it("supports toggleLineComment for single, indented blocks, blank lines, and no-space comments", () => {
      const { model, cursor } = createEditor(
        "  const a = 1;\n\n    const b = 2;",
      );

      // Empty/whitespace token is no-op.
      cursor.toggleLineComment("   ");
      expect(model.getValue()).toBe("  const a = 1;\n\n    const b = 2;");

      // Comment all lines (blank middle line skipped, min indent = 2 spaces).
      cursor.selectAll();
      cursor.toggleLineComment("//");
      expect(model.getValue()).toBe("  // const a = 1;\n\n  //   const b = 2;");

      // Toggle again uncomments cleanly.
      cursor.toggleLineComment("//");
      expect(model.getValue()).toBe("  const a = 1;\n\n    const b = 2;");

      // Uncommenting when comment has no trailing space and cursor is inside/before/after token.
      model.setValue("  //tight");
      cursor.setSelection(new Selection(1, 2, 1, 4)); // start before token, end inside token
      cursor.toggleLineComment("//");
      expect(model.getValue()).toBe("  tight");
      expect(cursor.getSelection()).toEqual(new Selection(1, 2, 1, 3));

      // Single blank line gets commented.
      model.setValue("");
      cursor.setPosition({ lineNumber: 1, column: 1 });
      cursor.toggleLineComment("#");
      expect(model.getValue()).toBe("# ");
      expect(cursor.getPosition()).toEqual(new Position(1, 3));

      // Commenting a range that starts/ends on an empty line leaves blank line cursors unshifted.
      model.setValue("\nhello\n");
      cursor.setSelection(new Selection(1, 1, 3, 1));
      cursor.toggleLineComment("//");
      expect(model.getValue()).toBe("\n// hello\n");
      expect(cursor.getSelection()).toEqual(new Selection(1, 1, 3, 1));

      // Mixed commented + uncommented comments all non-empty lines.
      model.setValue("// a\nb");
      cursor.selectAll();
      cursor.toggleLineComment("//");
      expect(model.getValue()).toBe("// // a\n// b");

      cursor.dispose();
      model.dispose();
    });

    it("supports toggleBlockComment for selections, collapsed cursors, surrounded text, and multi-cursor", () => {
      const { model, cursor } = createEditor("foo bar");

      // Empty tokens are no-op.
      cursor.toggleBlockComment("", "*/");
      cursor.toggleBlockComment("/*", "");
      expect(model.getValue()).toBe("foo bar");

      // Non-empty RTL selection round-trip.
      cursor.setSelection(new Selection(1, 4, 1, 1));
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("/* foo */ bar");
      expect(cursor.getSelection()).toEqual(new Selection(1, 10, 1, 1));
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("foo bar");
      expect(cursor.getSelection()).toEqual(new Selection(1, 4, 1, 1));

      // Collapsed cursor inserts empty block comment and uncomments on second call.
      cursor.setPosition({ lineNumber: 1, column: 5 });
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("foo /*  */bar");
      expect(cursor.getPosition()).toEqual(new Position(1, 8));
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("foo bar");
      expect(cursor.getPosition()).toEqual(new Position(1, 5));

      // Pre-existing no-space comment selected directly or surrounded.
      model.setValue("/*tight*/");
      cursor.setSelection(new Selection(1, 1, 1, 10));
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("tight");

      model.setValue("/*tight*/");
      cursor.setSelection(new Selection(1, 3, 1, 8)); // "tight" surrounded by /* and */
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("tight");

      // Tokens already containing spaces do not double-space.
      model.setValue("hello");
      cursor.setSelection(new Selection(1, 1, 1, 6));
      cursor.toggleBlockComment("<!-- ", " -->");
      expect(model.getValue()).toBe("<!-- hello -->");

      // Overlapping surrounded multi-cursor toggle does not throw.
      model.setValue("/*a*//*b*/");
      cursor.setSelections([
        new Selection(1, 3, 1, 4),
        new Selection(1, 8, 1, 9),
      ]);
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("ab");

      // Expanded surrounding tokens that overlap an earlier plan safely skip the overlapping plan.
      model.setValue("/*foo*/");
      cursor.setSelections([
        new Selection(1, 1, 1, 3), // "/*"
        new Selection(1, 3, 1, 6), // "foo" -> expanded to [1..8], overlaps [1..3]!
      ]);
      cursor.toggleBlockComment("/*", "*/");
      expect(model.getValue()).toBe("/* /* */foo*/");

      cursor.dispose();
      model.dispose();
    });

    it("supports joinLines for single line, multi-line, blank lines, and multi-cursor", () => {
      const { model, cursor } = createEditor("hello  \n   world\n\nfoo\n  bar");

      // Single line join on last line is no-op.
      cursor.setPosition({ lineNumber: 5, column: 2 });
      cursor.joinLines();
      expect(model.getLineCount()).toBe(5);

      // Multi-line selection ending at col 1 of line 2 joins line 1 with line 2.
      cursor.setSelection(new Selection(1, 1, 2, 1));
      cursor.joinLines();
      expect(model.getLineContent(1)).toBe("hello world");
      expect(cursor.getPosition()).toEqual(new Position(1, 6));

      // Multi-line join including blank line.
      cursor.setSelection(new Selection(1, 1, 3, 4));
      cursor.joinLines();
      expect(model.getLineContent(1)).toBe("hello world foo");

      // Join when first line is empty.
      model.setValue("\n  abc");
      cursor.setPosition({ lineNumber: 1, column: 1 });
      cursor.joinLines();
      expect(model.getValue()).toBe("abc");

      // Multi-cursor with primary on lower block preserves primary identity.
      model.setValue("a\nb\nc\nd");
      cursor.setSelections([
        new Selection(3, 1, 3, 1), // primary
        new Selection(1, 1, 1, 1),
      ]);
      cursor.joinLines();
      expect(model.getValue()).toBe("a b\nc d");
      expect(cursor.getPosition().lineNumber).toBe(2);

      cursor.dispose();
      model.dispose();
    });

    it("supports sortLines ascending and descending for full document and selected ranges", () => {
      const { model, cursor } = createEditor("cherry\napple\napple\nbanana");

      // Single-line cursor sorts entire document ascending (including equal lines).
      cursor.sortLines();
      expect(model.getValue()).toBe("apple\napple\nbanana\ncherry");

      // Already sorted is a no-op.
      const version = model.getVersionId();
      cursor.sortLines();
      expect(model.getVersionId()).toBe(version);

      // Descending sort.
      cursor.sortLines(true);
      expect(model.getValue()).toBe("cherry\nbanana\napple\napple");

      // Selected sub-range only sorts lines 2..3.
      model.setValue("z\nc\na\nb\nx");
      cursor.setSelection(new Selection(2, 1, 4, 2));
      cursor.sortLines();
      expect(model.getValue()).toBe("z\na\nb\nc\nx");

      // Single-line document is a no-op.
      model.setValue("only");
      const vSingle = model.getVersionId();
      cursor.sortLines();
      expect(model.getVersionId()).toBe(vSingle);

      cursor.dispose();
      model.dispose();
    });

    it("supports trimTrailingWhitespace and clamps cursors cleanly", () => {
      const { model, cursor } = createEditor("abc   \n\t  \ndef\t\nghi\n");
      cursor.setSelections([
        new Selection(1, 7, 1, 7),
        new Selection(2, 4, 2, 4),
      ]);
      cursor.trimTrailingWhitespace();
      expect(model.getValue()).toBe("abc\n\ndef\nghi\n");
      expect(cursor.getSelections()).toEqual([
        new Selection(1, 4, 1, 4),
        new Selection(2, 1, 2, 1),
      ]);

      // Already trimmed -> no-op.
      const v = model.getVersionId();
      cursor.trimTrailingWhitespace();
      expect(model.getVersionId()).toBe(v);

      cursor.dispose();
      model.dispose();
    });

    it("supports transpose mid-line, end-of-line, grapheme clusters, and edge skips", () => {
      const { model, cursor } = createEditor("abcd");

      // Mid-line: "ab|cd" -> "acbd" with cursor at col 4.
      cursor.setPosition({ lineNumber: 1, column: 3 });
      cursor.transpose();
      expect(model.getValue()).toBe("acbd");
      expect(cursor.getPosition()).toEqual(new Position(1, 4));

      // End-of-line: "acbd|" -> "acdb|" with cursor at col 5.
      cursor.moveLineEnd();
      cursor.transpose();
      expect(model.getValue()).toBe("acdb");
      expect(cursor.getPosition()).toEqual(new Position(1, 5));

      // Grapheme-safe transpose: "a|😀" -> "😀a|".
      model.setValue("a😀");
      cursor.setPosition({ lineNumber: 1, column: 2 });
      cursor.transpose();
      expect(model.getValue()).toBe("😀a");
      expect(cursor.getPosition()).toEqual(new Position(1, 4));

      // Edge cases that skip cleanly: col 1, single-char line, empty line, non-empty selection.
      model.setValue("x\n\nab");
      cursor.setSelections([
        new Selection(1, 2, 1, 2), // single char at EOL -> skip
        new Selection(2, 1, 2, 1), // empty line -> skip
        new Selection(3, 1, 3, 1), // col 1 -> skip
      ]);
      const v = model.getVersionId();
      cursor.transpose();
      expect(model.getVersionId()).toBe(v);

      cursor.setSelection(new Selection(3, 1, 3, 3));
      cursor.transpose();
      expect(model.getVersionId()).toBe(v);

      // Multi-cursor transpose on disjoint lines preserves primary identity.
      model.setValue("ab\ncd");
      cursor.setSelections([
        new Selection(2, 2, 2, 2), // primary
        new Selection(1, 2, 1, 2),
      ]);
      cursor.transpose();
      expect(model.getValue()).toBe("ba\ndc");
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 3, 2, 3),
        new Selection(1, 3, 1, 3),
      ]);

      // Overlapping adjacent multi-cursor transpose skips overlapping second cursor cleanly.
      model.setValue("abcd");
      cursor.setSelections([
        new Selection(1, 2, 1, 2), // swaps a,b -> range [1..3]
        new Selection(1, 3, 1, 3), // swaps b,c -> range [2..4] overlaps!
      ]);
      cursor.transpose();
      expect(model.getValue()).toBe("bacd");

      cursor.dispose();
      model.dispose();
    });

    it("supports transformCase (upper, lower, title) on selections and collapsed cursors", () => {
      const { model, cursor } = createEditor("hello world\nFOO_BAR baz-qux");

      // Collapsed cursor transforms word at cursor without changing collapsed cursor.
      cursor.setPosition({ lineNumber: 1, column: 3 });
      cursor.transformCase("upper");
      expect(model.getLineContent(1)).toBe("HELLO world");
      expect(cursor.getSelection()).toEqual(new Selection(1, 3, 1, 3));

      // Already uppercase -> no-op.
      const v = model.getVersionId();
      cursor.transformCase("upper");
      expect(model.getVersionId()).toBe(v);

      // RTL selection preserves direction.
      cursor.setSelection(new Selection(1, 12, 1, 1));
      cursor.transformCase("lower");
      expect(model.getLineContent(1)).toBe("hello world");
      expect(cursor.getSelection()).toEqual(new Selection(1, 12, 1, 1));

      // Title case on full document.
      cursor.selectAll();
      cursor.transformCase("title");
      expect(model.getValue()).toBe("Hello World\nFoo_Bar Baz-Qux");

      // Two collapsed cursors inside the same word deduplicate safely.
      cursor.setSelections([
        new Selection(1, 2, 1, 2),
        new Selection(1, 4, 1, 4),
      ]);
      cursor.transformCase("upper");
      expect(model.getLineContent(1)).toBe("HELLO World");

      // Multi-cursor transformCase across disjoint words preserves primary identity.
      model.setValue("first\nsecond");
      cursor.setSelections([
        new Selection(2, 1, 2, 7), // primary
        new Selection(1, 1, 1, 6),
      ]);
      cursor.transformCase("upper");
      expect(model.getValue()).toBe("FIRST\nSECOND");
      expect(cursor.getSelections()).toEqual([
        new Selection(2, 1, 2, 7),
        new Selection(1, 1, 1, 6),
      ]);

      // Collapsed cursor strictly inside whitespace skips cleanly.
      model.setValue("HELLO   World");
      cursor.setPosition({ lineNumber: 1, column: 7 });
      const v2 = model.getVersionId();
      cursor.transformCase("lower");
      expect(model.getVersionId()).toBe(v2);

      cursor.dispose();
      model.dispose();
    });
  });

  describe("readOnly guard and undo/redo cursor restoration", () => {
    it("blocks all mutating commands and undo/redo when readOnly is true", () => {
      const { model, cursor } = createEditor("hello world\nsecond line", {
        readOnly: true,
      });

      const original = model.getValue();
      cursor.setSelection(new Selection(1, 1, 1, 6));

      cursor.type("X");
      cursor.enter();
      cursor.tab();
      cursor.deleteLeft();
      cursor.deleteRight();
      cursor.deleteWordLeft();
      cursor.deleteWordRight();
      cursor.deleteLines();
      cursor.duplicateLines("down");
      cursor.moveLines("down");
      cursor.insertLineAbove();
      cursor.insertLineBelow();
      cursor.indentLines();
      cursor.outdentLines();
      cursor.toggleLineComment("//");
      cursor.toggleBlockComment("/*", "*/");
      cursor.joinLines();
      cursor.sortLines();
      cursor.trimTrailingWhitespace();
      cursor.transpose();
      cursor.transformCase("upper");
      expect(cursor.undo()).toBe(false);
      expect(cursor.redo()).toBe(false);

      expect(model.getValue()).toBe(original);

      // Navigation still works in readOnly mode.
      cursor.moveRight();
      expect(cursor.getPosition()).toEqual(new Position(1, 6));

      // Disabling readOnly re-enables editing.
      cursor.updateOptions({ readOnly: false });
      cursor.type("!");
      expect(model.getLineContent(1)).toBe("hello! world");

      cursor.dispose();
      model.dispose();
    });

    it("restores single and multi-cursor states accurately on undo and redo with proper reasons", () => {
      const { model, cursor } = createEditor("alpha\nbeta\ngamma");
      const posEvents: ICursorPositionChangedEvent[] = [];
      const selEvents: ICursorSelectionChangedEvent[] = [];
      cursor.onDidChangeCursorPosition((e) => posEvents.push(e));
      cursor.onDidChangeCursorSelection((e) => selEvents.push(e));

      // Empty stack returns false.
      expect(cursor.undo()).toBe(false);
      expect(cursor.redo()).toBe(false);

      // Multi-cursor edit replacing "alpha" and "gamma" (primary on line 3).
      cursor.setSelections([
        new Selection(3, 1, 3, 6), // primary
        new Selection(1, 1, 1, 6),
      ]);
      cursor.type("REPLACED");
      expect(model.getValue()).toBe("REPLACED\nbeta\nREPLACED");
      expect(cursor.getSelections()).toEqual([
        new Selection(3, 9, 3, 9),
        new Selection(1, 9, 1, 9),
      ]);

      // Undo restores both text AND exact pre-edit selections with Undo reason.
      posEvents.length = 0;
      selEvents.length = 0;
      expect(cursor.undo()).toBe(true);
      expect(model.getValue()).toBe("alpha\nbeta\ngamma");
      expect(cursor.getSelections()).toEqual([
        new Selection(3, 1, 3, 6),
        new Selection(1, 1, 1, 6),
      ]);
      expect(posEvents[0].reason).toBe(CursorChangeReason.Undo);
      expect(selEvents[0].reason).toBe(CursorChangeReason.Undo);
      expect(cursor.undo()).toBe(false);

      // Redo restores both text AND exact post-edit selections with Redo reason.
      posEvents.length = 0;
      selEvents.length = 0;
      expect(cursor.redo()).toBe(true);
      expect(model.getValue()).toBe("REPLACED\nbeta\nREPLACED");
      expect(cursor.getSelections()).toEqual([
        new Selection(3, 9, 3, 9),
        new Selection(1, 9, 1, 9),
      ]);
      expect(posEvents[0].reason).toBe(CursorChangeReason.Redo);
      expect(selEvents[0].reason).toBe(CursorChangeReason.Redo);
      expect(cursor.redo()).toBe(false);

      // Undo/redo of a model-pushed edit with null cursor state recovers/clamps cursors cleanly.
      model.pushStackElement();
      model.pushEditOperations(null, [
        { range: new Range(1, 1, 3, 9), text: "short" },
      ]);
      expect(cursor.undo()).toBe(true);
      expect(model.getValue()).toBe("REPLACED\nbeta\nREPLACED");
      expect(cursor.redo()).toBe(true);
      expect(model.getValue()).toBe("short");
      expect(cursor.getPosition().lineNumber).toBe(1);

      cursor.dispose();
      model.dispose();
    });
  });
});
