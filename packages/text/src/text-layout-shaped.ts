/**
 * Shaped {@link layoutText} implementation. Imported from `text-layout.ts` so
 * any public ShapingEngine works from `@fourjs/text` with no extra import.
 */

import type {
  ShapeQuery,
  ShapingDirection,
  ShapedGlyph,
  ShapedRun,
} from "./shaping-types.js";
import type { GlyphAtlas, GlyphAtlasEntry } from "./glyph-atlas.js";
import type {
  TextLayout,
  TextLayoutOptions,
  TextSpan,
  SpanCut,
} from "./text-layout-types.js";
import {
  applyAlignment,
  bindShapeSpanCuts,
  spanIndexForUtf16,
  paragraphBidiHook,
  scaledLeftBearing,
} from "./text-layout-support.js";
import {
  isBreakingSpace,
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
  readonly entry: GlyphAtlasEntry;
  readonly glyph?: ShapedGlyph;
  readonly size: number;
  readonly style?: TextSpan;
  readonly trailingSpacing: number;
  readonly direction: ShapingDirection;
}

/** Shapes each explicit paragraph, then wraps when `wrapWidth` is set. */
export function layoutShaped(
  text: string,
  atlas: GlyphAtlas,
  options: TextLayoutOptions,
  spacing: number,
  wrapWidth: number | undefined,
  spans?: readonly TextSpan[],
): TextLayout {
  const identity = !options.shaper || options.shaper.name === "fourJS:identity";
  const fontOverrides = spans?.some(
    (s) => s.fontId !== undefined || s.fontIds !== undefined,
  );
  if (fontOverrides && !options.shaper)
    throw new RangeError("layoutText: span font overrides require a shaper");
  const multiFont = (options.fontIds?.length ?? 0) > 1;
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
  const quads: MutableTextQuad[] = [];
  const paragraphs = text ? text.split("\n") : [],
    widths: number[] = [],
    starts: number[] = [];
  let source = 0,
    baseline = 0,
    width = 0,
    firstPitch = options.size,
    mixedSize = false;
  const paragraphBidi = options.paragraphBidi ?? paragraphBidiHook();

  const emitLine = (glyphs: readonly ShapedWrapItem[]): void => {
    starts.push(quads.length);
    let pen = 0,
      pitch = 0;
    let i = 0;
    while (i < glyphs.length) {
      const direction = glyphs[i].direction;
      let end = i + 1;
      while (end < glyphs.length && glyphs[end].direction === direction) {
        end += 1;
      }
      const rtl = direction === "rtl";
      let runWidth = 0;
      if (rtl)
        for (let r = i; r < end; r++) {
          if (r > i) runWidth += glyphs[r - 1].trailingSpacing;
          runWidth += glyphs[r].advance;
        }
      if (i) pen += glyphs[i - 1].trailingSpacing;
      pen += runWidth;
      let cursor = pen;
      for (let r = i; r < end; r++) {
        const item = glyphs[r];
        const g = item.glyph;
        const { entry, size, style } = item;
        pitch = Math.max(pitch, size);
        const scale = size / atlas.lineHeight;
        if (r > i) cursor += (rtl ? -1 : 1) * glyphs[r - 1].trailingSpacing;
        if (rtl) cursor -= item.advance;
        const x = cursor + ((g?.offsetX ?? 0) * size) / 1000;
        const y =
          baseline +
          (style?.baselineShift ?? 0) +
          ((g?.offsetY ?? 0) * size) / 1000;
        if (!entry.blank) {
          const x0 = x - scaledLeftBearing(atlas, scale);
          quads.push({
            x0,
            x1: x0 + (identity ? atlas.cellWidth : entry.width) * scale,
            y0: y - atlas.descent * scale,
            y1: y + atlas.ascent * scale,
            u0: entry.u0,
            v0: entry.v0,
            u1: entry.u1,
            v1: entry.v1,
            ...(g && { cluster: source + g.cluster }),
            ...(style?.color && { color: style.color }),
          });
        }
        if (!rtl) cursor += item.advance;
      }
      if (!rtl) pen = cursor;

      i = end;
    }
    if (!widths.length) firstPitch = pitch || options.size;
    widths.push(pen);
    width = Math.max(width, pen);
    if (pitch && pitch !== options.size) mixedSize = true;
    baseline -= pitch || options.size;
  };

  for (const paragraph of paragraphs) {
    const items: ShapedWrapItem[] = [];
    function append(
      cluster: number,
      direction: ShapingDirection,
      glyph?: ShapedGlyph,
    ) {
      const cp = paragraph.codePointAt(cluster) ?? 0;
      if (cp === 13) return;
      const style = spans?.[spanIndexForUtf16(spans, source + cluster)];
      const size = style?.size ?? options.size;
      const entry = entryFor(
        glyph?.glyphId ?? cp,
        fontOverrides
          ? (glyph?.fontId ?? style?.fontId ?? options.fontId)
          : multiFont
            ? glyph?.fontId
            : undefined,
      );
      // Space expansion affects advance and wrapping, independently of
      // letter gaps. Non-breaking spaces retain their original break class.
      const wordGap =
        (isBreakingSpace(cp) || cp === 0xa0 || cp === 0x202f) &&
        items.at(-1)?.glyph?.cluster !== cluster
          ? (options.wordSpacing ?? 0)
          : 0;
      items.push({
        entry,
        style,
        size,
        glyph,
        direction,
        trailingSpacing: style?.letterSpacing ?? spacing,
        advance:
          wordGap +
          (identity
            ? entry.advance * (size / atlas.lineHeight)
            : (glyph!.advanceX * size) / 1000),
        breakAfter: canBreakAfter(cp),
        breakBefore: canBreakBefore(cp),
      });
    }
    const engine = options.shaper;
    if (!engine) {
      let index = 0;
      for (const char of paragraph) {
        append(index, "ltr");
        index += char.length;
      }
    } else {
      const query: ShapeQuery = {
        text: paragraph,
        fontId: options.fontId!,
        ...(multiFont ? { fontIds: options.fontIds } : {}),
        script: options.script,
        language: options.language,
        direction: options.direction,
        features: options.features,
      };
      const explicit = options.direction !== undefined;
      let runs: readonly ShapedRun[];
      if (spans && (explicit || fontOverrides)) {
        const cuts: SpanCut[] = [];
        for (
          let i = spanIndexForUtf16(spans, Math.min(source, text.length - 1));
          i < spans.length;
          i++
        ) {
          const s = spans[i];
          if (s.start >= source + paragraph.length) break;
          const fontId = s.fontId ?? query.fontId;
          const fontIds =
            s.fontIds ?? (s.fontId === undefined ? query.fontIds : undefined);
          if (!fontId || (fontIds?.length && fontIds[0] !== fontId))
            throw new RangeError("invalid span");
          cuts.push({
            start: Math.max(0, s.start - source),
            end: Math.min(paragraph.length, s.end - source),
            fontId,
            fontIds,
          });
        }
        if (explicit) {
          runs = cuts.flatMap(({ start, end, fontId, fontIds }) =>
            engine
              .shape({
                ...query,
                text: paragraph.slice(start, end),
                fontId: fontId!,
                fontIds,
              })
              .map((run) => ({
                ...run,
                glyphs: run.glyphs.map((g) => ({
                  ...g,
                  cluster: start + g.cluster,
                })),
              })),
          );
        } else {
          if (
            !paragraphBidi ||
            !("spanAware" in paragraphBidi) ||
            paragraphBidi.spanAware !== true
          )
            throw new RangeError(
              "layoutText: span font overrides require shapeParagraphWithBidi or an explicit direction",
            );
          bindShapeSpanCuts(query, cuts);
          try {
            runs = paragraphBidi(engine, query);
          } finally {
            bindShapeSpanCuts(query);
          }
        }
      } else
        runs =
          !explicit && paragraphBidi
            ? paragraphBidi(engine, query)
            : engine.shape(query);
      for (const run of runs)
        for (const glyph of run.glyphs)
          append(glyph.cluster, run.direction, glyph);
    }
    const wrapped =
      wrapWidth === undefined || !items.length
        ? [items]
        : wrapToWidth(items, wrapWidth, spacing);
    for (const line of wrapped) {
      emitLine(line);
    }
    source += paragraph.length + 1;
  }
  applyAlignment(quads, starts, widths, width, options.align ?? "left");
  const height = mixedSize ? -baseline : widths.length * options.size;
  const anchor = options.verticalAlign;
  if (anchor && anchor !== "baseline") {
    const shift =
      (anchor === "top" ? 0 : anchor === "center" ? height / 2 : height) -
      atlas.ascent * (firstPitch / atlas.lineHeight);
    for (const quad of quads) {
      quad.y0 += shift;
      quad.y1 += shift;
    }
  }
  return Object.freeze({
    quads: Object.freeze(quads.map((q) => Object.freeze(q))),
    width,
    height,
    lineCount: widths.length,
  });
}
