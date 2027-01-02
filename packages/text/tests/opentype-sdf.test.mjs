import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isFourError } from "@fourjs/core";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { simpleGlyph, trueTypeFont } from "./sfnt-builder.mjs";
import {
  IdentityShapingEngine,
  buildGlyphAtlas,
  layoutText,
} from "../src/index.js";
import {
  createOpenTypeMsdfAtlas,
  edgeSubsets,
  openTypeGlyphOutline,
  parseOpenTypeTypeface,
} from "../src/opentype.js";

const fontBytes = (name) =>
  new Uint8Array(
    readFileSync(
      new URL("../../../tests/fixtures/fonts/" + name, import.meta.url),
    ),
  );

// Outlines and glyph indices read by opentype.js 2.0.2.
const reference = recorded(import.meta.url);

const MSDF_RANGE = 2;
// One 8-bit encode step, in atlas texels: channels encode distance/(2·range)+0.5.
const ENCODE_STEP = (2 * MSDF_RANGE) / 255;
/**
 * Chord-sagitta ceiling in atlas texels: a cubic of `max||B''|| ≈ 177.02`
 * (fixture C at 32 texels/em) with `n = 17` sits at most
 * `max||B''|| / (8 n²) = 0.0766` from its chord; a quadratic at the same
 * density is `||Δ|| / (4 n²) ≤ 0.003`. The 0.08 ceiling is that cubic bound
 * rounded up; the encode step is added separately. The oracle flattens at
 * 512 segments so its own sagitta is ~10⁻⁴ of the generator's.
 */
const FLATTENING_BOUND = 0.08;

const medianOfThree = (a, b, c) =>
  Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
const medianDistance = (channels, range) =>
  (medianOfThree(channels[0], channels[1], channels[2]) - 0.5) * 2 * range;
const meanDistance = (channels, range) =>
  ((channels[0] + channels[1] + channels[2]) / 3 - 0.5) * 2 * range;

/**
 * The test's own distance oracle: the same outline flattened at 512 segments
 * per Bézier — well past the generator's 16 — with its own segment distance
 * and nonzero-winding inside test. Its outline is a recording, so it shares
 * nothing with the code under test.
 */
function oracleContours(outline, pixelsPerEm, baseline) {
  const scale = pixelsPerEm / outline.unitsPerEm;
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
      push(command.x * scale, command.y * scale + baseline);
    } else if (command.type === "L") {
      push(command.x * scale, command.y * scale + baseline);
    } else if (command.type === "Q") {
      const x0 = x,
        y0 = y;
      const cx = command.x1 * scale,
        cy = command.y1 * scale + baseline;
      const ex = command.x * scale,
        ey = command.y * scale + baseline;
      for (let step = 1; step <= 512; step++) {
        const t = step / 512,
          u = 1 - t;
        push(
          u * u * x0 + 2 * u * t * cx + t * t * ex,
          u * u * y0 + 2 * u * t * cy + t * t * ey,
        );
      }
    } else if (command.type === "C") {
      const x0 = x,
        y0 = y;
      const c1x = command.x1 * scale,
        c1y = command.y1 * scale + baseline;
      const c2x = command.x2 * scale,
        c2y = command.y2 * scale + baseline;
      const ex = command.x * scale,
        ey = command.y * scale + baseline;
      for (let step = 1; step <= 512; step++) {
        const t = step / 512,
          u = 1 - t;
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

// Segments farther than the encoded range above or below a row cannot
// change its clamped distances or cross its winding ray.
function segmentsForRow(py, contours) {
  const segments = [];
  for (const contour of contours) {
    for (let index = 0; index < contour.length; index++) {
      const a = contour[index];
      const b = contour[(index + 1) % contour.length];
      if (
        Math.min(a.y, b.y) <= py + MSDF_RANGE &&
        Math.max(a.y, b.y) >= py - MSDF_RANGE
      )
        segments.push({ a, b });
    }
  }
  return segments;
}

function oracleDistance(px, py, segments) {
  let boundary = MSDF_RANGE;
  let winding = 0;
  for (const { a, b } of segments) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const span = dx * dx + dy * dy;
    const along =
      span === 0
        ? 0
        : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / span));
    boundary = Math.min(
      boundary,
      Math.hypot(px - (a.x + along * dx), py - (a.y + along * dy)),
    );
    if (a.y <= py ? b.y <= py : b.y > py) continue;
    const cross = dx * (py - a.y) - dy * (px - a.x);
    if (py < b.y && cross > 0) winding += 1;
    else if (py >= b.y && cross < 0) winding -= 1;
  }
  return winding !== 0 ? boundary : -boundary;
}

const cases = [
  ["noto-geometry.ttf", "B"],
  ["cubic-test.otf", "C"],
];

describe("the OpenType font-to-distance-field generator", () => {
  it("encodes the same point distance for a collapsed contour and repeated vertices", () => {
    const point = [250, 250, true];
    const bytes = trueTypeFont({
      glyphs: [[], simpleGlyph([point]), simpleGlyph(Array(9).fill(point))],
    });
    // A two-segment outline shares a distance field across channels. Repeating
    // the point forces a spatial index with no extent and two empty wedges.
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: "AB",
      pixelsPerEm: 32,
      distanceRange: MSDF_RANGE,
    });
    for (const cell of atlas.glyphs.values()) {
      let worst = 0;
      for (let y = 0; y < cell.height; y++) {
        for (let x = 0; x < cell.width; x++) {
          const texel = ((cell.y + y) * atlas.width + cell.x + x) * 4;
          const exact = -Math.min(
            MSDF_RANGE,
            Math.hypot(x + 0.5 - 8, y + 0.5 - 8 - atlas.descent),
          );
          for (let i = 0; i < 3; i++) {
            const distance =
              ((atlas.data[texel + i] / 255) * 2 - 1) * MSDF_RANGE;
            worst = Math.max(worst, Math.abs(distance - exact));
          }
        }
      }
      expect(worst).toBeLessThanOrEqual(ENCODE_STEP);
    }
  });

  it.each(cases)(
    "encodes the exact outline distance behind the median for %s",
    (file, char) => {
      const bytes = fontBytes(file);
      const atlas = createOpenTypeMsdfAtlas(bytes, {
        characters: char,
        pixelsPerEm: file === "noto-geometry.ttf" ? 64 : 32,
        distanceRange: MSDF_RANGE,
      });
      const cell = atlas.glyphs.get(char);
      expect(cell).toBeDefined();
      const contours = oracleContours(
        reference(`outline of ${char} in ${file}`),
        file === "noto-geometry.ttf" ? 64 : 32,
        atlas.descent,
      );
      expect(atlas.ascent + atlas.descent).toBe(atlas.cellHeight);
      expect(atlas.lineHeight).toBe(atlas.cellHeight);
      for (const side of [atlas.width, atlas.height]) {
        expect(Math.log2(side) % 1).toBe(0);
      }
      let worst = 0;
      let spread = 0;
      let saturatedInside = 0;
      let saturatedOutside = 0;
      for (let y = 0; y < cell.height; y++) {
        const segments = segmentsForRow(y + 0.5, contours);
        for (let x = 0; x < cell.width; x++) {
          const texel = ((cell.y + y) * atlas.width + cell.x + x) * 4;
          const channels = [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
          const decoded = medianDistance(channels, MSDF_RANGE);
          const exact = oracleDistance(x + 0.5, y + 0.5, segments);
          worst = Math.max(worst, Math.abs(decoded - exact));
          spread = Math.max(
            spread,
            Math.abs(meanDistance(channels, MSDF_RANGE) - decoded),
          );
          if (exact >= MSDF_RANGE) saturatedInside += 1;
          if (exact <= -MSDF_RANGE) saturatedOutside += 1;
        }
      }
      // The median reconstructs the clamped exact distance within one encode
      // step plus the measured flattening bound; the channels are not three
      // copies of one distance; and the field reaches both encode extremes.
      expect(worst).toBeLessThanOrEqual(ENCODE_STEP + FLATTENING_BOUND);
      expect(spread).toBeGreaterThan(0.5);
      expect(saturatedInside).toBeGreaterThan(0);
      expect(saturatedOutside).toBeGreaterThan(0);
      // The cell keeps clear space for the filtered outline on every side the
      // glyph's own ink does not reach.
      const pad = (x, y) => {
        const texel = ((cell.y + y) * atlas.width + cell.x + x) * 4;
        return medianDistance(
          [0, 1, 2].map((c) => atlas.data[texel + c] / 255),
          MSDF_RANGE,
        );
      };
      expect(pad(0, 0)).toBeLessThanOrEqual(-MSDF_RANGE + ENCODE_STEP);
      expect(pad(cell.width - 1, 0)).toBeLessThanOrEqual(
        -MSDF_RANGE + ENCODE_STEP,
      );
      expect(pad(0, cell.height - 1)).toBeLessThanOrEqual(
        -MSDF_RANGE + ENCODE_STEP,
      );
      expect(pad(cell.width - 1, cell.height - 1)).toBeLessThanOrEqual(
        -MSDF_RANGE + ENCODE_STEP,
      );
    },
    20_000,
  );

  it("keeps a mapped space blank and advancing, and renders unmapped characters as the fallback box", () => {
    const bytes = fontBytes("noto-geometry.ttf");
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: "B ",
      pixelsPerEm: 32,
      distanceRange: MSDF_RANGE,
    });
    const space = atlas.glyphs.get(" ");
    expect(space).toBeDefined();
    expect(space.blank).toBe(true);
    expect(space.advance).toBeGreaterThan(0);
    const layout = layoutText("B!B", atlas, { size: atlas.lineHeight });
    // The `!` is not mapped: two B quads plus one fallback quad.
    expect(layout.quads).toHaveLength(3);
    expect(layout.quads[1].u0).toBe(atlas.fallback.u0);
    expect(layout.quads[1].v0).toBe(atlas.fallback.v0);
    const fallbackCentre =
      ((atlas.fallback.y + Math.floor(atlas.fallback.height / 2)) *
        atlas.width +
        atlas.fallback.x +
        Math.floor(atlas.fallback.width / 2)) *
      4;
    const fallbackCorner =
      (atlas.fallback.y * atlas.width + atlas.fallback.x) * 4;
    const channels = (texel) =>
      [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
    expect(
      medianDistance(channels(fallbackCentre), MSDF_RANGE),
    ).toBeGreaterThanOrEqual(MSDF_RANGE - ENCODE_STEP);
    expect(
      medianDistance(channels(fallbackCorner), MSDF_RANGE),
    ).toBeLessThanOrEqual(-MSDF_RANGE + ENCODE_STEP);
  });

  it("draws negative-LSB glyph ink leftBearing texels left of the pen", () => {
    const atlas = createOpenTypeMsdfAtlas(fontBytes("NotoSans-Regular.ttf"), {
      characters: "J",
      pixelsPerEm: 64,
      distanceRange: MSDF_RANGE,
    });
    expect(atlas.leftBearing).toBeGreaterThan(4);
    const size = atlas.lineHeight;
    const expectJQuad = (layout) => {
      expect(layout.quads).toHaveLength(1);
      expect(layout.quads[0].x0).toBe(-atlas.leftBearing);
      expect(layout.quads[0].x1 - layout.quads[0].x0).toBe(atlas.cellWidth);
    };
    expectJQuad(layoutText("J", atlas, { size }));
    expectJQuad(
      layoutText("J", atlas, { size, wrapWidth: size * atlas.cellWidth * 4 }),
    );
    const shaper = new IdentityShapingEngine();
    const fontId = shaper.addFont(fontBytes("NotoSans-Regular.ttf"));
    expectJQuad(layoutText("J", atlas, { size, shaper, fontId }));
    shaper.dispose();
  });

  it("leaves bitmap atlas layout at the pen when leftBearing is unset", () => {
    const atlas = buildGlyphAtlas();
    expect(atlas.leftBearing).toBeUndefined();
    const layout = layoutText("A", atlas, { size: atlas.lineHeight });
    expect(layout.quads[0].x0).toBe(0);
    expect(layout.quads[0].x1 - layout.quads[0].x0).toBe(atlas.cellWidth);
  });

  it("keys glyphsById by the font's glyph indices for shaped runs", () => {
    const bytes = fontBytes("noto-geometry.ttf");
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: "B",
      pixelsPerEm: 32,
      distanceRange: MSDF_RANGE,
    });
    const index = reference("glyph index of B in noto-geometry.ttf");
    expect(atlas.glyphsById.get(index)).toBe(atlas.glyphs.get("B"));
  });

  it("is deterministic for the same bytes and options", () => {
    const bytes = fontBytes("cubic-test.otf");
    const first = createOpenTypeMsdfAtlas(bytes, {
      characters: "C",
      pixelsPerEm: 24,
      distanceRange: MSDF_RANGE,
    });
    const second = createOpenTypeMsdfAtlas(new Uint8Array(bytes), {
      characters: "C",
      pixelsPerEm: 24,
      distanceRange: MSDF_RANGE,
    });
    // The ArrayBuffer view takes the same path to the same bytes.
    const third = createOpenTypeMsdfAtlas(new Uint8Array(bytes).buffer, {
      characters: "C",
      pixelsPerEm: 24,
      distanceRange: MSDF_RANGE,
    });
    expect(second.width).toBe(first.width);
    expect(second.height).toBe(first.height);
    expect([...second.glyphs.keys()]).toEqual([...first.glyphs.keys()]);
    expect(Buffer.from(second.data).equals(Buffer.from(first.data))).toBe(true);
    expect(Buffer.from(third.data).equals(Buffer.from(first.data))).toBe(true);
  });

  it("refuses malformed and oversized font bytes with UNTRUSTED_INPUT_REJECTED", () => {
    const bytes = fontBytes("cubic-test.otf");
    // Shorter than an SFNT header.
    expectCode(() =>
      createOpenTypeMsdfAtlas(bytes.subarray(0, 8), { characters: "C" }),
    );
    // Not an SFNT tag.
    const wrongTag = new Uint8Array(bytes);
    wrongTag.set([0x77, 0x4f, 0x46, 0x46], 0); // "wOFF"
    expectCode(() => createOpenTypeMsdfAtlas(wrongTag, { characters: "C" }));
    // A table count past the bound, and one whose directory cannot fit.
    const hugeCount = new Uint8Array(bytes);
    hugeCount[4] = 0xff;
    hugeCount[5] = 0xff;
    expectCode(() => createOpenTypeMsdfAtlas(hugeCount, { characters: "C" }));
    const truncatedDirectory = new Uint8Array(bytes.subarray(0, 20));
    truncatedDirectory[4] = 0;
    truncatedDirectory[5] = 4;
    expectCode(() =>
      createOpenTypeMsdfAtlas(truncatedDirectory, { characters: "C" }),
    );
    // A table record whose bytes lie outside the file: offset past the end,
    // then a length that runs past it.
    const badOffset = new Uint8Array(bytes);
    const view = new DataView(badOffset.buffer);
    view.setUint32(12 + 8, 0xfffffff0);
    expectCode(() => createOpenTypeMsdfAtlas(badOffset, { characters: "C" }));
    const longTable = new Uint8Array(bytes);
    const overrun = new DataView(longTable.buffer);
    overrun.setUint32(12 + 12, 0xfffffff0);
    expectCode(() => createOpenTypeMsdfAtlas(longTable, { characters: "C" }));
    // A directory that passes but whose payload the parser cannot read.
    const corrupt = new Uint8Array(bytes);
    corrupt.fill(0, 512, 648);
    expectCode(() => createOpenTypeMsdfAtlas(corrupt, { characters: "C" }));
    // The documented byte limit, enforced on the CFF path by the shared error.
    expect(() =>
      createOpenTypeMsdfAtlas(bytes, { characters: "C", maximumFontBytes: 1 }),
    ).toThrow(/limit/);
    expectCode(() =>
      createOpenTypeMsdfAtlas(new Uint8Array(20 * 1024 * 1024), {
        characters: "C",
      }),
    );
  });

  function expectCode(thrower) {
    try {
      thrower();
      expect.unreachable("expected the font bytes to be refused");
    } catch (error) {
      expect(isFourError(error)).toBe(true);
      expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    }
  }

  it("refuses invalid generator options and atlases past the size limits", () => {
    const bytes = fontBytes("noto-geometry.ttf");
    for (const pixelsPerEm of [0, -1, Infinity, NaN]) {
      expect(() =>
        createOpenTypeMsdfAtlas(bytes, { characters: "B", pixelsPerEm }),
      ).toThrow(/pixelsPerEm/);
    }
    for (const distanceRange of [0, -1, Infinity, NaN]) {
      expect(() =>
        createOpenTypeMsdfAtlas(bytes, { characters: "B", distanceRange }),
      ).toThrow(/distanceRange/);
    }
    for (const padding of [-1, 1.5]) {
      expect(() =>
        createOpenTypeMsdfAtlas(bytes, { characters: "B", padding }),
      ).toThrow(/padding/);
    }
    expect(() => createOpenTypeMsdfAtlas(bytes, { characters: "" })).toThrow(
      /character/,
    );
    expect(() =>
      createOpenTypeMsdfAtlas(bytes, {
        characters: Array.from({ length: 513 }, (_, index) =>
          String.fromCodePoint(0x4e00 + index),
        ).join(""),
      }),
    ).toThrow(/at most/);
    // A texel density that would blow the cell past the side limit.
    expect(() =>
      createOpenTypeMsdfAtlas(bytes, { characters: "B", pixelsPerEm: 100000 }),
    ).toThrow(/side limit/);
    // A density whose atlas grid would blow the area limit.
    expect(() =>
      createOpenTypeMsdfAtlas(bytes, {
        characters: "B".repeat(64),
        pixelsPerEm: 3000,
      }),
    ).toThrow(/area limit/);
    // No requested character is mapped.
    expect(() =>
      createOpenTypeMsdfAtlas(bytes, { characters: "\u4e00" }),
    ).toThrow(/mapped/);
  });

  it("exposes one character's raw outline and refuses the rest", () => {
    const ttf = fontBytes("noto-geometry.ttf");
    const outline = openTypeGlyphOutline(ttf, "B");
    expect(outline?.unitsPerEm).toBe(1000);
    expect(outline?.commands[0]).toEqual({ type: "M", x: 97, y: 714 });
    expect(openTypeGlyphOutline(ttf, "\u4e00")).toBeUndefined();
    expectCode(() => openTypeGlyphOutline(ttf.subarray(0, 8), "B"));
    // The ArrayBuffer view takes the same path.
    expect(openTypeGlyphOutline(ttf.buffer, "B")?.commands.length).toBe(
      outline?.commands.length,
    );
  });

  it("partitions edge subsets by direction wedge and keeps tiny outlines whole", () => {
    const segment = (ax, ay, bx, by) => ({ ax, ay, bx, by });
    const lone = [segment(0, 0, 1, 0)];
    for (const tiny of [[], lone, [lone[0], segment(1, 0, 1, 1)]]) {
      const subsets = edgeSubsets(tiny);
      expect(subsets[0]).toBe(tiny);
      expect(subsets[1]).toBe(tiny);
      expect(subsets[2]).toBe(tiny);
    }
    const four = [
      segment(0, 0, 1, 0),
      segment(1, 0, 1, 1),
      segment(1, 1, 0, 1),
      segment(0, 1, 0, 0),
    ];
    const subsets = edgeSubsets(four);
    expect(subsets[0]).toEqual([four[0], four[1]]);
    expect(subsets[1]).toEqual([four[2]]);
    expect(subsets[2]).toEqual([four[3]]);
  });

  it("refuses a font whose units-per-em is not positive", () => {
    const bytes = fontBytes("cubic-test.otf");
    const patched = new Uint8Array(bytes);
    const view = new DataView(patched.buffer);
    const tables = view.getUint16(4);
    for (let index = 0; index < tables; index++) {
      const record = 12 + index * 16;
      const tag = String.fromCharCode(
        patched[record],
        patched[record + 1],
        patched[record + 2],
        patched[record + 3],
      );
      if (tag === "head") {
        // head's unitsPerEm is its 18th byte (uint16); zeroing it survives
        // the font reader and must meet the generator's own guard.
        view.setUint16(view.getUint32(record + 8) + 18, 0);
      }
    }
    expectCode(() => createOpenTypeMsdfAtlas(patched, { characters: "C" }));
    expectCode(() => parseOpenTypeTypeface(patched));
  });

  it("refuses a font missing a required SFNT table", () => {
    const rename = (file, tag) => {
      const bytes = new Uint8Array(fontBytes(file));
      const view = new DataView(bytes.buffer);
      const count = view.getUint16(4);
      for (let index = 0; index < count; index += 1) {
        const record = 12 + index * 16;
        const name = String.fromCharCode(
          bytes[record],
          bytes[record + 1],
          bytes[record + 2],
          bytes[record + 3],
        );
        if (name === tag) {
          bytes[record + 3] = "X".charCodeAt(0);
          return bytes;
        }
      }
      throw new Error(`${file} has no ${tag} table`);
    };
    const expectMissingTable = (thrower, tag) => {
      try {
        thrower();
        expect.unreachable(`expected missing ${tag} to be refused`);
      } catch (error) {
        expect(isFourError(error)).toBe(true);
        expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
        expect(error.context?.table).toBe(tag);
      }
    };
    for (const tag of ["head", "hhea", "maxp", "cmap"]) {
      expectMissingTable(
        () =>
          createOpenTypeMsdfAtlas(rename("cubic-test.otf", tag), {
            characters: "C",
          }),
        tag,
      );
      expectMissingTable(
        () =>
          createOpenTypeMsdfAtlas(rename("noto-geometry.ttf", tag), {
            characters: "B",
          }),
        tag,
      );
    }
    expectMissingTable(
      () =>
        createOpenTypeMsdfAtlas(rename("noto-geometry.ttf", "hmtx"), {
          characters: "B",
        }),
      "hmtx",
    );
  });

  it("scales a fallback font by its own units per em", () => {
    const box = (size) =>
      simpleGlyph([
        [0, 0, true],
        [0, size, true],
        [size, size, true],
        [size, 0, true],
      ]);
    const primary = trueTypeFont({ glyphs: [[], box(500)] });
    // The same square and advance in an em of 2000 units.
    const fallback = trueTypeFont({
      unitsPerEm: 2000,
      glyphs: [[], [], box(1000)],
      advances: [0, 0, 1200],
    });
    const alone = createOpenTypeMsdfAtlas(fallback, {
      characters: "B",
      pixelsPerEm: 32,
    });
    const chained = createOpenTypeMsdfAtlas(primary, {
      characters: "AB",
      pixelsPerEm: 32,
      primaryFontId: "primary",
      fontChain: [{ fontId: "fallback", bytes: fallback }],
    });
    expect(chained.glyphs.get("B").advance).toBeCloseTo(0.6 * 32, 12);
    expect(chained.glyphs.get("B").advance).toBe(alone.glyphs.get("B").advance);
  });

  it("rejects adversarial TrueType input with the same code", () => {
    const bytes = fontBytes("noto-geometry.ttf");
    // Truncate into the middle of a table; the directory still names bytes
    // the file no longer holds.
    let cut = 400;
    while (cut < bytes.length) {
      const truncated = bytes.subarray(0, cut);
      let outside = false;
      const view = new DataView(
        truncated.buffer,
        truncated.byteOffset,
        truncated.byteLength,
      );
      const count = view.getUint16(4);
      for (let index = 0; index < count; index++) {
        const offset = view.getUint32(12 + index * 16 + 8);
        const length = view.getUint32(12 + index * 16 + 12);
        if (
          offset > truncated.byteLength ||
          length > truncated.byteLength - offset
        ) {
          outside = true;
        }
      }
      if (outside) {
        expectCode(() =>
          createOpenTypeMsdfAtlas(truncated, { characters: "B" }),
        );
        break;
      }
      cut += 64;
    }
    // Corrupt the glyf payload after the directory passes: every table's
    // bytes zeroed past the directory leaves the parser nothing to walk.
    const blanked = new Uint8Array(bytes);
    blanked.fill(0, 12 + Math.min(40, blanked.length - 12));
    expectCode(() => createOpenTypeMsdfAtlas(blanked, { characters: "B" }));
  });
});
