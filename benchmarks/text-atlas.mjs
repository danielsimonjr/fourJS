// Run after building with node benchmarks/text-atlas.mjs (#1809).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { measurementFlags } from "./lib/invocation.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createOpenTypeMsdfAtlas,
  DEFAULT_MAXIMUM_ATLAS_FIELD_WORK,
  parseOpenTypeTypeface,
} from "../packages/text/dist/opentype.js";
import { readSfntFont } from "../packages/text/dist/sfnt/font.js";
import {
  cmapGroups,
  cmapTable,
  simpleGlyph,
  trueTypeFont,
} from "../packages/text/tests/sfnt-builder.mjs";
import { hostRecord, measure, summarize, writeResult } from "./harness.mjs";

// Use the actual budget check instead of duplicating shaping, flattening,
// cell sizing and power-of-two packing. Never render an expensive field to
// discover its cost. Any change to the diagnostic must fail loudly.
function fieldCost(font, options) {
  try {
    createOpenTypeMsdfAtlas(font, { ...options, maximumFieldWork: 1 });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    const work = /needs (\d+) segments × (\d+) texels per cell/.exec(
      error.message,
    );
    if (work) {
      const segments = Number(work[1]);
      const cellTexels = Number(work[2]);
      return { segments, cellTexels, pairs: segments * cellTexels };
    }
    const area =
      /atlas (\d+) × (\d+) texels exceeds the \d+-texel area limit/.exec(
        error.message,
      );
    if (area)
      return {
        refused: "area",
        width: Number(area[1]),
        height: Number(area[2]),
      };
    throw error;
  }
  throw new Error("Expected a nonempty field to exceed one step");
}

function scenarios() {
  const rows = [];
  for (const file of [
    "NotoSans-Regular.ttf",
    "NotoSansArabic-Regular.ttf",
    "dejavu-shaping.ttf",
    "noto-geometry.ttf",
    "cubic-test.otf",
    "noto-sans-cff.otf",
    "noto-sans-jp-cid.otf",
  ]) {
    const font = readFileSync(
      new URL("../tests/fixtures/fonts/" + file, import.meta.url),
    );
    const fontHash = createHash("sha256").update(font).digest("hex");
    const codes = [...readSfntFont(font).characters.keys()]
      .filter((c) => c >= 32 && (c < 127 || c >= 160))
      .sort((a, b) => a - b);
    for (const glyphs of codes.length > 512 ? [256, 512] : [codes.length]) {
      const characters = String.fromCodePoint(...codes.slice(0, glyphs));
      for (const pixelsPerEm of [16, 32, 64, 128]) {
        const options = { characters, pixelsPerEm };
        const cost = fieldCost(font, options);
        const row = {
          scenario: file + "@" + pixelsPerEm,
          fontHash,
          glyphs,
          pixelsPerEm,
          ...cost,
        };
        if (cost.pairs && cost.pairs <= 2 ** 22) {
          // Check the exact inclusive boundary against the default output.
          const atlas = createOpenTypeMsdfAtlas(font, options);
          assert.equal(atlas.glyphs.size, glyphs);
          const build = () =>
            createOpenTypeMsdfAtlas(font, {
              ...options,
              maximumFieldWork: cost.pairs,
            });
          assert.deepEqual(build().data, atlas.data);
          const { measured } = measure(build, {
            warmupIterations: 1,
            measuredIterations: 3,
          });
          rows.push({
            ...row,
            atlasBytes: atlas.data.byteLength,
            build: summarize(measured),
          });
        } else rows.push(row);
      }
    }
  }
  return rows;
}

// Both modes parse the same SFNT and exercise typeface lookup. The expanded
// control additionally materializes an ordinary Map of character to glyph ID.
// It isolates this one cost and does not emulate a historical typeface parser.
function peakRss(mode) {
  const glyph = simpleGlyph([
    [0, 0, true],
    [0, 100, true],
    [100, 100, true],
    [100, 0, true],
  ]);
  const bytes = trueTypeFont({
    glyphs: [[], glyph],
    cmap: cmapTable([3, 10, cmapGroups(13, [[0, 0x10ffff, 1]])]),
  });
  const { characters } = readSfntFont(bytes);
  const face = parseOpenTypeTypeface(bytes);
  const map = mode === "expanded" ? new Map(characters) : characters;
  assert.equal(map.size, 0x110000);
  for (let code = 0; code < map.size; code++) {
    if (map.get(code) !== 1) throw new Error("Missing code point " + code);
  }
  assert.equal(face.paths("A😀\u{10ffff}").length, 3);
  return process.resourceUsage().maxRSS * 1024;
}

function compareStorage() {
  const results = [];
  for (const implementation of ["ranges", "expanded"]) {
    const values = Array.from({ length: 3 }, () =>
      Number(
        execFileSync(
          process.execPath,
          [
            ...measurementFlags,
            fileURLToPath(import.meta.url),
            "--storage",
            implementation,
          ],
          { encoding: "utf8", timeout: 30000 },
        ),
      ),
    );
    assert.ok(
      values.every((value) => Number.isSafeInteger(value) && value > 0),
    );
    results.push({
      implementation,
      samples: values.length,
      peakRssBytes: values,
      medianPeakRssBytes: [...values].sort((a, b) => a - b)[1],
    });
  }
  return results;
}

if (process.argv[2] === "--storage") {
  console.log(peakRss(process.argv[3]));
} else {
  const storage = compareStorage();
  const rows = scenarios();
  const record = {
    benchmark: "text-atlas",
    recordedAt: new Date().toISOString(),
    ...hostRecord(),
    defaultPairs: DEFAULT_MAXIMUM_ATLAS_FIELD_WORK,
    note: "Budgeted segment and cell texel pairs. Build timings include parsing, omit file I/O and cover rows up to 2^22 pairs. Format 13 peak RSS is per fresh child process.",
    rows,
    storage,
  };
  console.log(writeResult(record.benchmark, record));
}
