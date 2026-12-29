import { describe, expect, it } from "vitest";

import {
  ClipboardController,
  IMEController,
  MemoryClipboardAdapter,
  type ClipboardAdapter,
  type IMECompositionEvent,
} from "../src/editor/index.js";
import { TextModel } from "../src/editor/index.js";
import {
  EndOfLineSequence,
  Position,
  Range,
  Selection,
} from "../src/editor/index.js";

function createAsyncClipboardAdapter(initial = ""): {
  readonly adapter: ClipboardAdapter;
  readonly writes: string[];
  readCount: number;
} {
  let value = initial;
  const writes: string[] = [];
  const state = {
    readCount: 0,
    writes,
    adapter: {
      async writeText(text: string): Promise<void> {
        await Promise.resolve();
        value = text;
        writes.push(text);
      },
      async readText(): Promise<string> {
        await Promise.resolve();
        state.readCount++;
        return value;
      },
    } satisfies ClipboardAdapter,
  };
  return state;
}

describe("MemoryClipboardAdapter", () => {
  it("stores, reads, seeds, and clears text deterministically", () => {
    const empty = new MemoryClipboardAdapter();
    expect(empty.readText()).toBe("");

    empty.writeText("hello");
    expect(empty.readText()).toBe("hello");

    empty.clear();
    expect(empty.readText()).toBe("");

    const seeded = new MemoryClipboardAdapter("initial");
    expect(seeded.readText()).toBe("initial");
  });
});

describe("ClipboardController", () => {
  describe("adapter management and empty selection guards", () => {
    it("defaults to MemoryClipboardAdapter and allows replacing the adapter", async () => {
      const controller = new ClipboardController();
      expect(controller.getAdapter()).toBeInstanceOf(MemoryClipboardAdapter);
      expect(controller.usesDefaultAdapter()).toBe(true);
      expect(controller.getLastMetadata()).toBeNull();

      const asyncHost = createAsyncClipboardAdapter("from-async");
      controller.setAdapter(asyncHost.adapter);
      expect(controller.getAdapter()).toBe(asyncHost.adapter);
      expect(controller.usesDefaultAdapter()).toBe(false);

      const model = new TextModel("abc");
      const after = await controller.paste(model, [new Selection(1, 1, 1, 1)]);
      expect(model.getValue()).toBe("from-asyncabc");
      expect(asyncHost.readCount).toBe(1);
      expect(after).toEqual([new Selection(1, 11, 1, 11)]);
      model.dispose();
    });

    it("handles empty selection arrays safely across all methods", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("hello");

      expect(await controller.copy(model, [])).toEqual({
        text: "",
        isWholeLine: false,
        multicursorText: null,
      });
      expect(controller.getLastMetadata()).toBeNull();

      expect(await controller.cut(model, [])).toEqual({
        text: "",
        isWholeLine: false,
        edits: [],
        selections: [],
      });
      expect(await controller.cutAndApply(model, [])).toEqual([]);
      expect(controller.computePasteEdits(model, [], "xyz")).toEqual({
        edits: [],
        afterSelections: [],
      });
      expect(await controller.paste(model, [], "xyz")).toEqual([]);
      expect(model.getValue()).toBe("hello");
      model.dispose();
    });
  });

  describe("copy", () => {
    it("copies a single non-empty LTR or RTL selection", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("hello world");

      const ltr = await controller.copy(model, [new Selection(1, 1, 1, 6)]);
      expect(ltr).toEqual({
        text: "hello",
        isWholeLine: false,
        multicursorText: null,
      });
      expect(controller.getAdapter().readText()).toBe("hello");
      expect(controller.getLastMetadata()).toEqual(ltr);

      const rtl = await controller.copy(model, [new Selection(1, 12, 1, 7)]);
      expect(rtl).toEqual({
        text: "world",
        isWholeLine: false,
        multicursorText: null,
      });
      model.dispose();
    });

    it("performs whole-line copy with trailing EOL for collapsed cursors", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("alpha\nbeta\ngamma");

      const meta = await controller.copy(model, [new Selection(2, 3, 2, 3)]);
      expect(meta).toEqual({
        text: "beta\n",
        isWholeLine: true,
        multicursorText: null,
      });
      expect(controller.getAdapter().readText()).toBe("beta\n");

      const crlfModel = new TextModel("one\r\ntwo");
      const crlfMeta = await controller.copy(crlfModel, [
        new Selection(1, 2, 1, 2),
      ]);
      expect(crlfMeta).toEqual({
        text: "one\r\n",
        isWholeLine: true,
        multicursorText: null,
      });

      model.dispose();
      crlfModel.dispose();
    });

    it("sorts multiple collapsed cursors, deduplicates same-line cursors, and records multicursorText for distinct lines", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("first\nsecond\nthird");

      // Unsorted distinct lines
      const multi = await controller.copy(model, [
        new Selection(3, 2, 3, 2),
        new Selection(1, 4, 1, 4),
      ]);
      expect(multi).toEqual({
        text: "first\nthird\n",
        isWholeLine: true,
        multicursorText: ["first\n", "third\n"],
      });

      // Two cursors on the same line deduplicate to a single whole-line copy
      const sameLine = await controller.copy(model, [
        new Selection(2, 5, 2, 5),
        new Selection(2, 1, 2, 1),
      ]);
      expect(sameLine).toEqual({
        text: "second\n",
        isWholeLine: true,
        multicursorText: null,
      });

      model.dispose();
    });

    it("copies multiple non-empty selections in document order with multicursorText", async () => {
      const asyncHost = createAsyncClipboardAdapter();
      const controller = new ClipboardController(asyncHost.adapter);
      const model = new TextModel("foo bar baz");

      const meta = await controller.copy(model, [
        new Selection(1, 9, 1, 12),
        new Selection(1, 1, 1, 4),
      ]);
      expect(meta).toEqual({
        text: "foo\nbaz",
        isWholeLine: false,
        multicursorText: ["foo", "baz"],
      });
      expect(asyncHost.writes).toEqual(["foo\nbaz"]);
      model.dispose();
    });
  });

  it("captures all native cut selections and restores their distribution after browser EOL conversion", () => {
    const adapter = new MemoryClipboardAdapter("unchanged");
    const controller = new ClipboardController(adapter);
    expect(controller.usesDefaultAdapter()).toBe(false);
    const model = new TextModel("first\nsecond\nthird");
    const cursors = [new Selection(1, 1, 2, 4), new Selection(3, 1, 3, 6)];
    const cut = controller.captureCut(model, cursors);
    expect(cut.text).toBe("first\nsec\nthird");
    expect(adapter.readText()).toBe("unchanged");
    model.pushEditOperations(cursors, cut.edits, () => cut.selections);
    expect(model.getValue()).toBe("ond\n");
    const pasted = controller.computePasteEdits(
      model,
      cut.selections,
      cut.text.replaceAll("\n", "\r\n"),
    );
    model.pushEditOperations(
      cut.selections,
      pasted.edits,
      () => pasted.afterSelections,
    );
    expect(model.getValue()).toBe("first\nsecond\nthird");
    model.dispose();
  });

  it.each(["cut", "paste"] as const)(
    "abandons pending %s when the model changes or is disposed",
    async (operation) => {
      for (const dispose of [false, true]) {
        const { adapter } = createAsyncClipboardAdapter("paste");
        const controller = new ClipboardController(adapter);
        const model = new TextModel("original");
        const selections = [new Selection(1, 2, 1, 5)];
        const pending =
          operation === "cut"
            ? controller.cutAndApply(model, selections)
            : controller.paste(model, selections);
        if (dispose) model.dispose();
        else model.setValue("new document");
        expect(await pending).toEqual([]);
        if (!dispose) {
          expect(model.getValue()).toBe("new document");
          expect(model.canUndo()).toBe(false);
          model.dispose();
        }
      }
    },
  );

  describe("cut and cutAndApply", () => {
    it("cuts a single non-empty selection and supports atomic undo", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("hello world");
      const sel = new Selection(1, 7, 1, 12);

      // cut() computes edits without mutating the model
      const plan = await controller.cut(model, [sel]);
      expect(plan.text).toBe("world");
      expect(plan.isWholeLine).toBe(false);
      expect(plan.edits).toHaveLength(1);
      expect(plan.selections).toEqual([new Selection(1, 7, 1, 7)]);
      expect(model.getValue()).toBe("hello world");

      // cutAndApply() mutates via pushEditOperations
      const after = await controller.cutAndApply(model, [sel]);
      expect(model.getValue()).toBe("hello ");
      expect(after).toEqual([new Selection(1, 7, 1, 7)]);

      const restored = model.undo();
      expect(model.getValue()).toBe("hello world");
      expect(restored).toEqual([sel]);
      model.dispose();
    });

    it("cuts whole lines cleanly on first, middle, last, and only lines", async () => {
      const controller = new ClipboardController();

      // First line
      const mFirst = new TextModel("aaa\nbbb\nccc");
      const afterFirst = await controller.cutAndApply(mFirst, [
        new Selection(1, 2, 1, 2),
      ]);
      expect(mFirst.getValue()).toBe("bbb\nccc");
      expect(controller.getLastMetadata()?.text).toBe("aaa\n");
      expect(afterFirst).toEqual([new Selection(1, 1, 1, 1)]);
      mFirst.dispose();

      // Middle line
      const mMid = new TextModel("aaa\nbbb\nccc");
      const afterMid = await controller.cutAndApply(mMid, [
        new Selection(2, 3, 2, 3),
      ]);
      expect(mMid.getValue()).toBe("aaa\nccc");
      expect(controller.getLastMetadata()?.text).toBe("bbb\n");
      expect(afterMid).toEqual([new Selection(2, 1, 2, 1)]);
      mMid.dispose();

      // Last line — no orphaned trailing EOL!
      const mLast = new TextModel("aaa\nbbb\nccc");
      const afterLast = await controller.cutAndApply(mLast, [
        new Selection(3, 2, 3, 2),
      ]);
      expect(mLast.getValue()).toBe("aaa\nbbb");
      expect(mLast.getLineCount()).toBe(2);
      expect(controller.getLastMetadata()?.text).toBe("ccc\n");
      expect(afterLast).toEqual([new Selection(2, 4, 2, 4)]);
      mLast.dispose();

      // Only line (non-empty)
      const mOnly = new TextModel("solo");
      const afterOnly = await controller.cutAndApply(mOnly, [
        new Selection(1, 3, 1, 3),
      ]);
      expect(mOnly.getValue()).toBe("");
      expect(afterOnly).toEqual([new Selection(1, 1, 1, 1)]);
      mOnly.dispose();

      // Only line (already empty) -> no edits, no undo entry
      const mEmpty = new TextModel("");
      const afterEmpty = await controller.cutAndApply(mEmpty, [
        new Selection(1, 1, 1, 1),
      ]);
      expect(mEmpty.getValue()).toBe("");
      expect(mEmpty.canUndo()).toBe(false);
      expect(afterEmpty).toEqual([new Selection(1, 1, 1, 1)]);
      mEmpty.dispose();
    });

    it("cuts multiple contiguous, non-contiguous, and all lines without overlapping edits", async () => {
      const controller = new ClipboardController();

      // Contiguous lines including last line (lines 2 & 3 of 3)
      const mContig = new TextModel("aaa\nbbb\nccc");
      const afterContig = await controller.cutAndApply(mContig, [
        new Selection(2, 1, 2, 1),
        new Selection(3, 2, 3, 2),
      ]);
      expect(mContig.getValue()).toBe("aaa");
      expect(afterContig).toEqual([new Selection(1, 4, 1, 4)]);
      mContig.dispose();

      // Non-contiguous lines 1 & 3 with empty middle line 2
      const mNonContig = new TextModel("aaa\n\nccc");
      const afterNonContig = await controller.cutAndApply(mNonContig, [
        new Selection(1, 1, 1, 1),
        new Selection(3, 1, 3, 1),
      ]);
      expect(mNonContig.getValue()).toBe("");
      expect(afterNonContig).toEqual([
        new Selection(1, 1, 1, 1),
        new Selection(1, 1, 1, 1),
      ]);
      mNonContig.dispose();

      // All lines in multi-line model
      const mAll = new TextModel("aaa\nbbb");
      const afterAll = await controller.cutAndApply(mAll, [
        new Selection(1, 1, 1, 1),
        new Selection(2, 1, 2, 1),
      ]);
      expect(mAll.getValue()).toBe("");
      expect(afterAll).toEqual([new Selection(1, 1, 1, 1)]);
      mAll.dispose();
    });

    it("cuts multiple non-empty, mixed, and overlapping selections accurately", async () => {
      const controller = new ClipboardController();

      // Multiple non-empty + empty cursor in between
      const mMulti = new TextModel("hello world foo");
      const afterMulti = await controller.cutAndApply(mMulti, [
        new Selection(1, 1, 1, 6), // "hello"
        new Selection(1, 9, 1, 9), // empty cursor inside "world"
        new Selection(1, 13, 1, 16), // "foo"
      ]);
      expect(mMulti.getValue()).toBe(" world ");
      expect(afterMulti).toEqual([
        new Selection(1, 1, 1, 1),
        new Selection(1, 4, 1, 4),
        new Selection(1, 8, 1, 8),
      ]);
      mMulti.dispose();

      // Overlapping non-empty selections merge safely (single-line & multi-line)
      const mOverlap = new TextModel("abcdefg");
      const afterOverlap = await controller.cutAndApply(mOverlap, [
        new Selection(1, 2, 1, 5), // "bcd"
        new Selection(1, 4, 1, 7), // "def"
      ]);
      expect(mOverlap.getValue()).toBe("ag");
      expect(afterOverlap).toEqual([
        new Selection(1, 2, 1, 2),
        new Selection(1, 2, 1, 2),
      ]);
      mOverlap.dispose();

      const mMultiLineOverlap = new TextModel("aaa\nbbb\nccc");
      const afterMultiOverlap = await controller.cutAndApply(
        mMultiLineOverlap,
        [
          new Selection(1, 2, 2, 4), // "aa\nbbb"
          new Selection(2, 2, 3, 2), // "bb\nc"
        ],
      );
      expect(mMultiLineOverlap.getValue()).toBe("acc");
      expect(afterMultiOverlap).toEqual([
        new Selection(1, 2, 1, 2),
        new Selection(1, 2, 1, 2),
      ]);
      mMultiLineOverlap.dispose();

      // Multi-line non-empty cuts
      const mLines = new TextModel("aaa\nbbb\nccc");
      const afterLines = await controller.cutAndApply(mLines, [
        new Selection(1, 2, 2, 3), // "aa\nbb"
        new Selection(2, 4, 3, 2), // "\nc"
      ]);
      expect(mLines.getValue()).toBe("abcc");
      expect(afterLines).toEqual([
        new Selection(1, 2, 1, 2),
        new Selection(1, 3, 1, 3),
      ]);
      mLines.dispose();
    });

    it("enforces the readOnly guard on cutAndApply", async () => {
      const controller = new ClipboardController(
        new MemoryClipboardAdapter("keep"),
      );
      const model = new TextModel("protected");
      const sel = new Selection(1, 1, 1, 5);

      const result = await controller.cutAndApply(model, [sel], true);
      expect(model.getValue()).toBe("protected");
      expect(controller.getAdapter().readText()).toBe("keep");
      expect(result).toEqual([sel]);
      expect(result[0]).not.toBe(sel);
      expect(model.canUndo()).toBe(false);
      model.dispose();
    });
  });

  describe("computePasteEdits and paste", () => {
    it("pastes single-line and multi-line text at a collapsed cursor and over a selection", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("hello world");

      // Paste over selection
      const after1 = await controller.paste(
        model,
        [new Selection(1, 7, 1, 12)],
        "fourJS",
      );
      expect(model.getValue()).toBe("hello fourJS");
      expect(after1).toEqual([new Selection(1, 13, 1, 13)]);

      // Multi-line paste at collapsed cursor
      const after2 = await controller.paste(
        model,
        [new Selection(1, 6, 1, 6)],
        "\nnew\nline",
      );
      expect(model.getValue()).toBe("hello\nnew\nline fourJS");
      expect(after2).toEqual([new Selection(3, 5, 3, 5)]);

      // Undo reverts multi-line paste in one atomic step
      model.undo();
      expect(model.getValue()).toBe("hello fourJS");
      model.dispose();
    });

    it("handles pasting empty text as a no-op on collapsed cursor and deletion on non-empty selection", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("hello");

      const noop = await controller.paste(
        model,
        [new Selection(1, 3, 1, 3)],
        "",
      );
      expect(model.getValue()).toBe("hello");
      expect(model.canUndo()).toBe(false);
      expect(noop).toEqual([new Selection(1, 3, 1, 3)]);

      const del = await controller.paste(
        model,
        [new Selection(1, 2, 1, 5)],
        "",
      );
      expect(model.getValue()).toBe("ho");
      expect(del).toEqual([new Selection(1, 2, 1, 2)]);
      model.dispose();
    });

    it("pastes whole-line copies cleanly above the cursor preserving column", async () => {
      const controller = new ClipboardController();
      const model = new TextModel("alpha\nbeta\ngamma");

      await controller.copy(model, [new Selection(1, 3, 1, 3)]);
      expect(controller.getLastMetadata()?.isWholeLine).toBe(true);

      // Paste at middle of line 2 (column 3)
      const after = await controller.paste(model, [new Selection(2, 3, 2, 3)]);
      expect(model.getValue()).toBe("alpha\nalpha\nbeta\ngamma");
      expect(after).toEqual([new Selection(3, 3, 3, 3)]);

      // Paste whole-line copy over a non-empty selection replaces inline
      const afterReplace = await controller.paste(model, [
        new Selection(4, 2, 4, 5),
      ]);
      expect(model.getValue()).toBe("alpha\nalpha\nbeta\ngalpha\na");
      expect(afterReplace).toEqual([new Selection(5, 1, 5, 1)]);
      model.dispose();
    });

    it("supports explicit pasteOnNewLine overrides including text without trailing EOL", () => {
      const controller = new ClipboardController();
      const model = new TextModel("first\nsecond");

      // Explicit pasteOnNewLine=true appends EOL when missing
      const plan = controller.computePasteEdits(
        model,
        [new Selection(2, 4, 2, 4)],
        "inserted",
        true,
      );
      model.applyEdits(plan.edits);
      expect(model.getValue()).toBe("first\ninserted\nsecond");
      expect(plan.afterSelections).toEqual([new Selection(3, 4, 3, 4)]);

      // Explicit pasteOnNewLine=false forces inline paste
      const inlinePlan = controller.computePasteEdits(
        model,
        [new Selection(1, 3, 1, 3)],
        "X\n",
        false,
      );
      model.applyEdits(inlinePlan.edits);
      expect(model.getValue()).toBe("fiX\nrst\ninserted\nsecond");
      expect(inlinePlan.afterSelections).toEqual([new Selection(2, 1, 2, 1)]);
      model.dispose();
    });

    it("handles whole-line paste with multiple cursors on distinct lines, same line, and mixed with inline selection", async () => {
      const controller = new ClipboardController();

      // Multi-cursor whole-line copy and paste on distinct lines
      const m1 = new TextModel("aaa\nbbb\nccc");
      await controller.copy(m1, [
        new Selection(1, 1, 1, 1),
        new Selection(3, 1, 3, 1),
      ]);
      const after1 = await controller.paste(m1, [
        new Selection(2, 2, 2, 2),
        new Selection(3, 3, 3, 3),
      ]);
      expect(m1.getValue()).toBe("aaa\naaa\nbbb\nccc\nccc");
      expect(after1).toEqual([
        new Selection(3, 2, 3, 2),
        new Selection(5, 3, 5, 3),
      ]);
      m1.dispose();

      // Two empty cursors on the SAME line with whole-line paste
      const m2 = new TextModel("abcdef");
      const planSameLine = controller.computePasteEdits(
        m2,
        [new Selection(1, 2, 1, 2), new Selection(1, 5, 1, 5)],
        "L1\nL2",
        true,
      );
      m2.applyEdits(planSameLine.edits);
      expect(m2.getValue()).toBe("L1\nL2\nabcdef");
      expect(planSameLine.afterSelections).toEqual([
        new Selection(3, 2, 3, 2),
        new Selection(3, 5, 3, 5),
      ]);
      m2.dispose();

      // Mixed non-empty selection + empty cursor on the SAME line with pasteOnNewLine=true
      const m3 = new TextModel("1234567");
      const planMixed = controller.computePasteEdits(
        m3,
        [new Selection(1, 3, 1, 5), new Selection(1, 6, 1, 6)],
        "foo\nbar",
        true,
      );
      m3.applyEdits(planMixed.edits);
      expect(m3.getValue()).toBe("bar\n12foo567");
      expect(planMixed.afterSelections).toEqual([
        new Selection(2, 6, 2, 6),
        new Selection(2, 7, 2, 7),
      ]);
      m3.dispose();
    });

    it("distributes multi-cursor paste by matching metadata, by line count, or by broadcast", async () => {
      const controller = new ClipboardController();

      // 1. Matching multicursorText metadata (even with multi-line snippets!)
      const m1 = new TextModel("a1\na2\n--\nb1\nb2");
      await controller.copy(m1, [
        new Selection(1, 1, 2, 3), // "a1\na2"
        new Selection(4, 1, 5, 3), // "b1\nb2"
      ]);
      const target1 = new TextModel("X\nY");
      const after1 = await controller.paste(target1, [
        new Selection(1, 2, 1, 2),
        new Selection(2, 2, 2, 2),
      ]);
      expect(target1.getValue()).toBe("Xa1\na2\nYb1\nb2");
      expect(after1).toEqual([
        new Selection(2, 3, 2, 3),
        new Selection(4, 3, 4, 3),
      ]);
      m1.dispose();
      target1.dispose();

      // 2. External text splitting into exact cursor count -> 1 line per cursor
      const target2 = new TextModel("[]\n[]\n[]");
      const after2 = await controller.paste(
        target2,
        [
          new Selection(1, 2, 1, 2),
          new Selection(2, 2, 2, 2),
          new Selection(3, 2, 3, 2),
        ],
        "one\ntwo\nthree",
      );
      expect(target2.getValue()).toBe("[one]\n[two]\n[three]");
      expect(after2).toEqual([
        new Selection(1, 5, 1, 5),
        new Selection(2, 5, 2, 5),
        new Selection(3, 7, 3, 7),
      ]);
      target2.dispose();

      // 3. Mismatched line count -> broadcast full text to every cursor
      const target3 = new TextModel("a\nb\nc");
      const after3 = await controller.paste(
        target3,
        [
          new Selection(1, 2, 1, 2),
          new Selection(2, 2, 2, 2),
          new Selection(3, 2, 3, 2),
        ],
        "X\nY",
      );
      expect(target3.getValue()).toBe("aX\nY\nbX\nY\ncX\nY");
      expect(after3).toEqual([
        new Selection(2, 2, 2, 2),
        new Selection(4, 2, 4, 2),
        new Selection(6, 2, 6, 2),
      ]);
      target3.dispose();
    });

    it("normalizes CRLF, CR, and LF line endings to match the target model EOL", async () => {
      const controller = new ClipboardController();

      // LF model receiving CRLF and standalone CR
      const lfModel = new TextModel("start");
      await controller.paste(
        lfModel,
        [new Selection(1, 6, 1, 6)],
        "\r\nmid\rend",
      );
      expect(lfModel.getValue()).toBe("start\nmid\nend");
      lfModel.dispose();

      // CRLF model receiving LF and standalone CR
      const crlfModel = new TextModel("a\r\nb", "plaintext", undefined, {
        defaultEOL: EndOfLineSequence.CRLF,
      });
      await controller.paste(
        crlfModel,
        [new Selection(1, 2, 1, 2), new Selection(2, 2, 2, 2)],
        "1\n2",
      );
      expect(crlfModel.getValue()).toBe("a1\r\nb2");

      await controller.paste(
        crlfModel,
        [new Selection(1, 3, 1, 3)],
        "\nx\ry\r\nz",
      );
      expect(crlfModel.getValue()).toBe("a1\r\nx\r\ny\r\nz\r\nb2");
      crlfModel.dispose();
    });

    it("enforces the readOnly guard on paste", async () => {
      const asyncHost = createAsyncClipboardAdapter("blocked");
      const controller = new ClipboardController(asyncHost.adapter);
      const model = new TextModel("readonly");
      const sel = new Selection(1, 1, 1, 4);

      const after = await controller.paste(model, [sel], undefined, true);
      expect(model.getValue()).toBe("readonly");
      expect(asyncHost.readCount).toBe(0);
      expect(after).toEqual([sel]);
      expect(after[0]).not.toBe(sel);
      model.dispose();
    });
  });
});

describe("IMEController", () => {
  it("runs a full CJK composition lifecycle with zero intermediate undo pollution and single atomic undo", () => {
    const model = new TextModel("Hello world");
    const ime = new IMEController(model);
    const events: {
      readonly type: string;
      readonly event: IMECompositionEvent;
    }[] = [];

    ime.onDidStartComposition((event) => events.push({ type: "start", event }));
    ime.onDidUpdateComposition((event) =>
      events.push({ type: "update", event }),
    );
    ime.onDidEndComposition((event) => events.push({ type: "end", event }));

    expect(ime.isComposing()).toBe(false);
    expect(ime.isReadOnly()).toBe(false);
    expect(ime.getState()).toEqual({
      isComposing: false,
      range: null,
      text: "",
      startPosition: null,
    });

    // Start at collapsed cursor after "Hello "
    const startState = ime.startComposition(new Selection(1, 7, 1, 7));
    expect(ime.isComposing()).toBe(true);
    expect(startState).toEqual({
      isComposing: true,
      range: new Range(1, 7, 1, 7),
      text: "",
      startPosition: new Position(1, 7),
    });
    expect(model.canUndo()).toBe(false);

    // Intermediate updates do not pollute undo stack
    const u1 = ime.updateComposition("に");
    expect(model.getValue()).toBe("Hello にworld");
    expect(u1.range).toEqual(new Range(1, 7, 1, 8));
    expect(u1.text).toBe("に");
    expect(model.canUndo()).toBe(false);

    const u2 = ime.updateComposition("にほん");
    expect(model.getValue()).toBe("Hello にほんworld");
    expect(u2.range).toEqual(new Range(1, 7, 1, 10));
    expect(model.canUndo()).toBe(false);

    const u3 = ime.updateComposition("日本");
    expect(model.getValue()).toBe("Hello 日本world");
    expect(u3.range).toEqual(new Range(1, 7, 1, 9));
    expect(model.canUndo()).toBe(false);

    // Commit
    const commit = ime.endComposition();
    expect(commit).toEqual({
      committedText: "日本",
      selection: new Selection(1, 9, 1, 9),
    });
    expect(ime.isComposing()).toBe(false);
    expect(model.getValue()).toBe("Hello 日本world");
    expect(model.canUndo()).toBe(true);

    // Verify lifecycle event sequence and idle snapshot on end
    expect(events.map((e) => e.type)).toEqual([
      "start",
      "update",
      "update",
      "update",
      "end",
    ]);
    expect(events[4].event.state).toEqual({
      isComposing: false,
      range: null,
      text: "",
      startPosition: null,
    });

    // Single atomic undo reverts entire composition and restores cursor
    const undoSel = model.undo();
    expect(model.getValue()).toBe("Hello world");
    expect(undoSel).toEqual([new Selection(1, 7, 1, 7)]);
    expect(model.canUndo()).toBe(false);

    // Redo reapplies atomic commit
    const redoSel = model.redo();
    expect(model.getValue()).toBe("Hello 日本world");
    expect(redoSel).toEqual([new Selection(1, 9, 1, 9)]);

    ime.dispose();
    model.dispose();
  });

  it("handles emoji surrogate pairs, multiline updates, CRLF normalization, and restoring replaced RTL selection on undo", () => {
    const model = new TextModel("start [replace] end", "plaintext", undefined, {
      defaultEOL: EndOfLineSequence.CRLF,
    });
    const ime = new IMEController(model);

    // RTL selection covering "[replace]" (columns 7..16)
    const rtlSel = new Selection(1, 16, 1, 7);
    ime.startComposition(rtlSel);
    expect(model.getValue()).toBe("start  end");
    expect(model.canUndo()).toBe(false);

    const emojiState = ime.updateComposition("🚀✨");
    expect(model.getValue()).toBe("start 🚀✨ end");
    // "🚀" (2 UTF-16 code units) + "✨" (1 UTF-16 code unit) = length 3
    expect(emojiState.range).toEqual(new Range(1, 7, 1, 10));

    const multiState = ime.updateComposition("line1\nline2");
    expect(model.getValue()).toBe("start line1\r\nline2 end");
    expect(multiState.range).toEqual(new Range(1, 7, 2, 6));

    // Commit with explicit finalText override
    const commit = ime.endComposition("🎉\nDone");
    expect(commit.committedText).toBe("🎉\r\nDone");
    expect(model.getValue()).toBe("start 🎉\r\nDone end");
    expect(commit.selection).toEqual(new Selection(2, 5, 2, 5));

    // Single atomic undo restores original text AND original RTL selection!
    const restored = model.undo();
    expect(model.getValue()).toBe("start [replace] end");
    expect(restored).toEqual([rtlSel]);
    expect(model.canUndo()).toBe(false);

    ime.dispose();
    model.dispose();
  });

  it("cancels composition and restores original text with zero undo stack pollution", () => {
    const model = new TextModel("keep this word");
    const ime = new IMEController(model);
    let endEvents = 0;
    ime.onDidEndComposition(() => {
      endEvents++;
    });

    // Non-empty selection -> update -> cancel
    const sel = new Selection(1, 6, 1, 10); // "this"
    ime.startComposition(sel);
    expect(model.getValue()).toBe("keep  word");

    ime.updateComposition("漢");
    expect(model.getValue()).toBe("keep 漢 word");

    const restored = ime.cancelComposition();
    expect(restored).toEqual(sel);
    expect(model.getValue()).toBe("keep this word");
    expect(model.canUndo()).toBe(false);
    expect(ime.isComposing()).toBe(false);
    expect(endEvents).toBe(1);

    // Empty selection -> no update -> cancel (no-op revert)
    const emptySel = new Selection(1, 1, 1, 1);
    ime.startComposition(emptySel);
    const restoredEmpty = ime.cancelComposition();
    expect(restoredEmpty).toEqual(emptySel);
    expect(model.getValue()).toBe("keep this word");
    expect(model.canUndo()).toBe(false);
    expect(endEvents).toBe(2);

    // Empty selection -> endComposition("") commits nothing and pushes no undo entry
    ime.startComposition(emptySel);
    const emptyCommit = ime.endComposition("");
    expect(emptyCommit).toEqual({
      committedText: "",
      selection: emptySel,
    });
    expect(model.canUndo()).toBe(false);
    expect(endEvents).toBe(3);

    ime.dispose();
    model.dispose();
  });

  it("safely ignores update, end, and cancel when not composing", () => {
    const model = new TextModel("idle");
    const ime = new IMEController(model);
    let fired = 0;
    ime.onDidStartComposition(() => fired++);
    ime.onDidUpdateComposition(() => fired++);
    ime.onDidEndComposition(() => fired++);

    expect(ime.updateComposition("x").isComposing).toBe(false);
    expect(ime.endComposition("x")).toEqual({
      committedText: "",
      selection: new Selection(1, 1, 1, 1),
    });
    expect(ime.cancelComposition()).toEqual(new Selection(1, 1, 1, 1));
    expect(model.getValue()).toBe("idle");
    expect(fired).toBe(0);

    ime.dispose();
    model.dispose();
  });

  it("enforces readOnly guard both on construction and via setReadOnly", () => {
    const model = new TextModel("immutable");
    const ime = new IMEController(model, true);
    expect(ime.isReadOnly()).toBe(true);

    expect(ime.startComposition(new Selection(1, 1, 1, 5)).isComposing).toBe(
      false,
    );
    expect(ime.updateComposition("abc").isComposing).toBe(false);
    expect(model.getValue()).toBe("immutable");

    // Re-enable, start composing, then toggle readOnly(true) mid-composition
    ime.setReadOnly(false);
    expect(ime.isReadOnly()).toBe(false);
    ime.startComposition(new Selection(1, 1, 1, 3));
    ime.updateComposition("あ");
    expect(model.getValue()).toBe("あmutable");

    let ended = 0;
    ime.onDidEndComposition(() => ended++);
    ime.setReadOnly(true);
    expect(ime.isComposing()).toBe(false);
    expect(model.getValue()).toBe("immutable");
    expect(model.canUndo()).toBe(false);
    expect(ended).toBe(1);

    ime.dispose();
    model.dispose();
  });

  it("commits an active composition before starting a nested startComposition", () => {
    const model = new TextModel("abc");
    const ime = new IMEController(model);
    const order: string[] = [];
    ime.onDidStartComposition(() => order.push("start"));
    ime.onDidEndComposition(() => order.push("end"));

    ime.startComposition(new Selection(1, 1, 1, 1));
    ime.updateComposition("あ");
    expect(model.getValue()).toBe("あabc");

    // Nested startComposition commits "あ" and starts new session after it
    const next = ime.startComposition(new Selection(1, 2, 1, 2));
    expect(next.isComposing).toBe(true);
    expect(next.startPosition).toEqual(new Position(1, 2));
    expect(order).toEqual(["start", "end", "start"]);

    ime.updateComposition("い");
    const result = ime.endComposition();
    expect(result.committedText).toBe("い");
    expect(model.getValue()).toBe("あいabc");

    // Two distinct atomic undo steps: "い", then "あ"
    model.undo();
    expect(model.getValue()).toBe("あabc");
    model.undo();
    expect(model.getValue()).toBe("abc");

    ime.dispose();
    model.dispose();
  });

  it("cancels active composition on dispose and handles already-disposed models cleanly", () => {
    // Active composition cancelled on dispose
    const m1 = new TextModel("hello");
    const ime1 = new IMEController(m1);
    ime1.startComposition(new Selection(1, 1, 1, 6));
    ime1.updateComposition("temp");
    expect(m1.getValue()).toBe("temp");

    ime1.dispose();
    expect(m1.getValue()).toBe("hello");
    expect(ime1.isComposing()).toBe(false);

    // Idempotent dispose and post-dispose no-op guards
    ime1.dispose();
    expect(ime1.startComposition(new Selection(1, 1, 1, 1)).isComposing).toBe(
      false,
    );
    expect(ime1.updateComposition("x").isComposing).toBe(false);
    expect(ime1.endComposition("x").committedText).toBe("");
    expect(ime1.cancelComposition()).toEqual(new Selection(1, 1, 1, 1));
    m1.dispose();

    // Disposing IMEController after its model was already disposed
    const m2 = new TextModel("bye");
    const ime2 = new IMEController(m2);
    ime2.startComposition(new Selection(1, 1, 1, 1));
    ime2.updateComposition("x");
    m2.dispose();

    expect(() => ime2.dispose()).not.toThrow();
    expect(ime2.isComposing()).toBe(false);
  });
});
