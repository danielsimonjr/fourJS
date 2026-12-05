/** Optional §56 shaping seam. Positions use 1000 units/em; clusters use UTF-16 indices. */
import { FourError, type Disposable } from "@fourjs/core";
import { bidiClassOf } from "./bidi-class-lookup.js";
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
   * the earliest font whose cmap covers each code point (combining marks follow
   * their base). Omitted means `[fontId]` only.
   */
  readonly fontIds?: readonly string[];
  readonly script?: string;
  readonly language?: string;
  readonly direction?: ShapingDirection;
  readonly features?: Readonly<Record<string, number>>;
}
/** One UTF-16 slice shaped with a single font from a fallback chain. */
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
 * Throws when `direction` is not supported. The vertical directions `ttb` and
 * `btt` throw `FourError` `NOT_IMPLEMENTED`. Any other value that is not `ltr`
 * or `rtl` throws `RangeError`. A missing `direction` means `ltr`.
 */
/** True for UAX #9 NSM scalars that attach to the previous base's font choice. */
export function isCombiningMarkCodePoint(codePoint: number): boolean {
  return bidiClassOf(codePoint) === "NSM";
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
 * Splits `text` into contiguous ranges, each assigned to the first font in
 * `fontIds` whose `hasCoverage` returns true (or `fontIds[0]` when none cover).
 */
export function segmentTextByFontCoverage(
  text: string,
  fontIds: readonly string[],
  hasCoverage: (fontId: string, codePoint: number) => boolean,
): readonly FontCoverageSegment[] {
  if (!fontIds.length) throw new RangeError("fontIds must not be empty");
  const segments: FontCoverageSegment[] = [];
  let index = 0;
  let baseFont: string | undefined;
  while (index < text.length) {
    const codePoint = text.codePointAt(index)!;
    const length = codePoint > 0xffff ? 2 : 1;
    let fontId: string;
    if (isCombiningMarkCodePoint(codePoint) && baseFont !== undefined) {
      fontId = baseFont;
    } else {
      fontId =
        fontIds.find((id) => hasCoverage(id, codePoint)) ?? fontIds[0] ?? "";
      baseFont = fontId;
    }
    const previous = segments[segments.length - 1];
    if (previous?.fontId === fontId && previous.end === index) {
      segments[segments.length - 1] = Object.freeze({
        fontId,
        start: previous.start,
        end: index + length,
      });
    } else {
      segments.push(
        Object.freeze({ fontId, start: index, end: index + length }),
      );
    }
    index += length;
  }
  return Object.freeze(segments);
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
/** Code-point identity. Advances denote cells; layout uses the atlas's pixel metrics. */
export class IdentityShapingEngine implements ShapingEngine {
  readonly name = "fourJS:identity";
  readonly version = "0.1.0";
  #fonts = new Set<string>();
  #next = 0;
  #disposed = false;
  #check(id?: string): void {
    if (this.#disposed || (id !== undefined && !this.#fonts.has(id)))
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Disposed shaper or unknown font",
      );
  }
  addFont(bytes: Uint8Array, options?: { maximumFontBytes?: number }): string {
    this.#check();
    validateFontBytes(bytes, options?.maximumFontBytes);
    const id = `identity-font-${++this.#next}`;
    this.#fonts.add(id);
    return id;
  }
  removeFont(id: string): void {
    this.#check(id);
    this.#fonts.delete(id);
  }
  shape(query: ShapeQuery): readonly ShapedRun[] {
    this.#check(query.fontId);
    validateShapingDirection(query.direction);
    const glyphs: ShapedGlyph[] = [];
    let cluster = 0;
    for (const char of query.text) {
      glyphs.push(
        Object.freeze({
          glyphId: char.codePointAt(0)!,
          cluster,
          advanceX: 1000,
          advanceY: 0,
          offsetX: 0,
          offsetY: 0,
        }),
      );
      cluster += char.length;
    }
    return Object.freeze([
      Object.freeze({
        glyphs: Object.freeze(glyphs),
        script: query.script ?? "Zyyy",
        direction: query.direction ?? "ltr",
      }),
    ]);
  }
  dispose(): void {
    this.#fonts.clear();
    this.#disposed = true;
  }
}
