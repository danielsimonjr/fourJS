/**
 * Pure TypeScript built-in TOML language registration and language service for
 * `@fourjs/ui/editor`: Monarch grammar, live diagnostics (duplicate keys,
 * duplicate tables, invalid table headers, missing `=`, unclosed strings,
 * unmatched inline arrays/tables, §96 64-level nesting guard), nested table
 * outline symbols, section/array/multiline-string/comment folding ranges,
 * canonical formatting, hover documentation, key highlights, and completions
 * without external workers.
 */

import {
  getDefaultMarkerService,
  type IMarkerData,
  type MarkerService,
} from "../model/markers.js";
import { Range, type IPosition } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { FoldingRangeKind, type FoldingRange } from "./folding-indent.js";
import type { LanguageConfiguration, TextEdit } from "./language-config.js";
import type { LanguageRegistry } from "./language-registry.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { IMonarchLanguage } from "./monarch-tokenizer.js";
import {
  CompletionItemKind,
  DocumentHighlightKind,
  SymbolKind,
  type CompletionItem,
  type DocumentHighlight,
  type DocumentSymbol,
} from "./provider-types.js";

/** Maximum permitted inline array/table nesting depth (§96). */
const MAX_TOML_NESTING_DEPTH = 64;

/** Structural analysis result returned by {@link analyzeTomlText}. */
export interface TomlAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly tables: readonly string[];
}

/** Options accepted by {@link registerTomlLanguageFeatures}. */
export interface TomlLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"toml-service"`. */
  readonly owner?: string;
}

/** Disposable handle returned by {@link registerTomlLanguageFeatures}. */
export interface TomlLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live TOML diagnostics to a text model. */
  attachModel(model: ITextModel): EditorDisposable;
}

/** Built-in Monarch syntax grammar for TOML documents. */
export const TOML_MONARCH_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".toml",
  brackets: [
    { open: "[", close: "]", token: "delimiter.square" },
    { open: "{", close: "}", token: "delimiter.curly" },
  ],
  keywords: ["true", "false", "inf", "nan"],
  tokenizer: {
    root: [
      [/#.*$/, "comment"],
      [/^\s*\[\[[^\]]+\]\]/, "type.identifier"],
      [/^\s*\[[^\]]+\]/, "type.identifier"],
      [/"""/, "string", "@multiBasicString"],
      [/'''/, "string", "@multiLiteralString"],
      [/"([^"\\]|\\.)*"/, "string"],
      [/'[^']*'/, "string"],
      [/[{}[\],=]/, "@brackets"],
      [
        /\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?/,
        "number",
      ],
      [/0x[0-9a-fA-F_]+/, "number.hex"],
      [/[+-]?\d[\d_]*\.\d[\d_]*(?:[eE][+-]?\d+)?/, "number.float"],
      [/[+-]?\d[\d_]*/, "number"],
      [/\b(?:true|false|inf|nan)\b/, "keyword"],
      [/[A-Za-z0-9_-]+(?=\s*=)/, "key"],
    ],
    multiBasicString: [
      [/"""/, "string", "@pop"],
      [/\\./, "string.escape"],
      [/[^"\\]+/, "string"],
      [/"/, "string"],
    ],
    multiLiteralString: [
      [/'''/, "string", "@pop"],
      [/[^']+/, "string"],
      [/'/, "string"],
    ],
  },
};

/** Built-in editor language configuration for TOML documents. */
export const TOML_LANGUAGE_CONFIGURATION: LanguageConfiguration = {
  comments: { lineComment: "#" },
  brackets: [
    ["[", "]"],
    ["{", "}"],
  ],
  autoClosingPairs: [
    { open: "[", close: "]" },
    { open: "{", close: "}" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  surroundingPairs: [
    { open: "[", close: "]" },
    { open: "{", close: "}" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
};

const MATCHING_CLOSE: Readonly<Record<string, string>> = {
  "[": "]",
  "{": "}",
};

interface MutableTomlSymbol {
  readonly name: string;
  readonly detail: string;
  readonly kind: SymbolKind;
  range: Range;
  readonly selectionRange: Range;
  children?: MutableTomlSymbol[];
}

interface TomlKeyRecord {
  readonly key: string;
  readonly fullPath: string;
  readonly value: string;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

interface TomlTableRecord {
  readonly name: string;
  readonly isArray: boolean;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
  readonly symbol: MutableTomlSymbol;
  readonly children: MutableTomlSymbol[];
}

interface InternalTomlAnalysis extends TomlAnalysisResult {
  readonly keyRecords: readonly TomlKeyRecord[];
  readonly tableRecords: readonly TomlTableRecord[];
  readonly syntax: readonly TomlLineSyntax[];
}

interface TomlToken {
  readonly kind: "bare" | "quoted" | "multiline" | "punctuation";
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

interface TomlLine {
  readonly tokens: readonly TomlToken[];
  readonly codeEnd: number;
  readonly startsInLiteral: boolean;
  readonly endsInLiteral: boolean;
}

const TOML_PUNCTUATION = "[]{}=.,";
const BASIC_KEY_ESCAPES: Readonly<Record<string, string>> = {
  b: "\b",
  t: "\t",
  n: "\n",
  f: "\f",
  e: "\x1b",
  r: "\r",
  '"': '"',
  "\\": "\\",
};

function tomlDiagnostic(
  message: string,
  line: number,
  start: number,
  end: number,
): IMarkerData {
  return {
    severity: MarkerSeverity.Error,
    message,
    startLineNumber: line,
    startColumn: start + 1,
    endLineNumber: line,
    endColumn: Math.max(start + 2, end + 1),
    source: "toml",
  };
}

function scanToml(lines: readonly string[]) {
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  let literal:
    { ch: string; multiline: boolean; line: number; start: number } | undefined;
  const lexed: TomlLine[] = [];

  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const line = index + 1;
    const startsInLiteral = literal !== undefined;
    const tokens: TomlToken[] = [];
    let codeEnd = raw.length;
    let i = 0;

    while (i < raw.length) {
      const start = i;
      const ch = raw[i];
      if (literal || ch === '"' || ch === "'") {
        if (!literal) {
          const multiline = raw[i + 1] === ch && raw[i + 2] === ch;
          literal = { ch, multiline, line, start };
          i += multiline ? 3 : 1;
        }
        const active = literal;
        while (i < raw.length) {
          const current = raw[i++];
          if (active.ch === '"' && current === "\\") {
            if (i < raw.length) i++;
          } else if (current === active.ch) {
            if (active.multiline) {
              let count = 1;
              while (raw[i] === current) {
                count++;
                i++;
              }
              if (count < 3) continue;
              if (count > 5) {
                diagnostics.push(
                  tomlDiagnostic(
                    "Too many quotes at the end of a multiline string.",
                    line,
                    i - count,
                    i,
                  ),
                );
              }
              if (line > active.line)
                foldingRanges.push({
                  start: active.line,
                  end: line,
                  kind: FoldingRangeKind.Region,
                });
            }
            literal = undefined;
            break;
          }
        }
        tokens.push({
          kind: active.multiline ? "multiline" : "quoted",
          text: raw.slice(start, i),
          start,
          end: i,
        });
      } else if (ch === "#") {
        codeEnd = i;
        break;
      } else if (ch === " " || ch === "\t") {
        i++;
      } else if (TOML_PUNCTUATION.includes(ch)) {
        i++;
        tokens.push({ kind: "punctuation", text: ch, start, end: i });
      } else {
        i++;
        while (
          i < raw.length &&
          !TOML_PUNCTUATION.includes(raw[i]) &&
          raw[i] !== " " &&
          raw[i] !== "\t" &&
          raw[i] !== "#" &&
          raw[i] !== '"' &&
          raw[i] !== "'"
        )
          i++;
        tokens.push({ kind: "bare", text: raw.slice(start, i), start, end: i });
      }
    }

    lexed.push({
      tokens,
      codeEnd,
      startsInLiteral,
      endsInLiteral: literal !== undefined,
    });
    if (literal && !literal.multiline) {
      diagnostics.push(
        tomlDiagnostic(
          "Unclosed string literal.",
          line,
          literal.start,
          raw.length,
        ),
      );
      literal = undefined;
    }
  }
  if (literal)
    diagnostics.push(
      tomlDiagnostic(
        "Unclosed string literal.",
        literal.line,
        literal.start,
        lines[literal.line - 1].length,
      ),
    );
  return { lines: lexed, diagnostics, foldingRanges };
}

function decodeTomlKey(token: TomlToken): string | undefined {
  const { text } = token;
  if (token.kind === "bare")
    return /^[A-Za-z0-9_-]+$/.test(text) ? text : undefined;
  if (token.kind !== "quoted" || text.length < 2 || text[0] !== text.at(-1))
    return undefined;
  const content = text.slice(1, -1);
  if (text[0] === "'") return content;
  let key = "";
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch !== "\\") {
      key += ch;
      continue;
    }
    const type = content[++i];
    if (Object.hasOwn(BASIC_KEY_ESCAPES, type)) {
      key += BASIC_KEY_ESCAPES[type];
    } else if (type === "x" || type === "u" || type === "U") {
      const length = type === "x" ? 2 : type === "u" ? 4 : 8;
      const hex = content.slice(i + 1, i + length + 1);
      if (hex.length !== length || !/^[0-9a-f]+$/i.test(hex)) return undefined;
      const point = Number.parseInt(hex, 16);
      if (point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff))
        return undefined;
      key += String.fromCodePoint(point);
      i += length;
    } else {
      return undefined;
    }
  }
  return key;
}

function parseTomlPath(tokens: readonly TomlToken[]): string[] | undefined {
  if (tokens.length === 0 || tokens.length % 2 === 0) return undefined;
  const path: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (i % 2 === 0) {
      const key = decodeTomlKey(tokens[i]);
      if (key === undefined) return undefined;
      path.push(key);
    } else if (tokens[i].kind !== "punctuation" || tokens[i].text !== ".") {
      return undefined;
    }
  }
  return path;
}

type TomlEntryKind = "implicit" | "table" | "array" | "dotted" | "value";
interface TomlEntry {
  kind: TomlEntryKind;
  readonly children: Map<string, TomlEntry>;
  element?: TomlEntry;
}

function tomlEntry(kind: TomlEntryKind): TomlEntry {
  return { kind, children: new Map() };
}

function tomlParent(
  root: TomlEntry,
  path: readonly string[],
  kind: "implicit" | "dotted",
): TomlEntry | undefined {
  let current = root;
  for (let i = 0; i < path.length - 1; i++) {
    const name = path[i];
    let child = current.children.get(name);
    if (!child) {
      child = tomlEntry(kind);
      current.children.set(name, child);
    }
    const next = child.kind === "array" ? child.element : child;
    if (!next || next.kind === "value") return undefined;
    current = next;
  }
  return current;
}

function declareTomlTable(
  root: TomlEntry,
  path: readonly string[],
  array: boolean,
): TomlEntry | undefined {
  const parent = tomlParent(root, path, "implicit");
  if (!parent) return undefined;
  const name = path[path.length - 1];
  let existing = parent.children.get(name);
  if (array) {
    if (existing && existing.kind !== "array") return undefined;
    if (!existing) {
      existing = tomlEntry("array");
      parent.children.set(name, existing);
    }
    return (existing.element = tomlEntry("table"));
  }
  if (existing && existing.kind !== "implicit") return undefined;
  const table = existing ?? tomlEntry("table");
  table.kind = "table";
  parent.children.set(name, table);
  return table;
}

function declareTomlKey(root: TomlEntry, path: readonly string[]): boolean {
  const parent = tomlParent(root, path, "dotted");
  const name = path[path.length - 1];
  if (!parent || parent.children.has(name)) return false;
  parent.children.set(name, tomlEntry("value"));
  return true;
}

function inferTomlValueKind(value: string): SymbolKind {
  const trimmed = value.trim();
  if (trimmed === "true" || trimmed === "false") return SymbolKind.Boolean;
  if (
    /^[+-]?(?:\d[\d_]*(?:\.\d[\d_]*)?|0x[0-9a-f_]+|inf|nan)$/i.test(trimmed)
  ) {
    return SymbolKind.Number;
  }
  if (trimmed.startsWith("[")) return SymbolKind.Array;
  if (trimmed.startsWith("{")) return SymbolKind.Object;
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    return SymbolKind.String;
  }
  return SymbolKind.Property;
}

function isTomlValue(tokens: readonly TomlToken[], raw: string): boolean {
  const first = tokens[0];
  if (!first) return false;
  if (first.kind === "quoted" || first.kind === "multiline")
    return tokens.length === 1;
  if (first.kind === "punctuation")
    return first.text === "[" || first.text === "{";
  // Keep boolean prefixes completable while the user is typing.
  if ("true".startsWith(raw) || "false".startsWith(raw)) return true;
  return (
    /^[+-]?(?:inf|nan|(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?)$/.test(
      raw,
    ) ||
    /^(?:0x[0-9a-f](?:_?[0-9a-f])*|0o[0-7](?:_?[0-7])*|0b[01](?:_?[01])*)$/i.test(
      raw,
    ) ||
    /^(?:\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:\d{2})?)?|\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/.test(
      raw,
    )
  );
}

interface TomlLineSyntax extends TomlLine {
  header?: { start: number; end: number; delimiterWidth: number };
  equals?: TomlToken;
}

function analyzeTomlInternal(text: string): InternalTomlAnalysis {
  const lines = text.split(/\r?\n/);
  const lexed = scanToml(lines);
  const syntax: TomlLineSyntax[] = lexed.lines.map((line) => ({ ...line }));
  const { diagnostics, foldingRanges } = lexed;
  const rootSymbols: MutableTomlSymbol[] = [];
  const tables: string[] = [];
  const keyRecords: TomlKeyRecord[] = [];
  const tableRecords: TomlTableRecord[] = [];
  const root = tomlEntry("table");
  let namespace = root;
  let activeTable: TomlTableRecord | null = null;
  const brackets: { ch: string; line: number; start: number }[] = [];
  let depthOverflowReported = false;
  let commentRunStart = -1;

  const flushComments = (end: number): void => {
    if (commentRunStart > 0 && end > commentRunStart) {
      foldingRanges.push({
        start: commentRunStart,
        end,
        kind: FoldingRangeKind.Comment,
      });
    }
    commentRunStart = -1;
  };

  const closeActiveTable = (endLine: number): void => {
    if (!activeTable) return;
    const end = Math.max(activeTable.lineNumber, endLine);
    activeTable.symbol.range = new Range(
      activeTable.lineNumber,
      1,
      end,
      (lines[end - 1]?.length ?? 0) + 1,
    );
    if (activeTable.children.length > 0)
      activeTable.symbol.children = activeTable.children;
    if (end > activeTable.lineNumber) {
      foldingRanges.push({
        start: activeTable.lineNumber,
        end,
        kind: FoldingRangeKind.Region,
      });
    }
    activeTable = null;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const line = idx + 1;
    const raw = lines[idx];
    const lineSyntax = syntax[idx];
    const { tokens, codeEnd, startsInLiteral } = lineSyntax;
    if (!startsInLiteral && tokens.length === 0 && codeEnd < raw.length) {
      if (commentRunStart < 0) commentRunStart = line;
      continue;
    }
    flushComments(line - 1);
    if (tokens.length === 0) continue;
    let valueTokens = tokens;

    if (brackets.length === 0 && !startsInLiteral) {
      const first = tokens[0];
      if (first.kind === "punctuation" && first.text === "[") {
        const isArray =
          tokens[1]?.text === "[" && tokens[1].start === first.end;
        const width = isArray ? 2 : 1;
        const last = tokens[tokens.length - 1];
        if (
          last.text !== "]" ||
          (isArray &&
            (tokens.at(-2)?.text !== "]" || tokens.at(-2)?.end !== last.start))
        ) {
          diagnostics.push(
            tomlDiagnostic(
              isArray
                ? 'Unclosed table header (missing "]]").'
                : 'Unclosed table header (missing "]").',
              line,
              first.start,
              raw.length,
            ),
          );
          continue;
        }
        const names = tokens.slice(width, -width);
        const path = parseTomlPath(names);
        if (!path) {
          diagnostics.push(
            tomlDiagnostic(
              names.length === 0
                ? "Empty table header is not allowed."
                : "Invalid TOML table key path.",
              line,
              first.start,
              last.end,
            ),
          );
          continue;
        }
        lineSyntax.header = {
          start: first.start,
          end: last.end,
          delimiterWidth: width,
        };
        const headerName = raw
          .slice(first.end + width - 1, last.start - width + 1)
          .trim();
        closeActiveTable(line - 1);
        const declared = declareTomlTable(root, path, isArray);
        if (!declared) {
          diagnostics.push(
            tomlDiagnostic(
              `Duplicate table "[${headerName}]".`,
              line,
              first.start,
              last.end,
            ),
          );
        }
        namespace = declared ?? tomlEntry("table");
        tables.push(headerName);
        const children: MutableTomlSymbol[] = [];
        const symbol: MutableTomlSymbol = {
          name: headerName,
          detail: isArray ? "[[table]]" : "[table]",
          kind: isArray ? SymbolKind.Array : SymbolKind.Namespace,
          range: new Range(line, 1, line, raw.length + 1),
          selectionRange: new Range(line, first.start + 1, line, last.end + 1),
        };
        rootSymbols.push(symbol);
        activeTable = {
          name: headerName,
          isArray,
          lineNumber: line,
          startColumn: first.start + 1,
          endColumn: last.end + 1,
          symbol,
          children,
        };
        tableRecords.push(activeTable);
        continue;
      }

      const eqIndex = tokens.findIndex(
        (token) => token.kind === "punctuation" && token.text === "=",
      );
      if (eqIndex < 0) {
        diagnostics.push(
          tomlDiagnostic(
            "Expected '=' in TOML key-value assignment.",
            line,
            first.start,
            raw.length,
          ),
        );
        continue;
      }

      const equals = tokens[eqIndex];
      valueTokens = tokens.slice(eqIndex + 1);
      const lhs = tokens.slice(0, eqIndex);
      const key = parseTomlPath(lhs);
      if (!key) {
        diagnostics.push(
          tomlDiagnostic(
            "Expected a valid TOML key before '='.",
            line,
            first.start,
            equals.end,
          ),
        );
      } else {
        lineSyntax.equals = equals;
        const value = raw.slice(equals.end, codeEnd).trim();
        if (!isTomlValue(valueTokens, value)) {
          diagnostics.push(
            tomlDiagnostic(
              value
                ? "Invalid TOML value."
                : "Expected a TOML value after '='.",
              line,
              equals.end,
              codeEnd,
            ),
          );
        }
        const start = first.start;
        const end = lhs[lhs.length - 1].end;
        const name = key.join(".");
        if (!declareTomlKey(namespace, key)) {
          diagnostics.push(
            tomlDiagnostic(`Duplicate key "${name}".`, line, start, end),
          );
        }
        keyRecords.push({
          key: name,
          fullPath: activeTable ? activeTable.name + "." + name : name,
          value,
          lineNumber: line,
          startColumn: start + 1,
          endColumn: end + 1,
        });
        const symbol: MutableTomlSymbol = {
          name,
          detail: value,
          kind: inferTomlValueKind(value),
          range: new Range(line, 1, line, raw.length + 1),
          selectionRange: new Range(line, start + 1, line, end + 1),
        };
        (activeTable?.children ?? rootSymbols).push(symbol);
      }
    }

    for (const token of valueTokens) {
      if (token.kind !== "punctuation") continue;
      const { text: ch, start, end } = token;
      if (ch === "[" || ch === "{") {
        if (
          brackets.length >= MAX_TOML_NESTING_DEPTH &&
          !depthOverflowReported
        ) {
          depthOverflowReported = true;
          diagnostics.push(
            tomlDiagnostic(
              `Maximum nesting depth (${MAX_TOML_NESTING_DEPTH}) exceeded.`,
              line,
              start,
              end,
            ),
          );
        }
        brackets.push({ ch, line, start });
      } else if (ch === "]" || ch === "}") {
        const top = brackets.pop();
        if (!top || MATCHING_CLOSE[top.ch] !== ch) {
          diagnostics.push(
            tomlDiagnostic(`Unmatched closing "${ch}".`, line, start, end),
          );
        } else if (line > top.line) {
          foldingRanges.push({
            start: top.line,
            end: line,
            kind: FoldingRangeKind.Region,
          });
        }
      }
    }
  }

  flushComments(lines.length);
  closeActiveTable(lines.length);
  for (const { ch, line, start } of brackets) {
    diagnostics.push(
      tomlDiagnostic(
        `Unmatched "${ch}" (missing closing "${MATCHING_CLOSE[ch]}").`,
        line,
        start,
        start + 1,
      ),
    );
  }

  return {
    diagnostics,
    symbols: rootSymbols,
    foldingRanges,
    tables,
    keyRecords,
    tableRecords,
    syntax,
  };
}

/**
 * Analyzes TOML text into diagnostics, nested table/key symbols, folding
 * ranges, and discovered table names.
 */
export function analyzeTomlText(text: string): TomlAnalysisResult {
  const { diagnostics, symbols, foldingRanges, tables } =
    analyzeTomlInternal(text);
  return { diagnostics, symbols, foldingRanges, tables };
}

/**
 * Formats TOML text canonically: trims trailing whitespace, normalizes table
 * headers (`[ section ]` -> `[section]`) and assignment spacing
 * (`key=value` -> `key = value`), while preserving multi-line string literals
 * verbatim.
 */
export function formatTomlText(text: string): string {
  const parts = text.split(/(\r?\n)/);
  const { syntax } = analyzeTomlInternal(text);
  for (let i = 0; i < syntax.length; i++) {
    const raw = parts[2 * i];
    const { startsInLiteral, endsInLiteral, header, equals } = syntax[i];
    const line = endsInLiteral ? raw : raw.trimEnd();
    if (startsInLiteral) {
      parts[2 * i] = line;
    } else if (header) {
      const { start, end, delimiterWidth } = header;
      const key = line
        .slice(start + delimiterWidth, end - delimiterWidth)
        .trim();
      const tail = line.slice(end).trimStart();
      parts[2 * i] =
        line.slice(0, start) +
        "[".repeat(delimiterWidth) +
        key +
        "]".repeat(delimiterWidth) +
        (tail ? " " + tail : "");
    } else if (equals) {
      const lhs = line.slice(0, equals.start).trimEnd();
      const rhs = line.slice(equals.end).trimStart();
      parts[2 * i] = lhs + " =" + (rhs ? " " + rhs : "");
    } else {
      parts[2 * i] = line;
    }
  }
  return parts.join("");
}

/**
 * Registers the built-in `toml` language extension point, Monarch grammar, and
 * language configuration on `registry`.
 */
export function registerTomlLanguage(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
): EditorDisposable {
  registry.register({
    id: "toml",
    extensions: [".toml"],
    aliases: ["TOML", "toml"],
    mimetypes: ["application/toml", "text/x-toml"],
  });
  const tokensDisp = registry.setMonarchTokensProvider(
    "toml",
    TOML_MONARCH_LANGUAGE,
  );
  const configDisp = registry.setLanguageConfiguration(
    "toml",
    TOML_LANGUAGE_CONFIGURATION,
  );

  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      tokensDisp.dispose();
      configDisp.dispose();
    },
  };
}

/**
 * Registers built-in pure TypeScript TOML language providers on `registry` and
 * returns a disposable handle supporting live diagnostics attachment.
 */
export function registerTomlLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: TomlLanguageFeaturesOptions = {},
): TomlLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "toml-service";
  const disposables: EditorDisposable[] = [];

  disposables.push(
    registry.registerDocumentSymbolProvider("toml", {
      provideDocumentSymbols(model) {
        return analyzeTomlInternal(model.getValue()).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerFoldingRangeProvider("toml", {
      provideFoldingRanges(model) {
        return analyzeTomlInternal(model.getValue()).foldingRanges;
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("toml", {
      provideHover(model, position: IPosition) {
        const analysis = analyzeTomlInternal(model.getValue());
        const tableHit = analysis.tableRecords.find(
          (t) =>
            t.lineNumber === position.lineNumber &&
            position.column >= t.startColumn &&
            position.column <= t.endColumn,
        );
        if (tableHit) {
          const label = tableHit.isArray
            ? `[[${tableHit.name}]]`
            : `[${tableHit.name}]`;
          return {
            range: new Range(
              tableHit.lineNumber,
              tableHit.startColumn,
              tableHit.lineNumber,
              tableHit.endColumn,
            ),
            contents: [{ value: `TOML table \`${label}\`` }],
          };
        }

        const keyHit = analysis.keyRecords.find(
          (k) =>
            k.lineNumber === position.lineNumber &&
            position.column >= k.startColumn &&
            position.column <= k.endColumn,
        );
        if (!keyHit) return null;
        return {
          range: new Range(
            keyHit.lineNumber,
            keyHit.startColumn,
            keyHit.lineNumber,
            keyHit.endColumn,
          ),
          contents: [
            { value: `TOML key \`${keyHit.fullPath}\` = \`${keyHit.value}\`` },
          ],
        };
      },
    }),
  );

  disposables.push(
    registry.registerDocumentHighlightProvider("toml", {
      provideDocumentHighlights(
        model,
        position: IPosition,
      ): DocumentHighlight[] {
        const analysis = analyzeTomlInternal(model.getValue());
        const keyHit = analysis.keyRecords.find(
          (k) =>
            k.lineNumber === position.lineNumber &&
            position.column >= k.startColumn &&
            position.column <= k.endColumn,
        );
        if (!keyHit) return [];
        return analysis.keyRecords
          .filter((k) => k.key === keyHit.key)
          .map((k) => ({
            range: new Range(
              k.lineNumber,
              k.startColumn,
              k.lineNumber,
              k.endColumn,
            ),
            kind: DocumentHighlightKind.Text,
          }));
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("toml", {
      triggerCharacters: ["=", "[", "."],
      provideCompletionItems(model, position: IPosition) {
        const analysis = analyzeTomlInternal(model.getValue());
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);
        const suggestions: CompletionItem[] = [];

        const syntax = analysis.syntax[position.lineNumber - 1];
        const equals = syntax?.equals;
        const rhsMatch =
          equals && equals.end <= before.length
            ? /^\s*([A-Za-z]*)$/.exec(before.slice(equals.end))
            : null;
        if (rhsMatch) {
          const prefix = rhsMatch[1].toLowerCase();
          const start = position.column - 1 - prefix.length;
          const token = syntax?.tokens.find(
            (value) => value.kind === "bare" && value.start === start,
          );
          const range = new Range(
            position.lineNumber,
            start + 1,
            position.lineNumber,
            token ? token.end + 1 : position.column,
          );
          for (const lit of ["true", "false"]) {
            if (prefix.length === 0 || lit.startsWith(prefix)) {
              suggestions.push({
                label: lit,
                kind: CompletionItemKind.Keyword,
                detail: "TOML boolean",
                insertText: lit,
                range,
              });
            }
          }
          return { suggestions };
        }

        const range = new Range(
          position.lineNumber,
          position.column,
          position.lineNumber,
          position.column,
        );
        const seen = new Set<string>();
        for (const k of analysis.keyRecords) {
          if (seen.has(k.key)) continue;
          seen.add(k.key);
          suggestions.push({
            label: k.key,
            kind: CompletionItemKind.Property,
            detail: k.fullPath,
            insertText: k.key,
            range,
          });
        }
        return { suggestions };
      },
    }),
  );

  disposables.push(
    registry.registerDocumentFormattingEditProvider("toml", {
      provideDocumentFormattingEdits(model): TextEdit[] {
        const original = model.getValue();
        const formatted = formatTomlText(original);
        if (formatted === original) return [];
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

  const attachedModels = new Map<
    ITextModel,
    { refs: number; dispose(): void }
  >();
  let disposed = false;

  return {
    attachModel(model: ITextModel): EditorDisposable {
      if (disposed || model.isDisposed()) return { dispose() {} };
      let shared = attachedModels.get(model);
      if (shared) {
        shared.refs++;
      } else {
        let publishing = false;
        const refresh = (): void => {
          if (model.getLanguageId() === "toml") {
            publishing = true;
            const { diagnostics } = analyzeTomlInternal(model.getValue());
            markerService.setModelMarkers(model, owner, diagnostics);
          } else if (publishing) {
            publishing = false;
            markerService.setModelMarkers(model, owner, []);
          }
        };
        const changeSub = model.onDidChangeContent(refresh);
        const languageSub = model.onDidChangeLanguage(refresh);
        const disposeSub = model.onWillDispose(() =>
          attachedModels.get(model)?.dispose(),
        );
        shared = {
          refs: 1,
          dispose(): void {
            attachedModels.delete(model);
            changeSub.dispose();
            languageSub.dispose();
            disposeSub.dispose();
            if (publishing) markerService.setModelMarkers(model, owner, []);
          },
        };
        attachedModels.set(model, shared);
        refresh();
      }
      const attachment = shared;
      let released = false;
      return {
        dispose(): void {
          if (released || attachedModels.get(model) !== attachment) return;
          released = true;
          if (--attachment.refs === 0) attachment.dispose();
        },
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const attachment of attachedModels.values()) attachment.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
