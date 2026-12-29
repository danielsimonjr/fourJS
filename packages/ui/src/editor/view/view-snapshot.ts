/**
 * Headless view-line render model snapshot builder for the `@fourjs/ui` code
 * editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. View-line projection,
 * inline decoration/injected-text splitting, and whitespace rendering modes
 * are inspired by the MIT-licensed Monaco Editor / VS Code view layer
 * architecture.
 */

import type {
  ComputedEditorOptions,
  LineNumbersType,
} from "../interaction/options-types.js";
import type { IModelDecoration } from "../model/decorations.js";
import type { Selection } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  MinimapModel,
  type MinimapLineStrip,
  type MinimapLineTokenizer,
  type MinimapSliderGeometry,
  type MinimapViewportInput,
  type OverviewRulerMarker,
} from "./minimap.js";
import {
  bucketDecorationsByVisibleModelLine,
  buildInlineSpans,
  buildSegmentVisualCols,
  computeControlCharMarkers,
  computeCursorGeometry,
  computeIndentGuides,
  computeLeadingIndentCols,
  computeWhitespaceMarkers,
  pushUnique,
  type ControlCharMarker,
  type CursorRect,
  type FoldGutterState,
  type IndentGuide,
  type RenderGutterLine,
  type RenderInlineSpan,
  type RenderLineModel,
  type RenderTokenSpan,
  type RenderedRuler,
  type SelectionRect,
  type StickyScrollLineModel,
  type WhitespaceMarker,
} from "./view-snapshot-helpers.js";
import type { ViewportManager } from "./viewport.js";
import type { EditorLayoutInfo, ViewLineMapping } from "./word-wrap.js";

export type {
  ControlCharMarker,
  CursorRect,
  FoldGutterState,
  IndentGuide,
  RenderGutterLine,
  RenderInlineSpan,
  RenderLineModel,
  RenderTokenSpan,
  RenderedRuler,
  SelectionRect,
  StickyScrollLineModel,
  WhitespaceMarker,
};

/**
 * Complete virtualized headless view snapshot for a single editor render frame.
 */
export interface EditorViewSnapshot {
  /** Current horizontal and vertical editor layout geometry. */
  readonly layout: EditorLayoutInfo;
  /** Current vertical scroll offset in logical pixels. */
  readonly scrollTop: number;
  /** Current horizontal scroll offset in logical pixels. */
  readonly scrollLeft: number;
  /** Total horizontal scrollable width in logical pixels. */
  readonly scrollWidth: number;
  /** Total vertical scrollable height in logical pixels. */
  readonly scrollHeight: number;
  /** 1-based first view line in {@link lines} (`0` when empty). */
  readonly firstViewLine: number;
  /** 1-based last view line in {@link lines} (`0` when empty). */
  readonly lastViewLine: number;
  /** Virtualized render models for the visible view lines. */
  readonly lines: readonly RenderLineModel[];
  /** Vertical column rulers. */
  readonly rulers: readonly RenderedRuler[];
  /** Pinned sticky scroll header lines. */
  readonly stickyLines: readonly StickyScrollLineModel[];
  /** Computed minimap slider and active window geometry. */
  readonly minimapSlider: MinimapSliderGeometry;
  /** Compact sampled minimap line strips. */
  readonly minimapStrips: readonly MinimapLineStrip[];
  /** Projected vertical overview ruler markers. */
  readonly overviewMarkers: readonly OverviewRulerMarker[];
}

/**
 * Inputs supplied to {@link buildEditorViewSnapshot}.
 */
export interface EditorViewRenderInput {
  /** Backing text document model. */
  readonly model: ITextModel;
  /** Viewport manager supplying layout, scroll, wrapping, and visible slice. */
  readonly viewport: ViewportManager;
  /** Resolved editor options snapshot. */
  readonly options: ComputedEditorOptions;
  /** Current ordered editor selections (index `0` is primary). */
  readonly selections: readonly Selection[];
  /** Optional explicit decorations list (defaults to querying `model`). */
  readonly decorations?: readonly IModelDecoration[];
  /** Optional per-line syntax/semantic token span provider. */
  readonly getLineTokens?: (lineNumber: number) => readonly RenderTokenSpan[];
  /** Optional per-line folding gutter state provider. */
  readonly getFoldState?: (lineNumber: number) => FoldGutterState;
  /** Optional reusable {@link MinimapModel} instance. */
  readonly minimapModel?: MinimapModel;
  /** Whether a dark theme is active (selects dark overview ruler colors). */
  readonly darkTheme?: boolean;
  /** Extra overscan lines rendered above and below the visible viewport. */
  readonly overscanLines?: number;
  /** Optional explicit active indentation level for highlighting active guides. */
  readonly activeIndentLevel?: number;
}

/**
 * Formats a 1-based line number according to the configured
 * {@link LineNumbersType} mode. Returns `""` for wrapped continuation lines
 * and `"off"` mode.
 */
export function formatLineNumber(
  lineNumber: number,
  activeLineNumber: number,
  mode: LineNumbersType,
  isWrapContinuation = false,
): string {
  if (isWrapContinuation) {
    return "";
  }
  if (typeof mode === "function") {
    return mode(lineNumber);
  }
  switch (mode) {
    case "off":
      return "";
    case "on":
      return String(lineNumber);
    case "relative":
      return lineNumber === activeLineNumber
        ? String(lineNumber)
        : String(Math.abs(lineNumber - activeLineNumber));
    case "interval":
      return lineNumber === activeLineNumber || lineNumber % 10 === 0
        ? String(lineNumber)
        : "";
  }
}

/**
 * Builds a complete virtualized headless {@link EditorViewSnapshot} for the
 * visible viewport slice (plus optional overscan) in O(visible lines) time.
 */
export function buildEditorViewSnapshot(
  input: EditorViewRenderInput,
): EditorViewSnapshot {
  const { model, viewport, options, selections } = input;
  const layout = viewport.getLayoutInfo();
  const scrollTop = viewport.getScrollTop();
  const scrollLeft = viewport.getScrollLeft();
  const scrollWidth = viewport.getScrollWidth();
  const scrollHeight = viewport.getScrollHeight();
  const lineHeight = options.fontInfo.lineHeight;
  const charWidth = options.fontInfo.typicalHalfwidthCharacterWidth;
  const tabSize = options.tabSize;

  const rulers: RenderedRuler[] = options.rulers.map((r) => ({
    column: r.column,
    leftPx: r.column * charWidth,
    color: r.color,
  }));

  if (model.isDisposed()) {
    const emptyMinimap = input.minimapModel ?? new MinimapModel();
    return {
      layout,
      scrollTop,
      scrollLeft,
      scrollWidth,
      scrollHeight,
      firstViewLine: 0,
      lastViewLine: 0,
      lines: [],
      rulers,
      stickyLines: [],
      minimapSlider: emptyMinimap.computeSlider(options.minimap, {
        scrollTop,
        scrollHeight,
        viewportHeight: layout.height,
        lineHeight,
        totalLines: 0,
        firstVisibleLine: 0,
        lastVisibleLine: 0,
      }),
      minimapStrips: [],
      overviewMarkers: [],
    };
  }

  const totalModelLines = model.getLineCount();
  const slice = viewport.getVisibleSlice(input.overscanLines ?? 0);
  const primarySelection = selections.length > 0 ? selections[0] : null;
  const activeLineNumber = primarySelection
    ? Math.max(
        1,
        Math.min(totalModelLines, primarySelection.positionLineNumber),
      )
    : 1;

  const activeLineNumbers = new Set<number>();
  for (const sel of selections) {
    activeLineNumbers.add(sel.positionLineNumber);
  }

  const resolvedActiveIndentLevel =
    input.activeIndentLevel !== undefined
      ? input.activeIndentLevel
      : Math.floor(
          computeLeadingIndentCols(
            model.getLineContent(activeLineNumber),
            tabSize,
          ) / tabSize,
        );

  const distinctVisibleModelLines: number[] = [];
  const seenVisibleModelLines = new Set<number>();
  for (const mapping of slice.lines) {
    if (!seenVisibleModelLines.has(mapping.modelLineNumber)) {
      seenVisibleModelLines.add(mapping.modelLineNumber);
      distinctVisibleModelLines.push(mapping.modelLineNumber);
    }
  }

  const visibleDecorationsSource =
    input.decorations !== undefined
      ? input.decorations
      : slice.lines.length > 0
        ? model.getLinesDecorations(slice.firstModelLine, slice.lastModelLine)
        : [];

  const decorationsByLine =
    slice.lines.length > 0
      ? bucketDecorationsByVisibleModelLine(
          visibleDecorationsSource,
          distinctVisibleModelLines,
          slice.firstModelLine,
          slice.lastModelLine,
        )
      : new Map<number, IModelDecoration[]>();

  const lineContentCache = new Map<number, string>();
  const lineTokensCache = new Map<number, readonly RenderTokenSpan[]>();
  const lineLastNonWsCache = new Map<number, number>();
  const lineTopCache = new Map<number, number>();

  const getCachedLineContent = (lineNumber: number): string => {
    let content = lineContentCache.get(lineNumber);
    if (content === undefined) {
      content = model.getLineContent(lineNumber);
      lineContentCache.set(lineNumber, content);
    }
    return content;
  };

  const getCachedTokens = (lineNumber: number): readonly RenderTokenSpan[] => {
    if (!input.getLineTokens) return [];
    let tokens = lineTokensCache.get(lineNumber);
    if (tokens === undefined) {
      tokens = input.getLineTokens(lineNumber);
      lineTokensCache.set(lineNumber, tokens);
    }
    return tokens;
  };

  const getCachedLastNonWs = (lineNumber: number): number => {
    let col = lineLastNonWsCache.get(lineNumber);
    if (col === undefined) {
      col = model.getLineLastNonWhitespaceColumn(lineNumber);
      lineLastNonWsCache.set(lineNumber, col);
    }
    return col;
  };

  const getCachedLineTop = (lineNumber: number): number => {
    let top = lineTopCache.get(lineNumber);
    if (top === undefined) {
      top = viewport.getTopForLineNumber(lineNumber) - scrollTop;
      lineTopCache.set(lineNumber, top);
    }
    return top;
  };

  const cursorDims = computeCursorGeometry(
    options.cursorStyle,
    options.cursorWidth,
    charWidth,
    lineHeight,
  );

  const lines: RenderLineModel[] = [];

  for (const mapping of slice.lines) {
    lines.push(
      buildRenderLineModel(
        mapping,
        getCachedLineContent(mapping.modelLineNumber),
        getCachedLineTop(mapping.modelLineNumber) +
          mapping.wrapIndex * lineHeight,
        activeLineNumber,
        activeLineNumbers.has(mapping.modelLineNumber),
        resolvedActiveIndentLevel,
        options,
        selections,
        decorationsByLine.get(mapping.modelLineNumber) ?? [],
        getCachedTokens(mapping.modelLineNumber),
        input.getFoldState,
        options.renderWhitespace === "trailing"
          ? getCachedLastNonWs(mapping.modelLineNumber)
          : 0,
        cursorDims,
      ),
    );
  }

  const stickyLineNumbers = viewport.getStickyScrollLines();
  const stickyLines: StickyScrollLineModel[] = [];
  for (let i = 0; i < stickyLineNumbers.length; i++) {
    const modelLineNumber = stickyLineNumbers[i];
    stickyLines.push({
      modelLineNumber,
      text: getCachedLineContent(modelLineNumber),
      topPx: i * lineHeight,
      lineNumberText: formatLineNumber(
        modelLineNumber,
        activeLineNumber,
        options.lineNumbers,
        false,
      ),
    });
  }

  const minimapModel = input.minimapModel ?? new MinimapModel();
  const minimapViewport: MinimapViewportInput = {
    scrollTop,
    scrollHeight,
    viewportHeight: layout.height,
    lineHeight,
    totalLines: totalModelLines,
    firstVisibleLine: slice.firstModelLine,
    lastVisibleLine: slice.lastModelLine,
  };
  const minimapSlider = minimapModel.computeSlider(
    options.minimap,
    minimapViewport,
  );

  const needsAllDecorations =
    minimapSlider.visible ||
    (options.overviewRulerLanes > 0 && layout.height > 0);
  const allDecorations =
    input.decorations !== undefined
      ? input.decorations
      : needsAllDecorations
        ? model.getAllDecorations()
        : [];

  let minimapStrips: readonly MinimapLineStrip[] = [];
  if (minimapSlider.visible) {
    const minimapTokenizer: MinimapLineTokenizer | undefined =
      input.getLineTokens
        ? (lineNum: number) => {
            const tokens = input.getLineTokens!(lineNum);
            const colored: {
              readonly startColumn: number;
              readonly endColumn: number;
              readonly color: string;
            }[] = [];
            for (const tok of tokens) {
              if (tok.foreground) {
                colored.push({
                  startColumn: tok.startColumn,
                  endColumn: tok.endColumn,
                  color: tok.foreground,
                });
              }
            }
            return colored;
          }
        : undefined;
    minimapStrips = minimapModel.computeLineStrips(
      model,
      options.minimap,
      minimapViewport,
      allDecorations,
      minimapTokenizer,
    );
  }

  const overviewMarkers =
    options.overviewRulerLanes > 0 && layout.height > 0
      ? minimapModel.computeOverviewRulerMarkers(
          totalModelLines,
          layout.height,
          allDecorations,
          input.darkTheme ?? false,
        )
      : [];

  return {
    layout,
    scrollTop,
    scrollLeft,
    scrollWidth,
    scrollHeight,
    firstViewLine: slice.firstViewLine,
    lastViewLine: slice.lastViewLine,
    lines,
    rulers,
    stickyLines,
    minimapSlider,
    minimapStrips,
    overviewMarkers,
  };
}

function buildRenderLineModel(
  mapping: ViewLineMapping,
  lineContent: string,
  topPx: number,
  activeLineNumber: number,
  isActiveLine: boolean,
  activeIndentLevel: number,
  options: ComputedEditorOptions,
  selections: readonly Selection[],
  lineDecorations: readonly IModelDecoration[],
  rawTokens: readonly RenderTokenSpan[],
  getFoldState: ((lineNumber: number) => FoldGutterState) | undefined,
  lastNonWsCol: number,
  cursorDims: { readonly widthPx: number; readonly heightPx: number },
): RenderLineModel {
  const { modelLineNumber, wrapIndex, startColumn, endColumn, indentColumns } =
    mapping;
  const lineHeight = options.fontInfo.lineHeight;
  const charWidth = options.fontInfo.typicalHalfwidthCharacterWidth;
  const tabSize = options.tabSize;
  const isWrapContinuation = wrapIndex > 0;
  const isLastSegment = endColumn >= lineContent.length + 1;

  const visualCols = buildSegmentVisualCols(
    lineContent,
    startColumn,
    endColumn,
    indentColumns,
    tabSize,
  );
  const visualColAt = (col: number): number => {
    const clamped = Math.max(startColumn, Math.min(endColumn, col));
    return visualCols[clamped - startColumn];
  };

  const glyphClasses: string[] = [];
  const lineDecorationClasses: string[] = [];
  const marginClasses: string[] = [];
  const wholeLineClasses: string[] = [];

  for (const dec of lineDecorations) {
    if (!isWrapContinuation) {
      pushUnique(glyphClasses, dec.options.glyphMarginClassName);
      pushUnique(lineDecorationClasses, dec.options.linesDecorationsClassName);
      if (dec.range.startLineNumber === modelLineNumber) {
        pushUnique(
          lineDecorationClasses,
          dec.options.firstLineDecorationClassName,
        );
      }
      pushUnique(marginClasses, dec.options.marginClassName);
    }
    if (dec.options.isWholeLine) {
      pushUnique(wholeLineClasses, dec.options.className);
    }
    pushUnique(wholeLineClasses, dec.options.blockClassName);
  }

  const foldState: FoldGutterState =
    !options.folding ||
    options.showFoldingControls === "never" ||
    isWrapContinuation ||
    !getFoldState
      ? "none"
      : getFoldState(modelLineNumber);

  const highlightLine =
    isActiveLine &&
    (options.renderLineHighlight === "line" ||
      options.renderLineHighlight === "all");
  const highlightGutter =
    isActiveLine &&
    (options.renderLineHighlight === "gutter" ||
      options.renderLineHighlight === "all");

  const spans = buildInlineSpans(
    lineContent,
    modelLineNumber,
    startColumn,
    endColumn,
    isLastSegment,
    rawTokens,
    lineDecorations,
  );

  const whitespace = computeWhitespaceMarkers(
    lineContent,
    modelLineNumber,
    startColumn,
    endColumn,
    visualCols,
    charWidth,
    options.renderWhitespace,
    selections,
    lastNonWsCol,
  );

  const controlChars = computeControlCharMarkers(
    lineContent,
    startColumn,
    endColumn,
    visualCols,
    charWidth,
    options.renderControlCharacters,
  );

  const indentGuides = computeIndentGuides(
    lineContent,
    wrapIndex,
    tabSize,
    charWidth,
    options,
    activeIndentLevel,
  );

  const selectionRects: SelectionRect[] = [];
  const cursorRects: CursorRect[] = [];

  for (let i = 0; i < selections.length; i++) {
    const sel = selections[i];
    const isPrimary = i === 0;

    if (
      !sel.isEmpty() &&
      modelLineNumber >= sel.startLineNumber &&
      modelLineNumber <= sel.endLineNumber
    ) {
      const lineSelStart =
        sel.startLineNumber === modelLineNumber ? sel.startColumn : 1;
      const lineSelEnd =
        sel.endLineNumber === modelLineNumber
          ? sel.endColumn
          : lineContent.length + 1;

      const clampedStart = Math.max(startColumn, lineSelStart);
      const clampedEnd = Math.min(endColumn, lineSelEnd);
      const extendsPastLineEnd =
        sel.endLineNumber > modelLineNumber && isLastSegment;

      if (clampedStart < clampedEnd || extendsPastLineEnd) {
        const startVis = visualColAt(clampedStart);
        const endVis = visualColAt(clampedEnd);
        const extraWidth = extendsPastLineEnd ? charWidth : 0;
        const widthPx = (endVis - startVis) * charWidth + extraWidth;
        if (widthPx > 0) {
          selectionRects.push({
            leftPx: startVis * charWidth,
            widthPx,
            isPrimary,
          });
        }
      }
    }

    if (sel.positionLineNumber === modelLineNumber) {
      const posCol = sel.positionColumn;
      const belongsToSegment = isLastSegment
        ? posCol >= startColumn
        : posCol >= startColumn && posCol < endColumn;
      if (belongsToSegment) {
        const visCol = visualColAt(posCol);
        cursorRects.push({
          leftPx: visCol * charWidth,
          widthPx: cursorDims.widthPx,
          heightPx: cursorDims.heightPx,
          style: options.cursorStyle,
          isPrimary,
        });
      }
    }
  }

  return {
    viewLineNumber: mapping.viewLineNumber,
    modelLineNumber,
    wrapIndex,
    startColumn,
    endColumn,
    topPx,
    heightPx: lineHeight,
    indentPx: indentColumns * charWidth,
    text: lineContent.slice(startColumn - 1, endColumn - 1),
    gutter: {
      lineNumberText: formatLineNumber(
        modelLineNumber,
        activeLineNumber,
        options.lineNumbers,
        isWrapContinuation,
      ),
      isActiveLine,
      foldState,
      glyphClasses,
      lineDecorationClasses,
      marginClasses,
    },
    isActiveLine,
    highlightLine,
    highlightGutter,
    wholeLineClasses,
    spans,
    whitespace,
    controlChars,
    indentGuides,
    selectionRects,
    cursorRects,
  };
}
