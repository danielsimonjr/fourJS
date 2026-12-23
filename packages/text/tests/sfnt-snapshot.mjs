import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readSfntFont } from "../src/sfnt/font.js";

/** Reads one font of tests/fixtures/fonts. */
export const fixtureFont = (name) =>
  new Uint8Array(
    readFileSync(
      new URL(`../../../tests/fixtures/fonts/${name}`, import.meta.url),
    ),
  );

/** Everything the reader returns for one font, as plain data. */
export function snapshot(bytes) {
  const font = readSfntFont(bytes);
  const glyphs = Math.max(0, ...font.characters.values()) + 1;
  const indices = Array.from({ length: glyphs }, (_, glyph) => glyph);
  return {
    metrics: [font.unitsPerEm, font.ascender, font.descender],
    underlineThickness: font.underlineThickness,
    boundingBox: { ...font.boundingBox },
    characters: [...font.characters],
    advances: indices.map((glyph) => font.advanceWidth(glyph)),
    outlines: indices.map((glyph) => font.outline(glyph)),
  };
}

/**
 * The same data from opentype.js 2.0.2. To record it again, follow
 * tools/reference/README.md and pass one of these callbacks to `reference`:
 *
 *     () => openTypeSnapshot(parse(bytes.slice().buffer))
 *     () => hashed(openTypeSnapshot(parse(bytes.slice().buffer)))
 *
 * `parse` comes from `opentype.js/dist/opentype.mjs`.
 */
export function openTypeSnapshot(font) {
  // Glyph 0 is the missing glyph, so codes mapped to it are not characters.
  const characters = Object.entries(font.tables.cmap.glyphIndexMap)
    .map(([code, glyph]) => [Number(code), glyph])
    .filter(([, glyph]) => glyph !== 0);
  const glyphs = Math.max(0, ...characters.map(([, glyph]) => glyph)) + 1;
  const indices = Array.from({ length: glyphs }, (_, glyph) => glyph);
  const { xMin, yMin, xMax, yMax } = font.tables.head;
  return {
    metrics: [font.unitsPerEm, font.ascender, font.descender],
    underlineThickness: font.tables.post.underlineThickness,
    boundingBox: { xMin, yMin, xMax, yMax },
    characters,
    // Decoding a CFF outline replaces the advance, so read all of them first.
    advances: indices.map((glyph) => font.glyphs.get(glyph).advanceWidth),
    outlines: indices.map((glyph) =>
      font.glyphs.get(glyph).path.commands.map((command) => ({ ...command })),
    ),
  };
}

const HASHED_GLYPHS = 256;

/** Replaces the outlines and characters by hashes, so a whole font stays small. */
export function hashed({ characters, advances, outlines, ...rest }) {
  const hash = (value) =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const sorted = outlines.map((commands) =>
    commands.map(({ type, x1, y1, x2, y2, x, y }) => [
      type,
      x1,
      y1,
      x2,
      y2,
      x,
      y,
    ]),
  );
  return {
    ...rest,
    glyphs: outlines.length,
    characters: hash(characters),
    advances: hash(advances),
    outlines: Array.from(
      { length: Math.ceil(sorted.length / HASHED_GLYPHS) },
      (_, block) =>
        hash(sorted.slice(block * HASHED_GLYPHS, (block + 1) * HASHED_GLYPHS)),
    ),
  };
}
