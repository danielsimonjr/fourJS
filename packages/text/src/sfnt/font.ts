import { CffOutlines } from "./cff.js";
import { readCharacterMap } from "./cmap.js";
import { readTableDirectory } from "./directory.js";
import { GlyfOutlines } from "./glyf.js";
import type { GlyphOutlines, OpenTypePathCommand } from "./outline.js";
import { WorkBudget } from "./work-budget.js";

const HEAD_MAGIC = 0x5f0f3cf5;

/** The metrics, character map and outlines of one TrueType or OpenType font. */
export interface SfntFont {
  readonly unitsPerEm: number;
  /** Heights above and below the baseline, from `hhea`. */
  readonly ascender: number;
  readonly descender: number;
  /** From `post`, or 0 in a font without that table. */
  readonly underlineThickness: number;
  /** The box around all glyphs, from `head`. */
  readonly boundingBox: {
    readonly xMin: number;
    readonly yMin: number;
    readonly xMax: number;
    readonly yMax: number;
  };
  /** The glyph of each mapped code point, in ascending order. Never glyph 0. */
  readonly characters: ReadonlyMap<number, number>;
  /** The glyph's advance from `hmtx`, in font units. */
  advanceWidth(glyph: number): number;
  /** Decodes a glyph's outline, at the default instance of a variable font. */
  outline(glyph: number): OpenTypePathCommand[];
}

function readOutlines(
  tables: ReadonlyMap<string, DataView>,
  glyphCount: number,
  offsetFormat: number,
  budget: WorkBudget,
): GlyphOutlines {
  const glyf = tables.get("glyf");
  const loca = tables.get("loca");
  if (glyf && loca) {
    return new GlyfOutlines(glyf, loca, offsetFormat, glyphCount, budget);
  }
  const cff = tables.get("CFF ") ?? tables.get("CFF2");
  if (cff) return new CffOutlines(cff, glyphCount, budget);
  throw new Error("The font has no TrueType or CFF outlines");
}

/**
 * Opens an SFNT font from an already-validated table directory.
 *
 * @throws Error for any table that cannot be read.
 */
export function readSfntFontFromTables(
  tables: ReadonlyMap<string, DataView>,
  byteLength: number,
): SfntFont {
  // The directory check guarantees these tables.
  const table = (tag: string): DataView => tables.get(tag) as DataView;
  const head = table("head");
  if (head.getUint32(12) !== HEAD_MAGIC) {
    throw new Error("The head table has the wrong magic number");
  }
  const hhea = table("hhea");
  const glyphCount = table("maxp").getUint16(4);
  const hmtx = table("hmtx");
  const metricCount = Math.min(hhea.getUint16(34), glyphCount);
  if (metricCount === 0 || hmtx.byteLength < metricCount * 4) {
    throw new Error("The hmtx table lacks glyph metrics");
  }
  const outlines = readOutlines(
    tables,
    glyphCount,
    head.getInt16(50),
    new WorkBudget(byteLength),
  );
  const lastMetric = metricCount - 1;
  return {
    unitsPerEm: head.getUint16(18),
    ascender: hhea.getInt16(4),
    descender: hhea.getInt16(6),
    underlineThickness: tables.get("post")?.getInt16(10) ?? 0,
    boundingBox: {
      xMin: head.getInt16(36),
      yMin: head.getInt16(38),
      xMax: head.getInt16(40),
      yMax: head.getInt16(42),
    },
    characters: readCharacterMap(table("cmap"), glyphCount),
    // Glyphs after the last metric share its advance.
    advanceWidth: (glyph) =>
      hmtx.getUint16((glyph < lastMetric ? glyph : lastMetric) * 4),
    outline: (glyph) => outlines.outline(glyph),
  };
}

/**
 * Opens an SFNT font. Outlines are decoded on request, so damage in one glyph
 * appears only when that glyph is read.
 *
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for an impossible table directory.
 * @throws Error for any table that cannot be read.
 */
export function readSfntFont(bytes: Uint8Array): SfntFont {
  return readSfntFontFromTables(readTableDirectory(bytes), bytes.byteLength);
}
