import {
  BIDI_CLASS_OVERRIDES,
  BIDI_CLASS_RANGES,
  type BidiClassCode,
} from "./bidi-classes.js";

/** Returns the UCD `DerivedBidiClass` for a scalar value (Unicode 15.1.0 table). */
export function bidiClassOf(codePoint: number): BidiClassCode {
  const exact = BIDI_CLASS_OVERRIDES.get(codePoint);
  if (exact) return exact;
  let best: (typeof BIDI_CLASS_RANGES)[number] | undefined;
  for (const range of BIDI_CLASS_RANGES) {
    if (codePoint < range.start || codePoint > range.end) continue;
    const span = range.end - range.start;
    if (!best || span < best.end - best.start) best = range;
  }
  return best?.cls ?? "L";
}
