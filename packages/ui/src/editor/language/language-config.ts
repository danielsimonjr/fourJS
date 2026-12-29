/**
 * Language configuration schema, built-in language configurations, and shared
 * bracket/scope helper utilities for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Public API shapes and
 * language-configuration semantics are compatible with the MIT-licensed Monaco
 * Editor / VS Code editor architecture.
 */

import type {
  IRange,
  Position,
  Range,
  Selection,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type {
  CancellationToken,
  IIdentifiedSingleEditOperation,
} from "../model/uri-events.js";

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
 * Options controlling `BracketController.computeLineBracketColorizations`.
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
 * Computed edit plan produced by `AutoClosingController`.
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
 * `AutoIndentController.computeEnterEdit`.
 */
export interface AutoIndentEnterResult {
  /** Atomic edit operations inserting the newline and computed indentation. */
  readonly edits: readonly IIdentifiedSingleEditOperation[];
  /** Post-edit collapsed cursor selection on the newly created line. */
  readonly nextSelection: Selection;
}

/** Default characters before which auto-closing is permitted in `"languageDefined"` mode. */
export const DEFAULT_AUTO_CLOSE_BEFORE = ";:.,=}])>` \n\t";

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

/** Compiled bracket token matcher entry used by bracket and auto-indent scanners. */
export interface BracketMatcher {
  readonly text: string;
  readonly pairIndex: number;
  readonly isOpen: boolean;
}

/** Single bracket occurrence scanned from a model line. */
export interface ScannedBracketToken {
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
  readonly bracket: string;
  readonly pairIndex: number;
  readonly isOpen: boolean;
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

/**
 * Returns `true` if `scope` matches any token scope name listed in `notIn`.
 */
export function isScopeExcluded(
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

/** Filters `pairs` to non-empty distinct open/close delimiter pairs. */
export function getValidBracketPairs(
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

/** Builds longest-first bracket matchers from `pairs`. */
export function buildBracketMatchers(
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

/** Scans all non-ignored bracket tokens on a single line. */
export function scanLineBrackets(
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
