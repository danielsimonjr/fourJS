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
  /** Spaces per leading tab. Integers 1–32 are accepted. Default `2`. */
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
  readonly indentlessSequence?: boolean;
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
  readonly baseIndent: number;
  readonly seenKeys: Set<string>;
  hasColon: boolean;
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

interface YamlReference {
  readonly kind: "anchor" | "alias";
  readonly info: YamlAnchorInfo;
  readonly document: number;
}

interface YamlLine {
  readonly indent: number;
  readonly prefixLen: number;
  readonly flowContinuation: boolean;
  readonly document: number;
  readonly documentStart: boolean;
  readonly sequences: readonly number[];
  readonly blockKey?: { readonly start: number; readonly colon: number };
  readonly mappingColons: readonly number[];
  readonly codeEnd: number;
  readonly preserve: boolean;
  readonly quotedPrefix: boolean;
  readonly quotedSuffix: boolean;
}

function isSeparation(ch: string | undefined): boolean {
  return ch === undefined || ch === " " || ch === "\t";
}

function yamlKey(raw: string): string {
  if (raw.startsWith("'") && raw.endsWith("'"))
    return raw.slice(1, -1).replaceAll("''", "'");
  if (raw.startsWith('"') && raw.endsWith('"'))
    return decodeDoubleQuoted(raw.slice(1, -1));
  return raw;
}

const YAML_ESCAPES: Readonly<Record<string, string>> = {
  "0": "\0",
  a: "\x07",
  b: "\b",
  t: "\t",
  "\t": "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
  e: "\x1b",
  " ": " ",
  '"': '"',
  "/": "/",
  "\\": "\\",
  N: "\x85",
  _: "\xa0",
  L: "\u2028",
  P: "\u2029",
};

/** Decodes a double-quoted body; an invalid escape keeps the source text. */
function decodeDoubleQuoted(body: string): string {
  let invalid = false;
  const decoded = body.replace(
    /\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|([\s\S]))/g,
    (escape, x?: string, u?: string, wide?: string, single?: string) => {
      const type = escape[1];
      const hex = x ?? u ?? wide;
      if (hex !== undefined && (type === "x" || type === "u" || type === "U")) {
        const point = Number.parseInt(hex, 16);
        if (point <= 0x10ffff) return String.fromCodePoint(point);
      } else if (single !== undefined && Object.hasOwn(YAML_ESCAPES, single)) {
        return YAML_ESCAPES[single];
      }
      invalid = true;
      return escape;
    },
  );
  return invalid ? body : decoded;
}

function scanYaml(lines: readonly string[]) {
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const references: YamlReference[] = [];
  const result: YamlLine[] = [];
  const flow: FlowBracketEntry[] = [];
  let quote:
    | { ch: string; line: number; column: number; baseIndent: number }
    | undefined;
  let scalar:
    | { baseIndent: number; indent?: number; start: number; end: number }
    | undefined;
  let plainIndent: number | undefined;
  let document = 0;
  let nestingReported = false;

  const warn = (
    message: string,
    line: number,
    start: number,
    end: number,
    severity = MarkerSeverity.Error,
  ) => {
    diagnostics.push({
      severity,
      message,
      startLineNumber: line,
      startColumn: start + 1,
      endLineNumber: line,
      endColumn: Math.max(start + 2, end + 1),
      source: "yaml",
    });
  };
  const closeScalar = () => {
    if (scalar && scalar.end > scalar.start) {
      foldingRanges.push({
        start: scalar.start,
        end: scalar.end,
        kind: FoldingRangeKind.Region,
      });
    }
    scalar = undefined;
  };
  const closeQuote = () => {
    if (quote)
      warn(
        "Unclosed quoted string.",
        quote.line,
        quote.column,
        lines[quote.line - 1].length,
      );
    quote = undefined;
  };
  const closeFlow = () => {
    for (const { ch, lineNumber, column } of flow) {
      warn(
        `Unmatched "${ch}" (missing closing "${FLOW_CLOSER[ch]}").`,
        lineNumber,
        column,
        column + 1,
      );
    }
    flow.length = 0;
  };

  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const line = index + 1;
    const { indent, hasTab, prefixLen } = measureLeadingIndent(raw);
    const blank = prefixLen === raw.length;
    const documentStart =
      prefixLen === 0 &&
      (raw.startsWith("---") || raw.startsWith("...")) &&
      isSeparation(raw[3]);
    if (documentStart) {
      closeScalar();
      closeQuote();
      closeFlow();
      plainIndent = undefined;
      document++;
    }

    const flowContinuation = flow.length > 0;
    let preserve = false;
    if (scalar) {
      if (
        blank ||
        (scalar.indent !== undefined
          ? indent >= scalar.indent
          : indent > scalar.baseIndent)
      ) {
        if (!blank) {
          scalar.indent ??= indent;
          scalar.end = line;
        }
        preserve = true;
      } else {
        closeScalar();
      }
    }
    if (plainIndent !== undefined) {
      if (blank || (indent > plainIndent && raw[prefixLen] !== "#"))
        preserve = true;
      else plainIndent = undefined;
    }
    if (quote && !blank && indent <= quote.baseIndent) closeQuote();
    const quotedPrefix = quote !== undefined;
    const mappingColons: number[] = [];
    const sequences: number[] = [];
    let blockKey: YamlLine["blockKey"];
    let codeEnd = raw.length;

    if (!preserve) {
      let start = documentStart ? 3 : prefixLen;
      while (start < raw.length && isSeparation(raw[start])) start++;
      if (hasTab && !quotedPrefix)
        warn(
          "Tab indentation is not allowed in YAML; use spaces.",
          line,
          0,
          prefixLen,
          MarkerSeverity.Warning,
        );

      if (!quote && flow.length === 0) {
        while (raw[start] === "-" && isSeparation(raw[start + 1])) {
          sequences.push(indent + start - prefixLen);
          start++;
          while (start < raw.length && isSeparation(raw[start])) start++;
        }
      }
      const entryIndent = indent + start - prefixLen;
      const parentIndent = () =>
        flow[0]?.baseIndent ??
        (blockKey ? entryIndent : (sequences.at(-1) ?? -1));
      let atom = -1;
      let atomKind: "plain" | "quoted" | "other" = "other";
      for (let i = start; i < raw.length; i++) {
        const ch = raw[i];
        const next = raw[i + 1];
        if (quote) {
          if (quote.ch === '"' && ch === "\\") i++;
          else if (ch === quote.ch) {
            if (ch === "'" && next === "'") i++;
            else quote = undefined;
          }
          continue;
        }
        if (ch === "#" && (i === start || isSeparation(raw[i - 1]))) {
          codeEnd = i;
          break;
        }
        if (isSeparation(ch)) continue;
        const frame = flow.at(-1);

        if (atom < 0 && (ch === '"' || ch === "'")) {
          atom = i;
          atomKind = "quoted";
          quote = { ch, line, column: i, baseIndent: parentIndent() };
        } else if (atom < 0 && ch === "!") {
          if (next === "<") {
            const end = raw.indexOf(">", i + 2);
            if (end !== -1) i = end;
          } else {
            while (
              i + 1 < raw.length &&
              !isSeparation(raw[i + 1]) &&
              (!frame || !",[]{}".includes(raw[i + 1]))
            )
              i++;
          }
        } else if (atom < 0 && (ch === "&" || ch === "*")) {
          const name = /^[A-Za-z0-9_-]*/.exec(raw.slice(i + 1))?.[0] ?? "";
          references.push({
            kind: ch === "&" ? "anchor" : "alias",
            info: {
              name,
              lineNumber: line,
              startColumn: i + 1,
              endColumn: i + name.length + 2,
              ...(ch === "&" && blockKey
                ? {
                    key: yamlKey(
                      raw.slice(blockKey.start, blockKey.colon).trim(),
                    ),
                  }
                : {}),
            },
            document,
          });
          if (ch === "*") {
            atom = i;
            atomKind = "other";
          }
          i += name.length;
        } else if (!frame && atom < 0 && (ch === "|" || ch === ">")) {
          const header =
            /^[|>]([+-]?[1-9]?|[1-9][+-]?)(?=[ \t]*(?:$|[ \t]+#))/.exec(
              raw.slice(i),
            );
          if (!header) {
            atom = i;
            atomKind = "plain";
            continue;
          }
          const baseIndent = Math.max(
            0,
            blockKey ? entryIndent : (sequences.at(-1) ?? indent),
          );
          const explicitIndent = Number(header[1].replace(/[+-]/, ""));
          scalar = {
            baseIndent,
            indent: explicitIndent ? baseIndent + explicitIndent : undefined,
            start: line,
            end: line,
          };
          const comment = raw.indexOf("#", i + header[0].length);
          if (comment !== -1) codeEnd = comment;
          break;
        } else if (atom < 0 && (ch === "[" || ch === "{")) {
          if (flow.length >= MAX_YAML_NESTING_DEPTH && !nestingReported) {
            nestingReported = true;
            warn(
              `Maximum nesting depth (${MAX_YAML_NESTING_DEPTH}) exceeded.`,
              line,
              i,
              i + 1,
            );
          }
          flow.push({
            ch,
            lineNumber: line,
            column: i,
            baseIndent: parentIndent(),
            seenKeys: new Set(),
            hasColon: false,
          });
        } else if ((ch === "]" || ch === "}") && (frame || atom < 0)) {
          const closed = flow.pop();
          if (!closed || FLOW_CLOSER[closed.ch] !== ch)
            warn(`Unmatched closing "${ch}".`, line, i, i + 1);
          atom = closed?.lineNumber === line ? closed.column : i;
          atomKind = "other";
        } else if (ch === "," && frame) {
          atom = -1;
          frame.hasColon = false;
        } else if (
          ch === ":" &&
          atom >= 0 &&
          (frame ? !frame.hasColon : !blockKey) &&
          (isSeparation(next) ||
            (frame && (atomKind === "quoted" || ",[]{}".includes(next ?? ""))))
        ) {
          mappingColons.push(i);
          if (frame) {
            frame.hasColon = true;
            if (frame.ch === "{") {
              const key = yamlKey(raw.slice(atom, i).trim());
              if (frame.seenKeys.has(key))
                warn(
                  `Duplicate key "${key}".`,
                  line,
                  atom,
                  i,
                  MarkerSeverity.Warning,
                );
              frame.seenKeys.add(key);
            }
          } else {
            blockKey = { start: atom, colon: i };
          }
          atom = -1;
        } else if (atom < 0) {
          atom = i;
          atomKind = "plain";
        }
      }
      if (
        !quote &&
        !scalar &&
        flow.length === 0 &&
        atom >= 0 &&
        atomKind === "plain"
      ) {
        plainIndent = blockKey ? entryIndent : (sequences.at(-1) ?? indent);
      }
    }
    result.push({
      indent,
      prefixLen,
      flowContinuation,
      document,
      documentStart,
      sequences,
      blockKey,
      mappingColons,
      codeEnd,
      preserve,
      quotedPrefix,
      quotedSuffix: quote !== undefined,
    });
  }
  closeScalar();
  closeQuote();
  closeFlow();
  return { lines: result, diagnostics, foldingRanges, references };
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

interface InternalYamlAnalysis extends YamlAnalysisResult {
  readonly keys: readonly YamlKeyEntry[];
  readonly lexed: ReturnType<typeof scanYaml>;
  readonly bindings: ReadonlyMap<YamlReference, YamlReference>;
}

function analyzeYamlInternal(text: string): InternalYamlAnalysis {
  const lines = text.split(/\r?\n/);
  const lexed = scanYaml(lines);
  const { diagnostics, foldingRanges } = lexed;
  const anchors = new Map<string, YamlAnchorInfo>();
  const aliases: YamlAliasUsage[] = [];
  const keys: YamlKeyEntry[] = [];
  const bindings = new Map<YamlReference, YamlReference>();
  const visibleAnchors = new Map<string, YamlReference>();
  const rootSymbols: MutableYamlSymbol[] = [];
  const rootFrame: YamlScopeFrame = {
    indent: -1,
    seenKeys: new Set(),
    symbol: null,
    children: rootSymbols,
    startLine: 1,
  };
  const scopes = [rootFrame];
  let document = -1;
  let lastContentLine = 1;
  let commentStart = -1;
  let overflowReported = false;

  const flushComments = (end: number): void => {
    if (commentStart > 0 && end > commentStart) {
      foldingRanges.push({
        start: commentStart,
        end,
        kind: FoldingRangeKind.Comment,
      });
    }
    commentStart = -1;
  };

  const closeScope = (frame: YamlScopeFrame, endLine: number): void => {
    if (!frame.symbol) return;
    const end = Math.max(frame.startLine, endLine);
    frame.symbol.range = new Range(
      frame.startLine,
      1,
      end,
      (lines[end - 1]?.length ?? 0) + 1,
    );
    if (frame.children.length > 0) {
      frame.symbol.kind = SymbolKind.Namespace;
      frame.symbol.children = frame.children;
    }
    if (end > frame.startLine) {
      foldingRanges.push({
        start: frame.startLine,
        end,
        kind: FoldingRangeKind.Region,
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    const raw = lines[i];
    const {
      indent,
      blockKey,
      sequences,
      codeEnd,
      documentStart,
      preserve,
      quotedPrefix,
      prefixLen,
      flowContinuation,
    } = lexed.lines[i];
    if (raw.trim() !== "") lastContentLine = line;
    if (!preserve && !quotedPrefix && raw[prefixLen] === "#") {
      if (commentStart < 0) commentStart = line;
      continue;
    }
    flushComments(line - 1);
    if (documentStart) {
      for (const frame of scopes.splice(1).reverse())
        closeScope(frame, line - 1);
      rootFrame.seenKeys.clear();
    }
    if (
      preserve ||
      quotedPrefix ||
      flowContinuation ||
      (!blockKey &&
        sequences.length === 0 &&
        raw.slice(prefixLen, codeEnd).trim() === "")
    )
      continue;
    while (scopes.length > 1) {
      const current = scopes[scopes.length - 1];
      if (
        indent > current.indent ||
        (indent === current.indent &&
          sequences.length &&
          current.indentlessSequence)
      )
        break;
      closeScope(current, line - 1);
      scopes.pop();
    }
    for (const sequenceIndent of sequences) {
      const parent = scopes[scopes.length - 1];
      if (scopes.length >= MAX_YAML_NESTING_DEPTH) break;
      scopes.push({
        indent: sequenceIndent,
        seenKeys: new Set(),
        symbol: null,
        children: parent.children,
        startLine: line,
      });
    }

    if (blockKey) {
      const rawKey = raw.slice(blockKey.start, blockKey.colon).trimEnd();
      const key = yamlKey(rawKey);
      const start = blockKey.start + 1;
      const end = start + rawKey.length;
      const parent = scopes[scopes.length - 1];
      if (parent.seenKeys.has(key)) {
        diagnostics.push({
          severity: MarkerSeverity.Warning,
          message: `Duplicate key "${key}".`,
          startLineNumber: line,
          startColumn: start,
          endLineNumber: line,
          endColumn: end,
          source: "yaml",
        });
      }
      parent.seenKeys.add(key);
      const value = raw.slice(blockKey.colon + 1, codeEnd).trim();
      const path = [
        ...scopes.flatMap((scope) => (scope.symbol ? [scope.symbol.name] : [])),
        key,
      ].join(".");
      keys.push({
        key,
        path,
        value,
        lineNumber: line,
        startColumn: start,
        endColumn: end,
      });
      const symbol: MutableYamlSymbol = {
        name: key,
        detail: value,
        kind: inferYamlValueKind(value),
        range: new Range(line, 1, line, raw.length + 1),
        selectionRange: new Range(line, start, line, end),
      };
      parent.children.push(symbol);
      if (scopes.length < MAX_YAML_NESTING_DEPTH) {
        scopes.push({
          indent: indent + blockKey.start - prefixLen,
          seenKeys: new Set(),
          symbol,
          children: [],
          startLine: line,
          indentlessSequence:
            value === "" || value[0] === "&" || value[0] === "!",
        });
      } else if (!overflowReported) {
        overflowReported = true;
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: `Maximum nesting depth (${MAX_YAML_NESTING_DEPTH}) exceeded.`,
          startLineNumber: line,
          startColumn: start,
          endLineNumber: line,
          endColumn: end,
          source: "yaml",
        });
      }
    }
  }
  flushComments(lines.length);
  for (const frame of scopes.splice(1).reverse())
    closeScope(frame, lastContentLine);

  for (const ref of lexed.references) {
    if (ref.document !== document) {
      visibleAnchors.clear();
      document = ref.document;
    }
    const { info } = ref;
    if (!info.name) continue;
    if (ref.kind === "anchor") {
      anchors.set(info.name, info);
      visibleAnchors.set(info.name, ref);
      bindings.set(ref, ref);
    } else {
      aliases.push(info);
      const anchor = visibleAnchors.get(info.name);
      if (anchor) {
        bindings.set(ref, anchor);
      } else {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: `Undefined alias "*${info.name}".`,
          startLineNumber: info.lineNumber,
          startColumn: info.startColumn,
          endLineNumber: info.lineNumber,
          endColumn: info.endColumn,
          source: "yaml",
        });
      }
    }
  }

  return {
    diagnostics,
    symbols: rootSymbols,
    foldingRanges,
    anchors,
    aliases,
    keys,
    lexed,
    bindings,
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
  const tabSize = options.tabSize ?? 2;
  const spaces =
    Number.isInteger(tabSize) && tabSize >= 1 && tabSize <= 32 ? tabSize : 2;
  const tabSpaces = " ".repeat(spaces);
  const parts = text.split(/(\r?\n)/);
  const { lines } = scanYaml(parts.filter((_, index) => index % 2 === 0));

  for (let i = 0; i < lines.length; i++) {
    const { preserve, quotedPrefix, quotedSuffix, prefixLen, mappingColons } =
      lines[i];
    if (preserve) continue;
    const raw = parts[2 * i];
    let result = quotedSuffix ? raw : raw.trimEnd();
    for (let c = mappingColons.length - 1; c >= 0; c--) {
      const at = mappingColons[c] + 1;
      if (at >= result.length || ",]}".includes(result[at])) continue;
      let value = at;
      while (value < result.length && isSeparation(result[value])) value++;
      result = result.slice(0, at) + " " + result.slice(value);
    }
    if (!quotedPrefix && result !== "") {
      result =
        result.slice(0, prefixLen).replaceAll("\t", tabSpaces) +
        result.slice(prefixLen);
    }
    parts[2 * i] = result;
  }

  return parts.join("");
}

function referenceRange({ info }: YamlReference): Range {
  return new Range(
    info.lineNumber,
    info.startColumn,
    info.lineNumber,
    info.endColumn,
  );
}

function findReference(
  analysis: InternalYamlAnalysis,
  position: IPosition,
): YamlReference | undefined {
  return analysis.lexed.references.find(
    ({ info }) =>
      info.lineNumber === position.lineNumber &&
      position.column >= info.startColumn &&
      position.column <= info.endColumn,
  );
}

function precedingAnchors(analysis: InternalYamlAnalysis, position: IPosition) {
  const document = analysis.lexed.lines[position.lineNumber - 1]?.document;
  const anchors = new Map<string, YamlAnchorInfo>();
  for (const { kind, info, document: sourceDocument } of analysis.lexed
    .references) {
    if (
      kind === "anchor" &&
      info.name &&
      document === sourceDocument &&
      (info.lineNumber < position.lineNumber ||
        (info.lineNumber === position.lineNumber &&
          info.endColumn <= position.column))
    ) {
      anchors.set(info.name, info);
    }
  }
  return anchors.values();
}

function preservesAliasBindings(
  analysis: InternalYamlAnalysis,
  selected: YamlReference,
  newName: string,
): boolean {
  const visible = new Map<string, YamlReference>();
  for (const ref of analysis.lexed.references) {
    if (ref.document !== selected.document || !ref.info.name) continue;
    const previous = analysis.bindings.get(ref);
    const name = previous === selected ? newName : ref.info.name;
    if (ref.kind === "anchor") visible.set(name, ref);
    else if (visible.get(name) !== previous) return false;
  }
  return true;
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
        const ref = findReference(analysis, position);
        if (ref?.info.name) {
          const anchor = analysis.bindings.get(ref)?.info;
          const desc = anchor
            ? `YAML ${ref.kind} \`${ref.info.name}\` (defined at line ${anchor.lineNumber}${anchor.key ? ` on \`${anchor.key}\`` : ""}).`
            : `Undefined YAML alias \`*${ref.info.name}\`.`;
          return {
            range: referenceRange(ref),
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
        const ref = findReference(analysis, position);
        const anchor = ref && analysis.bindings.get(ref);
        return anchor
          ? [{ uri: model.uri, range: referenceRange(anchor) }]
          : [];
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
        const ref = findReference(analysis, position);
        const anchor = ref && analysis.bindings.get(ref);
        if (!anchor) return [];
        return analysis.lexed.references
          .filter((candidate) => analysis.bindings.get(candidate) === anchor)
          .map((candidate) => ({
            range: referenceRange(candidate),
            kind:
              candidate.kind === "anchor"
                ? DocumentHighlightKind.Write
                : DocumentHighlightKind.Read,
          }));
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
        const ref = findReference(analysis, position);
        const anchor = ref && analysis.bindings.get(ref);
        if (!anchor || !preservesAliasBindings(analysis, anchor, cleanName))
          return null;

        const edits: WorkspaceTextEdit[] = [];
        for (const occurrence of analysis.lexed.references) {
          if (analysis.bindings.get(occurrence) !== anchor) continue;
          edits.push({
            resource: model.uri,
            textEdit: {
              range: referenceRange(occurrence),
              text: (occurrence.kind === "anchor" ? "&" : "*") + cleanName,
            },
          });
        }
        return { edits };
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

        const ref = findReference(analysis, position);
        if (ref?.kind === "alias" && position.column > ref.info.startColumn) {
          const range = referenceRange(ref);
          for (const anchor of precedingAnchors(analysis, position)) {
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

        const colon = analysis.lexed.lines[
          position.lineNumber - 1
        ]?.mappingColons
          .filter((col) => col < before.length)
          .at(-1);
        const valuePrefix =
          colon === undefined
            ? null
            : /^\s+([A-Za-z0-9_.-]*)$/.exec(before.slice(colon + 1));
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
          for (const anchor of precedingAnchors(analysis, position)) {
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
          if (model.getLanguageId() === "yaml") {
            publishing = true;
            const { diagnostics } = analyzeYamlInternal(model.getValue());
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
