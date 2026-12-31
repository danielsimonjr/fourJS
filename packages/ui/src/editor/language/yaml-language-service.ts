/**
 * Pure TypeScript built-in YAML language registration and language service for
 * `@fourjs/ui/editor`: Monarch grammar, live diagnostics (duplicate keys, tab
 * indentation, undefined aliases, unclosed quoted strings, unmatched flow
 * brackets, nesting depth guard per §96), nested outline symbols, block-scalar
 * and section folding ranges, canonical formatting, hover documentation,
 * anchor/alias go-to-definition, document highlights, synchronized rename, and
 * completions without external workers.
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
  type Location,
  type WorkspaceEdit,
  type WorkspaceTextEdit,
} from "./provider-types.js";

/** Maximum permitted YAML indentation/bracket nesting depth (§96). */
const MAX_YAML_NESTING_DEPTH = 64;

/** Anchor definition (`&name`) discovered by {@link analyzeYamlText}. */
export interface YamlAnchorInfo {
  readonly name: string;
  readonly key?: string;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

/** Alias reference (`*name`) discovered by {@link analyzeYamlText}. */
export interface YamlAliasUsage {
  readonly name: string;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

/** Structural analysis result returned by {@link analyzeYamlText}. */
export interface YamlAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly anchors: ReadonlyMap<string, YamlAnchorInfo>;
  readonly aliases: readonly YamlAliasUsage[];
}

/** Formatting options accepted by {@link formatYamlText}. */
export interface YamlFormatOptions {
  /** Number of spaces substituted per leading tab character. Defaults to `2`. */
  readonly tabSize?: number;
}

/** Options accepted by {@link registerYamlLanguageFeatures}. */
export interface YamlLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"yaml-service"`. */
  readonly owner?: string;
}

/** Disposable registration handle returned by {@link registerYamlLanguageFeatures}. */
export interface YamlLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live YAML diagnostics to a text model. */
  attachModel(model: ITextModel): EditorDisposable;
}

/** Built-in Monarch syntax grammar for YAML documents. */
export const YAML_MONARCH_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".yaml",
  brackets: [
    { open: "{", close: "}", token: "delimiter.curly" },
    { open: "[", close: "]", token: "delimiter.square" },
  ],
  keywords: [
    "true",
    "false",
    "null",
    "True",
    "False",
    "Null",
    "TRUE",
    "FALSE",
    "NULL",
    "~",
  ],
  tokenizer: {
    root: [
      [/#.*$/, "comment"],
      [/^(?:---|\.\.\.)(?=\s|$)/, "keyword"],
      [/&[A-Za-z0-9_-]+/, "type.identifier"],
      [/\*[A-Za-z0-9_-]+/, "variable.name"],
      [/![A-Za-z0-9_!/-]+/, "tag"],
      [/"([^"\\]|\\.)*"/, "string"],
      [/'([^']|'')*'/, "string"],
      [/[{}[\],]/, "@brackets"],
      [/^(\s*(?:-\s+)?)([^:#\s"'[\]{}][^:#"']*?)(?=:(\s|$))/, ["white", "key"]],
      [/:\s*/, "delimiter"],
      [/-?\d+\.\d+(?:[eE][+-]?\d+)?\b/, "number.float"],
      [/0x[0-9a-fA-F]+\b/, "number.hex"],
      [/-?\d+\b/, "number"],
      [/\b(?:true|false|null|True|False|Null|TRUE|FALSE|NULL)\b/, "keyword"],
      [/[|>][+-]?\d*/, "operator"],
    ],
  },
};

/** Built-in editor language configuration for YAML documents. */
export const YAML_LANGUAGE_CONFIGURATION: LanguageConfiguration = {
  comments: { lineComment: "#" },
  brackets: [
    ["{", "}"],
    ["[", "]"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  surroundingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
};

const YAML_VALUE_COMPLETIONS: readonly { label: string; detail: string }[] = [
  { label: "true", detail: "YAML boolean true" },
  { label: "false", detail: "YAML boolean false" },
  { label: "null", detail: "YAML null value" },
];

const FLOW_CLOSER: Readonly<Record<string, string>> = {
  "[": "]",
  "{": "}",
};

interface MutableYamlSymbol {
  readonly name: string;
  readonly detail: string;
  kind: SymbolKind;
  range: Range;
  readonly selectionRange: Range;
  children?: MutableYamlSymbol[];
}

interface YamlScopeFrame {
  readonly indent: number;
  readonly seenKeys: Set<string>;
  readonly symbol: MutableYamlSymbol | null;
  readonly children: MutableYamlSymbol[];
  readonly startLine: number;
}

interface YamlKeyEntry {
  readonly key: string;
  readonly path: string;
  readonly value: string;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

interface FlowBracketEntry {
  readonly ch: string;
  readonly lineNumber: number;
  readonly column: number;
}

function measureLeadingIndent(line: string): {
  indent: number;
  hasTab: boolean;
  prefixLen: number;
} {
  let indent = 0;
  let hasTab = false;
  let prefixLen = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === " ") {
      indent += 1;
      prefixLen += 1;
    } else if (ch === "\t") {
      indent += 2;
      hasTab = true;
      prefixLen += 1;
    } else {
      break;
    }
  }
  return { indent, hasTab, prefixLen };
}

function stripYamlComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (quote === '"' && ch === "\\") {
        i++;
      } else if (ch === quote) {
        if (quote === "'" && line[i + 1] === "'") {
          i++;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function findMappingColonIndex(line: string, startIndex: number): number {
  let quote: string | null = null;
  let flowDepth = 0;
  for (let i = startIndex; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (quote === '"' && ch === "\\") {
        i++;
      } else if (ch === quote) {
        if (quote === "'" && line[i + 1] === "'") {
          i++;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "[" || ch === "{") {
      flowDepth++;
      continue;
    }
    if (ch === "]" || ch === "}") {
      if (flowDepth > 0) flowDepth--;
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return -1;
    }
    if (ch === ":" && flowDepth === 0) {
      const next = line[i + 1];
      if (next === undefined || next === " " || next === "\t") {
        return i;
      }
    }
  }
  return -1;
}

function inferYamlValueKind(value: string): SymbolKind {
  const trimmed = value.trim();
  if (trimmed.length === 0 || /^[|>][+-]?\d*$/.test(trimmed)) {
    return SymbolKind.Namespace;
  }
  if (/^(?:true|false|yes|no)$/i.test(trimmed)) return SymbolKind.Boolean;
  if (/^-?(?:\d+(?:\.\d+)?|0x[0-9a-f]+)$/i.test(trimmed)) {
    return SymbolKind.Number;
  }
  if (trimmed.startsWith("[")) return SymbolKind.Array;
  if (trimmed.startsWith("{")) return SymbolKind.Object;
  return SymbolKind.Property;
}

function isBlockScalarHeader(value: string): boolean {
  const stripped = value.replace(/&[A-Za-z0-9_-]+/g, "").trim();
  return /^[|>](?:[+-]?\d*|\d*[+-]?)$/.test(stripped);
}

interface InternalYamlAnalysis extends YamlAnalysisResult {
  readonly keys: readonly YamlKeyEntry[];
}

function analyzeYamlInternal(text: string): InternalYamlAnalysis {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const anchors = new Map<string, YamlAnchorInfo>();
  const aliases: YamlAliasUsage[] = [];
  const keys: YamlKeyEntry[] = [];
  const flowStack: FlowBracketEntry[] = [];

  const rootSymbols: MutableYamlSymbol[] = [];
  const rootFrame: YamlScopeFrame = {
    indent: -1,
    seenKeys: new Set<string>(),
    symbol: null,
    children: rootSymbols,
    startLine: 1,
  };
  const scopeStack: YamlScopeFrame[] = [rootFrame];

  let blockScalar: {
    baseIndent: number;
    startLine: number;
    lastContentLine: number;
  } | null = null;
  let commentRunStart = -1;
  let commentRunEnd = -1;
  let nestingOverflowReported = false;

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

  const closeScopeFrame = (frame: YamlScopeFrame, endLine: number): void => {
    if (frame.symbol) {
      const clampedEnd = Math.max(frame.startLine, endLine);
      const endCol = (lines[clampedEnd - 1]?.length ?? 0) + 1;
      frame.symbol.range = new Range(frame.startLine, 1, clampedEnd, endCol);
      if (frame.children.length > 0) {
        frame.symbol.kind = SymbolKind.Namespace;
        frame.symbol.children = frame.children;
      }
      if (clampedEnd > frame.startLine) {
        foldingRanges.push({
          start: frame.startLine,
          end: clampedEnd,
          kind: FoldingRangeKind.Region,
        });
      }
    }
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const line = lines[idx];
    const trimmed = line.trim();

    if (blockScalar) {
      if (trimmed.length === 0) {
        continue;
      }
      const { indent } = measureLeadingIndent(line);
      if (indent > blockScalar.baseIndent) {
        blockScalar.lastContentLine = lineNumber;
        continue;
      }
      if (blockScalar.lastContentLine > blockScalar.startLine) {
        foldingRanges.push({
          start: blockScalar.startLine,
          end: blockScalar.lastContentLine,
          kind: FoldingRangeKind.Region,
        });
      }
      blockScalar = null;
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

    const { indent, hasTab, prefixLen } = measureLeadingIndent(line);
    if (hasTab) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: "Tab indentation is not allowed in YAML; use spaces.",
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: Math.max(2, prefixLen + 1),
        source: "yaml",
      });
    }

    // Document separator resets mapping scopes and checks unclosed flow brackets.
    if (/^(?:---|\.\.\.)(?:\s|$)/.test(trimmed)) {
      while (scopeStack.length > 1) {
        closeScopeFrame(scopeStack.pop()!, lineNumber - 1);
      }
      while (flowStack.length > 0) {
        const unclosed = flowStack.pop()!;
        const closer = FLOW_CLOSER[unclosed.ch] ?? "";
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: `Unmatched "${unclosed.ch}" (missing closing "${closer}").`,
          startLineNumber: unclosed.lineNumber,
          startColumn: unclosed.column,
          endLineNumber: unclosed.lineNumber,
          endColumn: unclosed.column + 1,
          source: "yaml",
        });
      }
      rootFrame.seenKeys.clear();
      continue;
    }

    // Scan quotes and flow brackets on the line.
    let openQuote: { ch: string; startCol: number } | null = null;
    for (let i = prefixLen; i < line.length; i++) {
      const ch = line[i];
      if (openQuote) {
        if (openQuote.ch === '"' && ch === "\\") {
          i++;
        } else if (ch === openQuote.ch) {
          if (openQuote.ch === "'" && line[i + 1] === "'") {
            i++;
          } else {
            openQuote = null;
          }
        }
        continue;
      }
      if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
        break;
      }
      if (ch === '"' || ch === "'") {
        openQuote = { ch, startCol: i + 1 };
        continue;
      }
      if (ch === "[" || ch === "{") {
        if (flowStack.length >= MAX_YAML_NESTING_DEPTH) {
          if (!nestingOverflowReported) {
            nestingOverflowReported = true;
            diagnostics.push({
              severity: MarkerSeverity.Error,
              message: `Maximum nesting depth (${MAX_YAML_NESTING_DEPTH}) exceeded.`,
              startLineNumber: lineNumber,
              startColumn: i + 1,
              endLineNumber: lineNumber,
              endColumn: i + 2,
              source: "yaml",
            });
          }
        } else {
          flowStack.push({ ch, lineNumber, column: i + 1 });
        }
      } else if (ch === "]" || ch === "}") {
        const top = flowStack.pop();
        if (!top || FLOW_CLOSER[top.ch] !== ch) {
          diagnostics.push({
            severity: MarkerSeverity.Error,
            message: `Unmatched closing "${ch}".`,
            startLineNumber: lineNumber,
            startColumn: i + 1,
            endLineNumber: lineNumber,
            endColumn: i + 2,
            source: "yaml",
          });
        }
      }
    }

    if (openQuote) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Unclosed quoted string.",
        startLineNumber: lineNumber,
        startColumn: openQuote.startCol,
        endLineNumber: lineNumber,
        endColumn: line.length + 1,
        source: "yaml",
      });
    }

    const codeOnly = stripYamlComment(line);
    const listItemMatch = /^(\s*)-\s+/.exec(codeOnly);
    const contentStart = listItemMatch ? listItemMatch[0].length : prefixLen;
    const colonIdx = findMappingColonIndex(codeOnly, contentStart);

    // Pop scopes that have ended at or after this indentation.
    while (
      scopeStack.length > 1 &&
      indent <= scopeStack[scopeStack.length - 1].indent
    ) {
      closeScopeFrame(scopeStack.pop()!, lineNumber - 1);
    }

    let currentKeyName: string | undefined;
    let valuePart = codeOnly.slice(contentStart);
    let valueOffset = contentStart;

    if (colonIdx > contentStart) {
      const rawKey = codeOnly.slice(contentStart, colonIdx).trim();
      const unquotedKey = rawKey.replace(/^["']|["']$/g, "");
      currentKeyName = unquotedKey;
      valuePart = codeOnly.slice(colonIdx + 1);
      valueOffset = colonIdx + 1;

      const parentFrame = scopeStack[scopeStack.length - 1];
      if (!listItemMatch && parentFrame.seenKeys.has(unquotedKey)) {
        diagnostics.push({
          severity: MarkerSeverity.Warning,
          message: `Duplicate key "${unquotedKey}".`,
          startLineNumber: lineNumber,
          startColumn: contentStart + 1,
          endLineNumber: lineNumber,
          endColumn: colonIdx + 1,
          source: "yaml",
        });
      } else if (!listItemMatch) {
        parentFrame.seenKeys.add(unquotedKey);
      }

      const keyColStart = contentStart + 1;
      const keyColEnd = contentStart + rawKey.length + 1;
      const pathParts: string[] = [];
      for (let s = 1; s < scopeStack.length; s++) {
        const sym = scopeStack[s].symbol;
        if (sym) pathParts.push(sym.name);
      }
      pathParts.push(unquotedKey);

      keys.push({
        key: unquotedKey,
        path: pathParts.join("."),
        value: valuePart.trim(),
        lineNumber,
        startColumn: keyColStart,
        endColumn: keyColEnd,
      });

      const trimmedVal = valuePart.trim();
      const symbol: MutableYamlSymbol = {
        name: unquotedKey,
        detail: trimmedVal,
        kind: inferYamlValueKind(trimmedVal),
        range: new Range(lineNumber, 1, lineNumber, line.length + 1),
        selectionRange: new Range(
          lineNumber,
          keyColStart,
          lineNumber,
          keyColEnd,
        ),
      };
      parentFrame.children.push(symbol);

      if (scopeStack.length >= MAX_YAML_NESTING_DEPTH) {
        if (!nestingOverflowReported) {
          nestingOverflowReported = true;
          diagnostics.push({
            severity: MarkerSeverity.Error,
            message: `Maximum nesting depth (${MAX_YAML_NESTING_DEPTH}) exceeded.`,
            startLineNumber: lineNumber,
            startColumn: keyColStart,
            endLineNumber: lineNumber,
            endColumn: keyColEnd,
            source: "yaml",
          });
        }
      } else {
        scopeStack.push({
          indent: listItemMatch ? contentStart : indent,
          seenKeys: new Set<string>(),
          symbol,
          children: [],
          startLine: lineNumber,
        });
      }

      if (isBlockScalarHeader(trimmedVal)) {
        blockScalar = {
          baseIndent: indent,
          startLine: lineNumber,
          lastContentLine: lineNumber,
        };
      }
    }

    // Scan anchors (&name) and aliases (*name) outside quotes.
    let quote: string | null = null;
    for (let i = valueOffset; i < codeOnly.length; i++) {
      const ch = codeOnly[i];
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
      if (
        (ch === "&" || ch === "*") &&
        (i === valueOffset || /[\s,[\]{}:]/.test(codeOnly[i - 1]))
      ) {
        const m = /^([A-Za-z0-9_-]+)/.exec(codeOnly.slice(i + 1));
        if (m) {
          const name = m[1];
          const startCol = i + 1;
          const endCol = startCol + 1 + name.length;
          if (ch === "&") {
            anchors.set(name, {
              name,
              key: currentKeyName,
              lineNumber,
              startColumn: startCol,
              endColumn: endCol,
            });
          } else {
            aliases.push({
              name,
              lineNumber,
              startColumn: startCol,
              endColumn: endCol,
            });
          }
          i += name.length;
        }
      }
    }
  }

  flushCommentRun();
  if (blockScalar && blockScalar.lastContentLine > blockScalar.startLine) {
    foldingRanges.push({
      start: blockScalar.startLine,
      end: blockScalar.lastContentLine,
      kind: FoldingRangeKind.Region,
    });
  }

  let lastNonEmptyLine = lines.length;
  while (
    lastNonEmptyLine > 1 &&
    lines[lastNonEmptyLine - 1].trim().length === 0
  ) {
    lastNonEmptyLine--;
  }
  while (scopeStack.length > 1) {
    closeScopeFrame(scopeStack.pop()!, lastNonEmptyLine);
  }

  for (const unclosed of flowStack) {
    const closer = FLOW_CLOSER[unclosed.ch] ?? "";
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: `Unmatched "${unclosed.ch}" (missing closing "${closer}").`,
      startLineNumber: unclosed.lineNumber,
      startColumn: unclosed.column,
      endLineNumber: unclosed.lineNumber,
      endColumn: unclosed.column + 1,
      source: "yaml",
    });
  }

  for (const alias of aliases) {
    if (!anchors.has(alias.name)) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: `Undefined alias "*${alias.name}".`,
        startLineNumber: alias.lineNumber,
        startColumn: alias.startColumn,
        endLineNumber: alias.lineNumber,
        endColumn: alias.endColumn,
        source: "yaml",
      });
    }
  }

  return {
    diagnostics,
    symbols: rootSymbols,
    foldingRanges,
    anchors,
    aliases,
    keys,
  };
}

/**
 * Analyzes YAML text into diagnostics, nested outline symbols, folding ranges,
 * anchors, and alias references.
 */
export function analyzeYamlText(text: string): YamlAnalysisResult {
  const { diagnostics, symbols, foldingRanges, anchors, aliases } =
    analyzeYamlInternal(text);
  return { diagnostics, symbols, foldingRanges, anchors, aliases };
}

/**
 * Formats YAML text canonically: converts leading tabs to spaces, ensures a
 * single space after mapping colons, and trims trailing whitespace while
 * preserving literal/folded block scalar contents.
 */
export function formatYamlText(
  text: string,
  options: YamlFormatOptions = {},
): string {
  const tabSize = Math.max(1, Math.floor(options.tabSize ?? 2));
  const tabSpaces = " ".repeat(tabSize);
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let blockScalarBaseIndent: number | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (blockScalarBaseIndent !== null) {
      if (trimmed.length === 0) {
        out.push("");
        continue;
      }
      const { indent } = measureLeadingIndent(rawLine);
      if (indent > blockScalarBaseIndent) {
        out.push(rawLine.trimEnd());
        continue;
      }
      blockScalarBaseIndent = null;
    }

    if (trimmed.length === 0) {
      out.push("");
      continue;
    }

    const leadingMatch = /^([ \t]*)(.*)$/.exec(rawLine);
    const rawLead = leadingMatch ? leadingMatch[1] : "";
    const body = (leadingMatch ? leadingMatch[2] : rawLine).trimEnd();
    const normLead = rawLead.replace(/\t/g, tabSpaces);

    if (body.startsWith("#")) {
      out.push(`${normLead}${body}`);
      continue;
    }

    // Normalize missing space after mapping key colon (`key:value` -> `key: value`)
    // without touching URLs (`https://...`), quoted strings, or empty mappings.
    let formattedBody = body;
    const keyNoSpaceMatch =
      /^((?:-\s+)?)([^:#\s"'[\]{}][^:#"']*?):([^\s/].*)$/.exec(body);
    if (keyNoSpaceMatch) {
      formattedBody = `${keyNoSpaceMatch[1]}${keyNoSpaceMatch[2].trimEnd()}: ${keyNoSpaceMatch[3]}`;
    }

    const fullFormatted = `${normLead}${formattedBody}`;
    out.push(fullFormatted);

    const codeOnly = stripYamlComment(fullFormatted);
    const colonIdx = findMappingColonIndex(codeOnly, normLead.length);
    if (colonIdx >= 0) {
      const valuePart = codeOnly.slice(colonIdx + 1).trim();
      if (isBlockScalarHeader(valuePart)) {
        blockScalarBaseIndent = normLead.length;
      }
    }
  }

  return out.join("\n");
}

function findAnchorOrAliasAtPosition(
  analysis: InternalYamlAnalysis,
  position: IPosition,
): { name: string; kind: "anchor" | "alias"; range: Range } | null {
  for (const anchor of analysis.anchors.values()) {
    if (
      anchor.lineNumber === position.lineNumber &&
      position.column >= anchor.startColumn &&
      position.column <= anchor.endColumn
    ) {
      return {
        name: anchor.name,
        kind: "anchor",
        range: new Range(
          anchor.lineNumber,
          anchor.startColumn,
          anchor.lineNumber,
          anchor.endColumn,
        ),
      };
    }
  }
  for (const alias of analysis.aliases) {
    if (
      alias.lineNumber === position.lineNumber &&
      position.column >= alias.startColumn &&
      position.column <= alias.endColumn
    ) {
      return {
        name: alias.name,
        kind: "alias",
        range: new Range(
          alias.lineNumber,
          alias.startColumn,
          alias.lineNumber,
          alias.endColumn,
        ),
      };
    }
  }
  return null;
}

/**
 * Registers the built-in `yaml` language extension point, Monarch tokenizer,
 * and language configuration on `registry`.
 */
export function registerYamlLanguage(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
): EditorDisposable {
  registry.register({
    id: "yaml",
    extensions: [".yaml", ".yml"],
    aliases: ["YAML", "yaml", "yml"],
    mimetypes: ["text/yaml", "application/x-yaml"],
  });
  const tokensDisp = registry.setMonarchTokensProvider(
    "yaml",
    YAML_MONARCH_LANGUAGE,
  );
  const configDisp = registry.setLanguageConfiguration(
    "yaml",
    YAML_LANGUAGE_CONFIGURATION,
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
 * Registers built-in pure TypeScript YAML language providers on `registry` and
 * returns a disposable handle supporting live diagnostics attachment.
 */
export function registerYamlLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: YamlLanguageFeaturesOptions = {},
): YamlLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "yaml-service";
  const disposables: EditorDisposable[] = [];

  disposables.push(
    registry.registerDocumentSymbolProvider("yaml", {
      provideDocumentSymbols(model) {
        return analyzeYamlInternal(model.getValue()).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerFoldingRangeProvider("yaml", {
      provideFoldingRanges(model) {
        return analyzeYamlInternal(model.getValue()).foldingRanges;
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("yaml", {
      provideHover(model, position: IPosition) {
        const analysis = analyzeYamlInternal(model.getValue());
        const ref = findAnchorOrAliasAtPosition(analysis, position);
        if (ref) {
          const anchor = analysis.anchors.get(ref.name);
          const desc = anchor
            ? `YAML ${ref.kind} \`${ref.name}\` (defined at line ${anchor.lineNumber}${anchor.key ? ` on \`${anchor.key}\`` : ""}).`
            : `Undefined YAML alias \`*${ref.name}\`.`;
          return {
            range: ref.range,
            contents: [{ value: desc }],
          };
        }

        const keyHit = analysis.keys.find(
          (k) =>
            k.lineNumber === position.lineNumber &&
            position.column >= k.startColumn &&
            position.column <= k.endColumn,
        );
        if (!keyHit) return null;
        const summary =
          keyHit.value.length > 0
            ? `YAML key \`${keyHit.path}\` = \`${keyHit.value}\``
            : `YAML mapping section \`${keyHit.path}\``;
        return {
          range: new Range(
            keyHit.lineNumber,
            keyHit.startColumn,
            keyHit.lineNumber,
            keyHit.endColumn,
          ),
          contents: [{ value: summary }],
        };
      },
    }),
  );

  disposables.push(
    registry.registerDefinitionProvider("yaml", {
      provideDefinition(model, position: IPosition): Location[] {
        const analysis = analyzeYamlInternal(model.getValue());
        const ref = findAnchorOrAliasAtPosition(analysis, position);
        if (!ref) return [];
        const anchor = analysis.anchors.get(ref.name);
        if (!anchor) return [];
        return [
          {
            uri: model.uri,
            range: new Range(
              anchor.lineNumber,
              anchor.startColumn,
              anchor.lineNumber,
              anchor.endColumn,
            ),
          },
        ];
      },
    }),
  );

  disposables.push(
    registry.registerDocumentHighlightProvider("yaml", {
      provideDocumentHighlights(
        model,
        position: IPosition,
      ): DocumentHighlight[] {
        const analysis = analyzeYamlInternal(model.getValue());
        const ref = findAnchorOrAliasAtPosition(analysis, position);
        if (!ref) return [];
        const highlights: DocumentHighlight[] = [];
        const anchor = analysis.anchors.get(ref.name);
        if (anchor) {
          highlights.push({
            range: new Range(
              anchor.lineNumber,
              anchor.startColumn,
              anchor.lineNumber,
              anchor.endColumn,
            ),
            kind: DocumentHighlightKind.Write,
          });
        }
        for (const alias of analysis.aliases) {
          if (alias.name === ref.name) {
            highlights.push({
              range: new Range(
                alias.lineNumber,
                alias.startColumn,
                alias.lineNumber,
                alias.endColumn,
              ),
              kind: DocumentHighlightKind.Read,
            });
          }
        }
        return highlights;
      },
    }),
  );

  disposables.push(
    registry.registerRenameProvider("yaml", {
      provideRenameEdits(
        model,
        position: IPosition,
        newName: string,
      ): WorkspaceEdit | null {
        const cleanName = newName.replace(/^[&*]/, "").trim();
        if (!/^[A-Za-z0-9_-]+$/.test(cleanName)) return null;
        const analysis = analyzeYamlInternal(model.getValue());
        const ref = findAnchorOrAliasAtPosition(analysis, position);
        if (!ref) return null;

        const edits: WorkspaceTextEdit[] = [];
        const anchor = analysis.anchors.get(ref.name);
        if (anchor) {
          edits.push({
            resource: model.uri,
            textEdit: {
              range: new Range(
                anchor.lineNumber,
                anchor.startColumn,
                anchor.lineNumber,
                anchor.endColumn,
              ),
              text: `&${cleanName}`,
            },
          });
        }
        for (const alias of analysis.aliases) {
          if (alias.name === ref.name) {
            edits.push({
              resource: model.uri,
              textEdit: {
                range: new Range(
                  alias.lineNumber,
                  alias.startColumn,
                  alias.lineNumber,
                  alias.endColumn,
                ),
                text: `*${cleanName}`,
              },
            });
          }
        }
        return edits.length > 0 ? { edits } : null;
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("yaml", {
      triggerCharacters: ["*", ":", " "],
      provideCompletionItems(model, position: IPosition) {
        const analysis = analyzeYamlInternal(model.getValue());
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);
        const suggestions: CompletionItem[] = [];

        const aliasPrefix = /\*([A-Za-z0-9_-]*)$/.exec(before);
        if (aliasPrefix) {
          const range = new Range(
            position.lineNumber,
            position.column - aliasPrefix[0].length,
            position.lineNumber,
            position.column,
          );
          for (const anchor of analysis.anchors.values()) {
            suggestions.push({
              label: `*${anchor.name}`,
              kind: CompletionItemKind.Reference,
              detail: anchor.key
                ? `Anchor from "${anchor.key}" (line ${anchor.lineNumber})`
                : `Anchor (line ${anchor.lineNumber})`,
              insertText: `*${anchor.name}`,
              range,
            });
          }
          return { suggestions };
        }

        const valuePrefix = /:\s+([A-Za-z0-9_.-]*)$/.exec(before);
        if (valuePrefix) {
          const prefix = valuePrefix[1].toLowerCase();
          const range = new Range(
            position.lineNumber,
            position.column - valuePrefix[1].length,
            position.lineNumber,
            position.column,
          );
          for (const entry of YAML_VALUE_COMPLETIONS) {
            if (prefix.length === 0 || entry.label.startsWith(prefix)) {
              suggestions.push({
                label: entry.label,
                kind: CompletionItemKind.Keyword,
                detail: entry.detail,
                insertText: entry.label,
                range,
              });
            }
          }
          for (const anchor of analysis.anchors.values()) {
            suggestions.push({
              label: `*${anchor.name}`,
              kind: CompletionItemKind.Reference,
              detail: `Anchor (line ${anchor.lineNumber})`,
              insertText: `*${anchor.name}`,
              range,
            });
          }
          return { suggestions };
        }

        const range = new Range(
          position.lineNumber,
          position.column,
          position.lineNumber,
          position.column,
        );
        for (const entry of YAML_VALUE_COMPLETIONS) {
          suggestions.push({
            label: entry.label,
            kind: CompletionItemKind.Keyword,
            detail: entry.detail,
            insertText: entry.label,
            range,
          });
        }
        return { suggestions };
      },
    }),
  );

  disposables.push(
    registry.registerDocumentFormattingEditProvider("yaml", {
      provideDocumentFormattingEdits(model, fmtOptions): TextEdit[] {
        const original = model.getValue();
        const formatted = formatYamlText(original, {
          tabSize: fmtOptions.tabSize,
        });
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
        const { diagnostics } = analyzeYamlInternal(model.getValue());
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
