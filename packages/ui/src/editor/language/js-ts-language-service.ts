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
  /** Number of spaces per indentation level when `insertSpaces` is `true`. Default `2`. */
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

interface OpenBracket {
  readonly ch: string;
  readonly line: number;
  readonly col: number;
}

interface MaskedLine {
  /** Source text with string/template/comment interiors replaced by spaces (same length). */
  readonly code: string;
  readonly braceDepthAtStart: number;
}

interface ScanResult {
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
  let inTemplate = false;
  let templateStartLine = 0;
  let templateStartCol = 1;
  const templateBraceDepths: number[] = [];
  let reportedDepthLimit = false;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const lineNum = li + 1;
    const braceDepthAtStart = stack.filter((b) => b.ch === "{").length;
    const out: string[] = new Array<string>(line.length).fill(" ");

    let i = 0;
    while (i < line.length) {
      const ch = line[i];
      const next = i + 1 < line.length ? line[i + 1] : "";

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
          continue;
        }
        if (ch === "`") {
          inTemplate = false;
          i++;
          continue;
        }
        if (ch === "$" && next === "{") {
          inTemplate = false;
          templateBraceDepths.push(stack.length);
          stack.push({ ch: "{", line: lineNum, col: i + 2 });
          out[i + 1] = "{";
          i += 2;
          continue;
        }
        i++;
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

      // Block comment start
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        blockCommentStartLine = lineNum;
        i += 2;
        continue;
      }

      // Single or double quoted string
      if (ch === "'" || ch === '"') {
        const quote = ch;
        const startCol = i + 1;
        i++;
        let closed = false;
        while (i < line.length) {
          if (line[i] === "\\") {
            i += 2;
            continue;
          }
          if (line[i] === quote) {
            closed = true;
            i++;
            break;
          }
          i++;
        }
        if (!closed) {
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              "Unterminated string literal.",
              lineNum,
              startCol,
              line.length + 1,
              "unterminated-string",
            ),
          );
        }
        continue;
      }

      // Template literal start
      if (ch === "`") {
        inTemplate = true;
        templateStartLine = lineNum;
        templateStartCol = i + 1;
        i++;
        continue;
      }

      out[i] = ch;

      if (ch === "(" || ch === "[" || ch === "{") {
        stack.push({ ch, line: lineNum, col: i + 1 });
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
      } else if (ch === ")" || ch === "]" || ch === "}") {
        const top = stack[stack.length - 1];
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
        } else if (MATCHING_CLOSE[top.ch] !== ch) {
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              `Mismatched closing '${ch}' for '${top.ch}' opened at line ${top.line}.`,
              lineNum,
              i + 1,
              i + 2,
              "mismatched-bracket",
            ),
          );
          stack.pop();
        } else {
          stack.pop();
          if (
            ch === "}" &&
            templateBraceDepths.length > 0 &&
            templateBraceDepths[templateBraceDepths.length - 1] === stack.length
          ) {
            templateBraceDepths.pop();
            inTemplate = true;
          } else if (ch === "}" && lineNum > top.line) {
            braceFolds.push({ start: top.line, end: lineNum });
          }
        }
      }
      i++;
    }

    maskedLines.push({ code: out.join(""), braceDepthAtStart });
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
  if (inTemplate) {
    diagnostics.push(
      makeDiagnostic(
        MarkerSeverity.Error,
        "Unterminated template literal.",
        templateStartLine,
        templateStartCol,
        lines[templateStartLine - 1].length + 1,
        "unterminated-template",
      ),
    );
  }
  for (const unclosed of stack) {
    diagnostics.push(
      makeDiagnostic(
        MarkerSeverity.Error,
        `Unclosed '${unclosed.ch}'.`,
        unclosed.line,
        unclosed.col,
        unclosed.col + 1,
        "unclosed-bracket",
      ),
    );
  }

  return { diagnostics, maskedLines, braceFolds, commentFolds, regionFolds };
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
  const topLevelDecls = new Map<string, number>();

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
        /^(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*[^=;]+)?\s*;/.exec(
          trimmed,
        );
      if (constMatch && !/^declare\b/.test(trimmed)) {
        const col = rawLine.indexOf(constMatch[1]) + 1;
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
        /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/.exec(
          trimmed,
        );
      const classMatch =
        /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
          trimmed,
        );
      const ifaceMatch =
        languageId === "typescript"
          ? /^(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
              trimmed,
            )
          : null;
      const typeMatch =
        languageId === "typescript"
          ? /^(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*=/.exec(
              trimmed,
            )
          : null;
      const enumMatch =
        languageId === "typescript"
          ? /^(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
              trimmed,
            )
          : null;
      const varMatch =
        /^(?:export\s+)?(?:declare\s+)?(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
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
        declName = enumMatch[1];
        declKind = "enum";
        endLine = findBlockEndLine(scan.maskedLines, i);
      } else if (varMatch) {
        declName = varMatch[2];
        declKind = varMatch[1] === "const" ? "constant" : "variable";
      }

      if (declName && declKind) {
        const prevLine = topLevelDecls.get(declName);
        if (prevLine !== undefined) {
          const col = Math.max(1, rawLine.indexOf(declName) + 1);
          diagnostics.push(
            makeDiagnostic(
              MarkerSeverity.Error,
              `Duplicate declaration of '${declName}' (previously declared at line ${prevLine}).`,
              lineNum,
              col,
              col + declName.length,
              "duplicate-declaration",
            ),
          );
        } else {
          topLevelDecls.set(declName, lineNum);
        }

        const startCol = Math.max(1, rawLine.indexOf(declName) + 1);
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
        /^(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/.exec(
          trimmed,
        );
      if (methodMatch && !RESERVED_KEYWORDS.has(methodMatch[1])) {
        const name = methodMatch[1];
        const params = parseParameterList(methodMatch[2]);
        const endLine = findBlockEndLine(scan.maskedLines, i);
        const startCol = Math.max(1, rawLine.indexOf(name) + 1);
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
  const insertSpaces = options.insertSpaces ?? true;
  const unit = insertSpaces ? " ".repeat(tabSize) : "\t";
  const lines = text.split(/\r?\n/);
  const scan = scanJsTs(text);
  const formatted: string[] = [];
  let indentLevel = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      formatted.push("");
      continue;
    }

    const maskedTrimmed = scan.maskedLines[i].code.trim();
    let leadingCloses = 0;
    for (let c = 0; c < maskedTrimmed.length; c++) {
      const ch = maskedTrimmed[c];
      if (ch === "}" || ch === "]" || ch === ")") leadingCloses++;
      else break;
    }

    const isCaseLabel = /^(?:case\b|default\s*:)/.test(maskedTrimmed);
    const effectiveIndent = Math.max(
      0,
      indentLevel - leadingCloses - (isCaseLabel ? 1 : 0),
    );
    formatted.push(`${unit.repeat(effectiveIndent)}${trimmed}`);

    let netDelta = 0;
    for (let c = 0; c < maskedTrimmed.length; c++) {
      const ch = maskedTrimmed[c];
      if (ch === "{" || ch === "[" || ch === "(") netDelta++;
      else if (ch === "}" || ch === "]" || ch === ")") netDelta--;
    }
    indentLevel = Math.max(0, indentLevel + netDelta);
  }

  return formatted.join("\n");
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

function findActiveCallContext(
  lineBeforeCursor: string,
): {
  readonly callee: string;
  readonly receiver?: string;
  readonly activeParameter: number;
} | null {
  let depth = 0;
  let commas = 0;
  let openIdx = -1;
  for (let i = lineBeforeCursor.length - 1; i >= 0; i--) {
    const ch = lineBeforeCursor[i];
    if (ch === ")" || ch === "]" || ch === "}") depth++;
    else if (ch === "(") {
      if (depth === 0) {
        openIdx = i;
        break;
      }
      depth--;
    } else if (ch === "[" || ch === "{") {
      if (depth > 0) depth--;
    } else if (ch === "," && depth === 0) {
      commas++;
    }
  }
  if (openIdx <= 0) return null;
  const prefix = lineBeforeCursor.slice(0, openIdx).trimEnd();
  const memberMatch =
    /([A-Za-z_$][A-Za-z0-9_$]*)\.([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(prefix);
  if (memberMatch) {
    return {
      receiver: memberMatch[1],
      callee: memberMatch[2],
      activeParameter: commas,
    };
  }
  const fnMatch = /([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(prefix);
  if (fnMatch) {
    return { callee: fnMatch[1], activeParameter: commas };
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
              position.column,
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
          const line = model.getLineContent(position.lineNumber);
          const call = findActiveCallContext(
            line.slice(0, position.column - 1),
          );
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
          const line = model.getLineContent(position.lineNumber);
          const wordInfo = getWordAt(line, position.column);
          if (!wordInfo) return null;
          const analysis = analyzeJsTsText(model.getValue(), lang);
          const decl = analysis.declarations.find(
            (d) => d.name === wordInfo.word,
          );
          if (!decl) return null;
          return { uri: model.uri, range: decl.selectionRange };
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
          const line = model.getLineContent(position.lineNumber);
          const wordInfo = getWordAt(line, position.column);
          if (!wordInfo || RESERVED_KEYWORDS.has(wordInfo.word)) return null;
          return {
            range: new Range(
              position.lineNumber,
              wordInfo.startCol,
              position.lineNumber,
              wordInfo.endCol,
            ),
            text: wordInfo.word,
          };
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
          const line = model.getLineContent(position.lineNumber);
          const wordInfo = getWordAt(line, position.column);
          if (!wordInfo || RESERVED_KEYWORDS.has(wordInfo.word)) return null;
          const scan = scanJsTs(model.getValue());
          const occurrences = findIdentifierOccurrences(
            scan.maskedLines,
            wordInfo.word,
          );
          if (occurrences.length === 0) return null;
          const edits: WorkspaceTextEdit[] = occurrences.map((range) => ({
            resource: model.uri,
            textEdit: { range, text: newName },
          }));
          return { edits };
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

  const attachedModels = new Set<EditorDisposable>();

  const attachModel = (model: ITextModel): EditorDisposable => {
    const langId: JsTsLanguageId =
      model.getLanguageId() === "javascript" ? "javascript" : "typescript";
    const update = (): void => {
      const { diagnostics } = analyzeJsTsText(model.getValue(), langId);
      markerService.setModelMarkers(model, owner, diagnostics);
    };
    update();
    const changeSub = model.onDidChangeContent(() => update());
    let disposed = false;
    const handle: EditorDisposable = {
      dispose(): void {
        if (disposed) return;
        disposed = true;
        changeSub.dispose();
        markerService.setModelMarkers(model, owner, []);
        attachedModels.delete(handle);
      },
    };
    attachedModels.add(handle);
    return handle;
  };

  return {
    attachModel,
    dispose(): void {
      for (const attached of [...attachedModels]) attached.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
