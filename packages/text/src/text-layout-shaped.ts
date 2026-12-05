/**
 * Shaped {@link layoutText} implementation — kept off the default `@fourjs/text`
 * barrel so bitmap-only bundles (for example `examples/ui-demo`) do not pay for
 * HarfBuzz atlas lookup or multi-font fallback. Register via
 * `@fourjs/text/shaped-layout` or load `@fourjs/text/harfbuzz`.
 * Constructing {@link IdentityShapingEngine} also registers this path, so
 * `layoutText` with the default-barrel identity shaper needs no extra import.
 */

import type { ShapeQuery, ShapingDirection } from "./shaping-types.js";
import type { GlyphAtlas, GlyphAtlasEntry } from "./glyph-atlas.js";
import {
  applyAlignment,
  paragraphBidiHook,
  scaledLeftBearing,
  type TextLayout,
  type TextLayoutOptions,
} from "./text-layout.js";
import {
  canBreakAfter,
  canBreakBefore,
  wrapToWidth,
  type Wrappable,
} from "./line-break.js";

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

interface ShapedWrapItem extends Wrappable {
  readonly glyph: {
    readonly glyphId: number;
    readonly cluster: number;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly fontId?: string;
  };
  readonly direction: ShapingDirection;
}

/** Shapes each explicit paragraph, then wraps when `wrapWidth` is set. */
export function layoutShaped(
  text: string,
  atlas: GlyphAtlas,
  options: TextLayoutOptions,
  spacing: number,
  wrapWidth: number | undefined,
): TextLayout {
  if (!text)
    return Object.freeze({
      quads: Object.freeze([]),
      width: 0,
      height: 0,
      lineCount: 0,
    });
  const size = options.size,
    scale = size / atlas.lineHeight,
    bearing = scaledLeftBearing(atlas, scale);
  const identity = options.shaper?.name === "fourJS:identity";
  const multiFont = options.fontIds !== undefined && options.fontIds.length > 1;
  const entryFor = (glyphId: number, shapeFontId?: string): GlyphAtlasEntry => {
    if (identity) {
      return atlas.glyphs.get(String.fromCodePoint(glyphId)) ?? atlas.fallback;
    }
    if (!shapeFontId) {
      return atlas.glyphsById?.get(glyphId) ?? atlas.fallback;
    }
    const perFont = atlas.glyphsByFontId?.get(shapeFontId)?.get(glyphId);
    if (perFont) return perFont;
    const byId = atlas.glyphsById?.get(glyphId);
    if (
      byId &&
      (shapeFontId === options.fontId ||
        !atlas.glyphsByFontId?.has(shapeFontId))
    ) {
      return byId;
    }
    return atlas.fallback;
  };
  const quads: (MutableTextQuad & { cluster: number })[] = [];
  const paragraphs = text.split("\n"),
    widths: number[] = [],
    starts: number[] = [];
  let source = 0,
    baseline = 0,
    width = 0,
    lineCount = 0;
  const paragraphBidi = options.paragraphBidi ?? paragraphBidiHook();

  const emitLine = (glyphs: readonly ShapedWrapItem[]): void => {
    starts.push(quads.length);
    let pen = 0,
      count = 0;
    let i = 0;
    while (i < glyphs.length) {
      const direction = glyphs[i].direction;
      let end = i + 1;
      while (end < glyphs.length && glyphs[end].direction === direction) {
        end += 1;
      }
      const run = glyphs.slice(i, end);
      let runWidth = 0;
      for (let r = 0; r < run.length; r += 1) {
        if (r) runWidth += spacing;
        runWidth += run[r].advance;
      }
      if (run.length && count) pen += spacing;
      let cursor = direction === "rtl" ? pen + runWidth : pen;
      for (let r = 0; r < run.length; r += 1) {
        const item = run[r];
        const g = item.glyph;
        const entry = entryFor(g.glyphId, multiFont ? g.fontId : undefined);
        if (direction === "rtl") {
          if (r) cursor -= spacing;
          cursor -= item.advance;
        } else if (r) cursor += spacing;
        const x = g.offsetX === 0 ? cursor : cursor + (g.offsetX * size) / 1000;
        const y =
          g.offsetY === 0 ? baseline : baseline + (g.offsetY * size) / 1000;
        if (!entry.blank) {
          const x0 = x - bearing;
          quads.push({
            x0,
            x1: x0 + (identity ? atlas.cellWidth : entry.width) * scale,
            y0: y - atlas.descent * scale,
            y1: y + atlas.ascent * scale,
            u0: entry.u0,
            v0: entry.v0,
            u1: entry.u1,
            v1: entry.v1,
            cluster: source + g.cluster,
          });
        }
        if (direction !== "rtl") cursor += item.advance;
      }
      pen = direction === "rtl" ? pen + runWidth : cursor;
      count += run.length;
      i = end;
    }
    widths.push(pen);
    width = Math.max(width, pen);
    lineCount += 1;
    baseline -= size;
  };

  for (const paragraph of paragraphs) {
    const query: ShapeQuery = {
      text: paragraph,
      fontId: options.fontId!,
      ...(multiFont ? { fontIds: options.fontIds } : {}),
      script: options.script,
      language: options.language,
      direction: options.direction,
      features: options.features,
    };
    const runs =
      options.direction !== undefined
        ? options.shaper!.shape(query)
        : (paragraphBidi ?? ((engine, q) => engine.shape(q)))(
            options.shaper!,
            query,
          );
    const items: ShapedWrapItem[] = [];
    for (const run of runs) {
      const glyphs = run.glyphs.filter((g) => paragraph[g.cluster] !== "\r");
      for (const g of glyphs) {
        const codePoint = paragraph.codePointAt(g.cluster) ?? 0;
        items.push({
          advance: identity
            ? entryFor(g.glyphId, multiFont ? g.fontId : undefined).advance *
              scale
            : (g.advanceX * size) / 1000,
          breakAfter: canBreakAfter(codePoint),
          breakBefore: canBreakBefore(codePoint),
          glyph: g,
          direction: run.direction,
        });
      }
    }
    const wrapped =
      wrapWidth === undefined
        ? items.length === 0
          ? [[]]
          : [items]
        : items.length === 0
          ? [[]]
          : wrapToWidth(items, wrapWidth, spacing);
    for (const line of wrapped) {
      emitLine(line);
    }
    source += paragraph.length + 1;
  }
  applyAlignment(quads, starts, widths, width, options.align ?? "left");
  return Object.freeze({
    quads: Object.freeze(quads.map((q) => Object.freeze(q))),
    width,
    height: lineCount * size,
    lineCount,
  });
}
