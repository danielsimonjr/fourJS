/**
 * Viewport virtualization, layout metrics, word wrapping, hidden-line folding
 * projection, view-zone vertical offset accounting, sticky scroll, and 2D
 * scrolling for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Layout metrics,
 * scroll/reveal semantics, and view-line projection design are compatible with
 * the MIT-licensed Monaco Editor / VS Code viewport architecture.
 */

import { lineBreakOpportunity } from "@fourjs/text";

import type { ComputedEditorOptions, WrappingIndent } from "./options.js";
import type { ITextModel } from "./text-model.js";
import {
  EventSignal,
  Position,
  Range,
  type EditorDisposable,
  type IEvent,
  type IModelContentChangedEvent,
  type IPosition,
  type IRange,
} from "./types.js";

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

/** Models at or below this line count compute exact max line widths eagerly. */
const EAGER_LINE_WIDTH_SCAN_LIMIT = 2000;

/** Number of initial lines sampled for horizontal scroll width on very large files. */
const LARGE_MODEL_INITIAL_SAMPLE_LINES = 200;

/** Default editor viewport width in logical pixels. */
const DEFAULT_VIEWPORT_WIDTH = 800;

/** Default editor viewport height in logical pixels. */
const DEFAULT_VIEWPORT_HEIGHT = 600;

/** Extra horizontal padding in pixels reserved inside the line-numbers gutter. */
const LINE_NUMBERS_PADDING_PX = 10;

/** Minimum glyph margin width in logical pixels when enabled. */
const MIN_GLYPH_MARGIN_WIDTH_PX = 16;

/** Maximum fraction of remaining horizontal space allocated to the minimap. */
const MAX_MINIMAP_WIDTH_RATIO = 0.25;

/** Ratio of viewport height left above the target line by `revealLineNearTop`. */
const NEAR_TOP_VIEWPORT_RATIO = 0.2;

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
 * Partial scroll target accepted by {@link ViewportManager.setScrollPosition}.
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

function clampNonNegative(value: number): number {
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

function computeLineVisualWidth(lineContent: string, tabSize: number): number {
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

function layoutInfoEquals(a: EditorLayoutInfo, b: EditorLayoutInfo): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.glyphMarginLeft === b.glyphMarginLeft &&
    a.glyphMarginWidth === b.glyphMarginWidth &&
    a.lineNumbersLeft === b.lineNumbersLeft &&
    a.lineNumbersWidth === b.lineNumbersWidth &&
    a.decorationsLeft === b.decorationsLeft &&
    a.decorationsWidth === b.decorationsWidth &&
    a.contentLeft === b.contentLeft &&
    a.contentWidth === b.contentWidth &&
    a.minimapLeft === b.minimapLeft &&
    a.minimapWidth === b.minimapWidth &&
    a.verticalScrollbarWidth === b.verticalScrollbarWidth &&
    a.horizontalScrollbarHeight === b.horizontalScrollbarHeight &&
    a.overviewRulerLeft === b.overviewRulerLeft &&
    a.overviewRulerWidth === b.overviewRulerWidth &&
    a.viewportColumn === b.viewportColumn
  );
}

function computeEditorLayoutInfo(
  width: number,
  height: number,
  options: ComputedEditorOptions,
  modelLineCount: number,
): EditorLayoutInfo {
  const safeWidth = clampNonNegative(width);
  const safeHeight = clampNonNegative(height);
  const charWidth = options.fontInfo.typicalHalfwidthCharacterWidth;
  const lineHeight = options.fontInfo.lineHeight;

  const glyphMarginWidth = options.glyphMargin
    ? Math.max(MIN_GLYPH_MARGIN_WIDTH_PX, lineHeight)
    : 0;

  let lineNumbersWidth = 0;
  if (options.lineNumbers !== "off") {
    const lineCountDigits = String(Math.max(1, modelLineCount)).length;
    const digits = Math.max(options.lineNumbersMinChars, lineCountDigits);
    lineNumbersWidth = Math.ceil(digits * charWidth) + LINE_NUMBERS_PADDING_PX;
  }

  const decorationsWidth = options.lineDecorationsWidth;
  const verticalScrollbarWidth =
    options.scrollbar.vertical === "hidden"
      ? 0
      : options.scrollbar.verticalScrollbarSize;
  const horizontalScrollbarHeight =
    options.scrollbar.horizontal === "hidden"
      ? 0
      : options.scrollbar.horizontalScrollbarSize;
  const overviewRulerWidth =
    options.overviewRulerLanes > 0 ? verticalScrollbarWidth : 0;
  const overviewRulerLeft = Math.max(0, safeWidth - overviewRulerWidth);

  const gutterTotalWidth =
    glyphMarginWidth + lineNumbersWidth + decorationsWidth;
  const availableWidth = Math.max(
    0,
    safeWidth - gutterTotalWidth - verticalScrollbarWidth,
  );

  const minimapWidth = options.minimap.enabled
    ? Math.min(
        Math.round(options.minimap.maxColumn * options.minimap.scale),
        Math.floor(availableWidth * MAX_MINIMAP_WIDTH_RATIO),
      )
    : 0;

  let minimapLeft: number;
  let glyphMarginLeft: number;
  let lineNumbersLeft: number;
  let decorationsLeft: number;
  let contentLeft: number;
  let contentWidth: number;

  if (options.minimap.side === "left") {
    minimapLeft = 0;
    glyphMarginLeft = minimapWidth;
    lineNumbersLeft = glyphMarginLeft + glyphMarginWidth;
    decorationsLeft = lineNumbersLeft + lineNumbersWidth;
    contentLeft = decorationsLeft + decorationsWidth;
    contentWidth = Math.max(
      0,
      safeWidth - contentLeft - verticalScrollbarWidth,
    );
  } else {
    glyphMarginLeft = 0;
    lineNumbersLeft = glyphMarginLeft + glyphMarginWidth;
    decorationsLeft = lineNumbersLeft + lineNumbersWidth;
    contentLeft = decorationsLeft + decorationsWidth;
    minimapLeft = Math.max(
      contentLeft,
      safeWidth - verticalScrollbarWidth - minimapWidth,
    );
    contentWidth = Math.max(0, minimapLeft - contentLeft);
  }

  const viewportColumn = Math.max(1, Math.floor(contentWidth / charWidth));

  return {
    width: safeWidth,
    height: safeHeight,
    glyphMarginLeft,
    glyphMarginWidth,
    lineNumbersLeft,
    lineNumbersWidth,
    decorationsLeft,
    decorationsWidth,
    contentLeft,
    contentWidth,
    minimapLeft,
    minimapWidth,
    verticalScrollbarWidth,
    horizontalScrollbarHeight,
    overviewRulerLeft,
    overviewRulerWidth,
    viewportColumn,
  };
}

/**
 * Manages editor viewport layout, O(1) virtualization for large unwrapped
 * files, O(log H) hidden-line folding projection, lazy word-wrap segment
 * caching, view-zone vertical offsets, sticky scroll headers, and 2D
 * scrolling / reveal operations.
 */
export class ViewportManager implements EditorDisposable {
  #model: ITextModel;
  #options: ComputedEditorOptions;
  #width: number;
  #height: number;
  #layoutInfo: EditorLayoutInfo;

  #scrollTop = 0;
  #scrollLeft = 0;
  #scrollWidth = 0;
  #scrollHeight = 0;

  #hiddenRanges: HiddenLineRange[] = [];
  #hiddenPrefixCounts: Int32Array = new Int32Array(0);
  #visibleBeforeHidden: Int32Array = new Int32Array(0);
  #totalHiddenLines = 0;

  #wrapSegmentsCache = new Map<number, WrappedLineSegment[]>();
  #wrapPrefixSums: Int32Array | null = null;
  #wrapPrefixDirty = true;

  #maxObservedLineCols = 0;
  #maxLineColsDirty = true;

  #viewZoneHeightProvider: ((afterLineNumber: number) => number) | null = null;
  #viewZonePrefixHeights: Float64Array | null = null;
  #viewZoneZeroHeight = 0;
  #viewZonePrefixDirty = true;

  #stickyScopes: StickyScrollScope[] = [];

  #modelContentSub: EditorDisposable | null = null;
  #disposed = false;

  readonly #onDidScrollChange = new EventSignal<IScrollEvent>();
  readonly #onDidLayoutChange = new EventSignal<EditorLayoutInfo>();

  /** Event emitted whenever scroll offsets or scrollable dimensions change. */
  readonly onDidScrollChange: IEvent<IScrollEvent> =
    this.#onDidScrollChange.event;

  /** Event emitted whenever computed {@link EditorLayoutInfo} changes. */
  readonly onDidLayoutChange: IEvent<EditorLayoutInfo> =
    this.#onDidLayoutChange.event;

  /**
   * Creates a new {@link ViewportManager} attached to `model` with resolved
   * `options` and initial viewport dimensions.
   */
  constructor(
    model: ITextModel,
    options: ComputedEditorOptions,
    width = DEFAULT_VIEWPORT_WIDTH,
    height = DEFAULT_VIEWPORT_HEIGHT,
  ) {
    this.#model = model;
    this.#options = options;
    this.#width = clampNonNegative(width);
    this.#height = clampNonNegative(height);
    this.#layoutInfo = computeEditorLayoutInfo(
      this.#width,
      this.#height,
      this.#options,
      this.#model.getLineCount(),
    );

    this.#attachModelListeners();
    this.#syncScrollDimensions(false);
  }

  /**
   * Replaces the set of hidden (folded) model line ranges. Overlapping or
   * adjacent intervals are normalized, merged, and indexed for O(log H)
   * model-to-view projection.
   */
  setHiddenAreas(ranges: readonly HiddenLineRange[]): void {
    if (this.#disposed) return;
    this.#applyHiddenRanges(ranges);
    this.#wrapPrefixDirty = true;
    this.#viewZonePrefixDirty = true;
    this.#syncScrollDimensions(true);
  }

  /**
   * Recomputes {@link EditorLayoutInfo} for a new viewport `width` and
   * `height`, invalidating viewport-dependent word wrapping and emitting
   * {@link onDidLayoutChange} / {@link onDidScrollChange} as needed.
   */
  layout(width: number, height: number): EditorLayoutInfo {
    if (this.#disposed) return this.#layoutInfo;

    const nextWidth = clampNonNegative(width);
    const nextHeight = clampNonNegative(height);
    const prevWrapCols = this.#getEffectiveWrapColumns();

    this.#width = nextWidth;
    this.#height = nextHeight;

    const nextLayout = computeEditorLayoutInfo(
      this.#width,
      this.#height,
      this.#options,
      this.#model.getLineCount(),
    );
    const layoutChanged = !layoutInfoEquals(this.#layoutInfo, nextLayout);
    this.#layoutInfo = nextLayout;

    const nextWrapCols = this.#getEffectiveWrapColumns();
    if (prevWrapCols !== nextWrapCols) {
      this.#invalidateWrapCache();
    }

    if (layoutChanged) {
      this.#onDidLayoutChange.fire(this.#layoutInfo);
    }

    this.#syncScrollDimensions(true);
    return this.#layoutInfo;
  }

  /**
   * Returns the latest computed {@link EditorLayoutInfo}.
   */
  getLayoutInfo(): EditorLayoutInfo {
    return this.#layoutInfo;
  }

  /**
   * Updates resolved editor options, refreshing layout metrics, wrap caches,
   * and scroll bounds when affected.
   */
  updateOptions(options: ComputedEditorOptions): void {
    if (this.#disposed) return;

    const prev = this.#options;
    const prevWrapCols = this.#getEffectiveWrapColumns();
    this.#options = options;

    const nextLayout = computeEditorLayoutInfo(
      this.#width,
      this.#height,
      this.#options,
      this.#model.getLineCount(),
    );
    const layoutChanged = !layoutInfoEquals(this.#layoutInfo, nextLayout);
    this.#layoutInfo = nextLayout;

    const nextWrapCols = this.#getEffectiveWrapColumns();
    if (
      prevWrapCols !== nextWrapCols ||
      prev.wrappingIndent !== options.wrappingIndent ||
      prev.tabSize !== options.tabSize
    ) {
      this.#invalidateWrapCache();
    }

    if (prev.tabSize !== options.tabSize) {
      this.#maxLineColsDirty = true;
    }

    if (layoutChanged) {
      this.#onDidLayoutChange.fire(this.#layoutInfo);
    }

    this.#syncScrollDimensions(true);
  }

  /**
   * Detaches from the current text model and attaches to `model`, resetting
   * hidden areas, sticky scopes, wrap caches, and scroll offsets.
   */
  setModel(model: ITextModel): void {
    if (this.#disposed || model === this.#model) return;

    this.#detachModelListeners();
    this.#model = model;
    this.#attachModelListeners();

    this.#hiddenRanges = [];
    this.#hiddenPrefixCounts = new Int32Array(0);
    this.#visibleBeforeHidden = new Int32Array(0);
    this.#totalHiddenLines = 0;
    this.#stickyScopes = [];
    this.#invalidateWrapCache();
    this.#maxObservedLineCols = 0;
    this.#maxLineColsDirty = true;
    this.#viewZonePrefixDirty = true;

    const nextLayout = computeEditorLayoutInfo(
      this.#width,
      this.#height,
      this.#options,
      this.#model.getLineCount(),
    );
    const layoutChanged = !layoutInfoEquals(this.#layoutInfo, nextLayout);
    this.#layoutInfo = nextLayout;

    if (layoutChanged) {
      this.#onDidLayoutChange.fire(this.#layoutInfo);
    }

    this.#setScrollPositionInternal(0, 0, true);
  }

  /**
   * Returns the current vertical scroll offset in logical pixels.
   */
  getScrollTop(): number {
    return this.#scrollTop;
  }

  /**
   * Sets the vertical scroll offset, clamped to valid scroll bounds.
   */
  setScrollTop(
    scrollTop: number,
    _scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed || !Number.isFinite(scrollTop)) return;
    this.#setScrollPositionInternal(scrollTop, this.#scrollLeft, true);
  }

  /**
   * Returns the current horizontal scroll offset in logical pixels.
   */
  getScrollLeft(): number {
    return this.#scrollLeft;
  }

  /**
   * Sets the horizontal scroll offset, clamped to valid scroll bounds.
   */
  setScrollLeft(
    scrollLeft: number,
    _scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed || !Number.isFinite(scrollLeft)) return;
    this.#setScrollPositionInternal(this.#scrollTop, scrollLeft, true);
  }

  /**
   * Atomically updates vertical and/or horizontal scroll offsets, emitting at
   * most one {@link onDidScrollChange} event.
   */
  setScrollPosition(
    pos: ScrollPositionInput,
    _scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed) return;
    const nextTop =
      pos.scrollTop !== undefined && Number.isFinite(pos.scrollTop)
        ? pos.scrollTop
        : this.#scrollTop;
    const nextLeft =
      pos.scrollLeft !== undefined && Number.isFinite(pos.scrollLeft)
        ? pos.scrollLeft
        : this.#scrollLeft;
    this.#setScrollPositionInternal(nextTop, nextLeft, true);
  }

  /**
   * Scrolls by `(deltaX, deltaY)` logical pixels scaled by
   * `options.mouseWheelScrollSensitivity`.
   */
  scrollBy(deltaX: number, deltaY: number): void {
    if (this.#disposed) return;
    const sensitivity = this.#options.mouseWheelScrollSensitivity;
    const dx = Number.isFinite(deltaX) ? deltaX * sensitivity : 0;
    const dy = Number.isFinite(deltaY) ? deltaY * sensitivity : 0;
    this.#setScrollPositionInternal(
      this.#scrollTop + dy,
      this.#scrollLeft + dx,
      true,
    );
  }

  /**
   * Returns total vertical scrollable height in logical pixels, accounting for
   * padding, view zones, and `scrollBeyondLastLine`.
   */
  getScrollHeight(): number {
    return this.#scrollHeight;
  }

  /**
   * Returns total horizontal scrollable width in logical pixels, accounting
   * for word wrap mode and `scrollBeyondLastColumn`.
   */
  getScrollWidth(): number {
    return this.#scrollWidth;
  }

  /**
   * Registers or clears a provider returning extra vertical pixels inserted
   * immediately after a 1-based model line (`0` for space above line `1`),
   * used for view zones, CodeLens, and peek views.
   */
  setViewZoneHeightProvider(
    fn: ((afterLineNumber: number) => number) | null,
  ): void {
    if (this.#disposed) return;
    this.#viewZoneHeightProvider = fn;
    this.#viewZonePrefixDirty = true;
    this.#syncScrollDimensions(true);
  }

  /**
   * Computes the virtualized slice of view lines currently visible in the
   * viewport, expanded by `overscanLines` on both top and bottom.
   *
   * Runs in O(visible lines) — never scanning the entire document when word
   * wrap is off and no view zones are attached.
   */
  getVisibleSlice(overscanLines = 0): VisibleViewportSlice {
    const totalViewLines = this.getTotalViewLineCount();
    const viewportHeight = this.#layoutInfo.height;
    const safeOverscan = Math.max(
      0,
      Number.isFinite(overscanLines) ? Math.floor(overscanLines) : 0,
    );

    if (totalViewLines === 0 || (viewportHeight <= 0 && safeOverscan === 0)) {
      return {
        firstViewLine: 0,
        lastViewLine: 0,
        firstModelLine: 0,
        lastModelLine: 0,
        lines: [],
        topOffsetPx: 0,
      };
    }

    const lineHeight = this.#options.fontInfo.lineHeight;
    let firstViewLine: number;
    let lastViewLine: number;

    if (this.#viewZoneHeightProvider === null) {
      const paddingTop = this.#options.padding.top;
      const rawFirst =
        Math.floor((this.#scrollTop - paddingTop) / lineHeight) + 1;
      const rawLast =
        viewportHeight > 0
          ? Math.ceil(
              (this.#scrollTop + viewportHeight - paddingTop) / lineHeight,
            )
          : rawFirst;
      firstViewLine = Math.max(
        1,
        Math.min(totalViewLines, rawFirst - safeOverscan),
      );
      lastViewLine = Math.max(
        firstViewLine,
        Math.min(totalViewLines, rawLast + safeOverscan),
      );
    } else {
      const rawFirst = this.#getViewLineAtVerticalOffset(this.#scrollTop);
      const rawLast =
        viewportHeight > 0
          ? this.#getViewLineAtVerticalOffset(
              this.#scrollTop + Math.max(0, viewportHeight - 1),
            )
          : rawFirst;
      firstViewLine = Math.max(
        1,
        Math.min(totalViewLines, rawFirst - safeOverscan),
      );
      lastViewLine = Math.max(
        firstViewLine,
        Math.min(totalViewLines, rawLast + safeOverscan),
      );
    }

    const lines: ViewLineMapping[] = [];
    const wrapCols = this.#getEffectiveWrapColumns();

    if (wrapCols === 0) {
      // O(visible lines) fast path (and O(log H) per line when folded).
      for (let v = firstViewLine; v <= lastViewLine; v++) {
        const modelLine = this.#visibleIndexToModelLine(v);
        const lineLen = this.#model.getLineLength(modelLine);
        lines.push({
          viewLineNumber: v,
          modelLineNumber: modelLine,
          wrapIndex: 0,
          startColumn: 1,
          endColumn: lineLen + 1,
          indentColumns: 0,
        });
      }
    } else {
      this.#ensureWrapPrefixSums();
      const prefix = this.#wrapPrefixSums!;
      const visibleCount = this.#getVisibleModelLineCount();

      // Locate the starting visible model line once via binary search, then
      // step sequentially through segments.
      let visIdx0 = this.#findVisibleIndexForViewLine(firstViewLine);
      let v = firstViewLine;

      while (v <= lastViewLine && visIdx0 < visibleCount) {
        const modelLine = this.#visibleIndexToModelLine(visIdx0 + 1);
        const segments = this.#getWrapSegments(modelLine);
        const segStartIdx = v - prefix[visIdx0] - 1;
        for (
          let s = segStartIdx;
          s < segments.length && v <= lastViewLine;
          s++
        ) {
          const seg = segments[s];
          lines.push({
            viewLineNumber: v,
            modelLineNumber: modelLine,
            wrapIndex: seg.wrapIndex,
            startColumn: seg.startColumn,
            endColumn: seg.endColumn,
            indentColumns: seg.indentColumns,
          });
          v += 1;
        }
        visIdx0 += 1;
      }
    }

    this.#observeVisibleModelLinesWidth(lines);

    const topOffsetPx =
      this.#getTopForViewLine(firstViewLine) - this.#scrollTop;
    return {
      firstViewLine,
      lastViewLine,
      firstModelLine: lines[0].modelLineNumber,
      lastModelLine: lines[lines.length - 1].modelLineNumber,
      lines,
      topOffsetPx,
    };
  }

  /**
   * Returns the visible model ranges intersecting the viewport, splitting into
   * separate {@link Range} instances across hidden folded line gaps.
   */
  getVisibleRanges(): Range[] {
    const slice = this.getVisibleSlice(0);
    if (slice.lines.length === 0) return [];

    const ranges: Range[] = [];
    let currentStartLine = slice.lines[0].modelLineNumber;
    let currentStartCol = slice.lines[0].startColumn;
    let currentEndLine = slice.lines[0].modelLineNumber;
    let currentEndCol = slice.lines[0].endColumn;

    for (let i = 1; i < slice.lines.length; i++) {
      const mapping = slice.lines[i];
      if (
        mapping.modelLineNumber === currentEndLine ||
        mapping.modelLineNumber === currentEndLine + 1
      ) {
        currentEndLine = mapping.modelLineNumber;
        currentEndCol = mapping.endColumn;
      } else {
        ranges.push(
          new Range(
            currentStartLine,
            currentStartCol,
            currentEndLine,
            currentEndCol,
          ),
        );
        currentStartLine = mapping.modelLineNumber;
        currentStartCol = mapping.startColumn;
        currentEndLine = mapping.modelLineNumber;
        currentEndCol = mapping.endColumn;
      }
    }

    ranges.push(
      new Range(
        currentStartLine,
        currentStartCol,
        currentEndLine,
        currentEndCol,
      ),
    );
    return ranges;
  }

  /**
   * Returns the total number of projected view lines after applying hidden
   * areas and word wrapping.
   */
  getTotalViewLineCount(): number {
    const visibleModelLines = this.#getVisibleModelLineCount();
    if (visibleModelLines === 0) return 0;

    if (this.#getEffectiveWrapColumns() === 0) {
      return visibleModelLines;
    }

    this.#ensureWrapPrefixSums();
    return this.#wrapPrefixSums![visibleModelLines];
  }

  /**
   * Returns the document-space vertical pixel offset of the top of 1-based
   * model `lineNumber` (including top padding and preceding view zones).
   */
  getTopForLineNumber(lineNumber: number): number {
    const totalViewLines = this.getTotalViewLineCount();
    if (totalViewLines === 0) {
      return this.#options.padding.top + this.#getViewZoneZeroHeight();
    }

    const clampedModelLine = this.#clampModelLine(lineNumber);
    const viewLine = this.#modelPositionToViewLine(clampedModelLine, 1);
    return this.#getTopForViewLine(viewLine);
  }

  /**
   * Returns the 1-based model line number occupying document-space
   * `verticalOffset` (in logical pixels).
   */
  getLineNumberAtVerticalOffset(verticalOffset: number): number {
    const totalViewLines = this.getTotalViewLineCount();
    if (totalViewLines === 0) return 1;

    const viewLine = this.#getViewLineAtVerticalOffset(verticalOffset);
    return this.#viewLineToMapping(viewLine).modelLineNumber;
  }

  /**
   * Converts editor-relative pixel coordinates `(x, y)` (accounting for
   * gutter width, horizontal scroll, vertical scroll, view zones, hidden
   * areas, word wrap, and tab expansion) into a 1-based model {@link Position}.
   */
  getPositionAtCoordinates(x: number, y: number): Position {
    const totalViewLines = this.getTotalViewLineCount();
    if (totalViewLines === 0) {
      return new Position(1, 1);
    }

    const docY = (Number.isFinite(y) ? y : 0) + this.#scrollTop;
    const viewLine = this.#getViewLineAtVerticalOffset(docY);
    const mapping = this.#viewLineToMapping(viewLine);

    const contentX =
      (Number.isFinite(x) ? x : 0) -
      this.#layoutInfo.contentLeft +
      this.#scrollLeft;
    const lineContent = this.#model.getLineContent(mapping.modelLineNumber);
    const isLastSegment = mapping.endColumn >= lineContent.length + 1;

    const column = WordWrapLayout.computeColumnAtX(
      lineContent,
      mapping.startColumn,
      mapping.endColumn,
      mapping.indentColumns,
      isLastSegment,
      contentX,
      this.#options.fontInfo.typicalHalfwidthCharacterWidth,
      this.#options.tabSize,
    );

    return new Position(mapping.modelLineNumber, column);
  }

  /**
   * Converts a 1-based model {@link IPosition} into editor-relative pixel
   * coordinates `{ top, left, height }`.
   */
  getCoordinatesForPosition(position: IPosition): EditorPositionCoordinates {
    const lineHeight = this.#options.fontInfo.lineHeight;
    const totalViewLines = this.getTotalViewLineCount();
    if (totalViewLines === 0) {
      return {
        top: this.#options.padding.top - this.#scrollTop,
        left: this.#layoutInfo.contentLeft - this.#scrollLeft,
        height: lineHeight,
      };
    }

    const valid = this.#model.validatePosition(position);
    const viewLine = this.#modelPositionToViewLine(
      valid.lineNumber,
      valid.column,
    );
    const mapping = this.#viewLineToMapping(viewLine);
    const docTop = this.#getTopForViewLine(viewLine);

    const lineContent = this.#model.getLineContent(mapping.modelLineNumber);
    const targetColumn =
      mapping.modelLineNumber === valid.lineNumber
        ? valid.column
        : mapping.startColumn;

    const visualCol = WordWrapLayout.computeVisualColumnInSegment(
      lineContent,
      mapping.startColumn,
      mapping.endColumn,
      mapping.indentColumns,
      targetColumn,
      this.#options.tabSize,
    );

    const left =
      this.#layoutInfo.contentLeft +
      visualCol * this.#options.fontInfo.typicalHalfwidthCharacterWidth -
      this.#scrollLeft;

    return {
      top: docTop - this.#scrollTop,
      left,
      height: lineHeight,
    };
  }

  /**
   * Minimally scrolls vertically so `lineNumber` is inside the viewport.
   */
  revealLine(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed) return;
    const lineTop = this.getTopForLineNumber(lineNumber);
    const lineBottom = lineTop + this.#options.fontInfo.lineHeight;
    const targetTop = this.#computeMinimalVerticalReveal(lineTop, lineBottom);
    this.setScrollTop(targetTop, scrollType);
  }

  /**
   * Scrolls vertically so `lineNumber` is centered in the viewport.
   */
  revealLineInCenter(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed) return;
    const lineTop = this.getTopForLineNumber(lineNumber);
    const lineHeight = this.#options.fontInfo.lineHeight;
    const targetTop =
      lineTop + lineHeight * 0.5 - this.#layoutInfo.height * 0.5;
    this.setScrollTop(targetTop, scrollType);
  }

  /**
   * Centers `lineNumber` vertically in the viewport only if it is currently
   * outside the visible vertical bounds.
   */
  revealLineInCenterIfOutsideViewport(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed) return;
    const lineTop = this.getTopForLineNumber(lineNumber);
    const lineBottom = lineTop + this.#options.fontInfo.lineHeight;
    if (
      lineTop < this.#scrollTop ||
      lineBottom > this.#scrollTop + this.#layoutInfo.height
    ) {
      this.revealLineInCenter(lineNumber, scrollType);
    }
  }

  /**
   * Scrolls vertically so `lineNumber` appears near the top of the viewport.
   */
  revealLineNearTop(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed) return;
    const lineTop = this.getTopForLineNumber(lineNumber);
    const targetTop =
      lineTop - Math.floor(this.#layoutInfo.height * NEAR_TOP_VIEWPORT_RATIO);
    this.setScrollTop(targetTop, scrollType);
  }

  /**
   * Minimally scrolls vertically and horizontally so `position` is visible in
   * the viewport.
   */
  revealPosition(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed || this.getTotalViewLineCount() === 0) return;
    const valid = this.#model.validatePosition(position);
    this.#observeLineWidth(valid.lineNumber);

    const viewLine = this.#modelPositionToViewLine(
      valid.lineNumber,
      valid.column,
    );
    const top = this.#getTopForViewLine(viewLine);
    const bottom = top + this.#options.fontInfo.lineHeight;
    const targetTop = this.#computeMinimalVerticalReveal(top, bottom);

    const colX = this.#getContentXForPosition(valid, viewLine);
    const charWidth = this.#options.fontInfo.typicalHalfwidthCharacterWidth;
    const targetLeft = this.#computeMinimalHorizontalReveal(
      colX,
      colX + charWidth,
    );

    this.setScrollPosition(
      { scrollTop: targetTop, scrollLeft: targetLeft },
      scrollType,
    );
  }

  /**
   * Scrolls vertically to center `position` in the viewport and minimally
   * scrolls horizontally to make its column visible.
   */
  revealPositionInCenter(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed || this.getTotalViewLineCount() === 0) return;
    const valid = this.#model.validatePosition(position);
    this.#observeLineWidth(valid.lineNumber);

    const viewLine = this.#modelPositionToViewLine(
      valid.lineNumber,
      valid.column,
    );
    const top = this.#getTopForViewLine(viewLine);
    const lineHeight = this.#options.fontInfo.lineHeight;
    const targetTop = top + lineHeight * 0.5 - this.#layoutInfo.height * 0.5;

    const colX = this.#getContentXForPosition(valid, viewLine);
    const charWidth = this.#options.fontInfo.typicalHalfwidthCharacterWidth;
    const targetLeft = this.#computeMinimalHorizontalReveal(
      colX,
      colX + charWidth,
    );

    this.setScrollPosition(
      { scrollTop: targetTop, scrollLeft: targetLeft },
      scrollType,
    );
  }

  /**
   * Minimally scrolls vertically and horizontally so `range` is visible in the
   * viewport (favoring the start of the range if taller or wider than the
   * viewport).
   */
  revealRange(
    range: IRange,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed || this.getTotalViewLineCount() === 0) return;
    const valid = this.#model.validateRange(range);
    this.#observeLineWidth(valid.startLineNumber);
    this.#observeLineWidth(valid.endLineNumber);

    const startViewLine = this.#modelPositionToViewLine(
      valid.startLineNumber,
      valid.startColumn,
    );
    const endViewLine = this.#modelPositionToViewLine(
      valid.endLineNumber,
      valid.endColumn,
    );
    const startTop = this.#getTopForViewLine(startViewLine);
    const endBottom =
      this.#getTopForViewLine(endViewLine) + this.#options.fontInfo.lineHeight;

    const targetTop = this.#computeMinimalVerticalReveal(startTop, endBottom);
    const targetLeft = this.#computeHorizontalRevealForRange(
      valid,
      startViewLine,
      endViewLine,
    );

    this.setScrollPosition(
      { scrollTop: targetTop, scrollLeft: targetLeft },
      scrollType,
    );
  }

  /**
   * Centers `range` vertically in the viewport (or aligns its start to the top
   * when taller than the viewport) and ensures its columns are horizontally
   * visible.
   */
  revealRangeInCenter(
    range: IRange,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#disposed || this.getTotalViewLineCount() === 0) return;
    const valid = this.#model.validateRange(range);
    this.#observeLineWidth(valid.startLineNumber);
    this.#observeLineWidth(valid.endLineNumber);

    const startViewLine = this.#modelPositionToViewLine(
      valid.startLineNumber,
      valid.startColumn,
    );
    const endViewLine = this.#modelPositionToViewLine(
      valid.endLineNumber,
      valid.endColumn,
    );
    const startTop = this.#getTopForViewLine(startViewLine);
    const endBottom =
      this.#getTopForViewLine(endViewLine) + this.#options.fontInfo.lineHeight;

    const targetTop =
      endBottom - startTop <= this.#layoutInfo.height
        ? (startTop + endBottom) * 0.5 - this.#layoutInfo.height * 0.5
        : startTop;
    const targetLeft = this.#computeHorizontalRevealForRange(
      valid,
      startViewLine,
      endViewLine,
    );

    this.setScrollPosition(
      { scrollTop: targetTop, scrollLeft: targetLeft },
      scrollType,
    );
  }

  /**
   * Registers enclosing scope ranges used by {@link getStickyScrollLines}.
   */
  setStickyScopes(scopes: readonly StickyScrollScope[]): void {
    if (this.#disposed) return;
    const valid: StickyScrollScope[] = [];
    for (const scope of scopes) {
      if (
        Number.isFinite(scope.startLineNumber) &&
        Number.isFinite(scope.endLineNumber)
      ) {
        const start = Math.floor(scope.startLineNumber);
        const end = Math.floor(scope.endLineNumber);
        if (start >= 1 && end > start) {
          valid.push({ startLineNumber: start, endLineNumber: end });
        }
      }
    }
    valid.sort(
      (a, b) =>
        a.startLineNumber - b.startLineNumber ||
        b.endLineNumber - a.endLineNumber,
    );
    this.#stickyScopes = valid;
  }

  /**
   * Returns up to `options.stickyScroll.maxLineCount` enclosing scope start
   * line numbers whose `startLineNumber < topVisibleLine <= endLineNumber`,
   * ordered outer-to-inner. Returns `[]` when `options.stickyScroll.enabled`
   * is `false`.
   */
  getStickyScrollLines(): number[] {
    if (
      !this.#options.stickyScroll.enabled ||
      this.#stickyScopes.length === 0
    ) {
      return [];
    }

    const totalViewLines = this.getTotalViewLineCount();
    if (totalViewLines === 0) return [];

    const topVisibleLine = this.getLineNumberAtVerticalOffset(this.#scrollTop);
    const maxCount = this.#options.stickyScroll.maxLineCount;
    const result: number[] = [];

    for (const scope of this.#stickyScopes) {
      if (scope.startLineNumber >= topVisibleLine) {
        break;
      }
      if (
        topVisibleLine <= scope.endLineNumber &&
        !this.#isModelLineHidden(scope.startLineNumber)
      ) {
        if (
          result.length === 0 ||
          result[result.length - 1] !== scope.startLineNumber
        ) {
          result.push(scope.startLineNumber);
          if (result.length >= maxCount) {
            break;
          }
        }
      }
    }

    return result;
  }

  /**
   * Disposes model subscriptions and event signals owned by this viewport.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#detachModelListeners();
    this.#onDidScrollChange.dispose();
    this.#onDidLayoutChange.dispose();
    this.#wrapSegmentsCache.clear();
    this.#wrapPrefixSums = null;
    this.#viewZonePrefixHeights = null;
    this.#hiddenRanges = [];
    this.#stickyScopes = [];
  }

  #attachModelListeners(): void {
    this.#modelContentSub = this.#model.onDidChangeContent((event) => {
      this.#handleModelContentChanged(event);
    });
  }

  #detachModelListeners(): void {
    if (this.#modelContentSub !== null) {
      this.#modelContentSub.dispose();
      this.#modelContentSub = null;
    }
  }

  #handleModelContentChanged(event: IModelContentChangedEvent): void {
    const lineCount = this.#model.getLineCount();

    if (this.#hiddenRanges.length > 0) {
      this.#applyHiddenRanges(this.#hiddenRanges);
    }

    if (this.#getEffectiveWrapColumns() > 0) {
      if (event.isFlush || event.changes.length === 0) {
        this.#invalidateWrapCache();
      } else {
        let structuralChange = false;
        let minChangedLine = lineCount + 1;

        for (const change of event.changes) {
          if (change.range.startLineNumber < minChangedLine) {
            minChangedLine = change.range.startLineNumber;
          }
          if (
            change.range.startLineNumber !== change.range.endLineNumber ||
            change.text.includes("\n") ||
            change.text.includes("\r")
          ) {
            structuralChange = true;
          }
        }

        if (structuralChange) {
          for (const key of this.#wrapSegmentsCache.keys()) {
            if (key >= minChangedLine) {
              this.#wrapSegmentsCache.delete(key);
            }
          }
        } else {
          for (const change of event.changes) {
            this.#wrapSegmentsCache.delete(change.range.startLineNumber);
          }
        }
        this.#wrapPrefixDirty = true;
      }
    }

    if (lineCount <= EAGER_LINE_WIDTH_SCAN_LIMIT) {
      this.#maxLineColsDirty = true;
    } else if (event.isFlush) {
      this.#maxObservedLineCols = 0;
      this.#maxLineColsDirty = true;
    } else {
      for (const change of event.changes) {
        const startLine = this.#clampModelLine(change.range.startLineNumber);
        this.#observeLineWidth(startLine);
      }
    }

    if (this.#viewZoneHeightProvider !== null) {
      this.#viewZonePrefixDirty = true;
    }

    const nextLayout = computeEditorLayoutInfo(
      this.#width,
      this.#height,
      this.#options,
      lineCount,
    );
    const layoutChanged = !layoutInfoEquals(this.#layoutInfo, nextLayout);
    this.#layoutInfo = nextLayout;

    if (layoutChanged) {
      if (
        this.#options.wordWrap === "on" ||
        this.#options.wordWrap === "bounded"
      ) {
        this.#invalidateWrapCache();
      }
      this.#onDidLayoutChange.fire(this.#layoutInfo);
    }

    this.#syncScrollDimensions(true);
  }

  #applyHiddenRanges(ranges: readonly HiddenLineRange[]): void {
    const lineCount = this.#model.getLineCount();
    const normalized: HiddenLineRange[] = [];

    for (const r of ranges) {
      if (
        !Number.isFinite(r.startLineNumber) ||
        !Number.isFinite(r.endLineNumber)
      ) {
        continue;
      }
      const start = Math.max(1, Math.floor(r.startLineNumber));
      const end = Math.min(lineCount, Math.floor(r.endLineNumber));
      if (start <= end) {
        normalized.push({ startLineNumber: start, endLineNumber: end });
      }
    }

    normalized.sort(
      (a, b) =>
        a.startLineNumber - b.startLineNumber ||
        a.endLineNumber - b.endLineNumber,
    );

    const merged: HiddenLineRange[] = [];
    for (const r of normalized) {
      if (merged.length === 0) {
        merged.push(r);
      } else {
        const last = merged[merged.length - 1];
        if (r.startLineNumber <= last.endLineNumber + 1) {
          merged[merged.length - 1] = {
            startLineNumber: last.startLineNumber,
            endLineNumber: Math.max(last.endLineNumber, r.endLineNumber),
          };
        } else {
          merged.push(r);
        }
      }
    }

    const count = merged.length;
    const prefixCounts = new Int32Array(count);
    const visibleBefore = new Int32Array(count);
    let cumulativeHidden = 0;

    for (let i = 0; i < count; i++) {
      const range = merged[i];
      visibleBefore[i] = range.startLineNumber - 1 - cumulativeHidden;
      cumulativeHidden += range.endLineNumber - range.startLineNumber + 1;
      prefixCounts[i] = cumulativeHidden;
    }

    this.#hiddenRanges = merged;
    this.#hiddenPrefixCounts = prefixCounts;
    this.#visibleBeforeHidden = visibleBefore;
    this.#totalHiddenLines = cumulativeHidden;
  }

  #getVisibleModelLineCount(): number {
    return Math.max(0, this.#model.getLineCount() - this.#totalHiddenLines);
  }

  #isModelLineHidden(modelLineNumber: number): boolean {
    const hidden = this.#hiddenRanges;
    if (hidden.length === 0) return false;

    let lo = 0;
    let hi = hidden.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const range = hidden[mid];
      if (modelLineNumber < range.startLineNumber) {
        hi = mid - 1;
      } else if (modelLineNumber > range.endLineNumber) {
        lo = mid + 1;
      } else {
        return true;
      }
    }
    return false;
  }

  #modelLineToVisibleIndex(modelLineNumber: number): number {
    const visibleCount = this.#getVisibleModelLineCount();
    if (visibleCount === 0) return 0;

    const hidden = this.#hiddenRanges;
    if (hidden.length === 0) {
      return Math.max(1, Math.min(visibleCount, modelLineNumber));
    }

    // Binary search for largest index i with hidden[i].startLineNumber <= modelLineNumber.
    let lo = 0;
    let hi = hidden.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (hidden[mid].startLineNumber <= modelLineNumber) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (found === -1) {
      return modelLineNumber;
    }

    if (modelLineNumber <= hidden[found].endLineNumber) {
      // Hidden line projects to the preceding visible fold header (or line 1 if folded from start).
      return Math.max(1, this.#visibleBeforeHidden[found]);
    }

    return modelLineNumber - this.#hiddenPrefixCounts[found];
  }

  #visibleIndexToModelLine(visibleIndex: number): number {
    const hidden = this.#hiddenRanges;
    if (hidden.length === 0) {
      return visibleIndex;
    }

    // Binary search for largest index i with visibleBeforeHidden[i] < visibleIndex.
    let lo = 0;
    let hi = hidden.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.#visibleBeforeHidden[mid] < visibleIndex) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (found === -1) {
      return visibleIndex;
    }

    return visibleIndex + this.#hiddenPrefixCounts[found];
  }

  #getEffectiveWrapColumns(): number {
    switch (this.#options.wordWrap) {
      case "off":
        return 0;
      case "on":
        return Math.max(1, this.#layoutInfo.viewportColumn);
      case "wordWrapColumn":
        return Math.max(1, this.#options.wordWrapColumn);
      case "bounded":
        return Math.max(
          1,
          Math.min(
            this.#layoutInfo.viewportColumn,
            this.#options.wordWrapColumn,
          ),
        );
    }
  }

  #invalidateWrapCache(): void {
    this.#wrapSegmentsCache.clear();
    this.#wrapPrefixSums = null;
    this.#wrapPrefixDirty = true;
  }

  #getWrapSegments(modelLineNumber: number): WrappedLineSegment[] {
    const cached = this.#wrapSegmentsCache.get(modelLineNumber);
    if (cached !== undefined) {
      return cached;
    }

    const wrapCols = this.#getEffectiveWrapColumns();
    const content = this.#model.getLineContent(modelLineNumber);
    const segments = WordWrapLayout.computeSegments(
      content,
      wrapCols,
      this.#options.wrappingIndent,
      this.#options.tabSize,
      modelLineNumber,
    );
    this.#wrapSegmentsCache.set(modelLineNumber, segments);
    return segments;
  }

  #ensureWrapPrefixSums(): void {
    if (!this.#wrapPrefixDirty && this.#wrapPrefixSums !== null) return;

    const visibleCount = this.#getVisibleModelLineCount();
    const prefix = new Int32Array(visibleCount + 1);
    let total = 0;

    for (let i = 0; i < visibleCount; i++) {
      const modelLine = this.#visibleIndexToModelLine(i + 1);
      const segCount = this.#getWrapSegments(modelLine).length;
      total += segCount;
      prefix[i + 1] = total;
    }

    this.#wrapPrefixSums = prefix;
    this.#wrapPrefixDirty = false;
  }

  #findVisibleIndexForViewLine(viewLineNumber: number): number {
    const prefix = this.#wrapPrefixSums!;
    let lo = 0;
    let hi = prefix.length - 2;
    let result = 0;

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (prefix[mid] < viewLineNumber) {
        result = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return result;
  }

  #modelPositionToViewLine(modelLineNumber: number, column: number): number {
    const visibleIdx = this.#modelLineToVisibleIndex(modelLineNumber);
    if (this.#getEffectiveWrapColumns() === 0) {
      return visibleIdx;
    }

    this.#ensureWrapPrefixSums();
    const prefix = this.#wrapPrefixSums!;
    const resolvedModelLine = this.#visibleIndexToModelLine(visibleIdx);
    const baseViewLine = prefix[visibleIdx - 1] + 1;

    if (resolvedModelLine !== modelLineNumber) {
      return baseViewLine;
    }

    const segments = this.#getWrapSegments(resolvedModelLine);
    for (let s = 0; s < segments.length - 1; s++) {
      if (column < segments[s].endColumn) {
        return baseViewLine + s;
      }
    }
    return baseViewLine + segments.length - 1;
  }

  #viewLineToMapping(viewLineNumber: number): ViewLineMapping {
    const total = this.getTotalViewLineCount();
    const clampedViewLine = Math.max(1, Math.min(total, viewLineNumber));

    if (this.#getEffectiveWrapColumns() === 0) {
      const modelLine = this.#visibleIndexToModelLine(clampedViewLine);
      const lineLen = this.#model.getLineLength(modelLine);
      return {
        viewLineNumber: clampedViewLine,
        modelLineNumber: modelLine,
        wrapIndex: 0,
        startColumn: 1,
        endColumn: lineLen + 1,
        indentColumns: 0,
      };
    }

    this.#ensureWrapPrefixSums();
    const visIdx0 = this.#findVisibleIndexForViewLine(clampedViewLine);
    const modelLine = this.#visibleIndexToModelLine(visIdx0 + 1);
    const segments = this.#getWrapSegments(modelLine);
    const wrapIndex = clampedViewLine - this.#wrapPrefixSums![visIdx0] - 1;
    const seg = segments[Math.min(wrapIndex, segments.length - 1)];

    return {
      viewLineNumber: clampedViewLine,
      modelLineNumber: modelLine,
      wrapIndex: seg.wrapIndex,
      startColumn: seg.startColumn,
      endColumn: seg.endColumn,
      indentColumns: seg.indentColumns,
    };
  }

  #getSafeZoneHeight(
    provider: (afterLineNumber: number) => number,
    afterLineNumber: number,
  ): number {
    const h = provider(afterLineNumber);
    return Number.isFinite(h) && h > 0 ? h : 0;
  }

  #ensureViewZonePrefix(provider: (afterLineNumber: number) => number): void {
    const visibleCount = this.#getVisibleModelLineCount();
    if (
      !this.#viewZonePrefixDirty &&
      this.#viewZonePrefixHeights !== null &&
      this.#viewZonePrefixHeights.length === visibleCount + 1
    ) {
      return;
    }

    this.#viewZoneZeroHeight = this.#getSafeZoneHeight(provider, 0);
    const prefix = new Float64Array(visibleCount + 1);
    let acc = 0;

    for (let i = 0; i < visibleCount; i++) {
      const modelLine = this.#visibleIndexToModelLine(i + 1);
      acc += this.#getSafeZoneHeight(provider, modelLine);
      prefix[i + 1] = acc;
    }

    this.#viewZonePrefixHeights = prefix;
    this.#viewZonePrefixDirty = false;
  }

  #getViewZoneZeroHeight(): number {
    const provider = this.#viewZoneHeightProvider;
    if (provider === null) return 0;
    this.#ensureViewZonePrefix(provider);
    return this.#viewZoneZeroHeight;
  }

  #getTotalViewZoneHeight(): number {
    const provider = this.#viewZoneHeightProvider;
    if (provider === null) return 0;
    this.#ensureViewZonePrefix(provider);
    const prefix = this.#viewZonePrefixHeights!;
    return this.#viewZoneZeroHeight + prefix[prefix.length - 1];
  }

  #getTopForViewLine(viewLineNumber: number): number {
    const lineHeight = this.#options.fontInfo.lineHeight;
    const paddingTop = this.#options.padding.top;
    const clampedViewLine = Math.max(
      1,
      Math.min(Math.max(1, this.getTotalViewLineCount()), viewLineNumber),
    );

    const provider = this.#viewZoneHeightProvider;
    if (provider === null) {
      return paddingTop + (clampedViewLine - 1) * lineHeight;
    }

    this.#ensureViewZonePrefix(provider);
    const visibleIdx =
      this.#getEffectiveWrapColumns() === 0
        ? clampedViewLine
        : this.#findVisibleIndexForViewLine(clampedViewLine) + 1;
    const prefix = this.#viewZonePrefixHeights!;

    return (
      paddingTop +
      this.#viewZoneZeroHeight +
      (clampedViewLine - 1) * lineHeight +
      prefix[visibleIdx - 1]
    );
  }

  #getViewLineAtVerticalOffset(verticalOffset: number): number {
    const totalViewLines = this.getTotalViewLineCount();
    if (totalViewLines <= 1) return Math.max(1, totalViewLines);

    const safeOffset = Number.isFinite(verticalOffset) ? verticalOffset : 0;
    const lineHeight = this.#options.fontInfo.lineHeight;

    if (this.#viewZoneHeightProvider === null) {
      const raw =
        Math.floor((safeOffset - this.#options.padding.top) / lineHeight) + 1;
      return Math.max(1, Math.min(totalViewLines, raw));
    }

    // Binary search for largest view line v whose top <= safeOffset.
    let lo = 1;
    let hi = totalViewLines;
    let found = 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.#getTopForViewLine(mid) <= safeOffset) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found;
  }

  #ensureMaxLineCols(): number {
    if (!this.#maxLineColsDirty) {
      return this.#maxObservedLineCols;
    }

    const lineCount = this.#model.getLineCount();
    const tabSize = this.#options.tabSize;
    const scanLimit =
      lineCount <= EAGER_LINE_WIDTH_SCAN_LIMIT
        ? lineCount
        : Math.min(lineCount, LARGE_MODEL_INITIAL_SAMPLE_LINES);

    let maxCols =
      lineCount <= EAGER_LINE_WIDTH_SCAN_LIMIT ? 0 : this.#maxObservedLineCols;

    for (let line = 1; line <= scanLimit; line++) {
      const cols = computeLineVisualWidth(
        this.#model.getLineContent(line),
        tabSize,
      );
      if (cols > maxCols) {
        maxCols = cols;
      }
    }

    this.#maxObservedLineCols = maxCols;
    this.#maxLineColsDirty = false;
    return maxCols;
  }

  #observeLineWidth(modelLineNumber: number): void {
    const cols = computeLineVisualWidth(
      this.#model.getLineContent(modelLineNumber),
      this.#options.tabSize,
    );
    if (cols > this.#maxObservedLineCols) {
      this.#maxObservedLineCols = cols;
      this.#syncScrollDimensions(true);
    }
  }

  #observeVisibleModelLinesWidth(lines: readonly ViewLineMapping[]): void {
    if (
      this.#options.wordWrap === "on" ||
      this.#options.wordWrap === "bounded" ||
      this.#model.getLineCount() <= EAGER_LINE_WIDTH_SCAN_LIMIT
    ) {
      return;
    }

    const tabSize = this.#options.tabSize;
    let prevModelLine = -1;
    let updated = false;

    for (const mapping of lines) {
      if (mapping.modelLineNumber === prevModelLine) continue;
      prevModelLine = mapping.modelLineNumber;
      const cols = computeLineVisualWidth(
        this.#model.getLineContent(mapping.modelLineNumber),
        tabSize,
      );
      if (cols > this.#maxObservedLineCols) {
        this.#maxObservedLineCols = cols;
        updated = true;
      }
    }

    if (updated) {
      this.#syncScrollDimensions(true);
    }
  }

  #computeScrollDimensions(): {
    readonly scrollWidth: number;
    readonly scrollHeight: number;
  } {
    const lineHeight = this.#options.fontInfo.lineHeight;
    const viewportHeight = this.#layoutInfo.height;
    const totalViewLines = this.getTotalViewLineCount();
    const totalViewZoneHeight = this.#getTotalViewZoneHeight();

    let scrollHeight: number;
    if (totalViewLines === 0) {
      scrollHeight = Math.max(
        viewportHeight,
        this.#options.padding.top +
          totalViewZoneHeight +
          this.#options.padding.bottom,
      );
    } else {
      const baseHeight =
        this.#options.padding.top +
        totalViewLines * lineHeight +
        totalViewZoneHeight +
        this.#options.padding.bottom;
      if (this.#options.scrollBeyondLastLine) {
        scrollHeight = Math.max(
          viewportHeight,
          baseHeight + Math.max(0, viewportHeight - lineHeight),
        );
      } else {
        scrollHeight = Math.max(viewportHeight, baseHeight);
      }
    }

    const contentWidth = this.#layoutInfo.contentWidth;
    const charWidth = this.#options.fontInfo.typicalHalfwidthCharacterWidth;
    let scrollWidth = contentWidth;

    if (this.#options.wordWrap === "off") {
      const maxCols = this.#ensureMaxLineCols();
      const neededWidth = Math.ceil(
        (maxCols + this.#options.scrollBeyondLastColumn) * charWidth,
      );
      scrollWidth = Math.max(contentWidth, neededWidth);
    } else if (this.#options.wordWrap === "wordWrapColumn") {
      const maxCols = Math.min(
        this.#ensureMaxLineCols(),
        this.#options.wordWrapColumn,
      );
      const neededWidth = Math.ceil(
        (maxCols + this.#options.scrollBeyondLastColumn) * charWidth,
      );
      scrollWidth = Math.max(contentWidth, neededWidth);
    }

    return { scrollWidth, scrollHeight };
  }

  #syncScrollDimensions(emit: boolean): void {
    this.#setScrollPositionInternal(this.#scrollTop, this.#scrollLeft, emit);
  }

  #setScrollPositionInternal(
    requestedTop: number,
    requestedLeft: number,
    emit: boolean,
  ): void {
    const { scrollWidth, scrollHeight } = this.#computeScrollDimensions();
    const maxScrollTop = Math.max(0, scrollHeight - this.#layoutInfo.height);
    const maxScrollLeft = Math.max(
      0,
      scrollWidth - this.#layoutInfo.contentWidth,
    );

    const nextTop = Math.max(0, Math.min(maxScrollTop, requestedTop));
    const nextLeft = Math.max(0, Math.min(maxScrollLeft, requestedLeft));

    const scrollTopChanged = nextTop !== this.#scrollTop;
    const scrollLeftChanged = nextLeft !== this.#scrollLeft;
    const scrollWidthChanged = scrollWidth !== this.#scrollWidth;
    const scrollHeightChanged = scrollHeight !== this.#scrollHeight;

    this.#scrollTop = nextTop;
    this.#scrollLeft = nextLeft;
    this.#scrollWidth = scrollWidth;
    this.#scrollHeight = scrollHeight;

    if (
      emit &&
      (scrollTopChanged ||
        scrollLeftChanged ||
        scrollWidthChanged ||
        scrollHeightChanged)
    ) {
      this.#onDidScrollChange.fire({
        scrollTop: this.#scrollTop,
        scrollLeft: this.#scrollLeft,
        scrollWidth: this.#scrollWidth,
        scrollHeight: this.#scrollHeight,
        scrollTopChanged,
        scrollLeftChanged,
        scrollWidthChanged,
        scrollHeightChanged,
      });
    }
  }

  #clampModelLine(lineNumber: number): number {
    const lineCount = this.#model.getLineCount();
    if (!Number.isFinite(lineNumber)) return 1;
    return Math.max(1, Math.min(lineCount, Math.floor(lineNumber)));
  }

  #computeMinimalVerticalReveal(top: number, bottom: number): number {
    const viewportHeight = this.#layoutInfo.height;
    if (bottom - top > viewportHeight) {
      return top;
    }
    if (top < this.#scrollTop) {
      return top;
    }
    if (bottom > this.#scrollTop + viewportHeight) {
      return bottom - viewportHeight;
    }
    return this.#scrollTop;
  }

  #computeMinimalHorizontalReveal(left: number, right: number): number {
    const contentWidth = this.#layoutInfo.contentWidth;
    if (right - left > contentWidth) {
      return left;
    }
    if (left < this.#scrollLeft) {
      return left;
    }
    if (right > this.#scrollLeft + contentWidth) {
      return right - contentWidth;
    }
    return this.#scrollLeft;
  }

  #getContentXForPosition(position: Position, viewLine: number): number {
    const mapping = this.#viewLineToMapping(viewLine);
    const lineContent = this.#model.getLineContent(mapping.modelLineNumber);
    const col =
      mapping.modelLineNumber === position.lineNumber
        ? position.column
        : mapping.startColumn;
    const visualCol = WordWrapLayout.computeVisualColumnInSegment(
      lineContent,
      mapping.startColumn,
      mapping.endColumn,
      mapping.indentColumns,
      col,
      this.#options.tabSize,
    );
    return visualCol * this.#options.fontInfo.typicalHalfwidthCharacterWidth;
  }

  #computeHorizontalRevealForRange(
    validRange: Range,
    startViewLine: number,
    endViewLine: number,
  ): number {
    const charWidth = this.#options.fontInfo.typicalHalfwidthCharacterWidth;
    const startX = this.#getContentXForPosition(
      validRange.getStartPosition(),
      startViewLine,
    );

    if (startViewLine === endViewLine) {
      const endX = this.#getContentXForPosition(
        validRange.getEndPosition(),
        endViewLine,
      );
      return this.#computeMinimalHorizontalReveal(
        startX,
        Math.max(startX + charWidth, endX),
      );
    }

    return this.#computeMinimalHorizontalReveal(startX, startX + charWidth);
  }
}
