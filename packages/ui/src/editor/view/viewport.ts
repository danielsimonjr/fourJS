/**
 * Viewport virtualization, layout metrics, word wrapping, hidden-line folding
 * projection, view-zone vertical offset accounting, sticky scroll, and 2D
 * scrolling for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Layout metrics,
 * scroll/reveal semantics, and view-line projection design are compatible with
 * the MIT-licensed Monaco Editor / VS Code viewport architecture.
 */

import type { ComputedEditorOptions } from "../interaction/options-types.js";
import {
  Position,
  Range,
  type IPosition,
  type IRange,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type IModelContentChangedEvent,
} from "../model/uri-events.js";
import {
  EMPTY_HIDDEN_AREA_INDEX,
  buildHiddenAreaIndex,
  buildVisibleLineMappings,
  buildVisibleRangesFromMappings,
  clampModelLine,
  computeEditorLayoutInfo,
  computeEffectiveWrapColumns,
  computeMinimalRevealOffset,
  computeViewZonePrefixHeights,
  computeViewportScrollDimensions,
  findVisibleIndexInWrapPrefix,
  layoutInfoEquals,
  modelLineToVisibleIndexInIndex,
  normalizeStickyScopes,
  observeVisibleLinesMaxCols,
  pruneWrapCacheForContentChange,
  scanModelMaxLineCols,
  selectStickyScrollLines,
  visibleIndexToModelLineInIndex,
  type HiddenAreaIndex,
} from "./viewport-layout.js";
import {
  ScrollType,
  WordWrapLayout,
  clampNonNegative,
  computeLineVisualWidth,
  type EditorLayoutInfo,
  type EditorPositionCoordinates,
  type HiddenLineRange,
  type IScrollEvent,
  type ScrollPositionInput,
  type StickyScrollScope,
  type ViewLineMapping,
  type VisibleViewportSlice,
  type WrappedLineSegment,
} from "./word-wrap.js";

/** Models at or below this line count compute exact max line widths eagerly. */
const EAGER_LINE_WIDTH_SCAN_LIMIT = 2000;

/** Number of initial lines sampled for horizontal scroll width on very large files. */
const LARGE_MODEL_INITIAL_SAMPLE_LINES = 200;

/** Default editor viewport width in logical pixels. */
const DEFAULT_VIEWPORT_WIDTH = 800;

/** Default editor viewport height in logical pixels. */
const DEFAULT_VIEWPORT_HEIGHT = 600;

/** Ratio of viewport height left above the target line by `revealLineNearTop`. */
const NEAR_TOP_VIEWPORT_RATIO = 0.2;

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

  #hiddenIndex: HiddenAreaIndex = EMPTY_HIDDEN_AREA_INDEX;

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
    this.#hiddenIndex = buildHiddenAreaIndex(
      ranges,
      this.#model.getLineCount(),
    );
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

    if (prevWrapCols !== this.#getEffectiveWrapColumns()) {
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

    if (
      prevWrapCols !== this.#getEffectiveWrapColumns() ||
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

    this.#hiddenIndex = EMPTY_HIDDEN_AREA_INDEX;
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
    let rawFirst: number;
    let rawLast: number;

    if (this.#viewZoneHeightProvider === null) {
      const paddingTop = this.#options.padding.top;
      rawFirst = Math.floor((this.#scrollTop - paddingTop) / lineHeight) + 1;
      rawLast =
        viewportHeight > 0
          ? Math.ceil(
              (this.#scrollTop + viewportHeight - paddingTop) / lineHeight,
            )
          : rawFirst;
    } else {
      rawFirst = this.#getViewLineAtVerticalOffset(this.#scrollTop);
      rawLast =
        viewportHeight > 0
          ? this.#getViewLineAtVerticalOffset(
              this.#scrollTop + Math.max(0, viewportHeight - 1),
            )
          : rawFirst;
    }

    const firstViewLine = Math.max(
      1,
      Math.min(totalViewLines, rawFirst - safeOverscan),
    );
    const lastViewLine = Math.max(
      firstViewLine,
      Math.min(totalViewLines, rawLast + safeOverscan),
    );

    const wrapCols = this.#getEffectiveWrapColumns();
    if (wrapCols > 0) {
      this.#ensureWrapPrefixSums();
    }

    const lines = buildVisibleLineMappings(
      this.#model,
      this.#hiddenIndex,
      firstViewLine,
      lastViewLine,
      wrapCols,
      this.#getVisibleModelLineCount(),
      this.#wrapPrefixSums,
      (modelLine) => this.#getWrapSegments(modelLine),
    );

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
    return buildVisibleRangesFromMappings(this.getVisibleSlice(0).lines);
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
    if (this.getTotalViewLineCount() === 0) {
      return this.#options.padding.top + this.#getViewZoneZeroHeight();
    }

    const clampedModelLine = clampModelLine(
      lineNumber,
      this.#model.getLineCount(),
    );
    const viewLine = this.#modelPositionToViewLine(clampedModelLine, 1);
    return this.#getTopForViewLine(viewLine);
  }

  /**
   * Returns the 1-based model line number occupying document-space
   * `verticalOffset` (in logical pixels).
   */
  getLineNumberAtVerticalOffset(verticalOffset: number): number {
    if (this.getTotalViewLineCount() === 0) return 1;
    const viewLine = this.#getViewLineAtVerticalOffset(verticalOffset);
    return this.#viewLineToMapping(viewLine).modelLineNumber;
  }

  /**
   * Converts editor-relative pixel coordinates `(x, y)` (accounting for
   * gutter width, horizontal scroll, vertical scroll, view zones, hidden
   * areas, word wrap, and tab expansion) into a 1-based model {@link Position}.
   */
  getPositionAtCoordinates(x: number, y: number): Position {
    if (this.getTotalViewLineCount() === 0) {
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
    if (this.getTotalViewLineCount() === 0) {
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
    const docTop = this.#getTopForViewLine(viewLine);
    const left =
      this.#layoutInfo.contentLeft +
      this.#getContentXForPosition(valid, viewLine) -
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
    this.setScrollTop(
      computeMinimalRevealOffset(
        lineTop,
        lineBottom,
        this.#scrollTop,
        this.#layoutInfo.height,
      ),
      scrollType,
    );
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
    this.setScrollTop(
      lineTop + lineHeight * 0.5 - this.#layoutInfo.height * 0.5,
      scrollType,
    );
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
    this.setScrollTop(
      lineTop - Math.floor(this.#layoutInfo.height * NEAR_TOP_VIEWPORT_RATIO),
      scrollType,
    );
  }

  /**
   * Minimally scrolls vertically and horizontally so `position` is visible in
   * the viewport.
   */
  revealPosition(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    this.#revealPositionInternal(position, false, scrollType);
  }

  /**
   * Scrolls vertically to center `position` in the viewport and minimally
   * scrolls horizontally to make its column visible.
   */
  revealPositionInCenter(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    this.#revealPositionInternal(position, true, scrollType);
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
    this.#revealRangeInternal(range, false, scrollType);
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
    this.#revealRangeInternal(range, true, scrollType);
  }

  /**
   * Registers enclosing scope ranges used by {@link getStickyScrollLines}.
   */
  setStickyScopes(scopes: readonly StickyScrollScope[]): void {
    if (this.#disposed) return;
    this.#stickyScopes = normalizeStickyScopes(scopes);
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
      this.#stickyScopes.length === 0 ||
      this.getTotalViewLineCount() === 0
    ) {
      return [];
    }

    const topVisibleLine = this.getLineNumberAtVerticalOffset(this.#scrollTop);
    return selectStickyScrollLines(
      this.#stickyScopes,
      topVisibleLine,
      this.#options.stickyScroll.maxLineCount,
      this.#hiddenIndex,
    );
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
    this.#hiddenIndex = EMPTY_HIDDEN_AREA_INDEX;
    this.#stickyScopes = [];
  }

  #revealPositionInternal(
    position: IPosition,
    center: boolean,
    scrollType: ScrollType,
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
    const targetTop = center
      ? top + lineHeight * 0.5 - this.#layoutInfo.height * 0.5
      : computeMinimalRevealOffset(
          top,
          top + lineHeight,
          this.#scrollTop,
          this.#layoutInfo.height,
        );

    const colX = this.#getContentXForPosition(valid, viewLine);
    const charWidth = this.#options.fontInfo.typicalHalfwidthCharacterWidth;
    const targetLeft = computeMinimalRevealOffset(
      colX,
      colX + charWidth,
      this.#scrollLeft,
      this.#layoutInfo.contentWidth,
    );

    this.setScrollPosition(
      { scrollTop: targetTop, scrollLeft: targetLeft },
      scrollType,
    );
  }

  #revealRangeInternal(
    range: IRange,
    center: boolean,
    scrollType: ScrollType,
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

    const targetTop = center
      ? endBottom - startTop <= this.#layoutInfo.height
        ? (startTop + endBottom) * 0.5 - this.#layoutInfo.height * 0.5
        : startTop
      : computeMinimalRevealOffset(
          startTop,
          endBottom,
          this.#scrollTop,
          this.#layoutInfo.height,
        );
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

    if (this.#hiddenIndex.ranges.length > 0) {
      this.#hiddenIndex = buildHiddenAreaIndex(
        this.#hiddenIndex.ranges,
        lineCount,
      );
    }

    if (this.#getEffectiveWrapColumns() > 0) {
      const clearAll = pruneWrapCacheForContentChange(
        this.#wrapSegmentsCache,
        event,
        lineCount,
      );
      if (clearAll) {
        this.#invalidateWrapCache();
      } else {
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
        this.#observeLineWidth(
          clampModelLine(change.range.startLineNumber, lineCount),
        );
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

  #getVisibleModelLineCount(): number {
    return Math.max(
      0,
      this.#model.getLineCount() - this.#hiddenIndex.totalHiddenLines,
    );
  }

  #getEffectiveWrapColumns(): number {
    return computeEffectiveWrapColumns(this.#options, this.#layoutInfo);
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

    const segments = WordWrapLayout.computeSegments(
      this.#model.getLineContent(modelLineNumber),
      this.#getEffectiveWrapColumns(),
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
      const modelLine = visibleIndexToModelLineInIndex(
        this.#hiddenIndex,
        i + 1,
      );
      total += this.#getWrapSegments(modelLine).length;
      prefix[i + 1] = total;
    }

    this.#wrapPrefixSums = prefix;
    this.#wrapPrefixDirty = false;
  }

  #modelPositionToViewLine(modelLineNumber: number, column: number): number {
    const visibleIdx = modelLineToVisibleIndexInIndex(
      this.#hiddenIndex,
      this.#getVisibleModelLineCount(),
      modelLineNumber,
    );
    if (this.#getEffectiveWrapColumns() === 0) {
      return visibleIdx;
    }

    this.#ensureWrapPrefixSums();
    const prefix = this.#wrapPrefixSums!;
    const resolvedModelLine = visibleIndexToModelLineInIndex(
      this.#hiddenIndex,
      visibleIdx,
    );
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
      const modelLine = visibleIndexToModelLineInIndex(
        this.#hiddenIndex,
        clampedViewLine,
      );
      return {
        viewLineNumber: clampedViewLine,
        modelLineNumber: modelLine,
        wrapIndex: 0,
        startColumn: 1,
        endColumn: this.#model.getLineLength(modelLine) + 1,
        indentColumns: 0,
      };
    }

    this.#ensureWrapPrefixSums();
    const visIdx0 = findVisibleIndexInWrapPrefix(
      this.#wrapPrefixSums!,
      clampedViewLine,
    );
    const modelLine = visibleIndexToModelLineInIndex(
      this.#hiddenIndex,
      visIdx0 + 1,
    );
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

  #ensureViewZonePrefix(provider: (afterLineNumber: number) => number): void {
    const visibleCount = this.#getVisibleModelLineCount();
    if (
      !this.#viewZonePrefixDirty &&
      this.#viewZonePrefixHeights !== null &&
      this.#viewZonePrefixHeights.length === visibleCount + 1
    ) {
      return;
    }

    const computed = computeViewZonePrefixHeights(
      provider,
      visibleCount,
      this.#hiddenIndex,
    );
    this.#viewZoneZeroHeight = computed.zeroHeight;
    this.#viewZonePrefixHeights = computed.prefixHeights;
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
        : findVisibleIndexInWrapPrefix(this.#wrapPrefixSums!, clampedViewLine) +
          1;
    return (
      paddingTop +
      this.#viewZoneZeroHeight +
      (clampedViewLine - 1) * lineHeight +
      this.#viewZonePrefixHeights![visibleIdx - 1]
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

    this.#maxObservedLineCols = scanModelMaxLineCols(
      this.#model,
      this.#options.tabSize,
      this.#maxObservedLineCols,
      EAGER_LINE_WIDTH_SCAN_LIMIT,
      LARGE_MODEL_INITIAL_SAMPLE_LINES,
    );
    this.#maxLineColsDirty = false;
    return this.#maxObservedLineCols;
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

    const nextMax = observeVisibleLinesMaxCols(
      this.#model,
      lines,
      this.#options.tabSize,
      this.#maxObservedLineCols,
    );
    if (nextMax > this.#maxObservedLineCols) {
      this.#maxObservedLineCols = nextMax;
      this.#syncScrollDimensions(true);
    }
  }

  #syncScrollDimensions(emit: boolean): void {
    this.#setScrollPositionInternal(this.#scrollTop, this.#scrollLeft, emit);
  }

  #setScrollPositionInternal(
    requestedTop: number,
    requestedLeft: number,
    emit: boolean,
  ): void {
    const { scrollWidth, scrollHeight } = computeViewportScrollDimensions(
      this.#options,
      this.#layoutInfo,
      this.getTotalViewLineCount(),
      this.#getTotalViewZoneHeight(),
      () => this.#ensureMaxLineCols(),
    );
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
      return computeMinimalRevealOffset(
        startX,
        Math.max(startX + charWidth, endX),
        this.#scrollLeft,
        this.#layoutInfo.contentWidth,
      );
    }

    return computeMinimalRevealOffset(
      startX,
      startX + charWidth,
      this.#scrollLeft,
      this.#layoutInfo.contentWidth,
    );
  }
}
