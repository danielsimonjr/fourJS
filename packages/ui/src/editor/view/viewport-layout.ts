/**
 * Pure editor layout metrics, O(log H) hidden-line projection, wrap-prefix
 * and view-zone calculation, scroll-bounds calculation, and reveal helpers
 * used by `ViewportManager`.
 *
 * Original native TypeScript implementation for fourJS.
 */

import type { ComputedEditorOptions } from "../interaction/options-types.js";
import { Range } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type { IModelContentChangedEvent } from "../model/uri-events.js";
import {
  clampNonNegative,
  computeLineVisualWidth,
  type EditorLayoutInfo,
  type HiddenLineRange,
  type StickyScrollScope,
  type ViewLineMapping,
  type WrappedLineSegment,
} from "./word-wrap.js";

/** Extra horizontal padding in pixels reserved inside the line-numbers gutter. */
const LINE_NUMBERS_PADDING_PX = 10;

/** Minimum glyph margin width in logical pixels when enabled. */
const MIN_GLYPH_MARGIN_WIDTH_PX = 16;

/** Maximum fraction of remaining horizontal space allocated to the minimap. */
const MAX_MINIMAP_WIDTH_RATIO = 0.25;

/**
 * Precomputed O(log H) prefix-sum index over normalized, merged hidden line
 * ranges.
 */
export interface HiddenAreaIndex {
  readonly ranges: readonly HiddenLineRange[];
  readonly prefixCounts: Int32Array;
  readonly visibleBefore: Int32Array;
  readonly totalHiddenLines: number;
}

/** Shared empty {@link HiddenAreaIndex} for unfolded models. */
export const EMPTY_HIDDEN_AREA_INDEX: HiddenAreaIndex = {
  ranges: [],
  prefixCounts: new Int32Array(0),
  visibleBefore: new Int32Array(0),
  totalHiddenLines: 0,
};

/**
 * Compares two {@link EditorLayoutInfo} snapshots field-by-field.
 */
export function layoutInfoEquals(
  a: EditorLayoutInfo,
  b: EditorLayoutInfo,
): boolean {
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

/**
 * Computes {@link EditorLayoutInfo} for the given viewport dimensions,
 * resolved editor options, and model line count.
 */
export function computeEditorLayoutInfo(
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
 * Normalizes, merges, and indexes hidden model line ranges for O(log H)
 * bidirectional projection.
 */
export function buildHiddenAreaIndex(
  ranges: readonly HiddenLineRange[],
  lineCount: number,
): HiddenAreaIndex {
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

  if (normalized.length === 0) {
    return EMPTY_HIDDEN_AREA_INDEX;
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

  return {
    ranges: merged,
    prefixCounts,
    visibleBefore,
    totalHiddenLines: cumulativeHidden,
  };
}

/**
 * Returns `true` if `modelLineNumber` falls within any hidden interval in
 * `index` (O(log H)).
 */
export function isModelLineHiddenInIndex(
  index: HiddenAreaIndex,
  modelLineNumber: number,
): boolean {
  const hidden = index.ranges;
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

/**
 * Projects a 1-based model line number to its 1-based visible model line index
 * (O(log H)). Hidden lines project to their preceding visible fold header.
 */
export function modelLineToVisibleIndexInIndex(
  index: HiddenAreaIndex,
  visibleCount: number,
  modelLineNumber: number,
): number {
  if (visibleCount === 0) return 0;

  const hidden = index.ranges;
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
    return Math.max(1, index.visibleBefore[found]);
  }

  return modelLineNumber - index.prefixCounts[found];
}

/**
 * Projects a 1-based visible line index back to its 1-based model line number
 * (O(log H)).
 */
export function visibleIndexToModelLineInIndex(
  index: HiddenAreaIndex,
  visibleIndex: number,
): number {
  const hidden = index.ranges;
  if (hidden.length === 0) {
    return visibleIndex;
  }

  // Binary search for largest index i with visibleBefore[i] < visibleIndex.
  let lo = 0;
  let hi = hidden.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (index.visibleBefore[mid] < visibleIndex) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (found === -1) {
    return visibleIndex;
  }

  return visibleIndex + index.prefixCounts[found];
}

/**
 * Resolves the effective soft word-wrap column budget (`0` when wrapping is
 * disabled).
 */
export function computeEffectiveWrapColumns(
  options: ComputedEditorOptions,
  layoutInfo: EditorLayoutInfo,
): number {
  switch (options.wordWrap) {
    case "off":
      return 0;
    case "on":
      return Math.max(1, layoutInfo.viewportColumn);
    case "wordWrapColumn":
      return Math.max(1, options.wordWrapColumn);
    case "bounded":
      return Math.max(
        1,
        Math.min(layoutInfo.viewportColumn, options.wordWrapColumn),
      );
  }
}

/**
 * Binary-searches wrap prefix sums for the 0-based visible line index owning
 * 1-based `viewLineNumber`.
 */
export function findVisibleIndexInWrapPrefix(
  prefix: Int32Array,
  viewLineNumber: number,
): number {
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

/**
 * Evicts affected entries from `wrapSegmentsCache` after a model content
 * change event, returning `true` when the entire cache should be cleared.
 */
export function pruneWrapCacheForContentChange(
  wrapSegmentsCache: Map<number, WrappedLineSegment[]>,
  event: IModelContentChangedEvent,
  lineCount: number,
): boolean {
  if (event.isFlush || event.changes.length === 0) {
    return true;
  }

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
    for (const key of wrapSegmentsCache.keys()) {
      if (key >= minChangedLine) {
        wrapSegmentsCache.delete(key);
      }
    }
  } else {
    for (const change of event.changes) {
      wrapSegmentsCache.delete(change.range.startLineNumber);
    }
  }

  return false;
}

/**
 * Builds ordered {@link ViewLineMapping} entries covering
 * `[firstViewLine, lastViewLine]` in either unwrapped O(visible) or wrapped
 * prefix-sum mode.
 */
export function buildVisibleLineMappings(
  model: ITextModel,
  hiddenIndex: HiddenAreaIndex,
  firstViewLine: number,
  lastViewLine: number,
  wrapCols: number,
  visibleModelLineCount: number,
  wrapPrefixSums: Int32Array | null,
  getWrapSegments: (modelLineNumber: number) => WrappedLineSegment[],
): ViewLineMapping[] {
  const lines: ViewLineMapping[] = [];

  if (wrapCols === 0) {
    // O(visible lines) fast path (and O(log H) per line when folded).
    for (let v = firstViewLine; v <= lastViewLine; v++) {
      const modelLine = visibleIndexToModelLineInIndex(hiddenIndex, v);
      const lineLen = model.getLineLength(modelLine);
      lines.push({
        viewLineNumber: v,
        modelLineNumber: modelLine,
        wrapIndex: 0,
        startColumn: 1,
        endColumn: lineLen + 1,
        indentColumns: 0,
      });
    }
    return lines;
  }

  const prefix = wrapPrefixSums!;
  // Locate the starting visible model line once via binary search, then step
  // sequentially through segments.
  let visIdx0 = findVisibleIndexInWrapPrefix(prefix, firstViewLine);
  let v = firstViewLine;

  while (v <= lastViewLine && visIdx0 < visibleModelLineCount) {
    const modelLine = visibleIndexToModelLineInIndex(hiddenIndex, visIdx0 + 1);
    const segments = getWrapSegments(modelLine);
    const segStartIdx = v - prefix[visIdx0] - 1;
    for (let s = segStartIdx; s < segments.length && v <= lastViewLine; s++) {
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

  return lines;
}

/**
 * Merges consecutive visible view-line mappings into contiguous {@link Range}
 * spans, splitting across hidden folded line gaps.
 */
export function buildVisibleRangesFromMappings(
  lines: readonly ViewLineMapping[],
): Range[] {
  if (lines.length === 0) return [];

  const ranges: Range[] = [];
  let currentStartLine = lines[0].modelLineNumber;
  let currentStartCol = lines[0].startColumn;
  let currentEndLine = lines[0].modelLineNumber;
  let currentEndCol = lines[0].endColumn;

  for (let i = 1; i < lines.length; i++) {
    const mapping = lines[i];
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
    new Range(currentStartLine, currentStartCol, currentEndLine, currentEndCol),
  );
  return ranges;
}

/**
 * Validates and orders enclosing scopes outer-to-inner for sticky scroll.
 */
export function normalizeStickyScopes(
  scopes: readonly StickyScrollScope[],
): StickyScrollScope[] {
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
  return valid;
}

/**
 * Selects up to `maxCount` enclosing visible scope start lines for
 * `topVisibleLine`.
 */
export function selectStickyScrollLines(
  scopes: readonly StickyScrollScope[],
  topVisibleLine: number,
  maxCount: number,
  hiddenIndex: HiddenAreaIndex,
): number[] {
  const result: number[] = [];

  for (const scope of scopes) {
    if (scope.startLineNumber >= topVisibleLine) {
      break;
    }
    if (
      topVisibleLine <= scope.endLineNumber &&
      !isModelLineHiddenInIndex(hiddenIndex, scope.startLineNumber)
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
 * Queries a view-zone height provider safely, clamping non-finite or
 * non-positive values to `0`.
 */
export function getSafeZoneHeight(
  provider: (afterLineNumber: number) => number,
  afterLineNumber: number,
): number {
  const h = provider(afterLineNumber);
  return Number.isFinite(h) && h > 0 ? h : 0;
}

/**
 * Computes prefix sums of view-zone vertical heights over visible model lines.
 */
export function computeViewZonePrefixHeights(
  provider: (afterLineNumber: number) => number,
  visibleCount: number,
  hiddenIndex: HiddenAreaIndex,
): { readonly zeroHeight: number; readonly prefixHeights: Float64Array } {
  const zeroHeight = getSafeZoneHeight(provider, 0);
  const prefixHeights = new Float64Array(visibleCount + 1);
  let acc = 0;

  for (let i = 0; i < visibleCount; i++) {
    const modelLine = visibleIndexToModelLineInIndex(hiddenIndex, i + 1);
    acc += getSafeZoneHeight(provider, modelLine);
    prefixHeights[i + 1] = acc;
  }

  return { zeroHeight, prefixHeights };
}

/**
 * Scans model lines (all lines up to `eagerLimit`, or initial `sampleLimit`
 * lines for large documents) to determine the observed maximum visual line
 * width in columns.
 */
export function scanModelMaxLineCols(
  model: ITextModel,
  tabSize: number,
  currentMaxObserved: number,
  eagerLimit: number,
  sampleLimit: number,
): number {
  const lineCount = model.getLineCount();
  const scanLimit =
    lineCount <= eagerLimit ? lineCount : Math.min(lineCount, sampleLimit);

  let maxCols = lineCount <= eagerLimit ? 0 : currentMaxObserved;

  for (let line = 1; line <= scanLimit; line++) {
    const cols = computeLineVisualWidth(model.getLineContent(line), tabSize);
    if (cols > maxCols) {
      maxCols = cols;
    }
  }

  return maxCols;
}

/**
 * Updates observed maximum visual column width across the currently visible
 * model lines for large unwrapped documents.
 */
export function observeVisibleLinesMaxCols(
  model: ITextModel,
  lines: readonly ViewLineMapping[],
  tabSize: number,
  currentMaxObserved: number,
): number {
  let maxCols = currentMaxObserved;
  let prevModelLine = -1;

  for (const mapping of lines) {
    if (mapping.modelLineNumber === prevModelLine) continue;
    prevModelLine = mapping.modelLineNumber;
    const cols = computeLineVisualWidth(
      model.getLineContent(mapping.modelLineNumber),
      tabSize,
    );
    if (cols > maxCols) {
      maxCols = cols;
    }
  }

  return maxCols;
}

/**
 * Computes total scrollable width and height from layout metrics, options,
 * view line count, view-zone height, and observed max line columns.
 */
export function computeViewportScrollDimensions(
  options: ComputedEditorOptions,
  layoutInfo: EditorLayoutInfo,
  totalViewLines: number,
  totalViewZoneHeight: number,
  getMaxLineCols: () => number,
): { readonly scrollWidth: number; readonly scrollHeight: number } {
  const lineHeight = options.fontInfo.lineHeight;
  const viewportHeight = layoutInfo.height;

  let scrollHeight: number;
  if (totalViewLines === 0) {
    scrollHeight = Math.max(
      viewportHeight,
      options.padding.top + totalViewZoneHeight + options.padding.bottom,
    );
  } else {
    const baseHeight =
      options.padding.top +
      totalViewLines * lineHeight +
      totalViewZoneHeight +
      options.padding.bottom;
    if (options.scrollBeyondLastLine) {
      scrollHeight = Math.max(
        viewportHeight,
        baseHeight + Math.max(0, viewportHeight - lineHeight),
      );
    } else {
      scrollHeight = Math.max(viewportHeight, baseHeight);
    }
  }

  const contentWidth = layoutInfo.contentWidth;
  const charWidth = options.fontInfo.typicalHalfwidthCharacterWidth;
  let scrollWidth = contentWidth;

  if (options.wordWrap === "off") {
    const maxCols = getMaxLineCols();
    const neededWidth = Math.ceil(
      (maxCols + options.scrollBeyondLastColumn) * charWidth,
    );
    scrollWidth = Math.max(contentWidth, neededWidth);
  } else if (options.wordWrap === "wordWrapColumn") {
    const maxCols = Math.min(getMaxLineCols(), options.wordWrapColumn);
    const neededWidth = Math.ceil(
      (maxCols + options.scrollBeyondLastColumn) * charWidth,
    );
    scrollWidth = Math.max(contentWidth, neededWidth);
  }

  return { scrollWidth, scrollHeight };
}

/**
 * Computes the minimal scroll offset required to bring `[start, end]` into a
 * viewport of size `viewportSize` currently scrolled to `currentScroll`.
 */
export function computeMinimalRevealOffset(
  start: number,
  end: number,
  currentScroll: number,
  viewportSize: number,
): number {
  if (end - start > viewportSize) {
    return start;
  }
  if (start < currentScroll) {
    return start;
  }
  if (end > currentScroll + viewportSize) {
    return end - viewportSize;
  }
  return currentScroll;
}

/**
 * Clamps a 1-based model line number into `[1, lineCount]`.
 */
export function clampModelLine(lineNumber: number, lineCount: number): number {
  if (!Number.isFinite(lineNumber)) return 1;
  return Math.max(1, Math.min(lineCount, Math.floor(lineNumber)));
}
