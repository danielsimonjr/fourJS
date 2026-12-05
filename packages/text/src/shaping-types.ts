/** Optional §56 shaping seam. Positions use 1000 units/em; clusters use UTF-16 indices. */
import { FourError, type Disposable } from "@fourjs/core";

/**
 * The writing direction of a run. The engines in this package support only
 * `ltr` and `rtl`.
 */
export type ShapingDirection = "ltr" | "rtl" | "ttb" | "btt";
/**
 * One shaped glyph. The advance and offset values use 1000 units per em.
 * `cluster` is a UTF-16 index into the source text.
 */
export interface ShapedGlyph {
  readonly glyphId: number;
  readonly cluster: number;
  readonly advanceX: number;
  readonly advanceY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  /** Present when an ordered fallback chain selected this glyph's font. */
  readonly fontId?: string;
}
/** One run of shaped glyphs with one script and one direction. */
export interface ShapedRun {
  /** Logical order; layout places RTL runs from their right edge. */
  readonly glyphs: readonly ShapedGlyph[];
  readonly script: string;
  readonly direction: ShapingDirection;
}
/**
 * The input of {@link ShapingEngine.shape}. `fontId` names a font that
 * `addFont` returned. An optional field that is missing lets the engine choose
 * a value.
 */
export interface ShapeQuery {
  readonly text: string;
  readonly fontId: string;
  /**
   * Primary-first fallback chain. When more than one id is listed, shaping picks
   * the earliest font whose cmap covers each extended grapheme cluster (UAX
   * #29). Omitted means `[fontId]` only.
   */
  readonly fontIds?: readonly string[];
  readonly script?: string;
  readonly language?: string;
  readonly direction?: ShapingDirection;
  readonly features?: Readonly<Record<string, number>>;
}
/**
 * One UTF-16 slice shaped with a single font from a fallback chain.
 */
export interface FontCoverageSegment {
  readonly fontId: string;
  readonly start: number;
  readonly end: number;
}
/**
 * The interface of a text shaping engine (§56). `addFont` registers font bytes
 * and returns a font id. `shape` turns text into glyph runs. `removeFont`
 * forgets a font.
 */
export interface ShapingEngine extends Disposable {
  readonly name: string;
  readonly version: string;
  addFont(bytes: Uint8Array, options?: { maximumFontBytes?: number }): string;
  removeFont(fontId: string): void;
  shape(query: ShapeQuery): readonly ShapedRun[];
}
export const DEFAULT_MAXIMUM_FONT_BYTES = 16 * 1024 * 1024;
/** Validate application limits separately from untrusted content. */
export function validateFontBytes(
  bytes: Uint8Array,
  maximumFontBytes = DEFAULT_MAXIMUM_FONT_BYTES,
): void {
  if (!Number.isFinite(maximumFontBytes) || maximumFontBytes <= 0)
    throw new RangeError("maximumFontBytes must be finite and positive");
  if (bytes.byteLength > maximumFontBytes)
    throw new FourError("UNTRUSTED_INPUT_REJECTED", "Font exceeds byte limit", {
      context: { byteLength: bytes.byteLength, maximumFontBytes },
    });
}

/**
 * Resolves the ordered font list for a query. `fontIds[0]` must match `fontId`
 * when both are set.
 */
export function resolveShapeFontIds(query: ShapeQuery): readonly string[] {
  if (!query.fontIds?.length) return [query.fontId];
  if (query.fontIds[0] !== query.fontId) {
    throw new RangeError("shape: fontIds[0] must equal fontId");
  }
  return query.fontIds;
}

/**
 * Throws when `direction` is not supported. The vertical directions `ttb` and
 * `btt` throw `FourError` `NOT_IMPLEMENTED`. Any other value that is not `ltr`
 * or `rtl` throws `RangeError`. A missing `direction` means `ltr`.
 */
export function validateShapingDirection(
  direction: ShapingDirection = "ltr",
): void {
  if (direction === "ttb" || direction === "btt")
    throw new FourError("NOT_IMPLEMENTED", "Vertical shaping is not supported");
  if (direction !== "ltr" && direction !== "rtl")
    throw new RangeError("Invalid shaping direction");
}
