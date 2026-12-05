/**
 * Extended grapheme clusters via `Intl.Segmenter` (UAX #29).
 * Supported runtimes (Bun ≥ 1.4.2, Node ≥ 20, Chromium) ship Segmenter.
 */
import { FourError } from "@fourjs/core";

/** UTF-16 [start, end) bounds of each extended grapheme cluster. */
export function graphemeClusterBounds(
  text: string,
): ReadonlyArray<{ readonly start: number; readonly end: number }> {
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") {
    throw new FourError(
      "NOT_IMPLEMENTED",
      'Grapheme clustering requires Intl.Segmenter({ granularity: "grapheme" }) (Bun ≥ 1.4.2, Node ≥ 20, Chromium).',
    );
  }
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
