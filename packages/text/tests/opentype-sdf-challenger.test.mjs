/**
 * Adversarial ("challenger") checks for the #1410b font-to-distance-field
 * generator, `createOpenTypeMsdfAtlas`, and the bounded decode behind it.
 *
 * Each test states a property the packet's PR description or its doc comments
 * claim, and fails when the implementation does not hold it. Tests whose target
 * is a real defect are left failing on purpose — this file is the record of what
 * a reviewer has to fix, not a gate the implementation currently passes.
 *
 * The PR's own gates live in `opentype-sdf.test.mjs` and are untouched here.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isFourError } from "@fourjs/core";
import {
  createOpenTypeMsdfAtlas,
  curveSubdivisionsForPixelsPerEm,
  openTypeGlyphOutline,
  parseOpenTypeTypeface,
} from "../src/opentype.js";

const fontBytes = (name) =>
  new Uint8Array(
    readFileSync(
      new URL("../../../tests/fixtures/fonts/" + name, import.meta.url),
    ),
  );

const medianOfThree = (a, b, c) =>
  Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

/** One 8-bit encode step, in atlas texels, for a distance range. */
const encodeStep = (range) => (2 * range) / 255;

/** Signed distance one stored texel decodes to through the median. */
const decodedDistance = (atlas, texel, range) => {
  const channels = [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
  return (
    (medianOfThree(channels[0], channels[1], channels[2]) - 0.5) * 2 * range
  );
};

/** Signed distance at cell-local texel centre (x, y) of one glyph entry. */
const cellDistance = (atlas, entry, x, y, range) =>
  decodedDistance(
    atlas,
    ((entry.y + y) * atlas.width + entry.x + x) * 4,
    range,
  );

/**
 * The SFNT table directory of a fixture font, keyed by tag. Mutations below are
 * expressed against these offsets so a fixture change shows up as a failed
 * lookup rather than a silently different byte being corrupted.
 */
function sfnt(file) {
  const bytes = fontBytes(file);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4);
  const tables = {};
  for (let index = 0; index < count; index += 1) {
    const record = 12 + index * 16;
    const tag = String.fromCharCode(
      bytes[record],
      bytes[record + 1],
      bytes[record + 2],
      bytes[record + 3],
    );
    tables[tag] = {
      record,
      offset: view.getUint32(record + 8),
      length: view.getUint32(record + 12),
    };
  }
  return { bytes, view, count, tables };
}

/** The byte offset of one glyph record inside `glyf`, via the short `loca`. */
const glyphOffset = (view, tables, index) =>
  tables.glyf.offset + view.getUint16(tables.loca.offset + index * 2) * 2;

describe("the §96 refusal contract covers the glyph data, not only the directory", () => {
  /**
   * The PR states: "anything the vendor parser itself refuses is wrapped in
   * the same code". `decodeOpenTypeFont` wraps `parse()` only. A font whose
   * SFNT directory is well formed but whose `glyf` payload is not parses fine,
   * and the failure happens later, inside `glyph.path` — where the vendor's
   * own `RangeError`/`TypeError` reaches the caller unwrapped. An application
   * that catches the documented `FourError` (the whole point of §96's code)
   * sees an unexpected error class instead.
   */
  const expectRefusedAsFourError = (thrower) => {
    let thrown;
    try {
      thrower();
    } catch (error) {
      thrown = error;
    }
    expect(thrown, "the bytes must be refused, not accepted").toBeDefined();
    expect(
      isFourError(thrown),
      `refused with ${thrown.constructor.name} (${String(thrown.message)}), not FourError`,
    ).toBe(true);
    expect(thrown.code).toBe("UNTRUSTED_INPUT_REJECTED");
  };

  it("wraps a glyph whose numberOfContours runs past the glyph's bytes", () => {
    const { bytes, view, tables } = sfnt("noto-geometry.ttf");
    const mutated = new Uint8Array(bytes);
    new DataView(mutated.buffer).setInt16(glyphOffset(view, tables, 3), 32767);
    expectRefusedAsFourError(() =>
      createOpenTypeMsdfAtlas(mutated, { characters: "B", pixelsPerEm: 16 }),
    );
  });

  it("wraps a glyph whose numberOfContours is a negative value other than -1", () => {
    const { bytes, view, tables } = sfnt("noto-geometry.ttf");
    const mutated = new Uint8Array(bytes);
    new DataView(mutated.buffer).setInt16(glyphOffset(view, tables, 3), -7);
    expectRefusedAsFourError(() =>
      createOpenTypeMsdfAtlas(mutated, { characters: "B", pixelsPerEm: 16 }),
    );
  });

  it("carries the same refusal through parseOpenTypeTypeface and openTypeGlyphOutline", () => {
    // All three entry points route through `decodeOpenTypeFont`, so all three
    // must honour the same code — and all three currently let the vendor error
    // through.
    const { bytes, view, tables } = sfnt("noto-geometry.ttf");
    const mutated = new Uint8Array(bytes);
    new DataView(mutated.buffer).setInt16(glyphOffset(view, tables, 3), 32767);
    expectRefusedAsFourError(() => parseOpenTypeTypeface(mutated));
    expectRefusedAsFourError(() => openTypeGlyphOutline(mutated, "B"));
  });
});

describe("an accepted font yields real metrics", () => {
  /**
   * `decodeOpenTypeFont` guards `unitsPerEm` and nothing else. A font with no
   * `hhea` table still parses; the vendor parser leaves `ascender` and
   * `descender` undefined, the generator turns them into `NaN`, and the result
   * is a 1-texel-tall atlas whose `ascent`, `descent`, `cellHeight`,
   * `lineHeight`, `v0` and `v1` are all `NaN`. Nothing throws, so the failure
   * surfaces as invisible text in whatever lays the atlas out.
   */
  it("refuses a font with no hhea table rather than emitting NaN metrics", () => {
    const { bytes, tables } = sfnt("noto-geometry.ttf");
    const mutated = new Uint8Array(bytes);
    for (let index = 0; index < 4; index += 1) {
      mutated[tables.hhea.record + index] = "hheX".charCodeAt(index);
    }

    let atlas;
    let thrown;
    try {
      atlas = createOpenTypeMsdfAtlas(mutated, {
        characters: "B",
        pixelsPerEm: 32,
        distanceRange: 2,
      });
    } catch (error) {
      thrown = error;
    }

    if (thrown) {
      // Refusing the font is an acceptable answer; emitting NaN metrics is not.
      expect(isFourError(thrown)).toBe(true);
      return;
    }
    const entry = atlas.glyphs.get("B");
    for (const [name, value] of [
      ["ascent", atlas.ascent],
      ["descent", atlas.descent],
      ["cellHeight", atlas.cellHeight],
      ["lineHeight", atlas.lineHeight],
      ["v0", entry.v0],
      ["v1", entry.v1],
    ]) {
      expect(Number.isFinite(value), `${name} is ${String(value)}`).toBe(true);
    }
  });
});

describe("the fallback box a missing character draws is solid", () => {
  /**
   * The PR and the doc comment both claim "one filled fallback box" for
   * characters the font does not map. The box is the cell inset by
   * `ceil(distanceRange)` from the ascent and the descent, and the cell is not
   * grown to make room, so the inset can consume the whole box.
   *
   * `opentype-sdf.test.mjs` asserts the box's centre saturates at full ink —
   * but only at `pixelsPerEm: 32, distanceRange: 2`, where the cell is 43
   * texels tall and the inset is 2. At the *documented defaults* (16 texels/em,
   * range 4) the box is 14 texels tall inside a 22-texel cell: every texel is
   * within the encode range of an edge, the centre decodes to 3.50 of a 4.0
   * range, and no texel saturates. The box renders as a soft blob.
   */
  const fallbackStats = (atlas) => {
    const range = atlas.distanceRange;
    const step = encodeStep(range);
    const box = atlas.fallback;
    let fullyInked = 0;
    let anyInk = 0;
    let maximum = -Infinity;
    for (let y = 0; y < box.height; y += 1) {
      for (let x = 0; x < box.width; x += 1) {
        const distance = cellDistance(atlas, box, x, y, range);
        maximum = Math.max(maximum, distance);
        if (distance >= range - step) fullyInked += 1;
        if (distance > 0) anyInk += 1;
      }
    }
    return { range, step, fullyInked, anyInk, maximum, box };
  };

  it("draws at least one fully-inked texel at the documented default options", () => {
    const atlas = createOpenTypeMsdfAtlas(fontBytes("noto-geometry.ttf"), {
      characters: "B ",
    });
    const stats = fallbackStats(atlas);
    // Guard the premise: these are the documented defaults.
    expect(stats.range).toBe(4);
    expect(atlas.ascent + atlas.descent).toBe(atlas.cellHeight);
    expect(
      stats.fullyInked,
      `fallback box ${stats.box.width}x${stats.box.height}: peak ${stats.maximum.toFixed(3)} of a ${stats.range} range, ${stats.fullyInked} full-ink texels`,
    ).toBeGreaterThan(0);
  });

  it("does not let the inset invert the box into an empty cell", () => {
    // ppe 6 gives an 8-texel cell. `cellWidth` is floored at `2 * inset + 1`,
    // so the box is always at least one texel wide — but `cellHeight` is
    // `ascent + descent` with no such floor, so inset 4 leaves a box whose top
    // (2) sits on its floor (2): zero height, zero inked texels. §56's
    // visible-missing-glyph rule silently becomes an invisible one, while the
    // same options on the width axis produce a 1-texel box.
    const atlas = createOpenTypeMsdfAtlas(fontBytes("noto-geometry.ttf"), {
      characters: "B ",
      pixelsPerEm: 6,
      distanceRange: 4,
    });
    expect(atlas.cellHeight).toBeGreaterThanOrEqual(2 * 4 + 1);
    const stats = fallbackStats(atlas);
    expect(
      stats.anyInk,
      `cell ${atlas.cellWidth}x${atlas.cellHeight} inset by 4: box top ${atlas.ascent - 4} is not above its floor ${4 - atlas.descent}, ${stats.anyInk} inked texels`,
    ).toBeGreaterThan(0);
  });
});

describe("the cell is sized for the ink the glyph actually draws", () => {
  /**
   * `cellWidth` is `max(advanceRight, inkRight) + inset` — ink to the *right*
   * of the pen origin only. A glyph with a negative left side bearing draws
   * left of x = 0; the generator's own flattened outline reaches negative cell
   * coordinates and falls outside the cell it rasterizes, so the field clamps
   * it empty and the rendered glyph loses the overhang. 402 of
   * NotoSans-Regular's mapped glyphs have ink left of the pen origin.
   *
   * The doc comment acknowledges that ink "left of the pen origin … saturates
   * at the cell boundary", but it also claims the glyph "keeps its pen-relative
   * bearings" and that the cell exists so "a `layoutText` quad samples the whole
   * cell" — a quad that samples a cell smaller than the ink cannot draw the
   * glyph. For `J` at 64 texels/em the outline reaches x = -4.99 and 6.8% of
   * the glyph's ink area sits left of the cell.
   */
  it("covers a negative-left-side-bearing glyph's overhang", () => {
    const bytes = fontBytes("NotoSans-Regular.ttf");
    const pixelsPerEm = 64;
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: "J",
      pixelsPerEm,
      distanceRange: 2,
    });
    const entry = atlas.glyphs.get("J");
    const outline = openTypeGlyphOutline(bytes, "J");
    const scale = pixelsPerEm / outline.unitsPerEm;

    // Control points bound the curve, so this is a lower bound on the reach.
    let inkLeft = Infinity;
    for (const command of outline.commands) {
      for (const key of ["x", "x1", "x2"]) {
        if (typeof command[key] === "number") {
          inkLeft = Math.min(inkLeft, command[key] * scale);
        }
      }
    }
    expect(inkLeft, "the fixture glyph has a real overhang").toBeLessThan(-4);

    // The atlas cell extends leftBearing texels past the pen; ink must fit inside.
    expect(atlas.leftBearing).toBeGreaterThanOrEqual(-inkLeft - 1e-6);
    expect(
      inkLeft + atlas.leftBearing,
      `outline ink at ${inkLeft.toFixed(2)} plus left bearing ${atlas.leftBearing} still sits left of the cell`,
    ).toBeGreaterThanOrEqual(-1e-9);
  });

  /**
   * The same defect where `layoutText` sees it: the quad covers
   * `[penX, penX + cellWidth * scale]`, and the cell begins at cell-local
   * x = 0, so ink at negative cell x is outside every quad this atlas draws —
   * not merely clipped at the atlas edge.
   */
  it("keeps the glyph inside the quad layoutText draws for it", () => {
    const bytes = fontBytes("NotoSans-Regular.ttf");
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: "J",
      pixelsPerEm: 64,
      distanceRange: 2,
    });
    const entry = atlas.glyphs.get("J");
    const outline = openTypeGlyphOutline(bytes, "J");
    const scale = 64 / outline.unitsPerEm;
    let inkLeft = Infinity;
    for (const command of outline.commands) {
      for (const key of ["x", "x1", "x2"]) {
        if (typeof command[key] === "number") {
          inkLeft = Math.min(inkLeft, command[key] * scale);
        }
      }
    }
    expect(
      atlas.leftBearing,
      `\`J\`'s ink reaches ${inkLeft.toFixed(2)} texels left of the pen; the ${entry.width}-texel cell must extend far enough left for layoutText's quad`,
    ).toBeGreaterThanOrEqual(-inkLeft - 1e-6);
  });
});

describe("the flattening bound the package gate states is a bound on the generator", () => {
  /**
   * `FLATTENING_BOUND = 0.08` in `opentype-sdf.test.mjs` is documented as "the
   * furthest the generator's fixed 16-segment Bézier flattening sits from the
   * true curve … measured against a 512-segment independent flattening on these
   * two fonts", taken at one density (CFF `C` at 32 texels/em). A fixed
   * subdivision count's deviation from the curve scales with the glyph's texel
   * size, so the bound is exceeded at densities the generator accepts without
   * complaint — including the 64 texels/em the browser fixture itself uses.
   */
  const flattenDeviation = (file, char, pixelsPerEm) => {
    const bytes = fontBytes(file);
    const outline = openTypeGlyphOutline(bytes, char);
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: char,
      pixelsPerEm,
      distanceRange: 2,
    });
    const scale = pixelsPerEm / outline.unitsPerEm;

    const flatten = (count) => {
      const contours = [];
      let current = [];
      let x = 0;
      let y = 0;
      const push = (px, py) => {
        x = px;
        y = py;
        current.push({ x: px, y: py });
      };
      const flush = () => {
        if (current.length > 1) contours.push(current);
        current = [];
      };
      for (const command of outline.commands) {
        if (command.type === "M") {
          flush();
          push(command.x * scale, command.y * scale + atlas.descent);
        } else if (command.type === "L") {
          push(command.x * scale, command.y * scale + atlas.descent);
        } else if (command.type === "Q") {
          const x0 = x;
          const y0 = y;
          const cx = command.x1 * scale;
          const cy = command.y1 * scale + atlas.descent;
          const ex = command.x * scale;
          const ey = command.y * scale + atlas.descent;
          for (let step = 1; step <= count; step += 1) {
            const t = step / count;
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
          const c1y = command.y1 * scale + atlas.descent;
          const c2x = command.x2 * scale;
          const c2y = command.y2 * scale + atlas.descent;
          const ex = command.x * scale;
          const ey = command.y * scale + atlas.descent;
          for (let step = 1; step <= count; step += 1) {
            const t = step / count;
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
    };

    const generatorSubdivisions = curveSubdivisionsForPixelsPerEm(pixelsPerEm);
    const segments = [];
    for (const contour of flatten(generatorSubdivisions)) {
      for (let index = 0; index < contour.length; index += 1) {
        const a = contour[index];
        const b = contour[(index + 1) % contour.length];
        segments.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
      }
    }
    const pointDistance = (px, py, segment) => {
      const dx = segment.bx - segment.ax;
      const dy = segment.by - segment.ay;
      const span = dx * dx + dy * dy;
      const along =
        span === 0
          ? 0
          : Math.max(
              0,
              Math.min(
                1,
                ((px - segment.ax) * dx + (py - segment.ay) * dy) / span,
              ),
            );
      return Math.hypot(
        px - (segment.ax + along * dx),
        py - (segment.ay + along * dy),
      );
    };

    let worst = 0;
    for (const contour of flatten(4096)) {
      for (const point of contour) {
        let nearest = Infinity;
        for (const segment of segments) {
          nearest = Math.min(nearest, pointDistance(point.x, point.y, segment));
        }
        worst = Math.max(worst, nearest);
      }
    }
    return worst;
  };

  it("holds at the density the gate measures (CFF C at 32 texels/em)", () => {
    // Guard the premise: this is the density the PR's number came from.
    expect(flattenDeviation("cubic-test.otf", "C", 32)).toBeLessThanOrEqual(
      0.08,
    );
  });

  it("holds at the 64 texels/em the generator accepts", () => {
    const deviation = flattenDeviation("cubic-test.otf", "C", 64);
    expect(
      deviation,
      `flattening sits ${deviation.toFixed(4)} texels from the curve at 64 texels/em; the derived 0.08 ceiling is max||B''||/(8 n²) at n≥17 and one encode step is ${encodeStep(2).toFixed(4)}`,
    ).toBeLessThanOrEqual(0.08);
  });
});

describe("the three channels stay distinguishable on ordinary glyphs", () => {
  /**
   * `opentype-sdf.test.mjs` pins the multi-channel construction with a
   * "spread" gate: the mean of the three channels must differ from their
   * median by more than 0.5 texels somewhere in the cell, so a generator that
   * stored one distance in all three channels fails. That gate runs on
   * `noto-geometry.ttf`'s `B` and `cubic-test.otf`'s `C` only.
   *
   * It does not generalise. `channelField` adds one shared shift to all three
   * channels, chosen so the median equals the exact distance — so the raw
   * subsets only differ where their *pre-shift* distances disagree near a
   * sharp far-edge leak. A glyph with no such corner collapses the spread below
   * the gate: `8` reaches 0.235 and `o` 0.277 on the same font family the
   * packet ships, against the gate's 0.5 and the browser gate's 1.0.
   */
  const meanVsMedianSpread = (char, pixelsPerEm) => {
    const atlas = createOpenTypeMsdfAtlas(fontBytes("NotoSans-Regular.ttf"), {
      characters: char,
      pixelsPerEm,
      distanceRange: 2,
    });
    const entry = atlas.glyphs.get(char);
    const range = atlas.distanceRange;
    let spread = 0;
    for (let y = 0; y < entry.height; y += 1) {
      for (let x = 0; x < entry.width; x += 1) {
        const texel = ((entry.y + y) * atlas.width + entry.x + x) * 4;
        const channels = [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
        const decoded = (medianOfThree(...channels) - 0.5) * 2 * range;
        const mean =
          ((channels[0] + channels[1] + channels[2]) / 3 - 0.5) * 2 * range;
        spread = Math.max(spread, Math.abs(mean - decoded));
      }
    }
    return spread;
  };

  it("holds the package gate's spread on the fixture glyph it was measured on", () => {
    // Guard the premise: 1.33 is the number the PR reports for `B`.
    expect(meanVsMedianSpread("B", 64)).toBeGreaterThan(0.5);
  });

  it("holds it on glyphs without the fixture's far-edge leak", () => {
    const failing = [];
    for (const char of ["8", "o", "s"]) {
      const spread = meanVsMedianSpread(char, 64);
      if (spread <= 0.5)
        failing.push(`${JSON.stringify(char)}: ${spread.toFixed(3)}`);
    }
    expect(
      failing,
      `glyphs whose mean-vs-median spread is at or below the package gate's 0.5:\n  ${failing.join("\n  ")}`,
    ).toEqual([]);
  });
});

describe("the browser fixture's oracle is independent of the generator", () => {
  /**
   * The PR calls the browser oracle "independent" and says it "shares only the
   * parsed outline commands with the code under test". It also shares the
   * flattening: `opentype-sdf-expected.mjs` exports `CURVE_SUBDIVISIONS = 16`
   * documented as "the same fixed count the generator documents; keep the two
   * in step", and `flattenCommands` uses it. The package test uses 512
   * subdivisions, but the GPU comparison runs generator and oracle through the
   * identical 16-segment flattening — so the flattening error measured above is
   * invisible to the one gate that runs on real hardware.
   */
  it("flattens the oracle finer than the generator it checks", async () => {
    const expected =
      await import("../../../tests/browser/fixtures/opentype-sdf-expected.mjs");
    const { curveSubdivisionsForPixelsPerEm } =
      await import("../src/opentype.js");
    expect(
      expected.CURVE_SUBDIVISIONS,
      "the browser oracle must flatten finer than the generator at the fixture density",
    ).toBeGreaterThan(curveSubdivisionsForPixelsPerEm(64));
  });
});
