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
    let escaped = false;
    for (let i = 1; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\" && first === '"') {
        escaped = true;
        continue;
      }
      if (ch === first) {
        return { value: trimmed.slice(1, i), unterminatedQuote: false };
      }
    }
    return { value: trimmed.slice(1), unterminatedQuote: true };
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
  const lines = text.split(/\r?\n/);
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
    const trimmed = raw.trim();

    if (trimmed.length === 0) {
      flushComments();
      continue;
    }

    if (trimmed.startsWith(";") || trimmed.startsWith("#")) {
      if (commentBlockStart === null) commentBlockStart = lineNumber;
      commentBlockEnd = lineNumber;
      continue;
    }

    flushComments();

    if (trimmed.startsWith("[")) {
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

    const sep = findKeySeparator(raw);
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

    const rawKey = raw.slice(0, sep.index);
    const key = rawKey.trim();
    const keyStartColumn = rawKey.length - rawKey.trimStart().length + 1;
    const keyEndColumn = keyStartColumn + key.length;

    if (key.length === 0) {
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

    const { value, unterminatedQuote } = stripInlineCommentAndCheckQuotes(
      raw.slice(sep.index + 1),
    );
    if (unterminatedQuote) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: "Unterminated quoted value.",
        startLineNumber: lineNumber,
        startColumn: sep.index + 2,
        endLineNumber: lineNumber,
        endColumn: raw.length + 1,
      });
    }

    let sectionKeyMap = seenKeysPerSection.get(sectionKey);
    if (!sectionKeyMap) {
      sectionKeyMap = new Map();
      seenKeysPerSection.set(sectionKey, sectionKeyMap);
    }
    const normalizedKey = key.toLowerCase();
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
    if (currentSection) {
      currentSection.entries.push(entry);
      currentSection.endLine = lineNumber;
    } else {
      topLevelSymbols.push({
        name: key,
        detail: value,
        kind: SymbolKind.Property,
        range: new Range(lineNumber, 1, lineNumber, raw.length + 1),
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
      children: sec.entries.map((entry) => ({
        name: entry.key,
        detail: entry.value,
        kind: SymbolKind.Property,
        range: new Range(
          entry.lineNumber,
          1,
          entry.lineNumber,
          (lines[entry.lineNumber - 1]?.length ?? 0) + 1,
        ),
        selectionRange: new Range(
          entry.lineNumber,
          entry.keyStartColumn,
          entry.lineNumber,
          entry.keyEndColumn,
        ),
      })),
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
  const spaces = options.spacesAroundSeparator ?? true;
  const separator = options.separator ?? "=";
  const sepText = spaces ? ` ${separator} ` : separator;
  const lines = text.split(/\r?\n/);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const out: string[] = [];
  let prevBlank = false;
  let continued = false;

  for (const raw of lines) {
    const trimmed = raw.trim();
    const isContinuation: boolean = continued;
    continued =
      /(?:^|[^\\])(?:\\\\)*\\$/.test(raw) &&
      (isContinuation || !/^[;#[]/.test(trimmed));
    if (isContinuation) {
      out.push(raw);
      prevBlank = false;
      continue;
    }
    if (trimmed.length === 0) {
      if (out.length > 0 && !prevBlank) {
        out.push("");
        prevBlank = true;
      }
      continue;
    }
    prevBlank = false;

    if (trimmed.startsWith(";") || trimmed.startsWith("#")) {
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

    const sep = findKeySeparator(trimmed);
    if (sep) {
      const key = trimmed.slice(0, sep.index).trim();
      const val = trimmed.slice(sep.index + 1).trim();
      if (key.length > 0) {
        out.push(
          val.length > 0
            ? `${key}${sepText}${val}`
            : `${key}${sepText.trimEnd()}`,
        );
        continue;
      }
    }

    out.push(trimmed);
  }

  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }

  if (out.length > 0 && text.slice(text.trimEnd().length).includes("\n"))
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

  for (const languageId of languageIds) {
    disposables.push(
      registry.registerDocumentSymbolProvider(languageId, {
        provideDocumentSymbols(model) {
          return analyzeIniText(model.getValue()).symbols;
        },
      }),
    );

    disposables.push(
      registry.registerFoldingRangeProvider(languageId, {
        provideFoldingRanges(model) {
          return analyzeIniText(model.getValue()).foldingRanges;
        },
      }),
    );

    disposables.push(
      registry.registerHoverProvider(languageId, {
        provideHover(model, position: IPosition) {
          const analysis = analyzeIniText(model.getValue());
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
          const analysis = analyzeIniText(model.getValue());
          const line = model.getLineContent(position.lineNumber);
          const before = line.slice(0, position.column - 1);
          const suggestions: CompletionItem[] = [];

          const sepIdx = Math.max(before.indexOf("="), before.indexOf(":"));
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
          for (const sec of analysis.sections) {
            const label = `[${sec.name}]`;
            if (seen.has(label)) continue;
            seen.add(label);
            suggestions.push({
              label,
              kind: CompletionItemKind.Module,
              detail: "Section header",
              insertText: label,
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
          // A shell rejects spaces around "=" in a .env file.
          const isEnv = /\.env(?:\.[^/]*)?$/.test(model.uri.path);
          const formatted = formatIniText(original, {
            spacesAroundSeparator: !isEnv,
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
  }

  const attachedHandles = new Set<EditorDisposable>();

  return {
    attachModel(model: ITextModel): EditorDisposable {
      const refresh = () => {
        const { diagnostics } = analyzeIniText(model.getValue());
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
