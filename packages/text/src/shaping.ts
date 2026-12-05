/** Public shaping exports for font fallback and tests (bitmap barrel uses shaping-types). */
import { segmentTextByFontCoverage as segmentTextByFontCoverageCore } from "./font-coverage-segment.js";
import { isNsmCodePoint } from "./nsm-code-point.js";
import {
  resolveShapeFontIds as resolveShapeFontIdsCore,
  validateShapingDirection as validateShapingDirectionCore,
  type ShapeQuery,
  type ShapingDirection,
} from "./shaping-types.js";

export type {
  ShapeQuery,
  ShapedGlyph,
  ShapedRun,
  ShapingDirection,
  ShapingEngine,
} from "./shaping-types.js";
export {
  DEFAULT_MAXIMUM_FONT_BYTES,
  validateFontBytes,
} from "./shaping-types.js";
export { IdentityShapingEngine } from "./identity-shaping.js";

/** One UTF-16 slice shaped with a single font from a fallback chain. */
export interface FontCoverageSegment {
  readonly fontId: string;
  readonly start: number;
  readonly end: number;
}

/**
 * True for UAX #9 NSM scalars (non-spacing marks), not Mc or joiners.
 */
export function isCombiningMarkCodePoint(codePoint: number): boolean {
  return isNsmCodePoint(codePoint);
}

/**
 * Resolves the ordered font list for a query. `fontIds[0]` must match `fontId`
 * when both are set.
 */
export function resolveShapeFontIds(query: ShapeQuery): readonly string[] {
  return resolveShapeFontIdsCore(query);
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
  return segmentTextByFontCoverageCore(text, fontIds, hasCoverage);
}

/**
 * Throws when `direction` is not supported. The vertical directions `ttb` and
 * `btt` throw `FourError` `NOT_IMPLEMENTED`. Any other value that is not `ltr`
 * or `rtl` throws `RangeError`. A missing `direction` means `ltr`.
 */
export function validateShapingDirection(
  direction: ShapingDirection = "ltr",
): void {
  validateShapingDirectionCore(direction);
}
