/**
 * Pure TypeScript built-in Python language service for `@fourjs/ui/editor`:
 * live syntax diagnostics (missing block colons, mismatched/unclosed brackets,
 * unterminated single/triple strings, mixed tab/space indentation, nesting
 * depth guard), indentation-aware outline symbols and folding ranges, hover
 * documentation for built-ins and local declarations, completions, and
 * same-document identifier highlights without external workers.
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
import type { LanguageRegistry } from "./language-registry.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import {
  CompletionItemKind,
  DocumentHighlightKind,
  SymbolKind,
  type CompletionItem,
  type DocumentHighlight,
  type DocumentSymbol,
} from "./provider-types.js";

/** Local declaration discovered by {@link analyzePythonText}. */
export interface PythonDeclaration {
  readonly name: string;
  readonly kind: "class" | "function" | "variable";
  readonly signature: string;
  readonly docstring?: string;
  readonly lineNumber: number;
}

/** Structural analysis snapshot returned by {@link analyzePythonText}. */
export interface PythonAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly declarations: readonly PythonDeclaration[];
}

/** Options accepted by {@link registerPythonLanguageFeatures}. */
export interface PythonLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"python-service"`. */
  readonly owner?: string;
}

/** Disposable registration handle returned by {@link registerPythonLanguageFeatures}. */
export interface PythonLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live syntax diagnostics to a Python text model. */
  attachModel(model: ITextModel): EditorDisposable;
}

const MAX_NESTING_DEPTH = 64;

const PYTHON_KEYWORDS: readonly string[] = [
  "False",
  "None",
  "True",
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "finally",
  "for",
  "from",
  "global",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "nonlocal",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "try",
  "while",
  "with",
  "yield",
];

const PYTHON_BUILTIN_DOCS: Readonly<Record<string, string>> = {
  abs: "`abs(x)` — Return the absolute value of a number.",
  all: "`all(iterable)` — Return `True` if all elements are truthy.",
  any: "`any(iterable)` — Return `True` if any element is truthy.",
  bool: "`bool(x=False)` — Convert a value to a Boolean.",
  dict: "`dict(**kwargs)` — Create a dictionary mapping.",
  enumerate:
    "`enumerate(iterable, start=0)` — Yield `(index, value)` pairs from an iterable.",
  filter: "`filter(func, iterable)` — Filter elements by predicate.",
  float: "`float(x=0.0)` — Convert a number or string to floating point.",
  int: "`int(x=0, base=10)` — Convert a number or string to an integer.",
  isinstance:
    "`isinstance(obj, classinfo)` — Return whether `obj` is an instance of `classinfo`.",
  len: "`len(s)` — Return the number of items in a container.",
  list: "`list(iterable=())` — Create a mutable sequence.",
  map: "`map(func, *iterables)` — Apply `func` lazily to each item.",
  max: "`max(iterable, *[, key, default])` — Return the largest item.",
  min: "`min(iterable, *[, key, default])` — Return the smallest item.",
  print: "`print(*objects, sep=' ', end='\\n')` — Write objects to output.",
  range: "`range(start, stop[, step])` — Immutable sequence of integers.",
  round: "`round(number[, ndigits])` — Round a number to given precision.",
  set: "`set(iterable=())` — Create an unordered set of unique elements.",
  sorted:
    "`sorted(iterable, *, key=None, reverse=False)` — Return a sorted list.",
  str: "`str(object='')` — Return a string representation of an object.",
  sum: "`sum(iterable, /, start=0)` — Sum items of an iterable.",
  tuple: "`tuple(iterable=())` — Create an immutable sequence.",
  type: "`type(object)` — Return the runtime type of an object.",
  zip: "`zip(*iterables, strict=False)` — Aggregate elements from iterables.",
};

const BLOCK_HEADER_RE =
  /^(?:async\s+)?(?:def|class|if|elif|else|for|while|try|except|finally|with)\b/;

const MATCHING_CLOSE: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
};

interface BracketEntry {
  readonly ch: string;
  readonly lineNumber: number;
  readonly column: number;
}

interface BlockSymbolFrame {
  readonly indent: number;
  readonly symbol: DocumentSymbol;
  readonly children: DocumentSymbol[];
}

function measureIndent(line: string): {
  indent: number;
  mixed: boolean;
} {
  let spaces = 0;
  let tabs = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === " ") spaces++;
    else if (ch === "\t") tabs++;
    else break;
  }
  return { indent: spaces + tabs * 4, mixed: spaces > 0 && tabs > 0 };
}

function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\") {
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

function extractDocstring(
  lines: readonly string[],
  headerIndex: number,
  headerIndent: number,
): string | undefined {
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const { indent } = measureIndent(line);
    if (indent <= headerIndent) return undefined;
    const m = /^(?:r|u|f)?("""|''')([\s\S]*)$/.exec(trimmed);
    if (!m) return undefined;
    const delim = m[1];
    const rest = m[2];
    const closeIdx = rest.indexOf(delim);
    if (closeIdx >= 0) {
      return rest.slice(0, closeIdx).trim();
    }
    return rest.trim();
  }
  return undefined;
}

function computeBlockEndLine(
  lines: readonly string[],
  startIndex: number,
  baseIndent: number,
): number {
  let endLine = startIndex + 1;
  for (let i = startIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().length === 0) continue;
    const { indent } = measureIndent(line);
    if (indent <= baseIndent) break;
    endLine = i + 1;
  }
  return endLine;
}

/**
 * Analyzes Python source into syntax diagnostics, indentation-nested outline
 * symbols, folding ranges, and local declaration metadata.
 */
export function analyzePythonText(text: string): PythonAnalysisResult {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const declarations: PythonDeclaration[] = [];
  const rootSymbols: DocumentSymbol[] = [];
  const classStack: BlockSymbolFrame[] = [];
  const bracketStack: BracketEntry[] = [];

  let tripleQuote: {
    delim: string;
    startLine: number;
    startCol: number;
  } | null = null;
  let depthOverflowReported = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const line = lines[idx];
    const trimmed = line.trim();

    if (tripleQuote) {
      const closePos = line.indexOf(tripleQuote.delim);
      if (closePos >= 0) {
        if (lineNumber > tripleQuote.startLine) {
          foldingRanges.push({
            start: tripleQuote.startLine,
            end: lineNumber,
            kind: FoldingRangeKind.Comment,
          });
        }
        tripleQuote = null;
      }
      continue;
    }

    const { indent, mixed } = measureIndent(line);
    if (mixed && trimmed.length > 0) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: "Mixed tabs and spaces in indentation.",
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: Math.min(line.length + 1, 9),
        source: "python",
      });
    }

    // Scan tokens on line for strings and bracket balance.
    let singleQuote: { ch: string; startCol: number } | null = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (singleQuote) {
        if (ch === "\\") {
          i++;
        } else if (ch === singleQuote.ch) {
          singleQuote = null;
        }
        continue;
      }
      if (ch === "#") break;
      if (
        (ch === '"' || ch === "'") &&
        line[i + 1] === ch &&
        line[i + 2] === ch
      ) {
        const delim = ch + ch + ch;
        const closeInSameLine = line.indexOf(delim, i + 3);
        if (closeInSameLine >= 0) {
          i = closeInSameLine + 2;
        } else {
          tripleQuote = { delim, startLine: lineNumber, startCol: i + 1 };
          break;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        singleQuote = { ch, startCol: i + 1 };
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "{") {
        if (bracketStack.length >= MAX_NESTING_DEPTH) {
          if (!depthOverflowReported) {
            depthOverflowReported = true;
            diagnostics.push({
              severity: MarkerSeverity.Error,
              message: `Maximum bracket nesting depth (${MAX_NESTING_DEPTH}) exceeded.`,
              startLineNumber: lineNumber,
              startColumn: i + 1,
              endLineNumber: lineNumber,
              endColumn: i + 2,
              source: "python",
            });
          }
        } else {
          bracketStack.push({ ch, lineNumber, column: i + 1 });
        }
      } else if (ch === ")" || ch === "]" || ch === "}") {
        const top = bracketStack.pop();
        if (!top || MATCHING_CLOSE[top.ch] !== ch) {
          diagnostics.push({
            severity: MarkerSeverity.Error,
            message: `Mismatched closing bracket "${ch}".`,
            startLineNumber: lineNumber,
            startColumn: i + 1,
            endLineNumber: lineNumber,
            endColumn: i + 2,
            source: "python",
          });
        }
      }
    }

    if (singleQuote) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Unterminated string literal.",
        startLineNumber: lineNumber,
        startColumn: singleQuote.startCol,
        endLineNumber: lineNumber,
        endColumn: line.length + 1,
        source: "python",
      });
    }

    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;

    while (
      classStack.length > 0 &&
      indent <= classStack[classStack.length - 1].indent
    ) {
      classStack.pop();
    }

    const codeOnly = stripComment(trimmed).trimEnd();
    if (
      bracketStack.length === 0 &&
      BLOCK_HEADER_RE.test(codeOnly) &&
      !codeOnly.endsWith(":") &&
      !codeOnly.endsWith("\\")
    ) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Expected ':' at end of block header.",
        startLineNumber: lineNumber,
        startColumn: line.length,
        endLineNumber: lineNumber,
        endColumn: line.length + 1,
        source: "python",
      });
    }

    const endLine = computeBlockEndLine(lines, idx, indent);
    if (codeOnly.endsWith(":") && endLine > lineNumber) {
      foldingRanges.push({
        start: lineNumber,
        end: endLine,
        kind: FoldingRangeKind.Region,
      });
    }

    const classMatch = /^class\s+([A-Za-z_]\w*)/.exec(codeOnly);
    if (classMatch) {
      const name = classMatch[1];
      const col = line.indexOf(name) + 1;
      const children: DocumentSymbol[] = [];
      const symbol: DocumentSymbol = {
        name,
        detail: "class",
        kind: SymbolKind.Class,
        range: new Range(
          lineNumber,
          1,
          endLine,
          (lines[endLine - 1]?.length ?? 0) + 1,
        ),
        selectionRange: new Range(
          lineNumber,
          col,
          lineNumber,
          col + name.length,
        ),
        children,
      };
      if (classStack.length > 0) {
        classStack[classStack.length - 1].children.push(symbol);
      } else {
        rootSymbols.push(symbol);
      }
      classStack.push({ indent, symbol, children });
      declarations.push({
        name,
        kind: "class",
        signature: codeOnly.replace(/:$/, ""),
        docstring: extractDocstring(lines, idx, indent),
        lineNumber,
      });
      continue;
    }

    const defMatch = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(
      codeOnly,
    );
    if (defMatch) {
      const name = defMatch[1];
      const col = line.indexOf(name) + 1;
      const inClass = classStack.length > 0;
      const symbol: DocumentSymbol = {
        name,
        detail: `(${defMatch[2].trim()})`,
        kind: inClass ? SymbolKind.Method : SymbolKind.Function,
        range: new Range(
          lineNumber,
          1,
          endLine,
          (lines[endLine - 1]?.length ?? 0) + 1,
        ),
        selectionRange: new Range(
          lineNumber,
          col,
          lineNumber,
          col + name.length,
        ),
      };
      if (inClass) {
        classStack[classStack.length - 1].children.push(symbol);
      } else {
        rootSymbols.push(symbol);
      }
      declarations.push({
        name,
        kind: "function",
        signature: codeOnly.replace(/:$/, ""),
        docstring: extractDocstring(lines, idx, indent),
        lineNumber,
      });
      continue;
    }

    if (indent === 0) {
      const varMatch = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/.exec(codeOnly);
      if (varMatch) {
        const name = varMatch[1];
        const col = line.indexOf(name) + 1;
        rootSymbols.push({
          name,
          detail: "",
          kind: SymbolKind.Variable,
          range: new Range(lineNumber, 1, lineNumber, line.length + 1),
          selectionRange: new Range(
            lineNumber,
            col,
            lineNumber,
            col + name.length,
          ),
        });
        declarations.push({
          name,
          kind: "variable",
          signature: codeOnly,
          lineNumber,
        });
      }
    }
  }

  if (tripleQuote) {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: "Unterminated string literal.",
      startLineNumber: tripleQuote.startLine,
      startColumn: tripleQuote.startCol,
      endLineNumber: tripleQuote.startLine,
      endColumn: tripleQuote.startCol + 3,
      source: "python",
    });
  }

  for (const unclosed of bracketStack) {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: `Unclosed "${unclosed.ch}".`,
      startLineNumber: unclosed.lineNumber,
      startColumn: unclosed.column,
      endLineNumber: unclosed.lineNumber,
      endColumn: unclosed.column + 1,
      source: "python",
    });
  }

  return { diagnostics, symbols: rootSymbols, foldingRanges, declarations };
}

function wordAtPosition(
  line: string,
  column: number,
): { word: string; startCol: number; endCol: number } | null {
  const idx = Math.max(0, Math.min(line.length - 1, column - 1));
  if (!/[A-Za-z0-9_]/.test(line[idx] ?? "")) return null;
  let start = idx;
  while (start > 0 && /[A-Za-z0-9_]/.test(line[start - 1])) start--;
  let end = idx + 1;
  while (end < line.length && /[A-Za-z0-9_]/.test(line[end])) end++;
  const word = line.slice(start, end);
  if (/^\d/.test(word)) return null;
  return { word, startCol: start + 1, endCol: end + 1 };
}

function findIdentifierOccurrences(
  text: string,
  target: string,
): DocumentHighlight[] {
  const lines = text.split(/\r?\n/);
  const highlights: DocumentHighlight[] = [];
  const re = new RegExp(`\\b${target}\\b`, "g");
  for (let i = 0; i < lines.length; i++) {
    const code = stripComment(lines[i]);
    let m: RegExpExecArray | null;
    while ((m = re.exec(code)) !== null) {
      highlights.push({
        range: new Range(
          i + 1,
          m.index + 1,
          i + 1,
          m.index + 1 + target.length,
        ),
        kind: DocumentHighlightKind.Text,
      });
    }
  }
  return highlights;
}

/**
 * Registers built-in pure TypeScript Python language providers on `registry`
 * and returns a disposable handle supporting live diagnostics attachment.
 */
export function registerPythonLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: PythonLanguageFeaturesOptions = {},
): PythonLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "python-service";
  const disposables: EditorDisposable[] = [];

  disposables.push(
    registry.registerDocumentSymbolProvider("python", {
      provideDocumentSymbols(model) {
        return analyzePythonText(model.getValue()).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerFoldingRangeProvider("python", {
      provideFoldingRanges(model) {
        return analyzePythonText(model.getValue()).foldingRanges;
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("python", {
      provideHover(model, position: IPosition) {
        const line = model.getLineContent(position.lineNumber);
        const hit = wordAtPosition(line, position.column);
        if (!hit) return null;

        const range = new Range(
          position.lineNumber,
          hit.startCol,
          position.lineNumber,
          hit.endCol,
        );
        const builtinDoc = PYTHON_BUILTIN_DOCS[hit.word];
        if (builtinDoc !== undefined) {
          return { range, contents: [{ value: builtinDoc }] };
        }

        const analysis = analyzePythonText(model.getValue());
        const decl = analysis.declarations.find((d) => d.name === hit.word);
        if (!decl) return null;
        const body = decl.docstring
          ? `\`\`\`python\n${decl.signature}\n\`\`\`\n\n${decl.docstring}`
          : `\`\`\`python\n${decl.signature}\n\`\`\``;
        return { range, contents: [{ value: body }] };
      },
    }),
  );

  disposables.push(
    registry.registerDocumentHighlightProvider("python", {
      provideDocumentHighlights(model, position: IPosition) {
        const line = model.getLineContent(position.lineNumber);
        const hit = wordAtPosition(line, position.column);
        if (!hit) return [];
        return findIdentifierOccurrences(model.getValue(), hit.word);
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("python", {
      provideCompletionItems(model, position: IPosition) {
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);
        const prefixMatch = /[A-Za-z_]\w*$/.exec(before);
        const startCol = prefixMatch
          ? position.column - prefixMatch[0].length
          : position.column;
        const range = new Range(
          position.lineNumber,
          startCol,
          position.lineNumber,
          position.column,
        );

        const suggestions: CompletionItem[] = [];
        const seen = new Set<string>();
        const analysis = analyzePythonText(model.getValue());
        for (const decl of analysis.declarations) {
          if (seen.has(decl.name)) continue;
          seen.add(decl.name);
          suggestions.push({
            label: decl.name,
            kind:
              decl.kind === "class"
                ? CompletionItemKind.Class
                : decl.kind === "function"
                  ? CompletionItemKind.Function
                  : CompletionItemKind.Variable,
            detail: decl.signature,
            insertText: decl.name,
            range,
          });
        }
        for (const [name, doc] of Object.entries(PYTHON_BUILTIN_DOCS)) {
          if (seen.has(name)) continue;
          seen.add(name);
          suggestions.push({
            label: name,
            kind: CompletionItemKind.Function,
            detail: "Python built-in",
            documentation: doc,
            insertText: name,
            range,
          });
        }
        for (const kw of PYTHON_KEYWORDS) {
          if (seen.has(kw)) continue;
          seen.add(kw);
          suggestions.push({
            label: kw,
            kind: CompletionItemKind.Keyword,
            insertText: kw,
            range,
          });
        }
        return { suggestions };
      },
    }),
  );

  const attachedHandles = new Set<EditorDisposable>();

  return {
    attachModel(model: ITextModel): EditorDisposable {
      const refresh = () => {
        const { diagnostics } = analyzePythonText(model.getValue());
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
