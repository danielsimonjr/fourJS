import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  expectedFacing,
  expectedScreenRow,
} from "./shader-screen-bindings-expected.mjs";

interface ScreenRow {
  op: string;
  dpr: number;
  w: number;
  h: number;
  rect: { x: number; y: number; width: number; height: number };
  actual: number[];
  reference: number[];
}

interface FacingRow {
  op: string;
  back: boolean;
  actual: number[];
  reference: number[];
  width: number;
  height: number;
}

/** Per-channel tolerance: a fraction of one unit at the value's magnitude, as in the depth checks. */
function channelUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/**
 * Compares the r187 screen factory rows on whichever Playwright project loads
 * the probe. The `webgpu` project runs the page through `WebgpuRenderer` and
 * r187's WebGPU backend.
 */
export function registerShaderScreenBindingsTest(): void {
  test("screen factory metrics match r187 across viewports and pixel ratios", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-screen-bindings-page.mjs",
      "[data-shader-screen-bindings=ready]",
    );
    const gpu = testInfo.project.name === "webgpu";
    const { screen } = await page.evaluate(
      (g) =>
        (
          window as unknown as {
            shaderScreenBindingsProbe(g: boolean): Promise<{
              screen: ScreenRow[];
              facing: FacingRow[];
            }>;
          }
        ).shaderScreenBindingsProbe(g),
      gpu,
    );
    expect(screen.length).toBe(16);
    for (const op of [
      "screenCoordinate",
      "screenSize",
      "screenUV",
      "viewport",
    ]) {
      expect(screen.filter((row) => row.op === op).length, op).toBe(4);
    }
    const label = (row: ScreenRow) =>
      `${row.op} dpr ${row.dpr} ${row.w}x${row.h} rect ${JSON.stringify(row.rect)}`;
    for (const row of screen) {
      for (let by = 0; by < row.h; by++) {
        for (let bx = 0; bx < row.w; bx++) {
          const expected = expectedScreenRow(row.op, row, bx, by);
          const offset = 4 * (by * row.w + bx);
          const actual = row.actual.slice(offset, offset + 4);
          const reference = row.reference.slice(offset, offset + 4);
          if (expected === null) {
            expect(actual, label(row)).toEqual([0, 0, 0, 0]);
            expect(reference, label(row)).toEqual([0, 0, 0, 0]);
            continue;
          }
          for (let c = 0; c < 4; c++) {
            const unit = channelUnit(expected[c]);
            expect(
              Math.abs(actual[c] - expected[c]),
              `${label(row)} texel ${bx},${by} channel ${c}`,
            ).toBeLessThanOrEqual(unit * 0.75);
            expect(
              Math.abs(reference[c] - expected[c]),
              `${label(row)} texel ${bx},${by} channel ${c}`,
            ).toBeLessThanOrEqual(unit * 0.75);
            expect(
              actual[c],
              `${label(row)} texel ${bx},${by} channel ${c}`,
            ).toBe(reference[c]);
          }
        }
      }
    }
    // The drawn rectangle stays inside the viewport: an off-origin rect makes
    // the same buffer texel carry different coordinates across passes.
    const center = (row: ScreenRow) => {
      const bx = row.rect.x + (row.rect.width >> 1);
      const by = row.rect.y + (row.rect.height >> 1);
      const offset = 4 * (by * row.w + bx);
      return row.actual.slice(offset, offset + 2).join(",");
    };
    const origins = screen.filter((row) => row.op === "screenCoordinate");
    expect(origins[0].rect).not.toEqual(origins[1].rect);
    expect(center(origins[0])).not.toBe(center(origins[1]));
    expect(center(origins[3])).not.toBe(center(origins[0]));
    // Pixel ratio does not enter a target-bound screen metric on either
    // engine: r187's ScreenNode reads the bound target's stored viewport and
    // size, and the fourJS screen pass does the same.
    for (const op of [
      "screenCoordinate",
      "screenSize",
      "screenUV",
      "viewport",
    ]) {
      const atDpr = screen.filter((row) => row.op === op);
      expect(atDpr[2].actual, `${op} dpr independence`).toEqual(
        atDpr[0].actual,
      );
      expect(atDpr[2].reference, `${op} dpr independence`).toEqual(
        atDpr[0].reference,
      );
    }
    // screenUV is coordinate over destination size, not viewport-relative:
    // the third channel records viewportUV.y so the two can be told apart.
    for (const row of screen.filter((row) => row.op === "screenUV")) {
      let differing = 0;
      for (let by = 0; by < row.h; by++)
        for (let bx = 0; bx < row.w; bx++) {
          const offset = 4 * (by * row.w + bx);
          if (
            row.actual[offset + 1] !== row.actual[offset + 2] &&
            row.actual[offset + 3] > 0.5
          )
            differing += 1;
        }
      expect(differing, `screenUV vs viewportUV ${label(row)}`).toBeGreaterThan(
        0,
      );
    }
    // Every row leaves the clear color somewhere in the drawn rect.
    for (const row of screen) {
      const offset =
        4 * ((row.rect.y + (row.rect.height >> 1)) * row.w + row.rect.x);
      expect(row.actual.slice(offset, offset + 3), label(row)).not.toEqual([
        0, 0, 0,
      ]);
      expect(row.reference.slice(offset, offset + 3), label(row)).not.toEqual([
        0, 0, 0,
      ]);
    }
  });

  test("frontFacing reads one on the front face and zero on the back face", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-screen-bindings-page.mjs",
      "[data-shader-screen-bindings=ready]",
    );
    const { facing } = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderScreenBindingsProbe(g: boolean): Promise<{
              screen: ScreenRow[];
              facing: FacingRow[];
            }>;
          }
        ).shaderScreenBindingsProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(facing.length).toBe(2);
    const covered = (row: FacingRow) => {
      const texels: Array<[number, number]> = [];
      for (let by = 0; by < row.height; by++)
        for (let bx = 0; bx < row.width; bx++) {
          const offset = 4 * (by * row.width + bx);
          if (row.actual[offset + 3] > 0.5) texels.push([bx, by]);
        }
      return texels;
    };
    const expectedRegion: Array<[number, number]> = [];
    for (let by = 2; by < 6; by++)
      for (let bx = 2; bx < 6; bx++) expectedRegion.push([bx, by]);
    for (const row of facing) {
      const message = `frontFacing back=${row.back}`;
      expect(covered(row), message).toEqual(expectedRegion);
      const expected = expectedFacing(!row.back);
      for (const [bx, by] of covered(row)) {
        const offset = 4 * (by * row.width + bx);
        expect(
          row.actual.slice(offset, offset + 4),
          `${message} texel ${bx},${by}`,
        ).toEqual(expected);
        expect(
          row.reference.slice(offset, offset + 4),
          `${message} texel ${bx},${by}`,
        ).toEqual(expected);
      }
    }
    const [front, back] = facing;
    expect(front.actual).not.toEqual(back.actual);
    expect(front.reference).not.toEqual(back.reference);
  });
}
