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

/** Analyzes SQL source text for schema objects, folds, and syntax/safety diagnostics. */
export function analyzeSqlText(text: string): SqlAnalysisResult {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const symbols: DocumentSymbol[] = [];
  const foldingRanges: FoldingRange[] = [];
  const objects: SqlSchemaObject[] = [];
  const seenObjects = new Map<string, number>();

  let inBlockComment = false;
  let blockCommentStartLine = 0;
  let commentRunStart: number | null = null;
  let commentRunEnd = 0;

  const flushCommentRun = () => {
    if (commentRunStart !== null && commentRunEnd > commentRunStart) {
      foldingRanges.push({
        start: commentRunStart,
        end: commentRunEnd,
        kind: FoldingRangeKind.Comment,
      });
    }
    commentRunStart = null;
    commentRunEnd = 0;
  };

  // Strip comments/strings line by line while validating lexical state.
  const strippedLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!inBlockComment && trimmed.startsWith("--")) {
      if (commentRunStart === null) commentRunStart = lineNumber;
      commentRunEnd = lineNumber;
      strippedLines.push("");
      continue;
    }
    flushCommentRun();

    let out = "";
    let inString = false;
    for (let j = 0; j < raw.length; j++) {
      const ch = raw[j];
      const next = raw[j + 1];
      if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          if (lineNumber > blockCommentStartLine) {
            foldingRanges.push({
              start: blockCommentStartLine,
              end: lineNumber,
              kind: FoldingRangeKind.Comment,
            });
          }
          j++;
        }
        continue;
      }
      if (inString) {
        if (ch === "'") {
          if (next === "'") {
            j++;
          } else {
            inString = false;
          }
        }
        out += " ";
        continue;
      }
      if (ch === "-" && next === "-") {
        break;
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        blockCommentStartLine = lineNumber;
        j++;
        continue;
      }
      if (ch === "'") {
        inString = true;
        out += " ";
        continue;
      }
      out += ch;
    }
    if (inString) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Unterminated string literal.",
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: raw.length + 1,
      });
    }
    strippedLines.push(out);
  }
  flushCommentRun();

  if (inBlockComment) {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: `Unclosed block comment starting on line ${blockCommentStartLine}.`,
      startLineNumber: blockCommentStartLine,
      startColumn: 1,
      endLineNumber: blockCommentStartLine,
      endColumn: (lines[blockCommentStartLine - 1]?.length ?? 0) + 1,
    });
  }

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
      /^CREATE\s+(?:TEMP(?:ORARY)?\s+)?(?:UNIQUE\s+)?(TABLE|VIEW|INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([A-Za-z_][A-Za-z0-9_.]*)["`\]]?/i.exec(
        clean,
      );
    if (createMatch) {
      const kind = createMatch[1].toUpperCase() as "TABLE" | "VIEW" | "INDEX";
      const name = createMatch[2];
      const key = `${kind}:${name.toLowerCase()}`;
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

    if (/^DELETE\s+FROM\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: "DELETE without WHERE clause modifies all rows.",
        startLineNumber: startLine,
        startColumn: 1,
        endLineNumber: endLine,
        endColumn: (lines[endLine - 1]?.length ?? 0) + 1,
      });
    }
    if (/^UPDATE\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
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
 * Formats SQL text by trimming trailing whitespace and uppercasing SQL keywords
 * outside string literals and comments.
 */
export function formatSqlText(text: string): string {
  const lines = text.split(/\r?\n/);
  const outLines: string[] = [];
  let inBlockComment = false;

  for (const raw of lines) {
    let out = "";
    let inString = false;
    let i = 0;
    while (i < raw.length) {
      const ch = raw[i];
      const next = raw[i + 1];
      if (inBlockComment) {
        out += ch;
        if (ch === "*" && next === "/") {
          out += "/";
          inBlockComment = false;
          i += 2;
          continue;
        }
        i++;
        continue;
      }
      if (inString) {
        out += ch;
        if (ch === "'") {
          if (next === "'") {
            out += "'";
            i += 2;
            continue;
          }
          inString = false;
        }
        i++;
        continue;
      }
      if (ch === "-" && next === "-") {
        out += raw.slice(i);
        break;
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        out += "/*";
        i += 2;
        continue;
      }
      if (ch === "'") {
        inString = true;
        out += ch;
        i++;
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let end = i + 1;
        while (end < raw.length && /[A-Za-z0-9_]/.test(raw[end])) end++;
        const word = raw.slice(i, end);
        const upper = word.toUpperCase();
        out += FORMAT_KEYWORDS.has(upper) ? upper : word;
        i = end;
        continue;
      }
      out += ch;
      i++;
    }
    outLines.push(out.trimEnd());
  }

  while (outLines.length > 0 && outLines[outLines.length - 1] === "") {
    outLines.pop();
  }
  return outLines.join("\n");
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
          const analysis = analyzeSqlText(model.getValue());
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
          for (const obj of analysis.objects) {
            if (seen.has(obj.name)) continue;
            seen.add(obj.name);
            suggestions.push({
              label: obj.name,
              kind: CompletionItemKind.Class,
              detail: `${obj.kind} (line ${obj.startLine})`,
              insertText: obj.name,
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

  const attached = new Set<EditorDisposable>();
  return {
    attachModel(model: ITextModel): EditorDisposable {
      const refresh = () => {
        const { diagnostics } = analyzeSqlText(model.getValue());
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
          attached.delete(detach);
        },
      };
      attached.add(detach);
      return detach;
    },
    dispose() {
      for (const h of Array.from(attached)) h.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
