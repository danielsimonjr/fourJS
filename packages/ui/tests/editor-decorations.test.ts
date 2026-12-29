import { describe, expect, it, vi } from "vitest";
import {
  DecorationStore,
  type IModelDecorationOptions,
  type IModelDecorationsChangedEvent,
  type IModelDeltaDecoration,
} from "../src/editor/decorations.js";
import {
  GlyphMarginLane,
  OverviewRulerLane,
  Range,
  TrackedRangeStickiness,
  type IModelContentChange,
} from "../src/editor/types.js";

function makeChange(
  startLine: number,
  startCol: number,
  endLine: number,
  endCol: number,
  text: string,
): IModelContentChange {
  return {
    range: new Range(startLine, startCol, endLine, endCol),
    rangeOffset: 0,
    rangeLength: 0,
    text,
  };
}

describe("DecorationStore", () => {
  describe("deltaDecorations and deterministic IDs", () => {
    it("assigns deterministic monotonic IDs and supports add, replace, and remove", () => {
      const store = new DecorationStore();
      const events: IModelDecorationsChangedEvent[] = [];
      const sub = store.onDidChangeDecorations((e) => events.push(e));

      const added = store.deltaDecorations(
        0,
        [],
        [
          {
            range: {
              startLineNumber: 1,
              startColumn: 5,
              endLineNumber: 1,
              endColumn: 2,
            },
            options: { className: "highlight" },
          },
          {
            range: new Range(2, 1, 2, 10),
            options: { isWholeLine: true, description: "line-bg" },
          },
        ],
      );

      expect(added).toEqual(["dec-1", "dec-2"]);
      expect(store.size).toBe(2);
      expect(store.getDecorationRange("dec-1")?.toString()).toBe(
        "[1,2 -> 1,5]",
      );
      expect(store.getDecorationOptions("dec-1")).toEqual({
        className: "highlight",
      });
      expect(store.getDecorationRange("missing")).toBeNull();
      expect(store.getDecorationOptions("missing")).toBeNull();
      expect(events).toHaveLength(1);

      // Replace dec-1 with dec-3; ignore non-existent ID.
      const replaced = store.deltaDecorations(
        0,
        ["dec-1", "dec-999"],
        [{ range: new Range(3, 1, 3, 4), options: { className: "updated" } }],
      );
      expect(replaced).toEqual(["dec-3"]);
      expect(store.size).toBe(2);
      expect(store.getDecorationRange("dec-1")).toBeNull();
      expect(store.getDecorationRange("dec-3")?.toString()).toBe(
        "[3,1 -> 3,4]",
      );
      expect(events).toHaveLength(2);

      // No-op delta (unknown removals and empty additions) does not fire event.
      const noop = store.deltaDecorations(0, ["dec-unknown"], []);
      expect(noop).toEqual([]);
      expect(events).toHaveLength(2);

      // Remove remaining decorations.
      store.deltaDecorations(0, ["dec-2", "dec-3"], []);
      expect(store.size).toBe(0);
      expect(events).toHaveLength(3);

      sub.dispose();
    });

    it("enforces ownerId isolation on removal while allowing owner 0 to remove any", () => {
      const store = new DecorationStore();
      const [id0] = store.deltaDecorations(
        0,
        [],
        [{ range: new Range(1, 1, 1, 5), options: { className: "shared" } }],
      );
      const [id1] = store.deltaDecorations(
        1,
        [],
        [{ range: new Range(2, 1, 2, 5), options: { className: "owner-1" } }],
      );
      const [id2] = store.deltaDecorations(
        2,
        [],
        [{ range: new Range(3, 1, 3, 5), options: { className: "owner-2" } }],
      );

      // Owner 1 cannot remove owner 2's or owner 0's decorations.
      store.deltaDecorations(1, [id0, id2], []);
      expect(store.size).toBe(3);

      // Owner 1 can remove its own decoration.
      store.deltaDecorations(1, [id1], []);
      expect(store.size).toBe(2);
      expect(store.getDecorationRange(id1)).toBeNull();

      // Owner 0 (model level) can remove owner 2's decoration too.
      store.deltaDecorations(0, [id0, id2], []);
      expect(store.size).toBe(0);
    });

    it("applies optional rangeValidator when adding decorations", () => {
      const store = new DecorationStore();
      const clamp = (r: {
        startLineNumber: number;
        startColumn: number;
        endLineNumber: number;
        endColumn: number;
      }) =>
        new Range(
          Math.max(1, r.startLineNumber),
          Math.max(1, r.startColumn),
          Math.min(5, r.endLineNumber),
          Math.min(20, r.endColumn),
        );

      const [id] = store.deltaDecorations(
        1,
        [],
        [
          {
            range: {
              startLineNumber: 0,
              startColumn: 0,
              endLineNumber: 99,
              endColumn: 200,
            },
            options: {},
          },
        ],
        clamp,
      );

      expect(store.getDecorationRange(id)?.toString()).toBe("[1,1 -> 5,20]");
    });

    it("handles clear and dispose cleanly", () => {
      const store = new DecorationStore();
      const listener = vi.fn();
      store.onDidChangeDecorations(listener);

      // Clear on empty store is a no-op.
      store.clear();
      expect(listener).not.toHaveBeenCalled();

      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(1, 1, 1, 4),
            options: {
              minimap: { color: "#f00", position: 1 },
              overviewRuler: {
                color: "#0f0",
                position: OverviewRulerLane.Full,
              },
            },
          },
        ],
      );
      expect(listener).toHaveBeenCalledTimes(1);

      store.clear();
      expect(store.size).toBe(0);
      expect(listener).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenLastCalledWith({
        affectsMinimap: true,
        affectsOverviewRuler: true,
        affectsGlyphMargin: false,
        affectsLineNumber: false,
      });

      // Dispose clears and turns subsequent operations into no-ops.
      store.deltaDecorations(
        0,
        [],
        [{ range: new Range(1, 1, 1, 3), options: {} }],
      );
      store.dispose();
      store.dispose(); // idempotent
      expect(store.size).toBe(0);
      expect(
        store.deltaDecorations(
          0,
          [],
          [{ range: new Range(1, 1, 1, 3), options: {} }],
        ),
      ).toEqual([]);
      expect(store.applyEdits([makeChange(1, 1, 1, 1, "x")])).toBe(false);
    });
  });

  describe("createDecorationsCollection", () => {
    it("supports initial decorations, set, append, clear, getRange, getRanges, has, and length", () => {
      const store = new DecorationStore();
      const otherIds = store.deltaDecorations(
        2,
        [],
        [{ range: new Range(10, 1, 10, 5), options: { className: "other" } }],
      );

      const initial: IModelDeltaDecoration[] = [
        { range: new Range(1, 1, 1, 4), options: { className: "a" } },
      ];
      const collection = store.createDecorationsCollection(1, initial);

      expect(collection.length).toBe(1);
      expect(collection.getRange(0)?.toString()).toBe("[1,1 -> 1,4]");
      expect(collection.getRange(-1)).toBeNull();
      expect(collection.getRange(1)).toBeNull();
      expect(collection.getRanges().map((r) => r.toString())).toEqual([
        "[1,1 -> 1,4]",
      ]);

      const allAfterInit = store.getAllDecorations();
      const ownDec = allAfterInit.find((d) => d.ownerId === 1)!;
      const otherDec = allAfterInit.find((d) => d.id === otherIds[0])!;
      expect(collection.has(ownDec)).toBe(true);
      expect(collection.has(otherDec)).toBe(false);

      // Append
      const appendedIds = collection.append([
        { range: new Range(2, 2, 2, 6), options: { className: "b" } },
      ]);
      expect(appendedIds).toHaveLength(1);
      expect(collection.length).toBe(2);
      expect(collection.getRanges().map((r) => r.toString())).toEqual([
        "[1,1 -> 1,4]",
        "[2,2 -> 2,6]",
      ]);

      // Set replaces previous items in collection without touching other owners
      const replacedIds = collection.set([
        { range: new Range(3, 1, 3, 8), options: { className: "c" } },
      ]);
      expect(replacedIds).toHaveLength(1);
      expect(collection.length).toBe(1);
      expect(collection.has(ownDec)).toBe(false);
      expect(store.getDecorationRange(otherIds[0])).not.toBeNull();

      // Clear removes collection decorations and is idempotent when empty
      collection.clear();
      expect(collection.length).toBe(0);
      expect(collection.getRanges()).toEqual([]);
      collection.clear();
      expect(store.size).toBe(1);
    });

    it("handles external store.clear() and custom rangeValidator gracefully", () => {
      const store = new DecorationStore();
      const col = store.createDecorationsCollection(
        1,
        undefined,
        (r) => new Range(r.startLineNumber, 1, r.endLineNumber, 5),
      );
      expect(col.length).toBe(0);

      col.set([{ range: new Range(2, 3, 2, 99), options: {} }]);
      expect(col.getRange(0)?.toString()).toBe("[2,1 -> 2,5]");

      const [dec] = store.getAllDecorations(1);
      expect(col.has(dec)).toBe(true);

      store.clear();
      expect(col.getRange(0)).toBeNull();
      expect(col.getRanges()).toEqual([]);
      expect(col.has(dec)).toBe(false);
    });
  });

  describe("query methods and owner/validation filtering", () => {
    it("filters by ownerId and filterOutValidation across query methods", () => {
      const store = new DecorationStore();
      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(2, 1, 4, 5),
            options: { className: "shared-multiline" },
          },
          {
            range: new Range(1, 1, 1, 5),
            options: { className: "squiggly-error" },
          },
        ],
      );
      store.deltaDecorations(
        1,
        [],
        [
          {
            range: new Range(3, 2, 3, 8),
            options: { className: "owner1-line3" },
          },
          {
            range: new Range(5, 1, 5, 4),
            options: { className: "squiggly-warning" },
          },
        ],
      );
      store.deltaDecorations(
        2,
        [],
        [
          {
            range: new Range(3, 5, 3, 12),
            options: { description: "owner2-no-class" },
          },
        ],
      );

      // getAllDecorations sorted by start position
      const all = store.getAllDecorations();
      expect(all.map((d) => d.range.toString())).toEqual([
        "[1,1 -> 1,5]",
        "[2,1 -> 4,5]",
        "[3,2 -> 3,8]",
        "[3,5 -> 3,12]",
        "[5,1 -> 5,4]",
      ]);

      // ownerId = 0 behaves like unfiltered
      expect(store.getAllDecorations(0)).toHaveLength(5);

      // ownerId = 1 sees shared (0) + owner 1, not owner 2
      const owner1 = store.getAllDecorations(1);
      expect(owner1.map((d) => d.ownerId)).toEqual([0, 0, 1, 1]);

      // filterOutValidation skips squiggly-* decorations
      const nonValidation = store.getAllDecorations(undefined, true);
      expect(nonValidation).toHaveLength(3);
      expect(
        nonValidation.every(
          (d) => !d.options.className?.startsWith("squiggly-"),
        ),
      ).toBe(true);

      // getLineDecorations
      expect(store.getLineDecorations(3)).toHaveLength(3);
      expect(store.getLineDecorations(3, 1)).toHaveLength(2);
      expect(store.getLineDecorations(3, 2)).toHaveLength(2);
      expect(store.getLineDecorations(9)).toEqual([]);

      // getLinesDecorations (including inverted arguments)
      expect(store.getLinesDecorations(2, 4, 1)).toHaveLength(2);
      expect(store.getLinesDecorations(4, 2, 1)).toHaveLength(2);
      expect(store.getLinesDecorations(5, 6, 2)).toEqual([]);

      // getDecorationsInRange (intersecting, touching, and owner filtering)
      const inRange = store.getDecorationsInRange(new Range(3, 8, 3, 10));
      expect(inRange.map((d) => d.range.toString())).toEqual([
        "[2,1 -> 4,5]",
        "[3,2 -> 3,8]", // touches at (3,8)
        "[3,5 -> 3,12]",
      ]);
      expect(
        store.getDecorationsInRange(new Range(3, 8, 3, 10), 1),
      ).toHaveLength(2);
      expect(store.getDecorationsInRange(new Range(6, 1, 6, 5))).toEqual([]);
    });

    it("returns immutable snapshots unaffected by subsequent applyEdits", () => {
      const store = new DecorationStore();
      const [id] = store.deltaDecorations(
        0,
        [],
        [{ range: new Range(1, 5, 1, 10), options: {} }],
      );
      const [snapshot] = store.getAllDecorations();
      expect(snapshot.range.toString()).toBe("[1,5 -> 1,10]");

      store.applyEdits([makeChange(1, 1, 1, 1, "abc")]);
      expect(snapshot.range.toString()).toBe("[1,5 -> 1,10]");
      expect(store.getDecorationRange(id)?.toString()).toBe("[1,8 -> 1,13]");
    });
  });

  describe("onDidChangeDecorations change flags", () => {
    it("reports affectsMinimap, affectsOverviewRuler, affectsGlyphMargin, and affectsLineNumber accurately", () => {
      const store = new DecorationStore();
      const events: IModelDecorationsChangedEvent[] = [];
      store.onDidChangeDecorations((e) => events.push(e));

      // Plain decoration -> all false
      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(1, 1, 1, 3),
            options: { inlineClassName: "bold" },
          },
        ],
      );
      expect(events.at(-1)).toEqual({
        affectsMinimap: false,
        affectsOverviewRuler: false,
        affectsGlyphMargin: false,
        affectsLineNumber: false,
      });

      // Minimap (non-empty color vs empty color)
      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(1, 1, 1, 2),
            options: { minimap: { color: "", position: 2 } },
          },
        ],
      );
      expect(events.at(-1)!.affectsMinimap).toBe(false);

      const [minimapId] = store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(1, 1, 1, 2),
            options: {
              minimap: { color: "#ff0000", darkColor: "#aa0000", position: 1 },
            },
          },
        ],
      );
      expect(events.at(-1)).toEqual({
        affectsMinimap: true,
        affectsOverviewRuler: false,
        affectsGlyphMargin: false,
        affectsLineNumber: false,
      });

      // Overview ruler
      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(2, 1, 2, 2),
            options: {
              overviewRuler: {
                color: "#00ff00",
                darkColor: "#00aa00",
                position: OverviewRulerLane.Center,
              },
            },
          },
        ],
      );
      expect(events.at(-1)).toEqual({
        affectsMinimap: false,
        affectsOverviewRuler: true,
        affectsGlyphMargin: false,
        affectsLineNumber: false,
      });

      // Glyph margin via className, glyphMargin options, and glyphMarginHoverMessage
      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(3, 1, 3, 1),
            options: { glyphMarginClassName: "bp" },
          },
        ],
      );
      expect(events.at(-1)!.affectsGlyphMargin).toBe(true);

      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(3, 1, 3, 1),
            options: {
              glyphMargin: {
                position: GlyphMarginLane.Left,
                persistLane: true,
              },
            },
          },
        ],
      );
      expect(events.at(-1)!.affectsGlyphMargin).toBe(true);

      store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(3, 1, 3, 1),
            options: {
              glyphMarginHoverMessage: { value: "Breakpoint", isTrusted: true },
            },
          },
        ],
      );
      expect(events.at(-1)!.affectsGlyphMargin).toBe(true);

      // Line number / gutter variants
      for (const opts of [
        { linesDecorationsClassName: "git-added" },
        { linesDecorationsTooltip: "Added line" },
        { firstLineDecorationClassName: "first-line" },
        { marginClassName: "margin-hl" },
      ] satisfies IModelDecorationOptions[]) {
        store.deltaDecorations(
          0,
          [],
          [{ range: new Range(4, 1, 4, 2), options: opts }],
        );
        expect(events.at(-1)!.affectsLineNumber).toBe(true);
      }

      // Removing minimap decoration emits affectsMinimap: true
      store.deltaDecorations(0, [minimapId], []);
      expect(events.at(-1)!.affectsMinimap).toBe(true);
    });

    it("supports full rich Monaco decoration options including injected text and block options", () => {
      const store = new DecorationStore();
      const options: IModelDecorationOptions = {
        stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        className: "dec-bg",
        blockClassName: "dec-block",
        blockIsAfterEnd: true,
        blockDoesNotCollapse: true,
        blockPadding: [2, 4, 2, 4],
        hoverMessage: [{ value: "**Type**: `number`" }],
        glyphMarginHoverMessage: [{ value: "Info" }],
        isWholeLine: true,
        showIfCollapsed: true,
        zIndex: 10,
        inlineClassName: "dec-inline",
        inlineClassNameAffectsLetterSpacing: true,
        beforeContentClassName: "dec-before",
        afterContentClassName: "dec-after",
        before: {
          content: "/* ",
          inlineClassName: "ghost",
          inlineClassNameAffectsLetterSpacing: false,
          attachedData: { kind: "prefix" },
          cursorStops: "left",
        },
        after: {
          content: " */",
          inlineClassName: "ghost",
          cursorStops: "right",
        },
        description: "full-options-test",
      };

      const [id] = store.deltaDecorations(
        0,
        [],
        [{ range: new Range(1, 1, 1, 5), options }],
      );
      expect(store.getDecorationOptions(id)).toEqual(options);
    });
  });

  describe("applyEdits and TrackedRangeStickiness", () => {
    it("returns false for empty edits, empty store, or no-op zero-width edits", () => {
      const store = new DecorationStore();
      expect(store.applyEdits([makeChange(1, 1, 1, 1, "a")])).toBe(false);

      store.deltaDecorations(
        0,
        [],
        [{ range: new Range(1, 3, 1, 6), options: {} }],
      );
      expect(store.applyEdits([])).toBe(false);
      expect(store.applyEdits([makeChange(1, 3, 1, 3, "")])).toBe(false);
    });

    it("handles pure insertions at start and end edges for all 4 TrackedRangeStickiness modes", () => {
      const modes = [
        TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges,
        TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        TrackedRangeStickiness.GrowsOnlyWhenTypingBefore,
        TrackedRangeStickiness.GrowsOnlyWhenTypingAfter,
      ] as const;

      // Insert at START edge of non-empty decoration [1,5 -> 1,10]
      {
        const store = new DecorationStore();
        const ids = store.deltaDecorations(
          0,
          [],
          modes.map((stickiness) => ({
            range: new Range(1, 5, 1, 10),
            options: { stickiness },
          })),
        );
        expect(store.applyEdits([makeChange(1, 5, 1, 5, "XX")])).toBe(true);
        expect(store.getDecorationRange(ids[0])?.toString()).toBe(
          "[1,5 -> 1,12]", // AlwaysGrows: grows at start
        );
        expect(store.getDecorationRange(ids[1])?.toString()).toBe(
          "[1,7 -> 1,12]", // NeverGrows: pushed right
        );
        expect(store.getDecorationRange(ids[2])?.toString()).toBe(
          "[1,5 -> 1,12]", // GrowsOnlyWhenTypingBefore: grows at start
        );
        expect(store.getDecorationRange(ids[3])?.toString()).toBe(
          "[1,7 -> 1,12]", // GrowsOnlyWhenTypingAfter: pushed right
        );
      }

      // Insert at END edge of non-empty decoration [1,5 -> 1,10]
      {
        const store = new DecorationStore();
        const ids = store.deltaDecorations(
          0,
          [],
          modes.map((stickiness) => ({
            range: new Range(1, 5, 1, 10),
            options: { stickiness },
          })),
        );
        expect(store.applyEdits([makeChange(1, 10, 1, 10, "YY")])).toBe(true);
        expect(store.getDecorationRange(ids[0])?.toString()).toBe(
          "[1,5 -> 1,12]", // AlwaysGrows: grows at end
        );
        expect(store.getDecorationRange(ids[1])?.toString()).toBe(
          "[1,5 -> 1,10]", // NeverGrows: unchanged
        );
        expect(store.getDecorationRange(ids[2])?.toString()).toBe(
          "[1,5 -> 1,10]", // GrowsOnlyWhenTypingBefore: unchanged
        );
        expect(store.getDecorationRange(ids[3])?.toString()).toBe(
          "[1,5 -> 1,12]", // GrowsOnlyWhenTypingAfter: grows at end
        );
      }

      // Insert at COLLAPSED decoration [1,5 -> 1,5]
      {
        const store = new DecorationStore();
        const ids = store.deltaDecorations(
          0,
          [],
          modes.map((stickiness) => ({
            range: new Range(1, 5, 1, 5),
            options: { stickiness },
          })),
        );
        expect(store.applyEdits([makeChange(1, 5, 1, 5, "ZZ")])).toBe(true);
        expect(store.getDecorationRange(ids[0])?.toString()).toBe(
          "[1,5 -> 1,7]", // AlwaysGrows: expands across inserted text
        );
        expect(store.getDecorationRange(ids[1])?.toString()).toBe(
          "[1,7 -> 1,7]", // NeverGrows: shifts collapsed after text
        );
        expect(store.getDecorationRange(ids[2])?.toString()).toBe(
          "[1,5 -> 1,5]", // GrowsOnlyWhenTypingBefore: stays collapsed before
        );
        expect(store.getDecorationRange(ids[3])?.toString()).toBe(
          "[1,7 -> 1,7]", // GrowsOnlyWhenTypingAfter: shifts collapsed after text
        );
      }
    });

    it("handles pure insertions before, strictly inside, and after decorations", () => {
      const store = new DecorationStore();
      const listener = vi.fn();
      store.onDidChangeDecorations(listener);

      const [id] = store.deltaDecorations(
        0,
        [],
        [
          {
            range: new Range(2, 5, 2, 10),
            options: { minimap: { color: "#123456" } },
          },
        ],
      );
      listener.mockClear();

      // Strictly after -> unchanged, no event fired
      expect(store.applyEdits([makeChange(2, 12, 2, 12, "abc")])).toBe(false);
      expect(store.getDecorationRange(id)?.toString()).toBe("[2,5 -> 2,10]");
      expect(listener).not.toHaveBeenCalled();

      // Strictly before on same line -> shifts columns
      expect(store.applyEdits([makeChange(2, 2, 2, 2, "abc")])).toBe(true);
      expect(store.getDecorationRange(id)?.toString()).toBe("[2,8 -> 2,13]");
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenLastCalledWith({
        affectsMinimap: true,
        affectsOverviewRuler: false,
        affectsGlyphMargin: false,
        affectsLineNumber: false,
      });

      // Strictly inside -> start unchanged, end expands
      expect(store.applyEdits([makeChange(2, 10, 2, 10, "1234")])).toBe(true);
      expect(store.getDecorationRange(id)?.toString()).toBe("[2,8 -> 2,17]");

      // Multi-line insert strictly before on an earlier line -> shifts lines only
      expect(store.applyEdits([makeChange(1, 1, 1, 1, "a\nb\n")])).toBe(true);
      expect(store.getDecorationRange(id)?.toString()).toBe("[4,8 -> 4,17]");
    });

    it("handles non-empty edits before, after, inside, overlapping start/end, and enclosing", () => {
      // Edit completely before (ending right at start)
      {
        const store = new DecorationStore();
        const [id] = store.deltaDecorations(
          0,
          [],
          [{ range: new Range(1, 7, 1, 12), options: {} }],
        );
        expect(store.applyEdits([makeChange(1, 1, 1, 7, "hi ")])).toBe(true);
        expect(store.getDecorationRange(id)?.toString()).toBe("[1,4 -> 1,9]");
      }

      // Edit completely after (starting right at end) -> unchanged
      {
        const store = new DecorationStore();
        const [id] = store.deltaDecorations(
          0,
          [],
          [{ range: new Range(1, 1, 1, 6), options: {} }],
        );
        expect(store.applyEdits([makeChange(1, 6, 1, 12, " there")])).toBe(
          false,
        );
        expect(store.getDecorationRange(id)?.toString()).toBe("[1,1 -> 1,6]");
      }

      // Edit strictly inside -> contracts / expands end
      {
        const store = new DecorationStore();
        const [id] = store.deltaDecorations(
          0,
          [],
          [{ range: new Range(1, 1, 1, 12), options: {} }],
        );
        expect(store.applyEdits([makeChange(1, 4, 1, 9, "X")])).toBe(true);
        expect(store.getDecorationRange(id)?.toString()).toBe("[1,1 -> 1,8]");
      }

      // Edit strictly enclosing decoration -> collapses to editStart
      {
        const store = new DecorationStore();
        const [id] = store.deltaDecorations(
          0,
          [],
          [{ range: new Range(2, 3, 2, 7), options: {} }],
        );
        expect(store.applyEdits([makeChange(1, 5, 3, 2, "replaced")])).toBe(
          true,
        );
        expect(store.getDecorationRange(id)?.toString()).toBe("[1,5 -> 1,5]");
      }

      // Edit exactly matching decoration -> collapses to editStart
      {
        const store = new DecorationStore();
        const [id] = store.deltaDecorations(
          0,
          [],
          [{ range: new Range(2, 3, 2, 7), options: {} }],
        );
        expect(store.applyEdits([makeChange(2, 3, 2, 7, "")])).toBe(true);
        expect(store.getDecorationRange(id)?.toString()).toBe("[2,3 -> 2,3]");
      }

      // Edit overlapping START -> trims start to newEnd and shifts end
      {
        const store = new DecorationStore();
        const [id] = store.deltaDecorations(
          0,
          [],
          [{ range: new Range(1, 3, 1, 7), options: {} }],
        );
        expect(store.applyEdits([makeChange(1, 1, 1, 5, "XY")])).toBe(true);
        expect(store.getDecorationRange(id)?.toString()).toBe("[1,3 -> 1,5]");
      }

      // Edit overlapping END -> trims end to editStart
      {
        const store = new DecorationStore();
        const [id] = store.deltaDecorations(
          0,
          [],
          [{ range: new Range(1, 1, 1, 5), options: {} }],
        );
        expect(store.applyEdits([makeChange(1, 3, 1, 7, "XY")])).toBe(true);
        expect(store.getDecorationRange(id)?.toString()).toBe("[1,1 -> 1,3]");
      }
    });

    it("accurately adjusts line and column for multi-line LF, CRLF, and CR edits", () => {
      const store = new DecorationStore();
      const [sameLineId, laterLineId, spanningId] = store.deltaDecorations(
        0,
        [],
        [
          { range: new Range(2, 6, 2, 10), options: {} },
          { range: new Range(4, 3, 4, 8), options: {} },
          { range: new Range(2, 2, 4, 5), options: {} },
        ],
      );

      // Multi-line CRLF insert before (2,6) on line 2: inserts 2 lines ending at col 3
      // Edit at (2,4) with "a\r\nb\r\ncc" -> newEnd = (4, 3)
      store.applyEdits([makeChange(2, 4, 2, 4, "a\r\nb\r\ncc")]);
      expect(store.getDecorationRange(sameLineId)?.toString()).toBe(
        "[4,5 -> 4,9]",
      );
      expect(store.getDecorationRange(laterLineId)?.toString()).toBe(
        "[6,3 -> 6,8]",
      );
      expect(store.getDecorationRange(spanningId)?.toString()).toBe(
        "[2,2 -> 6,5]",
      );

      // Multi-line delete joining lines 2..4 back into line 2: (2,4)..(4,3) -> ""
      store.applyEdits([makeChange(2, 4, 4, 3, "")]);
      expect(store.getDecorationRange(sameLineId)?.toString()).toBe(
        "[2,6 -> 2,10]",
      );
      expect(store.getDecorationRange(laterLineId)?.toString()).toBe(
        "[4,3 -> 4,8]",
      );
      expect(store.getDecorationRange(spanningId)?.toString()).toBe(
        "[2,2 -> 4,5]",
      );

      // Standalone CR (\r) and trailing CR (\r at end of string)
      const [crId] = store.deltaDecorations(
        0,
        [],
        [{ range: new Range(1, 5, 1, 8), options: {} }],
      );
      store.applyEdits([makeChange(1, 2, 1, 2, "x\ry\r")]);
      // newEnd = (3, 1); col delta from (1,2) -> (1,5) is +3 -> (3, 4) .. (3, 7)
      expect(store.getDecorationRange(crId)?.toString()).toBe("[3,4 -> 3,7]");
    });

    it("applies multiple batched content changes in sequence (reverse multi-cursor order)", () => {
      const store = new DecorationStore();
      const [topId, bottomId] = store.deltaDecorations(
        0,
        [],
        [
          { range: new Range(1, 5, 1, 9), options: {} },
          { range: new Range(3, 5, 3, 9), options: {} },
        ],
      );

      // Reverse-ordered multi-cursor edits: bottom line first, then top line
      const changed = store.applyEdits([
        makeChange(3, 1, 3, 1, "BB"),
        makeChange(1, 1, 1, 1, "AAA\n"),
      ]);
      expect(changed).toBe(true);
      expect(store.getDecorationRange(topId)?.toString()).toBe("[2,5 -> 2,9]");
      expect(store.getDecorationRange(bottomId)?.toString()).toBe(
        "[4,7 -> 4,11]",
      );
    });
  });
});
