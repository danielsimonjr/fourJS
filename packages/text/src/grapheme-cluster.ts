/**
 * Extended grapheme clusters via `Intl.Segmenter` (UAX #29).
 * Supported runtimes (Bun ≥ 1.4.2, Node ≥ 20, Chromium) ship Segmenter.
 */
import { FourError } from "@fourjs/core";

// The locale and granularity never vary. Iterators are specific to each call.
let segmenter: Intl.Segmenter | undefined;

/** UTF-16 [start, end) bounds of each extended grapheme cluster. */
export function graphemeClusterBounds(
  text: string,
): ReadonlyArray<{ readonly start: number; readonly end: number }> {
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") {
    throw new FourError("NOT_IMPLEMENTED", "Requires Intl.Segmenter");
  }
  segmenter ??= new Intl.Segmenter("und", { granularity: "grapheme" });
  return Object.freeze(
    [...segmenter.segment(text)].map((part) =>
      Object.freeze({
        start: part.index,
        end: part.index + part.segment.length,
      }),
    ),
  );
}
