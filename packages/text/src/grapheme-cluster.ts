/**
 * UAX #29 extended grapheme clusters (Unicode 15.1.0).
 * Uses `Intl.Segmenter` when present; otherwise the generated break tables.
 */
import {
  GRAPHEME_BREAK_RANGES,
  type GraphemeBreakClass,
} from "./grapheme-break-data.js";

/** UAX #29 `Grapheme_Cluster_Break` class of one scalar. */
export function graphemeBreakClass(codePoint: number): GraphemeBreakClass {
  const ranges = GRAPHEME_BREAK_RANGES;
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const range = ranges[mid];
    if (codePoint < range.start) hi = mid - 1;
    else if (codePoint > range.end) lo = mid + 1;
    else return range.cls;
  }
  return "Other";
}

function codePointsOf(text: string): readonly number[] {
  const codePoints: number[] = [];
  for (let index = 0; index < text.length;) {
    const codePoint = text.codePointAt(index);
    if (codePoint === undefined) break;
    codePoints.push(codePoint);
    index += codePoint > 0xffff ? 2 : 1;
  }
  return codePoints;
}

function utf16Length(codePoint: number): number {
  return codePoint > 0xffff ? 2 : 1;
}

function isExtPictExtendStarZwj(
  classes: readonly GraphemeBreakClass[],
  zwjIndex: number,
): boolean {
  let index = zwjIndex - 1;
  while (index >= 0 && classes[index] === "Extend") index -= 1;
  return index >= 0 && classes[index] === "Extended_Pictographic";
}

function oddRegionalIndicatorRun(
  classes: readonly GraphemeBreakClass[],
  lastRi: number,
): boolean {
  let count = 0;
  for (
    let index = lastRi;
    index >= 0 && classes[index] === "Regional_Indicator";
  ) {
    count += 1;
    index -= 1;
  }
  return count % 2 === 1;
}

function breaksBefore(
  classes: readonly GraphemeBreakClass[],
  index: number,
): boolean {
  const previous = classes[index - 1];
  const current = classes[index];
  if (previous === "CR" && current === "LF") return false;
  if (previous === "Control" || previous === "CR" || previous === "LF")
    return true;
  if (current === "Control" || current === "CR" || current === "LF")
    return true;
  if (
    previous === "L" &&
    (current === "L" ||
      current === "V" ||
      current === "LV" ||
      current === "LVT")
  )
    return false;
  if (
    (previous === "LV" || previous === "V") &&
    (current === "V" || current === "T")
  )
    return false;
  if ((previous === "LVT" || previous === "T") && current === "T") return false;
  if (current === "Extend" || current === "ZWJ") return false;
  if (current === "SpacingMark") return false;
  if (previous === "Prepend") return false;
  if (
    current === "Extended_Pictographic" &&
    previous === "ZWJ" &&
    isExtPictExtendStarZwj(classes, index - 1)
  )
    return false;
  if (
    previous === "Regional_Indicator" &&
    current === "Regional_Indicator" &&
    oddRegionalIndicatorRun(classes, index - 1)
  )
    return false;
  return true;
}

/** UTF-16 [start, end) bounds of each extended grapheme cluster. */
export function graphemeClusterBoundsFromTables(
  text: string,
): ReadonlyArray<{ readonly start: number; readonly end: number }> {
  const codePoints = codePointsOf(text);
  if (!codePoints.length) return [];
  const classes = codePoints.map(graphemeBreakClass);
  const bounds: { start: number; end: number }[] = [];
  let start = 0;
  let offset = utf16Length(codePoints[0]);
  for (let index = 1; index < codePoints.length; index += 1) {
    if (breaksBefore(classes, index)) {
      bounds.push(Object.freeze({ start, end: offset }));
      start = offset;
    }
    offset += utf16Length(codePoints[index]);
  }
  bounds.push(Object.freeze({ start, end: offset }));
  return Object.freeze(bounds);
}

function graphemeClusterBoundsFromIntl(
  text: string,
): ReadonlyArray<{ readonly start: number; readonly end: number }> {
  const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });
  return Object.freeze(
    [...segmenter.segment(text)].map((part) =>
      Object.freeze({
        start: part.index,
        end: part.index + part.segment.length,
      }),
    ),
  );
}

/** UTF-16 [start, end) bounds via `Intl.Segmenter` or the 15.1.0 tables. */
export function graphemeClusterBounds(
  text: string,
): ReadonlyArray<{ readonly start: number; readonly end: number }> {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    return graphemeClusterBoundsFromIntl(text);
  }
  return graphemeClusterBoundsFromTables(text);
}
