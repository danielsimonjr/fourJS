import { describe, expect, it } from "vitest";
import {
  DEFAULT_FIND_MATCH_LIMIT,
  FIND_CURRENT_MATCH_CLASS_NAME,
  FIND_MATCH_CLASS_NAME,
  FindController,
  expandRegexReplacement,
  preserveCaseReplace,
  type FindState,
  type FindStateSnapshot,
} from "../src/editor/index.js";
import { TextModel } from "../src/editor/index.js";
import {
  EndOfLineSequence,
  OverviewRulerLane,
  Range,
  Selection,
  SelectionDirection,
  type FindMatch,
} from "../src/editor/index.js";

function makeMatch(groups: readonly string[] | null): FindMatch {
  return {
    range: new Range(1, 1, 1, 5),
    matches: groups,
  };
}

describe("preserveCaseReplace", () => {
  it("preserves UPPER, lower, and TitleCase patterns", () => {
    expect(preserveCaseReplace("FOO", "bar")).toBe("BAR");
    expect(preserveCaseReplace("FOO_BAR", "bazQux")).toBe("BAZQUX");
    expect(preserveCaseReplace("A", "hello")).toBe("HELLO");

    expect(preserveCaseReplace("foo", "BAR")).toBe("bar");
    expect(preserveCaseReplace("foo_123", "BazQux")).toBe("bazqux");

    expect(preserveCaseReplace("Foo", "helloWorld")).toBe("Helloworld");
    expect(preserveCaseReplace("Foo_bar", "BAZ_QUX")).toBe("Baz_qux");
  });

  it("returns replacement unchanged for empty, uncased, or mixed-case originals", () => {
    expect(preserveCaseReplace("", "Bar")).toBe("Bar");
    expect(preserveCaseReplace("FOO", "")).toBe("");
    expect(preserveCaseReplace("1234", "HelloWorld")).toBe("HelloWorld");
    expect(preserveCaseReplace("---", "HelloWorld")).toBe("HelloWorld");
    expect(preserveCaseReplace("camelCase", "MixedRep")).toBe("MixedRep");
    expect(preserveCaseReplace("PascalCase", "MixedRep")).toBe("MixedRep");
    expect(preserveCaseReplace("fOO", "MixedRep")).toBe("MixedRep");
    expect(preserveCaseReplace("FOo", "MixedRep")).toBe("MixedRep");
    expect(preserveCaseReplace("_Foo", "MixedRep")).toBe("MixedRep");
  });
});

describe("expandRegexReplacement", () => {
  it("expands $$, $&, $0, single-digit and double-digit capture groups", () => {
    const groups = [
      "full",
      "g1",
      "g2",
      "g3",
      "g4",
      "g5",
      "g6",
      "g7",
      "g8",
      "g9",
      "g10",
      "g11",
      "g12",
    ];
    const match = makeMatch(groups);

    expect(expandRegexReplacement("$$", match, "\n")).toBe("$");
    expect(expandRegexReplacement("$$1 $$&", match, "\n")).toBe("$1 $&");
    expect(expandRegexReplacement("$&|$0", match, "\n")).toBe("full|full");
    expect(expandRegexReplacement("$2-$1", match, "\n")).toBe("g2-g1");
    expect(expandRegexReplacement("$10/$12/$123", match, "\n")).toBe(
      "g10/g12/g123",
    );
    expect(expandRegexReplacement("$99", match, "\n")).toBe("");
  });

  it("expands backslash escape sequences and preserves unknown escapes or literal $", () => {
    const match = makeMatch(["abc", "a"]);

    expect(expandRegexReplacement("$1\\n$1\\t\\r\\\\", match, "\n")).toBe(
      "a\na\t\r\\",
    );
    expect(expandRegexReplacement("line1\\nline2", match, "\r\n")).toBe(
      "line1\r\nline2",
    );
    expect(expandRegexReplacement("\\x $foo $ trailing\\", match, "\n")).toBe(
      "\\x $foo $ trailing\\",
    );
  });

  it("handles matches with null capture groups cleanly", () => {
    const match = makeMatch(null);
    expect(expandRegexReplacement("[$&][$0][$1]", match, "\n")).toBe("[][][]");
  });
});

describe("FindController", () => {
  describe("plain search, case matching, whole word, and wordSeparators", () => {
    it("initializes with default state and performs case-insensitive and case-sensitive search", () => {
      const model = new TextModel("Foo foo FOO foobar");
      const ctrl = new FindController(model);

      const initial: FindState = ctrl.getState();
      expect(initial.searchString).toBe("");
      expect(initial.replaceString).toBe("");
      expect(initial.isRegex).toBe(false);
      expect(initial.matchCase).toBe(false);
      expect(initial.wholeWord).toBe(false);
      expect(initial.preserveCase).toBe(false);
      expect(initial.searchScope).toBeNull();
      expect(initial.loop).toBe(true);
      expect(initial.matchLimit).toBe(DEFAULT_FIND_MATCH_LIMIT);
      expect(initial.isRevealed).toBe(false);
      expect(initial.isReplaceRevealed).toBe(false);
      expect(initial.matches).toEqual([]);
      expect(initial.currentMatchIndex).toBe(-1);
      expect(initial.totalMatches).toBe(0);
      expect(initial.regexError).toBeNull();

      ctrl.open("foo");
      expect(ctrl.getState().totalMatches).toBe(4);
      expect(ctrl.getState().currentMatchIndex).toBe(0);
      expect(ctrl.findMatches()).toHaveLength(4);

      const caseSensitive = ctrl.updateState({ matchCase: true });
      expect(caseSensitive.totalMatches).toBe(2);
      expect(caseSensitive.matches[0].range).toEqual(new Range(1, 5, 1, 8));
      expect(caseSensitive.matches[1].range).toEqual(new Range(1, 13, 1, 16));

      ctrl.dispose();
    });

    it("supports whole-word matching and dynamic wordSeparators updates", () => {
      const model = new TextModel("foo foo_bar foo-bar (foo) foobar");
      const ctrl = new FindController(model);

      ctrl.open("foo");
      const whole = ctrl.updateState({ wholeWord: true });
      // Under default separators, '_' is a word char while '-' and '(' are separators.
      expect(whole.totalMatches).toBe(3);
      expect(whole.matches.map((m) => m.range.toString())).toEqual([
        "[1,1 -> 1,4]",
        "[1,13 -> 1,16]",
        "[1,22 -> 1,25]",
      ]);

      // Adding '_' as a word separator makes foo_bar match whole-word "foo".
      const events: FindStateSnapshot[] = [];
      const sub = ctrl.onDidChangeFindState((s) => events.push(s));
      ctrl.setWordSeparators("_-()");
      expect(ctrl.getState().totalMatches).toBe(4);
      expect(events).toHaveLength(1);

      // Same separators is a no-op.
      ctrl.setWordSeparators("_-()");
      expect(events).toHaveLength(1);

      // When wholeWord is off, changing separators does not emit.
      ctrl.updateState({ wholeWord: false });
      events.length = 0;
      ctrl.setWordSeparators(" ");
      expect(events).toHaveLength(0);

      sub.dispose();
      ctrl.dispose();
    });

    it("clears matches and decorations when searchString becomes empty", () => {
      const model = new TextModel("alpha beta alpha");
      const ctrl = new FindController(model);

      ctrl.open("alpha");
      expect(ctrl.getState().totalMatches).toBe(2);
      expect(model.getAllDecorations()).toHaveLength(2);

      ctrl.updateState({ searchString: "" });
      expect(ctrl.getState().totalMatches).toBe(0);
      expect(ctrl.getState().currentMatchIndex).toBe(-1);
      expect(model.getAllDecorations()).toHaveLength(0);

      ctrl.dispose();
    });
  });

  describe("regex search and invalid regex handling", () => {
    it("matches regex patterns with capture groups and flags", () => {
      const model = new TextModel("const x = 10;\nlet Y = 20;\nvar z = 30;");
      const ctrl = new FindController(model);

      const state = ctrl.updateState({
        searchString: "^(const|let)\\s+([a-z]+)\\s*=\\s*(\\d+);",
        isRegex: true,
        matchCase: false,
      });

      expect(state.regexError).toBeNull();
      expect(state.totalMatches).toBe(2);
      expect(state.matches[0].matches).toEqual([
        "const x = 10;",
        "const",
        "x",
        "10",
      ]);
      expect(state.matches[1].matches).toEqual([
        "let Y = 20;",
        "let",
        "Y",
        "20",
      ]);

      const sensitive = ctrl.updateState({ matchCase: true });
      expect(sensitive.totalMatches).toBe(1);
      expect(sensitive.matches[0].matches?.[2]).toBe("x");

      ctrl.dispose();
    });

    it("records regexError safely on invalid patterns and recovers on fix", () => {
      const model = new TextModel("hello (world)");
      const ctrl = new FindController(model);

      ctrl.open("hello");
      expect(model.getAllDecorations()).toHaveLength(1);

      const bad = ctrl.updateState({
        searchString: "(unclosed",
        isRegex: true,
      });
      expect(bad.regexError).not.toBeNull();
      expect(bad.regexError!.length).toBeGreaterThan(0);
      expect(bad.totalMatches).toBe(0);
      expect(bad.currentMatchIndex).toBe(-1);
      expect(model.getAllDecorations()).toHaveLength(0);

      // External edits while regex is invalid stay safe.
      model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "prefix " }]);
      expect(ctrl.getState().regexError).not.toBeNull();
      expect(ctrl.getState().totalMatches).toBe(0);

      // Fixing regex clears regexError and restores matches.
      const fixed = ctrl.updateState({ searchString: "\\(world\\)" });
      expect(fixed.regexError).toBeNull();
      expect(fixed.totalMatches).toBe(1);
      expect(model.getAllDecorations()).toHaveLength(1);

      ctrl.dispose();
    });
  });

  describe("searchScope and matchLimit", () => {
    it("restricts search to single and multiple ranges and deduplicates overlapping scopes", () => {
      const model = new TextModel(
        "foo one\nfoo two\nfoo three\nfoo four\nfoo five",
      );
      const ctrl = new FindController(model);

      // Single-range scope via open()
      ctrl.open("foo", false, [new Range(2, 1, 3, 10)]);
      expect(ctrl.getState().totalMatches).toBe(2);
      expect(
        ctrl.getState().matches.map((m) => m.range.startLineNumber),
      ).toEqual([2, 3]);

      // Multi-range scope with overlapping ranges deduplicated
      const multi = ctrl.updateState({
        searchScope: [
          new Range(1, 1, 2, 8),
          new Range(2, 1, 2, 8),
          new Range(5, 1, 5, 9),
        ],
      });
      expect(multi.totalMatches).toBe(3);
      expect(multi.matches.map((m) => m.range.startLineNumber)).toEqual([
        1, 2, 5,
      ]);

      // Multi-range scope with <= 1 match total
      const singleHit = ctrl.updateState({
        searchScope: [new Range(1, 1, 1, 8), new Range(2, 5, 2, 8)],
      });
      expect(singleHit.totalMatches).toBe(1);

      // Same scope triggers no state change
      const events: FindStateSnapshot[] = [];
      const sub = ctrl.onDidChangeFindState((s) => events.push(s));
      ctrl.updateState({
        searchScope: [new Range(1, 1, 1, 8), new Range(2, 5, 2, 8)],
      });
      expect(events).toHaveLength(0);

      // Different range in same-length scope triggers refresh
      ctrl.updateState({
        searchScope: [new Range(1, 1, 1, 8), new Range(4, 1, 4, 9)],
      });
      expect(events).toHaveLength(1);
      expect(ctrl.getState().totalMatches).toBe(2);

      // Clearing scope to null searches entire model
      ctrl.updateState({ searchScope: null });
      expect(ctrl.getState().searchScope).toBeNull();
      expect(ctrl.getState().totalMatches).toBe(5);

      // Passing searchScope: null via open()
      ctrl.open("foo", false, [new Range(1, 1, 1, 8)]);
      expect(ctrl.getState().totalMatches).toBe(1);
      ctrl.open("foo", false, null);
      expect(ctrl.getState().totalMatches).toBe(5);

      sub.dispose();
      ctrl.dispose();
    });

    it("enforces matchLimit from options and updateState", () => {
      const model = new TextModel("a a a a a a");
      const ctrl = new FindController(model, { matchLimit: 3 });

      ctrl.open("a");
      expect(ctrl.getState().matchLimit).toBe(3);
      expect(ctrl.getState().totalMatches).toBe(3);

      ctrl.updateState({ matchLimit: 5 });
      expect(ctrl.getState().totalMatches).toBe(5);

      // Non-finite matchLimit keeps existing limit
      ctrl.updateState({ matchLimit: Number.NaN });
      expect(ctrl.getState().matchLimit).toBe(5);

      // Zero matchLimit yields zero matches
      ctrl.updateState({ matchLimit: 0 });
      expect(ctrl.getState().totalMatches).toBe(0);
      expect(ctrl.getState().currentMatchIndex).toBe(-1);

      ctrl.dispose();
    });
  });

  describe("findNext and findPrevious navigation", () => {
    it("steps sequentially and wraps around when loop is true", () => {
      const model = new TextModel("foo bar foo baz foo");
      const ctrl = new FindController(model, { loop: true });

      expect(ctrl.findNext()).toBeNull();
      expect(ctrl.findPrevious()).toBeNull();

      ctrl.open("foo");
      expect(ctrl.getState().currentMatchIndex).toBe(0);

      const m1 = ctrl.findNext();
      expect(m1?.range).toEqual(new Range(1, 9, 1, 12));
      expect(ctrl.getState().currentMatchIndex).toBe(1);

      const m2 = ctrl.findNext();
      expect(m2?.range).toEqual(new Range(1, 17, 1, 20));
      expect(ctrl.getState().currentMatchIndex).toBe(2);

      // Wrap forward to 0
      const wrappedFwd = ctrl.findNext();
      expect(wrappedFwd?.range).toEqual(new Range(1, 1, 1, 4));
      expect(ctrl.getState().currentMatchIndex).toBe(0);

      // Wrap backward to 2
      const wrappedBack = ctrl.findPrevious();
      expect(wrappedBack?.range).toEqual(new Range(1, 17, 1, 20));
      expect(ctrl.getState().currentMatchIndex).toBe(2);

      const prev1 = ctrl.findPrevious();
      expect(prev1?.range).toEqual(new Range(1, 9, 1, 12));
      expect(ctrl.getState().currentMatchIndex).toBe(1);

      ctrl.dispose();
    });

    it("stops at boundaries without wrapping when loop is false", () => {
      const model = new TextModel("foo bar foo");
      const ctrl = new FindController(model, { loop: false });

      ctrl.open("foo");
      expect(ctrl.getState().currentMatchIndex).toBe(0);
      expect(ctrl.findPrevious()).toBeNull();
      expect(ctrl.getState().currentMatchIndex).toBe(0);

      expect(ctrl.findNext()?.range).toEqual(new Range(1, 9, 1, 12));
      expect(ctrl.findNext()).toBeNull();
      expect(ctrl.getState().currentMatchIndex).toBe(1);

      // Position-based beyond bounds returns null when loop is false
      expect(ctrl.findNext({ lineNumber: 1, column: 12 })).toBeNull();
      expect(ctrl.findPrevious({ lineNumber: 1, column: 1 })).toBeNull();

      // Enabling loop via updateState enables wrapping
      ctrl.updateState({ loop: true });
      expect(ctrl.findNext({ lineNumber: 1, column: 12 })?.range).toEqual(
        new Range(1, 1, 1, 4),
      );
      expect(ctrl.findPrevious({ lineNumber: 1, column: 1 })?.range).toEqual(
        new Range(1, 9, 1, 12),
      );

      ctrl.dispose();
    });

    it("navigates from explicit cursor positions", () => {
      const model = new TextModel("foo bar foo baz foo");
      const ctrl = new FindController(model);
      ctrl.open("foo");

      expect(ctrl.findNext({ lineNumber: 1, column: 5 })?.range).toEqual(
        new Range(1, 9, 1, 12),
      );
      expect(ctrl.findNext({ lineNumber: 1, column: 17 })?.range).toEqual(
        new Range(1, 17, 1, 20),
      );
      expect(ctrl.findPrevious({ lineNumber: 1, column: 15 })?.range).toEqual(
        new Range(1, 9, 1, 12),
      );
      expect(ctrl.findPrevious({ lineNumber: 1, column: 4 })?.range).toEqual(
        new Range(1, 1, 1, 4),
      );

      ctrl.dispose();
    });
  });

  describe("replace", () => {
    it("replaces active match sequentially, advances to next, and supports undo", () => {
      const model = new TextModel("foo bar foo baz foo");
      const ctrl = new FindController(model);

      expect(ctrl.replace()).toBeNull();

      ctrl.open("foo", true);
      ctrl.updateState({ replaceString: "qux" });

      const next1 = ctrl.replace();
      expect(model.getValue()).toBe("qux bar foo baz foo");
      expect(next1?.range).toEqual(new Range(1, 9, 1, 12));
      expect(ctrl.getState().totalMatches).toBe(2);
      expect(ctrl.getState().currentMatchIndex).toBe(0);

      const next2 = ctrl.replace();
      expect(model.getValue()).toBe("qux bar qux baz foo");
      expect(next2?.range).toEqual(new Range(1, 17, 1, 20));

      const next3 = ctrl.replace();
      expect(model.getValue()).toBe("qux bar qux baz qux");
      expect(next3).toBeNull();
      expect(ctrl.getState().totalMatches).toBe(0);
      expect(ctrl.getState().currentMatchIndex).toBe(-1);

      // Each single replace is an individual undo step
      model.undo();
      expect(model.getValue()).toBe("qux bar qux baz foo");
      expect(ctrl.getState().totalMatches).toBe(1);

      ctrl.dispose();
    });

    it("supports cursorPosition targeting, wrap behavior, and -1 active index recovery", () => {
      const model = new TextModel("foo bar foo baz foo!");
      const ctrl = new FindController(model, { loop: false });
      ctrl.open("foo", true);
      ctrl.updateState({ replaceString: "X" });

      // Cursor inside second match replaces second match
      const afterMid = ctrl.replace({ lineNumber: 1, column: 10 });
      expect(model.getValue()).toBe("foo bar X baz foo!");
      expect(afterMid?.range).toEqual(new Range(1, 15, 1, 18));

      // Cursor strictly past last match with loop: false returns null and makes no edit
      expect(ctrl.replace({ lineNumber: 1, column: 19 })).toBeNull();
      expect(model.getValue()).toBe("foo bar X baz foo!");

      // Cursor before last match (between matches) replaces the last match -> returns null (no loop) and sets currentMatchIndex = -1
      const afterLast = ctrl.replace({ lineNumber: 1, column: 12 });
      expect(model.getValue()).toBe("foo bar X baz X!");
      expect(afterLast).toBeNull();
      expect(ctrl.getState().currentMatchIndex).toBe(-1);
      expect(ctrl.getState().totalMatches).toBe(1);

      // Stepping from -1 works for findNext, findPrevious, and replace
      expect(ctrl.findPrevious()?.range).toEqual(new Range(1, 1, 1, 4));

      // Reset to -1 by replacing last match again on fresh text
      model.setValue("foo foo");
      ctrl.findNext(); // index 1
      expect(ctrl.replace()).toBeNull();
      expect(ctrl.getState().currentMatchIndex).toBe(-1);
      expect(ctrl.findNext()?.range).toEqual(new Range(1, 1, 1, 4));

      model.setValue("foo foo");
      ctrl.findNext(); // index 1
      expect(ctrl.replace()).toBeNull();
      expect(ctrl.getState().currentMatchIndex).toBe(-1);
      // replace() with no cursorPosition when currentMatchIndex === -1 falls back to index 0
      expect(ctrl.replace()).toBeNull();
      expect(model.getValue()).toBe("X X");

      ctrl.dispose();
    });

    it("supports regex capture expansion and preserveCase on LF and CRLF models", () => {
      const model = new TextModel(
        "item_1 = Foo\r\nitem_2 = FOO\r\nitem_3 = foo\r\nitem_4 = fOo",
        "plaintext",
        undefined,
        { defaultEOL: EndOfLineSequence.CRLF },
      );
      const ctrl = new FindController(model);

      // Regex capture group replacement with \n (uses model's CRLF), \t, $$
      ctrl.open("item_(\\d+) = (\\w+)", true);
      ctrl.updateState({
        isRegex: true,
        replaceString: "$$$1:\\t$2\\n// ok",
      });
      ctrl.replace();
      expect(model.getLineContent(1)).toBe("$1:\tFoo");
      expect(model.getLineContent(2)).toBe("// ok");

      // Preserve case in plain mode
      const model2 = new TextModel("FOO foo Foo camelFoo");
      const ctrl2 = new FindController(model2);
      ctrl2.open("foo", true);
      ctrl2.updateState({ replaceString: "barBaz", preserveCase: true });

      ctrl2.replace();
      ctrl2.replace();
      ctrl2.replace();
      ctrl2.replace();
      expect(model2.getValue()).toBe("BARBAZ barbaz Barbaz camelBarbaz");

      // Preserve case combined with regex mode
      const model3 = new TextModel("CAT dog Bird");
      const ctrl3 = new FindController(model3);
      ctrl3.open("(cat|dog|bird)", true);
      ctrl3.updateState({
        isRegex: true,
        preserveCase: true,
        replaceString: "$1_pet",
      });
      ctrl3.replace();
      ctrl3.replace();
      ctrl3.replace();
      expect(model3.getValue()).toBe("CAT_PET dog_pet Bird_pet");

      ctrl.dispose();
      ctrl2.dispose();
      ctrl3.dispose();
    });

    it("targets the match beginning at the cursor when matches touch", () => {
      const model = new TextModel("aaa");
      const ctrl = new FindController(model);
      ctrl.open("a", true);
      ctrl.updateState({ replaceString: "X" });
      ctrl.replace({ lineNumber: 1, column: 2 });
      expect(model.getValue()).toBe("aXa");
      ctrl.dispose();
      model.dispose();
    });

    it("moves past zero-width matches after inserting nonempty text", () => {
      const model = new TextModel("ab");
      const ctrl = new FindController(model, { loop: false });
      ctrl.open("(?=[ab])", true);
      ctrl.updateState({ isRegex: true, replaceString: "!" });
      expect(ctrl.replace()?.range).toEqual(new Range(1, 3, 1, 3));
      expect(ctrl.replace()).toBeNull();
      expect(model.getValue()).toBe("!a!b");
      ctrl.dispose();
      model.dispose();
    });

    it("does not loop infinitely when replacement contains the search string or on empty regex matches", () => {
      const model = new TextModel("foo bar foo");
      const ctrl = new FindController(model);

      ctrl.open("foo", true);
      ctrl.updateState({ replaceString: "foo2" });

      const next = ctrl.replace();
      expect(model.getValue()).toBe("foo2 bar foo");
      expect(next?.range).toEqual(new Range(1, 10, 1, 13));

      // Zero-length regex match replaced with empty string advances strictly forward
      const model2 = new TextModel("a\nb\nc");
      const ctrl2 = new FindController(model2);
      ctrl2.open("^", true);
      ctrl2.updateState({ isRegex: true, replaceString: "" });

      const nextLine = ctrl2.replace();
      expect(nextLine?.range).toEqual(new Range(2, 1, 2, 1));

      ctrl.dispose();
      ctrl2.dispose();
    });

    it("adjusts searchScope during single replace and respects readOnly", () => {
      const model = new TextModel("foo foo\nfoo foo");
      const ctrl = new FindController(model, { readOnly: true });

      ctrl.open("foo", true, [new Range(1, 1, 1, 8)]);
      ctrl.updateState({ replaceString: "longword" });

      // Blocked when readOnly is true
      expect(ctrl.replace()).toBeNull();
      expect(model.getValue()).toBe("foo foo\nfoo foo");

      ctrl.setReadOnly(false);
      const next = ctrl.replace();
      expect(model.getValue()).toBe("longword foo\nfoo foo");
      // Second "foo" on line 1 is still inside expanded searchScope!
      expect(next?.range).toEqual(new Range(1, 10, 1, 13));
      expect(ctrl.getState().totalMatches).toBe(1);

      ctrl.dispose();
    });
  });

  describe("replaceAll", () => {
    it("replaces all matches atomically so a single undo reverts everything", () => {
      const model = new TextModel("alpha beta alpha gamma alpha");
      const ctrl = new FindController(model);

      expect(ctrl.replaceAll()).toBe(0);

      ctrl.open("alpha", true);
      ctrl.updateState({ replaceString: "omega" });

      const count = ctrl.replaceAll();
      expect(count).toBe(3);
      expect(model.getValue()).toBe("omega beta omega gamma omega");
      expect(ctrl.getState().totalMatches).toBe(0);
      expect(ctrl.getState().currentMatchIndex).toBe(-1);
      expect(model.getAllDecorations()).toHaveLength(0);

      // Single undo reverts all 3 replacements in one step
      model.undo();
      expect(model.getValue()).toBe("alpha beta alpha gamma alpha");
      expect(ctrl.getState().totalMatches).toBe(3);
      expect(model.getAllDecorations()).toHaveLength(3);

      // Single redo reapplies all 3 replacements
      model.redo();
      expect(model.getValue()).toBe("omega beta omega gamma omega");
      expect(ctrl.getState().totalMatches).toBe(0);

      ctrl.dispose();
    });

    it("supports regex capture groups, preserveCase, searchScope, remaining matches, and readOnly", () => {
      const model = new TextModel("FOO=1\nfoo=2\nFoo=3\noutside foo=4");
      const ctrl = new FindController(model);

      ctrl.open("(foo)=(\\d+)", true, [new Range(1, 1, 3, 6)]);
      ctrl.updateState({
        isRegex: true,
        preserveCase: true,
        replaceString: "$1:$2",
      });

      ctrl.setReadOnly(true);
      expect(ctrl.replaceAll()).toBe(0);

      ctrl.setReadOnly(false);
      const replaced = ctrl.replaceAll();
      expect(replaced).toBe(3);
      expect(model.getValue()).toBe("FOO:1\nfoo:2\nFoo:3\noutside foo=4");

      // Replacement that still matches search query keeps currentMatchIndex = 0
      const model2 = new TextModel("a b a");
      const ctrl2 = new FindController(model2);
      ctrl2.open("a", true);
      ctrl2.updateState({ replaceString: "aa" });
      expect(ctrl2.replaceAll()).toBe(2);
      expect(model2.getValue()).toBe("aa b aa");
      expect(ctrl2.getState().totalMatches).toBe(4);
      expect(ctrl2.getState().currentMatchIndex).toBe(0);

      ctrl.dispose();
      ctrl2.dispose();
    });
  });

  describe("selectAllMatches", () => {
    it("returns LTR Selections for all active matches", () => {
      const model = new TextModel("one two one\nthree one");
      const ctrl = new FindController(model);

      expect(ctrl.selectAllMatches()).toEqual([]);

      ctrl.open("one");
      const selections = ctrl.selectAllMatches();
      expect(selections).toHaveLength(3);
      expect(selections[0]).toEqual(new Selection(1, 1, 1, 4));
      expect(selections[1]).toEqual(new Selection(1, 9, 1, 12));
      expect(selections[2]).toEqual(new Selection(2, 7, 2, 10));
      expect(selections[0].getDirection()).toBe(SelectionDirection.LTR);

      ctrl.dispose();
    });
  });

  describe("highlight decorations, open/close lifecycle, and live refresh", () => {
    it("updates match & current-match decorations with overview ruler and minimap marks", () => {
      const model = new TextModel("cat dog cat bird cat");
      const ctrl = new FindController(model, { ownerId: 42 });

      ctrl.open("cat", true);
      expect(ctrl.getState().isRevealed).toBe(true);
      expect(ctrl.getState().isReplaceRevealed).toBe(true);

      let decs = model.getAllDecorations(42);
      expect(decs).toHaveLength(3);
      expect(decs[0].ownerId).toBe(42);
      expect(decs[0].options.className).toBe(FIND_CURRENT_MATCH_CLASS_NAME);
      expect(decs[1].options.className).toBe(FIND_MATCH_CLASS_NAME);
      expect(decs[2].options.className).toBe(FIND_MATCH_CLASS_NAME);
      expect(decs[0].options.overviewRuler?.position).toBe(
        OverviewRulerLane.Center,
      );
      expect(decs[0].options.minimap?.color).toBeTruthy();
      expect(decs[1].options.overviewRuler?.position).toBe(
        OverviewRulerLane.Center,
      );
      expect(decs[1].options.minimap?.color).toBeTruthy();

      // Navigating updates the current-match decoration
      ctrl.findNext();
      decs = model.getAllDecorations(42);
      expect(decs[0].options.className).toBe(FIND_MATCH_CLASS_NAME);
      expect(decs[1].options.className).toBe(FIND_CURRENT_MATCH_CLASS_NAME);
      expect(decs[2].options.className).toBe(FIND_MATCH_CLASS_NAME);

      // Closing clears decorations and hides widget flags
      const events: FindStateSnapshot[] = [];
      const sub = ctrl.onDidChangeFindState((s) => events.push(s));
      ctrl.close();
      expect(ctrl.getState().isRevealed).toBe(false);
      expect(ctrl.getState().isReplaceRevealed).toBe(false);
      expect(model.getAllDecorations(42)).toHaveLength(0);
      expect(events).toHaveLength(1);

      // Second close is a no-op
      ctrl.close();
      expect(events).toHaveLength(1);

      // Re-opening without initialSearch restores search and preserves currentMatchIndex
      ctrl.open();
      expect(ctrl.getState().isRevealed).toBe(true);
      expect(ctrl.getState().currentMatchIndex).toBe(1);
      expect(model.getAllDecorations(42)).toHaveLength(3);

      // Toggling visibility via updateState
      ctrl.updateState({ isRevealed: false, isReplaceRevealed: true });
      expect(model.getAllDecorations(42)).toHaveLength(0);
      expect(ctrl.getState().isReplaceRevealed).toBe(true);

      // Identical updateState emits no event
      events.length = 0;
      ctrl.updateState({ isRevealed: false, isReplaceRevealed: true });
      expect(events).toHaveLength(0);

      sub.dispose();
      ctrl.dispose();
    });

    it("refreshes live on external edits, tracks active match, and adjusts scopes", () => {
      const model = new TextModel("alpha\nbeta\nalpha\ngamma\nalpha");
      const ctrl = new FindController(model);
      const events: FindStateSnapshot[] = [];
      const sub = ctrl.onDidChangeFindState((s) => events.push(s));

      // Edit when searchString is empty does not fire find state change
      model.applyEdits([{ range: new Range(2, 5, 2, 5), text: "!" }]);
      expect(events).toHaveLength(0);

      ctrl.open("alpha");
      ctrl.findNext(); // line 3
      expect(ctrl.getState().currentMatchIndex).toBe(1);

      // External edit inserts another "alpha" on line 1 -> preserves exact match on line 3 (now index 2)
      model.applyEdits([{ range: new Range(1, 6, 1, 6), text: " alpha" }]);
      expect(ctrl.getState().totalMatches).toBe(4);
      expect(ctrl.getState().currentMatchIndex).toBe(2);
      expect(ctrl.getState().matches[2].range).toEqual(new Range(3, 1, 3, 6));

      // External edit deletes active match on line 3 -> moves forward to line 5 (index 2)
      model.applyEdits([{ range: new Range(3, 1, 3, 6), text: "" }]);
      expect(ctrl.getState().totalMatches).toBe(3);
      expect(ctrl.getState().currentMatchIndex).toBe(2);
      expect(ctrl.getState().matches[2].range).toEqual(new Range(5, 1, 5, 6));

      // External edit deletes last match on line 5 -> clamps to new last match (index 1)
      model.applyEdits([{ range: new Range(5, 1, 5, 6), text: "" }]);
      expect(ctrl.getState().totalMatches).toBe(2);
      expect(ctrl.getState().currentMatchIndex).toBe(1);

      // External edit while closed updates matches without re-adding decorations
      ctrl.close();
      model.applyEdits([{ range: new Range(4, 1, 4, 1), text: "alpha " }]);
      expect(ctrl.getState().totalMatches).toBe(3);
      expect(model.getAllDecorations()).toHaveLength(0);

      sub.dispose();
      ctrl.dispose();
    });

    it("adjusts searchScope accurately across before/after/inside/enclosing/multiline/flush external edits", () => {
      const model = new TextModel("line1\nfoo bar foo\nline3");
      const ctrl = new FindController(model);
      ctrl.open("foo", false, [new Range(2, 1, 2, 12)]);
      expect(ctrl.getState().totalMatches).toBe(2);

      // 1. Insert line before scope (LF) -> shifts scope down to line 3
      model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "new\n" }]);
      expect(ctrl.getState().searchScope?.[0]).toEqual(new Range(3, 1, 3, 12));
      expect(ctrl.getState().totalMatches).toBe(2);

      // 2. Edit strictly after scope -> scope unchanged
      model.applyEdits([{ range: new Range(4, 1, 4, 1), text: "foo " }]);
      expect(ctrl.getState().searchScope?.[0]).toEqual(new Range(3, 1, 3, 12));
      expect(ctrl.getState().totalMatches).toBe(2);

      // 3. Edit same-line before scope start -> shifts start & end columns
      ctrl.updateState({ searchScope: [new Range(3, 5, 3, 12)] });
      model.applyEdits([{ range: new Range(3, 1, 3, 4), text: "x" }]);
      expect(ctrl.getState().searchScope?.[0]).toEqual(new Range(3, 3, 3, 10));

      // 4. Delete inside scope (empty replacement text branch)
      model.applyEdits([{ range: new Range(3, 3, 3, 6), text: "" }]);
      expect(ctrl.getState().searchScope?.[0]).toEqual(new Range(3, 3, 3, 7));

      // 5. Enclosing delete over scope -> collapses scope safely
      model.applyEdits([{ range: new Range(3, 1, 3, 10), text: "" }]);
      expect(ctrl.getState().searchScope?.[0].isEmpty()).toBe(true);

      // 6. CRLF multiline edit before scope & flush via setValue
      const crlfModel = new TextModel("a\r\nfoo\r\nb", "plaintext", undefined, {
        defaultEOL: EndOfLineSequence.CRLF,
      });
      const crlfCtrl = new FindController(crlfModel);
      crlfCtrl.open("foo", false, [new Range(2, 1, 2, 4)]);
      crlfModel.applyEdits([
        { range: new Range(1, 1, 1, 1), text: "x\r\ny\r\n" },
      ]);
      expect(crlfCtrl.getState().searchScope?.[0]).toEqual(
        new Range(4, 1, 4, 4),
      );
      expect(crlfCtrl.getState().totalMatches).toBe(1);

      // setValue flush clamps scope safely
      crlfModel.setValue("foo");
      expect(crlfCtrl.getState().searchScope?.[0]).toEqual(
        new Range(1, 1, 1, 4),
      );

      ctrl.dispose();
      crlfCtrl.dispose();
    });
  });

  describe("disposal", () => {
    it("clears decorations, unsubscribes, and ignores subsequent calls safely", () => {
      const model = new TextModel("foo bar foo");
      const ctrl = new FindController(model);
      const events: FindStateSnapshot[] = [];
      ctrl.onDidChangeFindState((s) => events.push(s));

      ctrl.open("foo");
      expect(model.getAllDecorations()).toHaveLength(2);
      expect(events).toHaveLength(1);

      ctrl.dispose();
      expect(model.getAllDecorations()).toHaveLength(0);

      // Subsequent calls are safe no-ops
      ctrl.dispose();
      ctrl.open("bar");
      ctrl.close();
      ctrl.setWordSeparators(" ");
      expect(ctrl.updateState({ searchString: "bar" }).totalMatches).toBe(0);
      expect(ctrl.findNext()).toBeNull();
      expect(ctrl.findPrevious()).toBeNull();
      expect(ctrl.replace()).toBeNull();
      expect(ctrl.replaceAll()).toBe(0);

      // External edits after dispose do not emit
      model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "foo " }]);
      expect(events).toHaveLength(1);
    });

    it("handles controller disposal after model disposal without throwing", () => {
      const model = new TextModel("foo");
      const ctrl = new FindController(model);
      ctrl.open("foo");
      model.dispose();
      expect(() => ctrl.dispose()).not.toThrow();
    });
  });
});
