/**
 * Built-in pure-TypeScript JavaScript/TypeScript language service for `@fourjs/ui/editor`.
 *
 * Provides deterministic, zero-dependency syntax diagnostics (unterminated
 * strings/templates/comments, bracket mismatch, nesting guard), outline symbols,
 * folding ranges, identifier highlights, go-to-definition, symbol rename, hover
 * documentation, and keyword/global/member/local completions without external workers.
 */

import {
  getDefaultMarkerService,
  type IMarkerData,
  type MarkerService,
} from "../model/markers.js";
import {
  getDefaultModelRegistry,
  type ModelRegistry,
} from "../model/model-registry.js";
import { Range, type IRange } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { FoldingRangeKind, type FoldingRange } from "./folding-indent.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { LanguageRegistry } from "./language-registry.js";
import {
  CompletionItemKind,
  DocumentHighlightKind,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
} from "./provider-types.js";

/** Analysis output returned by {@link analyzeJsText}. */
export interface JsAnalysisResult {
  /** True when no syntax errors were reported. */
  readonly valid: boolean;
  /** Syntax diagnostics with 1-based line/column spans. */
  readonly markers: readonly IMarkerData[];
  /** Hierarchical top-level and class-member outline symbols. */
  readonly symbols: readonly DocumentSymbol[];
  /** Multi-line block and comment folding ranges. */
  readonly foldingRanges: readonly FoldingRange[];
}

/** Registration options for {@link registerJsLanguageFeatures}. */
export interface JsLanguageServiceOptions {
  readonly registry?: LanguageRegistry;
  readonly modelRegistry?: ModelRegistry;
  readonly markerService?: MarkerService;
  readonly markerOwner?: string;
  readonly languageIds?: readonly string[];
}

interface JsToken {
  pair?: number;
  readonly kind: "ident" | "punct" | "other";
  readonly text: string;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

interface BracketEntry {
  readonly open: "(" | "[" | "{";
  readonly line: number;
  readonly column: number;
  readonly templateExpr?: boolean;
  readonly tokenIndex: number;
  readonly startsStatement?: boolean;
  readonly classSymbol?: DocumentSymbol;
}

interface DeclarationInfo {
  readonly name: string;
  readonly kindLabel: string;
  readonly range: IRange;
}

interface InternalAnalysis {
  /** True when the text holds JSX. */
  jsx: boolean;
  readonly result: JsAnalysisResult;
  readonly tokens: readonly JsToken[];
  readonly declarations: ReadonlyMap<string, DeclarationInfo>;
}

const MAX_NESTING_DEPTH = 64;

const RESERVED_KEYWORDS = new Set([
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

const GLOBAL_DOCS: Readonly<Record<string, string>> = {
  Array: "Built-in indexed collection constructor (`Array<T>`).",
  Boolean: "Built-in boolean wrapper and conversion function.",
  Float32Array: "32-bit IEEE 754 floating-point typed array.",
  JSON: "Built-in JSON serializer (`JSON.stringify`) and parser (`JSON.parse`).",
  Map: "Key-value collection preserving insertion order.",
  Math: "Built-in mathematical constants and functions.",
  Number: "Built-in numeric wrapper and constants (`Number.isFinite`).",
  Object:
    "Base object utilities (`Object.keys`, `Object.entries`, `Object.assign`).",
  Promise:
    "Represents the eventual completion or failure of an async operation.",
  Set: "Collection of unique values.",
  String: "Built-in UTF-16 string constructor and helpers.",
  Uint8Array: "8-bit unsigned integer typed array.",
  console:
    "Host logging interface (`console.log`, `console.warn`, `console.error`).",
};

const MEMBER_COMPLETIONS: Readonly<Record<string, readonly string[]>> = {
  Array: ["from", "isArray", "of"],
  JSON: ["parse", "stringify"],
  Math: [
    "PI",
    "abs",
    "acos",
    "asin",
    "atan",
    "atan2",
    "ceil",
    "clz32",
    "cos",
    "exp",
    "floor",
    "hypot",
    "log",
    "log2",
    "max",
    "min",
    "pow",
    "random",
    "round",
    "sign",
    "sin",
    "sqrt",
    "tan",
    "trunc",
  ],
  Object: [
    "assign",
    "create",
    "entries",
    "freeze",
    "fromEntries",
    "hasOwn",
    "keys",
    "values",
  ],
  console: ["error", "info", "log", "warn"],
};

const VALID_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const CLOSING_FOR: Readonly<Record<"(" | "[" | "{", ")" | "]" | "}">> = {
  "(": ")",
  "[": "]",
  "{": "}",
};

function isIdentStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
}

function isIdentPart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return isIdentStart(ch) || (c >= 48 && c <= 57);
}

function makeRange(
  startLine: number,
  startColumn: number,
  endLine: number,
  endColumn: number,
): IRange {
  return new Range(startLine, startColumn, endLine, endColumn);
}

const CONTROL_HEADERS = new Set([
  "if",
  "while",
  "for",
  "with",
  "switch",
  "catch",
]);
const REGEX_PREFIX_WORDS = new Set([
  "return",
  "case",
  "throw",
  "yield",
  "await",
  "typeof",
  "void",
  "delete",
  "in",
  "instanceof",
  "of",
  "else",
  "do",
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
const JS_LINE_BREAK = /[\r\n\u2028\u2029]/;

function isControlHeader(tokens: readonly JsToken[], open: number): boolean {
  const head = tokens[open - 1]?.text;
  const prefix = tokens[open - 2]?.text;
  return (
    (CONTROL_HEADERS.has(head ?? "") ||
      (head === "await" && prefix === "for")) &&
    prefix !== "." &&
    prefix !== "?."
  );
}

function isFunctionDeclarationBody(
  tokens: readonly JsToken[],
  openParen: number,
): boolean {
  let keyword = openParen - 1;
  if (tokens[keyword]?.kind === "ident" && tokens[keyword].text !== "function")
    keyword--;
  if (tokens[keyword]?.text === "*") keyword--;
  if (tokens[keyword]?.text !== "function") return false;
  let before = tokens[keyword - 1]?.text;
  if (before === "async") before = tokens[keyword - 2]?.text;
  return (
    before === undefined || before === "default" || !FUNCTION_PREFIX.has(before)
  );
}

/**
 * Returns a lookup for the end of the regular expression literal that starts at
 * an offset. Both states of the scan (outside and inside a character class) are
 * computed once, right to left, so repeated unterminated openers stay linear.
 */
function regexLiteralEnds(text: string): (start: number) => number | undefined {
  const outside = new Int32Array(text.length + 2).fill(-1);
  const inside = new Int32Array(text.length + 2).fill(-1);
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i];
    if (JS_LINE_BREAK.test(ch)) continue;
    if (ch === "\\") {
      if (JS_LINE_BREAK.test(text[i + 1] ?? "")) continue;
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
    while (end < text.length && isIdentPart(text[end])) end++;
    return end;
  };
}

function analyzeInternal(text: string): InternalAnalysis {
  const markers: IMarkerData[] = [];
  const tokens: JsToken[] = [];
  const foldingRanges: FoldingRange[] = [];
  const stack: BracketEntry[] = [];
  let line = 1;
  let col = 1;
  let i = 0;
  let depthOverflow = false;
  let templateDepth = 0;
  let canStartRegex = true;
  const regexLiteralEnd = regexLiteralEnds(text);
  // A `<` in expression position opens JSX when the text also closes a tag.
  let opensTag = false;
  const len = text.length;

  const pushError = (
    message: string,
    startLine: number,
    startColumn: number,
    endLine = startLine,
    endColumn = startColumn + 1,
  ) => {
    markers.push({
      severity: MarkerSeverity.Error,
      message,
      startLineNumber: startLine,
      startColumn,
      endLineNumber: endLine,
      endColumn,
    });
  };

  const advance = (): string => {
    const ch = text[i++];
    if (ch === "\n") {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
    return ch;
  };

  const scanTemplateTail = (startLine: number, startCol: number) => {
    while (i < len) {
      const ch = text[i];
      if (ch === "\\") {
        advance();
        if (i < len) advance();
        continue;
      }
      if (ch === "`") {
        advance();
        templateDepth -= 1;
        canStartRegex = false;
        tokens.push({
          kind: "other",
          text: "`",
          startLine,
          startColumn: startCol,
          endLine: line,
          endColumn: col,
        });
        return;
      }
      if (ch === "$" && text[i + 1] === "{") {
        const exprLine = line;
        const exprCol = col;
        advance();
        advance();
        tokens.push({
          kind: "punct",
          text: "$" + "{",
          startLine: exprLine,
          startColumn: exprCol,
          endLine: line,
          endColumn: col,
        });
        canStartRegex = true;
        stack.push({
          open: "{",
          tokenIndex: tokens.length - 1,
          line: exprLine,
          column: exprCol,
          templateExpr: true,
        });
        return;
      }
      advance();
    }
    pushError("Unterminated template literal.", startLine, startCol, line, col);
  };

  while (i < len) {
    const ch = text[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance();
      continue;
    }
    const startLine = line;
    const startCol = col;

    // Single-line comment
    if (ch === "/" && text[i + 1] === "/") {
      while (i < len && text[i] !== "\n") advance();
      continue;
    }
    // Block comment
    if (ch === "/" && text[i + 1] === "*") {
      advance();
      advance();
      let closed = false;
      while (i < len) {
        if (text[i] === "*" && text[i + 1] === "/") {
          advance();
          advance();
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        pushError(
          "Unterminated block comment.",
          startLine,
          startCol,
          line,
          col,
        );
      } else if (line > startLine) {
        foldingRanges.push({
          start: startLine,
          end: line,
          kind: FoldingRangeKind.Comment,
        });
      }
      continue;
    }
    if (ch === "/" && canStartRegex) {
      const end = regexLiteralEnd(i);
      if (end !== undefined) {
        while (i < end) advance();
        tokens.push({
          kind: "other",
          text: "/",
          startLine,
          startColumn: startCol,
          endLine: line,
          endColumn: col,
        });
        canStartRegex = false;
        continue;
      }
    }
    // String literal
    if (ch === "'" || ch === '"') {
      const quote = advance();
      let closed = false;
      while (i < len) {
        const c = text[i];
        if (c === "\n") break;
        if (c === "\\") {
          advance();
          if (text[i] === "\r" && text[i + 1] === "\n") advance();
          if (i < len) advance();
          continue;
        }
        advance();
        if (c === quote) {
          closed = true;
          break;
        }
      }
      if (!closed) {
        pushError(
          "Unterminated string literal.",
          startLine,
          startCol,
          line,
          col,
        );
      }
      tokens.push({
        kind: "other",
        text: quote,
        startLine,
        startColumn: startCol,
        endLine: line,
        endColumn: col,
      });
      canStartRegex = false;
      continue;
    }
    // Template literal start
    if (ch === "`") {
      advance();
      templateDepth += 1;
      scanTemplateTail(startLine, startCol);
      continue;
    }
    // Identifier / keyword
    if (isIdentStart(ch)) {
      const from = i;
      while (i < len && isIdentPart(text[i])) advance();
      const word = text.slice(from, i);
      const previous = tokens.at(-1)?.text;
      canStartRegex =
        previous !== "." && previous !== "?." && REGEX_PREFIX_WORDS.has(word);
      tokens.push({
        kind: "ident",
        text: word,
        startLine,
        startColumn: startCol,
        endLine: line,
        endColumn: col,
      });
      continue;
    }
    if (ch >= "0" && ch <= "9") {
      do {
        advance();
      } while (i < len && isIdentPart(text[i]));
      tokens.push({
        kind: "other",
        text: "0",
        startLine,
        startColumn: startCol,
        endLine: line,
        endColumn: col,
      });
      canStartRegex = false;
      continue;
    }
    // Brackets
    if (ch === "(" || ch === "[" || ch === "{") {
      canStartRegex = true;
      advance();
      if (stack.length >= MAX_NESTING_DEPTH) {
        if (!depthOverflow) {
          depthOverflow = true;
          pushError(
            `Maximum bracket nesting depth (${MAX_NESTING_DEPTH}) exceeded.`,
            startLine,
            startCol,
            line,
            col,
          );
        }
      } else {
        const previous = tokens.at(-1);
        const closeParenOpen =
          previous?.text === ")" ? previous.pair : undefined;
        const startsStatement =
          (ch === "(" && isControlHeader(tokens, tokens.length)) ||
          (ch === "{" &&
            (previous === undefined ||
              STATEMENT_BLOCK_PREFIXES.has(previous.text) ||
              (closeParenOpen !== undefined &&
                (isControlHeader(tokens, closeParenOpen) ||
                  isFunctionDeclarationBody(tokens, closeParenOpen)))));
        stack.push({
          open: ch,
          line: startLine,
          column: startCol,
          tokenIndex: tokens.length,
          startsStatement,
        });
      }
      tokens.push({
        kind: "punct",
        text: ch,
        startLine,
        startColumn: startCol,
        endLine: line,
        endColumn: col,
      });
      continue;
    }
    if (ch === ")" || ch === "]" || ch === "}") {
      advance();
      const top = stack[stack.length - 1];
      canStartRegex = top?.startsStatement ?? false;
      if (!top) {
        pushError(
          `Unexpected closing '${ch}'.`,
          startLine,
          startCol,
          line,
          col,
        );
      } else if (CLOSING_FOR[top.open] !== ch) {
        pushError(
          `Mismatched closing '${ch}'; expected '${CLOSING_FOR[top.open]}'.`,
          startLine,
          startCol,
          line,
          col,
        );
      } else {
        stack.pop();
        if (line > top.line) {
          foldingRanges.push({
            start: top.line,
            end: line,
          });
        }
        tokens[top.tokenIndex].pair = tokens.length;
        if (top.templateExpr && templateDepth > 0) {
          tokens.push({
            kind: "punct",
            text: "template-end",
            pair: top.tokenIndex,
            startLine,
            startColumn: startCol,
            endLine: line,
            endColumn: col,
          });
          scanTemplateTail(startLine, startCol);
          continue;
        }
      }
      tokens.push({
        kind: "punct",
        text: ch,
        pair: top && CLOSING_FOR[top.open] === ch ? top.tokenIndex : undefined,
        startLine,
        startColumn: startCol,
        endLine: line,
        endColumn: col,
      });
      continue;
    }
    // Operators that affect whether a slash can start a regular expression.
    const two = text.slice(i, i + 2);
    const punct = text.startsWith("...", i)
      ? "..."
      : two === "=>" || two === "?." || two === "++" || two === "--"
        ? two
        : ch;
    // A `!` that follows an expression on the same line is the TypeScript
    // non-null assertion: a `/` after it is still a division.
    const postfixBang =
      punct === "!" && !canStartRegex && tokens.at(-1)?.endLine === line;
    const opensExpression = canStartRegex || tokens.at(-1)?.text === "default";
    for (let k = 0; k < punct.length; k++) advance();
    if (punct === "<" && opensExpression && /[A-Za-z_$>]/.test(text[i] ?? ""))
      opensTag = true;
    canStartRegex =
      !postfixBang &&
      punct !== "." &&
      punct !== "?." &&
      punct !== "++" &&
      punct !== "--";
    tokens.push({
      kind: "punct",
      text: punct,
      startLine,
      startColumn: startCol,
      endLine: line,
      endColumn: col,
    });
  }

  for (const unclosed of stack) {
    pushError(
      `Unclosed '${unclosed.open}'.`,
      unclosed.line,
      unclosed.column,
      unclosed.line,
      unclosed.column + 1,
    );
  }

  // Extract outline symbols and declaration table from tokens
  const symbols: DocumentSymbol[] = [];
  const declarations = new Map<string, DeclarationInfo>();
  const braceScopes: {
    kind: "class" | "block";
    symbol?: {
      name: string;
      detail: string;
      kind: SymbolKind;
      range: IRange;
      selectionRange: IRange;
      children: DocumentSymbol[];
    };
  }[] = [];

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.kind === "punct") {
      if (tok.text === "{") {
        braceScopes.push({ kind: "block" });
      } else if (tok.text === "}") {
        const closed = braceScopes.pop();
        if (closed?.symbol) {
          closed.symbol.range = makeRange(
            closed.symbol.range.startLineNumber,
            closed.symbol.range.startColumn,
            tok.endLine,
            tok.endColumn,
          );
        }
      }
      continue;
    }
    if (tok.kind !== "ident") continue;

    const depth = braceScopes.length;
    const currentScope = depth > 0 ? braceScopes[depth - 1] : undefined;

    // Class methods inside a class body
    if (
      currentScope?.kind === "class" &&
      currentScope.symbol &&
      !RESERVED_KEYWORDS.has(tok.text) &&
      tok.text !== "static" &&
      tok.text !== "async" &&
      tok.text !== "get" &&
      tok.text !== "set" &&
      tok.text !== "public" &&
      tok.text !== "private" &&
      tok.text !== "protected" &&
      tokens[t + 1]?.text === "("
    ) {
      const selRange = makeRange(
        tok.startLine,
        tok.startColumn,
        tok.endLine,
        tok.endColumn,
      );
      const methodSym: DocumentSymbol = {
        name: tok.text,
        detail: "method",
        kind:
          tok.text === "constructor"
            ? SymbolKind.Constructor
            : SymbolKind.Method,
        range: selRange,
        selectionRange: selRange,
      };
      currentScope.symbol.children.push(methodSym);
      continue;
    }

    if (depth > 0) continue;

    if (
      tok.text === "function" ||
      tok.text === "class" ||
      tok.text === "interface" ||
      tok.text === "type" ||
      tok.text === "enum" ||
      tok.text === "const" ||
      tok.text === "let" ||
      tok.text === "var"
    ) {
      const nameTok = tokens[t + 1];
      if (!nameTok || nameTok.kind !== "ident") continue;
      const selRange = makeRange(
        nameTok.startLine,
        nameTok.startColumn,
        nameTok.endLine,
        nameTok.endColumn,
      );
      let symKind: SymbolKind = SymbolKind.Variable;
      const detail = tok.text;
      if (tok.text === "function") symKind = SymbolKind.Function;
      else if (tok.text === "class") symKind = SymbolKind.Class;
      else if (tok.text === "interface" || tok.text === "type")
        symKind = SymbolKind.Interface;
      else if (tok.text === "enum") symKind = SymbolKind.Enum;
      else if (tok.text === "const") symKind = SymbolKind.Constant;

      if (tok.text === "class") {
        const classSym = {
          name: nameTok.text,
          detail,
          kind: symKind,
          range: selRange,
          selectionRange: selRange,
          children: [] as DocumentSymbol[],
        };
        symbols.push(classSym);
        if (!declarations.has(nameTok.text)) {
          declarations.set(nameTok.text, {
            name: nameTok.text,
            kindLabel: detail,
            range: selRange,
          });
        }
        // Mark the next '{' as opening this class body.
        for (let k = t + 2; k < tokens.length; k++) {
          if (tokens[k].text === "{") {
            braceScopes.push({ kind: "class", symbol: classSym });
            t = k;
            break;
          }
          if (tokens[k].text === ";") break;
        }
      } else {
        const sym: DocumentSymbol = {
          name: nameTok.text,
          detail,
          kind: symKind,
          range: selRange,
          selectionRange: selRange,
        };
        symbols.push(sym);
        if (!declarations.has(nameTok.text)) {
          declarations.set(nameTok.text, {
            name: nameTok.text,
            kindLabel: detail,
            range: selRange,
          });
        }
      }
    }
  }

  return {
    result: {
      valid: markers.length === 0,
      markers,
      symbols,
      foldingRanges,
    },
    tokens,
    declarations,
    jsx: opensTag && /<\/|\/>/.test(text),
  };
}

/**
 * Analyze JavaScript or TypeScript source text for syntax diagnostics,
 * outline symbols, and folding ranges.
 */
export function analyzeJsText(text: string): JsAnalysisResult {
  return analyzeInternal(text).result;
}

function tokenAt(
  tokens: readonly JsToken[],
  line: number,
  column: number,
): JsToken | undefined {
  return tokens.find(
    (t) =>
      t.kind === "ident" &&
      t.startLine === line &&
      column >= t.startColumn &&
      column <= t.endColumn,
  );
}

interface BindingScope {
  readonly parent?: BindingScope;
  readonly names: Map<string, LocalBinding>;
  readonly types: Map<string, LocalBinding>;
  readonly end: number;
  readonly functionScope?: boolean;
}

interface LocalBinding {
  readonly scope: BindingScope;
}

const EXPRESSION_END = new Set([
  ",",
  ";",
  ")",
  "]",
  "}",
  "template-end",
  "in",
  "of",
]);
const OBJECT_PREFIX = new Set([
  "=",
  "(",
  "[",
  ",",
  ":",
  "?",
  "return",
  "yield",
  "||",
  "&&",
  "$" + "{",
]);
const FUNCTION_PREFIX = new Set([...OBJECT_PREFIX, "=>", "default"]);
/** Operators and words after which `{` can only start an object literal. */
const OBJECT_OPERATORS = new Set([
  ...OBJECT_PREFIX,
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
  "default",
  "typeof",
  "delete",
  "await",
  "in",
  "of",
  "throw",
]);

type BraceKind = "object" | "block" | "unknown";

/** Decides what the `{` at `open` starts, from the tokens in front of it. */
function braceKind(
  tokens: readonly JsToken[],
  open: number,
  parentKind: BraceKind | undefined,
): BraceKind {
  const word = (i: number) => tokens[i]?.text;
  const before = word(open - 1);
  if (before === ">" || before === "++" || before === "--") return "unknown";
  // `void` is also a TypeScript return type, in front of a function body.
  if (before === "void") return word(open - 2) === ":" ? "block" : "unknown";
  if (before === "return" || before === "yield") {
    return tokens[open].startLine > tokens[open - 1].endLine
      ? "unknown"
      : "object";
  }
  if (before !== ":")
    return OBJECT_OPERATORS.has(before ?? "") ? "object" : "block";
  if (parentKind === "object" || parentKind === "unknown") return parentKind;

  const colon = open - 1;
  const startsStatement = (i: number) =>
    i < 0 || word(i) === ";" || word(i) === "{" || word(i) === "}";
  if (word(colon - 1) === "default") return "block";
  if (tokens[colon - 1]?.kind === "ident" && startsStatement(colon - 2))
    return "block"; // a label
  let pending = 0;
  for (let i = colon - 1; i >= 0; i--) {
    const text = word(i);
    const pair = tokens[i].pair;
    if (pair !== undefined && pair < i) i = pair;
    else if (text === ":") pending++;
    else if (text === "?") {
      if (word(i - 1) === "?") i--;
      else if (pending === 0)
        return "object"; // a ternary
      else pending--;
    } else if (text === "case") return "block";
    else if (startsStatement(i) || text === "(" || text === "[") break;
  }
  return "unknown";
}

const PARAMETER_MODIFIERS = new Set([
  "public",
  "private",
  "protected",
  "readonly",
  "override",
]);

function indexBindings(tokens: readonly JsToken[]) {
  const word = (i: number) => tokens[i]?.text;
  const isName = (i: number) =>
    tokens[i]?.kind === "ident" && !RESERVED_KEYWORDS.has(tokens[i].text);
  const skipGroup = (i: number) => Math.max(i, tokens[i]?.pair ?? i);
  const endOfExpression = (start: number, lineSensitive: boolean) => {
    for (let i = start; i < tokens.length; i++) {
      if (
        EXPRESSION_END.has(tokens[i].text) ||
        (lineSensitive &&
          i > start &&
          tokens[i].startLine > tokens[i - 1].endLine &&
          (tokens[i].kind === "ident" || word(i) === "{") &&
          (tokens[i - 1].kind !== "punct" ||
            word(i - 1) === ")" ||
            word(i - 1) === "]" ||
            word(i - 1) === "}"))
      )
        return i;
      i = skipGroup(i);
    }
    return tokens.length;
  };
  const bodyEnd = (start: number) =>
    word(start) === "{"
      ? (tokens[start].pair ?? tokens.length - 1) + 1
      : endOfExpression(start, true);
  const createScope = (
    end: number,
    parent?: BindingScope,
    functionScope?: boolean,
  ): BindingScope => ({
    names: new Map(),
    types: new Map(),
    end,
    parent,
    functionScope,
  });
  const scopes: BindingScope[] = [];
  const declarations = new Map<number, LocalBinding>();
  const nonReferences = new Set<number>();
  const typeReferences = new Set<number>();
  const replacements = new Map<number, string>();
  const suffixes = new Map<number, string>();

  const declare = (
    i: number,
    target: BindingScope,
    namespace: "value" | "type" | "both" = "value",
  ) => {
    if (!isName(i)) return;
    const name = tokens[i].text;
    const table = namespace === "type" ? target.types : target.names;
    const binding = table.get(name) ?? { scope: target };
    table.set(name, binding);
    if (namespace === "both") target.types.set(name, binding);
    declarations.set(i, binding);
  };
  const markType = (first: number, end: number) => {
    for (let i = first; i < end; i++) {
      if (word(i - 1) !== "typeof") typeReferences.add(i);
    }
  };
  const collectBindings = (
    first: number,
    end: number,
    target: BindingScope,
    pattern?: string,
  ) => {
    for (let i = first; i < end; i++) {
      if (
        word(i) === "," ||
        word(i) === "..." ||
        PARAMETER_MODIFIERS.has(word(i) ?? "")
      )
        continue;
      const key = i;
      const keyEnd = skipGroup(i);
      if (pattern === "{" && word(keyEnd + 1) === ":") {
        if (keyEnd === i) nonReferences.add(i);
        i = keyEnd + 2;
      }
      if (word(i) === "{" || word(i) === "[") {
        const close = skipGroup(i);
        if (close > i) collectBindings(i + 1, close, target, word(i));
        i = close;
      } else {
        declare(i, target);
        if (
          pattern === "{" &&
          key === i &&
          word(i - 1) !== "..." &&
          isName(i)
        ) {
          replacements.set(i, tokens[i].text + ": ");
        }
      }
      const afterBinding =
        i + (word(i + 1) === "?" || word(i + 1) === "!" ? 2 : 1);
      const typeStart =
        word(afterBinding) === ":" ? afterBinding + 1 : undefined;
      let typeEnd: number | undefined;
      for (let j = i + 1; j < end && word(j) !== ","; j++) {
        if (typeStart !== undefined && typeEnd === undefined && word(j) === "=")
          typeEnd = j;
        i = j = skipGroup(j);
      }
      if (typeStart !== undefined) markType(typeStart, typeEnd ?? i + 1);
    }
  };

  const functions = new Map<
    number,
    {
      first: number;
      last: number;
      end: number;
      localName?: number;
      catchClause?: boolean;
    }
  >();
  const localFunctionNames = new Set<number>();
  const memberBodies = new Set<number>();
  const braces = new Map<number, BraceKind>();
  // Shorthand-like names in braces that may be either an object or a block.
  const unsure = new Set<number>();
  const parents: number[] = [];
  const groups: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    while (groups.length > 0 && skipGroup(groups[groups.length - 1]) <= i)
      groups.pop();
    parents.push(groups.at(-1) ?? -1);
    if (skipGroup(i) > i) groups.push(i);
    if (word(i) === "{")
      braces.set(i, braceKind(tokens, i, braces.get(parents[i])));
    // No object literal holds a `;` of its own.
    else if (word(i) === ";" && braces.has(parents[i]))
      braces.set(parents[i], "block");
    if (
      (word(i) === "class" || word(i) === "interface" || word(i) === "enum") &&
      isName(i + 1)
    ) {
      for (
        let j = i + 2;
        j < tokens.length && !EXPRESSION_END.has(tokens[j].text);
        j++
      ) {
        if (word(j) === "{") {
          memberBodies.add(j);
          break;
        }
        j = skipGroup(j);
      }
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    if (word(i) === "=>") {
      const last = i - 1;
      const open = word(last) === ")" ? tokens[last].pair : undefined;
      if (open !== undefined)
        functions.set(open + 1, { first: open + 1, last, end: bodyEnd(i + 1) });
      else if (isName(last))
        functions.set(last, { first: last, last: i, end: bodyEnd(i + 1) });
    } else if (word(i) === "(" && skipGroup(i) > i) {
      const last = skipGroup(i);
      let keyword = isName(i - 1) ? i - 2 : i - 1;
      if (word(keyword) === "*") keyword--;
      const isFunction = word(keyword) === "function";
      const catchClause = word(i - 1) === "catch";
      const parent = parents[i];
      const method =
        ((braces.get(parent) ?? "block") !== "block" ||
          memberBodies.has(parent)) &&
        (isName(i - 1) || word(i - 1) === "]");
      let body = last + 1;
      if (word(body) === ":" && (isFunction || method)) {
        while (
          body < tokens.length &&
          word(body) !== "{" &&
          word(body) !== ";" &&
          word(body) !== "=>"
        )
          body++;
        markType(last + 2, body);
      }
      if (word(body) === "=>" && !isFunction && !method) {
        functions.set(i + 1, { first: i + 1, last, end: bodyEnd(body + 1) });
      } else if (
        isFunction ||
        ((method || catchClause) && word(body) === "{")
      ) {
        let before = keyword - 1;
        if (word(before) === "async") before--;
        const localName =
          isFunction && isName(i - 1) && FUNCTION_PREFIX.has(word(before) ?? "")
            ? i - 1
            : undefined;
        if (localName !== undefined) localFunctionNames.add(localName);
        if (method && !isFunction && isName(i - 1)) nonReferences.add(i - 1);
        functions.set(i + 1, {
          first: i + 1,
          last,
          end: bodyEnd(body),
          localName,
          catchClause,
        });
      }
    }
  }

  let scope = createScope(tokens.length, undefined, true);
  for (let i = 0; i < tokens.length; i++) {
    while (scope.parent && scope.end <= i) scope = scope.parent;
    const fn = functions.get(i);
    if (fn) {
      scope = createScope(fn.end, scope, !fn.catchClause);
      collectBindings(fn.first, fn.last, scope);
      if (fn.localName !== undefined) declare(fn.localName, scope);
    }
    const current = word(i);
    if (current === "{") {
      scope = createScope(
        Math.min(scope.end, (tokens[i].pair ?? tokens.length - 1) + 1),
        scope,
      );
    } else if (
      current === "(" &&
      (word(i - 1) === "for" ||
        (word(i - 2) === "for" && word(i - 1) === "await"))
    ) {
      scope = createScope(bodyEnd(skipGroup(i) + 1), scope);
    }
    scopes.push(scope);
    if (word(i - 1) === "." || word(i - 1) === "?.") continue;
    if (current === "let" || current === "const" || current === "var") {
      if (word(i + 1) === "enum") continue;
      let target = scope;
      if (current === "var") {
        while (target.parent && !target.functionScope) target = target.parent;
      }
      for (let start = i + 1; start < tokens.length;) {
        const end = endOfExpression(start, true);
        collectBindings(start, end, target);
        if (word(end) !== ",") break;
        start = end + 1;
      }
    } else if (current === "function") {
      const name = word(i + 1) === "*" ? i + 2 : i + 1;
      if (!localFunctionNames.has(name)) declare(name, scope);
    } else if (
      current === "class" ||
      current === "enum" ||
      current === "namespace"
    ) {
      declare(i + 1, scope, "both");
    } else if (
      current === "interface" ||
      (current === "type" && word(i + 2) === "=")
    ) {
      declare(i + 1, scope, "type");
      if (current === "type") markType(i + 3, endOfExpression(i + 3, true));
      else if (word(i + 2) === "{") markType(i + 3, skipGroup(i + 2));
    } else if (
      current === "import" &&
      word(i + 1) !== "(" &&
      word(i + 1) !== "."
    ) {
      const typeOnly = word(i + 1) === "type" && word(i + 2) !== "from";
      const start = i + (typeOnly ? 2 : 1);
      for (
        let j = start;
        j < tokens.length && tokens[j].kind !== "other" && word(j) !== "from";
        j++
      ) {
        if (word(j + 1) === "as") {
          nonReferences.add(j);
          j += 2;
        } else if (
          isName(j) &&
          (word(j - 1) === "{" || word(j - 1) === ",") &&
          (word(j + 1) === "}" || word(j + 1) === ",")
        ) {
          replacements.set(j, tokens[j].text + " as ");
        }
        declare(j, scope, typeOnly ? "type" : "both");
        if (word(j) === ";" || word(j + 1) === "=") break;
      }
    } else if (current === "export" && word(i + 1) === "{") {
      const end = skipGroup(i + 1);
      const reExport = word(end + 1) === "from";
      for (let j = i + 2; j < end; j++) {
        if (!isName(j)) continue;
        if (reExport || word(j - 1) === "as") nonReferences.add(j);
        else if (word(j + 1) !== "as") suffixes.set(j, " as " + tokens[j].text);
      }
    }
  }

  const references = tokens.map((token, i) => {
    if (!isName(i)) return false;
    if (declarations.has(i)) return true;
    const previous = word(i - 1);
    if (
      nonReferences.has(i) ||
      previous === "." ||
      previous === "?." ||
      previous === "#" ||
      previous === "break" ||
      previous === "continue"
    )
      return false;
    const parent = parents[i];
    const firstInProperty =
      i - 1 === parent || previous === "," || previous === ";";
    const following = word(i + 1);
    if (following === ":" && firstInProperty) return false;
    if (
      memberBodies.has(parent) &&
      (firstInProperty ||
        PARAMETER_MODIFIERS.has(previous ?? "") ||
        previous === "static") &&
      (following === "=" ||
        following === ";" ||
        following === "?" ||
        following === "!" ||
        following === ":" ||
        following === "}" ||
        following === ",")
    )
      return false;
    const kind = braces.get(parent);
    if (
      firstInProperty &&
      (following === "," || following === "}" || following === "=")
    ) {
      if (kind === "object") replacements.set(i, token.text + ": ");
      else if (kind === "unknown") unsure.add(i);
    }
    return true;
  });
  return {
    scopes,
    declarations,
    references,
    typeReferences,
    replacements,
    suffixes,
    unsure,
  };
}

function renameBinding(
  model: ITextModel,
  tokens: readonly JsToken[],
  hit: JsToken,
  newName: string,
) {
  const {
    scopes,
    declarations,
    references,
    typeReferences,
    replacements,
    suffixes,
    unsure,
  } = indexBindings(tokens);
  const resolve = (i: number): LocalBinding | undefined => {
    const declaration = declarations.get(i);
    if (declaration) return declaration;
    for (
      let scope: BindingScope | undefined = scopes[i];
      scope;
      scope = scope.parent
    ) {
      const binding = (typeReferences.has(i) ? scope.types : scope.names).get(
        tokens[i].text,
      );
      if (binding) return binding;
    }
    return undefined;
  };
  const index = tokens.indexOf(hit);
  const binding = references[index] ? resolve(index) : undefined;
  if (!binding) return null;
  if (newName === hit.text) return { edits: [] };
  const hasName = (scope: BindingScope) =>
    scope.names.has(newName) || scope.types.has(newName);
  if (hasName(binding.scope)) return null;

  const edits = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!references[i]) continue;
    const token = tokens[i];
    if (token.text === hit.text && resolve(i) === binding) {
      if (unsure.has(i)) return null;
      for (
        let scope: BindingScope | undefined = scopes[i];
        scope && scope !== binding.scope;
        scope = scope.parent
      ) {
        if (hasName(scope)) return null;
      }
      edits.push({
        resource: model.uri,
        textEdit: {
          range: makeRange(
            token.startLine,
            token.startColumn,
            token.endLine,
            token.endColumn,
          ),
          text: (replacements.get(i) ?? "") + newName + (suffixes.get(i) ?? ""),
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

/**
 * Register built-in pure-TS JavaScript & TypeScript diagnostics, outline,
 * folding, highlights, go-to-definition, rename, hover, and completions on
 * `@fourjs/ui/editor`.
 */
export function registerJsLanguageFeatures(
  options: JsLanguageServiceOptions = {},
): EditorDisposable {
  const registry = options.registry ?? getDefaultLanguageRegistry();
  const modelRegistry = options.modelRegistry ?? getDefaultModelRegistry();
  const markerService = options.markerService ?? getDefaultMarkerService();
  const markerOwner = options.markerOwner ?? "javascript";
  const languageIds = options.languageIds ?? ["javascript", "typescript"];
  const langSet = new Set(languageIds);

  const disposables: EditorDisposable[] = [];
  const modelListeners = new Map<ITextModel, EditorDisposable>();

  const validateModel = (model: ITextModel) => {
    if (!langSet.has(model.getLanguageId())) {
      markerService.setModelMarkers(model, markerOwner, []);
      return;
    }
    const { result } = analyzeInternal(model.getValue());
    markerService.setModelMarkers(model, markerOwner, result.markers);
  };

  const trackModel = (model: ITextModel) => {
    if (modelListeners.has(model)) return;
    validateModel(model);
    const sub1 = model.onDidChangeContent(() => validateModel(model));
    const sub2 = model.onDidChangeLanguage(() => validateModel(model));
    modelListeners.set(model, {
      dispose() {
        sub1.dispose();
        sub2.dispose();
      },
    });
  };

  for (const model of modelRegistry.getModels()) trackModel(model);
  disposables.push(modelRegistry.onDidCreateModel(trackModel));
  disposables.push(
    modelRegistry.onWillDisposeModel((model) => {
      modelListeners.get(model)?.dispose();
      modelListeners.delete(model);
    }),
  );

  for (const langId of languageIds) {
    disposables.push(
      registry.registerDocumentSymbolProvider(langId, {
        provideDocumentSymbols(model) {
          return [...analyzeInternal(model.getValue()).result.symbols];
        },
      }),
    );
    disposables.push(
      registry.registerFoldingRangeProvider(langId, {
        provideFoldingRanges(model) {
          return [...analyzeInternal(model.getValue()).result.foldingRanges];
        },
      }),
    );
    disposables.push(
      registry.registerDocumentHighlightProvider(langId, {
        provideDocumentHighlights(model, position) {
          const analysis = analyzeInternal(model.getValue());
          const hit = tokenAt(
            analysis.tokens,
            position.lineNumber,
            position.column,
          );
          if (!hit || RESERVED_KEYWORDS.has(hit.text)) return null;
          const decl = analysis.declarations.get(hit.text);
          const matches = analysis.tokens.filter(
            (t) => t.kind === "ident" && t.text === hit.text,
          );
          return matches.map((m) => ({
            range: makeRange(
              m.startLine,
              m.startColumn,
              m.endLine,
              m.endColumn,
            ),
            kind:
              decl &&
              m.startLine === decl.range.startLineNumber &&
              m.startColumn === decl.range.startColumn
                ? DocumentHighlightKind.Write
                : DocumentHighlightKind.Read,
          }));
        },
      }),
    );
    disposables.push(
      registry.registerDefinitionProvider(langId, {
        provideDefinition(model, position) {
          const analysis = analyzeInternal(model.getValue());
          const hit = tokenAt(
            analysis.tokens,
            position.lineNumber,
            position.column,
          );
          if (!hit) return null;
          const decl = analysis.declarations.get(hit.text);
          if (!decl) return null;
          return { uri: model.uri, range: decl.range };
        },
      }),
    );
    disposables.push(
      registry.registerRenameProvider(langId, {
        provideRenameEdits(model, position, newName) {
          if (!VALID_IDENT.test(newName) || RESERVED_KEYWORDS.has(newName)) {
            return null;
          }
          const analysis = analyzeInternal(model.getValue());
          const hit = tokenAt(
            analysis.tokens,
            position.lineNumber,
            position.column,
          );
          if (!hit || RESERVED_KEYWORDS.has(hit.text)) return null;
          // JSX names are not modelled, so a rename could corrupt them.
          if (analysis.jsx) return null;
          return renameBinding(model, analysis.tokens, hit, newName);
        },
      }),
    );
    disposables.push(
      registry.registerHoverProvider(langId, {
        provideHover(model, position) {
          const analysis = analyzeInternal(model.getValue());
          const hit = tokenAt(
            analysis.tokens,
            position.lineNumber,
            position.column,
          );
          if (!hit) return null;
          const range = makeRange(
            hit.startLine,
            hit.startColumn,
            hit.endLine,
            hit.endColumn,
          );
          if (Object.hasOwn(KEYWORD_DOCS, hit.text)) {
            return {
              range,
              contents: [
                { value: `\`${hit.text}\` — ${KEYWORD_DOCS[hit.text]}` },
              ],
            };
          }
          if (Object.hasOwn(GLOBAL_DOCS, hit.text)) {
            return {
              range,
              contents: [
                { value: `\`${hit.text}\` — ${GLOBAL_DOCS[hit.text]}` },
              ],
            };
          }
          const decl = analysis.declarations.get(hit.text);
          if (decl) {
            return {
              range,
              contents: [
                {
                  value: `\`${decl.kindLabel} ${decl.name}\` (declared on line ${decl.range.startLineNumber})`,
                },
              ],
            };
          }
          return null;
        },
      }),
    );
    disposables.push(
      registry.registerCompletionItemProvider(langId, {
        triggerCharacters: ["."],
        provideCompletionItems(model, position) {
          const lineText = model.getLineContent(position.lineNumber);
          const before = lineText.slice(0, position.column - 1);
          const memberMatch =
            /([A-Za-z_$][A-Za-z0-9_$]*)\.([A-Za-z0-9_$]*)$/.exec(before);
          if (memberMatch) {
            const owner = memberMatch[1];
            const prefix = memberMatch[2];
            const members = Object.hasOwn(MEMBER_COMPLETIONS, owner)
              ? MEMBER_COMPLETIONS[owner]
              : [];
            const startCol = position.column - prefix.length;
            const range = makeRange(
              position.lineNumber,
              startCol,
              position.lineNumber,
              position.column,
            );
            const suggestions: CompletionItem[] = members
              .filter((m) => m.startsWith(prefix))
              .map((m) => ({
                label: m,
                kind: CompletionItemKind.Method,
                insertText: m,
                range,
                detail: `${owner}.${m}`,
              }));
            return { suggestions };
          }

          const wordMatch = /([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(before);
          const prefix = wordMatch ? wordMatch[1] : "";
          const startCol = position.column - prefix.length;
          const range = makeRange(
            position.lineNumber,
            startCol,
            position.lineNumber,
            position.column,
          );
          const analysis = analyzeInternal(model.getValue());
          const suggestions: CompletionItem[] = [];
          for (const decl of analysis.declarations.values()) {
            if (decl.name.startsWith(prefix)) {
              suggestions.push({
                label: decl.name,
                kind: CompletionItemKind.Variable,
                insertText: decl.name,
                range,
                detail: decl.kindLabel,
              });
            }
          }
          for (const [name, doc] of Object.entries(GLOBAL_DOCS)) {
            if (name.startsWith(prefix)) {
              suggestions.push({
                label: name,
                kind: CompletionItemKind.Class,
                insertText: name,
                range,
                documentation: doc,
              });
            }
          }
          for (const [kw, doc] of Object.entries(KEYWORD_DOCS)) {
            if (kw.startsWith(prefix)) {
              suggestions.push({
                label: kw,
                kind: CompletionItemKind.Keyword,
                insertText: kw,
                range,
                documentation: doc,
              });
            }
          }
          return { suggestions };
        },
      }),
    );
  }

  return {
    dispose() {
      for (const d of disposables) d.dispose();
      for (const [model, sub] of modelListeners) {
        sub.dispose();
        markerService.setModelMarkers(model, markerOwner, []);
      }
      modelListeners.clear();
    },
  };
}
