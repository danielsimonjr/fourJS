/**
 * Pure TypeScript built-in JavaScript and TypeScript language service for
 * `@fourjs/ui/editor`: live syntax & semantic diagnostics, hierarchical
 * outline symbols, folding ranges, deterministic brace-aware formatting,
 * keyword/built-in/member/local completions, hover docs, signature help,
 * go-to-definition, comment/string-safe identifier highlights, and safe
 * local symbol rename without external language-server workers.
 */

import {
  getDefaultMarkerService,
  type IMarkerData,
  type MarkerService,
} from "../model/markers.js";
import { Range, type IPosition, type IRange } from "../model/primitives.js";
import type { ModelRegistry } from "../model/model-registry.js";
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { FoldingRangeKind, type FoldingRange } from "./folding-indent.js";
import type { LanguageRegistry } from "./language-registry.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import { createLiveDiagnostics } from "./live-diagnostics.js";
import {
  CompletionItemKind,
  DocumentHighlightKind,
  SymbolKind,
  type CompletionItem,
  type DocumentHighlight,
  type DocumentSymbol,
  type Location,
  type SignatureHelpResult,
  type WorkspaceEdit,
  type WorkspaceTextEdit,
} from "./provider-types.js";

/** Language dialect supported by the built-in JS/TS language service. */
export type JsTsLanguageId = "javascript" | "typescript";

/** Declaration kind recognized by {@link analyzeJsTsText}. */
export type JsTsDeclarationKind =
  | "function"
  | "class"
  | "method"
  | "interface"
  | "type"
  | "enum"
  | "variable"
  | "constant";

/** Local declaration discovered by {@link analyzeJsTsText}. */
export interface JsTsDeclaration {
  readonly name: string;
  readonly kind: JsTsDeclarationKind;
  readonly signature: string;
  readonly parameters?: readonly string[];
  readonly documentation?: string;
  readonly lineNumber: number;
  readonly selectionRange: IRange;
  readonly range: IRange;
}

/** Structural analysis snapshot returned by {@link analyzeJsTsText}. */
export interface JsTsAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly declarations: readonly JsTsDeclaration[];
}

/** Indentation options accepted by {@link formatJsTsText}. */
export interface JsTsFormatOptions {
  /** Spaces per indent when `insertSpaces` is `true`. Integers 1–32 are accepted. Default `2`. */
  readonly tabSize?: number;
  /** Emit spaces instead of tab characters. Default `true`. */
  readonly insertSpaces?: boolean;
}

/** Options accepted by {@link registerJsTsLanguageFeatures}. */
export interface JsTsLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"js-ts-service"`. */
  readonly owner?: string;
  /**
   * Publishes live diagnostics for each present and future model of this
   * registry. Without it, call `attachModel` for each model.
   */
  readonly modelRegistry?: ModelRegistry;
  /** Language IDs to register; defaults to `["javascript", "typescript"]`. */
  readonly languages?: readonly JsTsLanguageId[];
}

/** Disposable registration handle returned by {@link registerJsTsLanguageFeatures}. */
export interface JsTsLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live syntax diagnostics to a JavaScript or TypeScript text model. */
  attachModel(model: ITextModel): EditorDisposable;
}

const MAX_NESTING_DEPTH = 64;

const JS_KEYWORDS: readonly string[] = [
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "default",
  "delete",
  "do",
  "else",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "from",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "let",
  "new",
  "null",
  "of",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "undefined",
  "var",
  "void",
  "while",
  "yield",
];

const TS_KEYWORDS: readonly string[] = [
  "abstract",
  "as",
  "declare",
  "enum",
  "implements",
  "interface",
  "keyof",
  "namespace",
  "never",
  "override",
  "private",
  "protected",
  "public",
  "readonly",
  "satisfies",
  "type",
  "unknown",
];

const TS_UTILITY_TYPES: readonly string[] = [
  "Awaited",
  "NonNullable",
  "Omit",
  "Parameters",
  "Partial",
  "Pick",
  "Readonly",
  "Record",
  "Required",
  "ReturnType",
  "boolean",
  "number",
  "string",
  "symbol",
  "bigint",
  "object",
];

const KEYWORD_DOCS: Readonly<Record<string, string>> = {
  async: "Declares an asynchronous function returning a `Promise`.",
  await: "Pauses an `async` function until a `Promise` settles.",
  class: "Declares a class with constructor, properties, and methods.",
  const: "Declares a block-scoped, read-only binding.",
  enum: "Declares a TypeScript named enumeration.",
  export: "Exports bindings from an ES module.",
  function: "Declares a callable function.",
  import: "Imports bindings from another ES module.",
  interface: "Declares a TypeScript object shape contract.",
  let: "Declares a block-scoped mutable variable.",
  return: "Exits the current function with an optional value.",
  type: "Declares a TypeScript type alias.",
};

interface BuiltinDocEntry {
  readonly signature: string;
  readonly summary: string;
  readonly params?: readonly string[];
}

const BUILTIN_GLOBALS: Readonly<Record<string, BuiltinDocEntry>> = {
  Math: {
    signature: "namespace Math",
    summary:
      "Standard mathematical constants and trigonometric/numeric functions.",
  },
  Object: {
    signature: "interface ObjectConstructor",
    summary:
      "Fundamental object constructor and static property reflection utilities.",
  },
  Array: {
    signature: "interface ArrayConstructor",
    summary: "Indexed collection constructor and static array helpers.",
  },
  Boolean: {
    signature: "interface BooleanConstructor",
    summary: "Boolean wrapper and conversion function.",
  },
  Map: {
    signature: "class Map<K, V>",
    summary: "Key-value collection preserving insertion order.",
  },
  Set: {
    signature: "class Set<T>",
    summary: "Collection of unique values preserving insertion order.",
  },
  Promise: {
    signature: "class Promise<T>",
    summary:
      "Represents the eventual completion or failure of an asynchronous operation.",
  },
  JSON: {
    signature: "namespace JSON",
    summary: "JSON serialization (`stringify`) and deserialization (`parse`).",
  },
  console: {
    signature: "interface Console",
    summary: "Structured diagnostic logging interface.",
  },
  Float32Array: {
    signature: "class Float32Array",
    summary: "32-bit IEEE 754 floating-point typed array.",
  },
  Uint8Array: {
    signature: "class Uint8Array",
    summary: "8-bit unsigned integer typed array.",
  },
  Uint16Array: {
    signature: "class Uint16Array",
    summary: "16-bit unsigned integer typed array.",
  },
  Uint32Array: {
    signature: "class Uint32Array",
    summary: "32-bit unsigned integer typed array.",
  },
  Number: {
    signature: "interface NumberConstructor",
    summary:
      "Numeric conversion helpers and IEEE 754 bounds (`isFinite`, `isNaN`).",
  },
  String: {
    signature: "interface StringConstructor",
    summary: "UTF-16 string constructor and static character helpers.",
  },
  setTimeout: {
    signature:
      "function setTimeout(handler: () => void, timeout?: number): number",
    summary: "Schedules a callback after a delay in milliseconds.",
    params: ["handler: () => void", "timeout?: number"],
  },
};

const BUILTIN_MEMBERS: Readonly<
  Record<string, Readonly<Record<string, BuiltinDocEntry>>>
> = {
  Math: {
    abs: {
      signature: "Math.abs(x: number): number",
      summary: "Returns the absolute value of `x`.",
      params: ["x: number"],
    },
    acos: {
      signature: "Math.acos(x: number): number",
      summary: "Returns the arccosine of `x` in radians.",
      params: ["x: number"],
    },
    asin: {
      signature: "Math.asin(x: number): number",
      summary: "Returns the arcsine of `x` in radians.",
      params: ["x: number"],
    },
    atan: {
      signature: "Math.atan(x: number): number",
      summary: "Returns the arctangent of `x` in radians.",
      params: ["x: number"],
    },
    atan2: {
      signature: "Math.atan2(y: number, x: number): number",
      summary:
        "Returns the angle in radians between the positive x-axis and `(x, y)`.",
      params: ["y: number", "x: number"],
    },
    ceil: {
      signature: "Math.ceil(x: number): number",
      summary: "Returns the smallest integer greater than or equal to `x`.",
      params: ["x: number"],
    },
    clz32: {
      signature: "Math.clz32(x: number): number",
      summary:
        "Returns the number of leading zero bits in the 32-bit form of `x`.",
      params: ["x: number"],
    },
    cos: {
      signature: "Math.cos(x: number): number",
      summary: "Returns the cosine of `x` (radians).",
      params: ["x: number"],
    },
    exp: {
      signature: "Math.exp(x: number): number",
      summary: "Returns e raised to the power `x`.",
      params: ["x: number"],
    },
    floor: {
      signature: "Math.floor(x: number): number",
      summary: "Returns the largest integer less than or equal to `x`.",
      params: ["x: number"],
    },
    hypot: {
      signature: "Math.hypot(...values: number[]): number",
      summary:
        "Returns the square root of the sum of the squares of the arguments.",
      params: ["...values: number[]"],
    },
    log: {
      signature: "Math.log(x: number): number",
      summary: "Returns the natural logarithm of `x`.",
      params: ["x: number"],
    },
    log2: {
      signature: "Math.log2(x: number): number",
      summary: "Returns the base 2 logarithm of `x`.",
      params: ["x: number"],
    },
    max: {
      signature: "Math.max(...values: number[]): number",
      summary: "Returns the largest of the given numeric arguments.",
      params: ["...values: number[]"],
    },
    min: {
      signature: "Math.min(...values: number[]): number",
      summary: "Returns the smallest of the given numeric arguments.",
      params: ["...values: number[]"],
    },
    pow: {
      signature: "Math.pow(x: number, y: number): number",
      summary: "Returns `x` raised to the power `y`.",
      params: ["x: number", "y: number"],
    },
    random: {
      signature: "Math.random(): number",
      summary:
        "Returns a pseudorandom number from 0 up to, but not including, 1.",
      params: [],
    },
    round: {
      signature: "Math.round(x: number): number",
      summary: "Rounds `x` to the nearest integer.",
      params: ["x: number"],
    },
    sign: {
      signature: "Math.sign(x: number): number",
      summary: "Returns the sign of `x`: -1, 0 or 1.",
      params: ["x: number"],
    },
    sin: {
      signature: "Math.sin(x: number): number",
      summary: "Returns the sine of `x` (radians).",
      params: ["x: number"],
    },
    sqrt: {
      signature: "Math.sqrt(x: number): number",
      summary: "Returns the non-negative square root of `x`.",
      params: ["x: number"],
    },
    tan: {
      signature: "Math.tan(x: number): number",
      summary: "Returns the tangent of `x` (radians).",
      params: ["x: number"],
    },
    trunc: {
      signature: "Math.trunc(x: number): number",
      summary: "Returns the integer part of `x`.",
      params: ["x: number"],
    },
    PI: {
      signature: "const Math.PI: number",
      summary: "Ratio of a circle's circumference to its diameter (~3.14159).",
    },
  },
  Object: {
    assign: {
      signature: "Object.assign<T, U>(target: T, source: U): T & U",
      summary:
        "Copies enumerable own properties from source objects to `target`.",
      params: ["target: T", "source: U"],
    },
    create: {
      signature: "Object.create(proto: object | null): object",
      summary: "Creates an object with the given prototype.",
      params: ["proto: object | null"],
    },
    entries: {
      signature: "Object.entries<T>(o: Record<string, T>): [string, T][]",
      summary:
        "Returns an array of `[key, value]` own enumerable string-keyed pairs.",
      params: ["o: Record<string, T>"],
    },
    freeze: {
      signature: "Object.freeze<T>(o: T): Readonly<T>",
      summary:
        "Freezes an object so existing properties cannot be modified or added.",
      params: ["o: T"],
    },
    fromEntries: {
      signature:
        "Object.fromEntries<T>(entries: Iterable<[PropertyKey, T]>): Record<string, T>",
      summary: "Creates an object from `[key, value]` pairs.",
      params: ["entries: Iterable<[PropertyKey, T]>"],
    },
    hasOwn: {
      signature: "Object.hasOwn(o: object, v: PropertyKey): boolean",
      summary: "Returns `true` if `o` has `v` as its own property.",
      params: ["o: object", "v: PropertyKey"],
    },
    keys: {
      signature: "Object.keys(o: object): string[]",
      summary:
        "Returns the names of an object's own enumerable string properties.",
      params: ["o: object"],
    },
    values: {
      signature: "Object.values<T>(o: Record<string, T>): T[]",
      summary:
        "Returns the values of an object's own enumerable string properties.",
      params: ["o: Record<string, T>"],
    },
  },
  Array: {
    from: {
      signature: "Array.from<T>(iterable: Iterable<T> | ArrayLike<T>): T[]",
      summary:
        "Creates a shallow-copied array from an iterable or array-like object.",
      params: ["iterable: Iterable<T> | ArrayLike<T>"],
    },
    isArray: {
      signature: "Array.isArray(arg: unknown): arg is unknown[]",
      summary: "Returns `true` if `arg` is an `Array`.",
      params: ["arg: unknown"],
    },
    of: {
      signature: "Array.of<T>(...items: T[]): T[]",
      summary: "Creates an array from its arguments.",
      params: ["...items: T[]"],
    },
  },
  JSON: {
    parse: {
      signature: "JSON.parse(text: string): unknown",
      summary: "Parses a JSON string into a JavaScript value.",
      params: ["text: string"],
    },
    stringify: {
      signature:
        "JSON.stringify(value: unknown, replacer?: null, space?: number): string",
      summary: "Serializes a JavaScript value to a JSON string.",
      params: ["value: unknown", "replacer?: null", "space?: number"],
    },
  },
  Promise: {
    all: {
      signature:
        "Promise.all<T>(values: Iterable<PromiseLike<T> | T>): Promise<T[]>",
      summary:
        "Resolves when all input promises resolve, or rejects on the first rejection.",
      params: ["values: Iterable<PromiseLike<T> | T>"],
    },
    resolve: {
      signature: "Promise.resolve<T>(value: T): Promise<T>",
      summary: "Returns a Promise resolved with the given value.",
      params: ["value: T"],
    },
  },
  console: {
    log: {
      signature: "console.log(...data: unknown[]): void",
      summary: "Writes an informational message to the console.",
      params: ["...data: unknown[]"],
    },
    info: {
      signature: "console.info(...data: unknown[]): void",
      summary: "Writes an informational message to the console.",
      params: ["...data: unknown[]"],
    },
    warn: {
      signature: "console.warn(...data: unknown[]): void",
      summary: "Writes a warning message to the console.",
      params: ["...data: unknown[]"],
    },
    error: {
      signature: "console.error(...data: unknown[]): void",
      summary: "Writes an error message to the console.",
      params: ["...data: unknown[]"],
    },
  },
};

const MATCHING_CLOSE: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
};

interface CodeToken {
  /** Source text of a word or an operator; empty for strings, templates and regular expressions. */
  readonly text: string;
  readonly line: number;
  readonly col: number;
  readonly kind: "word" | "punctuation" | "literal";
  /** True for the brace that opens a template expression. */
  readonly interpolation: boolean;
  endLine: number;
  endCol: number;
  /** Index of the matching bracket, also for the angle brackets of type arguments. */
  pair?: number;
}

interface OpenBracket {
  readonly token: CodeToken;
  readonly index: number;
  readonly startsStatement: boolean;
}

interface SourceSpan {
  readonly line: number;
  readonly col: number;
  readonly endLine: number;
  readonly endCol: number;
}

interface MaskedLine {
  /** Source text with non-code spans replaced by spaces (same length). */
  readonly code: string;
  readonly startsInLiteral: boolean;
  readonly endsInLiteral: boolean;
}

interface ScanResult {
  readonly tokens: readonly CodeToken[];
  readonly diagnostics: IMarkerData[];
  readonly maskedLines: readonly MaskedLine[];
  /** Folds of brackets, comments and regions. */
  readonly folds: readonly FoldingRange[];
  /** Documentation comments by the index of the token that follows. */
  readonly docs: ReadonlyMap<number, SourceSpan>;
  /** True when the text holds JSX. */
  readonly jsx: boolean;
  /** True when the brackets are nested deeper than the limit. */
  readonly tooDeep: boolean;
}

function makeDiagnostic(
  severity: MarkerSeverity,
  message: string,
  line: number,
  startCol: number,
  endCol: number,
  code: string,
): IMarkerData {
  return {
    severity,
    message,
    startLineNumber: line,
    startColumn: startCol,
    endLineNumber: line,
    endColumn: Math.max(startCol + 1, endCol),
    source: "js-ts",
    code,
  };
}

const REGEX_PREFIX_WORDS = new Set([
  "await",
  "case",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield",
]);
const CONTROL_HEADERS = new Set([
  "if",
  "for",
  "while",
  "with",
  "switch",
  "catch",
]);
const STATEMENT_BLOCK_PREFIXES = new Set([
  ";",
  "{",
  "}",
  "else",
  "try",
  "finally",
  "do",
]);

function isIdentChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 97 && c <= 122) ||
    (c >= 65 && c <= 90) ||
    (c >= 48 && c <= 57) ||
    c === 95 ||
    c === 36 ||
    (c > 127 && /[\p{ID_Continue}\p{Cs}]/u.test(ch))
  );
}

const isDigit = (ch: string | undefined): boolean =>
  ch !== undefined && ch >= "0" && ch <= "9";

/** Token text in which a template expression does not look like a block. */
function wordAt(tokens: readonly CodeToken[], i: number): string | undefined {
  const token = tokens[i];
  return token?.interpolation ? "${" : token?.text;
}

function isMemberName(tokens: readonly CodeToken[], i: number): boolean {
  const before = tokens[i - 1]?.text;
  return before === "." || before === "?.";
}

/** True when the parenthesis at `open` belongs to `if`, `for`, `catch` and so on. */
function isControlHeader(tokens: readonly CodeToken[], open: number): boolean {
  const head =
    tokens[open - 1]?.text === "await" && tokens[open - 2]?.text === "for"
      ? open - 2
      : open - 1;
  return (
    CONTROL_HEADERS.has(tokens[head]?.text ?? "") && !isMemberName(tokens, head)
  );
}

/** True when `function` at `index` is a part of an expression, not a statement. */
function followsOperator(tokens: readonly CodeToken[], index: number): boolean {
  const before = tokens[index - 1];
  if (before === undefined || !EXPRESSION_PREFIXES.has(before.text))
    return false;
  // A line break ends the statement after `return`, the type `void`, `a!` or `a.in`.
  return !(
    tokens[index].line > before.endLine && endsOperandAt(tokens, index - 1)
  );
}

/** True when the token at `i` can be the last one of an expression or a type. */
function endsOperandAt(tokens: readonly CodeToken[], i: number): boolean {
  const token = tokens[i];
  if (token === undefined) return false;
  const { text, kind, pair } = token;
  if (kind !== "punctuation")
    return (
      !OPERATOR_WORDS.has(text) ||
      isMemberName(tokens, i) ||
      tokens[i - 1]?.text === "as"
    );
  if (text === ")") return pair === undefined || !isControlHeader(tokens, pair);
  if (text === ">") return pair !== undefined;
  if (text === "!") {
    const before = tokens[i - 1];
    return (
      before?.endLine === token.line &&
      (before.kind !== "punctuation" || /^[)\]}]$/.test(before.text))
    );
  }
  return text === "]" || text === "}" || text === "++" || text === "--";
}

/** True when the next brace is the body of the function declaration that closes at `close`. */
function endsFunctionHeader(
  tokens: readonly CodeToken[],
  open: number,
): boolean {
  let keyword = open - 1;
  if (tokens[keyword]?.kind === "word" && tokens[keyword].text !== "function")
    keyword--;
  if (tokens[keyword]?.text === "*") keyword--;
  if (tokens[keyword]?.text !== "function") return false;
  if (tokens[keyword - 1]?.text === "async") keyword--;
  return !followsOperator(tokens, keyword);
}

/** True when a slash after the group that opens at the end of `tokens` starts a regular expression. */
function groupStartsStatement(
  tokens: readonly CodeToken[],
  bracket: string,
): boolean {
  const index = tokens.length;
  if (bracket === "(") return isControlHeader(tokens, index);
  if (bracket !== "{") return false;
  const before = wordAt(tokens, index - 1);
  if (before === undefined || STATEMENT_BLOCK_PREFIXES.has(before)) return true;
  const open = before === ")" ? tokens[index - 1].pair : undefined;
  return (
    open !== undefined &&
    (isControlHeader(tokens, open) || endsFunctionHeader(tokens, open))
  );
}

/**
 * Returns a lookup for the end of the regular expression that starts at an
 * offset of `line`. Both states of the scan (outside and inside a character
 * class) are computed once, right to left, so that repeated openers without an
 * end stay linear.
 */
function regexLiteralEnds(line: string): (start: number) => number | undefined {
  const outside = new Int32Array(line.length + 2).fill(-1);
  const inside = new Int32Array(line.length + 2).fill(-1);
  for (let i = line.length - 1; i >= 0; i--) {
    const ch = line[i];
    if (ch === "\\") {
      outside[i] = outside[i + 2];
      inside[i] = inside[i + 2];
    } else {
      outside[i] =
        ch === "/" ? i + 1 : ch === "[" ? inside[i + 1] : outside[i + 1];
      inside[i] = ch === "]" ? outside[i + 1] : inside[i + 1];
    }
  }
  return (start) => {
    let end = outside[start + 1];
    if (end < 0) return undefined;
    while (end < line.length && isIdentChar(line[end])) end++;
    return end;
  };
}

/** Words that stand in front of a type. */
const TYPE_OPERATOR_WORDS = new Set([
  "abstract",
  "asserts",
  "infer",
  "keyof",
  "new",
  "readonly",
  "typeof",
  "unique",
]);
const TYPE_PREFIX_WORDS = new Set([
  ...TYPE_OPERATOR_WORDS,
  "const",
  "in",
  "out",
]);
const TYPE_INFIX_WORDS = new Set(["extends", "in", "is"]);
const TYPE_LIST_PUNCTUATION = new Set([
  ",",
  ".",
  "|",
  "&",
  "=>",
  "?",
  ":",
  "=",
  "-",
  "...",
]);
const WORDS_AFTER_TYPE_ARGUMENTS = new Set([
  "as",
  "extends",
  "implements",
  "in",
  "instanceof",
  "is",
  "of",
  "satisfies",
]);

const touches = (left: CodeToken, right: CodeToken | undefined): boolean =>
  left.endLine === right?.line && left.endCol === right.col;

/** Pairs the angle brackets of type arguments and type parameters. */
function pairTypeArguments(tokens: readonly CodeToken[]): void {
  const outer: number[][] = [];
  let open: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const { text, kind } = tokens[i];
    const previous = tokens[i - 1];
    const next = tokens[i + 1];
    if (text === "(" || text === "[" || text === "{") {
      outer.push(open);
      open = [];
    } else if (text === ")" || text === "]" || text === "}") {
      open = outer.pop() ?? [];
    } else if (kind === "word") {
      if (
        previous?.kind === "word" &&
        !TYPE_PREFIX_WORDS.has(previous.text) &&
        !TYPE_INFIX_WORDS.has(previous.text) &&
        !TYPE_INFIX_WORDS.has(text)
      )
        open = [];
    } else if (text === "<") {
      const shift = previous?.text === "<" && touches(previous, tokens[i]);
      if (shift || (next?.text === "=" && touches(tokens[i], next))) open = [];
      else open.push(i);
    } else if (text === ">") {
      const start = open.pop();
      if (start === undefined || !endsTypeArguments(start, i, open.length)) {
        open = [];
      } else {
        tokens[start].pair = i;
        tokens[i].pair = start;
      }
    } else if (kind === "punctuation") {
      const logical =
        (text === "&" || text === "|") &&
        next?.text === text &&
        touches(tokens[i], next);
      if (logical || !TYPE_LIST_PUNCTUATION.has(text)) open = [];
    }
  }

  function endsTypeArguments(
    start: number,
    close: number,
    enclosing: number,
  ): boolean {
    const next = tokens[close + 1];
    if (next === undefined) return true;
    if (touches(tokens[close], next)) {
      if (next.text === "=") return false;
      if (next.text === ">") return enclosing > 0;
    }
    const before = tokens[start - 1];
    const afterOperand =
      before?.text === ")" ||
      before?.text === "]" ||
      (before?.kind === "word" && !REGEX_PREFIX_WORDS.has(before.text));
    return (
      !afterOperand ||
      next.kind === "punctuation" ||
      next.line > tokens[close].endLine ||
      WORDS_AFTER_TYPE_ARGUMENTS.has(next.text)
    );
  }
}

function scanJsTs(text: string): ScanResult {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const maskedLines: MaskedLine[] = [];
  const folds: FoldingRange[] = [];
  const docs = new Map<number, SourceSpan>();
  const stack: OpenBracket[] = [];
  const regionStack: number[] = [];
  const tokens: CodeToken[] = [];
  const tagOpeners: number[] = [];

  let blockComment: { line: number; col: number; doc: boolean } | undefined;
  let pendingDoc: SourceSpan | undefined;
  const templates: CodeToken[] = [];
  let inTemplate = false;
  let continuedQuote: CodeToken | undefined;
  let quote = "";
  let canStartRegex = true;
  let tooDeep = false;

  const report = (
    message: string,
    line: number,
    startCol: number,
    endCol: number,
    code: string,
  ): void => {
    diagnostics.push(
      makeDiagnostic(
        MarkerSeverity.Error,
        message,
        line,
        startCol,
        endCol,
        code,
      ),
    );
  };

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const lineNum = li + 1;
    const startsInLiteral = inTemplate || continuedQuote !== undefined;
    const out: string[] = new Array<string>(line.length).fill(" ");
    let regexEnd: ((start: number) => number | undefined) | undefined;
    let i = 0;

    const emit = (
      text: string,
      kind: CodeToken["kind"],
      interpolation = false,
    ): CodeToken => {
      const token: CodeToken = {
        text,
        kind,
        line: lineNum,
        col: i + 1,
        interpolation,
        endLine: lineNum,
        endCol: i + 1 + text.length,
      };
      if (pendingDoc) docs.set(tokens.length, pendingDoc);
      pendingDoc = undefined;
      tokens.push(token);
      for (let j = 0; j < text.length; j++) out[i + j] = text[j];
      return token;
    };

    while (i < line.length || continuedQuote) {
      const ch = line[i];
      const next = line[i + 1];

      if (blockComment) {
        if (ch === "*" && next === "/") {
          const { line: start, col, doc } = blockComment;
          blockComment = undefined;
          i += 2;
          if (doc)
            pendingDoc = { line: start, col, endLine: lineNum, endCol: i + 1 };
          if (lineNum > start)
            folds.push({ start, end: lineNum, kind: FoldingRangeKind.Comment });
        } else {
          i++;
        }
        continue;
      }

      if (inTemplate) {
        if (ch === "\\") {
          i += 2;
        } else if (ch === "`") {
          templates.pop();
          inTemplate = false;
          canStartRegex = false;
          emit("", "literal").endCol++;
          i++;
        } else if (ch === "$" && next === "{") {
          inTemplate = false;
          i++;
          stack.push({
            index: tokens.length,
            token: emit("{", "punctuation", true),
            startsStatement: false,
          });
          canStartRegex = true;
          i++;
        } else {
          i++;
        }
        continue;
      }

      if (continuedQuote || ch === "'" || ch === '"') {
        if (!continuedQuote) {
          continuedQuote = emit("", "literal");
          quote = ch;
          i++;
        }
        const literal = continuedQuote;
        while (i < line.length) {
          const current = line[i++];
          if (current === "\\") i++;
          else if (current === quote) {
            continuedQuote = undefined;
            break;
          }
        }
        literal.endLine = lineNum;
        literal.endCol = Math.min(i, line.length) + 1;
        if (continuedQuote && (i === line.length || li === lines.length - 1)) {
          report(
            "Unterminated string literal.",
            literal.line,
            literal.col,
            lines[literal.line - 1].length + 1,
            "unterminated-string",
          );
          continuedQuote = undefined;
        }
        canStartRegex = false;
        if (i >= line.length) break;
        continue;
      }

      if (ch === "/" && next === "/") {
        const commentBody = line.slice(i + 2).trim();
        if (/^#region\b/i.test(commentBody)) {
          regionStack.push(lineNum);
        } else if (/^#endregion\b/i.test(commentBody)) {
          const start = regionStack.pop();
          if (start !== undefined)
            folds.push({ start, end: lineNum, kind: FoldingRangeKind.Region });
        }
        break;
      }

      if (ch === "/" && next === "*") {
        const doc = line[i + 2] === "*" && line[i + 3] !== "/";
        blockComment = { line: lineNum, col: i + 1, doc };
        i += 2;
        continue;
      }

      if (ch === "/" && canStartRegex) {
        regexEnd ??= regexLiteralEnds(line);
        const end = regexEnd(i);
        if (end !== undefined) {
          emit("", "literal").endCol = end + 1;
          i = end;
          canStartRegex = false;
          continue;
        }
      }

      if (ch === "`") {
        const token = emit("", "literal");
        token.endCol++;
        templates.push(token);
        inTemplate = true;
        i++;
        continue;
      }

      if (ch.trim() === "") {
        i++;
        continue;
      }

      if (isIdentChar(ch)) {
        let end = i + 1;
        while (end < line.length && isIdentChar(line[end])) end++;
        const word = line.slice(i, end);
        emit(word, isDigit(ch) ? "literal" : "word");
        canStartRegex =
          REGEX_PREFIX_WORDS.has(word) &&
          !isMemberName(tokens, tokens.length - 1);
        i = end;
        continue;
      }

      let punctuation = ch;
      const two = ch + next;
      if (two === "=>" || two === "++" || two === "--") punctuation = two;
      else if (two === "?." && !isDigit(line[i + 2])) punctuation = two;
      else if (line.startsWith("...", i)) punctuation = "...";
      const previous = tokens.at(-1);
      const index = tokens.length;

      if (Object.hasOwn(MATCHING_CLOSE, ch)) {
        const startsStatement = groupStartsStatement(tokens, ch);
        stack.push({ token: emit(ch, "punctuation"), index, startsStatement });
        if (stack.length > MAX_NESTING_DEPTH && !tooDeep) {
          tooDeep = true;
          report(
            `Maximum nesting depth (${MAX_NESTING_DEPTH}) exceeded.`,
            lineNum,
            i + 1,
            i + 2,
            "nesting-depth",
          );
        }
        canStartRegex = true;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        const token = emit(ch, "punctuation");
        const top = stack.pop();
        if (!top) {
          report(
            `Unexpected closing '${ch}'.`,
            lineNum,
            i + 1,
            i + 2,
            "unexpected-close",
          );
        } else if (MATCHING_CLOSE[top.token.text] !== ch) {
          report(
            `Mismatched closing '${ch}' for '${top.token.text}' opened at line ${top.token.line}.`,
            lineNum,
            i + 1,
            i + 2,
            "mismatched-bracket",
          );
        } else {
          top.token.pair = index;
          token.pair = top.index;
          inTemplate = top.token.interpolation;
          const start = top.token.line;
          const last = folds.at(-1);
          // The brackets in `f({` and `})` fold the same lines.
          if (
            lineNum > start &&
            (last?.start !== start || last.end !== lineNum)
          )
            folds.push({ start, end: lineNum });
        }
        canStartRegex = top?.startsStatement ?? false;
      } else {
        emit(punctuation, "punctuation");
        if (
          ch === "<" &&
          (canStartRegex || previous?.text === "default") &&
          /[A-Za-z_$>]/.test(next ?? "")
        )
          tagOpeners.push(index);
        // A `!` after an expression on the same line is the non-null assertion
        // of TypeScript: a slash that follows is still a division.
        const assertion =
          ch === "!" && !canStartRegex && previous?.endLine === lineNum;
        canStartRegex =
          !assertion &&
          punctuation !== "." &&
          punctuation !== "?." &&
          punctuation !== "++" &&
          punctuation !== "--";
      }
      i += punctuation.length;
    }

    maskedLines.push({
      code: out.join(""),
      startsInLiteral,
      endsInLiteral: inTemplate || continuedQuote !== undefined,
    });
  }

  if (blockComment) {
    report(
      "Unterminated block comment.",
      blockComment.line,
      blockComment.col,
      lines[blockComment.line - 1].length + 1,
      "unterminated-comment",
    );
  }
  for (const { line, col } of templates) {
    report(
      "Unterminated template literal.",
      line,
      col,
      lines[line - 1].length + 1,
      "unterminated-template",
    );
  }
  for (const { token } of stack) {
    report(
      `Unclosed '${token.text}'.`,
      token.line,
      token.col,
      token.col + 1,
      "unclosed-bracket",
    );
  }

  pairTypeArguments(tokens);
  // `<T>(x: T) => x` and `<T>(x: T): T => x` are generic functions, not tags.
  const opensTag = (index: number): boolean => {
    const open = (tokens[index].pair ?? -2) + 1;
    const close = tokens[open]?.text === "(" ? tokens[open].pair : undefined;
    const after = close === undefined ? undefined : tokens[close + 1]?.text;
    return after !== "=>" && after !== ":";
  };
  return {
    tokens,
    diagnostics,
    maskedLines,
    folds,
    docs,
    jsx: /<\/|\/>/.test(text) && tagOpeners.some(opensTag),
    tooDeep,
  };
}

type BraceKind = "block" | "object" | "type" | "module" | "unknown";

/** A scope that starts in front of its body: a function, a class, or a generic type. */
interface ScopeStart {
  readonly end: number;
  readonly functionScope?: boolean;
  /** First and last (exclusive) token of the type parameters. */
  readonly typeParameters?: readonly [number, number];
  /** First and last (exclusive) token of the parameters. */
  readonly parameters?: readonly [number, number];
  /** Name that only the scope itself can see. */
  readonly localName?: number;
  readonly localNamespace?: BindingNamespace;
}

type BindingNamespace = "value" | "type" | "both" | "namespace";

/** Words that can never be the name of a binding. */
const RESERVED_WORDS = new Set([
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "let",
  "new",
  "null",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);
/** Names that a rename cannot introduce in module code. */
const REFUSED_NAMES = new Set([
  ...RESERVED_WORDS,
  "arguments",
  "eval",
  "implements",
  "interface",
  "package",
  "private",
  "protected",
  "public",
  "static",
  "undefined",
]);
/** Names that a type, interface, class or enum cannot have. */
const PRIMITIVE_TYPES = new Set([
  "any",
  "bigint",
  "boolean",
  "never",
  "number",
  "object",
  "string",
  "symbol",
  "unknown",
]);

const PARAMETER_MODIFIERS = new Set([
  "public",
  "private",
  "protected",
  "readonly",
  "override",
]);
const MEMBER_MODIFIERS = new Set([
  ...PARAMETER_MODIFIERS,
  "abstract",
  "accessor",
  "async",
  "declare",
  "get",
  "set",
  "static",
]);
const EXPRESSION_END = new Set([",", ";", ")", "]", "}"]);
/** Operators and words after which `{` can only start an object literal. */
const OBJECT_PREFIXES = new Set([
  "=",
  "(",
  "[",
  ",",
  "?",
  "${",
  "!",
  "+",
  "-",
  "*",
  "/",
  "%",
  "&",
  "|",
  "^",
  "~",
  "<",
  "...",
  "await",
  "default",
  "delete",
  "in",
  "of",
  "throw",
  "typeof",
]);
/** Operators and words after which `function` or `class` is an expression. */
const EXPRESSION_PREFIXES = new Set([
  ...[...OBJECT_PREFIXES].filter((prefix) => prefix !== "default"),
  ":",
  "=>",
  "case",
  "extends",
  "instanceof",
  "new",
  "return",
  "void",
  "yield",
]);
/** Words that need an operand after them, also on the next line. */
const OPERATOR_WORDS = new Set([
  "await",
  "case",
  "class",
  "const",
  "default",
  "delete",
  "do",
  "else",
  "export",
  "extends",
  "function",
  "import",
  "in",
  "instanceof",
  "let",
  "new",
  "typeof",
  "var",
]);
/** Words that continue the expression or the statement of the line before. */
const INFIX_WORDS = new Set([
  "as",
  "catch",
  "else",
  "extends",
  "finally",
  "implements",
  "in",
  "instanceof",
  "is",
  "of",
  "satisfies",
]);
/** Words that start a statement with an end of its own. */
const CONTROL_WORDS = new Set([
  "do",
  "for",
  "if",
  "switch",
  "try",
  "while",
  "with",
]);
const LINE_STARTERS = new Set(["{", "!", "~", "++", "--", "@", "#"]);
const TYPE_OPERAND_STARTS = new Set(["(", "[", "{", "<", "|", "&", "-"]);
/** Words that end the search for the body of a class, interface or enum. */
const HEADER_STOPS = new Set([
  "class",
  "const",
  "enum",
  "export",
  "for",
  "function",
  "if",
  "interface",
  "let",
  "return",
  "var",
  "while",
]);

/**
 * Finds what the brackets, colons and keywords of a token list mean. The outline
 * and the binding index both read the result.
 */
function readStructure(tokens: readonly CodeToken[]) {
  const count = tokens.length;
  const word = (i: number): string | undefined => wordAt(tokens, i);
  const isWord = (i: number): boolean => tokens[i]?.kind === "word";
  const isName = (i: number): boolean =>
    isWord(i) && !RESERVED_WORDS.has(tokens[i].text);
  const isMember = (i: number): boolean => isMemberName(tokens, i);
  const startsBinding = (i: number): boolean =>
    isName(i) || word(i) === "{" || word(i) === "[";
  const skipGroup = (i: number): number => Math.max(i, tokens[i]?.pair ?? i);
  const startsLine = (i: number): boolean =>
    i === 0 || tokens[i].line > tokens[i - 1].endLine;
  const blockEnd = (open: number): number =>
    Math.min(count, (tokens[open].pair ?? count) + 1);

  const endsOperand = (i: number): boolean => endsOperandAt(tokens, i);
  const endsExpression = (i: number): boolean => {
    const text = word(i)!;
    if (EXPRESSION_END.has(text) || (text === "else" && !isMember(i)))
      return true;
    if (!startsLine(i) || !endsOperand(i - 1)) return false;
    return isWord(i) ? !INFIX_WORDS.has(text) : LINE_STARTERS.has(text);
  };

  // Both tables are filled right to left, so that each lookup takes one step.
  const expressionEnds = new Int32Array(count + 1).fill(count);
  const statementEnds = new Map<number, number>();
  const expressionEnd = (start: number): number =>
    start >= count || EXPRESSION_END.has(tokens[start].text)
      ? Math.min(start, count)
      : expressionEnds[skipGroup(start) + 1];
  const statementEnd = (first: number): number => {
    let start = first;
    while (isName(start) && word(start + 1) === ":") start += 2;
    if (word(start) === "{") return blockEnd(start);
    const known = statementEnds.get(start);
    if (known !== undefined) return known;
    let end = expressionEnd(start);
    while (word(end) === ",") end = expressionEnd(end + 1);
    return word(end) === ";" ? end + 1 : end;
  };
  for (let i = count - 1; i >= 0; i--) {
    expressionEnds[i] = endsExpression(i)
      ? i
      : expressionEnds[skipGroup(i) + 1];
    const text = word(i)!;
    if (!CONTROL_WORDS.has(text) || isMember(i) || !isWord(i)) continue;
    if (text === "do" || text === "try") {
      let end = statementEnd(i + 1);
      if (text === "do" && word(end) === "while") {
        end = skipGroup(end + 1) + 1;
        if (word(end) === ";") end++;
      } else if (text === "try") {
        if (word(end) === "catch")
          end = statementEnd(
            word(end + 1) === "(" ? skipGroup(end + 1) + 1 : end + 1,
          );
        if (word(end) === "finally") end = statementEnd(end + 1);
      }
      statementEnds.set(i, Math.min(end, count));
      continue;
    }
    const open = word(i + 1) === "await" ? i + 2 : i + 1;
    if (word(open) !== "(" || tokens[open].pair === undefined) continue;
    let end = statementEnd(tokens[open].pair + 1);
    if (text === "if" && word(end) === "else") end = statementEnd(end + 1);
    statementEnds.set(i, end);
  }

  /** Ends of function types by the index of their arrow, filled right to left. */
  const arrowTypeEnds = new Map<number, number>();
  /** Returns the index after the type that starts at `start`. */
  const skipType = (start: number): number => {
    let needsOperand = true;
    let constraints = 0;
    let conditions = 0;
    let i = start;
    for (; i < count; i = skipGroup(i) + 1) {
      const text = word(i)!;
      const punctuation = tokens[i].kind === "punctuation";
      if (needsOperand) {
        if (text === "|" || text === "&" || text === "-" || text === "<") {
          continue;
        } else if (TYPE_OPERATOR_WORDS.has(text)) {
          needsOperand =
            i + 1 < count &&
            (tokens[i + 1].kind !== "punctuation" ||
              TYPE_OPERAND_STARTS.has(word(i + 1)!));
        } else if (punctuation && !/^[([{]$/.test(text)) {
          return i;
        } else {
          needsOperand = false;
        }
      } else if (text === "extends" || text === "is") {
        if (text === "extends") constraints++;
        needsOperand = true;
      } else if (text === "?" && constraints > 0) {
        constraints--;
        conditions++;
        needsOperand = true;
      } else if (text === ":" && conditions > 0) {
        conditions--;
        needsOperand = true;
      } else if (text === "|" || text === "&") {
        if (word(i + 1) === text && touches(tokens[i], tokens[i + 1])) return i;
        needsOperand = true;
      } else if (text === "=>" && word(i - 1) === ")") {
        const end = conditions === 0 ? arrowTypeEnds.get(i) : undefined;
        if (end !== undefined) return end;
        needsOperand = true;
      } else if (text === ".") {
        needsOperand = true;
      } else if (!(
        (text === "<" && tokens[i].pair !== undefined) ||
        (text === "[" && !startsLine(i)) ||
        (text === "(" && word(i - 1) === "import") ||
        text === "${" ||
        (tokens[i].kind === "literal" &&
          (word(i - 1) === "}" || tokens[i - 1].kind === "literal"))
      )) {
        return i;
      }
    }
    return count;
  };

  const parents = new Int32Array(count);
  const braces = new Map<number, BraceKind>();
  /** Colons of a conditional expression or of a case label. */
  const valueColons = new Map<number, "ternary" | "case">();
  /** Braces of classes and enums. */
  const memberBodies = new Set<number>();
  /** Bodies by the index of the keyword `class`, `interface` or `enum`. */
  const bodies = new Map<number, number>();
  const types = new Set<number>();
  /** Names that `class`, `interface`, `type`, `enum` and `namespace` declare. */
  const declaredTypes = new Map<number, BindingNamespace>();
  const typeAliasEnds = new Map<number, number>();
  const namespaceBodies = new Map<number, number>();
  const scopeStarts = new Map<number, ScopeStart>();
  const implementsEnds = new Map<number, number>();
  let typeEnd = 0;

  const isMemberBody = (open: number): boolean =>
    memberBodies.has(open) || braces.get(open) === "type";

  /** True when the name at `i` is the name of a class, type or object member. */
  const startsMember = (i: number, acrossLines: boolean): boolean => {
    let before = i - 1;
    if (word(before) === "#") before--;
    if (word(before) === "*") before--;
    // A member has at most this many modifiers.
    for (let i = 0; i < MEMBER_MODIFIERS.size; i++)
      if (isWord(before) && MEMBER_MODIFIERS.has(tokens[before].text)) before--;
    return (
      before < 0 ||
      /^[{},;]$/.test(word(before)!) ||
      (acrossLines && startsLine(before + 1) && endsOperand(before))
    );
  };

  const isExpression = (i: number): boolean => {
    const before = word(i - 1);
    if (before !== ":") return followsOperator(tokens, i);
    return (
      valueColons.get(i - 1) === "ternary" ||
      braces.get(parents[i]) === "object"
    );
  };

  const findBody = (keyword: number): number | undefined => {
    for (let j = keyword + 1; j < count; j = skipGroup(j) + 1) {
      const text = word(j)!;
      if (text === "{") return j;
      if (isWord(j) ? HEADER_STOPS.has(text) : /^[;=)\]}:]$/.test(text)) break;
    }
    return undefined;
  };

  const readTypeHeader = (i: number): void => {
    const text = word(i)!;
    const named = isName(i + 1) && word(i + 1) !== "implements";
    const body = findBody(i);
    const end = body === undefined ? i + 2 : blockEnd(body);
    if (body !== undefined) {
      bodies.set(i, body);
      if (text === "interface") typeEnd = end;
      else memberBodies.add(body);
      for (let j = i + 1; text === "class" && j < body; j = skipGroup(j) + 1)
        if (word(j) === "implements") implementsEnds.set(j, body);
    }
    if (!named) return;
    const name = i + 1;
    const typeParameters = typeParametersAt(name + 1);
    if (text === "class" && isExpression(i)) {
      scopeStarts.set(name, {
        end,
        typeParameters,
        localName: name,
        localNamespace: "both",
      });
      return;
    }
    declaredTypes.set(name, text === "interface" ? "type" : "both");
    if (typeParameters)
      scopeStarts.set(typeParameters[0], { end, typeParameters });
  };

  const typeParametersAt = (open: number): [number, number] | undefined => {
    const close = word(open) === "<" ? tokens[open].pair : undefined;
    return close === undefined ? undefined : [open + 1, close];
  };

  const readWord = (i: number, group: { caseLabel: boolean }): void => {
    const text = word(i)!;
    const following = word(i + 1);
    if (implementsEnds.has(i)) {
      typeEnd = implementsEnds.get(i)!;
    } else if (text === "case") {
      group.caseLabel = following !== ":";
    } else if (text === "default") {
      group.caseLabel =
        following === ":" && braces.get(parents[i]) !== "object";
    } else if (
      text === "class" ||
      ((text === "interface" || text === "enum") && isName(i + 1))
    ) {
      readTypeHeader(i);
    } else if (text === "type" && isName(i + 1) && !startsLine(i + 1)) {
      const typeParameters = typeParametersAt(i + 2);
      const equals = typeParameters ? typeParameters[1] + 1 : i + 2;
      if (word(equals) !== "=") return;
      typeEnd = expressionEnd(equals + 1);
      declaredTypes.set(i + 1, "type");
      typeAliasEnds.set(i, word(typeEnd) === ";" ? typeEnd + 1 : typeEnd);
      if (typeParameters)
        scopeStarts.set(typeParameters[0], { end: typeEnd, typeParameters });
    } else if (text === "namespace" || text === "module") {
      if (!isName(i + 1)) return;
      let open = i + 2;
      while (word(open) === "." && isName(open + 1)) open += 2;
      if (word(open) === "{") {
        declaredTypes.set(i + 1, "both");
        if (skipGroup(open) > open) namespaceBodies.set(i, open);
      }
    } else if (
      (text === "as" || text === "satisfies") &&
      endsOperand(i - 1) &&
      braces.get(parents[i]) !== "module"
    ) {
      typeEnd = skipType(i + 1);
    }
  };

  /** True when the colon at `i` starts a type, not a value or a statement. */
  const startsAnnotation = (i: number): boolean => {
    const parent = parents[i];
    if (word(i - 1) === ")" || word(parent) === "(" || word(parent) === "[")
      return true;
    if (memberBodies.has(parent)) return true;
    const kind = braces.get(parent);
    if (kind === "object" || kind === "module") return false;
    const last = word(i - 1) === "!" ? i - 2 : i - 1;
    const first = Math.min(last, tokens[last]?.pair ?? last);
    const before = word(first - 1);
    return (
      before === "let" ||
      before === "const" ||
      before === "var" ||
      (before === "," && kind !== "unknown")
    );
  };

  /** Decides what the `{` at `open` starts, from the tokens in front of it. */
  const braceKind = (open: number): BraceKind => {
    if (open < typeEnd) return "type";
    const last = open - 1;
    const before = word(last);
    if (before === undefined) return "block";
    const isClause = (i: number): boolean =>
      word(i) === "import" || word(i) === "export";
    if (
      isClause(last) ||
      (before === "type" && isClause(last - 1)) ||
      (before === "," &&
        (isClause(last - 2) ||
          (word(last - 2) === "type" && isClause(last - 3))))
    )
      return "module";
    if (types.has(last)) return "block";
    if (before === "return" || before === "yield")
      return startsLine(open) ? "unknown" : "object";
    if (before === ">") return tokens[last].pair ? "block" : "unknown";
    if (before === "++" || before === "--" || before === "void")
      return "unknown";
    if (before !== ":") return OBJECT_PREFIXES.has(before) ? "object" : "block";
    const colon = valueColons.get(last);
    if (colon) return colon === "ternary" ? "object" : "block";
    const outer = braces.get(parents[open]);
    return outer === "object" || outer === "unknown" ? outer : "block";
  };

  const groups = [{ open: -1, questions: 0, caseLabel: false }];
  for (let i = 0; i < count; i++) {
    while (groups.length > 1 && skipGroup(groups.at(-1)!.open) <= i)
      groups.pop();
    const group = groups.at(-1)!;
    const parent = group.open;
    parents[i] = parent;
    const inType = i < typeEnd;
    if (inType && word(i - 1) !== "typeof") types.add(i);
    const text = word(i);
    if (isWord(i)) {
      if (!inType && !isMember(i)) readWord(i, group);
    } else if (text === "{") {
      braces.set(i, braceKind(i));
    } else if (text === "<") {
      typeEnd = Math.max(typeEnd, skipGroup(i));
    } else if (text === "," || text === ";") {
      group.questions = 0;
      const kind = braces.get(parent);
      // No object literal holds a `;` of its own.
      if (text === ";" && kind && kind !== "type") braces.set(parent, "block");
    } else if (text === "?") {
      const following = word(i + 1);
      const optional =
        following === undefined ||
        /^[:),;=\]}>?]$/.test(following) ||
        (following === "(" && isMemberBody(parent));
      const nullish = word(i - 1) === "?" && touches(tokens[i - 1], tokens[i]);
      if (!optional && !nullish) group.questions++;
    } else if (text === ":") {
      if (group.questions > 0) {
        group.questions--;
        valueColons.set(i, "ternary");
      } else if (group.caseLabel) {
        group.caseLabel = false;
        valueColons.set(i, "case");
      } else if (!inType && startsAnnotation(i)) {
        typeEnd = skipType(i + 1);
      }
    }
    if (skipGroup(i) > i)
      groups.push({ open: i, questions: 0, caseLabel: false });
  }

  /** A namespace with erased declarations still contributes a type binding. */
  const namespaceHasValue = (open: number): boolean => {
    const close = skipGroup(open);
    for (let i = open + 1; i < close;) {
      const exported = word(i) === "export";
      let keyword = exported ? i + 1 : i;
      if (word(keyword) === "declare") keyword++;
      const child = namespaceBodies.get(keyword);
      const interfaceBody =
        word(keyword) === "interface" ? bodies.get(keyword) : undefined;
      const aliasEnd = typeAliasEnds.get(keyword);
      if (
        child !== undefined &&
        declaredTypes.get(keyword + 1) === "namespace"
      ) {
        i = blockEnd(child);
      } else if (interfaceBody !== undefined) {
        i = blockEnd(interfaceBody);
      } else if (aliasEnd !== undefined) {
        i = aliasEnd;
      } else if (!exported && word(keyword) === "import") {
        i = statementEnd(keyword);
      } else {
        return true;
      }
    }
    return false;
  };
  // Classify children first. Each body skips its child bodies and declaration ranges.
  for (const [keyword, open] of Array.from(namespaceBodies).reverse()) {
    if (!namespaceHasValue(open)) declaredTypes.set(keyword + 1, "namespace");
  }

  /** Returns the index after the parameters and the return type that close at `close`. */
  const skipReturnType = (close: number): number =>
    word(close + 1) === ":" && !valueColons.has(close + 1)
      ? skipType(close + 2)
      : close + 1;
  const bodyEnd = (start: number): number =>
    word(start) === "{" ? blockEnd(start) : expressionEnd(start);

  for (let i = count - 1; i >= 0; i--)
    if (word(i) === "=>" && types.has(i)) arrowTypeEnds.set(i, skipType(i + 1));

  /** True for `let`, `const` and `var`, but not in `as const` or `const enum`. */
  const declaresVariables = (i: number): boolean =>
    /^(?:let|const|var)$/.test(word(i)!) &&
    !types.has(i) &&
    word(i + 1) !== "enum";

  const methodNames = new Set<number>();
  const arrows = new Set<number>();
  const addFunction = (
    open: number,
    close: number,
    end: number,
    rest?: Partial<ScopeStart>,
  ): void => {
    const generics = word(open - 1) === ">" ? tokens[open - 1].pair : undefined;
    const typeParameters =
      generics === undefined ? undefined : typeParametersAt(generics);
    scopeStarts.set(typeParameters?.[0] ?? open + 1, {
      end,
      functionScope: true,
      typeParameters,
      parameters: [open + 1, close],
      ...rest,
    });
  };
  for (let i = 0; i < count; i++) {
    if (word(i) === "=>" && !arrows.has(i)) {
      const last = i - 1;
      const open = word(last) === ")" ? tokens[last].pair : undefined;
      const end = arrowTypeEnds.get(i) ?? bodyEnd(i + 1);
      if (open !== undefined) addFunction(open, last, end);
      else if (isName(last))
        scopeStarts.set(last, {
          end,
          functionScope: true,
          parameters: [last, i],
        });
    }
    const close = word(i) === "(" ? tokens[i].pair : undefined;
    if (close === undefined) continue;
    const generics = word(i - 1) === ">" ? tokens[i - 1].pair : undefined;
    let name = (generics ?? i) - 1;
    const parent = parents[i];
    if (word(name) === "?" && isMemberBody(parent)) name--;
    let keyword = isWord(name) && word(name) !== "function" ? name - 1 : name;
    if (word(keyword) === "*") keyword--;
    const after = skipReturnType(close);
    const end = word(after) === "{" ? blockEnd(after) : after;

    if (word(keyword) === "function" && !isMember(keyword)) {
      const start = word(keyword - 1) === "async" ? keyword - 1 : keyword;
      const localName =
        name > keyword && isName(name) && isExpression(start)
          ? name
          : undefined;
      addFunction(i, close, end, { localName });
      continue;
    }
    const kind = braces.get(parent);
    const member = isMemberBody(parent);
    const canName =
      member || kind === "object"
        ? tokens[name]?.kind !== "punctuation" || word(name) === "]"
        : kind === "unknown" && isName(name);
    const first = word(name) === "]" ? (tokens[name].pair ?? name) : name;
    if (
      canName &&
      name > parent &&
      startsMember(first, member) &&
      (member || word(after) === "{")
    ) {
      methodNames.add(name);
      addFunction(i, close, end);
    } else if (word(name) === "catch" && word(name - 1) === "}") {
      addFunction(i, close, end, { functionScope: false });
    } else if (after > close + 2 && word(after) === "=>") {
      arrows.add(after);
      addFunction(i, close, bodyEnd(after + 1));
    }
  }

  return {
    word,
    isWord,
    isName,
    isMember,
    startsBinding,
    skipGroup,
    startsLine,
    blockEnd,
    expressionEnd,
    statementEnd,
    skipType,
    skipReturnType,
    parents,
    braces,
    valueColons,
    declaresVariables,
    bodies,
    types,
    declaredTypes,
    namespaceBodies,
    scopeStarts,
    methodNames,
    isMemberBody,
    startsMember,
  };
}

/** Returns the source text from the start of one token to the end of another one. */
function sliceTokens(
  lines: readonly string[],
  first: CodeToken,
  last: CodeToken,
): string {
  const text = lines.slice(first.line - 1, last.endLine);
  text[text.length - 1] = text[text.length - 1].slice(0, last.endCol - 1);
  text[0] = text[0].slice(first.col - 1);
  return text.length === 1 ? text[0] : text.map((l) => l.trim()).join(" ");
}

function readJsDoc(
  lines: readonly string[],
  span: SourceSpan | undefined,
): string | undefined {
  if (!span) return undefined;
  const text = lines.slice(span.line - 1, span.endLine);
  text[text.length - 1] = text[text.length - 1].slice(0, span.endCol - 3);
  text[0] = text[0].slice(span.col + 2);
  const cleaned = text
    .map((line) => line.replace(/^\s*\*\s?/, "").trim())
    .filter((line) => line.length > 0)
    .join(" ");
  return cleaned || undefined;
}

/** Splits the parameters between two parentheses at the top-level commas. */
function readParameters(
  lines: readonly string[],
  tokens: readonly CodeToken[],
  open: number,
  close: number,
): string[] {
  const parameters: string[] = [];
  let first = open + 1;
  for (let i = first; i <= close; i++) {
    if (i === close || tokens[i].text === ",") {
      if (i > first)
        parameters.push(sliceTokens(lines, tokens[first], tokens[i - 1]));
      first = i + 1;
    }
    i = Math.max(i, tokens[i].pair ?? i);
  }
  return parameters;
}

function kindToSymbolKind(kind: JsTsDeclarationKind): SymbolKind {
  switch (kind) {
    case "function":
      return SymbolKind.Function;
    case "class":
      return SymbolKind.Class;
    case "method":
      return SymbolKind.Method;
    case "interface":
      return SymbolKind.Interface;
    case "type":
      return SymbolKind.Struct;
    case "enum":
      return SymbolKind.Enum;
    case "constant":
      return SymbolKind.Constant;
    default:
      return SymbolKind.Variable;
  }
}

function kindToCompletionKind(kind: JsTsDeclarationKind): CompletionItemKind {
  switch (kind) {
    case "function":
      return CompletionItemKind.Function;
    case "class":
      return CompletionItemKind.Class;
    case "method":
      return CompletionItemKind.Method;
    case "interface":
      return CompletionItemKind.Interface;
    case "type":
      return CompletionItemKind.Struct;
    case "enum":
      return CompletionItemKind.Enum;
    case "constant":
      return CompletionItemKind.Constant;
    default:
      return CompletionItemKind.Variable;
  }
}

interface DeclarationEntry {
  readonly line: number;
  readonly kind: JsTsDeclarationKind;
  readonly keyword: string;
  readonly body: boolean;
}

function declarationsConflict(
  left: DeclarationEntry,
  right: DeclarationEntry,
  language: JsTsLanguageId,
): boolean {
  const leftTypeOnly = left.kind === "interface" || left.kind === "type";
  const rightTypeOnly = right.kind === "interface" || right.kind === "type";
  if (left.kind === "interface" && right.kind === "interface") return false;
  if (
    (left.kind === "interface" && right.kind === "class") ||
    (left.kind === "class" && right.kind === "interface")
  )
    return false;
  if (leftTypeOnly !== rightTypeOnly) {
    const value = leftTypeOnly ? right : left;
    return value.kind === "class" || value.kind === "enum";
  }
  if (left.kind === "enum" && right.kind === "enum") {
    return left.keyword !== right.keyword;
  }
  if (left.kind === "function" && right.kind === "function") {
    return language !== "typescript" || (left.body && right.body);
  }
  return left.keyword !== "var" || right.keyword !== "var";
}

const DECLARATION_MODIFIERS = new Set([
  "abstract",
  "async",
  "declare",
  "default",
  "export",
]);

const DECLARATION_KEYWORDS = new Set([
  "class",
  "const",
  "enum",
  "function",
  "interface",
  "let",
  "type",
  "var",
]);

/** A declaration in the token list. All fields are token indices. */
interface DeclarationSpan {
  readonly name: number;
  /** First token, the modifiers included. */
  readonly first: number;
  readonly last: number;
  /** Opening brace of the body. */
  readonly body?: number;
  /** Opening parenthesis of the parameters. */
  readonly open?: number;
}

/**
 * Performs static syntax and structural analysis on JavaScript or TypeScript
 * source text, returning diagnostics, hierarchical outline symbols, folding
 * ranges, and indexed declarations.
 */
export function analyzeJsTsText(
  text: string,
  languageId: JsTsLanguageId = "typescript",
): JsTsAnalysisResult {
  const lines = text.split(/\r?\n/);
  const { tokens, docs, ...scan } = scanJsTs(text);
  const structure = readStructure(tokens);
  const { word, isName, isWord, skipGroup, startsLine } = structure;
  const diagnostics = [...scan.diagnostics];
  const foldingRanges = [...scan.folds];
  const declarations: JsTsDeclaration[] = [];
  const symbols: DocumentSymbol[] = [];
  const topLevel = new Map<string, DeclarationEntry[]>();

  const reportAt = (name: number, message: string, code: string): void => {
    const { line, col, endCol } = tokens[name];
    diagnostics.push(
      makeDiagnostic(MarkerSeverity.Error, message, line, col, endCol, code),
    );
  };

  /** Returns the last token on the line of `first`, at most `limit`. */
  const lastOnLine = (first: number, limit: number): number => {
    let last = first;
    while (last < limit && !startsLine(last + 1)) last++;
    return last;
  };

  const signatureOf = ({ first, last, body }: DeclarationSpan): string => {
    if (tokens[last].endLine === tokens[first].line)
      return sliceTokens(lines, tokens[first], tokens[last]);
    const headerEnd = body === undefined ? lastOnLine(first, last) : body - 1;
    return sliceTokens(lines, tokens[first], tokens[headerEnd])
      .replace(/\s*\{\s*$/, "")
      .replace(/\( /g, "(")
      .replace(/,? \)/g, ")");
  };

  const addSymbol = (
    span: DeclarationSpan,
    kind: JsTsDeclarationKind,
    container: DocumentSymbol[],
    symbolKind = kindToSymbolKind(kind),
  ): DocumentSymbol[] => {
    const { text: name, line, col, endLine, endCol } = tokens[span.name];
    const last = tokens[span.last];
    const selectionRange = new Range(line, col, endLine, endCol);
    const range = new Range(
      tokens[span.first].line,
      tokens[span.first].col,
      last.endLine,
      last.endCol,
    );
    const signature = signatureOf(span);
    const close = span.open === undefined ? undefined : tokens[span.open].pair;
    const documentation = readJsDoc(lines, docs.get(span.first));
    declarations.push({
      name,
      kind,
      signature,
      ...(close === undefined
        ? {}
        : { parameters: readParameters(lines, tokens, span.open!, close) }),
      ...(documentation ? { documentation } : {}),
      lineNumber: line,
      selectionRange,
      range,
    });
    const children: DocumentSymbol[] = [];
    container.push({
      name,
      detail: signature,
      kind: symbolKind,
      range,
      selectionRange,
      ...(kind === "class" || kind === "interface" ? { children } : {}),
    });
    return children;
  };

  /** Finds the parameters, the body and the end of a function or a method. */
  const functionSpan = (name: number, first: number): DeclarationSpan => {
    let open = word(name + 1) === "?" ? name + 2 : name + 1;
    if (word(open) === "<") open = skipGroup(open) + 1;
    const close = word(open) === "(" ? tokens[open].pair : undefined;
    if (close === undefined) {
      return { name, first, last: lastOnLine(name, tokens.length - 1) };
    }
    const after = structure.skipReturnType(close);
    if (word(after) === "{") return bodySpan(name, first, after, open);
    return { name, first, open, last: word(after) === ";" ? after : after - 1 };
  };

  const bodySpan = (
    name: number,
    first: number,
    body: number | undefined,
    open?: number,
  ): DeclarationSpan => {
    const last = body === undefined ? undefined : tokens[body].pair;
    return {
      name,
      first,
      open,
      body,
      last: last ?? lastOnLine(name, tokens.length - 1),
    };
  };

  const statementSpan = (name: number, first: number): DeclarationSpan => {
    let end = structure.expressionEnd(name);
    while (word(end) === "," && structure.startsBinding(end + 1))
      end = structure.expressionEnd(end + 1);
    return { name, first, last: word(end) === ";" ? end : end - 1 };
  };

  const isStatementStart = (i: number): boolean => {
    if (startsLine(i) || /^[;{}]$/.test(word(i - 1)!)) return true;
    const decorator = word(i - 1) === ")" ? (tokens[i - 1].pair ?? i) : i;
    return word(decorator - 2) === "@";
  };

  const addDeclaration = (
    keyword: number,
    first: number,
  ): { members?: DocumentSymbol[] } | undefined => {
    const text = word(keyword)!;
    const typescript = languageId === "typescript";
    const name =
      text === "function" && word(keyword + 1) === "*"
        ? keyword + 2
        : keyword + 1;
    if (!isName(name)) return undefined;
    let kind: JsTsDeclarationKind;
    let span: DeclarationSpan;
    let label = text;
    if (structure.declaresVariables(keyword)) {
      kind = text === "const" ? "constant" : "variable";
      span = statementSpan(name, first);
      if (text === "const") checkInitializer(name, first);
    } else {
      if (text === "const" || !isStatementStart(first)) return undefined;
      if (text === "function") {
        kind = "function";
        span = functionSpan(name, first);
      } else if (text === "class") {
        kind = "class";
        span = bodySpan(name, first, structure.bodies.get(keyword));
      } else if (!typescript || startsLine(name)) {
        return undefined;
      } else if (text === "interface" || text === "enum") {
        kind = text;
        if (word(keyword - 1) === "const") label = "const enum";
        span = bodySpan(name, first, structure.bodies.get(keyword));
      } else if (text === "type" && structure.declaredTypes.has(name)) {
        kind = "type";
        span = statementSpan(name, first);
      } else {
        return undefined;
      }
    }

    const entry: DeclarationEntry = {
      line: tokens[name].line,
      kind,
      keyword: label,
      body: span.body !== undefined,
    };
    const { text: declared } = tokens[name];
    const previous = topLevel.get(declared) ?? [];
    const conflict = previous.find((other) =>
      declarationsConflict(other, entry, languageId),
    );
    if (conflict) {
      reportAt(
        name,
        `Duplicate declaration of '${declared}' (previously declared at line ${conflict.line}).`,
        "duplicate-declaration",
      );
    }
    // Entries of one sort give one answer, so one of them is enough.
    if (
      !previous.some(
        (other) => other.keyword === entry.keyword && other.body === entry.body,
      )
    )
      previous.push(entry);
    topLevel.set(declared, previous);
    const children = addSymbol(span, kind, symbols);
    const hasMembers = kind === "class" || kind === "interface";
    return { members: hasMembers && span.body ? children : undefined };
  };

  const checkInitializer = (name: number, first: number): void => {
    for (let i = first; i < name; i++) if (word(i) === "declare") return;
    const end =
      word(name + 1) === ":" ? structure.skipType(name + 2) : name + 1;
    if (word(end) !== ";") return;
    reportAt(
      name,
      `Constant '${tokens[name].text}' declaration must have an initializer.`,
      "const-initializer",
    );
  };

  const addMember = (i: number, children: DocumentSymbol[]): void => {
    let open = word(i + 1) === "?" ? i + 2 : i + 1;
    if (word(open) === "<") open = skipGroup(open) + 1;
    if (word(open) !== "(" || !structure.startsMember(i, true)) return;
    let first = i;
    while (/^[#*]$/.test(word(first - 1)!)) first--;
    while (isWord(first - 1) && !startsLine(first)) first--;
    addSymbol(
      functionSpan(i, first),
      "method",
      children,
      tokens[i].text === "constructor"
        ? SymbolKind.Constructor
        : SymbolKind.Method,
    );
  };

  let depth = 0;
  let members: DocumentSymbol[] | undefined;
  let imports: { start: number; end: number } | undefined;
  const closeImports = (): void => {
    if (imports && imports.end > imports.start)
      foldingRanges.push({ ...imports, kind: FoldingRangeKind.Imports });
    imports = undefined;
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = word(i);
    if (token === "{" || token === "${") {
      depth++;
    } else if (token === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) members = undefined;
    } else if (!isWord(i)) {
      // Parentheses, brackets and type arguments hold no declaration.
      i = skipGroup(i);
    } else if (structure.isMember(i)) {
      continue;
    } else if (depth === 1 && members) {
      addMember(i, members);
    } else if (depth === 0) {
      if (token === "import" && startsLine(i) && word(i + 1) !== "(") {
        const last = tokens[statementSpan(i, i).last];
        const { line } = tokens[i];
        if (imports && line > imports.end + 1) closeImports();
        imports = { start: imports?.start ?? line, end: last.endLine };
        continue;
      }
      if (!DECLARATION_KEYWORDS.has(token!)) continue;
      let first = i;
      if (token === "enum" && word(i - 1) === "const") first--;
      while (DECLARATION_MODIFIERS.has(word(first - 1) ?? "")) first--;
      const added = addDeclaration(i, first);
      if (added) members = added.members;
    }
  }
  closeImports();

  return { diagnostics, symbols, foldingRanges, declarations };
}

/**
 * Formats JavaScript or TypeScript source text using deterministic brace-based
 * indentation while preserving string literals, template literals, comments,
 * and blank lines.
 */
export function formatJsTsText(
  text: string,
  options: JsTsFormatOptions = {},
): string {
  const tabSize = options.tabSize ?? 2;
  const spaces =
    Number.isInteger(tabSize) && tabSize >= 1 && tabSize <= 32 ? tabSize : 2;
  const insertSpaces = options.insertSpaces ?? true;
  const unit = insertSpaces ? " ".repeat(spaces) : "\t";
  const parts = text.split(/(\r?\n)/);
  const { maskedLines } = scanJsTs(text);
  let indentLevel = 0;

  for (let i = 0; i < maskedLines.length; i++) {
    const line = parts[2 * i];
    const { code, startsInLiteral, endsInLiteral } = maskedLines[i];
    const maskedTrimmed = code.trim();
    let leadingCloses = 0;
    for (const ch of maskedTrimmed) {
      if (ch === "}" || ch === "]" || ch === ")") leadingCloses++;
      else break;
    }

    const isCaseLabel = /^(?:case\b|default\s*:)/.test(maskedTrimmed);
    const effectiveIndent = Math.max(
      0,
      indentLevel - leadingCloses - (isCaseLabel ? 1 : 0),
    );
    const withoutTrailing = endsInLiteral ? line : line.trimEnd();
    if (!startsInLiteral) {
      const trimmed = withoutTrailing.trimStart();
      parts[2 * i] = trimmed ? unit.repeat(effectiveIndent) + trimmed : "";
    } else {
      parts[2 * i] = withoutTrailing;
    }

    let netDelta = 0;
    for (const ch of maskedTrimmed) {
      if (ch === "{" || ch === "[" || ch === "(") netDelta++;
      else if (ch === "}" || ch === "]" || ch === ")") netDelta--;
    }
    indentLevel = Math.max(0, indentLevel + netDelta);
  }

  return parts.join("");
}

function getWordAt(
  line: string,
  column: number,
): {
  readonly word: string;
  readonly startCol: number;
  readonly endCol: number;
} | null {
  const idx = Math.max(0, Math.min(line.length, column - 1));
  let start = idx;
  while (start > 0 && isIdentChar(line[start - 1])) start--;
  let end = idx;
  while (end < line.length && isIdentChar(line[end])) end++;
  if (start === end) return null;
  const word = line.slice(start, end);
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(word)) return null;
  return { word, startCol: start + 1, endCol: end + 1 };
}

interface BindingScope {
  readonly parent?: BindingScope;
  readonly names: Map<string, LocalBinding>;
  readonly types: Map<string, LocalBinding>;
  readonly end: number;
  readonly functionScope: boolean;
  /** The block of a function or a catch clause. It cannot declare the names of this scope again. */
  body?: BindingScope;
}

interface LocalBinding {
  /** Index of the first token that declares the binding. */
  readonly declaration: number;
  readonly scope: BindingScope;
}

function tokenRange(token: CodeToken): Range {
  return new Range(token.line, token.col, token.endLine, token.endCol);
}

function indexLocalBindings(tokens: readonly CodeToken[]) {
  const structure = readStructure(tokens);
  const { word, isWord, isName, isMember, skipGroup, blockEnd, parents } =
    structure;
  const { braces, types, expressionEnd, statementEnd } = structure;
  const namespaceOpens = new Set(structure.namespaceBodies.values());
  const createScope = (
    end: number,
    parent?: BindingScope,
    functionScope = false,
  ): BindingScope => ({
    parent,
    names: new Map(),
    types: new Map(),
    end: Math.min(end, parent?.end ?? end),
    functionScope,
  });
  const scopes: BindingScope[] = [];
  const declarations = new Map<number, LocalBinding>();
  const notReferences = new Set(structure.methodNames);
  /** Text that a rename writes in front of the new name or after it. */
  const prefixes = new Map<number, string>();
  const suffixes = new Map<number, string>();
  /** Names in braces that are an object or a block. */
  const unsure = new Set<number>();
  /** Names in an export list, which stand for a value and a type. */
  const exported = new Set<number>();
  /** Names of type-only imports, which a type query can still read as a value. */
  const typeImports = new Set<number>();
  const typeOnlyNamespaces = new Set<LocalBinding>();
  /** Bindings that can qualify the right-hand side of an import alias. */
  const namespaceBindings = new Set<LocalBinding>();
  const qualifiedAliases = new Set<number>();
  const unqualifiedAliases = new Set<number>();
  /** Constructor parameters that also declare a property. */
  const parameterProperties = new Set<number>();

  const declare = (
    i: number,
    target: BindingScope,
    namespace: BindingNamespace = "value",
  ): LocalBinding | undefined => {
    if (!isName(i)) return undefined;
    const name = tokens[i].text;
    const tables =
      namespace === "both"
        ? [target.types, target.names]
        : [
            namespace === "type" || namespace === "namespace"
              ? target.types
              : target.names,
          ];
    let known = tables.map((table) => table.get(name)).find(Boolean);
    if (namespace === "namespace") known ??= target.names.get(name);
    if (namespace === "value" && known === undefined) {
      const type = target.types.get(name);
      if (type !== undefined && typeOnlyNamespaces.has(type)) known = type;
    }
    const binding = known ?? { declaration: i, scope: target };
    if (namespace === "namespace") typeOnlyNamespaces.add(binding);
    for (const table of tables) table.set(name, binding);
    declarations.set(i, binding);
    return binding;
  };

  const collectBindings = (
    first: number,
    end: number,
    target: BindingScope,
    pattern?: string,
  ): void => {
    for (let i = first; i < end; i++) {
      if (word(i) === "," || word(i) === "...") continue;
      if (PARAMETER_MODIFIERS.has(word(i) ?? "") && isWord(i + 1)) {
        parameterProperties.add(i + 1);
        continue;
      }
      const key = i;
      const keyEnd = skipGroup(i);
      if (pattern === "{" && word(keyEnd + 1) === ":") {
        if (keyEnd === i) notReferences.add(i);
        i = keyEnd + 2;
      }
      if (word(i) === "{" || word(i) === "[") {
        const close = skipGroup(i);
        if (close > i) collectBindings(i + 1, close, target, word(i));
        i = close;
      } else {
        declare(i, target);
        if (pattern === "{" && key === i && word(i - 1) !== "...")
          prefixes.set(i, tokens[i].text + ": ");
      }
      while (i + 1 < end && word(i + 1) !== ",") i = skipGroup(i + 1);
    }
  };

  const declareTypeParameters = (
    [first, end]: readonly [number, number],
    target: BindingScope,
  ): void => {
    for (let i = first; i < end; i++) {
      while (/^(?:const|in|out)$/.test(word(i)!) && isWord(i + 1)) i++;
      declare(i, target, "type");
      while (i + 1 < end && word(i) !== ",") i = skipGroup(i + 1);
    }
  };

  /** Reads the specifiers between the braces of an import or an export. */
  const readSpecifiers = (
    open: number,
    read: (name: number, alias: number | undefined, typeOnly: boolean) => void,
  ): void => {
    for (let i = open + 1; i < skipGroup(open); i++) {
      if (word(i) === ",") continue;
      const typeOnly =
        word(i) === "type" && isWord(i + 1) && word(i + 1) !== "as";
      if (typeOnly) notReferences.add(i++);
      const alias = word(i + 1) === "as" ? i + 2 : undefined;
      read(i, alias, typeOnly);
      i = alias ?? i;
    }
  };

  const readImport = (keyword: number, target: BindingScope): void => {
    let i = keyword + 1;
    const typeOnly =
      word(i) === "type" && word(i + 1) !== "from" && word(i + 1) !== ",";
    if (typeOnly) i++;
    const declareImport = (name: number, isType: boolean): void => {
      if (isType) typeImports.add(name);
      const binding = declare(name, target, isType ? "type" : "both");
      if (binding) namespaceBindings.add(binding);
    };
    if (isName(i)) {
      declareImport(i, typeOnly);
      if (word(i + 1) === "=" && isName(i + 2)) {
        const following = word(i + 3);
        if (following === ".") qualifiedAliases.add(i + 2);
        else if (following !== "(") unqualifiedAliases.add(i + 2);
        return;
      }
      i += word(i + 1) === "," ? 2 : 1;
    }
    if (word(i) === "*" && word(i + 1) === "as") declareImport(i + 2, typeOnly);
    if (word(i) !== "{") return;
    readSpecifiers(i, (name, alias, typeName) => {
      if (alias === undefined) prefixes.set(name, tokens[name].text + " as ");
      else notReferences.add(name);
      declareImport(alias ?? name, typeOnly || typeName);
    });
  };

  const readExport = (keyword: number): void => {
    const open = word(keyword + 1) === "type" ? keyword + 2 : keyword + 1;
    if (word(open) === "=") exported.add(open + 1);
    if (word(open) === "*") notReferences.add(open + 2);
    if (word(open) !== "{") return;
    const reExport = word(skipGroup(open) + 1) === "from";
    readSpecifiers(open, (name, alias) => {
      if (alias !== undefined) notReferences.add(alias);
      if (reExport) notReferences.add(name);
      else exported.add(name);
      if (alias === undefined) suffixes.set(name, " as " + tokens[name].text);
    });
  };

  const localNames = new Set<number>();
  for (const { localName } of structure.scopeStarts.values())
    if (localName !== undefined) localNames.add(localName);

  /** Scopes that start in front of their block. */
  const headers = new Set<BindingScope>();
  let scope = createScope(tokens.length, undefined, true);
  for (let i = 0; i < tokens.length; i++) {
    while (scope.parent && scope.end <= i) scope = scope.parent;
    const start = structure.scopeStarts.get(i);
    if (start) {
      scope = createScope(start.end, scope, start.functionScope);
      headers.add(scope);
      if (start.typeParameters)
        declareTypeParameters(start.typeParameters, scope);
      if (start.parameters) collectBindings(...start.parameters, scope);
      if (start.localName !== undefined)
        declare(start.localName, scope, start.localNamespace);
    }
    const current = word(i);
    const head = word(i - 1) === "await" ? i - 2 : i - 1;
    const loop = current === "(" && word(head) === "for" && !isMember(head);
    if (current === "{") {
      const block = createScope(blockEnd(i), scope, namespaceOpens.has(i));
      if (headers.has(scope) && block.end === scope.end) scope.body = block;
      scope = block;
    } else if (loop) scope = createScope(statementEnd(skipGroup(i) + 1), scope);
    scopes.push(scope);

    if (!isWord(i) || isMember(i)) continue;
    const declared = structure.declaredTypes.get(i);
    if (declared) {
      const binding = declare(i, scope, declared);
      if (
        binding &&
        (structure.namespaceBodies.has(i - 1) || word(i - 1) === "enum")
      )
        namespaceBindings.add(binding);
    }
    if (structure.declaresVariables(i)) {
      let target = scope;
      while (current === "var" && target.parent && !target.functionScope)
        target = target.parent;
      let first = i + 1;
      const last = skipGroup(first) + 1;
      if (isWord(last) && (word(last) === "of" || word(last) === "in")) {
        collectBindings(first, last, target);
        continue;
      }
      while (structure.startsBinding(first)) {
        collectBindings(first, skipGroup(first) + 1, target);
        const end = expressionEnd(first);
        if (word(end) !== ",") break;
        first = end + 1;
      }
    } else if (current === "function") {
      const name = word(i + 1) === "*" ? i + 2 : i + 1;
      if (!localNames.has(name)) declare(name, scope);
    } else if (current === "import") {
      readImport(i, scope);
    } else if (current === "export") {
      readExport(i);
    }
  }

  const isReference = (i: number): boolean => {
    if (!isName(i)) return false;
    if (declarations.has(i)) return true;
    if (notReferences.has(i) || isMember(i)) return false;
    const previous = word(i - 1);
    const jump = previous === "break" || previous === "continue";
    if (previous === "#" || (jump && !structure.startsLine(i))) return false;
    const parent = parents[i];
    if (structure.isMemberBody(parent)) return !structure.startsMember(i, true);
    // A name in front of a colon is a key or a label, or its declaration.
    let colon = i + 1;
    if (word(colon) === "?" || word(colon) === "!") colon++;
    if (word(colon) === ":" && !structure.valueColons.has(colon)) return false;
    const following = word(i + 1);
    if (
      (i - 1 === parent || previous === ",") &&
      (following === "," || following === "}" || following === "=")
    ) {
      const kind = braces.get(parent);
      // The key __proto__ with a value sets the prototype, unless it is computed.
      const key =
        tokens[i].text === "__proto__" ? '["__proto__"]' : tokens[i].text;
      if (kind === "object") prefixes.set(i, key + ": ");
      else if (kind === "unknown") unsure.add(i);
    }
    return true;
  };
  const references = tokens.map((_, i) => isReference(i));

  const lookUp = (
    i: number,
    table: "names" | "types" | "either",
    accepts: (binding: LocalBinding) => boolean = () => true,
  ) => {
    for (
      let scope: BindingScope | undefined = scopes[i];
      scope;
      scope = scope.parent
    ) {
      const name = tokens[i].text;
      const binding =
        table === "either"
          ? (scope.names.get(name) ?? scope.types.get(name))
          : scope[table].get(name);
      if (binding && accepts(binding)) return binding;
    }
    return undefined;
  };
  /** True when the name at `i` is in a type but names a value: in a predicate or a computed key. */
  const namesValue = (i: number): boolean =>
    word(i + 1) === "is" ||
    word(i - 1) === "asserts" ||
    (word(i - 1) === "[" &&
      (word(i + 1) === "]" || word(i + 1) === ".") &&
      structure.isMemberBody(parents[i - 1]) &&
      structure.startsMember(i - 1, true));
  /** Returns the binding of the name at `i`, unless the name is no reference. */
  const resolve = (i: number): LocalBinding | undefined => {
    if (!references[i]) return undefined;
    const declared = declarations.get(i);
    if (declared) return declared;
    if (qualifiedAliases.has(i)) {
      return (
        lookUp(i, "types", (binding) => namespaceBindings.has(binding)) ??
        lookUp(i, "names")
      );
    }
    if (unqualifiedAliases.has(i)) return lookUp(i, "either");
    if (types.has(i) && !namesValue(i))
      return PRIMITIVE_TYPES.has(tokens[i].text)
        ? undefined
        : lookUp(i, "types");
    const value = lookUp(i, "names");
    if (value) return value;
    // An export covers a value and a type. Elsewhere only an imported type can have a value.
    return exported.has(i) || word(i - 1) === "default"
      ? lookUp(i, "types")
      : lookUp(i, "types", ({ declaration }) => typeImports.has(declaration));
  };
  /** True when the export of the name at `i` covers `binding` and another one. */
  const sharesExport = (i: number, binding: LocalBinding): boolean => {
    if (!exported.has(i)) return false;
    const value = lookUp(i, "names");
    const type = lookUp(i, "types");
    if (!value || !type || value === type) return false;
    return value === binding || type === binding;
  };

  return {
    scopes,
    declarations,
    references,
    resolve,
    sharesExport,
    prefixes,
    suffixes,
    unsure,
    parameterProperties,
  };
}

/** Finds the word at a position; its end belongs to it. */
function findWord(tokens: readonly CodeToken[], position: IPosition): number {
  return tokens.findIndex(
    (token) =>
      token.kind === "word" &&
      token.line === position.lineNumber &&
      token.col <= position.column &&
      position.column <= token.endCol,
  );
}

function findLocalBinding(model: ITextModel, position: IPosition) {
  const { tokens, jsx, tooDeep } = scanJsTs(model.getValue());
  const index = findWord(tokens, position);
  if (index < 0 || tooDeep) return null;
  const bindings = indexLocalBindings(tokens);
  const binding = bindings.resolve(index);
  return binding
    ? { ...bindings, binding, index, token: tokens[index], tokens, jsx }
    : null;
}

function findRenamable(model: ITextModel, position: IPosition) {
  const local = findLocalBinding(model, position);
  // The names of JSX attributes and text are not tokens of their own, so a
  // rename could change them.
  if (!local || local.jsx) return null;
  // A parameter property is a class member too. Subclasses and other files can
  // use it, and its new name can be taken by another member.
  return local.parameterProperties.has(local.binding.declaration)
    ? null
    : local;
}

function localRenameEdits(
  model: ITextModel,
  position: IPosition,
  newName: string,
): WorkspaceEdit | null {
  const local = findRenamable(model, position);
  if (!local) return null;
  const { binding, scopes, tokens, references, resolve } = local;
  const oldName = tokens[binding.declaration].text;
  if (newName === oldName) return { edits: [] };
  const hasName = (scope: BindingScope) =>
    scope.names.has(newName) || scope.types.has(newName);
  const { parent, body } = binding.scope;
  const joined = parent?.body === binding.scope ? parent : body;
  if (hasName(binding.scope) || (joined && hasName(joined))) return null;
  if (
    PRIMITIVE_TYPES.has(newName) &&
    binding.scope.types.get(oldName) === binding
  )
    return null;
  /** True when a scope between `scope` and the binding has the new name. */
  const isCaptured = (scope: BindingScope | undefined): boolean => {
    let captured = false;
    for (; scope; scope = scope.parent) {
      if (scope === binding.scope) return captured;
      captured ||= hasName(scope);
    }
    return false;
  };
  const edits: WorkspaceTextEdit[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!references[i]) continue;
    const { text } = tokens[i];
    if (text === oldName && local.sharesExport(i, binding)) return null;
    if (text === oldName && resolve(i) === binding) {
      if (local.unsure.has(i)) return null;
      if (isCaptured(scopes[i])) return null;
      edits.push({
        resource: model.uri,
        textEdit: {
          range: tokenRange(tokens[i]),
          text:
            (local.prefixes.get(i) ?? "") +
            newName +
            (local.suffixes.get(i) ?? ""),
        },
      });
    } else if (text === newName) {
      for (
        let scope: BindingScope | undefined = scopes[i];
        scope;
        scope = scope.parent
      ) {
        if (scope === binding.scope) return null;
        if (hasName(scope)) break;
      }
    }
  }
  return { edits };
}

function findActiveCallContext(tokens: readonly CodeToken[]): {
  readonly callee: string;
  readonly receiver?: string;
  readonly activeParameter: number;
} | null {
  let commas = 0;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const { text, pair } = tokens[i];
    if (pair !== undefined && pair < i) {
      i = pair;
      continue;
    }
    if (text === ",") {
      commas++;
    } else if (text === "(") {
      const calleeIndex = tokens[i - 1]?.text === "?." ? i - 2 : i - 1;
      const callee = tokens[calleeIndex];
      if (callee?.kind === "word" && !RESERVED_WORDS.has(callee.text)) {
        const separator = tokens[calleeIndex - 1]?.text;
        const receiver =
          separator === "." || separator === "?."
            ? tokens[calleeIndex - 2]?.text
            : undefined;
        return { callee: callee.text, receiver, activeParameter: commas };
      }
      commas = 0;
    } else if (text === "[" || text === "{") {
      commas = 0;
    }
  }
  return null;
}

/**
 * Registers all built-in JavaScript and TypeScript Monaco-compatible providers
 * (completions, hover, signature help, go-to-definition, document highlights,
 * safe rename, document symbols, folding ranges, document formatting) on
 * `registry` and returns a handle that also attaches live diagnostics.
 */
export function registerJsTsLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: JsTsLanguageFeaturesOptions = {},
): JsTsLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "js-ts-service";
  const languages: readonly JsTsLanguageId[] = options.languages ?? [
    "javascript",
    "typescript",
  ];
  const disposables: EditorDisposable[] = [];

  for (const lang of languages) {
    disposables.push(
      registry.registerCompletionItemProvider(lang, {
        triggerCharacters: ["."],
        provideCompletionItems(model: ITextModel, position: IPosition) {
          const line = model.getLineContent(position.lineNumber);
          const before = line.slice(0, position.column - 1);
          const memberMatch =
            /([A-Za-z_$][A-Za-z0-9_$]*)\.\s*([A-Za-z0-9_$]*)$/.exec(before);
          if (memberMatch) {
            const receiver = memberMatch[1];
            const prefix = memberMatch[2];
            const members = Object.hasOwn(BUILTIN_MEMBERS, receiver)
              ? BUILTIN_MEMBERS[receiver]
              : undefined;
            if (!members) return { suggestions: [] };
            const range = new Range(
              position.lineNumber,
              position.column - prefix.length,
              position.lineNumber,
              getWordAt(line, position.column)?.endCol ?? position.column,
            );
            const suggestions: CompletionItem[] = Object.entries(members).map(
              ([name, info]) => ({
                label: name,
                kind: info.params
                  ? CompletionItemKind.Method
                  : CompletionItemKind.Constant,
                detail: info.signature,
                documentation: info.summary,
                insertText: name,
                range,
              }),
            );
            return { suggestions };
          }

          const wordInfo = getWordAt(line, position.column);
          const range = wordInfo
            ? new Range(
                position.lineNumber,
                wordInfo.startCol,
                position.lineNumber,
                wordInfo.endCol,
              )
            : new Range(
                position.lineNumber,
                position.column,
                position.lineNumber,
                position.column,
              );

          const analysis = analyzeJsTsText(model.getValue(), lang);
          const seen = new Set<string>();
          const suggestions: CompletionItem[] = [];

          for (const decl of analysis.declarations) {
            if (seen.has(decl.name)) continue;
            seen.add(decl.name);
            suggestions.push({
              label: decl.name,
              kind: kindToCompletionKind(decl.kind),
              detail: decl.signature,
              ...(decl.documentation
                ? { documentation: decl.documentation }
                : {}),
              insertText: decl.name,
              range,
            });
          }

          for (const [name, info] of Object.entries(BUILTIN_GLOBALS)) {
            if (seen.has(name)) continue;
            seen.add(name);
            suggestions.push({
              label: name,
              kind: CompletionItemKind.Variable,
              detail: info.signature,
              documentation: info.summary,
              insertText: name,
              range,
            });
          }

          const keywords =
            lang === "typescript"
              ? [...JS_KEYWORDS, ...TS_KEYWORDS]
              : JS_KEYWORDS;
          for (const kw of keywords) {
            if (seen.has(kw)) continue;
            seen.add(kw);
            suggestions.push({
              label: kw,
              kind: CompletionItemKind.Keyword,
              ...(Object.hasOwn(KEYWORD_DOCS, kw)
                ? { documentation: KEYWORD_DOCS[kw] }
                : {}),
              insertText: kw,
              range,
            });
          }

          if (lang === "typescript") {
            for (const typeName of TS_UTILITY_TYPES) {
              if (seen.has(typeName)) continue;
              seen.add(typeName);
              suggestions.push({
                label: typeName,
                kind: CompletionItemKind.Interface,
                insertText: typeName,
                range,
              });
            }
          }

          return { suggestions };
        },
      }),
    );

    disposables.push(
      registry.registerHoverProvider(lang, {
        provideHover(model: ITextModel, position: IPosition) {
          const text = model.getValue();
          const { tokens } = scanJsTs(text);
          const index = findWord(tokens, position);
          if (index < 0) return null;
          const word = tokens[index].text;
          const show = (value: string) => ({
            range: tokenRange(tokens[index]),
            contents: [{ value }],
          });

          const decl = analyzeJsTsText(text, lang).declarations.find(
            (d) => d.name === word,
          );
          if (decl) {
            const docPart = decl.documentation
              ? `\n\n${decl.documentation}`
              : "";
            return show(`\`\`\`${lang}\n${decl.signature}\n\`\`\`${docPart}`);
          }
          if (isMemberName(tokens, index)) return null;
          if (Object.hasOwn(BUILTIN_GLOBALS, word)) {
            const info = BUILTIN_GLOBALS[word];
            return show(
              `\`\`\`${lang}\n${info.signature}\n\`\`\`\n\n${info.summary}`,
            );
          }
          // `async`, `interface` and `type` are also valid names.
          const isKeyword =
            RESERVED_WORDS.has(word) ||
            tokens[index + 1]?.kind === "word" ||
            (word === "async" && tokens[index + 1]?.text === "(");
          if (isKeyword && Object.hasOwn(KEYWORD_DOCS, word))
            return show(`\`${word}\` — ${KEYWORD_DOCS[word]}`);

          return null;
        },
      }),
    );

    disposables.push(
      registry.registerSignatureHelpProvider(lang, {
        signatureHelpTriggerCharacters: ["(", ","],
        provideSignatureHelp(
          model: ITextModel,
          position: IPosition,
        ): SignatureHelpResult | null {
          const prefix = model.getValue().slice(0, model.getOffsetAt(position));
          const call = findActiveCallContext(scanJsTs(prefix).tokens);
          if (!call) return null;

          if (call.receiver && Object.hasOwn(BUILTIN_MEMBERS, call.receiver)) {
            const members = BUILTIN_MEMBERS[call.receiver];
            if (Object.hasOwn(members, call.callee)) {
              const info = members[call.callee];
              const params = info.params ?? [];
              return {
                value: {
                  activeSignature: 0,
                  activeParameter: Math.min(
                    call.activeParameter,
                    Math.max(0, params.length - 1),
                  ),
                  signatures: [
                    {
                      label: info.signature,
                      documentation: info.summary,
                      parameters: params.map((p) => ({ label: p })),
                    },
                  ],
                },
              };
            }
          }

          if (!call.receiver && Object.hasOwn(BUILTIN_GLOBALS, call.callee)) {
            const info = BUILTIN_GLOBALS[call.callee];
            if (info.params) {
              return {
                value: {
                  activeSignature: 0,
                  activeParameter: Math.min(
                    call.activeParameter,
                    Math.max(0, info.params.length - 1),
                  ),
                  signatures: [
                    {
                      label: info.signature,
                      documentation: info.summary,
                      parameters: info.params.map((p) => ({ label: p })),
                    },
                  ],
                },
              };
            }
          }

          const analysis = analyzeJsTsText(model.getValue(), lang);
          const decl = analysis.declarations.find(
            (d) =>
              d.name === call.callee &&
              (d.kind === "function" || d.kind === "method"),
          );
          if (!decl) return null;
          const params = decl.parameters ?? [];
          return {
            value: {
              activeSignature: 0,
              activeParameter: Math.min(
                call.activeParameter,
                Math.max(0, params.length - 1),
              ),
              signatures: [
                {
                  label: decl.signature,
                  ...(decl.documentation
                    ? { documentation: decl.documentation }
                    : {}),
                  parameters: params.map((p) => ({ label: p })),
                },
              ],
            },
          };
        },
      }),
    );

    disposables.push(
      registry.registerDefinitionProvider(lang, {
        provideDefinition(
          model: ITextModel,
          position: IPosition,
        ): Location | null {
          const local = findLocalBinding(model, position);
          if (!local) return null;
          // Each overload and each merged declaration is its own definition.
          const range = local.declarations.has(local.index)
            ? tokenRange(local.token)
            : tokenRange(local.tokens[local.binding.declaration]);
          return { uri: model.uri, range };
        },
      }),
    );

    disposables.push(
      registry.registerDocumentHighlightProvider(lang, {
        provideDocumentHighlights(
          model: ITextModel,
          position: IPosition,
        ): readonly DocumentHighlight[] {
          const { tokens, tooDeep } = scanJsTs(model.getValue());
          const index = findWord(tokens, position);
          const word = tokens[index]?.text;
          if (word === undefined || RESERVED_WORDS.has(word)) return [];
          const declarations = tooDeep
            ? undefined
            : indexLocalBindings(tokens).declarations;
          const highlights: DocumentHighlight[] = [];
          for (const [i, token] of tokens.entries()) {
            if (token.kind !== "word" || token.text !== word) continue;
            highlights.push({
              range: tokenRange(token),
              kind: declarations?.has(i)
                ? DocumentHighlightKind.Write
                : DocumentHighlightKind.Read,
            });
          }
          return highlights;
        },
      }),
    );

    disposables.push(
      registry.registerRenameProvider(lang, {
        resolveRenameLocation(model: ITextModel, position: IPosition) {
          const local = findRenamable(model, position);
          return local
            ? { range: tokenRange(local.token), text: local.token.text }
            : null;
        },
        provideRenameEdits(
          model: ITextModel,
          position: IPosition,
          newName: string,
        ): WorkspaceEdit | null {
          if (
            !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(newName) ||
            REFUSED_NAMES.has(newName)
          ) {
            return null;
          }
          return localRenameEdits(model, position, newName);
        },
      }),
    );

    disposables.push(
      registry.registerDocumentSymbolProvider(lang, {
        displayName: lang === "typescript" ? "TypeScript" : "JavaScript",
        provideDocumentSymbols(model: ITextModel) {
          return analyzeJsTsText(model.getValue(), lang).symbols;
        },
      }),
    );

    disposables.push(
      registry.registerFoldingRangeProvider(lang, {
        provideFoldingRanges(model: ITextModel) {
          return analyzeJsTsText(model.getValue(), lang).foldingRanges;
        },
      }),
    );

    disposables.push(
      registry.registerDocumentFormattingEditProvider(lang, {
        provideDocumentFormattingEdits(model: ITextModel, fmtOptions) {
          const current = model.getValue();
          const formatted = formatJsTsText(current, {
            tabSize: fmtOptions.tabSize,
            insertSpaces: fmtOptions.insertSpaces,
          });
          if (formatted === current) return [];
          const lastLine = model.getLineCount();
          const lastCol = model.getLineMaxColumn(lastLine);
          return [
            {
              range: new Range(1, 1, lastLine, lastCol),
              text: formatted,
            },
          ];
        },
      }),
    );
  }

  const diagnostics = createLiveDiagnostics({
    markerService,
    owner,
    languageIds: languages,
    modelRegistry: options.modelRegistry,
    analyze: (model) =>
      analyzeJsTsText(model.getValue(), model.getLanguageId() as JsTsLanguageId)
        .diagnostics,
  });
  return {
    attachModel: diagnostics.attachModel,
    dispose(): void {
      diagnostics.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
