/**
 * Headless minimap layout, viewport slider hit-testing, compact token/character
 * line strips, and overview ruler marker projection for the `@fourjs/ui` code
 * editor subsystem.
 *
 * Original clean TypeScript implementation for fourJS. Minimap sizing modes
 * (`proportional`, `fill`, `fit`), sliding-window line projection, and
 * overview ruler lane merging are inspired by the MIT-licensed Monaco Editor /
 * VS Code minimap and overview ruler architecture.
 */

import type { ResolvedMinimapOptions } from "../interaction/options-types.js";
import type { IModelDecoration } from "../model/decorations.js";
import type { ITextModel } from "../model/text-model-types.js";
import type { OverviewRulerLane } from "../model/uri-events.js";

/** Minimum vertical height (in logical pixels) of the minimap viewport slider. */
const MIN_SLIDER_HEIGHT = 20;

/** Minimum vertical height (in logical pixels) of an overview ruler marker tick. */
const MIN_OVERVIEW_RULER_MARKER_HEIGHT = 2;

/** Base vertical height (in logical pixels) of a single minimap line at scale 1. */
const BASE_LINE_HEIGHT_PX = 2;

/** Horizontal tab UTF-16 code unit (`\t`). */
const CHAR_TAB = 9;

/** Vertical tab UTF-16 code unit (`\v`). */
const CHAR_VT = 11;

/** Carriage return UTF-16 code unit (`\r`). */
const CHAR_CR = 13;

/** ASCII space UTF-16 code unit (` `). */
const CHAR_SPACE = 32;

/**
 * Snapshot of the editor viewport and scroll state required to compute minimap
 * geometry and hit-testing.
 */
export interface MinimapViewportInput {
  /** Current vertical scroll offset of the editor in logical pixels. */
  readonly scrollTop: number;
  /** Total scrollable vertical height of the editor content in logical pixels. */
  readonly scrollHeight: number;
  /** Visible vertical viewport height of the editor in logical pixels. */
  readonly viewportHeight: number;
  /** Height of a single line in the editor viewport in logical pixels. */
  readonly lineHeight: number;
  /** Total number of lines in the document. */
  readonly totalLines: number;
  /** 1-based first visible line number in the editor viewport. */
  readonly firstVisibleLine: number;
  /** 1-based last visible line number in the editor viewport. */
  readonly lastVisibleLine: number;
}

/**
 * Computed layout and slider geometry for the editor minimap.
 */
export interface MinimapSliderGeometry {
  /** Whether the minimap is enabled and has a valid positive layout area. */
  readonly visible: boolean;
  /** Top vertical offset of the viewport slider in logical pixels. */
  readonly sliderTop: number;
  /** Vertical height of the viewport slider in logical pixels. */
  readonly sliderHeight: number;
  /** Rendered vertical height of the minimap content area in logical pixels. */
  readonly minimapHeight: number;
  /** 1-based first document line represented in the active minimap window. */
  readonly startLineNumber: number;
  /** 1-based last document line represented in the active minimap window. */
  readonly endLineNumber: number;
  /** Vertical height of a single minimap row in logical pixels (`2 * scale`). */
  readonly lineHeightPx: number;
  /** Effective number of document lines mapped per vertical minimap pixel. */
  readonly linesPerPixel: number;
}

/**
 * Compact horizontal run of non-whitespace characters (or a simplified bar) on
 * a minimap line strip.
 */
export interface MinimapLineRun {
  /** 1-based visual start column of this run (after tab expansion). */
  readonly startColumn: number;
  /** Number of columns spanned by this run. */
  readonly length: number;
  /** Optional token CSS color, or `null` for the default foreground color. */
  readonly color: string | null;
}

/**
 * Rendered strip entry describing a single sampled line in the minimap window.
 */
export interface MinimapLineStrip {
  /** 1-based document line number represented by this strip. */
  readonly lineNumber: number;
  /** Vertical offset of this strip in logical pixels relative to the minimap top. */
  readonly y: number;
  /** Compact horizontal runs sampled for this line. */
  readonly runs: readonly MinimapLineRun[];
  /** Deduplicated minimap decoration colors overlapping this strip. */
  readonly decorationColors: readonly string[];
}

/**
 * Projected vertical marker tick inside the editor overview ruler.
 */
export interface OverviewRulerMarker {
  /** Vertical offset in logical pixels relative to the overview ruler top. */
  readonly y: number;
  /** Vertical height of the marker in logical pixels (clamped to at least 2px when space permits). */
  readonly height: number;
  /** Resolved CSS color for this marker. */
  readonly color: string;
  /** Lane placement inside the overview ruler. */
  readonly lane: OverviewRulerLane;
  /** 1-based first document line covered by this marker. */
  readonly startLineNumber: number;
  /** 1-based last document line covered by this marker. */
  readonly endLineNumber: number;
}

/**
 * Per-line tokenizer callback returning 1-based `[startColumn, endColumn)` color
 * spans used to colorize {@link MinimapLineRun} entries.
 */
export type MinimapLineTokenizer = (
  lineNumber: number,
  lineContent: string,
) => readonly {
  /** 1-based inclusive start column of the token span in raw line coordinates. */
  readonly startColumn: number;
  /** 1-based exclusive end column of the token span in raw line coordinates. */
  readonly endColumn: number;
  /** CSS color string for this token span. */
  readonly color: string;
}[];

interface MinimapTokenSpan {
  readonly startColumn: number;
  readonly endColumn: number;
  readonly color: string;
}

interface ActiveMinimapDecoration {
  readonly startLineNumber: number;
  readonly endLineNumber: number;
  readonly color: string;
}

interface MutableOverviewRulerMarker {
  y: number;
  height: number;
  readonly color: string;
  readonly lane: OverviewRulerLane;
  startLineNumber: number;
  endLineNumber: number;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function normalizeScale(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function isWhitespaceCharCode(code: number): boolean {
  return (
    code === CHAR_SPACE ||
    code === CHAR_TAB ||
    (code >= CHAR_VT && code <= CHAR_CR)
  );
}

function normalizeTokens(
  tokens: readonly MinimapTokenSpan[] | undefined,
): readonly MinimapTokenSpan[] | null {
  if (!tokens || tokens.length === 0) {
    return null;
  }
  let sorted = true;
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i].startColumn < tokens[i - 1].startColumn) {
      sorted = false;
      break;
    }
  }
  if (sorted) {
    return tokens;
  }
  return [...tokens].sort(
    (a, b) => a.startColumn - b.startColumn || a.endColumn - b.endColumn,
  );
}

function computeCharRuns(
  lineContent: string,
  tabSize: number,
  maxColumn: number,
  tokens: readonly MinimapTokenSpan[] | undefined,
): MinimapLineRun[] {
  if (lineContent.length === 0) {
    return [];
  }

  const orderedTokens = normalizeTokens(tokens);
  const runs: MinimapLineRun[] = [];
  let visualCol = 1;
  let tokenIdx = 0;

  let runStartCol = 0;
  let runLength = 0;
  let runColor: string | null = null;

  for (let i = 0; i < lineContent.length; i++) {
    if (visualCol > maxColumn) {
      break;
    }

    const code = lineContent.charCodeAt(i);
    if (isWhitespaceCharCode(code)) {
      if (runLength > 0) {
        runs.push({
          startColumn: runStartCol,
          length: runLength,
          color: runColor,
        });
        runLength = 0;
      }
      if (code === CHAR_TAB) {
        visualCol += tabSize - ((visualCol - 1) % tabSize);
      } else {
        visualCol += 1;
      }
      continue;
    }

    const rawCol = i + 1;
    let color: string | null = null;
    if (orderedTokens !== null) {
      while (
        tokenIdx < orderedTokens.length &&
        orderedTokens[tokenIdx].endColumn <= rawCol
      ) {
        tokenIdx++;
      }
      if (
        tokenIdx < orderedTokens.length &&
        rawCol >= orderedTokens[tokenIdx].startColumn &&
        rawCol < orderedTokens[tokenIdx].endColumn
      ) {
        color = orderedTokens[tokenIdx].color;
      }
    }

    if (runLength > 0 && runColor === color) {
      runLength += 1;
    } else {
      if (runLength > 0) {
        runs.push({
          startColumn: runStartCol,
          length: runLength,
          color: runColor,
        });
      }
      runStartCol = visualCol;
      runLength = 1;
      runColor = color;
    }

    visualCol += 1;
  }

  if (runLength > 0) {
    runs.push({
      startColumn: runStartCol,
      length: runLength,
      color: runColor,
    });
  }

  return runs;
}

function collapseToSimplifiedBar(
  runs: readonly MinimapLineRun[],
): MinimapLineRun[] {
  if (runs.length === 0) {
    return [];
  }

  const firstCol = runs[0].startColumn;
  const lastRun = runs[runs.length - 1];
  const spanLength = lastRun.startColumn + lastRun.length - firstCol;

  let dominantColor: string | null = null;
  let dominantWeight = 0;
  let colorWeights: Map<string, number> | null = null;

  for (const run of runs) {
    if (run.color === null) continue;
    if (colorWeights === null) {
      colorWeights = new Map<string, number>();
    }
    const nextWeight = (colorWeights.get(run.color) ?? 0) + run.length;
    colorWeights.set(run.color, nextWeight);
    if (nextWeight > dominantWeight) {
      dominantWeight = nextWeight;
      dominantColor = run.color;
    }
  }

  return [
    {
      startColumn: firstCol,
      length: spanLength,
      color: dominantColor,
    },
  ];
}

function filterMinimapDecorations(
  decorations: readonly IModelDecoration[] | undefined,
  startLine: number,
  endLine: number,
): ActiveMinimapDecoration[] {
  if (!decorations || decorations.length === 0) {
    return [];
  }

  const active: ActiveMinimapDecoration[] = [];
  for (const dec of decorations) {
    const minimapOpt = dec.options.minimap;
    if (!minimapOpt || minimapOpt.color.length === 0) {
      continue;
    }
    if (
      dec.range.endLineNumber < startLine ||
      dec.range.startLineNumber > endLine
    ) {
      continue;
    }
    active.push({
      startLineNumber: dec.range.startLineNumber,
      endLineNumber: dec.range.endLineNumber,
      color: minimapOpt.color,
    });
  }
  return active;
}

function collectDecorationColorsForSpan(
  activeDecorations: readonly ActiveMinimapDecoration[],
  bucketStartLine: number,
  bucketEndLine: number,
): string[] {
  if (activeDecorations.length === 0) {
    return [];
  }
  const colors: string[] = [];
  for (const dec of activeDecorations) {
    if (
      dec.startLineNumber <= bucketEndLine &&
      dec.endLineNumber >= bucketStartLine &&
      !colors.includes(dec.color)
    ) {
      colors.push(dec.color);
    }
  }
  return colors;
}

/**
 * Stateless computational model for the editor minimap viewport slider,
 * pointer drag-to-scroll mapping, windowed/downsampled line strips, and
 * vertical overview ruler markers.
 */
export class MinimapModel {
  /**
   * Computes the minimap viewport slider geometry and active line window for
   * the supplied minimap options and editor viewport state.
   */
  computeSlider(
    options: ResolvedMinimapOptions,
    viewport: MinimapViewportInput,
  ): MinimapSliderGeometry {
    const scale = normalizeScale(options.scale);
    const lineHeightPx = BASE_LINE_HEIGHT_PX * scale;

    if (
      !options.enabled ||
      !Number.isFinite(viewport.viewportHeight) ||
      viewport.viewportHeight <= 0 ||
      !Number.isFinite(viewport.totalLines) ||
      viewport.totalLines <= 0 ||
      !Number.isFinite(viewport.lineHeight) ||
      viewport.lineHeight <= 0
    ) {
      return {
        visible: false,
        sliderTop: 0,
        sliderHeight: 0,
        minimapHeight: 0,
        startLineNumber: 0,
        endLineNumber: 0,
        lineHeightPx,
        linesPerPixel: 0,
      };
    }

    const totalLines = Math.max(1, Math.floor(viewport.totalLines));
    const viewportHeight = viewport.viewportHeight;
    const editorLineHeight = viewport.lineHeight;
    const scrollHeight =
      Number.isFinite(viewport.scrollHeight) && viewport.scrollHeight > 0
        ? viewport.scrollHeight
        : totalLines * editorLineHeight;
    const maxScrollTop = Math.max(0, scrollHeight - viewportHeight);
    const safeScrollTop = Number.isFinite(viewport.scrollTop)
      ? viewport.scrollTop
      : 0;
    const clampedScrollTop = clamp(safeScrollTop, 0, maxScrollTop);
    const scrollRatio = maxScrollTop > 0 ? clampedScrollTop / maxScrollTop : 0;
    const naturalHeight = totalLines * lineHeightPx;
    const minSliderHeight = Math.min(viewportHeight, MIN_SLIDER_HEIGHT);

    let minimapHeight: number;
    let startLineNumber: number;
    let endLineNumber: number;
    let linesPerPixel: number;
    let rawSliderHeight: number;

    if (options.size === "proportional") {
      linesPerPixel = 1 / lineHeightPx;
      if (naturalHeight <= viewportHeight) {
        minimapHeight = naturalHeight;
        startLineNumber = 1;
        endLineNumber = totalLines;
      } else {
        minimapHeight = viewportHeight;
        const visibleMinimapLines = Math.max(
          1,
          Math.min(totalLines, Math.floor(viewportHeight / lineHeightPx)),
        );
        const maxStartLine = totalLines - visibleMinimapLines + 1;
        startLineNumber = clamp(
          Math.round(1 + scrollRatio * (maxStartLine - 1)),
          1,
          maxStartLine,
        );
        endLineNumber = Math.min(
          totalLines,
          startLineNumber + visibleMinimapLines - 1,
        );
      }
      const proportionalSlider =
        (viewportHeight / editorLineHeight) * lineHeightPx;
      rawSliderHeight = Math.min(minimapHeight, proportionalSlider);
    } else {
      minimapHeight =
        options.size === "fill"
          ? viewportHeight
          : Math.min(viewportHeight, naturalHeight);
      startLineNumber = 1;
      endLineNumber = totalLines;
      linesPerPixel = totalLines / minimapHeight;
      const effectiveScrollHeight = Math.max(viewportHeight, scrollHeight);
      rawSliderHeight =
        (viewportHeight / effectiveScrollHeight) * minimapHeight;
    }

    const sliderHeight = clamp(
      rawSliderHeight,
      minSliderHeight,
      viewportHeight,
    );
    const maxSliderTop = Math.max(0, minimapHeight - sliderHeight);
    const sliderTop = scrollRatio * maxSliderTop;

    return {
      visible: true,
      sliderTop,
      sliderHeight,
      minimapHeight,
      startLineNumber,
      endLineNumber,
      lineHeightPx,
      linesPerPixel,
    };
  }

  /**
   * Maps a vertical pointer coordinate `y` on the minimap surface back to a
   * clamped editor `scrollTop` value by centering the viewport slider on `y`.
   */
  scrollTopForMinimapY(
    y: number,
    options: ResolvedMinimapOptions,
    viewport: MinimapViewportInput,
  ): number {
    const scrollHeight =
      Number.isFinite(viewport.scrollHeight) && viewport.scrollHeight > 0
        ? viewport.scrollHeight
        : 0;
    const viewportHeight =
      Number.isFinite(viewport.viewportHeight) && viewport.viewportHeight > 0
        ? viewport.viewportHeight
        : 0;
    const maxScrollTop = Math.max(0, scrollHeight - viewportHeight);
    if (maxScrollTop <= 0) {
      return 0;
    }

    const slider = this.computeSlider(options, viewport);
    if (!slider.visible) {
      const current = Number.isFinite(viewport.scrollTop)
        ? viewport.scrollTop
        : 0;
      return clamp(current, 0, maxScrollTop);
    }

    const maxSliderTop = slider.minimapHeight - slider.sliderHeight;
    if (maxSliderTop <= 0) {
      return 0;
    }

    const safeY = Number.isFinite(y) ? y : 0;
    const desiredSliderTop = clamp(
      safeY - slider.sliderHeight / 2,
      0,
      maxSliderTop,
    );
    return (desiredSliderTop / maxSliderTop) * maxScrollTop;
  }

  /**
   * Computes compact non-whitespace runs and minimap decoration colors for the
   * lines visible in the current minimap window. Downsamples large documents
   * in `"fill"` and `"fit"` modes so work remains bounded by `O(viewportHeight)`.
   */
  computeLineStrips(
    model: ITextModel,
    options: ResolvedMinimapOptions,
    viewport: MinimapViewportInput,
    decorations?: readonly IModelDecoration[],
    tokenizer?: MinimapLineTokenizer,
  ): MinimapLineStrip[] {
    if (model.isDisposed()) {
      return [];
    }

    const slider = this.computeSlider(options, viewport);
    if (!slider.visible) {
      return [];
    }

    const modelLineCount = model.getLineCount();
    const startLine = Math.max(1, slider.startLineNumber);
    const endLine = Math.min(modelLineCount, slider.endLineNumber);
    if (endLine < startLine) {
      return [];
    }

    const tabSize = Math.max(1, model.getOptions().tabSize);
    const maxColumn = Math.max(
      1,
      Number.isFinite(options.maxColumn) ? Math.floor(options.maxColumn) : 120,
    );
    const activeDecorations = filterMinimapDecorations(
      decorations,
      startLine,
      endLine,
    );

    const lineSpan = endLine - startLine + 1;
    const strips: MinimapLineStrip[] = [];

    const buildStrip = (
      lineNumber: number,
      y: number,
      bucketStartLine: number,
      bucketEndLine: number,
    ): MinimapLineStrip => {
      const content = model.getLineContent(lineNumber);
      const tokens = tokenizer ? tokenizer(lineNumber, content) : undefined;
      const charRuns = computeCharRuns(content, tabSize, maxColumn, tokens);
      const runs = options.renderCharacters
        ? charRuns
        : collapseToSimplifiedBar(charRuns);
      const decorationColors = collectDecorationColorsForSpan(
        activeDecorations,
        bucketStartLine,
        bucketEndLine,
      );
      return {
        lineNumber,
        y,
        runs,
        decorationColors,
      };
    };

    if (options.size === "proportional") {
      for (let line = startLine; line <= endLine; line++) {
        const y = (line - startLine) * slider.lineHeightPx;
        strips.push(buildStrip(line, y, line, line));
      }
      return strips;
    }

    const maxRows = Math.max(
      1,
      Math.floor(slider.minimapHeight / slider.lineHeightPx),
    );
    if (lineSpan <= maxRows) {
      const stepY = slider.minimapHeight / lineSpan;
      for (let line = startLine; line <= endLine; line++) {
        const y = (line - startLine) * stepY;
        strips.push(buildStrip(line, y, line, line));
      }
      return strips;
    }

    if (maxRows === 1) {
      strips.push(buildStrip(startLine, 0, startLine, endLine));
      return strips;
    }

    const denom = maxRows - 1;
    const spanDelta = lineSpan - 1;
    for (let row = 0; row < maxRows; row++) {
      const lineNumber = startLine + Math.round((row * spanDelta) / denom);
      const nextLineNumber =
        row < maxRows - 1
          ? startLine + Math.round(((row + 1) * spanDelta) / denom)
          : endLine + 1;
      const bucketEnd = Math.min(
        endLine,
        Math.max(lineNumber, nextLineNumber - 1),
      );
      const y = row * slider.lineHeightPx;
      strips.push(buildStrip(lineNumber, y, lineNumber, bucketEnd));
    }

    return strips;
  }

  /**
   * Projects decorations bearing `options.overviewRuler` onto clamped vertical
   * ruler coordinates and merges overlapping or touching ticks sharing the
   * same lane and resolved color.
   */
  computeOverviewRulerMarkers(
    totalLines: number,
    rulerHeight: number,
    decorations: readonly IModelDecoration[],
    darkTheme = false,
  ): OverviewRulerMarker[] {
    if (
      !Number.isFinite(totalLines) ||
      totalLines <= 0 ||
      !Number.isFinite(rulerHeight) ||
      rulerHeight <= 0 ||
      decorations.length === 0
    ) {
      return [];
    }

    const safeTotalLines = Math.max(1, Math.floor(totalLines));
    const minHeight = Math.min(rulerHeight, MIN_OVERVIEW_RULER_MARKER_HEIGHT);
    const pxPerLine = rulerHeight / safeTotalLines;

    const rawMarkers: MutableOverviewRulerMarker[] = [];

    for (const dec of decorations) {
      const ruler = dec.options.overviewRuler;
      if (!ruler) continue;

      const color =
        darkTheme && ruler.darkColor && ruler.darkColor.length > 0
          ? ruler.darkColor
          : ruler.color;
      if (!color || color.length === 0) continue;

      const startLineNumber = clamp(
        Math.floor(dec.range.startLineNumber),
        1,
        safeTotalLines,
      );
      const endLineNumber = clamp(
        Math.floor(dec.range.endLineNumber),
        startLineNumber,
        safeTotalLines,
      );

      const rawTop = (startLineNumber - 1) * pxPerLine;
      const rawBottom = endLineNumber * pxPerLine;
      const height = Math.min(
        rulerHeight,
        Math.max(minHeight, rawBottom - rawTop),
      );
      const y = clamp(rawTop, 0, Math.max(0, rulerHeight - height));

      rawMarkers.push({
        y,
        height,
        color,
        lane: ruler.position,
        startLineNumber,
        endLineNumber,
      });
    }

    if (rawMarkers.length === 0) {
      return [];
    }

    rawMarkers.sort((a, b) => {
      if (a.lane !== b.lane) return a.lane - b.lane;
      if (a.color !== b.color) return a.color < b.color ? -1 : 1;
      if (a.y !== b.y) return a.y - b.y;
      if (a.startLineNumber !== b.startLineNumber) {
        return a.startLineNumber - b.startLineNumber;
      }
      return a.endLineNumber - b.endLineNumber;
    });

    const merged: MutableOverviewRulerMarker[] = [rawMarkers[0]];
    for (let i = 1; i < rawMarkers.length; i++) {
      const next = rawMarkers[i];
      const current = merged[merged.length - 1];
      if (
        current.lane === next.lane &&
        current.color === next.color &&
        next.y <= current.y + current.height
      ) {
        const mergedEndY = Math.max(
          current.y + current.height,
          next.y + next.height,
        );
        current.height = mergedEndY - current.y;
        current.startLineNumber = Math.min(
          current.startLineNumber,
          next.startLineNumber,
        );
        current.endLineNumber = Math.max(
          current.endLineNumber,
          next.endLineNumber,
        );
      } else {
        merged.push(next);
      }
    }

    merged.sort((a, b) => {
      if (a.y !== b.y) return a.y - b.y;
      if (a.lane !== b.lane) return a.lane - b.lane;
      if (a.startLineNumber !== b.startLineNumber) {
        return a.startLineNumber - b.startLineNumber;
      }
      if (a.endLineNumber !== b.endLineNumber) {
        return a.endLineNumber - b.endLineNumber;
      }
      return a.color < b.color ? -1 : 1;
    });

    return merged;
  }
}
