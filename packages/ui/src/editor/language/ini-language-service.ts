/**
 * Pure TypeScript built-in INI / `.env` / `.properties` / `.cfg` language
 * registration and language service for `@fourjs/ui/editor`: Monarch grammar,
 * language configuration, live diagnostics (duplicate sections/keys, unclosed
 * or empty section headers, missing separators, empty key names, unterminated
 * quoted values), hierarchical outline symbols, section/comment folding ranges,
 * hover previews, section/key/value completions, and safe formatting without
 * external workers.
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

/** Monarch syntax grammar for INI, `.env`, `.cfg`, and `.properties` files. */
export const INI_MONARCH_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  ignoreCase: true,
  tokenizer: {
    root: [
      [/^\s*[;#].*$/, "comment"],
      [/^\s*\[[^\]]*\]/, "type.identifier"],
      [/^\s*[^=:\s]+(?=\s*[=:])/, "attribute.name"],
      [/[=:]/, "delimiter"],
      [/"([^"\\]|\\.)*"/, "string"],
      [/'([^'\\]|\\.)*'/, "string"],
      [/\b(?:true|false|yes|no|on|off)\b/i, "keyword"],
      [/[-+]?\d+(?:\.\d+)?\b/, "number"],
      [/\s+/, "white"],
    ],
  },
};

/** Language configuration for INI / `.env` / `.cfg` documents. */
export const INI_LANGUAGE_CONFIGURATION: LanguageConfiguration = {
  comments: {
    lineComment: ";",
  },
  brackets: [["[", "]"]],
  autoClosingPairs: [
    { open: "[", close: "]" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  surroundingPairs: [
    { open: "[", close: "]" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
};

/** Single parsed INI key/value entry returned by {@link analyzeIniText}. */
export interface IniEntry {
  readonly section: string | null;
  readonly key: string;
  readonly value: string;
  readonly lineNumber: number;
  readonly keyStartColumn: number;
  readonly keyEndColumn: number;
  readonly separator: "=" | ":";
}

/** Parsed INI section block returned by {@link analyzeIniText}. */
export interface IniSection {
  readonly name: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly entries: readonly IniEntry[];
}

/** Structural analysis result returned by {@link analyzeIniText}. */
export interface IniAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly sections: IniSection[];
  readonly entries: IniEntry[];
}

/** Formatting options accepted by {@link formatIniText}. */
export interface IniFormatOptions {
  /** Whether to place single spaces around `=` (default `true`). */
  readonly spacesAroundSeparator?: boolean;
  /** Separator character to normalize to (`"="` by default). */
  readonly separator?: "=" | ":";
}

/** Options accepted by {@link registerIniLanguageFeatures}. */
export interface IniLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"ini-service"`. */
  readonly owner?: string;
  /** Language IDs to register providers for; defaults to `["ini"]`. */
  readonly languageIds?: readonly string[];
}

/** Disposable handle returned by {@link registerIniLanguageFeatures}. */
export interface IniLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live INI diagnostics to a text model. */
  attachModel(model: ITextModel): EditorDisposable;
}

interface MutableSection {
  readonly name: string;
  readonly startLine: number;
  endLine: number;
  readonly entries: IniEntry[];
}

const VALUE_KEYWORDS = ["true", "false", "yes", "no", "on", "off"] as const;

type IniDialect = "ini" | "dotenv" | "properties";

function dialectForPath(path: string): IniDialect {
  if (/\.env(?:\.[^/]+)?$/i.test(path)) return "dotenv";
  return path.toLowerCase().endsWith(".properties") ? "properties" : "ini";
}

function closingQuote(text: string, quote: string, start: number): number {
  for (let i = start; i < text.length; i++) {
    if (text[i] === quote) return i;
    if (text[i] === "\\" && quote === '"') i++;
  }
  return -1;
}

function hasContinuation(line: string): boolean {
  let end = line.length;
  while (line[end - 1] === "\\") end--;
  return (line.length - end) % 2 === 1;
}

function isPropertySpace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\f";
}

function propertyStart(line: string): number {
  let index = 0;
  while (isPropertySpace(line[index])) index++;
  return index;
}

function isComment(trimmed: string, dialect: IniDialect): boolean {
  return (
    trimmed.startsWith("#") ||
    trimmed.startsWith(dialect === "properties" ? "!" : ";")
  );
}

function scanLogicalLine(
  lines: readonly string[],
  start: number,
  dialect: IniDialect,
) {
  const raw = lines[start];
  const trimmed =
    dialect === "properties" ? raw.slice(propertyStart(raw)) : raw.trimStart();
  let end = start;
  if (
    isComment(trimmed, dialect) ||
    (dialect === "ini" && trimmed.startsWith("["))
  ) {
    return { text: raw, end, quoted: false };
  }

  const sep = dialect === "dotenv" ? findKeySeparator(raw) : null;
  const value = sep ? raw.slice(sep.index + 1).trimStart() : "";
  const quote = value[0];
  if (quote === '"' || quote === "'") {
    if (closingQuote(value, quote, 1) === -1) {
      while (
        ++end < lines.length &&
        closingQuote(lines[end], quote, 0) === -1
      ) {
        // Keep the physical newlines and leading indentation in the value.
      }
      end = Math.min(end, lines.length - 1);
    }
    return { text: lines.slice(start, end + 1).join("\n"), end, quoted: true };
  }

  const parts: string[] = [];
  while (hasContinuation(lines[end]) && end + 1 < lines.length) {
    const line = lines[end];
    const offset =
      end === start
        ? 0
        : dialect === "properties"
          ? propertyStart(line)
          : line.length - line.trimStart().length;
    parts.push(line.slice(offset, -1));
    end++;
  }
  let last = lines[end];
  if (end > start)
    last =
      dialect === "properties"
        ? last.slice(propertyStart(last))
        : last.trimStart();
  if (dialect === "properties" && hasContinuation(last))
    last = last.slice(0, -1);
  parts.push(last);
  return { text: parts.join(""), end, quoted: false };
}

function lexProperty(line: string) {
  const keyStart = propertyStart(line);
  let keyEnd = keyStart;
  for (; keyEnd < line.length; keyEnd++) {
    const char = line[keyEnd];
    if (char === "\\" && keyEnd + 1 < line.length) {
      keyEnd++;
    } else if (char === "=" || char === ":" || isPropertySpace(char)) {
      break;
    }
  }
  let valueStart = keyEnd;
  while (isPropertySpace(line[valueStart])) valueStart++;
  const delimiter = line[valueStart];
  const separator = delimiter === ":" ? ":" : "=";
  if (delimiter === ":" || delimiter === "=") valueStart++;
  while (isPropertySpace(line[valueStart])) valueStart++;
  return { keyStart, keyEnd, valueStart, separator } as const;
}

function decodeProperty(text: string): string {
  return text.replace(
    /\\(?:u([\da-fA-F]{4})|([\s\S]))/g,
    (_, hex: string | undefined, escaped: string) => {
      if (hex !== undefined)
        return String.fromCharCode(Number.parseInt(hex, 16));
      switch (escaped) {
        case "t":
          return "\t";
        case "r":
          return "\r";
        case "n":
          return "\n";
        case "f":
          return "\f";
        default:
          return escaped;
      }
    },
  );
}

function stripInlineCommentAndCheckQuotes(rawValue: string): {
  readonly value: string;
  readonly unterminatedQuote: boolean;
} {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return { value: "", unterminatedQuote: false };
  }
  const first = trimmed[0];
  if (first === '"' || first === "'") {
    const end = closingQuote(trimmed, first, 1);
    return {
      value: end === -1 ? trimmed.slice(1) : trimmed.slice(1, end),
      unterminatedQuote: end === -1,
    };
  }
  // Unquoted value: strip trailing whitespace-preceded `;` or `#` comment.
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if ((ch === ";" || ch === "#") && i > 0 && /\s/.test(trimmed[i - 1])) {
      return {
        value: trimmed.slice(0, i).trimEnd(),
        unterminatedQuote: false,
      };
    }
  }
  return { value: trimmed, unterminatedQuote: false };
}

function findKeySeparator(line: string): {
  readonly index: number;
  readonly separator: "=" | ":";
} | null {
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "=" || ch === ":") {
      return { index: i, separator: ch };
    }
  }
  return null;
}

/**
 * Registers the built-in `"ini"` language extension point (covering `.ini`,
 * `.cfg`, `.conf`, `.env`, `.properties`), Monarch tokenizer, and language
 * configuration on `registry`.
 */
export function registerIniLanguage(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
): EditorDisposable {
  registry.register({
    id: "ini",
    extensions: [".ini", ".cfg", ".conf", ".env", ".properties"],
    filenames: [
      ".env.local",
      ".env.example",
      ".env.sample",
      ".env.template",
      ...["development", "production", "test", "staging"].flatMap((mode) => [
        ".env." + mode,
        ".env." + mode + ".local",
      ]),
    ],
    aliases: ["INI", "ini", "Properties", "dotenv"],
    mimetypes: ["text/x-ini", "text/x-properties"],
  });
  const disposables: EditorDisposable[] = [
    registry.setLanguageConfiguration("ini", INI_LANGUAGE_CONFIGURATION),
    registry.setMonarchTokensProvider("ini", INI_MONARCH_LANGUAGE),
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

/**
 * Parses and validates an INI / `.env` / `.properties` document, producing
 * diagnostics, outline symbols, folding ranges, sections, and entries.
 */
export function analyzeIniText(text: string): IniAnalysisResult {
  return analyzeIniDocument(text, "ini");
}

function analyzeIniDocument(
  text: string,
  dialect: IniDialect,
): IniAnalysisResult {
  const lines =
    dialect === "properties" ? text.split(/\r\n|[\r\n]/) : text.split(/\r?\n/);
  const entryEnds = new Map<IniEntry, number>();
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const sections: MutableSection[] = [];
  const entries: IniEntry[] = [];
  const topLevelSymbols: DocumentSymbol[] = [];

  const seenSections = new Map<string, number>();
  const seenKeysPerSection = new Map<string, Map<string, number>>();
  seenKeysPerSection.set("", new Map());

  let currentSection: MutableSection | null = null;
  // Scope for duplicate-key checks: "" before the first header.
  let sectionKey = "";
  let commentBlockStart: number | null = null;
  let commentBlockEnd = 0;

  const flushComments = () => {
    if (commentBlockStart !== null && commentBlockEnd > commentBlockStart) {
      foldingRanges.push({
        start: commentBlockStart,
        end: commentBlockEnd,
        kind: FoldingRangeKind.Comment,
      });
    }
    commentBlockStart = null;
    commentBlockEnd = 0;
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const raw = lines[i];
    const trimmed =
      dialect === "properties" ? raw.slice(propertyStart(raw)) : raw.trim();

    if (trimmed.length === 0) {
      flushComments();
      continue;
    }

    if (isComment(trimmed, dialect)) {
      if (commentBlockStart === null) commentBlockStart = lineNumber;
      commentBlockEnd = lineNumber;
      continue;
    }

    flushComments();

    if (dialect === "ini" && trimmed.startsWith("[")) {
      // Keys below a malformed header belong to no section. The bracket keeps
      // their scope apart from every real section name.
      currentSection = null;
      sectionKey = `]${lineNumber}`;
      const closeIdx = raw.indexOf("]", raw.indexOf("[") + 1);
      if (closeIdx === -1) {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: "Unclosed section header; expected ']'.",
          startLineNumber: lineNumber,
          startColumn: raw.indexOf("[") + 1,
          endLineNumber: lineNumber,
          endColumn: raw.length + 1,
        });
        continue;
      }
      const sectionName = raw.slice(raw.indexOf("[") + 1, closeIdx).trim();
      if (sectionName.length === 0) {
        diagnostics.push({
          severity: MarkerSeverity.Error,
          message: "Empty section name '[]'.",
          startLineNumber: lineNumber,
          startColumn: raw.indexOf("[") + 1,
          endLineNumber: lineNumber,
          endColumn: closeIdx + 2,
        });
        continue;
      }
      const normalized = sectionName.toLowerCase();
      sectionKey = normalized;
      const firstLine = seenSections.get(normalized);
      if (firstLine !== undefined) {
        diagnostics.push({
          severity: MarkerSeverity.Warning,
          message: `Duplicate section '[${sectionName}]' (first defined on line ${firstLine}).`,
          startLineNumber: lineNumber,
          startColumn: raw.indexOf("[") + 1,
          endLineNumber: lineNumber,
          endColumn: closeIdx + 2,
        });
      } else {
        seenSections.set(normalized, lineNumber);
        seenKeysPerSection.set(normalized, new Map());
      }
      currentSection = {
        name: sectionName,
        startLine: lineNumber,
        endLine: lineNumber,
        entries: [],
      };
      sections.push(currentSection);
      continue;
    }

    const logical = scanLogicalLine(lines, i, dialect);
    i = logical.end;
    const endLineNumber = i + 1;
    const endColumn = lines[i].length + 1;
    const properties =
      dialect === "properties" ? lexProperty(logical.text) : null;
    const sep = properties
      ? { index: properties.keyEnd, separator: properties.separator }
      : findKeySeparator(logical.text);
    if (!sep) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Missing '=' or ':' key-value separator.",
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: raw.length + 1,
      });
      continue;
    }

    const rawKey = logical.text.slice(properties?.keyStart ?? 0, sep.index);
    const key = properties ? decodeProperty(rawKey) : rawKey.trim();
    const keyStartColumn =
      (properties?.keyStart ?? rawKey.length - rawKey.trimStart().length) + 1;
    const keyEndColumn = Math.min(
      raw.length + 1,
      keyStartColumn + (properties ? rawKey.length : key.length),
    );

    if (!properties && key.length === 0) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Empty key name before separator.",
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: sep.index + 2,
      });
      continue;
    }

    const rawValue = logical.text.slice(
      properties?.valueStart ?? sep.index + 1,
    );
    const { value, unterminatedQuote } = properties
      ? { value: decodeProperty(rawValue), unterminatedQuote: false }
      : stripInlineCommentAndCheckQuotes(rawValue);
    if (unterminatedQuote) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Unterminated quoted value.",
        startLineNumber: lineNumber,
        startColumn: Math.min(raw.length + 1, sep.index + 2),
        endLineNumber,
        endColumn,
      });
    }

    let sectionKeyMap = seenKeysPerSection.get(sectionKey);
    if (!sectionKeyMap) {
      sectionKeyMap = new Map();
      seenKeysPerSection.set(sectionKey, sectionKeyMap);
    }
    const normalizedKey = dialect === "ini" ? key.toLowerCase() : key;
    const prevKeyLine = sectionKeyMap.get(normalizedKey);
    if (prevKeyLine !== undefined) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: `Duplicate key '${key}' (first defined on line ${prevKeyLine}).`,
        startLineNumber: lineNumber,
        startColumn: keyStartColumn,
        endLineNumber: lineNumber,
        endColumn: keyEndColumn,
      });
    } else {
      sectionKeyMap.set(normalizedKey, lineNumber);
    }

    const entry: IniEntry = {
      section: currentSection ? currentSection.name : null,
      key,
      value,
      lineNumber,
      keyStartColumn,
      keyEndColumn,
      separator: sep.separator,
    };
    entries.push(entry);
    entryEnds.set(entry, endLineNumber);
    if (currentSection) {
      currentSection.entries.push(entry);
      currentSection.endLine = endLineNumber;
    } else {
      topLevelSymbols.push({
        name: key,
        detail: value,
        kind: SymbolKind.Property,
        range: new Range(lineNumber, 1, endLineNumber, endColumn),
        selectionRange: new Range(
          lineNumber,
          keyStartColumn,
          lineNumber,
          keyEndColumn,
        ),
      });
    }
  }

  flushComments();

  for (const sec of sections) {
    if (sec.endLine > sec.startLine) {
      foldingRanges.push({
        start: sec.startLine,
        end: sec.endLine,
        kind: FoldingRangeKind.Region,
      });
    }
    const startLineLen = (lines[sec.startLine - 1]?.length ?? 0) + 1;
    const endLineLen = (lines[sec.endLine - 1]?.length ?? 0) + 1;
    topLevelSymbols.push({
      name: `[${sec.name}]`,
      detail: `${sec.entries.length} keys`,
      kind: SymbolKind.Namespace,
      range: new Range(sec.startLine, 1, sec.endLine, endLineLen),
      selectionRange: new Range(sec.startLine, 1, sec.startLine, startLineLen),
      children: sec.entries.map((entry) => {
        const endLine = entryEnds.get(entry) ?? entry.lineNumber;
        return {
          name: entry.key,
          detail: entry.value,
          kind: SymbolKind.Property,
          range: new Range(
            entry.lineNumber,
            1,
            endLine,
            lines[endLine - 1].length + 1,
          ),
          selectionRange: new Range(
            entry.lineNumber,
            entry.keyStartColumn,
            entry.lineNumber,
            entry.keyEndColumn,
          ),
        };
      }),
    });
  }

  return {
    diagnostics,
    symbols: topLevelSymbols,
    foldingRanges,
    sections,
    entries,
  };
}

/**
 * Formats an INI / `.env` / `.properties` document: trims trailing whitespace,
 * collapses runs of blank lines, normalizes section headers `[name]`, and
 * standardizes key-value separator spacing while preserving comments, quoted
 * values, the line ending and a final newline. The line after a trailing
 * backslash continues a value, so it stays as written.
 */
export function formatIniText(
  text: string,
  options: IniFormatOptions = {},
): string {
  return formatIniDocument(text, options, "ini");
}

function formatIniDocument(
  text: string,
  options: IniFormatOptions,
  dialect: IniDialect,
): string {
  const spaces = options.spacesAroundSeparator ?? true;
  const separator = options.separator ?? "=";
  const sepText = spaces ? ` ${separator} ` : separator;
  const lines =
    dialect === "properties" ? text.split(/\r\n|[\r\n]/) : text.split(/\r?\n/);
  const eol = text.includes("\r\n")
    ? "\r\n"
    : dialect === "properties" && !text.includes("\n") && text.includes("\r")
      ? "\r"
      : "\n";
  const out: string[] = [];
  let prevBlank = false;
  let retainedFinalEmptyLine = false;

  for (let i = 0; i < lines.length; i++) {
    const start = i;
    const raw = lines[i];
    const trimmed =
      dialect === "properties" ? raw.slice(propertyStart(raw)) : raw.trim();
    const logical = scanLogicalLine(lines, i, dialect);
    i = logical.end;
    const continuation = lines.slice(start + 1, i + 1);
    retainedFinalEmptyLine =
      continuation.length > 0 && i === lines.length - 1 && lines[i] === "";

    if (trimmed.length === 0) {
      if (out.length > 0 && !prevBlank) {
        out.push("");
        prevBlank = true;
      }
      continue;
    }
    prevBlank = false;

    if (isComment(trimmed, dialect)) {
      out.push(trimmed);
      continue;
    }

    if (trimmed.startsWith("[")) {
      const close = trimmed.indexOf("]");
      out.push(
        close === -1
          ? trimmed
          : `[${trimmed.slice(1, close).trim()}] ${trimmed.slice(close + 1).trim()}`.trimEnd(),
      );
      continue;
    }

    if (dialect === "properties") {
      if (continuation.length > 0 || hasContinuation(raw)) {
        out.push(raw, ...continuation);
      } else {
        const { keyStart, keyEnd, valueStart } = lexProperty(raw);
        const key = raw.slice(keyStart, keyEnd);
        const value = raw.slice(valueStart);
        out.push(
          value.length > 0 ? key + sepText + value : key + sepText.trimEnd(),
        );
      }
      continue;
    }

    const preserveTrailing =
      (logical.quoted && continuation.length > 0) ||
      (!hasContinuation(raw) && hasContinuation(raw.trimEnd()));
    const firstLine = preserveTrailing ? raw.trimStart() : trimmed;
    const sep = findKeySeparator(firstLine);
    if (sep) {
      const key = firstLine.slice(0, sep.index).trim();
      const val = firstLine.slice(sep.index + 1).trimStart();
      if (key.length > 0) {
        out.push(
          val.length > 0
            ? `${key}${sepText}${val}`
            : `${key}${sepText.trimEnd()}`,
          ...continuation,
        );
        continue;
      }
    }

    out.push(firstLine, ...continuation);
  }

  if (prevBlank) out.pop();

  if (
    out.length > 0 &&
    !retainedFinalEmptyLine &&
    text.slice(text.trimEnd().length).includes(eol)
  )
    out.push("");
  return out.join(eol);
}

/**
 * Registers INI document symbols, folding ranges, hover previews, completions,
 * document formatting, and live diagnostic attachment on `registry`.
 */
export function registerIniLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: IniLanguageFeaturesOptions = {},
): IniLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "ini-service";
  const languageIds = options.languageIds ?? ["ini"];
  const disposables: EditorDisposable[] = [];
  const analyze = (model: ITextModel) =>
    analyzeIniDocument(model.getValue(), dialectForPath(model.uri.path));

  for (const languageId of languageIds) {
    disposables.push(
      registry.registerDocumentSymbolProvider(languageId, {
        provideDocumentSymbols(model) {
          return analyze(model).symbols;
        },
      }),
    );

    disposables.push(
      registry.registerFoldingRangeProvider(languageId, {
        provideFoldingRanges(model) {
          return analyze(model).foldingRanges;
        },
      }),
    );

    disposables.push(
      registry.registerHoverProvider(languageId, {
        provideHover(model, position: IPosition) {
          const analysis = analyze(model);
          const sec = analysis.sections.find(
            (s) => s.startLine === position.lineNumber,
          );
          if (sec) {
            const lineLen = model.getLineMaxColumn(position.lineNumber);
            return {
              range: new Range(
                position.lineNumber,
                1,
                position.lineNumber,
                lineLen,
              ),
              contents: [
                {
                  value: `Section \`[${sec.name}]\` (${sec.entries.length} ${sec.entries.length === 1 ? "entry" : "entries"})`,
                },
              ],
            };
          }
          const entry = analysis.entries.find(
            (e) =>
              e.lineNumber === position.lineNumber &&
              position.column >= e.keyStartColumn &&
              position.column <= e.keyEndColumn,
          );
          if (!entry) return null;
          const scope = entry.section ? `[${entry.section}].` : "";
          return {
            range: new Range(
              entry.lineNumber,
              entry.keyStartColumn,
              entry.lineNumber,
              entry.keyEndColumn,
            ),
            contents: [
              {
                value: `\`${scope}${entry.key}\` = \`${entry.value}\``,
              },
            ],
          };
        },
      }),
    );

    disposables.push(
      registry.registerCompletionItemProvider(languageId, {
        triggerCharacters: ["=", ":", "["],
        provideCompletionItems(model, position: IPosition) {
          const analysis = analyze(model);
          const line = model.getLineContent(position.lineNumber);
          const before = line.slice(0, position.column - 1);
          const suggestions: CompletionItem[] = [];

          const dialect = dialectForPath(model.uri.path);
          const property =
            dialect === "properties" ? lexProperty(before) : null;
          const sepIdx = property
            ? property.keyEnd < before.length
              ? property.valueStart - 1
              : -1
            : (findKeySeparator(before)?.index ?? -1);
          if (sepIdx !== -1) {
            const prefixMatch = /([a-z0-9_.-]*)$/i.exec(
              before.slice(sepIdx + 1),
            );
            const prefixLen = prefixMatch ? prefixMatch[1].length : 0;
            const range = new Range(
              position.lineNumber,
              position.column - prefixLen,
              position.lineNumber,
              position.column,
            );
            for (const kw of VALUE_KEYWORDS) {
              suggestions.push({
                label: kw,
                kind: CompletionItemKind.Keyword,
                detail: "Boolean value",
                insertText: kw,
                range,
              });
            }
            return { suggestions };
          }

          const wordMatch = /([a-z0-9_.-]*)$/i.exec(before);
          const wordLen = wordMatch ? wordMatch[1].length : 0;
          const range = new Range(
            position.lineNumber,
            position.column - wordLen,
            position.lineNumber,
            position.column,
          );
          const seen = new Set<string>();
          for (const entry of analysis.entries) {
            if (seen.has(entry.key)) continue;
            seen.add(entry.key);
            suggestions.push({
              label: entry.key,
              kind: CompletionItemKind.Property,
              detail: entry.section ? `[${entry.section}]` : "Global key",
              insertText: entry.key,
              range,
            });
          }
          const bracket =
            before.trimStart().startsWith("[") && !before.includes("]")
              ? before.indexOf("[")
              : -1;
          const sectionRange =
            bracket === -1
              ? range
              : new Range(
                  position.lineNumber,
                  bracket + 1,
                  position.lineNumber,
                  line[position.column - 1] === "]"
                    ? position.column + 1
                    : position.column,
                );
          for (const sec of analysis.sections) {
            const label = `[${sec.name}]`;
            if (seen.has(label)) continue;
            seen.add(label);
            suggestions.push({
              label,
              kind: CompletionItemKind.Module,
              detail: "Section header",
              insertText: label,
              range: sectionRange,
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
          const dialect = dialectForPath(model.uri.path);
          const formatted = formatIniDocument(
            original,
            { spacesAroundSeparator: dialect !== "dotenv" },
            dialect,
          );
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

  const diagnostics = createLiveDiagnostics(
    (model) =>
      markerService.setModelMarkers(model, owner, analyze(model).diagnostics),
    (model) => markerService.setModelMarkers(model, owner, []),
    languageIds,
  );
  return {
    attachModel: diagnostics.attachModel,
    dispose() {
      diagnostics.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
