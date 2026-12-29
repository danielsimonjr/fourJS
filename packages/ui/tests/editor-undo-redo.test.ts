import { describe, expect, it } from "vitest";

import {
  Range,
  Selection,
  type IValidEditOperation,
} from "../src/editor/index.js";
import {
  DEFAULT_MAX_UNDO_STACK_SIZE,
  UndoRedoStack,
  type UndoRedoEditRecord,
} from "../src/editor/index.js";

function cursor(line: number, col: number): Selection {
  return new Selection(line, col, line, col);
}

function makeInsertRecord(
  line: number,
  col: number,
  text: string,
  withCursors = true,
): UndoRedoEditRecord {
  const endCol = text.includes("\n") ? 1 : col + text.length;
  const endLine = text.includes("\n") ? line + 1 : line;
  return {
    forwardEdits: [
      {
        range: new Range(line, col, line, col),
        text,
      },
    ],
    inverseEdits: [
      {
        range: new Range(line, col, endLine, endCol),
        text: "",
      },
    ],
    beforeCursorState: withCursors ? [cursor(line, col)] : null,
    afterCursorState: withCursors ? [cursor(endLine, endCol)] : null,
  };
}

function makeDeleteCharRecord(
  line: number,
  startCol: number,
  deletedChar: string,
  beforeCursorCol: number,
  withCursors = true,
): UndoRedoEditRecord {
  return {
    forwardEdits: [
      {
        range: new Range(line, startCol, line, startCol + 1),
        text: "",
      },
    ],
    inverseEdits: [
      {
        range: new Range(line, startCol, line, startCol),
        text: deletedChar,
      },
    ],
    beforeCursorState: withCursors ? [cursor(line, beforeCursorCol)] : null,
    afterCursorState: withCursors ? [cursor(line, startCol)] : null,
  };
}

/**
 * Simple single-line / multi-line buffer helper for verifying end-to-end
 * round-trip application of forward and inverse edits.
 */
function applyEditsToText(
  text: string,
  edits: readonly IValidEditOperation[],
): string {
  let result = text;
  for (const edit of edits) {
    const lines = result.split("\n");
    const toOffset = (line: number, col: number): number => {
      let offset = 0;
      for (let i = 0; i < line - 1; i++) {
        offset += lines[i].length + 1;
      }
      return offset + (col - 1);
    };
    const start = toOffset(edit.range.startLineNumber, edit.range.startColumn);
    const end = toOffset(edit.range.endLineNumber, edit.range.endColumn);
    result = result.slice(0, start) + edit.text + result.slice(end);
  }
  return result;
}

describe("UndoRedoStack", () => {
  describe("basic push, undo, redo, and empty stack behavior", () => {
    it("starts empty with default options and returns null on undo/redo", () => {
      const stack = new UndoRedoStack();

      expect(stack.getLimit()).toBe(DEFAULT_MAX_UNDO_STACK_SIZE);
      expect(stack.canUndo()).toBe(false);
      expect(stack.canRedo()).toBe(false);
      expect(stack.getUndoStackDepth()).toBe(0);
      expect(stack.getRedoStackDepth()).toBe(0);
      expect(stack.peekUndo()).toBeNull();
      expect(stack.peekRedo()).toBeNull();
      expect(stack.undo()).toBeNull();
      expect(stack.redo()).toBeNull();
    });

    it("pushes, peeks, undoes, and redoes a single edit with cursor restoration", () => {
      const stack = new UndoRedoStack();
      const record = makeInsertRecord(1, 1, "hello");

      stack.pushEdit(record, 1, 2, "paste");

      expect(stack.canUndo()).toBe(true);
      expect(stack.canRedo()).toBe(false);
      expect(stack.getUndoStackDepth()).toBe(1);
      expect(stack.getRedoStackDepth()).toBe(0);

      const top = stack.peekUndo();
      expect(top).not.toBeNull();
      expect(top?.id).toBe(1);
      expect(top?.beforeVersionId).toBe(1);
      expect(top?.afterVersionId).toBe(2);
      expect(top?.label).toBe("paste");
      expect(top?.edits).toHaveLength(1);
      expect(top?.beforeCursorState).toEqual([cursor(1, 1)]);
      expect(top?.afterCursorState).toEqual([cursor(1, 6)]);

      const undoStep = stack.undo();
      expect(undoStep).not.toBeNull();
      expect(undoStep?.editsToApply).toEqual(record.inverseEdits);
      expect(undoStep?.cursorState).toEqual([cursor(1, 1)]);
      expect(undoStep?.targetVersionId).toBe(1);
      expect(undoStep?.eolToApply).toBeUndefined();

      expect(stack.canUndo()).toBe(false);
      expect(stack.canRedo()).toBe(true);
      expect(stack.getUndoStackDepth()).toBe(0);
      expect(stack.getRedoStackDepth()).toBe(1);
      expect(stack.peekRedo()?.id).toBe(1);
      expect(stack.undo()).toBeNull();

      const redoStep = stack.redo();
      expect(redoStep).not.toBeNull();
      expect(redoStep?.editsToApply).toEqual(record.forwardEdits);
      expect(redoStep?.cursorState).toEqual([cursor(1, 6)]);
      expect(redoStep?.targetVersionId).toBe(2);
      expect(redoStep?.eolToApply).toBeUndefined();

      expect(stack.canUndo()).toBe(true);
      expect(stack.canRedo()).toBe(false);
      expect(stack.redo()).toBeNull();
    });

    it("clears the redo stack when a new edit is pushed after undo", () => {
      const stack = new UndoRedoStack();
      stack.pushEdit(makeInsertRecord(1, 1, "first"), 1, 2);
      stack.pushEdit(makeInsertRecord(1, 6, "second"), 2, 3);

      expect(stack.getUndoStackDepth()).toBe(2);
      stack.undo();
      expect(stack.canRedo()).toBe(true);
      expect(stack.getRedoStackDepth()).toBe(1);

      stack.pushEdit(makeInsertRecord(1, 6, "branch"), 4, 5);
      expect(stack.canRedo()).toBe(false);
      expect(stack.getRedoStackDepth()).toBe(0);
      expect(stack.peekRedo()).toBeNull();
      expect(stack.getUndoStackDepth()).toBe(2);
    });

    it("preserves null cursor states and isolates internal arrays from caller mutation", () => {
      const stack = new UndoRedoStack();
      const forwardEdits: IValidEditOperation[] = [
        { range: new Range(1, 1, 1, 1), text: "abc" },
      ];
      const inverseEdits: IValidEditOperation[] = [
        { range: new Range(1, 1, 1, 4), text: "" },
      ];
      const beforeCursors = [cursor(1, 1)];
      const record: UndoRedoEditRecord = {
        forwardEdits,
        inverseEdits,
        beforeCursorState: beforeCursors,
        afterCursorState: null,
      };

      stack.pushEdit(record, 1, 2);

      // Mutate caller arrays after push
      forwardEdits.push({ range: new Range(2, 1, 2, 1), text: "mutated" });
      inverseEdits.length = 0;
      beforeCursors.push(cursor(2, 2));

      const top = stack.peekUndo();
      expect(top?.label).toBeUndefined();
      expect("label" in (top ?? {})).toBe(false);
      expect(top?.edits[0].forwardEdits).toHaveLength(1);
      expect(top?.edits[0].inverseEdits).toHaveLength(1);
      expect(top?.beforeCursorState).toEqual([cursor(1, 1)]);
      expect(top?.afterCursorState).toBeNull();

      const undone = stack.undo();
      expect(undone?.cursorState).toEqual([cursor(1, 1)]);
      expect(undone?.editsToApply).toHaveLength(1);

      const redone = stack.redo();
      expect(redone?.cursorState).toBeNull();
      expect(redone?.editsToApply).toHaveLength(1);
    });
  });

  it("undoes and redoes batches larger than the engine's argument limit", () => {
    const stack = new UndoRedoStack();
    const edit = makeInsertRecord(1, 1, "x");
    const count = 200_000;
    stack.pushEdit(
      {
        ...edit,
        forwardEdits: new Array<IValidEditOperation>(count).fill(
          edit.forwardEdits[0],
        ),
        inverseEdits: new Array<IValidEditOperation>(count).fill(
          edit.inverseEdits[0],
        ),
      },
      1,
      2,
    );
    expect(stack.undo()?.editsToApply).toHaveLength(count);
    expect(stack.redo()?.editsToApply).toHaveLength(count);
  });

  describe("typing coalescing", () => {
    it("coalesces consecutive single-character inserts on adjacent columns into one undo step", () => {
      const stack = new UndoRedoStack();
      const word = "hello";
      let doc = "";

      for (let i = 0; i < word.length; i++) {
        const rec = makeInsertRecord(1, i + 1, word[i]);
        doc = applyEditsToText(doc, rec.forwardEdits);
        stack.pushEdit(rec, i + 1, i + 2);
      }

      expect(doc).toBe("hello");
      expect(stack.getUndoStackDepth()).toBe(1);

      const top = stack.peekUndo();
      expect(top?.id).toBe(1);
      expect(top?.beforeVersionId).toBe(1);
      expect(top?.afterVersionId).toBe(6);
      expect(top?.beforeCursorState).toEqual([cursor(1, 1)]);
      expect(top?.afterCursorState).toEqual([cursor(1, 6)]);
      expect(top?.edits).toHaveLength(5);

      const undone = stack.undo();
      expect(undone).not.toBeNull();
      expect(undone?.editsToApply).toHaveLength(5);
      // Reverse chronological order: col 5..6, 4..5, 3..4, 2..3, 1..2
      expect(undone?.editsToApply.map((e) => e.range.startColumn)).toEqual([
        5, 4, 3, 2, 1,
      ]);
      expect(undone?.cursorState).toEqual([cursor(1, 1)]);
      expect(undone?.targetVersionId).toBe(1);

      doc = applyEditsToText(doc, undone!.editsToApply);
      expect(doc).toBe("");

      const redone = stack.redo();
      expect(redone).not.toBeNull();
      expect(redone?.editsToApply.map((e) => e.text)).toEqual([
        "h",
        "e",
        "l",
        "l",
        "o",
      ]);
      expect(redone?.cursorState).toEqual([cursor(1, 6)]);
      expect(redone?.targetVersionId).toBe(6);

      doc = applyEditsToText(doc, redone!.editsToApply);
      expect(doc).toBe("hello");
    });

    it("coalesces consecutive single-character backspaces into one undo step", () => {
      const stack = new UndoRedoStack();
      let doc = "abcd";

      // Backspace 'd' (col 4..5), 'c' (col 3..4), 'b' (col 2..3)
      const r1 = makeDeleteCharRecord(1, 4, "d", 5);
      doc = applyEditsToText(doc, r1.forwardEdits);
      stack.pushEdit(r1, 1, 2);

      const r2 = makeDeleteCharRecord(1, 3, "c", 4);
      doc = applyEditsToText(doc, r2.forwardEdits);
      stack.pushEdit(r2, 2, 3);

      const r3 = makeDeleteCharRecord(1, 2, "b", 3);
      doc = applyEditsToText(doc, r3.forwardEdits);
      stack.pushEdit(r3, 3, 4);

      expect(doc).toBe("a");
      expect(stack.getUndoStackDepth()).toBe(1);

      const undone = stack.undo();
      expect(undone).not.toBeNull();
      expect(undone?.editsToApply.map((e) => e.text)).toEqual(["b", "c", "d"]);
      expect(undone?.cursorState).toEqual([cursor(1, 5)]);
      expect(undone?.targetVersionId).toBe(1);

      doc = applyEditsToText(doc, undone!.editsToApply);
      expect(doc).toBe("abcd");

      const redone = stack.redo();
      expect(redone).not.toBeNull();
      expect(redone?.editsToApply.map((e) => e.range.startColumn)).toEqual([
        4, 3, 2,
      ]);
      expect(redone?.cursorState).toEqual([cursor(1, 2)]);
      expect(redone?.targetVersionId).toBe(4);

      doc = applyEditsToText(doc, redone!.editsToApply);
      expect(doc).toBe("a");
    });

    it("coalesces consecutive single-character forward deletes into one undo step", () => {
      const stack = new UndoRedoStack();
      let doc = "abcd";

      // Forward-delete at col 1 three times: 'a', 'b', 'c'
      const r1 = makeDeleteCharRecord(1, 1, "a", 1);
      doc = applyEditsToText(doc, r1.forwardEdits);
      stack.pushEdit(r1, 1, 2);

      const r2 = makeDeleteCharRecord(1, 1, "b", 1);
      doc = applyEditsToText(doc, r2.forwardEdits);
      stack.pushEdit(r2, 2, 3);

      const r3 = makeDeleteCharRecord(1, 1, "c", 1);
      doc = applyEditsToText(doc, r3.forwardEdits);
      stack.pushEdit(r3, 3, 4);

      expect(doc).toBe("d");
      expect(stack.getUndoStackDepth()).toBe(1);

      const undone = stack.undo();
      expect(undone?.editsToApply.map((e) => e.text)).toEqual(["c", "b", "a"]);
      doc = applyEditsToText(doc, undone!.editsToApply);
      expect(doc).toBe("abcd");

      const redone = stack.redo();
      doc = applyEditsToText(doc, redone!.editsToApply);
      expect(doc).toBe("d");
    });

    it("breaks coalescing when switching between insert, backspace, and forward-delete", () => {
      const stack = new UndoRedoStack();

      // Insert 'a', then delete 'a' -> separate groups
      stack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      stack.pushEdit(makeDeleteCharRecord(1, 1, "a", 2), 2, 3);
      expect(stack.getUndoStackDepth()).toBe(2);

      // Delete at col 4, backspace col 3 (now backspace mode), then forward-delete col 3 -> breaks
      stack.pushStackElement();
      stack.pushEdit(makeDeleteCharRecord(1, 4, "d", 5), 3, 4);
      stack.pushEdit(makeDeleteCharRecord(1, 3, "c", 4), 4, 5);
      stack.pushEdit(makeDeleteCharRecord(1, 3, "x", 3), 5, 6);
      expect(stack.getUndoStackDepth()).toBe(4);

      // Forward-delete col 3 twice (now forward-delete mode), then backspace col 2 -> breaks
      stack.pushEdit(makeDeleteCharRecord(1, 3, "y", 3), 6, 7);
      stack.pushEdit(makeDeleteCharRecord(1, 2, "b", 3), 7, 8);
      expect(stack.getUndoStackDepth()).toBe(5);

      // Delete followed by insert -> breaks
      stack.pushEdit(makeInsertRecord(1, 2, "z"), 8, 9);
      expect(stack.getUndoStackDepth()).toBe(6);
    });

    it("breaks coalescing on newlines, cursor jumps, line changes, and pushStackElement()", () => {
      const stack = new UndoRedoStack();

      // Adjacent inserts "ab"
      stack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      stack.pushEdit(makeInsertRecord(1, 2, "b"), 2, 3);
      expect(stack.getUndoStackDepth()).toBe(1);

      // Newline '\n' breaks group
      stack.pushEdit(makeInsertRecord(1, 3, "\n"), 3, 4);
      expect(stack.getUndoStackDepth()).toBe(2);

      // Carriage return '\r' also breaks group
      stack.pushEdit(makeInsertRecord(2, 1, "c"), 4, 5);
      stack.pushEdit(makeInsertRecord(2, 2, "\r"), 5, 6);
      expect(stack.getUndoStackDepth()).toBe(4);

      // Jump to non-adjacent column on same line breaks group
      stack.pushEdit(makeInsertRecord(2, 3, "d"), 6, 7);
      stack.pushEdit(makeInsertRecord(2, 10, "e"), 7, 8);
      expect(stack.getUndoStackDepth()).toBe(6);

      // Move to different line breaks group
      stack.pushEdit(makeInsertRecord(3, 11, "f"), 8, 9);
      expect(stack.getUndoStackDepth()).toBe(7);

      // Explicit pushStackElement() forces boundary even on adjacent column
      stack.pushStackElement();
      stack.pushEdit(makeInsertRecord(3, 12, "g"), 9, 10);
      expect(stack.getUndoStackDepth()).toBe(8);

      // Non-adjacent delete jump on same line breaks delete group
      stack.pushEdit(makeDeleteCharRecord(3, 10, "x", 11), 10, 11);
      stack.pushEdit(makeDeleteCharRecord(3, 5, "y", 6), 11, 12);
      expect(stack.getUndoStackDepth()).toBe(10);
    });

    it("does not coalesce multi-char, replacement, multi-line, multi-edit, or multi-cursor edits", () => {
      const stack = new UndoRedoStack();

      // Multi-char insert
      stack.pushEdit(makeInsertRecord(1, 1, "ab"), 1, 2);
      stack.pushEdit(makeInsertRecord(1, 3, "c"), 2, 3);
      expect(stack.getUndoStackDepth()).toBe(2);

      // Replacement of non-empty range with single char
      stack.pushEdit(
        {
          forwardEdits: [{ range: new Range(1, 4, 1, 5), text: "d" }],
          inverseEdits: [{ range: new Range(1, 4, 1, 5), text: "x" }],
          beforeCursorState: [cursor(1, 4)],
          afterCursorState: [cursor(1, 5)],
        },
        3,
        4,
      );
      expect(stack.getUndoStackDepth()).toBe(3);

      // Multi-char delete
      stack.pushEdit(
        {
          forwardEdits: [{ range: new Range(1, 1, 1, 3), text: "" }],
          inverseEdits: [{ range: new Range(1, 1, 1, 1), text: "ab" }],
          beforeCursorState: [cursor(1, 3)],
          afterCursorState: [cursor(1, 1)],
        },
        4,
        5,
      );
      expect(stack.getUndoStackDepth()).toBe(4);

      // Multi-line delete (joining lines)
      stack.pushEdit(
        {
          forwardEdits: [{ range: new Range(1, 5, 2, 1), text: "" }],
          inverseEdits: [{ range: new Range(1, 5, 1, 5), text: "\n" }],
          beforeCursorState: [cursor(2, 1)],
          afterCursorState: [cursor(1, 5)],
        },
        5,
        6,
      );
      expect(stack.getUndoStackDepth()).toBe(5);

      // Multi-edit (multi-cursor) record
      stack.pushEdit(
        {
          forwardEdits: [
            { range: new Range(1, 1, 1, 1), text: "a" },
            { range: new Range(2, 1, 2, 1), text: "a" },
          ],
          inverseEdits: [
            { range: new Range(1, 1, 1, 2), text: "" },
            { range: new Range(2, 1, 2, 2), text: "" },
          ],
          beforeCursorState: [cursor(1, 1), cursor(2, 1)],
          afterCursorState: [cursor(1, 2), cursor(2, 2)],
        },
        6,
        7,
      );
      expect(stack.getUndoStackDepth()).toBe(6);

      // Single edit with multi-cursor beforeCursorState or afterCursorState
      stack.pushEdit(makeInsertRecord(1, 2, "b"), 7, 8);
      stack.pushEdit(
        {
          forwardEdits: [{ range: new Range(1, 3, 1, 3), text: "c" }],
          inverseEdits: [{ range: new Range(1, 3, 1, 4), text: "" }],
          beforeCursorState: [cursor(1, 3), cursor(2, 3)],
          afterCursorState: [cursor(1, 4)],
        },
        8,
        9,
      );
      expect(stack.getUndoStackDepth()).toBe(8);

      stack.pushEdit(makeInsertRecord(1, 4, "d"), 9, 10);
      stack.pushEdit(
        {
          forwardEdits: [{ range: new Range(1, 5, 1, 5), text: "e" }],
          inverseEdits: [{ range: new Range(1, 5, 1, 6), text: "" }],
          beforeCursorState: [cursor(1, 5)],
          afterCursorState: [cursor(1, 6), cursor(2, 6)],
        },
        10,
        11,
      );
      expect(stack.getUndoStackDepth()).toBe(10);

      // Empty no-op edit
      stack.pushEdit(
        {
          forwardEdits: [{ range: new Range(1, 6, 1, 6), text: "" }],
          inverseEdits: [{ range: new Range(1, 6, 1, 6), text: "" }],
          beforeCursorState: null,
          afterCursorState: null,
        },
        11,
        12,
      );
      expect(stack.getUndoStackDepth()).toBe(11);
    });

    it("respects labels when coalescing and disables coalescing when coalesceTyping is false", () => {
      const labeledStack = new UndoRedoStack();
      labeledStack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2, "typing");
      labeledStack.pushEdit(makeInsertRecord(1, 2, "b"), 2, 3, "typing");
      expect(labeledStack.getUndoStackDepth()).toBe(1);
      expect(labeledStack.peekUndo()?.label).toBe("typing");

      labeledStack.pushEdit(makeInsertRecord(1, 3, "c"), 3, 4, "snippet");
      expect(labeledStack.getUndoStackDepth()).toBe(2);
      expect(labeledStack.peekUndo()?.label).toBe("snippet");
      expect(labeledStack.peekUndo()?.id).toBe(2);

      const uncoalesced = new UndoRedoStack({ coalesceTyping: false });
      uncoalesced.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      uncoalesced.pushEdit(makeInsertRecord(1, 2, "b"), 2, 3);
      uncoalesced.pushEdit(makeInsertRecord(1, 3, "c"), 3, 4);
      expect(uncoalesced.getUndoStackDepth()).toBe(3);

      const u1 = uncoalesced.undo();
      expect(u1?.editsToApply).toHaveLength(1);
      expect(u1?.targetVersionId).toBe(3);
    });
  });

  describe("EOL change undo/redo records", () => {
    it("undoes and redoes EOL-only changes and breaks open typing groups", () => {
      const stack = new UndoRedoStack();

      stack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      stack.pushEdit(
        {
          forwardEdits: [],
          inverseEdits: [],
          beforeCursorState: [cursor(1, 2)],
          afterCursorState: [cursor(1, 2)],
          eolChange: { before: "\n", after: "\r\n" },
        },
        2,
        3,
        "setEOL",
      );
      stack.pushEdit(makeInsertRecord(1, 2, "b"), 3, 4);

      expect(stack.getUndoStackDepth()).toBe(3);

      // Undo 'b'
      const undoB = stack.undo();
      expect(undoB?.eolToApply).toBeUndefined();

      // Undo EOL change
      const undoEol = stack.undo();
      expect(undoEol).not.toBeNull();
      expect(undoEol?.editsToApply).toEqual([]);
      expect(undoEol?.eolToApply).toBe("\n");
      expect(undoEol?.cursorState).toEqual([cursor(1, 2)]);
      expect(undoEol?.targetVersionId).toBe(2);

      // Redo EOL change
      const redoEol = stack.redo();
      expect(redoEol).not.toBeNull();
      expect(redoEol?.editsToApply).toEqual([]);
      expect(redoEol?.eolToApply).toBe("\r\n");
      expect(redoEol?.cursorState).toEqual([cursor(1, 2)]);
      expect(redoEol?.targetVersionId).toBe(3);
    });
  });

  describe("getAlternativeVersionId() dirty-state semantics", () => {
    it("tracks logical version equivalence across edit, undo, redo, and branch edits", () => {
      const stack = new UndoRedoStack();

      // Initial clean state (version 1)
      expect(stack.getAlternativeVersionId(1)).toBe(1);

      // Group 1: coalesced typing "ab" (versions 1 -> 2 -> 3)
      stack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      expect(stack.getAlternativeVersionId(2)).toBe(2);
      stack.pushEdit(makeInsertRecord(1, 2, "b"), 2, 3);
      expect(stack.getAlternativeVersionId(3)).toBe(3);

      // Group 2: separate edit (versions 3 -> 4)
      stack.pushStackElement();
      stack.pushEdit(makeInsertRecord(1, 3, "c"), 3, 4);
      expect(stack.getAlternativeVersionId(4)).toBe(4);

      // Undo group 2 (model monotonic version becomes 5) -> equivalent to 3
      const u1 = stack.undo();
      expect(u1?.targetVersionId).toBe(3);
      expect(stack.getAlternativeVersionId(5)).toBe(3);

      // Undo group 1 (model monotonic version becomes 6) -> equivalent to 1 (clean!)
      const u2 = stack.undo();
      expect(u2?.targetVersionId).toBe(1);
      expect(stack.getAlternativeVersionId(6)).toBe(1);

      // Redo group 1 (model monotonic version becomes 7) -> equivalent to 3
      const r1 = stack.redo();
      expect(r1?.targetVersionId).toBe(3);
      expect(stack.getAlternativeVersionId(7)).toBe(3);

      // Branch edit from version 7 -> 8 (clears redo of group 2)
      stack.pushEdit(makeInsertRecord(1, 3, "x"), 7, 8);
      expect(stack.getAlternativeVersionId(8)).toBe(8);

      // Undo branch edit (model version becomes 9) -> back to equivalent 3!
      stack.undo();
      expect(stack.getAlternativeVersionId(9)).toBe(3);

      // Undo group 1 again (model version becomes 10) -> back to clean 1!
      stack.undo();
      expect(stack.getAlternativeVersionId(10)).toBe(1);

      // Branch edit directly from clean state 1 (model version 10 -> 11)
      stack.pushEdit(makeInsertRecord(1, 1, "z"), 10, 11);
      expect(stack.getAlternativeVersionId(11)).toBe(11);

      // Undo that branch edit (model version becomes 12) -> back to clean 1!
      stack.undo();
      expect(stack.getAlternativeVersionId(12)).toBe(1);
    });
  });

  describe("maxStackSize, setLimit(), and clear()", () => {
    it("enforces maxStackSize by dropping oldest elements", () => {
      const stack = new UndoRedoStack({
        maxStackSize: 2,
        coalesceTyping: false,
      });

      stack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      stack.pushEdit(makeInsertRecord(1, 2, "b"), 2, 3);
      stack.pushEdit(makeInsertRecord(1, 3, "c"), 3, 4);

      expect(stack.getUndoStackDepth()).toBe(2);
      expect(stack.peekUndo()?.id).toBe(3);

      const u1 = stack.undo();
      expect(u1?.targetVersionId).toBe(3);
      const u2 = stack.undo();
      expect(u2?.targetVersionId).toBe(2);
      expect(stack.undo()).toBeNull();
    });

    it("handles maxStackSize of 0 and normalizes non-standard limit values", () => {
      const zeroStack = new UndoRedoStack({ maxStackSize: 0 });
      expect(zeroStack.getLimit()).toBe(0);
      zeroStack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      expect(zeroStack.canUndo()).toBe(false);
      expect(zeroStack.getUndoStackDepth()).toBe(0);
      expect(zeroStack.getAlternativeVersionId(2)).toBe(2);

      const negStack = new UndoRedoStack({ maxStackSize: -10 });
      expect(negStack.getLimit()).toBe(0);

      const fracStack = new UndoRedoStack({ maxStackSize: 3.9 });
      expect(fracStack.getLimit()).toBe(3);

      const infStack = new UndoRedoStack({
        maxStackSize: Number.POSITIVE_INFINITY,
      });
      expect(infStack.getLimit()).toBe(Number.POSITIVE_INFINITY);

      const negInfStack = new UndoRedoStack({
        maxStackSize: Number.NEGATIVE_INFINITY,
      });
      expect(negInfStack.getLimit()).toBe(0);

      const nanStack = new UndoRedoStack({ maxStackSize: Number.NaN });
      expect(nanStack.getLimit()).toBe(0);
    });

    it("trims both undo and redo stacks via setLimit() while keeping contiguous history", () => {
      const stack = new UndoRedoStack({ coalesceTyping: false });
      stack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      stack.pushEdit(makeInsertRecord(1, 2, "b"), 2, 3);
      stack.pushEdit(makeInsertRecord(1, 3, "c"), 3, 4);
      stack.pushEdit(makeInsertRecord(1, 4, "d"), 4, 5);
      stack.pushEdit(makeInsertRecord(1, 5, "e"), 5, 6);

      // Undo 'e', 'd', 'c' -> past = [a, b], future = [e, d, c] (top is c)
      stack.undo();
      stack.undo();
      stack.undo();
      expect(stack.getUndoStackDepth()).toBe(2);
      expect(stack.getRedoStackDepth()).toBe(3);

      // Shrink limit to 1: past keeps [b], future keeps [c] (immediate redo!)
      stack.setLimit(1);
      expect(stack.getLimit()).toBe(1);
      expect(stack.getUndoStackDepth()).toBe(1);
      expect(stack.getRedoStackDepth()).toBe(1);
      expect(stack.peekUndo()?.id).toBe(2);
      expect(stack.peekRedo()?.id).toBe(3);

      const redone = stack.redo();
      expect(redone?.editsToApply[0].text).toBe("c");
      // Redo pushed 'c' onto past and trimmed past to limit 1 -> 'b' was dropped
      expect(stack.getUndoStackDepth()).toBe(1);
      expect(stack.peekUndo()?.id).toBe(3);

      // Shrinking to 0 closes open groups and clears stacks
      stack.setLimit(2);
      stack.pushEdit(makeInsertRecord(1, 4, "f"), 7, 8);
      stack.setLimit(0);
      expect(stack.getUndoStackDepth()).toBe(0);
      expect(stack.getRedoStackDepth()).toBe(0);

      // Raising limit again starts a fresh group without reusing dropped open group
      stack.setLimit(5);
      stack.pushEdit(makeInsertRecord(1, 5, "g"), 8, 9);
      expect(stack.getUndoStackDepth()).toBe(1);
      expect(stack.peekUndo()?.edits).toHaveLength(1);
    });

    it("resets stacks, open group, and alternative version tracking on clear()", () => {
      const stack = new UndoRedoStack();
      stack.pushEdit(makeInsertRecord(1, 1, "a"), 1, 2);
      stack.pushStackElement();
      stack.pushEdit(makeInsertRecord(1, 2, "b"), 2, 3);
      stack.undo();

      expect(stack.canUndo()).toBe(true);
      expect(stack.canRedo()).toBe(true);
      expect(stack.getAlternativeVersionId(4)).toBe(2);

      stack.clear();

      expect(stack.canUndo()).toBe(false);
      expect(stack.canRedo()).toBe(false);
      expect(stack.getUndoStackDepth()).toBe(0);
      expect(stack.getRedoStackDepth()).toBe(0);
      expect(stack.peekUndo()).toBeNull();
      expect(stack.peekRedo()).toBeNull();
      expect(stack.getAlternativeVersionId(10)).toBe(10);

      // Fresh edit after clear does not coalesce with anything prior
      stack.pushEdit(makeInsertRecord(1, 2, "c"), 10, 11);
      expect(stack.getUndoStackDepth()).toBe(1);
      expect(stack.peekUndo()?.beforeVersionId).toBe(10);
    });
  });
});
