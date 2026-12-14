/**
 * `layoutText` (§56 MVP tier) — a string plus a {@link GlyphAtlas} becomes a
 * list of textured quads in world units.
 *
 * This is pure arithmetic: no allocation of engine objects, no scene graph, no
 * renderer, no DOM, no measurement callback. Give it a string and it returns
 * where each glyph's rectangle goes and which part of the atlas it samples. A
 * caller turns those into geometry (`@fourjs/geometry`), a sprite batch
 * (`@fourjs/render`), or SVG rects — the layout never learns which.
 *
 * ## Coordinates (§7a)
 *
 * **Default origin is the first line's baseline at its left edge**, and **+Y is up**, in
 * 2D exactly as in 3D. So `y0 < y1` in every quad, ascenders have positive `y`,
 * descenders negative, and the second line's baseline is at `y = -size`.
 *
 * Baseline-relative rather than top-left-relative because the baseline is the
 * line that text actually sits on: mixing two fonts, or two sizes, or an icon
 * with a label, aligns on baselines. For a different origin set `verticalAlign`
 * to `"top"`, `"center"` or `"bottom"`. Alignment moves the entire block,
 * including leading and trailing empty lines, without changing its size.
 *
 * ```text
 *            ┌───────┬───────┬───────┐   y1 = +ascent · scale
 *            │  ###  │  #    │       │
 *            │ #   # │  #    │  ###  │
 *   baseline ├───────┼───────┼───────┤   y = 0  ← the origin's row
 *            │       │       │    #  │
 *            └───────┴───────┴───────┘   y0 = −descent · scale
 *            x=0     ↑ advance · scale
 * ```
 *
 * When {@link GlyphAtlas.leftBearing} is set (OpenType MSDF atlases with
 * negative LSB ink), each drawn quad's left edge is
 * `pen − leftBearing · scale`. {@link TextLayout.width}, wrap decisions, and
 * alignment all stay on the advance/pen walk, so hanging ink can sit left of
 * `x = 0`. Bitmap atlases omit the field and stay at the pen.
 *
 * ## `size` is world units per **line**, not per em
 *
 * `scale = size / atlas.lineHeight`, so `size` is the baseline-to-baseline
 * distance of single-spaced lines and the height of one glyph cell. Two
 * consequences, both intended: a uniform block of `n` lines is exactly `n · size` tall,
 * and `size` means the same thing whatever a font's internal pixel grid is — a
 * 6 × 12 face and a 16 × 32 face at `size: 0.5` produce text of the same
 * physical height. Quoting a font size in em would make the same number mean
 * different heights per face, which is precisely the CSS behaviour that forces
 * everyone to measure.
 *
 * ## Horizontal alignment (R-28, 2026-08-13)
 *
 * {@link TextLayoutOptions.align} shifts each line within the widest line's
 * extent: `"left"` (the default) leaves the pen where it was, `"center"` and
 * `"right"` translate a line by `(width − lineWidth) · f` with `f = 0.5` and
 * `f = 1`. It is applied *after* the pen walk, because a line's own width is not
 * known until the line ends — which is also why the previous note here said an
 * alignment is "computed from this function's output". That note was right about
 * the arithmetic and wrong about the home: doing it outside would require the
 * caller to re-derive per-line widths that this function has already discarded,
 * so every caller would rebuild the same table. The output *shape* is unchanged,
 * exactly as predicted.
 *
 * `"left"` is not merely the default, it is a distinct code path: the shift loop
 * does not run at all, so a layout that does not ask for alignment produces the
 * numbers it produced before this option existed, bit for bit.
 *
 * ## What this tier does not do (§56, staged)
 *
 * Line **breaking** wraps at UAX #14-lite opportunities when
 * {@link TextLayoutOptions.wrapWidth} is a finite positive measure; omitted,
 * only an explicit `\n` ends a line (bit-identical to the pre-wrapping walk).
 * With a shaper and omitted `direction`,
 * UAX #9 paragraph handling runs automatically (override via `paragraphBidi`).
 * Optional shaping, ligatures
 * and kerning use the RFC 0008 shaping seam; the default code-point walk stays
 * available without a shaper. Mixed sizes sum each line’s maximum size.
 */

import type { GlyphAtlas } from "./glyph-atlas.js";
import type {
  TextLayout,
  TextLayoutOptions,
  TextSpan,
} from "./text-layout-types.js";
import { layoutShaped } from "./text-layout-shaped.js";
import { normalizeTextSpans } from "./text-layout-support.js";

export type {
  ParagraphBidiShape,
  TextAlign,
  TextLayout,
  TextLayoutOptions,
  TextQuad,
  TextSpan,
} from "./text-layout-types.js";
export {
  applyAlignment,
  paragraphBidiHook,
  registerDefaultParagraphBidi,
  scaledLeftBearing,
} from "./text-layout-support.js";

/**
 * Lays `text` out against `atlas` (§56 MVP tier).
 *
 * ```ts
 * const atlas = buildGlyphAtlas();
 * const layout = layoutText("Motor\n42 C", atlas, { size: 0.5 });
 * layout.lineCount; // 2
 * layout.height;    // 1     — 2 lines × 0.5
 * layout.width;     // 1.25  — "Motor", 5 cells × 6 px × (0.5 / 12)
 * ```
 *
 * ## Character handling
 *
 * - Iteration is by **code point** (`for…of`), so an astral character is one
 *   character and not two lone surrogates.
 * - `\n` ends the line: the pen returns to `x = 0` and the baseline drops by
 *   the largest size on this line or the paragraph size on an empty line.
 * - `\r` is **skipped entirely**, drawing nothing and advancing nothing, so
 *   CRLF-terminated text lays out identically to LF-terminated text (decision,
 *   WP-3a.4). A lone `\r` as a line terminator — Mac OS 9 and earlier — is not
 *   honoured as a break.
 * - Every other character absent from the atlas, control characters and tabs
 *   included, draws the fallback box and advances one cell. Nothing is silently
 *   dropped: an unrepresentable character is visible, which is what makes a
 *   missing script or a stray control byte diagnosable (§56's "font fallback"
 *   at this tier).
 *
 * ## Determinism (§33) — **cross-platform tier** (stated 2026-08-13, R-28)
 *
 * Pure: same string, same atlas, same options → identical numbers, always. No
 * clock, no randomness, no measurement of the environment.
 *
 * The claim is stronger than "same runtime", and mechanically so: every
 * arithmetic operation here is one of IEEE-754's **exactly rounded** ones —
 * `+`, `−`, `×`, `÷` and `Math.max` — over doubles, with no `sqrt`, no
 * transcendental, no `Math.fround`, and no iteration over a hash order (the
 * atlas is consulted with `Map.get`, never walked). Two conforming engines
 * therefore produce bit-identical quads, which is the tier `@fourjs/geometry`'s
 * `triangulatePolygon` reached and `Path`'s arcs deliberately did not. An edit
 * that introduces a transcendental — a rotation, an italic shear, a
 * `Math.round` to whole texels — breaks this *stated tier*, not merely a number.
 */
export function layoutText(
  text: string,
  atlas: GlyphAtlas,
  options: TextLayoutOptions,
): TextLayout {
  const spans = options.spans?.length
    ? normalizeTextSpans(text, options.spans)
    : undefined;
  return layout(text, atlas, options, spans);
}

/**
 * Layout for single-style labels. Equivalent to layoutText without spans,
 * keeping grapheme segmentation and style validation out of plain UI builds.
 * Font fallback and paragraph shaping remain available.
 */
export function layoutPlainText(
  text: string,
  atlas: GlyphAtlas,
  options: Omit<TextLayoutOptions, "spans"> & { spans?: never },
): TextLayout {
  if (options.spans !== undefined)
    throw new RangeError("Use layoutText for spans");
  return layout(text, atlas, options);
}

function layout(
  text: string,
  atlas: GlyphAtlas,
  options: TextLayoutOptions,
  spans?: readonly TextSpan[],
): TextLayout {
  const { size, letterSpacing = 0, wrapWidth } = options;
  if (!Number.isFinite(size) || size <= 0) throw new RangeError("invalid size");
  if (!Number.isFinite(letterSpacing))
    throw new RangeError("invalid letterSpacing");
  if (
    wrapWidth !== undefined &&
    (!(wrapWidth > 0) || typeof wrapWidth !== "number")
  )
    throw new RangeError("wrapWidth must be a positive finite measure");
  if (options.shaper && !options.fontId)
    throw new RangeError("fontId is required with a shaper");
  if (!Number.isFinite(options.wordSpacing ?? 0))
    throw new RangeError("invalid wordSpacing");
  if (
    options.verticalAlign !== undefined &&
    !["baseline", "top", "center", "bottom"].includes(options.verticalAlign)
  )
    throw new RangeError("invalid verticalAlign");
  return layoutShaped(
    text,
    atlas,
    options,
    letterSpacing,
    wrapWidth === Infinity ? undefined : wrapWidth,
    spans,
  );
}
