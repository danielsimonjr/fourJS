import { FourError } from "@fourjs/core";
import type { FontCoverageSegment } from "./shaping-types.js";

function graphemeSegmentBounds(
  text: string,
): ReadonlyArray<{ readonly start: number; readonly end: number }> {
  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) {
    throw new FourError(
      "NOT_IMPLEMENTED",
      "Intl.Segmenter is required for font fallback",
    );
  }
  const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });
  return [...segmenter.segment(text)].map((part) =>
    Object.freeze({ start: part.index, end: part.index + part.segment.length }),
  );
}

function codePointsInRange(
  text: string,
  start: number,
  end: number,
): readonly number[] {
  const codePoints: number[] = [];
  for (let index = start; index < end;) {
    const codePoint = text.codePointAt(index)!;
    codePoints.push(codePoint);
    index += codePoint > 0xffff ? 2 : 1;
  }
  return codePoints;
}

function fontForGraphemeCluster(
  fontIds: readonly string[],
  codePoints: readonly number[],
  hasCoverage: (fontId: string, codePoint: number) => boolean,
): string {
  const base = codePoints[0];
  if (base === undefined) return fontIds[0] ?? "";
  const baseFontIndex = fontIds.findIndex((id) => hasCoverage(id, base));
  const search =
    baseFontIndex >= 0 ? fontIds.slice(0, baseFontIndex + 1) : fontIds;
  const allCovered = search.find((id) =>
    codePoints.every((cp) => hasCoverage(id, cp)),
  );
  if (allCovered) return allCovered;
  const baseFont = baseFontIndex >= 0 ? fontIds[baseFontIndex] : undefined;
  if (baseFont) return baseFont;
  return fontIds[0] ?? "";
}

/**
 * Splits `text` into contiguous ranges, each assigned to the first font in
 * `fontIds` whose cmap covers every scalar in the extended grapheme cluster
 * (or the base character's first-covering font, then the primary).
 */
export function segmentTextByFontCoverage(
  text: string,
  fontIds: readonly string[],
  hasCoverage: (fontId: string, codePoint: number) => boolean,
): readonly FontCoverageSegment[] {
  if (!fontIds.length) throw new RangeError("fontIds must not be empty");
  const segments: FontCoverageSegment[] = [];
  for (const { start, end } of graphemeSegmentBounds(text)) {
    const fontId = fontForGraphemeCluster(
      fontIds,
      codePointsInRange(text, start, end),
      hasCoverage,
    );
    const previous = segments[segments.length - 1];
    if (previous?.fontId === fontId && previous.end === start) {
      segments[segments.length - 1] = Object.freeze({
        fontId,
        start: previous.start,
        end,
      });
    } else {
      segments.push(Object.freeze({ fontId, start, end }));
    }
  }
  return Object.freeze(segments);
}
