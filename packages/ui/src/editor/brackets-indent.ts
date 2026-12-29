/**
 * Language configuration, bracket matching, rainbow bracket pair colorization,
 * bracket guides, auto-closing/auto-surround editing, auto-indentation, and
 * formatting provider hooks for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Public API shapes and
 * language-configuration semantics are compatible with the MIT-licensed Monaco
 * Editor / VS Code editor architecture.
 */

import type { ComputedEditorOptions } from "./options.js";
import type { ITextModel } from "./text-model.js";
import {
  Position,
  Range,
  Selection,
  type CancellationToken,
  type EditorDisposable,
  type IIdentifiedSingleEditOperation,
  type IPosition,
  type IRange,
} from "./types.js";

/**
 * Line and block comment delimiter definitions for a language.
 */
export interface CommentRule {
  /** Prefix starting a single-line comment (for example `"//"` or `"#"`). */
  readonly lineComment?: string;
  /** Opening and closing delimiters for a block comment (such as C-style or HTML block comments). */
  readonly blockComment?: readonly [string, string];
}

/**
 * Opening and closing delimiter pair (for example `["{", "}"]`).
 */
export type CharacterPair = readonly [string, string];

/**
 * Auto-closing or auto-surrounding delimiter pair with optional token-scope
 * exclusions.
 */
export interface IAutoClosingPair {
  /** Opening delimiter string. */
  readonly open: string;
  /** Closing delimiter string. */
  readonly close: string;
  /** Token scopes inside which auto-closing is suppressed (for example `["string", "comment"]`). */
  readonly notIn?: readonly string[];
}

/**
 * Pattern-based automatic indentation rules for a language.
 */
export interface IndentationRule {
  /** Matches lines that increase indentation on the following line. */
  readonly increaseIndentPattern: RegExp;
  /** Matches lines that decrease indentation. */
  readonly decreaseIndentPattern: RegExp;
  /** Matches lines that indent only the immediately following line. */
  readonly indentNextLinePattern?: RegExp;
  /** Matches lines whose indentation should be ignored when computing surrounding indentation. */
  readonly unIndentedLinePattern?: RegExp;
}

/**
 * Indentation action applied when pressing Enter.
 */
export enum IndentAction {
  /** Insert a newline and copy the current line's indentation. */
  None = 0,
  /** Insert a newline and indent one level deeper. */
  Indent = 1,
  /** Insert a newline, indent one level deeper, and place trailing text on a second line at the original indentation. */
  IndentOutdent = 2,
  /** Insert a newline and outdent one level. */
  Outdent = 3,
}

/**
 * Result of matching an {@link OnEnterRule} when pressing Enter.
 */
export interface EnterAction {
  /** Indentation behavior to apply. */
  readonly indentAction: IndentAction;
  /** Optional text appended after the new line's indentation (for example `"* "`). */
  readonly appendText?: string;
  /** Optional number of characters removed from the end of the computed indentation. */
  readonly removeText?: number;
}

/**
 * Context-sensitive Enter key rule evaluated against surrounding line text.
 */
export interface OnEnterRule {
  /** Pattern tested against text on the current line before the cursor. */
  readonly beforeText: RegExp;
  /** Optional pattern tested against text on the current line after the cursor. */
  readonly afterText?: RegExp;
  /** Optional pattern tested against the full text of the previous line. */
  readonly previousLineText?: RegExp;
  /** Action applied when all specified patterns match. */
  readonly action: EnterAction;
}

/**
 * Monaco-compatible language configuration governing comments, brackets,
 * auto-closing, auto-surrounding, colorization, and automatic indentation.
 */
export interface LanguageConfiguration {
  /** Line and block comment delimiters. */
  readonly comments?: CommentRule;
  /** Bracket pairs used for matching and navigation. */
  readonly brackets?: readonly CharacterPair[];
  /** Regular expression defining word tokens in this language. */
  readonly wordPattern?: RegExp;
  /** Pattern-based automatic indentation rules. */
  readonly indentationRules?: IndentationRule;
  /** Context-sensitive rules evaluated on Enter. */
  readonly onEnterRules?: readonly OnEnterRule[];
  /** Delimiter pairs automatically closed while typing. */
  readonly autoClosingPairs?: readonly IAutoClosingPair[];
  /** Delimiter pairs used to surround non-empty selections. */
  readonly surroundingPairs?: readonly IAutoClosingPair[];
  /** Bracket pairs eligible for depth-based colorization and guides. */
  readonly colorizedBracketPairs?: readonly CharacterPair[];
  /** Characters immediately after the cursor before which auto-closing is permitted in `"languageDefined"` mode. */
  readonly autoCloseBefore?: string;
}

/**
 * Callback returning the syntax token scope name at a 1-based `(lineNumber, column)`
 * coordinate (for example `"string"`, `"comment"`, or `"regexp"`), or `null`
 * when no specialized scope applies.
 */
export type BracketTokenScopeChecker = (
  lineNumber: number,
  column: number,
) => string | null;

/**
 * Matched opening and closing bracket pair in a text model.
 */
export interface BracketMatchResult {
  /** Range covering the opening bracket token. */
  readonly openRange: Range;
  /** Range covering the closing bracket token. */
  readonly closeRange: Range;
  /** Raw opening bracket string. */
  readonly openBracket: string;
  /** Raw closing bracket string. */
  readonly closeBracket: string;
}

/**
 * Depth-colorized bracket token on a single line.
 */
export interface ColorizedBracketToken {
  /** 1-based line number containing the bracket. */
  readonly lineNumber: number;
  /** 1-based inclusive start column of the bracket. */
  readonly startColumn: number;
  /** 1-based exclusive end column of the bracket. */
  readonly endColumn: number;
  /** Raw bracket string. */
  readonly bracket: string;
  /** 0-based nesting depth, or `-1` for an unexpected unmatched closing bracket. */
  readonly depth: number;
  /** 0-based color pool index (`depth % poolSize`), or `-1` when `isUnexpected` is `true`. */
  readonly colorIndex: number;
  /** `true` when this closing bracket has no matching opening bracket. */
  readonly isUnexpected: boolean;
}

/**
 * Multi-line bracket pair guide scope intersecting a requested line window.
 */
export interface BracketGuideRange {
  /** 1-based line number of the opening bracket. */
  readonly startLineNumber: number;
  /** 1-based start column of the opening bracket. */
  readonly startColumn: number;
  /** 1-based line number of the closing bracket. */
  readonly endLineNumber: number;
  /** 1-based end column of the closing bracket. */
  readonly endColumn: number;
  /** 0-based nesting depth of the pair. */
  readonly depth: number;
  /** 0-based color pool index (`depth % 6`). */
  readonly colorIndex: number;
  /** `true` when this guide is the innermost multi-line pair enclosing the cursor. */
  readonly isActive: boolean;
}

/**
 * Options controlling {@link BracketController.computeLineBracketColorizations}.
 */
export interface BracketColorizationOptions {
  /** Maintain an independent depth/color pool per bracket pair type. Defaults to `false`. */
  readonly independentColorPoolPerBracketType?: boolean;
  /** Number of colors in the cyclic palette. Defaults to `6`. */
  readonly poolSize?: number;
  /** Optional token scope classifier used to ignore brackets in strings/comments/regexps. */
  readonly scopeChecker?: BracketTokenScopeChecker;
}

/**
 * Computed edit plan produced by {@link AutoClosingController}.
 */
export interface AutoClosingEditPlan {
  /** `true` when auto-surround, overtype skip, auto-close, or pair delete handled the input. */
  readonly handled: boolean;
  /** Atomic text edit operations to apply to the model. */
  readonly edits: readonly IIdentifiedSingleEditOperation[];
  /** Post-edit cursor selections aligned with the input selections. */
  readonly nextSelections: readonly Selection[];
}

/**
 * Indentation formatting options passed to document/range/on-type formatting providers.
 */
export interface FormattingOptions {
  /** Number of spaces equivalent to a tab stop. */
  readonly tabSize: number;
  /** Whether indentation prefers spaces over tab characters. */
  readonly insertSpaces: boolean;
}

/**
 * Single range-replacement edit returned by a formatting provider.
 */
export interface TextEdit {
  /** 1-based range in the document to replace. */
  readonly range: IRange;
  /** Replacement text. */
  readonly text: string;
}

/**
 * Provider computing formatting edits for an entire text model.
 */
export interface DocumentFormattingEditProvider {
  /** Returns formatting edits for `model`, or `null`/`undefined` if none apply. */
  provideDocumentFormattingEdits(
    model: ITextModel,
    options: FormattingOptions,
    token: CancellationToken,
  ):
    | readonly TextEdit[]
    | null
    | undefined
    | Promise<readonly TextEdit[] | null | undefined>;
}

/**
 * Provider computing formatting edits for a specific document range.
 */
export interface DocumentRangeFormattingEditProvider {
  /** Returns formatting edits for `range` in `model`, or `null`/`undefined` if none apply. */
  provideDocumentRangeFormattingEdits(
    model: ITextModel,
    range: Range,
    options: FormattingOptions,
    token: CancellationToken,
  ):
    | readonly TextEdit[]
    | null
    | undefined
    | Promise<readonly TextEdit[] | null | undefined>;
}

/**
 * Provider computing incremental formatting edits as trigger characters are typed.
 */
export interface OnTypeFormattingEditProvider {
  /** Characters that trigger on-type formatting (for example `[";", "}", "\n"]`). */
  readonly autoFormatTriggerCharacters: readonly string[];
  /** Returns formatting edits after typing `ch` at `position`, or `null`/`undefined`. */
  provideOnTypeFormattingEdits(
    model: ITextModel,
    position: Position,
    ch: string,
    options: FormattingOptions,
    token: CancellationToken,
  ):
    | readonly TextEdit[]
    | null
    | undefined
    | Promise<readonly TextEdit[] | null | undefined>;
}

/**
 * Computed newline + indentation edit and resulting selection produced by
 * {@link AutoIndentController.computeEnterEdit}.
 */
export interface AutoIndentEnterResult {
  /** Atomic edit operations inserting the newline and computed indentation. */
  readonly edits: readonly IIdentifiedSingleEditOperation[];
  /** Post-edit collapsed cursor selection on the newly created line. */
  readonly nextSelection: Selection;
}

/** Default characters before which auto-closing is permitted in `"languageDefined"` mode. */
const DEFAULT_AUTO_CLOSE_BEFORE = ";:.,=}])>` \n\t";

/** Default cyclic color pool size for bracket pair colorization and guides. */
const DEFAULT_BRACKET_COLOR_POOL_SIZE = 6;

/** Shared no-op disposable returned by {@link NEVER_CANCELLED_TOKEN}. */
const NOOP_DISPOSABLE: EditorDisposable = {
  dispose(): void {},
};

/** Pure non-cancelled fallback token used when callers omit `token`. */
const NEVER_CANCELLED_TOKEN: CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: () => NOOP_DISPOSABLE,
};

/** Standard C-family bracket pairs. */
const C_STYLE_BRACKETS: readonly CharacterPair[] = [
  ["{", "}"],
  ["[", "]"],
  ["(", ")"],
];

/** Standard C-family indentation rules. */
const C_STYLE_INDENTATION_RULES: IndentationRule = {
  increaseIndentPattern: /^((?!\/\/).)*(\{[^}"'`]*|\([^)"'`]*|\[[^\]"'`]*)$/,
  decreaseIndentPattern: /^\s*(\}|\)|\]|case\b.*:|default\s*:)/,
};

/** JSDoc continuation and block-comment Enter rules for JS/TS. */
const JS_TS_ON_ENTER_RULES: readonly OnEnterRule[] = [
  {
    beforeText: /^\s*\/\*\*(?!\/)([^*]|\*(?!\/))*$/,
    afterText: /^\s*\*\/$/,
    action: { indentAction: IndentAction.IndentOutdent, appendText: "* " },
  },
  {
    beforeText: /^\s*\/\*\*(?!\/)([^*]|\*(?!\/))*$/,
    action: { indentAction: IndentAction.None, appendText: " * " },
  },
  {
    beforeText: /^(\t| {2})* \* ([^*]|\*(?!\/))*$/,
    action: { indentAction: IndentAction.None, appendText: "* " },
  },
  {
    beforeText: /^(\t| {2})* \*\/\s*$/,
    action: { indentAction: IndentAction.None, removeText: 1 },
  },
];

/** Shared JavaScript / TypeScript auto-closing pairs. */
const JS_TS_AUTO_CLOSING_PAIRS: readonly IAutoClosingPair[] = [
  { open: "{", close: "}" },
  { open: "[", close: "]" },
  { open: "(", close: ")" },
  { open: "'", close: "'", notIn: ["string", "comment"] },
  { open: '"', close: '"', notIn: ["string", "comment"] },
  { open: "`", close: "`", notIn: ["string", "comment"] },
];

/** Shared JavaScript / TypeScript surrounding pairs. */
const JS_TS_SURROUNDING_PAIRS: readonly IAutoClosingPair[] = [
  { open: "{", close: "}" },
  { open: "[", close: "]" },
  { open: "(", close: ")" },
  { open: "'", close: "'" },
  { open: '"', close: '"' },
  { open: "`", close: "`" },
  { open: "<", close: ">" },
];

/** Default identifier word pattern for code languages. */
const CODE_WORD_PATTERN =
  /(-?\d*\.\d\w*)|([^`~!@#$%^&*()\-=+[{\]}\\|;:'",.<>/?\s]+)/;

/**
 * Built-in language configurations for common languages supported by
 * `@fourjs/ui` code editors.
 */
export const BUILTIN_LANGUAGE_CONFIGURATIONS: Readonly<
  Record<string, LanguageConfiguration>
> = {
  javascript: {
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: C_STYLE_BRACKETS,
    wordPattern: CODE_WORD_PATTERN,
    indentationRules: C_STYLE_INDENTATION_RULES,
    onEnterRules: JS_TS_ON_ENTER_RULES,
    autoClosingPairs: JS_TS_AUTO_CLOSING_PAIRS,
    surroundingPairs: JS_TS_SURROUNDING_PAIRS,
    colorizedBracketPairs: C_STYLE_BRACKETS,
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  typescript: {
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: C_STYLE_BRACKETS,
    wordPattern: CODE_WORD_PATTERN,
    indentationRules: C_STYLE_INDENTATION_RULES,
    onEnterRules: JS_TS_ON_ENTER_RULES,
    autoClosingPairs: JS_TS_AUTO_CLOSING_PAIRS,
    surroundingPairs: JS_TS_SURROUNDING_PAIRS,
    colorizedBracketPairs: C_STYLE_BRACKETS,
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  json: {
    brackets: [
      ["{", "}"],
      ["[", "]"],
    ],
    wordPattern: /(-?\d*\.\d\w*)|([^\s",:{}[\]]+)/,
    indentationRules: {
      increaseIndentPattern: /^.*[{[]\s*$/,
      decreaseIndentPattern: /^\s*[}\]]/,
    },
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: '"', close: '"', notIn: ["string"] },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: '"', close: '"' },
    ],
    colorizedBracketPairs: [
      ["{", "}"],
      ["[", "]"],
    ],
    autoCloseBefore: ",:]}\n\t ",
  },
  html: {
    comments: { blockComment: ["<!--", "-->"] },
    brackets: [
      ["<!--", "-->"],
      ["<", ">"],
      ["{", "}"],
      ["[", "]"],
      ["(", ")"],
    ],
    wordPattern: /(-?\d*\.\d\w*)|([^`~!@#$%^&*()\-=+[{\]}\\|;:'",.<>/?\s]+)/,
    indentationRules: {
      increaseIndentPattern:
        /<(?!area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)[a-zA-Z][\w-]*(?:\s[^>]*)?>(?!.*<\/[a-zA-Z][\w-]*>)\s*$/,
      decreaseIndentPattern: /^\s*<\/[a-zA-Z][\w-]*>/,
    },
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"', notIn: ["string", "comment"] },
      { open: "'", close: "'", notIn: ["string", "comment"] },
    ],
    surroundingPairs: [
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "<", close: ">" },
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
    ],
    colorizedBracketPairs: C_STYLE_BRACKETS,
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  css: {
    comments: { blockComment: ["/*", "*/"] },
    brackets: C_STYLE_BRACKETS,
    wordPattern: /(#?-?\d*\.\d\w*%?)|([@#!.:]?[\w-?]+%?)|[@#!.]/,
    indentationRules: {
      increaseIndentPattern: /^.*\{\s*$/,
      decreaseIndentPattern: /^\s*\}/,
    },
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"', notIn: ["string", "comment"] },
      { open: "'", close: "'", notIn: ["string", "comment"] },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
    colorizedBracketPairs: C_STYLE_BRACKETS,
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  python: {
    comments: { lineComment: "#" },
    brackets: C_STYLE_BRACKETS,
    wordPattern: CODE_WORD_PATTERN,
    indentationRules: {
      increaseIndentPattern:
        /^\s*(?:def|class|for|if|elif|else|while|try|with|finally|except|async\s+(?:def|for|with)|match|case)\b.*:\s*(?:#.*)?$|^((?!#).)*[[{(]\s*(?:#.*)?$/,
      decreaseIndentPattern:
        /^\s*(?:elif\b.*:|else\s*:|except\b.*:|finally\s*:|[}\])])/,
    },
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "'", close: "'", notIn: ["string", "comment"] },
      { open: '"', close: '"', notIn: ["string", "comment"] },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "'", close: "'" },
      { open: '"', close: '"' },
    ],
    colorizedBracketPairs: C_STYLE_BRACKETS,
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  glsl: {
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: C_STYLE_BRACKETS,
    wordPattern: CODE_WORD_PATTERN,
    indentationRules: C_STYLE_INDENTATION_RULES,
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"', notIn: ["string", "comment"] },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
    ],
    colorizedBracketPairs: C_STYLE_BRACKETS,
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  wgsl: {
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: C_STYLE_BRACKETS,
    wordPattern: CODE_WORD_PATTERN,
    indentationRules: C_STYLE_INDENTATION_RULES,
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"', notIn: ["string", "comment"] },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "<", close: ">" },
      { open: '"', close: '"' },
    ],
    colorizedBracketPairs: C_STYLE_BRACKETS,
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  markdown: {
    comments: { blockComment: ["<!--", "-->"] },
    brackets: C_STYLE_BRACKETS,
    wordPattern: /[^\s`~!@#$%^&*()\-=+[{\]}\\|;:'",.<>/?]+/,
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "<", close: ">" },
      { open: "`", close: "`", notIn: ["string", "comment"] },
    ],
    surroundingPairs: [
      { open: "(", close: ")" },
      { open: "[", close: "]" },
      { open: "{", close: "}" },
      { open: "`", close: "`" },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "*", close: "*" },
      { open: "_", close: "_" },
    ],
    colorizedBracketPairs: [
      ["[", "]"],
      ["(", ")"],
    ],
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
  plaintext: {
    brackets: [],
    wordPattern: /[^\s]+/,
    autoClosingPairs: [],
    surroundingPairs: [],
    colorizedBracketPairs: [],
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
  },
};

/**
 * Returns the built-in {@link LanguageConfiguration} for `languageId`, falling
 * back to `"plaintext"` when the language is unknown.
 */
export function getBuiltinLanguageConfiguration(
  languageId: string,
): LanguageConfiguration {
  const key = languageId.trim().toLowerCase();
  return (
    BUILTIN_LANGUAGE_CONFIGURATIONS[key] ??
    BUILTIN_LANGUAGE_CONFIGURATIONS.plaintext
  );
}

interface BracketMatcher {
  readonly text: string;
  readonly pairIndex: number;
  readonly isOpen: boolean;
}

interface ScannedBracketToken {
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
  readonly bracket: string;
  readonly pairIndex: number;
  readonly isOpen: boolean;
}

interface MatchedBracketPair {
  readonly openRange: Range;
  readonly closeRange: Range;
  readonly openBracket: string;
  readonly closeBracket: string;
  readonly depth: number;
  readonly colorIndex: number;
}

function testRegex(pattern: RegExp, text: string): boolean {
  pattern.lastIndex = 0;
  return pattern.test(text);
}

function scopeMatchesName(scope: string, target: string): boolean {
  const normalizedScope = scope.trim().toLowerCase();
  const normalizedTarget = target.trim().toLowerCase();
  if (normalizedScope === normalizedTarget) {
    return true;
  }
  const segments = normalizedScope.split(/[.\s-]+/);
  return segments.includes(normalizedTarget);
}

function isIgnoredBracketScope(scope: string | null): boolean {
  if (scope === null || scope.length === 0) {
    return false;
  }
  return (
    scopeMatchesName(scope, "string") ||
    scopeMatchesName(scope, "comment") ||
    scopeMatchesName(scope, "regexp") ||
    scopeMatchesName(scope, "regex")
  );
}

function isScopeExcluded(
  notIn: readonly string[] | undefined,
  scope: string | null,
): boolean {
  if (!notIn || notIn.length === 0 || scope === null || scope.length === 0) {
    return false;
  }
  for (const excluded of notIn) {
    if (scopeMatchesName(scope, excluded)) {
      return true;
    }
  }
  return false;
}

function getValidBracketPairs(
  pairs: readonly CharacterPair[] | undefined,
): CharacterPair[] {
  if (!pairs || pairs.length === 0) {
    return [];
  }
  const valid: CharacterPair[] = [];
  for (const pair of pairs) {
    if (pair[0].length > 0 && pair[1].length > 0 && pair[0] !== pair[1]) {
      valid.push(pair);
    }
  }
  return valid;
}

function buildBracketMatchers(
  pairs: readonly CharacterPair[],
): BracketMatcher[] {
  const matchers: BracketMatcher[] = [];
  for (let i = 0; i < pairs.length; i++) {
    matchers.push({ text: pairs[i][0], pairIndex: i, isOpen: true });
    matchers.push({ text: pairs[i][1], pairIndex: i, isOpen: false });
  }
  matchers.sort((a, b) => b.text.length - a.text.length);
  return matchers;
}

function scanLineBrackets(
  lineNumber: number,
  lineContent: string,
  matchers: readonly BracketMatcher[],
  scopeChecker?: BracketTokenScopeChecker,
): ScannedBracketToken[] {
  const tokens: ScannedBracketToken[] = [];
  let idx = 0;
  while (idx < lineContent.length) {
    let matched: BracketMatcher | null = null;
    for (const candidate of matchers) {
      if (lineContent.startsWith(candidate.text, idx)) {
        matched = candidate;
        break;
      }
    }
    if (matched) {
      const startColumn = idx + 1;
      const endColumn = startColumn + matched.text.length;
      const ignored =
        scopeChecker !== undefined &&
        isIgnoredBracketScope(scopeChecker(lineNumber, startColumn));
      if (!ignored) {
        tokens.push({
          lineNumber,
          startColumn,
          endColumn,
          bracket: matched.text,
          pairIndex: matched.pairIndex,
          isOpen: matched.isOpen,
        });
      }
      idx += matched.text.length;
    } else {
      idx++;
    }
  }
  return tokens;
}

function tokenToRange(token: ScannedBracketToken): Range {
  return new Range(
    token.lineNumber,
    token.startColumn,
    token.lineNumber,
    token.endColumn,
  );
}

function scanMatchedPairs(
  model: ITextModel,
  pairs: readonly CharacterPair[],
  matchers: readonly BracketMatcher[],
  scopeChecker?: BracketTokenScopeChecker,
): MatchedBracketPair[] {
  const lineCount = model.getLineCount();
  const stack: Array<{
    readonly token: ScannedBracketToken;
    readonly depth: number;
  }> = [];
  const matchedPairs: MatchedBracketPair[] = [];

  for (let line = 1; line <= lineCount; line++) {
    const tokens = scanLineBrackets(
      line,
      model.getLineContent(line),
      matchers,
      scopeChecker,
    );
    for (const token of tokens) {
      if (token.isOpen) {
        stack.push({ token, depth: stack.length });
      } else {
        let matchIndex = -1;
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].token.pairIndex === token.pairIndex) {
            matchIndex = i;
            break;
          }
        }
        if (matchIndex !== -1) {
          const openEntry = stack[matchIndex];
          stack.length = matchIndex;
          const pair = pairs[token.pairIndex];
          matchedPairs.push({
            openRange: tokenToRange(openEntry.token),
            closeRange: tokenToRange(token),
            openBracket: pair[0],
            closeBracket: pair[1],
            depth: openEntry.depth,
            colorIndex: openEntry.depth % DEFAULT_BRACKET_COLOR_POOL_SIZE,
          });
        }
      }
    }
  }
  return matchedPairs;
}

function findPartnerForToken(
  model: ITextModel,
  seed: ScannedBracketToken,
  pairs: readonly CharacterPair[],
  matchers: readonly BracketMatcher[],
  scopeChecker?: BracketTokenScopeChecker,
): BracketMatchResult | null {
  const pair = pairs[seed.pairIndex];
  const lineCount = model.getLineCount();

  if (seed.isOpen) {
    let depth = 1;
    for (let line = seed.lineNumber; line <= lineCount; line++) {
      const tokens = scanLineBrackets(
        line,
        model.getLineContent(line),
        matchers,
        scopeChecker,
      );
      for (const token of tokens) {
        if (line === seed.lineNumber && token.startColumn < seed.endColumn) {
          continue;
        }
        if (token.pairIndex !== seed.pairIndex) {
          continue;
        }
        if (token.isOpen) {
          depth++;
        } else {
          depth--;
          if (depth === 0) {
            return {
              openRange: tokenToRange(seed),
              closeRange: tokenToRange(token),
              openBracket: pair[0],
              closeBracket: pair[1],
            };
          }
        }
      }
    }
    return null;
  }

  let depth = 1;
  for (let line = seed.lineNumber; line >= 1; line--) {
    const tokens = scanLineBrackets(
      line,
      model.getLineContent(line),
      matchers,
      scopeChecker,
    );
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i];
      if (line === seed.lineNumber && token.endColumn > seed.startColumn) {
        continue;
      }
      if (token.pairIndex !== seed.pairIndex) {
        continue;
      }
      if (!token.isOpen) {
        depth++;
      } else {
        depth--;
        if (depth === 0) {
          return {
            openRange: tokenToRange(token),
            closeRange: tokenToRange(seed),
            openBracket: pair[0],
            closeBracket: pair[1],
          };
        }
      }
    }
  }
  return null;
}

/**
 * Stateless controller providing bracket matching, jump-to-matching-bracket,
 * rainbow bracket pair colorization, and multi-line bracket pair guide
 * computation.
 */
export class BracketController {
  /**
   * Finds the matching bracket pair for `position` under `config`.
   *
   * Inspects any bracket starting at the cursor and immediately preceding the
   * cursor. When `mode === "always"` and no bracket is adjacent to `position`,
   * locates the innermost enclosing bracket pair. Returns `null` when
   * `mode === "never"` or no match exists.
   */
  findMatchingBracket(
    model: ITextModel,
    position: IPosition,
    config: LanguageConfiguration,
    scopeChecker?: BracketTokenScopeChecker,
    mode: "never" | "near" | "always" = "always",
  ): BracketMatchResult | null {
    if (mode === "never") {
      return null;
    }
    const pairs = getValidBracketPairs(config.brackets);
    if (pairs.length === 0) {
      return null;
    }

    const pos = model.validatePosition(position);
    const matchers = buildBracketMatchers(pairs);
    const lineTokens = scanLineBrackets(
      pos.lineNumber,
      model.getLineContent(pos.lineNumber),
      matchers,
      scopeChecker,
    );

    const atCursor = lineTokens.find(
      (token) =>
        pos.column >= token.startColumn && pos.column < token.endColumn,
    );
    if (atCursor) {
      const matched = findPartnerForToken(
        model,
        atCursor,
        pairs,
        matchers,
        scopeChecker,
      );
      if (matched) {
        return matched;
      }
    }

    const beforeCursor = lineTokens.find(
      (token) => token.endColumn === pos.column,
    );
    if (beforeCursor) {
      const matched = findPartnerForToken(
        model,
        beforeCursor,
        pairs,
        matchers,
        scopeChecker,
      );
      if (matched) {
        return matched;
      }
    }

    if (mode === "near") {
      return null;
    }

    const matchedPairs = scanMatchedPairs(model, pairs, matchers, scopeChecker);
    let innermost: MatchedBracketPair | null = null;
    for (const pair of matchedPairs) {
      const encloses =
        Position.isBeforeOrEqual(pair.openRange.getEndPosition(), pos) &&
        Position.isBeforeOrEqual(pos, pair.closeRange.getStartPosition());
      if (!encloses) {
        continue;
      }
      if (
        innermost === null ||
        Position.compare(
          pair.openRange.getStartPosition(),
          innermost.openRange.getStartPosition(),
        ) > 0
      ) {
        innermost = pair;
      }
    }

    if (!innermost) {
      return null;
    }
    return {
      openRange: innermost.openRange,
      closeRange: innermost.closeRange,
      openBracket: innermost.openBracket,
      closeBracket: innermost.closeBracket,
    };
  }

  /**
   * Computes the target cursor {@link Position} when jumping to the matching
   * bracket from `position`, or `null` if no matching bracket exists.
   */
  jumpToMatchingBracket(
    model: ITextModel,
    position: IPosition,
    config: LanguageConfiguration,
    scopeChecker?: BracketTokenScopeChecker,
  ): Position | null {
    const pos = model.validatePosition(position);
    const match = this.findMatchingBracket(
      model,
      pos,
      config,
      scopeChecker,
      "always",
    );
    if (!match) {
      return null;
    }
    if (match.closeRange.containsPosition(pos)) {
      return match.openRange.getStartPosition();
    }
    return match.closeRange.getStartPosition();
  }

  /**
   * Computes rainbow bracket colorization tokens for lines in `[startLine, endLine]`.
   *
   * Scans from line 1 so nesting depths entering `startLine` are exact, flags
   * unmatched closing brackets with `isUnexpected: true`, and supports either
   * a shared color pool or independent pools per bracket pair type.
   */
  computeLineBracketColorizations(
    model: ITextModel,
    startLine: number,
    endLine: number,
    config: LanguageConfiguration,
    options?: BracketColorizationOptions,
  ): Map<number, ColorizedBracketToken[]> {
    const result = new Map<number, ColorizedBracketToken[]>();
    const pairs = getValidBracketPairs(
      config.colorizedBracketPairs ?? config.brackets,
    );
    const lineCount = model.getLineCount();
    const clampedStart = Math.max(1, Math.floor(startLine));
    const clampedEnd = Math.min(lineCount, Math.floor(endLine));
    if (pairs.length === 0 || clampedStart > clampedEnd) {
      return result;
    }

    const independent = options?.independentColorPoolPerBracketType ?? false;
    const poolSize = Math.max(
      1,
      Math.floor(options?.poolSize ?? DEFAULT_BRACKET_COLOR_POOL_SIZE),
    );
    const scopeChecker = options?.scopeChecker;
    const matchers = buildBracketMatchers(pairs);

    const sharedStack: Array<{
      readonly pairIndex: number;
      readonly depth: number;
      readonly colorIndex: number;
    }> = [];
    const independentStacks: number[][] = Array.from(
      { length: pairs.length },
      () => [],
    );

    for (let line = 1; line <= clampedEnd; line++) {
      const tokens = scanLineBrackets(
        line,
        model.getLineContent(line),
        matchers,
        scopeChecker,
      );
      const lineOut: ColorizedBracketToken[] = [];

      for (const token of tokens) {
        let depth: number;
        let colorIndex: number;
        let isUnexpected = false;

        if (independent) {
          const pairStack = independentStacks[token.pairIndex];
          if (token.isOpen) {
            depth = pairStack.length;
            colorIndex = depth % poolSize;
            pairStack.push(depth);
          } else if (pairStack.length > 0) {
            depth = pairStack.pop()!;
            colorIndex = depth % poolSize;
          } else {
            depth = -1;
            colorIndex = -1;
            isUnexpected = true;
          }
        } else if (token.isOpen) {
          depth = sharedStack.length;
          colorIndex = depth % poolSize;
          sharedStack.push({ pairIndex: token.pairIndex, depth, colorIndex });
        } else {
          let matchIndex = -1;
          for (let i = sharedStack.length - 1; i >= 0; i--) {
            if (sharedStack[i].pairIndex === token.pairIndex) {
              matchIndex = i;
              break;
            }
          }
          if (matchIndex !== -1) {
            const matched = sharedStack[matchIndex];
            sharedStack.length = matchIndex;
            depth = matched.depth;
            colorIndex = matched.colorIndex;
          } else {
            depth = -1;
            colorIndex = -1;
            isUnexpected = true;
          }
        }

        if (line >= clampedStart) {
          lineOut.push({
            lineNumber: line,
            startColumn: token.startColumn,
            endColumn: token.endColumn,
            bracket: token.bracket,
            depth,
            colorIndex,
            isUnexpected,
          });
        }
      }

      if (line >= clampedStart && lineOut.length > 0) {
        result.set(line, lineOut);
      }
    }

    return result;
  }

  /**
   * Computes multi-line bracket pair guide scopes intersecting `[startLine, endLine]`,
   * marking the innermost enclosing multi-line pair around `cursorPosition` as active.
   */
  computeBracketGuides(
    model: ITextModel,
    startLine: number,
    endLine: number,
    cursorPosition: IPosition,
    config: LanguageConfiguration,
    scopeChecker?: BracketTokenScopeChecker,
  ): BracketGuideRange[] {
    const pairs = getValidBracketPairs(
      config.colorizedBracketPairs ?? config.brackets,
    );
    const lineCount = model.getLineCount();
    const clampedStart = Math.max(1, Math.floor(startLine));
    const clampedEnd = Math.min(lineCount, Math.floor(endLine));
    if (pairs.length === 0 || clampedStart > clampedEnd) {
      return [];
    }

    const cursor = model.validatePosition(cursorPosition);
    const matchers = buildBracketMatchers(pairs);
    const allMatched = scanMatchedPairs(model, pairs, matchers, scopeChecker);
    const multiLine = allMatched.filter(
      (pair) => pair.closeRange.endLineNumber > pair.openRange.startLineNumber,
    );

    let activePair: MatchedBracketPair | null = null;
    for (const pair of multiLine) {
      const encloses =
        Position.isBeforeOrEqual(pair.openRange.getStartPosition(), cursor) &&
        Position.isBeforeOrEqual(cursor, pair.closeRange.getEndPosition());
      if (!encloses) {
        continue;
      }
      if (
        activePair === null ||
        Position.compare(
          pair.openRange.getStartPosition(),
          activePair.openRange.getStartPosition(),
        ) > 0
      ) {
        activePair = pair;
      }
    }

    const inWindow = multiLine.filter(
      (pair) =>
        pair.closeRange.endLineNumber >= clampedStart &&
        pair.openRange.startLineNumber <= clampedEnd,
    );

    inWindow.sort((a, b) => {
      const startDiff = Position.compare(
        a.openRange.getStartPosition(),
        b.openRange.getStartPosition(),
      );
      if (startDiff !== 0) {
        return startDiff;
      }
      return Position.compare(
        a.closeRange.getEndPosition(),
        b.closeRange.getEndPosition(),
      );
    });

    return inWindow.map((pair) => ({
      startLineNumber: pair.openRange.startLineNumber,
      startColumn: pair.openRange.startColumn,
      endLineNumber: pair.closeRange.endLineNumber,
      endColumn: pair.closeRange.endColumn,
      depth: pair.depth,
      colorIndex: pair.colorIndex,
      isActive: pair === activePair,
    }));
  }
}

function isQuotePair(pair: IAutoClosingPair): boolean {
  return pair.open === pair.close;
}

function findSurroundingPair(
  typedChar: string,
  config: LanguageConfiguration,
  options: ComputedEditorOptions,
): IAutoClosingPair | null {
  if (options.autoSurround === "never") {
    return null;
  }
  const candidates = config.surroundingPairs ?? config.autoClosingPairs ?? [];
  for (const pair of candidates) {
    if (pair.open !== typedChar) {
      continue;
    }
    if (options.autoSurround === "quotes" && !isQuotePair(pair)) {
      continue;
    }
    if (options.autoSurround === "brackets" && isQuotePair(pair)) {
      continue;
    }
    return pair;
  }
  return null;
}

function canAutoCloseBefore(
  nextChar: string,
  policy: ComputedEditorOptions["autoClosingBrackets"],
  config: LanguageConfiguration,
): boolean {
  if (policy === "never") {
    return false;
  }
  if (policy === "always") {
    return true;
  }
  if (nextChar.length === 0) {
    return true;
  }
  if (policy === "beforeWhitespace") {
    return /\s/.test(nextChar);
  }
  const allowedBefore = config.autoCloseBefore ?? DEFAULT_AUTO_CLOSE_BEFORE;
  return allowedBefore.includes(nextChar);
}

/**
 * Stateless controller handling auto-surround, closing-delimiter overtype skip,
 * auto-closing pair insertion, and paired backspace deletion.
 */
export class AutoClosingController {
  /**
   * Computes an {@link AutoClosingEditPlan} when typing `typedChar` across one
   * or more editor `selections`.
   *
   * Supports auto-surround on non-empty selections, overtype skip-over when the
   * character right of a collapsed cursor matches a closing pair delimiter, and
   * auto-closing pair insertion honoring bracket/quote policies and `notIn`
   * token scopes.
   */
  handleType(
    model: ITextModel,
    selections: readonly Selection[],
    typedChar: string,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
    scopeChecker?: BracketTokenScopeChecker,
  ): AutoClosingEditPlan {
    if (selections.length === 0 || typedChar.length === 0) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }

    const indexed = selections.map((selection, index) => ({
      index,
      selection,
    }));
    indexed.sort((a, b) =>
      Range.compareRangesUsingStarts(a.selection, b.selection),
    );

    const autoClosingPairs = config.autoClosingPairs ?? [];
    const closingPairExists = autoClosingPairs.some(
      (pair) => pair.close === typedChar,
    );
    const openingAutoClosePair =
      autoClosingPairs.find((pair) => pair.open === typedChar) ?? null;
    const surroundPair = findSurroundingPair(typedChar, config, options);

    const edits: IIdentifiedSingleEditOperation[] = [];
    const nextByIndex = new Array<Selection>(selections.length);
    const lineDeltas = new Map<number, number>();
    let anyHandled = false;

    for (const { index, selection } of indexed) {
      const startDelta = lineDeltas.get(selection.startLineNumber) ?? 0;

      if (!selection.isEmpty()) {
        if (surroundPair) {
          anyHandled = true;
          const selectedText = model.getValueInRange(selection);
          edits.push({
            range: selection,
            text: surroundPair.open + selectedText + surroundPair.close,
          });
          const newStartCol =
            selection.startColumn + startDelta + surroundPair.open.length;
          if (selection.startLineNumber === selection.endLineNumber) {
            const newEndCol =
              selection.endColumn + startDelta + surroundPair.open.length;
            nextByIndex[index] = Selection.createWithDirection(
              selection.startLineNumber,
              newStartCol,
              selection.endLineNumber,
              newEndCol,
              selection.getDirection(),
            );
            lineDeltas.set(
              selection.startLineNumber,
              startDelta + surroundPair.open.length + surroundPair.close.length,
            );
          } else {
            nextByIndex[index] = Selection.createWithDirection(
              selection.startLineNumber,
              newStartCol,
              selection.endLineNumber,
              selection.endColumn,
              selection.getDirection(),
            );
            lineDeltas.set(
              selection.startLineNumber,
              startDelta + surroundPair.open.length,
            );
            const endDelta = lineDeltas.get(selection.endLineNumber) ?? 0;
            lineDeltas.set(
              selection.endLineNumber,
              endDelta + surroundPair.close.length,
            );
          }
        } else {
          edits.push({ range: selection, text: typedChar });
          const nextCol = selection.startColumn + startDelta + typedChar.length;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            nextCol,
            selection.startLineNumber,
            nextCol,
          );
          if (selection.startLineNumber === selection.endLineNumber) {
            const removed = selection.endColumn - selection.startColumn;
            lineDeltas.set(
              selection.startLineNumber,
              startDelta + typedChar.length - removed,
            );
          }
        }
        continue;
      }

      const lineContent = model.getLineContent(selection.startLineNumber);
      const offsetInLine = selection.startColumn - 1;
      const rightText = lineContent.slice(
        offsetInLine,
        offsetInLine + typedChar.length,
      );

      // 1. Overtype skip-over when next text matches a closing pair delimiter
      if (
        options.autoClosingOvertype !== "never" &&
        closingPairExists &&
        rightText === typedChar
      ) {
        anyHandled = true;
        const nextCol = selection.startColumn + startDelta + typedChar.length;
        nextByIndex[index] = new Selection(
          selection.startLineNumber,
          nextCol,
          selection.startLineNumber,
          nextCol,
        );
        continue;
      }

      // 2. Auto-close opening bracket or quote pair
      if (openingAutoClosePair) {
        const policy = isQuotePair(openingAutoClosePair)
          ? options.autoClosingQuotes
          : options.autoClosingBrackets;
        const nextChar = lineContent.slice(offsetInLine, offsetInLine + 1);
        const scope =
          scopeChecker !== undefined
            ? scopeChecker(selection.startLineNumber, selection.startColumn)
            : null;
        if (
          canAutoCloseBefore(nextChar, policy, config) &&
          !isScopeExcluded(openingAutoClosePair.notIn, scope)
        ) {
          anyHandled = true;
          edits.push({
            range: new Range(
              selection.startLineNumber,
              selection.startColumn,
              selection.startLineNumber,
              selection.startColumn,
            ),
            text: openingAutoClosePair.open + openingAutoClosePair.close,
          });
          const cursorCol =
            selection.startColumn +
            startDelta +
            openingAutoClosePair.open.length;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            cursorCol,
            selection.startLineNumber,
            cursorCol,
          );
          lineDeltas.set(
            selection.startLineNumber,
            startDelta +
              openingAutoClosePair.open.length +
              openingAutoClosePair.close.length,
          );
          continue;
        }
      }

      // Fallback plain character insertion (only emitted if another cursor was handled)
      edits.push({
        range: new Range(
          selection.startLineNumber,
          selection.startColumn,
          selection.startLineNumber,
          selection.startColumn,
        ),
        text: typedChar,
      });
      const nextCol = selection.startColumn + startDelta + typedChar.length;
      nextByIndex[index] = new Selection(
        selection.startLineNumber,
        nextCol,
        selection.startLineNumber,
        nextCol,
      );
      lineDeltas.set(selection.startLineNumber, startDelta + typedChar.length);
    }

    if (!anyHandled) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }
    return { handled: true, edits, nextSelections: nextByIndex };
  }

  /**
   * Computes an {@link AutoClosingEditPlan} for Backspace, atomically deleting
   * both opening and closing characters when a collapsed cursor sits directly
   * between a matching auto-closing pair.
   */
  handleBackspace(
    model: ITextModel,
    selections: readonly Selection[],
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): AutoClosingEditPlan {
    if (
      selections.length === 0 ||
      options.autoClosingDelete === "never" ||
      !config.autoClosingPairs ||
      config.autoClosingPairs.length === 0
    ) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }

    const indexed = selections.map((selection, index) => ({
      index,
      selection,
    }));
    indexed.sort((a, b) =>
      Range.compareRangesUsingStarts(a.selection, b.selection),
    );

    const edits: IIdentifiedSingleEditOperation[] = [];
    const nextByIndex = new Array<Selection>(selections.length);
    const lineDeltas = new Map<number, number>();
    let anyHandled = false;

    for (const { index, selection } of indexed) {
      const startDelta = lineDeltas.get(selection.startLineNumber) ?? 0;

      if (selection.isEmpty()) {
        const lineContent = model.getLineContent(selection.startLineNumber);
        const offset = selection.startColumn - 1;
        let matchedPair: IAutoClosingPair | null = null;

        for (const pair of config.autoClosingPairs) {
          if (
            offset >= pair.open.length &&
            lineContent.slice(offset - pair.open.length, offset) ===
              pair.open &&
            lineContent.slice(offset, offset + pair.close.length) === pair.close
          ) {
            matchedPair = pair;
            break;
          }
        }

        if (matchedPair) {
          anyHandled = true;
          const deleteStartCol =
            selection.startColumn - matchedPair.open.length;
          const deleteEndCol = selection.startColumn + matchedPair.close.length;
          edits.push({
            range: new Range(
              selection.startLineNumber,
              deleteStartCol,
              selection.startLineNumber,
              deleteEndCol,
            ),
            text: "",
          });
          const nextCol = deleteStartCol + startDelta;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            nextCol,
            selection.startLineNumber,
            nextCol,
          );
          lineDeltas.set(
            selection.startLineNumber,
            startDelta - (matchedPair.open.length + matchedPair.close.length),
          );
          continue;
        }

        if (selection.startColumn > 1) {
          const deleteStartCol = selection.startColumn - 1;
          edits.push({
            range: new Range(
              selection.startLineNumber,
              deleteStartCol,
              selection.startLineNumber,
              selection.startColumn,
            ),
            text: "",
          });
          const nextCol = deleteStartCol + startDelta;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            nextCol,
            selection.startLineNumber,
            nextCol,
          );
          lineDeltas.set(selection.startLineNumber, startDelta - 1);
        } else {
          nextByIndex[index] = selection;
        }
      } else {
        edits.push({ range: selection, text: "" });
        const nextCol = selection.startColumn + startDelta;
        nextByIndex[index] = new Selection(
          selection.startLineNumber,
          nextCol,
          selection.startLineNumber,
          nextCol,
        );
        if (selection.startLineNumber === selection.endLineNumber) {
          const removed = selection.endColumn - selection.startColumn;
          lineDeltas.set(selection.startLineNumber, startDelta - removed);
        }
      }
    }

    if (!anyHandled) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }
    return { handled: true, edits, nextSelections: nextByIndex };
  }
}

function getLeadingWhitespace(line: string): string {
  let i = 0;
  while (i < line.length && (line[i] === " " || line[i] === "\t")) {
    i++;
  }
  return line.slice(0, i);
}

function getIndentUnit(options: {
  readonly tabSize: number;
  readonly insertSpaces: boolean;
}): string {
  return options.insertSpaces ? " ".repeat(Math.max(1, options.tabSize)) : "\t";
}

function indentString(
  indent: string,
  options: { readonly tabSize: number; readonly insertSpaces: boolean },
): string {
  return indent + getIndentUnit(options);
}

function outdentString(
  indent: string,
  options: { readonly tabSize: number; readonly insertSpaces: boolean },
): string {
  if (indent.length === 0) {
    return "";
  }
  if (indent.endsWith("\t")) {
    return indent.slice(0, -1);
  }
  const tabSize = Math.max(1, options.tabSize);
  let trailingSpaces = 0;
  for (let i = indent.length - 1; i >= 0 && indent[i] === " "; i--) {
    trailingSpaces++;
  }
  const removeCount = Math.min(trailingSpaces, tabSize);
  return indent.slice(0, indent.length - removeCount);
}

function findSplitBracketPair(
  beforeText: string,
  afterText: string,
  config: LanguageConfiguration,
): {
  readonly pair: CharacterPair;
  readonly leadingAfterWhitespace: number;
} | null {
  const pairs = getValidBracketPairs(config.brackets);
  const trimmedBefore = beforeText.trimEnd();
  const leadingAfterWhitespace =
    afterText.length - afterText.trimStart().length;
  const trimmedAfter = afterText.slice(leadingAfterWhitespace);

  for (const pair of pairs) {
    if (trimmedBefore.endsWith(pair[0]) && trimmedAfter.startsWith(pair[1])) {
      return { pair, leadingAfterWhitespace };
    }
  }
  return null;
}

function endsWithOpeningBracket(
  text: string,
  config: LanguageConfiguration,
): boolean {
  const trimmed = text.trimEnd();
  const pairs = getValidBracketPairs(config.brackets);
  for (const pair of pairs) {
    if (trimmed.endsWith(pair[0])) {
      return true;
    }
  }
  return false;
}

function startsWithClosingBracket(
  text: string,
  config: LanguageConfiguration,
): boolean {
  const trimmed = text.trimStart();
  const pairs = getValidBracketPairs(config.brackets);
  for (const pair of pairs) {
    if (trimmed.startsWith(pair[1])) {
      return true;
    }
  }
  return false;
}

function findMatchingOpeningBracketIndent(
  model: ITextModel,
  lineNumber: number,
  closingBracket: string,
  config: LanguageConfiguration,
): string | null {
  const pairs = getValidBracketPairs(config.brackets);
  const pairIndex = pairs.findIndex((pair) => pair[1] === closingBracket);
  if (pairIndex === -1) {
    return null;
  }
  const matchers = buildBracketMatchers(pairs);
  let depth = 1;
  for (let line = lineNumber - 1; line >= 1; line--) {
    const lineContent = model.getLineContent(line);
    const tokens = scanLineBrackets(line, lineContent, matchers);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i];
      if (token.pairIndex !== pairIndex) {
        continue;
      }
      if (!token.isOpen) {
        depth++;
      } else {
        depth--;
        if (depth === 0) {
          return getLeadingWhitespace(lineContent);
        }
      }
    }
  }
  return null;
}

function toEditOperations(
  edits: readonly TextEdit[],
): IIdentifiedSingleEditOperation[] {
  return edits.map((edit) => ({
    range: edit.range,
    text: edit.text,
  }));
}

/**
 * Stateless controller providing Enter auto-indentation, electric outdent,
 * range re-indentation, and asynchronous/synchronous formatting provider hooks.
 */
export class AutoIndentController {
  /**
   * Computes the atomic newline + indentation edit and resulting selection for
   * pressing Enter at `selection`.
   */
  computeEnterEdit(
    model: ITextModel,
    selection: Selection,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): AutoIndentEnterResult {
    const range = model.validateRange(selection);
    const eol = model.getEOL();
    const startLine = range.startLineNumber;
    const startCol = range.startColumn;
    const endLine = range.endLineNumber;
    const endCol = range.endColumn;

    const startLineContent = model.getLineContent(startLine);
    const endLineContent = model.getLineContent(endLine);
    const beforeText = startLineContent.slice(0, startCol - 1);
    const afterText = endLineContent.slice(endCol - 1);
    const previousLineText =
      startLine > 1 ? model.getLineContent(startLine - 1) : "";
    const baseIndent = getLeadingWhitespace(beforeText);

    if (options.autoIndent === "none") {
      return {
        edits: [{ range, text: eol }],
        nextSelection: new Selection(startLine + 1, 1, startLine + 1, 1),
      };
    }

    if (options.autoIndent === "keep") {
      return {
        edits: [{ range, text: eol + baseIndent }],
        nextSelection: new Selection(
          startLine + 1,
          baseIndent.length + 1,
          startLine + 1,
          baseIndent.length + 1,
        ),
      };
    }

    // Evaluate onEnterRules in "advanced" and "full" modes
    if (
      (options.autoIndent === "advanced" || options.autoIndent === "full") &&
      config.onEnterRules
    ) {
      for (const rule of config.onEnterRules) {
        if (!testRegex(rule.beforeText, beforeText)) {
          continue;
        }
        if (rule.afterText && !testRegex(rule.afterText, afterText)) {
          continue;
        }
        if (
          rule.previousLineText &&
          !testRegex(rule.previousLineText, previousLineText)
        ) {
          continue;
        }

        const removeCount = rule.action.removeText ?? 0;
        const adjustedIndent =
          removeCount > 0
            ? baseIndent.slice(0, Math.max(0, baseIndent.length - removeCount))
            : baseIndent;
        const appendText = rule.action.appendText ?? "";

        if (rule.action.indentAction === IndentAction.IndentOutdent) {
          const middleIndent =
            indentString(adjustedIndent, options) + appendText;
          return {
            edits: [{ range, text: eol + middleIndent + eol + adjustedIndent }],
            nextSelection: new Selection(
              startLine + 1,
              middleIndent.length + 1,
              startLine + 1,
              middleIndent.length + 1,
            ),
          };
        }

        let targetIndent: string;
        if (rule.action.indentAction === IndentAction.Indent) {
          targetIndent = indentString(adjustedIndent, options) + appendText;
        } else if (rule.action.indentAction === IndentAction.Outdent) {
          targetIndent = outdentString(adjustedIndent, options) + appendText;
        } else {
          targetIndent = adjustedIndent + appendText;
        }

        return {
          edits: [{ range, text: eol + targetIndent }],
          nextSelection: new Selection(
            startLine + 1,
            targetIndent.length + 1,
            startLine + 1,
            targetIndent.length + 1,
          ),
        };
      }
    }

    // Bracket-pair split ({|}, [|], (|))
    const splitBracket = findSplitBracketPair(beforeText, afterText, config);
    if (splitBracket) {
      const middleIndent = indentString(baseIndent, options);
      const editRange =
        splitBracket.leadingAfterWhitespace > 0
          ? new Range(
              startLine,
              startCol,
              endLine,
              endCol + splitBracket.leadingAfterWhitespace,
            )
          : range;
      return {
        edits: [
          { range: editRange, text: eol + middleIndent + eol + baseIndent },
        ],
        nextSelection: new Selection(
          startLine + 1,
          middleIndent.length + 1,
          startLine + 1,
          middleIndent.length + 1,
        ),
      };
    }

    if (options.autoIndent === "brackets") {
      const targetIndent = endsWithOpeningBracket(beforeText, config)
        ? indentString(baseIndent, options)
        : baseIndent;
      return {
        edits: [{ range, text: eol + targetIndent }],
        nextSelection: new Selection(
          startLine + 1,
          targetIndent.length + 1,
          startLine + 1,
          targetIndent.length + 1,
        ),
      };
    }

    // "advanced" / "full" indentationRules evaluation
    const rules = config.indentationRules;
    const shouldIncrease = rules
      ? testRegex(rules.increaseIndentPattern, beforeText) ||
        (rules.indentNextLinePattern !== undefined &&
          testRegex(rules.indentNextLinePattern, beforeText))
      : endsWithOpeningBracket(beforeText, config);

    let targetIndent: string;
    if (shouldIncrease) {
      targetIndent = indentString(baseIndent, options);
    } else if (
      rules?.indentNextLinePattern &&
      startLine > 1 &&
      testRegex(rules.indentNextLinePattern, previousLineText) &&
      !testRegex(rules.increaseIndentPattern, previousLineText)
    ) {
      targetIndent = getLeadingWhitespace(previousLineText);
    } else {
      targetIndent = baseIndent;
    }

    return {
      edits: [{ range, text: eol + targetIndent }],
      nextSelection: new Selection(
        startLine + 1,
        targetIndent.length + 1,
        startLine + 1,
        targetIndent.length + 1,
      ),
    };
  }

  /**
   * Computes an indentation outdent edit when typing a closing bracket or
   * keyword matching `decreaseIndentPattern` on an indentation-only prefix.
   *
   * Supports both pre-insert (cursor at end of whitespace-only prefix) and
   * post-insert (cursor immediately after the just-typed character) invocation.
   */
  computeElectricOutdent(
    model: ITextModel,
    position: IPosition,
    typedChar: string,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): IIdentifiedSingleEditOperation | null {
    if (
      typedChar.length === 0 ||
      options.autoIndent === "none" ||
      options.autoIndent === "keep"
    ) {
      return null;
    }

    const pos = model.validatePosition(position);
    const lineContent = model.getLineContent(pos.lineNumber);
    const leadingWs = getLeadingWhitespace(lineContent);
    if (leadingWs.length === 0) {
      return null;
    }

    const beforeCursor = lineContent.slice(0, pos.column - 1);
    const afterCursor = lineContent.slice(pos.column - 1);
    if (afterCursor.trim().length > 0) {
      return null;
    }

    let candidateLine: string | null = null;
    let isWhitespacePrefix = false;

    if (beforeCursor === leadingWs) {
      candidateLine = beforeCursor + typedChar;
      isWhitespacePrefix = true;
    } else if (beforeCursor.endsWith(typedChar)) {
      const prefixBeforeTyped = beforeCursor.slice(
        0,
        beforeCursor.length - typedChar.length,
      );
      isWhitespacePrefix = prefixBeforeTyped === leadingWs;
      candidateLine = beforeCursor;
    }

    if (candidateLine === null) {
      return null;
    }

    const closingBrackets = getValidBracketPairs(config.brackets).map(
      (pair) => pair[1],
    );
    const isClosingBracket = closingBrackets.includes(typedChar);
    const matchesDecreaseRule =
      (options.autoIndent === "advanced" || options.autoIndent === "full") &&
      config.indentationRules !== undefined &&
      testRegex(config.indentationRules.decreaseIndentPattern, candidateLine);

    const shouldOutdent =
      matchesDecreaseRule || (isClosingBracket && isWhitespacePrefix);
    if (!shouldOutdent) {
      return null;
    }

    const matchedOpenIndent = isClosingBracket
      ? findMatchingOpeningBracketIndent(
          model,
          pos.lineNumber,
          typedChar,
          config,
        )
      : null;
    const targetIndent =
      matchedOpenIndent !== null
        ? matchedOpenIndent
        : outdentString(leadingWs, options);

    if (targetIndent === leadingWs) {
      return null;
    }

    return {
      range: new Range(pos.lineNumber, 1, pos.lineNumber, leadingWs.length + 1),
      text: targetIndent,
    };
  }

  /**
   * Computes minimal leading-whitespace replacement edits to re-indent lines in
   * `[startLine, endLine]` according to `config` and `options`.
   */
  reindentLines(
    model: ITextModel,
    startLine: number,
    endLine: number,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): readonly IIdentifiedSingleEditOperation[] {
    const lineCount = model.getLineCount();
    const clampedStart = Math.max(1, Math.floor(startLine));
    const clampedEnd = Math.min(lineCount, Math.floor(endLine));
    if (options.autoIndent === "none" || clampedStart > clampedEnd) {
      return [];
    }

    const rules = config.indentationRules;
    const useRules =
      rules !== undefined &&
      (options.autoIndent === "advanced" || options.autoIndent === "full");

    let expectedIndent = "";
    let indentNextLineActive = false;

    for (let prev = clampedStart - 1; prev >= 1; prev--) {
      const prevContent = model.getLineContent(prev);
      if (prevContent.trim().length === 0) {
        continue;
      }
      if (
        useRules &&
        rules.unIndentedLinePattern &&
        testRegex(rules.unIndentedLinePattern, prevContent)
      ) {
        continue;
      }
      const prevIndent = getLeadingWhitespace(prevContent);
      const prevIncreases = useRules
        ? testRegex(rules.increaseIndentPattern, prevContent)
        : options.autoIndent !== "keep" &&
          endsWithOpeningBracket(prevContent, config);
      if (prevIncreases) {
        expectedIndent = indentString(prevIndent, options);
      } else {
        expectedIndent = prevIndent;
        indentNextLineActive = Boolean(
          useRules &&
          rules.indentNextLinePattern &&
          testRegex(rules.indentNextLinePattern, prevContent),
        );
      }
      break;
    }

    const edits: IIdentifiedSingleEditOperation[] = [];
    for (let line = clampedStart; line <= clampedEnd; line++) {
      const content = model.getLineContent(line);
      if (content.trim().length === 0) {
        continue;
      }
      if (
        useRules &&
        rules.unIndentedLinePattern &&
        testRegex(rules.unIndentedLinePattern, content)
      ) {
        continue;
      }

      const decreases = useRules
        ? testRegex(rules.decreaseIndentPattern, content)
        : options.autoIndent !== "keep" &&
          startsWithClosingBracket(content, config);

      let lineIndent: string;
      if (decreases) {
        lineIndent = outdentString(expectedIndent, options);
        expectedIndent = lineIndent;
      } else {
        lineIndent = indentNextLineActive
          ? indentString(expectedIndent, options)
          : expectedIndent;
      }

      const currentLeading = getLeadingWhitespace(content);
      if (lineIndent !== currentLeading) {
        edits.push({
          range: new Range(line, 1, line, currentLeading.length + 1),
          text: lineIndent,
        });
      }

      const increases = useRules
        ? testRegex(rules.increaseIndentPattern, content)
        : options.autoIndent !== "keep" &&
          endsWithOpeningBracket(content, config);

      if (increases) {
        expectedIndent = indentString(lineIndent, options);
        indentNextLineActive = false;
      } else if (
        useRules &&
        rules.indentNextLinePattern &&
        testRegex(rules.indentNextLinePattern, content)
      ) {
        indentNextLineActive = true;
      } else {
        indentNextLineActive = false;
      }
    }

    return edits;
  }

  /**
   * Invokes a {@link DocumentFormattingEditProvider} and applies returned edits
   * to `model` as an undoable edit group. Returns `true` if edits were applied.
   */
  async applyDocumentFormatting(
    model: ITextModel,
    provider: DocumentFormattingEditProvider,
    options: FormattingOptions,
    token?: CancellationToken,
  ): Promise<boolean> {
    const effectiveToken = token ?? NEVER_CANCELLED_TOKEN;
    if (effectiveToken.isCancellationRequested || model.isDisposed()) {
      return false;
    }
    const edits = await provider.provideDocumentFormattingEdits(
      model,
      options,
      effectiveToken,
    );
    if (
      effectiveToken.isCancellationRequested ||
      model.isDisposed() ||
      !edits ||
      edits.length === 0
    ) {
      return false;
    }
    model.pushEditOperations(null, toEditOperations(edits), null);
    model.pushStackElement();
    return true;
  }

  /**
   * Invokes a {@link DocumentRangeFormattingEditProvider} for `range` and
   * applies returned edits to `model` as an undoable edit group. Returns `true`
   * if edits were applied.
   */
  async applyRangeFormatting(
    model: ITextModel,
    range: Range,
    provider: DocumentRangeFormattingEditProvider,
    options: FormattingOptions,
    token?: CancellationToken,
  ): Promise<boolean> {
    const effectiveToken = token ?? NEVER_CANCELLED_TOKEN;
    if (effectiveToken.isCancellationRequested || model.isDisposed()) {
      return false;
    }
    const validRange = model.validateRange(range);
    const edits = await provider.provideDocumentRangeFormattingEdits(
      model,
      validRange,
      options,
      effectiveToken,
    );
    if (
      effectiveToken.isCancellationRequested ||
      model.isDisposed() ||
      !edits ||
      edits.length === 0
    ) {
      return false;
    }
    model.pushEditOperations(null, toEditOperations(edits), null);
    model.pushStackElement();
    return true;
  }

  /**
   * Invokes an {@link OnTypeFormattingEditProvider} when `ch` is listed in
   * `provider.autoFormatTriggerCharacters` and applies returned edits to `model`.
   * Returns `true` if edits were applied.
   */
  async applyOnTypeFormatting(
    model: ITextModel,
    position: Position,
    ch: string,
    provider: OnTypeFormattingEditProvider,
    options: FormattingOptions,
    token?: CancellationToken,
  ): Promise<boolean> {
    const effectiveToken = token ?? NEVER_CANCELLED_TOKEN;
    if (
      !provider.autoFormatTriggerCharacters.includes(ch) ||
      effectiveToken.isCancellationRequested ||
      model.isDisposed()
    ) {
      return false;
    }
    const validPosition = model.validatePosition(position);
    const edits = await provider.provideOnTypeFormattingEdits(
      model,
      validPosition,
      ch,
      options,
      effectiveToken,
    );
    if (
      effectiveToken.isCancellationRequested ||
      model.isDisposed() ||
      !edits ||
      edits.length === 0
    ) {
      return false;
    }
    model.pushEditOperations(null, toEditOperations(edits), null);
    return true;
  }
}
