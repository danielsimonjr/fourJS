/**
 * Public layout types for {@link layoutText} (shared so shaped/support modules
 * do not type-import `text-layout.ts`).
 */

import type {
  ShapeQuery,
  ShapedRun,
  ShapingEngine,
  ShapingDirection,
} from "./shaping-types.js";

/** One styled UTF-16 range over `layoutText`'s `text`. */
export interface TextSpan {
  /** Inclusive UTF-16 index. Must be a grapheme-cluster boundary. */
  readonly start: number;
  /** Exclusive UTF-16 index. Must be a grapheme-cluster boundary. */
  readonly end: number;
  /** World units per line for glyphs in this span; inherits `TextLayoutOptions.size`. */
  readonly size?: number;
  /** Extra world units inserted after each glyph of this span (before the next glyph on the line). */
  readonly letterSpacing?: number;
  /**
   * World-unit offset added to this span's quad y. Positive is +Y (up, §7a).
   * Does not change line pitch or `TextLayout.height`.
   */
  readonly baselineShift?: number;
  /** Overrides `TextLayoutOptions.fontId` for shaping this slice. Requires a shaper. */
  readonly fontId?: string;
  /**
   * Overrides `TextLayoutOptions.fontIds` for this slice.
   * When set, `fontIds[0]` must equal this span's effective `fontId`
   * (`resolveShapeFontIds`). Requires a shaper.
   */
  readonly fontIds?: readonly string[];
  /**
   * Recorded on each non-blank quad as `TextQuad.color`.
   * Linear RGBA in 0…1. Layout does not tint atlas texels.
   */
  readonly color?: readonly [number, number, number, number];
}

/** Font slice passed through the span-cut channel. Not a public layout field. */
export interface SpanCut {
  readonly start: number;
  readonly end: number;
  readonly fontId?: string;
  readonly fontIds?: readonly string[];
}

/** One glyph's rectangle: where it goes, and what it samples. */
export interface TextQuad {
  /** Linear RGBA metadata supplied by the owning span. */
  readonly color?: TextSpan["color"];
  /** UTF-16 source index, present only when shaping was requested. */
  readonly cluster?: number;
  /** Left edge in world units. */
  readonly x0: number;
  /** **Bottom** edge in world units; below the baseline for a descender. */
  readonly y0: number;
  /** Right edge in world units. */
  readonly x1: number;
  /** **Top** edge in world units. */
  readonly y1: number;
  /** Left edge of the atlas cell, 0…1. */
  readonly u0: number;
  /** **Bottom** edge of the atlas cell, 0…1. */
  readonly v0: number;
  /** Right edge of the atlas cell, 0…1. */
  readonly u1: number;
  /** **Top** edge of the atlas cell, 0…1. */
  readonly v1: number;
}

/**
 * §56's horizontal alignment, as this tier ships it (R-28, 2026-08-13).
 *
 * Named from the *reading* direction and not from the axis, so `"left"` is the
 * side the pen starts on. A bidirectional tier gives the same three names a
 * `"start"`/`"end"` pair beside them; it does not change what these mean.
 */
export type TextAlign = "left" | "center" | "right";

/** Optional UAX #9 paragraph hook (provided by `@fourjs/text` consumers importing `bidi.js`). */
export type ParagraphBidiShape = (
  engine: ShapingEngine,
  query: ShapeQuery,
) => readonly ShapedRun[];

/** Arguments of {@link layoutText}. */
export interface TextLayoutOptions {
  /** Non-overlapping, grapheme-aligned UTF-16 ranges. Explicit direction shapes each slice independently, without cross-span kerning or ligatures. Automatic bidi keeps metric-only spans in one paragraph. */
  spans?: readonly TextSpan[] | undefined;
  shaper?: ShapingEngine;
  fontId?: string;
  /** Primary-first shaping fallback chain; `fontIds[0]` must match `fontId`. */
  fontIds?: readonly string[];
  script?: string;
  language?: string;
  direction?: ShapingDirection;
  /**
   * When `direction` is omitted, shaped layout calls this hook (or the
   * registered default) instead of a single `shape` pass. With neither hook
   * present the query is passed to `engine.shape` unchanged so engines that
   * guess direction keep the same input they had on main. HarfBuzz callers
   * import `shapeParagraphWithBidi` from `packages/text/src/bidi.js` (not
   * re-exported on the main barrel, to keep bitmap-only bundles small).
   */
  paragraphBidi?: ParagraphBidiShape;
  features?: Readonly<Record<string, number>>;
  /**
   * World units per line — the baseline-to-baseline distance of single-spaced
   * lines, and the height of one glyph cell. Must be finite and positive.
   */
  size: number;
  /**
   * Extra world units inserted **between** adjacent glyphs on a line; defaults
   * to `0`. Negative values tighten.
   */
  letterSpacing?: number;
  /**
   * Extra world units per word separator, including adjacent and trailing
   * spaces. Applies to spaces, tabs and Unicode space separators, including
   * no-break spaces. Does not create break opportunities. Defaults to zero.
   */
  wordSpacing?: number;
  /**
   * Position the block at y=0 by its first baseline (default), top,
   * center or bottom. The top is the first line's scaled ascent. Its
   * distance to the bottom is TextLayout.height including empty lines.
   * Ink offsets and baseline shifts may extend outside this box.
   */
  verticalAlign?: "baseline" | "top" | "center" | "bottom";
  /**
   * How each line sits within {@link TextLayout.width} — §56's "horizontal
   * alignment" (R-28, 2026-08-13). Defaults to `"left"`.
   */
  align?: TextAlign;
  /**
   * Maximum line width in world units. Omitted (or `Infinity`) leaves line
   * ends at explicit `\n` only.
   */
  wrapWidth?: number;
}

/** What {@link layoutText} produces. */
export interface TextLayout {
  /**
   * One quad per **drawn** glyph, in reading order, line by line.
   *
   * Blank glyphs — the space, and anything else a font marks
   * {@link BitmapGlyph.blank} — advance the pen but emit no quad.
   */
  readonly quads: readonly TextQuad[];
  /**
   * Width of the widest line in world units — the advance/pen extent, not the
   * ink bounding box — so {@link GlyphAtlas.leftBearing} does not change it
   * (`GlyphAtlas` from `glyph-atlas.ts`).
   */
  readonly width: number;
  /**
   * Total height in world units — sum of the largest size on each line (default size on empty lines). Baseline shifts do not affect height.
   */
  readonly height: number;
  /**
   * Number of lines: one more than the `\n` count, or `0` for the empty string.
   */
  readonly lineCount: number;
}
