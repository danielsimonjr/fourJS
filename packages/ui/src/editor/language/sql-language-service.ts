/**
 * Pure TypeScript built-in SQL language registration and language service for
 * `@fourjs/ui/editor`: Monarch grammar, language configuration, syntax and
 * safety diagnostics (unclosed strings/comments, unbalanced parentheses,
 * duplicate CREATE TABLE/VIEW, DELETE/UPDATE without WHERE), table/view
 * outline symbols, folding ranges, keyword-uppercasing formatter, hover docs,
 * and completions.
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
import { createLiveDiagnostics } from "./live-diagnostics.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { IMonarchLanguage } from "./monarch-tokenizer.js";
import {
  CompletionItemKind,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
} from "./provider-types.js";

/** Monarch syntax grammar for ANSI SQL queries and DDL scripts. */
export const SQL_MONARCH_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  ignoreCase: true,
  tokenizer: {
    root: [
      [/--.*$/, "comment"],
      [/\/\*/, "comment", "@comment"],
      [/'(?:''|[^'])*'/, "string"],
      [/"(?:""|[^"])*"/, "identifier"],
      [
        /\b(?:SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|HAVING|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|VIEW|INDEX|AS|AND|OR|NOT|NULL|IS|IN|EXISTS|DISTINCT|CASE|WHEN|THEN|ELSE|END|PRIMARY|KEY|FOREIGN|REFERENCES|UNIQUE|DEFAULT|CHECK)\b/i,
        "keyword",
      ],
      [/\b\d+(?:\.\d+)?\b/, "number"],
      [/[(),;.]/, "delimiter"],
    ],
    comment: [
      [/[^/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],
  },
};

/** Language configuration for SQL documents. */
export const SQL_LANGUAGE_CONFIGURATION: LanguageConfiguration = {
  comments: {
    lineComment: "--",
    blockComment: ["/*", "*/"],
  },
  brackets: [["(", ")"]],
  autoClosingPairs: [
    { open: "(", close: ")" },
    { open: "'", close: "'" },
    { open: '"', close: '"' },
  ],
};

/** Declared SQL table, view, or index extracted by {@link analyzeSqlText}. */
export interface SqlSchemaObject {
  readonly kind: "TABLE" | "VIEW" | "INDEX";
  readonly name: string;
  readonly startLine: number;
  readonly endLine: number;
}

/** Structural analysis result returned by {@link analyzeSqlText}. */
export interface SqlAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly objects: SqlSchemaObject[];
}

/** Options accepted by {@link registerSqlLanguageFeatures}. */
export interface SqlLanguageFeaturesOptions {
  readonly markerService?: MarkerService;
  readonly owner?: string;
  readonly languageIds?: readonly string[];
}

/** Disposable handle returned by {@link registerSqlLanguageFeatures}. */
export interface SqlLanguageFeaturesHandle extends EditorDisposable {
  attachModel(model: ITextModel): EditorDisposable;
}

const SQL_KEYWORD_DOCS: Readonly<Record<string, string>> = {
  SELECT: "Retrieve rows from one or more tables or views.",
  FROM: "Specify the source table(s) or subquery.",
  WHERE: "Filter rows matching a boolean predicate.",
  JOIN: "Combine rows from two tables based on a related column.",
  INSERT: "Insert new rows into a table.",
  UPDATE: "Modify existing rows in a table.",
  DELETE: "Remove rows from a table.",
  CREATE: "Create a new database object (TABLE, VIEW, INDEX).",
  ALTER: "Modify the definition of an existing database object.",
  DROP: "Delete an existing database object.",
  GROUP: "Group rows sharing common column values for aggregation.",
  ORDER: "Sort the query result set.",
  HAVING: "Filter grouped rows after aggregation.",
  LIMIT: "Cap the number of returned rows.",
  VALUES: "Specify literal row values for an INSERT statement.",
  SET: "Assign new column values in an UPDATE statement.",
  INTO: "Target table for INSERT.",
  TABLE: "Relational table definition.",
  VIEW: "Virtual table defined by a stored query.",
  INDEX: "Index accelerating lookups on table columns.",
  AND: "Logical conjunction.",
  OR: "Logical disjunction.",
  NOT: "Logical negation.",
  AS: "Assign an alias to a column, table, or CTE.",
};

const FORMAT_KEYWORDS = new Set<string>([
  ...Object.keys(SQL_KEYWORD_DOCS),
  "BY",
  "ON",
  "IN",
  "IS",
  "NULL",
  "LEFT",
  "RIGHT",
  "INNER",
  "OUTER",
  "DISTINCT",
  "PRIMARY",
  "KEY",
  "FOREIGN",
  "REFERENCES",
  "UNIQUE",
  "DEFAULT",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "OFFSET",
  "EXISTS",
]);

/** Registers the built-in `"sql"` language, grammar, and configuration on `registry`. */
export function registerSqlLanguage(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
): EditorDisposable {
  registry.register({
    id: "sql",
    extensions: [".sql"],
    aliases: ["SQL", "sql"],
    mimetypes: ["application/sql", "text/x-sql"],
  });
  const disposables: EditorDisposable[] = [
    registry.setLanguageConfiguration("sql", SQL_LANGUAGE_CONFIGURATION),
    registry.setMonarchTokensProvider("sql", SQL_MONARCH_LANGUAGE),
  ];
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}

interface SqlSpan {
  readonly kind:
    "code" | "string" | "identifier" | "line-comment" | "block-comment";
  readonly start: number;
  readonly end: number;
  readonly closed: boolean;
}

/** Offset after the quote that closes the one at `open`, or -1. */
function quoteEnd(text: string, open: number, escapes = false): number {
  const quote = text[open] === "[" ? "]" : text[open];
  for (let i = open + 1; i < text.length; i++) {
    if (escapes && text[i] === "\\") {
      i++;
    } else if (text[i] === quote) {
      if (text[i + 1] !== quote) return i + 1;
      i++;
    }
  }
  return -1;
}

function blockCommentEnd(text: string, from: number): number {
  const delimiters = /\/\*|\*\//g;
  delimiters.lastIndex = from;
  let depth = 1;
  for (
    let token = delimiters.exec(text);
    token;
    token = delimiters.exec(text)
  ) {
    depth += token[0] === "/*" ? 1 : -1;
    if (depth === 0) return delimiters.lastIndex;
  }
  return -1;
}

/** Whether the outermost bracket at `at` starts an array or a subscript, not an identifier. */
function opensArray(
  text: string,
  at: number,
  spans: readonly SqlSpan[],
): boolean {
  let end = at;
  // Comments and spaces can stand between the word and its bracket.
  for (let i = spans.length - 1; ; i--) {
    const span = spans[i];
    if (span?.kind === "code") continue;
    // A comment keeps the spaces at its end, so the scan stops there.
    const floor = span?.end ?? 0;
    while (end > floor && /\s/.test(text[end - 1])) end--;
    if (end > floor || !span?.kind.endsWith("comment")) break;
    end = span.start;
  }
  let start = end;
  while (start > 0 && /[\w$]/.test(text[start - 1])) start--;
  const word = text.slice(start, end).toUpperCase();
  if (word === "ARRAY") return true;
  if (end !== at) return false;
  if (word === "") return /[\])"]/.test(text[at - 1] ?? "");
  return !FORMAT_KEYWORDS.has(word);
}

/**
 * Splits `text` into code and the parts that are not code. An unclosed string
 * or identifier ends with its line. Block comments and dollar quotes extend to EOF.
 */
function scanSql(text: string): SqlSpan[] {
  const opener =
    /--|\/\*|(?<![\w$])[Ee]'|['"`]|[[\];]|(?<![\w$])\$(?:[A-Za-z_]\w*)?\$/g;
  const spans: SqlSpan[] = [];
  const lineEnd = (from: number) => {
    const length = text.slice(from).search(/\r?\n/);
    return length === -1 ? text.length : from + length;
  };
  const identifier = /\[[A-Za-z_][^\]\r\n]*\]/y;
  // Open array and subscript brackets. Each bracket inside them is an array.
  let arrays = 0;
  let pos = 0;
  for (let m = opener.exec(text); m; m = opener.exec(text)) {
    const open = m[0];
    const start = m.index;
    if (open === ";") {
      arrays = 0;
      continue;
    }
    if (open === "]") {
      arrays = Math.max(0, arrays - 1);
      continue;
    }
    if (open === "[") {
      if (arrays > 0 || opensArray(text, start, spans)) {
        arrays++;
        continue;
      }
      identifier.lastIndex = start;
      if (!identifier.test(text)) continue;
    }
    let kind: SqlSpan["kind"] = "string";
    let end: number;
    const dollarQuote = open.startsWith("$");
    if (open === "--") {
      kind = "line-comment";
      end = lineEnd(start);
    } else if (open === "/*") {
      kind = "block-comment";
      end = blockCommentEnd(text, start + 2);
    } else if (dollarQuote) {
      const close = text.indexOf(open, opener.lastIndex);
      end = close === -1 ? -1 : close + open.length;
    } else {
      const escapes = open.length === 2;
      if (open !== "'" && !escapes) kind = "identifier";
      end = quoteEnd(text, start + (escapes ? 1 : 0), escapes);
    }
    const closed = end !== -1;
    if (!closed)
      end =
        dollarQuote || kind === "block-comment" ? text.length : lineEnd(start);
    if (start > pos)
      spans.push({ kind: "code", start: pos, end: start, closed });
    spans.push({ kind, start, end, closed });
    pos = end;
    opener.lastIndex = end;
  }
  if (pos < text.length) {
    spans.push({ kind: "code", start: pos, end: text.length, closed: true });
  }
  return spans;
}

/** Text of a quoted identifier without its quotes. */
function unquoteIdentifier(part: string, closed: boolean): string {
  const quote = part[0] === "[" ? "]" : part[0];
  const inner = part.slice(1, closed ? -1 : undefined);
  return inner.replaceAll(quote + quote, quote);
}

/** Whether the statement has a WHERE outside every pair of parentheses. */
function hasOuterWhere(statement: string): boolean {
  let depth = 0;
  for (const [token] of statement.matchAll(/[()]|\bWHERE\b/gi)) {
    if (token === "(") depth++;
    else if (token === ")") depth--;
    else if (depth === 0) return true;
  }
  return false;
}

/** Skips the CTE list using the same masked text as the statement analyzer. */
function mainStatement(statement: string): string {
  if (!/^WITH\b/i.test(statement)) return statement;
  let depth = 0;
  let cteBody = false;
  let afterCte = false;
  for (const token of statement.matchAll(/"\d+"|[A-Za-z_][\w$]*|[(),]/g)) {
    const word = token[0].toUpperCase();
    if (word === "(") {
      depth++;
    } else if (word === ")") {
      depth--;
      if (depth === 0 && cteBody) {
        cteBody = false;
        afterCte = true;
      }
    } else if (depth === 0) {
      if (word === "AS") cteBody = true;
      else if (word === ",") afterCte = false;
      else if (
        afterCte &&
        (word === "DELETE" ||
          word === "UPDATE" ||
          word === "SELECT" ||
          word === "INSERT" ||
          word === "MERGE" ||
          word === "VALUES")
      ) {
        return statement.slice(token.index);
      }
    }
  }
  return statement;
}

interface SqlIdentifier {
  readonly name: string;
  readonly raw: string;
  readonly normalized: string;
}

/** Analyzes SQL source text for schema objects, folds, and syntax/safety diagnostics. */
export function analyzeSqlText(text: string): SqlAnalysisResult {
  return analyzeSqlDocument(text);
}

function analyzeSqlDocument(
  text: string,
  insertNames?: Map<SqlSchemaObject, string>,
): SqlAnalysisResult {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const symbols: DocumentSymbol[] = [];
  const foldingRanges: FoldingRange[] = [];
  const objects: SqlSchemaObject[] = [];
  const seenObjects = new Map<string, number>();

  const commentLines: number[] = [];
  // Statement analysis sees a quoted identifier as its index in this list, so
  // that a name such as "where" or "(" is not read as syntax.
  const quotedNames: SqlIdentifier[] = [];
  let masked = "";
  let lineNumber = 1;
  for (const { kind, start, end, closed } of scanSql(text)) {
    const part = text.slice(start, end);
    const endLine = lineNumber + part.split("\n").length - 1;
    if (kind === "code") masked += part;
    else if (kind === "identifier") {
      masked += `"${quotedNames.length}"${part.replace(/[^\r\n]/g, "")}`;
      const name = unquoteIdentifier(part, closed);
      quotedNames.push({
        name,
        raw: part,
        normalized: part[0] === '"' ? name : name.toLowerCase(),
      });
    } else masked += part.replace(/[^\r\n]/g, " ");

    if (kind === "line-comment") {
      const lineStart = text.lastIndexOf("\n", start) + 1;
      if (text.slice(lineStart, start).trim() === "") {
        commentLines.push(lineNumber);
      }
    } else if (kind === "block-comment" && closed && endLine > lineNumber) {
      foldingRanges.push({
        start: lineNumber,
        end: endLine,
        kind: FoldingRangeKind.Comment,
      });
    }
    if (!closed && kind !== "code") {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message:
          kind === "block-comment"
            ? `Unclosed block comment starting on line ${lineNumber}.`
            : kind === "string"
              ? "Unterminated string literal."
              : "Unterminated quoted identifier.",
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: lines[lineNumber - 1].length + 1,
      });
    }
    lineNumber = endLine;
  }
  for (let first = 0; first < commentLines.length;) {
    let last = first;
    while (commentLines[last + 1] === commentLines[last] + 1) last++;
    if (last > first) {
      foldingRanges.push({
        start: commentLines[first],
        end: commentLines[last],
        kind: FoldingRangeKind.Comment,
      });
    }
    first = last + 1;
  }
  const strippedLines = masked.split(/\r?\n/);

  // Split stripped lines into semicolon-delimited statements tracking line spans.
  let stmtText = "";
  let stmtStartLine = 0;

  const analyzeStatement = (
    sqlStmt: string,
    startLine: number,
    endLine: number,
  ) => {
    const clean = sqlStmt.trim();
    if (clean.length === 0) return;

    let parenDepth = 0;
    let unbalanced = false;
    for (const ch of clean) {
      if (ch === "(") parenDepth++;
      else if (ch === ")") {
        parenDepth--;
        if (parenDepth < 0) unbalanced = true;
      }
    }
    if (unbalanced || parenDepth !== 0) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Unbalanced parenthesis in SQL statement.",
        startLineNumber: startLine,
        startColumn: 1,
        endLineNumber: endLine,
        endColumn: (lines[endLine - 1]?.length ?? 0) + 1,
      });
    }

    if (endLine > startLine) {
      foldingRanges.push({
        start: startLine,
        end: endLine,
        kind: FoldingRangeKind.Region,
      });
    }

    const createMatch =
      /^CREATE\s+(?:TEMP(?:ORARY)?\s+)?(?:UNIQUE\s+)?(TABLE|VIEW|INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:"\d+"|[A-Za-z_]\w*)(?:\s*\.\s*(?:"\d+"|[A-Za-z_]\w*))*)/i.exec(
        clean,
      );
    if (createMatch) {
      const kind = createMatch[1].toUpperCase() as "TABLE" | "VIEW" | "INDEX";
      const components = Array.from(
        createMatch[2].matchAll(/"\d+"|[A-Za-z_]\w*/g),
        ([raw]) =>
          raw[0] === '"'
            ? quotedNames[Number(raw.slice(1, -1))]
            : { name: raw, raw, normalized: raw.toLowerCase() },
      );
      const name = components.map((part) => part.name).join(".");
      const key = JSON.stringify([
        kind,
        ...components.map((part) => part.normalized),
      ]);
      const prev = seenObjects.get(key);
      if (prev !== undefined) {
        diagnostics.push({
          severity: MarkerSeverity.Warning,
          message: `Duplicate CREATE ${kind} '${name}' (first defined on line ${prev}).`,
          startLineNumber: startLine,
          startColumn: 1,
          endLineNumber: startLine,
          endColumn: (lines[startLine - 1]?.length ?? 0) + 1,
        });
      } else {
        seenObjects.set(key, startLine);
      }
      const obj: SqlSchemaObject = { kind, name, startLine, endLine };
      objects.push(obj);
      insertNames?.set(obj, components.map((part) => part.raw).join("."));
      symbols.push({
        name,
        detail: kind,
        kind:
          kind === "TABLE"
            ? SymbolKind.Class
            : kind === "VIEW"
              ? SymbolKind.Interface
              : SymbolKind.Key,
        range: new Range(
          startLine,
          1,
          endLine,
          (lines[endLine - 1]?.length ?? 0) + 1,
        ),
        selectionRange: new Range(
          startLine,
          1,
          startLine,
          (lines[startLine - 1]?.length ?? 0) + 1,
        ),
      });
    }

    const main = mainStatement(clean);
    if (/^DELETE\s+FROM\b/i.test(main) && !hasOuterWhere(main)) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: "DELETE without WHERE clause modifies all rows.",
        startLineNumber: startLine,
        startColumn: 1,
        endLineNumber: endLine,
        endColumn: (lines[endLine - 1]?.length ?? 0) + 1,
      });
    }
    if (/^UPDATE\b/i.test(main) && !hasOuterWhere(main)) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: "UPDATE without WHERE clause modifies all rows.",
        startLineNumber: startLine,
        startColumn: 1,
        endLineNumber: endLine,
        endColumn: (lines[endLine - 1]?.length ?? 0) + 1,
      });
    }
  };

  for (let i = 0; i < strippedLines.length; i++) {
    const lineNumber = i + 1;
    const part = strippedLines[i];
    if (stmtStartLine === 0 && part.trim().length > 0) {
      stmtStartLine = lineNumber;
    }
    let idx = 0;
    while (idx < part.length) {
      const semi = part.indexOf(";", idx);
      if (semi === -1) {
        stmtText += part.slice(idx) + "\n";
        break;
      }
      stmtText += part.slice(idx, semi);
      analyzeStatement(stmtText, stmtStartLine || lineNumber, lineNumber);
      stmtText = "";
      stmtStartLine = 0;
      idx = semi + 1;
      if (part.slice(idx).trim().length > 0) {
        stmtStartLine = lineNumber;
      }
    }
  }
  if (stmtText.trim().length > 0) {
    analyzeStatement(stmtText, stmtStartLine || 1, lines.length);
  }

  return { diagnostics, symbols, foldingRanges, objects };
}

/**
 * Formats SQL text by trimming trailing whitespace and uppercasing SQL keywords.
 * Strings, quoted identifiers, comments, bind parameters, the line ending and a
 * final newline are preserved.
 */
export function formatSqlText(text: string): string {
  let out = "";
  for (const { kind, start, end, closed } of scanSql(text)) {
    const part = text.slice(start, end);
    if (kind === "line-comment") out += part.trimEnd();
    else if (kind !== "code") {
      out += part;
      if (!closed && end === text.length) return out;
    } else {
      out += part
        .replace(/(?<![\w.:@$])[A-Za-z_]\w*/g, (word) => {
          const upper = word.toUpperCase();
          return FORMAT_KEYWORDS.has(upper) ? upper : word;
        })
        .replace(
          /[^\S\r\n]+(\r?\n)?/g,
          (space: string, newline?: string) => newline ?? space,
        );
    }
  }
  const body = out.trimEnd();
  const hasFinalNewline = text.slice(text.trimEnd().length).includes("\n");
  if (body === "" || !hasFinalNewline) return body;
  return body + (text.includes("\r\n") ? "\r\n" : "\n");
}

function sqlWordAt(
  line: string,
  column: number,
): {
  readonly word: string;
  readonly start: number;
  readonly end: number;
} | null {
  const idx = Math.max(0, Math.min(line.length, column - 1));
  let start = idx;
  let end = idx;
  while (start > 0 && /[A-Za-z0-9_]/.test(line[start - 1])) start--;
  while (end < line.length && /[A-Za-z0-9_]/.test(line[end])) end++;
  if (start === end) return null;
  return { word: line.slice(start, end), start: start + 1, end: end + 1 };
}

/** Registers SQL symbols, folds, hover, completions, formatting, and live diagnostics. */
export function registerSqlLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: SqlLanguageFeaturesOptions = {},
): SqlLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "sql-service";
  const languageIds = options.languageIds ?? ["sql"];
  const disposables: EditorDisposable[] = [];

  for (const languageId of languageIds) {
    disposables.push(
      registry.registerDocumentSymbolProvider(languageId, {
        provideDocumentSymbols(model) {
          return analyzeSqlText(model.getValue()).symbols;
        },
      }),
    );
    disposables.push(
      registry.registerFoldingRangeProvider(languageId, {
        provideFoldingRanges(model) {
          return analyzeSqlText(model.getValue()).foldingRanges;
        },
      }),
    );
    disposables.push(
      registry.registerHoverProvider(languageId, {
        provideHover(model, position: IPosition) {
          const line = model.getLineContent(position.lineNumber);
          const hit = sqlWordAt(line, position.column);
          if (!hit) return null;
          const range = new Range(
            position.lineNumber,
            hit.start,
            position.lineNumber,
            hit.end,
          );
          const upper = hit.word.toUpperCase();
          if (Object.hasOwn(SQL_KEYWORD_DOCS, upper)) {
            return {
              range,
              contents: [
                { value: `SQL \`${upper}\`: ${SQL_KEYWORD_DOCS[upper]}` },
              ],
            };
          }
          const analysis = analyzeSqlText(model.getValue());
          const obj = analysis.objects.find(
            (o) => o.name.toLowerCase() === hit.word.toLowerCase(),
          );
          if (obj) {
            return {
              range,
              contents: [
                {
                  value: `SQL ${obj.kind} \`${obj.name}\` (line ${obj.startLine})`,
                },
              ],
            };
          }
          return null;
        },
      }),
    );
    disposables.push(
      registry.registerCompletionItemProvider(languageId, {
        provideCompletionItems(model, position: IPosition) {
          const insertNames = new Map<SqlSchemaObject, string>();
          analyzeSqlDocument(model.getValue(), insertNames);
          const line = model.getLineContent(position.lineNumber);
          const before = line.slice(0, position.column - 1);
          const m = /([A-Za-z0-9_]*)$/.exec(before);
          const len = m ? m[1].length : 0;
          const range = new Range(
            position.lineNumber,
            position.column - len,
            position.lineNumber,
            position.column,
          );
          const suggestions: CompletionItem[] = [];
          const seen = new Set<string>();
          for (const [kw, doc] of Object.entries(SQL_KEYWORD_DOCS)) {
            seen.add(kw);
            suggestions.push({
              label: kw,
              kind: CompletionItemKind.Keyword,
              detail: doc,
              insertText: kw,
              range,
            });
          }
          for (const [obj, insertText] of insertNames) {
            if (seen.has(insertText)) continue;
            seen.add(insertText);
            suggestions.push({
              label: obj.name,
              kind: CompletionItemKind.Class,
              detail: `${obj.kind} (line ${obj.startLine})`,
              insertText,
              range,
            });
          }
          return { suggestions };
        },
      }),
    );
    disposables.push(
      registry.registerDocumentFormattingEditProvider(languageId, {
        provideDocumentFormattingEdits(model): TextEdit[] {
          const original = model.getValue();
          const formatted = formatSqlText(original);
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
  }

  const diagnostics = createLiveDiagnostics({
    markerService,
    owner,
    languageIds,
    analyze: (model) => analyzeSqlText(model.getValue()).diagnostics,
  });
  return {
    attachModel: diagnostics.attachModel,
    dispose() {
      diagnostics.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
