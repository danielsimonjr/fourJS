import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  coverageFromDistance,
  lBoundaryDistance,
  lCoverage,
  meanDistance,
  medianDistance,
  medianOfThree,
  MSDF_RANGE,
} from "./msdf-text-expected.mjs";

interface MsdfTextRow {
  scale: number;
  opacity: number;
  shift: number;
  clearAlpha: number;
  pixels: number[];
}

interface MsdfTextProbe {
  /** Encoded RGBA8 atlas bytes the page uploaded. */
  atlasData: number[];
  atlasWidth: number;
  atlasHeight: number;
  /** The fixture glyph's cell origin inside the atlas, in texels. */
  cellX: number;
  cellY: number;
  /** Encoded channel values at the corner sentinels, normalized to 0…1. */
  sentinels: { inner: number[]; elbow: number[] };
  rows: MsdfTextRow[];
}

declare global {
  interface Window {
    msdfTextProbe(gpu: boolean): Promise<MsdfTextProbe>;
  }
}

/** Frame size the page renders into; cell column 3 sits at the frame centre. */
const SIZE = 96;

/**
 * World x of cell-space column `cx` — the placement the page applies to the
 * label (cell column 3 anchored at the frame centre plus the row's shift).
 */
function worldX(cx: number, scale: number, shift: number): number {
  return SIZE / 2 + shift + (cx - 3) * scale;
}

/** World y of cell-space row `cy` (the page's descent term cancels here). */
function worldY(cy: number, scale: number): number {
  return SIZE / 2 + (cy - 6) * scale;
}

/**
 * The shader's sampled median at a frame pixel centre, repeated on the CPU
 * over the uploaded atlas bytes: bilinear filter per channel, then the median
 * of the three filtered values. The measurement above pinned the sampled
 * values; the fwidth edge width is the one part of the pipeline this check
 * does not pin byte for byte — at a gradient kink its measured value depends
 * on the derivative quad, which is why the single-channel fixture pinned one
 * strip of straight edge. Saturated samples render exactly regardless.
 */
function sampledMedian(
  probe: MsdfTextProbe,
  row: MsdfTextRow,
  px: number,
  py: number,
): number {
  const { atlasWidth, atlasHeight, atlasData, cellX, cellY } = probe;
  const tx = cellX + (px + 0.5 - worldX(0, row.scale, row.shift)) / row.scale;
  const ty = cellY + (py + 0.5 - worldY(0, row.scale)) / row.scale;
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
  const filtered = [0, 1, 2].map((channel) => {
    const top =
      sampleTexel(ix, iy, channel) * (1 - fx) +
      sampleTexel(ix + 1, iy, channel) * fx;
    const bottom =
      sampleTexel(ix, iy + 1, channel) * (1 - fx) +
      sampleTexel(ix + 1, iy + 1, channel) * fx;
    return top * (1 - fy) + bottom * fy;
  });
  return medianOfThree(filtered[0], filtered[1], filtered[2]);
}

/**
 * Checks the multi-channel distance path on both GPU backends: the CPU median
 * gates, the corner sentinels decoded from the uploaded atlas bytes, every
 * saturated rendered pixel against the exact median reconstruction, and the
 * rendered contour against the exact area coverage of the fixture L.
 */
export function registerMsdfTextTest(): void {
  test("median-of-three MSDF text keeps the fixture L's corner and matches analytic coverage", async ({
    page,
  }, info) => {
    await loadProbe(page, "msdf-text-page.mjs", "[data-msdf-text='ready']");
    const probe = await page.evaluate(
      (gpu) => window.msdfTextProbe(gpu),
      info.project.name === "webgpu",
    );

    // CPU gates: the median is the middle channel, and the second triple
    // separates it from the mean (0.4) an averaging implementation computes.
    expect(medianOfThree(0.2, 0.8, 0.5)).toBe(0.5);
    expect(medianOfThree(0.1, 0.2, 0.9)).toBe(0.2);
    expect((0.1 + 0.2 + 0.9) / 3).not.toBe(0.2);

    // The uploaded atlas bytes, decoded through the shader's combine: the
    // notch sentinel saturates empty and the elbow sentinels saturate full
    // ink, while a mean combine leaks ink into the notch and smears the
    // foot's contaminated corner — the corner would not survive it.
    expect(
      coverageFromDistance(medianDistance(probe.sentinels.inner, MSDF_RANGE)),
    ).toBe(0);
    expect(
      coverageFromDistance(meanDistance(probe.sentinels.inner, MSDF_RANGE)),
    ).toBeGreaterThan(0);
    expect(
      coverageFromDistance(medianDistance(probe.sentinels.elbow, MSDF_RANGE)),
    ).toBe(1);
    const erodeTexel =
      ((probe.cellY + 3) * probe.atlasWidth + probe.cellX + 4) * 4;
    const eroded = [0, 1, 2].map((c) => probe.atlasData[erodeTexel + c] / 255);
    expect(
      coverageFromDistance(medianDistance(eroded, MSDF_RANGE)),
    ).toBeGreaterThan(0.99);
    expect(
      Math.abs(
        meanDistance(eroded, MSDF_RANGE) - medianDistance(eroded, MSDF_RANGE),
      ),
    ).toBeGreaterThan(0.05);
    // The notch strip mid-height is where the leaking channel's far-edge
    // value has grown past the range: the median still decodes empty, the
    // mean decodes most of the texel as ink.
    const stripTexel =
      ((probe.cellY + 8) * probe.atlasWidth + probe.cellX + 4) * 4;
    const strip = [0, 1, 2].map((c) => probe.atlasData[stripTexel + c] / 255);
    expect(
      coverageFromDistance(medianDistance(strip, MSDF_RANGE)),
    ).toBeLessThan(0.01);
    expect(
      coverageFromDistance(meanDistance(strip, MSDF_RANGE)),
    ).toBeGreaterThan(0.8);

    expect(probe.rows).toHaveLength(4);
    for (const row of probe.rows) {
      const { scale, opacity, shift, clearAlpha, pixels } = row;
      expect(pixels).toHaveLength(SIZE * SIZE * 4);
      // Every pixel is checked; the violations are accumulated and reported
      // once per row, because a Playwright expect per pixel costs minutes.
      const saturatedViolations: string[] = [];
      const channelViolations: string[] = [];
      const contourViolations: string[] = [];
      let contourChecked = 0;
      for (let py = 0; py < SIZE; py++) {
        for (let px = 0; px < SIZE; px++) {
          const texel = (py * SIZE + px) * 4;
          if (pixels[texel + 1] !== 0 || pixels[texel + 2] !== 0) {
            channelViolations.push(`x ${px}, y ${py}`);
          }
          const sampled = sampledMedian(probe, row, px, py);
          const normalized = sampled - 0.5;
          const cx = 3 + (px + 0.5 - (SIZE / 2 + shift)) / scale;
          const cy = 6 + (py + 0.5 - SIZE / 2) / scale;
          const coverage =
            lCoverage(
              3 + (px - (SIZE / 2 + shift)) / scale,
              6 + (py - SIZE / 2) / scale,
              3 + (px + 1 - (SIZE / 2 + shift)) / scale,
              6 + (py + 1 - SIZE / 2) / scale,
            ) *
            scale *
            scale *
            opacity;
          // A saturated sample renders exactly: the reconstruction clamps
          // whatever the measured derivative is, so the byte is pinned. This
          // is where a combine other than the median — mean, max, min, or the
          // alpha channel — fails first: each one saturates the wrong sign at
          // the contaminated corners.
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
          // reconstruction's, whose bytes this check does not pin; the
          // contour itself still is. On opaque rows the ink side of a pixel
          // agrees with the analytic area wherever the pixel centre sits at
          // least a texel from the contour — the bilinear stencil dilutes a
          // corner texel's ink, so the reconstructed contour can wobble
          // about a third of a texel at a 90° vertex, and the ring inside a
          // texel of the contour is where that wobble lives.
          if (opacity === 1 && lBoundaryDistance(cx, cy) >= 1) {
            contourChecked += 1;
            if (pixels[texel] >= 128 !== coverage > 0.5) {
              contourViolations.push(
                `x ${px}, y ${py}: rendered ${pixels[texel]}, area ${coverage.toFixed(3)}, sampled ${sampled.toFixed(4)}`,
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
        `saturated pixels match the median reconstruction at scale ${scale}`,
      ).toEqual([]);
      expect(
        contourViolations,
        `rendered contour matches the fixture L at scale ${scale} (${contourChecked} pixels classified)`,
      ).toEqual([]);
      // The rendered corner sentinels: the notch pixel one diagonal step out
      // of the concave corner carries no ink, and the joint pixel deep inside
      // the elbow carries full ink, on both engines.
      const innerX = Math.floor(worldX(5.5, scale, shift));
      const innerY = Math.floor(worldY(5.5, scale));
      const elbowX = Math.floor(worldX(2.5, scale, shift));
      const elbowY = Math.floor(worldY(2.5, scale));
      expect(
        pixels[(innerY * SIZE + innerX) * 4],
        `inner corner at scale ${scale}`,
      ).toBe(0);
      expect(
        pixels[(elbowY * SIZE + elbowX) * 4],
        `outer elbow at scale ${scale}`,
      ).toBe(Math.round(255 * opacity));
    }
    // Every row draws ink and the rows are not copies of one another — a row
    // that matched the clear colour everywhere would not be a comparison.
    for (const row of probe.rows) {
      expect(
        row.pixels.some((byte, i) => i % 4 === 0 && byte > 0),
        `scale ${row.scale}`,
      ).toBe(true);
    }
    expect(probe.rows[1].pixels).not.toEqual(probe.rows[0].pixels);
    expect(probe.rows[2].pixels).not.toEqual(probe.rows[1].pixels);

    // Total rendered ink is an integral of the same coverage every per-pixel
    // rule above checks, and unlike a per-pixel byte it is stable across the
    // engines' derivative quads: the L is 33 cell texels (a 3x10 stem plus a
    // 4x3 foot less their 3x3 overlap), so each frame's red sum must equal
    // 33 * scale^2 * opacity. Every combine other than the median integrates
    // to a measurably different area — the mean adds ~19%, max and the green
    // channel ~48%, the alpha channel floods ~118%, and min, the red channel
    // and a same-shape inverted combine all lose ~6% — and so does a wrong
    // threshold (+81%). This is the row that fails when the per-pixel rules'
    // excluded ramp band hides the defect. The 3% window is set from the
    // measured margin: the median lands within 1.5% on both engines, the
    // nearest wrong combine is 5.3% away.
    const L_AREA = 33;
    for (const row of probe.rows) {
      const ink =
        row.pixels.reduce(
          (sum, byte, index) => (index % 4 === 0 ? sum + byte : sum),
          0,
        ) / 255;
      const expectedArea = L_AREA * row.scale * row.scale * row.opacity;
      expect(
        Math.abs(ink - expectedArea) / expectedArea,
        `integrated ink at scale ${row.scale}, opacity ${row.opacity}: ${ink.toFixed(2)} vs ${expectedArea.toFixed(2)}`,
      ).toBeLessThan(0.025);
    }
  });
}
