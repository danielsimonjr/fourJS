/** Public shaping exports for font fallback and tests (bitmap barrel uses shaping-types). */
import { isNsmCodePoint } from "./nsm-code-point.js";

export type {
  FontCoverageSegment,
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
export { resolveShapeFontIds } from "./shaping-types.js";

/**
 * Splits `text` into contiguous ranges, each assigned to the first font in
 * `fontIds` whose cmap covers every scalar in the extended grapheme cluster
 * (or the base character's first-covering font, then the primary).
 */
export { segmentTextByFontCoverage } from "./font-coverage-segment.js";

/**
 * Throws when `direction` is not supported. The vertical directions `ttb` and
 * `btt` throw `FourError` `NOT_IMPLEMENTED`. Any other value that is not `ltr`
 * or `rtl` throws `RangeError`. A missing `direction` means `ltr`.
 */
export { validateShapingDirection } from "./shaping-types.js";
