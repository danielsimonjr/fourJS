import { describe, expect, it } from "vitest";
import { buildMsdfFixtureField } from "../../../tests/browser/fixtures/msdf-text-expected.mjs";
import {
  buildGlyphAtlas,
  createMsdfGlyphAtlas,
  medianOfThree,
} from "../src/index.js";
import * as textPublic from "../src/index.js";
import { encodeSignedDistanceByte } from "../src/sdf-atlas.js";

describe("multi-channel glyph distances", () => {
  it("keeps the shared encoder off the package barrel", () => {
    expect(textPublic).not.toHaveProperty("encodeSignedDistanceByte");
    expect(textPublic).toHaveProperty("createMsdfGlyphAtlas");
    expect(textPublic).toHaveProperty("medianOfThree");
  });

  it("takes the middle of three channels where the mean would land elsewhere", () => {
    expect(medianOfThree(0.2, 0.8, 0.5)).toBe(0.5);
    expect(medianOfThree(0.1, 0.2, 0.9)).toBe(0.2);
    // The second triple is the gate: its mean is 0.4, so an averaging
    // implementation cannot pass it.
    expect((0.1 + 0.2 + 0.9) / 3).toBeCloseTo(0.4, 12);
    expect(medianOfThree(0.9, 0.1, 0.2)).toBe(0.2);
    expect(medianOfThree(0.5, 0.5, 0.5)).toBe(0.5);
    expect(medianOfThree(-1, 3, -4)).toBe(-1);
  });

  it("encodes each channel symmetrically about 0.5 and keeps the metrics", () => {
    const layout = buildGlyphAtlas();
    const field = new Float32Array(layout.width * layout.height * 3);
    field.set([-10, -2, -1, 0, 1, 2, 10, 0.5, -0.5]);
    const atlas = createMsdfGlyphAtlas(layout, field, 2);
    const texel = (i: number): number[] => [
      ...atlas.data.subarray(i * 4, i * 4 + 4),
    ];
    expect(texel(0)).toEqual([0, 0, 64, 255]);
    expect(texel(1)).toEqual([128, 191, 255, 255]);
    expect(texel(2)).toEqual([255, 159, 96, 255]);
    // A neutral zero distance sits at half intensity in all three channels.
    expect(texel(3)).toEqual([128, 128, 128, 255]);
    expect(atlas.data.filter((_, i) => i % 4 === 3)).toEqual(
      new Uint8Array(layout.width * layout.height).fill(255),
    );
    expect(atlas.data).not.toBe(layout.data);
    expect(atlas.glyphs).toBe(layout.glyphs);
    expect(atlas.fallback).toBe(layout.fallback);
    expect(atlas.glyphsById).toBe(layout.glyphsById);
    expect(atlas.distanceRange).toBe(2);
  });

  it("rejects invalid ranges, sizes and non-finite channel samples", () => {
    const layout = buildGlyphAtlas();
    const valid = new Float32Array(layout.width * layout.height * 3);
    for (const range of [0, -1, Infinity, NaN]) {
      expect(() => createMsdfGlyphAtlas(layout, valid, range)).toThrow(
        /range/i,
      );
    }
    expect(() => createMsdfGlyphAtlas(layout, valid.subarray(1), 2)).toThrow(
      /texel/,
    );
    valid[0] = NaN;
    expect(() => createMsdfGlyphAtlas(layout, valid, 2)).toThrow(/finite/);
    valid[0] = 0;
    valid[valid.length - 1] = Infinity;
    expect(() => createMsdfGlyphAtlas(layout, valid, 2)).toThrow(/finite/);
  });

  it("keeps the fixture L's right-angle corner: inner texel empty, elbow texel full ink", () => {
    const layout = buildGlyphAtlas();
    const cell = layout.glyphs.get("I")!;
    const range = 2;
    const atlas = createMsdfGlyphAtlas(
      layout,
      buildMsdfFixtureField(layout, cell),
      range,
    );

    /** Decoded coverage through the median combine, the shader's own shape. */
    const medianCoverage = (x: number, y: number): number => {
      const texel = ((cell.y + y) * layout.width + cell.x + x) * 4;
      const channels = [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
      const distance =
        (medianOfThree(channels[0], channels[1], channels[2]) - 0.5) *
        2 *
        range;
      return Math.max(0, Math.min(1, 0.5 + distance));
    };
    /** The same decode through a mean combine — the implementation the gate excludes. */
    const meanCoverage = (x: number, y: number): number => {
      const texel = ((cell.y + y) * layout.width + cell.x + x) * 4;
      const channels = [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
      const distance =
        ((channels[0] + channels[1] + channels[2]) / 3 - 0.5) * 2 * range;
      return Math.max(0, Math.min(1, 0.5 + distance));
    };

    // The notch texel a diagonal step out of the concave corner at (4, 4)
    // sits 1.5 texels beyond both meeting edges: outside, saturated to an
    // exact empty coverage — and the mean of its channels leaks ink into the
    // notch, rounding the corner off.
    expect(medianCoverage(5, 5)).toBe(0);
    expect(meanCoverage(5, 5)).toBeGreaterThan(0);

    // The joint texel a diagonal step inside the same corner is 1.5 texels
    // inside both arms: saturated to an exact full-ink coverage.
    expect(medianCoverage(2, 2)).toBe(1);

    // The bend's outer elbow texel (1, 1) sits half a texel inside both
    // meeting edges and stays full ink to within one encoding step.
    expect(medianCoverage(1, 1)).toBeGreaterThan(0.99);

    // The notch's strip texel (half a texel right of the stem's edge, mid
    // height) is where the leaking channel's far-edge value has grown past
    // the range: the median still reads empty, the mean draws most of the
    // texel as ink.
    expect(medianCoverage(4, 8)).toBeLessThan(0.01);
    expect(meanCoverage(4, 8)).toBeGreaterThan(0.8);

    // The foot's convex far corner (5, 4) is where the contaminated channel
    // reports the stem's far edge of the wrong sign: the median decode stays
    // exact while the mean smears a tenth of a texel of contamination in.
    expect(medianCoverage(4, 3)).toBeGreaterThan(0.99);
    const texelDistance = (
      x: number,
      y: number,
      combine: (c: number[]) => number,
    ): number => {
      const t = ((cell.y + y) * layout.width + cell.x + x) * 4;
      const channels = [0, 1, 2].map((c) => atlas.data[t + c] / 255);
      return (combine(channels) - 0.5) * 2 * range;
    };
    expect(
      Math.abs(
        texelDistance(4, 3, (c) => (c[0] + c[1] + c[2]) / 3) -
          texelDistance(4, 3, (c) => medianOfThree(c[0], c[1], c[2])),
      ),
    ).toBeGreaterThan(0.05);
  });
});

describe("the encoded ramp band", () => {
  // The encoder maps a signed distance in [-range, +range] onto [0, 255] with
  // `round((clamp(d/range) * 0.5 + 0.5) * 255)`. The browser check's
  // saturation rule only pins the two clamped ends, so a wrong divisor, a
  // wrong sign, or a half-texel offset in the distance would pass it as long
  // as the ends still saturate. These rows pin the intermediate bytes.
  const encode = encodeSignedDistanceByte;

  /** Builds an atlas whose first texels carry `probe` in channel `channel`. */
  const atlasWith = (probe: readonly number[], channel = 0) => {
    const layout = buildGlyphAtlas();
    const field = new Float32Array(layout.width * layout.height * 3);
    probe.forEach((distance, texel) => {
      field[texel * 3 + channel] = distance;
    });
    return { layout, atlas: createMsdfGlyphAtlas(layout, field, 2) };
  };

  it("pins the quarter, half, three-quarter and zero points of the ramp", () => {
    const range = 2;
    const probe = [-range, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, range];
    const { atlas } = atlasWith(probe);
    const red = (texel: number): number => atlas.data[texel * 4];
    expect(probe.map((_, i) => red(i))).toEqual(
      probe.map((distance) => encode(distance, range)),
    );
    // `+range` is exactly 1.0 and `-range` exactly 0.0 — never one byte inside.
    expect(red(0)).toBe(0);
    expect(red(8)).toBe(255);
    // The zero point is half intensity; anything else shifts the contour.
    expect(red(4)).toBe(128);
    // Two probes half a range apart move the ramp by 32 bytes (63.75 before
    // rounding), so a distance divided by 2 or multiplied by 2 lands 16 or 64
    // bytes away — a whole encoding step times 16, not a rounding wobble.
    expect(red(7) - red(6)).toBe(32);
    expect(red(6) - red(5)).toBe(32);
    expect(encode(1, range)).toBe(191);
    expect(encode(0.5, range)).toBe(159);
    // A doubled divisor or a doubled distance moves this probe to a different
    // byte: the ramp is what tells a wrong scale from a correct one.
    expect(encode(1, range / 2)).toBe(255);
    expect(encode(1, range * 2)).toBe(159);
    expect(red(6)).not.toBe(encode(1, range * 2));
    expect(red(6)).not.toBe(encode(1, range / 2));
  });

  it("decodes each ramp probe back to its distance within half an encoding step", () => {
    const range = 2;
    const step = (2 * range) / 255;
    const probe = [-1.75, -1, -0.4, 0, 0.25, 0.9, 1.6];
    const { atlas } = atlasWith(probe);
    probe.forEach((distance, texel) => {
      const decoded = (atlas.data[texel * 4] / 255 - 0.5) * 2 * range;
      expect(
        Math.abs(decoded - distance),
        `distance ${distance}`,
      ).toBeLessThanOrEqual(step / 2);
    });
  });

  it("keeps channel order red, green, blue — a reversed encoder changes the decode", () => {
    const layout = buildGlyphAtlas();
    const field = new Float32Array(layout.width * layout.height * 3);
    // Three distinct distances whose median (0.5) differs from the smallest
    // (-1.5) and the largest (1.5), so an `rgb` -> `bgr` write order shows.
    field.set([-1.5, 0.5, 1.5]);
    const atlas = createMsdfGlyphAtlas(layout, field, 2);
    expect([...atlas.data.subarray(0, 4)]).toEqual([
      encode(-1.5, 2),
      encode(0.5, 2),
      encode(1.5, 2),
      255,
    ]);
    const channels = [0, 1, 2].map((c) => atlas.data[c] / 255);
    const median = medianOfThree(channels[0], channels[1], channels[2]);
    expect((median - 0.5) * 2 * 2).toBeCloseTo(0.5, 1);
  });

  it("checks the field length before it scans for non-finite samples", () => {
    const layout = buildGlyphAtlas();
    // A short field that also holds a NaN must be refused for its length: the
    // length check runs first, so the caller is told the field's shape is
    // wrong rather than which texel of a field it cannot use is bad.
    const short = new Float32Array(3);
    short[1] = NaN;
    expect(() => createMsdfGlyphAtlas(layout, short, 2)).toThrow(/texel/);
    // A zero-sized layout with an exactly matching empty field is the one case
    // that encodes nothing; a nonzero field against it is still a length error.
    expect(() =>
      createMsdfGlyphAtlas(
        { ...layout, width: 0, height: 0 },
        new Float32Array(3),
        2,
      ),
    ).toThrow(/texel/);
  });
});
