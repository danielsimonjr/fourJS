/**
 * Shared helpers for bitmap and shaped {@link layoutText} (no import cycle).
 */
import type { GlyphAtlas } from "./glyph-atlas.js";
import type { ParagraphBidiShape, TextAlign } from "./text-layout-types.js";

let registeredParagraphBidi: ParagraphBidiShape | undefined;

/** Paragraph bidi hook read by the shaped layout module. */
export function paragraphBidiHook(): ParagraphBidiShape | undefined {
  return registeredParagraphBidi;
}

/**
 * Installs the default UAX #9 hook for shaped layout (`@fourjs/text/harfbuzz`
 * calls this on load so bitmap-only bundles stay free of `bidi-classes`).
 */
export function registerDefaultParagraphBidi(
  shape: ParagraphBidiShape | undefined,
): ParagraphBidiShape | undefined {
  const previous = registeredParagraphBidi;
  registeredParagraphBidi = shape;
  return previous;
}

/**
 * Texels of negative LSB ink left of the pen, in world units (shared with shaped
 * layout).
 */
export function scaledLeftBearing(atlas: GlyphAtlas, scale: number): number {
  return (atlas.leftBearing ?? 0) * scale;
}

/** Shifts each line's quads for `"center"` / `"right"` after the pen walk. */
export function applyAlignment(
  quads: { x0: number; x1: number }[],
  lineStarts: readonly number[],
  lineWidths: readonly number[],
  width: number,
  align: TextAlign,
): void {
  if (align === "left") {
    return;
  }
  const factor = align === "center" ? 0.5 : 1;
  for (let line = 0; line < lineWidths.length; line += 1) {
    const offset = (width - lineWidths[line]) * factor;
    if (offset === 0) {
      continue;
    }
    const end =
      line + 1 < lineStarts.length ? lineStarts[line + 1] : quads.length;
    for (let i = lineStarts[line]; i < end; i += 1) {
      const quad = quads[i];
      quad.x0 += offset;
      quad.x1 += offset;
    }
  }
}

import type { SpanCut, TextSpan } from "./text-layout-types.js";
import type { ShapeQuery } from "./shaping-types.js";
import { graphemeClusterBounds } from "./grapheme-cluster.js";

const cuts = new WeakMap<ShapeQuery, readonly SpanCut[]>();
/** Scope font slices to one synchronous paragraph shaping call. */
export function bindShapeSpanCuts(
  query: ShapeQuery,
  spans?: readonly SpanCut[],
): void {
  if (spans) cuts.set(query, spans);
  else cuts.delete(query);
}
/** Retrieve the paragraph-local slices for the registered bidi hook. */
export function readShapeSpanCuts(
  query: ShapeQuery,
): readonly SpanCut[] | undefined {
  return cuts.get(query);
}

/** Validate once, then cover gaps so even visual-order glyphs can resolve their style by cluster. */
export function normalizeTextSpans(
  text: string,
  spans: readonly TextSpan[] = [],
): readonly TextSpan[] {
  const result: TextSpan[] = [];
  let cursor = 0;
  const boundaries = new Set([
    0,
    ...(spans.length ? graphemeClusterBounds(text).map((g) => g.end) : []),
  ]);
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const {
      start,
      end,
      size = 1,
      letterSpacing = 0,
      baselineShift = 0,
      color,
    } = span;
    // Boundary membership below also requires finite integer UTF-16 offsets.
    if (start < cursor || end <= start || end > text.length)
      throw new RangeError("invalid span");
    if (!boundaries.has(start) || !boundaries.has(end))
      throw new RangeError("invalid grapheme boundary");
    if (
      !(size > 0) ||
      ![size, letterSpacing, baselineShift].every(Number.isFinite) ||
      (color &&
        (color.length !== 4 ||
          !Array.from(color).every(
            (v) => Number.isFinite(v) && v >= 0 && v <= 1,
          )))
    )
      throw new RangeError("invalid span");
    if (start > cursor)
      result.push(Object.freeze({ start: cursor, end: start }));
    result.push(
      Object.freeze({
        ...span,
        ...(color && { color: Object.freeze([...color] as const) }),
      }),
    );
    cursor = end;
  }
  if (cursor < text.length)
    result.push(Object.freeze({ start: cursor, end: text.length }));
  return Object.freeze(result);
}

/** Find the range owning an absolute source cluster in a normalized cover. */
export function spanIndexForUtf16(
  spans: readonly TextSpan[],
  index: number,
): number {
  let lo = 0,
    hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (index < spans[mid].start) hi = mid;
    else if (index >= spans[mid].end) lo = mid + 1;
    else return mid;
  }
  throw new RangeError("invalid span");
}
