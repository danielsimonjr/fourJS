import {
  BIDI_CLASS_OVERRIDES,
  BIDI_CLASS_RANGES,
  type BidiClassCode,
} from "./bidi-classes.js";

/** Returns the UCD `DerivedBidiClass` for a scalar value (Unicode 15.1.0 table). */
export function bidiClassOf(codePoint: number): BidiClassCode {
  const exact = BIDI_CLASS_OVERRIDES.get(codePoint);
  if (exact) return exact;
  const ranges = BIDI_CLASS_RANGES;
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const range = ranges[mid];
    if (codePoint < range.start) {
      hi = mid - 1;
    } else if (codePoint > range.end) {
      lo = mid + 1;
    } else {
      return range.cls;
    }
  }
  return "L";
}
