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
}

function stripTomlComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (quote === '"' && ch === "\\") {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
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

function findAssignmentEquals(line: string): number {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (quote === '"' && ch === "\\") {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#") return -1;
    if (ch === "=") return i;
  }
  return -1;
}

function analyzeTomlInternal(text: string): InternalTomlAnalysis {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const rootSymbols: MutableTomlSymbol[] = [];
  const tables: string[] = [];
  const definedTables = new Set<string>();
  const keyRecords: TomlKeyRecord[] = [];
  const tableRecords: TomlTableRecord[] = [];

  let activeTable: TomlTableRecord | null = null;
  let activeKeys = new Set<string>();
  let multiString: { delim: '"""' | "'''"; startLine: number } | null = null;
  const bracketStack: { ch: string; lineNumber: number; column: number }[] = [];
  let depthOverflowReported = false;
  let commentRunStart = -1;
  let commentRunEnd = -1;

  const flushCommentRun = (): void => {
    if (commentRunStart > 0 && commentRunEnd > commentRunStart) {
      foldingRanges.push({
        start: commentRunStart,
        end: commentRunEnd,
        kind: FoldingRangeKind.Comment,
      });
    }
    commentRunStart = -1;
    commentRunEnd = -1;
  };

  const closeActiveTable = (endLine: number): void => {
    if (!activeTable) return;
    const clampedEnd = Math.max(activeTable.lineNumber, endLine);
    const endCol = (lines[clampedEnd - 1]?.length ?? 0) + 1;
    activeTable.symbol.range = new Range(
      activeTable.lineNumber,
      1,
      clampedEnd,
      endCol,
    );
    if (activeTable.children.length > 0) {
      activeTable.symbol.children = activeTable.children;
    }
    if (clampedEnd > activeTable.lineNumber) {
      foldingRanges.push({
        start: activeTable.lineNumber,
        end: clampedEnd,
        kind: FoldingRangeKind.Region,
      });
    }
    activeTable = null;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const line = lines[idx];
    const trimmed = line.trim();

    if (multiString) {
      const closeIdx = line.indexOf(multiString.delim);
      if (closeIdx >= 0) {
        if (lineNumber > multiString.startLine) {
          foldingRanges.push({
            start: multiString.startLine,
            end: lineNumber,
            kind: FoldingRangeKind.Region,
          });
        }
        multiString = null;
      }
      continue;
    }

    if (trimmed.length === 0) {
      flushCommentRun();
      continue;
    }

    if (trimmed.startsWith("#")) {
      if (commentRunStart < 0) commentRunStart = lineNumber;
      commentRunEnd = lineNumber;
      continue;
    }
    flushCommentRun();

    const codeOnly = stripTomlComment(line);
    const codeTrimmed = codeOnly.trim();

    // Table header `[table]` or array-of-tables `[[table]]` when not inside an inline array.
    if (bracketStack.length === 0 && codeTrimmed.startsWith("[")) {
      const isArray = codeTrimmed.startsWith("[[");
      const closeDelim = isArray ? "]]" : "]";
      const openLen = isArray ? 2 : 1;
      if (!codeTrimmed.endsWith(closeDelim)) {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: `Unclosed table header (missing "${closeDelim}").`,
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: line.length + 1,
          source: "toml",
        });
        continue;
      }
      const headerName = codeTrimmed
        .slice(openLen, codeTrimmed.length - closeDelim.length)
        .trim();
      if (headerName.length === 0) {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: "Empty table header is not allowed.",
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: line.length + 1,
          source: "toml",
        });
        continue;
      }

      closeActiveTable(lineNumber - 1);
      if (!isArray && definedTables.has(headerName)) {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: `Duplicate table "[${headerName}]".`,
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: line.length + 1,
          source: "toml",
        });
      } else if (!isArray) {
        definedTables.add(headerName);
      }

      tables.push(headerName);
      activeKeys = new Set<string>();
      const startCol = line.indexOf("[") + 1;
      const endCol = startCol + codeTrimmed.length;
      const children: MutableTomlSymbol[] = [];
      const symbol: MutableTomlSymbol = {
        name: headerName,
        detail: isArray ? "[[table]]" : "[table]",
        kind: isArray ? SymbolKind.Array : SymbolKind.Namespace,
        range: new Range(lineNumber, 1, lineNumber, line.length + 1),
        selectionRange: new Range(lineNumber, startCol, lineNumber, endCol),
      };
      rootSymbols.push(symbol);
      activeTable = {
        name: headerName,
        isArray,
        lineNumber,
        startColumn: startCol,
        endColumn: endCol,
        symbol,
        children,
      };
      tableRecords.push(activeTable);
      continue;
    }

    let scanStart = 0;
    if (bracketStack.length === 0) {
      const eqIdx = findAssignmentEquals(codeOnly);
      if (eqIdx < 0) {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: "Expected '=' in TOML key-value assignment.",
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: line.length + 1,
          source: "toml",
        });
        continue;
      }

      const rawKey = codeOnly.slice(0, eqIdx).trim();
      const cleanKey = rawKey.replace(/^["']|["']$/g, "");
      const valueText = codeOnly.slice(eqIdx + 1).trim();
      const keyColStart = line.indexOf(rawKey) + 1;
      const keyColEnd = keyColStart + rawKey.length;
      const fullPath = activeTable
        ? `${activeTable.name}.${cleanKey}`
        : cleanKey;

      if (activeKeys.has(cleanKey)) {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: `Duplicate key "${cleanKey}".`,
          startLineNumber: lineNumber,
          startColumn: keyColStart,
          endLineNumber: lineNumber,
          endColumn: keyColEnd,
          source: "toml",
        });
      } else {
        activeKeys.add(cleanKey);
      }

      keyRecords.push({
        key: cleanKey,
        fullPath,
        value: valueText,
        lineNumber,
        startColumn: keyColStart,
        endColumn: keyColEnd,
      });

      const sym: MutableTomlSymbol = {
        name: cleanKey,
        detail: valueText,
        kind: inferTomlValueKind(valueText),
        range: new Range(lineNumber, 1, lineNumber, line.length + 1),
        selectionRange: new Range(
          lineNumber,
          keyColStart,
          lineNumber,
          keyColEnd,
        ),
      };
      if (activeTable) {
        activeTable.children.push(sym);
      } else {
        rootSymbols.push(sym);
      }
      scanStart = eqIdx + 1;
    }

    // Scan value expression for strings and inline array/table brackets.
    let openQuote: { ch: string; startCol: number } | null = null;
    for (let i = scanStart; i < line.length; i++) {
      const ch = line[i];
      if (openQuote) {
        if (openQuote.ch === '"' && ch === "\\") {
          i++;
        } else if (ch === openQuote.ch) {
          openQuote = null;
        }
        continue;
      }
      if (ch === "#") break;
      if (
        (ch === '"' || ch === "'") &&
        line[i + 1] === ch &&
        line[i + 2] === ch
      ) {
        const delim: '"""' | "'''" = ch === '"' ? '"""' : "'''";
        const closeInLine = line.indexOf(delim, i + 3);
        if (closeInLine >= 0) {
          i = closeInLine + 2;
        } else {
          multiString = { delim, startLine: lineNumber };
          break;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        openQuote = { ch, startCol: i + 1 };
        continue;
      }
      if (ch === "[" || ch === "{") {
        if (bracketStack.length >= MAX_TOML_NESTING_DEPTH) {
          if (!depthOverflowReported) {
            depthOverflowReported = true;
            diagnostics.push({
              severity: MarkerSeverity.Error,
              message: `Maximum nesting depth (${MAX_TOML_NESTING_DEPTH}) exceeded.`,
              startLineNumber: lineNumber,
              startColumn: i + 1,
              endLineNumber: lineNumber,
              endColumn: i + 2,
              source: "toml",
            });
          }
        } else {
          bracketStack.push({ ch, lineNumber, column: i + 1 });
        }
      } else if (ch === "]" || ch === "}") {
        const top = bracketStack.pop();
        if (!top || MATCHING_CLOSE[top.ch] !== ch) {
          diagnostics.push({
            severity: MarkerSeverity.Error,
            message: `Unmatched closing "${ch}".`,
            startLineNumber: lineNumber,
            startColumn: i + 1,
            endLineNumber: lineNumber,
            endColumn: i + 2,
            source: "toml",
          });
        } else if (lineNumber > top.lineNumber) {
          foldingRanges.push({
            start: top.lineNumber,
            end: lineNumber,
            kind: FoldingRangeKind.Region,
          });
        }
      }
    }

    if (openQuote) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Unclosed string literal.",
        startLineNumber: lineNumber,
        startColumn: openQuote.startCol,
        endLineNumber: lineNumber,
        endColumn: line.length + 1,
        source: "toml",
      });
    }
  }

  flushCommentRun();
  closeActiveTable(lines.length);

  if (multiString) {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: "Unclosed string literal.",
      startLineNumber: multiString.startLine,
      startColumn: 1,
      endLineNumber: multiString.startLine,
      endColumn: (lines[multiString.startLine - 1]?.length ?? 0) + 1,
      source: "toml",
    });
  }

  for (const unclosed of bracketStack) {
    const closer = MATCHING_CLOSE[unclosed.ch] ?? "";
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: `Unmatched "${unclosed.ch}" (missing closing "${closer}").`,
      startLineNumber: unclosed.lineNumber,
      startColumn: unclosed.column,
      endLineNumber: unclosed.lineNumber,
      endColumn: unclosed.column + 1,
      source: "toml",
    });
  }

  return {
    diagnostics,
    symbols: rootSymbols,
    foldingRanges,
    tables,
    keyRecords,
    tableRecords,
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
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let multiStringDelim: '"""' | "'''" | null = null;

  for (const rawLine of lines) {
    if (multiStringDelim !== null) {
      out.push(rawLine);
      if (rawLine.includes(multiStringDelim)) {
        multiStringDelim = null;
      }
      continue;
    }

    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      out.push("");
      continue;
    }
    if (trimmed.startsWith("#")) {
      out.push(rawLine.trimEnd());
      continue;
    }

    const arrayHeader = /^(\s*)\[\[\s*([^\]]+?)\s*\]\]\s*(#.*)?$/.exec(rawLine);
    if (arrayHeader) {
      const comment = arrayHeader[3] ? ` ${arrayHeader[3].trimEnd()}` : "";
      out.push(`${arrayHeader[1]}[[${arrayHeader[2]}]]${comment}`);
      continue;
    }

    const tableHeader = /^(\s*)\[\s*([^\]]+?)\s*\]\s*(#.*)?$/.exec(rawLine);
    if (tableHeader) {
      const comment = tableHeader[3] ? ` ${tableHeader[3].trimEnd()}` : "";
      out.push(`${tableHeader[1]}[${tableHeader[2]}]${comment}`);
      continue;
    }

    const eqIdx = findAssignmentEquals(rawLine);
    let formattedLine = rawLine.trimEnd();
    if (eqIdx > 0) {
      const leadMatch = /^(\s*)/.exec(rawLine);
      const lead = leadMatch ? leadMatch[1] : "";
      const lhs = rawLine.slice(lead.length, eqIdx).trim();
      const rhs = rawLine.slice(eqIdx + 1).trim();
      formattedLine = `${lead}${lhs} = ${rhs}`;
    }

    out.push(formattedLine);

    // Detect opening of an unclosed multi-line string on this line.
    for (const delim of ['"""', "'''"] as const) {
      const first = formattedLine.indexOf(delim);
      if (first >= 0 && formattedLine.indexOf(delim, first + 3) < 0) {
        multiStringDelim = delim;
        break;
      }
    }
  }

  return out.join("\n");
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

        const rhsMatch = /=\s*([A-Za-z]*)$/.exec(before);
        if (rhsMatch) {
          const prefix = rhsMatch[1].toLowerCase();
          const range = new Range(
            position.lineNumber,
            position.column - rhsMatch[1].length,
            position.lineNumber,
            position.column,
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

  const attachedHandles = new Set<EditorDisposable>();

  return {
    attachModel(model: ITextModel): EditorDisposable {
      const refresh = () => {
        const { diagnostics } = analyzeTomlInternal(model.getValue());
        markerService.setModelMarkers(model, owner, diagnostics);
      };
      refresh();
      const sub = model.onDidChangeContent(refresh);
      let released = false;
      const detach: EditorDisposable = {
        dispose() {
          if (released) return;
          released = true;
          sub.dispose();
          markerService.setModelMarkers(model, owner, []);
          attachedHandles.delete(detach);
        },
      };
      attachedHandles.add(detach);
      return detach;
    },
    dispose() {
      for (const h of Array.from(attachedHandles)) h.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
