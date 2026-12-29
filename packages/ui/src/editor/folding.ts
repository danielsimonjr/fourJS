/**
 * Code folding engine for the `@fourjs/ui` code editor subsystem: indent-based
 * range computation, `#region`/`#endregion` marker folding, consecutive and
 * block comment folding, synchronous/asynchronous {@link FoldingRangeProvider}
 * integration, fold/unfold/level commands, edit tracking, hidden-range
 * projection, and sticky scroll scope extraction.
 *
 * Original native TypeScript implementation for fourJS. Off-side indent stack
 * folding, marker/provider priority semantics, and folding region lifecycle
 * design are compatible with the MIT-licensed Monaco Editor / VS Code folding
 * architecture.
 */

import type { ITextModel } from "./text-model.js";
import {
  CancellationTokenSource,
  EventSignal,
  type CancellationToken,
  type EditorDisposable,
  type IEvent,
  type IModelContentChange,
  type IModelContentChangedEvent,
} from "./types.js";
import type { FoldGutterState } from "./view-renderer.js";
import type { HiddenLineRange, StickyScrollScope } from "./viewport.js";

/** Space character code (`' '`). */
const CHAR_SPACE = 32;

/** Horizontal tab character code (`'\t'`). */
const CHAR_TAB = 9;

/** Carriage return character code (`'\r'`). */
const CHAR_CR = 13;

/** Line feed character code (`'\n'`). */
const CHAR_LF = 10;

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
 * Managed folding region tracked by {@link FoldingController}, including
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
 * Event payload emitted by {@link FoldingController.onDidChangeFolding}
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
 * Configuration options accepted by {@link FoldingController}.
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

interface MutableRegion {
  startLineNumber: number;
  endLineNumber: number;
  isCollapsed: boolean;
  kind?: string;
  level: number;
}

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

function normalizeMaxRanges(value: number | undefined): number {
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

function countNewLines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === CHAR_LF) {
      count++;
    } else if (code === CHAR_CR) {
      count++;
      if (i + 1 < text.length && text.charCodeAt(i + 1) === CHAR_LF) {
        i++;
      }
    }
  }
  return count;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/**
 * Computes 1-based nesting levels for ranges sorted by `start` ascending, and
 * enforces `maxRanges` by preferring shallower nesting levels first before
 * returning results sorted by `start` ascending.
 */
function limitFoldingRanges(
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

function sanitizeAndNormalizeRanges(
  rawRanges: readonly FoldingRange[],
  lineCount: number,
  maxRanges: number,
): FoldingRange[] {
  if (lineCount <= 1 || maxRanges <= 0 || rawRanges.length === 0) {
    return [];
  }

  const byStart = new Map<number, FoldingRange>();
  for (const raw of rawRanges) {
    if (!Number.isFinite(raw.start) || !Number.isFinite(raw.end)) {
      continue;
    }
    const start = Math.max(1, Math.floor(raw.start));
    const end = Math.min(lineCount, Math.floor(raw.end));
    if (start >= end) {
      continue;
    }
    if (!byStart.has(start)) {
      byStart.set(
        start,
        raw.kind !== undefined
          ? { start, end, kind: raw.kind }
          : { start, end },
      );
    }
  }

  const sorted = Array.from(byStart.values());
  sorted.sort((a, b) => a.start - b.start);
  return limitFoldingRanges(sorted, maxRanges);
}

function assignNestingLevels(regions: MutableRegion[]): void {
  const stack: number[] = [];
  for (const region of regions) {
    while (stack.length > 0 && stack[stack.length - 1] < region.endLineNumber) {
      stack.pop();
    }
    region.level = stack.length + 1;
    stack.push(region.endLineNumber);
  }
}

function buildHiddenRanges(
  regions: readonly MutableRegion[],
): HiddenLineRange[] {
  const merged: HiddenLineRange[] = [];
  for (const region of regions) {
    if (!region.isCollapsed) {
      continue;
    }
    const hiddenStart = region.startLineNumber + 1;
    const hiddenEnd = region.endLineNumber;
    if (merged.length === 0) {
      merged.push({ startLineNumber: hiddenStart, endLineNumber: hiddenEnd });
    } else {
      const last = merged[merged.length - 1];
      if (hiddenStart <= last.endLineNumber + 1) {
        merged[merged.length - 1] = {
          startLineNumber: last.startLineNumber,
          endLineNumber: Math.max(last.endLineNumber, hiddenEnd),
        };
      } else {
        merged.push({ startLineNumber: hiddenStart, endLineNumber: hiddenEnd });
      }
    }
  }
  return merged;
}

function regionsSnapshotEqual(
  a: readonly MutableRegion[],
  b: readonly MutableRegion[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (
      ra.startLineNumber !== rb.startLineNumber ||
      ra.endLineNumber !== rb.endLineNumber ||
      ra.isCollapsed !== rb.isCollapsed ||
      ra.kind !== rb.kind ||
      ra.level !== rb.level
    ) {
      return false;
    }
  }
  return true;
}

function toPublicRegion(region: MutableRegion): FoldingRegion {
  return region.kind !== undefined
    ? {
        startLineNumber: region.startLineNumber,
        endLineNumber: region.endLineNumber,
        isCollapsed: region.isCollapsed,
        kind: region.kind,
        level: region.level,
      }
    : {
        startLineNumber: region.startLineNumber,
        endLineNumber: region.endLineNumber,
        isCollapsed: region.isCollapsed,
        level: region.level,
      };
}

/**
 * Applies a single sequential content change to a tracked folding region,
 * returning the shifted region (unfolding automatically if the edit modifies
 * lines inside the region) or `null` if the region was eliminated.
 */
function applyChangeToRegion(
  region: MutableRegion,
  change: IModelContentChange,
): MutableRegion | null {
  const editStartLine = change.range.startLineNumber;
  const editEndLine = change.range.endLineNumber;
  const insertedNewLines = countNewLines(change.text);
  const removedLines = editEndLine - editStartLine;
  const lineDelta = insertedNewLines - removedLines;

  const rStart = region.startLineNumber;
  const rEnd = region.endLineNumber;

  // 1. Edit strictly after the region -> unaffected.
  if (editStartLine > rEnd) {
    return region;
  }

  // 2. Edit strictly before the region -> shift both endpoints.
  if (editEndLine < rStart) {
    return {
      startLineNumber: rStart + lineDelta,
      endLineNumber: rEnd + lineDelta,
      isCollapsed: region.isCollapsed,
      kind: region.kind,
      level: region.level,
    };
  }

  // 3. Deleting full lines immediately preceding rStart without modifying rStart.
  if (
    editStartLine < rStart &&
    editEndLine === rStart &&
    change.range.endColumn === 1
  ) {
    return {
      startLineNumber: rStart + lineDelta,
      endLineNumber: rEnd + lineDelta,
      isCollapsed: region.isCollapsed,
      kind: region.kind,
      level: region.level,
    };
  }

  // 4. Edit on the start header line only (editStartLine === rStart && editEndLine === rStart).
  if (editStartLine === rStart && editEndLine === rStart) {
    if (insertedNewLines === 0) {
      // Single-line edit on the visible header line does not touch hidden body.
      return region;
    }
    if (change.range.startColumn === 1 && change.range.endColumn === 1) {
      // Lines inserted at column 1 shift the header line and entire region down.
      return {
        startLineNumber: rStart + lineDelta,
        endLineNumber: rEnd + lineDelta,
        isCollapsed: region.isCollapsed,
        kind: region.kind,
        level: region.level,
      };
    }
    // Header line split mid-line -> expands body and auto-unfolds.
    return {
      startLineNumber: rStart,
      endLineNumber: rEnd + lineDelta,
      isCollapsed: false,
      kind: region.kind,
      level: region.level,
    };
  }

  // 5. Edit starts before rStart and extends into or past the region.
  if (editStartLine < rStart) {
    if (editEndLine >= rEnd) {
      return null;
    }
    const newStart = editStartLine + insertedNewLines;
    const newEnd = rEnd + lineDelta;
    return {
      startLineNumber: newStart,
      endLineNumber: newEnd,
      isCollapsed: false,
      kind: region.kind,
      level: region.level,
    };
  }

  // 6. Edit strictly contained within [rStart .. rEnd] (modifying interior or spanning header into body).
  if (editEndLine <= rEnd) {
    const newEnd = rEnd + lineDelta;
    if (newEnd <= rStart) {
      return null;
    }
    return {
      startLineNumber: rStart,
      endLineNumber: newEnd,
      isCollapsed: false,
      kind: region.kind,
      level: region.level,
    };
  }

  // 7. Edit starts inside [rStart .. rEnd] and extends past rEnd.
  if (editStartLine === rStart) {
    return null;
  }
  const newEnd =
    change.range.startColumn === 1
      ? editStartLine - 1 + insertedNewLines
      : editStartLine + insertedNewLines;
  if (newEnd <= rStart) {
    return null;
  }
  return {
    startLineNumber: rStart,
    endLineNumber: newEnd,
    isCollapsed: false,
    kind: region.kind,
    level: region.level,
  };
}

/**
 * Manages code folding state, provider refreshes, edit tracking, fold/unfold
 * commands, hidden-line interval projection, and sticky scroll scopes for an
 * {@link ITextModel}.
 */
export class FoldingController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #markers: FoldingMarkers | null;
  readonly #maxRanges: number;
  #provider: FoldingRangeProvider | null;
  #regions: MutableRegion[] = [];
  #hiddenRanges: HiddenLineRange[] = [];
  #requestGeneration = 0;
  #activeCts: CancellationTokenSource | null = null;
  #modelContentSub: EditorDisposable | null = null;
  #disposed = false;

  readonly #onDidChangeFolding = new EventSignal<IFoldingChangedEvent>();

  /**
   * Event fired whenever the set of folding regions or collapsed hidden ranges
   * changes.
   */
  readonly onDidChangeFolding: IEvent<IFoldingChangedEvent> =
    this.#onDidChangeFolding.event;

  /**
   * Creates a new {@link FoldingController} bound to `model`, computes initial
   * indent-based folding ranges, and starts an initial provider refresh when a
   * custom {@link FoldingRangeProvider} is supplied.
   */
  constructor(model: ITextModel, options: FoldingControllerOptions = {}) {
    this.#model = model;
    this.#markers =
      options.markers === undefined ? DEFAULT_FOLDING_MARKERS : options.markers;
    this.#provider = options.provider ?? null;
    this.#maxRanges = normalizeMaxRanges(options.maxRanges);

    const initialRanges = computeIndentFoldingRanges(this.#model, {
      markers: this.#markers,
      maxRanges: this.#maxRanges,
    });
    this.#replaceRegionsFromRanges(initialRanges, new Set<number>(), false);

    this.#modelContentSub = this.#model.onDidChangeContent((event) => {
      this.#handleModelContentChanged(event);
    });

    if (this.#provider !== null) {
      this.#triggerBackgroundRefresh();
    }
  }

  /**
   * Sets or clears the active {@link FoldingRangeProvider} and triggers a
   * refresh. Synchronous providers and `null` (falling back to indent folding)
   * apply immediately; asynchronous providers resolve via the latest monotonic
   * request generation.
   */
  setProvider(provider: FoldingRangeProvider | null): void {
    if (this.#disposed) return;
    this.#provider = provider;
    this.#triggerBackgroundRefresh();
  }

  /**
   * Recomputes folding ranges from the active {@link FoldingRangeProvider}
   * (or indent-based folding when no provider is set or the provider returns
   * `null`/`undefined`), preserving collapsed state by start line.
   *
   * Overlapping async refreshes use a monotonic request generation and
   * cooperative {@link CancellationToken} so stale provider responses are
   * always discarded.
   */
  refresh(token?: CancellationToken): Promise<void> {
    return this.#refreshInternal(token, true);
  }

  /**
   * Returns an ordered snapshot of all active {@link FoldingRegion}s sorted by
   * `startLineNumber` ascending.
   */
  getRegions(): readonly FoldingRegion[] {
    return this.#regions.map(toPublicRegion);
  }

  /**
   * Returns the {@link FoldingRegion} starting at 1-based `lineNumber`, or
   * `null` if no folding region starts on that line.
   */
  getRegionAtLine(lineNumber: number): FoldingRegion | null {
    const idx = this.#findRegionIndexByStart(lineNumber);
    return idx >= 0 ? toPublicRegion(this.#regions[idx]) : null;
  }

  /**
   * Returns the gutter chevron state (`"none" | "expanded" | "collapsed"`) for
   * 1-based `lineNumber`.
   */
  getFoldState(lineNumber: number): FoldGutterState {
    const idx = this.#findRegionIndexByStart(lineNumber);
    if (idx < 0) {
      return "none";
    }
    return this.#regions[idx].isCollapsed ? "collapsed" : "expanded";
  }

  /**
   * Collapses the folding region starting at `lineNumber`, or the innermost
   * enclosing folding region if `lineNumber` lies inside one. Returns `true`
   * if a region transitioned to collapsed.
   */
  fold(lineNumber: number): boolean {
    if (this.#disposed) return false;
    const idx = this.#findTargetRegionIndex(lineNumber);
    if (idx < 0) return false;
    const region = this.#regions[idx];
    if (region.isCollapsed) return false;
    region.isCollapsed = true;
    this.#syncHiddenRangesAndEmit();
    return true;
  }

  /**
   * Expands the folding region starting at `lineNumber` (or the innermost
   * enclosing collapsed/matching region when `lineNumber` is inside one). When
   * `recursive` is `true`, also expands all nested descendant regions inside
   * the target region. Returns `true` if at least one region expanded.
   */
  unfold(lineNumber: number, recursive = false): boolean {
    if (this.#disposed) return false;

    let idx = this.#findRegionIndexByStart(lineNumber);
    if (idx < 0) {
      idx = this.#findInnermostEnclosingRegionIndex(lineNumber, true);
      if (idx < 0 && recursive) {
        idx = this.#findInnermostEnclosingRegionIndex(lineNumber, false);
      }
    }
    if (idx < 0) return false;

    const target = this.#regions[idx];
    let changed = false;

    if (target.isCollapsed) {
      target.isCollapsed = false;
      changed = true;
    }

    if (recursive) {
      const targetEnd = target.endLineNumber;
      for (let i = idx + 1; i < this.#regions.length; i++) {
        const candidate = this.#regions[i];
        if (candidate.startLineNumber > targetEnd) {
          break;
        }
        if (candidate.endLineNumber <= targetEnd && candidate.isCollapsed) {
          candidate.isCollapsed = false;
          changed = true;
        }
      }
    }

    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
    return changed;
  }

  /**
   * Toggles the collapsed state of the folding region starting at `lineNumber`
   * (or the innermost enclosing region). Returns `true` if a region was
   * toggled.
   */
  toggleFold(lineNumber: number): boolean {
    if (this.#disposed) return false;
    const idx = this.#findTargetRegionIndex(lineNumber);
    if (idx < 0) return false;
    const region = this.#regions[idx];
    region.isCollapsed = !region.isCollapsed;
    this.#syncHiddenRangesAndEmit();
    return true;
  }

  /**
   * Collapses every folding region in the document.
   */
  foldAll(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (!region.isCollapsed) {
        region.isCollapsed = true;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Expands every folding region in the document.
   */
  unfoldAll(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (region.isCollapsed) {
        region.isCollapsed = false;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Collapses all folding regions at the exact 1-based nesting depth `level`,
   * expanding regions at all other nesting levels so target regions are
   * cleanly visible.
   */
  foldLevel(level: number): void {
    if (this.#disposed || !Number.isFinite(level)) return;
    const targetLevel = Math.floor(level);
    if (targetLevel < 1) return;

    let changed = false;
    for (const region of this.#regions) {
      const shouldCollapse = region.level === targetLevel;
      if (region.isCollapsed !== shouldCollapse) {
        region.isCollapsed = shouldCollapse;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Collapses all folding regions whose `kind` is
   * {@link FoldingRangeKind.Comment}.
   */
  foldAllBlockComments(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (region.kind === FoldingRangeKind.Comment && !region.isCollapsed) {
        region.isCollapsed = true;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Collapses all folding regions whose `kind` is
   * {@link FoldingRangeKind.Region}.
   */
  foldAllMarkerRegions(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (region.kind === FoldingRangeKind.Region && !region.isCollapsed) {
        region.isCollapsed = true;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Expands every collapsed folding region currently hiding `lineNumber`
   * (`startLineNumber < lineNumber <= endLineNumber`), making `lineNumber`
   * visible. Returns `true` if any region was expanded.
   */
  unfoldIfHidden(lineNumber: number): boolean {
    if (this.#disposed) return false;
    let changed = false;
    for (const region of this.#regions) {
      if (region.startLineNumber >= lineNumber) {
        break;
      }
      if (region.isCollapsed && lineNumber <= region.endLineNumber) {
        region.isCollapsed = false;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
    return changed;
  }

  /**
   * Returns `true` if 1-based `lineNumber` is currently hidden inside a
   * collapsed folding region (O(log H) binary search).
   */
  isLineHidden(lineNumber: number): boolean {
    const hidden = this.#hiddenRanges;
    let lo = 0;
    let hi = hidden.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const range = hidden[mid];
      if (lineNumber < range.startLineNumber) {
        hi = mid - 1;
      } else if (lineNumber > range.endLineNumber) {
        lo = mid + 1;
      } else {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns merged, sorted hidden line intervals (`[startLineNumber + 1 .. endLineNumber]`)
   * ready to pass to `ViewportManager.setHiddenAreas`.
   */
  getHiddenRanges(): HiddenLineRange[] {
    return this.#hiddenRanges.map((r) => ({
      startLineNumber: r.startLineNumber,
      endLineNumber: r.endLineNumber,
    }));
  }

  /**
   * Returns enclosing code scopes derived from active non-comment/non-import
   * folding regions, ready to pass to `ViewportManager.setStickyScopes`.
   */
  getStickyScopes(): StickyScrollScope[] {
    const scopes: StickyScrollScope[] = [];
    for (const region of this.#regions) {
      if (
        region.kind === FoldingRangeKind.Comment ||
        region.kind === FoldingRangeKind.Imports
      ) {
        continue;
      }
      scopes.push({
        startLineNumber: region.startLineNumber,
        endLineNumber: region.endLineNumber,
      });
    }
    return scopes;
  }

  /**
   * Cancels pending async provider refreshes, detaches from model content
   * events, and disposes owned event signals.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelActiveRequest();
    if (this.#modelContentSub !== null) {
      this.#modelContentSub.dispose();
      this.#modelContentSub = null;
    }
    this.#onDidChangeFolding.dispose();
    this.#regions = [];
    this.#hiddenRanges = [];
  }

  #cancelActiveRequest(): void {
    if (this.#activeCts !== null) {
      const prev = this.#activeCts;
      this.#activeCts = null;
      prev.dispose(true);
    }
  }

  #triggerBackgroundRefresh(preserveCollapsed = true): void {
    void this.#refreshInternal(undefined, preserveCollapsed).catch(() => {
      // Background refresh errors are swallowed to prevent unhandled rejections.
    });
  }

  #refreshInternal(
    token: CancellationToken | undefined,
    preserveCollapsed: boolean,
  ): Promise<void> {
    if (this.#disposed || token?.isCancellationRequested) {
      return Promise.resolve();
    }

    this.#cancelActiveRequest();
    const generation = ++this.#requestGeneration;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    let externalSub: EditorDisposable | null = null;
    if (token !== undefined) {
      externalSub = token.onCancellationRequested(() => {
        cts.cancel();
      });
    }

    const cleanup = (): void => {
      if (externalSub !== null) {
        externalSub.dispose();
        externalSub = null;
      }
      if (this.#activeCts === cts) {
        this.#activeCts = null;
      }
      cts.dispose();
    };

    if (this.#provider === null) {
      const indentRanges = computeIndentFoldingRanges(this.#model, {
        markers: this.#markers,
        maxRanges: this.#maxRanges,
      });
      this.#applyComputedRanges(indentRanges, preserveCollapsed);
      cleanup();
      return Promise.resolve();
    }

    const providerResult = this.#provider.provideFoldingRanges(
      this.#model,
      { maxRanges: this.#maxRanges },
      cts.token,
    );

    if (
      !isPromiseLike<readonly FoldingRange[] | null | undefined>(providerResult)
    ) {
      const cancelled =
        this.#disposed ||
        generation !== this.#requestGeneration ||
        cts.token.isCancellationRequested;
      cleanup();
      if (!cancelled) {
        this.#applyProviderResult(providerResult, preserveCollapsed);
      }
      return Promise.resolve();
    }

    if (!preserveCollapsed && this.#regions.length > 0) {
      this.#regions = [];
      this.#hiddenRanges = [];
      this.#emitChange();
    }

    return (async (): Promise<void> => {
      try {
        const resolved = await providerResult;
        if (
          this.#disposed ||
          generation !== this.#requestGeneration ||
          cts.token.isCancellationRequested
        ) {
          return;
        }
        this.#applyProviderResult(resolved, preserveCollapsed);
      } finally {
        cleanup();
      }
    })();
  }

  #applyProviderResult(
    result: readonly FoldingRange[] | null | undefined,
    preserveCollapsed: boolean,
  ): void {
    if (result === null || result === undefined) {
      const fallback = computeIndentFoldingRanges(this.#model, {
        markers: this.#markers,
        maxRanges: this.#maxRanges,
      });
      this.#applyComputedRanges(fallback, preserveCollapsed);
      return;
    }
    const sanitized = sanitizeAndNormalizeRanges(
      result,
      this.#model.getLineCount(),
      this.#maxRanges,
    );
    this.#applyComputedRanges(sanitized, preserveCollapsed);
  }

  #applyComputedRanges(
    ranges: readonly FoldingRange[],
    preserveCollapsed: boolean,
  ): void {
    const collapsedStarts = new Set<number>();
    if (preserveCollapsed) {
      for (const region of this.#regions) {
        if (region.isCollapsed) {
          collapsedStarts.add(region.startLineNumber);
        }
      }
    }
    this.#replaceRegionsFromRanges(ranges, collapsedStarts, true);
  }

  #replaceRegionsFromRanges(
    ranges: readonly FoldingRange[],
    collapsedStarts: ReadonlySet<number>,
    emitIfChanged: boolean,
  ): void {
    const nextRegions: MutableRegion[] = ranges.map((r) => ({
      startLineNumber: r.start,
      endLineNumber: r.end,
      isCollapsed: collapsedStarts.has(r.start),
      kind: r.kind,
      level: 1,
    }));
    assignNestingLevels(nextRegions);

    if (regionsSnapshotEqual(this.#regions, nextRegions)) {
      return;
    }

    this.#regions = nextRegions;
    this.#hiddenRanges = buildHiddenRanges(this.#regions);

    if (emitIfChanged) {
      this.#emitChange();
    }
  }

  #handleModelContentChanged(event: IModelContentChangedEvent): void {
    if (this.#disposed || event.isEolChange) {
      return;
    }

    if (event.isFlush) {
      if (this.#provider === null) {
        const nextRanges = computeIndentFoldingRanges(this.#model, {
          markers: this.#markers,
          maxRanges: this.#maxRanges,
        });
        this.#replaceRegionsFromRanges(nextRanges, new Set<number>(), true);
      } else {
        this.#triggerBackgroundRefresh(false);
      }
      return;
    }

    const lineCount = this.#model.getLineCount();
    let tracked: MutableRegion[] = this.#regions.map((r) => ({
      startLineNumber: r.startLineNumber,
      endLineNumber: r.endLineNumber,
      isCollapsed: r.isCollapsed,
      kind: r.kind,
      level: r.level,
    }));

    for (const change of event.changes) {
      const next: MutableRegion[] = [];
      for (const region of tracked) {
        const updated = applyChangeToRegion(region, change);
        if (updated !== null) {
          next.push(updated);
        }
      }
      tracked = next;
    }

    // Clamp surviving regions to valid post-edit line bounds and deduplicate starts.
    const deduped = new Map<number, MutableRegion>();
    for (const region of tracked) {
      const start = Math.max(1, region.startLineNumber);
      const end = Math.min(lineCount, region.endLineNumber);
      if (start < end && !deduped.has(start)) {
        deduped.set(start, {
          startLineNumber: start,
          endLineNumber: end,
          isCollapsed: region.isCollapsed,
          kind: region.kind,
          level: region.level,
        });
      }
    }

    const normalizedTracked = Array.from(deduped.values());
    normalizedTracked.sort((a, b) => a.startLineNumber - b.startLineNumber);
    assignNestingLevels(normalizedTracked);

    if (this.#provider === null) {
      const preservedCollapsed = new Set<number>();
      for (const region of normalizedTracked) {
        if (region.isCollapsed) {
          preservedCollapsed.add(region.startLineNumber);
        }
      }
      const recomputed = computeIndentFoldingRanges(this.#model, {
        markers: this.#markers,
        maxRanges: this.#maxRanges,
      });
      this.#replaceRegionsFromRanges(recomputed, preservedCollapsed, true);
      return;
    }

    if (regionsSnapshotEqual(this.#regions, normalizedTracked)) {
      return;
    }

    this.#regions = normalizedTracked;
    this.#hiddenRanges = buildHiddenRanges(this.#regions);
    this.#emitChange();
  }

  #findRegionIndexByStart(lineNumber: number): number {
    const regions = this.#regions;
    let lo = 0;
    let hi = regions.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const start = regions[mid].startLineNumber;
      if (lineNumber < start) {
        hi = mid - 1;
      } else if (lineNumber > start) {
        lo = mid + 1;
      } else {
        return mid;
      }
    }
    return -1;
  }

  #findInnermostEnclosingRegionIndex(
    lineNumber: number,
    collapsedOnly: boolean,
  ): number {
    const regions = this.#regions;
    let bestIndex = -1;
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      if (r.startLineNumber > lineNumber) {
        break;
      }
      if (lineNumber <= r.endLineNumber) {
        if (!collapsedOnly || r.isCollapsed) {
          bestIndex = i;
        }
      }
    }
    return bestIndex;
  }

  #findTargetRegionIndex(lineNumber: number): number {
    const exact = this.#findRegionIndexByStart(lineNumber);
    if (exact >= 0) {
      return exact;
    }
    return this.#findInnermostEnclosingRegionIndex(lineNumber, false);
  }

  #syncHiddenRangesAndEmit(): void {
    this.#hiddenRanges = buildHiddenRanges(this.#regions);
    this.#emitChange();
  }

  #emitChange(): void {
    this.#onDidChangeFolding.fire({
      regions: this.getRegions(),
      hiddenRanges: this.getHiddenRanges(),
    });
  }
}
