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
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { FoldingRangeKind, type FoldingRange } from "./folding-indent.js";
import type { LanguageRegistry } from "./language-registry.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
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

const RESERVED_KEYWORDS = new Set<string>([...JS_KEYWORDS, ...TS_KEYWORDS]);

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
    cos: {
      signature: "Math.cos(x: number): number",
      summary: "Returns the cosine of `x` (radians).",
      params: ["x: number"],
    },
    floor: {
      signature: "Math.floor(x: number): number",
      summary: "Returns the largest integer less than or equal to `x`.",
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
    round: {
      signature: "Math.round(x: number): number",
      summary: "Rounds `x` to the nearest integer.",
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
  readonly text: string;
  readonly line: number;
  readonly col: number;
  readonly kind: "word" | "punctuation" | "literal";
  pair?: number;
}

interface OpenBracket {
  readonly token: CodeToken;
  readonly index: number;
  readonly startsStatement: boolean;
  readonly interpolation?: boolean;
}

interface MaskedLine {
  /** Source text with non-code spans replaced by spaces (same length). */
  readonly code: string;
  readonly braceDepthAtStart: number;
  readonly startsInLiteral: boolean;
  readonly endsInLiteral: boolean;
}

interface ScanResult {
  readonly tokens: readonly CodeToken[];
  readonly diagnostics: IMarkerData[];
  readonly maskedLines: readonly MaskedLine[];
  readonly braceFolds: readonly FoldingRange[];
  readonly commentFolds: readonly FoldingRange[];
  readonly regionFolds: readonly FoldingRange[];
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
const BLOCK_PREFIXES = new Set([
  ";",
  ")",
  "{",
  "}",
  "else",
  "try",
  "finally",
  "do",
]);

function scanJsTs(text: string): ScanResult {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const maskedLines: MaskedLine[] = [];
  const braceFolds: FoldingRange[] = [];
  const commentFolds: FoldingRange[] = [];
  const regionFolds: FoldingRange[] = [];
  const stack: OpenBracket[] = [];
  const regionStack: number[] = [];

  let inBlockComment = false;
  let blockCommentStartLine = 0;
  const templates: CodeToken[] = [];
  let inTemplate = false;
  let continuedQuote: CodeToken | undefined;
  let quote = "";
  let canStartRegex = true;
  let reportedDepthLimit = false;
  let braceDepth = 0;
  const tokens: CodeToken[] = [];

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const lineNum = li + 1;
    const braceDepthAtStart = braceDepth;
    const startsInLiteral = inTemplate || continuedQuote !== undefined;
    const out: string[] = new Array<string>(line.length).fill(" ");

    let i = 0;
    while (i < line.length || continuedQuote) {
      const ch = line[i];
      const next = line[i + 1];
      const previous = tokens.at(-1);
      const emit = (text: string, kind: CodeToken["kind"]): CodeToken => {
        const token = { text, kind, line: lineNum, col: i + 1 };
        tokens.push(token);
        if (kind !== "literal") {
          for (let j = 0; j < text.length; j++) out[i + j] = text[j];
        }
        return token;
      };

      if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          if (lineNum > blockCommentStartLine) {
            commentFolds.push({
              start: blockCommentStartLine,
              end: lineNum,
              kind: FoldingRangeKind.Comment,
            });
          }
          i += 2;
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
          emit("", "literal");
          i++;
        } else if (ch === "$" && next === "{") {
          inTemplate = false;
          i++;
          const token = emit("{", "punctuation");
          stack.push({
            token,
            index: tokens.length - 1,
            startsStatement: false,
            interpolation: true,
          });
          braceDepth++;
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
        while (i < line.length) {
          const current = line[i++];
          if (current === "\\") i++;
          else if (current === quote) {
            continuedQuote = undefined;
            break;
          }
        }
        if (continuedQuote && (i === line.length || li === lines.length - 1)) {
          const { line: startLine, col } = continuedQuote;
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              "Unterminated string literal.",
              startLine,
              col,
              lines[startLine - 1].length + 1,
              "unterminated-string",
            ),
          );
          continuedQuote = undefined;
        }
        canStartRegex = false;
        if (i >= line.length) break;
        continue;
      }

      // Line comment
      if (ch === "/" && next === "/") {
        const commentBody = line.slice(i + 2).trim();
        if (/^#region\b/i.test(commentBody)) {
          regionStack.push(lineNum);
        } else if (/^#endregion\b/i.test(commentBody)) {
          const start = regionStack.pop();
          if (start !== undefined && lineNum > start) {
            regionFolds.push({
              start,
              end: lineNum,
              kind: FoldingRangeKind.Region,
            });
          }
        }
        break;
      }

      if (ch === "/" && next === "*") {
        inBlockComment = true;
        blockCommentStartLine = lineNum;
        i += 2;
        continue;
      }

      if (ch === "/" && canStartRegex) {
        let inClass = false;
        let end = i + 1;
        for (; end < line.length; end++) {
          const current = line[end];
          if (current === "\\") end++;
          else if (current === "[") inClass = true;
          else if (current === "]") inClass = false;
          else if (current === "/" && !inClass) break;
        }
        if (end < line.length) {
          emit("", "literal");
          end++;
          while (end < line.length && isIdentChar(line[end])) end++;
          i = end;
          canStartRegex = false;
          continue;
        }
      }

      if (ch === "`") {
        templates.push(emit("", "literal"));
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
        emit(word, "word");
        canStartRegex =
          previous?.text !== "." &&
          previous?.text !== "?." &&
          REGEX_PREFIX_WORDS.has(word);
        i = end;
        continue;
      }

      let punctuation = ch;
      const two = ch + next;
      if (["=>", "?.", "++", "--"].includes(two)) punctuation = two;
      else if (line.startsWith("...", i)) punctuation = "...";
      const token = emit(punctuation, "punctuation");
      const index = tokens.length - 1;

      if (Object.hasOwn(MATCHING_CLOSE, ch)) {
        const startsStatement =
          (ch === "(" &&
            CONTROL_HEADERS.has(previous?.text ?? "") &&
            tokens.at(-3)?.text !== "." &&
            tokens.at(-3)?.text !== "?.") ||
          (ch === "{" &&
            (previous === undefined || BLOCK_PREFIXES.has(previous.text)));
        stack.push({ token, index, startsStatement });
        if (ch === "{") braceDepth++;
        if (stack.length > MAX_NESTING_DEPTH && !reportedDepthLimit) {
          reportedDepthLimit = true;
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              `Maximum nesting depth (${MAX_NESTING_DEPTH}) exceeded.`,
              lineNum,
              i + 1,
              i + 2,
              "nesting-depth",
            ),
          );
        }
        canStartRegex = true;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        const top = stack.pop();
        if (top?.token.text === "{") braceDepth--;
        if (!top) {
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              `Unexpected closing '${ch}'.`,
              lineNum,
              i + 1,
              i + 2,
              "unexpected-close",
            ),
          );
        } else if (MATCHING_CLOSE[top.token.text] !== ch) {
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              `Mismatched closing '${ch}' for '${top.token.text}' opened at line ${top.token.line}.`,
              lineNum,
              i + 1,
              i + 2,
              "mismatched-bracket",
            ),
          );
        } else {
          top.token.pair = index;
          token.pair = top.index;
          if (top.interpolation) {
            inTemplate = true;
          } else if (ch === "}" && lineNum > top.token.line) {
            braceFolds.push({ start: top.token.line, end: lineNum });
          }
        }
        canStartRegex = top?.startsStatement ?? false;
      } else {
        canStartRegex =
          punctuation !== "." &&
          punctuation !== "?." &&
          punctuation !== "++" &&
          punctuation !== "--";
      }
      i += punctuation.length;
    }

    maskedLines.push({
      code: out.join(""),
      braceDepthAtStart,
      startsInLiteral,
      endsInLiteral: inTemplate || continuedQuote !== undefined,
    });
  }

  if (inBlockComment) {
    diagnostics.push(
      makeDiagnostic(
        MarkerSeverity.Error,
        "Unterminated block comment.",
        blockCommentStartLine,
        1,
        lines[blockCommentStartLine - 1].length + 1,
        "unterminated-comment",
      ),
    );
  }
  for (const { line, col } of templates) {
    diagnostics.push(
      makeDiagnostic(
        MarkerSeverity.Error,
        "Unterminated template literal.",
        line,
        col,
        lines[line - 1].length + 1,
        "unterminated-template",
      ),
    );
  }
  for (const { token: unclosed } of stack) {
    diagnostics.push(
      makeDiagnostic(
        MarkerSeverity.Error,
        `Unclosed '${unclosed.text}'.`,
        unclosed.line,
        unclosed.col,
        unclosed.col + 1,
        "unclosed-bracket",
      ),
    );
  }

  return {
    tokens,
    diagnostics,
    maskedLines,
    braceFolds,
    commentFolds,
    regionFolds,
  };
}

function extractLeadingJsDoc(
  lines: readonly string[],
  declLineIndex: number,
): string | undefined {
  let idx = declLineIndex - 1;
  while (idx >= 0 && lines[idx].trim() === "") idx--;
  if (idx < 0 || !lines[idx].trim().endsWith("*/")) return undefined;
  const collected: string[] = [];
  while (idx >= 0) {
    const trimmed = lines[idx].trim();
    collected.unshift(trimmed);
    if (trimmed.startsWith("/**")) {
      const cleaned = collected
        .join("\n")
        .replace(/^\/\*\*/, "")
        .replace(/\*\/$/, "")
        .split("\n")
        .map((l) => l.replace(/^\s*\*\s?/, "").trim())
        .filter((l) => l.length > 0)
        .join(" ");
      return cleaned || undefined;
    }
    if (trimmed.startsWith("/*")) return undefined;
    idx--;
  }
  return undefined;
}

function parseParameterList(rawParams: string): string[] {
  const trimmed = rawParams.trim();
  if (!trimmed) return [];
  const params: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "(" || ch === "[" || ch === "{" || ch === "<") depth++;
    else if (ch === ")" || ch === "]" || ch === "}" || ch === ">")
      depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      const piece = current.trim();
      if (piece) params.push(piece);
      current = "";
    } else {
      current += ch;
    }
  }
  const last = current.trim();
  if (last) params.push(last);
  return params;
}

function findBlockEndLine(
  maskedLines: readonly MaskedLine[],
  startLineIdx: number,
): number {
  let depth = 0;
  let sawOpen = false;
  for (let i = startLineIdx; i < maskedLines.length; i++) {
    const code = maskedLines[i].code;
    for (let c = 0; c < code.length; c++) {
      if (code[c] === "{") {
        depth++;
        sawOpen = true;
      } else if (code[c] === "}") {
        depth--;
        if (sawOpen && depth <= 0) return i + 1;
      }
    }
  }
  return startLineIdx + 1;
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
  const scan = scanJsTs(text);
  const diagnostics = [...scan.diagnostics];
  const declarations: JsTsDeclaration[] = [];
  const symbols: DocumentSymbol[] = [];
  const foldingRanges: FoldingRange[] = [
    ...scan.braceFolds,
    ...scan.commentFolds,
    ...scan.regionFolds,
  ];
  const topLevelDecls = new Map<string, DeclarationEntry[]>();

  // Track contiguous import block for folding
  let importStart = -1;
  let importEnd = -1;

  // Track active class/interface block for hierarchical children
  let activeContainer: {
    symbol: DocumentSymbol;
    children: DocumentSymbol[];
    endLine: number;
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const masked = scan.maskedLines[i];
    const code = masked.code;
    const trimmed = code.trim();
    const leading = code.length - code.trimStart().length;
    const lineNum = i + 1;

    if (activeContainer && lineNum > activeContainer.endLine) {
      activeContainer = null;
    }

    if (/^import\b/.test(trimmed)) {
      if (importStart === -1) importStart = lineNum;
      importEnd = lineNum;
      continue;
    } else if (importStart !== -1) {
      if (importEnd > importStart) {
        foldingRanges.push({
          start: importStart,
          end: importEnd,
          kind: FoldingRangeKind.Imports,
        });
      }
      importStart = -1;
      importEnd = -1;
    }

    if (!trimmed) continue;

    // Top-level declarations (braceDepth === 0)
    if (masked.braceDepthAtStart === 0) {
      // Uninitialized const check (excluding `declare const` and `for (const ...)`)
      const constMatch =
        /^(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*[^=;]+)?\s*;/d.exec(
          trimmed,
        );
      const constSpan = constMatch?.indices?.[1];
      if (constMatch && constSpan) {
        const col = leading + constSpan[0] + 1;
        diagnostics.push(
          makeDiagnostic(
            MarkerSeverity.Error,
            `Constant '${constMatch[1]}' declaration must have an initializer.`,
            lineNum,
            col,
            col + constMatch[1].length,
            "const-initializer",
          ),
        );
      }

      const fnMatch =
        /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/d.exec(
          trimmed,
        );
      const classMatch =
        /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/d.exec(
          trimmed,
        );
      const ifaceMatch =
        languageId === "typescript"
          ? /^(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/d.exec(
              trimmed,
            )
          : null;
      const typeMatch =
        languageId === "typescript"
          ? /^(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*=/d.exec(
              trimmed,
            )
          : null;
      const enumMatch =
        languageId === "typescript"
          ? /^(?:export\s+)?(?:(const)\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/d.exec(
              trimmed,
            )
          : null;
      const varMatch =
        /^(?:export\s+)?(?:declare\s+)?(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/d.exec(
          trimmed,
        );

      let declName: string | null = null;
      let declKind: JsTsDeclarationKind | null = null;
      let params: readonly string[] | undefined;
      let endLine = lineNum;

      if (fnMatch) {
        declName = fnMatch[1];
        declKind = "function";
        params = parseParameterList(fnMatch[2]);
        endLine = findBlockEndLine(scan.maskedLines, i);
      } else if (classMatch) {
        declName = classMatch[1];
        declKind = "class";
        endLine = findBlockEndLine(scan.maskedLines, i);
      } else if (ifaceMatch) {
        declName = ifaceMatch[1];
        declKind = "interface";
        endLine = findBlockEndLine(scan.maskedLines, i);
      } else if (typeMatch) {
        declName = typeMatch[1];
        declKind = "type";
      } else if (enumMatch) {
        declName = enumMatch[2];
        declKind = "enum";
        endLine = findBlockEndLine(scan.maskedLines, i);
      } else if (varMatch) {
        declName = varMatch[2];
        declKind = varMatch[1] === "const" ? "constant" : "variable";
      }

      if (declName && declKind) {
        const startCol =
          leading +
          (fnMatch?.indices?.[1]?.[0] ??
            classMatch?.indices?.[1]?.[0] ??
            ifaceMatch?.indices?.[1]?.[0] ??
            typeMatch?.indices?.[1]?.[0] ??
            enumMatch?.indices?.[2]?.[0] ??
            varMatch?.indices?.[2]?.[0] ??
            0) +
          1;
        const entry: DeclarationEntry = {
          line: lineNum,
          kind: declKind,
          keyword:
            varMatch?.[1] ??
            (enumMatch?.[1] === "const" ? "const enum" : declKind),
          body:
            fnMatch !== null &&
            (!trimmed.endsWith(";") ||
              trimmed.endsWith("};") ||
              trimmed.endsWith("}")),
        };
        const previous = topLevelDecls.get(declName) ?? [];
        const conflict = previous.find((other) =>
          declarationsConflict(other, entry, languageId),
        );
        if (conflict) {
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              `Duplicate declaration of '${declName}' (previously declared at line ${conflict.line}).`,
              lineNum,
              startCol,
              startCol + declName.length,
              "duplicate-declaration",
            ),
          );
        }
        previous.push(entry);
        topLevelDecls.set(declName, previous);
        const selectionRange = new Range(
          lineNum,
          startCol,
          lineNum,
          startCol + declName.length,
        );
        const fullRange = new Range(
          lineNum,
          1,
          endLine,
          lines[endLine - 1].length + 1,
        );
        const signature = rawLine.trim().replace(/\s*\{\s*$/, "");
        const documentation = extractLeadingJsDoc(lines, i);

        const decl: JsTsDeclaration = {
          name: declName,
          kind: declKind,
          signature,
          ...(params ? { parameters: params } : {}),
          ...(documentation ? { documentation } : {}),
          lineNumber: lineNum,
          selectionRange,
          range: fullRange,
        };
        declarations.push(decl);

        const children: DocumentSymbol[] = [];
        const sym: DocumentSymbol = {
          name: declName,
          detail: signature,
          kind: kindToSymbolKind(declKind),
          range: fullRange,
          selectionRange,
          ...(declKind === "class" || declKind === "interface"
            ? { children }
            : {}),
        };
        symbols.push(sym);

        if (declKind === "class" || declKind === "interface") {
          activeContainer = { symbol: sym, children, endLine };
        }
      }
    } else if (activeContainer && masked.braceDepthAtStart === 1) {
      // Class methods inside top-level class
      const methodMatch =
        /^(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/d.exec(
          trimmed,
        );
      const methodSpan = methodMatch?.indices?.[1];
      if (methodMatch && methodSpan && !RESERVED_KEYWORDS.has(methodMatch[1])) {
        const name = methodMatch[1];
        const params = parseParameterList(methodMatch[2]);
        const endLine = findBlockEndLine(scan.maskedLines, i);
        const startCol = leading + methodSpan[0] + 1;
        const selectionRange = new Range(
          lineNum,
          startCol,
          lineNum,
          startCol + name.length,
        );
        const fullRange = new Range(
          lineNum,
          1,
          endLine,
          lines[endLine - 1].length + 1,
        );
        const signature = rawLine.trim().replace(/\s*\{\s*$/, "");
        const documentation = extractLeadingJsDoc(lines, i);

        declarations.push({
          name,
          kind: "method",
          signature,
          parameters: params,
          ...(documentation ? { documentation } : {}),
          lineNumber: lineNum,
          selectionRange,
          range: fullRange,
        });
        activeContainer.children.push({
          name,
          detail: signature,
          kind: SymbolKind.Method,
          range: fullRange,
          selectionRange,
        });
      }
    }
  }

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

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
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

function findIdentifierOccurrences(
  maskedLines: readonly MaskedLine[],
  identifier: string,
): Range[] {
  const ranges: Range[] = [];
  const len = identifier.length;
  for (let i = 0; i < maskedLines.length; i++) {
    const code = maskedLines[i].code;
    let pos = code.indexOf(identifier);
    while (pos !== -1) {
      const before = pos > 0 ? code[pos - 1] : "";
      const after = pos + len < code.length ? code[pos + len] : "";
      if (!isIdentChar(before) && !isIdentChar(after)) {
        ranges.push(new Range(i + 1, pos + 1, i + 1, pos + 1 + len));
      }
      pos = code.indexOf(identifier, pos + len);
    }
  }
  return ranges;
}

interface BindingScope {
  readonly parent?: BindingScope;
  readonly bindings: Map<string, LocalBinding>;
  readonly types: Map<string, LocalBinding>;
  readonly end: number;
  readonly functionScope?: boolean;
  readonly objectLiteral?: boolean;
}

interface LocalBinding {
  readonly declaration: CodeToken;
  readonly scope: BindingScope;
}

function tokenRange(token: CodeToken): Range {
  return new Range(
    token.line,
    token.col,
    token.line,
    token.col + token.text.length,
  );
}

function resolveBinding(
  scope: BindingScope | undefined,
  name: string,
  typeReference: boolean,
): LocalBinding | undefined {
  for (; scope; scope = scope.parent) {
    const binding = (typeReference ? scope.types : scope.bindings).get(name);
    if (binding) return binding;
  }
  return undefined;
}

function indexLocalBindings(tokens: readonly CodeToken[]) {
  const scopes: BindingScope[] = [];
  const declarations = new Map<number, LocalBinding>();
  const notReferences = new Set<number>();
  const typeReferences = new Set<number>();
  const renamedText = new Map<number, (name: string) => string>();
  const root: BindingScope = {
    bindings: new Map(),
    types: new Map(),
    end: tokens.length,
    functionScope: true,
  };
  let scope = root;
  const text = (i: number): string | undefined => tokens[i]?.text;
  const isName = (i: number): boolean =>
    tokens[i]?.kind === "word" &&
    !RESERVED_KEYWORDS.has(tokens[i].text) &&
    getWordAt(tokens[i].text, 1) !== null;
  const addBinding = (
    i: number,
    target: BindingScope,
    namespace: "value" | "type" | "both" = "value",
  ): void => {
    if (!isName(i)) return;
    const declaration = tokens[i];
    const symbolTable = namespace === "value" ? target.bindings : target.types;
    const binding = symbolTable.get(declaration.text) ?? {
      declaration,
      scope: target,
    };
    symbolTable.set(declaration.text, binding);
    if (namespace === "both") target.bindings.set(declaration.text, binding);
    declarations.set(i, binding);
  };
  const markType = (start: number, end: number): void => {
    for (let i = start; i < end; i++) {
      if (text(i - 1) !== "typeof") typeReferences.add(i);
    }
  };

  const skipGroup = (i: number): number => Math.max(i, tokens[i].pair ?? i);
  const collectBindings = (
    start: number,
    end: number,
    target: BindingScope,
    pattern?: string,
  ): void => {
    for (let i = start; i < end; i++) {
      if (
        text(i) === "," ||
        text(i) === "..." ||
        PARAMETER_MODIFIERS.has(text(i) ?? "")
      )
        continue;
      const key = i;
      if (pattern === "{" && text(i + 1) === ":") {
        notReferences.add(i);
        i += 2;
      }
      if (text(i) === "{" || text(i) === "[") {
        const close = skipGroup(i);
        if (close !== i) collectBindings(i + 1, close, target, text(i));
        i = close;
      } else {
        addBinding(i, target);
        if (pattern === "{" && key === i && text(i - 1) !== "...") {
          const keyName = tokens[i].text;
          renamedText.set(i, (name) => keyName + ": " + name);
        }
      }
      let typeStart: number | undefined;
      for (let j = i + 1; j < end && text(j) !== ","; j++) {
        if (text(j) === ":" && typeStart === undefined) typeStart = j + 1;
        else if (text(j) === "=" && typeStart !== undefined) {
          markType(typeStart, j);
          typeStart = undefined;
        }
        i = j = skipGroup(j);
      }
      if (typeStart !== undefined) markType(typeStart, i + 1);
    }
  };

  const genericOpen = (close: number): number | undefined => {
    if (text(close) !== ">") return undefined;
    let depth = 1;
    for (let i = close - 1; i >= 0; i--) {
      const pair = tokens[i].pair;
      if (pair !== undefined && pair < i) i = pair;
      else if (text(i) === ">") depth++;
      else if (text(i) === "<" && --depth === 0) return i;
      else if (text(i) === ";") break;
    }
    return undefined;
  };

  const functions = new Map<
    number,
    {
      firstParameter: number;
      lastParameter: number;
      end: number;
      name?: number;
      firstTypeParameter?: number;
    }
  >();
  const expressionEnd = (start: number, stopAtLineBreak = false): number => {
    for (let i = start; i < tokens.length; i++) {
      if (
        EXPRESSION_END.has(tokens[i].text) ||
        (stopAtLineBreak && i > start && tokens[i].line > tokens[i - 1].line)
      )
        return i;
      i = skipGroup(i);
    }
    return tokens.length;
  };
  const functionEnd = (start: number): number => {
    if (text(start) === "{")
      return skipGroup(start) === start ? tokens.length : skipGroup(start) + 1;
    return expressionEnd(start, true);
  };

  for (let i = 0; i < tokens.length; i++) {
    if (text(i) === "=>") {
      const lastParameter = i - 1;
      const open =
        text(lastParameter) === ")" ? tokens[lastParameter].pair : undefined;
      if (open !== undefined) {
        functions.set(open + 1, {
          firstParameter: open + 1,
          lastParameter,
          end: functionEnd(i + 1),
        });
      } else if (isName(lastParameter)) {
        functions.set(lastParameter, {
          firstParameter: lastParameter,
          lastParameter: i,
          end: functionEnd(i + 1),
        });
      }
    } else if (text(i) === "(" && tokens[i].pair !== undefined) {
      const close = skipGroup(i);
      const generics = genericOpen(i - 1);
      const nameIndex = (generics ?? i) - 1;
      const candidate = text(nameIndex);
      let keyword = isName(nameIndex) ? nameIndex - 1 : nameIndex;
      if (text(keyword) === "*") keyword--;
      const isFunction = text(keyword) === "function";
      let body = close + 1;
      // A method follows a member separator or a line break; a call before
      // the colon of a ternary or a case label does not.
      const before = text(nameIndex - 1) ?? "";
      const prior = tokens[nameIndex - 1];
      const startsLine =
        prior?.line !== tokens[nameIndex]?.line &&
        (prior?.kind !== "punctuation" || [")", "]", ">"].includes(before));
      const isPrivate =
        before === "#" &&
        text(nameIndex - 2) !== "." &&
        text(nameIndex - 2) !== "?.";
      const isMethod =
        isName(nameIndex) &&
        before !== "?" &&
        before !== "case" &&
        (METHOD_PREFIXES.has(before) || isPrivate || startsLine);
      if (text(body) === ":" && (isFunction || isMethod)) {
        while (
          body < tokens.length &&
          !RETURN_TYPE_END.has(tokens[body].text)
        ) {
          const current = text(body);
          if (current === "{") {
            // A brace after a type operator is an object type, not the body.
            if (!TYPE_BRACE_PREFIXES.has(text(body - 1) ?? "")) break;
            body = skipGroup(body);
          } else if (current === "(" || current === "[") {
            body = skipGroup(body);
          }
          body++;
        }
        if (isFunction || text(body) === "{") markType(close + 2, body);
      }
      if (
        isFunction ||
        (text(body) === "{" &&
          (candidate === "catch" ||
            (isName(nameIndex) && text(nameIndex - 1) !== ".")))
      ) {
        const name = isFunction && isName(nameIndex) ? nameIndex : undefined;
        if (!isFunction && candidate !== "catch") notReferences.add(nameIndex);
        const firstTypeParameter =
          generics === undefined ? undefined : generics + 1;
        functions.set(firstTypeParameter ?? i + 1, {
          firstTypeParameter,
          firstParameter: i + 1,
          lastParameter: close,
          end: text(body) === "{" ? functionEnd(body) : close + 1,
          name,
        });
      }
    }
  }

  const localFunctionNames = new Set<number>();
  for (const fn of functions.values()) {
    const name = fn.name;
    if (name === undefined) continue;
    let before = text(name - 2);
    if (before === "*") before = text(name - 3);
    if (before === "async") before = text(name - 3);
    if (before !== undefined && FUNCTION_EXPRESSION_PREFIX.has(before))
      localFunctionNames.add(name);
  }

  for (let i = 0; i < tokens.length; i++) {
    while (scope.parent && scope.end <= i) scope = scope.parent;
    const fn = functions.get(i);
    if (fn) {
      scope = {
        parent: scope,
        bindings: new Map(),
        types: new Map(),
        end: fn.end,
        functionScope: true,
      };
      if (fn.firstTypeParameter !== undefined) {
        const typeEnd = fn.firstParameter - 2;
        markType(fn.firstTypeParameter, typeEnd);
        let depth = 0;
        for (let j = fn.firstTypeParameter; j < typeEnd; j++) {
          if (
            depth === 0 &&
            (j === fn.firstTypeParameter || text(j - 1) === ",")
          ) {
            addBinding(j, scope, "type");
          }
          if (text(j) === "<") depth++;
          else if (text(j) === ">") depth--;
          j = skipGroup(j);
        }
      }
      collectBindings(fn.firstParameter, fn.lastParameter, scope);
      if (fn.name !== undefined && localFunctionNames.has(fn.name))
        addBinding(fn.name, scope);
    }
    const word = text(i);
    if (word === "{" || (word === "(" && text(i - 1) === "for")) {
      const close = skipGroup(i);
      const end = close === i ? scope.end : close + 1;
      scope = {
        parent: scope,
        bindings: new Map(),
        types: new Map(),
        end: word === "(" ? Math.min(scope.end, functionEnd(end)) : end,
        objectLiteral:
          word === "{" && OBJECT_LITERAL_PREFIXES.has(text(i - 1) ?? ""),
      };
    }
    scopes.push(scope);

    if (text(i - 1) === "." || text(i - 1) === "?.") continue;
    if (word === "let" || word === "const" || word === "var") {
      if (text(i + 1) === "enum") continue;
      let target = scope;
      if (word === "var") {
        while (target.parent && !target.functionScope) target = target.parent;
      }
      let start = i + 1;
      while (start < tokens.length) {
        const end = expressionEnd(start, true);
        collectBindings(start, end, target);
        if (text(end) !== ",") break;
        start = end + 1;
      }
    } else if (word === "function") {
      const name = text(i + 1) === "*" ? i + 2 : i + 1;
      if (!localFunctionNames.has(name)) addBinding(name, scope);
    } else if (
      word === "interface" ||
      (word === "type" && text(i + 2) === "=")
    ) {
      addBinding(i + 1, scope, "type");
      if (word === "type") markType(i + 3, expressionEnd(i + 3, true));
      else if (text(i + 2) === "{") markType(i + 3, skipGroup(i + 2));
    } else if (word === "class" || word === "enum" || word === "namespace") {
      addBinding(i + 1, scope, "both");
    } else if (
      word === "import" &&
      text(i + 1) !== "(" &&
      text(i + 1) !== "."
    ) {
      let j = text(i + 1) === "type" ? i + 2 : i + 1;
      for (
        ;
        j < tokens.length && text(j) !== "from" && tokens[j].kind !== "literal";
        j++
      ) {
        if (text(j + 1) === "as") {
          notReferences.add(j);
          j += 2;
        } else if (text(j) === "{" && tokens[j].pair === undefined) {
          break;
        } else if (
          isName(j) &&
          (text(j - 1) === "{" || text(j - 1) === ",") &&
          (text(j + 1) === "}" || text(j + 1) === ",")
        ) {
          const importedName = tokens[j].text;
          renamedText.set(j, (name) => importedName + " as " + name);
        }
        addBinding(j, scope, text(i + 1) === "type" ? "type" : "both");
        if (text(j) === ";" || text(j + 1) === "=") break;
      }
    }
  }

  const references = tokens.map((token, i) => {
    if (!isName(i)) return false;
    if (declarations.has(i)) return true;
    const previous = text(i - 1);
    if (
      notReferences.has(i) ||
      previous === "." ||
      previous === "?." ||
      previous === "#"
    )
      return false;
    if (
      text(i + 1) === ":" &&
      (previous === "{" || previous === "," || previous === ";")
    )
      return false;
    if (
      scopes[i].objectLiteral &&
      (previous === "{" || previous === ",") &&
      (text(i + 1) === "," || text(i + 1) === "}")
    ) {
      renamedText.set(i, (name) => token.text + ": " + name);
    }
    return true;
  });
  return { scopes, declarations, references, renamedText, typeReferences };
}

const PARAMETER_MODIFIERS = new Set([
  "public",
  "private",
  "protected",
  "readonly",
  "override",
]);
const RETURN_TYPE_END = new Set([";", ")", "]", "}"]);
const METHOD_PREFIXES = new Set([
  "{",
  "}",
  ";",
  ",",
  "*",
  "async",
  "get",
  "set",
  "static",
  ...PARAMETER_MODIFIERS,
]);
const TYPE_BRACE_PREFIXES = new Set([":", "|", "&", "<", ",", "?", "=>", "is"]);
const EXPRESSION_END = new Set([",", ";", ")", "]", "}", "in", "of"]);
const OBJECT_LITERAL_PREFIXES = new Set(["=", "(", "[", ",", ":", "return"]);
const FUNCTION_EXPRESSION_PREFIX = new Set([
  "=",
  "(",
  "[",
  ",",
  ":",
  "return",
  "=>",
]);

function findLocalBinding(model: ITextModel, position: IPosition) {
  const { tokens } = scanJsTs(model.getValue());
  const index = tokens.findIndex(
    (token) =>
      token.kind === "word" &&
      token.line === position.lineNumber &&
      token.col <= position.column &&
      position.column <= token.col + token.text.length,
  );
  if (index < 0) return null;
  const { scopes, declarations, references, renamedText, typeReferences } =
    indexLocalBindings(tokens);
  if (!references[index]) return null;
  const token = tokens[index];
  const bindingAt = (i: number) =>
    declarations.get(i) ??
    resolveBinding(scopes[i], tokens[i].text, typeReferences.has(i));
  const binding = bindingAt(index);
  if (!binding) return null;
  return { token, tokens, binding, scopes, references, renamedText, bindingAt };
}

function localRenameEdits(
  model: ITextModel,
  position: IPosition,
  newName: string,
): WorkspaceEdit | null {
  const local = findLocalBinding(model, position);
  if (!local) return null;
  const { binding, scopes, tokens, references, renamedText, bindingAt } = local;
  if (newName === binding.declaration.text) return { edits: [] };
  const hasName = (scope: BindingScope) =>
    scope.bindings.has(newName) || scope.types.has(newName);
  if (hasName(binding.scope)) return null;
  const edits: WorkspaceTextEdit[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!references[i]) continue;
    const token = tokens[i];
    if (token.text === binding.declaration.text && bindingAt(i) === binding) {
      for (
        let scope: BindingScope | undefined = scopes[i];
        scope && scope !== binding.scope;
        scope = scope.parent
      ) {
        if (hasName(scope)) return null;
      }
      const replacement = renamedText.get(i);
      edits.push({
        resource: model.uri,
        textEdit: {
          range: tokenRange(token),
          text: replacement ? replacement(newName) : newName,
        },
      });
    } else if (token.text === newName) {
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
      if (callee?.kind === "word" && !RESERVED_KEYWORDS.has(callee.text)) {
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
          const line = model.getLineContent(position.lineNumber);
          const wordInfo = getWordAt(line, position.column);
          if (!wordInfo) return null;
          const range = new Range(
            position.lineNumber,
            wordInfo.startCol,
            position.lineNumber,
            wordInfo.endCol,
          );

          const analysis = analyzeJsTsText(model.getValue(), lang);
          const decl = analysis.declarations.find(
            (d) => d.name === wordInfo.word,
          );
          if (decl) {
            const docPart = decl.documentation
              ? `\n\n${decl.documentation}`
              : "";
            return {
              range,
              contents: [
                {
                  value: `\`\`\`${lang}\n${decl.signature}\n\`\`\`${docPart}`,
                },
              ],
            };
          }

          if (Object.hasOwn(BUILTIN_GLOBALS, wordInfo.word)) {
            const info = BUILTIN_GLOBALS[wordInfo.word];
            return {
              range,
              contents: [
                {
                  value: `\`\`\`${lang}\n${info.signature}\n\`\`\`\n\n${info.summary}`,
                },
              ],
            };
          }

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
          return local
            ? { uri: model.uri, range: tokenRange(local.binding.declaration) }
            : null;
        },
      }),
    );

    disposables.push(
      registry.registerDocumentHighlightProvider(lang, {
        provideDocumentHighlights(
          model: ITextModel,
          position: IPosition,
        ): readonly DocumentHighlight[] {
          const line = model.getLineContent(position.lineNumber);
          const wordInfo = getWordAt(line, position.column);
          if (!wordInfo || RESERVED_KEYWORDS.has(wordInfo.word)) return [];
          const scan = scanJsTs(model.getValue());
          return findIdentifierOccurrences(scan.maskedLines, wordInfo.word).map(
            (range) => ({ range, kind: DocumentHighlightKind.Text }),
          );
        },
      }),
    );

    disposables.push(
      registry.registerRenameProvider(lang, {
        resolveRenameLocation(model: ITextModel, position: IPosition) {
          const local = findLocalBinding(model, position);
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
            RESERVED_KEYWORDS.has(newName)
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

  const attachedModels = new Map<
    ITextModel,
    { refs: number; dispose(): void }
  >();
  let disposed = false;

  const attachModel = (model: ITextModel): EditorDisposable => {
    if (disposed) return { dispose() {} };
    let attachment = attachedModels.get(model);
    if (!attachment) {
      let publishing = false;
      const update = (): void => {
        const lang = model.getLanguageId();
        if (
          (lang === "javascript" || lang === "typescript") &&
          languages.includes(lang)
        ) {
          publishing = true;
          const { diagnostics } = analyzeJsTsText(model.getValue(), lang);
          markerService.setModelMarkers(model, owner, diagnostics);
        } else if (publishing) {
          publishing = false;
          markerService.setModelMarkers(model, owner, []);
        }
      };
      const contentSub = model.onDidChangeContent(update);
      const languageSub = model.onDidChangeLanguage(update);
      attachment = {
        refs: 0,
        dispose(): void {
          attachedModels.delete(model);
          contentSub.dispose();
          languageSub.dispose();
          if (publishing) markerService.setModelMarkers(model, owner, []);
        },
      };
      attachedModels.set(model, attachment);
      update();
    }
    const shared = attachment;
    shared.refs++;
    let released = false;
    return {
      dispose(): void {
        if (released || disposed) return;
        released = true;
        if (--shared.refs === 0) shared.dispose();
      },
    };
  };

  return {
    attachModel,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const attached of attachedModels.values()) attached.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
