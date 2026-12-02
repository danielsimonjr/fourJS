import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface ShadowFilterRow {
  kind: string;
  op: string;
  input: number;
  direction?: number[];
  actual: number[];
  reference: number[];
  expected: number;
}

const FILTER_OPS = [
  "BasicShadowFilter",
  "BasicPointShadowFilter",
  "VSMShadowFilter",
];

/**
 * Compares the r187 basic and VSM shadow filters with the native helpers on
 * whichever Playwright project loads the probe. The `webgpu` project passes
 * `true` so the page uses WebGPU. Both renderers run `reversedDepthBuffer`
 * false, so the LessEqual compare puts references below the stored depth at 1
 * and references above it at 0, the reference equal to the planar depth at 1
 * (the compare is inclusive), and the VSM rows are fully lit at and below the
 * mean.
 */
export function registerShadowBasicTest(): void {
  test("basic and VSM shadow filters match r187", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-shadow-basic-page.mjs",
      "[data-shadow-basic=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowBasicProbe(g: boolean): Promise<ShadowFilterRow[]>;
          }
        ).shadowBasicProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    const ops = new Set(rows.map((row) => row.op));
    for (const op of FILTER_OPS) expect(ops.has(op), op).toBe(true);
    for (const op of ["BasicShadowFilter", "BasicPointShadowFilter"]) {
      const outcomes = rows
        .filter((row) => row.op === op)
        .map((row) => row.expected);
      expect(outcomes, `${op} covers both compare outcomes`).toContain(1);
      expect(outcomes, `${op} covers both compare outcomes`).toContain(0);
    }

    // The planar rows must include the inclusive boundary: the reference equal
    // to the stored depth is lit. Without it an exclusive compare passes every
    // row, because no other planar row sits on the depth.
    const planar = rows.filter((row) => row.op === "BasicShadowFilter");
    expect(
      planar.filter((row) => row.expected === 1).map((row) => row.input),
      "planar rows include the inclusive boundary",
    ).toContain(0.75);

    // The cube map stores a different depth on each face of the ±Y and ±Z axes,
    // so a filter that sampled one constant, the wrong axis, or the opposite
    // face would miss. Assert each of those faces is sampled and that one shared
    // reference reads differently across them.
    const cube = rows.filter((row) => row.op === "BasicPointShadowFilter");
    const axisAligned = cube.filter(
      (row) =>
        row.input === 0.5 &&
        (row.direction ?? []).filter((value) => value !== 0).length === 1,
    );
    const sampledFaces = new Set(
      axisAligned.map((row) => row.direction?.join()),
    );
    for (const direction of ["1,0,0", "0,1,0", "0,-1,0", "0,0,1", "0,0,-1"])
      expect(sampledFaces.has(direction), `cube row for ${direction}`).toBe(
        true,
      );
    // +Y (0.4) and −Z (0.3) are shadowed at 0.5; +X (0.9), −Y (0.7) and +Z
    // (0.6) are lit. Five faces, two outcomes, so the assertion is coverage of
    // both outcomes across faces that store different depths.
    const cubeAtHalf = axisAligned.map((row) => row.expected);
    expect(cubeAtHalf).toContain(1);
    expect(cubeAtHalf).toContain(0);

    // Both ends of the VSM Chebyshev clamp must be reached: an interior remap
    // strictly inside (0, 1), and a row whose raw bound exceeds 1 so only the
    // clamp (not the hard shadow) brings it back. A degenerate (0.5, 0.5)
    // moments map cannot distinguish either from a plain depth ramp.
    const vsm = rows.filter((row) => row.op === "VSMShadowFilter");
    const interior = vsm.filter((row) => row.expected > 0 && row.expected < 1);
    expect(
      interior.length,
      "VSM rows land inside the Chebyshev remap",
    ).toBeGreaterThan(0);
    expect(
      vsm.filter((row) => row.expected === 1 && row.input > 0.5).length,
      "VSM rows exercise the upper clamp",
    ).toBeGreaterThan(0);
    expect(vsm.filter((row) => row.expected === 0).length).toBeGreaterThan(0);

    for (const row of rows) {
      // The padding channels distinguish every row from the (0.05, 0.1, 0.15)
      // clear color even when the filtered result is an exact 0.
      for (const side of [row.actual, row.reference]) {
        expect(side[1], JSON.stringify(row)).toBe(0.5);
        expect(side[2], JSON.stringify(row)).toBe(0.25);
      }
      const unit =
        2 **
        Math.max(-24, Math.floor(Math.log2(Math.abs(row.expected || 1))) - 10);
      for (const value of [row.actual[0], row.reference[0]]) {
        expect(
          Math.abs(value - row.expected),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(unit * 0.75);
      }
      expect(row.actual[0], JSON.stringify(row)).toBe(row.reference[0]);
    }
  });
}
