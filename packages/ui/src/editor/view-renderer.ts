/**
 * Headless view-line render model builder and duck-typed pooled virtualized
 * DOM renderer for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. View-line projection,
 * inline decoration/injected-text splitting, whitespace rendering modes, and
 * pooled DOM line reuse are inspired by the MIT-licensed Monaco Editor /
 * VS Code view layer architecture.
 */

import type { IModelDecoration, InjectedTextOptions } from "./decorations.js";
import {
  MinimapModel,
  type MinimapLineStrip,
  type MinimapLineTokenizer,
  type MinimapSliderGeometry,
  type MinimapViewportInput,
  type OverviewRulerMarker,
} from "./minimap.js";
import type {
  ComputedEditorOptions,
  CursorStyle,
  LineNumbersType,
} from "./options.js";
import type { ITextModel } from "./text-model.js";
import type { EditorDisposable, Selection } from "./types.js";
import type {
  EditorLayoutInfo,
  ViewLineMapping,
  ViewportManager,
} from "./viewport.js";

/** Space UTF-16 code unit (`' '`). */
const CHAR_SPACE = 32;

/** Horizontal tab UTF-16 code unit (`'\t'`). */
const CHAR_TAB = 9;

/** ASCII control character upper exclusive bound (`0x20`). */
const CHAR_CONTROL_LIMIT = 0x20;

/** ASCII delete control character (`0x7f`). */
const CHAR_DEL = 0x7f;

/** UTF-16 high surrogate lower bound. */
const HIGH_SURROGATE_START = 0xd800;

/** UTF-16 high surrogate upper bound. */
const HIGH_SURROGATE_END = 0xdbff;

/** UTF-16 low surrogate lower bound. */
const LOW_SURROGATE_START = 0xdc00;

/** UTF-16 low surrogate upper bound. */
const LOW_SURROGATE_END = 0xdfff;

/** Extra hidden pooled rows retained before shrinking excess DOM nodes. */
const LINE_POOL_SHRINK_SLACK = 8;

/**
 * Folding chevron visual state rendered in the line decorations gutter.
 */
export type FoldGutterState = "none" | "expanded" | "collapsed";

/**
 * Token color and style span in 1-based model line coordinates `[startColumn, endColumn)`.
 */
export interface RenderTokenSpan {
  /** 1-based inclusive UTF-16 start column. */
  readonly startColumn: number;
  /** 1-based exclusive UTF-16 end column. */
  readonly endColumn: number;
  /** Optional foreground CSS color. */
  readonly foreground?: string;
  /** Optional background CSS color. */
  readonly background?: string;
  /** Optional font style descriptor (e.g. `"italic"`, `"bold"`). */
  readonly fontStyle?: string;
  /** Optional CSS class name for this token. */
  readonly className?: string;
}

/**
 * Final split inline span ready for rendering on a view line, including
 * merged token styles, inline decoration classes, and injected text spans.
 */
export interface RenderInlineSpan {
  /** 1-based inclusive start column in the model line. */
  readonly startColumn: number;
  /** 1-based exclusive end column in the model line (equals `startColumn` for injected text). */
  readonly endColumn: number;
  /** Text content of this span. */
  readonly text: string;
  /** Deduplicated CSS class names applied to this span. */
  readonly classNames: readonly string[];
  /** Foreground CSS color override, or `null` to inherit default foreground. */
  readonly foreground: string | null;
  /** Background CSS color override, or `null` for transparent. */
  readonly background: string | null;
  /** Font style descriptor, or `null` for normal. */
  readonly fontStyle: string | null;
  /** `true` when this span was injected via decoration `before` / `after` text. */
  readonly isInjected: boolean;
}

/**
 * Visual indicator for a rendered whitespace character on a view line.
 */
export interface WhitespaceMarker {
  /** 1-based UTF-16 column of the whitespace character in the model line. */
  readonly column: number;
  /** Kind of whitespace character. */
  readonly kind: "space" | "tab";
  /** Horizontal offset from the start of the content area in logical pixels. */
  readonly leftPx: number;
  /** Visual width of the whitespace character in logical pixels. */
  readonly widthPx: number;
}

/**
 * Visual indicator for a non-printable ASCII control character on a view line.
 */
export interface ControlCharMarker {
  /** 1-based UTF-16 column of the control character in the model line. */
  readonly column: number;
  /** Unicode code point (`< 0x20` excluding `\t`, or `0x7f`). */
  readonly codePoint: number;
  /** Horizontal offset from the start of the content area in logical pixels. */
  readonly leftPx: number;
}

/**
 * Vertical indentation guide line rendered on a view line.
 */
export interface IndentGuide {
  /** 1-based indentation depth level. */
  readonly level: number;
  /** 1-based visual column where the guide is drawn. */
  readonly column: number;
  /** Horizontal offset from the start of the content area in logical pixels. */
  readonly leftPx: number;
  /** `true` when this guide belongs to the active cursor indentation scope. */
  readonly isActive: boolean;
}

/**
 * Gutter presentation model for a single view line.
 */
export interface RenderGutterLine {
  /** Formatted line number text (empty string on wrapped continuations or `"off"`). */
  readonly lineNumberText: string;
  /** `true` if any active cursor sits on this line. */
  readonly isActiveLine: boolean;
  /** Folding control chevron state for this line. */
  readonly foldState: FoldGutterState;
  /** CSS class names rendered in the glyph margin. */
  readonly glyphClasses: readonly string[];
  /** CSS class names rendered in the line decorations gutter. */
  readonly lineDecorationClasses: readonly string[];
  /** CSS class names applied across the left margin area. */
  readonly marginClasses: readonly string[];
}

/**
 * Selection highlight rectangle rendered behind text on a view line.
 */
export interface SelectionRect {
  /** Horizontal offset from the start of the content area in logical pixels. */
  readonly leftPx: number;
  /** Width of the selection highlight in logical pixels. */
  readonly widthPx: number;
  /** `true` if this rectangle belongs to the primary selection. */
  readonly isPrimary: boolean;
}

/**
 * Caret rectangle rendered on a view line.
 */
export interface CursorRect {
  /** Horizontal offset from the start of the content area in logical pixels. */
  readonly leftPx: number;
  /** Width of the caret in logical pixels. */
  readonly widthPx: number;
  /** Height of the caret in logical pixels. */
  readonly heightPx: number;
  /** Caret visual style. */
  readonly style: CursorStyle;
  /** `true` if this caret belongs to the primary cursor. */
  readonly isPrimary: boolean;
}

/**
 * Complete headless render model for one visible view line.
 */
export interface RenderLineModel {
  /** 1-based projected view line number. */
  readonly viewLineNumber: number;
  /** 1-based backing model line number. */
  readonly modelLineNumber: number;
  /** 0-based wrapped segment index (`0` for the first or unwrapped row). */
  readonly wrapIndex: number;
  /** 1-based inclusive UTF-16 start column in the model line. */
  readonly startColumn: number;
  /** 1-based exclusive UTF-16 end column in the model line. */
  readonly endColumn: number;
  /** Viewport-relative vertical offset in logical pixels. */
  readonly topPx: number;
  /** Height of this view line in logical pixels. */
  readonly heightPx: number;
  /** Visual continuation indentation offset in logical pixels. */
  readonly indentPx: number;
  /** Raw substring of the model line covered by this view line. */
  readonly text: string;
  /** Gutter rendering metadata for this view line. */
  readonly gutter: RenderGutterLine;
  /** `true` if an active cursor lies on this model line. */
  readonly isActiveLine: boolean;
  /** `true` if the text line background should be highlighted as the active line. */
  readonly highlightLine: boolean;
  /** `true` if the gutter row should be highlighted as the active line. */
  readonly highlightGutter: boolean;
  /** Whole-line and block decoration CSS classes applied to this line. */
  readonly wholeLineClasses: readonly string[];
  /** Ordered inline text and injected-text spans. */
  readonly spans: readonly RenderInlineSpan[];
  /** Visible whitespace markers on this view line. */
  readonly whitespace: readonly WhitespaceMarker[];
  /** Visible control character markers on this view line. */
  readonly controlChars: readonly ControlCharMarker[];
  /** Vertical indentation guides on this view line. */
  readonly indentGuides: readonly IndentGuide[];
  /** Selection highlight rectangles intersecting this view line. */
  readonly selectionRects: readonly SelectionRect[];
  /** Cursor carets positioned on this view line. */
  readonly cursorRects: readonly CursorRect[];
}

/**
 * Computed vertical column guide ruler.
 */
export interface RenderedRuler {
  /** 1-based column at which the ruler is drawn. */
  readonly column: number;
  /** Horizontal offset from the start of the content area in logical pixels. */
  readonly leftPx: number;
  /** Optional CSS color override, or `null` for the theme default. */
  readonly color: string | null;
}

/**
 * Pinned sticky scroll scope header line rendered at the top of the viewport.
 */
export interface StickyScrollLineModel {
  /** 1-based model line number of the pinned scope header. */
  readonly modelLineNumber: number;
  /** Raw text content of the pinned line. */
  readonly text: string;
  /** Vertical offset from the top of the sticky header overlay in logical pixels. */
  readonly topPx: number;
  /** Formatted line number text for the sticky header gutter. */
  readonly lineNumberText: string;
}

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

function isSurrogatePairAt(text: string, index: number): boolean {
  if (index + 1 >= text.length) return false;
  const hi = text.charCodeAt(index);
  if (hi < HIGH_SURROGATE_START || hi > HIGH_SURROGATE_END) return false;
  const lo = text.charCodeAt(index + 1);
  return lo >= LOW_SURROGATE_START && lo <= LOW_SURROGATE_END;
}

function isSpaceOrTab(code: number): boolean {
  return code === CHAR_SPACE || code === CHAR_TAB;
}

function pushUnique(target: string[], value: string | null | undefined): void {
  if (!value || value.length === 0) return;
  if (!target.includes(value)) {
    target.push(value);
  }
}

function computeLeadingIndentCols(line: string, tabSize: number): number {
  let cols = 0;
  for (let i = 0; i < line.length; i++) {
    const code = line.charCodeAt(i);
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

/**
 * Builds a lookup table mapping 0-based offset `(col - startColumn)` within a
 * view line segment to its 0-based visual column (accounting for continuation
 * indent, tabs, and UTF-16 surrogate pairs).
 */
function buildSegmentVisualCols(
  lineContent: string,
  startColumn: number,
  endColumn: number,
  indentColumns: number,
  tabSize: number,
): Int32Array {
  const segLen = Math.max(0, endColumn - startColumn);
  const table = new Int32Array(segLen + 1);
  const startIdx = Math.max(0, startColumn - 1);
  let visualCol = indentColumns;
  table[0] = visualCol;

  let offset = 0;
  while (offset < segLen) {
    const idx = startIdx + offset;
    const code = lineContent.charCodeAt(idx);
    if (code === CHAR_TAB) {
      visualCol += tabSize - (visualCol % tabSize);
      offset += 1;
      table[offset] = visualCol;
    } else if (offset + 1 < segLen && isSurrogatePairAt(lineContent, idx)) {
      table[offset + 1] = visualCol;
      visualCol += 1;
      offset += 2;
      table[offset] = visualCol;
    } else {
      visualCol += 1;
      offset += 1;
      table[offset] = visualCol;
    }
  }
  return table;
}

interface ClippedToken {
  readonly startColumn: number;
  readonly endColumn: number;
  readonly foreground: string | null;
  readonly background: string | null;
  readonly fontStyle: string | null;
  readonly className: string | null;
}

interface ClippedInlineDec {
  readonly startColumn: number;
  readonly endColumn: number;
  readonly zIndex: number;
  readonly classes: readonly string[];
}

interface AnchoredInjection {
  readonly column: number;
  readonly options: InjectedTextOptions;
  readonly placement: "after-non-collapsed" | "before" | "after-collapsed";
}

function buildInlineSpans(
  lineContent: string,
  modelLineNumber: number,
  segStart: number,
  segEnd: number,
  isLastSegment: boolean,
  rawTokens: readonly RenderTokenSpan[],
  lineDecorations: readonly IModelDecoration[],
): RenderInlineSpan[] {
  const clippedTokens: ClippedToken[] = [];
  const clippedDecs: ClippedInlineDec[] = [];
  const injections: AnchoredInjection[] = [];
  const boundarySet = new Set<number>();

  if (segStart < segEnd) {
    boundarySet.add(segStart);
    boundarySet.add(segEnd);
  }

  for (const tok of rawTokens) {
    const s = Math.max(segStart, tok.startColumn);
    const e = Math.min(segEnd, tok.endColumn);
    if (s < e) {
      clippedTokens.push({
        startColumn: s,
        endColumn: e,
        foreground: tok.foreground ?? null,
        background: tok.background ?? null,
        fontStyle: tok.fontStyle ?? null,
        className: tok.className ?? null,
      });
      boundarySet.add(s);
      boundarySet.add(e);
    }
  }

  const columnInSegment = (col: number): boolean => {
    if (segStart === segEnd) {
      return isLastSegment && col === segStart;
    }
    if (col < segStart) return false;
    return col < segEnd || (isLastSegment && col === segEnd);
  };

  for (const dec of lineDecorations) {
    const decStart =
      dec.range.startLineNumber === modelLineNumber ? dec.range.startColumn : 1;
    const decEnd =
      dec.range.endLineNumber === modelLineNumber
        ? dec.range.endColumn
        : lineContent.length + 1;

    if (!dec.options.isWholeLine) {
      const classes: string[] = [];
      pushUnique(classes, dec.options.className);
      pushUnique(classes, dec.options.inlineClassName);
      if (classes.length > 0) {
        const s = Math.max(segStart, decStart);
        const e = Math.min(segEnd, decEnd);
        if (s < e) {
          clippedDecs.push({
            startColumn: s,
            endColumn: e,
            zIndex: dec.options.zIndex ?? 0,
            classes,
          });
          boundarySet.add(s);
          boundarySet.add(e);
        }
      }
    }

    if (
      dec.options.before &&
      dec.range.startLineNumber === modelLineNumber &&
      columnInSegment(decStart)
    ) {
      injections.push({
        column: decStart,
        options: dec.options.before,
        placement: "before",
      });
      boundarySet.add(decStart);
    }

    if (
      dec.options.after &&
      dec.range.endLineNumber === modelLineNumber &&
      columnInSegment(decEnd)
    ) {
      const isCollapsedOnLine =
        dec.range.startLineNumber === modelLineNumber && decStart === decEnd;
      injections.push({
        column: decEnd,
        options: dec.options.after,
        placement: isCollapsedOnLine
          ? "after-collapsed"
          : "after-non-collapsed",
      });
      boundarySet.add(decEnd);
    }
  }

  if (boundarySet.size === 0) {
    return [];
  }

  if (clippedDecs.length > 1) {
    clippedDecs.sort((a, b) => a.zIndex - b.zIndex);
  }

  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
  const spans: RenderInlineSpan[] = [];

  const emitInjectionsAt = (col: number): void => {
    if (injections.length === 0) return;
    for (const placement of [
      "after-non-collapsed",
      "before",
      "after-collapsed",
    ] as const) {
      for (const inj of injections) {
        if (inj.column === col && inj.placement === placement) {
          spans.push({
            startColumn: col,
            endColumn: col,
            text: inj.options.content,
            classNames: inj.options.inlineClassName
              ? [inj.options.inlineClassName]
              : [],
            foreground: null,
            background: null,
            fontStyle: null,
            isInjected: true,
          });
        }
      }
    }
  };

  for (let i = 0; i < boundaries.length; i++) {
    const col = boundaries[i];
    emitInjectionsAt(col);

    if (i + 1 >= boundaries.length) {
      break;
    }
    const nextCol = boundaries[i + 1];

    const classNames: string[] = [];
    let foreground: string | null = null;
    let background: string | null = null;
    let fontStyle: string | null = null;

    for (const tok of clippedTokens) {
      if (tok.startColumn <= col && tok.endColumn >= nextCol) {
        if (tok.foreground !== null) foreground = tok.foreground;
        if (tok.background !== null) background = tok.background;
        if (tok.fontStyle !== null) fontStyle = tok.fontStyle;
        pushUnique(classNames, tok.className);
      }
    }

    for (const dec of clippedDecs) {
      if (dec.startColumn <= col && dec.endColumn >= nextCol) {
        for (const cls of dec.classes) {
          pushUnique(classNames, cls);
        }
      }
    }

    spans.push({
      startColumn: col,
      endColumn: nextCol,
      text: lineContent.slice(col - 1, nextCol - 1),
      classNames,
      foreground,
      background,
      fontStyle,
      isInjected: false,
    });
  }

  return spans;
}

function computeWhitespaceMarkers(
  lineContent: string,
  modelLineNumber: number,
  segStart: number,
  segEnd: number,
  visualCols: Int32Array,
  charWidth: number,
  mode: ComputedEditorOptions["renderWhitespace"],
  selections: readonly Selection[],
  lastNonWsCol: number,
): WhitespaceMarker[] {
  if (mode === "none" || segStart >= segEnd) {
    return [];
  }

  let selectedColumnRanges: { readonly start: number; readonly end: number }[] =
    [];
  if (mode === "selection") {
    selectedColumnRanges = [];
    for (const sel of selections) {
      if (sel.isEmpty()) continue;
      if (
        modelLineNumber < sel.startLineNumber ||
        modelLineNumber > sel.endLineNumber
      ) {
        continue;
      }
      const start =
        sel.startLineNumber === modelLineNumber ? sel.startColumn : 1;
      const end =
        sel.endLineNumber === modelLineNumber
          ? sel.endColumn
          : lineContent.length + 1;
      if (start < end) {
        selectedColumnRanges.push({ start, end });
      }
    }
    if (selectedColumnRanges.length === 0) {
      return [];
    }
  }

  const markers: WhitespaceMarker[] = [];
  const lineLen = lineContent.length;

  for (let col = segStart; col < segEnd; col++) {
    const idx = col - 1;
    const code = lineContent.charCodeAt(idx);
    if (code !== CHAR_SPACE && code !== CHAR_TAB) {
      continue;
    }

    let shouldRender = false;
    switch (mode) {
      case "all":
        shouldRender = true;
        break;
      case "trailing":
        shouldRender = lastNonWsCol === 0 || col >= lastNonWsCol;
        break;
      case "boundary":
        shouldRender =
          code === CHAR_TAB ||
          idx === 0 ||
          idx === lineLen - 1 ||
          isSpaceOrTab(lineContent.charCodeAt(idx - 1)) ||
          isSpaceOrTab(lineContent.charCodeAt(idx + 1));
        break;
      case "selection":
        for (const range of selectedColumnRanges) {
          if (col >= range.start && col < range.end) {
            shouldRender = true;
            break;
          }
        }
        break;
    }

    if (!shouldRender) continue;

    const offset = col - segStart;
    const startVis = visualCols[offset];
    const endVis = visualCols[offset + 1];
    markers.push({
      column: col,
      kind: code === CHAR_TAB ? "tab" : "space",
      leftPx: startVis * charWidth,
      widthPx: (endVis - startVis) * charWidth,
    });
  }

  return markers;
}

function computeControlCharMarkers(
  lineContent: string,
  segStart: number,
  segEnd: number,
  visualCols: Int32Array,
  charWidth: number,
  enabled: boolean,
): ControlCharMarker[] {
  if (!enabled || segStart >= segEnd) {
    return [];
  }

  const markers: ControlCharMarker[] = [];
  for (let col = segStart; col < segEnd; col++) {
    const code = lineContent.charCodeAt(col - 1);
    if ((code < CHAR_CONTROL_LIMIT && code !== CHAR_TAB) || code === CHAR_DEL) {
      markers.push({
        column: col,
        codePoint: code,
        leftPx: visualCols[col - segStart] * charWidth,
      });
    }
  }
  return markers;
}

function computeIndentGuides(
  lineContent: string,
  wrapIndex: number,
  tabSize: number,
  charWidth: number,
  options: ComputedEditorOptions,
  activeIndentLevel: number,
): IndentGuide[] {
  if (!options.guides.indentation || wrapIndex > 0) {
    return [];
  }

  const leadingCols = computeLeadingIndentCols(lineContent, tabSize);
  const guideCount = Math.floor(leadingCols / tabSize);
  if (guideCount <= 0) {
    return [];
  }

  const highlightActive = options.guides.highlightActiveIndentation;
  const guides: IndentGuide[] = [];
  for (let level = 1; level <= guideCount; level++) {
    const visualCol = (level - 1) * tabSize;
    guides.push({
      level,
      column: visualCol + 1,
      leftPx: visualCol * charWidth,
      isActive:
        highlightActive && activeIndentLevel > 0 && level === activeIndentLevel,
    });
  }
  return guides;
}

function computeCursorGeometry(
  style: CursorStyle,
  cursorWidth: number,
  charWidth: number,
  lineHeight: number,
): { readonly widthPx: number; readonly heightPx: number } {
  switch (style) {
    case "line":
      return { widthPx: cursorWidth, heightPx: lineHeight };
    case "line-thin":
      return { widthPx: 1, heightPx: lineHeight };
    case "block":
    case "block-outline":
      return { widthPx: charWidth, heightPx: lineHeight };
    case "underline":
      return { widthPx: charWidth, heightPx: 2 };
    case "underline-thin":
      return { widthPx: charWidth, heightPx: 1 };
  }
}

function bucketDecorationsByVisibleModelLine(
  decorations: readonly IModelDecoration[],
  visibleModelLines: readonly number[],
  firstModelLine: number,
  lastModelLine: number,
): Map<number, IModelDecoration[]> {
  const byLine = new Map<number, IModelDecoration[]>();
  for (const line of visibleModelLines) {
    byLine.set(line, []);
  }

  for (const dec of decorations) {
    if (
      dec.range.endLineNumber < firstModelLine ||
      dec.range.startLineNumber > lastModelLine
    ) {
      continue;
    }
    if (dec.range.startLineNumber === dec.range.endLineNumber) {
      const bucket = byLine.get(dec.range.startLineNumber);
      if (bucket) {
        bucket.push(dec);
      }
    } else {
      for (const line of visibleModelLines) {
        if (
          line >= dec.range.startLineNumber &&
          line <= dec.range.endLineNumber
        ) {
          byLine.get(line)!.push(dec);
        }
      }
    }
  }

  return byLine;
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

// ---------------------------------------------------------------------------
// Duck-Typed Pooled Virtualized DOM Renderer
// ---------------------------------------------------------------------------

/**
 * Duck-typed CSS style bag compatible with browser `CSSStyleDeclaration` and
 * lightweight headless test fakes.
 */
export interface EditorDOMStyleLike {
  /** Optional `CSSStyleDeclaration.setProperty`-compatible custom property setter. */
  readonly setProperty?: (name: string, value: string) => void;
  /** CSS display property. */
  display?: string;
  /** CSS position property. */
  position?: string;
  /** CSS top offset. */
  top?: string;
  /** CSS left offset. */
  left?: string;
  /** CSS width. */
  width?: string;
  /** CSS height. */
  height?: string;
  /** CSS transform. */
  transform?: string;
  /** CSS text color. */
  color?: string;
  /** CSS background color. */
  backgroundColor?: string;
  /** CSS font style. */
  fontStyle?: string;
  /** CSS font weight. */
  fontWeight?: string;
  /** CSS text decoration. */
  textDecoration?: string;
  /** CSS left padding. */
  paddingLeft?: string;
  /** Arbitrary CSS properties or custom variables (`--four-editor-*`). */
  [property: string]:
    string | ((name: string, value: string) => void) | undefined;
}

/**
 * Duck-typed DOM element contract used by {@link EditorDOMRenderer} without
 * depending on DOM lib globals.
 */
export interface EditorDOMElementLike {
  /** Element tag name (e.g. `"DIV"`, `"SPAN"`, `"TEXTAREA"`). */
  readonly tagName: string;
  /** Text content of the element. */
  textContent: string | null;
  /** Space-delimited CSS class list. */
  className: string;
  /** Inline style property bag. */
  readonly style: EditorDOMStyleLike;
  /** Sets an attribute value on the element. */
  setAttribute(name: string, value: string): void;
  /** Reads an attribute value from the element, or `null` when absent. */
  getAttribute(name: string): string | null;
  /** Removes an attribute from the element. */
  removeAttribute(name: string): void;
  /** Appends a child element. */
  appendChild(child: EditorDOMElementLike): unknown;
  /** Removes a direct child element. */
  removeChild(child: EditorDOMElementLike): unknown;
  /** Detaches this element from its parent. */
  remove(): void;
  /** Live child element collection. */
  readonly children: ArrayLike<EditorDOMElementLike>;
  /** Optional DOM event subscription. */
  readonly addEventListener?: (
    type: string,
    listener: (event: unknown) => void,
  ) => void;
  /** Optional DOM event unsubscription. */
  readonly removeEventListener?: (
    type: string,
    listener: (event: unknown) => void,
  ) => void;
  /** Optional text value (for `<textarea>` input host). */
  value?: string;
  /** Optional focus helper. */
  readonly focus?: () => void;
  /** Optional blur helper. */
  readonly blur?: () => void;
  /** Optional layout client width. */
  readonly clientWidth?: number;
  /** Optional layout client height. */
  readonly clientHeight?: number;
  /** Optional vertical scroll position. */
  scrollTop?: number;
  /** Optional horizontal scroll position. */
  scrollLeft?: number;
}

/**
 * Duck-typed DOM document factory required to create editor DOM elements.
 */
export interface EditorDOMDocumentLike {
  /** Creates a new element with the given HTML tag name. */
  createElement(tag: string): EditorDOMElementLike;
}

/**
 * Duck-typed container element hosting an {@link EditorDOMRenderer} mount.
 */
export type EditorDOMHost = EditorDOMElementLike & {
  /** Optional owning document used when `options.document` is omitted. */
  readonly ownerDocument?: EditorDOMDocumentLike | null;
};

/**
 * Configuration options for {@link EditorDOMRenderer}.
 */
export interface EditorDOMRendererOptions {
  /** Document factory used to create elements (defaults to `container.ownerDocument`). */
  readonly document?: EditorDOMDocumentLike;
  /** Inject {@link EDITOR_BASE_CSS} into a scoped `<style>` element. Defaults to `true`. */
  readonly injectStyles?: boolean;
  /** Accessible `aria-label` applied to the hidden input `<textarea>`. Defaults to `"Editor content"`. */
  readonly ariaLabel?: string;
}

/**
 * Self-contained scoped base stylesheet for `@fourjs/ui` DOM-hosted code
 * editors, driven by `--four-editor-*` CSS custom properties.
 */
export const EDITOR_BASE_CSS = `
[data-four-editor="root"] {
  --four-editor-bg: #1e1e1e;
  --four-editor-fg: #d4d4d4;
  --four-editor-gutter-bg: #1e1e1e;
  --four-editor-gutter-fg: #858585;
  --four-editor-gutter-active-fg: #c6c6c6;
  --four-editor-line-highlight: rgba(255, 255, 255, 0.06);
  --four-editor-selection: rgba(38, 79, 120, 0.75);
  --four-editor-selection-secondary: rgba(38, 79, 120, 0.45);
  --four-editor-cursor: #aeafad;
  --four-editor-ruler: rgba(90, 90, 90, 0.6);
  --four-editor-indent-guide: rgba(128, 128, 128, 0.35);
  --four-editor-indent-guide-active: rgba(180, 180, 180, 0.7);
  --four-editor-whitespace: rgba(180, 180, 180, 0.35);
  --four-editor-control-char: #f48771;
  --four-editor-sticky-bg: #252526;
  --four-editor-minimap-bg: rgba(0, 0, 0, 0.12);
  --four-editor-minimap-slider: rgba(121, 121, 121, 0.3);
  position: relative;
  overflow: hidden;
  background-color: var(--four-editor-bg);
  color: var(--four-editor-fg);
  font-family: Consolas, "Courier New", monospace;
  user-select: none;
  box-sizing: border-box;
}
[data-four-editor="root"] [data-four-editor="gutter"] {
  position: absolute;
  top: 0;
  overflow: hidden;
  background-color: var(--four-editor-gutter-bg);
  color: var(--four-editor-gutter-fg);
}
[data-four-editor="root"] [data-four-editor="gutter-line"] {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  box-sizing: border-box;
}
[data-four-editor="root"] .four-editor-gutter-active {
  background-color: var(--four-editor-line-highlight);
  color: var(--four-editor-gutter-active-fg);
}
[data-four-editor="root"] [data-four-editor="content"] {
  position: absolute;
  top: 0;
  overflow: hidden;
}
[data-four-editor="root"] [data-four-editor="lines"] {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
}
[data-four-editor="root"] [data-four-editor="line"] {
  position: absolute;
  left: 0;
  right: 0;
  white-space: pre;
  box-sizing: border-box;
}
[data-four-editor="root"] .four-editor-line-active {
  background-color: var(--four-editor-line-highlight);
}
[data-four-editor="root"] [data-four-editor="selection"] {
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  background-color: var(--four-editor-selection);
}
[data-four-editor="root"] .four-editor-selection-secondary {
  background-color: var(--four-editor-selection-secondary);
}
[data-four-editor="root"] [data-four-editor="cursor"] {
  position: absolute;
  top: 0;
  pointer-events: none;
  background-color: var(--four-editor-cursor);
}
[data-four-editor="root"] [data-four-editor="cursor"][data-cursor-style="block-outline"] {
  background-color: transparent;
  outline: 1px solid var(--four-editor-cursor);
}
[data-four-editor="root"] [data-four-editor="cursor"][data-cursor-style="underline"],
[data-four-editor="root"] [data-four-editor="cursor"][data-cursor-style="underline-thin"] {
  top: auto;
  bottom: 0;
}
[data-four-editor="root"] [data-four-editor="indent-guide"] {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  pointer-events: none;
  background-color: var(--four-editor-indent-guide);
}
[data-four-editor="root"] .four-editor-indent-guide-active {
  background-color: var(--four-editor-indent-guide-active);
}
[data-four-editor="root"] [data-four-editor="whitespace"] {
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  color: var(--four-editor-whitespace);
}
[data-four-editor="root"] [data-four-editor="control-char"] {
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  color: var(--four-editor-control-char);
}
[data-four-editor="root"] [data-four-editor="rulers"] {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
}
[data-four-editor="root"] [data-four-editor="ruler"] {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background-color: var(--four-editor-ruler);
}
[data-four-editor="root"] [data-four-editor="sticky"] {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  background-color: var(--four-editor-sticky-bg);
  z-index: 4;
}
[data-four-editor="root"] [data-four-editor="sticky-line"] {
  position: absolute;
  left: 0;
  right: 0;
  white-space: pre;
}
[data-four-editor="root"] [data-four-editor="minimap"] {
  position: absolute;
  top: 0;
  overflow: hidden;
  background-color: var(--four-editor-minimap-bg);
}
[data-four-editor="root"] [data-four-editor="minimap-slider"] {
  position: absolute;
  left: 0;
  right: 0;
  background-color: var(--four-editor-minimap-slider);
}
[data-four-editor="root"] [data-four-editor="minimap-strip"] {
  position: absolute;
  left: 0;
  right: 0;
}
[data-four-editor="root"] [data-four-editor="overview"] {
  position: absolute;
  top: 0;
  overflow: hidden;
  pointer-events: none;
}
[data-four-editor="root"] [data-four-editor="overview-marker"] {
  position: absolute;
  left: 0;
  right: 0;
}
[data-four-editor="root"] [data-four-editor="input"] {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  border: 0;
  opacity: 0;
  resize: none;
}
`.trim();

interface PooledLineRow {
  readonly lineEl: EditorDOMElementLike;
  readonly overlaysEl: EditorDOMElementLike;
  readonly spansEl: EditorDOMElementLike;
  readonly gutterRowEl: EditorDOMElementLike;
  readonly glyphEl: EditorDOMElementLike;
  readonly lineNumEl: EditorDOMElementLike;
  readonly foldEl: EditorDOMElementLike;
  readonly spanPool: EditorDOMElementLike[];
  readonly guidePool: EditorDOMElementLike[];
  readonly whitespacePool: EditorDOMElementLike[];
  readonly controlCharPool: EditorDOMElementLike[];
  readonly selectionPool: EditorDOMElementLike[];
  readonly cursorPool: EditorDOMElementLike[];
}

function px(value: number): string {
  return `${value}px`;
}

function syncElementPool(
  doc: EditorDOMDocumentLike,
  parent: EditorDOMElementLike,
  pool: EditorDOMElementLike[],
  needed: number,
  tag: string,
  dataRole: string,
): void {
  while (pool.length < needed) {
    const el = doc.createElement(tag);
    el.setAttribute("data-four-editor", dataRole);
    parent.appendChild(el);
    pool.push(el);
  }

  const maxRetained =
    needed === 0 ? 0 : needed + Math.min(LINE_POOL_SHRINK_SLACK, needed);
  while (pool.length > maxRetained) {
    const removed = pool.pop()!;
    removed.remove();
  }

  for (let i = needed; i < pool.length; i++) {
    pool[i].style.display = "none";
  }
}

/**
 * Pooled virtualized DOM host renderer for `@fourjs/ui` code editors.
 *
 * Mounts layered gutter, content, line, ruler, sticky-scroll, minimap,
 * overview-ruler, and accessible `<textarea>` input surfaces onto any
 * duck-typed {@link EditorDOMHost} and updates visible lines in place via
 * pooled DOM rows so scrolling 100k+ line files avoids per-frame DOM churn.
 */
export class EditorDOMRenderer implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #styleEl: EditorDOMElementLike | null;
  readonly #rootEl: EditorDOMElementLike;
  readonly #gutterLayer: EditorDOMElementLike;
  readonly #contentLayer: EditorDOMElementLike;
  readonly #rulersLayer: EditorDOMElementLike;
  readonly #linesLayer: EditorDOMElementLike;
  readonly #stickyLayer: EditorDOMElementLike;
  readonly #minimapLayer: EditorDOMElementLike;
  readonly #minimapSliderEl: EditorDOMElementLike;
  readonly #minimapStripsLayer: EditorDOMElementLike;
  readonly #overviewLayer: EditorDOMElementLike;
  readonly #inputEl: EditorDOMElementLike;

  readonly #linePool: PooledLineRow[] = [];
  readonly #rulerPool: EditorDOMElementLike[] = [];
  readonly #stickyPool: EditorDOMElementLike[] = [];
  readonly #minimapStripPool: EditorDOMElementLike[] = [];
  readonly #overviewMarkerPool: EditorDOMElementLike[] = [];

  #disposed = false;

  /**
   * Mounts the virtualized editor DOM layers inside `container`.
   */
  constructor(
    container: EditorDOMHost,
    options: EditorDOMRendererOptions = {},
  ) {
    const doc = options.document ?? container.ownerDocument ?? null;
    if (!doc) {
      throw new Error(
        "EditorDOMRenderer requires a document via options.document or container.ownerDocument",
      );
    }
    this.#doc = doc;

    if (options.injectStyles ?? true) {
      const styleEl = doc.createElement("style");
      styleEl.setAttribute("data-four-editor", "styles");
      styleEl.textContent = EDITOR_BASE_CSS;
      container.appendChild(styleEl);
      this.#styleEl = styleEl;
    } else {
      this.#styleEl = null;
    }

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor", "root");
    rootEl.setAttribute("role", "presentation");
    rootEl.className = "four-editor-root";
    this.#rootEl = rootEl;

    this.#gutterLayer = this.#createLayer("gutter", "four-editor-gutter");
    this.#contentLayer = this.#createLayer("content", "four-editor-content");
    this.#rulersLayer = this.#createLayer("rulers", "four-editor-rulers");
    this.#linesLayer = this.#createLayer("lines", "four-editor-lines");
    this.#stickyLayer = this.#createLayer("sticky", "four-editor-sticky");
    this.#stickyLayer.style.display = "none";

    this.#contentLayer.appendChild(this.#rulersLayer);
    this.#contentLayer.appendChild(this.#linesLayer);
    this.#contentLayer.appendChild(this.#stickyLayer);

    this.#minimapLayer = this.#createLayer("minimap", "four-editor-minimap");
    this.#minimapLayer.style.display = "none";
    this.#minimapSliderEl = this.#createLayer(
      "minimap-slider",
      "four-editor-minimap-slider",
    );
    this.#minimapStripsLayer = this.#createLayer(
      "minimap-strips",
      "four-editor-minimap-strips",
    );
    this.#minimapLayer.appendChild(this.#minimapStripsLayer);
    this.#minimapLayer.appendChild(this.#minimapSliderEl);

    this.#overviewLayer = this.#createLayer("overview", "four-editor-overview");
    this.#overviewLayer.style.display = "none";

    const inputEl = doc.createElement("textarea");
    inputEl.setAttribute("data-four-editor", "input");
    inputEl.className = "four-editor-input";
    inputEl.setAttribute("aria-label", options.ariaLabel ?? "Editor content");
    inputEl.setAttribute("aria-multiline", "true");
    inputEl.setAttribute("aria-roledescription", "editor");
    inputEl.setAttribute("autocomplete", "off");
    inputEl.setAttribute("autocorrect", "off");
    inputEl.setAttribute("autocapitalize", "off");
    inputEl.setAttribute("spellcheck", "false");
    inputEl.setAttribute("wrap", "off");
    inputEl.setAttribute("tabindex", "0");
    this.#inputEl = inputEl;

    rootEl.appendChild(this.#gutterLayer);
    rootEl.appendChild(this.#contentLayer);
    rootEl.appendChild(this.#minimapLayer);
    rootEl.appendChild(this.#overviewLayer);
    rootEl.appendChild(this.#inputEl);

    container.appendChild(rootEl);
  }

  /**
   * Applies CSS custom properties (for example `--four-editor-bg`) to the
   * mounted editor root element. No-op after {@link dispose}.
   */
  applyThemeVariables(vars: Readonly<Record<string, string>>): void {
    if (this.#disposed) return;
    const style = this.#rootEl.style;
    for (const [key, value] of Object.entries(vars)) {
      const prop = key.startsWith("--") ? key : `--${key}`;
      if (style.setProperty) {
        style.setProperty(prop, value);
      } else {
        style[prop] = value;
      }
    }
  }

  /**
   * Reconciles all DOM layers against `snapshot`, updating pooled line rows
   * in place and shrinking excess nodes when the visible slice contracts.
   * No-op after {@link dispose}.
   */
  render(snapshot: EditorViewSnapshot): void {
    if (this.#disposed) return;

    const { layout } = snapshot;
    this.#rootEl.style.width = px(layout.width);
    this.#rootEl.style.height = px(layout.height);

    const gutterWidth =
      layout.glyphMarginWidth +
      layout.lineNumbersWidth +
      layout.decorationsWidth;
    this.#gutterLayer.style.left = px(layout.glyphMarginLeft);
    this.#gutterLayer.style.width = px(gutterWidth);
    this.#gutterLayer.style.height = px(layout.height);

    this.#contentLayer.style.left = px(layout.contentLeft);
    this.#contentLayer.style.width = px(layout.contentWidth);
    this.#contentLayer.style.height = px(layout.height);

    const scrollTranslate = `translateX(${-snapshot.scrollLeft}px)`;
    this.#linesLayer.style.width = px(snapshot.scrollWidth);
    this.#linesLayer.style.transform = scrollTranslate;
    this.#rulersLayer.style.transform = scrollTranslate;

    this.#renderLines(snapshot.lines);
    this.#renderRulers(snapshot.rulers);
    this.#renderStickyLines(snapshot.stickyLines);
    this.#renderMinimap(snapshot);
    this.#renderOverviewMarkers(snapshot);
  }

  /**
   * Returns the root `[data-four-editor="root"]` element.
   */
  getRootElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /**
   * Returns the hidden accessible `<textarea data-four-editor="input">` element.
   */
  getInputElement(): EditorDOMElementLike {
    return this.#inputEl;
  }

  /**
   * Returns the number of currently retained pooled line rows.
   */
  getPooledLineCount(): number {
    return this.#linePool.length;
  }

  /**
   * Detaches the mounted root element and any injected stylesheet from the
   * host container and releases pooled row references. Idempotent.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#rootEl.remove();
    if (this.#styleEl !== null) {
      this.#styleEl.remove();
    }

    this.#linePool.length = 0;
    this.#rulerPool.length = 0;
    this.#stickyPool.length = 0;
    this.#minimapStripPool.length = 0;
    this.#overviewMarkerPool.length = 0;
  }

  #createLayer(dataRole: string, className: string): EditorDOMElementLike {
    const el = this.#doc.createElement("div");
    el.setAttribute("data-four-editor", dataRole);
    el.className = className;
    return el;
  }

  #createPooledLineRow(): PooledLineRow {
    const lineEl = this.#createLayer("line", "four-editor-line");
    const overlaysEl = this.#createLayer(
      "line-overlays",
      "four-editor-line-overlays",
    );
    const spansEl = this.#createLayer("line-spans", "four-editor-line-spans");
    lineEl.appendChild(overlaysEl);
    lineEl.appendChild(spansEl);
    this.#linesLayer.appendChild(lineEl);

    const gutterRowEl = this.#createLayer(
      "gutter-line",
      "four-editor-gutter-line",
    );
    const glyphEl = this.#doc.createElement("span");
    glyphEl.setAttribute("data-four-editor", "glyph");
    glyphEl.className = "four-editor-glyph";
    const lineNumEl = this.#doc.createElement("span");
    lineNumEl.setAttribute("data-four-editor", "line-number");
    lineNumEl.className = "four-editor-line-number";
    const foldEl = this.#doc.createElement("span");
    foldEl.setAttribute("data-four-editor", "fold");
    foldEl.className = "four-editor-fold";

    gutterRowEl.appendChild(glyphEl);
    gutterRowEl.appendChild(lineNumEl);
    gutterRowEl.appendChild(foldEl);
    this.#gutterLayer.appendChild(gutterRowEl);

    return {
      lineEl,
      overlaysEl,
      spansEl,
      gutterRowEl,
      glyphEl,
      lineNumEl,
      foldEl,
      spanPool: [],
      guidePool: [],
      whitespacePool: [],
      controlCharPool: [],
      selectionPool: [],
      cursorPool: [],
    };
  }

  #renderLines(lines: readonly RenderLineModel[]): void {
    const needed = lines.length;
    while (this.#linePool.length < needed) {
      this.#linePool.push(this.#createPooledLineRow());
    }

    const maxRetained =
      needed === 0 ? 0 : needed + Math.min(LINE_POOL_SHRINK_SLACK, needed);
    while (this.#linePool.length > maxRetained) {
      const removed = this.#linePool.pop()!;
      removed.lineEl.remove();
      removed.gutterRowEl.remove();
    }

    for (let i = 0; i < needed; i++) {
      this.#updatePooledLineRow(this.#linePool[i], lines[i]);
    }

    for (let i = needed; i < this.#linePool.length; i++) {
      const unused = this.#linePool[i];
      unused.lineEl.style.display = "none";
      unused.gutterRowEl.style.display = "none";
    }
  }

  #updatePooledLineRow(row: PooledLineRow, line: RenderLineModel): void {
    const topStr = px(line.topPx);
    const heightStr = px(line.heightPx);

    row.lineEl.style.display = "";
    row.lineEl.style.top = topStr;
    row.lineEl.style.height = heightStr;
    row.lineEl.style.paddingLeft = line.indentPx > 0 ? px(line.indentPx) : "";
    row.lineEl.setAttribute("data-view-line", String(line.viewLineNumber));
    row.lineEl.setAttribute("data-model-line", String(line.modelLineNumber));

    const lineClasses = ["four-editor-line"];
    if (line.highlightLine) {
      lineClasses.push("four-editor-line-active");
    }
    for (const cls of line.wholeLineClasses) {
      lineClasses.push(cls);
    }
    row.lineEl.className = lineClasses.join(" ");

    row.gutterRowEl.style.display = "";
    row.gutterRowEl.style.top = topStr;
    row.gutterRowEl.style.height = heightStr;
    const gutterClasses = ["four-editor-gutter-line"];
    if (line.highlightGutter) {
      gutterClasses.push("four-editor-gutter-active");
    }
    for (const cls of line.gutter.marginClasses) {
      gutterClasses.push(cls);
    }
    row.gutterRowEl.className = gutterClasses.join(" ");

    row.glyphEl.className =
      line.gutter.glyphClasses.length > 0
        ? `four-editor-glyph ${line.gutter.glyphClasses.join(" ")}`
        : "four-editor-glyph";
    row.lineNumEl.textContent = line.gutter.lineNumberText;

    const foldClasses = ["four-editor-fold"];
    for (const cls of line.gutter.lineDecorationClasses) {
      foldClasses.push(cls);
    }
    row.foldEl.className = foldClasses.join(" ");
    row.foldEl.setAttribute("data-fold-state", line.gutter.foldState);
    row.foldEl.textContent =
      line.gutter.foldState === "collapsed"
        ? "▸"
        : line.gutter.foldState === "expanded"
          ? "▾"
          : "";

    this.#renderRowSpans(row, line.spans);
    this.#renderRowGuides(row, line.indentGuides);
    this.#renderRowWhitespace(row, line.whitespace);
    this.#renderRowControlChars(row, line.controlChars);
    this.#renderRowSelections(row, line.selectionRects);
    this.#renderRowCursors(row, line.cursorRects);
  }

  #renderRowSpans(
    row: PooledLineRow,
    spans: readonly RenderInlineSpan[],
  ): void {
    syncElementPool(
      this.#doc,
      row.spansEl,
      row.spanPool,
      spans.length,
      "span",
      "span",
    );
    for (let i = 0; i < spans.length; i++) {
      const spanModel = spans[i];
      const el = row.spanPool[i];
      el.style.display = "";
      el.textContent = spanModel.text;
      el.className = spanModel.classNames.join(" ");
      el.style.color = spanModel.foreground ?? "";
      el.style.backgroundColor = spanModel.background ?? "";
      el.style.fontStyle = spanModel.fontStyle ?? "";
      if (spanModel.isInjected) {
        el.setAttribute("data-injected", "true");
      } else {
        el.removeAttribute("data-injected");
      }
    }
  }

  #renderRowGuides(row: PooledLineRow, guides: readonly IndentGuide[]): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.guidePool,
      guides.length,
      "div",
      "indent-guide",
    );
    for (let i = 0; i < guides.length; i++) {
      const guide = guides[i];
      const el = row.guidePool[i];
      el.style.display = "";
      el.style.left = px(guide.leftPx);
      el.className = guide.isActive
        ? "four-editor-indent-guide four-editor-indent-guide-active"
        : "four-editor-indent-guide";
    }
  }

  #renderRowWhitespace(
    row: PooledLineRow,
    markers: readonly WhitespaceMarker[],
  ): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.whitespacePool,
      markers.length,
      "span",
      "whitespace",
    );
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const el = row.whitespacePool[i];
      el.style.display = "";
      el.style.left = px(marker.leftPx);
      el.style.width = px(marker.widthPx);
      el.setAttribute("data-ws-kind", marker.kind);
      el.textContent = marker.kind === "tab" ? "→" : "·";
    }
  }

  #renderRowControlChars(
    row: PooledLineRow,
    markers: readonly ControlCharMarker[],
  ): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.controlCharPool,
      markers.length,
      "span",
      "control-char",
    );
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const el = row.controlCharPool[i];
      el.style.display = "";
      el.style.left = px(marker.leftPx);
      el.textContent = `\\x${marker.codePoint.toString(16).padStart(2, "0")}`;
    }
  }

  #renderRowSelections(
    row: PooledLineRow,
    rects: readonly SelectionRect[],
  ): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.selectionPool,
      rects.length,
      "div",
      "selection",
    );
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      const el = row.selectionPool[i];
      el.style.display = "";
      el.style.left = px(rect.leftPx);
      el.style.width = px(rect.widthPx);
      el.className = rect.isPrimary
        ? "four-editor-selection"
        : "four-editor-selection four-editor-selection-secondary";
    }
  }

  #renderRowCursors(row: PooledLineRow, rects: readonly CursorRect[]): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.cursorPool,
      rects.length,
      "div",
      "cursor",
    );
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      const el = row.cursorPool[i];
      el.style.display = "";
      el.style.left = px(rect.leftPx);
      el.style.width = px(rect.widthPx);
      el.style.height = px(rect.heightPx);
      el.setAttribute("data-cursor-style", rect.style);
      el.className = rect.isPrimary
        ? "four-editor-cursor"
        : "four-editor-cursor four-editor-cursor-secondary";
    }
  }

  #renderRulers(rulers: readonly RenderedRuler[]): void {
    syncElementPool(
      this.#doc,
      this.#rulersLayer,
      this.#rulerPool,
      rulers.length,
      "div",
      "ruler",
    );
    for (let i = 0; i < rulers.length; i++) {
      const ruler = rulers[i];
      const el = this.#rulerPool[i];
      el.style.display = "";
      el.style.left = px(ruler.leftPx);
      el.style.backgroundColor = ruler.color ?? "";
      el.setAttribute("data-ruler-column", String(ruler.column));
    }
  }

  #renderStickyLines(stickyLines: readonly StickyScrollLineModel[]): void {
    if (stickyLines.length === 0) {
      this.#stickyLayer.style.display = "none";
      syncElementPool(
        this.#doc,
        this.#stickyLayer,
        this.#stickyPool,
        0,
        "div",
        "sticky-line",
      );
      return;
    }

    this.#stickyLayer.style.display = "";
    syncElementPool(
      this.#doc,
      this.#stickyLayer,
      this.#stickyPool,
      stickyLines.length,
      "div",
      "sticky-line",
    );
    for (let i = 0; i < stickyLines.length; i++) {
      const sticky = stickyLines[i];
      const el = this.#stickyPool[i];
      el.style.display = "";
      el.style.top = px(sticky.topPx);
      el.setAttribute("data-model-line", String(sticky.modelLineNumber));
      el.setAttribute("data-line-number", sticky.lineNumberText);
      el.textContent = sticky.text;
    }
  }

  #renderMinimap(snapshot: EditorViewSnapshot): void {
    const slider = snapshot.minimapSlider;
    if (!slider.visible || snapshot.layout.minimapWidth <= 0) {
      this.#minimapLayer.style.display = "none";
      syncElementPool(
        this.#doc,
        this.#minimapStripsLayer,
        this.#minimapStripPool,
        0,
        "div",
        "minimap-strip",
      );
      return;
    }

    this.#minimapLayer.style.display = "";
    this.#minimapLayer.style.left = px(snapshot.layout.minimapLeft);
    this.#minimapLayer.style.width = px(snapshot.layout.minimapWidth);
    this.#minimapLayer.style.height = px(slider.minimapHeight);

    this.#minimapSliderEl.style.top = px(slider.sliderTop);
    this.#minimapSliderEl.style.height = px(slider.sliderHeight);

    const strips = snapshot.minimapStrips;
    syncElementPool(
      this.#doc,
      this.#minimapStripsLayer,
      this.#minimapStripPool,
      strips.length,
      "div",
      "minimap-strip",
    );
    for (let i = 0; i < strips.length; i++) {
      const strip = strips[i];
      const el = this.#minimapStripPool[i];
      el.style.display = "";
      el.style.top = px(strip.y);
      el.style.height = px(slider.lineHeightPx);
      el.setAttribute("data-line-number", String(strip.lineNumber));
      el.setAttribute("data-run-count", String(strip.runs.length));
      el.style.backgroundColor = strip.decorationColors[0] ?? "";
    }
  }

  #renderOverviewMarkers(snapshot: EditorViewSnapshot): void {
    const markers = snapshot.overviewMarkers;
    if (snapshot.layout.overviewRulerWidth <= 0 || markers.length === 0) {
      this.#overviewLayer.style.display = "none";
      syncElementPool(
        this.#doc,
        this.#overviewLayer,
        this.#overviewMarkerPool,
        0,
        "div",
        "overview-marker",
      );
      return;
    }

    this.#overviewLayer.style.display = "";
    this.#overviewLayer.style.left = px(snapshot.layout.overviewRulerLeft);
    this.#overviewLayer.style.width = px(snapshot.layout.overviewRulerWidth);
    this.#overviewLayer.style.height = px(snapshot.layout.height);

    syncElementPool(
      this.#doc,
      this.#overviewLayer,
      this.#overviewMarkerPool,
      markers.length,
      "div",
      "overview-marker",
    );
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const el = this.#overviewMarkerPool[i];
      el.style.display = "";
      el.style.top = px(marker.y);
      el.style.height = px(marker.height);
      el.style.backgroundColor = marker.color;
      el.setAttribute("data-lane", String(marker.lane));
    }
  }
}
