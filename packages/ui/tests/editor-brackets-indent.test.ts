import { describe, expect, it, vi } from "vitest";

import {
  AutoClosingController,
  AutoIndentController,
  BUILTIN_LANGUAGE_CONFIGURATIONS,
  BracketController,
  IndentAction,
  getBuiltinLanguageConfiguration,
  type BracketTokenScopeChecker,
  type DocumentFormattingEditProvider,
  type DocumentRangeFormattingEditProvider,
  type FormattingOptions,
  type LanguageConfiguration,
  type OnTypeFormattingEditProvider,
} from "../src/editor/brackets-indent.js";
import { resolveEditorOptions } from "../src/editor/options.js";
import { TextModel } from "../src/editor/text-model.js";
import {
  CancellationTokenSource,
  EndOfLineSequence,
  Position,
  Range,
  Selection,
  SelectionDirection,
} from "../src/editor/types.js";

describe("editor brackets, auto-closing, and auto-indent", () => {
  describe("BUILTIN_LANGUAGE_CONFIGURATIONS & getBuiltinLanguageConfiguration", () => {
    it("provides configurations for all expected built-in languages", () => {
      const expectedLanguages = [
        "javascript",
        "typescript",
        "json",
        "html",
        "css",
        "python",
        "glsl",
        "wgsl",
        "markdown",
        "plaintext",
      ];

      for (const lang of expectedLanguages) {
        const config = BUILTIN_LANGUAGE_CONFIGURATIONS[lang];
        expect(config).toBeDefined();
        expect(getBuiltinLanguageConfiguration(lang)).toBe(config);
      }

      expect(BUILTIN_LANGUAGE_CONFIGURATIONS.typescript.comments).toEqual({
        lineComment: "//",
        blockComment: ["/*", "*/"],
      });
      expect(BUILTIN_LANGUAGE_CONFIGURATIONS.python.comments).toEqual({
        lineComment: "#",
      });
      expect(BUILTIN_LANGUAGE_CONFIGURATIONS.html.comments).toEqual({
        blockComment: ["<!--", "-->"],
      });
      expect(BUILTIN_LANGUAGE_CONFIGURATIONS.json.brackets).toEqual([
        ["{", "}"],
        ["[", "]"],
      ]);
      expect(BUILTIN_LANGUAGE_CONFIGURATIONS.plaintext.brackets).toEqual([]);
    });

    it("normalizes casing/whitespace and falls back to plaintext for unknown languages", () => {
      expect(getBuiltinLanguageConfiguration("  TypeScript  ")).toBe(
        BUILTIN_LANGUAGE_CONFIGURATIONS.typescript,
      );
      expect(getBuiltinLanguageConfiguration("PYTHON")).toBe(
        BUILTIN_LANGUAGE_CONFIGURATIONS.python,
      );
      expect(getBuiltinLanguageConfiguration("unknown-lang")).toBe(
        BUILTIN_LANGUAGE_CONFIGURATIONS.plaintext,
      );
    });
  });

  describe("BracketController", () => {
    const controller = new BracketController();
    const tsConfig = getBuiltinLanguageConfiguration("typescript");

    it("matches brackets at cursor, before cursor, nested, and multiline", () => {
      const model = new TextModel(
        ["function test(a, b) {", "  return [a, (b + 1)];", "}"].join("\n"),
        "typescript",
      );

      // Opening '(' at cursor (1, 14)
      const openParen = controller.findMatchingBracket(
        model,
        new Position(1, 14),
        tsConfig,
      );
      expect(openParen).not.toBeNull();
      expect(openParen!.openBracket).toBe("(");
      expect(openParen!.closeBracket).toBe(")");
      expect(openParen!.openRange).toEqual(new Range(1, 14, 1, 15));
      expect(openParen!.closeRange).toEqual(new Range(1, 19, 1, 20));

      // Closing ')' before cursor (1, 20)
      const closeParenBefore = controller.findMatchingBracket(
        model,
        new Position(1, 20),
        tsConfig,
      );
      expect(closeParenBefore).toEqual(openParen);

      // Multiline '{' at (1, 21) -> '}' at (3, 1)
      const braceMatch = controller.findMatchingBracket(
        model,
        new Position(1, 21),
        tsConfig,
      );
      expect(braceMatch).not.toBeNull();
      expect(braceMatch!.openRange).toEqual(new Range(1, 21, 1, 22));
      expect(braceMatch!.closeRange).toEqual(new Range(3, 1, 3, 2));

      // Backward match from closing '}' at (3, 1)
      const braceBack = controller.findMatchingBracket(
        model,
        new Position(3, 1),
        tsConfig,
      );
      expect(braceBack).toEqual(braceMatch);

      // Nested '(' inside '[' on line 2
      const nestedParen = controller.findMatchingBracket(
        model,
        new Position(2, 14),
        tsConfig,
      );
      expect(nestedParen!.openRange).toEqual(new Range(2, 14, 2, 15));
      expect(nestedParen!.closeRange).toEqual(new Range(2, 20, 2, 21));
    });

    it("handles nested brackets of the same type forward and backward", () => {
      const model = new TextModel("((a + (b)) + c)", "typescript");
      const outerForward = controller.findMatchingBracket(
        model,
        new Position(1, 1),
        tsConfig,
      );
      expect(outerForward!.openRange).toEqual(new Range(1, 1, 1, 2));
      expect(outerForward!.closeRange).toEqual(new Range(1, 15, 1, 16));

      const outerBackward = controller.findMatchingBracket(
        model,
        new Position(1, 16),
        tsConfig,
      );
      expect(outerBackward).toEqual(outerForward);
    });

    it("respects never, near, and always modes including innermost enclosing pair", () => {
      const model = new TextModel("outer([inner])", "typescript");

      // Mode "never" always returns null
      expect(
        controller.findMatchingBracket(
          model,
          new Position(1, 6),
          tsConfig,
          undefined,
          "never",
        ),
      ).toBeNull();

      // Cursor on 'n' in 'inner' (1, 9) - not adjacent to any bracket
      expect(
        controller.findMatchingBracket(
          model,
          new Position(1, 9),
          tsConfig,
          undefined,
          "near",
        ),
      ).toBeNull();

      const enclosing = controller.findMatchingBracket(
        model,
        new Position(1, 9),
        tsConfig,
        undefined,
        "always",
      );
      expect(enclosing).not.toBeNull();
      expect(enclosing!.openBracket).toBe("[");
      expect(enclosing!.openRange).toEqual(new Range(1, 7, 1, 8));
      expect(enclosing!.closeRange).toEqual(new Range(1, 13, 1, 14));

      // Cursor outside any brackets on 'o' in 'outer' (1, 2)
      expect(
        controller.findMatchingBracket(
          model,
          new Position(1, 2),
          tsConfig,
          undefined,
          "always",
        ),
      ).toBeNull();
    });

    it("handles empty/invalid bracket configs, unmatched brackets, and multi-char brackets", () => {
      const model = new TextModel("((abc]", "typescript");
      // Empty config
      expect(
        controller.findMatchingBracket(model, new Position(1, 1), {}),
      ).toBeNull();
      // Degenerate pair where open === close or empty
      expect(
        controller.findMatchingBracket(model, new Position(1, 1), {
          brackets: [
            ["", ")"],
            ['"', '"'],
          ],
        }),
      ).toBeNull();

      // Unmatched opening '(' and unmatched closing ']'
      expect(
        controller.findMatchingBracket(
          model,
          new Position(1, 1),
          tsConfig,
          undefined,
          "near",
        ),
      ).toBeNull();
      expect(
        controller.findMatchingBracket(
          model,
          new Position(1, 6),
          tsConfig,
          undefined,
          "near",
        ),
      ).toBeNull();

      // Unmatched atCursor falls back to beforeCursor when valid
      const adjacentUnmatched = new TextModel("()(", "typescript");
      const fallback = controller.findMatchingBracket(
        adjacentUnmatched,
        new Position(1, 3),
        tsConfig,
        undefined,
        "near",
      );
      expect(fallback!.openRange).toEqual(new Range(1, 1, 1, 2));
      expect(fallback!.closeRange).toEqual(new Range(1, 2, 1, 3));

      // Multi-char brackets (HTML comment <!-- ... -->)
      const htmlModel = new TextModel("<!-- hello -->", "html");
      const htmlConfig = getBuiltinLanguageConfiguration("html");
      const commentMatch = controller.findMatchingBracket(
        htmlModel,
        new Position(1, 2),
        htmlConfig,
      );
      expect(commentMatch).not.toBeNull();
      expect(commentMatch!.openBracket).toBe("<!--");
      expect(commentMatch!.closeBracket).toBe("-->");
      expect(commentMatch!.openRange).toEqual(new Range(1, 1, 1, 5));
      expect(commentMatch!.closeRange).toEqual(new Range(1, 12, 1, 15));
    });

    it("skips brackets inside string, comment, and regexp token scopes", () => {
      // Line: fn("}", /* ) */ /)/)
      // Cols: 1234567890123456789012
      const line = 'fn(")", /* ) */ /)/)';
      const model = new TextModel(line, "typescript");
      const scopeChecker: BracketTokenScopeChecker = (_ln, col) => {
        if (col >= 4 && col <= 6) return "string.quoted.double";
        if (col >= 9 && col <= 15) return "comment.block";
        if (col >= 17 && col <= 19) return "regexp";
        if (col === 3) return "punctuation";
        return null;
      };

      const match = controller.findMatchingBracket(
        model,
        new Position(1, 3),
        tsConfig,
        scopeChecker,
      );
      expect(match).not.toBeNull();
      expect(match!.openRange).toEqual(new Range(1, 3, 1, 4));
      expect(match!.closeRange).toEqual(new Range(1, 20, 1, 21));

      // Cursor on ')' inside string in "near" mode returns null
      expect(
        controller.findMatchingBracket(
          model,
          new Position(1, 5),
          tsConfig,
          scopeChecker,
          "near",
        ),
      ).toBeNull();

      // In "always" mode, cursor inside string finds enclosing fn(...)
      const enclosingFromString = controller.findMatchingBracket(
        model,
        new Position(1, 5),
        tsConfig,
        scopeChecker,
        "always",
      );
      expect(enclosingFromString).toEqual(match);
    });

    it("jumps between matching brackets and toggles cleanly", () => {
      const model = new TextModel("fn(a) + ()", "typescript");

      // From '(' -> ')'
      expect(
        controller.jumpToMatchingBracket(model, new Position(1, 3), tsConfig),
      ).toEqual(new Position(1, 5));

      // From ')' -> '('
      expect(
        controller.jumpToMatchingBracket(model, new Position(1, 5), tsConfig),
      ).toEqual(new Position(1, 3));

      // From after ')' -> '('
      expect(
        controller.jumpToMatchingBracket(model, new Position(1, 6), tsConfig),
      ).toEqual(new Position(1, 3));

      // From strictly inside '(a)' -> ')'
      expect(
        controller.jumpToMatchingBracket(model, new Position(1, 4), tsConfig),
      ).toEqual(new Position(1, 5));

      // Empty pair '()' at (1, 9) and (1, 10) toggles back and forth
      expect(
        controller.jumpToMatchingBracket(model, new Position(1, 9), tsConfig),
      ).toEqual(new Position(1, 10));
      expect(
        controller.jumpToMatchingBracket(model, new Position(1, 10), tsConfig),
      ).toEqual(new Position(1, 9));

      // Outside any bracket -> null
      expect(
        controller.jumpToMatchingBracket(model, new Position(1, 1), tsConfig),
      ).toBeNull();
    });

    it("computes rainbow bracket colorizations with shared and independent pools", () => {
      const model = new TextModel(
        [
          "{",
          "  [",
          "    ((x))",
          "  ]",
          "} ]",
          "plain line without brackets",
        ].join("\n"),
        "typescript",
      );

      // Shared pool with poolSize = 3
      const shared = controller.computeLineBracketColorizations(
        model,
        1,
        6,
        tsConfig,
        { poolSize: 3 },
      );
      expect(shared.get(1)).toEqual([
        {
          lineNumber: 1,
          startColumn: 1,
          endColumn: 2,
          bracket: "{",
          depth: 0,
          colorIndex: 0,
          isUnexpected: false,
        },
      ]);
      expect(shared.get(2)![0]).toMatchObject({
        bracket: "[",
        depth: 1,
        colorIndex: 1,
        isUnexpected: false,
      });
      // Line 3: outer '(' depth 2 color 2, inner '(' depth 3 color 0 (3 % 3)
      expect(shared.get(3)).toEqual([
        {
          lineNumber: 3,
          startColumn: 5,
          endColumn: 6,
          bracket: "(",
          depth: 2,
          colorIndex: 2,
          isUnexpected: false,
        },
        {
          lineNumber: 3,
          startColumn: 6,
          endColumn: 7,
          bracket: "(",
          depth: 3,
          colorIndex: 0,
          isUnexpected: false,
        },
        {
          lineNumber: 3,
          startColumn: 8,
          endColumn: 9,
          bracket: ")",
          depth: 3,
          colorIndex: 0,
          isUnexpected: false,
        },
        {
          lineNumber: 3,
          startColumn: 9,
          endColumn: 10,
          bracket: ")",
          depth: 2,
          colorIndex: 2,
          isUnexpected: false,
        },
      ]);
      // Line 5: matching '}' depth 0, followed by unexpected ']'
      expect(shared.get(5)).toEqual([
        {
          lineNumber: 5,
          startColumn: 1,
          endColumn: 2,
          bracket: "}",
          depth: 0,
          colorIndex: 0,
          isUnexpected: false,
        },
        {
          lineNumber: 5,
          startColumn: 3,
          endColumn: 4,
          bracket: "]",
          depth: -1,
          colorIndex: -1,
          isUnexpected: true,
        },
      ]);
      // Line 6 has no brackets -> omitted from map
      expect(shared.has(6)).toBe(false);

      // Independent color pool per bracket type
      const independent = controller.computeLineBracketColorizations(
        model,
        1,
        5,
        tsConfig,
        { independentColorPoolPerBracketType: true, poolSize: 6 },
      );
      expect(independent.get(1)![0]).toMatchObject({
        bracket: "{",
        depth: 0,
        colorIndex: 0,
      });
      expect(independent.get(2)![0]).toMatchObject({
        bracket: "[",
        depth: 0,
        colorIndex: 0,
      });
      expect(independent.get(3)![0]).toMatchObject({
        bracket: "(",
        depth: 0,
        colorIndex: 0,
      });
      expect(independent.get(3)![1]).toMatchObject({
        bracket: "(",
        depth: 1,
        colorIndex: 1,
      });
      // Unexpected ']' in independent mode
      expect(independent.get(5)![1]).toMatchObject({
        bracket: "]",
        depth: -1,
        colorIndex: -1,
        isUnexpected: true,
      });

      // Window starting at line 3 preserves depth from lines 1-2
      const windowed = controller.computeLineBracketColorizations(
        model,
        3,
        3,
        tsConfig,
      );
      expect(windowed.size).toBe(1);
      expect(windowed.get(3)![0].depth).toBe(2);

      // Invalid window or empty config returns empty map
      expect(
        controller.computeLineBracketColorizations(model, 5, 2, tsConfig).size,
      ).toBe(0);
      expect(
        controller.computeLineBracketColorizations(model, 1, 5, {}).size,
      ).toBe(0);

      // Unclosed inner bracket recovery in shared pool: "{ ( }"
      const unclosedModel = new TextModel("{ ( }", "typescript");
      const recovered = controller.computeLineBracketColorizations(
        unclosedModel,
        1,
        1,
        tsConfig,
      );
      expect(recovered.get(1)![2]).toMatchObject({
        bracket: "}",
        depth: 0,
        colorIndex: 0,
        isUnexpected: false,
      });

      // Fallback to config.brackets when colorizedBracketPairs is omitted
      const customConfig: LanguageConfiguration = { brackets: [["(", ")"]] };
      const customRes = controller.computeLineBracketColorizations(
        new TextModel("()", "plaintext"),
        1,
        1,
        customConfig,
      );
      expect(customRes.get(1)).toHaveLength(2);
    });

    it("computes multi-line bracket pair guides with active scope highlighting", () => {
      const model = new TextModel(
        [
          "function a() {",
          "  const list = [",
          "    (1 + 2),",
          "    3",
          "  ];",
          "}",
          "const other = {",
          "  x: 1",
          "};",
        ].join("\n"),
        "typescript",
      );

      // Cursor on line 4 col 5 is inside both '{...}' (1..6) and '[...]' (2..5); innermost is '[...]'
      const guides = controller.computeBracketGuides(
        model,
        1,
        6,
        new Position(4, 5),
        tsConfig,
      );
      expect(guides).toEqual([
        {
          startLineNumber: 1,
          startColumn: 14,
          endLineNumber: 6,
          endColumn: 2,
          depth: 0,
          colorIndex: 0,
          isActive: false,
        },
        {
          startLineNumber: 2,
          startColumn: 16,
          endLineNumber: 5,
          endColumn: 4,
          depth: 1,
          colorIndex: 1,
          isActive: true,
        },
      ]);

      // Window covering lines 7..9 only returns the second multi-line block, inactive
      const bottomGuides = controller.computeBracketGuides(
        model,
        7,
        9,
        new Position(4, 5),
        tsConfig,
      );
      expect(bottomGuides).toEqual([
        {
          startLineNumber: 7,
          startColumn: 15,
          endLineNumber: 9,
          endColumn: 2,
          depth: 0,
          colorIndex: 0,
          isActive: false,
        },
      ]);

      // Multiple multi-line pairs starting on same line verify deterministic sorting
      const sameStartLine = new TextModel("({\n  a\n}\n)", "typescript");
      const sortedGuides = controller.computeBracketGuides(
        sameStartLine,
        1,
        4,
        new Position(2, 3),
        tsConfig,
      );
      expect(sortedGuides).toHaveLength(2);
      expect(sortedGuides[0].startColumn).toBe(1);
      expect(sortedGuides[0].isActive).toBe(false);
      expect(sortedGuides[1].startColumn).toBe(2);
      expect(sortedGuides[1].isActive).toBe(true);

      // Empty config or inverted range returns []
      expect(
        controller.computeBracketGuides(
          model,
          5,
          2,
          new Position(1, 1),
          tsConfig,
        ),
      ).toEqual([]);
      expect(
        controller.computeBracketGuides(model, 1, 5, new Position(1, 1), {}),
      ).toEqual([]);
    });
  });

  describe("AutoClosingController", () => {
    const controller = new AutoClosingController();
    const tsConfig = getBuiltinLanguageConfiguration("typescript");

    it("auto-closes brackets and quotes under all 4 policies and respects notIn scopes", () => {
      const model = new TextModel("foo bar;baz", "typescript");

      // 1. "languageDefined": allowed before whitespace, ';', or EOL, blocked before 'b'
      const langOpts = resolveEditorOptions({
        autoClosingBrackets: "languageDefined",
        autoClosingQuotes: "languageDefined",
      });
      const atEol = controller.handleType(
        model,
        [new Selection(1, 12, 1, 12)],
        "(",
        tsConfig,
        langOpts,
      );
      expect(atEol.handled).toBe(true);
      expect(atEol.edits).toEqual([
        { range: new Range(1, 12, 1, 12), text: "()" },
      ]);
      expect(atEol.nextSelections).toEqual([new Selection(1, 13, 1, 13)]);

      // Before ';' (col 8) -> allowed in languageDefined
      const beforeSemi = controller.handleType(
        model,
        [new Selection(1, 8, 1, 8)],
        '"',
        tsConfig,
        langOpts,
      );
      expect(beforeSemi.handled).toBe(true);
      expect(beforeSemi.edits[0].text).toBe('""');
      expect(beforeSemi.nextSelections).toEqual([new Selection(1, 9, 1, 9)]);

      // Before 'b' (col 5) -> blocked in languageDefined
      const beforeWord = controller.handleType(
        model,
        [new Selection(1, 5, 1, 5)],
        "(",
        tsConfig,
        langOpts,
      );
      expect(beforeWord.handled).toBe(false);

      // 2. "always": allowed even before 'b'
      const alwaysOpts = resolveEditorOptions({
        autoClosingBrackets: "always",
        autoClosingQuotes: "always",
      });
      const alwaysRes = controller.handleType(
        model,
        [new Selection(1, 5, 1, 5)],
        "[",
        tsConfig,
        alwaysOpts,
      );
      expect(alwaysRes.handled).toBe(true);
      expect(alwaysRes.edits[0].text).toBe("[]");

      // 3. "beforeWhitespace": allowed before space (col 4), blocked before ';' (col 8)
      const wsOpts = resolveEditorOptions({
        autoClosingBrackets: "beforeWhitespace",
        autoClosingQuotes: "beforeWhitespace",
      });
      expect(
        controller.handleType(
          model,
          [new Selection(1, 4, 1, 4)],
          "{",
          tsConfig,
          wsOpts,
        ).handled,
      ).toBe(true);
      expect(
        controller.handleType(
          model,
          [new Selection(1, 8, 1, 8)],
          "{",
          tsConfig,
          wsOpts,
        ).handled,
      ).toBe(false);

      // 4. "never": never auto-closes
      const neverOpts = resolveEditorOptions({
        autoClosingBrackets: "never",
        autoClosingQuotes: "never",
      });
      expect(
        controller.handleType(
          model,
          [new Selection(1, 12, 1, 12)],
          "(",
          tsConfig,
          neverOpts,
        ).handled,
      ).toBe(false);
      expect(
        controller.handleType(
          model,
          [new Selection(1, 12, 1, 12)],
          '"',
          tsConfig,
          neverOpts,
        ).handled,
      ).toBe(false);

      // 5. notIn token scope check skips quotes inside "string" / "comment", allows in "code"
      expect(
        controller.handleType(
          model,
          [new Selection(1, 12, 1, 12)],
          "'",
          tsConfig,
          alwaysOpts,
          () => "string",
        ).handled,
      ).toBe(false);
      expect(
        controller.handleType(
          model,
          [new Selection(1, 12, 1, 12)],
          "'",
          tsConfig,
          alwaysOpts,
          () => "comment.line",
        ).handled,
      ).toBe(false);
      expect(
        controller.handleType(
          model,
          [new Selection(1, 12, 1, 12)],
          "'",
          tsConfig,
          alwaysOpts,
          () => "code",
        ).handled,
      ).toBe(true);

      // Default autoCloseBefore fallback when config omits autoCloseBefore
      const minimalConfig: LanguageConfiguration = {
        autoClosingPairs: [{ open: "(", close: ")" }],
      };
      expect(
        controller.handleType(
          model,
          [new Selection(1, 8, 1, 8)],
          "(",
          minimalConfig,
          langOpts,
        ).handled,
      ).toBe(true);
    });

    it("handles overtype skip-over when typing a closing delimiter", () => {
      const model = new TextModel('foo("")', "typescript");
      const defaultOpts = resolveEditorOptions();

      // Overtype closing quote at col 6
      const skipQuote = controller.handleType(
        model,
        [new Selection(1, 6, 1, 6)],
        '"',
        tsConfig,
        defaultOpts,
      );
      expect(skipQuote.handled).toBe(true);
      expect(skipQuote.edits).toEqual([]);
      expect(skipQuote.nextSelections).toEqual([new Selection(1, 7, 1, 7)]);

      // Overtype closing ')' at col 7
      const skipParen = controller.handleType(
        model,
        [new Selection(1, 7, 1, 7)],
        ")",
        tsConfig,
        defaultOpts,
      );
      expect(skipParen.handled).toBe(true);
      expect(skipParen.edits).toEqual([]);
      expect(skipParen.nextSelections).toEqual([new Selection(1, 8, 1, 8)]);

      // Disabled when autoClosingOvertype === "never"
      const noOvertype = resolveEditorOptions({ autoClosingOvertype: "never" });
      const blocked = controller.handleType(
        model,
        [new Selection(1, 7, 1, 7)],
        ")",
        tsConfig,
        noOvertype,
      );
      expect(blocked.handled).toBe(false);
    });

    it("handles auto-surround across all policies, RTL/multiline selections, and multi-cursor", () => {
      const model = new TextModel("foo bar\nbaz qux", "typescript");

      // Multi-cursor on the SAME line + another line (passed unsorted!)
      const langOpts = resolveEditorOptions({
        autoSurround: "languageDefined",
      });
      const sel1 = new Selection(1, 1, 1, 4); // "foo"
      const sel2 = new Selection(1, 5, 1, 8); // "bar"
      const sel3 = new Selection(2, 4, 2, 1); // "baz" (RTL)
      const plan = controller.handleType(
        model,
        [sel3, sel2, sel1],
        "(",
        tsConfig,
        langOpts,
      );
      expect(plan.handled).toBe(true);
      model.applyEdits(plan.edits);
      expect(model.getValue()).toBe("(foo) (bar)\n(baz) qux");
      // Output selections correspond to input order [sel3, sel2, sel1]
      expect(plan.nextSelections[2]).toEqual(new Selection(1, 2, 1, 5));
      expect(plan.nextSelections[1]).toEqual(new Selection(1, 8, 1, 11));
      expect(plan.nextSelections[0]).toEqual(new Selection(2, 5, 2, 2));
      expect(plan.nextSelections[0].getDirection()).toBe(
        SelectionDirection.RTL,
      );

      // Multi-line selection surround
      const multiModel = new TextModel("  abc\ndef  ", "typescript");
      const multiPlan = controller.handleType(
        multiModel,
        [new Selection(1, 3, 2, 4)],
        "[",
        tsConfig,
        langOpts,
      );
      expect(multiPlan.handled).toBe(true);
      multiModel.applyEdits(multiPlan.edits);
      expect(multiModel.getValue()).toBe("  [abc\ndef]  ");
      expect(multiPlan.nextSelections).toEqual([new Selection(1, 4, 2, 4)]);

      // Policy "quotes": allows '"', rejects '('
      const quotesOnly = resolveEditorOptions({ autoSurround: "quotes" });
      const m2 = new TextModel("hello", "typescript");
      expect(
        controller.handleType(
          m2,
          [new Selection(1, 1, 1, 6)],
          '"',
          tsConfig,
          quotesOnly,
        ).handled,
      ).toBe(true);
      expect(
        controller.handleType(
          m2,
          [new Selection(1, 1, 1, 6)],
          "(",
          tsConfig,
          quotesOnly,
        ).handled,
      ).toBe(false);

      // Policy "brackets": allows '(', rejects '"'
      const bracketsOnly = resolveEditorOptions({ autoSurround: "brackets" });
      expect(
        controller.handleType(
          m2,
          [new Selection(1, 1, 1, 6)],
          "(",
          tsConfig,
          bracketsOnly,
        ).handled,
      ).toBe(true);
      expect(
        controller.handleType(
          m2,
          [new Selection(1, 1, 1, 6)],
          '"',
          tsConfig,
          bracketsOnly,
        ).handled,
      ).toBe(false);

      // Policy "never"
      const neverSurround = resolveEditorOptions({ autoSurround: "never" });
      expect(
        controller.handleType(
          m2,
          [new Selection(1, 1, 1, 6)],
          "(",
          tsConfig,
          neverSurround,
        ).handled,
      ).toBe(false);

      // Fallback to autoClosingPairs when surroundingPairs is omitted
      const fallbackConfig: LanguageConfiguration = {
        autoClosingPairs: [{ open: "(", close: ")" }],
      };
      expect(
        controller.handleType(
          m2,
          [new Selection(1, 1, 1, 6)],
          "(",
          fallbackConfig,
          langOpts,
        ).handled,
      ).toBe(true);
    });

    it("handles mixed multi-cursor typing and empty-input edge cases", () => {
      const model = new TextModel("abc def\nxyz", "typescript");
      const opts = resolveEditorOptions({
        autoClosingBrackets: "languageDefined",
        autoSurround: "never",
      });

      // Empty selections or empty typedChar
      expect(
        controller.handleType(model, [], "(", tsConfig, opts).handled,
      ).toBe(false);
      expect(
        controller.handleType(
          model,
          [new Selection(1, 1, 1, 1)],
          "",
          tsConfig,
          opts,
        ).handled,
      ).toBe(false);

      // Mixed: sel1 is non-empty (plain replace because autoSurround="never"),
      // sel2 is collapsed before 'd' (plain insert because languageDefined blocks before 'd'),
      // sel3 is collapsed at EOL (auto-closes to '()')
      const plan = controller.handleType(
        model,
        [
          new Selection(1, 1, 1, 4),
          new Selection(1, 5, 1, 5),
          new Selection(2, 4, 2, 4),
        ],
        "(",
        tsConfig,
        opts,
      );
      expect(plan.handled).toBe(true);
      model.applyEdits(plan.edits);
      expect(model.getValue()).toBe("( (def\nxyz()");
      expect(plan.nextSelections).toEqual([
        new Selection(1, 2, 1, 2),
        new Selection(1, 4, 1, 4),
        new Selection(2, 5, 2, 5),
      ]);
    });

    it("deletes matching auto-closing pairs atomically on Backspace", () => {
      const opts = resolveEditorOptions();

      // Single pair deletion
      const model = new TextModel("fn()", "typescript");
      const plan = controller.handleBackspace(
        model,
        [new Selection(1, 4, 1, 4)],
        tsConfig,
        opts,
      );
      expect(plan.handled).toBe(true);
      model.applyEdits(plan.edits);
      expect(model.getValue()).toBe("fn");
      expect(plan.nextSelections).toEqual([new Selection(1, 3, 1, 3)]);

      // Multi-cursor mixed backspace (pair delete, normal char delete, col 1 noop, non-empty selection delete)
      const mixed = new TextModel("() ab\ncd\nef", "typescript");
      const mixedPlan = controller.handleBackspace(
        mixed,
        [
          new Selection(1, 2, 1, 2), // between '(' and ')'
          new Selection(1, 6, 1, 6), // after 'b'
          new Selection(2, 1, 2, 1), // at col 1
          new Selection(3, 1, 3, 3), // selected "ef"
        ],
        tsConfig,
        opts,
      );
      expect(mixedPlan.handled).toBe(true);
      mixed.applyEdits(mixedPlan.edits);
      expect(mixed.getValue()).toBe(" a\ncd\n");
      expect(mixedPlan.nextSelections).toEqual([
        new Selection(1, 1, 1, 1),
        new Selection(1, 3, 1, 3),
        new Selection(2, 1, 2, 1),
        new Selection(3, 1, 3, 1),
      ]);

      // Not between matching pair -> unhandled
      const noPair = new TextModel("(a)", "typescript");
      expect(
        controller.handleBackspace(
          noPair,
          [new Selection(1, 2, 1, 2)],
          tsConfig,
          opts,
        ).handled,
      ).toBe(false);

      // Disabled via autoClosingDelete === "never" or empty selections/pairs
      expect(
        controller.handleBackspace(
          new TextModel("()", "typescript"),
          [new Selection(1, 2, 1, 2)],
          tsConfig,
          resolveEditorOptions({ autoClosingDelete: "never" }),
        ).handled,
      ).toBe(false);
      expect(
        controller.handleBackspace(
          new TextModel("()", "typescript"),
          [],
          tsConfig,
          opts,
        ).handled,
      ).toBe(false);
      expect(
        controller.handleBackspace(
          new TextModel("()", "plaintext"),
          [new Selection(1, 2, 1, 2)],
          {},
          opts,
        ).handled,
      ).toBe(false);
    });
  });

  describe("AutoIndentController", () => {
    const controller = new AutoIndentController();
    const tsConfig = getBuiltinLanguageConfiguration("typescript");

    it("supports all 5 autoIndent modes on Enter", () => {
      const baseText = "  if (ok) {";

      // 1. "none"
      const mNone = new TextModel(baseText, "typescript");
      const rNone = controller.computeEnterEdit(
        mNone,
        new Selection(1, 12, 1, 12),
        tsConfig,
        resolveEditorOptions({ autoIndent: "none", tabSize: 2 }),
      );
      mNone.applyEdits(rNone.edits);
      expect(mNone.getValue()).toBe("  if (ok) {\n");
      expect(rNone.nextSelection).toEqual(new Selection(2, 1, 2, 1));

      // 2. "keep"
      const mKeep = new TextModel(baseText, "typescript");
      const rKeep = controller.computeEnterEdit(
        mKeep,
        new Selection(1, 12, 1, 12),
        tsConfig,
        resolveEditorOptions({ autoIndent: "keep", tabSize: 2 }),
      );
      mKeep.applyEdits(rKeep.edits);
      expect(mKeep.getValue()).toBe("  if (ok) {\n  ");
      expect(rKeep.nextSelection).toEqual(new Selection(2, 3, 2, 3));

      // 3. "brackets" (indents after '{', keeps on plain statement)
      const mBrackets = new TextModel(baseText, "typescript");
      const rBrackets = controller.computeEnterEdit(
        mBrackets,
        new Selection(1, 12, 1, 12),
        tsConfig,
        resolveEditorOptions({ autoIndent: "brackets", tabSize: 2 }),
      );
      mBrackets.applyEdits(rBrackets.edits);
      expect(mBrackets.getValue()).toBe("  if (ok) {\n    ");
      expect(rBrackets.nextSelection).toEqual(new Selection(2, 5, 2, 5));

      const mBracketsPlain = new TextModel("  const x = 1;", "typescript");
      const rBracketsPlain = controller.computeEnterEdit(
        mBracketsPlain,
        new Selection(1, 15, 1, 15),
        tsConfig,
        resolveEditorOptions({ autoIndent: "brackets", tabSize: 2 }),
      );
      mBracketsPlain.applyEdits(rBracketsPlain.edits);
      expect(mBracketsPlain.getValue()).toBe("  const x = 1;\n  ");

      // 4. "advanced" & 5. "full" (Python def block with ':')
      const pyConfig = getBuiltinLanguageConfiguration("python");
      for (const mode of ["advanced", "full"] as const) {
        const mPy = new TextModel("  def greet():", "python");
        const rPy = controller.computeEnterEdit(
          mPy,
          new Selection(1, 15, 1, 15),
          pyConfig,
          resolveEditorOptions({ autoIndent: mode, tabSize: 4 }),
        );
        mPy.applyEdits(rPy.edits);
        expect(mPy.getValue()).toBe("  def greet():\n      ");
        expect(rPy.nextSelection).toEqual(new Selection(2, 7, 2, 7));
      }

      // Tabs indentation & CRLF support
      const mCrlf = new TextModel("\tif (x) {", "typescript", undefined, {
        defaultEOL: EndOfLineSequence.CRLF,
      });
      const rCrlf = controller.computeEnterEdit(
        mCrlf,
        new Selection(1, 10, 1, 10),
        tsConfig,
        resolveEditorOptions({ autoIndent: "full", insertSpaces: false }),
      );
      mCrlf.applyEdits(rCrlf.edits);
      expect(mCrlf.getValue()).toBe("\tif (x) {\r\n\t\t");
      expect(rCrlf.nextSelection).toEqual(new Selection(2, 3, 2, 3));
    });

    it("splits bracket pairs on Enter ({|} and { | })", () => {
      const opts = resolveEditorOptions({ autoIndent: "full", tabSize: 2 });

      // Direct {|}
      const model = new TextModel("  function f() {}", "typescript");
      const res = controller.computeEnterEdit(
        model,
        new Selection(1, 17, 1, 17),
        tsConfig,
        opts,
      );
      model.applyEdits(res.edits);
      expect(model.getValue()).toBe("  function f() {\n    \n  }");
      expect(res.nextSelection).toEqual(new Selection(2, 5, 2, 5));

      // Bracket split with inner spaces { | } consumes leading whitespace before '}'
      const spaced = new TextModel("  {  }", "typescript");
      const spacedRes = controller.computeEnterEdit(
        spaced,
        new Selection(1, 4, 1, 4),
        tsConfig,
        opts,
      );
      spaced.applyEdits(spacedRes.edits);
      expect(spaced.getValue()).toBe("  {\n    \n  }");
      expect(spacedRes.nextSelection).toEqual(new Selection(2, 5, 2, 5));

      // Fallback without indentationRules uses brackets
      const bracketsOnly: LanguageConfiguration = { brackets: [["{", "}"]] };
      const mFallback = new TextModel("  {", "plaintext");
      const rFallback = controller.computeEnterEdit(
        mFallback,
        new Selection(1, 4, 1, 4),
        bracketsOnly,
        opts,
      );
      mFallback.applyEdits(rFallback.edits);
      expect(mFallback.getValue()).toBe("  {\n    ");
    });

    it("evaluates onEnterRules with Indent, IndentOutdent, Outdent, appendText, removeText, and previousLineText", () => {
      const opts = resolveEditorOptions({ autoIndent: "full", tabSize: 2 });

      // Built-in JSDoc /**|*/ -> IndentOutdent + appendText "* "
      const jsdocSplit = new TextModel("  /***/", "typescript");
      const rSplit = controller.computeEnterEdit(
        jsdocSplit,
        new Selection(1, 6, 1, 6),
        tsConfig,
        opts,
      );
      jsdocSplit.applyEdits(rSplit.edits);
      expect(jsdocSplit.getValue()).toBe("  /**\n    * \n  */");
      expect(rSplit.nextSelection).toEqual(new Selection(2, 7, 2, 7));

      // Built-in JSDoc continuation after /**
      const jsdocOpen = new TextModel("  /**", "typescript");
      const rOpen = controller.computeEnterEdit(
        jsdocOpen,
        new Selection(1, 6, 1, 6),
        tsConfig,
        opts,
      );
      jsdocOpen.applyEdits(rOpen.edits);
      expect(jsdocOpen.getValue()).toBe("  /**\n   * ");
      expect(rOpen.nextSelection).toEqual(new Selection(2, 6, 2, 6));

      // Built-in JSDoc removeText after closing */
      const jsdocClose = new TextModel("   */", "typescript");
      const rClose = controller.computeEnterEdit(
        jsdocClose,
        new Selection(1, 6, 1, 6),
        tsConfig,
        opts,
      );
      jsdocClose.applyEdits(rClose.edits);
      expect(jsdocClose.getValue()).toBe("   */\n  ");
      expect(rClose.nextSelection).toEqual(new Selection(2, 3, 2, 3));

      // Custom onEnterRules exercising Indent, Outdent, and previousLineText
      const customConfig: LanguageConfiguration = {
        onEnterRules: [
          {
            beforeText: /^\s*BEGIN$/,
            previousLineText: /^\s*HEADER$/,
            action: { indentAction: IndentAction.Indent, appendText: "// " },
          },
          {
            beforeText: /^\s*return\b/,
            action: { indentAction: IndentAction.Outdent },
          },
        ],
      };

      // Matches previousLineText + Indent
      const mCustom = new TextModel("  HEADER\n  BEGIN", "custom");
      const rCustom = controller.computeEnterEdit(
        mCustom,
        new Selection(2, 8, 2, 8),
        customConfig,
        opts,
      );
      mCustom.applyEdits(rCustom.edits);
      expect(mCustom.getValue()).toBe("  HEADER\n  BEGIN\n    // ");
      expect(rCustom.nextSelection).toEqual(new Selection(3, 8, 3, 8));

      // previousLineText mismatch skips rule
      const mNoHeader = new TextModel("  OTHER\n  BEGIN", "custom");
      const rNoHeader = controller.computeEnterEdit(
        mNoHeader,
        new Selection(2, 8, 2, 8),
        customConfig,
        opts,
      );
      mNoHeader.applyEdits(rNoHeader.edits);
      expect(mNoHeader.getValue()).toBe("  OTHER\n  BEGIN\n  ");

      // Outdent rule
      const mOutdent = new TextModel("    return 42;", "custom");
      const rOutdent = controller.computeEnterEdit(
        mOutdent,
        new Selection(1, 15, 1, 15),
        customConfig,
        opts,
      );
      mOutdent.applyEdits(rOutdent.edits);
      expect(mOutdent.getValue()).toBe("    return 42;\n  ");
      expect(rOutdent.nextSelection).toEqual(new Selection(2, 3, 2, 3));

      // indentNextLinePattern indents one line, then resets on following Enter
      const nextLineConfig: LanguageConfiguration = {
        indentationRules: {
          increaseIndentPattern: /\{$/,
          decreaseIndentPattern: /^\s*\}/,
          indentNextLinePattern: /^\s*if\s*\(.*\)\s*$/,
        },
      };
      const mNextLine = new TextModel("  if (cond)", "custom");
      const rNext1 = controller.computeEnterEdit(
        mNextLine,
        new Selection(1, 12, 1, 12),
        nextLineConfig,
        opts,
      );
      mNextLine.applyEdits(rNext1.edits);
      expect(mNextLine.getValue()).toBe("  if (cond)\n    ");

      const mAfterNext = new TextModel("  if (cond)\n    doThing();", "custom");
      const rNext2 = controller.computeEnterEdit(
        mAfterNext,
        new Selection(2, 15, 2, 15),
        nextLineConfig,
        opts,
      );
      mAfterNext.applyEdits(rNext2.edits);
      expect(mAfterNext.getValue()).toBe("  if (cond)\n    doThing();\n  ");
    });

    it("computes electric outdent on closing brackets and decrease keywords", () => {
      const opts = resolveEditorOptions({ autoIndent: "full", tabSize: 2 });

      // Post-insert closing '}' aligned to matching opening '{' line
      const model = new TextModel(
        "  if (a) {\n    if (b) {}\n    }",
        "typescript",
      );
      const edit = controller.computeElectricOutdent(
        model,
        new Position(3, 6),
        "}",
        tsConfig,
        opts,
      );
      expect(edit).toEqual({ range: new Range(3, 1, 3, 5), text: "  " });
      model.applyEdits([edit!]);
      expect(model.getLineContent(3)).toBe("  }");

      // Pre-insert closing '}' with no matching '{' falls back to 1-level outdent
      const preModel = new TextModel("    ", "typescript");
      const preEdit = controller.computeElectricOutdent(
        preModel,
        new Position(1, 5),
        "}",
        tsConfig,
        opts,
      );
      expect(preEdit).toEqual({ range: new Range(1, 1, 1, 5), text: "  " });

      // Tab indentation outdent
      const tabModel = new TextModel("\t\t}", "typescript");
      const tabEdit = controller.computeElectricOutdent(
        tabModel,
        new Position(1, 4),
        "}",
        tsConfig,
        resolveEditorOptions({ autoIndent: "full", insertSpaces: false }),
      );
      expect(tabEdit).toEqual({ range: new Range(1, 1, 1, 3), text: "\t" });

      // Keyword decreaseIndentPattern (Python else:)
      const pyModel = new TextModel("    else:", "python");
      const pyEdit = controller.computeElectricOutdent(
        pyModel,
        new Position(1, 10),
        ":",
        getBuiltinLanguageConfiguration("python"),
        resolveEditorOptions({ autoIndent: "full", tabSize: 4 }),
      );
      expect(pyEdit).toEqual({ range: new Range(1, 1, 1, 5), text: "" });

      // Brackets mode outdents closing bracket but ignores non-bracket keywords
      expect(
        controller.computeElectricOutdent(
          new TextModel("    else:", "python"),
          new Position(1, 10),
          ":",
          getBuiltinLanguageConfiguration("python"),
          resolveEditorOptions({ autoIndent: "brackets", tabSize: 4 }),
        ),
      ).toBeNull();
      expect(
        controller.computeElectricOutdent(
          new TextModel("    }", "typescript"),
          new Position(1, 6),
          "}",
          tsConfig,
          resolveEditorOptions({ autoIndent: "brackets", tabSize: 4 }),
        ),
      ).toEqual({ range: new Range(1, 1, 1, 5), text: "" });

      // No-op / guard cases
      expect(
        controller.computeElectricOutdent(
          new TextModel("    }", "typescript"),
          new Position(1, 6),
          "",
          tsConfig,
          opts,
        ),
      ).toBeNull();
      expect(
        controller.computeElectricOutdent(
          new TextModel("    }", "typescript"),
          new Position(1, 6),
          "}",
          tsConfig,
          resolveEditorOptions({ autoIndent: "keep" }),
        ),
      ).toBeNull();
      expect(
        controller.computeElectricOutdent(
          new TextModel("}", "typescript"),
          new Position(1, 2),
          "}",
          tsConfig,
          opts,
        ),
      ).toBeNull();
      expect(
        controller.computeElectricOutdent(
          new TextModel("    } trailing", "typescript"),
          new Position(1, 6),
          "}",
          tsConfig,
          opts,
        ),
      ).toBeNull();
      expect(
        controller.computeElectricOutdent(
          new TextModel("    abc", "typescript"),
          new Position(1, 8),
          "}",
          tsConfig,
          opts,
        ),
      ).toBeNull();
      // Already aligned with opening bracket indent -> null
      expect(
        controller.computeElectricOutdent(
          new TextModel("  {\n  }", "typescript"),
          new Position(2, 4),
          "}",
          tsConfig,
          opts,
        ),
      ).toBeNull();
    });

    it("reindents full documents and sub-ranges accurately", () => {
      const opts = resolveEditorOptions({ autoIndent: "full", tabSize: 2 });
      const model = new TextModel(
        [
          "function foo() {",
          "if (a) {",
          "",
          "bar();",
          "} else {",
          "baz();",
          "}",
          "}",
        ].join("\n"),
        "typescript",
      );

      const edits = controller.reindentLines(model, 1, 8, tsConfig, opts);
      model.applyEdits(edits);
      expect(model.getValue()).toBe(
        [
          "function foo() {",
          "  if (a) {",
          "",
          "    bar();",
          "  } else {",
          "    baz();",
          "  }",
          "}",
        ].join("\n"),
      );

      // Sub-range reindent inheriting indentation from earlier lines
      const subModel = new TextModel(
        ["function f() {", "", "  if (x) {", "a();", "b();", "}", "}"].join(
          "\n",
        ),
        "typescript",
      );
      const subEdits = controller.reindentLines(subModel, 4, 6, tsConfig, opts);
      subModel.applyEdits(subEdits);
      expect(subModel.getValue()).toBe(
        [
          "function f() {",
          "",
          "  if (x) {",
          "    a();",
          "    b();",
          "  }",
          "}",
        ].join("\n"),
      );

      // unIndentedLinePattern & indentNextLinePattern support
      const customConfig: LanguageConfiguration = {
        indentationRules: {
          increaseIndentPattern: /\{$/,
          decreaseIndentPattern: /^\s*\}/,
          indentNextLinePattern: /^\s*if\s*\(.*\)\s*$/,
          unIndentedLinePattern: /^\s*#/,
        },
      };
      const specialModel = new TextModel(
        ["if (ok)", "  #pragma keep", "doWork();", "after();"].join("\n"),
        "custom",
      );
      const specialEdits = controller.reindentLines(
        specialModel,
        2,
        4,
        customConfig,
        opts,
      );
      specialModel.applyEdits(specialEdits);
      expect(specialModel.getValue()).toBe(
        ["if (ok)", "  #pragma keep", "  doWork();", "after();"].join("\n"),
      );

      // Brackets-only mode & preceding non-increasing line
      const brModel = new TextModel("  const a = 1;\n{\nx\n}", "typescript");
      const brEdits = controller.reindentLines(
        brModel,
        2,
        4,
        tsConfig,
        resolveEditorOptions({ autoIndent: "brackets", tabSize: 2 }),
      );
      brModel.applyEdits(brEdits);
      expect(brModel.getValue()).toBe("  const a = 1;\n  {\n    x\n  }");

      // Unindented preceding line skipped during lookback
      const skipLookback = new TextModel(
        "  if (x) {\n  #note\ny();\n}",
        "custom",
      );
      const lookbackEdits = controller.reindentLines(
        skipLookback,
        3,
        4,
        customConfig,
        opts,
      );
      skipLookback.applyEdits(lookbackEdits);
      expect(skipLookback.getValue()).toBe(
        "  if (x) {\n  #note\n    y();\n  }",
      );

      // "none" mode and inverted range return []
      expect(
        controller.reindentLines(
          model,
          1,
          8,
          tsConfig,
          resolveEditorOptions({ autoIndent: "none" }),
        ),
      ).toEqual([]);
      expect(controller.reindentLines(model, 5, 2, tsConfig, opts)).toEqual([]);
    });

    it("applies sync/async document, range, and on-type formatting providers with cancellation and empty guards", async () => {
      const fmtOpts: FormattingOptions = { tabSize: 2, insertSpaces: true };

      // 1. Document formatting (sync & async)
      const docModel = new TextModel("const x=1;", "typescript");
      const docProvider: DocumentFormattingEditProvider = {
        provideDocumentFormattingEdits: async (m) => {
          await Promise.resolve();
          return [{ range: m.getFullModelRange(), text: "const x = 1;" }];
        },
      };
      expect(
        await controller.applyDocumentFormatting(
          docModel,
          docProvider,
          fmtOpts,
        ),
      ).toBe(true);
      expect(docModel.getValue()).toBe("const x = 1;");
      expect(docModel.canUndo()).toBe(true);

      // Document formatting returns null / empty -> false
      expect(
        await controller.applyDocumentFormatting(
          docModel,
          { provideDocumentFormattingEdits: () => null },
          fmtOpts,
        ),
      ).toBe(false);
      expect(
        await controller.applyDocumentFormatting(
          docModel,
          { provideDocumentFormattingEdits: () => [] },
          fmtOpts,
        ),
      ).toBe(false);

      // Document formatting cancelled before & during execution
      const preCancel = new CancellationTokenSource();
      preCancel.cancel();
      const spyDoc = vi.fn(() => [
        { range: docModel.getFullModelRange(), text: "changed" },
      ]);
      expect(
        await controller.applyDocumentFormatting(
          docModel,
          { provideDocumentFormattingEdits: spyDoc },
          fmtOpts,
          preCancel.token,
        ),
      ).toBe(false);
      expect(spyDoc).not.toHaveBeenCalled();

      const midCancel = new CancellationTokenSource();
      expect(
        await controller.applyDocumentFormatting(
          docModel,
          {
            provideDocumentFormattingEdits: async (m) => {
              midCancel.cancel();
              await Promise.resolve();
              return [{ range: m.getFullModelRange(), text: "stale" }];
            },
          },
          fmtOpts,
          midCancel.token,
        ),
      ).toBe(false);
      expect(docModel.getValue()).toBe("const x = 1;");

      // 2. Range formatting
      const rangeModel = new TextModel("const a=1;\nconst b=2;", "typescript");
      const rangeProvider: DocumentRangeFormattingEditProvider = {
        provideDocumentRangeFormattingEdits: (_m, r) => [
          { range: r, text: "const b = 2;" },
        ],
      };
      expect(
        await controller.applyRangeFormatting(
          rangeModel,
          new Range(2, 1, 2, 11),
          rangeProvider,
          fmtOpts,
        ),
      ).toBe(true);
      expect(rangeModel.getValue()).toBe("const a=1;\nconst b = 2;");

      // Range formatting cancelled & empty
      expect(
        await controller.applyRangeFormatting(
          rangeModel,
          new Range(1, 1, 1, 11),
          rangeProvider,
          fmtOpts,
          preCancel.token,
        ),
      ).toBe(false);
      expect(
        await controller.applyRangeFormatting(
          rangeModel,
          new Range(1, 1, 1, 11),
          { provideDocumentRangeFormattingEdits: () => undefined },
          fmtOpts,
        ),
      ).toBe(false);

      // 3. On-type formatting with trigger character filtering
      const onTypeModel = new TextModel("const a=1;", "typescript");
      const spyOnType = vi.fn(() => [
        { range: new Range(1, 1, 1, 11), text: "const a = 1;" },
      ]);
      const onTypeProvider: OnTypeFormattingEditProvider = {
        autoFormatTriggerCharacters: [";", "}"],
        provideOnTypeFormattingEdits: spyOnType,
      };

      // Non-trigger character -> skipped without invoking provider
      expect(
        await controller.applyOnTypeFormatting(
          onTypeModel,
          new Position(1, 11),
          "a",
          onTypeProvider,
          fmtOpts,
        ),
      ).toBe(false);
      expect(spyOnType).not.toHaveBeenCalled();

      // Trigger character ';' -> invokes provider and applies edit
      expect(
        await controller.applyOnTypeFormatting(
          onTypeModel,
          new Position(1, 11),
          ";",
          onTypeProvider,
          fmtOpts,
        ),
      ).toBe(true);
      expect(onTypeModel.getValue()).toBe("const a = 1;");

      // On-type formatting empty & cancelled
      expect(
        await controller.applyOnTypeFormatting(
          onTypeModel,
          new Position(1, 13),
          ";",
          {
            autoFormatTriggerCharacters: [";"],
            provideOnTypeFormattingEdits: () => [],
          },
          fmtOpts,
        ),
      ).toBe(false);
      expect(
        await controller.applyOnTypeFormatting(
          onTypeModel,
          new Position(1, 13),
          ";",
          onTypeProvider,
          fmtOpts,
          preCancel.token,
        ),
      ).toBe(false);

      // Disposed model returns false for all three formatting hooks
      docModel.dispose();
      expect(
        await controller.applyDocumentFormatting(
          docModel,
          docProvider,
          fmtOpts,
        ),
      ).toBe(false);
      expect(
        await controller.applyRangeFormatting(
          docModel,
          new Range(1, 1, 1, 1),
          rangeProvider,
          fmtOpts,
        ),
      ).toBe(false);
      expect(
        await controller.applyOnTypeFormatting(
          docModel,
          new Position(1, 1),
          ";",
          onTypeProvider,
          fmtOpts,
        ),
      ).toBe(false);
    });
  });
});
