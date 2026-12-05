import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  contourSegments,
  createOutlineOracle,
  flattenCommands,
  longestAxisAlignedSegment,
  meanDistance,
  medianDistance,
  medianOfThree,
  MSDF_RANGE,
  PIXELS_PER_EM,
  sharpestCorner,
  type OutlineCommand,
  type TexelContour,
} from "./opentype-sdf-expected.mjs";

interface OpenTypeSdfRow {
  scale: number;
  opacity: number;
  shift: number;
  clearAlpha: number;
  pixels: number[] | Uint8Array;
}

interface OpenTypeSdfProbe {
  /** Encoded RGBA8 atlas bytes the page uploaded. */
  atlasData: number[] | Uint8Array;
  atlasWidth: number;
  atlasHeight: number;
  distanceRange: number;
  /** The fixture glyph's cell inside the atlas, in texels. */
  cell: { x: number; y: number; width: number; height: number };
  metrics: {
    ascent: number;
    descent: number;
    cellWidth: number;
    cellHeight: number;
    lineHeight: number;
  };
  unitsPerEm: number;
  /** The glyph's OpenType path commands, in font units. */
  commands: OutlineCommand[];
  rows: OpenTypeSdfRow[];
}

declare global {
  interface Window {
    opentypeSdfProbe(gpu: boolean): Promise<OpenTypeSdfProbe>;
  }
}

/** Frame size the page renders into; the cell's centre sits at the centre. */
const SIZE = 96;

/**
 * The oracle's measurements, restated as the gates they bound: the 8-bit
 * encode step, the per-channel subset spread a replicated single channel
 * would erase, and the furthest a stencil texel may sit from the contour
 * while the corner sentinels stay clamped.
 */
const ENCODE_STEP = (2 * MSDF_RANGE) / 255;
/**
 * Quadratic chord sagitta at the fixture density: the `B` outline's largest
 * `||P0 − 2P1 + P2||` is 5.765 texels at 64 texels/em, and the generator uses
 * `n = ceil(17 · 64 / 32) = 34` segments, so the chord sits at most
 * `5.765 / (4 · 34²) = 0.00125` texels from the curve. 0.002 is that bound
 * with rounding; it is not the cubic 0.08 ceiling (this fixture is TrueType
 * quadratic). Oracle `CURVE_SUBDIVISIONS = 512` leaves a 5e-6 remainder.
 */
const FLATTENING_BOUND_TEXELS = 0.002;
const SPREAD_FLOOR_TEXELS = 1;
const SENTINEL_MARGIN_TEXELS = 2.4;

/**
 * The shader's bilinear-per-channel sample at a frame pixel centre, repeated
 * on the CPU over the uploaded atlas bytes. Returns the three filtered
 * channel values; the caller applies the combine.
 */
function sampledChannels(
  probe: OpenTypeSdfProbe,
  baseX: number,
  baseY: number,
  row: OpenTypeSdfRow,
  px: number,
  py: number,
): [number, number, number] {
  const { atlasWidth, atlasHeight, atlasData, cell } = probe;
  const tx = cell.x + (px + 0.5 - baseX) / row.scale;
  const ty = cell.y + (py + 0.5 - baseY) / row.scale;
  const sampleTexel = (x: number, y: number, channel: number): number => {
    const cx = Math.max(0, Math.min(atlasWidth - 1, x));
    const cy = Math.max(0, Math.min(atlasHeight - 1, y));
    return atlasData[(cy * atlasWidth + cx) * 4 + channel] / 255;
  };
  const sx = tx - 0.5;
  const sy = ty - 0.5;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;
  const filteredChannel = (channel: number): number => {
    const top =
      sampleTexel(ix, iy, channel) * (1 - fx) +
      sampleTexel(ix + 1, iy, channel) * fx;
    const bottom =
      sampleTexel(ix, iy + 1, channel) * (1 - fx) +
      sampleTexel(ix + 1, iy + 1, channel) * fx;
    return top * (1 - fy) + bottom * fy;
  };
  return [filteredChannel(0), filteredChannel(1), filteredChannel(2)];
}

/**
 * Checks the font-to-distance-field generator end to end on both GPU
 * backends: the atlas bytes decode, through the median, to the oracle's
 * exact outline distance at every texel of the fixture glyph's cell; the
 * rendered pixels match the CPU reconstruction wherever it is deterministic
 * (clamped coverage, and the straight-edge strip whose ramp is exactly
 * linear); the rendered contour matches the oracle's geometry at every pixel
 * centre at least a texel from it; and the glyph's sharpest corner renders
 * full ink on one diagonal side and none on the other.
 */
export function registerOpenTypeSdfTest(): void {
  test("the OpenType MSDF atlas keeps the glyph's exact field and sharp corners through the median combine", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "opentype-sdf-page.mjs",
      "[data-opentype-sdf='ready']",
    );
    const probe = await page.evaluate(
      (gpu) => window.opentypeSdfProbe(gpu),
      info.project.name === "webgpu",
    );

    // CPU gates: the median is the middle channel, and the second triple
    // separates it from the mean (0.4) an averaging implementation computes.
    expect(medianOfThree(0.2, 0.8, 0.5)).toBe(0.5);
    expect(medianOfThree(0.1, 0.2, 0.9)).toBe(0.2);
    expect((0.1 + 0.2 + 0.9) / 3).not.toBe(0.2);

    expect(probe.metrics.ascent + probe.metrics.descent).toBe(
      probe.metrics.cellHeight,
    );
    expect(probe.metrics.lineHeight).toBe(probe.metrics.cellHeight);
    for (const side of [probe.atlasWidth, probe.atlasHeight]) {
      expect(side & (side - 1)).toBe(0);
    }

    const contours: TexelContour[] = flattenCommands(
      probe.commands,
      PIXELS_PER_EM / probe.unitsPerEm,
      probe.metrics.descent,
    );
    const segments = contourSegments(contours);
    const oracle = createOutlineOracle(
      segments,
      probe.cell.width,
      probe.cell.height,
    );
    const signedDistance = (x: number, y: number): number =>
      oracle.signedDistance(x, y);
    const { cell, metrics } = probe;
    const clampRange = (value: number): number =>
      Math.max(-MSDF_RANGE, Math.min(MSDF_RANGE, value));

    // Every texel of the glyph's cell decodes, through the median, to the
    // clamped exact outline distance — within one 8-bit encode step (the
    // measured worst here is half a step, 0.0078 of 0.0157). A field whose
    // channels are three copies of one distance also passes this gate, so
    // the spread gate below pins the multi-channel construction: measured
    // worst mean-vs-median spread is 1.33 texels.
    let worst = 0;
    let maxSpread = 0;
    let saturatedInside = 0;
    let saturatedOutside = 0;
    for (let y = 0; y < cell.height; y++) {
      for (let x = 0; x < cell.width; x++) {
        const texel = ((cell.y + y) * probe.atlasWidth + cell.x + x) * 4;
        const channels = [0, 1, 2].map((c) => probe.atlasData[texel + c] / 255);
        const decoded = medianDistance(channels, MSDF_RANGE);
        const exact = signedDistance(x + 0.5, y + 0.5);
        worst = Math.max(worst, Math.abs(decoded - clampRange(exact)));
        maxSpread = Math.max(
          maxSpread,
          Math.abs(meanDistance(channels, MSDF_RANGE) - decoded),
        );
        if (exact >= MSDF_RANGE) saturatedInside += 1;
        if (exact <= -MSDF_RANGE) saturatedOutside += 1;
      }
    }
    expect(
      worst,
      "median decode matches the clamped exact outline distance",
    ).toBeLessThanOrEqual(ENCODE_STEP + FLATTENING_BOUND_TEXELS);
    expect(
      maxSpread,
      "the three channels carry different edge subsets, not one distance",
    ).toBeGreaterThanOrEqual(SPREAD_FLOOR_TEXELS);
    expect(
      saturatedInside,
      "the stem interior saturates full ink",
    ).toBeGreaterThan(0);
    expect(
      saturatedOutside,
      "the cell padding saturates empty",
    ).toBeGreaterThan(0);

    // The oracle's pinned sharp corner: both sentinels sit clamped-deep in
    // their region, so their rendered bytes are pinned exactly.
    const corner = sharpestCorner(
      contours,
      segments,
      cell.width,
      cell.height,
      SENTINEL_MARGIN_TEXELS + 0.1,
    );
    expect(
      corner,
      "the fixture glyph has a right-angle corner with clear sentinels",
    ).not.toBeNull();
    const pinned = corner!;
    for (const point of [pinned.inner, pinned.outer]) {
      const exact = signedDistance(point.x, point.y);
      expect(
        Math.abs(exact),
        `sentinel ${JSON.stringify(point)} sits past the encode range`,
      ).toBeGreaterThanOrEqual(SENTINEL_MARGIN_TEXELS);
    }

    // The straight strip: the outline's longest axis-aligned segment. On
    // the ramp of that single edge the derivative is exactly one pixel, so
    // the rendered bytes are the exact linear reconstruction — where a mean
    // combine moves them by the measured 85-byte margin this fixture
    // measures, while the median lands on the model.
    const straight = longestAxisAlignedSegment(segments);
    expect(
      straight,
      "the glyph outline has an axis-aligned straight edge",
    ).not.toBeNull();
    const strip = straight!;
    expect(strip.vertical ? strip.ax === strip.bx : strip.ay === strip.by).toBe(
      true,
    );
    const stripMidY = (strip.ay + strip.by) / 2;

    for (const row of probe.rows) {
      const { scale, opacity, shift, clearAlpha, pixels } = row;
      expect(pixels).toHaveLength(SIZE * SIZE * 4);
      const originX = SIZE / 2 + shift - (metrics.cellWidth / 2) * scale;
      const originY =
        SIZE / 2 - (metrics.cellHeight / 2 - metrics.descent) * scale;
      // The frame position of cell-local (0, 0): the sampler and the
      // oracle both work inward from this corner (§7a, the baseline sits
      // descent texels above it).
      const baseX = originX;
      const baseY = originY - metrics.descent * scale;
      const worldX = (cx: number): number => baseX + cx * scale;
      const worldY = (cy: number): number => baseY + cy * scale;

      // Every pixel is checked; violations accumulate and report once per
      // row, because a Playwright expect per pixel costs minutes.
      const saturatedViolations: string[] = [];
      const channelViolations: string[] = [];
      const contourViolations: string[] = [];
      let classified = 0;
      let exactInk = 0;
      for (let py = 0; py < SIZE; py++) {
        for (let px = 0; px < SIZE; px++) {
          const texel = (py * SIZE + px) * 4;
          const cx = (px + 0.5 - baseX) / scale;
          const cy = (py + 0.5 - baseY) / scale;
          exactInk +=
            oracle.coverage(
              (px - baseX) / scale,
              (py - baseY) / scale,
              (px + 1 - baseX) / scale,
              (py + 1 - baseY) / scale,
            ) *
            scale *
            scale *
            opacity;
          if (
            cx < 0 ||
            cx > metrics.cellWidth ||
            cy < 0 ||
            cy > metrics.cellHeight
          ) {
            // Outside the drawn quad the framebuffer keeps the clear
            // colour; the cell's range-wide empty margins keep a boundary
            // tie harmless, because the field at the cell edge is already
            // saturated empty.
            if (
              pixels[texel] !== 0 ||
              pixels[texel + 1] !== 0 ||
              pixels[texel + 2] !== 0
            ) {
              channelViolations.push(`x ${px}, y ${py}`);
            }
            if (pixels[texel + 3] !== Math.round(255 * clearAlpha)) {
              saturatedViolations.push(
                `x ${px}, y ${py}: alpha ${pixels[texel + 3]} outside the quad, expected ${Math.round(255 * clearAlpha)}`,
              );
            }
            continue;
          }
          if (pixels[texel + 1] !== 0 || pixels[texel + 2] !== 0) {
            channelViolations.push(`x ${px}, y ${py}`);
          }
          const channels = sampledChannels(probe, baseX, baseY, row, px, py);
          const medianChannel = medianOfThree(
            channels[0],
            channels[1],
            channels[2],
          );
          const normalized = medianChannel - 0.5;
          // A clamped sample renders exactly: coverage saturates at 0 or 1
          // whatever the derivative quad measures, so the byte is pinned.
          // This is where any other combine — mean, max, min, or the alpha
          // channel — fails first when its decoded distance saturates the
          // wrong side of the contour.
          if (Math.abs(normalized) >= 0.498) {
            const ink = normalized > 0;
            const expectedInk = ink ? Math.round(255 * opacity) : 0;
            if (
              pixels[texel] < expectedInk - 1 ||
              pixels[texel] > expectedInk + 1
            ) {
              saturatedViolations.push(
                `x ${px}, y ${py}: rendered ${pixels[texel]}, expected ${expectedInk} ± 1`,
              );
            }
            const expectedAlpha = Math.round(
              255 * (ink ? opacity + clearAlpha * (1 - opacity) : clearAlpha),
            );
            if (Math.abs(pixels[texel + 3] - expectedAlpha) > 1) {
              saturatedViolations.push(
                `x ${px}, y ${py}: alpha ${pixels[texel + 3]}, expected ${expectedAlpha} ± 1`,
              );
            }
            continue;
          }
          // In the ramp band the rendered coverage is the edge
          // reconstruction's, whose bytes this check does not pin except on
          // the straight strip below; the contour itself still is. On
          // opaque rows the ink side of a pixel agrees with the oracle's
          // signed distance wherever the centre sits at least a texel from
          // the contour — the bilinear stencil dilutes a corner texel's
          // ink, so the reconstructed contour can wobble about a third of a
          // texel at a 90° vertex, and the ring inside a texel of the
          // contour is where that wobble lives.
          const exact = signedDistance(cx, cy);
          if (opacity === 1 && Math.abs(exact) >= 1) {
            classified += 1;
            if (pixels[texel] >= 128 !== exact > 0) {
              contourViolations.push(
                `x ${px}, y ${py}: rendered ${pixels[texel]}, distance ${exact.toFixed(3)}, sampled ${medianChannel.toFixed(4)}`,
              );
            }
          }
        }
      }
      expect(
        channelViolations,
        `green and blue stay empty at scale ${scale}`,
      ).toEqual([]);
      expect(
        saturatedViolations,
        `clamped pixels match the median reconstruction at scale ${scale}`,
      ).toEqual([]);
      expect(
        contourViolations,
        `rendered contour matches the glyph outline at scale ${scale} (${classified} pixels classified)`,
      ).toEqual([]);

      // The rendered corner sentinels, on the zoomed rows whose sample
      // stencil cannot reach past the encode range: one diagonal side of
      // the pinned corner carries full ink, the other none, on both engines.
      if (scale >= 2) {
        const sentinelExpectation = (point: {
          x: number;
          y: number;
        }): number => {
          const td = signedDistance(point.x, point.y);
          expect(
            Math.abs(td),
            `sentinel ${JSON.stringify(point)} sits past the encode range`,
          ).toBeGreaterThanOrEqual(SENTINEL_MARGIN_TEXELS);
          return td > 0 ? Math.round(255 * opacity) : 0;
        };
        const sentinelPixel = (point: { x: number; y: number }): number => {
          const x = Math.floor(worldX(point.x));
          const y = Math.floor(worldY(point.y));
          return pixels[(y * SIZE + x) * 4];
        };
        expect(
          sentinelPixel(pinned.inner),
          `inner corner at scale ${scale}`,
        ).toBe(sentinelExpectation(pinned.inner));
        expect(
          sentinelPixel(pinned.outer),
          `outer corner at scale ${scale}`,
        ).toBe(sentinelExpectation(pinned.outer));
      }

      // The straight strip: rendered bytes equal the exact linear
      // reconstruction wherever the pixel and its whole sample stencil sit
      // on the one edge's unclamped ramp.
      if (opacity === 1) {
        const orient =
          signedDistance(
            strip.ax + (strip.vertical ? 1 : 0),
            strip.ay + (strip.vertical ? 0 : 1),
          ) > 0
            ? 1
            : -1;
        const signedLine = (x: number, y: number): number =>
          strip.vertical ? orient * (x - strip.ax) : orient * (y - strip.ay);
        const rowY = Math.floor(worldY(stripMidY));
        const stripViolations: string[] = [];
        let stripChecked = 0;
        for (let px = 1; px < SIZE - 1; px++) {
          const cx = (px + 0.5 - originX) / scale;
          if (Math.abs(cx - strip.ax) > 2.5) continue;
          const cy = (rowY + 0.5 - baseY) / scale;
          const stencil: Array<[number, number]> = [];
          const tx = cell.x + cx;
          const ty = cell.y + cy;
          const ix = Math.floor(tx - 0.5);
          const iy = Math.floor(ty - 0.5);
          for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ]) {
            stencil.push([ix + dx + 0.5 - cell.x, iy + dy + 0.5 - cell.y]);
          }
          const pure = stencil.every(
            ([x, y]) =>
              Math.abs(signedDistance(x, y) - signedLine(x, y)) <= 1e-6 &&
              Math.abs(signedDistance(x, y)) < MSDF_RANGE - ENCODE_STEP,
          );
          if (!pure) continue;
          stripChecked += 1;
          // The reconstruction input is the bilinear sample of the
          // quantized atlas bytes, not the ideal line: the encode step's
          // ripple (measured ≤ 0.005 texels here) is part of both sides.
          // The derivative, on a pure linear ramp, is exactly
          // 1/(2·range·scale) normalized per screen pixel, so coverage
          // telescopes to 0.5 + d·scale.
          const sampled = medianDistance(
            sampledChannels(probe, baseX, baseY, row, px, rowY),
            MSDF_RANGE,
          );
          const expectedCoverage = Math.max(
            0,
            Math.min(1, 0.5 + sampled * scale),
          );
          const expectedRed = Math.round(255 * opacity * expectedCoverage);
          const rendered = pixels[(rowY * SIZE + px) * 4];
          if (Math.abs(rendered - expectedRed) > 1) {
            stripViolations.push(
              `x ${px}: rendered ${rendered}, expected ${expectedRed} ± 1`,
            );
          }
        }
        expect(
          stripChecked,
          `the strip crosses unclamped ramp pixels at scale ${scale}`,
        ).toBeGreaterThanOrEqual(2);
        expect(
          stripViolations,
          `the straight-edge ramp renders the exact linear reconstruction at scale ${scale}`,
        ).toEqual([]);
      }

      // Total rendered ink is the integral of the same coverage every
      // per-pixel rule above checks, computed exactly by the oracle's
      // scanline integration of the glyph polygon. The window is set from
      // the measured margin: both engines land within 0.6% of the exact
      // area (worst 0.0057 relative, on the half-opacity row), while a
      // mean combine's contour shift moves the integral by several
      // percent.
      let renderedInk = 0;
      for (let i = 0; i < row.pixels.length; i += 4) {
        renderedInk += row.pixels[i];
      }
      renderedInk /= 255;
      expect(
        Math.abs(renderedInk - exactInk) / exactInk,
        `integrated ink at scale ${scale}, opacity ${opacity}: ${renderedInk.toFixed(2)} vs ${exactInk.toFixed(2)}`,
      ).toBeLessThan(0.01);
    }

    // Every row draws ink and the rows are not copies of one another — a
    // row that matched the clear colour everywhere would not be a
    // comparison.
    for (const row of probe.rows) {
      let drewInk = false;
      for (let i = 0; i < row.pixels.length; i += 4) {
        if (row.pixels[i] > 0) {
          drewInk = true;
          break;
        }
      }
      expect(drewInk, `scale ${row.scale}`).toBe(true);
    }
    expect(probe.rows[1].pixels).not.toEqual(probe.rows[0].pixels);
    expect(probe.rows[2].pixels).not.toEqual(probe.rows[1].pixels);
    expect(probe.rows[3].pixels).not.toEqual(probe.rows[2].pixels);
  });
}
