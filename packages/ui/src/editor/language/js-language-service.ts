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
  readonly classSymbol?: DocumentSymbol;
}

interface DeclarationInfo {
  readonly name: string;
  readonly kindLabel: string;
  readonly range: IRange;
}

interface InternalAnalysis {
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
        stack.push({
          open: "{",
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
    // String literal
    if (ch === "'" || ch === '"') {
      const quote = advance();
      let closed = false;
      while (i < len) {
        const c = text[i];
        if (c === "\n") break;
        if (c === "\\") {
          advance();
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
      tokens.push({
        kind: "ident",
        text: text.slice(from, i),
        startLine,
        startColumn: startCol,
        endLine: line,
        endColumn: col,
      });
      continue;
    }
    // Brackets
    if (ch === "(" || ch === "[" || ch === "{") {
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
        stack.push({ open: ch, line: startLine, column: startCol });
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
        if (top.templateExpr && templateDepth > 0) {
          scanTemplateTail(startLine, startCol);
          continue;
        }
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
    // Arrow => or single punctuation/other
    if (ch === "=" && text[i + 1] === ">") {
      advance();
      advance();
      tokens.push({
        kind: "punct",
        text: "=>",
        startLine,
        startColumn: startCol,
        endLine: line,
        endColumn: col,
      });
      continue;
    }
    advance();
    tokens.push({
      kind: "punct",
      text: ch,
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
          const edits = analysis.tokens
            .filter((t) => t.kind === "ident" && t.text === hit.text)
            .map((m) => ({
              resource: model.uri,
              textEdit: {
                range: makeRange(
                  m.startLine,
                  m.startColumn,
                  m.endLine,
                  m.endColumn,
                ),
                text: newName,
              },
            }));
          return { edits };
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
