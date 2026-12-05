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
