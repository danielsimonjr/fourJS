import { describe, expect, it } from "vitest";

import {
  CancellationTokenSource,
  EndOfLinePreference,
  EndOfLineSequence,
  EventSignal,
  GlyphMarginLane,
  MarkerSeverity,
  MarkerTag,
  OverviewRulerLane,
  Position,
  Range,
  Selection,
  SelectionDirection,
  TrackedRangeStickiness,
  Uri,
} from "../src/editor/types.js";

describe("EventSignal", () => {
  it("subscribes, fires, counts listeners, and unsubscribes idempotently", () => {
    const signal = new EventSignal<number>();
    const received: number[] = [];

    expect(signal.listenerCount).toBe(0);
    const sub = signal.event((v) => received.push(v));
    expect(signal.listenerCount).toBe(1);

    signal.fire(10);
    signal.fire(20);
    expect(received).toEqual([10, 20]);

    sub.dispose();
    sub.dispose(); // idempotent
    expect(signal.listenerCount).toBe(0);

    signal.fire(30);
    expect(received).toEqual([10, 20]);
  });

  it("ignores fire and subscriptions after dispose", () => {
    const signal = new EventSignal<string>();
    const received: string[] = [];
    signal.event((v) => received.push(v));

    signal.dispose();
    signal.dispose(); // idempotent
    expect(signal.listenerCount).toBe(0);

    signal.fire("ignored");
    const lateSub = signal.event((v) => received.push(v));
    lateSub.dispose();
    signal.fire("still-ignored");
    expect(received).toEqual([]);
  });
});

describe("CancellationTokenSource", () => {
  it("notifies listeners on cancel and fires immediately for late listeners", () => {
    const cts = new CancellationTokenSource();
    const { token } = cts;

    expect(token.isCancellationRequested).toBe(false);
    let calls = 0;
    const sub = token.onCancellationRequested(() => {
      calls++;
    });

    cts.cancel();
    cts.cancel(); // idempotent
    expect(token.isCancellationRequested).toBe(true);
    expect(calls).toBe(1);
    sub.dispose();

    // Late listener fires immediately and returns a no-op disposable.
    let lateCalls = 0;
    const lateSub = token.onCancellationRequested(() => {
      lateCalls++;
    });
    expect(lateCalls).toBe(1);
    lateSub.dispose();
  });

  it("supports dispose without cancel and dispose with cancel", () => {
    const cts1 = new CancellationTokenSource();
    let fired1 = false;
    cts1.token.onCancellationRequested(() => {
      fired1 = true;
    });
    cts1.dispose();
    expect(cts1.token.isCancellationRequested).toBe(false);
    expect(fired1).toBe(false);

    const cts2 = new CancellationTokenSource();
    let fired2 = false;
    cts2.token.onCancellationRequested(() => {
      fired2 = true;
    });
    cts2.dispose(true);
    expect(cts2.token.isCancellationRequested).toBe(true);
    expect(fired2).toBe(true);
  });
});

describe("Position", () => {
  it("creates, mutates via with/delta, clones, and formats", () => {
    const pos = new Position(3, 7);
    expect(pos.lineNumber).toBe(3);
    expect(pos.column).toBe(7);
    expect(pos.toString()).toBe("(3,7)");

    // with() returns this when unchanged
    expect(pos.with()).toBe(pos);
    expect(pos.with(3, 7)).toBe(pos);
    expect(pos.with(4).toString()).toBe("(4,7)");
    expect(pos.with(undefined, 2).toString()).toBe("(3,2)");
    expect(pos.with(1, 1).toString()).toBe("(1,1)");

    // delta() clamps to >= 1
    expect(pos.delta()).toBe(pos);
    expect(pos.delta(2, -3).toString()).toBe("(5,4)");
    expect(pos.delta(-10, -20).toString()).toBe("(1,1)");

    const cloned = pos.clone();
    expect(cloned).not.toBe(pos);
    expect(cloned.equals(pos)).toBe(true);
  });

  it("compares and checks equality", () => {
    const a = new Position(2, 5);
    const b = new Position(2, 8);
    const c = new Position(3, 1);

    expect(a.equals(new Position(2, 5))).toBe(true);
    expect(a.equals(b)).toBe(false);
    expect(a.equals(null)).toBe(false);
    expect(a.equals(undefined)).toBe(false);
    expect(Position.equals(null, undefined)).toBe(true);
    expect(Position.equals(null, a)).toBe(false);
    expect(Position.equals(a, null)).toBe(false);

    expect(a.isBefore(b)).toBe(true);
    expect(b.isBefore(a)).toBe(false);
    expect(a.isBefore(a)).toBe(false);
    expect(a.isBefore(c)).toBe(true);
    expect(c.isBefore(a)).toBe(false);

    expect(a.isBeforeOrEqual(b)).toBe(true);
    expect(a.isBeforeOrEqual(a)).toBe(true);
    expect(b.isBeforeOrEqual(a)).toBe(false);
    expect(a.isBeforeOrEqual(c)).toBe(true);
    expect(c.isBeforeOrEqual(a)).toBe(false);

    expect(Position.compare(a, c)).toBeLessThan(0);
    expect(Position.compare(c, a)).toBeGreaterThan(0);
    expect(Position.compare(a, b)).toBeLessThan(0);
    expect(Position.compare(b, a)).toBeGreaterThan(0);
    expect(Position.compare(a, a)).toBe(0);
  });

  it("lifts and validates IPosition values", () => {
    const p = new Position(1, 2);
    expect(Position.lift(p)).toBe(p);
    const lifted = Position.lift({ lineNumber: 4, column: 9 });
    expect(lifted).toBeInstanceOf(Position);
    expect(lifted.equals({ lineNumber: 4, column: 9 })).toBe(true);

    expect(Position.isIPosition(p)).toBe(true);
    expect(Position.isIPosition({ lineNumber: 1, column: 1 })).toBe(true);
    expect(Position.isIPosition(null)).toBe(false);
    expect(Position.isIPosition(undefined)).toBe(false);
    expect(Position.isIPosition("1,1")).toBe(false);
    expect(Position.isIPosition({ lineNumber: 1 })).toBe(false);
    expect(Position.isIPosition({ lineNumber: "1", column: 1 })).toBe(false);
  });
});

describe("Range", () => {
  it("normalizes inverted endpoints and supports basic accessors", () => {
    const normal = new Range(1, 2, 3, 4);
    expect(normal.toString()).toBe("[1,2 -> 3,4]");
    expect(normal.isEmpty()).toBe(false);
    expect(normal.getStartPosition().equals(new Position(1, 2))).toBe(true);
    expect(normal.getEndPosition().equals(new Position(3, 4))).toBe(true);

    const swappedLines = new Range(5, 1, 2, 9);
    expect(swappedLines.toString()).toBe("[2,9 -> 5,1]");

    const swappedCols = new Range(2, 10, 2, 3);
    expect(swappedCols.toString()).toBe("[2,3 -> 2,10]");

    const collapsedStart = normal.collapseToStart();
    expect(collapsedStart.isEmpty()).toBe(true);
    expect(collapsedStart.toString()).toBe("[1,2 -> 1,2]");

    const collapsedEnd = normal.collapseToEnd();
    expect(collapsedEnd.isEmpty()).toBe(true);
    expect(collapsedEnd.toString()).toBe("[3,4 -> 3,4]");

    expect(normal.setEndPosition(6, 1).toString()).toBe("[1,2 -> 6,1]");
    expect(normal.setStartPosition(2, 1).toString()).toBe("[2,1 -> 3,4]");
    expect(normal.clone().equalsRange(normal)).toBe(true);
  });

  it("tests containsPosition, containsRange, and strictContainsRange", () => {
    const r = new Range(2, 5, 4, 10);

    expect(r.containsPosition(new Position(1, 99))).toBe(false);
    expect(r.containsPosition(new Position(5, 1))).toBe(false);
    expect(r.containsPosition(new Position(2, 4))).toBe(false);
    expect(r.containsPosition(new Position(4, 11))).toBe(false);
    expect(r.containsPosition(new Position(2, 5))).toBe(true);
    expect(r.containsPosition(new Position(3, 1))).toBe(true);
    expect(r.containsPosition(new Position(4, 10))).toBe(true);

    expect(r.containsRange(new Range(1, 1, 3, 1))).toBe(false);
    expect(r.containsRange(new Range(3, 1, 5, 1))).toBe(false);
    expect(r.containsRange(new Range(2, 4, 3, 1))).toBe(false);
    expect(r.containsRange(new Range(3, 1, 4, 11))).toBe(false);
    expect(r.containsRange(new Range(2, 5, 4, 10))).toBe(true);
    expect(r.containsRange(new Range(2, 6, 4, 9))).toBe(true);

    expect(r.strictContainsRange(new Range(2, 5, 4, 10))).toBe(false);
    expect(r.strictContainsRange(new Range(1, 1, 5, 1))).toBe(false);
    expect(r.strictContainsRange(new Range(2, 6, 4, 9))).toBe(true);
  });

  it("computes plusRange and intersectRanges", () => {
    const a = new Range(2, 5, 4, 10);
    const b = new Range(1, 3, 3, 8);
    expect(a.plusRange(b).toString()).toBe("[1,3 -> 4,10]");
    expect(b.plusRange(a).toString()).toBe("[1,3 -> 4,10]");

    const sameStartEnd = new Range(2, 2, 4, 15);
    expect(a.plusRange(sameStartEnd).toString()).toBe("[2,2 -> 4,15]");
    expect(sameStartEnd.plusRange(a).toString()).toBe("[2,2 -> 4,15]");

    expect(a.intersectRanges(b)?.toString()).toBe("[2,5 -> 3,8]");
    expect(b.intersectRanges(a)?.toString()).toBe("[2,5 -> 3,8]");
    expect(
      new Range(2, 2, 2, 10).intersectRanges(new Range(2, 5, 2, 8))?.toString(),
    ).toBe("[2,5 -> 2,8]");
    expect(
      new Range(1, 1, 1, 5).intersectRanges(new Range(2, 1, 2, 5)),
    ).toBeNull();
    expect(
      new Range(1, 1, 1, 4).intersectRanges(new Range(1, 5, 1, 9)),
    ).toBeNull();
    expect(
      new Range(1, 1, 1, 5).intersectRanges(new Range(1, 5, 1, 9))?.toString(),
    ).toBe("[1,5 -> 1,5]");
  });

  it("checks equality, intersection predicates, comparisons, and helpers", () => {
    const r1 = new Range(1, 2, 3, 4);
    expect(r1.equalsRange(new Range(1, 2, 3, 4))).toBe(true);
    expect(r1.equalsRange(new Range(1, 2, 3, 5))).toBe(false);
    expect(r1.equalsRange(null)).toBe(false);
    expect(Range.equalsRange(null, undefined)).toBe(true);
    expect(Range.equalsRange(null, r1)).toBe(false);

    // areIntersectingOrTouching
    expect(
      Range.areIntersectingOrTouching(
        new Range(1, 1, 1, 3),
        new Range(2, 1, 2, 3),
      ),
    ).toBe(false);
    expect(
      Range.areIntersectingOrTouching(
        new Range(1, 1, 1, 3),
        new Range(1, 4, 1, 6),
      ),
    ).toBe(false);
    expect(
      Range.areIntersectingOrTouching(
        new Range(2, 1, 2, 3),
        new Range(1, 1, 1, 3),
      ),
    ).toBe(false);
    expect(
      Range.areIntersectingOrTouching(
        new Range(1, 4, 1, 6),
        new Range(1, 1, 1, 3),
      ),
    ).toBe(false);
    expect(
      Range.areIntersectingOrTouching(
        new Range(1, 1, 1, 3),
        new Range(1, 3, 1, 6),
      ),
    ).toBe(true);

    // areIntersecting
    expect(
      Range.areIntersecting(new Range(1, 1, 1, 3), new Range(2, 1, 2, 3)),
    ).toBe(false);
    expect(
      Range.areIntersecting(new Range(1, 1, 1, 3), new Range(1, 3, 1, 6)),
    ).toBe(false);
    expect(
      Range.areIntersecting(new Range(2, 1, 2, 3), new Range(1, 1, 1, 3)),
    ).toBe(false);
    expect(
      Range.areIntersecting(new Range(1, 3, 1, 6), new Range(1, 1, 1, 3)),
    ).toBe(false);
    expect(
      Range.areIntersecting(new Range(1, 1, 1, 4), new Range(1, 3, 1, 6)),
    ).toBe(true);

    // compareRangesUsingStarts
    expect(Range.compareRangesUsingStarts(null, null)).toBe(0);
    expect(Range.compareRangesUsingStarts(null, r1)).toBeLessThan(0);
    expect(Range.compareRangesUsingStarts(r1, null)).toBeGreaterThan(0);
    expect(
      Range.compareRangesUsingStarts(
        new Range(1, 1, 2, 1),
        new Range(2, 1, 2, 1),
      ),
    ).toBeLessThan(0);
    expect(
      Range.compareRangesUsingStarts(
        new Range(1, 1, 2, 1),
        new Range(1, 2, 2, 1),
      ),
    ).toBeLessThan(0);
    expect(
      Range.compareRangesUsingStarts(
        new Range(1, 1, 2, 1),
        new Range(1, 1, 3, 1),
      ),
    ).toBeLessThan(0);
    expect(
      Range.compareRangesUsingStarts(
        new Range(1, 1, 2, 1),
        new Range(1, 1, 2, 2),
      ),
    ).toBeLessThan(0);
    expect(Range.compareRangesUsingStarts(r1, r1)).toBe(0);

    // compareRangesUsingEnds
    expect(
      Range.compareRangesUsingEnds(
        new Range(1, 1, 2, 1),
        new Range(1, 1, 3, 1),
      ),
    ).toBeLessThan(0);
    expect(
      Range.compareRangesUsingEnds(
        new Range(1, 1, 2, 1),
        new Range(1, 1, 2, 2),
      ),
    ).toBeLessThan(0);
    expect(
      Range.compareRangesUsingEnds(
        new Range(1, 1, 3, 1),
        new Range(2, 1, 3, 1),
      ),
    ).toBeLessThan(0);
    expect(
      Range.compareRangesUsingEnds(
        new Range(1, 1, 3, 1),
        new Range(1, 2, 3, 1),
      ),
    ).toBeLessThan(0);
    expect(Range.compareRangesUsingEnds(r1, r1)).toBe(0);

    // spansMultipleLines, fromPositions, lift, isIRange
    expect(Range.spansMultipleLines(new Range(1, 1, 2, 1))).toBe(true);
    expect(Range.spansMultipleLines(new Range(1, 1, 1, 5))).toBe(false);

    expect(Range.fromPositions(new Position(2, 3)).toString()).toBe(
      "[2,3 -> 2,3]",
    );
    expect(
      Range.fromPositions(new Position(2, 3), new Position(4, 5)).toString(),
    ).toBe("[2,3 -> 4,5]");

    expect(Range.lift(r1)).toBe(r1);
    const lifted = Range.lift({
      startLineNumber: 1,
      startColumn: 2,
      endLineNumber: 3,
      endColumn: 4,
    });
    expect(lifted).toBeInstanceOf(Range);
    expect(lifted.equalsRange(r1)).toBe(true);

    expect(Range.isIRange(r1)).toBe(true);
    expect(Range.isIRange(null)).toBe(false);
    expect(Range.isIRange(42)).toBe(false);
    expect(Range.isIRange({ startLineNumber: 1 })).toBe(false);
  });
});

describe("Selection", () => {
  it("preserves direction on LTR and RTL selections", () => {
    const ltr = new Selection(1, 2, 3, 4);
    expect(ltr.getDirection()).toBe(SelectionDirection.LTR);
    expect(ltr.getSelectionStart().equals(new Position(1, 2))).toBe(true);
    expect(ltr.getPosition().equals(new Position(3, 4))).toBe(true);
    expect(ltr.toString()).toBe("[1,2 -> 3,4]");
    expect(ltr.setEndPosition(5, 6).toString()).toBe("[1,2 -> 5,6]");
    expect(ltr.setStartPosition(2, 1).toString()).toBe("[2,1 -> 3,4]");
    expect(ltr.clone().equalsSelection(ltr)).toBe(true);

    const rtl = new Selection(3, 4, 1, 2);
    expect(rtl.getDirection()).toBe(SelectionDirection.RTL);
    expect(rtl.startLineNumber).toBe(1);
    expect(rtl.startColumn).toBe(2);
    expect(rtl.endLineNumber).toBe(3);
    expect(rtl.endColumn).toBe(4);
    expect(rtl.getSelectionStart().equals(new Position(3, 4))).toBe(true);
    expect(rtl.getPosition().equals(new Position(1, 2))).toBe(true);
    expect(rtl.toString()).toBe("[3,4 -> 1,2]");
    expect(rtl.setEndPosition(5, 6).toString()).toBe("[5,6 -> 1,2]");
    expect(rtl.setStartPosition(2, 1).toString()).toBe("[3,4 -> 2,1]");
  });

  it("supports static factories, equality, lift, and type guard", () => {
    const s1 = Selection.fromPositions(new Position(1, 1));
    expect(s1.toString()).toBe("[1,1 -> 1,1]");
    expect(s1.getDirection()).toBe(SelectionDirection.LTR);

    const s2 = Selection.fromPositions(new Position(2, 5), new Position(1, 1));
    expect(s2.getDirection()).toBe(SelectionDirection.RTL);

    const fromLtr = Selection.fromRange(new Range(1, 1, 2, 2));
    expect(fromLtr.getDirection()).toBe(SelectionDirection.LTR);
    expect(fromLtr.toString()).toBe("[1,1 -> 2,2]");

    const fromRtl = Selection.fromRange(
      new Range(1, 1, 2, 2),
      SelectionDirection.RTL,
    );
    expect(fromRtl.getDirection()).toBe(SelectionDirection.RTL);
    expect(fromRtl.toString()).toBe("[2,2 -> 1,1]");

    expect(Selection.selectionsEqual(null, undefined)).toBe(true);
    expect(Selection.selectionsEqual(null, s1)).toBe(false);
    expect(s1.equalsSelection(null)).toBe(false);
    expect(s1.equalsSelection(s2)).toBe(false);

    expect(
      Selection.selectionsArrEqual([s1, s2], [s1.clone(), s2.clone()]),
    ).toBe(true);
    expect(Selection.selectionsArrEqual([s1], [s1, s2])).toBe(false);
    expect(Selection.selectionsArrEqual([s1, s2], [s1, s1])).toBe(false);

    expect(Selection.liftSelection(s1)).toBe(s1);
    const lifted = Selection.liftSelection({
      selectionStartLineNumber: 2,
      selectionStartColumn: 3,
      positionLineNumber: 1,
      positionColumn: 1,
    });
    expect(lifted).toBeInstanceOf(Selection);
    expect(lifted.getDirection()).toBe(SelectionDirection.RTL);

    expect(Selection.isISelection(s1)).toBe(true);
    expect(Selection.isISelection(null)).toBe(false);
    expect(Selection.isISelection("nope")).toBe(false);
    expect(Selection.isISelection({ selectionStartLineNumber: 1 })).toBe(false);
  });
});

describe("Uri", () => {
  it("constructs, serializes, transforms with(), and checks equality", () => {
    const uri = new Uri("https", "example.com", "/docs/api", "v=1", "top");
    expect(uri.toString()).toBe("https://example.com/docs/api?v=1#top");

    const updated = uri.with({ path: "/docs/v2", fragment: "bottom" });
    expect(updated.toString()).toBe("https://example.com/docs/v2?v=1#bottom");
    expect(
      uri
        .with({
          scheme: "http",
          authority: "localhost",
          query: "",
          fragment: "",
        })
        .toString(),
    ).toBe("http://localhost/docs/api");

    expect(uri.equals(uri.with({}))).toBe(true);
    expect(uri.equals(updated)).toBe(false);
    expect(uri.equals(null)).toBe(false);
    expect(uri.equals(undefined)).toBe(false);

    // Authority or file/inmemory with relative path adds leading slash
    expect(new Uri("file", "", "src/index.ts").toString()).toBe(
      "file:///src/index.ts",
    );
    expect(new Uri("inmemory", "model", "1").toString()).toBe(
      "inmemory://model/1",
    );
    // Non-authority scheme without //
    expect(new Uri("untitled", "", "Untitled-1").toString()).toBe(
      "untitled:Untitled-1",
    );
    // Empty scheme
    expect(new Uri("", "", "/plain/path").toString()).toBe("/plain/path");
  });

  it("parses strings, creates file URIs, and constructs from components", () => {
    const parsed = Uri.parse("inmemory://model/main.ts?lang=ts#L10");
    expect(parsed.scheme).toBe("inmemory");
    expect(parsed.authority).toBe("model");
    expect(parsed.path).toBe("/main.ts");
    expect(parsed.query).toBe("lang=ts");
    expect(parsed.fragment).toBe("L10");
    expect(parsed.toString()).toBe("inmemory://model/main.ts?lang=ts#L10");

    const plain = Uri.parse("relative/file.txt");
    expect(plain.scheme).toBe("");
    expect(plain.path).toBe("relative/file.txt");

    const winFile = Uri.file("C:\\projects\\app\\main.ts");
    expect(winFile.toString()).toBe("file:///C:/projects/app/main.ts");

    const unixFile = Uri.file("/usr/local/bin/app");
    expect(unixFile.toString()).toBe("file:///usr/local/bin/app");

    const fromMinimal = Uri.from({ scheme: "untitled" });
    expect(fromMinimal.scheme).toBe("untitled");
    expect(fromMinimal.path).toBe("");

    const fromFull = Uri.from({
      scheme: "file",
      authority: "host",
      path: "/a.ts",
      query: "q=1",
      fragment: "f",
    });
    expect(fromFull.toString()).toBe("file://host/a.ts?q=1#f");
  });
});

describe("Editor enums", () => {
  it("exposes expected numeric values for Monaco parity", () => {
    expect(SelectionDirection.LTR).toBe(0);
    expect(SelectionDirection.RTL).toBe(1);

    expect(EndOfLineSequence.LF).toBe(0);
    expect(EndOfLineSequence.CRLF).toBe(1);

    expect(EndOfLinePreference.TextDefined).toBe(0);
    expect(EndOfLinePreference.LF).toBe(1);
    expect(EndOfLinePreference.CRLF).toBe(2);

    expect(TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges).toBe(0);
    expect(TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges).toBe(1);
    expect(TrackedRangeStickiness.GrowsOnlyWhenTypingBefore).toBe(2);
    expect(TrackedRangeStickiness.GrowsOnlyWhenTypingAfter).toBe(3);

    expect(OverviewRulerLane.Left).toBe(1);
    expect(OverviewRulerLane.Center).toBe(2);
    expect(OverviewRulerLane.Right).toBe(4);
    expect(OverviewRulerLane.Full).toBe(7);

    expect(GlyphMarginLane.Left).toBe(1);
    expect(GlyphMarginLane.Center).toBe(2);
    expect(GlyphMarginLane.Right).toBe(3);

    expect(MarkerSeverity.Hint).toBe(1);
    expect(MarkerSeverity.Info).toBe(2);
    expect(MarkerSeverity.Warning).toBe(4);
    expect(MarkerSeverity.Error).toBe(8);

    expect(MarkerTag.Unnecessary).toBe(1);
    expect(MarkerTag.Deprecated).toBe(2);
  });
});
