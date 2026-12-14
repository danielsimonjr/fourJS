import { FourError } from "@fourjs/core";
import { parse, type OpenTypeFont } from "opentype.js/dist/opentype.mjs";
import {
  createMsdfGlyphAtlas,
  medianOfThree,
  type MsdfGlyphAtlas,
} from "./msdf-atlas.js";
import type { GlyphAtlas, GlyphAtlasEntry } from "./glyph-atlas.js";
import { validateFontBytes } from "./shaping-types.js";
import { TypefaceFont } from "./typeface.js";

/** An outline segment in font units. Q and C carry one and two control points respectively. */
export type OpenTypePathCommand =
  | { type: "M"; x: number; y: number }
  | { type: "L"; x: number; y: number }
  | {
      type: "C";
      x: number;
      y: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | { type: "Q"; x: number; y: number; x1: number; y1: number }
  | { type: "Z" };

/** Controls contour winding and the encoded byte limit for OpenType typefaces. */
export interface OpenTypeTypefaceOptions {
  readonly reversed?: boolean;
  readonly maximumFontBytes?: number;
}

/**
 * Arguments of {@link createOpenTypeMsdfAtlas}.
 *
 * `maximumFontBytes` is the shared {@link OpenTypeTypefaceOptions} limit: the
 * generator refuses the same oversized fonts `parseOpenTypeTypeface` refuses,
 * with the same `FourError`.
 */
export interface OpenTypeMsdfAtlasOptions extends OpenTypeTypefaceOptions {
  /**
   * The characters whose glyphs the atlas packs, iterated by code point. A
   * character the font's `cmap` does not map is not packed — layout draws the
   * atlas's fallback box for it, so a missing glyph stays visible. A mapped
   * glyph with no outline (the space) packs as a blank cell that advances the
   * pen.
   */
  readonly characters: string;
  /** Atlas texels per em; defaults to 16. */
  readonly pixelsPerEm?: number;
  /** Distance from the contour to either encoded extreme, in atlas texels. */
  readonly distanceRange?: number;
  /**
   * Transparent gutter in texels between neighbouring cells and around the
   * atlas edge; defaults to `1`.
   */
  readonly padding?: number;
  /**
   * Primary HarfBuzz font id when building a multi-font atlas. Required with
   * {@link fontChain}. {@link createOpenTypeMsdfAtlas} populates
   * `GlyphAtlas.glyphsByFontId` under this id and each chain entry's `fontId`.
   */
  readonly primaryFontId?: string;
  /**
   * Ordered fallback fonts after `bytes`. Each character in `characters` packs
   * from the first font in `[bytes, ...fontChain]` that maps it.
   */
  readonly fontChain?: readonly {
    readonly bytes: Uint8Array | ArrayBuffer;
    readonly fontId: string;
  }[];
}

type PointCommand = Exclude<OpenTypePathCommand, { type: "Z" }>;

/** One point of a flattened glyph contour, in atlas texels. */
interface TexelPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * One flattened contour of a glyph outline, in atlas texels. Coordinates are
 * pen-relative and Y-up (§7a) with the cell's baseline offset already added;
 * the outline closes implicitly from its last point back to its first.
 */
type TexelContour = readonly TexelPoint[];

/** One straight piece of a flattened contour, the closing edge included. */
interface TexelSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

/** One packed glyph's geometry and metrics, before atlas placement. */
interface PackedGlyph {
  readonly char: string;
  readonly glyphIndex: number;
  readonly advance: number;
  readonly contours: readonly TexelContour[];
  readonly atlasFontId: string;
  readonly primaryFont: boolean;
}

/**
 * The most distinct characters one atlas may pack. A caller rasterizing more
 * than this builds several atlases instead of one allocation the size of all
 * of them (§85 application limits).
 */
const MAXIMUM_ATLAS_GLYPHS = 512;

/** The largest one atlas side may grow, in texels. */
const MAXIMUM_ATLAS_SIDE = 4096;

/** The largest atlas area, in texels — the bound the field allocation honors. */
const MAXIMUM_ATLAS_TEXELS = 1 << 22;

/** Default atlas texels per em. */
const DEFAULT_ATLAS_PIXELS_PER_EM = 16;

/** Default distance from the contour to either encoded extreme, in texels. */
const DEFAULT_ATLAS_DISTANCE_RANGE = 4;

/**
 * Minimum Bézier segments at the reference density (32 texels/em).
 *
 * Chord sagitta: a quadratic over parameter step `h = 1/n` sits at most
 * `||P0 − 2P1 + P2|| / (4 n²)` from its chord (`B''` is constant). A cubic
 * sits at most `max||B''|| / (8 n²)` from its chord. At 32 texels/em the
 * fixture CFF `C` has `max||B''|| ≈ 177.02`, so `n = 16` gives 0.0864 texels
 * — past the 0.08 flattening ceiling. `n = 17` gives 0.0766 and is the
 * smallest integer that keeps that cubic under 0.08. The count then scales
 * linearly with texels/em so the same bound holds at every density (§33).
 */
const MIN_CURVE_SUBDIVISIONS = 17;

/** Reference texels/em for {@link MIN_CURVE_SUBDIVISIONS}. */
const REFERENCE_ATLAS_PIXELS_PER_EM = 32;

/**
 * Bézier segments for one atlas density. Scales with texels/em so the
 * flattening error stays within the 0.08-texel chord-sagitta ceiling
 * derived above (§33: a deterministic function of `pixelsPerEm` only).
 */
export function curveSubdivisionsForPixelsPerEm(pixelsPerEm: number): number {
  return Math.max(
    MIN_CURVE_SUBDIVISIONS,
    Math.ceil(
      (MIN_CURVE_SUBDIVISIONS * pixelsPerEm) / REFERENCE_ATLAS_PIXELS_PER_EM,
    ),
  );
}

/** SFNT version tags this decoder accepts: 1.0 TrueType, `OTTO` and `true`. */
const SFNT_VERSION_1 = 0x00010000;
const SFNT_VERSION_OTTO = 0x4f54544f;
const SFNT_VERSION_TRUE = 0x74727565;

/** The most table-directory entries one font may declare. */
const MAXIMUM_SFNT_TABLES = 4096;

/**
 * Rejects structurally impossible SFNT input before the vendor parser walks
 * it (§96): a truncated header, a table count past the bound, a directory
 * that does not fit in the file, and any table record whose bytes lie outside
 * the file. Everything past the directory is the vendor parser's contract,
 * and its failures are rethrown as `FourError` by {@link decodeOpenTypeFont}.
 *
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for each shape above.
 */
function validateSfntDirectory(view: Uint8Array): void {
  if (view.byteLength < 12) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font is shorter than an SFNT header",
      { context: { byteLength: view.byteLength } },
    );
  }
  const header = new DataView(view.buffer, view.byteOffset, view.byteLength);
  const tag = header.getUint32(0);
  if (
    tag !== SFNT_VERSION_1 &&
    tag !== SFNT_VERSION_OTTO &&
    tag !== SFNT_VERSION_TRUE
  ) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font is not a TrueType or OpenType/CFF SFNT",
      { context: { tag } },
    );
  }
  const count = header.getUint16(4);
  if (count > MAXIMUM_SFNT_TABLES || 12 + count * 16 > view.byteLength) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font table directory is truncated or oversized",
      {
        context: {
          tables: count,
          byteLength: view.byteLength,
          maximumTables: MAXIMUM_SFNT_TABLES,
        },
      },
    );
  }
  const tableTags: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const record = 12 + index * 16;
    const offset = header.getUint32(record + 8);
    const length = header.getUint32(record + 12);
    if (offset > view.byteLength || length > view.byteLength - offset) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "Font table lies outside the file",
        {
          context: {
            table: index,
            offset,
            length,
            byteLength: view.byteLength,
          },
        },
      );
    }
    tableTags.push(
      String.fromCharCode(
        view[record],
        view[record + 1],
        view[record + 2],
        view[record + 3],
      ),
    );
  }
  const required = ["head", "hhea", "maxp", "cmap"];
  if (tag === SFNT_VERSION_1) {
    required.push("hmtx");
  }
  const present = new Set(tableTags);
  for (const name of required) {
    if (!present.has(name)) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "Font is missing a required table",
        { context: { table: name } },
      );
    }
  }
}

function refuseUntrustedInput(message: string, cause: unknown): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    cause,
    context: cause instanceof Error ? { detail: cause.message } : undefined,
  });
}

function validateFontVerticalMetrics(font: OpenTypeFont): void {
  if (
    !Number.isFinite(font.ascender) ||
    !Number.isFinite(font.descender) ||
    font.ascender === undefined ||
    font.descender === undefined
  ) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font vertical metrics are missing or invalid",
      {
        context: {
          ascender: font.ascender,
          descender: font.descender,
        },
      },
    );
  }
}

function glyphAt(
  font: OpenTypeFont,
  index: number,
): ReturnType<OpenTypeFont["glyphs"]["get"]> {
  try {
    return font.glyphs.get(index);
  } catch (cause) {
    return refuseUntrustedInput("Font glyph record could not be read", cause);
  }
}

function glyphOutlineCommands(glyph: {
  readonly path: { readonly commands: readonly OpenTypePathCommand[] };
}): readonly OpenTypePathCommand[] {
  try {
    return glyph.path.commands;
  } catch (cause) {
    return refuseUntrustedInput("Font glyph outline could not be read", cause);
  }
}

/**
 * Validates, bounds-checks and parses one font (§96). Font bytes are
 * untrusted input: the shared byte limit fires first, then the SFNT
 * directory check, and anything the vendor parser itself refuses surfaces as
 * `FourError` `UNTRUSTED_INPUT_REJECTED` rather than a parser-specific error.
 */
function decodeOpenTypeFont(
  view: Uint8Array,
  maximumFontBytes: number | undefined,
): OpenTypeFont {
  validateFontBytes(view, maximumFontBytes);
  validateSfntDirectory(view);
  let font: OpenTypeFont;
  try {
    font = parse(new Uint8Array(view).buffer);
  } catch (cause) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font could not be parsed",
      {
        cause,
        context: { byteLength: view.byteLength },
      },
    );
  }
  if (!(font.unitsPerEm > 0)) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font units-per-em must be positive",
      { context: { unitsPerEm: font.unitsPerEm } },
    );
  }
  validateFontVerticalMetrics(font);
  return font;
}

function outline(
  commands: readonly OpenTypePathCommand[],
  scale: number,
  reversed: boolean,
): string {
  const tokens: string[] = [];
  const emit = (op: string, ...coords: number[]) => {
    tokens.push(op, ...coords.map((v) => String(Math.round(v * scale))));
  };
  const segment = (cmd: PointCommand, end: PointCommand) => {
    if (cmd.type === "C") {
      if (reversed) emit("b", end.x, end.y, cmd.x2, cmd.y2, cmd.x1, cmd.y1);
      else emit("b", end.x, end.y, cmd.x1, cmd.y1, cmd.x2, cmd.y2);
    } else if (cmd.type === "Q") emit("q", end.x, end.y, cmd.x1, cmd.y1);
    else emit(cmd.type.toLowerCase(), end.x, end.y);
  };
  if (!reversed) {
    for (const cmd of commands) if (cmd.type !== "Z") segment(cmd, cmd);
  } else {
    let contour: PointCommand[] = [];
    const flush = () => {
      if (!contour.length) return;
      const last = contour[contour.length - 1];
      emit("m", last.x, last.y);
      for (let i = contour.length - 1; i > 0; i--)
        segment(contour[i], contour[i - 1]);
      contour = [];
    };
    for (const cmd of commands) {
      if (cmd.type === "M") flush();
      if (cmd.type !== "Z") contour.push(cmd);
    }
    flush();
  }
  return tokens.join(" ");
}

/** Converts Unicode-mapped OpenType glyphs to a native typeface with r187 TTFLoader metrics and winding. */
export function parseOpenTypeTypeface(
  bytes: Uint8Array | ArrayBuffer,
  options: OpenTypeTypefaceOptions = {},
): TypefaceFont {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const font = decodeOpenTypeFont(view, options.maximumFontBytes);
  const scale = 100000 / (font.unitsPerEm * 72);
  const glyphs: Record<string, { ha: number; o: string }> = Object.create(
    null,
  ) as Record<string, { ha: number; o: string }>;
  for (let index = 0; index < font.glyphs.length; index++) {
    const glyph = glyphAt(font, index);
    if (!glyph.unicodes.length) continue;
    const entry = {
      ha: Math.round((glyph.advanceWidth ?? 0) * scale),
      o: outline(glyphOutlineCommands(glyph), scale, options.reversed ?? false),
    };
    for (const unicode of glyph.unicodes)
      glyphs[String.fromCodePoint(unicode)] = entry;
  }
  return new TypefaceFont({
    resolution: 1000,
    ascender: Math.round(font.ascender * scale),
    boundingBox: font.tables.head,
    underlineThickness: font.tables.post.underlineThickness,
    glyphs,
  });
}

/** Smallest power of two ≥ `value`; `value` is a positive integer. */
function nextPowerOfTwo(value: number): number {
  let result = 1;
  while (result < value) {
    result *= 2;
  }
  return result;
}

/** Validates a non-negative integer gutter (§85). */
function requireGutter(value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(
      `OpenType atlas padding must be a non-negative integer number of texels; got ${String(value)} (§85).`,
    );
  }
  return value;
}

/**
 * Flattens one glyph's OpenType path commands to texel polylines. Quadratics
 * and cubics subdivide into {@link curveSubdivisionsForPixelsPerEm} segments each;
 * contours close implicitly from their last point back to their first. Y is
 * up (§7a): font units scale by `scale`, then the baseline sits `baseline`
 * texels above the cell floor.
 */
function flattenOutline(
  commands: readonly OpenTypePathCommand[],
  scale: number,
  baseline: number,
  curveSubdivisions: number,
): TexelContour[] {
  const contours: TexelPoint[][] = [];
  let current: TexelPoint[] = [];
  let x = 0;
  let y = 0;
  const push = (px: number, py: number) => {
    x = px;
    y = py;
    current.push({ x: px, y: py });
  };
  const flush = () => {
    if (current.length > 1) {
      contours.push(current);
    }
    current = [];
  };
  for (const command of commands) {
    if (command.type === "M") {
      flush();
      push(command.x * scale, command.y * scale + baseline);
    } else if (command.type === "L") {
      push(command.x * scale, command.y * scale + baseline);
    } else if (command.type === "Q") {
      const x0 = x;
      const y0 = y;
      const cx = command.x1 * scale;
      const cy = command.y1 * scale + baseline;
      const ex = command.x * scale;
      const ey = command.y * scale + baseline;
      for (let step = 1; step <= curveSubdivisions; step += 1) {
        const t = step / curveSubdivisions;
        const u = 1 - t;
        push(
          u * u * x0 + 2 * u * t * cx + t * t * ex,
          u * u * y0 + 2 * u * t * cy + t * t * ey,
        );
      }
    } else if (command.type === "C") {
      const x0 = x;
      const y0 = y;
      const c1x = command.x1 * scale;
      const c1y = command.y1 * scale + baseline;
      const c2x = command.x2 * scale;
      const c2y = command.y2 * scale + baseline;
      const ex = command.x * scale;
      const ey = command.y * scale + baseline;
      for (let step = 1; step <= curveSubdivisions; step += 1) {
        const t = step / curveSubdivisions;
        const u = 1 - t;
        push(
          u * u * u * x0 +
            3 * u * u * t * c1x +
            3 * u * t * t * c2x +
            t * t * t * ex,
          u * u * u * y0 +
            3 * u * u * t * c1y +
            3 * u * t * t * c2y +
            t * t * t * ey,
        );
      }
    } else {
      flush();
    }
  }
  flush();
  return contours;
}

/** Closes each flattened contour into the straight segments the field measures. */
function contourSegments(contours: readonly TexelContour[]): TexelSegment[] {
  const segments: TexelSegment[] = [];
  for (const contour of contours) {
    for (let index = 0; index < contour.length; index += 1) {
      const a = contour[index];
      const b = contour[(index + 1) % contour.length];
      segments.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
    }
  }
  return segments;
}

/** Unsigned distance from a point to one segment. */
function segmentDistance(
  px: number,
  py: number,
  segment: TexelSegment,
): number {
  const dx = segment.bx - segment.ax;
  const dy = segment.by - segment.ay;
  const span = dx * dx + dy * dy;
  const along =
    span === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((px - segment.ax) * dx + (py - segment.ay) * dy) / span),
        );
  return Math.hypot(
    px - (segment.ax + along * dx),
    py - (segment.ay + along * dy),
  );
}

/** Whether a point sits inside the closed contours, by nonzero winding. */
function pointIsInside(
  px: number,
  py: number,
  segments: readonly TexelSegment[],
): boolean {
  let winding = 0;
  for (const segment of segments) {
    const ay = segment.ay;
    const by = segment.by;
    if (ay <= py ? by <= py : by > py) {
      continue;
    }
    const cross =
      (segment.bx - segment.ax) * (py - ay) -
      (segment.by - ay) * (px - segment.ax);
    if (py < by && cross > 0) {
      winding += 1;
    } else if (py >= by && cross < 0) {
      winding -= 1;
    }
  }
  return winding !== 0;
}

/** Unsigned distance from a point to the nearest segment of one subset. */
function subsetDistance(
  px: number,
  py: number,
  subset: readonly TexelSegment[],
): number {
  let boundary = Infinity;
  for (const segment of subset) {
    boundary = Math.min(boundary, segmentDistance(px, py, segment));
  }
  return boundary;
}

/**
 * The three channel values one texel stores: each channel's nearest-subset
 * signed distance, shifted so the median of the three reconstructs the exact
 * signed distance to the whole outline. This is the same subset-and-shift
 * construction `tests/browser/fixtures/msdf-text-expected.mjs` uses for its
 * fixture field, with the glyph's own edges as the subsets — so the renderer's
 * median combine is exact at every texel, corners included, while the channels
 * stay genuinely different wherever the edge subsets disagree.
 */
function channelField(
  px: number,
  py: number,
  segments: readonly TexelSegment[],
  subsets: readonly [
    readonly TexelSegment[],
    readonly TexelSegment[],
    readonly TexelSegment[],
  ],
): [number, number, number] {
  const sign = pointIsInside(px, py, segments) ? 1 : -1;
  const unsigned = [
    subsetDistance(px, py, subsets[0]),
    subsetDistance(px, py, subsets[1]),
    subsetDistance(px, py, subsets[2]),
  ];
  const exact = sign * Math.min(unsigned[0], unsigned[1], unsigned[2]);
  const median = medianOfThree(
    sign * unsigned[0],
    sign * unsigned[1],
    sign * unsigned[2],
  );
  const shift = exact - median;
  return [
    sign * unsigned[0] + shift,
    sign * unsigned[1] + shift,
    sign * unsigned[2] + shift,
  ];
}

/**
 * Three edge subsets by direction wedge so channels stay distinct on smooth
 * outlines as well as corners; below three segments every channel tracks all
 * edges.
 */
export function edgeSubsets(
  segments: readonly TexelSegment[],
): readonly [
  readonly TexelSegment[],
  readonly TexelSegment[],
  readonly TexelSegment[],
] {
  if (segments.length < 3) {
    return [segments, segments, segments];
  }
  const subsets: TexelSegment[][] = [[], [], []];
  const wedge = (Math.PI * 2) / 3;
  for (const segment of segments) {
    const dx = segment.bx - segment.ax;
    const dy = segment.by - segment.ay;
    let angle = Math.atan2(dy, dx);
    if (angle < 0) {
      angle += Math.PI * 2;
    }
    const bucket = Math.min(2, Math.floor(angle / wedge));
    subsets[bucket].push(segment);
  }
  let widest = 0;
  for (let index = 1; index < 3; index += 1) {
    if (subsets[index].length > subsets[widest].length) {
      widest = index;
    }
  }
  for (let index = 0; index < 3; index += 1) {
    if (subsets[index].length === 0) {
      subsets[index].push(subsets[widest][0]);
    }
  }
  return [subsets[0], subsets[1], subsets[2]];
}

/** The raw OpenType outline of one character: path commands in font units. */
export interface OpenTypeGlyphOutline {
  readonly commands: readonly OpenTypePathCommand[];
  readonly unitsPerEm: number;
}

/**
 * Reads one character's raw outline back out of a font — the same bounded
 * decode {@link createOpenTypeMsdfAtlas} and {@link parseOpenTypeTypeface}
 * run, without converting it. Fixture oracles and diagnostics measure against
 * these commands; applications that want drawable paths use
 * `TypefaceFont.paths` instead.
 *
 * @returns `undefined` when the font does not map `char`.
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for refused font bytes.
 */
export function openTypeGlyphOutline(
  bytes: Uint8Array | ArrayBuffer,
  char: string,
  options: OpenTypeTypefaceOptions = {},
): OpenTypeGlyphOutline | undefined {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const font = decodeOpenTypeFont(view, options.maximumFontBytes);
  const index = font.charToGlyphIndex(char);
  const glyph =
    index >= 0 && index < font.glyphs.length ? glyphAt(font, index) : undefined;
  if (!glyph || glyph.unicodes.length === 0) {
    return undefined;
  }
  return {
    commands: glyphOutlineCommands(glyph),
    unitsPerEm: font.unitsPerEm,
  };
}

/**
 * Rasterizes a TrueType or OpenType/CFF font into the multi-channel atlas
 * `createMsdfGlyphAtlas` encodes — the bounded font-to-distance-field
 * generator, so an application builds an atlas from font bytes instead of
 * supplying distances by hand.
 *
 * Each packed glyph's outline flattens to fixed-count polylines, and every
 * texel centre of its cell stores the signed distance to that outline
 * distributed over the three channels, whose median therefore reconstructs
 * the exact field: corners the renderer samples stay corners. Cells sit on a
 * power-of-two grid, bottom cell row first (§7a); a glyph's baseline sits
 * `descent` texels above its cell floor and its ink keeps its pen-relative
 * bearings, because quads laid out by `layoutText` sample the whole cell. Ink
 * that leaves its cell — left of the pen origin, or past the line's ascent or
 * descent — saturates at the cell boundary rather than reaching into the
 * neighbour.
 *
 * The atlas packs one fallback cell after the requested characters: a filled
 * box inset by the distance range, drawn for every character the font does
 * not map (§56's visible-missing-glyph rule).
 *
 * Font bytes are untrusted input (§96): the shared `maximumFontBytes` limit
 * fires first with the existing `FourError`, then a bounded SFNT directory
 * walk refuses truncated headers, oversized table counts and tables lying
 * outside the file, and anything the vendor parser itself refuses surfaces as
 * `FourError` `UNTRUSTED_INPUT_REJECTED`.
 *
 * @param bytes - SFNT TTF or OTF font bytes (TTC, WOFF and WOFF2 need
 * application-side conversion).
 * @param options - Characters, texel density, distance range and limits.
 * @returns The glyph layout with the multi-channel field encoded in RGBA8.
 * @throws RangeError for an invalid option or an atlas past the size limits.
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for refused font bytes.
 */
export function createOpenTypeMsdfAtlas(
  bytes: Uint8Array | ArrayBuffer,
  options: OpenTypeMsdfAtlasOptions,
): MsdfGlyphAtlas {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const pixelsPerEm = options.pixelsPerEm ?? DEFAULT_ATLAS_PIXELS_PER_EM;
  const distanceRange = options.distanceRange ?? DEFAULT_ATLAS_DISTANCE_RANGE;
  const padding = requireGutter(options.padding ?? 1);
  if (!Number.isFinite(pixelsPerEm) || pixelsPerEm <= 0) {
    throw new RangeError(
      `OpenType atlas pixelsPerEm must be finite and positive; got ${String(pixelsPerEm)} (§85).`,
    );
  }
  if (!Number.isFinite(distanceRange) || distanceRange <= 0) {
    throw new RangeError(
      `OpenType atlas distanceRange must be finite and positive; got ${String(distanceRange)} (§85).`,
    );
  }
  const characters = [...new Set(Array.from(options.characters))];
  if (characters.length === 0) {
    throw new RangeError("OpenType atlas needs at least one character.");
  }
  if (characters.length > MAXIMUM_ATLAS_GLYPHS) {
    throw new RangeError(
      `OpenType atlas packs at most ${MAXIMUM_ATLAS_GLYPHS} characters; got ${characters.length} (§85).`,
    );
  }
  const font = decodeOpenTypeFont(view, options.maximumFontBytes);
  const chain = options.fontChain ?? [];
  if (chain.length > 0 && !options.primaryFontId) {
    throw new RangeError(
      "OpenType atlas primaryFontId is required when fontChain is set.",
    );
  }
  const primaryFontId = options.primaryFontId ?? "primary";
  type ChainLink = {
    readonly font: OpenTypeFont;
    readonly fontId: string;
    readonly primaryFont: boolean;
  };
  const fontLinks: ChainLink[] = [
    { font, fontId: primaryFontId, primaryFont: true },
  ];
  for (const link of chain) {
    const linkView =
      link.bytes instanceof Uint8Array
        ? link.bytes
        : new Uint8Array(link.bytes);
    fontLinks.push({
      font: decodeOpenTypeFont(linkView, options.maximumFontBytes),
      fontId: link.fontId,
      primaryFont: false,
    });
  }
  const scale = pixelsPerEm / font.unitsPerEm;
  const curveSubdivisions = curveSubdivisionsForPixelsPerEm(pixelsPerEm);
  const ascent = Math.max(1, Math.round(font.ascender * scale));
  const descent = Math.max(1, Math.round(-font.descender * scale));
  const inset = Math.ceil(distanceRange);

  const packed: PackedGlyph[] = [];
  let inkRight = 0;
  let inkLeft = 0;
  let advanceRight = 0;
  for (const char of characters) {
    let chosen:
      | {
          glyph: ReturnType<typeof glyphAt>;
          index: number;
          link: ChainLink;
        }
      | undefined;
    for (const link of fontLinks) {
      const index = link.font.charToGlyphIndex(char);
      const glyph =
        index >= 0 && index < link.font.glyphs.length
          ? glyphAt(link.font, index)
          : undefined;
      if (glyph && glyph.unicodes.length > 0) {
        chosen = { glyph, index, link };
        break;
      }
    }
    if (!chosen) {
      continue;
    }
    const { glyph, index, link } = chosen;
    const advance = (glyph.advanceWidth ?? 0) * scale;
    advanceRight = Math.max(advanceRight, advance);
    let contours: TexelContour[];
    try {
      contours = flattenOutline(
        glyphOutlineCommands(glyph),
        scale,
        descent,
        curveSubdivisions,
      );
    } catch (cause) {
      refuseUntrustedInput("Font glyph outline could not be flattened", cause);
    }
    for (const contour of contours) {
      for (const point of contour) {
        inkLeft = Math.min(inkLeft, point.x);
        inkRight = Math.max(inkRight, point.x);
      }
    }
    packed.push({
      char,
      glyphIndex: index,
      advance,
      contours,
      atlasFontId: link.fontId,
      primaryFont: link.primaryFont,
    });
  }
  if (packed.length === 0) {
    throw new RangeError(
      "OpenType atlas: none of the requested characters are mapped by the font.",
    );
  }
  const inkExtentLeft = Math.min(0, inkLeft);
  const cellHeight = Math.max(ascent + descent, 2 * inset + 1);
  const cellWidth = Math.max(
    Math.ceil(Math.max(advanceRight, inkRight) - inkExtentLeft) + inset,
    2 * inset + 1,
  );
  if (cellWidth > MAXIMUM_ATLAS_SIDE || cellHeight > MAXIMUM_ATLAS_SIDE) {
    throw new RangeError(
      `OpenType atlas cell ${cellWidth} × ${cellHeight} texels exceeds the ${MAXIMUM_ATLAS_SIDE}-texel side limit (§85).`,
    );
  }

  const total = packed.length + 1;
  const strideX = cellWidth + padding;
  const strideY = cellHeight + padding;
  const squareColumns = Math.max(1, Math.ceil(Math.sqrt(total)));
  const width = nextPowerOfTwo(padding + squareColumns * strideX);
  const columns = Math.max(1, Math.floor((width - padding) / strideX));
  const rows = Math.ceil(total / columns);
  const height = nextPowerOfTwo(padding + rows * strideY);
  if (
    width > MAXIMUM_ATLAS_SIDE ||
    height > MAXIMUM_ATLAS_SIDE ||
    width * height > MAXIMUM_ATLAS_TEXELS
  ) {
    throw new RangeError(
      `OpenType atlas ${width} × ${height} texels exceeds the ${MAXIMUM_ATLAS_TEXELS}-texel area limit (§85).`,
    );
  }

  const field = new Float32Array(width * height * 3).fill(-(distanceRange + 1));
  const place = (
    index: number,
    char: string,
    advance: number,
    blank: boolean,
  ): GlyphAtlasEntry => {
    const cellX = padding + (index % columns) * strideX;
    const cellY = padding + Math.floor(index / columns) * strideY;
    return Object.freeze<GlyphAtlasEntry>({
      char,
      u0: cellX / width,
      v0: cellY / height,
      u1: (cellX + cellWidth) / width,
      v1: (cellY + cellHeight) / height,
      advance,
      blank,
      x: cellX,
      y: cellY,
      width: cellWidth,
      height: cellHeight,
    });
  };

  const glyphs = new Map<string, GlyphAtlasEntry>();
  const glyphsById = new Map<number, GlyphAtlasEntry>();
  const glyphsByFontId = chain.length
    ? new Map<string, Map<number, GlyphAtlasEntry>>()
    : undefined;
  for (let index = 0; index < packed.length; index += 1) {
    const glyph = packed[index];
    const cellX = padding + (index % columns) * strideX;
    const cellY = padding + Math.floor(index / columns) * strideY;
    if (glyph.contours.length > 0) {
      const segments = contourSegments(glyph.contours);
      const subsets = edgeSubsets(segments);
      for (let y = 0; y < cellHeight; y += 1) {
        for (let x = 0; x < cellWidth; x += 1) {
          const texel = ((cellY + y) * width + cellX + x) * 3;
          const channels = channelField(
            inkExtentLeft + x + 0.5,
            y + 0.5,
            segments,
            subsets,
          );
          field[texel] = channels[0];
          field[texel + 1] = channels[1];
          field[texel + 2] = channels[2];
        }
      }
    }
    const entry = place(
      index,
      glyph.char,
      glyph.advance,
      glyph.contours.length === 0,
    );
    glyphs.set(glyph.char, entry);
    if (glyph.primaryFont) {
      glyphsById.set(glyph.glyphIndex, entry);
    }
    if (glyphsByFontId) {
      let perFont = glyphsByFontId.get(glyph.atlasFontId);
      if (!perFont) {
        perFont = new Map<number, GlyphAtlasEntry>();
        glyphsByFontId.set(glyph.atlasFontId, perFont);
      }
      perFont.set(glyph.glyphIndex, entry);
    }
  }
  // The fallback: one filled box inset by the distance range, in the cell
  // after the packed glyphs. The inset shrinks when needed so at least one
  // interior texel reaches full ink at the encoded range.
  const fallbackInset = Math.max(
    0,
    Math.min(
      inset,
      Math.floor((Math.min(cellWidth, cellHeight) - 2 * inset - 1) / 2),
    ),
  );
  const box = flattenOutline(
    [
      {
        type: "M",
        x: inkExtentLeft + fallbackInset,
        y: fallbackInset - descent,
      },
      {
        type: "L",
        x: inkExtentLeft + cellWidth - fallbackInset,
        y: fallbackInset - descent,
      },
      {
        type: "L",
        x: inkExtentLeft + cellWidth - fallbackInset,
        y: ascent - fallbackInset,
      },
      {
        type: "L",
        x: inkExtentLeft + fallbackInset,
        y: ascent - fallbackInset,
      },
    ],
    1,
    descent,
    curveSubdivisions,
  );
  const fallbackIndex = packed.length;
  const fallbackCellX = padding + (fallbackIndex % columns) * strideX;
  const fallbackCellY = padding + Math.floor(fallbackIndex / columns) * strideY;
  {
    const segments = contourSegments(box);
    const subsets = edgeSubsets(segments);
    for (let y = 0; y < cellHeight; y += 1) {
      for (let x = 0; x < cellWidth; x += 1) {
        const texel = ((fallbackCellY + y) * width + fallbackCellX + x) * 3;
        const channels = channelField(
          inkExtentLeft + x + 0.5,
          y + 0.5,
          segments,
          subsets,
        );
        field[texel] = channels[0];
        field[texel + 1] = channels[1];
        field[texel + 2] = channels[2];
      }
    }
  }
  const fallback = place(fallbackIndex, "", cellWidth, false);

  const layout: GlyphAtlas = {
    width,
    height,
    data: new Uint8Array(width * height * 4),
    glyphs,
    glyphsById,
    glyphsByFontId: glyphsByFontId,
    fallback,
    cellWidth,
    cellHeight,
    ascent,
    descent,
    lineHeight: cellHeight,
    padding,
    leftBearing: -inkExtentLeft,
  };
  return createMsdfGlyphAtlas(layout, field, distanceRange);
}
