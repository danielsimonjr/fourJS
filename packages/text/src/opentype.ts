import { FourError, isFourError } from "@fourjs/core";
import { createMsdfGlyphAtlas, type MsdfGlyphAtlas } from "./msdf-atlas.js";
import type { GlyphAtlas, GlyphAtlasEntry } from "./glyph-atlas.js";
import { readSfntFont, type SfntFont } from "./sfnt/font.js";
import type { OpenTypePathCommand } from "./sfnt/outline.js";
import { validateFontBytes } from "./shaping-types.js";
import { GlyphRanges } from "./sfnt/cmap.js";
import { IndexedGlyphs, TypefaceFont } from "./typeface.js";

export type { OpenTypePathCommand } from "./sfnt/outline.js";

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
   * Primary Native font id when building a multi-font atlas. Required with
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
  /**
   * Inclusive work budget for requested glyphs, measured as the flattened
   * segment count times the texels in one cell. The charge precedes field
   * allocation and includes pairs the rasterizer can skip. Elapsed time varies
   * by font and device. The default is {@link DEFAULT_MAXIMUM_ATLAS_FIELD_WORK}.
   * For uploaded fonts, start with 2^28 or less and handle a `RangeError` by
   * reducing the density or character set. Limit the number of retries too.
   */
  readonly maximumFieldWork?: number;
}

type PointCommand = Exclude<OpenTypePathCommand, { type: "Z" }>;

/** One straight piece of a flattened contour, the closing edge included. */
export interface TexelSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

/** Flat structure-of-arrays representation of a glyph's closed segments. */
interface FlatSegments {
  readonly ax: Float64Array;
  readonly ay: Float64Array;
  readonly bx: Float64Array;
  readonly by: Float64Array;
  readonly count: number;
  readonly minX: number;
  readonly maxX: number;
}

/** Precomputed per-subset flat BVH and scanline scratch arrays. */
interface SubsetData {
  count: number;
  ax: Float64Array;
  ay: Float64Array;
  dx: Float64Array;
  dy: Float64Array;
  invSpan: Float64Array;
  useBvh: boolean;
  nodeCount: number;
  nodeMinX: Float64Array;
  nodeMaxX: Float64Array;
  nodeMinY: Float64Array;
  nodeMaxY: Float64Array;
  nodeEy2: Float64Array;
  nodeLeft: Int32Array;
  nodeRight: Int32Array;
  bestIdx: number;
  rowStartBest: number;
}

/** One packed glyph's geometry and metrics, before atlas placement. */
interface PackedGlyph {
  readonly char: string;
  readonly glyphIndex: number;
  readonly advance: number;
  readonly segments: FlatSegments;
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

/**
 * The most straight pieces the outlines of one atlas may flatten into. It
 * bounds memory for a hostile font. 512 copies of the most detailed glyph
 * found in installed fonts, with 878 path commands, stay below it at the
 * default density.
 */
const MAXIMUM_ATLAS_SEGMENTS = 1 << 23;

/**
 * Default logical budget for {@link createOpenTypeMsdfAtlas}. A lower
 * `maximumFieldWork` can refuse valid atlases even at the default density.
 */
export const DEFAULT_MAXIMUM_ATLAS_FIELD_WORK = 2 ** 34;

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

/** Decodes one glyph's outline, or refuses the font bytes. */
function glyphOutline(
  font: SfntFont,
  glyph: number,
): readonly OpenTypePathCommand[] {
  try {
    return font.outline(glyph);
  } catch (cause) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font glyph outline could not be read",
      { cause, context: { glyph, detail: String(cause) } },
    );
  }
}

/** The glyph the font maps a character to, or 0 when it maps none. */
function glyphIndexOf(font: SfntFont, char: string): number {
  return font.characters.get(char.codePointAt(0) ?? -1) ?? 0;
}

/**
 * Opens one font (§96). Font bytes are untrusted input: the shared byte limit
 * fires first, then the SFNT directory check, and any other damage surfaces as
 * `FourError` `UNTRUSTED_INPUT_REJECTED` with the reason in its context.
 */
function decodeOpenTypeFont(
  view: Uint8Array,
  maximumFontBytes: number | undefined,
): SfntFont {
  validateFontBytes(view, maximumFontBytes);
  let font: SfntFont;
  try {
    font = readSfntFont(view);
  } catch (cause) {
    if (isFourError(cause)) throw cause;
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font could not be parsed",
      {
        cause,
        context: { byteLength: view.byteLength, detail: String(cause) },
      },
    );
  }
  if (font.unitsPerEm === 0) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font units-per-em must be positive",
      { context: { unitsPerEm: font.unitsPerEm } },
    );
  }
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

/** Plain typeface.json-shaped outline payload returned by {@link parseOpenTypeTypefaceData}. */
export interface OpenTypeTypefaceData {
  readonly resolution: number;
  readonly ascender: number;
  readonly boundingBox: {
    readonly xMin: number;
    readonly yMin: number;
    readonly xMax: number;
    readonly yMax: number;
  };
  readonly underlineThickness: number;
  readonly glyphs: Record<string, { readonly ha: number; readonly o: string }>;
}

function extractOpenTypeData(
  bytes: Uint8Array | ArrayBuffer,
  options: OpenTypeTypefaceOptions,
  expandRanges: boolean,
) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const font = decodeOpenTypeFont(view, options.maximumFontBytes);
  const scale = 100000 / (font.unitsPerEm * 72);
  const byGlyph = new Map<number, { ha: number; o: string }>();
  const glyphs: Record<string, { ha: number; o: string }> = Object.create(
    null,
  ) as Record<string, { ha: number; o: string }>;
  const entryFor = (index: number) => {
    let entry = byGlyph.get(index);
    if (!entry) {
      entry = {
        ha: Math.round(font.advanceWidth(index) * scale),
        o: outline(glyphOutline(font, index), scale, options.reversed ?? false),
      };
      byGlyph.set(index, entry);
    }
    return entry;
  };
  const characters = font.characters;
  if (characters instanceof GlyphRanges) {
    for (const [start, end, baseIndex] of characters.ranges()) {
      if (expandRanges) {
        for (let cp = start; cp <= end; cp++) {
          glyphs[String.fromCodePoint(cp)] = entryFor(baseIndex + (cp - start));
        }
      } else {
        glyphs[baseIndex] = entryFor(baseIndex);
      }
    }
  } else {
    for (const [character, index] of characters)
      glyphs[String.fromCodePoint(character)] = entryFor(index);
  }
  return {
    resolution: 1000,
    ascender: Math.round(font.ascender * scale),
    boundingBox: font.boundingBox,
    underlineThickness: font.underlineThickness,
    glyphs,
    characters,
  };
}

/** Converts Unicode-mapped OpenType glyphs into a plain Three.js r187 TTFLoader typeface JSON object. */
export function parseOpenTypeTypefaceData(
  bytes: Uint8Array | ArrayBuffer,
  options: OpenTypeTypefaceOptions = {},
): OpenTypeTypefaceData {
  const { resolution, ascender, boundingBox, underlineThickness, glyphs } =
    extractOpenTypeData(bytes, options, true);
  return { resolution, ascender, boundingBox, underlineThickness, glyphs };
}

/** Converts Unicode-mapped OpenType glyphs to a native typeface with r187 TTFLoader metrics and winding. */
export function parseOpenTypeTypeface(
  bytes: Uint8Array | ArrayBuffer,
  options: OpenTypeTypefaceOptions = {},
): TypefaceFont {
  const {
    resolution,
    ascender,
    boundingBox,
    underlineThickness,
    glyphs,
    characters,
  } = extractOpenTypeData(bytes, options, false);
  return new TypefaceFont({
    resolution,
    ascender,
    boundingBox,
    underlineThickness,
    glyphs:
      characters instanceof GlyphRanges
        ? new IndexedGlyphs(glyphs, characters)
        : glyphs,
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

const EMPTY_FLOAT64 = new Float64Array(0);
const EMPTY_SEGMENTS: FlatSegments = {
  ax: EMPTY_FLOAT64,
  ay: EMPTY_FLOAT64,
  bx: EMPTY_FLOAT64,
  by: EMPTY_FLOAT64,
  count: 0,
  minX: Infinity,
  maxX: -Infinity,
};

/**
 * Flattens one glyph's OpenType path commands directly into closed flat
 * segment arrays in atlas texels. Quadratics and cubics subdivide into
 * `curveSubdivisions` segments each; contours close implicitly from their
 * last point back to their first. Y is up (§7a).
 */
function flattenOutlineSegments(
  commands: readonly OpenTypePathCommand[],
  scale: number,
  baseline: number,
  curveSubdivisions: number,
): FlatSegments {
  if (commands.length === 0) {
    return EMPTY_SEGMENTS;
  }
  const segAx: number[] = [];
  const segAy: number[] = [];
  const segBx: number[] = [];
  const segBy: number[] = [];
  const cx: number[] = [];
  const cy: number[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let x = 0;
  let y = 0;
  const flush = () => {
    const len = cx.length;
    if (len > 1) {
      for (let i = 0; i < len; i += 1) {
        const px = cx[i];
        const py = cy[i];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        const next = i + 1 === len ? 0 : i + 1;
        segAx.push(px);
        segAy.push(py);
        segBx.push(cx[next]);
        segBy.push(cy[next]);
      }
    }
    cx.length = 0;
    cy.length = 0;
  };
  for (let i = 0; i < commands.length; i += 1) {
    const command = commands[i];
    const type = command.type;
    if (type === "M") {
      flush();
      x = command.x * scale;
      y = command.y * scale + baseline;
      cx.push(x);
      cy.push(y);
    } else if (type === "L") {
      x = command.x * scale;
      y = command.y * scale + baseline;
      cx.push(x);
      cy.push(y);
    } else if (type === "Q") {
      const x0 = x;
      const y0 = y;
      const qx = command.x1 * scale;
      const qy = command.y1 * scale + baseline;
      const ex = command.x * scale;
      const ey = command.y * scale + baseline;
      for (let step = 1; step <= curveSubdivisions; step += 1) {
        const t = step / curveSubdivisions;
        const u = 1 - t;
        x = u * u * x0 + 2 * u * t * qx + t * t * ex;
        y = u * u * y0 + 2 * u * t * qy + t * t * ey;
        cx.push(x);
        cy.push(y);
      }
    } else if (type === "C") {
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
        x =
          u * u * u * x0 +
          3 * u * u * t * c1x +
          3 * u * t * t * c2x +
          t * t * t * ex;
        y =
          u * u * u * y0 +
          3 * u * u * t * c1y +
          3 * u * t * t * c2y +
          t * t * t * ey;
        cx.push(x);
        cy.push(y);
      }
    } else {
      flush();
    }
  }
  flush();
  const count = segAx.length;
  if (count === 0) {
    return EMPTY_SEGMENTS;
  }
  return {
    ax: Float64Array.from(segAx),
    ay: Float64Array.from(segAy),
    bx: Float64Array.from(segBx),
    by: Float64Array.from(segBy),
    count,
    minX,
    maxX,
  };
}

const BVH_LEAF_SIZE = 3;
const BVH_MIN_SEGMENTS = 7;

// Module-level reusable scratch buffers (synchronous, non-reentrant).
const bvhStackNode = new Int32Array(64);
const bvhStackD2 = new Float64Array(64);
let scratchPerm = new Int32Array(256);
let scratchMidX = new Float64Array(256);
let scratchMidY = new Float64Array(256);
let scratchMinX = new Float64Array(256);
let scratchMaxX = new Float64Array(256);
let scratchMinY = new Float64Array(256);
let scratchMaxY = new Float64Array(256);
let scratchActAx = new Float64Array(256);
let scratchActDy = new Float64Array(256);
let scratchActC = new Float64Array(256);
let scratchActDir = new Int8Array(256);

function ensureBvhScratch(n: number): void {
  if (scratchPerm.length >= n) return;
  let cap = scratchPerm.length;
  while (cap < n) cap *= 2;
  scratchPerm = new Int32Array(cap);
  scratchMidX = new Float64Array(cap);
  scratchMidY = new Float64Array(cap);
  scratchMinX = new Float64Array(cap);
  scratchMaxX = new Float64Array(cap);
  scratchMinY = new Float64Array(cap);
  scratchMaxY = new Float64Array(cap);
}

function ensureActiveScratch(n: number): void {
  if (scratchActAx.length >= n) return;
  let cap = scratchActAx.length;
  while (cap < n) cap *= 2;
  scratchActAx = new Float64Array(cap);
  scratchActDy = new Float64Array(cap);
  scratchActC = new Float64Array(cap);
  scratchActDir = new Int8Array(cap);
}

function makeSubsetPool(): SubsetData {
  const segCap = 128;
  const nodeCap = 256;
  return {
    count: 0,
    ax: new Float64Array(segCap),
    ay: new Float64Array(segCap),
    dx: new Float64Array(segCap),
    dy: new Float64Array(segCap),
    invSpan: new Float64Array(segCap),
    useBvh: false,
    nodeCount: 0,
    nodeMinX: new Float64Array(nodeCap),
    nodeMaxX: new Float64Array(nodeCap),
    nodeMinY: new Float64Array(nodeCap),
    nodeMaxY: new Float64Array(nodeCap),
    nodeEy2: new Float64Array(nodeCap),
    nodeLeft: new Int32Array(nodeCap),
    nodeRight: new Int32Array(nodeCap),
    bestIdx: 0,
    rowStartBest: 0,
  };
}

const subsetPool: readonly [SubsetData, SubsetData, SubsetData] = [
  makeSubsetPool(),
  makeSubsetPool(),
  makeSubsetPool(),
];

function ensureSubsetCapacity(subset: SubsetData, segCount: number): void {
  if (subset.ax.length < segCount) {
    let cap = subset.ax.length;
    while (cap < segCount) cap *= 2;
    subset.ax = new Float64Array(cap);
    subset.ay = new Float64Array(cap);
    subset.dx = new Float64Array(cap);
    subset.dy = new Float64Array(cap);
    subset.invSpan = new Float64Array(cap);
  }
  const maxNodes = segCount * 2;
  if (subset.nodeMinX.length < maxNodes) {
    let cap = subset.nodeMinX.length;
    while (cap < maxNodes) cap *= 2;
    subset.nodeMinX = new Float64Array(cap);
    subset.nodeMaxX = new Float64Array(cap);
    subset.nodeMinY = new Float64Array(cap);
    subset.nodeMaxY = new Float64Array(cap);
    subset.nodeEy2 = new Float64Array(cap);
    subset.nodeLeft = new Int32Array(cap);
    subset.nodeRight = new Int32Array(cap);
  }
}

function populateSubsetData(
  subset: SubsetData,
  segments: FlatSegments,
  indices: readonly number[],
): void {
  const count = indices.length;
  ensureSubsetCapacity(subset, count);
  subset.count = count;
  subset.bestIdx = 0;
  subset.rowStartBest = 0;

  const ax = subset.ax;
  const ay = subset.ay;
  const dx = subset.dx;
  const dy = subset.dy;
  const invSpan = subset.invSpan;
  const segAx = segments.ax;
  const segAy = segments.ay;
  const segBx = segments.bx;
  const segBy = segments.by;

  if (count < BVH_MIN_SEGMENTS) {
    subset.useBvh = false;
    subset.nodeCount = 0;
    for (let i = 0; i < count; i += 1) {
      const src = indices[i];
      const x0 = segAx[src];
      const y0 = segAy[src];
      const sdx = segBx[src] - x0;
      const sdy = segBy[src] - y0;
      const sp = sdx * sdx + sdy * sdy;
      ax[i] = x0;
      ay[i] = y0;
      dx[i] = sdx;
      dy[i] = sdy;
      invSpan[i] = sp === 0 ? 0 : 1 / sp;
    }
    return;
  }

  ensureBvhScratch(count);
  const perm = scratchPerm;
  const midX = scratchMidX;
  const midY = scratchMidY;
  const tmpMinX = scratchMinX;
  const tmpMaxX = scratchMaxX;
  const tmpMinY = scratchMinY;
  const tmpMaxY = scratchMaxY;

  for (let i = 0; i < count; i += 1) {
    const src = indices[i];
    const x0 = segAx[src];
    const y0 = segAy[src];
    const x1 = segBx[src];
    const y1 = segBy[src];
    perm[i] = i;
    midX[i] = (x0 + x1) * 0.5;
    midY[i] = (y0 + y1) * 0.5;
    tmpMinX[i] = x0 < x1 ? x0 : x1;
    tmpMaxX[i] = x0 > x1 ? x0 : x1;
    tmpMinY[i] = y0 < y1 ? y0 : y1;
    tmpMaxY[i] = y0 > y1 ? y0 : y1;
  }

  const nodeMinX = subset.nodeMinX;
  const nodeMaxX = subset.nodeMaxX;
  const nodeMinY = subset.nodeMinY;
  const nodeMaxY = subset.nodeMaxY;
  const nodeLeft = subset.nodeLeft;
  const nodeRight = subset.nodeRight;
  let nodeCount = 0;

  const buildNode = (start: number, end: number, depth: number): number => {
    const id = nodeCount;
    nodeCount += 1;
    let bMinX = Infinity;
    let bMaxX = -Infinity;
    let bMinY = Infinity;
    let bMaxY = -Infinity;
    let cMinX = Infinity;
    let cMaxX = -Infinity;
    let cMinY = Infinity;
    let cMaxY = -Infinity;
    for (let i = start; i < end; i += 1) {
      const k = perm[i];
      if (tmpMinX[k] < bMinX) bMinX = tmpMinX[k];
      if (tmpMaxX[k] > bMaxX) bMaxX = tmpMaxX[k];
      if (tmpMinY[k] < bMinY) bMinY = tmpMinY[k];
      if (tmpMaxY[k] > bMaxY) bMaxY = tmpMaxY[k];
      const cx = midX[k];
      const cy = midY[k];
      if (cx < cMinX) cMinX = cx;
      if (cx > cMaxX) cMaxX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cy > cMaxY) cMaxY = cy;
    }
    nodeMinX[id] = bMinX;
    nodeMaxX[id] = bMaxX;
    nodeMinY[id] = bMinY;
    nodeMaxY[id] = bMaxY;

    const len = end - start;
    if (len <= BVH_LEAF_SIZE || depth >= 24) {
      nodeLeft[id] = ~start;
      nodeRight[id] = len;
      return id;
    }

    const spanX = cMaxX - cMinX;
    const spanY = cMaxY - cMinY;
    let split = start + (len >> 1);
    if (spanX > 0 || spanY > 0) {
      const coords = spanX >= spanY ? midX : midY;
      const pivot =
        spanX >= spanY ? (cMinX + cMaxX) * 0.5 : (cMinY + cMaxY) * 0.5;
      let lo = start;
      let hi = end - 1;
      while (lo <= hi) {
        if (coords[perm[lo]] < pivot) {
          lo += 1;
        } else {
          const tmp = perm[lo];
          perm[lo] = perm[hi];
          perm[hi] = tmp;
          hi -= 1;
        }
      }
      if (lo > start && lo < end) {
        split = lo;
      }
    }

    nodeLeft[id] = buildNode(start, split, depth + 1);
    nodeRight[id] = buildNode(split, end, depth + 1);
    return id;
  };

  buildNode(0, count, 0);
  subset.useBvh = true;
  subset.nodeCount = nodeCount;

  for (let i = 0; i < count; i += 1) {
    const src = indices[perm[i]];
    const x0 = segAx[src];
    const y0 = segAy[src];
    const sdx = segBx[src] - x0;
    const sdy = segBy[src] - y0;
    const sp = sdx * sdx + sdy * sdy;
    ax[i] = x0;
    ay[i] = y0;
    dx[i] = sdx;
    dy[i] = sdy;
    invSpan[i] = sp === 0 ? 0 : 1 / sp;
  }
}

function buildFlatSubsets(segments: FlatSegments): boolean {
  const n = segments.count;
  if (n < 3) {
    const all: number[] = [];
    for (let i = 0; i < n; i += 1) all.push(i);
    populateSubsetData(subsetPool[0], segments, all);
    return true;
  }
  const b0: number[] = [];
  const b1: number[] = [];
  const b2: number[] = [];
  const buckets = [b0, b1, b2];
  const wedge = (Math.PI * 2) / 3;
  const segAx = segments.ax;
  const segAy = segments.ay;
  const segBx = segments.bx;
  const segBy = segments.by;
  for (let i = 0; i < n; i += 1) {
    let angle = Math.atan2(segBy[i] - segAy[i], segBx[i] - segAx[i]);
    if (angle < 0) {
      angle += Math.PI * 2;
    }
    const bucket = Math.min(2, Math.floor(angle / wedge));
    buckets[bucket].push(i);
  }
  let widest = 0;
  if (b1.length > buckets[widest].length) widest = 1;
  if (b2.length > buckets[widest].length) widest = 2;
  const fallbackIdx = buckets[widest][0];
  if (b0.length === 0) b0.push(fallbackIdx);
  if (b1.length === 0) b1.push(fallbackIdx);
  if (b2.length === 0) b2.push(fallbackIdx);
  populateSubsetData(subsetPool[0], segments, b0);
  populateSubsetData(subsetPool[1], segments, b1);
  populateSubsetData(subsetPool[2], segments, b2);
  return false;
}

function prepareSubsetRow(subset: SubsetData, py: number): void {
  if (!subset.useBvh) return;
  const nodeCount = subset.nodeCount;
  const nMinY = subset.nodeMinY;
  const nMaxY = subset.nodeMaxY;
  const nEy2 = subset.nodeEy2;
  for (let i = 0; i < nodeCount; i += 1) {
    const lo = nMinY[i];
    if (py < lo) {
      const ey = lo - py;
      nEy2[i] = ey * ey;
    } else {
      const hi = nMaxY[i];
      if (py > hi) {
        const ey = py - hi;
        nEy2[i] = ey * ey;
      } else {
        nEy2[i] = 0;
      }
    }
  }
}

function evalSubsetDistance(
  subset: SubsetData,
  px: number,
  py: number,
  maxSquared: number,
): number {
  const sAx = subset.ax;
  const sAy = subset.ay;
  const sDx = subset.dx;
  const sDy = subset.dy;
  const sInv = subset.invSpan;

  if (!subset.useBvh) {
    const count = subset.count;
    let nearest = maxSquared;
    for (let j = 0; j < count; j += 1) {
      const ax = sAx[j];
      const ay = sAy[j];
      const dx = sDx[j];
      const dy = sDy[j];
      let along = ((px - ax) * dx + (py - ay) * dy) * sInv[j];
      if (along < 0) along = 0;
      else if (along > 1) along = 1;
      const ox = px - (ax + along * dx);
      const oy = py - (ay + along * dy);
      const sq = ox * ox + oy * oy;
      if (sq < nearest) nearest = sq;
    }
    return nearest;
  }

  const nMinX = subset.nodeMinX;
  const nMaxX = subset.nodeMaxX;
  const nEy2 = subset.nodeEy2;
  const nLeft = subset.nodeLeft;
  const nRight = subset.nodeRight;

  // Quick root reject when caller supplied an upper bound.
  if (maxSquared < Infinity) {
    const rootEy2 = nEy2[0];
    if (rootEy2 > maxSquared) return maxSquared;
    let ex = 0;
    const lo = nMinX[0];
    if (px < lo) ex = lo - px;
    else {
      const hi = nMaxX[0];
      if (px > hi) ex = px - hi;
    }
    if (rootEy2 + ex * ex > maxSquared) return maxSquared;
  }

  // Seed with the previous texel's nearest segment for tight immediate pruning.
  let best = subset.bestIdx;
  const ax0 = sAx[best];
  const ay0 = sAy[best];
  const dx0 = sDx[best];
  const dy0 = sDy[best];
  let along0 = ((px - ax0) * dx0 + (py - ay0) * dy0) * sInv[best];
  if (along0 < 0) along0 = 0;
  else if (along0 > 1) along0 = 1;
  const ox0 = px - (ax0 + along0 * dx0);
  const oy0 = py - (ay0 + along0 * dy0);
  const sq0 = ox0 * ox0 + oy0 * oy0;
  let nearest = sq0 < maxSquared ? sq0 : maxSquared;
  let limit = nearest * 1.000000000001 + 1e-12;

  let node = 0;
  let sp = 0;
  for (;;) {
    const left = nLeft[node];
    if (left < 0) {
      const start = ~left;
      const end = start + nRight[node];
      for (let j = start; j < end; j += 1) {
        if (j === best) continue;
        const ax = sAx[j];
        const ay = sAy[j];
        const dx = sDx[j];
        const dy = sDy[j];
        let along = ((px - ax) * dx + (py - ay) * dy) * sInv[j];
        if (along < 0) along = 0;
        else if (along > 1) along = 1;
        const ox = px - (ax + along * dx);
        const oy = py - (ay + along * dy);
        const sq = ox * ox + oy * oy;
        if (sq < nearest) {
          nearest = sq;
          limit = nearest * 1.000000000001 + 1e-12;
          best = j;
        }
      }
    } else {
      const right = nRight[node];
      const ey2L = nEy2[left];
      let d2L = ey2L;
      if (ey2L <= limit) {
        const loL = nMinX[left];
        if (px < loL) {
          const ex = loL - px;
          d2L = ey2L + ex * ex;
        } else {
          const hiL = nMaxX[left];
          if (px > hiL) {
            const ex = px - hiL;
            d2L = ey2L + ex * ex;
          }
        }
      }

      const ey2R = nEy2[right];
      let d2R = ey2R;
      if (ey2R <= limit) {
        const loR = nMinX[right];
        if (px < loR) {
          const ex = loR - px;
          d2R = ey2R + ex * ex;
        } else {
          const hiR = nMaxX[right];
          if (px > hiR) {
            const ex = px - hiR;
            d2R = ey2R + ex * ex;
          }
        }
      }

      if (d2L <= limit) {
        if (d2R <= limit) {
          if (d2L <= d2R) {
            bvhStackNode[sp] = right;
            bvhStackD2[sp] = d2R;
            sp += 1;
            node = left;
            continue;
          }
          bvhStackNode[sp] = left;
          bvhStackD2[sp] = d2L;
          sp += 1;
          node = right;
          continue;
        }
        node = left;
        continue;
      }
      if (d2R <= limit) {
        node = right;
        continue;
      }
    }
    let found = false;
    while (sp > 0) {
      sp -= 1;
      if (bvhStackD2[sp] <= limit) {
        node = bvhStackNode[sp];
        found = true;
        break;
      }
    }
    if (!found) break;
  }

  subset.bestIdx = best;
  return nearest;
}

/**
 * Rasterizes one glyph cell directly into the RGB Float32 signed-distance
 * field. Uses scanline-active-edge nonzero winding, per-subset flat BVH
 * distance queries, and exact 1-Lipschitz scanline skipping, preserving the
 * exact subset-and-shift median field.
 */
function rasterizeCell(
  field: Float32Array,
  atlasWidth: number,
  cellX: number,
  cellY: number,
  cellWidth: number,
  cellHeight: number,
  inkExtentLeft: number,
  distanceRange: number,
  segments: FlatSegments,
): void {
  const n = segments.count;
  if (n === 0) return;

  const segAx = segments.ax;
  const segAy = segments.ay;
  const segBx = segments.bx;
  const segBy = segments.by;

  ensureActiveScratch(n);
  const actAx = scratchActAx;
  const actDy = scratchActDy;
  const actC = scratchActC;
  const actDir = scratchActDir;

  const sharedSubset = buildFlatSubsets(segments);
  const sub0 = subsetPool[0];
  const sub1 = subsetPool[1];
  const sub2 = subsetPool[2];
  const rangeSq = distanceRange * distanceRange;
  const satPos = distanceRange + 1;
  const skipThreshold = distanceRange + 1e-6;

  for (let y = 0; y < cellHeight; y += 1) {
    const py = y + 0.5;

    // Collect only segments that straddle scanline `py`.
    let activeCount = 0;
    for (let i = 0; i < n; i += 1) {
      const ay = segAy[i];
      const by = segBy[i];
      if (ay <= py ? by <= py : by > py) {
        continue;
      }
      const ax = segAx[i];
      actAx[activeCount] = ax;
      actDy[activeCount] = by - ay;
      actC[activeCount] = (segBx[i] - ax) * (py - ay);
      actDir[activeCount] = py < by ? 1 : -1;
      activeCount += 1;
    }

    prepareSubsetRow(sub0, py);
    sub0.bestIdx = sub0.rowStartBest;
    if (!sharedSubset) {
      prepareSubsetRow(sub1, py);
      prepareSubsetRow(sub2, py);
      sub1.bestIdx = sub1.rowStartBest;
      sub2.bestIdx = sub2.rowStartBest;
    }

    let rowBase = ((cellY + y) * atlasWidth + cellX) * 3;
    for (let x = 0; x < cellWidth; x += 1) {
      const px = inkExtentLeft + x + 0.5;
      let sign = -1;
      if (activeCount > 0) {
        let winding = 0;
        for (let a = 0; a < activeCount; a += 1) {
          const cross = actC[a] - actDy[a] * (px - actAx[a]);
          if (actDir[a] > 0) {
            if (cross > 0) winding += 1;
          } else if (cross < 0) {
            winding -= 1;
          }
        }
        if (winding !== 0) sign = 1;
      }

      if (sharedSubset) {
        const u = Math.sqrt(evalSubsetDistance(sub0, px, py, Infinity));
        if (x === 0) sub0.rowStartBest = sub0.bestIdx;
        const d = sign * u;
        field[rowBase] = d;
        field[rowBase + 1] = d;
        field[rowBase + 2] = d;
        rowBase += 3;
        const margin = u - skipThreshold;
        if (margin >= 1) {
          let skip = Math.floor(margin);
          const rem = cellWidth - 1 - x;
          if (skip > rem) skip = rem;
          if (skip > 0) {
            if (sign > 0) {
              for (let k = 0; k < skip; k += 1) {
                field[rowBase] = satPos;
                field[rowBase + 1] = satPos;
                field[rowBase + 2] = satPos;
                rowBase += 3;
              }
            } else {
              rowBase += skip * 3;
            }
            x += skip;
          }
        }
      } else {
        const d0Sq = evalSubsetDistance(sub0, px, py, Infinity);
        const d1Sq = evalSubsetDistance(sub1, px, py, Infinity);
        const lo01Sq = d0Sq < d1Sq ? d0Sq : d1Sq;
        const hi01Sq = d0Sq > d1Sq ? d0Sq : d1Sq;
        // When both u0 and u1 are at least distanceRange, any u2 >= max(u0, u1)
        // is the maximum channel and saturates identically to sign * range,
        // without affecting the other two channels.
        const bound2 =
          lo01Sq >= rangeSq ? hi01Sq * 1.000000000001 + 1e-12 : Infinity;
        const d2Sq = evalSubsetDistance(sub2, px, py, bound2);
        if (x === 0) {
          sub0.rowStartBest = sub0.bestIdx;
          sub1.rowStartBest = sub1.bestIdx;
          sub2.rowStartBest = sub2.bestIdx;
        }
        const u0 = Math.sqrt(d0Sq);
        const u1 = Math.sqrt(d1Sq);
        const u2 = Math.sqrt(d2Sq);
        const s0 = sign * u0;
        const s1 = sign * u1;
        const s2 = sign * u2;
        // Sort u0, u1, u2 to get uMin (a) and uMed (b) for exact median + sphere-skip.
        let uMin: number;
        let uMed: number;
        if (u0 <= u1) {
          if (u2 <= u0) {
            uMin = u2;
            uMed = u0;
          } else if (u2 <= u1) {
            uMin = u0;
            uMed = u2;
          } else {
            uMin = u0;
            uMed = u1;
          }
        } else if (u2 <= u1) {
          uMin = u2;
          uMed = u1;
        } else if (u2 <= u0) {
          uMin = u1;
          uMed = u2;
        } else {
          uMin = u1;
          uMed = u0;
        }
        const shift = sign * (uMin - uMed);
        const r = s0 + shift;
        const g = s1 + shift;
        const b = s2 + shift;
        field[rowBase] = r;
        field[rowBase + 1] = g;
        field[rowBase + 2] = b;
        rowBase += 3;

        // Exact 1-Lipschitz sphere-skip along the scanline.
        const margin1 = uMin - skipThreshold;
        if (margin1 >= 1) {
          const marginA = (2 * uMin - uMed - skipThreshold) / 3;
          if (marginA >= 1) {
            let skip = Math.floor(margin1 < marginA ? margin1 : marginA);
            const rem = cellWidth - 1 - x;
            if (skip > rem) skip = rem;
            if (skip > 0) {
              if (sign > 0) {
                for (let k = 0; k < skip; k += 1) {
                  field[rowBase] = satPos;
                  field[rowBase + 1] = satPos;
                  field[rowBase + 2] = satPos;
                  rowBase += 3;
                }
              } else {
                // Background field is already initialized to -(distanceRange + 1).
                rowBase += skip * 3;
              }
              x += skip;
            }
          } else {
            const marginB = (uMed - 2 * uMin - skipThreshold) / 3;
            if (marginB >= 1) {
              let skip = Math.floor(margin1 < marginB ? margin1 : marginB);
              const rem = cellWidth - 1 - x;
              if (skip > rem) skip = rem;
              if (skip > 0) {
                for (let k = 0; k < skip; k += 1) {
                  field[rowBase] = r;
                  field[rowBase + 1] = g;
                  field[rowBase + 2] = b;
                  rowBase += 3;
                }
                x += skip;
              }
            }
          }
        }
      }
    }
  }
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
  const glyph = glyphIndexOf(font, char);
  if (glyph === 0) {
    return undefined;
  }
  return {
    commands: glyphOutline(font, glyph),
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
 * outside the file. Damage inside a table surfaces as the same `FourError`
 * `UNTRUSTED_INPUT_REJECTED`.
 *
 * @param bytes - SFNT TTF or OTF font bytes (TTC, WOFF and WOFF2 need
 * application-side conversion).
 * @param options - Characters, texel density, distance range and limits.
 * @returns The glyph layout with the multi-channel field encoded in RGBA8.
 * @throws RangeError for an invalid option or an atlas past the size limits
 * or the `maximumFieldWork` limit.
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
  const maximumFieldWork =
    options.maximumFieldWork ?? DEFAULT_MAXIMUM_ATLAS_FIELD_WORK;
  if (!(maximumFieldWork > 0)) {
    throw new RangeError(
      `OpenType atlas maximumFieldWork must be positive; got ${String(maximumFieldWork)} (§85).`,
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
    readonly font: SfntFont;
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
  const lineScale = pixelsPerEm / font.unitsPerEm;
  const curveSubdivisions = curveSubdivisionsForPixelsPerEm(pixelsPerEm);
  const ascent = Math.max(1, Math.round(font.ascender * lineScale));
  const descent = Math.max(1, Math.round(-font.descender * lineScale));
  const inset = Math.ceil(distanceRange);

  const packed: PackedGlyph[] = [];
  let inkRight = 0;
  let inkLeft = 0;
  let advanceRight = 0;
  let segmentLimit = MAXIMUM_ATLAS_SEGMENTS;
  for (const char of characters) {
    const link = fontLinks.find(({ font }) => glyphIndexOf(font, char) !== 0);
    if (!link) {
      continue;
    }
    const index = glyphIndexOf(link.font, char);
    const scale = pixelsPerEm / link.font.unitsPerEm;
    const advance = link.font.advanceWidth(index) * scale;
    advanceRight = Math.max(advanceRight, advance);
    const commands = glyphOutline(link.font, index);
    for (const { type } of commands) {
      segmentLimit -= type === "Q" || type === "C" ? curveSubdivisions : 1;
    }
    if (segmentLimit < 0) {
      throw new RangeError(
        `OpenType atlas outlines exceed the ${MAXIMUM_ATLAS_SEGMENTS} segment limit (§85).`,
      );
    }
    const segments = flattenOutlineSegments(
      commands,
      scale,
      descent,
      curveSubdivisions,
    );
    if (segments.count > 0) {
      if (segments.minX < inkLeft) inkLeft = segments.minX;
      if (segments.maxX > inkRight) inkRight = segments.maxX;
    }
    packed.push({
      char,
      glyphIndex: index,
      advance,
      segments,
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

  let segmentCount = 0;
  for (let i = 0; i < packed.length; i += 1) {
    segmentCount += packed[i].segments.count;
  }
  if (segmentCount * cellWidth * cellHeight > maximumFieldWork) {
    throw new RangeError(
      `OpenType atlas needs ${segmentCount} segments × ${cellWidth * cellHeight} texels per cell, which exceeds the ${maximumFieldWork} step limit (§85).`,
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
    if (glyph.segments.count > 0) {
      rasterizeCell(
        field,
        width,
        cellX,
        cellY,
        cellWidth,
        cellHeight,
        inkExtentLeft,
        distanceRange,
        glyph.segments,
      );
    }
    const entry = place(
      index,
      glyph.char,
      glyph.advance,
      glyph.segments.count === 0,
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
  const boxSegments = flattenOutlineSegments(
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
  rasterizeCell(
    field,
    width,
    fallbackCellX,
    fallbackCellY,
    cellWidth,
    cellHeight,
    inkExtentLeft,
    distanceRange,
    boxSegments,
  );
  const fallback = place(fallbackIndex, "", cellWidth, false);

  const layout: GlyphAtlas = {
    width,
    height,
    data: new Uint8Array(0),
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
