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
 * **Origin is the first line's baseline at its left edge**, and **+Y is up**, in
 * 2D exactly as in 3D. So `y0 < y1` in every quad, ascenders have positive `y`,
 * descenders negative, and the second line's baseline is at `y = -size`.
 *
 * Baseline-relative rather than top-left-relative because the baseline is the
 * line that text actually sits on: mixing two fonts, or two sizes, or an icon
 * with a label, aligns on baselines and on nothing else. A caller who wants
 * top-left origin subtracts `ascent`, which is on the atlas; a caller who wants
 * the text centred uses the returned `width`/`height`.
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
 * consequences, both intended: a block of `n` lines is exactly `n · size` tall,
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
 * **Vertical** alignment, word spacing, rich-text spans, text on
 * paths and bidirectional reordering: with a shaper and omitted `direction`,
 * UAX #9 paragraph handling runs automatically (override via `paragraphBidi`).
 * Optional shaping, ligatures
 * and kerning use the RFC 0008 shaping seam; the default code-point walk stays
 * unchanged when wrapping is not asked for.
 */

import type {
  ShapeQuery,
  ShapedRun,
  ShapingEngine,
  ShapingDirection,
} from "./shaping-types.js";
import type { GlyphAtlas, GlyphAtlasEntry } from "./glyph-atlas.js";
import type {
  TextLayout,
  TextLayoutOptions,
  TextQuad,
} from "./text-layout-types.js";
import {
  canBreakAfter,
  canBreakBefore,
  wrapToWidth,
  type Wrappable,
} from "./line-break.js";
import { layoutShaped } from "./text-layout-shaped.js";
import {
  applyAlignment,
  paragraphBidiHook,
  registerDefaultParagraphBidi,
  scaledLeftBearing,
} from "./text-layout-support.js";

export type {
  ParagraphBidiShape,
  TextAlign,
  TextLayout,
  TextLayoutOptions,
  TextQuad,
} from "./text-layout-types.js";

export {
  applyAlignment,
  paragraphBidiHook,
  registerDefaultParagraphBidi,
  scaledLeftBearing,
};

/**
 * A quad while {@link layoutText} is still deciding where it goes.
 *
 * Alignment shifts a line only once the line has ended, so the quads are built
 * mutable and frozen in one pass at the end — the same objects the caller
 * receives, and the same numbers the pre-R-28 code froze at push time.
 */
interface MutableTextQuad {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

function pushIdentityGlyphQuad(
  quads: MutableTextQuad[],
  penX: number,
  bearing: number,
  baselineY: number,
  bottom: number,
  cellWidth: number,
  top: number,
  entry: GlyphAtlasEntry,
): void {
  const x0 = penX - bearing;
  quads.push({
    x0,
    y0: baselineY - bottom,
    x1: x0 + cellWidth,
    y1: baselineY + top,
    u0: entry.u0,
    v0: entry.v0,
    u1: entry.u1,
    v1: entry.v1,
  });
}

/** Validates one numeric option (§85). */
function requireFinite(name: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `layoutText: ${name} must be finite; got ${String(value)} ` +
        "(§85: NaN and infinite values).",
    );
  }
  return value;
}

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
 *   `size` (leading is exactly one line — see {@link TextLayoutOptions.size}).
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
  const size = requireFinite("size", options.size);
  if (size <= 0) {
    throw new RangeError(
      `layoutText: size must be a positive number of world units per line; ` +
        `got ${String(size)} (§85).`,
    );
  }
  const letterSpacing = requireFinite(
    "letterSpacing",
    options.letterSpacing ?? 0,
  );
  const wrapWidth = resolveWrapWidth(options.wrapWidth);

  if (options.shaper) {
    if (!options.fontId)
      throw new RangeError("fontId is required with a shaper");
    return layoutShaped(text, atlas, options, letterSpacing, wrapWidth);
  }

  if (wrapWidth !== undefined) {
    return layoutIdentityWrapped(
      text,
      atlas,
      options,
      letterSpacing,
      wrapWidth,
    );
  }

  const align = options.align ?? "left";

  const quads: MutableTextQuad[] = [];
  if (text === "") {
    return Object.freeze<TextLayout>({
      quads: Object.freeze(quads as TextQuad[]),
      width: 0,
      height: 0,
      lineCount: 0,
    });
  }

  // Font pixels → world units. `lineHeight` rather than `cellHeight` because
  // `size` is defined as the baseline-to-baseline distance; the two are equal
  // for the built-in face and the distinction matters for a face with built-in
  // line gap.
  const scale = size / atlas.lineHeight;
  const top = atlas.ascent * scale;
  const bottom = atlas.descent * scale;
  const cellWidth = atlas.cellWidth * scale;
  const bearing = scaledLeftBearing(atlas, scale);

  let penX = 0;
  let baselineY = 0;
  let lineCount = 1;
  let glyphsOnLine = 0;
  let width = 0;

  // Alignment's two bookkeeping arrays: where each line's quads start, and how
  // wide each line turned out. Both are filled on the same walk that emits the
  // quads, because a line's width is only known when the line ends and the
  // alternative — handing the caller the quads and asking it to re-derive the
  // widths — makes every caller rebuild this table (see the module header).
  const lineStarts: number[] = [0];
  const lineWidths: number[] = [];

  for (const char of text) {
    if (char === "\r") {
      continue;
    }
    if (char === "\n") {
      width = Math.max(width, penX);
      lineWidths.push(penX);
      lineStarts.push(quads.length);
      penX = 0;
      baselineY -= size;
      lineCount += 1;
      glyphsOnLine = 0;
      continue;
    }

    if (glyphsOnLine > 0) {
      penX += letterSpacing;
    }
    glyphsOnLine += 1;

    const entry: GlyphAtlasEntry = atlas.glyphs.get(char) ?? atlas.fallback;
    if (!entry.blank) {
      pushIdentityGlyphQuad(
        quads,
        penX,
        bearing,
        baselineY,
        bottom,
        cellWidth,
        top,
        entry,
      );
    }
    penX += entry.advance * scale;
  }

  width = Math.max(width, penX);
  lineWidths.push(penX);

  applyAlignment(quads, lineStarts, lineWidths, width, align);

  for (const quad of quads) {
    Object.freeze(quad);
  }

  return Object.freeze<TextLayout>({
    quads: Object.freeze(quads as TextQuad[]),
    width,
    height: lineCount * size,
    lineCount,
  });
}

/** `undefined` means no wrap (the bit-identical path). */
function resolveWrapWidth(value: number | undefined): number | undefined {
  if (value === undefined || value === Number.POSITIVE_INFINITY) {
    return undefined;
  }
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(
      `layoutText: wrapWidth must be a positive finite measure, or omitted; ` +
        `got ${String(value)} (§85).`,
    );
  }
  return value;
}

interface IdentityWrapItem extends Wrappable {
  readonly entry: GlyphAtlasEntry;
}

function layoutIdentityWrapped(
  text: string,
  atlas: GlyphAtlas,
  options: TextLayoutOptions,
  letterSpacing: number,
  wrapWidth: number,
): TextLayout {
  if (text === "") {
    return Object.freeze<TextLayout>({
      quads: Object.freeze([]),
      width: 0,
      height: 0,
      lineCount: 0,
    });
  }
  const size = options.size;
  const scale = size / atlas.lineHeight;
  const top = atlas.ascent * scale;
  const bottom = atlas.descent * scale;
  const cellWidth = atlas.cellWidth * scale;
  const bearing = scaledLeftBearing(atlas, scale);
  const paragraphs = text.split("\n");
  const quads: MutableTextQuad[] = [];
  const lineStarts: number[] = [];
  const lineWidths: number[] = [];
  let width = 0;
  let lineCount = 0;
  let baselineY = 0;

  for (let p = 0; p < paragraphs.length; p += 1) {
    const paragraph = paragraphs[p];
    const items: IdentityWrapItem[] = [];
    for (const char of paragraph) {
      if (char === "\r") {
        continue;
      }
      const codePoint = char.codePointAt(0)!;
      const entry: GlyphAtlasEntry = atlas.glyphs.get(char) ?? atlas.fallback;
      items.push({
        advance: entry.advance * scale,
        breakAfter: canBreakAfter(codePoint),
        breakBefore: canBreakBefore(codePoint),
        entry,
      });
    }
    const wrapped =
      items.length === 0 ? [[]] : wrapToWidth(items, wrapWidth, letterSpacing);
    for (const line of wrapped) {
      lineStarts.push(quads.length);
      let penX = 0;
      for (let i = 0; i < line.length; i += 1) {
        if (i > 0) {
          penX += letterSpacing;
        }
        const item = line[i];
        if (!item.entry.blank) {
          pushIdentityGlyphQuad(
            quads,
            penX,
            bearing,
            baselineY,
            bottom,
            cellWidth,
            top,
            item.entry,
          );
        }
        penX += item.advance;
      }
      lineWidths.push(penX);
      width = Math.max(width, penX);
      lineCount += 1;
      baselineY -= size;
    }
  }

  applyAlignment(quads, lineStarts, lineWidths, width, options.align ?? "left");
  for (const quad of quads) {
    Object.freeze(quad);
  }
  return Object.freeze<TextLayout>({
    quads: Object.freeze(quads as TextQuad[]),
    width,
    height: lineCount * size,
    lineCount,
  });
}
