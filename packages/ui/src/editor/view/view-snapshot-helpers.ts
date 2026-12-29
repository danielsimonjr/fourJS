/**
 * Headless view-line render model types and per-line inline span, whitespace,
 * control character, indentation guide, cursor geometry, and decoration
 * bucketing helpers for {@link buildEditorViewSnapshot}.
 *
 * Original native TypeScript implementation for fourJS.
 */

import type {
  ComputedEditorOptions,
  CursorStyle,
} from "../interaction/options-types.js";
import type {
  IModelDecoration,
  InjectedTextOptions,
} from "../model/decorations.js";
import type { Selection } from "../model/primitives.js";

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

/** Appends a non-empty string to `target` if not already present. */
export function pushUnique(
  target: string[],
  value: string | null | undefined,
): void {
  if (!value || value.length === 0) return;
  if (!target.includes(value)) {
    target.push(value);
  }
}

/** Computes the visual leading indentation column width of `line`. */
export function computeLeadingIndentCols(
  line: string,
  tabSize: number,
): number {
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
export function buildSegmentVisualCols(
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

/**
 * Splits a view-line segment into merged inline token, decoration, and
 * injected-text spans.
 */
export function buildInlineSpans(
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

/**
 * Computes visible space and tab markers on a view-line segment according to
 * `renderWhitespace` mode.
 */
export function computeWhitespaceMarkers(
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

/**
 * Computes non-printable ASCII control character markers on a view-line
 * segment when `renderControlCharacters` is enabled.
 */
export function computeControlCharMarkers(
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

/**
 * Computes vertical indentation guides for the first segment of a view line.
 */
export function computeIndentGuides(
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

/**
 * Resolves caret rectangle width and height for the configured cursor style.
 */
export function computeCursorGeometry(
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

/**
 * Buckets active decorations into per-line arrays for the visible model lines.
 */
export function bucketDecorationsByVisibleModelLine(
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
