/**
 * Code folding data types, marker defaults, and O(N) indent/comment/marker
 * folding range computation for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Off-side indent stack
 * folding and marker/comment/indent priority semantics are compatible with the
 * MIT-licensed Monaco Editor / VS Code folding architecture.
 */

import type { ITextModel } from "../model/text-model-types.js";
import type { CancellationToken } from "../model/uri-events.js";
import type { HiddenLineRange } from "../view/word-wrap.js";

/** Space character code (`' '`). */
const CHAR_SPACE = 32;

/** Horizontal tab character code (`'\t'`). */
const CHAR_TAB = 9;

/** Default maximum number of folding ranges retained per model. */
const DEFAULT_MAX_FOLDING_RANGES = 5000;

/** Matches a line beginning with a `//` single-line comment. */
const SLASH_COMMENT_RE = /^\s*\/\//;

/** Matches a line beginning with a `#` single-line comment. */
const HASH_COMMENT_RE = /^\s*#/;

/** Matches a line beginning with a C-style `/*` block comment. */
const BLOCK_COMMENT_START_RE = /^\s*\/\*/;

/**
 * Standard semantic kinds for {@link FoldingRange} regions, compatible with
 * Monaco Editor's `FoldingRangeKind`.
 */
export const FoldingRangeKind = {
  /** Folding range covering a comment block. */
  Comment: "comment",
  /** Folding range covering an imports section. */
  Imports: "imports",
  /** Folding range delimited by explicit `#region` / `#endregion` markers. */
  Region: "region",
} as const;

/**
 * Union of standard {@link FoldingRangeKind} string literal values.
 */
export type FoldingRangeKind =
  (typeof FoldingRangeKind)[keyof typeof FoldingRangeKind];

/**
 * Raw 1-based inclusive folding range returned by indent analysis or a
 * {@link FoldingRangeProvider}. Collapsing a range keeps `start` visible and
 * hides lines `start + 1 .. end`.
 */
export interface FoldingRange {
  /** 1-based inclusive start line number (header line, remains visible when collapsed). */
  readonly start: number;
  /** 1-based inclusive end line number (last line hidden when collapsed). */
  readonly end: number;
  /** Optional semantic kind (e.g. {@link FoldingRangeKind.Comment}, {@link FoldingRangeKind.Imports}, {@link FoldingRangeKind.Region}). */
  readonly kind?: FoldingRangeKind | (string & Record<never, never>);
}

/**
 * Regular expressions matching opening and closing lines of explicit marker
 * folding regions (such as `#region` / `#endregion`).
 */
export interface FoldingMarkers {
  /** Regular expression matching the opening line of a marker folding region. */
  readonly start: RegExp;
  /** Regular expression matching the closing line of a marker folding region. */
  readonly end: RegExp;
}

/**
 * Context passed to {@link FoldingRangeProvider.provideFoldingRanges}.
 */
export interface FoldingContext {
  /** Optional maximum number of folding ranges requested by the controller. */
  readonly maxRanges?: number;
}

/**
 * Language or syntax provider capable of supplying custom folding ranges for a
 * text model, either synchronously or asynchronously.
 */
export interface FoldingRangeProvider {
  /**
   * Computes folding ranges for `model`. Returning `null` or `undefined`
   * signals the controller to fall back to indent-based folding; returning an
   * empty array explicitly produces zero folding ranges.
   */
  provideFoldingRanges(
    model: ITextModel,
    context: FoldingContext,
    token: CancellationToken,
  ):
    | readonly FoldingRange[]
    | null
    | undefined
    | Promise<readonly FoldingRange[] | null | undefined>;
}

/**
 * Managed folding region tracked by `FoldingController`, including
 * collapsed state and 1-based nesting depth.
 */
export interface FoldingRegion {
  /** 1-based inclusive start line number (remains visible when collapsed). */
  readonly startLineNumber: number;
  /** 1-based inclusive end line number (last line hidden when collapsed). */
  readonly endLineNumber: number;
  /** `true` when lines `startLineNumber + 1 .. endLineNumber` are currently hidden. */
  readonly isCollapsed: boolean;
  /** Optional semantic kind (e.g. `"comment"`, `"imports"`, `"region"`). */
  readonly kind?: string;
  /** 1-based nesting depth (`1` for top-level regions, `2` for directly nested regions, etc.). */
  readonly level: number;
}

/**
 * Event payload emitted by `FoldingController.onDidChangeFolding`
 * whenever folding regions or collapsed hidden line ranges change.
 */
export interface IFoldingChangedEvent {
  /** Ordered snapshot of all active folding regions. */
  readonly regions: readonly FoldingRegion[];
  /** Merged, sorted hidden line ranges derived from collapsed regions. */
  readonly hiddenRanges: readonly HiddenLineRange[];
}

/**
 * Options accepted by {@link computeIndentFoldingRanges}.
 */
export interface IndentFoldingOptions {
  /** Number of visual columns per tab character. Defaults to `model.getOptions().tabSize`. */
  readonly tabSize?: number;
  /** Custom marker regexes, or `null` to disable marker folding. Defaults to {@link DEFAULT_FOLDING_MARKERS}. */
  readonly markers?: FoldingMarkers | null;
  /** Maximum number of folding ranges returned. Defaults to `5000`. */
  readonly maxRanges?: number;
}

/**
 * Configuration options accepted by `FoldingController`.
 */
export interface FoldingControllerOptions {
  /** Custom marker regexes, or `null` to disable marker folding. Defaults to {@link DEFAULT_FOLDING_MARKERS}. */
  readonly markers?: FoldingMarkers | null;
  /** Optional custom {@link FoldingRangeProvider} overriding indent-based computation. */
  readonly provider?: FoldingRangeProvider | null;
  /** Maximum number of folding ranges retained. Defaults to `5000`. */
  readonly maxRanges?: number;
}

/**
 * Default start/end marker regular expressions recognizing `// #region`,
 * `// region`, `#region`, `# region`, `/* #region *\/`, and `<!-- #region -->`
 * (and their matching `endregion` delimiters).
 */
export const DEFAULT_FOLDING_MARKERS: FoldingMarkers = {
  start:
    /^\s*(?:\/\/\s*#?region\b|#\s*region\b|\/\*\s*#?region\b|<!--\s*#?region\b)/,
  end: /^\s*(?:\/\/\s*#?endregion\b|#\s*endregion\b|\/\*\s*#?endregion\b|<!--\s*#?endregion\b)/,
};

interface IndentStackEntry {
  readonly line: number;
  readonly indent: number;
}

type LineCommentStyle = "slash" | "hash" | null;

function normalizeTabSize(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return Math.max(1, Math.floor(fallback));
  }
  const floored = Math.floor(value);
  return floored >= 1 ? floored : 1;
}

/** Normalizes the configured `maxRanges` cap to a non-negative integer. */
export function normalizeMaxRanges(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_MAX_FOLDING_RANGES;
  }
  const floored = Math.floor(value);
  return floored >= 0 ? floored : 0;
}

function testMarker(regex: RegExp, line: string): boolean {
  if (regex.global || regex.sticky) {
    regex.lastIndex = 0;
  }
  return regex.test(line);
}

/**
 * Returns the visual indentation column count of `lineContent`, or `-1` if the
 * line is empty or consists solely of spaces and tabs.
 */
function computeLineIndent(lineContent: string, tabSize: number): number {
  let indent = 0;
  for (let i = 0; i < lineContent.length; i++) {
    const code = lineContent.charCodeAt(i);
    if (code === CHAR_SPACE) {
      indent += 1;
    } else if (code === CHAR_TAB) {
      indent += tabSize - (indent % tabSize);
    } else {
      return indent;
    }
  }
  return -1;
}

function detectLineCommentStyle(lineContent: string): LineCommentStyle {
  if (SLASH_COMMENT_RE.test(lineContent)) {
    return "slash";
  }
  if (HASH_COMMENT_RE.test(lineContent)) {
    return "hash";
  }
  return null;
}

/**
 * Computes 1-based nesting levels for ranges sorted by `start` ascending, and
 * enforces `maxRanges` by preferring shallower nesting levels first before
 * returning results sorted by `start` ascending.
 */
export function limitFoldingRanges(
  sortedRanges: readonly FoldingRange[],
  maxRanges: number,
): FoldingRange[] {
  if (sortedRanges.length <= maxRanges) {
    return sortedRanges.slice();
  }

  const levels = new Int32Array(sortedRanges.length);
  const stack: number[] = [];

  for (let i = 0; i < sortedRanges.length; i++) {
    const end = sortedRanges[i].end;
    while (stack.length > 0 && stack[stack.length - 1] < end) {
      stack.pop();
    }
    levels[i] = stack.length + 1;
    stack.push(end);
  }

  const indices = new Array<number>(sortedRanges.length);
  for (let i = 0; i < sortedRanges.length; i++) {
    indices[i] = i;
  }
  indices.sort((a, b) => levels[a] - levels[b] || a - b);

  const keptIndices = indices.slice(0, maxRanges);
  keptIndices.sort((a, b) => a - b);

  const result: FoldingRange[] = new Array<FoldingRange>(keptIndices.length);
  for (let i = 0; i < keptIndices.length; i++) {
    result[i] = sortedRanges[keptIndices[i]];
  }
  return result;
}

/**
 * Computes indent-based folding ranges, explicit `#region`/`#endregion` marker
 * ranges, consecutive `//`/`#` comment block ranges, and multi-line `/* ... *\/`
 * comment ranges in O(N) time over `model`.
 *
 * Blank lines attach to an enclosing indented block only when followed by a
 * non-blank line at deeper indentation; trailing blank lines are excluded.
 * Ranges sharing the same start line are deduplicated with priority:
 * marker ranges > comment ranges > indent ranges. The returned array is sorted
 * by `start` ascending and capped at `maxRanges` (default `5000`).
 */
export function computeIndentFoldingRanges(
  model: ITextModel,
  options: IndentFoldingOptions = {},
): FoldingRange[] {
  const lineCount = model.getLineCount();
  const maxRanges = normalizeMaxRanges(options.maxRanges);
  if (lineCount <= 1 || maxRanges <= 0) {
    return [];
  }

  const tabSize = normalizeTabSize(options.tabSize, model.getOptions().tabSize);
  const markers =
    options.markers === undefined ? DEFAULT_FOLDING_MARKERS : options.markers;

  const indentRanges: FoldingRange[] = [];
  const commentRanges: FoldingRange[] = [];
  const markerRanges: FoldingRange[] = [];

  const indentStack: IndentStackEntry[] = [];
  const markerStack: number[] = [];

  let lastNonBlankLine = 0;
  let commentRunStyle: LineCommentStyle = null;
  let commentRunStart = 0;
  let commentRunEnd = 0;
  let blockCommentStart = 0;

  const flushLineCommentRun = (): void => {
    if (commentRunStyle !== null && commentRunEnd > commentRunStart) {
      commentRanges.push({
        start: commentRunStart,
        end: commentRunEnd,
        kind: FoldingRangeKind.Comment,
      });
    }
    commentRunStyle = null;
    commentRunStart = 0;
    commentRunEnd = 0;
  };

  for (let line = 1; line <= lineCount; line++) {
    const content = model.getLineContent(line);

    // 1. Marker detection (#region / #endregion).
    let isMarkerLine = false;
    if (markers !== null) {
      if (testMarker(markers.start, content)) {
        isMarkerLine = true;
        markerStack.push(line);
      } else if (testMarker(markers.end, content)) {
        isMarkerLine = true;
        if (markerStack.length > 0) {
          const startLine = markerStack.pop()!;
          markerRanges.push({
            start: startLine,
            end: line,
            kind: FoldingRangeKind.Region,
          });
        }
      }
    }

    // 2. Comment block detection (multi-line /* ... */ and consecutive // or #).
    if (isMarkerLine) {
      flushLineCommentRun();
    } else if (blockCommentStart > 0) {
      if (content.includes("*/")) {
        commentRanges.push({
          start: blockCommentStart,
          end: line,
          kind: FoldingRangeKind.Comment,
        });
        blockCommentStart = 0;
      }
    } else if (BLOCK_COMMENT_START_RE.test(content)) {
      flushLineCommentRun();
      const openIdx = content.indexOf("/*");
      if (content.indexOf("*/", openIdx + 2) === -1) {
        blockCommentStart = line;
      }
    } else {
      const style = detectLineCommentStyle(content);
      if (style !== null) {
        if (style === commentRunStyle) {
          commentRunEnd = line;
        } else {
          flushLineCommentRun();
          commentRunStyle = style;
          commentRunStart = line;
          commentRunEnd = line;
        }
      } else {
        flushLineCommentRun();
      }
    }

    // 3. O(N) off-side indentation stack (skipping blank lines).
    const indent = computeLineIndent(content, tabSize);
    if (indent === -1) {
      continue;
    }

    while (
      indentStack.length > 0 &&
      indentStack[indentStack.length - 1].indent >= indent
    ) {
      const top = indentStack.pop()!;
      if (lastNonBlankLine > top.line) {
        indentRanges.push({
          start: top.line,
          end: lastNonBlankLine,
        });
      }
    }

    indentStack.push({ line, indent });
    lastNonBlankLine = line;
  }

  flushLineCommentRun();

  while (indentStack.length > 0) {
    const top = indentStack.pop()!;
    if (lastNonBlankLine > top.line) {
      indentRanges.push({
        start: top.line,
        end: lastNonBlankLine,
      });
    }
  }

  // Deduplicate by start line with priority: marker > comment > indent.
  const byStart = new Map<number, FoldingRange>();
  for (const range of indentRanges) {
    byStart.set(range.start, range);
  }
  for (const range of commentRanges) {
    byStart.set(range.start, range);
  }
  for (const range of markerRanges) {
    byStart.set(range.start, range);
  }

  const merged = Array.from(byStart.values());
  merged.sort((a, b) => a.start - b.start);

  return limitFoldingRanges(merged, maxRanges);
}
