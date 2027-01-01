/**
 * Pure TypeScript built-in Markdown language service for `@fourjs/ui/editor`:
 * live diagnostics (unclosed code fences, broken heading anchors, undefined or
 * duplicate reference links, empty link targets), nested heading outline
 * symbols, section and fence folding ranges, clickable links, hover previews,
 * completions, and safe formatting without external workers.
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
import type { TextEdit } from "./language-config.js";
import type { LanguageRegistry } from "./language-registry.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import {
  CompletionItemInsertTextRule,
  CompletionItemKind,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
  type ILink,
} from "./provider-types.js";

/** Heading entry extracted by {@link analyzeMarkdownText}. */
export interface MarkdownHeading {
  readonly level: number;
  readonly text: string;
  readonly slug: string;
  readonly lineNumber: number;
}

/** Structural analysis result returned by {@link analyzeMarkdownText}. */
export interface MarkdownAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly links: ILink[];
  readonly headings: MarkdownHeading[];
  readonly references: ReadonlyMap<string, string>;
}

/** Options accepted by {@link registerMarkdownLanguageFeatures}. */
export interface MarkdownLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"markdown-service"`. */
  readonly owner?: string;
}

/** Disposable handle returned by {@link registerMarkdownLanguageFeatures}. */
export interface MarkdownLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live diagnostics to a Markdown text model. */
  attachModel(model: ITextModel): EditorDisposable;
}

interface HeadingNode {
  readonly level: number;
  readonly lineNumber: number;
  readonly text: string;
  readonly children: HeadingNode[];
  endLine: number;
}

interface ReferenceUsage {
  readonly id: string;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

interface AnchorUsage {
  readonly slug: string;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function matchFence(line: string): { marker: string; count: number } | null {
  const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
  if (!m) return null;
  const seq = m[1];
  return { marker: seq[0], count: seq.length };
}

function isClosingFence(
  line: string,
  fence: { marker: string; count: number },
): boolean {
  const trimmed = line.trim();
  if (trimmed.length < fence.count) return false;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] !== fence.marker) return false;
  }
  return true;
}

function toDocumentSymbol(
  node: HeadingNode,
  lines: readonly string[],
): DocumentSymbol {
  const headerLen = (lines[node.lineNumber - 1]?.length ?? 0) + 1;
  const endLen = (lines[node.endLine - 1]?.length ?? 0) + 1;
  return {
    name: node.text,
    detail: `H${node.level}`,
    kind: SymbolKind.String,
    range: new Range(node.lineNumber, 1, node.endLine, endLen),
    selectionRange: new Range(node.lineNumber, 1, node.lineNumber, headerLen),
    children: node.children.map((child) => toDocumentSymbol(child, lines)),
  };
}

/**
 * Analyzes Markdown source into nested heading symbols, section and code-fence
 * folding ranges, clickable links, reference definitions, and diagnostics.
 */
export function analyzeMarkdownText(text: string): MarkdownAnalysisResult {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const links: ILink[] = [];
  const headings: MarkdownHeading[] = [];
  const slugCounts = new Map<string, number>();
  const validSlugs = new Set<string>();
  const references = new Map<string, string>();
  const refUsages: ReferenceUsage[] = [];
  const anchorUsages: AnchorUsage[] = [];

  const rootHeadings: HeadingNode[] = [];
  const headingStack: HeadingNode[] = [];
  let activeFence: { marker: string; count: number; startLine: number } | null =
    null;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const line = lines[idx];

    if (activeFence) {
      if (isClosingFence(line, activeFence)) {
        if (lineNumber > activeFence.startLine) {
          foldingRanges.push({
            start: activeFence.startLine,
            end: lineNumber,
            kind: FoldingRangeKind.Region,
          });
        }
        activeFence = null;
      }
      continue;
    }

    const fence = matchFence(line);
    if (fence) {
      activeFence = { ...fence, startLine: lineNumber };
      continue;
    }

    const headingMatch = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      const baseSlug = slugifyHeading(headingText);
      const count = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, count + 1);
      const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
      validSlugs.add(slug);
      headings.push({ level, text: headingText, slug, lineNumber });

      while (
        headingStack.length > 0 &&
        headingStack[headingStack.length - 1].level >= level
      ) {
        const closed = headingStack.pop()!;
        closed.endLine = lineNumber - 1;
      }
      const node: HeadingNode = {
        level,
        lineNumber,
        text: headingText,
        children: [],
        endLine: lines.length,
      };
      if (headingStack.length > 0) {
        headingStack[headingStack.length - 1].children.push(node);
      } else {
        rootHeadings.push(node);
      }
      headingStack.push(node);
      continue;
    }

    const refDefMatch = /^\s{0,3}\[([^\]]+)\]:\s*(\S+)/.exec(line);
    if (refDefMatch) {
      const id = refDefMatch[1].trim().toLowerCase();
      const url = refDefMatch[2].replace(/^<|>$/g, "");
      if (references.has(id)) {
        diagnostics.push({
          severity: MarkerSeverity.Warning,
          message: `Duplicate link reference definition "${id}".`,
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: line.length + 1,
          source: "markdown",
        });
      } else {
        references.set(id, url);
      }
      const urlCol = line.indexOf(refDefMatch[2]) + 1;
      links.push({
        range: new Range(
          lineNumber,
          urlCol,
          lineNumber,
          urlCol + refDefMatch[2].length,
        ),
        url,
      });
      continue;
    }

    // Inline links: [label](target)
    const inlineLinkRe = /\[([^\]]*)\]\(([^)]*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = inlineLinkRe.exec(line)) !== null) {
      const target = m[2].trim();
      const targetStart = m.index + m[1].length + 4;
      const targetEnd = targetStart + m[2].length;
      if (target.length === 0) {
        diagnostics.push({
          severity: MarkerSeverity.Warning,
          message: "Empty link target.",
          startLineNumber: lineNumber,
          startColumn: m.index + 1,
          endLineNumber: lineNumber,
          endColumn: m.index + m[0].length + 1,
          source: "markdown",
        });
      } else if (target.startsWith("#")) {
        anchorUsages.push({
          slug: target.slice(1).toLowerCase(),
          lineNumber,
          startColumn: targetStart,
          endColumn: targetEnd,
        });
      } else {
        const url = target.split(/\s+/)[0];
        links.push({
          range: new Range(
            lineNumber,
            targetStart,
            lineNumber,
            targetStart + url.length,
          ),
          url,
        });
      }
    }

    // Reference links: [label][id]
    const refLinkRe = /\[([^\]]+)\]\[([^\]]+)\]/g;
    while ((m = refLinkRe.exec(line)) !== null) {
      const id = m[2].trim().toLowerCase();
      const idStart = m.index + m[1].length + 4;
      refUsages.push({
        id,
        lineNumber,
        startColumn: idStart,
        endColumn: idStart + m[2].length,
      });
    }

    // Autolinks: <https://...>
    const autoLinkRe = /<(https?:\/\/[^\s>]+)>/g;
    while ((m = autoLinkRe.exec(line)) !== null) {
      const url = m[1];
      const col = m.index + 2;
      links.push({
        range: new Range(lineNumber, col, lineNumber, col + url.length),
        url,
      });
    }
  }

  if (activeFence) {
    const startLen = (lines[activeFence.startLine - 1]?.length ?? 0) + 1;
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: "Unclosed fenced code block.",
      startLineNumber: activeFence.startLine,
      startColumn: 1,
      endLineNumber: activeFence.startLine,
      endColumn: startLen,
      source: "markdown",
    });
  }

  while (headingStack.length > 0) {
    headingStack.pop()!.endLine = lines.length;
  }

  const collectFolds = (nodes: readonly HeadingNode[]): void => {
    for (const node of nodes) {
      if (node.endLine > node.lineNumber) {
        foldingRanges.push({
          start: node.lineNumber,
          end: node.endLine,
          kind: FoldingRangeKind.Region,
        });
      }
      collectFolds(node.children);
    }
  };
  collectFolds(rootHeadings);

  for (const usage of refUsages) {
    const url = references.get(usage.id);
    if (url === undefined) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: `Undefined link reference "${usage.id}".`,
        startLineNumber: usage.lineNumber,
        startColumn: usage.startColumn,
        endLineNumber: usage.lineNumber,
        endColumn: usage.endColumn,
        source: "markdown",
      });
    } else {
      links.push({
        range: new Range(
          usage.lineNumber,
          usage.startColumn,
          usage.lineNumber,
          usage.endColumn,
        ),
        url,
      });
    }
  }

  for (const anchor of anchorUsages) {
    if (!validSlugs.has(anchor.slug)) {
      diagnostics.push({
        severity: MarkerSeverity.Warning,
        message: `Heading anchor "#${anchor.slug}" does not match any heading.`,
        startLineNumber: anchor.lineNumber,
        startColumn: anchor.startColumn,
        endLineNumber: anchor.lineNumber,
        endColumn: anchor.endColumn,
        source: "markdown",
      });
    }
  }

  const symbols = rootHeadings.map((node) => toDocumentSymbol(node, lines));
  return { diagnostics, symbols, foldingRanges, links, headings, references };
}

/**
 * Formats Markdown text outside fenced code blocks: ensures a space after ATX
 * `#` headings, collapses runs of multiple blank lines into one, and trims
 * trailing whitespace while preserving two-space hard line breaks.
 */
export function formatMarkdownText(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let activeFence: { marker: string; count: number } | null = null;
  let prevBlank = false;

  for (const rawLine of lines) {
    if (activeFence) {
      out.push(rawLine);
      if (isClosingFence(rawLine, activeFence)) {
        activeFence = null;
      }
      prevBlank = false;
      continue;
    }

    const fence = matchFence(rawLine);
    if (fence) {
      activeFence = fence;
      out.push(rawLine.trimEnd());
      prevBlank = false;
      continue;
    }

    if (rawLine.trim().length === 0) {
      if (!prevBlank && out.length > 0) {
        out.push("");
        prevBlank = true;
      }
      continue;
    }
    prevBlank = false;

    const missingSpaceHeading = /^(\s{0,3})(#{1,6})([^#\s].*)$/.exec(rawLine);
    if (missingSpaceHeading) {
      out.push(
        `${missingSpaceHeading[1]}${missingSpaceHeading[2]} ${missingSpaceHeading[3].trimEnd()}`,
      );
      continue;
    }

    const hardBreak = / {2}$/.test(rawLine) && !/ {3}$/.test(rawLine);
    out.push(hardBreak ? `${rawLine.trimEnd()}  ` : rawLine.trimEnd());
  }

  return out.join("\n");
}

function getReferenceAtPosition(
  line: string,
  col: number,
  references: ReadonlyMap<string, string>,
): { id: string; url: string; startCol: number; endCol: number } | null {
  const refRe = /\[([^\]]+)\]\[([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = refRe.exec(line)) !== null) {
    const startCol = m.index + 1;
    const endCol = m.index + m[0].length + 1;
    if (col >= startCol && col <= endCol) {
      const id = m[2].trim().toLowerCase();
      const url = references.get(id);
      if (url !== undefined) {
        return { id, url, startCol, endCol };
      }
    }
  }
  return null;
}

/**
 * Registers built-in pure TypeScript Markdown language providers on `registry`
 * and returns a disposable handle supporting live diagnostics attachment.
 */
export function registerMarkdownLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: MarkdownLanguageFeaturesOptions = {},
): MarkdownLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "markdown-service";
  const disposables: EditorDisposable[] = [];

  disposables.push(
    registry.registerDocumentSymbolProvider("markdown", {
      provideDocumentSymbols(model) {
        return analyzeMarkdownText(model.getValue()).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerFoldingRangeProvider("markdown", {
      provideFoldingRanges(model) {
        return analyzeMarkdownText(model.getValue()).foldingRanges;
      },
    }),
  );

  disposables.push(
    registry.registerLinkProvider("markdown", {
      provideLinks(model) {
        return { links: analyzeMarkdownText(model.getValue()).links };
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("markdown", {
      provideHover(model, position: IPosition) {
        const analysis = analyzeMarkdownText(model.getValue());
        const line = model.getLineContent(position.lineNumber);
        const ref = getReferenceAtPosition(
          line,
          position.column,
          analysis.references,
        );
        if (!ref) return null;
        return {
          range: new Range(
            position.lineNumber,
            ref.startCol,
            position.lineNumber,
            ref.endCol,
          ),
          contents: [{ value: `Reference \`[${ref.id}]\`: ${ref.url}` }],
        };
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("markdown", {
      triggerCharacters: ["#", "[", "`"],
      provideCompletionItems(model, position: IPosition) {
        const analysis = analyzeMarkdownText(model.getValue());
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);
        const suggestions: CompletionItem[] = [];

        const anchorMatch = /#([a-z0-9-]*)$/i.exec(before);
        if (anchorMatch) {
          const range = new Range(
            position.lineNumber,
            position.column - anchorMatch[0].length,
            position.lineNumber,
            position.column,
          );
          for (const heading of analysis.headings) {
            suggestions.push({
              label: `#${heading.slug}`,
              kind: CompletionItemKind.Reference,
              detail: heading.text,
              insertText: `#${heading.slug}`,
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
        for (const [id, url] of analysis.references) {
          suggestions.push({
            label: `[${id}]`,
            kind: CompletionItemKind.Reference,
            detail: url,
            insertText: `[${id}]`,
            range,
          });
        }
        suggestions.push(
          {
            label: "codeblock",
            kind: CompletionItemKind.Snippet,
            detail: "Fenced code block",
            insertText: "```${1:ts}\n$0\n```",
            insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          },
          {
            label: "table",
            kind: CompletionItemKind.Snippet,
            detail: "Markdown table",
            insertText:
              "| ${1:Column A} | ${2:Column B} |\n| --- | --- |\n| $0 |  |",
            insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          },
        );
        return { suggestions };
      },
    }),
  );

  disposables.push(
    registry.registerDocumentFormattingEditProvider("markdown", {
      provideDocumentFormattingEdits(model): TextEdit[] {
        const original = model.getValue();
        const formatted = formatMarkdownText(original);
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
        const { diagnostics } = analyzeMarkdownText(model.getValue());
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
