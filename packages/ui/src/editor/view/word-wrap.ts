/**
 * Viewport types and pure word-wrapping layout engine for the `@fourjs/ui`
 * code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Layout metrics,
 * scroll/reveal semantics, and view-line projection design are compatible with
 * the MIT-licensed Monaco Editor / VS Code viewport architecture.
 */

import { lineBreakOpportunity } from "@fourjs/text";

import type { WrappingIndent } from "../interaction/options-types.js";

/** Horizontal tab character code (`'\t'`). */
const CHAR_TAB = 9;

/** Space character code (`' '`). */
const CHAR_SPACE = 32;

/** UTF-16 high surrogate lower bound. */
const HIGH_SURROGATE_START = 0xd800;

/** UTF-16 high surrogate upper bound. */
const HIGH_SURROGATE_END = 0xdbff;

/** UTF-16 low surrogate lower bound. */
const LOW_SURROGATE_START = 0xdc00;

/** UTF-16 low surrogate upper bound. */
const LOW_SURROGATE_END = 0xdfff;

/** Code punctuation characters after which a soft word wrap may break. */
const CODE_BREAK_AFTER_CHARS = new Set<number>([
  ",".charCodeAt(0),
  ";".charCodeAt(0),
  ":".charCodeAt(0),
  ".".charCodeAt(0),
  "/".charCodeAt(0),
  "\\".charCodeAt(0),
  ")".charCodeAt(0),
  "]".charCodeAt(0),
  "}".charCodeAt(0),
  "+".charCodeAt(0),
  "=".charCodeAt(0),
  "?".charCodeAt(0),
  "!".charCodeAt(0),
]);

/**
 * Scroll animation preference matching Monaco's `ScrollType`.
 */
export enum ScrollType {
  /** Smoothly animate toward the target scroll position when supported. */
  Smooth = 0,
  /** Jump immediately to the target scroll position. */
  Immediate = 1,
}

/**
 * Monaco-compatible horizontal and vertical layout metrics for the editor
 * surface, gutters, minimap, scrollbars, and overview ruler.
 */
export interface EditorLayoutInfo {
  /** Total editor width in logical pixels. */
  readonly width: number;
  /** Total editor height in logical pixels. */
  readonly height: number;
  /** Left X offset of the glyph margin in logical pixels. */
  readonly glyphMarginLeft: number;
  /** Width of the glyph margin in logical pixels (`0` when disabled). */
  readonly glyphMarginWidth: number;
  /** Left X offset of the line-numbers gutter in logical pixels. */
  readonly lineNumbersLeft: number;
  /** Width of the line-numbers gutter in logical pixels (`0` when `"off"`). */
  readonly lineNumbersWidth: number;
  /** Left X offset of the line-decorations / folding gutter in logical pixels. */
  readonly decorationsLeft: number;
  /** Width of the line-decorations / folding gutter in logical pixels. */
  readonly decorationsWidth: number;
  /** Left X offset of the scrollable text content area in logical pixels. */
  readonly contentLeft: number;
  /** Width of the scrollable text content area in logical pixels. */
  readonly contentWidth: number;
  /** Left X offset of the minimap in logical pixels. */
  readonly minimapLeft: number;
  /** Width of the minimap in logical pixels (`0` when disabled). */
  readonly minimapWidth: number;
  /** Width of the vertical scrollbar in logical pixels (`0` when hidden). */
  readonly verticalScrollbarWidth: number;
  /** Height of the horizontal scrollbar in logical pixels (`0` when hidden). */
  readonly horizontalScrollbarHeight: number;
  /** Left X offset of the overview ruler in logical pixels. */
  readonly overviewRulerLeft: number;
  /** Width of the overview ruler in logical pixels (`0` when disabled). */
  readonly overviewRulerWidth: number;
  /** Number of half-width monospace columns that fit inside {@link contentWidth}. */
  readonly viewportColumn: number;
}

/**
 * Payload emitted whenever scroll offsets or scrollable dimensions change.
 */
export interface IScrollEvent {
  /** Current vertical scroll offset in logical pixels. */
  readonly scrollTop: number;
  /** Current horizontal scroll offset in logical pixels. */
  readonly scrollLeft: number;
  /** Current total scrollable width in logical pixels. */
  readonly scrollWidth: number;
  /** Current total scrollable height in logical pixels. */
  readonly scrollHeight: number;
  /** `true` if `scrollTop` changed since the previous event. */
  readonly scrollTopChanged: boolean;
  /** `true` if `scrollLeft` changed since the previous event. */
  readonly scrollLeftChanged: boolean;
  /** `true` if `scrollWidth` changed since the previous event. */
  readonly scrollWidthChanged: boolean;
  /** `true` if `scrollHeight` changed since the previous event. */
  readonly scrollHeightChanged: boolean;
}

/**
 * 1-based inclusive range of model lines hidden from the viewport (for example,
 * by code folding).
 */
export interface HiddenLineRange {
  /** 1-based inclusive first hidden model line number. */
  readonly startLineNumber: number;
  /** 1-based inclusive last hidden model line number. */
  readonly endLineNumber: number;
}

/**
 * Single visual wrapped segment produced from one model line by
 * {@link WordWrapLayout}.
 */
export interface WrappedLineSegment {
  /** 1-based model line number that owns this wrapped segment. */
  readonly modelLineNumber: number;
  /** 0-based segment index within the model line. */
  readonly wrapIndex: number;
  /** 1-based inclusive UTF-16 start column in the model line. */
  readonly startColumn: number;
  /** 1-based exclusive UTF-16 end column in the model line. */
  readonly endColumn: number;
  /** Visual continuation indentation in columns applied before this segment. */
  readonly indentColumns: number;
  /** Substring slice of the model line represented by this segment. */
  readonly text: string;
}

/**
 * Mapping between one projected 1-based view line and its backing model line
 * and wrap segment span.
 */
export interface ViewLineMapping {
  /** 1-based projected view line number. */
  readonly viewLineNumber: number;
  /** 1-based backing model line number. */
  readonly modelLineNumber: number;
  /** 0-based wrap segment index within {@link modelLineNumber}. */
  readonly wrapIndex: number;
  /** 1-based inclusive UTF-16 start column in the model line. */
  readonly startColumn: number;
  /** 1-based exclusive UTF-16 end column in the model line. */
  readonly endColumn: number;
  /** Visual continuation indentation in columns for this view line. */
  readonly indentColumns: number;
}

/**
 * Virtualized slice of view lines intersecting the current viewport (plus any
 * requested overscan lines).
 */
export interface VisibleViewportSlice {
  /** 1-based first view line in this slice (`0` when no lines are visible). */
  readonly firstViewLine: number;
  /** 1-based last view line in this slice (`0` when no lines are visible). */
  readonly lastViewLine: number;
  /** 1-based first model line represented in this slice (`0` when empty). */
  readonly firstModelLine: number;
  /** 1-based last model line represented in this slice (`0` when empty). */
  readonly lastModelLine: number;
  /** Ordered view-to-model line mappings covering `[firstViewLine, lastViewLine]`. */
  readonly lines: readonly ViewLineMapping[];
  /** Viewport-relative Y offset in logical pixels for `firstViewLine`. */
  readonly topOffsetPx: number;
}

/**
 * Enclosing syntactic or folding scope candidate for sticky scroll headers.
 */
export interface StickyScrollScope {
  /** 1-based start line number of the scope header. */
  readonly startLineNumber: number;
  /** 1-based inclusive end line number of the scope body. */
  readonly endLineNumber: number;
}

/**
 * Editor-relative pixel coordinates of a document position.
 */
export interface EditorPositionCoordinates {
  /** Editor-relative Y coordinate of the top of the line in logical pixels. */
  readonly top: number;
  /** Editor-relative X coordinate of the column in logical pixels. */
  readonly left: number;
  /** Height of the line in logical pixels. */
  readonly height: number;
}

/**
 * Partial scroll target accepted by `ViewportManager.setScrollPosition`.
 */
export interface ScrollPositionInput {
  /** Optional target vertical scroll offset in logical pixels. */
  readonly scrollTop?: number;
  /** Optional target horizontal scroll offset in logical pixels. */
  readonly scrollLeft?: number;
}

function isSurrogatePairAt(text: string, index: number): boolean {
  if (index + 1 >= text.length) return false;
  const hi = text.charCodeAt(index);
  if (hi < HIGH_SURROGATE_START || hi > HIGH_SURROGATE_END) return false;
  const lo = text.charCodeAt(index + 1);
  return lo >= LOW_SURROGATE_START && lo <= LOW_SURROGATE_END;
}

function readCodePointAt(
  text: string,
  index: number,
): { readonly codePoint: number; readonly length: number } {
  if (isSurrogatePairAt(text, index)) {
    const hi = text.charCodeAt(index);
    const lo = text.charCodeAt(index + 1);
    return {
      codePoint:
        ((hi - HIGH_SURROGATE_START) << 10) +
        (lo - LOW_SURROGATE_START) +
        0x10000,
      length: 2,
    };
  }
  return { codePoint: text.charCodeAt(index), length: 1 };
}

function normalizePositiveInt(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value));
}

/** Clamps non-finite or negative numbers to `0`. */
export function clampNonNegative(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}

function isWhitespaceCodePoint(codePoint: number): boolean {
  return codePoint === CHAR_SPACE || codePoint === CHAR_TAB;
}

function computeLeadingIndentColumns(
  lineContent: string,
  tabSize: number,
): number {
  let cols = 0;
  for (let i = 0; i < lineContent.length; i++) {
    const code = lineContent.charCodeAt(i);
    if (code === CHAR_SPACE) {
      cols += 1;
    } else if (code === CHAR_TAB) {
      cols += tabSize - (cols % tabSize);
    } else {
      break;
    }
  }
  return cols;
}

function computeContinuationIndent(
  leadingIndentCols: number,
  wrapColumns: number,
  wrappingIndent: WrappingIndent,
  tabSize: number,
): number {
  let rawIndent = 0;
  switch (wrappingIndent) {
    case "none":
      rawIndent = 0;
      break;
    case "same":
      rawIndent = leadingIndentCols;
      break;
    case "indent":
      rawIndent = leadingIndentCols + tabSize;
      break;
    case "deepIndent":
      rawIndent = leadingIndentCols + tabSize * 2;
      break;
  }
  return Math.min(rawIndent, Math.max(0, wrapColumns - 1));
}

/**
 * Computes the visual column width of a line after tab expansion and UTF-16
 * surrogate pair folding.
 */
export function computeLineVisualWidth(
  lineContent: string,
  tabSize: number,
): number {
  let visualCol = 0;
  let i = 0;
  while (i < lineContent.length) {
    const code = lineContent.charCodeAt(i);
    if (code === CHAR_TAB) {
      visualCol += tabSize - (visualCol % tabSize);
      i += 1;
    } else {
      const len = isSurrogatePairAt(lineContent, i) ? 2 : 1;
      visualCol += 1;
      i += len;
    }
  }
  return visualCol;
}

/**
 * Pure word-wrapping layout helper that breaks a single model line into
 * visual {@link WrappedLineSegment} slices with accurate tab expansion and
 * continuation indentation.
 */
export class WordWrapLayout {
  /**
   * Computes wrapped segments for `lineContent` at `wrapColumns` using
   * word-boundary breaking (whitespace, UAX #14-lite opportunities via
   * `@fourjs/text`, and common code delimiters) with hard column fallback when
   * a single token exceeds the available column budget.
   */
  static computeSegments(
    lineContent: string,
    wrapColumns: number,
    wrappingIndent: WrappingIndent,
    tabSize: number,
    modelLineNumber = 1,
  ): WrappedLineSegment[] {
    const effectiveTabSize = normalizePositiveInt(tabSize, 4);
    const effectiveWrapCols = normalizePositiveInt(wrapColumns, 1);

    if (lineContent.length === 0) {
      return [
        {
          modelLineNumber,
          wrapIndex: 0,
          startColumn: 1,
          endColumn: 1,
          indentColumns: 0,
          text: "",
        },
      ];
    }

    const leadingIndentCols = computeLeadingIndentColumns(
      lineContent,
      effectiveTabSize,
    );
    const continuationIndent = computeContinuationIndent(
      leadingIndentCols,
      effectiveWrapCols,
      wrappingIndent,
      effectiveTabSize,
    );

    const segments: WrappedLineSegment[] = [];
    let segStart = 0;
    let wrapIndex = 0;

    while (segStart < lineContent.length) {
      const indentColumns = wrapIndex === 0 ? 0 : continuationIndent;
      let visualCol = indentColumns;
      let i = segStart;
      let lastBreakIndex = -1;
      let sawNonWhitespace = false;
      let segEnd = lineContent.length;

      while (i < lineContent.length) {
        const { codePoint, length } = readCodePointAt(lineContent, i);
        const advance =
          codePoint === CHAR_TAB
            ? effectiveTabSize - (visualCol % effectiveTabSize)
            : 1;

        if (visualCol + advance > effectiveWrapCols) {
          if (i === segStart) {
            segEnd = i + length;
          } else if (lineBreakOpportunity(codePoint) === "before-and-after") {
            segEnd = i;
          } else if (lastBreakIndex > segStart) {
            segEnd = lastBreakIndex;
          } else {
            segEnd = i;
          }
          break;
        }

        visualCol += advance;
        const nextIndex = i + length;

        if (!isWhitespaceCodePoint(codePoint)) {
          sawNonWhitespace = true;
        }

        const opp = lineBreakOpportunity(codePoint);
        const isWhitespace = isWhitespaceCodePoint(codePoint);
        const canBreakAfterChar =
          (isWhitespace && sawNonWhitespace) ||
          (!isWhitespace &&
            (opp !== "never" || CODE_BREAK_AFTER_CHARS.has(codePoint)));

        if (canBreakAfterChar) {
          lastBreakIndex = nextIndex;
        }

        i = nextIndex;
      }

      segments.push({
        modelLineNumber,
        wrapIndex,
        startColumn: segStart + 1,
        endColumn: segEnd + 1,
        indentColumns,
        text: lineContent.slice(segStart, segEnd),
      });

      segStart = segEnd;
      wrapIndex += 1;
    }

    return segments;
  }

  /**
   * Computes the 0-based visual column within a segment for a 1-based UTF-16
   * `column`, taking `startColumn`, `indentColumns`, and `tabSize` into
   * account.
   */
  static computeVisualColumnInSegment(
    lineContent: string,
    startColumn: number,
    endColumn: number,
    indentColumns: number,
    column: number,
    tabSize: number,
  ): number {
    const effectiveTabSize = normalizePositiveInt(tabSize, 4);
    const startIndex = Math.max(0, startColumn - 1);
    const targetIndex = Math.min(
      Math.max(startIndex, column - 1),
      Math.min(lineContent.length, Math.max(startIndex, endColumn - 1)),
    );

    let visualCol = indentColumns;
    let i = startIndex;
    while (i < targetIndex) {
      const code = lineContent.charCodeAt(i);
      if (code === CHAR_TAB) {
        visualCol += effectiveTabSize - (visualCol % effectiveTabSize);
        i += 1;
      } else {
        const len = isSurrogatePairAt(lineContent, i) ? 2 : 1;
        visualCol += 1;
        i += len;
      }
    }
    return visualCol;
  }

  /**
   * Maps a horizontal pixel offset `contentX` relative to the start of a view
   * line back to a 1-based UTF-16 model column within `[startColumn, endColumn]`.
   */
  static computeColumnAtX(
    lineContent: string,
    startColumn: number,
    endColumn: number,
    indentColumns: number,
    isLastSegmentOfLine: boolean,
    contentX: number,
    charWidth: number,
    tabSize: number,
  ): number {
    const effectiveTabSize = normalizePositiveInt(tabSize, 4);
    const safeCharWidth = Math.max(1e-6, charWidth);
    const startIndex = Math.max(0, startColumn - 1);
    const endIndex = Math.min(
      lineContent.length,
      Math.max(startIndex, endColumn - 1),
    );

    if (contentX <= indentColumns * safeCharWidth || startIndex === endIndex) {
      return startColumn;
    }

    let visualCol = indentColumns;
    let i = startIndex;
    while (i < endIndex) {
      const code = lineContent.charCodeAt(i);
      const len =
        code === CHAR_TAB ? 1 : isSurrogatePairAt(lineContent, i) ? 2 : 1;
      const advance =
        code === CHAR_TAB
          ? effectiveTabSize - (visualCol % effectiveTabSize)
          : 1;

      const startX = visualCol * safeCharWidth;
      const endX = (visualCol + advance) * safeCharWidth;
      const midX = (startX + endX) * 0.5;
      if (contentX < midX) {
        return i + 1;
      }

      visualCol += advance;
      i += len;
    }

    if (isLastSegmentOfLine) {
      return endColumn;
    }
    return Math.max(startColumn, endColumn - 1);
  }

  /**
   * Instance convenience wrapper forwarding to
   * {@link WordWrapLayout.computeSegments}.
   */
  computeSegments(
    lineContent: string,
    wrapColumns: number,
    wrappingIndent: WrappingIndent,
    tabSize: number,
    modelLineNumber = 1,
  ): WrappedLineSegment[] {
    return WordWrapLayout.computeSegments(
      lineContent,
      wrapColumns,
      wrappingIndent,
      tabSize,
      modelLineNumber,
    );
  }
}
